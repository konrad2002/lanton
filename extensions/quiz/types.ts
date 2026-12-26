import type { Quiz } from './logic.ts';

export interface PublicState {
  phase: 'idle' | 'lobby' | 'question' | 'reveal' | 'final';
  title: string;
  index: number;
  total: number;
  question: {
    type: 'choice' | 'estimate' | 'buzzer';
    text: string;
    options: string[];
    unit: string;
    endsAt: number | null;
    limitMs: number;
  } | null;
  joined: number[];
  answered: number[];
  /** Whoever pressed the buzzer first. */
  buzz: number | null;
  locked: number[];
  reveal: {
    answer: string;
    correctOption: number | null;
    counts: number[];
    guesses: { personId: number; value: number }[];
    gains: Record<string, number>;
  } | null;
  scores: Record<string, number>;
  teams: Record<string, number>;
  matchId: number | null;
}

export interface AdminView {
  quizzes: Quiz[];
  answer: string | null;
}

export interface Mine {
  value: number;
}
