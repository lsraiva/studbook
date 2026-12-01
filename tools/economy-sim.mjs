#!/usr/bin/env node
/**
 * A model of the league's economy, run with the game's own constants (server/league.mjs,
 * server/world.mjs). It answers "who pays whom, and how much is left to each" for a month of
 * play under stated assumptions. It is a model, not a forecast: every behavioural number
 * (how many players, how often they race, how good they are) is an input.
 *
 *   node tools/economy-sim.mjs            # the tables of docs/ESTUDO-ECONOMIA.md
 *   node tools/economy-sim.mjs --json     # the same, as data
 *
 * Money is in test $STUD. Where a dollar figure is shown it uses the anchor of
 * docs/MONETIZACAO-PROJETO.md: an entry of 50 $STUD is US$ 0.50, so 1 $STUD = US$ 0.01.
 */
import * as League from "../server/league.mjs";
import * as World from "../server/world.mjs";

export const USD = 0.01;
export const WEEKS_PER_MONTH = 365.25 / 12 / 7;
export const SLOTS_PER_DAY = 96; // a meeting every 15 minutes

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

/** A finishing order by strength (Plackett-Luce): each place is drawn in proportion to strength. */
function finish(strengths, rand) {
  const left = strengths.map((s, i) => [i, s]);
  const order = [];
  while (left.length) {
    let total = 0;
    for (const [, s] of left) total += s;
    let pick = rand() * total, at = 0;
    for (; at < left.length - 1; at += 1) { pick -= left[at][1]; if (pick <= 0) break; }
    order.push(left[at][0]);
    left.splice(at, 1);
  }
  return order;
}

/**
 * One month of the league.
 *   players        accounts racing in the league
 *   horses         registered horses per player
 *   starts         league starts per horse per day
 *   skillSd        spread of riding skill (0 = everybody equal); strength = exp(skill)
 *   house          strength of a house runner against an average player (1 = equal)
 *   divisions      true: a slot opens as many races as its entries need; false: one race per slot (today)
 *   rent           $STUD a week for a stall
 *   playerStalls   share of stalls that belong to players' haras (the rest is the house's)
 *   careerStarts   starts a horse has before it must be replaced (registration is paid again)
 *   monthRule      "top10" (today) | "all" (every stable with points, in proportion)
 *   ratio, cap     the month's prize: min(cap, ratio x burn)
 *   pool           $STUD in the prize pool when the month begins
 */
