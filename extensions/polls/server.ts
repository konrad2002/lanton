import type { ExtensionContext } from '@lanton/server';

interface Poll {
  id: number;
  question: string;
  options: string[];
  multiple: boolean;
  open: boolean;
  votes: Record<string, number[]>;
}
/** Without names: who voted for what stays on the server. */
export type PublicPoll = Omit<Poll, 'votes'> & { counts: number[]; voters: number };

export default function polls(ctx: ExtensionContext) {
  const { z } = ctx;
  let list = ctx.storage.get<Poll[]>('polls', []);

  const publish = () => {
    ctx.storage.set('polls', list);
    ctx.publish(
      list.map(({ votes, ...p }) => ({
        ...p,
        counts: p.options.map((_, i) => Object.values(votes).filter((v) => v.includes(i)).length),
        voters: Object.keys(votes).length,
      })) satisfies PublicPoll[],
    );
    const people = new Set(list.flatMap((p) => Object.keys(p.votes)));
    for (const id of people) {
      ctx.publishTo(
        Number(id),
        Object.fromEntries(list.flatMap((p) => (p.votes[id] ? [[p.id, p.votes[id]]] : []))),
      );
    }
    const open = list.find((p) => p.open);
    ctx.callout(open ? `Abstimmung: ${open.question}` : null);
  };
  const find = (id: number) => {
    const poll = list.find((p) => p.id === id);
    if (!poll) throw new Error('Diese Abstimmung gibt es nicht mehr');
    return poll;
  };
  const byId = z.object({ id: z.number().int() });

  ctx.action(
    'vote',
    {
      role: 'guest',
      input: z.object({ id: z.number().int(), choice: z.array(z.number().int().min(0)).max(12) }),
    },
    (i, { person }) => {
      const poll = find(i.id);
      if (!poll.open) throw new Error('Diese Abstimmung ist schon vorbei');
      const choice = [...new Set(i.choice)].filter((c) => c < poll.options.length);
      if (!poll.multiple && choice.length > 1) throw new Error('Hier ist nur eine Antwort möglich');
      if (choice.length === 0) {
        delete poll.votes[person!.id];
        ctx.publishTo(person!.id, {});
      } else poll.votes[person!.id] = choice;
      publish();
    },
  );
  ctx.action(
    'create',
    {
      role: 'admin',
      input: z.object({
        question: z.string().trim().min(1).max(120),
        options: z.array(z.string().trim().min(1).max(60)).min(2).max(12),
        multiple: z.boolean(),
      }),
    },
    (i) => {
      const id = Math.max(0, ...list.map((p) => p.id)) + 1;
      list = [{ id, ...i, open: true, votes: {} }, ...list].slice(0, 30);
      publish();
    },
  );
  ctx.action('toggle', { role: 'admin', input: byId }, (i) => {
    const poll = find(i.id);
    poll.open = !poll.open;
    publish();
  });
  ctx.action('delete', { role: 'admin', input: byId }, (i) => {
    list = list.filter((p) => p.id !== i.id);
    publish();
  });
  publish();
}
