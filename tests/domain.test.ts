import assert from 'node:assert/strict';
import { test } from 'node:test';
import { earned } from '../server/achievements.ts';
import { isRandomMac, normaliseMac, parseArp } from '../server/network.ts';
import { awardPoints, computeScore, leaderOf } from '../server/scoring.ts';
import { computeStats, nowPlaying } from '../server/stats.ts';
import { parseSteamInput } from '../server/steam.ts';
import type { Game, Match, Person, PlaySession } from '../shared/types.ts';
import { attendsOn, eventDays, HOUR, MINUTE } from '../shared/util.ts';

const teams = [
  { id: 1, name: 'A', color: '#ff0000' },
  { id: 2, name: 'B', color: '#0000ff' },
];
const game = (
  id: number,
  name: string,
  steamAppId: number | null = null,
  kind: Game['kind'] = 'pc',
): Game => ({
  id,
  name,
  kind,
  icon: '',
  steamAppId,
  rules: '',
});
const person = (id: number): Person => ({
  id,
  name: `P${id}`,
  nickname: null,
  teamId: 1 + (id % 2),
  photo: null,
  steamId: null,
  days: [],
});
const match = (m: Partial<Match>): Match => ({
  id: 1,
  title: 'M',
  gameId: 1,
  teamSize: 1,
  state: 'done',
  scheduledAt: null,
  startedAt: null,
  finishedAt: null,
  location: '',
  points: 3,
  bestOf: 1,
  note: '',
  scores: {},
  winnerTeamId: null,
  awarded: {},
  mvpId: null,
  players: [],
  ...m,
});
const session = (s: Partial<PlaySession>): PlaySession => ({
  id: 1,
  personId: 1,
  name: 'Counter-Strike 2',
  appId: 730,
  source: 'steam',
  startedAt: 0,
  endedAt: HOUR,
  ...s,
});

test('points follow the winner and the draw rule', () => {
  assert.deepEqual(awardPoints(3, 1, [1, 2], 'split'), { 1: 3, 2: 0 });
  assert.deepEqual(awardPoints(3, null, [1, 2], 'split'), { 1: 1.5, 2: 1.5 });
  assert.deepEqual(awardPoints(3, null, [1, 2], 'none'), { 1: 0, 2: 0 });
  assert.deepEqual(awardPoints(3, null, [1, 2], 'full'), { 1: 3, 2: 3 });
  assert.equal(leaderOf({ 1: 4, 2: 9 }, [1, 2]), 2);
  assert.equal(leaderOf({ 1: 4, 2: 4 }, [1, 2]), null);
  assert.equal(leaderOf({}, [1, 2]), null);
});

test('score is derived from results and adjustments in time order', () => {
  const s = computeScore(
    teams,
    [
      match({ id: 1, finishedAt: 20, winnerTeamId: 1, awarded: { 1: 3, 2: 0 } }),
      match({ id: 2, state: 'planned', points: 5 }),
      match({ id: 3, state: 'idea', points: 50 }),
      match({ id: 4, state: 'cancelled', points: 50 }),
    ],
    [{ id: 1, teamId: 2, points: 2, reason: 'Abwasch', at: 10 }],
  );
  assert.deepEqual(s.totals, { 1: 3, 2: 2 });
  assert.deepEqual(s.wins, { 1: 1, 2: 0 });
  assert.equal(s.open, 5);
  assert.deepEqual(
    s.history.map((h) => h.totals),
    [
      { 1: 0, 2: 2 },
      { 1: 3, 2: 2 },
    ],
  );
});

test('versus time is separated from playing for fun', () => {
  const games = [game(1, 'Counter-Strike 2', 730), game(2, 'Minecraft')];
  const m = match({
    startedAt: 30 * MINUTE,
    finishedAt: 50 * MINUTE,
    players: [{ personId: 1, teamId: 1 }],
  });
  const s = computeStats(
    [person(1), person(2)],
    games,
    [m],
    [
      session({ personId: 1 }),
      session({ personId: 2 }), // same game at the same time, but not in the match
      session({ personId: 1, name: 'Factorio', appId: 1, startedAt: 2 * HOUR, endedAt: 3 * HOUR }),
    ],
    5 * HOUR,
  );
  assert.equal(s.people[0]!.versusMs, 20 * MINUTE);
  assert.equal(s.people[0]!.funMs, 100 * MINUTE);
  assert.equal(s.people[1]!.versusMs, 0);
  assert.equal(s.totalVersusMs, 20 * MINUTE);
  assert.equal(s.duos[0]!.ms, HOUR);
  assert.deepEqual(s.peak, { at: 0, players: 2 });
  assert.equal(
    s.hours.reduce((sum, h) => sum + h.ms, 0),
    3 * HOUR,
  );
});