export function month(input = {}) {
  const p = {
    players: 200, horses: 2, starts: 0.5, skillSd: 0.5, house: 1, divisions: false, rent: 110, playerStalls: 0.8,
    careerStarts: 48, monthRule: "top10", ratio: League.MONTH_BURN_RATIO, cap: League.MONTH_CAP, pool: 0, days: 30, seed: 7,
    ...input,
  };
  const rand = rng(p.seed);
  const skill = Array.from({ length: p.players }, () => Math.exp(normal(rand) * p.skillSd));
  const net = new Float64Array(p.players);      // what the month left each player
  const points = new Float64Array(p.players);
  const t = { fees: 0, prizes: 0, housePrizes: 0, subsidy: 0, burned: 0, treasury: 0, owners: 0, rents: 0, registrations: 0, races: 0, humans: 0, wanted: 0, turnedAway: 0, emitted: 0 };
  let pool = p.pool;

  // stalls and registration first: they are paid whether or not the horse wins
  const horsesAll = p.players * p.horses;
  const rentMonth = Math.round(p.rent * WEEKS_PER_MONTH);
  const share = World.splitAmount(rentMonth, World.SPLIT);
  for (let i = 0; i < p.players; i += 1) net[i] -= rentMonth * p.horses;
  t.rents = rentMonth * horsesAll;
  t.owners += share.owner * horsesAll * p.playerStalls;                 // players' haras
  t.treasury += share.treasury * horsesAll + share.owner * horsesAll * (1 - p.playerStalls); // the house's haras pays the treasury
  t.burned += share.burned * horsesAll;
  pool += share.prizes * horsesAll;
  const replaced = p.careerStarts > 0 ? Math.min(1, (p.starts * p.days) / p.careerStarts) : 0; // horses replaced per horse this month
  for (let i = 0; i < p.players; i += 1) net[i] -= World.REGISTER_FEE * replaced * p.horses;
  t.registrations = World.REGISTER_FEE * replaced * horsesAll;
  t.burned += t.registrations;

  // the racing
  const perDay = horsesAll * p.starts;
  for (let day = 0; day < p.days; day += 1) {
    const entries = Math.floor(perDay) + (rand() < perDay % 1 ? 1 : 0);
    t.wanted += entries;
    // every entry picks a slot; a slot runs one race of at most eight humans, or as many as needed
    const slots = Array.from({ length: SLOTS_PER_DAY }, () => []);
    for (let e = 0; e < entries; e += 1) slots[Math.floor(rand() * SLOTS_PER_DAY)].push(Math.floor(rand() * p.players));
    for (const slot of slots) {
      const races = [];
      if (p.divisions) for (let i = 0; i < slot.length; i += League.FIELD) races.push(slot.slice(i, i + League.FIELD));
      else if (slot.length) { races.push(slot.slice(0, League.FIELD)); t.turnedAway += Math.max(0, slot.length - League.FIELD); }
      for (const humans of races) {
        const k = humans.length;
        const fees = k * League.ENTRY_FEE;
        const purseFromFees = Math.floor(fees * League.FEE_SPLIT.purse);
        const burned = Math.floor(fees * League.FEE_SPLIT.burned);
        const subsidy = Math.min(League.SUBSIDY_CAP, Math.floor(pool * League.SUBSIDY_SHARE));
        const purse = purseFromFees + subsidy;
        pool += purseFromFees;
        t.fees += fees; t.burned += burned; t.treasury += fees - purseFromFees - burned; t.subsidy += subsidy;
        t.races += 1; t.humans += k;
        for (const who of humans) net[who] -= League.ENTRY_FEE;
        const strengths = [...humans.map((who) => skill[who]), ...Array.from({ length: League.FIELD - k }, () => p.house)];
        const order = finish(strengths, rand);
        let paid = 0;
        const prizeOf = League.PURSE_SPLIT.map((s, place) => (place === 0 ? 0 : Math.floor(purse * s)));
        prizeOf[0] = purse - prizeOf.reduce((n, v) => n + v, 0);
        for (let place = 0; place < League.PURSE_SPLIT.length; place += 1) {
          const runner = order[place];
          if (runner < k) { net[humans[runner]] += prizeOf[place]; points[humans[runner]] += League.POINTS[place]; paid += prizeOf[place]; }
          else t.housePrizes += prizeOf[place];
        }
        pool -= paid;
        t.prizes += paid;
      }
    }
  }

  // the month's prize
  const prizePool = Math.max(0, Math.min(p.cap, Math.floor(t.burned * p.ratio)));
  const ranked = [...points.keys()].filter((i) => points[i] > 0).sort((a, b) => points[b] - points[a]);
  const paidTo = p.monthRule === "all" ? ranked : ranked.slice(0, League.MONTH_PLACES);
  const totalPoints = paidTo.reduce((n, i) => n + points[i], 0);
  const monthPrize = new Float64Array(p.players);
  if (totalPoints > 0) for (const i of paidTo) { monthPrize[i] = (prizePool * points[i]) / totalPoints; net[i] += monthPrize[i]; t.emitted += monthPrize[i]; }

  const sorted = [...net].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const spent = t.fees + t.rents + t.registrations;
  return {
    input: p,
    perRace: { races: t.races, humans: t.races ? t.humans / t.races : 0, turnedAway: t.wanted ? t.turnedAway / t.wanted : 0 },
    flows: { ...t, poolEnd: pool, poolGrowth: pool - p.pool, spent, backToPlayers: t.prizes + t.emitted },
    players: {
      mean: net.reduce((n, v) => n + v, 0) / p.players,
      p10: at(0.1), median: at(0.5), p90: at(0.9), best: sorted[sorted.length - 1],
      ahead: sorted.filter((v) => v > 0).length / p.players,
      returnRate: spent ? (t.prizes + t.emitted) / spent : 0,
      monthPrizeTop: Math.max(...monthPrize), monthPrizeWinners: [...monthPrize].filter((v) => v > 0).length,
    },
    supply: { burned: t.burned, emitted: t.emitted, net: t.emitted - t.burned },
  };
}

