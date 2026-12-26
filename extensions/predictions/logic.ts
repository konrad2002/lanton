import type { Match } from '@lanton/server';

/** match id -> person id -> team id, 0 stands for a draw */
export type Tips = Record<string, Record<string, number>>;

export const canTip = (m: Pick<Match, 'state'>) => m.state === 'planned' || m.state === 'lineup';

/** The fewer people were right, the more a tip is worth, up to five times the base value. */
export function payout(base: number, tips: number, right: number): number {
  return right === 0 ? 0 : Math.round(base * Math.min(5, tips / right));
}

export function ranking(matches: Match[], tips: Tips, base: number) {
  const table = new Map<number, { personId: number; points: number; right: number; total: number }>();
  for (const m of matches) {
    const entries = Object.entries(tips[m.id] ?? {});
    if (m.state !== 'done') continue;
    const result = m.winnerTeamId ?? 0;
    const right = entries.filter(([, t]) => t === result).length;
    for (const [id, tip] of entries) {
      const row = table.get(Number(id)) ?? { personId: Number(id), points: 0, right: 0, total: 0 };
      row.total += 1;
      if (tip === result) {
        row.right += 1;
        row.points += payout(base, entries.length, right);
      }
      table.set(Number(id), row);
    }
  }
  return [...table.values()].sort((a, b) => b.points - a.points || b.right - a.right || a.total - b.total);
}
