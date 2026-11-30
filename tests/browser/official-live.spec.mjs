import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Official races, live: the meeting itself is ridden, and what was ridden is the result. */
const shots = process.env.STUDBOOK_SHOTS;
const saved = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('studbook:standalone'));
  return key ? JSON.parse(localStorage.getItem(key)).state : null;
});


/** Take the reins: a first order can be refused (the stable's own order is still cooling), so ask again. */
async function takeReins(page) {
  const panel = page.locator('.rs-ride');
  for (let i = 0; i < 12; i += 1) {
    const button = panel.locator(i % 2 ? '.rs-order-hold' : '.rs-order-push');
    if (await button.isEnabled()) await button.click();
    await page.waitForTimeout(700);
    if ((await panel.locator('.rs-ride-state').textContent()) === 'Você está montando') return;
  }
  const seen = await page.evaluate(() => {
    const { scene } = window.__studbookRace;
    return { t: scene.t, playing: scene.playing, inputs: scene.inputs, receipts: scene.data.ride?.receipts, cool: scene.cool, notes: [...document.querySelectorAll('.rs-order')].map((b) => `${b.dataset.order}:${b.disabled}:${b.dataset.note ?? ''}`) };
  });
  throw new Error(`no order was taken: ${JSON.stringify(seen)}`);
}

