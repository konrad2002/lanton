import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SteamApi } from '../server/steam.ts';
import { MINUTE } from '../shared/util.ts';
import { testApp } from './helpers.ts';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('guests create a profile once and cannot change it afterwards', async () => {
  const t = await testApp();
  try {
    const guest = t.client();
    assert.equal((await guest.do('playing.start', { name: 'X' })).status, 401);
    const made = await guest.do('person.create', {
      name: 'Anna',
      teamId: 1,
      photo: PNG,
      steam: 'robinwalker',
    });
    assert.equal(made.status, 200);
    const [anna] = t.app.store.people();
    assert.equal(anna!.steamId, '76561197960435530');
    assert.match(anna!.photo!, /^\/photos\/[0-9a-f]{20}\.png$/);
    const img = await t.app.http.inject(anna!.photo!);
    assert.equal(img.statusCode, 200);
    assert.equal(img.headers['content-type'], 'image/png');

    assert.equal((await guest.do('person.create', { name: 'Nochmal' })).status, 400);
    assert.equal((await guest.do('person.update', { name: 'Böse' })).status, 403);
    assert.equal((await guest.do('person.save', { id: 1, name: 'Böse' })).status, 403);

    const admin = await t.client().admin();
    await admin.do('settings.save', { guestCanEditOwn: true });
    assert.equal((await guest.do('person.update', { nickname: 'Änni' })).status, 200);
    assert.equal(t.app.store.person(1).nickname, 'Änni');

    await admin.do('settings.save', { guestCanCreate: false });
    assert.equal((await t.client().do('person.create', { name: 'Zu spät' })).status, 403);
  } finally {
    await t.close();
  }
});

test('bad profile input is rejected', async () => {
  const t = await testApp();
  try {
    const c = t.client();
    assert.equal((await c.do('person.create', { name: '' })).status, 400);
    assert.equal((await c.do('person.create', { name: 'A', teamId: 99 })).status, 400);
    assert.equal((await c.do('person.create', { name: 'A', steam: 'nobody' })).status, 400);
    const html = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    assert.equal((await c.do('person.create', { name: 'A', photo: html })).status, 400);
    assert.equal(t.app.store.people().length, 0);
    const form = await t.app.http.inject({
      method: 'POST',
      url: '/api/do/admin.login',
      headers: { 'content-type': 'text/plain' },
      payload: '{"password":"geheim123"}',
    });
    assert.equal(form.statusCode, 415);
    assert.equal((await c.do('constructor')).status, 404);
  } finally {
    await t.close();
  }
});

test('a second device needs the code, an unused profile does not', async () => {
  const t = await testApp();
  try {
    const admin = await t.client().admin();
    await admin.do('person.save', { name: 'Ben' });
    const laptop = t.client();
    assert.equal((await laptop.do('person.claim', { personId: 1 })).status, 200);
    const phone = t.client();
    assert.equal((await phone.do('person.claim', { personId: 1 })).status, 400);
    assert.equal((await phone.do('person.claim', { code: '000000' })).status, 400);
    await laptop.connect();
    await laptop.until(() => laptop.slice('me'));
    const code = laptop.slice('me').linkCode;
    assert.equal((await phone.do('person.claim', { code })).status, 200);

    // a new code signs all devices out
    await admin.do('person.newCode', { id: 1 });
    assert.equal((await phone.do('playing.start', { name: 'X' })).status, 401);

    const guesser = t.client();
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await guesser.do('person.claim', { code: `11111${i}` })).status;
    assert.equal(last, 429);
  } finally {
    await t.close();
  }
});

test('admin login, wrong password, rate limit and password change', async () => {
  const t = await testApp();
  try {
    const c = t.client();
    assert.equal((await c.do('admin.login', { password: 'falsch' })).status, 403);
    assert.equal((await c.do('team.save', { name: 'X', color: '#ffffff' })).status, 403);
    await c.admin();
    assert.equal((await c.do('admin.password', { current: 'falsch', next: 'neues-passwort' })).status, 403);
    assert.equal(
      (await c.do('admin.password', { current: 'geheim123', next: 'neues-passwort' })).status,
      200,
    );
    assert.equal((await c.do('team.save', { name: 'X', color: '#ffffff' })).status, 200);
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await t.client().do('admin.login', { password: 'x' })).status;
    assert.equal(last, 429);
  } finally {
    await t.close();
  }
});

