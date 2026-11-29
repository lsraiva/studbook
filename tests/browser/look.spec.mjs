import { test, expect } from '@playwright/test';
import { setup, applyAction, validateAction, runRound, viewFor } from '../../assets/engine.js';
import { appearanceFor, isLookGenes } from '../../assets/phenotype.js';

/** Inherited looks on the page: a foal is painted in the coat its genes show, not its id's. */
function bredYard() {
  const pid = 'looktest';
  let state = setup([pid], 'look-spec');
  const act = (action) => { const v = validateAction(state, pid, action); if (v.ok) state = applyAction(state, pid, action); return v.ok; };
  state.stables.find((s) => s.player).guineas += 20000;
  act({ type: 'takeStarterOffer' });
  for (let round = 0; round < 20; round += 1) {
    let view = viewFor(state, pid);
    for (const mare of view.horses.filter((h) => h.sex === 'F' && !h.retired && !h.inFoal)) {
      view = viewFor(state, pid);
      let straw = view.straws[0];
      if (!straw) {
        const lot = view.listings.filter((l) => l.kind !== 'horse' && !l.mine).sort((a, b) => a.price - b.price)[0];
        if (lot && act({ type: 'buyStraw', listingId: lot.id })) straw = viewFor(state, pid).straws[0];
      }
      if (!straw) break;
      act({ type: 'selectStraw', strawId: straw.id });
      act({ type: 'breed', mareId: mare.id, strawId: straw.id, care: 'plain' });
    }
    state = runRound(state, '');
  }
  return { pid, state, game: { status: 'playing', seats: [pid], state, result: null } };
}

test('the yard paints each foal in the look it inherited', async ({ page }) => {
  test.setTimeout(90000);
  const save = bredYard();
  const stable = save.state.stables.find((s) => s.player);
  const mine = stable.horses.map((id) => save.state.horses.find((h) => h.id === id)).filter((h) => h && !h.retired);
  const inherited = mine.filter((h) => isLookGenes(h.look));
  // at least one foal whose inherited look is not the one its id alone would have given
  const telling = inherited.filter((h) => appearanceFor(h).labelPt !== appearanceFor({ id: `${h.id}:untold`, lineage: h.lineage }).labelPt);
  test.skip(!telling.length, 'no foal in this yard');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([pid, game]) => {
    localStorage.setItem('hf:game:playerId', pid);
    localStorage.setItem('studbook:standalone:v2:' + pid, JSON.stringify(game));
    localStorage.setItem('studbook:rode', '1');
    localStorage.setItem('hf:studbook:foalSeen', 'all');
  }, [save.pid, save.game]);
  await page.goto('/index.html');
  if (await page.locator('.birth-stage').count()) await page.keyboard.press('Escape');
  await expect(page.locator('#gallery .gcard').first()).toBeVisible({ timeout: 20000 });
  // the gallery shows the best of the yard: every card there wears its own horse's look
  const cards = await page.locator('#gallery .gcard').evaluateAll((nodes) => nodes.map((n) => ({ text: n.textContent, look: n.querySelector('.gportrait')?.title })));
  let foals = 0;
  for (const card of cards) {
    // names can repeat in a yard: the card must wear the look of one of the horses so named
    const named = mine.filter((h) => card.text.includes(h.name));
    expect(named.length, `a horse of this yard for the card "${card.text.slice(0, 40)}"`).toBeGreaterThan(0);
    const horse = named.find((h) => appearanceFor(h).labelPt === card.look);
    expect(horse, `"${card.look}" is the look of a horse named on the card`).toBeTruthy();
    if (isLookGenes(horse.look)) foals += 1;
  }
  expect(foals, 'inherited foals among the cards').toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
