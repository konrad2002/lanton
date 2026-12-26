import type { Person } from '../shared/types.ts';
import { HOUR } from '../shared/util.ts';
import { STALE_SESSION, type Store, UserError } from './store.ts';

const API = 'https://api.steampowered.com';

export interface SteamProfile {
  steamId: string;
  name: string;
  avatar: string | null;
  /** Steam online state, 0 is offline or hidden. */
  state: number;
  game: { name: string; appId: number | null } | null;
  visible: boolean;
}

export interface SteamSource {
  profiles(ids: string[]): Promise<SteamProfile[]>;
  /** null when the profile hides its games. */
  owned(id: string): Promise<{ appId: number; name: string; minutes: number }[] | null>;
  resolveVanity(name: string): Promise<string | null>;
}

/** Errors never contain the URL, because the URL contains the API key. */
export class SteamApi implements SteamSource {
  private key: () => string | null;
  constructor(key: () => string | null) {
    this.key = key;
  }

  private async call<T>(path: string, params: Record<string, string>): Promise<T> {
    const key = this.key();
    if (!key) throw new Error('Kein Steam-API-Schlüssel hinterlegt');
    let res: Response;
    try {
      res = await fetch(`${API}/${path}?${new URLSearchParams({ key, ...params })}`, {
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error('Steam ist nicht erreichbar');
    }
    if (res.status === 401 || res.status === 403)
      throw new Error('Steam lehnt den API-Schlüssel oder die Anfrage ab');
    if (res.status === 429) throw new Error('Zu viele Anfragen an Steam');
    if (!res.ok) throw new Error(`Steam antwortet mit Fehler ${res.status}`);
    try {
      return (await res.json()) as T;
    } catch {
      throw new Error('Steam hat eine unlesbare Antwort geschickt');
    }
  }

  async profiles(ids: string[]): Promise<SteamProfile[]> {
    const out: SteamProfile[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const data = await this.call<{ response?: { players?: Record<string, string | number>[] } }>(
        'ISteamUser/GetPlayerSummaries/v2/',
        { steamids: ids.slice(i, i + 100).join(',') },
      );
      if (!Array.isArray(data.response?.players))
        throw new Error('Steam hat eine unerwartete Antwort geschickt');
      for (const p of data.response.players) {
        const appId = Number(p.gameid);
        out.push({
          steamId: String(p.steamid),
          name: String(p.personaname ?? ''),
          avatar: typeof p.avatarfull === 'string' ? p.avatarfull : null,
          state: Number(p.personastate ?? 0),
          // Games added by hand have a name but an id far outside the normal range.
          game: p.gameextrainfo
            ? {
                name: String(p.gameextrainfo),
                appId: Number.isSafeInteger(appId) && appId > 0 && appId < 2 ** 31 ? appId : null,
              }
            : null,
          visible: Number(p.communityvisibilitystate) === 3,
        });
      }
    }
    return out;
  }

  async owned(id: string) {
    const data = await this.call<{
      response?: { games?: { appid: number; name?: string; playtime_forever?: number }[] };
    }>('IPlayerService/GetOwnedGames/v1/', {
      steamid: id,
      include_appinfo: '1',
      include_played_free_games: '1',
    });
    if (!data.response?.games) return null;
    return data.response.games.map((g) => ({
      appId: g.appid,
      name: g.name ?? `App ${g.appid}`,
      minutes: g.playtime_forever ?? 0,
    }));
  }

  async resolveVanity(name: string): Promise<string | null> {
    const data = await this.call<{ response?: { steamid?: string } }>('ISteamUser/ResolveVanityURL/v1/', {
      vanityurl: name,
    });
    return data.response?.steamid ?? null;
  }
}

/** Accepts a 17-digit id, a profile link, a custom link or just the custom name. */
export function parseSteamInput(input: string): { id: string } | { vanity: string } | null {
  const text = input.trim();
  if (!text) return null;
  const id = text.match(/(?:^|\/profiles\/)(7656119\d{10})(?:\/|$|\?)/);
  if (id) return { id: id[1]! };
  const vanity = text.match(/steamcommunity\.com\/id\/([\w-]{2,64})/) ?? text.match(/^([\w-]{2,64})$/);
  return vanity ? { vanity: vanity[1]! } : null;
}

export class SteamTracker {
  lastOk: number | null = null;
  error: string | null = null;
  readonly hidden = new Set<number>();
  /** People Steam reports as online, idle or in a game. */
  readonly active = new Set<number>();
  private ownedAt = new Map<string, number>();
  private avatarTried = new Set<string>();
  private busy = false;
  private store: Store;
  private source: SteamSource;
  private saveAvatar: (person: Person, url: string) => Promise<void>;

  constructor(
    store: Store,
    source: SteamSource,
    saveAvatar: (person: Person, url: string) => Promise<void> = async () => {},
  ) {
    this.store = store;
    this.source = source;
    this.saveAvatar = saveAvatar;
  }

  async resolve(input: string): Promise<string> {
    const parsed = parseSteamInput(input);
    if (!parsed) throw new UserError('Das ist kein gültiger Steam-Link');
    if ('id' in parsed) return parsed.id;
    let id: string | null;
    try {
      id = await this.source.resolveVanity(parsed.vanity);
    } catch (e) {
      throw new UserError(
        `${(e as Error).message}. Versuche es mit der 17-stelligen Steam-ID oder lass das Feld leer.`,
      );
    }
    if (!id) throw new UserError(`Steam kennt kein Profil namens „${parsed.vanity}“`);
    return id;
  }

  /** One round: ask Steam once for everybody and update the sessions. Returns false on failure. */
  async poll(now = Date.now()): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const people = this.store.people().filter((p) => p.steamId);
      if (people.length === 0) return true;
      const profiles = new Map(
        (await this.source.profiles(people.map((p) => p.steamId!))).map((p) => [p.steamId, p]),
      );
      this.active.clear();
      this.store.db.tx(() => {
        for (const person of people) {
          const profile = profiles.get(person.steamId!);
          if (profile && profile.state > 0) this.active.add(person.id);
          this.track(person.id, profile?.game ?? null, now);
          if (profile && !profile.visible) this.hidden.add(person.id);
        }
      });
      this.lastOk = now;
      this.error = null;
      await this.details(people, profiles, now);
      return true;
    } catch (e) {
      this.error = (e as Error).message;
      return false;
    } finally {
      this.busy = false;
    }
  }

