import type { ExtensionContext } from '@lanton/server';
import { champion, createRounds, setWinner, type Tournament } from './logic.ts';

export default function tournament(ctx: ExtensionContext) {
  const { z } = ctx;
  let list = ctx.storage.get<Tournament[]>('list', []);
  const publish = () => {
    ctx.storage.set('list', list);
    ctx.publish(list);
  };

  ctx.action(
    'create',
    {
      role: 'admin',
      input: z.object({
        title: z.string().trim().min(1).max(60),
        people: z.array(z.number().int()).min(2).max(64),
        size: z.number().int().min(1).max(5),
      }),
    },
    (i) => {
      const known = new Set(ctx.people().map((p) => p.id));
      const people = [...new Set(i.people)]
        .filter((id) => known.has(id))
        .map((id) => ({ id, r: Math.random() }))
        .sort((a, b) => a.r - b.r)
        .map((x) => x.id);
      const entries: number[][] = [];
      while (people.length > 0) entries.push(people.splice(0, i.size));
      if (entries.length < 2) throw new Error('Dafür sind es zu wenige Leute');
      const id = Math.max(0, ...list.map((t) => t.id)) + 1;
      list = [{ id, title: i.title, entries, rounds: createRounds(entries.length) }, ...list].slice(0, 12);
      publish();
    },
  );

  ctx.action(
    'winner',
    {
      role: 'admin',
      input: z.object({
        id: z.number().int(),
        round: z.number().int().min(0),
        index: z.number().int().min(0),
        winner: z.number().int().min(0).nullable(),
      }),
    },
    (i) => {
      const t = list.find((x) => x.id === i.id);
      const slot = t?.rounds[i.round]?.[i.index];
      if (!t || !slot) throw new Error('Diese Begegnung gibt es nicht');
      if (slot.a === null || slot.b === null) throw new Error('Hier fehlt noch ein Gegner');
      if (i.winner !== null && i.winner !== slot.a && i.winner !== slot.b)
        throw new Error('Dieser Eintrag spielt hier nicht mit');
      const before = champion(t);
      setWinner(t.rounds, i.round, i.index, i.winner);
      publish();
      const first = champion(t);
      if (first !== null && first !== before) {
        const people = ctx.people();
        const names = t.entries[first]!.map((id) => people.find((p) => p.id === id))
          .map((p) => p?.nickname || p?.name || '?')
          .join(' und ');
        ctx.celebrate(`${names}: ${t.title} gewonnen!`);
      }
    },
  );

  ctx.action('delete', { role: 'admin', input: z.object({ id: z.number().int() }) }, (i) => {
    list = list.filter((t) => t.id !== i.id);
    publish();
  });
  publish();
}
