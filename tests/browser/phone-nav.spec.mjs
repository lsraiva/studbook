import { test, expect } from '@playwright/test';

/** The phone's menu (0.85): the screens at the foot of the page, the header on one line, the traits named. */
const shots = process.env.STUDBOOK_SHOTS;

test('on a phone four screens are under the thumb and the rest behind "Mais"', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  const tabs = page.locator('#tabs');
  await expect(tabs).toBeVisible({ timeout: 20000 });
  // the bar sits at the foot of the screen, whole, and stays there when the page scrolls
  const box = await tabs.boundingBox();
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(box.x).toBe(0);
  expect(Math.round(box.width)).toBe(390);
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(300);
  expect(Math.round((await tabs.boundingBox()).y)).toBe(Math.round(box.y));
  // four screens and "Mais", each a target a thumb can hit
  for (const screen of ['yard', 'racing', 'breeding', 'studs']) {
    const b = await page.locator(`.tab[data-screen="${screen}"]`).boundingBox();
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }
  for (const screen of ['goings', 'horses', 'shop', 'ranking', 'ledger']) await expect(page.locator(`.tab[data-screen="${screen}"]`)).toBeHidden();
  const more = page.locator('#tab-more');
  await expect(more).toBeVisible();
  await expect(page.locator('#more-sheet')).toBeHidden();
  // the others are behind "Mais": named, and the League's two are not offered where there is no League
  await more.click();
  const sheet = page.locator('#more-sheet');
  await expect(sheet).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(sheet.locator('.more-item[data-go]')).toHaveCount(5);
  await expect(sheet.locator('[data-go="ranking"]')).toHaveText('Ranking');
  await expect(sheet.locator('[data-go="ledger"]')).toHaveText('Carteira');
  await expect(sheet.locator('[data-go="league"]')).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/phone-more.png` });
  await sheet.locator('[data-go="ranking"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'ranking');
  await expect(sheet).toBeHidden();
  await expect(more).toHaveClass(/current/);
  await expect(page.locator('#album')).toBeVisible();
  // a press outside closes it
  await more.click();
  await expect(sheet).toBeVisible();
  await page.locator('.brand').click();
  await expect(sheet).toBeHidden();
  // one of the four takes the mark back
  await page.locator('.tab[data-screen="racing"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'racing');
  await expect(more).not.toHaveClass(/current/);
  // the header is one line, and nothing makes the page scroll sideways
  expect((await page.locator('header.bar').boundingBox()).height).toBeLessThanOrEqual(64);
  for (const screen of ['yard', 'racing', 'breeding', 'studs']) {
    await page.locator(`.tab[data-screen="${screen}"]`).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), screen).toBeLessThanOrEqual(390);
  }
  // the last thing on a page is not under the bar
  await page.locator('.tab[data-screen="yard"]').click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(200);
  const last = await page.evaluate(() => { const all = [...document.querySelectorAll('main .panel')].filter((n) => n.offsetParent); const r = all[all.length - 1].getBoundingClientRect(); return Math.round(r.bottom); });
  expect(last).toBeLessThanOrEqual(Math.round(box.y) + 1);
  expect(errors).toEqual([]);
});

test('on a wide screen every tab is on the strip and there is no "Mais"', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/index.html');
  await expect(page.locator('.tab[data-screen="ledger"]')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.tab[data-screen="goings"]')).toBeVisible();
  await expect(page.locator('#tab-more')).toBeHidden();
  await expect(page.locator('#more-sheet')).toBeHidden();
});

test('a horse\'s six traits are named and numbered, and say what kind of horse it is at the post', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  const traits = page.locator('.traits.labelled').first();
  await expect(traits).toBeVisible({ timeout: 20000 });
  await expect(traits.locator('.trait-name')).toHaveText(['Velocidade', 'Resistência', 'Arranque', 'Recuperação', 'Temperamento', 'Solidez']);
  for (const num of await traits.locator('.trait-num').allInnerTexts()) expect(num).toMatch(/^\d{1,2}([.,]\d)?$/);
  // the number is the meter's own value
  const first = traits.locator('.trait').first();
  const shown = Number((await traits.locator('.trait-num').first().innerText()).replace(',', '.'));
  expect(Math.abs(Number(await first.getAttribute('aria-valuenow')) - shown)).toBeLessThanOrEqual(0.06);
  // entered, the runner says in the field what it is made of; a rival's figures stay his own
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="racing"]').click();
  const mine = page.locator('#paddock .runner.mine .runner-traits');
  await expect(mine).toHaveCount(1);
  await expect(mine).toHaveText(/^(velocista|fundista|equilibrado) · Vel \d/);
  await expect(page.locator('#paddock .runner:not(.mine) .runner-traits')).toHaveCount(0);
});
