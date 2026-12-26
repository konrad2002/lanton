import { randomInt } from 'node:crypto';
import type {
  Adjustment,
  Announcement,
  EarnedAchievement,
  Game,
  Match,
  Person,
  PlaySession,
  SceneConfig,
  ScheduleItem,
  Settings,
  Team,
} from '../shared/types.ts';
import { DAY, MINUTE } from '../shared/util.ts';
import { Db, type Param, type Row } from './db.ts';
import { awardPoints, leaderOf } from './scoring.ts';

/** An error whose message is meant for the user. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const CORE_SCENES: SceneConfig[] = [
  { id: 'score', enabled: true, seconds: 20 },
  { id: 'next', enabled: true, seconds: 15 },
  { id: 'playing', enabled: true, seconds: 15 },
  { id: 'people', enabled: true, seconds: 12 },
  { id: 'history', enabled: true, seconds: 15 },
  { id: 'toplist', enabled: true, seconds: 15 },
  { id: 'games', enabled: true, seconds: 15 },
  { id: 'achievements', enabled: true, seconds: 12 },
  { id: 'join', enabled: true, seconds: 10 },
];

const DEFAULTS: Settings = {
  eventName: 'LAN-Party',
  tagline: '',
  location: '',
  startsAt: null,
  endsAt: null,
  joinUrl: '',
  guestCanCreate: true,
  guestCanPickTeam: true,
  guestCanEditOwn: false,
  defaultPoints: 3,
  drawRule: 'split',
  mvpVoting: true,
  networkScan: true,
  steamPolling: true,
  scenes: CORE_SCENES,
};

/** A Steam session that has not been confirmed for this long counts as over. */
export const STALE_SESSION = 10 * MINUTE;

const num = (v: Row[string] | undefined) => (v === null || v === undefined ? null : Number(v));
const json = <T>(v: Row[string] | undefined) => JSON.parse(String(v)) as T;

export class Store {
  readonly db: Db;
  constructor(path: string) {
    this.db = new Db(path);
    if (!this.db.kv('seeded')) {
      this.db.tx(() => {
        this.db.insert('teams', { name: 'Team Rot', color: '#e5484d' });
        this.db.insert('teams', { name: 'Team Blau', color: '#3b82f6' });
        const starter: [string, Game['kind'], string, number | null][] = [
          ['Counter-Strike 2', 'pc', '🔫', 730],
          ['Minecraft', 'pc', '⛏️', null],
          ['Rocket League', 'pc', '🚗', 252950],
          ['Tischtennis', 'irl', '🏓', null],
          ['Quiz', 'quiz', '❓', null],
        ];
        for (const [name, kind, icon, app] of starter) {
          this.db.insert('games', { name, kind, icon, steam_app_id: app });
        }
        this.db.setKv('seeded', true);
      });
    }
  }

  // --- settings

  settings(): Settings {
    return { ...DEFAULTS, ...this.db.kv<Partial<Settings>>('settings') };
  }

  saveSettings(patch: Partial<Settings>): void {
    this.db.setKv('settings', { ...this.settings(), ...patch });
  }

  // --- reads

  teams(): Team[] {
    return this.db
      .all('SELECT * FROM teams ORDER BY id')
      .map((r) => ({ id: Number(r.id), name: String(r.name), color: String(r.color) }));
  }

