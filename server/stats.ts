import type {
  Game,
  GameStat,
  Match,
  NowPlaying,
  Person,
  PersonStat,
  PlaySession,
  Stats,
} from '../shared/types.ts';
import { HOUR } from '../shared/util.ts';

interface Span {
  from: number;
  to: number;
}

const normalise = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Two entries are the same game if the Steam app id matches or, failing that, the name does. */
export function sameGame(s: { appId: number | null; name: string }, g: Game | undefined): boolean {
  if (!g) return false;
  if (s.appId !== null && g.steamAppId !== null) return s.appId === g.steamAppId;
  return normalise(s.name) === normalise(g.name);
}

const matchSpan = (m: Match, now: number): Span | null =>
  m.startedAt && (m.state === 'live' || m.state === 'done')
    ? { from: m.startedAt, to: m.finishedAt ?? now }
    : null;

/** The parts of a session that were played as part of a versus match. */
export function versusSpans(s: PlaySession, matches: Match[], games: Map<number, Game>, now: number): Span[] {
  const end = s.endedAt ?? now;
  const spans: Span[] = [];
  for (const m of matches) {
    const span = matchSpan(m, now);
    if (!span || m.gameId === null || !m.players.some((p) => p.personId === s.personId)) continue;
    if (!sameGame(s, games.get(m.gameId))) continue;
    const from = Math.max(span.from, s.startedAt);
    const to = Math.min(span.to, end);
    if (to > from) spans.push({ from, to });
  }
  spans.sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const sp of spans) {
    const last = merged.at(-1);
    if (last && sp.from <= last.to) last.to = Math.max(last.to, sp.to);
    else merged.push({ ...sp });
  }
  return merged;
}

export function nowPlaying(sessions: PlaySession[], matches: Match[], games: Game[]): NowPlaying[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  return sessions
    .filter((s) => s.endedAt === null)
    .map((s) => ({
      personId: s.personId,
      name: s.name,
      appId: s.appId,
      source: s.source,
      since: s.startedAt,
      matchId:
        matches.find(
          (m) =>
            m.state === 'live' &&
            m.gameId !== null &&
            m.players.some((p) => p.personId === s.personId) &&
            sameGame(s, byId.get(m.gameId)),
        )?.id ?? null,
    }));
}

const keyOf = (s: PlaySession) => (s.appId !== null ? `app:${s.appId}` : `name:${normalise(s.name)}`);

