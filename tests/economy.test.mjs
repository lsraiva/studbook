#!/usr/bin/env node
/**
 * The economy model (tools/economy-sim.mjs) is what docs/ESTUDO-ECONOMIA.md rests on, so the
 * model itself is checked: money is conserved, and it moves the way the league's rules say.
 *
 *   node tests/economy.test.mjs
 */
import { month, haras, lease, genesis, genesisFor, harasYards, token, TOKEN_RULES, PATHS, GENESIS_ALL, CASES, WEEKS_PER_MONTH } from "../tools/economy-sim.mjs";
import * as League from "../server/league.mjs";
import * as World from "../server/world.mjs";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;

for (const input of [{ players: 30 }, { players: 400, divisions: true }, { players: 400, starts: 2 }, { players: 300, monthRule: "all", cap: 1e12, playerStalls: 1 }]) {
  const r = month({ pool: 500, ...input });
  const f = r.flows;
  ok(`what players spend is all accounted for (${JSON.stringify(input)})`, near(f.spent, f.prizes + f.owners + f.treasury + f.burned + f.poolGrowth, 2), `${f.spent} vs ${f.prizes + f.owners + f.treasury + f.burned + f.poolGrowth}`);
  ok("...and the players' results add up to what came back less what was spent", near(r.players.mean * r.input.players, f.prizes + f.emitted - f.spent, 2));
  ok("...the month's prize is never more than the cap or the burn", f.emitted <= Math.min(r.input.cap, f.burned * r.input.ratio) + 1e-6);
}
{
  const a = month({ players: 200, seed: 3 }), b = month({ players: 200, seed: 3 }), c = month({ players: 200, seed: 4 });
  ok("the same seed gives the same month, another seed another", JSON.stringify(a.flows) === JSON.stringify(b.flows) && JSON.stringify(a.flows) !== JSON.stringify(c.flows));
  const one = month({ players: 1000, starts: 2, divisions: false }), many = month({ players: 1000, starts: 2, divisions: true });
  ok("one race per slot turns entries away; divisions do not", one.perRace.turnedAway > 0.5 && many.perRace.turnedAway === 0 && one.perRace.humans <= League.FIELD && many.perRace.humans <= League.FIELD);
  ok("with riders of equal skill and no house horses, fees come back less the rake", near(month({ players: 4000, starts: 2, divisions: true, skillSd: 0, rent: 0, careerStarts: 0, pool: 0, cap: 0 }).flows.prizes / month({ players: 4000, starts: 2, divisions: true, skillSd: 0, rent: 0, careerStarts: 0, pool: 0, cap: 0 }).flows.fees, League.FEE_SPLIT.purse, 0.03));
  ok("skill decides who is ahead, not how much comes back", near(month({ players: 500, skillSd: 0, divisions: true, pool: 500 }).players.returnRate, month({ players: 500, skillSd: 1, divisions: true, pool: 500 }).players.returnRate, 0.03) && month({ players: 500, skillSd: 1, divisions: true, monthRule: "all", cap: 1e12, pool: 500 }).players.ahead > month({ players: 500, skillSd: 0, divisions: true, monthRule: "all", cap: 1e12, pool: 500 }).players.ahead);
}
{
  const full = haras({ occupancy: 1, rent: 110, certsPerStall: 0, caresPerStall: 0 });
  ok("a full small haras earns its owner 70% of six rents", near(full.usd, World.splitAmount(Math.round(110 * WEEKS_PER_MONTH), World.SPLIT).owner * 6 * 0.01, 0.01), String(full.usd));
  ok("an empty haras earns nothing and never pays for itself", haras({ occupancy: 0 }).usd === 0 && haras({ occupancy: 0 }).paybackMonths === Infinity);
  ok("half the occupancy is half the income", near(haras({ occupancy: 0.5 }).usd * 2, haras({ occupancy: 1 }).usd, 0.01));
}
{
  const even = lease({ skill: 1, share: 50 });
  ok("a rider of average skill wins one race in eight", near(even.winRate, 1 / 8, 0.01));
  ok("...and loses on a leased horse when she pays the whole fee for half the prize", even.rider < -25 && even.owner > 15);
  ok("splitting the fee as the prize is split leaves both sides the same", near(lease({ skill: 1, share: 50, feeSplit: true }).rider, lease({ skill: 1, share: 50, feeSplit: true }).owner, 0.01));
}

