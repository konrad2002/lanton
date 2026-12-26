import { HOUR, localDate, MINUTE } from '../shared/util.ts';
import type { Store } from './store.ts';

/** Invented people and results for development and screenshots. Only fills an empty database. */
export function seedDemo(store: Store): void {
  if (store.people().length > 0) return;
  const { db } = store;
  const now = Date.now();
  const start = new Date(now);
  start.setDate(start.getDate() - 1);
  start.setHours(14, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 2);
  end.setHours(16);

  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!;

  db.tx(() => {
    store.saveSettings({
      eventName: 'Winter-LAN',
      tagline: 'Drei Tage, zwei Teams',
      location: 'Gemeindehaus',
      startsAt: start.getTime(),
      endsAt: end.getTime(),
    });
    const [a, b] = store.teams();
    db.update('teams', a!.id, { name: 'Die Glühwürmchen', color: '#f2a516' });
    db.update('teams', b!.id, { name: 'Nachtschicht', color: '#7c5cff' });
    const names = [
      ['Anna Beispiel', 'Pixelanna'],
      ['Ben Muster', 'Benjo'],
      ['Clara Test', null],
      ['David Probe', 'Dave'],
      ['Emma Demo', 'Emmaculate'],
      ['Finn Vorlage', null],
      ['Greta Entwurf', 'gg_reta'],
      ['Hannes Platzhalter', 'Hanno'],
      ['Ida Fiktiv', null],
      ['Jonas Exempel', 'Jojo'],
      ['Kim Modell', 'KIMchi'],
      ['Leo Schablone', null],
      ['Mia Skizze', 'Miamau'],
      ['Noah Attrappe', 'N0ah'],
    ] as const;
    const days = [0, 1, 2].map((d) => localDate(start.getTime() + d * 24 * HOUR));
    const people = names.map(([name, nickname], i) =>
      store.savePerson(null, {
        name,
        nickname,
        teamId: i % 2 ? b!.id : a!.id,
        steamId: `7656119000000${String(1000 + i)}`,
        days: i === 5 ? [days[0]!] : i === 8 ? days.slice(1) : days,
      }),
    );
    const game = (name: string) => store.games().find((g) => g.name === name)!.id;
    db.insert('games', {
      name: 'One in a Crillion',
      kind: 'irl',
      icon: '🎲',
      steam_app_id: null,
      rules: 'Alle gegen das Glück.',
    });

    const match = (title: string, g: string, size: number, at: number, points: number, location: string) =>
      db.insert('matches', {
        title,
        game_id: game(g),
        team_size: size,
        state: 'planned',
        scheduled_at: at,
        points,
        best_of: size === 1 ? 3 : 1,
        location,
      });
    const lineup = (id: number, size: number, offset: number) => {
      const n = size === 0 ? 7 : size;
      store.setLineup(
        id,
        Array.from({ length: n }, (_, i) => [
          { personId: people[((offset + i) * 2) % 14]!, teamId: a!.id },
          { personId: people[((offset + i) * 2 + 1) % 14]!, teamId: b!.id },
        ]).flat(),
      );
    };
    const t0 = start.getTime();
    const played: [string, string, number, number, number, [number, number], number][] = [
      ['Eröffnungsduell', 'Tischtennis', 1, 1, 2, [2, 1], 1],
      ['Dust II, erste Runde', 'Counter-Strike 2', 5, 2.5, 5, [9, 13], 0],
      ['Doppel am Tisch', 'Tischtennis', 2, 4.5, 2, [1, 2], 2],
      ['Autoball', 'Rocket League', 2, 6, 3, [5, 3], 3],
      ['Kneipenquiz', 'Quiz', 0, 7.5, 5, [18, 18], 0],
      ['Burgkampf', 'Minecraft', 3, 9, 4, [3, 1], 4],
    ];
    for (const [title, g, size, h, points, result, offset] of played) {
      const id = match(
        title,
        g,
        size,
        t0 + h * HOUR,
        points,
        size === 1 || g === 'Tischtennis' ? 'Keller' : 'Saal',
      );
      const from = t0 + h * HOUR;
      if (from > now - HOUR) continue;
      lineup(id, size, offset);
      db.update('matches', id, { state: 'live', started_at: from, finished_at: from + 40 * MINUTE });
      store.finishMatch(id, { [a!.id]: result[0], [b!.id]: result[1] });
    }
    const live = match('Rache auf Mirage', 'Counter-Strike 2', 5, now - 15 * MINUTE, 5, 'Saal');
    lineup(live, 5, 1);
    db.update('matches', live, {
      state: 'live',
      started_at: now - 15 * MINUTE,
      scores: JSON.stringify({ [a!.id]: 6, [b!.id]: 4 }),
    });
    match('Autoball, Rückspiel', 'Rocket League', 3, now + 90 * MINUTE, 3, 'Saal');
    match('Tischtennis-Finale', 'Tischtennis', 1, now + 3 * HOUR, 3, 'Keller');
    match('Alles oder nichts', 'One in a Crillion', 0, now + 5 * HOUR, 8, 'Saal');

    const plan: [string, string, number][] = [
      ['Pizza', '🍕', now + 45 * MINUTE],
      ['Spaziergang', '🌲', now + 4 * HOUR],
      ['Frühstück', '🥐', now + 15 * HOUR],
    ];
    for (const [title, icon, at] of plan) db.insert('schedule', { title, icon, at });
    db.insert('announcements', {
      text: 'Pizza kommt gleich, bitte Tische freiräumen',
      countdown_to: now + 45 * MINUTE,
      at: now,
    });

    const apps: [string, number | null][] = [
      ['Counter-Strike 2', 730],
      ['Rocket League', 252950],
      ['Age of Empires II: Definitive Edition', 813780],
      ['Left 4 Dead 2', 550],
      ['Factorio', 427520],
      ['Minecraft', null],
    ];
    for (const person of people) {
      let t = t0 + random() * 2 * HOUR;
      while (t < now - 40 * MINUTE) {
        const [name, app_id] = random() < 0.5 ? apps[0]! : pick(apps);
        const e = Math.min(now - 20 * MINUTE, t + (0.4 + random() * 2) * HOUR);
        const hour = new Date(t).getHours();
        if (hour >= 10 || hour < 2 || random() < 0.15) {
          db.insert('sessions', {
            person_id: person,
            name,
            app_id,
            source: app_id ? 'steam' : 'manual',
            started_at: Math.round(t),
            ended_at: Math.round(e),
            last_seen: Math.round(e),
          });
        }
        t = e + random() * 1.5 * HOUR;
      }
    }
  });
}
