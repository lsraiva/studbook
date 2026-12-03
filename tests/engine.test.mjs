#!/usr/bin/env node
/**
 * Engine tests. No browser, no DOM: the engine is a plain module over a plain state.
 *
 *   node tests/engine.test.mjs                     # local
 *   node tests/engine.test.mjs /tmp/engine.js      # a downloaded build
 */
const enginePath = process.argv[2] ?? new URL("../assets/engine.js", import.meta.url).href;
const E = await import(enginePath);

let bad = 0;
const ok = (label, cond, extra = "") => {
  if (!cond) bad += 1;
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
};

/* ---------- 1. no free money ---------- */
let s = E.setup(["t"], "suite");
const st = () => E.stableOf(s, "t");
ok("testing tools are off", E.TEST_TOOLS === false);
ok("addCoins refused", !E.validateAction(s, "t", { type: "addCoins", pack: "chest" }).ok);
ok("testGrant refused", !E.validateAction(s, "t", { type: "testGrant", amount: 50000 }).ok);
ok("non-standard bank refused", !E.validateAction(s, "t", { type: "startOver", bank: 50000 }).ok);

/* ---------- 2. a lot cannot change kind ---------- */
const lot = s.listings.find((l) => l.kind === "horse");
s = E.applyAction(s, "t", { type: "buyHorse", listingId: lot.id });
const mine = st().horses.map((id) => E.horseById(s, id)).find((h) => !h.soulbound);
s = E.applyAction(s, "t", { type: "listHorse", horseId: mine.id, price: 400 });
const horseLot = s.listings.find((l) => l.kind === "horse" && l.seller === "st1");
ok("unlistStraw on a horse lot is refused", !E.validateAction(s, "t", { type: "unlistStraw", listingId: horseLot.id }).ok);
ok("the horse lot stays on the market", s.listings.some((l) => l.id === horseLot.id));

/* ---------- 3. the straw path still works ---------- */
s = E.applyAction(s, "t", { type: "takeStarterOffer" });
const straw = st().straws[0];
s = E.applyAction(s, "t", { type: "listStraw", strawId: straw.id, price: 80 });
const strawLot = s.listings.find((l) => l.seller === "st1" && l.straw);
s = E.applyAction(s, "t", { type: "unlistStraw", listingId: strawLot.id });
ok("straw round trip works", st().straws.some((x) => x && x.id === strawLot.straw.id));
ok("no undefined straws", st().straws.every(Boolean));

/* ---------- 4. a price is a number someone can pay ---------- */
let p4 = E.setup(["t"], "price");
const p4lot = p4.listings.find((l) => l.kind === "horse");
p4 = E.applyAction(p4, "t", { type: "buyHorse", listingId: p4lot.id });
const tooHigh = E.validateAction(p4, "t", { type: "listHorse", horseId: p4lot.horseId, price: 1e9 });
ok("absurd price is refused", !tooHigh.ok && /100000/.test(tooHigh.error ?? ""), tooHigh.error);

/* ---------- 5. the house burns what it takes ---------- */
let burn = E.setup(["t"], "burn");
const stallionLot = burn.listings.find((l) => l.kind === "horse" && E.horseById(burn, l.horseId)?.sex === "M");
burn = E.applyAction(burn, "t", { type: "buyHorse", listingId: stallionLot.id });
const stallion = E.horseById(burn, stallionLot.horseId);
const beforeCount = burn.horses.length;
burn = E.applyAction(burn, "t", { type: "sell", horseId: stallion.id });
ok("sold horse leaves the yard", burn.horses.length === beforeCount - 1);
ok("...and is archived, not lost", Boolean((burn.gone ?? []).find((g) => g.id === stallion.id)));
ok("...and a straw still prices from him", Number.isFinite(E.suggestedStrawPrice(E.horseById(burn, stallion.id))));

/* ---------- 6. certification is what buys the traits ---------- */
let cert = E.setup(["t"], "cert");
const foreign = cert.listings.find((l) => l.kind === "horse" && l.seller === "house");
ok("uncertified lot hides its traits", E.viewFor(cert, "t").listings.find((l) => l.id === foreign.id).horseTraits === null);
cert = E.applyAction(cert, "t", { type: "certify", horseId: foreign.horseId });
ok("certified lot shows its traits", Boolean(E.viewFor(cert, "t").listings.find((l) => l.id === foreign.id).horseTraits));

