import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

/** Takes pictures of a running demo: node scripts/screenshots.ts <url> <folder> [name…] */
const [url = 'http://localhost:3000', out = 'docs/images', ...only] = process.argv.slice(2);
const shots: [string, string, number, number, boolean?][] = [
  ['home', '/', 390, 844],
  ['home-wide', '/', 1280, 900],
  ['matches', '/matches', 390, 844],
  ['stats', '/stats', 1280, 1500],
  ['person', '/person/1', 390, 1100],
  ['people', '/people', 1280, 800],
  ['join', '/join', 390, 1000],
  ['admin', '/admin', 1280, 900, true],
  ['admin-phone', '/admin', 390, 844, true],
  ['admin-people', '/admin/people', 1280, 900, true],
  ['admin-screen', '/admin/screen', 1280, 1000, true],
];
const scenes = ['score', 'next', 'playing', 'people', 'history', 'toplist', 'games', 'achievements', 'join'];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const guest = await browser.newContext();
const admin = await browser.newContext();
const post = (name: string, data: unknown) => admin.request.post(`${url}/api/do/${name}`, { data });
const login = await post('admin.login', { password: process.env.ADMIN_PASSWORD ?? 'admin' });
if (!login.ok()) throw new Error('Login failed');

const wanted = (name: string) => only.length === 0 || only.includes(name);
const shoot = async ([name, path, width, height, asAdmin]: (typeof shots)[number]) => {
  const page = await (asAdmin ? admin : guest).newPage();
  page.on('pageerror', (e) => console.error(`${name}: ${e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(url + path);
  await page.waitForTimeout(700);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) console.error(`${name}: ${wide}px too wide`);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
};
const queue = shots.filter(([name]) => wanted(name));
await Promise.all(
  [1, 2, 3].map(async () => {
    for (let s = queue.shift(); s; s = queue.shift()) await shoot(s);
  }),
);
const live = (await (await guest.request.get(`${url}/api/health`)).json()) as { ok: boolean };
if (live.ok) {
  const page = await guest.newPage();
  page.on('pageerror', (e) => console.error(`screen: ${e.message}`));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${url}/screen`);
  for (const s of [...scenes, 'match']) {
    if (!wanted(`screen-${s}`)) continue;
    await post('screen.pin', { scene: s === 'match' ? 'match:7' : s });
    await page.waitForTimeout(1100);
    await page.screenshot({ path: `${out}/screen-${s}.png` });
  }
  await post('screen.pin', { scene: null });
}
await browser.close();
