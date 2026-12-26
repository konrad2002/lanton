import { randomBytes } from 'node:crypto';
import { accessSync, constants, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from './app.ts';
import { FakeSteam } from './steam.ts';

const env = process.env;
const port = Number(env.PORT ?? 3000);

/** Secrets can also come from a file, e.g. a Docker secret. */
function secret(name: string): string | undefined {
  const file = env[`${name}_FILE`];
  return (file ? readFileSync(file, 'utf8') : env[name])?.trim() || undefined;
}

const dataDir = resolve(env.DATA_DIR ?? 'data');
try {
  mkdirSync(dataDir, { recursive: true });
  accessSync(dataDir, constants.W_OK);
} catch {
  console.error(`Cannot write to ${dataDir}. In Docker: sudo chown -R 1000:1000 data`);
  process.exit(1);
}

const app = new App({
  dataDir,
  port: Number(env.PUBLIC_PORT ?? port),
  adminPassword: secret('ADMIN_PASSWORD'),
  steamKey: secret('STEAM_API_KEY'),
  steam: env.DEMO === '1' ? new FakeSteam() : undefined,
  trustProxy: env.TRUST_PROXY === '1',
});

if (!app.auth.hasPassword()) {
  const password = randomBytes(6).toString('base64url');
  app.auth.setPassword(password);
  console.log(`\n  Admin password (shown only once): ${password}\n`);
}

// One faulty extension must not end the event. Anything else restarts cleanly through Docker.
process.on('unhandledRejection', (e) => {
  if (!app.extensions.blame(e)) console.error('Unhandled rejection:', e);
});
process.on('uncaughtException', (e) => {
  if (app.extensions.blame(e)) return;
  console.error('Uncaught exception:', e);
  process.exit(1);
});

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 5000).unref();
    void app.close().then(() => process.exit(0));
  });
}

if (env.DEMO === '1') {
  const { seedDemo } = await import('./demo.ts');
  seedDemo(app.store);
}
await app.start();
await app.http.listen({ port, host: env.HOST ?? '0.0.0.0' });
console.log(`Running on port ${port}`);