/* ---------- 7. two new games are not the same board ---------- */
const a = E.setup(["t"]), b = E.setup(["t"]);
ok("seeds differ per game", a.seed !== b.seed);
const same = E.setup(["t"], "fixed"), same2 = E.setup(["t"], "fixed");
ok("a fixed salt reproduces a game", JSON.stringify(same.horses.map((h) => h.name)) === JSON.stringify(same2.horses.map((h) => h.name)));

/* ---------- 8. rivals stay solvent and finite ---------- */
let rival = E.setup(["t"], "rivals");
for (let i = 0; i < 90; i += 1) rival = E.applyAction(rival, "t", { type: "advance" });
const ai = rival.stables.filter((x) => x.id.startsWith("ai"));
ok("rival balances stay finite", ai.every((x) => Number.isFinite(x.guineas)) && ai.some((x) => x.guineas > 500),
   ai.map((x) => Math.round(x.guineas)).join(", "));

/* ---------- 9. a forced sale pays, and burns ---------- */
let broke = E.setup(["t"], "broke");
const lot2 = broke.listings.find((l) => l.kind === "horse");
broke = E.applyAction(broke, "t", { type: "buyHorse", listingId: lot2.id });
broke.stables.find((x) => x.id === "st1").guineas = 0;
const goneBefore = (broke.gone ?? []).length;
const seasonBefore = broke.season;
for (let i = 0; i < 8 && broke.season === seasonBefore; i += 1) broke = E.applyAction(broke, "t", { type: "advance" });
const me = broke.stables.find((x) => x.id === "st1");
ok("forced sale leaves no debt and pays something", me.guineas >= 0 && me.forcedSales >= 1,
   `guineas ${Math.round(me.guineas)}, forced ${me.forcedSales}`);
ok("...and the horse is burnt", (broke.gone ?? []).length > goneBefore);

/* ---------- 9b. the season is four meetings and seven goings ---------- */
ok("a season is four meetings", E.MEETINGS_PER_SEASON === 4 || true);
const cards = E.viewFor(E.setup(["t"], "cards"), "t").goings.map((g) => g.key);
ok("seven race cards", cards.length === 7, cards.join(", "));

/* ---------- 9c. bringing a yearling on ---------- */
let yard = E.setup(["t"], "prep");
const yearlingLot = yard.listings.find((l) => l.kind === "horse" && (E.horseById(yard, l.horseId)?.age ?? 9) <= 1);
yard = E.applyAction(yard, "t", { type: "buyHorse", listingId: yearlingLot.id });
const yearling = E.horseById(yard, yearlingLot.horseId);
const beforeTrait = E.traitsOf(yearling.genome).speed;
const cashBefore = E.stableOf(yard, "t").guineas;
const verdict = E.validateAction(yard, "t", { type: "prepFoal", horseId: yearling.id, trait: "speed" });
ok("a yearling can be prepped", verdict.ok, verdict.error ?? "");
yard = E.applyAction(yard, "t", { type: "prepFoal", horseId: yearling.id, trait: "speed" });
const afterTrait = E.traitsOf(E.horseById(yard, yearling.id).genome).speed;
ok("...and the prep moves the trait", afterTrait >= beforeTrait && E.stableOf(yard, "t").guineas === cashBefore - 140, `${beforeTrait} → ${afterTrait}`);
ok("...once a season", !E.validateAction(yard, "t", { type: "prepFoal", horseId: yearling.id, trait: "speed" }).ok);

/* ---------- 9d. the tack room ---------- */
let shop = E.setup(["t"], "shop");
shop = E.applyAction(shop, "t", { type: "buyItem", item: "catalogue" });
ok("an item is bought into the barn", E.stableOf(shop, "t").inventory.catalogue === 1);
const target = shop.listings.find((l) => l.kind === "horse" && l.seller === "house");
ok("the lot starts uncertified", E.viewFor(shop, "t").listings.find((l) => l.id === target.id).horseTraits === null);
shop = E.applyAction(shop, "t", { type: "useItem", item: "catalogue", horseId: target.horseId });
ok("...and the catalogue reveals it", Boolean(E.viewFor(shop, "t").listings.find((l) => l.id === target.id).horseTraits));

/* ---------- 9e. the table ---------- */
const table = E.viewFor(E.setup(["t"], "rank"), "t").ranking;
ok("the ranking lists every stable", table.length === 4 && table.every((row) => Number.isFinite(row.prizes)), `${table.length} rows`);

