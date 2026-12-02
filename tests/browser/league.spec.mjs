import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The official league on the screen: enter a meeting, wait for the off, ride it, be paid. */
const shots = process.env.STUDBOOK_SHOTS;
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = 10100 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let child, dataDir;
const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'studbook-league-ui-'));
  child = spawn(process.execPath, [join(root, 'server/index.mjs')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', LEAGUE_EVERY_MS: '20000', LEAGUE_CLOSE_MS: '4000', LIVE_SPEED: '8', DEV_MAIL: '1', ACTION_LIMIT: '600' },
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

test('enter a league meeting, wait for the off, ride it and see the purse', async ({ page }) => {
  test.setTimeout(330000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (r) => { if (r.url().includes('/api/world/') && r.request().method() === 'POST') console.log('WORLD', r.url().split('/api/')[1], r.status(), (await r.text().catch(() => '')).slice(0, 160)); });
  const reg = await post('/api/register', null, { email: 'joquei@studbook.test', password: 'correct horse battery' });
  const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', reg.token);
  await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
  await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
  await page.goto(`${base}/play#ledger`);
  const panel = page.locator('#world-panel');
  await expect(panel.locator('.league-meeting').first()).toBeVisible({ timeout: 30000 });
  await expect(panel).toContainText('Próximas reuniões');
  await expect(panel).toContainText('80% viram bolsa');
  // the month's prize: the pool so far, its rule and when it closes
  await expect(panel.locator('#month-prize')).toContainText('Prêmio do mês, se fechasse agora');
  await expect(panel.locator('#month-prize')).toContainText('teto de 500,000 $STUD');
  await expect(panel.locator('#month-prize')).toContainText('todos os haras que pontuaram');
  await expect(panel.locator('#month-prize .countdown')).toBeVisible();
  // no trophy yet, and the panel says what earns one
  await expect(panel.locator('#trophies-none')).toContainText('Troféu não vale token');
  // each meeting names its class, its course and when it is off
  await expect(panel.locator('.league-meeting h4').first()).toContainText(/Classe [ABC] · /);
  await expect(panel.locator('.league-meeting .countdown').first()).toBeVisible();
  // every slot has a race of this horse's class, so the entry is offered at once; the card shows
  // only the meetings of her horse's class
  await expect(panel.locator('form.league-enter').first()).toBeVisible({ timeout: 30000 });
  const classes = await panel.locator('.league-meeting h4').allInnerTexts();
  expect(new Set(classes.map((t) => t.slice(0, 8))).size).toBe(1);
  await expect(panel).toContainText('há uma corrida para cada classe');
  // (the furthest one on the card, so entries are still open by the time the button is pressed)
  const form = panel.locator('form.league-enter').last();
  const balance = () => panel.locator('#world-balance').innerText();
  const before = await balance();
  await form.locator('button[type="submit"]').click();
  await expect(form.locator('button[type="submit"]')).toHaveText(/^Confirmar · 50 \$STUD · sobra /);
  expect(await balance()).toBe(before); // the first press pays nothing
  await form.locator('button[type="submit"]').click();
  const ride = panel.locator('[data-league-ride]').first();
  await expect(ride).toHaveText('Aguardar a largada e montar', { timeout: 15000 });
  expect(await balance()).not.toBe(before); // the fee is held
  await expect(panel.locator('.league-meeting.mine')).toContainText('1 inscrito');
  if (shots) await panel.screenshot({ path: `${shots}/league-card.png` });
  // the waiting room, then the race on the server's clock
  await ride.click();
  await expect(page.locator('.wait-card')).toBeVisible();
  await expect(page.locator('.wait-card #wait-note')).toContainText('$STUD de teste');
  await expect(page.locator('.race-stage canvas')).toBeVisible({ timeout: 120000 }); // the furthest meeting on the card is up to four slots away
  await expect(page.locator('.rs-eyebrow').first()).toContainText('Corrida oficial · você monta');
  const reins = page.locator('.rs-ride');
  await expect(reins).toBeVisible();
  await expect.poll(async () => parseFloat(await page.locator('.rs-clock').textContent()), { timeout: 40000 }).toBeGreaterThan(3);
  for (let i = 0; i < 12; i += 1) {
    const button = reins.locator(i % 2 ? '.rs-order-hold' : '.rs-order-push');
    if (await button.isEnabled()) await button.click({ timeout: 2000 }).catch(() => {}); // the button may close between the look and the click
    await page.waitForTimeout(700);
    if ((await reins.locator('.rs-ride-state').textContent()) === 'Você está montando') break;
  }
  await expect(reins.locator('.rs-ride-state')).toHaveText('Você está montando');
  const result = page.locator('.rs-result');
  await expect(result).toBeVisible({ timeout: 90000 });
  if (shots) await page.screenshot({ path: `${shots}/league-race.png` });
  await result.getByRole('button', { name: 'Ver o resultado no haras' }).click();
  await expect(page.locator('.race-stage')).toHaveCount(0);
  // settled: the result is on the panel, and the token still adds up on the server
  await expect(panel.locator('.league-result').first()).toBeVisible({ timeout: 30000 });
  await expect(panel.locator('.league-result').first()).toContainText('bolsa');
  await expect(panel.locator('.league-result ol li')).toHaveCount(4);
  // the table now shows what each stable would win of the month's prize

  const world = JSON.parse(await readFile(join(dataDir, 'world.json'), 'utf8'));
  expect(Object.values(world.balances).reduce((n, v) => n + v, 0)).toBe(0);
  const run = world.league.meetings.find((m) => m.state === 'run');
  expect(run.result.order.length).toBe(8);
  expect(run.result.order.filter((r) => !r.house).length).toBe(1);
  // a first win leaves a trophy, on the player's list and in the hall; any other place leaves none
  if (run.result.order[0].house) await expect(panel.locator('#trophies-mine')).toHaveCount(0);
  else {
    await expect(panel.locator('#trophies-mine li').first()).toContainText('Primeira vitória na Liga', { timeout: 30000 });
    await expect(panel.locator('#trophies-hall li').first()).toContainText('Primeira vitória na Liga');
    await expect(panel.locator('.world-tag.trophy')).toHaveText('1 troféu');
  }
  // (when this player's horse finished in the first four: otherwise nobody has points yet)
  const monthTable = panel.locator('table[aria-label="Tabela do mês"]');
  if (run.result.order.some((r) => !r.house && r.place <= 4)) await expect(monthTable.locator('thead')).toContainText('Prêmio hoje');
  else await expect(monthTable).toHaveCount(0);
  if (shots) await panel.screenshot({ path: `${shots}/league-result.png` });
  expect(errors).toEqual([]);
});

test('the league card fits a phone', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  const reg = await post('/api/register', null, { email: 'liga-celular@studbook.test', password: 'correct horse battery' });
  await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
  await page.goto(`${base}/play#ledger`);
  const panel = page.locator('#world-panel');
  // with no horse at the League the card says so; with one, it shows the meetings of its class
  // (a race of the test before this one may still be at the post, and is shown to be watched)
  await expect(panel.locator('#league-none, .league-meeting').first()).toBeVisible({ timeout: 30000 });
  if (await panel.locator('#league-none').count()) await expect(panel.locator('#league-none')).toContainText('Registre um cavalo');
  const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', reg.token);
  await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
  await expect(panel.locator('.league-meeting').first()).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // the registered horse's row, with its tags and buttons, stays inside the screen too
  for (const node of await panel.locator('table[aria-label="Cavalos registrados"] tr, table[aria-label="Cavalos registrados"] button, .world-tag').all()) {
    const box = await node.boundingBox();
    if (box) expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  for (const card of await panel.locator('.league-meeting').all()) {
    const box = await card.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
});
