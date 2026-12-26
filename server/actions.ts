import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Settings } from '../shared/types.ts';
import { DAY, displayName } from '../shared/util.ts';
import type { App } from './app.ts';
import { ADMIN_COOKIE, DEVICE_COOKIE, deviceLabel, hash, newToken, readCookie, setCookie } from './auth.ts';
import { normaliseIp, normaliseMac } from './network.ts';
import { UserError } from './store.ts';

export interface Call {
  req: FastifyRequest;
  reply: FastifyReply;
  admin: boolean;
  device: { id: number; personId: number } | null;
}

export interface Action {
  role: 'public' | 'guest' | 'admin';
  input: z.ZodType;
  run: (input: never, call: Call) => unknown;
}

const id = z.number().int().positive();
const ts = z.number().int().min(0).max(4e12);
const text = (max: number) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const points = z.number().min(0).max(10_000);
const scores = z.record(z.string().regex(/^\d+$/), z.number().min(-1e6).max(1e6));
const photo = z.string().max(4_500_000);

const profile = {
  name: text(40).min(1, 'Name fehlt'),
  nickname: text(24).nullable().default(null),
  teamId: id.nullable().default(null),
  /** Steam id, profile link or custom name. */
  steam: text(200).default(''),
  days: z.array(day).max(14).default([]),
  photo: photo.nullable().default(null),
};

