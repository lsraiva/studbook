import { test, expect } from '@playwright/test';

/** With more than one runner of her own, the player chooses which to ride, and the camera stays with it. */
const shots = process.env.STUDBOOK_SHOTS;

async function toThePost(page, runners) {
  await page.addInitScript(() => localStorage.setItem('studbook:rode', '1'));
  await page.goto('/index.html?engine=causal&livespeed=4');
  await expect(page.locator('#yard-cards [data-horse-act="enter"]').first()).toBeVisible({ timeout: 20000 });
  if (runners > 1) {
    // a new stable has a single horse: give it racers from a rival's yard, in the save. The page
    // writes its save as it goes, so the changed save is put back before the page's own code runs.
    const patched = await page.evaluate((want) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('studbook:standalone'));
      const save = JSON.parse(localStorage.getItem(key));
      const mine = save.state.stables.find((s) => s.player);
      let need = want - save.state.horses.filter((h) => mine.horses.includes(h.id) && !h.retired && h.age >= 2).length;
      for (const stable of save.state.stables) {
        if (stable === mine) continue;
        for (const id of [...stable.horses]) {
          const horse = save.state.horses.find((h) => h.id === id);
          if (need <= 0 || !horse || horse.retired || horse.age < 2 || (stable.entries ?? []).includes(id)) continue;
          stable.horses = stable.horses.filter((x) => x !== id);
          mine.horses.push(id);
          horse.owner = mine.id;
          need -= 1;
        }
      }
      return { key, value: JSON.stringify(save) };
    }, runners);
    await page.addInitScript(({ key, value }) => { if (!sessionStorage.getItem('patched')) { localStorage.setItem(key, value); sessionStorage.setItem('patched', '1'); } }, patched);
    await page.reload();
    await expect(page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').nth(runners - 1)).toBeVisible({ timeout: 20000 });
  }
  // the button of an entered horse withdraws it, so each click takes the next horse, not the first again
  for (let i = 0; i < runners; i += 1) {
    await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').nth(i).click();
    await expect.poll(() => page.evaluate(() => { const key = Object.keys(localStorage).find((k) => k.startsWith('studbook:standalone')); return key ? JSON.parse(localStorage.getItem(key)).state.stables.find((s) => s.player).entries.length : 0; })).toBe(i + 1);
  }
  await page.locator('.tab[data-screen="racing"]').click();
  await page.locator('#ride-official').click();
  await expect(page.locator('.race-stage canvas')).toBeVisible({ timeout: 20000 });
}
/** Where the camera is and where the ridden horse is, in metres along the course (side view). */
const framing = (page) => page.evaluate(() => {
  const { scene } = window.__studbookRace;
  const runners = scene.positions(scene.t);
  const mine = runners.find((r) => r.key === scene.ride.key);
  const post = scene.data.distance;
  return { t: scene.t, playing: scene.playing, place: runners.indexOf(mine) + 1, x: Math.min(mine.x, post + 6), left: scene.camX, right: scene.camX + scene.viewM, leader: runners[0].key, mine: mine.key };
});

