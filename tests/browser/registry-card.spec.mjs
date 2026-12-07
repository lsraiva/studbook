import { test, expect } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';

/** The official card: a horse's one picture, composed in the browser, shared or saved by the player. */
const shots = process.env.STUDBOOK_SHOTS;

test('the horse sheet opens the official card, in three poses, and saves it as a PNG', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  await page.locator('#gallery .gcard').first().click();
  page.on('request', (r) => { if (r.method() !== 'GET') requests.push(`${r.method()} ${r.url()}`); });
  const open = page.locator('#horseview [data-share-card]');
  await expect(open).toHaveText('ficha oficial');
  await open.click();
  const stage = page.locator('.registry-stage');
  await expect(stage).toBeVisible();
  const canvas = stage.locator('canvas.registry-canvas');
  await expect(canvas).toBeVisible({ timeout: 30000 });
  expect(await canvas.evaluate((c) => [c.width, c.height])).toEqual([1080, 1350]);
  // an adult has three poses; the portrait comes first
  const poses = stage.locator('.registry-poses button');
  await expect(poses).toHaveText(['Retrato', 'Corpo inteiro', 'Galope']);
  await expect(poses.nth(0)).toHaveAttribute('aria-pressed', 'true');
  const first = await canvas.evaluate((c) => c.toDataURL('image/jpeg', 0.3).length);
  await poses.nth(2).click();
  await expect.poll(() => page.evaluate(() => window.__studbookRegistry?.pose), { timeout: 30000 }).toBe('gallop');
  await expect(poses.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // another picture: the pose is named before its plate is drawn, so the canvas is given time to change
  await expect.poll(() => stage.locator('canvas.registry-canvas').evaluate((c) => c.toDataURL('image/jpeg', 0.3).length), { timeout: 20000 }).not.toBe(first);
  if (shots) await page.screenshot({ path: `${shots}/registry-overlay.png` });
  // it fits the screen: nothing of the card or its buttons is cut off
  const box = await stage.locator('.registry-frame').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height + 1);
  // shared: here, with no share sheet, a PNG named after the horse
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), stage.locator('#registry-share').click()]);
  await expect(page.locator('#toasts .toast')).toContainText('cartão salvo como imagem');
  expect(download.suggestedFilename()).toMatch(/^studbook-[a-z0-9-]+\.png$/);
  const path = await download.path();
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect(bytes.readUInt32BE(20)).toBe(1350);
  expect(statSync(path).size).toBeGreaterThan(300_000); // a painted card, not a blank canvas
  if (shots) await download.saveAs(`${shots}/registry-card.png`);
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
  expect(requests).toEqual([]); // nothing was sent anywhere
  expect(errors).toEqual([]);
});

