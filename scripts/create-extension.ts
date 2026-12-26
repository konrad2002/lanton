import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** npm run create-extension -- my-idea "My idea" */
const [id, name = id] = process.argv.slice(2);
if (!id || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) {
  console.error(
    'Usage: npm run create-extension -- <id> "<name>"   (id: lower case letters, digits, dashes)',
  );
  process.exit(1);
}
const dir = join(import.meta.dirname, '..', 'extensions', id);
if (existsSync(dir)) {
  console.error(`${dir} already exists`);
  process.exit(1);
}
mkdirSync(dir);
const files: Record<string, string> = {
  'extension.json': `${JSON.stringify(
    {
      id,
      name,
      description: 'Was macht diese Erweiterung?',
      version: '1.0.0',
      icon: '🧩',
      enabledByDefault: true,
      pages: { guest: true, screen: true, admin: true },
      settings: [{ key: 'step', label: 'Schrittweite', type: 'number', default: 1 }],
    },
    null,
    2,
  )}\n`,
  'server.ts': `import type { ExtensionContext } from '@lanton/server';

export interface PublicState {
  count: number;
}

export default function setup(ctx: ExtensionContext) {
  const { z } = ctx;
  let count = ctx.storage.get('count', 0);

  const publish = () => {
    ctx.storage.set('count', count);
    ctx.publish({ count } satisfies PublicState);
  };

  ctx.action('add', { role: 'guest', input: z.object({}) }, (_input, { person }) => {
    count += ctx.setting<number>('step');
    ctx.log(\`\${person!.name} pressed the button\`);
    publish();
  });

  ctx.action('reset', { role: 'admin', input: z.object({}) }, () => {
    count = 0;
    publish();
  });

  publish();
}
`,
  'web.tsx': `import { Button, useExtension, useMyself } from '@lanton/web';
import type { PublicState } from './server.ts';

export function Guest() {
  const { state, act } = useExtension<PublicState>();
  const me = useMyself();
  return (
    <>
      <h1>${name}</h1>
      <p>Zusammen: {state?.count ?? 0}</p>
      <Button kind="primary" disabled={!me} onClick={() => act('add')}>
        Mitmachen
      </Button>
    </>
  );
}

/** Projector. Sizes in calc(var(--u) * n), where --u is one hundredth of the width. */
export function Screen() {
  const { state } = useExtension<PublicState>();
  return <h1 style={{ fontSize: 'calc(var(--u) * 20)' }}>{state?.count ?? 0}</h1>;
}

export function Admin() {
  const { act } = useExtension<PublicState>();
  return (
    <Button confirm="Zurücksetzen?" onClick={() => act('reset')}>
      Zurücksetzen
    </Button>
  );
}
`,
};
for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
console.log(`Created extensions/${id}. Start it with: npm run demo`);