export function computeStats(
  people: Person[],
  games: Game[],
  matches: Match[],
  sessions: PlaySession[],
  now: number,
): Stats {
  const gameById = new Map(games.map((g) => [g.id, g]));
  const gameStats = new Map<string, GameStat & { ids: Set<number> }>();
  const perPerson = new Map<number, PersonStat & { byGame: Map<string, { name: string; ms: number }> }>();
  for (const p of people) {
    perPerson.set(p.id, {
      personId: p.id,
      funMs: 0,
      versusMs: 0,
      games: 0,
      topGame: null,
      longestMs: 0,
      longestGame: null,
      matches: 0,
      wins: 0,
      draws: 0,
      mvps: 0,
      pointsWon: 0,
      byGame: new Map(),
    });
  }

  const hours = new Map<number, number>();
  const edges: { at: number; d: number }[] = [];
  let totalFunMs = 0;
  let totalVersusMs = 0;

  for (const s of sessions) {
    const person = perPerson.get(s.personId);
    if (!person) continue;
    const end = s.endedAt ?? now;
    const length = Math.max(0, end - s.startedAt);
    const versus = versusSpans(s, matches, gameById, now).reduce((sum, x) => sum + x.to - x.from, 0);
    const fun = length - versus;
    totalFunMs += fun;
    totalVersusMs += versus;

    const key = keyOf(s);
    let g = gameStats.get(key);
    if (!g) {
      g = {
        key,
        name: s.name,
        appId: s.appId,
        funMs: 0,
        versusMs: 0,
        players: 0,
        sessions: 0,
        ids: new Set(),
      };
      gameStats.set(key, g);
    }
    g.funMs += fun;
    g.versusMs += versus;
    g.sessions += 1;
    g.ids.add(s.personId);

    person.funMs += fun;
    person.versusMs += versus;
    const own = person.byGame.get(key) ?? { name: s.name, ms: 0 };
    own.ms += length;
    person.byGame.set(key, own);
    if (length > person.longestMs) {
      person.longestMs = length;
      person.longestGame = s.name;
    }

    for (let h = Math.floor(s.startedAt / HOUR) * HOUR; h < end; h += HOUR) {
      const ms = Math.min(end, h + HOUR) - Math.max(s.startedAt, h);
      hours.set(h, (hours.get(h) ?? 0) + ms);
    }
    edges.push({ at: s.startedAt, d: 1 }, { at: end, d: -1 });
  }

  for (const m of matches) {
    if (m.state !== 'done') continue;
    for (const pl of m.players) {
      const p = perPerson.get(pl.personId);
      if (!p) continue;
      p.matches += 1;
      if (m.winnerTeamId === null) p.draws += 1;
      else if (m.winnerTeamId === pl.teamId) p.wins += 1;
      p.pointsWon += m.awarded[pl.teamId] ?? 0;
    }
    const mvp = m.mvpId === null ? undefined : perPerson.get(m.mvpId);
    if (mvp) mvp.mvps += 1;
  }

  edges.sort((a, b) => a.at - b.at || a.d - b.d);
  let current = 0;
  let peak: Stats['peak'] = null;
  for (const e of edges) {
    current += e.d;
    if (!peak || current > peak.players) peak = { at: e.at, players: current };
  }

  const filledHours: Stats['hours'] = [];
  if (hours.size > 0) {
    const first = Math.min(...hours.keys());
    const last = Math.max(...hours.keys());
    const from = Math.max(first, last - 14 * 24 * HOUR);
    for (let h = from; h <= last; h += HOUR) filledHours.push({ at: h, ms: hours.get(h) ?? 0 });
  }

  return {
    totalFunMs,
    totalVersusMs,
    games: [...gameStats.values()]
      .map(({ ids, ...g }) => ({ ...g, players: ids.size }))
      .sort((a, b) => b.funMs + b.versusMs - (a.funMs + a.versusMs)),
    people: [...perPerson.values()].map(({ byGame, ...p }) => ({
      ...p,
      games: byGame.size,
      topGame: [...byGame.values()].sort((a, b) => b.ms - a.ms)[0]?.name ?? null,
    })),
    duos: computeDuos(sessions, now),
    hours: filledHours,
    peak,
  };
}

function computeDuos(sessions: PlaySession[], now: number): Stats['duos'] {
  const byGame = Map.groupBy(sessions, keyOf);
  const pairs = new Map<string, { a: number; b: number; ms: number; games: Map<string, number> }>();
  for (const list of byGame.values()) {
    const sorted = [...list].sort((x, y) => x.startedAt - y.startedAt);
    for (let i = 0; i < sorted.length; i++) {
      const x = sorted[i]!;
      const xEnd = x.endedAt ?? now;
      for (let j = i + 1; j < sorted.length; j++) {
        const y = sorted[j]!;
        if (y.startedAt >= xEnd) break;
        if (y.personId === x.personId) continue;
        const ms = Math.min(xEnd, y.endedAt ?? now) - y.startedAt;
        if (ms <= 0) continue;
        const a = Math.min(x.personId, y.personId);
        const b = Math.max(x.personId, y.personId);
        const pair = pairs.get(`${a}-${b}`) ?? { a, b, ms: 0, games: new Map() };
        pair.ms += ms;
        pair.games.set(x.name, (pair.games.get(x.name) ?? 0) + ms);
        pairs.set(`${a}-${b}`, pair);
      }
    }
  }
  return [...pairs.values()]
    .sort((x, y) => y.ms - x.ms)
    .slice(0, 5)
    .map((p) => ({
      a: p.a,
      b: p.b,
      ms: p.ms,
      game: [...p.games].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '',
    }));
}
