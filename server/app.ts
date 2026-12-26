import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { WebSocketServer } from 'ws';
import type { AdminState, Me, Person, SceneConfig, ScreenState } from '../shared/types.ts';
import { MINUTE } from '../shared/util.ts';
import { earned } from './achievements.ts';
import { type Action, buildActions, type Call } from './actions.ts';
import { AdminAuth, RateLimit } from './auth.ts';
import { describeIssue, ExtensionHost } from './extensions.ts';
import { Files } from './files.ts';
import { type Client, Hub } from './hub.ts';
import { lanAddresses, NetworkWatcher, normaliseIp } from './network.ts';
import { PresenceTracker } from './presence.ts';
import { renderRecap } from './recap.ts';
import { computeScore } from './scoring.ts';
import { computeStats, nowPlaying } from './stats.ts';
import { SteamApi, type SteamSource, SteamTracker } from './steam.ts';
import { CORE_SCENES, Store, UserError } from './store.ts';

const ROOT = resolve(import.meta.dirname, '..');

export interface AppOptions {
  dataDir: string;
  adminPassword?: string | undefined;
  steamKey?: string | undefined;
  steam?: SteamSource | undefined;
  /** Port guests use, for the QR code. */
  port: number;
  extensionDirs?: string[];
  trustProxy?: boolean;
  /** Tests switch the background jobs off. */
  jobs?: boolean;
}

export class App {
  readonly store: Store;
  readonly files: Files;
  readonly hub = new Hub();
  readonly auth: AdminAuth;
  readonly network = new NetworkWatcher();
  readonly steam: SteamTracker;
  readonly presence: PresenceTracker;
  readonly extensions: ExtensionHost;
  readonly screen: ScreenState;
  readonly limits = {
    login: new RateLimit(8, MINUTE),
    code: new RateLimit(8, MINUTE),
    create: new RateLimit(30, MINUTE),
  };
  readonly version: string;
  readonly http: FastifyInstance;
  private options: AppOptions;
  private timers: NodeJS.Timeout[] = [];
  private pollTimer: NodeJS.Timeout | null = null;
  private backupWrites = 0;

  constructor(options: AppOptions) {
    this.options = options;
    this.version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
    this.store = new Store(join(options.dataDir, 'lanton.db'));
    this.files = new Files(options.dataDir);
    this.auth = new AdminAuth(this.store);
    if (options.adminPassword && !this.auth.hasPassword()) this.auth.setPassword(options.adminPassword);
    this.steam = new SteamTracker(
      this.store,
      options.steam ?? new SteamApi(() => this.steamKey()),
      (person, url) => this.saveAvatar(person, url),
    );
    this.presence = new PresenceTracker(this.store, this.hub, this.steam.active);
    this.screen = {
      pinned: this.store.db.kv<string | null>('pinnedScene') ?? null,
      focus: null,
      lanUrl: null,
    };
    this.extensions = new ExtensionHost(
      {
        store: this.store,
        hub: this.hub,
        presence: () => this.presence.current,
        screen: this.screen,
        finishMatch: (id, scores, who) => this.finishMatch(id, scores, who),
      },
      options.extensionDirs ?? [join(ROOT, 'extensions'), join(options.dataDir, 'extensions')],
    );
    this.http = Fastify({ bodyLimit: 6 * 1024 * 1024, trustProxy: options.trustProxy ?? false });
  }

  steamKey(): string | null {
    return this.store.db.kv<string>('steamKey') ?? this.options.steamKey ?? null;
  }

  private steamReady(): boolean {
    return this.options.steam !== undefined || this.steamKey() !== null;
  }

  async start(): Promise<void> {
    this.defineSlices();
    this.refresh();
    this.hub.onFlush(() => this.refresh());
    await this.extensions.loadAll();
    await this.routes();
    if (this.options.jobs !== false) this.startJobs();
  }

  // --- derived state

