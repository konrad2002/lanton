import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DAY } from '../shared/util.ts';
import { type Store, UserError } from './store.ts';

export const ADMIN_COOKIE = 'lp_admin';
export const DEVICE_COOKIE = 'lp_device';
const ADMIN_TTL = 14 * DAY;

export const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');

export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function setCookie(reply: FastifyReply, name: string, value: string | null, maxAgeMs: number): void {
  const age = value === null ? 0 : Math.floor(maxAgeMs / 1000);
  reply.header('set-cookie', `${name}=${value ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`);
}

/** Admin password (scrypt) and logins. Only hashes of tokens are stored. */
export class AdminAuth {
  private store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  setPassword(password: string): void {
    const salt = randomBytes(16);
    this.store.db.tx(() => {
      this.store.db.setKv('admin', {
        salt: salt.toString('hex'),
        hash: scryptSync(password, salt, 32).toString('hex'),
      });
      this.store.db.run('DELETE FROM admin_sessions');
    });
  }

  hasPassword(): boolean {
    return this.store.db.kv('admin') !== undefined;
  }

  check(password: string): boolean {
    const saved = this.store.db.kv<{ salt: string; hash: string }>('admin');
    if (!saved) return false;
    return timingSafeEqual(
      scryptSync(password, Buffer.from(saved.salt, 'hex'), 32),
      Buffer.from(saved.hash, 'hex'),
    );
  }

  login(): string {
    const token = newToken();
    this.store.db.run('DELETE FROM admin_sessions WHERE created_at < ?', Date.now() - ADMIN_TTL);
    this.store.db.run(
      'INSERT INTO admin_sessions (token_hash, created_at) VALUES (?, ?)',
      hash(token),
      Date.now(),
    );
    return token;
  }

  logout(token: string): void {
    this.store.db.run('DELETE FROM admin_sessions WHERE token_hash = ?', hash(token));
  }

  isAdmin(cookies: string | undefined): boolean {
    const token = readCookie(cookies, ADMIN_COOKIE);
    if (!token) return false;
    const row = this.store.db.get('SELECT created_at FROM admin_sessions WHERE token_hash = ?', hash(token));
    return row !== undefined && Date.now() - Number(row.created_at) < ADMIN_TTL;
  }

  device(cookies: string | undefined): { id: number; personId: number } | null {
    const token = readCookie(cookies, DEVICE_COOKIE);
    if (!token) return null;
    const row = this.store.db.get('SELECT id, person_id FROM devices WHERE token_hash = ?', hash(token));
    return row ? { id: Number(row.id), personId: Number(row.person_id) } : null;
  }
}

/** Slows down guessing of passwords and link codes. */
export class RateLimit {
  private hits = new Map<string, number[]>();
  private max: number;
  private windowMs: number;
  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  hit(key: string): void {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) throw new UserError('Zu viele Versuche, bitte kurz warten', 429);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) this.hits.clear();
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}

export function deviceLabel(req: FastifyRequest): string {
  const ua = req.headers['user-agent'] ?? '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android-Handy' : 'Android-Tablet';
  if (/Windows/.test(ua)) return 'Windows-PC';
  if (/Mac OS/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux-PC';
  return 'Gerät';
}
