import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { z } from 'zod';
import type { ActionOptions, Caller, ExtensionContext, ExtensionSetup } from '../shared/extension-api.ts';
import type { ExtensionInfo, LiveEvent, ScreenState } from '../shared/types.ts';
import type { Hub } from './hub.ts';
import { type Store, UserError } from './store.ts';

const Manifest = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
  name: z.string().min(1),
  description: z.string().default(''),
  version: z.string().default('1.0.0'),
  icon: z.string().default('🧩'),
  enabledByDefault: z.boolean().default(false),
  pages: z
    .object({
      guest: z.boolean().default(false),
      screen: z.boolean().default(false),
      admin: z.boolean().default(false),
    })
    .default({ guest: false, screen: false, admin: false }),
  settings: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        type: z.enum(['number', 'boolean', 'text', 'select']),
        default: z.union([z.number(), z.boolean(), z.string()]),
        options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
      }),
    )
    .default([]),
});
type Manifest = z.infer<typeof Manifest>;

interface Loaded {
  manifest: Manifest;
  dir: string;
  bundle: { hash: string; js: string; css: string } | null;
  enabled: boolean;
  values: Record<string, number | boolean | string>;
  error: string | null;
  failures: number[];
  callout: string | null;
  running: Running | null;
}

interface Running {
  actions: Map<string, { options: ActionOptions<unknown>; handler: (i: unknown, c: Caller) => unknown }>;
  change: Set<() => void>;
  events: Set<(e: LiveEvent) => void>;
  timers: Set<NodeJS.Timeout>;
  dispose: (() => void) | null;
  state: unknown;
  admin: unknown;
  personal: Map<number, unknown>;
  stopped: boolean;
}

export interface ExtensionServices {
  store: Store;
  hub: Hub;
  presence: () => ReturnType<ExtensionContext['presence']>;
  screen: ScreenState;
  finishMatch: (id: number, scores: Record<string, number>, who: string) => void;
}

/** More failures than this within a minute switch an extension off. */
const MAX_FAILURES = 5;

/** Loads extensions, gives each one a limited context and keeps their failures away from the core. */
export class ExtensionHost {
  private loaded = new Map<string, Loaded>();
  readonly problems: string[] = [];
  private services: ExtensionServices;
  private dirs: string[];

  constructor(services: ExtensionServices, dirs: string[]) {
    this.services = services;
    this.dirs = dirs;
  }

