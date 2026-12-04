import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** First steps in the League (0.91): the order of things shown to a new player, step by step. */
const shots = process.env.STUDBOOK_SHOTS;
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = 12100 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let child, dataDir;
const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const signIn = (page, token) => page.addInitScript((t) => { localStorage.setItem('hf:studbook:token', t); localStorage.setItem('studbook:rode', '1'); }, token);

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'studbook-guide-'));
  child = spawn(process.execPath, [join(root, 'server/index.mjs')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', DEV_MAIL: '1', ACTION_LIMIT: '600' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.afterAll(async () => { child?.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 200)); await rm(dataDir, { recursive: true, force: true }).catch(() => {}); });

test('a new player is shown the first steps in the League, one at a time, and they follow what she does', async ({ page }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const reg = await post('/api/register', null, { email: 'guia@studbook.test', password: 'correct horse battery' });
  const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await signIn(page, reg.token);
  await page.goto(`${base}/play`);
  // on the yard, where a new player lands
  const panel = page.locator('#guide-panel');
  await expect(panel).toBeVisible({ timeout: 30000 });
  await expect(panel.locator('h2')).toHaveText('Primeiros passos na Liga');
  await expect(panel.locator('.guide-count')).toHaveText('0 de 6');
  await expect(panel.locator('.guide-step')).toHaveCount(6);
  // one step is the current one: it alone says why and has the button
  const here = panel.locator('.guide-step.here');
  await expect(here).toHaveCount(1);
  await expect(here).toHaveAttribute('data-guide-step', 'grant');
  await expect(panel.locator('[data-guide-go]')).toHaveCount(1);
  await expect(here).toContainText('não tem valor e não pode ser sacado');
  if (shots) await panel.screenshot({ path: `${shots}/guide-start.png` });
  // its button takes her to the place, on the League's screen
  await panel.locator('[data-guide-go="grant"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'league');
  const grant = page.locator('#world-grant');
  await expect(grant).toBeVisible();
  await expect(grant).toBeInViewport();
  await expect(grant).toHaveClass(/guide-flash/);
  await expect(panel).toBeVisible(); // the guide is on the League's screen too
  await grant.click();
  await expect(panel.locator('.guide-count')).toHaveText('1 de 6', { timeout: 15000 });
  await expect(panel.locator('.guide-step.done')).toHaveCount(1);
  await expect(here).toHaveAttribute('data-guide-step', 'register');
  await expect(here).toContainText('O registro custa');
  // the next one points at the form to register
  await panel.locator('[data-guide-go="register"]').click();
  await expect(page.locator('#world-register')).toBeInViewport();
  await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
  await expect(panel.locator('.guide-count')).toHaveText('2 de 6', { timeout: 30000 });
  await expect(here).toHaveAttribute('data-guide-step', 'enter');

  // while nothing changes it is not drawn again: no blinking
  const redrawn = await page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    const mo = new MutationObserver((list) => { n += list.length; });
    mo.observe(document.getElementById('guide'), { childList: true, subtree: true, attributes: true, characterData: true });
    setTimeout(() => { mo.disconnect(); resolve(n); }, 12000);
  }));
  const settled = await panel.locator('.guide-step.here').getAttribute('data-guide-step');
  if (settled === 'enter') expect(redrawn).toBeLessThanOrEqual(1); // at most the note changing once the horse arrives

  // the wallet step is done by going there
  await page.evaluate(() => { location.hash = 'league'; });
  // put away, and brought back
  await panel.locator('#guide-hide').click();
  await expect(panel).toBeHidden();
  const back = page.locator('#guide-show');
  await expect(back).toBeVisible();
  // it stays away across a reload, and what was done stays done
  await page.reload();
  await expect(page.locator('#world-balance')).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => { location.hash = 'league'; });
  await expect(panel).toBeHidden();
  await page.locator('#guide-show').click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('.guide-step.done')).toHaveCount(2);
  await expect(page.locator('#guide-show')).toBeHidden();
  // it is not on the screens it has no business on
  await page.evaluate(() => { location.hash = 'breeding'; });
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test('the first steps fit a phone', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  const reg = await post('/api/register', null, { email: 'guia-cel@studbook.test', password: 'correct horse battery' });
  await signIn(page, reg.token);
  await page.goto(`${base}/play`);
  const panel = page.locator('#guide-panel');
  await expect(panel).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const go = panel.locator('[data-guide-go]');
  const box = await go.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  if (shots) await panel.screenshot({ path: `${shots}/guide-phone.png` });
  await go.click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'league');
  await expect(page.locator('#world-grant')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