test('now playing knows whether somebody is in a live match', () => {
  const games = [game(1, 'Minecraft')];
  const live = match({ id: 9, state: 'live', startedAt: 0, players: [{ personId: 1, teamId: 1 }] });
  const open = { name: 'minecraft', appId: null, source: 'manual' as const, endedAt: null };
  const list = nowPlaying(
    [session({ ...open, personId: 1 }), session({ ...open, personId: 2 }), session({ personId: 3 })],
    [live],
    games,
  );
  assert.deepEqual(
    list.map((x) => [x.personId, x.matchId]),
    [
      [1, 9],
      [2, null],
    ],
  );
});

test('achievements', () => {
  const games = [game(1, 'A'), game(2, 'B'), game(3, 'C', null, 'irl')];
  const win = (id: number, gameId: number) =>
    match({
      id,
      gameId,
      finishedAt: id,
      winnerTeamId: 1,
      players: [
        { personId: 1, teamId: 1 },
        { personId: 2, teamId: 2 },
      ],
    });
  const night = new Date(2026, 11, 29, 2, 30).getTime();
  const list = earned(
    [win(1, 1), win(2, 2), win(3, 3)],
    games,
    [session({ personId: 2, startedAt: night, endedAt: night + 4 * HOUR })],
    night + 9 * HOUR,
  );
  const of = (id: number) =>
    list
      .filter((a) => a.personId === id)
      .map((a) => a.key)
      .sort();
  assert.deepEqual(of(1), ['all-rounder', 'first-blood', 'offline-hero', 'streak-3']);
  assert.deepEqual(of(2), ['all-rounder', 'marathon', 'night-owl']);
});

test('five people in one game make a full lobby', () => {
  const sessions = [1, 2, 3, 4, 5].map((personId) =>
    session({ personId, startedAt: new Date(2026, 11, 29, 12, personId).getTime(), endedAt: null }),
  );
  const list = earned([], [], sessions, new Date(2026, 11, 29, 13).getTime());
  assert.equal(list.filter((a) => a.key === 'party').length, 5);
});

test('neighbour table: only confirmed devices on real interfaces', () => {
  const arp = `IP address       HW type     Flags       HW address            Mask     Device
192.168.1.20     0x1         0x2         AA:bb:cc:dd:ee:ff     *        wlan0
192.168.1.21     0x1         0x0         00:00:00:00:00:00     *        wlan0
172.18.0.2       0x1         0x2         02:42:ac:12:00:02     *        br-6f0deb668dbf
`;
  assert.deepEqual(parseArp(arp), [{ ip: '192.168.1.20', mac: 'aa:bb:cc:dd:ee:ff' }]);
  assert.equal(normaliseMac('AA-BB-CC-DD-EE-FF'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normaliseMac('nope'), null);
  assert.equal(isRandomMac('da:a1:19:00:00:01'), true);
  assert.equal(isRandomMac('3c:22:fb:00:00:01'), false);
});

test('Steam input in all common forms', () => {
  assert.deepEqual(parseSteamInput('76561197960435530'), { id: '76561197960435530' });
  assert.deepEqual(parseSteamInput('https://steamcommunity.com/profiles/76561197960435530/'), {
    id: '76561197960435530',
  });
  assert.deepEqual(parseSteamInput('https://steamcommunity.com/id/robinwalker/'), { vanity: 'robinwalker' });
  assert.deepEqual(parseSteamInput('robinwalker'), { vanity: 'robinwalker' });
  assert.equal(parseSteamInput('https://example.com/x'), null);
  assert.equal(parseSteamInput(' '), null);
});

test('event days', () => {
  const startsAt = new Date(2026, 11, 28, 14).getTime();
  const endsAt = new Date(2026, 11, 30, 12).getTime();
  assert.deepEqual(eventDays({ startsAt, endsAt }), ['2026-12-28', '2026-12-29', '2026-12-30']);
  assert.equal(attendsOn({ days: ['2026-12-29'] }, startsAt), false);
  assert.equal(attendsOn({ days: [] }, startsAt), true);
});
