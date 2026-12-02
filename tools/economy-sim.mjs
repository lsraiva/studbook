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
  const won = new Float64Array(p.players);      // race prizes, before anything is taken from them
  const feesOf = new Float64Array(p.players);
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
        for (const who of humans) { net[who] -= League.ENTRY_FEE; feesOf[who] += League.ENTRY_FEE; }
        const strengths = [...humans.map((who) => skill[who]), ...Array.from({ length: League.FIELD - k }, () => p.house)];
        const order = finish(strengths, rand);
        let paid = 0;
        const prizeOf = League.PURSE_SPLIT.map((s, place) => (place === 0 ? 0 : Math.floor(purse * s)));
        prizeOf[0] = purse - prizeOf.reduce((n, v) => n + v, 0);
        for (let place = 0; place < League.PURSE_SPLIT.length; place += 1) {
          const runner = order[place];
          if (runner < k) { net[humans[runner]] += prizeOf[place]; won[humans[runner]] += prizeOf[place]; points[humans[runner]] += League.POINTS[place]; paid += prizeOf[place]; }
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
  const paidTo = p.monthRule === "all" ? ranked : ranked.slice(0, 10); // the rule until 0.80, kept here so the study's comparison still runs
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
    detail: { won, feesOf, net },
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

/** The genesis horses of the plan: how many of each rarity, and their price. */
export const GENESIS = Object.freeze([
  { rarity: "comum", count: 1600, priceUsd: 25, quality: 0 },
  { rarity: "raro", count: 640, priceUsd: 60, quality: 1 },
  { rarity: "lendário", count: 160, priceUsd: 150, quality: 2 },
]);
export const GENESIS_ALL = GENESIS.reduce((n, g) => n + g.count, 0);

/**
 * A lineage royalty (proposed, not built): a share of every league entry of a horse that descends
 * from genesis stock goes to founders, out of the treasury's part of the fee.
 *   players, horses, starts   as in month(): they give the entry fees of a month
 *   descended     share of the league's horses that descend from a genesis horse
 *   royalty       share of the entry fee that is the royalty (the treasury takes 10% today)
 *   sold          genesis horses in owners' hands (all rarities in the plan's proportions)
 *   equalShare    part of the royalty shared by every genesis horse sold (equally, or in proportion
 *                 to the price paid when `byPrice` is set: quotas); the rest goes by line: half to the founders of sire lines, half to the founders of dam lines
 *   award         a breeder's award (proposed): this share of every race prize won by a descendant,
 *                 paid by the winner to the founders of its lines only (none of it is shared equally)
 *   prizesOfFees  what comes back in race prizes for each unit of entry fees (0.8 in a full league)
 *   sireSkew, damSkew   how unequal the lines are (0 = every founder the same; 1 = the 2nd most
 *                 used founder has half the descendants of the 1st, the 3rd a third, ...).
 *                 Mares are capped at eight foals, so dam lines are flatter than sire lines.
 * Better stock is assumed likelier to found a popular line: a founder's rank comes from its
 * rarity's quality plus chance. That is an assumption, like every number of behaviour here.
 */
export function genesis(input = {}) {
  const p = { players: 1000, horses: 2, starts: 0.5, days: 30, descended: 0.8, royalty: 0.05, sold: GENESIS_ALL, equalShare: 0.5, byPrice: false, award: 0, prizesOfFees: 0.8, sireSkew: 1, damSkew: 0.5, seed: 5, ...input };
  const rand = rng(p.seed);
  const feesMonth = p.players * p.horses * p.starts * p.days * League.ENTRY_FEE;
  const royaltyPool = feesMonth * p.descended * p.royalty; // $STUD a month
  const awardPool = feesMonth * p.prizesOfFees * p.descended * p.award;
  const pool = royaltyPool + awardPool;
  const founders = [];
  for (const kind of GENESIS) {
    const n = Math.round((p.sold * kind.count) / GENESIS_ALL);
    for (let i = 0; i < n; i += 1) founders.push({ rarity: kind.rarity, priceUsd: kind.priceUsd, male: i % 2 === 0, rank: kind.quality + normal(rand), income: 0 });
  }
  const quota = (f) => (p.byPrice ? f.priceUsd : 1);
  const quotas = founders.reduce((n, f) => n + quota(f), 0);
  for (const f of founders) f.income += quotas ? (royaltyPool * p.equalShare * quota(f)) / quotas : 0;
  for (const [male, skew] of [[true, p.sireSkew], [false, p.damSkew]]) {
    const line = founders.filter((f) => f.male === male).sort((a, b) => b.rank - a.rank);
    const weights = line.map((_, i) => 1 / Math.pow(i + 1, skew));
    const total = weights.reduce((n, w) => n + w, 0);
    line.forEach((f, i) => { f.income += total ? ((royaltyPool * (1 - p.equalShare) + awardPool) / 2) * (weights[i] / total) : 0; });
  }
  const yearUsd = (f) => f.income * 12 * USD;
  const summary = (rows) => {
    if (!rows.length) return null;
    const sorted = rows.map(yearUsd).sort((a, b) => a - b);
    const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    const price = rows[0].priceUsd;
    const mean = sorted.reduce((n, v) => n + v, 0) / sorted.length;
    return { count: rows.length, priceUsd: price, meanUsd: mean, medianUsd: at(0.5), p10Usd: at(0.1), p90Usd: at(0.9), bestUsd: sorted[sorted.length - 1], meanYield: mean / price, medianYield: at(0.5) / price, p10Yield: at(0.1) / price, payingBack5Years: sorted.filter((v) => v * 5 >= price).length / sorted.length, p90Yield: at(0.9) / price, bestYield: sorted[sorted.length - 1] / price };
  };
  const paid = founders.reduce((n, f) => n + f.income, 0);
  const cost = founders.reduce((n, f) => n + f.priceUsd, 0);
  return {
    input: p, royaltyMonthUsd: royaltyPool * USD, awardMonthUsd: awardPool * USD, poolMonthUsd: pool * USD, paidMonthUsd: paid * USD, sold: founders.length,
    treasuryGivesUp: (p.royalty * p.descended) / League.FEE_SPLIT.treasury, // of what it takes from entry fees
    all: { meanUsd: founders.length ? (paid * 12 * USD) / founders.length : 0, meanYield: cost ? (paid * 12 * USD) / cost : 0 },
    byRarity: Object.fromEntries(GENESIS.map((kind) => [kind.rarity, summary(founders.filter((f) => f.rarity === kind.rarity))])),
  };
}

/**
 * A haras with more than rent (proposed, not built): the yard takes a cut of what its tenants'
 * horses win, as a trainer does, and a share of their entry fees out of the treasury's part.
 * Tenants are dealt to haras at random; a haras whose tenants ride well earns more, which is
 * where the difference between one haras and another comes from.
 *   cut         share of each race prize won by a horse stabled there (paid by the winner)
 *   entryShare  share of each entry fee of a horse stabled there (out of the treasury's 10%)
 */
export function harasYards(input = {}) {
  const p = { players: 1000, horses: 2, starts: 0.5, rent: 50, occupancy: 0.75, stalls: 6, priceUsd: 150, cut: 0.1, entryShare: 0.02, skillSd: 0.5, seed: 9, ...input };
  const m = month({ players: p.players, horses: p.horses, starts: p.starts, rent: p.rent, skillSd: p.skillSd, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, seed: p.seed });
  const rand = rng(p.seed + 1);
  // horses are dealt to yards: each yard holds stalls x occupancy horses on average
  const yards = Math.max(1, Math.round((p.players * p.horses) / (p.stalls * p.occupancy)));
  const income = new Float64Array(yards);
  const held = new Float64Array(yards);
  const rentOwner = World.splitAmount(Math.round(p.rent * WEEKS_PER_MONTH), World.SPLIT).owner;
  let cutTotal = 0, entryTotal = 0;
  for (let who = 0; who < p.players; who += 1) {
    for (let h = 0; h < p.horses; h += 1) {
      const yard = Math.floor(rand() * yards);
      held[yard] += 1;
      const cut = (m.detail.won[who] / p.horses) * p.cut, entry = (m.detail.feesOf[who] / p.horses) * p.entryShare;
      income[yard] += rentOwner + cut + entry;
      cutTotal += cut; entryTotal += entry;
    }
  }
  const year = [...income].map((v) => v * 12 * USD).sort((a, b) => a - b);
  const at = (q) => year[Math.min(year.length - 1, Math.floor(q * year.length))];
  const mean = year.reduce((n, v) => n + v, 0) / year.length;
  return {
    input: p, yards,
    yearUsd: { p10: at(0.1), median: at(0.5), mean, p90: at(0.9), best: year[year.length - 1] },
    yield: { p10: at(0.1) / p.priceUsd, median: at(0.5) / p.priceUsd, mean: mean / p.priceUsd, p90: at(0.9) / p.priceUsd, best: year[year.length - 1] / p.priceUsd },
    paybackMonthsMedian: at(0.5) > 0 ? (p.priceUsd / at(0.5)) * 12 : Infinity,
    // who pays: the winners (their prizes, less the cut) and the treasury (its part of the fees)
    playersPayMonthUsd: cutTotal * USD, playersPayEachUsd: (cutTotal * USD) / p.players, treasuryPaysMonthUsd: entryTotal * USD, treasuryMonthUsd: m.flows.treasury * USD,
    playerMeanUsd: (m.players.mean - cutTotal / p.players) * USD,
  };
}

/** The three cases shown to a buyer. Every one is an assumption about players, not a forecast. */
export const CASES = Object.freeze({
  conservador: { players: 300, starts: 0.25, occupancy: 0.4, rent: 30, descended: 0.5 },
  base: { players: 1000, starts: 0.5, occupancy: 0.75, rent: 50, descended: 0.8 },
  otimista: { players: 3000, starts: 1, occupancy: 0.95, rent: 80, descended: 0.95 },
});
/** Genesis horses sold when the sale follows the league: one for every `per` league horses. */
export const genesisFor = (players, horses = 2, per = 2.5) => Math.min(GENESIS_ALL, Math.round((players * horses) / per));

/** How the league grows over three years in each case: league players at the start and at month 36. */
export const PATHS = Object.freeze({
  conservador: { from: 200, to: 1000 },
  base: { from: 500, to: 5000 },
  otimista: { from: 1000, to: 20000 },
});

/**
 * The token over 36 months: what play needs to be HELD in $STUD against how many are in circulation.
 *
 * "Price" here is that ratio and nothing else: the price the use of the game sustains, with no
 * speculation in it. It is not a forecast of a market price; it shows which way each rule pushes.
 *
 *   from, to        league players at month 0 and month 36 (geometric growth between)
 *   perPlayer       a month of one player, in US$: { spent, burned, treasury } (from month())
 *   floatWeeks      weeks of spending a player keeps as a working balance
 *   bondHorse       US$ held in $STUD for each registered horse, returned when it leaves (0 = none)
 *   bondHaras, bondGenesis   US$ held by the owner of each haras / genesis horse to receive its income
 *   ratio           the month's prize as a share of the month's burn: below 1, the supply shrinks
 *   buybackTreasury share of the treasury's recurring take spent buying $STUD to burn
 *   buybackPrimary  share of the company's primary sales (haras and genesis, sold as the league grows) spent the same way
 *   teamMonths      months over which the team's 150M are released after a 12-month lock
 *   reserve         the 150M reserve: "unlock" at month 24, or "burn" (never circulates)
 *   treasuryOut     share of the treasury's 200M that reaches the market over the 36 months
 */
export function token(input = {}) {
  const p = { from: 500, to: 5000, months: 36, horses: 2, perPlayer: { spent: 20, burned: 2.55, treasury: 2.76 }, floatWeeks: 2, bondHorse: 0, bondHaras: 0, bondGenesis: 0, ratio: 1, buybackTreasury: 0, buybackPrimary: 0, teamMonths: 36, reserve: "unlock", treasuryOut: 0, launch: 150_000_000, ...input };
  const growth = Math.pow(p.to / p.from, 1 / p.months);
  const held = (players) => {
    const horses = players * p.horses;
    return players * p.perPlayer.spent * (p.floatWeeks / WEEKS_PER_MONTH) + horses * p.bondHorse + (horses / 4.5) * p.bondHaras + (horses / 2.5) * p.bondGenesis;
  };
  let circulating = p.launch, players = p.from, bought = 0, shrunk = 0, unlocked = 0;
  const rows = [];
  const price = () => held(players) / circulating;
  rows.push({ month: 0, players: Math.round(players), heldUsd: held(players), circulating, price: price() });
  for (let m = 1; m <= p.months; m += 1) {
    const before = players;
    players *= growth;
    const at = price();
    // tokens leaving for good: the part of the burn that is not emitted back, and the buyback
    const netBurnUsd = before * p.perPlayer.burned * (1 - p.ratio);
    const horsesNew = (players - before) * p.horses;
    const primaryUsd = Math.max(0, horsesNew) * ((150 / 4.5) + (GENESIS.reduce((n, g) => n + g.count * g.priceUsd, 0) / GENESIS_ALL) / 2.5) * 0.8; // haras and genesis sold as the league grows; 80% is the company's
    const buybackUsd = before * p.perPlayer.treasury * p.buybackTreasury + primaryUsd * p.buybackPrimary;
    const out = Math.min(circulating * 0.5, (netBurnUsd + buybackUsd) / at);
    shrunk += netBurnUsd / at; bought += buybackUsd / at;
    // tokens arriving: the team after its lock, the reserve, and whatever of the treasury is sold
    let incoming = 0;
    if (m > 12 && m <= 12 + p.teamMonths) incoming += 150_000_000 / p.teamMonths;
    if (m === 24 && p.reserve === "unlock") incoming += 150_000_000;
    incoming += (200_000_000 * p.treasuryOut) / p.months;
    unlocked += incoming;
    circulating = Math.max(1, circulating - out + incoming);
    if (m % 12 === 0) rows.push({ month: m, players: Math.round(players), heldUsd: held(players), circulating, price: price() });
  }
  const first = rows[0], last = rows[rows.length - 1];
  return { input: p, rows, multiple: last.price / first.price, playersMultiple: p.to / p.from, supplyMultiple: last.circulating / first.circulating, heldPerPlayerUsd: held(1), unlocked, bought, shrunk, launchPrice: first.price, launchValuationUsd: first.price * 1_000_000_000 };
}

/** The rules tried on the token, each one added to the ones before it. */
export const TOKEN_RULES = Object.freeze([
  ["como está hoje", {}],
  ["+ caução de dono de haras (US$ 50) e de gênese (US$ 10)", { bondHaras: 50, bondGenesis: 10 }],
  ["+ caução por cavalo registrado (US$ 5)", { bondHorse: 5 }],
  ["+ recompra: 50% da tesouraria e 20% da venda primária", { buybackTreasury: 0.5, buybackPrimary: 0.2 }],
  ["+ reserva queimada e equipe em 48 meses", { reserve: "burn", teamMonths: 48 }],
  ["+ prêmio do mês em 0,7 da queima", { ratio: 0.7 }],
]);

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
  // 14. the haras a buyer is shown: three cases, with the rule that the sale follows occupancy and without it
  const allStallsSold = 5520;
  out.harasCases = Object.entries(CASES).flatMap(([name, c]) => {
    const horses = c.players * 2;
    const unruled = Math.min(1, horses / allStallsSold);
    return [["venda acompanha a ocupação", c.occupancy], ["todos os 680 vendidos", unruled]].map(([sale, occupancy]) => {
      const h = haras({ rent: c.rent, occupancy });
      return { caso: name, venda: sale, jogadores: c.players, aluguelUsdSemana: (c.rent * USD).toFixed(2), ocupacao: pct(occupancy), rendaMesUsd: h.usd.toFixed(2), retornoAno: pct(h.yearlyReturn), mesesParaSePagar: Number.isFinite(h.paybackMonths) ? +h.paybackMonths.toFixed(0) : "nunca" };
    });
  });
  // 15. the genesis horse with a lineage royalty of 5% of entry fees, half shared equally, half by line
  out.genesisCases = Object.entries(CASES).flatMap(([name, c]) => [["venda acompanha a Liga", genesisFor(c.players)], ["todos os 2.400 vendidos", GENESIS_ALL]].map(([sale, sold]) => {
    const g = genesis({ players: c.players, starts: c.starts, descended: c.descended, sold });
    return { caso: name, venda: sale, vendidos: g.sold, fundoMesUsd: g.poolMonthUsd.toFixed(0), mediaAnoUsd: g.all.meanUsd.toFixed(2), retornoMedio: pct(g.all.meanYield), comumMediana: pct(g.byRarity["comum"].medianYield), raroMediana: pct(g.byRarity["raro"].medianYield), lendarioMediana: pct(g.byRarity["lendário"].medianYield) };
  }));
  // 16. the same royalty, base case, by rarity: what the typical buyer gets, not the average
  const baseGenesis = genesis({ ...CASES.base, sold: genesisFor(CASES.base.players) });
  out.genesisByRarity = Object.entries(baseGenesis.byRarity).map(([rarity, r]) => ({ raridade: rarity, vendidos: r.count, precoUsd: r.priceUsd, p10AnoUsd: r.p10Usd.toFixed(2), medianaAnoUsd: r.medianUsd.toFixed(2), mediaAnoUsd: r.meanUsd.toFixed(2), p90AnoUsd: r.p90Usd.toFixed(2), melhorAnoUsd: r.bestUsd.toFixed(2), retornoMediana: pct(r.medianYield), retornoMedia: pct(r.meanYield), sePagamEm5Anos: pct(r.payingBack5Years) }));
  // 17. how the royalty is shared decides whether the typical buyer sees any of it
  out.genesisSharing = [0, 0.5, 1].map((equalShare) => {
    const g = genesis({ ...CASES.base, sold: genesisFor(CASES.base.players), equalShare });
    return { parteIgual: pct(equalShare), comumMediana: pct(g.byRarity["comum"].medianYield), comumMelhorUsd: g.byRarity["comum"].bestUsd.toFixed(2), lendarioMediana: pct(g.byRarity["lendário"].medianYield), lendarioMelhorUsd: g.byRarity["lendário"].bestUsd.toFixed(2), comumSePaga5Anos: pct(g.byRarity["comum"].payingBack5Years), lendarioSePaga5Anos: pct(g.byRarity["lendário"].payingBack5Years) };
  });
  // 17b. the shared part by quotas: a horse's share follows the price paid for it
  out.genesisQuotas = [false, true].flatMap((byPrice) => {
    const g = genesis({ ...CASES.base, sold: genesisFor(CASES.base.players), byPrice });
    return Object.entries(g.byRarity).map(([rarity, r]) => ({ parteIgual: byPrice ? "por cotas (proporcional ao preço)" : "igual por cavalo", raridade: rarity, precoUsd: r.priceUsd, medianaAnoUsd: r.medianUsd.toFixed(2), retornoMediana: pct(r.medianYield), retornoMedia: pct(r.meanYield), p10: pct(r.p10Yield), sePagamEm5Anos: pct(r.payingBack5Years) }));
  });
  out.genesisQuotaCases = Object.entries(CASES).map(([name, c]) => {
    const g = genesis({ players: c.players, starts: c.starts, descended: c.descended, sold: genesisFor(c.players), byPrice: true });
    return { caso: name, jogadores: c.players, vendidos: g.sold, fundoMesUsd: g.poolMonthUsd.toFixed(0), comumMediana: pct(g.byRarity["comum"].medianYield), raroMediana: pct(g.byRarity["raro"].medianYield), lendarioMediana: pct(g.byRarity["lendário"].medianYield), comumAnoUsd: g.byRarity["comum"].medianUsd.toFixed(2), raroAnoUsd: g.byRarity["raro"].medianUsd.toFixed(2), lendarioAnoUsd: g.byRarity["lendário"].medianUsd.toFixed(2) };
  });
  // 18. what the royalty costs the company, and the size of the royalty against the price of rarity
  out.genesisCost = [0.03, 0.05, 0.08].map((royalty) => {
    const g = genesis({ ...CASES.base, sold: genesisFor(CASES.base.players), royalty });
    const m = month({ players: CASES.base.players, starts: CASES.base.starts, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, rent: CASES.base.rent });
    const treasury = m.flows.treasury * USD;
    return { royalty: pct(royalty), fundoMesUsd: g.poolMonthUsd.toFixed(0), retornoMedio: pct(g.all.meanYield), comumMediana: pct(g.byRarity["comum"].medianYield), tesourariaMesUsd: treasury.toFixed(0), tesourariaDepoisUsd: (treasury - g.poolMonthUsd).toFixed(0), abreMao: pct(g.poolMonthUsd / treasury) };
  });
  // 19. a haras with a trainer's cut of its tenants' prizes and a share of their entry fees
  out.harasUpside = Object.entries(CASES).flatMap(([name, c]) => [["só aluguel (hoje)", 0, 0], ["aluguel + 10% dos prêmios + 2% das inscrições", 0.1, 0.02], ["aluguel + 15% dos prêmios + 3% das inscrições", 0.15, 0.03]].map(([design, cut, entryShare]) => {
    const y = harasYards({ players: c.players, starts: c.starts, rent: c.rent, occupancy: c.occupancy, cut, entryShare });
    return { caso: name, desenho: design, tipico: pct(y.yield.median), umEmDez: pct(y.yield.p90), melhor: pct(y.yield.best), piorDecimo: pct(y.yield.p10), mesesParaSePagar: Number.isFinite(y.paybackMonthsMedian) ? +y.paybackMonthsMedian.toFixed(0) : "nunca", jogadorPagaMesUsd: y.playersPayEachUsd.toFixed(2), jogadorMedioMesUsd: y.playerMeanUsd.toFixed(2), tesourariaAbreMao: pct(y.treasuryPaysMonthUsd / y.treasuryMonthUsd) };
  }));
  // 20. a genesis horse with the royalty and a breeder's award on descendants' prizes
  out.genesisUpside = Object.entries(CASES).flatMap(([name, c]) => [["royalty 5%", 0.05, 0], ["royalty 5% + 5% dos prêmios dos descendentes", 0.05, 0.05], ["royalty 8% + 10% dos prêmios dos descendentes", 0.08, 0.1]].map(([design, royalty, award]) => {
    const g = genesis({ players: c.players, starts: c.starts, descended: c.descended, sold: genesisFor(c.players), byPrice: true, royalty, award });
    const r = g.byRarity;
    return { caso: name, desenho: design, fundoMesUsd: g.poolMonthUsd.toFixed(0), comumTipico: pct(r["comum"].medianYield), comumUmEmDez: pct(r["comum"].p90Yield), comumMelhor: pct(r["comum"].bestYield), lendarioTipico: pct(r["lendário"].medianYield), lendarioUmEmDez: pct(r["lendário"].p90Yield), lendarioMelhorUsd: r["lendário"].bestUsd.toFixed(0), jogadorPagaMesUsd: (g.awardMonthUsd / c.players).toFixed(2) };
  }));
  // 21. the token over three years: each rule added to the ones before, on three paths of growth
  const basePlayer = month({ players: 1000, starts: 0.5, divisions: true, pool: 1000, monthRule: "all", cap: 1e12, rent: 50 });
  const perPlayer = { spent: (basePlayer.flows.spent * USD) / 1000, burned: (basePlayer.flows.burned * USD) / 1000, treasury: (basePlayer.flows.treasury * USD) / 1000 };
  out.tokenPerPlayer = [{ gastoMesUsd: perPlayer.spent.toFixed(2), queimaMesUsd: perPlayer.burned.toFixed(2), tesourariaMesUsd: perPlayer.treasury.toFixed(2) }];
  out.tokenRules = Object.entries(PATHS).flatMap(([name, path]) => {
    let rules = {};
    return TOKEN_RULES.map(([label, add]) => {
      rules = { ...rules, ...add };
      const t = token({ ...path, perPlayer, ...rules });
      return { trajetoria: name, jogadores: `${path.from} → ${path.to}`, regra: label, paradoPorJogadorUsd: t.heldPerPlayerUsd.toFixed(0), circulacao36: `${Math.round(t.rows[t.rows.length - 1].circulating / 1e6)}M`, preco0: t.rows[0].price.toFixed(5), preco12: t.rows[1].price.toFixed(5), preco24: t.rows[2].price.toFixed(5), preco36: t.rows[3].price.toFixed(5), vezes: `${t.multiple.toFixed(2)}x` };
    });
  });
  // 22. the same rules with no growth at all: what the unlocks do on their own
  out.tokenFlat = [1000, 5000].flatMap((players) => {
    let rules = {};
    return TOKEN_RULES.filter((_, i) => i === 0 || i === 3 || i === 5).map(([label], index) => {
      rules = Object.assign({}, ...TOKEN_RULES.slice(0, [0, 3, 5][index] + 1).map(([, add]) => add));
      const t = token({ from: players, to: players, perPlayer, ...rules });
      return { jogadores: players, regra: label.replace(/^\+ /, "até: "), preco0: t.rows[0].price.toFixed(5), preco36: t.rows[3].price.toFixed(5), vezes: `${t.multiple.toFixed(2)}x`, circulacao36: `${Math.round(t.rows[3].circulating / 1e6)}M` };
    });
  });
  // 23. the launch price: what use sustains at launch against the US$ 0.01 the fees were sized with
  out.tokenLaunch = Object.entries(PATHS).map(([name, path]) => {
    const all = Object.assign({}, ...TOKEN_RULES.map(([, add]) => add));
    const today = token({ ...path, perPlayer }), ruled = token({ ...path, perPlayer, ...all });
    return { trajetoria: name, jogadoresNoLancamento: path.from, precoDeUsoHoje: today.launchPrice.toFixed(5), precoDeUsoComRegras: ruled.launchPrice.toFixed(5), avaliacaoTotalComRegrasUsd: Math.round(ruled.launchValuationUsd), referenciaDasTaxas: "0.01000", vezesAcimaDoUso: `${(0.01 / ruled.launchPrice).toFixed(0)}x` };
  });
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const out = report();
  if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
  else for (const [name, rows] of Object.entries(out)) { console.log(`\n## ${name}`); console.table(rows); }
}