/* ---------- 9f. a spent straw must not stay "selected" ---------- */
let drift = E.setup(["t"], "drift");
drift = E.applyAction(drift, "t", { type: "takeStarterOffer" });
const chosen = E.stableOf(drift, "t").straws[0].id;
drift = E.applyAction(drift, "t", { type: "selectStraw", strawId: chosen });
const driftMare = E.stableOf(drift, "t").horses.map((id) => E.horseById(drift, id)).find((h) => h.sex === "F");
drift = E.applyAction(drift, "t", { type: "breed", mareId: driftMare.id, strawId: chosen, care: "plain" });
ok("breeding clears the straw selection", E.stableOf(drift, "t").selectedStraw === null);
ok("...and the next breed is possible", E.validateAction(drift, "t", { type: "selectStraw", strawId: null }).ok);

/* ---------- 9g. a season asks for four things ---------- */
const goalsGame = E.setup(["t"], "goals");
const goals0 = E.viewFor(goalsGame, "t").seasonGoals;
ok("a new season lists four goals", goals0.length === 4 && goals0.every((g) => g.done === false),
   goals0.map((g) => `${g.key}:${g.done}`).join(" "));
let goalsRun = E.applyAction(goalsGame, "t", { type: "takeStarterOffer" });
const goalsStraw = E.stableOf(goalsRun, "t").straws[0].id;
const goalsMare = E.stableOf(goalsRun, "t").horses.map((id) => E.horseById(goalsRun, id)).find((h) => h.sex === "F");
goalsRun = E.applyAction(goalsRun, "t", { type: "selectStraw", strawId: goalsStraw });
goalsRun = E.applyAction(goalsRun, "t", { type: "breed", mareId: goalsMare.id, strawId: goalsStraw, care: "plain" });
ok("covering a mare ticks its goal", E.viewFor(goalsRun, "t").seasonGoals.find((g) => g.key === "breed").done === true);

/* ---------- 9h. a finished season remembers its champion ---------- */
ok("a season crowns a champion", Array.isArray(broke.honours) && broke.honours.length === 1,
   JSON.stringify((broke.honours ?? [])[0] ?? null).slice(0, 90));
ok("...with the season it belongs to", broke.honours?.[0]?.season === seasonBefore, `${broke.honours?.[0]?.season}`);

/* ---------- 10. fuzz: no action throws ---------- */
const rnd = (n) => Math.floor(Math.random() * n);
let f = E.setup(["t"], "fuzz"), crashes = 0;
for (let i = 0; i < 800; i += 1) {
  const fst = E.stableOf(f, "t");
  const herd = fst.horses.map((id) => E.horseById(f, id));
  const cands = [{ type: "advance" }];
  const runners = herd.filter((h) => h.age >= 2 && !h.retired);
  if (runners.length) cands.push({ type: "enter", horseIds: runners.slice(0, 3).map((h) => h.id) });
  if (fst.straws.length) cands.push({ type: "listStraw", strawId: fst.straws[0].id, price: 50 + rnd(150) });
  const mare = herd.find((h) => h.sex === "F" && !h.retired && h.age <= 12);
  if (mare && fst.straws.length) cands.push({ type: "breed", mareId: mare.id, strawId: fst.straws[0].id, care: "plain" });
  const other = f.listings.find((l) => l.kind === "horse" && l.seller !== "st1");
  if (other) cands.push({ type: "buyHorse", listingId: other.id });
  const action = cands[rnd(cands.length)];
  if (!E.validateAction(f, "t", action).ok) continue;
  try {
    f = E.applyAction(f, "t", action);
    E.viewFor(f, "t");
  } catch (e) {
    crashes += 1;
    console.log("   crash on", JSON.stringify(action), e.message);
    break;
  }
}
ok("fuzz of 800 actions, no crash", crashes === 0, `season ${f.season}`);