test('the card shows the markings the look asks for, and only those', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/index.html');
  await page.locator('#gallery .gcard').first().waitFor();
  const result = await page.evaluate(async (wantShots) => {
    const { drawRegistryCard } = await import('/assets/registry-card.js?v=0.92.0');
    const { appearanceFromSpec } = await import('/assets/phenotype.js?v=0.92.0');
    const horse = { id: 'h77', name: 'Trovão do Sul', lineage: 'L3', sex: 'M', age: 4, bornSeason: 2, sire: 'h1', dam: 'h2' };
    // white pixels in a region of the card
    const white = (canvas, x, y, w, h) => { const d = canvas.getContext('2d').getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 215 && d[i + 1] > 210 && d[i + 2] > 200) n += 1; return n; };
    const card = (spec, pose) => drawRegistryCard({ horse, appearance: appearanceFromSpec(spec), pose, season: 5 });
    const out = { shots: [] };
    // a black horse standing: the legs are in the lower middle of the card, the face upper left
    const legs = [60, 720, 960, 280], face = [40, 420, 220, 260];
    const plain = await card({ coat: 'black', socks: 0, blaze: 0 }, 'stand');
    const two = await card({ coat: 'black', socks: 2, blaze: 0 }, 'stand');
    const four = await card({ coat: 'black', socks: 4, blaze: 0 }, 'stand');
    const blazed = await card({ coat: 'black', socks: 0, blaze: 3 }, 'stand');
    out.legs = [white(plain, ...legs), white(two, ...legs), white(four, ...legs)];
    out.face = [white(plain, ...face), white(blazed, ...face)];
    out.legsOfBlazed = white(blazed, ...legs);
    // the portrait: star < stripe < blaze
    const bust = [60, 180, 520, 620];
    const marks = [];
    for (const blaze of [0, 1, 2, 3]) marks.push(white(await card({ coat: 'black', socks: 0, blaze }, 'bust'), ...bust));
    out.bust = marks;
    // every coat draws, and they are different pictures
    const sizes = new Set();
    for (const coat of ['bay', 'chestnut', 'buckskin', 'grey', 'black', 'roan', 'palomino', 'cremello']) {
      const c = await card({ coat, socks: 2, blaze: 2 }, 'bust');
      sizes.add(c.toDataURL('image/jpeg', 0.4).length);
      if (wantShots) out.shots.push([coat, c.toDataURL('image/jpeg', 0.85)]);
    }
    out.coats = sizes.size;
    // a champion's frame is gold
    const champ = await drawRegistryCard({ horse, appearance: appearanceFromSpec({ coat: 'bay' }), pose: 'gallop', champion: true, record: '3 vitórias', season: 5 });
    const px = champ.getContext('2d').getImageData(540, 27, 1, 1).data;
    out.frame = [px[0], px[1], px[2]];
    if (wantShots) { out.shots.push(['champion', champ.toDataURL('image/jpeg', 0.85)]); out.shots.push(['stand', four.toDataURL('image/jpeg', 0.85)]); }
    // a foal has its own plates
    const foal = await drawRegistryCard({ horse: { ...horse, age: 0, name: 'Potrinho' }, appearance: appearanceFromSpec({ coat: 'chestnut', socks: 4, blaze: 3 }), pose: 'gallop', season: 5 });
    out.foal = [foal.width, foal.height];
    if (wantShots) out.shots.push(['foal', foal.toDataURL('image/jpeg', 0.85)]);
    return out;
  }, Boolean(shots));
  // measured against the same card with no markings, so highlights and the rail do not count
  const socks2 = result.legs[1] - result.legs[0], socks4 = result.legs[2] - result.legs[0];
  expect(socks2).toBeGreaterThan(1500);
  expect(socks4).toBeGreaterThan(socks2 * 1.6);                  // four socks are about twice two
  expect(result.face[1] - result.face[0]).toBeGreaterThan(150);  // a blaze is white on the face
  expect(Math.abs(result.legsOfBlazed - result.legs[0])).toBeLessThan(60); // ...and brings no socks with it
  const [none, star, stripe, blaze] = result.bust;
  expect(star - none).toBeGreaterThan(300);                      // a star
  expect(stripe - none).toBeGreaterThan((star - none) * 1.3);    // a stripe is more than a star
  expect(blaze - none).toBeGreaterThan((stripe - none) * 1.5);   // a blaze is more than a stripe
  expect(result.coats).toBe(8);
  expect(result.frame[0]).toBeGreaterThan(225);             // gold, not brass
  expect(result.foal).toEqual([1080, 1350]);
  if (shots) {
    const { writeFileSync } = await import('node:fs');
    for (const [name, url] of result.shots) writeFileSync(`${shots}/registry-${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
  }
});

test('the card fits a phone', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html');
  await page.locator('#gallery .gcard').first().click();
  await page.locator('#horseview [data-share-card]').click();
  const frame = page.locator('.registry-frame');
  await expect(frame.locator('canvas.registry-canvas')).toBeVisible({ timeout: 30000 });
  const box = await frame.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844 + 1);
  for (const button of await frame.locator('button').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (shots) await page.screenshot({ path: `${shots}/registry-phone.png` });
});