export function buildActions(app: App): Record<string, Action> {
  const { store, files, hub, auth, steam, extensions, limits } = app;
  const { db } = store;

  const define = <T extends z.ZodType>(
    role: Action['role'],
    input: T,
    run: (input: z.output<T>, call: Call) => unknown,
  ): Action => ({ role, input, run: run as Action['run'] });

  const remove = (table: string, message: string) =>
    define('admin', z.object({ id }), (i) => {
      if (db.run(`DELETE FROM ${table} WHERE id = ?`, i.id).changes === 0) throw new UserError(message, 404);
    });

  /** Remembers this browser, so the person never has to log in again. */
  const linkDevice = (call: Call, personId: number) => {
    const ip = normaliseIp(call.req.ip);
    const mac = app.network.macOf(ip);
    const token = newToken();
    db.tx(() => {
      if (call.device) db.run('DELETE FROM devices WHERE id = ?', call.device.id);
      // An entry the admin made by hand for the same hardware is replaced.
      if (mac) db.run('DELETE FROM devices WHERE mac = ? AND token_hash IS NULL', mac);
      db.insert('devices', {
        person_id: personId,
        token_hash: hash(token),
        label: deviceLabel(call.req),
        mac,
        ip,
        last_seen: Date.now(),
        created_at: Date.now(),
      });
    });
    setCookie(call.reply, DEVICE_COOKIE, token, 90 * DAY);
  };

  const mvpAllowed = (matchId: number, voterId: number, personId: number) => {
    const m = store.match(matchId);
    if (!store.settings().mvpVoting) throw new UserError('Die MVP-Wahl ist ausgeschaltet');
    if (m.state !== 'done') throw new UserError('Das Match läuft noch');
    if (!m.players.some((p) => p.personId === personId))
      throw new UserError('Diese Person hat nicht mitgespielt');
    if (voterId === personId) throw new UserError('Dich selbst wählen geht nicht');
  };

  return {
    // --- everyone
    'person.create': define('public', z.object(profile), async (i, call) => {
      const s = store.settings();
      if (!s.guestCanCreate && !call.admin)
        throw new UserError('Neue Profile legt gerade nur die Turnierleitung an', 403);
      if (call.device) throw new UserError('Dieses Gerät hat schon ein Profil');
      limits.create.hit(call.req.ip);
      const taken = store.people().some((p) => p.name.toLowerCase() === i.name.toLowerCase());
      if (taken)
        throw new UserError('Diesen Namen gibt es schon. Bist du das? Dann wähle „Ich stehe schon drin“.');
      const steamId = i.steam ? await steam.resolve(i.steam) : null;
      const file = i.photo ? files.savePhotoUrl(i.photo) : null;
      const personId = store.savePerson(null, {
        name: i.name,
        nickname: i.nickname,
        teamId: s.guestCanPickTeam ? i.teamId : null,
        steamId,
        days: i.days,
        photo: file,
      });
      linkDevice(call, personId);
      store.audit(i.name, 'Profil angelegt', '');
      app.pollSoon();
      return { personId };
    }),

    'person.claim': define(
      'public',
      z.object({ personId: id.optional(), code: text(12).optional() }),
      (i, call) => {
        if (i.code) {
          limits.code.hit(call.req.ip);
          const row = db.get('SELECT id FROM people WHERE link_code = ?', i.code.replace(/\s/g, ''));
          if (!row) throw new UserError('Dieser Code stimmt nicht');
          limits.code.reset(call.req.ip);
          linkDevice(call, Number(row.id));
          return { personId: Number(row.id) };
        }
        if (!i.personId) throw new UserError('Bitte eine Person auswählen');
        const person = store.person(i.personId);
        if (db.get('SELECT 1 FROM devices WHERE person_id = ? AND token_hash IS NOT NULL', person.id)) {
          throw new UserError(
            `${displayName(person)} ist schon auf einem anderen Gerät angemeldet. Dort steht der Code dafür.`,
          );
        }
        linkDevice(call, person.id);
        return { personId: person.id };
      },
    ),

    'admin.login': define('public', z.object({ password: z.string().max(200) }), (i, call) => {
      limits.login.hit(call.req.ip);
      if (!auth.check(i.password)) throw new UserError('Falsches Passwort', 403);
      limits.login.reset(call.req.ip);
      setCookie(call.reply, ADMIN_COOKIE, auth.login(), 14 * DAY);
    }),

    // --- people with a profile
    'person.update': define('guest', z.object(profile).partial(), async (i, call) => {
      if (!store.settings().guestCanEditOwn) throw new UserError('Änderungen macht die Turnierleitung', 403);
      const personId = call.device!.personId;
      const old = store.person(personId);
      const steamId = i.steam === undefined ? undefined : i.steam ? await steam.resolve(i.steam) : null;
      const file = i.photo ? files.savePhotoUrl(i.photo) : undefined;
      store.savePerson(personId, {
        ...(i.name !== undefined && { name: i.name }),
        ...(i.nickname !== undefined && { nickname: i.nickname }),
        ...(i.days !== undefined && { days: i.days }),
        ...(steamId !== undefined && { steamId }),
        ...(file !== undefined && { photo: file }),
      });
      if (file) files.deletePhoto(old.photo);
    }),

    'device.forget': define('guest', z.object({}), (_i, call) => {
      db.run('DELETE FROM devices WHERE id = ?', call.device!.id);
      setCookie(call.reply, DEVICE_COOKIE, null, 0);
    }),

    'playing.start': define(
      'guest',
      z.object({ gameId: id.optional(), name: text(60).optional() }),
      (i, call) => {
        const game = i.gameId ? store.games().find((g) => g.id === i.gameId) : undefined;
        const name = game?.name ?? i.name;
        if (!name) throw new UserError('Welches Spiel?');
        steam.startManual(call.device!.personId, name, game?.steamAppId ?? null);
      },
    ),
    'playing.stop': define('guest', z.object({}), (_i, call) => steam.endManual(call.device!.personId)),

    'mvp.vote': define('guest', z.object({ matchId: id, personId: id }), (i, call) => {
      const voter = call.device!.personId;
      mvpAllowed(i.matchId, voter, i.personId);
      db.run(
        'INSERT OR REPLACE INTO mvp_votes (match_id, voter_id, person_id) VALUES (?, ?, ?)',
        i.matchId,
        voter,
        i.personId,
      );
      store.recountMvp(i.matchId);
    }),

    // --- admin
    'admin.logout': define('admin', z.object({}), (_i, call) => {
      const token = readCookie(call.req.headers.cookie, ADMIN_COOKIE);
      if (token) auth.logout(token);
      setCookie(call.reply, ADMIN_COOKIE, null, 0);
    }),
    'admin.password': define(
      'admin',
      z.object({ current: z.string().max(200), next: z.string().min(8, 'mindestens 8 Zeichen').max(200) }),
      (i, call) => {
        limits.login.hit(call.req.ip);
        if (!auth.check(i.current)) throw new UserError('Das aktuelle Passwort stimmt nicht', 403);
        auth.setPassword(i.next);
        setCookie(call.reply, ADMIN_COOKIE, auth.login(), 14 * DAY);
      },
    ),

    'settings.save': define(
      'admin',
      z
        .object({
          eventName: text(60).min(1),
          tagline: text(120),
          location: text(80),
          startsAt: ts.nullable(),
          endsAt: ts.nullable(),
          joinUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(200)]),
          guestCanCreate: z.boolean(),
          guestCanPickTeam: z.boolean(),
          guestCanEditOwn: z.boolean(),
          defaultPoints: points,
          drawRule: z.enum(['split', 'none', 'full']),
          mvpVoting: z.boolean(),
          networkScan: z.boolean(),
          steamPolling: z.boolean(),
          scenes: z
            .array(
              z.object({ id: text(40), enabled: z.boolean(), seconds: z.number().int().min(4).max(600) }),
            )
            .max(60),
        })
        .partial(),
      (i) => {
        const next = { ...store.settings(), ...i };
        if (next.startsAt && next.endsAt && next.endsAt <= next.startsAt)
          throw new UserError('Das Ende liegt vor dem Anfang');
        store.saveSettings(i as Partial<Settings>);
      },
    ),
    'steam.key': define(
      'admin',
      z.object({
        key: z
          .string()
          .trim()
          .regex(/^([0-9A-Fa-f]{32})?$/, 'kein Steam-Schlüssel'),
      }),
      async (i) => {
        if (i.key) db.setKv('steamKey', i.key);
        else db.run("DELETE FROM kv WHERE key = 'steamKey'");
        await steam.poll();
        return { ok: steam.error === null, error: steam.error };
      },
    ),
    'steam.poll': define('admin', z.object({}), async () => {
      await steam.poll();
      return { ok: steam.error === null, error: steam.error };
    }),

    'team.save': define(
      'admin',
      z.object({
        id: id.optional(),
        name: text(30).min(1),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      }),
      (i) => {
        if (i.id) {
          if (!db.update('teams', i.id, { name: i.name, color: i.color }))
            throw new UserError('Team nicht gefunden', 404);
          return { id: i.id };
        }
        if (store.teams().length >= 8) throw new UserError('Mehr als acht Teams gehen nicht');
        return { id: db.insert('teams', { name: i.name, color: i.color }) };
      },
    ),
    'team.delete': define('admin', z.object({ id }), (i) => {
      const used = store.matches().some((m) => m.state === 'done' && i.id in m.awarded);
      if (used) throw new UserError('Dieses Team hat schon Ergebnisse und lässt sich nicht mehr löschen');
      db.run('DELETE FROM teams WHERE id = ?', i.id);
    }),
    'team.shuffle': define('admin', z.object({ all: z.boolean().default(false) }), (i) => {
      const teams = store.teams();
      if (teams.length === 0) throw new UserError('Es gibt noch keine Teams');
      const people = store.people();
      const count = new Map(teams.map((t) => [t.id, 0]));
      if (!i.all) for (const p of people) if (p.teamId) count.set(p.teamId, (count.get(p.teamId) ?? 0) + 1);
      const open = people
        .filter((p) => i.all || p.teamId === null)
        .map((p) => ({ p, r: Math.random() }))
        .sort((a, b) => a.r - b.r);
      db.tx(() => {
        for (const { p } of open) {
          const [teamId] = [...count].sort((a, b) => a[1] - b[1])[0]!;
          count.set(teamId, count.get(teamId)! + 1);
          db.update('people', p.id, { team_id: teamId });
        }
      });
    }),

    'person.save': define(
      'admin',
      z.object({ id: id.optional(), ...profile, photo: photo.nullable().optional() }),
      async (i) => {
        const old = i.id ? store.person(i.id) : null;
        const steamId = i.steam ? await steam.resolve(i.steam) : null;
        const file = i.photo ? files.savePhotoUrl(i.photo) : i.photo;
        const personId = store.savePerson(i.id ?? null, {
          name: i.name,
          nickname: i.nickname,
          teamId: i.teamId,
          steamId,
          days: i.days,
          ...(file !== undefined && { photo: file }),
        });
        if (old && file !== undefined) files.deletePhoto(old.photo);
        if (old && old.steamId !== steamId) {
          steam.forget(old);
          db.run('DELETE FROM owned_games WHERE person_id = ?', old.id);
        }
        app.pollSoon();
        return { id: personId };
      },
    ),
    'person.delete': define('admin', z.object({ id }), (i) => {
      const p = store.person(i.id);
      steam.forget(p);
      db.run('DELETE FROM people WHERE id = ?', i.id);
      files.deletePhoto(p.photo);
    }),
    'person.override': define(
      'admin',
      z.object({ id, value: z.enum(['here', 'gone']).nullable() }),
      (i) => void db.update('people', i.id, { override: i.value }),
    ),
    'person.newCode': define('admin', z.object({ id }), (i) => {
      store.person(i.id);
      db.tx(() => {
        db.update('people', i.id, { link_code: store.newLinkCode() });
        db.run('DELETE FROM devices WHERE person_id = ?', i.id);
      });
    }),
    'device.assign': define('admin', z.object({ personId: id, mac: z.string().max(40) }), (i) => {
      store.person(i.personId);
      const mac = normaliseMac(i.mac);
      if (!mac) throw new UserError('Das ist keine gültige MAC-Adresse');
      if (db.get('SELECT 1 FROM devices WHERE mac = ? AND person_id = ?', mac, i.personId))
        throw new UserError('Dieses Gerät ist schon zugeordnet');
      db.insert('devices', {
        person_id: i.personId,
        token_hash: null,
        label: 'Von Hand zugeordnet',
        mac,
        ip: null,
        last_seen: 0,
        created_at: Date.now(),
      });
    }),
    'device.delete': remove('devices', 'Gerät nicht gefunden'),

    'game.save': define(
      'admin',
      z.object({
        id: id.optional(),
        name: text(60).min(1),
        kind: z.enum(['pc', 'console', 'irl', 'quiz']),
        icon: text(8).default('🎮'),
        steamAppId: z
          .number()
          .int()
          .positive()
          .max(2 ** 31)
          .nullable()
          .default(null),
        rules: text(4000).default(''),
      }),
      (i) => {
        const row = {
          name: i.name,
          kind: i.kind,
          icon: i.icon || '🎮',
          steam_app_id: i.steamAppId,
          rules: i.rules,
        };
        if (!i.id) return { id: db.insert('games', row) };
        if (!db.update('games', i.id, row)) throw new UserError('Spiel nicht gefunden', 404);
        return { id: i.id };
      },
    ),
    'game.delete': remove('games', 'Spiel nicht gefunden'),

    'match.save': define(
      'admin',
      z.object({
        id: id.optional(),
        title: text(80).default(''),
        gameId: id.nullable().default(null),
        teamSize: z.number().int().min(0).max(50),
        scheduledAt: ts.nullable().default(null),
        location: text(60).default(''),
        points,
        bestOf: z.number().int().min(1).max(99).default(1),
        note: text(1000).default(''),
        state: z.enum(['idea', 'planned', 'lineup']).optional(),
      }),
      (i) => {
        const game = i.gameId ? store.games().find((g) => g.id === i.gameId) : undefined;
        if (i.gameId && !game) throw new UserError('Dieses Spiel gibt es nicht');
        const title = i.title || game?.name;
        if (!title) throw new UserError('Bitte einen Titel oder ein Spiel angeben');
        const row = {
          title,
          game_id: i.gameId,
          team_size: i.teamSize,
          scheduled_at: i.scheduledAt,
          location: i.location,
          points: i.points,
          best_of: i.bestOf,
          note: i.note,
        };
        if (!i.id) return { id: db.insert('matches', { ...row, state: i.state ?? 'planned' }) };
        const old = store.match(i.id);
        db.tx(() => {
          db.update('matches', old.id, row);
          // Changing the value of a finished match also corrects the points already given.
          if (old.state === 'done' && old.points !== i.points)
            store.finishMatch(old.id, old.scores, old.winnerTeamId);
        });
        return { id: old.id };
      },
    ),
    'match.delete': remove('matches', 'Match nicht gefunden'),
    'match.lineup': define(
      'admin',
      z.object({ id, players: z.array(z.object({ personId: id, teamId: id })).max(100) }),
      (i) => store.setLineup(i.id, i.players),
    ),
    'match.state': define(
      'admin',
      z.object({ id, state: z.enum(['idea', 'planned', 'lineup', 'live', 'cancelled']) }),
      (i) => {
        if (i.state === 'live') {
          store.fillWholeTeam(i.id, (p) => app.presence.current[p.id]?.status !== 'offline');
        }
        store.setMatchState(i.id, i.state);
        db.run('DELETE FROM mvp_votes WHERE match_id = ?', i.id);
      },
    ),
    'match.scores': define('admin', z.object({ id, scores }), (i) => {
      const m = store.match(i.id);
      if (m.state === 'done') throw new UserError('Das Match ist schon beendet');
      db.update('matches', m.id, { scores: JSON.stringify(i.scores) });
    }),
    'match.finish': define(
      'admin',
      z.object({ id, scores: scores.default({}), winnerTeamId: id.nullable().optional() }),
      (i) => app.finishMatch(i.id, i.scores, 'Admin', i.winnerTeamId),
    ),
    'match.mvp': define('admin', z.object({ id, personId: id.nullable() }), (i) => {
      store.match(i.id);
      db.update('matches', i.id, { mvp_id: i.personId });
    }),

    'points.add': define(
      'admin',
      z.object({ teamId: id, points: z.number().min(-10_000).max(10_000), reason: text(100).min(1) }),
      (i) => {
        db.insert('adjustments', { team_id: i.teamId, points: i.points, reason: i.reason, at: Date.now() });
      },
    ),
    'points.delete': remove('adjustments', 'Eintrag nicht gefunden'),

    'schedule.save': define(
      'admin',
      z.object({
        id: id.optional(),
        title: text(80).min(1),
        at: ts,
        minutes: z.number().int().min(1).max(3000).nullable().default(null),
        location: text(60).default(''),
        icon: text(8).default(''),
      }),
      ({ id: itemId, ...row }) => {
        if (!itemId) return { id: db.insert('schedule', row) };
        if (!db.update('schedule', itemId, row)) throw new UserError('Eintrag nicht gefunden', 404);
        return { id: itemId };
      },
    ),
    'schedule.delete': remove('schedule', 'Eintrag nicht gefunden'),

    'announcement.save': define(
      'admin',
      z.object({
        id: id.optional(),
        text: text(300).min(1),
        countdownTo: ts.nullable().default(null),
        active: z.boolean().default(true),
      }),
      (i) => {
        const row = { text: i.text, countdown_to: i.countdownTo, active: i.active ? 1 : 0 };
        if (i.id) {
          if (!db.update('announcements', i.id, row)) throw new UserError('Ansage nicht gefunden', 404);
          return;
        }
        db.insert('announcements', { ...row, at: Date.now() });
        if (i.active) hub.emit({ name: 'announcement', text: i.text });
      },
    ),
    'announcement.delete': remove('announcements', 'Ansage nicht gefunden'),

    'screen.pin': define('admin', z.object({ scene: text(40).nullable() }), (i) => {
      app.screen.pinned = i.scene;
      db.setKv('pinnedScene', i.scene);
    }),
    'screen.next': define('admin', z.object({}), () => hub.emit({ name: 'screen-next' })),
    'screen.reload': define('admin', z.object({}), () => hub.emit({ name: 'reload' })),
    'screen.celebrate': define('admin', z.object({ text: text(80).min(1) }), (i) =>
      hub.emit({ name: 'celebrate', text: i.text }),
    ),

    'session.delete': remove('sessions', 'Eintrag nicht gefunden'),

    'extension.enable': define('admin', z.object({ id: text(40), enabled: z.boolean() }), (i) =>
      extensions.setEnabled(i.id, i.enabled),
    ),
    'extension.configure': define(
      'admin',
      z.object({
        id: text(40),
        values: z.record(z.string(), z.union([z.number(), z.boolean(), z.string().max(2000)])),
      }),
      (i) => extensions.configure(i.id, i.values),
    ),
    'backup.now': define('admin', z.object({}), () => files.backup(store)),
  };
}
