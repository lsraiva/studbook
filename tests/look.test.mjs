#!/usr/bin/env node
/**
 * Inherited looks: coat, dilution, face marking and socks as genes, passed from sire and dam.
 *
 *   node tests/look.test.mjs
 */
import { setup, runRound, viewFor, applyAction, validateAction } from "../assets/engine.js";
import {
  appearanceFor, legacyLook, lookGenesOf, expressLook, inheritLook, isLookGenes,
  packLook, unpackLook, lookCode, setLooks, LOOK_LOCI,
} from "../assets/phenotype.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};

/* ---------- nothing that exists changed its coat ---------- */
// the looks these ids had before looks were inherited, written down from the old code
const FROZEN = [
  ["h1", "L1", "Roan · blaze · 4 socks", "right"],
  ["h42", "L3", "Buckskin · plain face · 3 socks", "left"],
  ["h1001", "L8", "Grey · plain face · 4 socks", "left"],
  ["h777", "L5", "Roan · plain face · 3 socks", "left"],
];
ok("horses born before the rule look exactly as they did", FROZEN.every(([id, lineage, label, mane]) => { const a = appearanceFor({ id, lineage }); return a.label === label && a.maneSide === mane; }));
{
  let wrong = 0, round = 0, code = 0;
  const coats = new Set(), hidden = new Set();
  for (let i = 0; i < 20000; i += 1) {
    const horse = { id: `h${i}`, lineage: `L${1 + (i % 8)}` };
    const was = appearanceFor(horse);
    const genes = legacyLook(horse.id, horse.lineage);
    const now = appearanceFor({ ...horse, look: genes });
    if (!isLookGenes(genes) || ["coat", "blaze", "sockCount", "maneSide", "label", "labelPt", "bodyColor"].some((key) => was[key] !== now[key])) wrong += 1;
    if (JSON.stringify(unpackLook(packLook(genes))) !== JSON.stringify(genes) || packLook(genes) > 0xffff) round += 1;
    if (appearanceFor({ ...horse, look: lookCode(genes) }).label !== was.label) code += 1;
    coats.add(was.coat); hidden.add(packLook(genes));
  }
  ok("the genes an old horse is given show its old look, for 20,000 ids", wrong === 0, `${wrong} differ`);
  ok("sixteen bits hold the genes, there and back", round === 0);
  ok("the four-digit code a page receives shows the same horse", code === 0);
  ok("all eight coats exist, and old horses carry many different hidden alleles", coats.size === 8 && hidden.size > 500, `${hidden.size} genotypes`);
  ok("the same horse always gets the same genes", JSON.stringify(legacyLook("h9", "L2")) === JSON.stringify(legacyLook("h9", "L2")) && JSON.stringify(lookGenesOf({ id: "h9", lineage: "L2" })) === JSON.stringify(legacyLook("h9", "L2")));
}

/* ---------- how the genes show ---------- */
const genes = (coatA, coatB, blaze, socks) => ({ coatA, coatB, blaze, socks });
ok("the base coat is the higher allele: chestnut < bay < black < grey",
  ["chestnut", "bay", "black", "grey"].every((coat, i) => expressLook(genes([i, 0], [0, 0], [0, 0], [0, 0])).coat === coat));
ok("dilution needs both alleles", expressLook(genes([1, 0], [2, 3], [0, 0], [0, 0])).coat === "buckskin" && expressLook(genes([1, 0], [1, 3], [0, 0], [0, 0])).coat === "bay");
ok("each base has its dilute: palomino, buckskin, roan, cremello",
  ["palomino", "buckskin", "roan", "cremello"].every((coat, i) => expressLook(genes([i, i], [2, 2], [0, 0], [0, 0])).coat === coat));
ok("a plain face is recessive; socks add up, four at most", expressLook(genes([0, 0], [0, 0], [0, 2], [3, 3])).blaze === 2 && expressLook(genes([0, 0], [0, 0], [0, 0], [3, 3])).socks === 4 && expressLook(genes([0, 0], [0, 0], [0, 0], [1, 2])).socks === 3);

