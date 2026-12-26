import assert from 'node:assert/strict';
import { test } from 'node:test';
import { payout, ranking } from '../extensions/predictions/logic.ts';
import { rate, teamScores } from '../extensions/quiz/logic.ts';
import type { AdminView, PublicState } from '../extensions/quiz/types.ts';
import { champion, createRounds, setWinner } from '../extensions/tournament/logic.ts';
import { type TestClient, testApp } from './helpers.ts';

type TestApp = Awaited<ReturnType<typeof testApp>>;

/** Four people, two per team, each with a connected device. */
async function party(t: TestApp) {
  const admin = await t.client().admin();
  const players: TestClient[] = [];
  for (const [name, teamId] of [
    ['A1', 1],
    ['A2', 1],
    ['B1', 2],
    ['B2', 2],
  ] as const) {
    const c = t.client();
    await c.do('person.create', { name, teamId });
    players.push(c);
  }
  return { admin, players: players as [TestClient, TestClient, TestClient, TestClient] };
}

test('quiz points', () => {
  const choice = { type: 'choice' as const, text: '', options: ['a', 'b'], answer: 1 };
  assert.deepEqual(rate(choice, { 1: { value: 1, after: 0 }, 2: { value: 0, after: 0 } }, 1000, true), {
    1: 150,
  });
  assert.deepEqual(rate(choice, { 1: { value: 1, after: 500 } }, 1000, true), { 1: 125 });
  assert.deepEqual(rate(choice, { 1: { value: 1, after: 500 } }, 1000, false), { 1: 100 });
  const estimate = { type: 'estimate' as const, text: '', answer: 100 };
  const at = (value: number) => ({ value, after: 0 });
  assert.deepEqual(
    rate(estimate, { 1: at(100), 2: at(90), 3: at(110), 4: at(200), 5: at(300) }, 1000, true),
    {
      1: 150,
      2: 60,
      3: 60,
    },
  );
  const team = (id: string) => (Number(id) < 3 ? 1 : 2);
  assert.deepEqual(teamScores({ 1: 100, 2: 50, 3: 80 }, team, [1, 2], 'average'), { 1: 75, 2: 80 });
  assert.deepEqual(teamScores({ 1: 100, 2: 50, 3: 80 }, team, [1, 2], 'sum'), { 1: 150, 2: 80 });
});

test('a full quiz never leaks the answer and can decide a match', async () => {
  const t = await testApp();
  try {
    const { admin, players } = await party(t);
    const [a1, a2, b1, b2] = players;
    for (const c of [admin, a1, b1]) await c.connect();
    const { body: match } = await admin.do('match.save', { title: 'Quizduell', teamSize: 0, points: 4 });
    const ext = (c: TestClient, name: string, body?: unknown) => c.post(`/api/ext/quiz/${name}`, body);
    const { body: quiz } = await ext(admin, 'save', {
      title: 'Test',
      questions: [
        { type: 'choice', text: 'F1', options: ['x', 'GEHEIM1'], answer: 1 },
        { type: 'estimate', text: 'F2', answer: 424242 },
        { type: 'buzzer', text: 'F3', answer: 'GEHEIM3' },
      ],
    });
    assert.equal((await ext(a1, 'start', { quizId: quiz.id })).status, 403);
    assert.equal((await ext(admin, 'start', { quizId: quiz.id, matchId: match.id })).status, 200);
    for (const p of players) assert.equal((await ext(p, 'join')).status, 200);
    const state = () => a1.slice('ext:quiz') as PublicState;

    await ext(admin, 'next');
    await a1.until(() => state()?.phase === 'question');
    assert.equal((await ext(a1, 'answer', { index: 0, value: 7 })).status, 400);
    await ext(a1, 'answer', { index: 0, value: 1 });
    assert.equal((await ext(a1, 'answer', { index: 0, value: 0 })).status, 400);
    await a1.until(() => a1.slice('ext:quiz:me')?.value === 1);
    assert.equal(b1.slice('ext:quiz:me') ?? null, null);
    assert.equal(state().reveal, null);
    assert.ok(!JSON.stringify(state()).includes('correctOption":1'));
    assert.equal((admin.slice('ext:quiz:admin') as AdminView).answer, 'GEHEIM1');
    assert.equal(a1.slice('ext:quiz:admin') ?? null, null);
    // the round ends by itself once everybody has answered
    for (const p of [a2, b1, b2]) await ext(p, 'answer', { index: 0, value: 0 });
    await a1.until(() => state().phase === 'reveal');
    assert.deepEqual(state().reveal!.counts, [3, 1]);
    assert.ok(state().scores[1]! >= 100);

    await ext(admin, 'next');
    await a1.until(() => state().index === 1);
    assert.ok(!JSON.stringify([...a1.slices]).includes('424242'));
    await ext(b1, 'answer', { index: 1, value: 400000 });
    await ext(admin, 'next');
    await a1.until(() => state().phase === 'reveal');

    await ext(admin, 'next');
    await a1.until(() => state().index === 2);
    assert.ok(!JSON.stringify([...a1.slices]).includes('GEHEIM3'));
    const buzzes = await Promise.all(players.map((p) => ext(p, 'buzz', { index: 2 })));
    assert.equal(buzzes.filter((b) => b.status === 200).length, 1);
    // a wrong answer locks the whole team
    await ext(admin, 'judge', { correct: false });
    await a1.until(() => state().locked.length === 2);
    const second = await Promise.all(players.map((p) => ext(p, 'buzz', { index: 2 })));
    assert.equal(second.filter((b) => b.status === 200).length, 1);
    await ext(admin, 'judge', { correct: true });
    await ext(admin, 'next');
    await a1.until(() => state().phase === 'final');

    assert.equal((await ext(admin, 'stop', { useResult: true })).status, 200);
    const m = t.app.store.match(match.id);
    assert.equal(m.state, 'done');
    assert.equal(
      Object.values(m.awarded).reduce((a, b) => a + b, 0),
      4,
    );
    await a1.until(() => state().phase === 'idle');
    assert.equal(a1.slice('screen').focus, null);
  } finally {
    await t.close();
  }
});