/** A small haras as a business: what it earns a month and how long it takes to earn its price. */
export function haras({ stalls = 6, priceUsd = 150, rent = 110, occupancy = 1, certsPerStall = 0.25, cert = World.DEFAULT_CERT, caresPerStall = 0.1, care = World.DEFAULT_CARE, stationPerStall = 0 } = {}) {
  const filled = stalls * occupancy;
  const ownerOf = (amount) => World.splitAmount(Math.round(amount), World.SPLIT).owner;
  const rentIncome = ownerOf(rent * WEEKS_PER_MONTH) * filled;
  const services = (ownerOf(cert) * certsPerStall + ownerOf(care) * caresPerStall) * filled;
  const station = stationPerStall * filled; // its share of coverings sold by stallions standing there (proposed)
  const usd = (rentIncome + services + station) * USD;
  return { rentUsd: rentIncome * USD, servicesUsd: services * USD, stationUsd: station * USD, usd, paybackMonths: usd > 0 ? priceUsd / usd : Infinity, yearlyReturn: (usd * 12) / priceUsd };
}

/** The expected result of one entry for a rider of a leased horse. */
export function lease({ humans = 8, subsidy = 0, skill = 1, house = 1, share = 50, feeSplit = false } = {}) {
  const purse = Math.floor(humans * League.ENTRY_FEE * League.FEE_SPLIT.purse) + subsidy;
  // the chance of each of the first four places for one runner of strength `skill` among seven of average strength
  const rand = rng(11);
  const places = [0, 0, 0, 0];
  const strengths = [skill, ...Array.from({ length: humans - 1 }, () => 1), ...Array.from({ length: League.FIELD - humans }, () => house)];
  const runs = 40_000;
  for (let i = 0; i < runs; i += 1) { const at = finish(strengths, rand).indexOf(0); if (at < 4) places[at] += 1; }
  const expectedPrize = places.reduce((n, count, place) => n + (count / runs) * purse * League.PURSE_SPLIT[place], 0);
  const fee = feeSplit ? (League.ENTRY_FEE * share) / 100 : League.ENTRY_FEE;
  return { expectedPrize, rider: (expectedPrize * share) / 100 - fee, owner: (expectedPrize * (100 - share)) / 100 - (League.ENTRY_FEE - fee), winRate: places[0] / runs };
}

const usd = (stud) => `US$ ${(stud * USD).toFixed(2)}`;
const pct = (v) => `${(v * 100).toFixed(0)}%`;