/* ---------- Mendel ---------- */
{
  let seed = 7;
  const draw = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const chestnut = genes([0, 0], [0, 0], [0, 0], [0, 0]);
  ok("two plain chestnuts with no socks can only have a plain chestnut with no socks",
    Array.from({ length: 200 }, () => expressLook(inheritLook(chestnut, chestnut, draw))).every((s) => s.coat === "chestnut" && s.blaze === 0 && s.socks === 0));
  // two bays carrying chestnut: about a quarter chestnut
  const carrier = genes([1, 0], [0, 0], [0, 0], [0, 0]);
  const kids = Array.from({ length: 4000 }, () => expressLook(inheritLook(carrier, carrier, draw)).coat);
  const share = kids.filter((coat) => coat === "chestnut").length / kids.length;
  ok("two bays that carry chestnut get about one chestnut foal in four", Math.abs(share - 0.25) < 0.03 && kids.every((coat) => coat === "chestnut" || coat === "bay"), share.toFixed(3));
  const one = inheritLook(genes([3, 2], [1, 0], [3, 1], [2, 0]), genes([0, 1], [2, 3], [0, 2], [1, 3]), draw);
  ok("a foal takes one allele from each parent at every locus", [3, 2].includes(one.coatA[0]) && [0, 1].includes(one.coatA[1]) && [1, 0].includes(one.coatB[0]) && [2, 3].includes(one.coatB[1]) && [2, 0].includes(one.socks[0]) && [1, 3].includes(one.socks[1]));
}

/* ---------- in the game ---------- */
function breederGame(seed, seasons) {
  let state = setup(["p"], seed);
  const act = (action) => { const v = validateAction(state, "p", action); if (v.ok) state = applyAction(state, "p", action); return v.ok; };
  state.stables.find((s) => s.player).guineas += 20000;
  act({ type: "takeStarterOffer" });
  for (let round = 0; round < seasons * 4; round += 1) {
    let view = viewFor(state, "p");
    for (const mare of view.horses.filter((h) => h.sex === "F" && !h.retired && !h.inFoal)) {
      view = viewFor(state, "p");
      let straw = view.straws[0];
      if (!straw) {
        const lot = view.listings.filter((l) => l.kind !== "horse" && !l.mine).sort((a, b) => a.price - b.price)[0];
        if (lot && act({ type: "buyStraw", listingId: lot.id })) straw = viewFor(state, "p").straws[0];
      }
      if (!straw) break;
      act({ type: "selectStraw", strawId: straw.id });
      act({ type: "breed", mareId: mare.id, strawId: straw.id, care: "plain" });
    }
    state = runRound(state, "");
  }
  return state;
}
{
  const state = breederGame("look:game", 6);
  const all = new Map([...state.horses, ...(state.gone ?? [])].map((h) => [h.id, h]));
  const founders = [...all.values()].filter((h) => !h.sire && !h.dam);
  const foals = [...all.values()].filter((h) => h.sire && h.dam && h.bornSeason > 0);
  ok("the game bred foals to look at", foals.length >= 10, `${foals.length} foals`);
  ok("founders store no genes: their look is the one their id stands for", founders.length > 0 && founders.every((h) => h.look === undefined));
  ok("every foal born now stores its look genes", foals.every((h) => isLookGenes(h.look)));
  const traced = foals.filter((h) => all.has(h.sire) && all.has(h.dam));
  ok("each foal's alleles come one from its sire and one from its dam", traced.length >= 5 && traced.every((h) => {
    const s = lookGenesOf(all.get(h.sire)), d = lookGenesOf(all.get(h.dam));
    return LOOK_LOCI.every((locus) => s[locus].includes(h.look[locus][0]) && d[locus].includes(h.look[locus][1]));
  }), `${traced.length} traced`);
  const again = breederGame("look:game", 6);
  ok("the same game gives the same looks", JSON.stringify(again.horses.map((h) => h.look)) === JSON.stringify(state.horses.map((h) => h.look)));

  const view = viewFor(state, "p");
  const inPlay = state.horses.filter((h) => isLookGenes(h.look));
  ok("the view carries what shows of every inherited look", inPlay.length > 0 && inPlay.every((h) => view.looks[h.id] === lookCode(h.look)));
  ok("...and never a gene", !/coatA|coatB/.test(JSON.stringify(view)));
  // a page: told the table, it paints the foal as the engine does, from its id alone
  const foal = inPlay[0];
  setLooks(view.looks);
  const page = appearanceFor({ id: foal.id, lineage: foal.lineage });
  const engine = appearanceFor(foal);
  ok("a page paints an inherited foal as the engine does", page.label === engine.label && page.maneSide === engine.maneSide, page.label);
  const differs = inPlay.filter((h) => appearanceFor(h).label !== appearanceFor({ id: `${h.id}-never-told`, lineage: h.lineage }).label);
  ok("looks are no longer a function of the id", differs.length > 0);
  // family resemblance: a foal's base coat is its sire's or dam's, or one both carry hidden
  const resemble = traced.filter((h) => { const coat = expressLook(h.look).coat; return [h.sire, h.dam].some((id) => expressLook(lookGenesOf(all.get(id))).coat === coat); });
  ok("most foals wear the coat of a parent", resemble.length / traced.length > 0.5, `${resemble.length} of ${traced.length}`);
}

console.log(bad ? `\n${bad} look case(s) failed.` : "\nlook cases passed.");
process.exit(bad ? 1 : 0);