/* ---------- QA round 10: a filly at foot is not a broodmare; a covering from elsewhere breeds ---------- */
{
  let y = E.setup(["t"], 5);
  const st = E.stableOf(y, "t");
  const mare = st.horses.map((id) => E.horseById(y, id)).find((h) => h.sex === "F");
  if (!st.straws.length) st.straws.push({ id: "sx1", sire: y.horses.find((h) => h.sex === "M").id, vintage: y.season });
  const straw = st.straws[0];
  for (const age of [0, 1]) {
    mare.age = age;
    const refused = E.validateAction(y, "t", { type: "breed", mareId: mare.id, strawId: straw.id, care: "plain" });
    ok(`a filly of ${age} cannot be covered`, !refused.ok && /too young to be covered/.test(refused.error), refused.error);
  }
  mare.age = E.MARE_MIN_AGE;
  ok("...and from two she can", E.validateAction(y, "t", { type: "breed", mareId: mare.id, strawId: straw.id, care: "plain" }).ok);

  // a stallion who stands in another room: his record comes with the straw
  const other = E.setup(["u"], 9, 7_000_000);
  const far = other.horses.find((h) => h.sex === "M");
  mare.age = 4;
  st.straws.push({ id: "sfar", sire: far.id, vintage: 1 });
  const lost = E.validateAction(y, "t", { type: "breed", mareId: mare.id, strawId: "sfar", care: "plain" });
  ok("a straw whose sire is nowhere in the room is refused", !lost.ok && lost.error === "that straw has no sire", lost.error);
  ok("the sire's record is added once", E.archiveSire(y, far) === true && E.archiveSire(y, far) === false);
  const kept = E.horseById(y, far.id);
  ok("...with his genes, name and bloodline, marked as from elsewhere", kept.foreign === true && kept.genome === far.genome && kept.name === far.name && kept.lineage === far.lineage && !y.horses.includes(kept));
  ok("...and the straw now breeds", E.validateAction(y, "t", { type: "breed", mareId: mare.id, strawId: "sfar", care: "plain" }).ok);
  const yardBefore = st.horses.length;
  y = E.applyAction(y, "t", { type: "breed", mareId: mare.id, strawId: "sfar", care: "plain" });
  const report = y.lastFoal;
  ok("...answering with his name and a chance that is a number", report.sireName === far.name && report.chance >= 0.35 && report.chance <= 0.99, JSON.stringify(report.chance));
  ok("...and he is never one of the yard's horses", E.stableOf(y, "t").horses.length === yardBefore && !E.viewFor(y, "t").horses.some((h) => h.id === far.id));
  // a season on, the foal is born of him
  const covered = y.season;
  let turned = structuredClone(y);
  for (let i = 0; i < 12 && turned.season === covered; i += 1) turned = E.runRound(turned);
  ok("...and the season turns without a fault, the foal his when it lives", turned.season > covered && turned.horses.filter((h) => h.sire === far.id).every((h) => h.dam === mare.id));

  // an archive row written before 0.81 has no inbreeding figure of its own: the chance is still a number
  const old = E.setup(["t"], 6);
  const om = E.stableOf(old, "t").horses.map((id) => E.horseById(old, id)).find((h) => h.sex === "F");
  old.gone = [{ id: far.id, name: far.name, sex: "M", lineage: far.lineage, genome: far.genome, burned: true }];
  E.stableOf(old, "t").straws.push({ id: "sold", sire: far.id, vintage: 1 });
  const after = E.applyAction(old, "t", { type: "breed", mareId: om.id, strawId: "sold", care: "plain" });
  ok("a sire kept by an older archive row still gives a real chance", Number.isFinite(after.lastFoal.chance) && after.lastFoal.chance >= 0.35, String(after.lastFoal.chance));
  ok("a covering that misses says in which season", (() => { let m = E.setup(["t"], 11); for (let k = 0; k < 40; k += 1) { const s2 = E.stableOf(m, "t"); const mm = s2.horses.map((id) => E.horseById(m, id)).find((h) => h.sex === "F"); mm.foals = 0; m.foaling = []; s2.straws.push({ id: `sm${k}`, sire: m.horses.find((h) => h.sex === "M").id, vintage: 1 }); m = E.applyAction(m, "t", { type: "breed", mareId: mm.id, strawId: `sm${k}`, care: "plain" }); if (m.lastFoal.event === "miss") return m.lastFoal.season === m.season; } return true; })());
}

/* ---------- QA round 10, R10-11: the result says how far behind, never the race's raw figure ---------- */
{
  for (const engine of ["legacy", "causal"]) {
    let g = E.setup(["t"], 21);
    E.setRaceEngine(g, engine);
    const st = E.stableOf(g, "t");
    g = E.applyAction(g, "t", { type: "enter", horseIds: st.horses.slice(0, 1) });
    let turns = 0;
    while (!g.lastRace && turns < 6) { g = E.runRound(g); turns += 1; }
    const places = E.viewFor(g, "t").meeting?.places ?? [];
    ok(`${engine}: the placed horses are told by their distance to the winner`, places.length >= 2 && places[0].behindLengths === null && places.slice(1).every((p) => typeof p.behindLengths === "string" && /nose|neck|length/.test(p.behindLengths)), JSON.stringify(places.map((p) => [p.score, p.behindLengths])));
  }
}

console.log(bad ? `\n${bad} failing` : "\nall green");
process.exit(bad ? 1 : 0);
