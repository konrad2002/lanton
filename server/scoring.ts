import type { Adjustment, Match, Score, ScoreEntry, Settings, Team } from '../shared/types.ts';

/** Points per team for a finished match. A null winner is a draw. */
export function awardPoints(
  points: number,
  winnerTeamId: number | null,
  teamIds: number[],
  drawRule: Settings['drawRule'],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of teamIds) {
    if (winnerTeamId === null) {
      out[id] = drawRule === 'none' ? 0 : drawRule === 'full' ? points : points / teamIds.length;
    } else {
      out[id] = id === winnerTeamId ? points : 0;
    }
  }
  return out;
}

/** Winner by score, or null when the best score is shared. */
export function leaderOf(scores: Record<string, number>, teamIds: number[]): number | null {
  if (teamIds.length === 0) return null;
  const sorted = teamIds.map((id) => ({ id, s: scores[id] ?? 0 })).sort((a, b) => b.s - a.s);
  const [first, second] = sorted;
  if (!first) return null;
  return second && second.s === first.s ? null : first.id;
}

/** The team score is always derived from results, so corrections can never leave it out of sync. */
export function computeScore(teams: Team[], matches: Match[], adjustments: Adjustment[]): Score {
  const totals: Record<string, number> = {};
  const wins: Record<string, number> = {};
  for (const t of teams) {
    totals[t.id] = 0;
    wins[t.id] = 0;
  }
  const events: Omit<ScoreEntry, 'totals'>[] = [];
  let open = 0;
  for (const m of matches) {
    if (m.state === 'done') {
      events.push({ at: m.finishedAt ?? 0, label: m.title, matchId: m.id, delta: m.awarded });
      if (m.winnerTeamId !== null && m.winnerTeamId in wins) wins[m.winnerTeamId]! += 1;
    } else if (m.state === 'planned' || m.state === 'lineup' || m.state === 'live') {
      open += m.points;
    }
  }
  for (const a of adjustments) {
    events.push({ at: a.at, label: a.reason, matchId: null, delta: { [a.teamId]: a.points } });
  }
  events.sort((a, b) => a.at - b.at);
  const history = events.map((e) => {
    for (const [id, d] of Object.entries(e.delta)) if (id in totals) totals[id]! += d;
    return { ...e, totals: { ...totals } };
  });
  return { totals, wins, history, open };
}
