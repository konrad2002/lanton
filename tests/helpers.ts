import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { App, type AppOptions } from '../server/app.ts';
import type { SteamProfile, SteamSource } from '../server/steam.ts';
import type { LiveEvent, ServerMessage } from '../shared/types.ts';

export class TestSteam implements SteamSource {
  online = new Map<string, SteamProfile['game']>();
  fail = false;
  async profiles(ids: string[]) {
    if (this.fail) throw new Error('Steam ist nicht erreichbar');
    return ids.map((steamId) => ({
      steamId,
      name: steamId,
      avatar: null,
      state: 1,
      game: this.online.get(steamId) ?? null,
      visible: true,
    }));
  }
  async owned(id: string) {
    return id.endsWith('9') ? null : [{ appId: 730, name: 'Counter-Strike 2', minutes: 60 }];
  }
  async resolveVanity(name: string) {
    return name === 'nobody' ? null : '76561197960435530';
  }
}

export async function testApp(options: Partial<AppOptions> = {}) {
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'lanton-'));
  const steam = new TestSteam();
  const app = new App({ dataDir, port: 3000, adminPassword: 'geheim123', steam, jobs: false, ...options });
  await app.start();
  return {
    app,
    steam,
    dataDir,
    client: () => new TestClient(app),
    async close(keep = false) {
      await app.close();
      if (!keep) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A browser stand-in with its own cookies. */
export class TestClient {
  cookies = new Map<string, string>();
  slices = new Map<string, unknown>();
  events: LiveEvent[] = [];
  private app: App;
  private ws: WebSocket | null = null;
  constructor(app: App) {
    this.app = app;
  }

  get cookie() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  // biome-ignore lint/suspicious/noExplicitAny: tests look at arbitrary answers
  async post(url: string, body: unknown = {}): Promise<{ status: number; body: any }> {
    const res = await this.app.http.inject({
      method: 'POST',
      url,
      headers: { cookie: this.cookie, 'content-type': 'application/json' },
      payload: JSON.stringify(body),
    });
    for (const c of [res.headers['set-cookie'] ?? []].flat()) {
      const [pair] = c.split(';');
      const [k, v] = pair!.split('=');
      if (v) this.cookies.set(k!, v);
      else this.cookies.delete(k!);
    }
    return { status: res.statusCode, body: res.json() };
  }

  do(name: string, body?: unknown) {
    return this.post(`/api/do/${name}`, body);
  }

  async admin() {
    const r = await this.do('admin.login', { password: 'geheim123' });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    return this;
  }

  async connect() {
    if (!this.app.http.server.listening) await this.app.http.listen({ port: 0, host: '127.0.0.1' });
    const { port } = this.app.http.server.address() as { port: number };
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/live`, { headers: { cookie: this.cookie } });
    this.ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as ServerMessage;
      if (m.t === 'slice') this.slices.set(m.name, m.data);
      if (m.t === 'event') this.events.push(m.event);
    });
    await new Promise((r, j) => this.ws!.once('open', r).once('error', j));
    await this.until(() => this.slices.has('mvp'));
    return this;
  }

  /** Waits for a live update instead of sleeping for a fixed time. */
  async until(check: () => unknown, ms = 2000) {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('timed out waiting for a live update');
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  // biome-ignore lint/suspicious/noExplicitAny: tests look at arbitrary state
  slice(name: string): any {
    return this.slices.get(name);
  }
}