  private refresh(): void {
    const now = Date.now();
    const matches = this.store.matches();
    const games = this.store.games();
    const sessions = this.store.sessions(now);
    this.presence.update(nowPlaying(sessions, matches, games), now);
    const known = new Set(this.store.achievements().map((a) => `${a.personId}:${a.key}`));
    const people = new Set(this.store.people().map((p) => p.id));
    for (const a of earned(matches, games, sessions, now)) {
      if (known.has(`${a.personId}:${a.key}`) || !people.has(a.personId)) continue;
      this.store.db.run(
        'INSERT OR IGNORE INTO achievements (person_id, key, at) VALUES (?, ?, ?)',
        a.personId,
        a.key,
        a.at,
      );
      this.hub.emit({ name: 'achievement', personId: a.personId, key: a.key });
    }
    const lan = lanAddresses()[0];
    const { port } = this.options;
    this.screen.lanUrl = lan ? `http://${lan}${port === 80 ? '' : `:${port}`}` : null;
  }

  /** Saved order first, then scenes that are new since it was saved. */
  private scenes(saved: SceneConfig[]): SceneConfig[] {
    const extensionScenes = this.extensions
      .list()
      .filter((x) => x.enabled && x.pages.screen)
      .map((x) => ({ id: `ext:${x.id}`, enabled: true, seconds: 15 }));
    const available = [...CORE_SCENES, ...extensionScenes];
    const ids = new Set(available.map((s) => s.id));
    const kept = saved.filter((s) => ids.has(s.id));
    return [...kept, ...available.filter((s) => !kept.some((k) => k.id === s.id))];
  }

  private defineSlices(): void {
    const { hub, store } = this;
    hub.define('settings', () => {
      const s = store.settings();
      return { ...s, scenes: this.scenes(s.scenes) };
    });
    hub.define('teams', () => store.teams());
    hub.define('people', () => store.people());
    hub.define('games', () => store.games());
    hub.define('matches', () => store.matches());
    hub.define('adjustments', () => store.adjustments());
    hub.define('schedule', () => store.schedule());
    hub.define('announcements', () => store.announcements());
    hub.define('presence', () => this.presence.current);
    hub.define('playing', () => nowPlaying(store.sessions(), store.matches(), store.games()));
    hub.define('score', () => computeScore(store.teams(), store.matches(), store.adjustments()));
    hub.define('stats', () => this.stats());
    hub.define('achievements', () => store.achievements());
    hub.define('screen', () => this.screen);
    hub.define('extensions', () => this.extensions.list());
    hub.define('mvp', () => store.mvpVotes());
    hub.define('me', (personId) => this.me(personId), 'person');
    hub.define('admin', () => this.adminState(), 'admin');
  }

  /** Rounded to whole minutes, so running games do not cause an update on every change. */
  stats() {
    const now = Math.floor(Date.now() / MINUTE) * MINUTE;
    const sessions = this.store.sessions().filter((s) => s.startedAt < now);
    return computeStats(this.store.people(), this.store.games(), this.store.matches(), sessions, now);
  }

  private me(personId: number): Me | null {
    const row = this.store.db.get('SELECT link_code FROM people WHERE id = ?', personId);
    if (!row) return null;
    const votes = this.store.db.all('SELECT match_id, person_id FROM mvp_votes WHERE voter_id = ?', personId);
    return {
      personId,
      linkCode: String(row.link_code),
      mvpVotes: Object.fromEntries(votes.map((v) => [String(v.match_id), Number(v.person_id)])),
    };
  }