test('offline: the meeting is ridden live and settled from the ride', async ({ page }) => {
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html?engine=causal&livespeed=5');
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="racing"]').click();
  const go = page.locator('#ride-official');
  await expect(go).toBeVisible();
  await expect(go).toHaveText('Montar esta reunião ao vivo');
  await go.click();
  await expect(page.locator('.race-stage canvas')).toBeVisible({ timeout: 20000 });
  // the meeting is at the post: the seed is fixed in the save and the field is closed
  const atPost = await saved(page);
  expect(atPost.post?.meeting).toBe(1);
  expect(atPost.meeting).toBe(1);
  await expect(page.locator('.rs-eyebrow').first()).toContainText('Corrida oficial · você monta');
  // official: no pause, no second speed, no skipping to the finish
  for (const name of ['Pausar', '2×', 'Ir para a chegada']) await expect(page.locator('.rs-controls button', { hasText: name })).toBeHidden();
  const panel = page.locator('.rs-ride');
  await expect(panel).toBeVisible();
  // an order before the off is not taken, and the button says why (this note used to throw in
  // the side view). Asked in one step, so a slow machine cannot let the gate open in between.
  const early = await page.evaluate(() => {
    const { scene } = window.__studbookRace;
    if (!scene.playing || scene.official.clock() >= 0) return null;
    scene.order('push');
    return { inputs: scene.inputs.length, note: document.querySelector('.rs-order-push').dataset.note };
  });
  if (early) expect(early).toEqual({ inputs: 0, note: 'aguarde a largada' });
  await expect.poll(async () => parseFloat(await page.locator('.rs-clock').textContent()), { timeout: 20000 }).toBeGreaterThan(3);
  await takeReins(page);
  if (shots) await page.screenshot({ path: `${shots}/official-live.png` });
  const result = page.locator('.rs-result');
  await expect(result).toBeVisible({ timeout: 60000 });
  await expect(result.locator('.rs-eyebrow')).toContainText(/Resultado oficial|Foto de chegada/);
  await expect(result.locator('.rs-note')).toContainText('este resultado decidiu a reunião');
  await expect(result.getByRole('button', { name: 'Montar de novo' })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/official-live-result.png` });
  // the save was settled by this very race: same hash, the rider's orders on the record
  const hash = await page.evaluate(() => window.__studbookRace.scene.data.hash);
  const after = await saved(page);
  expect(after.meeting).toBe(2);
  expect(after.post).toBe(null);
  expect(after.lastRace.official.hash).toBe(hash);
  expect(Object.values(after.lastRace.official.rides ?? {})[0]?.length).toBeGreaterThanOrEqual(1);
  await result.getByRole('button', { name: 'Ver o resultado no haras' }).click();
  await expect(page.locator('.race-stage')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('offline: leaving mid-race settles the meeting with the orders given so far', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html?engine=causal&livespeed=3');
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="racing"]').click();
  await page.locator('#ride-official').click();
  await expect(page.locator('.race-stage canvas')).toBeVisible({ timeout: 20000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.race-stage')).toHaveCount(0);
  const after = await saved(page);
  expect(after.meeting).toBe(2);
  expect(after.post).toBe(null);
  expect(after.lastRace.official.rides).toBeUndefined();
});

test('offline on the form score there is no live meeting, and the old button still runs it', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="racing"]').click();
  await expect(page.locator('#ride-official')).toBeHidden();
  await page.locator('#advance').click();
  await expect.poll(async () => (await saved(page))?.meeting).toBe(2);
});

/* ---------------------------------------------------------------- online, against the real server */
test.describe('online', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const port = 8990 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  let child, dataDir;
  test.beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'studbook-live-ui-'));
    child = spawn(process.execPath, [join(root, 'server/index.mjs')], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '10', LIVE_COUNTDOWN_MS: '4000', LIVE_SPEED: '5', STUDBOOK_RACE_ENGINE: 'causal', DEV_MAIL: '1', ACTION_LIMIT: '400' },
      stdio: 'ignore',
    });
    for (let i = 0; i < 100; i += 1) {
      try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('server did not start');
  });
  test.afterAll(async () => {
    child?.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 200));
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  });

  test('waiting for the off, then riding the official race on the room clock', async ({ page }) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
    const reg = await post('/api/register', null, { email: 'live@studbook.test', password: 'correct horse battery' });
    const horse = reg.state.view.horses.find((h) => h.age >= 2 && !h.retired);
    await post('/api/action', reg.token, { action: { type: 'enter', horseIds: [horse.id] } });
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
    await page.goto(`${base}/play#racing`);
    const go = page.locator('#ride-official');
    await expect(go).toBeVisible({ timeout: 20000 });
    await expect(go).toHaveText('Aguardar a largada e montar');
    await go.click();
    // the waiting room: a clock, and what waiting means
    const card = page.locator('.wait-card');
    await expect(card).toBeVisible();
    await expect(card.locator('#wait-title')).toHaveText('Aguardando a largada');
    await expect(card.locator('#wait-clock')).toHaveText(/^\d+:\d\d$/, { timeout: 10000 });
    if (shots) await page.screenshot({ path: `${shots}/official-wait.png` });
    // the clock runs out with the player waiting: the meeting goes to post and the race opens
    await expect(page.locator('.race-stage canvas')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.rs-eyebrow').first()).toContainText('Corrida oficial · você monta');
    const panel = page.locator('.rs-ride');
    await expect(panel).toBeVisible();
    await expect.poll(async () => parseFloat(await page.locator('.rs-clock').textContent()), { timeout: 30000 }).toBeGreaterThan(3);
    await takeReins(page);
    const result = page.locator('.rs-result');
    await expect(result).toBeVisible({ timeout: 60000 });
    await expect(result.locator('.rs-note')).toContainText('este resultado decidiu a reunião');
    // what the server saved is the race on this screen, with this rider's order
    const dir = join(dataDir, 'rooms');
    const file = (await readdir(dir)).find((name) => name.endsWith('.json'));
    await expect.poll(async () => JSON.parse(await readFile(join(dir, file), 'utf8')).state.post, { timeout: 15000 }).toBe(null);
    const state = JSON.parse(await readFile(join(dir, file), 'utf8')).state;
    await expect.poll(() => page.evaluate(() => window.__studbookRace.scene.data.hash), { timeout: 10000 }).toBe(state.lastRace.official.hash);
    expect(state.lastRace.official.rides[horse.id].length).toBeGreaterThanOrEqual(1);
    await result.getByRole('button', { name: 'Ver o resultado no haras' }).click();
    await expect(page.locator('.race-stage')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
  test('the page follows the room clock by itself: a meeting that closes shows without a reload', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const reg = await fetch(`${base}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'watcher@studbook.test', password: 'correct horse battery' }) }).then((r) => r.json());
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
    await page.goto(`${base}/play`);
    const clock = page.locator('.countdown').first();
    await expect(clock).toBeVisible({ timeout: 20000 });
    // which meeting the room line names (a player seen for the first time may get a fresh clock
    // for the same meeting, so the clock alone does not say the meeting was run)
    const meeting = () => page.evaluate(() => Number((document.querySelector('.roomline')?.textContent ?? '').match(/reunião (\d+)/)?.[1] ?? 0));
    await expect.poll(meeting, { timeout: 20000 }).toBeGreaterThan(0);
    const before = await meeting();
    // nothing is clicked: the clock runs out, the server settles the meeting, and the page shows the next one
    await expect.poll(meeting, { timeout: 45000 }).not.toBe(before);
    expect(errors).toEqual([]);
  });
});