test('a match from planning to a corrected result, live for everybody', async () => {
  const t = await testApp();
  try {
    const admin = await t.client().admin();
    for (const [name, teamId] of [
      ['A1', 1],
      ['A2', 1],
      ['B1', 2],
      ['B2', 2],
    ] as const) {
      await admin.do('person.save', { name, teamId });
    }
    const viewer = await t.client().connect();
    assert.equal(viewer.slice('admin') ?? null, null);

    const { body } = await admin.do('match.save', { gameId: 1, teamSize: 2, points: 5 });
    const id = body.id;
    assert.equal(t.app.store.match(id).title, 'Counter-Strike 2');
    const players = [
      { personId: 1, teamId: 1 },
      { personId: 2, teamId: 1 },
      { personId: 3, teamId: 2 },
      { personId: 4, teamId: 2 },
    ];
    assert.equal((await admin.do('match.lineup', { id, players: [...players, players[0]] })).status, 400);
    assert.equal((await admin.do('match.lineup', { id, players })).status, 200);
    await admin.do('match.state', { id, state: 'live' });
    await admin.do('match.scores', { id, scores: { 1: 3, 2: 1 } });
    await viewer.until(() => viewer.slice('matches')[0]?.scores[1] === 3);
    assert.equal(viewer.slice('score').open, 5);

    await admin.do('match.finish', { id, scores: { 1: 13, 2: 7 } });
    await viewer.until(() => viewer.events.some((e) => e.name === 'match-finished'));
    assert.deepEqual(viewer.slice('score').totals, { 1: 5, 2: 0 });

    // MVP: no self votes, only people who played
    const a1 = t.client();
    await a1.do('person.claim', { personId: 1 });
    assert.equal((await a1.do('mvp.vote', { matchId: id, personId: 1 })).status, 400);
    assert.equal((await a1.do('mvp.vote', { matchId: id, personId: 2 })).status, 200);
    assert.equal(t.app.store.match(id).mvpId, 2);

    // correcting the result and the value moves the points
    await admin.do('match.finish', { id, scores: { 1: 13, 2: 16 } });
    await admin.do('match.save', { id, title: 'Finale', gameId: 1, teamSize: 2, points: 8 });
    await viewer.until(() => viewer.slice('score').totals[2] === 8);
    assert.equal(viewer.slice('score').totals[1], 0);

    // reopening removes them
    await admin.do('match.state', { id, state: 'live' });
    await viewer.until(() => viewer.slice('score').totals[2] === 0);
    assert.equal(t.app.store.match(id).mvpId, null);

    assert.equal((await admin.do('team.delete', { id: 1 })).status, 200);
    assert.equal(t.app.store.people().filter((p) => p.teamId === null).length, 2);
  } finally {
    await t.close();
  }
});

test('shuffle fills the teams evenly', async () => {
  const t = await testApp();
  try {
    const admin = await t.client().admin();
    for (let i = 0; i < 9; i++) await admin.do('person.save', { name: `P${i}`, teamId: i < 3 ? 1 : null });
    await admin.do('team.shuffle');
    const people = t.app.store.people();
    assert.equal(people.filter((p) => p.teamId === null).length, 0);
    const first = people.filter((p) => p.teamId === 1).length;
    assert.ok(first === 4 || first === 5);
  } finally {
    await t.close();
  }
});

