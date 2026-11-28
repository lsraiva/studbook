import { test, expect } from '@playwright/test';

/** Ambient sound: the place is heard, quietly, and never before the player touches the page. */
const saved = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('studbook:standalone'));
  return key ? JSON.parse(localStorage.getItem(key)).state : null;
});
const playing = (page) => page.evaluate(() => window.__studbookAmbience.playing);

async function boot(page, query = '?pasture=day') {
  // the first-ride invitation is another test's business
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto(`/index.html${query}`);
  await expect.poll(async () => (await saved(page))?.season, { timeout: 20000 }).toBe(1);
}

test('the yard, the course and the silence of the ledgers', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await boot(page);
  // nothing sounds before the player has touched the page
  expect(await playing(page)).toBe(null);
  expect(await page.evaluate(() => window.__studbookAmbience.ctx)).toBe(null);
  await page.locator('.tab[data-screen="yard"]').click();
  await expect.poll(() => playing(page)).toBe('yard-day');
  await page.locator('.tab[data-screen="racing"]').click();
  await expect.poll(() => playing(page)).toBe('course');
  await page.locator('.tab[data-screen="ledger"]').click();
  await expect.poll(() => playing(page)).toBe(null);
  await page.locator('.tab[data-screen="breeding"]').click();
  await expect.poll(() => playing(page)).toBe('yard-day');
  // quiet by design: far under the game's own sounds
  const level = await page.evaluate(() => window.__studbookAmbience.master.gain.value);
  expect(level).toBeLessThan(0.08);
  // a race or a birth on stage: the ambience steps aside, and comes back after
  await page.evaluate(() => document.body.classList.add('stage-open'));
  await expect.poll(() => page.evaluate(() => window.__studbookAmbience.ducked)).toBe(true);
  await page.evaluate(() => document.body.classList.remove('stage-open'));
  await expect.poll(() => page.evaluate(() => window.__studbookAmbience.ducked)).toBe(false);
  expect(errors).toEqual([]);
});

test('the sound switch rules it, and the choice is remembered', async ({ page }) => {
  test.setTimeout(90000);
  await boot(page);
  await page.locator('.tab[data-screen="yard"]').click();
  await expect.poll(() => playing(page)).toBe('yard-day');
  await page.locator('#sound').click();
  await expect.poll(() => playing(page)).toBe(null);
  await page.reload();
  await expect.poll(async () => (await saved(page))?.season, { timeout: 20000 }).toBe(1);
  await page.locator('.tab[data-screen="racing"]').click();
  await page.waitForTimeout(600);
  expect(await playing(page)).toBe(null);
  await page.locator('#sound').click();
  await expect.poll(() => playing(page)).toBe('course');
});

test('after dark the yard has crickets', async ({ page }) => {
  test.setTimeout(90000);
  await boot(page, '?pasture=dusk');
  await page.locator('.tab[data-screen="yard"]').click();
  await expect.poll(() => playing(page)).toBe('yard-dusk');
});
