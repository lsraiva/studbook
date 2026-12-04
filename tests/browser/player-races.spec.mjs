import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Races the players make for themselves (0.89), on the League's screen: made, joined, left, cancelled. */
const shots = process.env.STUDBOOK_SHOTS;
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = 11700 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let child, dataDir;
const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const signIn = (page, token) => page.addInitScript((t) => { localStorage.setItem('hf:studbook:token', t); localStorage.setItem('studbook:rode', '1'); }, token);
const newPlayer = async (email) => {
  const reg = await post('/api/register', null, { email, password: 'correct horse battery' });
  const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', reg.token);
  await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
  return { token: reg.token, horse };
};

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'studbook-races-ui-'));
  child = spawn(process.execPath, [join(root, 'server/index.mjs')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', DEV_MAIL: '1', ACTION_LIMIT: '600' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.afterAll(async () => { child?.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 200)); await rm(dataDir, { recursive: true, force: true }).catch(() => {}); });

test('a player makes a closed race with a fee, another joins with the password, leaves, and the maker cancels', async ({ page, browser }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ana = await newPlayer('corrida-ui-a@studbook.test');
  const bia = await newPlayer('corrida-ui-b@studbook.test');
  await signIn(page, ana.token);
  await page.goto(`${base}/play#league`);
  const panel = page.locator('#world-panel');
  const form = panel.locator('#race-create');
  await expect(form).toBeVisible({ timeout: 60000 }); // her horse has to arrive at the League first
  await expect(panel).toContainText('Corridas de jogadores');
  await expect(panel.locator('#races-empty')).toBeVisible();
  const balance = () => panel.locator('#world-balance').innerText();
  const before = await balance();
  // every setting the owner asked for is on the form
  for (const name of ['horse', 'going', 'cls', 'min', 'max', 'kind', 'fee', 'prize', 'room', 'pass', 'minutes']) await expect(form.locator(`[name="${name}"]`)).toBeVisible();
  await expect(form.locator('[name="going"] option')).toHaveCount(7);
  // how the purse is divided is its maker's choice (0.90): all to the winner unless she says otherwise
  await expect(form.locator('[name="prize"] option')).toHaveCount(4);
  await expect(form.locator('[name="prize"]')).toHaveValue('all');
  await expect(form.locator('[name="prize"] option').nth(1)).toHaveText('70 / 30 · dois primeiros');
  // a setting the rules refuse comes back in Portuguese and nothing is made
  await form.locator('[name="min"]').fill('5');
  await form.locator('[name="max"]').fill('3');
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'o mínimo não pode passar do máximo' }).first()).toBeVisible();
  await expect(panel.locator('.league-meeting.race')).toHaveCount(0);
  // a closed race with a fee: classic course, two to four horses, off in half an hour
  await form.locator('[name="going"]').selectOption('classic');
  await form.locator('[name="cls"]').selectOption('any');
  await form.locator('[name="min"]').fill('2');
  await form.locator('[name="max"]').fill('4');
  await form.locator('[name="kind"]').selectOption('fee');
  await form.locator('[name="fee"]').fill('100');
  await form.locator('[name="prize"]').selectOption('two');
  await form.locator('[name="room"]').selectOption('closed');
  await form.locator('[name="pass"]').fill('galope');
  await form.locator('[name="minutes"]').selectOption('30');
  // the choices outlive the panel's own redraws
  await panel.locator('h2').first().click(); // leave the field
  await page.waitForTimeout(6000);
  await expect(form.locator('[name="going"]')).toHaveValue('classic');
  await expect(form.locator('[name="pass"]')).toHaveValue('galope');
  await expect(form.locator('[name="prize"]')).toHaveValue('two');
  // it spends, so it asks twice
  const submit = form.locator('button[type="submit"]');
  await submit.click();
  await expect(submit).toHaveText(/^Confirmar · 100 \$STUD · sobra /);
  expect(await balance()).toBe(before);
  await submit.click();
  const card = panel.locator('.league-meeting.race');
  await expect(card).toHaveCount(1, { timeout: 15000 });
  await expect(card).toContainText('Clássico · 2.000 m · qualquer classe');
  await expect(card).toContainText('(você)');
  await expect(card).toContainText('1 de 4 inscritos, mínimo de 2');
  await expect(card).toContainText('inscrição de 100 $STUD · prêmio 70 / 30 para os dois primeiros');
  await expect(card).toContainText('fechada, com senha');
  await expect(card.locator('[data-league-ride]')).toHaveText('Aguardar a largada e montar');
  await expect(card.locator('[data-race-cancel]')).toBeVisible();
  expect(await balance()).not.toBe(before);
  await expect(panel.locator('#race-create')).toHaveCount(0); // one race at a time for its maker
  expect(await panel.innerHTML()).not.toContain('galope');
  if (shots) await panel.screenshot({ path: `${shots}/player-race-maker.png` });

  // the other player: sees it, is refused with the wrong password, gets in with the right one
  const other = await browser.newContext();
  const rider = await other.newPage();
  rider.on('pageerror', (e) => errors.push(e.message));
  await signIn(rider, bia.token);
  await rider.goto(`${base}/play#league`);
  const theirs = rider.locator('#world-panel .league-meeting.race');
  await expect(theirs).toHaveCount(1, { timeout: 60000 });
  const join = theirs.locator('form.race-join');
  await expect(join).toBeVisible({ timeout: 60000 });
  await expect(theirs).not.toContainText('(você)');
  await expect(join.locator('button')).toHaveText('Entrar · 100 $STUD');
  await expect(theirs).toContainText('prêmio 70 / 30 para os dois primeiros'); // whoever joins is told before paying
  const riderBalance = await rider.locator('#world-balance').innerText();
  await join.locator('[name="pass"]').fill('trote');
  await join.locator('button').click();
  await join.locator('button').click(); // the fee asks twice
  await expect(rider.locator('.toast').filter({ hasText: 'Essa não é a senha desta corrida.' }).first()).toBeVisible();
  await expect(rider.locator('#world-balance')).toHaveText(riderBalance);
  const again = rider.locator('#world-panel .league-meeting.race form.race-join');
  await again.locator('[name="pass"]').fill('galope');
  await again.locator('button').click();
  await again.locator('button').click();
  await expect(theirs.locator('[data-league-ride]')).toHaveText('Aguardar a largada e montar', { timeout: 15000 });
  await expect(theirs).toContainText('2 de 4 inscritos');
  await expect(rider.locator('#world-balance')).not.toHaveText(riderBalance);
  // the maker sees the second horse arrive
  await expect(card).toContainText('2 de 4 inscritos', { timeout: 30000 });
  // the wait opens for a race of players as it does for a meeting, with the horse about to be ridden
  await theirs.locator('[data-league-ride]').click();
  await expect(rider.locator('#wait-title')).toHaveText('Aguardando a largada');
  await expect(rider.locator('.wait-horses .horse-brief')).toHaveCount(1);
  await rider.locator('#wait-leave').click();
  // she leaves, and the fee is hers again
  await theirs.locator('[data-race-leave]').click();
  await expect(rider.locator('#world-panel .league-meeting.race form.race-join')).toBeVisible({ timeout: 15000 });
  await expect(rider.locator('#world-balance')).toHaveText(riderBalance);
  // the maker cancels: the fee comes back, the race is told among the last, and she may make another
  await card.locator('[data-race-cancel]').click();
  await expect(panel.locator('.league-meeting.race')).toHaveCount(0, { timeout: 15000 });
  await expect(panel.locator('#world-balance')).toHaveText(before);
  await expect(panel.locator('#races-last')).toContainText('Cancelada por quem criou; as inscrições foram devolvidas.');
  await expect(panel.locator('#race-create')).toBeVisible();
  await other.close();
  expect(errors).toEqual([]);
});

test('the form to make a race fits a phone', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  const cel = await newPlayer('corrida-ui-cel@studbook.test');
  await signIn(page, cel.token);
  await page.goto(`${base}/play#league`);
  const form = page.locator('#race-create');
  await expect(form).toBeVisible({ timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const node of await form.locator('select, input, button').all()) {
    const box = await node.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  // a friendly race, made in one press: there is nothing to pay
  await form.locator('button[type="submit"]').click();
  const card = page.locator('#world-panel .league-meeting.race');
  await expect(card).toHaveCount(1, { timeout: 15000 });
  await expect(card).toContainText('amistosa');
  await expect(card).toContainText('aberta');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (shots) await page.locator('#world-panel').screenshot({ path: `${shots}/player-race-phone.png` });
});