  private track(personId: number, game: SteamProfile['game'], now: number): void {
    const { db } = this.store;
    const open = db.get(
      "SELECT * FROM sessions WHERE person_id = ? AND ended_at IS NULL AND source = 'steam'",
      personId,
    );
    if (open) {
      const lastSeen = Number(open.last_seen);
      const gap = now - lastSeen > STALE_SESSION;
      const same =
        game !== null &&
        game.name === open.name &&
        game.appId === (open.app_id === null ? null : Number(open.app_id));
      if (same && !gap) {
        db.run('UPDATE sessions SET last_seen = ? WHERE id = ?', now, Number(open.id));
        return;
      }
      // After an outage we only count what was actually seen.
      db.run('UPDATE sessions SET ended_at = ? WHERE id = ?', gap ? lastSeen : now, Number(open.id));
    }
    if (game) {
      this.endManual(personId, now);
      db.insert('sessions', {
        person_id: personId,
        name: game.name,
        app_id: game.appId,
        source: 'steam',
        started_at: now,
        ended_at: null,
        last_seen: now,
      });
    }
  }

  startManual(personId: number, name: string, appId: number | null, now = Date.now()): void {
    this.endManual(personId, now);
    this.store.db.insert('sessions', {
      person_id: personId,
      name,
      app_id: appId,
      source: 'manual',
      started_at: now,
      ended_at: null,
      last_seen: now,
    });
  }

