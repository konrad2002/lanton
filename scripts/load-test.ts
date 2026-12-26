import { WebSocket } from 'ws';

/**
 * Simulates many phones on a running demo: node scripts/load-test.ts [url] [clients]
 * Every client stays connected while the admin changes a score, and we measure how long the update takes.
 */
const [url = 'http://localhost:3000', count = '40'] = process.argv.slice(2);
const n = Number(count);
let bytes = 0;
const waiting = new Map<number, { start: number; left: number; done: (ms: number) => void }>();

const post = async (name: string, body: unknown, cookie = '') => {
  const res = await fetch(`${url}/api/do/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
  return res;
};
const login = await post('admin.login', { password: process.env.ADMIN_PASSWORD ?? 'admin' });
const cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;

let ready = 0;
const sockets = Array.from({ length: n }, () => {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/live`);
  ws.on('message', (raw) => {
    bytes += (raw as Buffer).length;
    const msg = JSON.parse(raw.toString());
    if (msg.name === 'mvp') ready++;
    if (msg.name !== 'announcements') return;
    const w = waiting.get(Number(msg.data[0]?.text));
    if (w && --w.left === 0) w.done(performance.now() - w.start);
  });
  ws.on('error', (e) => {
    console.error(e.message);
    process.exit(1);
  });
  return ws;
});
while (ready < n) await new Promise((r) => setTimeout(r, 20));
console.log(`${n} clients connected, ${Math.round(bytes / n / 1024)} kB each for the first load`);
bytes = 0;

const times: number[] = [];
for (let i = 1; i <= 50; i++) {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('An update did not reach everybody')), 5000);
    waiting.set(i, {
      start: performance.now(),
      left: n,
      done: (ms) => {
        clearTimeout(timeout);
        times.push(ms);
        resolve();
      },
    });
    void post('announcement.save', { text: String(i) }, cookie);
  });
}
times.sort((a, b) => a - b);
console.log(
  `Update reaches all clients: median ${times[25]!.toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms`,
);
for (const s of sockets) s.close();