{
  // the lineage royalty (proposed)
  for (const input of [{}, { equalShare: 0 }, { equalShare: 1 }, { byPrice: true }, { sold: 240, players: 300 }]) {
    const g = genesis(input);
    ok(`every dollar of the royalty reaches a founder (${JSON.stringify(input)})`, near(g.paidMonthUsd, g.poolMonthUsd, 0.01), `${g.paidMonthUsd} vs ${g.poolMonthUsd}`);
  }
  const base = genesis({ players: 1000, starts: 0.5, descended: 0.8 });
  ok("the royalty is 5% of the entry fees of horses that descend from genesis stock", near(base.poolMonthUsd, 1000 * 2 * 0.5 * 30 * League.ENTRY_FEE * 0.8 * 0.05 * 0.01, 0.01) && near(base.treasuryGivesUp, 0.4, 0.001));
  ok("no league, or no descendants: no royalty", genesis({ players: 0 }).poolMonthUsd === 0 && genesis({ descended: 0 }).poolMonthUsd === 0);
  const small = genesis({ players: 500, sold: genesisFor(500) }), big = genesis({ players: 2000, sold: genesisFor(2000) });
  ok("when the sale follows the league, the average return does not depend on its size", near(small.all.meanYield, big.all.meanYield, 0.01), `${small.all.meanYield} vs ${big.all.meanYield}`);
  ok("selling every genesis horse to a small league dilutes it", genesis({ players: 500, sold: GENESIS_ALL }).all.meanYield < small.all.meanYield / 2);
  const flat = genesis({ equalShare: 1 }), lines = genesis({ equalShare: 0 });
  ok("shared equally, every horse gets the same; by line alone, a few get most of it", near(flat.byRarity["comum"].bestUsd, flat.byRarity["comum"].p10Usd, 0.001) && lines.byRarity["comum"].bestUsd > 5 * lines.byRarity["comum"].medianUsd);
  const quotas = genesis({ byPrice: true, equalShare: 1 });
  ok("by quotas, the shared part returns the same on every price", near(quotas.byRarity["comum"].meanYield, quotas.byRarity["lendário"].meanYield, 0.001));
  const plain = harasYards({ cut: 0, entryShare: 0 }), cutYards = harasYards({ cut: 0.1, entryShare: 0.02 });
  ok("a commission raises what a haras earns, and the players and the treasury are who pay it", cutYards.yield.median > plain.yield.median && cutYards.playersPayMonthUsd > 0 && cutYards.treasuryPaysMonthUsd > 0 && plain.playersPayMonthUsd === 0 && cutYards.playerMeanUsd < plain.playerMeanUsd);
  ok("...and it makes one haras differ from another more than rent alone does", cutYards.yield.best - cutYards.yield.p10 > plain.yield.best - plain.yield.p10);
  const award = genesis({ byPrice: true, award: 0.05 }), noAward = genesis({ byPrice: true });
  ok("a breeder's award adds to the royalty and goes by line only", near(award.poolMonthUsd, noAward.poolMonthUsd + award.awardMonthUsd, 0.01) && award.awardMonthUsd > 0 && award.byRarity["comum"].bestUsd - noAward.byRarity["comum"].bestUsd > award.byRarity["comum"].p10Usd - noAward.byRarity["comum"].p10Usd && near(award.paidMonthUsd, award.poolMonthUsd, 0.01));
  ok("the three cases are ordered", CASES.conservador.players < CASES.base.players && CASES.base.players < CASES.otimista.players && haras({ rent: CASES.conservador.rent, occupancy: CASES.conservador.occupancy }).usd < haras({ rent: CASES.base.rent, occupancy: CASES.base.occupancy }).usd);
}

{
  // the token over three years
  const flat = token({ from: 1000, to: 1000 });
  ok("with no growth and no rule, the unlocks alone bring the price of use down", flat.multiple < 0.5 && near(flat.supplyMultiple, 400 / 150, 0.01));
  const t = token({ from: 500, to: 5000, buybackTreasury: 0.5, buybackPrimary: 0.2, ratio: 0.7 });
  const last = t.rows[t.rows.length - 1];
  ok("tokens are neither made nor lost outside the rules", near(last.circulating, 150_000_000 + t.unlocked - t.bought - t.shrunk, 1), `${last.circulating} vs ${150_000_000 + t.unlocked - t.bought - t.shrunk}`);
  ok("with no rule, the price of use follows players over supply", near(token({ from: 500, to: 5000 }).multiple, 10 / (400 / 150), 0.01));
  let rules = {}, before = 0, level = 0;
  const steps = TOKEN_RULES.map(([label, add]) => { rules = { ...rules, ...add }; return [label, token({ ...PATHS.base, ...rules })]; });
  ok("every rule added leaves the price at month 36 at least as high", steps.every(([, r]) => { const price = r.rows[r.rows.length - 1].price; const fine = price >= before - 1e-12; before = price; return fine; }));
  ok("a bond raises the level, not the growth: the multiple is the same", near(steps[0][1].multiple, steps[2][1].multiple, 0.01) && steps[2][1].launchPrice > 4 * steps[0][1].launchPrice);
  ok("buying back and burning the reserve are what change the multiple", steps[3][1].multiple > 1.5 * steps[2][1].multiple && steps[4][1].multiple > 1.5 * steps[3][1].multiple);
  ok("the price of use at launch is far below the US$ 0.01 the fees were sized with", steps[5][1].launchPrice < 0.001 && (level = steps[5][1].launchValuationUsd) < 1_000_000, String(level));
  ok("a team released over more months puts fewer tokens out by month 36", token({ teamMonths: 48 }).unlocked < token({ teamMonths: 36 }).unlocked && near(token({ reserve: "burn" }).unlocked, token({}).unlocked - 150_000_000, 1));
}

console.log(bad ? `\n${bad} economy case(s) failed.` : "\neconomy cases passed.");
process.exit(bad ? 1 : 0);