  async loadAll(): Promise<void> {
    for (const root of this.dirs) {
      if (!existsSync(root)) continue;
      for (const name of readdirSync(root).sort()) {
        const dir = join(root, name);
        if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'extension.json'))) continue;
        try {
          await this.load(dir);
        } catch (e) {
          const msg = `Erweiterung ${name} nicht geladen: ${(e as Error).message}`;
          this.problems.push(msg);
          console.error(msg);
        }
      }
    }
    this.services.hub.onFlush(() => {
      for (const x of this.loaded.values()) {
        if (x.running) for (const fn of [...x.running.change]) this.guard(x, fn);
      }
    });
    this.services.hub.eventListeners.add((e) => {
      for (const x of this.loaded.values()) {
        if (x.running) for (const fn of [...x.running.events]) this.guard(x, () => fn(e));
      }
    });
  }

  private async load(dir: string): Promise<void> {
    const manifest = Manifest.parse(JSON.parse(readFileSync(join(dir, 'extension.json'), 'utf8')));
    if (this.loaded.has(manifest.id)) throw new Error(`Die ID ${manifest.id} gibt es schon`);
    const row = this.services.store.db.get('SELECT * FROM extensions WHERE id = ?', manifest.id);
    const x: Loaded = {
      manifest,
      dir,
      bundle: null,
      enabled: row ? row.enabled === 1 : manifest.enabledByDefault,
      values: {
        ...Object.fromEntries(manifest.settings.map((s) => [s.key, s.default])),
        ...(row ? JSON.parse(String(row.settings)) : {}),
      },
      error: null,
      failures: [],
      callout: null,
      running: null,
    };
    this.loaded.set(manifest.id, x);
    try {
      x.bundle = await bundleWeb(dir);
    } catch (e) {
      x.error = `Oberfläche lässt sich nicht bauen: ${(e as Error).message}`;
      console.error(`[${manifest.id}] ${x.error}`);
    }
    if (x.enabled && !x.error) await this.start(x);
  }

  private async start(x: Loaded): Promise<void> {
    const { hub } = this.services;
    const { id } = x.manifest;
    const running: Running = {
      actions: new Map(),
      change: new Set(),
      events: new Set(),
      timers: new Set(),
      dispose: null,
      state: null,
      admin: null,
      personal: new Map(),
      stopped: false,
    };
    x.running = running;
    x.error = null;
    x.failures = [];
    hub.define(`ext:${id}`, () => running.state);
    hub.define(`ext:${id}:admin`, () => running.admin, 'admin');
    hub.define(`ext:${id}:me`, (p) => running.personal.get(p) ?? null, 'person');
    const file = join(x.dir, 'server.ts');
    if (!existsSync(file)) return;
    try {
      const mod = (await import(`${pathToFileURL(file).href}?v=${statSync(file).mtimeMs}`)) as {
        default: ExtensionSetup;
      };
      running.dispose = mod.default(this.context(x, running)) ?? null;
    } catch (e) {
      console.error(`[${id}]`, e);
      this.stop(x);
      x.error = `Start fehlgeschlagen: ${(e as Error).message}`;
    }
  }

  private stop(x: Loaded): void {
    const { hub, screen } = this.services;
    const { id } = x.manifest;
    const r = x.running;
    x.running = null;
    x.callout = null;
    if (screen.focus?.by === id) screen.focus = null;
    if (r) {
      r.stopped = true;
      for (const t of r.timers) clearTimeout(t);
      try {
        r.dispose?.();
      } catch (e) {
        console.error(`[${id}]`, e);
      }
    }
    for (const name of [`ext:${id}`, `ext:${id}:admin`, `ext:${id}:me`]) hub.remove(name);
    hub.touch();
  }

  private guard<T>(x: Loaded, fn: () => T): T | undefined {
    try {
      const result = fn();
      if (result instanceof Promise) result.catch((e) => this.fail(x, e));
      return result;
    } catch (e) {
      this.fail(x, e);
      return undefined;
    }
  }

  private fail(x: Loaded, e: unknown): void {
    console.error(`[${x.manifest.id}]`, e);
    const now = Date.now();
    x.failures = [...x.failures.filter((t) => now - t < 60_000), now];
    if (x.failures.length >= MAX_FAILURES && x.running) {
      this.stop(x);
      x.error = `Nach mehreren Fehlern angehalten: ${(e as Error)?.message ?? e}`;
    }
  }

  /** Matches an error nobody caught to the extension it came from, by looking at the stack trace. */
  blame(e: unknown): boolean {
    const stack = e instanceof Error ? (e.stack ?? '') : '';
    for (const x of this.loaded.values()) {
      if (stack.includes(`${pathToFileURL(x.dir).href}/`) || stack.includes(`${x.dir}/`)) {
        this.fail(x, e);
        return true;
      }
    }
    return false;
  }

  private context(x: Loaded, r: Running): ExtensionContext {
    const { store, hub, screen } = this.services;
    const { id } = x.manifest;
    const timer = (kind: 'once' | 'repeat', fn: () => void, ms: number) => {
      const t =
        kind === 'once'
          ? setTimeout(() => {
              r.timers.delete(t);
              this.guard(x, fn);
            }, ms)
          : setInterval(() => this.guard(x, fn), ms);
      if (r.stopped) clearTimeout(t);
      else r.timers.add(t);
      return () => {
        clearTimeout(t);
        r.timers.delete(t);
      };
    };
    return {
      id,
      z,
      log: (m) => console.log(`[${id}] ${m}`),
      setting: <T extends number | boolean | string>(key: string) => x.values[key] as T,
      storage: {
        get<T>(key: string, fallback: T): T {
          const row = store.db.get('SELECT value FROM extension_storage WHERE ext = ? AND key = ?', id, key);
          return row ? (JSON.parse(String(row.value)) as T) : fallback;
        },
        set(key, value) {
          store.db.run(
            'INSERT OR REPLACE INTO extension_storage (ext, key, value) VALUES (?, ?, ?)',
            id,
            key,
            JSON.stringify(value),
          );
        },
        delete(key) {
          store.db.run('DELETE FROM extension_storage WHERE ext = ? AND key = ?', id, key);
        },
      },
      teams: () => store.teams(),
      people: () => store.people(),
      games: () => store.games(),
      matches: () => store.matches(),
      presence: () => this.services.presence(),
      publish(state) {
        if (JSON.stringify(state) === JSON.stringify(r.state)) return;
        r.state = structuredClone(state);
        if (!r.stopped) hub.touch();
      },
      publishAdmin(state) {
        if (JSON.stringify(state) === JSON.stringify(r.admin)) return;
        r.admin = structuredClone(state);
        if (!r.stopped) hub.touch();
      },
      publishTo(personId, state) {
        if (JSON.stringify(state) === JSON.stringify(r.personal.get(personId))) return;
        r.personal.set(personId, structuredClone(state));
        if (!r.stopped) hub.touch();
      },
      clearPersonal() {
        r.personal.clear();
        if (!r.stopped) hub.touch();
      },
      action(name, options, handler) {
        r.actions.set(name, {
          options: options as ActionOptions<unknown>,
          handler: handler as (i: unknown, c: Caller) => unknown,
        });
      },
      onChange: (fn) => void r.change.add(fn),
      onEvent: (fn) => void r.events.add(fn),
      setTimeout: (fn, ms) => timer('once', fn, ms),
      setInterval: (fn, ms) => timer('repeat', fn, ms),
      callout(text) {
        if (x.callout === text) return;
        x.callout = text;
        if (!r.stopped) hub.touch();
      },
      focusScreen() {
        screen.focus = { scene: `ext:${id}`, by: id };
        hub.touch();
      },
      releaseScreen() {
        if (screen.focus?.by === id) screen.focus = null;
        hub.touch();
      },
      celebrate: (text, color) => hub.emit({ name: 'celebrate', text, ...(color ? { color } : {}) }),
      finishMatch: (matchId, scores) => this.services.finishMatch(matchId, scores, x.manifest.name),
      adjustPoints(teamId, points, reason) {
        if (!Number.isFinite(points)) throw new Error('points must be a number');
        store.db.insert('adjustments', { team_id: teamId, points, reason, at: Date.now() });
        store.audit(x.manifest.name, 'points', `${points}: ${reason}`);
        hub.touch();
      },
    };
  }

  async act(id: string, name: string, input: unknown, caller: Caller): Promise<unknown> {
    const x = this.loaded.get(id);
    const action = x?.running?.actions.get(name);
    if (!x || !action) throw new UserError('Diese Funktion ist gerade nicht aktiv', 404);
    if (action.options.role === 'admin' && !caller.admin) throw new UserError('Nur für Admins', 403);
    if (action.options.role === 'guest' && !caller.person) {
      throw new UserError('Bitte zuerst ein Profil anlegen', 401);
    }
    const parsed = action.options.input.safeParse(input);
    if (!parsed.success) throw new UserError(describeIssue(parsed.error));
    try {
      return await action.handler(parsed.data, caller);
    } catch (e) {
      if (e instanceof UserError) throw e;
      // Extensions throw plain errors to reject input. Only programming errors count as failures.
      if (e instanceof Error && e.constructor === Error) throw new UserError(e.message);
      this.fail(x, e);
      throw new UserError('In der Erweiterung ist ein Fehler aufgetreten', 500);
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const x = this.need(id);
    x.enabled = enabled;
    this.persist(x);
    if (x.running) this.stop(x);
    if (enabled) await this.start(x);
    this.services.hub.touch();
  }

  async configure(id: string, values: Record<string, unknown>): Promise<void> {
    const x = this.need(id);
    for (const s of x.manifest.settings) {
      const v = values[s.key];
      if (v === undefined) continue;
      if (typeof v !== typeof s.default) throw new UserError(`Ungültiger Wert für ${s.label}`);
      if (typeof v === 'number' && !Number.isFinite(v)) throw new UserError(`Ungültiger Wert für ${s.label}`);
      if (s.type === 'select' && !s.options?.some((o) => o.value === v))
        throw new UserError(`Ungültiger Wert für ${s.label}`);
      x.values[s.key] = v as number | boolean | string;
    }
    this.persist(x);
    this.services.hub.touch();
  }

  private need(id: string): Loaded {
    const x = this.loaded.get(id);
    if (!x) throw new UserError('Erweiterung nicht gefunden', 404);
    return x;
  }

  private persist(x: Loaded): void {
    this.services.store.db.run(
      'INSERT OR REPLACE INTO extensions (id, enabled, settings) VALUES (?, ?, ?)',
      x.manifest.id,
      x.enabled ? 1 : 0,
      JSON.stringify(x.values),
    );
  }

  bundle(id: string) {
    return this.loaded.get(id)?.bundle ?? null;
  }

  list(): ExtensionInfo[] {
    return [...this.loaded.values()].map((x) => ({
      id: x.manifest.id,
      name: x.manifest.name,
      description: x.manifest.description,
      version: x.manifest.version,
      icon: x.manifest.icon,
      enabled: x.enabled && x.running !== null,
      error: x.error,
      pages: x.manifest.pages,
      settings: x.manifest.settings,
      values: x.values,
      bundle: x.bundle?.hash ?? null,
      callout: x.callout,
    }));
  }

  close(): void {
    for (const x of this.loaded.values()) if (x.running) this.stop(x);
  }
}

