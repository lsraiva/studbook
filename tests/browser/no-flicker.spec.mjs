import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
/**
 * Waiting for a race does not make the page blink (0.88). The page asks the server every few seconds,
 * and it used to build whole screens again for each answer: the League panel every five seconds while
 * a meeting was near (only its countdown had changed), and every screen once a second while the odds
 * of a causal race were still being worked out.
 */
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = 11300 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let child, dataDir;
const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'studbook-flicker-'));
  child = spawn(process.execPath, [join(root, 'server/index.mjs')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', LEAGUE_EVERY_MS: '240000', LEAGUE_CLOSE_MS: '20000', STUDBOOK_RACE_ENGINE: 'causal', DEV_MAIL: '1', ACTION_LIMIT: '600' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.afterAll(async () => { child?.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 200)); await rm(dataDir, { recursive: true, force: true }).catch(() => {}); });

test('with a horse entered in a League meeting that is near, no screen is rebuilt while the clock runs', async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const reg = await post('/api/register', null, { email: 'pisca@studbook.test', password: 'correct horse battery' });
  const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
  await post('/api/world/grant', reg.token);
  await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
  await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
  await page.goto(`${base}/play#league`);
  await page.locator('form.league-enter button').first().waitFor({ timeout: 60000 });
  const w = await (await fetch(`${base}/api/world`, { headers: { authorization: `Bearer ${reg.token}` } })).json();
  const mine = w.world.league.upcoming.filter((m) => m.class === w.world.league.classes[horse.id]).pop();
  await post('/api/world/league/enter', reg.token, { meetingId: mine.id, horseId: horse.id });
  await page.reload();
  await page.locator('[data-league-ride]').first().waitFor({ timeout: 60000 });
  for (const screen of ['league', 'racing', 'yard', 'haras', 'ledger']) {
    await page.evaluate((s) => { location.hash = s; }, screen);
    // the screen has really been arrived at (under load the cross-fade to it, and its panels rising into place, can start late), and every animation of the arrival is over
    await page.waitForFunction((s) => document.body.dataset.screen === s && !document.body.classList.contains('arriving') && document.getAnimations().every((x) => x.playState === 'finished' || x.effect?.getComputedTiming().iterations === Infinity), screen, { timeout: 20000 });
    await page.waitForTimeout(1500);
    const out = await page.evaluate(() => new Promise((resolve) => {
      const counts = new Map(); let anim = 0; let panel = 0; let idle = 0;
      const shown = () => (document.getElementById('world')?.innerHTML ?? '').replace(/<span class="countdown[^>]*>[^<]*<\/span>/g, '');
      let last = shown();
      const key = (n) => { let e = n.nodeType === 1 ? n : n.parentElement; while (e && !e.id) e = e.parentElement; return e ? '#' + e.id : '?'; };
      const mo = new MutationObserver((list) => { for (const m of list) { if (m.type !== 'childList' || !(m.addedNodes.length || m.removedNodes.length)) continue; if (m.target.nodeType === 1 && m.target.classList.contains('countdown')) continue; if (m.target.id === 'world' && m.addedNodes.length) { panel += 1; const now = shown(); if (now === last) idle += 1; last = now; } const k = key(m.target); counts.set(k, (counts.get(k) ?? 0) + m.addedNodes.length + m.removedNodes.length); } });
      mo.observe(document.body, { childList: true, subtree: true });
      const names = []; const onAnim = (e) => { anim += 1; const t = e.target; names.push(`${e.animationName}${e.pseudoElement ?? ''} on ${t.tagName?.toLowerCase()}${t.id ? '#' + t.id : ''}.${String(t.className).replace(/ /g, '.')} in #${t.parentElement?.closest('[id]')?.id ?? ''}`); };
      document.addEventListener('animationstart', onAnim, true);
      setTimeout(() => { mo.disconnect(); document.removeEventListener('animationstart', onAnim, true); resolve({ names, anim, panel, idle, counts: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 14) }); }, 16000);
    }));
    // The League's panel may be drawn again when something in it really changes (a meeting closes its
    // entries, goes to the post, a new one joins the card). What it may not do is be drawn again with
    // nothing changed but the figures of its clocks: before 0.88 that happened at every look at the
    // server, three or four times in these sixteen seconds. Nothing else is rebuilt, but for the room's
    // own field, swapped for its sharper odds (it has no id above it, hence '?').
    expect(out.idle, `on ${screen} the League panel was drawn ${out.panel} times, ${out.idle} of them with nothing changed`).toBe(0);
    expect(out.counts.filter(([where]) => !['?', '#paddock', '#world'].includes(where)), `rebuilt on ${screen}`).toEqual([]);
    expect(out.names, `animations on ${screen}`).toEqual([]);
  }
  // and the clock was moving all the while: the countdown is kept by its own ticker
  await page.evaluate(() => { location.hash = 'league'; });
  const clock = page.locator('#world .countdown').first();
  const before = await clock.innerText();
  await expect.poll(async () => clock.innerText(), { timeout: 8000 }).not.toBe(before);
});

test('while the odds of a causal race are worked out, only the field is redrawn', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const reg = await post('/api/register', null, { email: 'pisca2@studbook.test', password: 'correct horse battery' });
  await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
  await page.goto(`${base}/play`);
  await page.locator('#yard-cards [data-horse-act="enter"]:not([disabled])').first().click();
  let sawPending = false;
  for (const screen of ['racing', 'yard', 'racing']) {
    await page.evaluate((s) => { location.hash = s; }, screen);
    // the screen has really been arrived at (under load the cross-fade to it, and its panels rising into place, can start late), and every animation of the arrival is over
    await page.waitForFunction((s) => document.body.dataset.screen === s && !document.body.classList.contains('arriving') && document.getAnimations().every((x) => x.playState === 'finished' || x.effect?.getComputedTiming().iterations === Infinity), screen, { timeout: 20000 });
    await page.waitForTimeout(1000);
    sawPending ||= await page.locator('#odds-pending').count() > 0;
    const out = await page.evaluate(() => new Promise((resolve) => {
      const counts = new Map(); let anim = 0;
      const key = (n) => { let e = n.nodeType === 1 ? n : n.parentElement; while (e && !e.id) e = e.parentElement; return e ? '#' + e.id : '?'; };
      const mo = new MutationObserver((list) => { for (const m of list) { if (m.type !== 'childList' || !(m.addedNodes.length || m.removedNodes.length)) continue; if (m.target.nodeType === 1 && m.target.classList.contains('countdown')) continue; const k = key(m.target); counts.set(k, (counts.get(k) ?? 0) + m.addedNodes.length + m.removedNodes.length); } });
      mo.observe(document.body, { childList: true, subtree: true });
      const names = []; const onAnim = (e) => { anim += 1; const t = e.target; names.push(`${e.animationName}${e.pseudoElement ?? ''} on ${t.tagName?.toLowerCase()}${t.id ? '#' + t.id : ''}.${String(t.className).replace(/ /g, '.')} in #${t.parentElement?.closest('[id]')?.id ?? ''}`); };
      document.addEventListener('animationstart', onAnim, true);
      setTimeout(() => { mo.disconnect(); document.removeEventListener('animationstart', onAnim, true); resolve({ names, anim, pending: Boolean(document.querySelector('#odds-pending')), counts: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10) }); }, 12000);
    }));
    // nothing with a name of its own is rebuilt: at most the field itself, swapped for its sharper odds
    expect(out.counts.filter(([where]) => where !== '?' && where !== '#paddock'), `rebuilt on ${screen}`).toEqual([]);
    expect(out.names, `animations on ${screen}`).toEqual([]);
  }
  // the odds did arrive: the field shows a price for every runner and the note is gone
  await expect(page.locator('#odds-pending')).toHaveCount(0, { timeout: 30000 });
  await expect(page.locator('#paddock .runner-odds').first()).toBeVisible();
  expect(await page.locator('#paddock .runner-odds').count()).toBe(await page.locator('#paddock .runner').count());
});
