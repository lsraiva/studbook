import { test, expect } from '@playwright/test';

/** Riding the live race: the player's own runner takes orders during the exhibition. */
const shots = process.env.STUDBOOK_SHOTS;

async function openRide(page) {
  await page.goto('/index.html');
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  await page.locator('.tab[data-screen="racing"]').click();
  await page.locator('#live-race').click();
  await expect(page.locator('.race-stage canvas')).toBeVisible();
}

test('with a runner entered the live race can be ridden: orders, energy, result', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openRide(page);
  const panel = page.locator('.rs-ride');
  await expect(panel).toBeVisible();
  await expect(page.locator('.rs-eyebrow').first()).toContainText('você monta');
  await expect(panel.locator('.rs-ride-state')).toContainText('Piloto automático');
  await expect(panel.locator('.rs-order')).toHaveCount(5);
  // let it run a moment, then take the reins
  await expect.poll(async () => parseFloat(await page.locator('.rs-clock').textContent()), { timeout: 20000 }).toBeGreaterThan(2);
  const before = await page.evaluate(() => window.__studbookRace.scene.data.hash);
  // a first order can be refused for a moment (the stable's own last order is still cooling):
  // the button says so, and the rider asks again
  for (let i = 0; i < 12; i += 1) {
    if (await panel.locator('.rs-order-hold').isEnabled()) await panel.locator('.rs-order-hold').click();
    await page.waitForTimeout(700);
    if ((await panel.locator('.rs-ride-state').textContent()) === 'Você está montando') break;
  }
  await expect(panel.locator('.rs-ride-state')).toHaveText('Você está montando', { timeout: 10000 });
  await expect(panel.locator('.rs-order-hold')).toHaveClass(/active/);
  const after = await page.evaluate(() => {
    const { scene } = window.__studbookRace;
    return { hash: scene.data.hash, inputs: scene.inputs.length, receipts: scene.data.ride.receipts.filter((r) => r.ok).length };
  });
  expect(after.hash).not.toBe(before); // the order changed what follows
  expect(after).toMatchObject({ inputs: 1, receipts: 1 }); // refused orders are dropped; the one taken stays
  // the energy gauge follows the ridden horse
  await expect.poll(async () => Number(await panel.locator('.rs-energy').getAttribute('aria-valuenow'))).toBeLessThanOrEqual(100);
  if (shots) { await page.waitForTimeout(1500); await page.screenshot({ path: `${shots}/ride.png` }); }
  // the keyboard rides too: D is the kick (after the cooldown)
  await expect(panel.locator('.rs-order-kick')).toBeEnabled({ timeout: 15000 });
  await page.keyboard.press('d');
  await expect(panel.locator('.rs-order-kick')).toHaveClass(/active/, { timeout: 10000 });
  // to the post: the result names the ride against the autopilot, and offers another go
  await page.locator('.rs-controls button', { hasText: 'Ir para a chegada' }).click();
  const result = page.locator('.rs-result');
  await expect(result).toBeVisible();
  await expect(result.locator('.rs-ride-result')).toContainText(/Você levou .+ ao \d+\.º lugar/);
  await expect(result.locator('.rs-ride-result')).toContainText('piloto automático');
  // the race is over: the reins and the side buttons are gone, and nothing covers the result
  await expect(panel).toBeHidden();
  await expect(page.locator('.rs-controls button', { hasText: 'Fechar' })).toBeVisible(); // the way out stays
  if (shots) await page.screenshot({ path: `${shots}/ride-result.png` });
  await result.getByRole('button', { name: 'Montar de novo' }).click();
  await expect(panel).toBeVisible(); // and they are back for another go
  await expect(panel.locator('.rs-ride-state')).toContainText('Piloto automático');
  expect(await page.evaluate(() => window.__studbookRace.scene.inputs.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('without a runner of your own the race is only watched', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('.tab[data-screen="racing"]').click();
  await page.locator('#live-race').click();
  await expect(page.locator('.race-stage canvas')).toBeVisible();
  await expect(page.locator('.rs-ride')).toHaveCount(0);
});

test('the reins fit a phone', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openRide(page);
  const panel = page.locator('.rs-ride');
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  for (const button of await panel.locator('.rs-order').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (shots) { await page.waitForTimeout(2500); await page.screenshot({ path: `${shots}/ride-phone.png` }); }
  // at the finish, on a phone, the button of the result is whole and on top: the reins used to sit on it
  await page.locator('.rs-controls button', { hasText: 'Ir para a chegada' }).click();
  const result = page.locator('.rs-result');
  await expect(result).toBeVisible();
  await expect(panel).toBeHidden();
  // the card is whole on the screen: it used to be half off the right edge
  await page.waitForTimeout(700);
  const card = await result.boundingBox();
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(390);
  const again = result.getByRole('button', { name: 'Montar de novo' });
  await again.scrollIntoViewIfNeeded();
  const b = await again.boundingBox();
  expect(b.y + b.height).toBeLessThanOrEqual(844);
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent ?? '', [b.x + b.width / 2, b.y + b.height / 2]);
  expect(top).toContain('Montar de novo');
  // and the way out is under the card, not on it
  const close = page.locator('.rs-controls button', { hasText: 'Fechar' });
  await expect(close).toBeVisible();
  const c = await close.boundingBox();
  expect(c.y).toBeGreaterThanOrEqual(card.y + card.height - 1);
  expect(c.y + c.height).toBeLessThanOrEqual(844);
  if (shots) await page.screenshot({ path: `${shots}/ride-phone-result.png` });
});