  people(): Person[] {
    return this.db.all('SELECT * FROM people ORDER BY name COLLATE NOCASE').map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      nickname: r.nickname === null ? null : String(r.nickname),
      teamId: num(r.team_id),
      photo: r.photo === null ? null : `/photos/${r.photo}`,
      steamId: r.steam_id === null ? null : String(r.steam_id),
      days: json<string[]>(r.days),
    }));
  }

  person(id: number): Person {
    const p = this.people().find((x) => x.id === id);
    if (!p) throw new UserError('Person nicht gefunden', 404);
    return p;
  }

  games(): Game[] {
    return this.db.all('SELECT * FROM games ORDER BY name COLLATE NOCASE').map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      kind: r.kind as Game['kind'],
      icon: String(r.icon),
      steamAppId: num(r.steam_app_id),
      rules: String(r.rules),
    }));
  }

  matches(): Match[] {
    const players = Map.groupBy(this.db.all('SELECT * FROM match_players ORDER BY rowid'), (r) =>
      Number(r.match_id),
    );
    return this.db.all('SELECT * FROM matches ORDER BY COALESCE(scheduled_at, 9e15), id').map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      gameId: num(r.game_id),
      teamSize: Number(r.team_size),
      state: r.state as Match['state'],
      scheduledAt: num(r.scheduled_at),
      startedAt: num(r.started_at),
      finishedAt: num(r.finished_at),
      location: String(r.location),
      points: Number(r.points),
      bestOf: Number(r.best_of),
      note: String(r.note),
      scores: json(r.scores),
      winnerTeamId: num(r.winner_team_id),
      awarded: json(r.awarded),
      mvpId: num(r.mvp_id),
      players: (players.get(Number(r.id)) ?? []).map((p) => ({
        personId: Number(p.person_id),
        teamId: Number(p.team_id),
      })),
    }));
  }

  match(id: number): Match {
    const m = this.matches().find((x) => x.id === id);
    if (!m) throw new UserError('Match nicht gefunden', 404);
    return m;
  }

  adjustments(): Adjustment[] {
    return this.db.all('SELECT * FROM adjustments ORDER BY at').map((r) => ({
      id: Number(r.id),
      teamId: Number(r.team_id),
      points: Number(r.points),
      reason: String(r.reason),
      at: Number(r.at),
    }));
  }

  schedule(): ScheduleItem[] {
    return this.db.all('SELECT * FROM schedule ORDER BY at').map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      at: Number(r.at),
      minutes: num(r.minutes),
      location: String(r.location),
      icon: String(r.icon),
    }));
  }

  announcements(): Announcement[] {
    return this.db.all('SELECT * FROM announcements ORDER BY at DESC LIMIT 50').map((r) => ({
      id: Number(r.id),
      text: String(r.text),
      countdownTo: num(r.countdown_to),
      active: r.active === 1,
      at: Number(r.at),
    }));
  }

  sessions(now = Date.now()): PlaySession[] {
    return this.db.all('SELECT * FROM sessions ORDER BY started_at').map((r) => {
      const lastSeen = Number(r.last_seen);
      const stale = r.ended_at === null && r.source === 'steam' && now - lastSeen > STALE_SESSION;
      return {
        id: Number(r.id),
        personId: Number(r.person_id),
        name: String(r.name),
        appId: num(r.app_id),
        source: r.source as PlaySession['source'],
        startedAt: Number(r.started_at),
        endedAt: stale ? lastSeen : num(r.ended_at),
      };
    });
  }

  achievements(): EarnedAchievement[] {
    return this.db.all('SELECT * FROM achievements ORDER BY at DESC').map((r) => ({
      personId: Number(r.person_id),
      key: String(r.key),
      at: Number(r.at),
    }));
  }

  // --- people

  newLinkCode(): string {
    for (;;) {
      const code = String(randomInt(100000, 1000000));
      if (!this.db.get('SELECT 1 FROM people WHERE link_code = ?', code)) return code;
    }
  }

  savePerson(
    id: number | null,
    p: Partial<Omit<Person, 'id' | 'photo'>> & { photo?: string | null },
  ): number {
    const row: Record<string, Param> = {};
    if (p.name !== undefined) row.name = p.name;
    if (p.nickname !== undefined) row.nickname = p.nickname || null;
    if (p.teamId !== undefined) row.team_id = p.teamId;
    if (p.steamId !== undefined) row.steam_id = p.steamId || null;
    if (p.days !== undefined) row.days = JSON.stringify(p.days);
    if (p.photo !== undefined) row.photo = p.photo;
    if (typeof p.teamId === 'number' && !this.teams().some((t) => t.id === p.teamId)) {
      throw new UserError('Dieses Team gibt es nicht');
    }
    if (typeof p.steamId === 'string' && p.steamId) {
      const other = this.db.get('SELECT id, name FROM people WHERE steam_id = ?', p.steamId);
      if (other && other.id !== id)
        throw new UserError(`Dieses Steam-Profil gehört schon zu ${String(other.name)}`);
    }
    if (id === null) {
      return this.db.insert('people', {
        name: 'Unbekannt',
        ...row,
        link_code: this.newLinkCode(),
        created_at: Date.now(),
      });
    }
    this.person(id);
    this.db.update('people', id, row);
    return id;
  }

  // --- matches

  setLineup(matchId: number, players: { personId: number; teamId: number }[]): void {
    const m = this.match(matchId);
    const people = new Map(this.people().map((p) => [p.id, p]));
    const teams = new Set(this.teams().map((t) => t.id));
    const seen = new Set<number>();
    for (const p of players) {
      if (!people.has(p.personId) || !teams.has(p.teamId))
        throw new UserError('Unbekannte Person oder unbekanntes Team');
      if (seen.has(p.personId)) throw new UserError('Jede Person kann nur einmal mitspielen');
      seen.add(p.personId);
    }
    this.db.tx(() => {
      this.db.run('DELETE FROM match_players WHERE match_id = ?', m.id);
      for (const p of players) {
        this.db.run(
          'INSERT INTO match_players (match_id, person_id, team_id) VALUES (?, ?, ?)',
          m.id,
          p.personId,
          p.teamId,
        );
      }
    });
  }

  /** Whole-team matches without a chosen lineup get everybody who is on a team. */
  fillWholeTeam(matchId: number, present: (p: Person) => boolean): void {
    const m = this.match(matchId);
    if (m.teamSize !== 0 || m.players.length > 0) return;
    this.setLineup(
      m.id,
      this.people()
        .filter((p) => p.teamId !== null && present(p))
        .map((p) => ({ personId: p.id, teamId: p.teamId! })),
    );
  }

  setMatchState(matchId: number, state: Exclude<Match['state'], 'done'>): void {
    const m = this.match(matchId);
    const patch: Record<string, Param> = { state };
    if (state === 'live') patch.started_at = m.startedAt ?? Date.now();
    if (state === 'idea' || state === 'planned' || state === 'lineup') patch.started_at = null;
    if (m.state === 'done') {
      patch.finished_at = null;
      patch.winner_team_id = null;
      patch.awarded = '{}';
      patch.mvp_id = null;
    }
    this.db.update('matches', m.id, patch);
  }

  /** Enter or correct a result. `winner` undefined means: decide by score. */
  finishMatch(matchId: number, scores: Record<string, number>, winner?: number | null): Match {
    const m = this.match(matchId);
    const teamIds = this.teams().map((t) => t.id);
    if (winner !== undefined && winner !== null && !teamIds.includes(winner)) {
      throw new UserError('Dieses Team gibt es nicht');
    }
    const clean = Object.fromEntries(teamIds.map((id) => [id, scores[id] ?? 0]));
    const win = winner === undefined ? leaderOf(clean, teamIds) : winner;
    const now = Date.now();
    this.db.update('matches', m.id, {
      state: 'done',
      scores: JSON.stringify(clean),
      winner_team_id: win,
      awarded: JSON.stringify(awardPoints(m.points, win, teamIds, this.settings().drawRule)),
      started_at: m.startedAt ?? now,
      finished_at: m.finishedAt ?? now,
    });
    return this.match(m.id);
  }

  // --- MVP votes

  mvpVotes(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const r of this.db.all(
      'SELECT match_id, person_id, COUNT(*) n FROM mvp_votes GROUP BY match_id, person_id',
    )) {
      const m = String(r.match_id);
      out[m] ??= {};
      out[m][String(r.person_id)] = Number(r.n);
    }
    return out;
  }

  /** The person with the most votes. On a tie nobody, until another vote decides. */
  recountMvp(matchId: number): void {
    const votes = Object.entries(this.mvpVotes()[matchId] ?? {}).sort((a, b) => b[1] - a[1]);
    const best = votes[0] && votes[0][1] !== votes[1]?.[1] ? Number(votes[0][0]) : null;
    this.db.update('matches', matchId, { mvp_id: best });
  }

  // --- audit

  audit(who: string, action: string, detail: string): void {
    this.db.insert('audit', { at: Date.now(), who, action, detail: detail.slice(0, 200) });
    this.db.run('DELETE FROM audit WHERE at < ?', Date.now() - 30 * DAY);
  }
}