  private adminState(): AdminState {
    const { db } = this.store;
    const online = new Set([...this.hub.clients].map((c) => c.deviceId));
    const devices = db.all('SELECT * FROM devices ORDER BY person_id, id').map((d) => ({
      id: Number(d.id),
      personId: Number(d.person_id),
      label: String(d.label),
      mac: d.mac === null ? null : String(d.mac),
      ip: d.ip === null ? null : String(d.ip),
      lastSeen: Math.floor(Number(d.last_seen) / MINUTE) * MINUTE,
      online: online.has(Number(d.id)) || (d.mac !== null && this.presence.macs.has(String(d.mac))),
    }));
    const known = new Set(devices.map((d) => d.mac));
    const people = db.all('SELECT id, link_code, override FROM people');
    return {
      devices,
      linkCodes: Object.fromEntries(people.map((p) => [String(p.id), String(p.link_code)])),
      presenceOverride: Object.fromEntries(
        people.filter((p) => p.override).map((p) => [String(p.id), p.override as 'here' | 'gone']),
      ),
      unknownDevices: [...this.presence.macs]
        .filter(([mac]) => !known.has(mac))
        .map(([mac, ip]) => ({ mac, ip })),
      steam: {
        keyPresent: this.steamReady(),
        lastOk: this.steam.lastOk,
        error: this.steam.error,
        hidden: [...this.steam.hidden],
      },
      backup: this.files.backupInfo(),
      clients: this.hub.clients.size,
      audit: db.all('SELECT * FROM audit ORDER BY id DESC LIMIT 30').map((a) => ({
        at: Number(a.at),
        who: String(a.who),
        action: String(a.action),
        detail: String(a.detail),
      })),
    };
  }

  // --- shared operations

  finishMatch(id: number, scores: Record<string, number>, who: string, winner?: number | null): void {
    const correction = this.store.match(id).state === 'done';
    const m = this.store.finishMatch(id, scores, winner);
    this.store.audit(who, correction ? 'Ergebnis korrigiert' : 'Ergebnis', m.title);
    this.hub.touch();
    // Sent after the slices, so the pages already know the result.
    if (!correction) setTimeout(() => this.hub.emit({ name: 'match-finished', matchId: id }), 80);
  }

  private async saveAvatar(person: Person, url: string): Promise<void> {
    if (!/^https:\/\/avatars\.([\w-]+\.)*steamstatic\.com\//.test(url)) return;
    const name = this.files.savePhoto(await this.files.download(url));
    if (this.store.person(person.id).photo) this.files.deletePhoto(`/photos/${name}`);
    else this.store.savePerson(person.id, { photo: name });
    this.hub.touch();
  }

  /** Asks Steam a moment later, e.g. after a new profile. Repeated calls are combined. */
  pollSoon(): void {
    if (this.options.jobs === false) return;
    this.pollTimer ??= setTimeout(() => {
      this.pollTimer = null;
      void this.pollSteam();
    }, 1500);
  }

  private async pollSteam(): Promise<void> {
    if (!this.steamReady() || !this.store.settings().steamPolling) return;
    await this.steam.poll();
    this.hub.touch();
  }

  // --- background jobs

  private startJobs(): void {
    const every = (ms: number, fn: () => void | Promise<void>) => {
      const run = async () => {
        try {
          await fn();
        } catch (e) {
          console.error('Hintergrundaufgabe fehlgeschlagen:', e);
        }
      };
      void run();
      this.timers.push(setInterval(run, ms));
    };
    every(MINUTE, () => this.pollSteam());
    every(20_000, () => {
      if (this.store.settings().networkScan) this.presence.scan(this.network);
      else this.presence.macs.clear();
      this.endForgotten();
      this.hub.touch();
    });
    every(3 * MINUTE, async () => {
      if (this.store.settings().networkScan) await this.network.sweep();
    });
    every(25_000, () => this.hub.heartbeat());
    every(15 * MINUTE, () => {
      if (this.store.db.writes === this.backupWrites) return;
      this.files.backup(this.store);
      this.backupWrites = this.store.db.writes;
    });
  }

  /** People forget to press stop. A manual entry ends when they leave, or after six hours. */
  private endForgotten(): void {
    const now = Date.now();
    for (const s of this.store.sessions(now)) {
      if (s.source !== 'manual' || s.endedAt !== null) continue;
      const pages = [...this.hub.clients].some((c) => c.personId === s.personId);
      const via = this.presence.current[s.personId]?.via ?? [];
      const here = pages || via.includes('network');
      if (here) this.store.db.run('UPDATE sessions SET last_seen = ? WHERE id = ?', now, s.id);
      const row = this.store.db.get('SELECT last_seen FROM sessions WHERE id = ?', s.id);
      const lastSeen = Number(row?.last_seen ?? now);
      if (now - s.startedAt > 360 * MINUTE || now - lastSeen > 20 * MINUTE)
        this.steam.endManual(s.personId, lastSeen);
    }
  }

  // --- http

  private async routes(): Promise<void> {
    const { http } = this;
    const actions = buildActions(this);

    http.addHook('onSend', async (_req, reply) => {
      reply.header('x-content-type-options', 'nosniff');
      reply.header('referrer-policy', 'same-origin');
      reply.header('x-frame-options', 'SAMEORIGIN');
    });
    http.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
      if (err instanceof UserError) return reply.code(err.status).send({ error: err.message });
      const status = err.statusCode ?? 500;
      if (status >= 500) console.error(req.method, req.url.split('?')[0], err);
      return reply.code(status).send({
        error: status === 413 ? 'Das ist zu groß' : status < 500 ? 'Ungültige Anfrage' : 'Interner Fehler',
      });
    });