test('Steam sessions: start, change, outage and restart', async () => {
  const t = await testApp();
  try {
    const admin = await t.client().admin();
    await admin.do('person.save', { name: 'Ben', steam: '76561197960435531' });
    const id = '76561197960435531';
    const cs = { name: 'Counter-Strike 2', appId: 730 };
    const t0 = Date.now() - 200 * MINUTE;
    const rows = () => t.app.store.sessions();

    t.steam.online.set(id, cs);
    await t.app.steam.poll(t0);
    await t.app.steam.poll(t0 + MINUTE);
    assert.equal(rows().length, 1);

    t.steam.online.set(id, { name: 'Factorio', appId: 427520 });
    await t.app.steam.poll(t0 + 2 * MINUTE);
    assert.equal(rows()[0]!.endedAt, t0 + 2 * MINUTE);

    // Steam is gone for 30 minutes. That time is not counted.
    t.steam.fail = true;
    assert.equal(await t.app.steam.poll(t0 + 3 * MINUTE), false);
    assert.equal(t.app.steam.error, 'Steam ist nicht erreichbar');
    t.steam.fail = false;
    await t.app.steam.poll(t0 + 32 * MINUTE);
    assert.equal(rows()[1]!.endedAt, t0 + 2 * MINUTE);
    assert.equal(rows()[2]!.startedAt, t0 + 32 * MINUTE);
    // Nobody asked since, so the last session counts as over as well.
    assert.equal(rows()[2]!.endedAt, t0 + 32 * MINUTE);

    t.steam.online.set(id, null);
    await t.app.steam.poll(t0 + 33 * MINUTE);
    assert.equal(t.app.store.db.all('SELECT * FROM sessions WHERE ended_at IS NULL').length, 0);
  } finally {
    await t.close();
  }
});

test('the Steam key never shows up in errors or public state', async () => {
  const key = 'ABCDEF0123456789ABCDEF0123456789';
  const api = new SteamApi(() => key);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>', { status: 403 });
  try {
    await assert.rejects(api.profiles(['1']), (e: Error) => !e.message.includes(key));
    globalThis.fetch = async () => new Response('<html>', { status: 200 });
    await assert.rejects(api.profiles(['1']), /unlesbar/);
    globalThis.fetch = async () => Response.json({ nothing: true });
    await assert.rejects(api.profiles(['1']), /unerwartet/);
  } finally {
    globalThis.fetch = original;
  }
  const t = await testApp();
  try {
    const admin = await t.client().admin();
    assert.equal((await admin.do('steam.key', { key })).status, 200);
    await admin.connect();
    assert.ok(!JSON.stringify([...admin.slices]).includes(key));
    const dump = await t.app.http.inject({ url: '/api/export.json', headers: { cookie: admin.cookie } });
    assert.equal(dump.statusCode, 200);
    assert.ok(!dump.body.includes(key));
    assert.equal((await t.app.http.inject('/api/export.json')).statusCode, 403);
  } finally {
    await t.close();
  }
});

test('everything survives a restart, backups are readable', async () => {
  const t = await testApp();
  const admin = await t.client().admin();
  await admin.do('person.save', { name: '<b>Ben</b>', teamId: 1 });
  await admin.do('points.add', { teamId: 1, points: 2, reason: 'Abwasch' });
  await admin.do('backup.now');
  assert.equal(t.app.files.backupInfo().count, 1);
  await t.close(true);
  const again = await testApp({ dataDir: t.dataDir });
  try {
    assert.equal(again.app.store.people().length, 1);
    const recap = await again.app.http.inject('/api/recap.html');
    assert.equal(recap.statusCode, 200);
    assert.ok(!recap.body.includes('<b>Ben'));
  } finally {
    await again.close();
  }
});

test('a broken extension is switched off, the rest keeps running', async () => {
  const seeded = await testApp();
  const dir = join(seeded.dataDir, 'extensions', 'kaputt');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'extension.json'),
    JSON.stringify({ id: 'kaputt', name: 'Kaputt', enabledByDefault: true, pages: { guest: true } }),
  );
  writeFileSync(
    join(dir, 'server.ts'),
    `export default function (ctx) {
       ctx.publish({ secret: null });
       ctx.setInterval(() => { throw new TypeError('bumm'); }, 5);
     }`,
  );
  const nested = join(seeded.dataDir, 'extensions', 'unsinn');
  mkdirSync(nested);
  writeFileSync(join(nested, 'extension.json'), '{ nope');
  await seeded.close(true);
  const t = await testApp({ dataDir: seeded.dataDir });
  try {
    const c = await t.client().connect();
    await c.until(() =>
      c
        .slice('extensions')
        .some((x: { id: string; error: string }) => x.id === 'kaputt' && x.error?.includes('bumm')),
    );
    assert.equal((await t.app.http.inject('/api/health')).statusCode, 200);
    assert.equal(t.app.extensions.problems.length, 1);
  } finally {
    await t.close();
  }
});
