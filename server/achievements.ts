import type { EarnedAchievement, Game, Match, PlaySession } from '../shared/types.ts';
import { HOUR } from '../shared/util.ts';

/** True if [from, to) touches the local clock window [startHour, endHour) on any day. */
function touchesHours(from: number, to: number, startHour: number, endHour: number): number | null {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 20 && d.getTime() < to; i++) {
    const a = new Date(d).setHours(startHour);
    const b = new Date(d).setHours(endHour);
    const hit = Math.max(a, from);
    if (hit < Math.min(b, to)) return hit;
    d.setDate(d.getDate() + 1);
  }
  return null;
}

/** Everything earned so far. The caller stores what is new, so achievements are never taken away. */
export function earned(
  matches: Match[],
  games: Game[],
  sessions: PlaySession[],
  now: number,
): EarnedAchievement[] {
  const out = new Map<string, EarnedAchievement>();
  const give = (personId: number, key: string, at: number) => {
    const id = `${personId}:${key}`;
    if (!out.has(id)) out.set(id, { personId, key, at });
  };
  const kind = new Map(games.map((g) => [g.id, g.kind]));

  const done = matches
    .filter((m) => m.state === 'done')
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
  const streak = new Map<number, number>();
  const played = new Map<number, number>();
  const variety = new Map<number, Set<number>>();
  let firstWin = true;
  for (const m of done) {
    const at = m.finishedAt ?? now;
    for (const p of m.players) {
      const won = m.winnerTeamId === p.teamId;
      const run = won ? (streak.get(p.personId) ?? 0) + 1 : 0;
      streak.set(p.personId, run);
      if (run >= 3) give(p.personId, 'streak-3', at);
      const n = (played.get(p.personId) ?? 0) + 1;
      played.set(p.personId, n);
      if (n >= 5) give(p.personId, 'workhorse', at);
      if (m.gameId !== null) {
        const set = variety.get(p.personId) ?? new Set();
        set.add(m.gameId);
        variety.set(p.personId, set);
        if (set.size >= 3) give(p.personId, 'all-rounder', at);
        if (won && kind.get(m.gameId) === 'irl') give(p.personId, 'offline-hero', at);
      }
      if (won && firstWin) give(p.personId, 'first-blood', at);
    }
    if (m.winnerTeamId !== null) firstWin = false;
    if (m.mvpId !== null) give(m.mvpId, 'mvp', at);
  }

  const total = new Map<number, number>();
  const names = new Map<number, Set<string>>();
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const end = s.endedAt ?? now;
    const length = end - s.startedAt;
    if (length < 5 * 60_000) continue;
    const night = touchesHours(s.startedAt, end, 3, 5);
    if (night !== null) give(s.personId, 'night-owl', night);
    const h = new Date(s.startedAt).getHours();
    if (h >= 6 && h < 8) give(s.personId, 'early-bird', s.startedAt);
    if (length >= 3 * HOUR) give(s.personId, 'marathon', s.startedAt + 3 * HOUR);
    const set = names.get(s.personId) ?? new Set();
    set.add(s.name);
    names.set(s.personId, set);
    if (set.size >= 5) give(s.personId, 'explorer', end);
    const before = total.get(s.personId) ?? 0;
    total.set(s.personId, before + length);
    if (before + length >= 10 * HOUR) give(s.personId, 'ten-hours', s.startedAt + 10 * HOUR - before);

    const others = sessions.filter(
      (o) => o.name === s.name && o.startedAt <= s.startedAt && (o.endedAt ?? now) > s.startedAt,
    );
    const ids = new Set(others.map((o) => o.personId));
    if (ids.size >= 5) for (const id of ids) give(id, 'party', s.startedAt);
  }
  return [...out.values()];
}
