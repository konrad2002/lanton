import { randomInt } from 'node:crypto';
import type { ExtensionContext } from '@lanton/server';

export interface Spin {
  id: number;
  title: string;
  entries: string[];
  winner: number;
  at: number;
}
export const SPIN_MS = 7000;

export default function wheel(ctx: ExtensionContext) {
  const { z } = ctx;
  let stop = () => {};
  ctx.publish(ctx.storage.get<Spin | null>('last', null));

  ctx.action(
    'spin',
    {
      role: 'admin',
      input: z.object({
        title: z.string().trim().max(60),
        entries: z.array(z.string().trim().min(1).max(40)).min(2).max(40),
      }),
    },
    (i) => {
      // The server draws, the pages only show it. So every screen lands on the same entry.
      const spin: Spin = { id: Date.now(), ...i, winner: randomInt(i.entries.length), at: Date.now() };
      ctx.storage.set('last', spin);
      ctx.publish(spin);
      ctx.focusScreen();
      stop();
      stop = ctx.setTimeout(() => {
        ctx.celebrate(spin.entries[spin.winner]!);
        stop = ctx.setTimeout(() => ctx.releaseScreen(), 12_000);
      }, SPIN_MS + 1200);
      return { winner: spin.entries[spin.winner] };
    },
  );
}
