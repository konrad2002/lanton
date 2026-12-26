/** Pure quiz rules, separate from the server part so they are easy to test. */

export type Question =
  | { type: 'choice'; text: string; options: string[]; answer: number; seconds?: number | undefined }
  | {
      type: 'estimate';
      text: string;
      answer: number;
      unit?: string | undefined;
      seconds?: number | undefined;
    }
  | { type: 'buzzer'; text: string; answer: string };

export interface Quiz {
  id: string;
  title: string;
  questions: Question[];
}

export interface Answer {
  value: number;
  /** Milliseconds after the question appeared. */
  after: number;
}

export const FULL = 100;
export const BONUS = 50;

/** Points for one question. */
export function rate(
  q: Question,
  answers: Record<string, Answer>,
  limitMs: number,
  speedBonus: boolean,
): Record<string, number> {
  const gains: Record<string, number> = {};
  if (q.type === 'choice') {
    for (const [id, a] of Object.entries(answers)) {
      if (a.value !== q.answer) continue;
      const left = Math.max(0, 1 - a.after / limitMs);
      gains[id] = FULL + (speedBonus ? Math.round(BONUS * left) : 0);
    }
  } else if (q.type === 'estimate') {
    const off = (a: Answer) => Math.abs(a.value - q.answer);
    const list = Object.entries(answers).sort(([, a], [, b]) => off(a) - off(b));
    const steps = [FULL, 60, 30];
    for (const [id, a] of list) {
      // Equal distance means equal rank.
      const rank = list.filter(([, b]) => off(b) < off(a)).length;
      const points = steps[rank];
      if (points) gains[id] = points + (off(a) === 0 ? BONUS : 0);
    }
  }
  return gains;
}

export function teamScores(
  scores: Record<string, number>,
  teamOf: (personId: string) => number | null,
  teams: number[],
  mode: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const team of teams) {
    const own = Object.entries(scores).filter(([id]) => teamOf(id) === team);
    const sum = own.reduce((a, [, p]) => a + p, 0);
    out[team] = mode === 'sum' ? sum : own.length ? Math.round(sum / own.length) : 0;
  }
  return out;
}