test('a running quiz survives a restart', async () => {
  const t = await testApp();
  const { admin } = await party(t);
  await admin.post('/api/ext/quiz/start', { quizId: 'beispiel' });
  await admin.post('/api/ext/quiz/next');
  await t.close(true);
  const again = await testApp({ dataDir: t.dataDir });
  try {
    const c = await again.client().connect();
    await c.until(() => c.slice('ext:quiz')?.phase === 'question');
    assert.equal(c.slice('screen').focus.scene, 'ext:quiz');
  } finally {
    await again.close();
  }
});

test('predictions close at the start and reward rare tips', async () => {
  assert.equal(payout(10, 10, 5), 20);
  assert.equal(payout(10, 100, 1), 50);
  assert.equal(payout(10, 3, 0), 0);
  const t = await testApp();
  try {
    const { admin, players } = await party(t);
    const { body } = await admin.do('match.save', { title: 'M', teamSize: 1, points: 1 });
    const tip = (c: TestClient, teamId: number) =>
      c.post('/api/ext/predictions/tip', { matchId: body.id, teamId });
    assert.equal((await tip(players[0], 1)).status, 200);
    await tip(players[1], 1);
    await tip(players[2], 2);
    assert.equal((await tip(players[3], 77)).status, 400);
    await admin.do('match.state', { id: body.id, state: 'live' });
    assert.equal((await tip(players[3], 2)).status, 400);
    await admin.do('match.finish', { id: body.id, scores: { 1: 0, 2: 1 } });
    const table = ranking(t.app.store.matches(), { [body.id]: { 1: 1, 2: 1, 3: 2 } }, 10);
    assert.deepEqual(table[0], { personId: 3, points: 30, right: 1, total: 1 });
    const c = await players[0].connect();
    await c.until(() => c.slice('ext:predictions')?.ranking[0]?.personId === 3);
  } finally {
    await t.close();
  }
});

test('polls count votes without showing who voted for what', async () => {
  const t = await testApp();
  try {
    const { admin, players } = await party(t);
    await admin.post('/api/ext/polls/create', {
      question: 'Pizza?',
      options: ['Ja', 'Nein'],
      multiple: false,
    });
    const vote = (c: TestClient, choice: number[]) => c.post('/api/ext/polls/vote', { id: 1, choice });
    await vote(players[0], [0]);
    await vote(players[0], [1]);
    await vote(players[1], [1]);
    assert.equal((await vote(players[2], [0, 1])).status, 400);
    const c = await players[2].connect();
    await c.until(() => c.slice('ext:polls')?.[0]?.voters === 2);
    assert.deepEqual(c.slice('ext:polls')[0].counts, [0, 2]);
    assert.ok(!('votes' in c.slice('ext:polls')[0]));
    await admin.post('/api/ext/polls/toggle', { id: 1 });
    assert.equal((await vote(players[2], [0])).status, 400);
  } finally {
    await t.close();
  }
});

test('tournament brackets work for every size', () => {
  for (let n = 2; n <= 33; n++) {
    const rounds = createRounds(n);
    const seen = rounds[0]!.flatMap((s) => [s.a, s.b]).filter((x) => x !== null);
    assert.equal(new Set(seen).size, n);
    assert.ok(
      rounds[0]!.every((s) => s.a !== null || s.b !== null),
      `empty pair with ${n}`,
    );
    let played = 0;
    rounds.forEach((slots, r) => {
      slots.forEach((s, i) => {
        if (s.winner !== null) return;
        assert.ok(s.a !== null && s.b !== null, `${n}: gap in round ${r}`);
        setWinner(rounds, r, i, s.a);
        played++;
      });
    });
    assert.equal(played, n - 1);
    const t = { id: 1, title: '', entries: [], rounds };
    assert.notEqual(champion(t), null);
    // changing an early result clears what depended on it
    const first = rounds[0]!.findIndex((s) => s.a !== null && s.b !== null);
    setWinner(rounds, 0, first, rounds[0]![first]!.b);
    if (rounds.length > 1 && rounds[0]![first]!.b !== null) assert.equal(champion(t), null);
  }
});

test('extensions can be switched off and on', async () => {
  const t = await testApp();
  try {
    const { admin, players } = await party(t);
    const c = await players[0].connect();
    await c.until(() => c.slice('ext:polls'));
    await admin.do('extension.enable', { id: 'polls', enabled: false });
    await c.until(() => c.slice('ext:polls') === null);
    assert.equal((await players[0].post('/api/ext/polls/vote', { id: 1, choice: [0] })).status, 404);
    await c.until(() => !c.slice('settings').scenes.some((s: { id: string }) => s.id === 'ext:polls'));
    await admin.do('extension.enable', { id: 'polls', enabled: true });
    await c.until(() => c.slice('ext:polls'));

    const bad = await admin.do('extension.configure', { id: 'quiz', values: { seconds: 'viele' } });
    assert.equal(bad.status, 400);
    for (const id of ['quiz', 'predictions', 'polls', 'tournament', 'wheel']) {
      const js = await t.app.http.inject(`/ext/${id}/web.js`);
      assert.equal(js.statusCode, 200);
      assert.ok(js.body.length < 40_000, `${id} bundles too much`);
    }
  } finally {
    await t.close();
  }
});
