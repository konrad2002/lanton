export interface Slot {
  /** Index of the entry, null while unknown. */
  a: number | null;
  b: number | null;
  winner: number | null;
}
export interface Tournament {
  id: number;
  title: string;
  /** Person ids of each entry. */
  entries: number[][];
  rounds: Slot[][];
}

/** Seeds are placed so that free passes are spread out and nobody meets an empty pair. */
function seeding(size: number): number[] {
  let order = [0];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n - 1 - s]);
  }
  return order;
}

export function createRounds(entries: number): Slot[][] {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, entries)));
  const order = seeding(size).map((s) => (s < entries ? s : null));
  const rounds: Slot[][] = [];
  for (let n = size / 2; n >= 1; n /= 2) {
    rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, winner: null })));
  }
  rounds[0]!.forEach((slot, i) => {
    slot.a = order[i * 2]!;
    slot.b = order[i * 2 + 1]!;
  });
  // Whoever has no opponent in the first round moves on right away.
  rounds[0]!.forEach((slot, i) => {
    if (slot.a === null || slot.b === null) setWinner(rounds, 0, i, slot.a ?? slot.b);
  });
  return rounds;
}

/** Sets or changes a winner. Later results that depended on the old one are cleared. */
export function setWinner(rounds: Slot[][], round: number, index: number, winner: number | null): void {
  const slot = rounds[round]![index]!;
  if (slot.winner === winner) return;
  slot.winner = winner;
  const next = rounds[round + 1]?.[Math.floor(index / 2)];
  if (!next) return;
  if (index % 2 === 0) next.a = winner;
  else next.b = winner;
  setWinner(rounds, round + 1, Math.floor(index / 2), null);
}

export const roundName = (left: number) =>
  left === 1
    ? 'Finale'
    : left === 2
      ? 'Halbfinale'
      : left === 4
        ? 'Viertelfinale'
        : `Runde der letzten ${left * 2}`;

export const champion = (t: Tournament) => t.rounds.at(-1)?.[0]?.winner ?? null;