    const callOf = (req: Call['req'], reply: Call['reply']): Call => ({
      req,
      reply,
      admin: this.auth.isAdmin(req.headers.cookie),
      device: this.auth.device(req.headers.cookie),
    });

    /** Requiring JSON means other websites cannot trigger actions with a plain form. */
    const requireJson = (req: Call['req']) => {
      if (!req.headers['content-type']?.startsWith('application/json'))
        throw new UserError('Nur JSON wird angenommen', 415);
    };

    http.post<{ Params: { name: string } }>('/api/do/:name', async (req, reply) => {
      requireJson(req);
      const action: Action | undefined = Object.hasOwn(actions, req.params.name)
        ? actions[req.params.name]
        : undefined;
      if (!action) throw new UserError('Unbekannte Aktion', 404);
      const call = callOf(req, reply);
      if (action.role === 'admin' && !call.admin) throw new UserError('Bitte als Admin anmelden', 403);
      if (action.role === 'guest' && !call.device)
        throw new UserError('Bitte zuerst ein Profil anlegen', 401);
      const parsed = action.input.safeParse(req.body ?? {});
      if (!parsed.success) throw new UserError(describeIssue(parsed.error));
      const result = await action.run(parsed.data as never, call);
      this.hub.touch();
      return result ?? { ok: true };
    });

    http.post<{ Params: { id: string; name: string } }>('/api/ext/:id/:name', async (req, reply) => {
      requireJson(req);
      const call = callOf(req, reply);
      const person = call.device ? this.store.person(call.device.personId) : null;
      const result = await this.extensions.act(req.params.id, req.params.name, req.body ?? {}, {
        admin: call.admin,
        person,
      });
      return result ?? { ok: true };
    });

    http.get('/api/health', () => {
      this.store.db.get('SELECT 1');
      return { ok: true, version: this.version };
    });
    http.get('/api/timeline', () => this.store.sessions());
    http.get<{ Querystring: { people?: string } }>('/api/shared-games', (req) => {
      const ids = (req.query.people ?? '').split(',').map(Number).filter(Number.isInteger);
      return this.steam.shared(ids);
    });
    http.get('/api/recap.html', async (_req, reply) => {
      reply.type('text/html; charset=utf-8');
      return renderRecap(this);
    });
    http.get('/api/export.json', (req, reply) => {
      if (!callOf(req, reply).admin) throw new UserError('Bitte als Admin anmelden', 403);
      const s = this.store;
      reply.header('content-disposition', 'attachment; filename="lan-party.json"');
      return {
        exportedAt: new Date().toISOString(),
        settings: s.settings(),
        teams: s.teams(),
        people: s.people(),
        games: s.games(),
        matches: s.matches(),
        adjustments: s.adjustments(),
        schedule: s.schedule(),
        sessions: s.sessions(),
        achievements: s.achievements(),
        score: computeScore(s.teams(), s.matches(), s.adjustments()),
        stats: this.stats(),
      };
    });

