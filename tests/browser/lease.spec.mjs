import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Leasing on the league panel: an owner offers a horse, another player takes it and may enter it. */
const shots = process.env.STUDBOOK_SHOTS;
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = 10500 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let child, dataDir;
const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const signIn = (page, token) => page.addInitScript((t) => { localStorage.setItem('hf:studbook:token', t); localStorage.setItem('studbook:rode', '1'); }, token);

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'studbook-lease-ui-'));
  child = spawn(process.execPath, [join(root, 'server/index.mjs')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', LEAGUE_EVERY_MS: '20000', LEAGUE_CLOSE_MS: '4000', DEV_MAIL: '1', ACTION_LIMIT: '600' },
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

test('an owner offers a horse, a rider takes it and can enter it; the owner sees who rides', async ({ page, browser }) => {
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dona = await post('/api/register', null, { email: 'dona-ui@studbook.test', password: 'correct horse battery' });
  const joq = await post('/api/register', null, { email: 'joquei-ui@studbook.test', password: 'correct horse battery' });
  const horse = dona.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', dona.token);
  await post('/api/world/grant', joq.token);
  await post('/api/world/register', dona.token, { horseId: horse.id, harasId: 'casa' });

  // the owner offers it from the panel
  const other = await browser.newContext();
  const owner = await other.newPage();
  owner.on('pageerror', (e) => errors.push(e.message));
  await signIn(owner, dona.token);
  await owner.goto(`${base}/play#haras`);
  const mine = owner.locator('#haras-panel');
  const offer = mine.locator('#lease-offer');
  await expect(offer).toBeVisible({ timeout: 30000 });
  await offer.locator('input[name="share"]').fill('95');
  await offer.locator('button[type="submit"]').click();
  await expect(owner.locator('.toast').filter({ hasText: 'entre 20 e 70%' }).first()).toBeVisible();
  await mine.locator('#lease-offer input[name="share"]').fill('45');
  await mine.locator('#lease-offer button[type="submit"]').click();
  await expect(mine.locator('.lease-row').first()).toContainText('em oferta, aguardando quem monte');
  await expect(mine.locator('.lease-row').first()).toContainText('45% do prêmio e da inscrição para quem monta, 55% para você');
  await expect(mine.locator('#lease-offer')).toHaveCount(0); // her only registered horse is now on offer

  // the rider finds it and takes it
  await signIn(page, joq.token);
  await page.goto(`${base}/play#league`);
  const panel = page.locator('#world-panel');
  const lot = panel.locator('.lease-row.market');
  await expect(lot).toHaveCount(1, { timeout: 30000 });
  await expect(lot).toContainText(horse.name);
  await expect(lot).toContainText(/Classe [ABC]/);
  const balance = await panel.locator('#world-balance').innerText();
  await lot.locator('[data-lease-take]').click();
  await expect(panel.locator('.lease-row.riding')).toContainText('sua parte: 45% do prêmio e da inscrição');
  await expect(panel).toContainText('quem fica com 40% do prêmio paga 40% da inscrição');
  await expect(panel.locator('.lease-row.market')).toHaveCount(0);
  await expect(panel.locator('#world-balance')).toHaveText(balance); // taking a lease costs nothing
  // and the league now offers her that horse to enter, in the meeting of its class
  await expect(panel.locator('form.league-enter').first()).toContainText(`${horse.name} · arrendado`, { timeout: 90000 });
  if (shots) await panel.screenshot({ path: `${shots}/lease-rider.png` });

  // the owner sees who rides it, and it is no longer hers to enter
  await expect(mine.locator('.lease-row').first()).toContainText('montado por', { timeout: 30000 });
  await expect(owner.locator('#world-panel form.league-enter')).toHaveCount(0);
  if (shots) await mine.screenshot({ path: `${shots}/lease-owner.png` });

  // the rider gives it back
  await panel.locator('.lease-row.riding [data-lease-end]').click();
  await expect(panel.locator('.lease-row.riding')).toHaveCount(0);
  await other.close();
  expect(errors).toEqual([]);
});

test('the leasing section fits a phone', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  const dona = await post('/api/register', null, { email: 'dona-cel@studbook.test', password: 'correct horse battery' });
  const joq = await post('/api/register', null, { email: 'joquei-cel@studbook.test', password: 'correct horse battery' });
  const horses = dona.state.view.horses.filter((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', dona.token);
  for (const horse of horses.slice(0, 2)) {
    await post('/api/world/register', dona.token, { horseId: horse.id, harasId: 'casa' });
    await post('/api/world/lease/offer', dona.token, { horseId: horse.id, share: 40 });
  }
  await signIn(page, joq.token);
  await page.goto(`${base}/play#league`);
  const panel = page.locator('#world-panel');
  await expect(panel.locator('.lease-row.market').first()).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const node of await panel.locator('.lease-row, .lease-row button').all()) {
    const box = await node.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
});