test('two runners entered: the player picks which to ride, and the camera stays with it', async ({ page }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toThePost(page, 2);
  const chooser = page.locator('.rs-ride-choose');
  await expect(chooser).toBeVisible();
  await expect(chooser.locator('button')).toHaveCount(2);
  const first = chooser.locator('button').nth(0), second = chooser.locator('button').nth(1);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  const firstName = await first.innerText(), secondName = await second.innerText();
  expect(secondName).not.toBe(firstName);
  await expect(page.locator('.rs-eyebrow').first()).toContainText(`você monta ${firstName}`);
  // choose the other one, before any order
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.rs-eyebrow').first()).toContainText(`você monta ${secondName}`);
  const chosen = await second.getAttribute('data-ride-key');
  expect(await page.evaluate(() => window.__studbookRace.scene.ride.key)).toBe(chosen);
  if (shots) await page.screenshot({ path: `${shots}/ride-choice.png` });
  // and back, and to the second again: it is a free choice until the first order
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await second.click();

  // the off, and an order: the ride is settled on the chosen horse
  await expect.poll(async () => parseFloat(await page.locator('.rs-clock').textContent()), { timeout: 40000 }).toBeGreaterThan(2);
  const panel = page.locator('.rs-ride');
  for (let i = 0; i < 12; i += 1) {
    const button = panel.locator(i % 2 ? '.rs-order-hold' : '.rs-order-push');
    if (await button.isEnabled()) await button.click();
    await page.waitForTimeout(600);
    if ((await panel.locator('.rs-ride-state').textContent()) === 'Você está montando') break;
  }
  await expect(panel.locator('.rs-ride-state')).toHaveText('Você está montando');
  await expect(chooser).toHaveClass(/locked/);
  await expect(first).toBeDisabled();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  // the orders went to the chosen horse, and to no other
  const ridden = await page.evaluate(() => {
    const { scene } = window.__studbookRace;
    return { key: scene.ride.key, answered: scene.data.ride?.key, taken: (scene.data.ride?.receipts ?? []).filter((r) => r.ok).length };
  });
  expect(ridden.key).toBe(chosen);
  expect(ridden.answered).toBe(chosen);
  expect(ridden.taken).toBeGreaterThan(0);
  // a click on the other horse now changes nothing
  await page.evaluate((key) => window.__studbookRace.scene.chooseRide(key), await first.getAttribute('data-ride-key'));
  expect(await page.evaluate(() => window.__studbookRace.scene.ride.key)).toBe(chosen);

  // the camera: through the race the ridden horse is always in the picture, also when it does not lead
  const seen = [];
  for (let i = 0; i < 14; i += 1) {
    const f = await framing(page);
    if (!f.playing) break;
    seen.push(f);
    await page.waitForTimeout(700);
  }
  expect(seen.length).toBeGreaterThan(3);
  for (const f of seen) {
    expect(f.x, `t=${f.t.toFixed(1)} place ${f.place}: horse at ${f.x.toFixed(1)}, picture ${f.left.toFixed(1)}..${f.right.toFixed(1)}`).toBeGreaterThan(f.left);
    expect(f.x).toBeLessThan(f.right);
  }
  if (shots) await page.screenshot({ path: `${shots}/ride-camera.png` });
  expect(errors).toEqual([]);
});

test('with one runner there is nothing to choose', async ({ page }) => {
  test.setTimeout(90000);
  await toThePost(page, 1);
  await expect(page.locator('.rs-ride')).toBeVisible();
  await expect(page.locator('.rs-ride-choose')).toHaveCount(0);
});

test('the camera stays with the ridden horse wherever it is in the field', async ({ page }) => {
  test.setTimeout(120000);
  await toThePost(page, 1);
  // put the question to the camera directly: at the start, the middle and the end of the race,
  // whether the ridden horse leads or is last, it is in the picture
  const results = await page.evaluate(() => {
    const { scene } = window.__studbookRace;
    const out = [];
    const frames = scene.data.frames;
    const saved = { key: scene.ride.key, t: scene.t };
    for (const index of [2, Math.floor(frames.length / 2), frames.length - 2]) {
      const t = (index + 1) * scene.dt;
      const runners = scene.positions(t);
      for (const who of [runners[0].key, runners[runners.length - 1].key]) {
        scene.ride.key = who; scene.viewM = undefined; scene.lastT = undefined; scene.t = t; scene.draw();
        const mine = scene.positions(t).find((r) => r.key === who);
        const x = Math.min(mine.x, scene.data.distance + 6);
        out.push({ index, last: who !== runners[0].key, x, left: scene.camX, right: scene.camX + scene.viewM, inside: x > scene.camX && x < scene.camX + scene.viewM });
      }
    }
    scene.ride.key = saved.key; scene.t = saved.t; scene.viewM = undefined;
    return out;
  });
  expect(results.length).toBe(6);
  for (const r of results) expect(r.inside, JSON.stringify(r)).toBe(true);
});
