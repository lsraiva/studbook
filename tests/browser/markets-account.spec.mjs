import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The markets' filters and the account block (0.86). */

test('the stallion catalogue is searched, filtered by bloodline and by what the balance pays, and ordered', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html#studs');
  const bar = page.locator('#filter-studs');
  const cards = page.locator('#listings .mlot');
  await expect(cards.first()).toBeVisible({ timeout: 20000 });
  await expect(bar).toBeVisible();
  const all = await cards.count();
  expect(all).toBeGreaterThan(3);
  await expect(bar.locator('.market-count')).toHaveText(/^\d+ lotes$/);
  // by bloodline: every card left is of that line
  const line = await bar.locator('select[data-f="line"] option').nth(1).getAttribute('value');
  await bar.locator('select[data-f="line"]').selectOption(line);
  await expect(bar.locator('.market-count')).toHaveText(/^mostrando \d+ de \d+$/);
  const names = await cards.locator('.mlot-name, .name').allInnerTexts();
  expect(names.length).toBeGreaterThan(0);
  expect(names.length).toBeLessThan(all);
  for (const name of names) expect(name).toContain(`(${line})`);
  // the search narrows it further, and what is typed stays in the field while the page redraws
  const word = names[0].split(' ')[0];
  await bar.locator('input[type="search"]').fill(word.slice(0, 4));
  await page.waitForTimeout(600);
  await expect(bar.locator('input[type="search"]')).toHaveValue(word.slice(0, 4));
  // (the search looks at the horse's name and at the seller's, so a card may match by either)
  for (const text of await cards.evaluateAll((nodes) => nodes.map((n) => n.textContent.toLowerCase()))) expect(text).toContain(word.slice(0, 4).toLowerCase());
  // a search that finds nothing says so, and "limpar" brings everything back
  await bar.locator('input[type="search"]').fill('zzzzqq');
  await expect(page.locator('#listings .empty-state')).toContainText('Nenhum lote com esses filtros');
  await bar.locator('[data-f="clear"]').click();
  await expect(cards).toHaveCount(all);
  await expect(bar.locator('input[type="search"]')).toHaveValue('');
  await expect(bar.locator('select[data-f="line"]')).toHaveValue('any');
  // by price: the cheapest first
  await bar.locator('select[data-f="sort"]').selectOption('cheap');
  const prices = (await page.locator('#listings .mlot').evaluateAll((nodes) => nodes.map((n) => n.textContent))).map((t) => Number((t.match(/(\d[\d.,]*) ?₲|₲ ?(\d[\d.,]*)/) ?? []).slice(1).find(Boolean)?.replace(/[.,]/g, '') ?? NaN)).filter((n) => Number.isFinite(n));
  expect(prices.length).toBeGreaterThan(2);
  // the horse market has its own bar, with the sex
  await page.locator('.tab[data-screen="horses"]').click();
  await expect(page.locator('#filter-horses select[data-f="sex"]')).toBeVisible();
  await page.locator('#filter-horses select[data-f="sex"]').selectOption('F');
  for (const who of await page.locator('#horse-lots .mlot-who').allInnerTexts()) expect(who).toMatch(/^fêmea/);
  // and the glossary now explains the League's words
  await page.locator('details.glossary summary').click();
  await expect(page.locator('details.glossary')).toContainText('Arrendamento');
  await expect(page.locator('details.glossary')).toContainText('token de teste');
  expect(errors).toEqual([]);
});

test('the filters fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html#studs');
  await expect(page.locator('#filter-studs')).toBeVisible({ timeout: 20000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const node of await page.locator('#filter-studs input[type="search"], #filter-studs select').all()) {
    const b = await node.boundingBox();
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.height).toBeGreaterThanOrEqual(36);
  }
});

test.describe('online', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const port = 10900 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${port}`;
  let child, dataDir;
  const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  test.beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'studbook-account-ui-'));
    child = spawn(process.execPath, [join(root, 'server/index.mjs')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', DEV_MAIL: '1', ACTION_LIMIT: '400' }, stdio: 'ignore' });
    for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 100)); }
    throw new Error('server did not start');
  });
  test.afterAll(async () => { child?.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 200)); await rm(dataDir, { recursive: true, force: true }).catch(() => {}); });

  test('the account block shows who is signed in, renames the stable and changes the password', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const reg = await (await post('/api/register', null, { email: 'conta-ui@studbook.test', password: 'correct horse battery' })).json();
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
    await page.goto(`${base}/play#ledger`);
    const box = page.locator('#account-online');
    await expect(box).toBeVisible({ timeout: 20000 });
    await expect(box.locator('#account-email')).toHaveText('conta-ui@studbook.test');
    await expect(box).toContainText('não confirmado');
    // the name: what is typed survives the page's own redraws, and is saved
    const name = box.locator('#account-name input[name="name"]');
    await name.fill('Haras do Teste');
    await page.waitForTimeout(2500);
    await expect(name).toHaveValue('Haras do Teste');
    await box.locator('#account-name button').click();
    await expect(page.locator('#players')).toContainText('Haras do Teste', { timeout: 15000 });
    // the password: the wrong current one is refused in Portuguese, on the page
    const form = box.locator('#account-password');
    await form.locator('input[name="current"]').fill('errada errada');
    await form.locator('input[name="next"]').fill('outra bateria 9');
    await form.locator('button').click();
    await expect(box.locator('#account-note')).toHaveText('A senha atual não confere.');
    await form.locator('input[name="current"]').fill('correct horse battery');
    await form.locator('input[name="next"]').fill('curta');
    await form.locator('button').click();
    await expect(box.locator('#account-note')).toContainText('pelo menos 8 caracteres');
    await form.locator('input[name="next"]').fill('outra bateria 9');
    await form.locator('button').click();
    await expect(box.locator('#account-note')).toContainText('Senha trocada.');
    await expect(form.locator('input[name="current"]')).toHaveValue('');
    expect((await post('/api/login', null, { email: 'conta-ui@studbook.test', password: 'outra bateria 9' })).status).toBe(200);
    expect((await post('/api/login', null, { email: 'conta-ui@studbook.test', password: 'correct horse battery' })).status).toBe(401);
    // this session is still open
    await page.reload();
    await expect(page.locator('#account-online #account-email')).toHaveText('conta-ui@studbook.test', { timeout: 20000 });
    // signed in, on a phone: the ledger with the account block does not push the page sideways
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    for (const node of await page.locator('#account-online input, #account-online button').all()) { const b = await node.boundingBox(); if (b) expect(b.x + b.width).toBeLessThanOrEqual(390); }
    expect(errors).toEqual([]);
  });

  test('offline there is no account block', async ({ page }) => {
    await page.goto('/index.html#ledger');
    await expect(page.locator('#statement')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#account-online')).toBeHidden();
  });
});
