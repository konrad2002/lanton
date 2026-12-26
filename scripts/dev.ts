import { type ChildProcess, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

/** Starts the server (restarts on changes) and Vite together. `--demo` uses invented data. */
const demo = process.argv.includes('--demo');
const dataDir = demo ? 'data/demo' : 'data/dev';
if (demo) rmSync(dataDir, { recursive: true, force: true });

const env = {
  ...process.env,
  PORT: '3001',
  PUBLIC_PORT: '3000',
  DATA_DIR: dataDir,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD ?? 'admin',
  ...(demo ? { DEMO: '1' } : {}),
};
const children: ChildProcess[] = [
  spawn(
    process.execPath,
    ['--watch', '--watch-path=server', '--watch-path=shared', '--watch-path=extensions', 'server/main.ts'],
    { env, stdio: 'inherit' },
  ),
  spawn('npx', ['vite'], { env, stdio: 'inherit' }),
];
console.log('Development: http://localhost:3000, admin password: admin (unless ADMIN_PASSWORD is set)');
const stop = () => {
  for (const c of children) c.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children) c.on('exit', stop);