    await http.register(fastifyStatic, {
      root: this.files.photos,
      prefix: '/photos/',
      immutable: true,
      maxAge: '30d',
      index: false,
    });
    http.get<{ Params: { file: string } }>('/steam/:file', async (req, reply) => {
      const appId = Number(req.params.file.match(/^(\d{1,10})\.jpg$/)?.[1]);
      const { db } = this.store;
      const known =
        appId &&
        (db.get('SELECT 1 FROM sessions WHERE app_id = ? LIMIT 1', appId) ||
          db.get('SELECT 1 FROM games WHERE steam_app_id = ?', appId) ||
          db.get('SELECT 1 FROM owned_games WHERE app_id = ? LIMIT 1', appId));
      const file = known ? await this.files.steamArt(appId) : null;
      if (!file) return reply.code(404).send({ error: 'Kein Bild' });
      return reply
        .type('image/jpeg')
        .header('cache-control', 'public, max-age=604800')
        .send(readFileSync(file));
    });
    http.get<{ Params: { id: string; file: string } }>('/ext/:id/:file', (req, reply) => {
      const bundle = this.extensions.bundle(req.params.id);
      const { file } = req.params;
      if (!bundle || (file !== 'web.js' && file !== 'web.css'))
        return reply.code(404).send({ error: 'Nicht gefunden' });
      reply.header('cache-control', 'no-cache');
      return file === 'web.js'
        ? reply.type('text/javascript; charset=utf-8').send(bundle.js)
        : reply.type('text/css; charset=utf-8').send(bundle.css);
    });

    const dist = join(ROOT, 'dist');
    if (existsSync(join(dist, 'index.html'))) {
      await http.register(fastifyStatic, {
        root: dist,
        prefix: '/',
        decorateReply: false,
        setHeaders: (res, path) => {
          res.header(
            'cache-control',
            path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
          );
        },
      });
      const index = readFileSync(join(dist, 'index.html'), 'utf8');
      http.setNotFoundHandler((req, reply) => {
        if (req.method !== 'GET' || /^\/(api|ext|photos|steam|assets)\//.test(req.url))
          return reply.code(404).send({ error: 'Nicht gefunden' });
        return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(index);
      });
    }
    this.websocket();
  }

  private websocket(): void {
    const wss = new WebSocketServer({
      noServer: true,
      maxPayload: 4096,
      perMessageDeflate: { threshold: 1024 },
    });
    this.http.server.on('upgrade', (req, socket, head) => {
      const { origin, host } = req.headers;
      let sameOrigin = true;
      try {
        // The development server forwards from another port, so only the host name has to match.
        if (origin) sameOrigin = new URL(origin).hostname === new URL(`http://${host}`).hostname;
      } catch {
        sameOrigin = false;
      }
      if (req.url !== '/live' || !sameOrigin) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const device = this.auth.device(req.headers.cookie);
        const client: Client = {
          ws,
          admin: this.auth.isAdmin(req.headers.cookie),
          personId: device?.personId ?? null,
          deviceId: device?.id ?? null,
          ip: normaliseIp(req.socket.remoteAddress ?? ''),
          visible: true,
          alive: true,
          sent: new Map(),
        };
        ws.on('error', () => {});
        ws.on('pong', () => {
          client.alive = true;
        });
        ws.on('message', (raw) => {
          client.alive = true;
          const text = raw.toString();
          if (text === 'visible' || text === 'hidden') {
            client.visible = text === 'visible';
            this.hub.touch();
          }
        });
        ws.on('close', () => {
          this.hub.clients.delete(client);
          this.hub.touch();
        });
        if (device) this.rememberAddress(device.id, client.ip);
        this.hub.add(client, this.version);
        this.hub.touch();
      });
    });
  }

  private rememberAddress(deviceId: number, ip: string): void {
    const mac = this.network.macOf(ip);
    this.store.db.run(
      'UPDATE devices SET ip = ?, mac = COALESCE(?, mac), last_seen = ? WHERE id = ?',
      ip,
      mac,
      Date.now(),
      deviceId,
    );
  }

  async close(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.extensions.close();
    this.hub.close();
    this.network.close();
    await this.http.close();
    this.store.db.close();
  }
}
