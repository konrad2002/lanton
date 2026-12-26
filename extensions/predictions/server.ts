import type { ExtensionContext } from '@lanton/server';
import { canTip, ranking, type Tips } from './logic.ts';

export interface PublicState {
  ranking: ReturnType<typeof ranking>;
  /** match id -> team id -> number of tips */
  counts: Record<string, Record<string, number>>;
}

export default function predictions(ctx: ExtensionContext) {
  const { z } = ctx;
  const tips = ctx.storage.get<Tips>('tips', {});

  const publish = () => {
    const matches = ctx.matches();
    const people = new Set(ctx.people().map((p) => p.id));
    const counts: PublicState['counts'] = {};
    const mine: Record<string, Record<string, number>> = {};
    for (const [matchId, list] of Object.entries(tips)) {
      const count: Record<string, number> = {};
      for (const [person, team] of Object.entries(list)) {
        count[team] = (count[team] ?? 0) + 1;
        mine[person] ??= {};
        mine[person][matchId] = team;
      }
      counts[matchId] = count;
    }
    ctx.publish({
      ranking: ranking(matches, tips, ctx.setting<number>('base')).filter((r) => people.has(r.personId)),
      counts,
    } satisfies PublicState);
    for (const [person, list] of Object.entries(mine)) ctx.publishTo(Number(person), list);
    const now = matches.find((m) => m.state === 'lineup');
    ctx.callout(now ? `Wer gewinnt „${now.title}“? Jetzt tippen!` : null);
  };

  ctx.action(
    'tip',
    { role: 'guest', input: z.object({ matchId: z.number().int(), teamId: z.number().int().min(0) }) },
    (i, { person }) => {
      const match = ctx.matches().find((m) => m.id === i.matchId);
      if (!match || !canTip(match)) throw new Error('Für dieses Match kann nicht mehr getippt werden');
      if (i.teamId !== 0 && !ctx.teams().some((t) => t.id === i.teamId))
        throw new Error('Dieses Team gibt es nicht');
      if (!ctx.setting<boolean>('ownMatch') && match.players.some((p) => p.personId === person!.id))
        throw new Error('Auf eigene Matches darf nicht getippt werden');
      tips[i.matchId] ??= {};
      tips[i.matchId]![person!.id] = i.teamId;
      ctx.storage.set('tips', tips);
      publish();
    },
  );

  ctx.onChange(publish);
  publish();
}
