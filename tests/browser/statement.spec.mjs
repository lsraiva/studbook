import { test, expect } from '@playwright/test';

/** The statement: the stable's books on the Ledger screen. */
const shots = process.env.STUDBOOK_SHOTS;
const saved = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('studbook:standalone'));
  return key ? JSON.parse(localStorage.getItem(key)).state : null;
});

test('the Ledger screen shows where the guineas came from and went', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="ledger"]').click();
  const panel = page.locator('#statement');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.statement-col h3').first()).toHaveText('Esta temporada');
  // a new stable: nothing has moved yet
  await expect(panel.locator('.statement-col').first()).toContainText('Nenhum movimento');
  // run into the second season: the first bill for the horses arrives, and prizes if any
  await page.locator('.tab[data-screen="racing"]').click();
  for (let i = 0; i < 6; i += 1) {
    if ((await saved(page))?.season >= 2) break;
    await page.locator('#advance').click();
    await page.waitForTimeout(600);
    if (await page.locator('.birth-stage').count()) await page.keyboard.press('Escape');
  }
  await expect.poll(async () => (await saved(page))?.season, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
  await page.locator('.tab[data-screen="ledger"]').click();
  await expect(panel).toContainText('Manutenção dos cavalos');
  await expect(panel.locator('tfoot th').first()).toHaveText('Resultado');
  await expect(panel.locator('.statement-life')).toContainText('Desde a temporada 1');
  await expect(panel.locator('.statement-warn')).toHaveCount(0);
  // what the page shows is what the save holds: the life total is the change in the balance
  const state = await saved(page);
  const mine = state.stables.find((s) => s.player);
  const life = Object.values(mine.books.life).reduce((n, v) => n + v, 0);
  expect(Math.abs(mine.books.open + life - mine.guineas)).toBeLessThan(0.001);
  if (shots) await page.locator('#statement').screenshot({ path: `${shots}/statement.png` });
  expect(errors).toEqual([]);
});

test('the statement fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/index.html#ledger');
  const panel = page.locator('#statement');
  await expect(panel).toBeVisible({ timeout: 20000 });
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});