function report() {
  const out = {};
  // 1. how full a race is decides who the fees go back to
  out.population = [10, 50, 200, 1000, 5000].map((players) => {
    const r = month({ players, starts: 0.5, divisions: true, pool: 1000 });
    return { players, races: r.perRace.races, humansPerRace: +r.perRace.humans.toFixed(2), returnRate: pct(r.players.returnRate), medianUsd: usd(r.players.median), ahead: pct(r.players.ahead), poolGrowthUsd: usd(r.flows.poolGrowth), monthPrizeWinners: r.players.monthPrizeWinners, topMonthPrizeUsd: usd(r.players.monthPrizeTop) };
  });
  // 2. the same players, racing harder: today's one race per slot against divisions
  out.capacity = [0.25, 0.5, 1, 2].flatMap((starts) => [false, true].map((divisions) => {
    const r = month({ players: 1000, starts, divisions, pool: 1000 });
    return { starts, divisions, wantedPerDay: 1000 * 2 * starts, turnedAway: pct(r.perRace.turnedAway), humansPerRace: +r.perRace.humans.toFixed(2), treasuryUsd: usd(r.flows.treasury), burnedUsd: usd(r.flows.burned) };
  }));
  // 3. what a month leaves a player, by how good she is
  out.skill = [0, 0.3, 0.6, 1].map((skillSd) => {
    const r = month({ players: 1000, starts: 0.5, divisions: true, skillSd, pool: 1000, monthRule: "all", cap: 1e12 });
    return { skillSd, p10Usd: usd(r.players.p10), medianUsd: usd(r.players.median), p90Usd: usd(r.players.p90), bestUsd: usd(r.players.best), ahead: pct(r.players.ahead), returnRate: pct(r.players.returnRate) };
  });
  // 4. the month's prize: ten stables, or everybody who scored; and the cap at test scale against a cap that does not bind
  out.monthPrize = [["top10", League.MONTH_CAP], ["all", League.MONTH_CAP], ["top10", 1e12], ["all", 1e12]].map(([monthRule, cap]) => {
    const r = month({ players: 1000, starts: 0.5, divisions: true, pool: 1000, monthRule, cap });
    return { monthRule, cap: cap > 1e9 ? "none" : cap, burnedUsd: usd(r.flows.burned), emittedUsd: usd(r.flows.emitted), winners: r.players.monthPrizeWinners, topUsd: usd(r.players.monthPrizeTop), ahead: pct(r.players.ahead), medianUsd: usd(r.players.median), supplyNetUsd: usd(r.supply.net) };
  });
  // 5. a horse's career in starts: what registration costs a month
  out.career = [[2, "today: about two starts"], [24, "24"], [48, "48 (proposed)"], [96, "96"]].map(([careerStarts, label]) => {
    const r = month({ players: 1000, starts: 0.5, divisions: true, pool: 1000, careerStarts, monthRule: "all", cap: 1e12 });
    return { career: label, registrationsUsd: usd(r.flows.registrations), shareOfSpend: pct(r.flows.registrations / r.flows.spent), medianUsd: usd(r.players.median), ahead: pct(r.players.ahead) };
  });
  // 6. a small haras, by occupancy and rent
  out.haras = [0.2, 0.4, 0.6, 0.8, 1].flatMap((occupancy) => [20, 110, 200].map((rent) => {
    const h = haras({ occupancy, rent });
    return { occupancy: pct(occupancy), rentUsdWeek: (rent * USD).toFixed(2), monthUsd: h.usd.toFixed(2), paybackMonths: +h.paybackMonths.toFixed(1), yearly: pct(h.yearlyReturn) };
  }));
  // 7. stalls on sale against horses looking for one
  const supply = { small: 500 * 6, medium: 150 * 12, large: 30 * 24 };
  const allStalls = supply.small + supply.medium + supply.large;
  out.occupancy = [200, 500, 1000, 2000, 3000, 5000].map((players) => {
    const horses = players * 2;
    return { players, horses, allSold: pct(Math.min(1, horses / allStalls)), smallOnly: pct(Math.min(1, horses / supply.small)), harasFor75: Math.floor(horses / (6 * 0.75)) };
  });
  out.stalls = { ...supply, all: allStalls };
  // 8. leasing: one entry, for the rider and for the owner
  out.lease = [1, 1.5, 2, 3].flatMap((skill) => [[50, false], [70, false], [50, true]].map(([share, feeSplit]) => {
    const l = lease({ skill, share, feeSplit });
    return { skill, share, feeSplit, winRate: pct(l.winRate), expectedPrize: +l.expectedPrize.toFixed(1), rider: +l.rider.toFixed(1), owner: +l.owner.toFixed(1) };
  }));
  // 9. where the money of a month goes, at three sizes
  out.flows = [200, 1000, 5000].map((players) => {
    const r = month({ players, starts: 0.5, divisions: true, pool: 1000, monthRule: "all", cap: 1e12 });
    const f = r.flows;
    return { players, spentUsd: usd(f.spent), prizesUsd: usd(f.prizes), monthPrizeUsd: usd(f.emitted), ownersUsd: usd(f.owners), treasuryUsd: usd(f.treasury), burnedUsd: usd(f.burned), poolGrowthUsd: usd(f.poolGrowth), perPlayerSpentUsd: usd(f.spent / players), perPlayerNetUsd: usd(r.players.mean) };
  });
  // 10. the rent is the player's main cost and the investor's whole income: one number, two sides
  out.rentTradeoff = [20, 30, 50, 80, 110, 200].map((rent) => {
    const r = month({ players: 1000, starts: 0.5, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, rent });
    const h = haras({ rent, occupancy: 0.75 });
    return { rentUsdWeek: (rent * USD).toFixed(2), playerNetUsd: usd(r.players.mean), playersAhead: pct(r.players.ahead), harasMonthUsd: h.usd.toFixed(2), harasYearly: pct(h.yearlyReturn), paybackMonths: +h.paybackMonths.toFixed(1), treasuryPerPlayerUsd: usd(r.flows.treasury / 1000) };
  });
  // 11. the three tiers at the same rent and occupancy: what a dollar buys
  out.tiers = [["small", 6, 150], ["medium", 12, 600], ["large", 24, 2500]].map(([tier, stalls, priceUsd]) => {
    const h = haras({ stalls, priceUsd, rent: 50, occupancy: 0.75 });
    return { tier, stalls, priceUsd, usdPerStall: +(priceUsd / stalls).toFixed(1), monthUsd: h.usd.toFixed(2), yearly: pct(h.yearlyReturn), paybackMonths: +h.paybackMonths.toFixed(1), priceForSameYieldAsSmall: Math.round(150 * (stalls / 6)) };
  });
  // 12. how strong the house's runners are decides how much of a purse leaves the players
  out.house = [0.5, 1, 2].flatMap((house) => [50, 1000].map((players) => {
    const r = month({ players, starts: 0.5, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, house });
    return { house, players, humansPerRace: +r.perRace.humans.toFixed(2), prizesBackOfFees: pct(r.flows.prizes / r.flows.fees), poolGrowthUsd: usd(r.flows.poolGrowth), playerNetUsd: usd(r.players.mean) };
  }));
  // 13. the token: what play needs to hold against what circulates
  out.token = [1000, 5000, 20000, 100000].map((players) => {
    const r = month({ players: Math.min(players, 5000), starts: 0.5, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, rent: 50 });
    const scale = players / Math.min(players, 5000);
    const spentUsd = r.flows.spent * USD * scale;
    const floatUsd = spentUsd / 2;                        // two weeks of spending held as a working balance
    const circulating = 150_000_000;                      // sale 100M + community 50M at launch, before any unlock
    const burnedUsd = r.flows.burned * USD * scale;
    return { players, spentMonthUsd: Math.round(spentUsd), floatUsd: Math.round(floatUsd), priceIfOnlyUse: (floatUsd / circulating).toFixed(5), burnedMonthUsd: Math.round(burnedUsd), capMonthStud: 3_750_000, burnedStudAtAnchor: Math.round(burnedUsd / USD), capBinds: burnedUsd / USD > 3_750_000 };
  });
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const out = report();
  if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
  else for (const [name, rows] of Object.entries(out)) { console.log(`\n## ${name}`); console.table(rows); }
}
