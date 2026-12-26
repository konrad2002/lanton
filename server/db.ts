import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Append only. Each entry runs once, in order, tracked by user_version. */
const MIGRATIONS = [
  `
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
  CREATE TABLE people (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, nickname TEXT,
    team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
    photo TEXT, steam_id TEXT, days TEXT NOT NULL DEFAULT '[]',
    link_code TEXT NOT NULL, override TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE devices (
    id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE, label TEXT NOT NULL, mac TEXT, ip TEXT,
    last_seen INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX devices_mac ON devices(mac);
  CREATE TABLE games (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, icon TEXT NOT NULL,
    steam_app_id INTEGER, rules TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE matches (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL,
    game_id INTEGER REFERENCES games(id) ON DELETE SET NULL,
    team_size INTEGER NOT NULL, state TEXT NOT NULL,
    scheduled_at INTEGER, started_at INTEGER, finished_at INTEGER,
    location TEXT NOT NULL DEFAULT '', points REAL NOT NULL, best_of INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '', scores TEXT NOT NULL DEFAULT '{}',
    winner_team_id INTEGER, awarded TEXT NOT NULL DEFAULT '{}',
    mvp_id INTEGER REFERENCES people(id) ON DELETE SET NULL
  );
  CREATE TABLE match_players (
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    PRIMARY KEY (match_id, person_id)
  );
  CREATE TABLE mvp_votes (
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    voter_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (match_id, voter_id)
  );
  CREATE TABLE adjustments (
    id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    points REAL NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL
  );
  CREATE TABLE schedule (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL, minutes INTEGER,
    location TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE announcements (
    id INTEGER PRIMARY KEY, text TEXT NOT NULL, countdown_to INTEGER,
    active INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    name TEXT NOT NULL, app_id INTEGER, source TEXT NOT NULL,
    started_at INTEGER NOT NULL, ended_at INTEGER, last_seen INTEGER NOT NULL
  );
  CREATE INDEX sessions_open ON sessions(person_id) WHERE ended_at IS NULL;
  CREATE TABLE achievements (
    person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person_id, key)
  );
  CREATE TABLE owned_games (
    person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    app_id INTEGER NOT NULL, name TEXT NOT NULL, minutes INTEGER NOT NULL,
    PRIMARY KEY (person_id, app_id)
  );
  CREATE TABLE audit (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL,
    action TEXT NOT NULL, detail TEXT NOT NULL
  );
  CREATE TABLE extensions (
    id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, settings TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE extension_storage (
    ext TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (ext, key)
  );
  CREATE TABLE admin_sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
  `,
];

export type Row = Record<string, string | number | null>;
export type Param = string | number | null;

/** Thin wrapper with cached statements and nestable transactions. */
export class Db {
  readonly raw: DatabaseSync;
  /** Counts writes, so the backup job can skip quiet periods. */
  writes = 0;
  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  private depth = 0;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;',
    );
    const row = this.raw.prepare('PRAGMA user_version').get() as { user_version: number };
    if (row.user_version > MIGRATIONS.length) {
      throw new Error(
        `Database is from a newer version (${row.user_version}), this one knows ${MIGRATIONS.length}`,
      );
    }
    for (let v = row.user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]!);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  private stmt(sql: string) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  all(sql: string, ...params: Param[]): Row[] {
    return this.stmt(sql).all(...params) as Row[];
  }

  get(sql: string, ...params: Param[]): Row | undefined {
    return this.stmt(sql).get(...params) as Row | undefined;
  }

  run(sql: string, ...params: Param[]): { id: number; changes: number } {
    this.writes++;
    const r = this.stmt(sql).run(...params);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  insert(table: string, values: Record<string, Param>): number {
    const keys = Object.keys(values);
    const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
    return this.run(sql, ...Object.values(values)).id;
  }

  update(table: string, id: number, values: Record<string, Param>): number {
    const keys = Object.keys(values);
    if (keys.length === 0) return 0;
    const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
    return this.run(sql, ...Object.values(values), id).changes;
  }

  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth--;
    }
  }

  kv<T>(key: string): T | undefined {
    const row = this.get('SELECT value FROM kv WHERE key = ?', key);
    return row ? (JSON.parse(String(row.value)) as T) : undefined;
  }

  setKv(key: string, value: unknown): void {
    this.run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, JSON.stringify(value));
  }

  close(): void {
    this.cache.clear();
    this.raw.close();
  }
}
