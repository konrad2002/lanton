import type { NowPlaying, Presence, PresenceVia } from '../shared/types.ts';
import { MINUTE } from '../shared/util.ts';
import type { Hub } from './hub.ts';
import type { NetworkWatcher } from './network.ts';
import type { Store } from './store.ts';

/** Short gaps such as a page reload do not count as leaving. */
const ONLINE_GRACE = MINUTE;
/** Sleeping phones often do not answer for a few minutes. */
const IDLE_GRACE = 6 * MINUTE;

interface Memory {
  online: number;
  idle: number;
  status: Presence['status'];
  since: number | null;
}

/** Combines open pages, devices on the network, Steam and the admin's word into one status per person. */
export class PresenceTracker {
  current: Record<string, Presence> = {};
  /** Hardware addresses currently on the network. */
  macs = new Map<string, string>();
  private memory = new Map<number, Memory>();
  private store: Store;
  private hub: Hub;
  private steamActive: ReadonlySet<number>;

  constructor(store: Store, hub: Hub, steamActive: ReadonlySet<number>) {
    this.store = store;
    this.hub = hub;
    this.steamActive = steamActive;
  }

  scan(network: NetworkWatcher): void {
    const now = Date.now();
    this.macs = new Map(network.read().map((n) => [n.mac, n.ip]));
    const targets = new Set<string>();
    for (const d of this.store.db.all('SELECT id, mac, ip FROM devices')) {
      const ip = d.mac === null ? undefined : this.macs.get(String(d.mac));
      if (ip) {
        this.store.db.run('UPDATE devices SET last_seen = ?, ip = ? WHERE id = ?', now, ip, Number(d.id));
        targets.add(ip);
      } else if (d.ip !== null) targets.add(String(d.ip));
    }
    // The answers are read at the start of the next scan.
    network.probe([...targets].filter((ip) => ip.includes('.') && !ip.startsWith('127.')));
  }

  update(playing: NowPlaying[], now = Date.now()): void {
    const pages = new Map<number, boolean>();
    for (const c of this.hub.clients) {
      if (c.personId !== null) pages.set(c.personId, (pages.get(c.personId) ?? false) || c.visible);
    }
    const onNetwork = new Set(
      this.store.db
        .all('SELECT person_id, mac FROM devices WHERE mac IS NOT NULL')
        .filter((d) => this.macs.has(String(d.mac)))
        .map((d) => Number(d.person_id)),
    );
    const inGame = new Set(playing.map((p) => p.personId));
    const next: Record<string, Presence> = {};
    for (const row of this.store.db.all('SELECT id, override FROM people')) {
      const id = Number(row.id);
      const via: PresenceVia[] = [];
      if (pages.has(id)) via.push('page');
      if (onNetwork.has(id)) via.push('network');
      if (this.steamActive.has(id)) via.push('steam');
      if (row.override) via.push('manual');

      const m = this.memory.get(id) ?? { online: 0, idle: 0, status: 'offline', since: null };
      const active =
        pages.get(id) === true || inGame.has(id) || (onNetwork.has(id) && this.steamActive.has(id));
      if (active) m.online = now;
      if (active || pages.has(id) || onNetwork.has(id) || this.steamActive.has(id)) m.idle = now;

      let status: Presence['status'] = 'offline';
      if (row.override === 'here') status = active ? 'online' : 'idle';
      else if (row.override === 'gone') status = 'offline';
      else if (m.online && now - m.online < ONLINE_GRACE) status = 'online';
      else if (m.idle && now - m.idle < IDLE_GRACE) status = 'idle';
      if (status !== m.status) {
        m.status = status;
        m.since = now;
      }
      this.memory.set(id, m);
      next[id] = { status, via, since: m.since };
    }
    this.current = next;
  }
}