export function describeIssue(e: z.ZodError): string {
  const issue = e.issues[0];
  return issue
    ? `Ungültige Eingabe: ${issue.path.join('.') || 'Daten'} (${issue.message})`
    : 'Ungültige Eingabe';
}

/** Modules the web app already contains. Extensions share them instead of bundling a second React. */
const SHARED: Record<string, string> = {
  react: 'React',
  'react/jsx-runtime': 'jsx',
  '@lanton/web': 'sdk',
};

async function bundleWeb(dir: string): Promise<Loaded['bundle']> {
  const entry = join(dir, 'web.tsx');
  if (!existsSync(entry)) return null;
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    outdir: '/out',
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    minify: true,
    logLevel: 'silent',
    plugins: [
      {
        name: 'shared-modules',
        setup(b) {
          b.onResolve({ filter: /^(react|react\/jsx-runtime|@lanton\/web)$/ }, (a) => ({
            path: a.path,
            namespace: 'shared',
          }));
          b.onLoad({ filter: /.*/, namespace: 'shared' }, (a) => ({
            contents: `module.exports = window.__host.${SHARED[a.path]};`,
            loader: 'js',
          }));
        },
      },
    ],
  });
  const js = result.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? '';
  const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';
  const hash = createHash('sha256')
    .update(js + css)
    .digest('hex')
    .slice(0, 12);
  return { hash, js, css };
}
