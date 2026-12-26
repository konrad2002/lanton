import type { ExtensionContext } from '@lanton/server';
import { type Answer, FULL, type Quiz, rate, teamScores } from './logic.ts';
import { SAMPLE } from './sample.ts';
import type { AdminView, Mine, PublicState } from './types.ts';

interface Run {
  quiz: Quiz;
  phase: PublicState['phase'];
  index: number;
  startedAt: number;
  endsAt: number | null;
  limitMs: number;
  joined: number[];
  answers: Record<string, Answer>;
  buzz: number | null;
  locked: number[];
  gains: Record<string, number>;
  scores: Record<string, number>;
  matchId: number | null;
}

export default function quiz(ctx: ExtensionContext) {
  const { z } = ctx;
  let quizzes = ctx.storage.get<Quiz[]>('quizzes', [SAMPLE]);
  // The running quiz is stored too, so a restart does not end the show.
  let run = ctx.storage.get<Run | null>('run', null);
  let stopTimer = () => {};

  const question = () => run?.quiz.questions[run.index];

  const publish = () => {
    ctx.storage.set('run', run);
    ctx.publishAdmin({ quizzes, answer: answerText() } satisfies AdminView);
    if (!run) {
      ctx.publish({ ...EMPTY });
      ctx.callout(null);
      ctx.releaseScreen();
      return;
    }
    const q = question();
    const people = ctx.people();
    const show = run.phase === 'question' || run.phase === 'reveal';
    ctx.publish({
      phase: run.phase,
      title: run.quiz.title,
      index: run.index,
      total: run.quiz.questions.length,
      question:
        show && q
          ? {
              type: q.type,
              text: q.text,
              options: q.type === 'choice' ? q.options : [],
              unit: q.type === 'estimate' ? (q.unit ?? '') : '',
              endsAt: run.endsAt,
              limitMs: run.limitMs,
            }
          : null,
      joined: run.joined,
      answered: Object.keys(run.answers).map(Number),
      buzz: run.buzz,
      locked: run.locked,
      reveal:
        run.phase === 'reveal' && q
          ? {
              answer: answerText() ?? '',
              correctOption: q.type === 'choice' ? q.answer : null,
              counts:
                q.type === 'choice'
                  ? q.options.map((_, i) => Object.values(run!.answers).filter((a) => a.value === i).length)
                  : [],
              guesses:
                q.type === 'estimate'
                  ? Object.entries(run.answers)
                      .map(([id, a]) => ({ personId: Number(id), value: a.value }))
                      .sort((a, b) => Math.abs(a.value - q.answer) - Math.abs(b.value - q.answer))
                  : [],
              gains: run.gains,
            }
          : null,
      scores: run.scores,
      teams: teamScores(
        run.scores,
        (id) => people.find((p) => p.id === Number(id))?.teamId ?? null,
        ctx.teams().map((t) => t.id),
        ctx.setting<string>('teamScore'),
      ),
      matchId: run.matchId,
    } satisfies PublicState);
    ctx.callout(run.phase === 'final' ? null : `Quiz läuft: ${run.quiz.title}. Mach mit!`);
  };

  const answerText = (): string | null => {
    const q = question();
    if (!q || (run?.phase !== 'question' && run?.phase !== 'reveal')) return null;
    if (q.type === 'choice') return q.options[q.answer] ?? '';
    if (q.type === 'estimate') return `${q.answer.toLocaleString('de-DE')} ${q.unit ?? ''}`.trim();
    return q.answer;
  };

  const reveal = () => {
    stopTimer();
    const q = question();
    if (!run || !q || run.phase !== 'question') return;
    if (q.type !== 'buzzer')
      run.gains = rate(q, run.answers, run.limitMs, ctx.setting<boolean>('speedBonus'));
    for (const [id, points] of Object.entries(run.gains)) run.scores[id] = (run.scores[id] ?? 0) + points;
    run.phase = 'reveal';
    run.endsAt = null;
    publish();
  };

  const armTimer = () => {
    stopTimer();
    if (run?.phase !== 'question' || !run.endsAt) return;
    // Half a second of grace for answers that are still on their way.
    stopTimer = ctx.setTimeout(reveal, Math.max(0, run.endsAt - Date.now()) + 500);
  };

  const open = (index: number) => {
    if (!run) return;
    const q = run.quiz.questions[index];
    if (!q) return;
    ctx.clearPersonal();
    const seconds = q.type === 'buzzer' ? 0 : (q.seconds ?? ctx.setting<number>('seconds'));
    const limitMs = Math.max(5, seconds) * 1000;
    run = {
      ...run,
      phase: 'question',
      index,
      startedAt: Date.now(),
      limitMs,
      endsAt: q.type === 'buzzer' ? null : Date.now() + limitMs,
      answers: {},
      buzz: null,
      locked: [],
      gains: {},
    };
    armTimer();
    publish();
  };

  const need = () => {
    if (!run) throw new Error('Gerade läuft kein Quiz');
    return run;
  };
  const join = (r: Run, id: number) => {
    if (!r.joined.includes(id)) r.joined.push(id);
    r.scores[id] ??= 0;
  };

  // --- players

  ctx.action('join', { role: 'guest', input: z.object({}) }, (_i, { person }) => {
    join(need(), person!.id);
    publish();
  });

  ctx.action(
    'answer',
    { role: 'guest', input: z.object({ index: z.number().int(), value: z.number() }) },
    (i, { person }) => {
      const r = need();
      const q = question();
      if (r.phase !== 'question' || r.index !== i.index || !q || q.type === 'buzzer')
        throw new Error('Zu spät!');
      if (r.endsAt && Date.now() > r.endsAt + 400) throw new Error('Zu spät!');
      if (q.type === 'choice' && !q.options[i.value]) throw new Error('Diese Antwort gibt es nicht');
      if (r.answers[person!.id] && q.type === 'choice') throw new Error('Du hast schon geantwortet');
      join(r, person!.id);
      r.answers[person!.id] = { value: i.value, after: Date.now() - r.startedAt };
      ctx.publishTo(person!.id, { value: i.value } satisfies Mine);
      // Estimates can be changed until the time is up, so only choices end the round early.
      if (q.type === 'choice' && r.joined.every((id) => r.answers[id])) reveal();
      else publish();
    },
  );

  ctx.action('buzz', { role: 'guest', input: z.object({ index: z.number().int() }) }, (i, { person }) => {
    const r = need();
    if (r.phase !== 'question' || r.index !== i.index || question()?.type !== 'buzzer')
      throw new Error('Zu spät!');
    if (r.buzz !== null) throw new Error('Jemand war schneller');
    if (r.locked.includes(person!.id)) throw new Error('Du bist für diese Frage gesperrt');
    join(r, person!.id);
    r.buzz = person!.id;
    publish();
  });

  // --- quizmaster

  ctx.action(
    'start',
    {
      role: 'admin',
      input: z.object({ quizId: z.string(), matchId: z.number().int().nullable().default(null) }),
    },
    (i) => {
      const quiz = quizzes.find((q) => q.id === i.quizId);
      if (!quiz) throw new Error('Quiz nicht gefunden');
      if (quiz.questions.length === 0) throw new Error('Dieses Quiz hat noch keine Fragen');
      stopTimer();
      ctx.clearPersonal();
      run = {
        quiz,
        phase: 'lobby',
        index: 0,
        startedAt: 0,
        endsAt: null,
        limitMs: 0,
        joined: [],
        answers: {},
        buzz: null,
        locked: [],
        gains: {},
        scores: {},
        matchId: i.matchId,
      };
      ctx.focusScreen();
      publish();
    },
  );

  ctx.action('next', { role: 'admin', input: z.object({}) }, () => {
    const r = need();
    if (r.phase === 'lobby') open(0);
    else if (r.phase === 'question') reveal();
    else if (r.phase === 'reveal') {
      if (r.index + 1 < r.quiz.questions.length) open(r.index + 1);
      else {
        r.phase = 'final';
        publish();
        const best = Object.entries(r.scores).sort((a, b) => b[1] - a[1])[0];
        const winner = best && ctx.people().find((p) => p.id === Number(best[0]));
        if (winner && best[1] > 0) ctx.celebrate(`${winner.nickname || winner.name} gewinnt das Quiz!`);
      }
    }
  });

  ctx.action('judge', { role: 'admin', input: z.object({ correct: z.boolean() }) }, (i) => {
    const r = need();
    if (r.phase !== 'question' || r.buzz === null) throw new Error('Niemand hat gebuzzert');
    if (i.correct) {
      r.gains = { [r.buzz]: FULL };
      reveal();
      return;
    }
    const people = ctx.people();
    const team = people.find((p) => p.id === r.buzz)?.teamId ?? null;
    const lockTeam = ctx.setting<boolean>('lockTeam') && team !== null;
    r.locked.push(
      ...people.filter((p) => p.id === r.buzz || (lockTeam && p.teamId === team)).map((p) => p.id),
    );
    r.buzz = null;
    publish();
  });

  ctx.action('stop', { role: 'admin', input: z.object({ useResult: z.boolean().default(false) }) }, (i) => {
    const r = need();
    if (i.useResult) {
      if (r.matchId === null) throw new Error('Dieses Quiz gehört zu keinem Match');
      const people = ctx.people();
      ctx.finishMatch(
        r.matchId,
        teamScores(
          r.scores,
          (id) => people.find((p) => p.id === Number(id))?.teamId ?? null,
          ctx.teams().map((t) => t.id),
          ctx.setting<string>('teamScore'),
        ),
      );
    }
    stopTimer();
    ctx.clearPersonal();
    run = null;
    publish();
  });

  const seconds = z.number().min(5).max(600).optional();
  const text = z.string().trim().min(1).max(400);
  const Questions = z
    .array(
      z.discriminatedUnion('type', [
        z
          .object({
            type: z.literal('choice'),
            text,
            options: z.array(text).min(2).max(6),
            answer: z.number().int().min(0),
            seconds,
          })
          .refine((q) => q.answer < q.options.length, 'answer zeigt auf keine Option'),
        z.object({
          type: z.literal('estimate'),
          text,
          answer: z.number(),
          unit: z.string().max(30).optional(),
          seconds,
        }),
        z.object({ type: z.literal('buzzer'), text, answer: text }),
      ]),
    )
    .max(200);

  ctx.action(
    'save',
    {
      role: 'admin',
      input: z.object({
        id: z.string().max(40).optional(),
        title: z.string().trim().min(1).max(80),
        questions: Questions,
      }),
    },
    (i) => {
      const id = i.id ?? `q${Date.now().toString(36)}`;
      const quiz: Quiz = { id, title: i.title, questions: i.questions };
      quizzes = quizzes.some((q) => q.id === id)
        ? quizzes.map((q) => (q.id === id ? quiz : q))
        : [...quizzes, quiz];
      ctx.storage.set('quizzes', quizzes);
      publish();
      return { id };
    },
  );

  ctx.action('delete', { role: 'admin', input: z.object({ id: z.string() }) }, (i) => {
    quizzes = quizzes.filter((q) => q.id !== i.id);
    ctx.storage.set('quizzes', quizzes);
    publish();
  });

  if (run) {
    if (run.phase !== 'final') ctx.focusScreen();
    for (const [id, a] of Object.entries(run.answers))
      ctx.publishTo(Number(id), { value: a.value } satisfies Mine);
    armTimer();
  }
  publish();
}

const EMPTY: PublicState = {
  phase: 'idle',
  title: '',
  index: 0,
  total: 0,
  question: null,
  joined: [],
  answered: [],
  buzz: null,
  locked: [],
  reveal: null,
  scores: {},
  teams: {},
  matchId: null,
};
