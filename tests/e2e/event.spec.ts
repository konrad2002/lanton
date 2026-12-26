import { type BrowserContext, devices, expect, type Page, test } from '@playwright/test';

// One story in order: every step builds on the one before, like the real event.
test.describe.configure({ mode: 'serial' });

const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
let adminContext: BrowserContext;
let phoneContext: BrowserContext;
let admin: Page;
let phone: Page;
let screen: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  adminContext = await browser.newContext();
  phoneContext = await browser.newContext({ ...devices['Pixel 7'] });
  admin = await adminContext.newPage();
  phone = await phoneContext.newPage();
  screen = await (await browser.newContext()).newPage();
  for (const p of [admin, phone, screen]) {
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => void d.accept());
  }
});
test.afterAll(() => {
  expect(errors).toEqual([]);
});

test('admin logs in and sets up the event', async () => {
  await admin.goto('/admin');
  await admin.getByLabel('Passwort').fill('falsch');
  await admin.getByRole('button', { name: 'Anmelden' }).click();
  await expect(admin.getByText('Falsches Passwort')).toBeVisible();
  await admin.getByLabel('Passwort').fill('e2e-passwort');
  await admin.getByRole('button', { name: 'Anmelden' }).click();
  await expect(admin.getByRole('heading', { name: 'Jetzt' })).toBeVisible();

  await admin.goto('/admin/settings');
  await admin.getByLabel('Name', { exact: true }).fill('Test-LAN');
  await admin.getByRole('button', { name: 'Speichern' }).first().click();
  await expect(admin).toHaveTitle('Test-LAN');

  await admin.goto('/admin/people');
  for (const name of ['Rita', 'Bodo']) {
    await admin.getByRole('button', { name: 'Person anlegen' }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill(name);
    await dialog.getByRole('button', { name: name === 'Rita' ? 'Team Rot' : 'Team Blau' }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toBeHidden();
  }
});

test('a guest joins with a photo from the phone', async () => {
  await phone.goto('/');
  await phone.getByText('Mach mit').click();
  await phone.getByLabel('Name', { exact: true }).fill('Gustav');
  await phone
    .getByLabel('Foto auswählen')
    .setInputFiles({ name: 'ich.png', mimeType: 'image/png', buffer: PHOTO });
  await expect(phone.getByAltText('Dein Bild')).toBeVisible();
  await phone.getByRole('button', { name: 'Team Rot' }).click();
  await phone.getByRole('button', { name: 'Profil anlegen' }).click();
  await expect(phone.getByRole('heading', { name: 'Test-LAN' })).toBeVisible();
  await phone.goto('/people');
  await expect(phone.getByText('3 von 3')).toBeHidden();
  await phone.getByText('Gustav').click();
  await expect(phone.getByText('Code für dein zweites Gerät')).toBeVisible();
});

test('a spontaneous match from the lineup to the winner on the projector', async () => {
  await screen.goto('/screen');
  await admin.goto('/admin');
  await admin.getByRole('button', { name: 'Neues Match starten' }).click();
  await admin.getByRole('button', { name: 'Tischtennis' }).click();
  await admin.getByRole('button', { name: '1 gegen 1' }).click();
  await admin.getByRole('button', { name: 'Weiter zur Aufstellung' }).click();
  const lineup = admin.getByRole('dialog');
  await lineup.getByRole('button', { name: 'Gustav' }).click();
  await lineup.getByRole('button', { name: 'Bodo' }).click();
  await lineup.getByRole('button', { name: 'Speichern' }).click();
  await expect(screen.getByRole('heading', { name: 'Tischtennis' })).toBeVisible();
  await expect(screen.getByText('Gustav')).toBeVisible();

  await admin.getByRole('button', { name: 'Match starten', exact: true }).click();
  await admin.getByRole('button', { name: 'Team Rot plus' }).click();
  await admin.getByRole('button', { name: 'Team Rot plus' }).click();
  await phone.goto('/');
  await expect(phone.locator('.versus .score').first()).toHaveText('2');
  await admin.getByRole('button', { name: 'Beenden, Stand gilt' }).click();
  await expect(screen.getByText('Team Rot gewinnt')).toBeVisible();
  await expect(phone.locator('.scoreboard .sides b').first()).toHaveText('3');
  // The guest is asked for the MVP, but cannot vote for themselves.
  await expect(phone.getByRole('button', { name: 'Gustav' })).toBeDisabled();
  await phone.getByRole('button', { name: 'Bodo' }).click();
  await expect(phone.getByText('Wer war MVP')).toBeHidden();
});

test('playing something Steam does not know', async () => {
  await phone.getByRole('button', { name: 'Ich spiele' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Minecraft' }).click();
  await expect(phone.getByRole('button', { name: 'Minecraft beenden' })).toBeVisible();
});

test('quiz on phone and projector', async () => {
  await admin.goto('/admin/extensions/quiz');
  await admin.getByRole('button', { name: 'Starten' }).first().click();
  await phone.getByText('Quiz läuft').click();
  await phone.getByRole('button', { name: 'Ich bin dabei' }).click();
  await admin.getByRole('button', { name: 'Erste Frage' }).click();
  await expect(screen.getByRole('heading', { name: 'Wofür steht die Abkürzung LAN?' })).toBeVisible();
  await phone.getByRole('button', { name: 'Local Area Network' }).click();
  await expect(phone.getByText('Du bekommst')).toBeVisible();
  await admin.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(phone.getByText('Gerade läuft kein Quiz')).toBeVisible();
});

test('poll, tip, tournament and wheel', async () => {
  await admin.goto('/admin/extensions/polls');
  await admin.getByLabel('Frage').fill('Pizza?');
  await admin.getByLabel('Antworten, eine pro Zeile').fill('Salami\nFunghi');
  await admin.getByRole('button', { name: 'Abstimmung starten' }).click();
  await phone.goto('/x/polls');
  await phone.getByRole('button', { name: 'Funghi' }).click();
  await expect(phone.getByText('1 Stimme')).toBeVisible();

  await admin.goto('/admin/matches');
  await admin.getByRole('button', { name: 'Match planen' }).click();
  await admin.getByRole('button', { name: 'Rocket League' }).click();
  await admin.getByRole('button', { name: 'Speichern' }).click();
  await phone.goto('/x/predictions');
  await phone.getByRole('button', { name: 'Team Blau' }).click();
  await expect(phone.getByRole('button', { name: 'Team Blau' })).toHaveAttribute('aria-pressed', 'true');

  await admin.goto('/admin/extensions/tournament');
  await admin.getByLabel('Name des Turniers').fill('Cup');
  for (const name of ['Rita', 'Bodo', 'Gustav']) {
    const b = admin.getByRole('button', { name, exact: true });
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
  }
  await admin.getByRole('button', { name: 'Auslosen' }).click();
  await expect(admin.getByText('Halbfinale')).toBeVisible();

  await admin.goto('/admin/extensions/wheel');
  await admin.getByRole('button', { name: 'Alle Spiele' }).click();
  await admin.getByRole('button', { name: 'Drehen' }).click();
  await expect(screen.getByRole('img', { name: /Glücksrad/ })).toBeVisible();
});

test('every page fits on a phone without errors', async () => {
  for (const path of [
    '/',
    '/matches',
    '/match/1',
    '/people',
    '/person/3',
    '/stats',
    '/more',
    '/program',
    '/shared-games',
    '/x/tournament',
  ]) {
    await phone.goto(path);
    await expect(phone.locator('main')).not.toBeEmpty();
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