  endManual(personId: number, now = Date.now()): void {
    this.store.db.run(
      "UPDATE sessions SET ended_at = ? WHERE person_id = ? AND ended_at IS NULL AND source = 'manual'",
      now,
      personId,
    );
  }

  /** Slow extras, spread out: game libraries and missing photos. Failures here are not important. */
  private async details(people: Person[], profiles: Map<string, SteamProfile>, now: number): Promise<void> {
    const due = people.filter((p) => now - (this.ownedAt.get(p.steamId!) ?? 0) > 6 * HOUR).slice(0, 4);
    for (const p of due) {
      this.ownedAt.set(p.steamId!, now);
      try {
        const games = await this.source.owned(p.steamId!);
        if (games === null) {
          this.hidden.add(p.id);
          continue;
        }
        if (profiles.get(p.steamId!)?.visible) this.hidden.delete(p.id);
        this.store.db.tx(() => {
          this.store.db.run('DELETE FROM owned_games WHERE person_id = ?', p.id);
          for (const g of games) {
            this.store.db.run(
              'INSERT OR REPLACE INTO owned_games (person_id, app_id, name, minutes) VALUES (?, ?, ?, ?)',
              p.id,
              g.appId,
              g.name,
              g.minutes,
            );
          }
        });
      } catch {
        // try again in the next long interval
      }
    }
    for (const p of people) {
      const url = profiles.get(p.steamId!)?.avatar;
      if (p.photo || !url || this.avatarTried.has(p.steamId!)) continue;
      this.avatarTried.add(p.steamId!);
      await this.saveAvatar(p, url).catch(() => {});
    }
  }

  forget(person: Person): void {
    this.hidden.delete(person.id);
    this.active.delete(person.id);
    if (person.steamId) {
      this.ownedAt.delete(person.steamId);
      this.avatarTried.delete(person.steamId);
    }
  }

  /** Games that several of the given people own, best covered first. */
  shared(personIds: number[]): { appId: number; name: string; owners: number[]; minutes: number }[] {
    const wanted = new Set(personIds);
    const games = new Map<number, { appId: number; name: string; owners: number[]; minutes: number }>();
    for (const r of this.store.db.all('SELECT * FROM owned_games')) {
      if (!wanted.has(Number(r.person_id))) continue;
      const appId = Number(r.app_id);
      const g = games.get(appId) ?? { appId, name: String(r.name), owners: [], minutes: 0 };
      g.owners.push(Number(r.person_id));
      g.minutes += Number(r.minutes);
      games.set(appId, g);
    }
    return [...games.values()]
      .filter((g) => g.owners.length > 1)
      .sort((a, b) => b.owners.length - a.owners.length || b.minutes - a.minutes)
      .slice(0, 60);
  }
}

/** Simulated Steam for development and demos. Everybody changes games now and then. */
export class FakeSteam implements SteamSource {
  private games = [
    { name: 'Counter-Strike 2', appId: 730 },
    { name: 'Rocket League', appId: 252950 },
    { name: 'Age of Empires II: Definitive Edition', appId: 813780 },
    { name: 'Left 4 Dead 2', appId: 550 },
    { name: 'Factorio', appId: 427520 },
  ];
  private current = new Map<string, number>();

  async profiles(ids: string[]): Promise<SteamProfile[]> {
    return ids.map((steamId, i) => {
      if (!this.current.has(steamId) || Math.random() < 0.05) {
        this.current.set(steamId, Math.floor(Math.random() * (this.games.length + 2)));
      }
      return {
        steamId,
        name: `Spieler ${i}`,
        avatar: null,
        state: 1,
        game: this.games[this.current.get(steamId)!] ?? null,
        visible: true,
      };
    });
  }

  async owned(id: string) {
    return this.games
      .filter((_, i) => (Number(id.at(-1)) + i) % 4 !== 0)
      .map((g) => ({ ...g, minutes: 600 }));
  }

  async resolveVanity(): Promise<string | null> {
    return `7656119${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
  }
}
