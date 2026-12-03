import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The official league's world on its own screens (Liga, Haras) and in the ledger: test token, haras, registered horses. */
const shots = process.env.STUDBOOK_SHOTS;

test('offline there is no league panel', async ({ page }) => {
  await page.goto('/index.html#ledger');
  await expect(page.locator('#statement')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#world-panel')).toBeHidden();
  // the League's screens are not offered where there is no League, and a link to one lands on the ledger
  await expect(page.locator('#tab-league')).toBeHidden();
  await expect(page.locator('#tab-haras')).toBeHidden();
  await expect(page.locator('#wallet-gns')).toHaveText(/^₲ [\d,.]+$/);
  await expect(page.locator('#wallet-stud')).toHaveCount(0);
  await page.goto('/index.html#league');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'ledger', { timeout: 20000 });
});

test.describe('online, with the world switched on', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const port = 9600 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${port}`;
  let child, dataDir;
  const post = (path, token, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
  test.beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'studbook-world-ui-'));
    child = spawn(process.execPath, [join(root, 'server/index.mjs')], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: '3600', STUDBOOK_WORLD: 'test', DEV_MAIL: '1', ACTION_LIMIT: '400' },
      stdio: 'ignore',
    });
    for (let i = 0; i < 100; i += 1) {
      try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('server did not start');
  });
  test.afterAll(async () => {
    child?.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 200));
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  });

  test('draw test tokens, buy a haras, set its rent, and be paid by a tenant', async ({ page }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const ana = await post('/api/register', null, { email: 'dona@studbook.test', password: 'correct horse battery' });
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, ana.token);
    await page.goto(`${base}/play#league`);
    const panel = page.locator('#world-panel');
    const haras = page.locator('#haras-panel');
    const to = (screen) => page.locator(`.tab[data-screen="${screen}"]`).click();
    await expect(panel).toBeVisible({ timeout: 20000 });
    await expect(panel.locator('.world-test')).toHaveText('teste');
    await expect(panel.locator('#world-balance')).toHaveText('0 $STUD');
    await expect(panel.locator('.world-note').first()).toContainText('não tem valor');
    // with no tokens a haras is not offered as if it could be bought: the button is off and says what is missing
    await expect(page.locator('#haras-panel [data-world-buy="h001"]')).toBeDisabled();
    await expect(page.locator('#haras-panel .world-short')).toContainText('Faltam 3,000 $STUD');
    // the faucet
    await panel.locator('#world-grant').click();
    await expect(panel.locator('#world-balance')).toHaveText('5,000 $STUD');
    await expect(panel.locator('#world-grant')).toHaveCount(0);
    // the haras have a screen of their own; the League's is not shown with it
    await to('haras');
    await expect(haras).toBeVisible();
    await expect(panel).toBeHidden();
    await expect(haras.locator('.world-chip')).toContainText('5,000 $STUD');
    await expect(haras).toContainText('Você ainda não tem um haras');
    // thirteen haras: the house's, and twelve for sale that differ in nothing, shown as one lot
    await expect(haras.locator('.world-haras')).toHaveCount(2);
    await expect(haras.locator('.world-haras.lot')).toContainText('12 haras à venda');
    await expect(haras.locator('.world-haras.house')).toContainText('200 $STUD');
    await expect(haras.locator('[data-world-buy="h001"]')).toBeEnabled();
    await expect(haras.locator('.world-short')).toHaveCount(0);
    // buy the first one for sale
    // a button that spends asks twice: the first press only says what it costs and what is left
    const buyHaras = haras.locator('[data-world-buy="h001"]');
    await buyHaras.click();
    await expect(buyHaras).toHaveText('Confirmar · 3,000 $STUD · sobra 2,000 $STUD');
    await expect(buyHaras).toHaveClass(/armed/);
    await expect(panel.locator('#world-balance')).toHaveText('5,000 $STUD'); // nothing paid yet
    // pressing anything else takes the question back
    await haras.locator('.world-chip').click();
    await expect(buyHaras).toHaveText('Comprar Haras Nº 1 · 3,000 $STUD');
    await expect(panel.locator('#world-balance')).toHaveText('5,000 $STUD');
    await buyHaras.click();
    await buyHaras.click();
    await expect(panel.locator('#world-balance')).toHaveText('2,000 $STUD');
    const mine = haras.locator('.world-haras.mine');
    await expect(mine).toHaveCount(1);
    await expect(haras.locator('.world-haras.lot')).toContainText('11 haras à venda');
    await expect(haras.locator('.world-haras.lot [data-world-buy="h002"]')).toBeVisible();
    await expect(mine).toContainText('Nenhuma baia ocupada');
    // the owner's price and name
    await mine.locator('input[name="rent"]').fill('50');
    await mine.locator('input[name="name"]').fill('Haras do Vale');
    await mine.locator('button[type="submit"]').click();
    await expect(haras.locator('.world-haras.mine h4')).toHaveText('Haras do Vale');
    await expect(haras.locator('.world-haras.mine .world-rent')).toContainText('50 $STUD');
    // a price outside the band is refused, in Portuguese, and nothing changes
    await haras.locator('.world-haras.mine input[name="rent"]').fill('5');
    await haras.locator('.world-haras.mine button[type="submit"]').click();
    await expect(page.locator('#toasts .toast').last()).toContainText('entre 20 e 200');
    await expect(haras.locator('.world-haras.mine .world-rent')).toContainText('50 $STUD');

    // another player registers a horse in this haras
    const bia = await post('/api/register', null, { email: 'inquilina@studbook.test', password: 'correct horse battery' });
    await post('/api/world/grant', bia.token);
    const horse = bia.state.view.horses.find((h) => !h.retired);
    const reg = await post('/api/world/register', bia.token, { horseId: horse.id, harasId: 'h001' });
    expect(reg.world.registered.length).toBe(1);
    await page.reload();
    await expect(haras.locator('.world-haras.mine .world-tenants li')).toHaveCount(1, { timeout: 20000 });
    await expect(haras.locator('.world-haras.mine')).toContainText('5 de 6 baias livres');
    await expect(panel.locator('#world-balance')).toHaveText('2,036 $STUD'); // 70% of 50, and the token the split leaves over
    await expect(haras).toContainText('Aluguel recebido até agora: 36 $STUD');
    // the tenant is named by her stable, never by her account
    expect(await haras.innerText()).not.toContain('inquilina@');

    // the owner registers her own horse through the form, on the League's screen
    await to('league');
    await panel.locator('#world-register select[name="haras"]').selectOption('h001');
    // the choice outlives the panel's own redraws (QA round 10: it went back to the first haras
    // every few seconds, and the player registered at the wrong one)
    await page.locator('body').click({ position: { x: 2, y: 2 } }); // leave the field
    await page.waitForTimeout(6500);
    await expect(panel.locator('#world-register select[name="haras"]')).toHaveValue('h001');
    const register = panel.locator('#world-register button[type="submit"]');
    await register.click();
    await expect(register).toHaveText('Confirmar · 150 $STUD · sobra 1,886 $STUD'); // 100 of the registry and the week at 50
    await expect(panel.locator('table[aria-label="Cavalos registrados"] tbody tr')).toHaveCount(0);
    await register.click();
    await expect(panel.locator('table[aria-label="Cavalos registrados"] tbody tr')).toHaveCount(1);
    await expect(panel.locator('table[aria-label="Cavalos registrados"]')).toContainText('Haras do Vale');
    await expect(panel.locator('#world-balance')).toHaveText('1,922 $STUD'); // 100 burned, and the 14 of the rent that is not hers (7 + 5 + 2)
    // the ledger: both balances side by side, and one statement with the League's movements in it
    await to('ledger');
    await expect(panel).toBeHidden();
    await expect(page.locator('#wallet-gns')).toHaveText(/^₲ [\d,.]+$/);
    await expect(page.locator('#wallet-stud')).toHaveText('1,922 $STUD');
    const studs = page.locator('#statement-stud');
    await expect(studs.locator('table[aria-label="Extrato em $STUD"] tbody tr')).toHaveCount(5); // faucet, haras, registry, stall, rent received
    await expect(studs).toContainText(/Compra de haras\s*−3,000 \$STUD/);
    await expect(studs).toContainText(/Aluguel recebido\s*\+36 \$STUD/); // the tenant's week
    await expect(studs).toContainText(/Aluguel de baia\s*−14 \$STUD/); // her own stall: what does not come back to her
    await expect(studs.locator('tfoot')).toContainText('+1,922 $STUD'); // the statement adds up to the balance
    await expect(studs.locator('.world-supply')).toContainText('em circulação');
    await expect(studs.locator('.world-supply')).toContainText('dos quais');
    if (shots) await page.screenshot({ path: `${shots}/ledger.png`, fullPage: true });
    if (shots) { await to('haras'); await page.screenshot({ path: `${shots}/haras.png`, fullPage: true }); await to('league'); await page.screenshot({ path: `${shots}/league.png`, fullPage: true }); await to('ledger'); }
    // the table online: the room's code, not a link to a room called "main" (QA round 10, R10-23 and R10-24)
    const table = page.locator('#table-online');
    await expect(table.locator('#table-code')).toHaveText(/^[A-Z0-9]{6}$/);
    await expect(table).toContainText('temporada 1, reunião 1');
    expect(await page.locator('#players').innerHTML()).not.toContain('room=main');
    await table.locator('#table-join-code').fill('ZZZZZZ');
    await table.locator('#table-join').click();
    // the refusal stays on the page, in Portuguese, instead of a toast that leaves
    await expect(table.locator('#table-join-note')).toHaveText('Não há sala com esse código.');
    await page.waitForTimeout(4500);
    await expect(table.locator('#table-join-note')).toBeVisible();
    // what was the everyday game's and sat in the ledger is where it belongs
    await expect(page.locator('#standings')).toBeHidden();
    await to('ranking');
    await expect(page.locator('#standings')).toBeVisible();
    await expect(page.locator('#rivals')).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/world.png`, fullPage: true });
    expect(errors).toEqual([]);
  });

  test('the league panel fits a phone', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 390, height: 844 });
    const reg = await post('/api/register', null, { email: 'celular@studbook.test', password: 'correct horse battery' });
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
    await page.goto(`${base}/play#haras`);
    const panel = page.locator('#haras-panel');
    await expect(panel.locator('.world-haras').first()).toBeVisible({ timeout: 20000 });
    const box = await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    // measured once the fonts are in, and naming what sticks out if anything does
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const wide = await page.evaluate(() => {
      const out = [];
      for (const node of document.querySelectorAll('body *')) {
        if (node.closest('#tabs')) continue; // the tab bar scrolls sideways by design
        const r = node.getBoundingClientRect();
        if (r.width && r.right > 391 && getComputedStyle(node).position !== 'fixed') out.push(`${node.tagName.toLowerCase()}${node.id ? '#' + node.id : ''}.${String(node.className).split(' ')[0]} right=${Math.round(r.right)} text=${(node.textContent || '').trim().slice(0, 30)}`);
      }
      return { width: document.documentElement.scrollWidth, out: out.slice(0, 8) };
    });
    expect(wide.out, `page is ${wide.width} px wide`).toEqual([]);
    expect(wide.width).toBeLessThanOrEqual(390);
    // and on a narrower phone, whatever the fonts: no control of the panel is wider than the panel
    await page.setViewportSize({ width: 340, height: 800 });
    for (const control of await panel.locator('select, input, button, .world-haras').all()) {
      const b = await control.boundingBox();
      if (b) expect(b.x + b.width).toBeLessThanOrEqual(340);
    }
    if (shots) await panel.screenshot({ path: `${shots}/world-phone.png` });
  });
  test('breeding care: the owner sets the fee, a tenant pays it for her mare', async ({ page }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const dona = await post('/api/register', null, { email: 'dona-cria@studbook.test', password: 'correct horse battery' });
    const cria = await post('/api/register', null, { email: 'criadora@studbook.test', password: 'correct horse battery' });
    const mare = cria.state.view.horses.find((h) => h.sex === 'F' && !h.retired);
    await post('/api/world/grant', dona.token);
    await post('/api/world/grant', cria.token);
    await post('/api/world/haras/buy', dona.token, { harasId: 'h005' });
    await post('/api/world/haras/care', dona.token, { harasId: 'h005', fee: 60 });
    await post('/api/world/register', cria.token, { horseId: mare.id, harasId: 'h005' });
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, cria.token);
    await page.goto(`${base}/play#league`);
    const panel = page.locator('#world-panel');
    const care = panel.locator(`[data-world-care="${mare.id}"]`);
    await expect(care).toHaveText('Cuidado na cruza · 60 $STUD', { timeout: 20000 });
    await expect(page.locator('#haras-panel .world-haras[data-haras="h005"] .world-rent')).toContainText('cuidado na cruza 60 $STUD');
    const before = await panel.locator('#world-balance').innerText();
    await care.click();
    await expect(care).toHaveText(/^Confirmar · 60 \$STUD · sobra /);
    await expect(panel.locator('#world-balance')).toHaveText(before);
    await care.click();
    await expect(panel.locator('.world-tag.care')).toHaveText('cuidado na cruza pago');
    await expect(care).toHaveCount(0);
    await expect(panel.locator('#world-balance')).not.toHaveText(before);
    await expect(page.locator('#statement-stud')).toContainText(/Cuidado na cruza\s*−60 \$STUD/);
    // a certificate: the haras signs the horse's rating, class and best courses
    const certify = panel.locator(`[data-world-certify="${mare.id}"]`);
    await expect(certify).toHaveText('Certificar · 50 $STUD');
    await certify.click();
    await expect(certify).toHaveText(/^Confirmar · 50 \$STUD · sobra /);
    await certify.click();
    await expect(panel.locator('.world-tag.cert')).toContainText('certificado · nota');
    await expect(panel.locator('.cert-list li')).toContainText(/nota \d\.\d\d · Classe [ABC] · melhores pistas: /);
    await expect(panel.locator('.cert-list li')).toContainText('Haras Nº 5');
    await expect(panel.locator(`[data-world-certify="${mare.id}"]`)).toHaveText('Novo certificado · 50 $STUD');
    await expect(page.locator('#statement-stud')).toContainText(/Certificados\s*−50 \$STUD/);
    if (shots) await panel.screenshot({ path: `${shots}/world-care.png` });
    // the owner's side: what the care earned her, and the fee she can change
    const other = await page.context().browser().newContext();
    const owner = await other.newPage();
    await owner.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, dona.token);
    await owner.goto(`${base}/play#haras`);
    const mine = owner.locator('#haras-panel');
    await expect(mine.locator('#world-care-earned')).toHaveText('42 $STUD', { timeout: 20000 });
    await expect(mine.locator('#world-cert-earned')).toHaveText('36 $STUD');
    const form = mine.locator('form[data-world-haras="h005"]');
    await form.locator('input[name="care"]').fill('90');
    await form.locator('button[type="submit"]').click();
    await expect(mine.locator('.world-haras[data-haras="h005"] .world-rent')).toContainText('cuidado na cruza 90 $STUD');
    await form.locator('input[name="care"]').fill('500');
    await form.locator('button[type="submit"]').click();
    await expect(owner.locator('.toast, [role="status"], [role="alert"]').filter({ hasText: 'entre 30 e 150' }).first()).toBeVisible();
    await other.close();
    expect(errors).toEqual([]);
  });
  test('a registered horse is away at the League, and comes home and goes back from the panel', async ({ page }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const reg = await post('/api/register', null, { email: 'carreira-ui@studbook.test', password: 'correct horse battery' });
    const horse = reg.state.view.horses.find((h) => !h.retired && h.age >= 2);
    await post('/api/world/grant', reg.token);
    await post('/api/world/register', reg.token, { horseId: horse.id, harasId: 'casa' });
    await page.addInitScript((token) => { localStorage.setItem('hf:studbook:token', token); localStorage.setItem('studbook:rode', '1'); }, reg.token);
    await page.goto(`${base}/play#league`);
    const panel = page.locator('#world-panel');
    const tag = panel.locator('.world-tag.league');
    await expect(tag).toContainText('na Liga', { timeout: 20000 });
    await expect(tag).toContainText(`${horse.age} anos`);
    await expect(tag).toContainText(/\d+ largadas restantes/);
    await expect(panel).toContainText('Carreira na Liga');
    if (shots) await panel.screenshot({ path: `${shots}/world-career.png` });
    // in the yard its buttons are off, and say why
    await page.locator('.tab[data-screen="yard"]').click();
    const enter = page.locator(`#yard-cards [data-horse-act="enter"][data-horse-id="${horse.id}"]`);
    await expect(enter).toBeDisabled({ timeout: 20000 });
    await expect(enter).toHaveText('na Liga');
    await expect(enter).toHaveAttribute('title', /Liga Oficial/);
    // home, and back
    await page.locator('.tab[data-screen="league"]').click();
    await panel.locator(`[data-league-home="${horse.id}"]`).click();
    await expect(panel.locator('.world-tag', { hasText: 'em casa' })).toBeVisible();
    await expect(panel.locator('.world-tag.league')).toHaveCount(0);
    await page.locator('.tab[data-screen="yard"]').click();
    await expect(page.locator(`#yard-cards [data-horse-act="enter"][data-horse-id="${horse.id}"]`)).toBeEnabled({ timeout: 20000 });
    await page.locator('.tab[data-screen="league"]').click();
    await panel.locator(`[data-league-away="${horse.id}"]`).click();
    await expect(panel.locator('.world-tag.league')).toContainText('na Liga');
    expect(errors).toEqual([]);
  });
});
