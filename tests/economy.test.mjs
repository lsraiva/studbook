#!/usr/bin/env node
/**
 * The economy model (tools/economy-sim.mjs) is what docs/ESTUDO-ECONOMIA.md rests on, so the
 * model itself is checked: money is conserved, and it moves the way the league's rules say.
 *
 *   node tests/economy.test.mjs
 */
import { month, haras, lease, WEEKS_PER_MONTH } from "../tools/economy-sim.mjs";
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

console.log(bad ? `\n${bad} economy case(s) failed.` : "\neconomy cases passed.");
process.exit(bad ? 1 : 0);
