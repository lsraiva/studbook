import { test, expect } from '@playwright/test';

/** The rest of QA round 10 (0.92): R10-33 and R10-34 in the recap, R10-39 disabled buttons, R10-40 digit shortcuts. */

test('the digit shortcuts can be switched off, and stay off', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  const keys = page.locator('#keys');
  await expect(keys).toBeVisible();
  await expect(keys).toHaveText('atalhos 1–9: ligados');
  await expect(keys).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tab[data-screen="racing"]')).toHaveAttribute('aria-keyshortcuts', '2');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'racing');
  await keys.click();
  await expect(keys).toHaveText('atalhos 1–9: desligados');
  await expect(keys).toHaveAttribute('aria-pressed', 'false');
  // no shortcut is announced once there is none
  expect(await page.locator('.tab[aria-keyshortcuts]').count()).toBe(0);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('1');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'racing');
  // the tabs themselves still work
  await page.locator('.tab[data-screen="yard"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'yard');
  await page.reload();
  await expect(page.locator('#keys')).toHaveText('atalhos 1–9: desligados');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'yard');
  await page.locator('#keys').click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'racing');
});

test('on a touch screen, tapping a disabled button says why it is disabled', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  await expect(page.locator('#keys')).toBeHidden(); // nothing to switch off where there is no keyboard
  // any disabled button that has a reason, on any screen
  let found = null;
  for (const screen of ['yard', 'breeding', 'shop', 'racing', 'studs', 'horses']) {
    await page.evaluate((s) => { location.hash = s; }, screen);
    await page.waitForTimeout(400);
    found = await page.evaluate(() => {
      for (const b of document.querySelectorAll('button[disabled][title]')) {
        const box = b.getBoundingClientRect();
        if (box.width && box.height && b.title.trim()) { b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, why: b.title.trim() }; }
      }
      return null;
    });
    if (found) break;
  }
  expect(found, 'a disabled button with a reason somewhere in the game').not.toBeNull();
  await page.touchscreen.tap(found.x, found.y);
  await expect(page.locator('.toast').filter({ hasText: found.why }).first()).toBeVisible();
  await context.close();
});

test('the recap tells the League, and says why the stable ran fewer meetings than the time away', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  const base = { meetings: 2, seasons: 0, restMeetings: 2, awayMs: 61 * 60000, starts: 0, wins: 0, places: 0, prizes: 0, balance: -10, star: null, winners: [], born: [], arrived: [], left: [], retired: [] };
  const show = (recap) => page.evaluate(async (r) => { const { showRecap } = await import('./assets/recap.js'); showRecap(r); }, recap);
  // R10-33: Ravvale was second in the League for 53 $STUD while the stable itself ran nothing of hers
  await show({ ...base, paused: true, league: { starts: 1, prizes: 53, balance: 3, runners: [{ id: 'a', name: 'Ravvale', starts: 1 }] } });
  const stage = page.locator('.recap-stage');
  await expect(stage).toContainText('Na Liga Oficial: 1 corrida');
  await expect(stage).toContainText('Ravvale · prêmios 53 $STUD · saldo +3 $STUD');
  await expect(stage).not.toContainText('Nenhum cavalo seu correu');
  // R10-34: 61 minutes and 2 meetings, with the reason
  await expect(stage.locator('.recap-sub')).toHaveText('Você ficou 61 min longe do haras.');
  await expect(stage.locator('.recap-paused')).toContainText('O relógio do seu haras para 15 minutos depois que você sai');
  await page.keyboard.press('Escape');
  // only the League ran: the heading does not speak of meetings that were not
  await show({ ...base, meetings: 0, restMeetings: 0, paused: true, league: { starts: 2, prizes: 0, balance: -100, runners: [{ id: 'a', name: 'Ravvale', starts: 2 }] } });
  await expect(stage.locator('h2')).toHaveText('Seus cavalos correram na Liga');
  await expect(stage).toContainText('Na Liga Oficial: 2 corridas');
  await expect(stage).toContainText('saldo −100 $STUD');
  await expect(stage.locator('.recap-paused')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // nobody ran anywhere: that is still said, and an offline stable is not told about a clock that stops
  await show({ ...base, paused: false, league: null });
  await expect(stage).toContainText('Nenhum cavalo seu correu');
  await expect(stage.locator('.recap-paused')).toHaveCount(0);
});
