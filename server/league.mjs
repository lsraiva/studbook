/**
 * The official league (stage 2 of docs/MONETIZATION-PLAN.md): meetings every player shares.
 *
 * A meeting is one race, at a set time, for one class of horse over one of the seven courses.
 * Every time slot has a meeting for each class, so a horse of any class has a race at every slot;
 * and a meeting with more entries than a field holds is divided into as many races as it needs.
 * A player enters a registered horse that has a paid stall, for an entry fee in the test token.
 * The fees are held until the race is run, then:
 *
 *   80% make the purse · 10% are burned · 10% go to the treasury
 *
 * and the prize pool adds a subsidy to the purse (a small share of what it holds, capped), which
 * is how the 5% of every rent and the 20% of every haras sold come back to the players. The purse
 * pays the first four home 50 / 25 / 15 / 10. The field is filled up with the house's horses; what
 * a house horse wins goes back to the prize pool. Placings also score points for the month's
 * league table.
 *
 * Wins and months leave trophies (see TROPHIES below): marks only, they move no token.
 *
 * When a month ends, every stable on its table shares the month's prize: see MONTH_CAP below.
 *
 * A horse on lease (server/lease.mjs) is entered and ridden by its rider; its prize is split
 * between rider and owner at the share fixed at the entry, and the points are the rider's.
 *
 * So what a player wins in a meeting was paid in by players (their fees, their rents, their
 * haras), not printed. That is the whole design.
 *
 * Pure, like world.mjs: no clock, no disk, no randomness. The race itself is run by the server
 * with the game's own engine; this module is told the finishing order.
 */
import { move, refuse, SYSTEM_ACCOUNTS } from "./world.mjs";

export const ENTRY_FEE = 50;
export const FEE_SPLIT = Object.freeze({ purse: 0.8, burned: 0.1, treasury: 0.1 });
export const PURSE_SPLIT = Object.freeze([0.5, 0.25, 0.15, 0.1]);
export const SUBSIDY_SHARE = 0.05;  // of what the prize pool holds
export const SUBSIDY_CAP = 200;
export const POINTS = Object.freeze([10, 6, 4, 2]);
export const FIELD = 8;             // runners in a meeting, the house filling what players leave
export const MAX_ENTRIES = 64;       // entries one class takes in one slot: eight divisions
export const CLASSES = Object.freeze(["C", "B", "A"]);
export const GOINGS = Object.freeze(["sprint", "mile", "classic", "flying", "yielding", "staying", "heavy"]);
export const KEEP_RUN = 24;         // settled meetings kept for the record
/**
 * The month's prize: the one place tokens are emitted for play. When a month ends, every stable
 * that scored in it shares a pool that is the SMALLER of a fixed cap and what was
 * burned in that month. So the emission follows the use of the game: a quiet month emits little,
 * no month emits more than the cap, and a month in which nothing was burned emits nothing.
 */
export const MONTH_CAP = 500_000;   // test scale: not reached by fewer than some 1,500 players; the real schedule is in docs/MONETIZACAO-PROJETO.md
export const MONTH_BURN_RATIO = 1;   // the prize gives back what the month burned and no more (owner's decision, 2026-11-30; it was 1.5 in 0.73)
export const MONTH_PLACES = Infinity; // every stable that scored shares the pool, in proportion to its points (it was the first ten until 0.80)
export const MONTH_PODIUM = 3;      // the first three keep the month's trophy
export const KEEP_MONTHS = 12;
/**
 * A horse's career in the League is counted in starts, not in the time of its owner's room: one
 * year for every STARTS_PER_YEAR starts. It runs while that League age is within the limit its
 * sex has in the game, and then its career is over.
 *   age      the horse's age in its room (it does not move while the horse is away)
 *   limit    the last age at which its sex races (10 for a stallion, 12 for a mare)
 *   starts   League starts so far
 *   applied  League years already written to its room age (when it came home before)
 */
export const STARTS_PER_YEAR = 6;
export const yearsRun = (starts) => Math.floor((Number(starts) || 0) / STARTS_PER_YEAR);
export const leagueAge = ({ age, starts = 0, applied = 0 }) => age + yearsRun(starts) - applied;
export const startsLeft = ({ age, limit, starts = 0, applied = 0 }) => Math.max(0, STARTS_PER_YEAR * (limit - age + applied + 1) - (Number(starts) || 0));

/**
 * Trophies: marks of what was done in the league, kept for good. They move no token and change
 * no horse. A race trophy belongs to the horse and to whoever rode it (and names its owner, when
 * it ran on lease); a month's trophy belongs to the stable.
 */
export const TROPHIES = Object.freeze(["firstWin", "fiveWins", "homebred", "monthChampion", "monthSecond", "monthThird"]);
export const KEEP_TROPHIES = 2000;
const award = (world, trophy) => { const list = (world.league.trophies ??= []); list.push(trophy); if (list.length > KEEP_TROPHIES) list.splice(0, list.length - KEEP_TROPHIES); };
const HOUR = 3_600_000;

/** A horse's class, from the value the game already gives it: C below 5, B up to 6.5, A above. */
export function classOf(value) {
  const v = Number(value) || 0;
  return v >= 6.5 ? "A" : v >= 5 ? "B" : "C";
}
export const classRange = (name) => ({ C: [0, 5], B: [5, 6.5], A: [6.5, 99] }[name]);

/**
 * The meeting of a time slot for one class: its course, when entries close and when it is off.
 * The three classes of a slot run over different courses, and the courses take turns from slot to slot.
 */
export function meetingOf(slot, cls, { every, closeBefore }) {
  const index = Math.max(0, CLASSES.indexOf(cls));
  return { id: `L${slot}-${cls}`, slot, class: cls, going: GOINGS[(slot + index * 2) % GOINGS.length], startsAt: slot * every, closesAt: slot * every - closeBefore };
}
const league = (world) => world.league ?? { meetings: [], points: {}, record: {} };
const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);

/**
 * The League's day book, for the operator (0.83): what each day asked of the League and what it
 * gave. A day is the UTC day a meeting was due to start. Kept for KEEP_DAYS days.
 *   run      meetings run            off     meetings called off with horses entered
 *   empty    meetings nobody entered  starts  entries that ran
 *   lost     entries that did not run (their meeting called off, or the horse scratched)
 *   fees     entry fees of the meetings run        prizes  paid to players
 *   players  { userId: { s: starts, f: fees paid, p: prizes received } }
 */
export const KEEP_DAYS = 60;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
function dayBook(world, ms) {
  world.league = league(world);
  const days = (world.league.days ??= {});
  const key = dayOf(ms);
  const day = (days[key] ??= { run: 0, off: 0, empty: 0, starts: 0, lost: 0, fees: 0, prizes: 0, players: {} });
  for (const old of Object.keys(days).sort().slice(0, -KEEP_DAYS)) delete days[old];
  return day;
}
const playerOf = (day, userId) => (day.players[userId] ??= { s: 0, f: 0, p: 0 });

/** Keep the next `ahead` meetings on the card. Returns the same world if nothing is missing. */
export function ensureMeetings(world, now, { every = HOUR / 4, closeBefore = 60_000, ahead = 4 } = {}) {
  const have = new Set(league(world).meetings.map((m) => m.id));
  const first = Math.floor(now / every) + 1;
  const missing = [];
  for (let slot = first; slot < first + ahead; slot += 1) {
    for (const cls of CLASSES) {
      const meeting = meetingOf(slot, cls, { every, closeBefore });
      if (!have.has(meeting.id) && meeting.closesAt > now) missing.push({ ...meeting, state: "open", entries: [] });
    }
  }
  // a meeting nobody entered and that was called off is of no interest to anybody: it is not kept
  const idle = league(world).meetings.some((m) => m.state === "void" && !m.entries.length);
  if (!missing.length && !idle && world.league) return world;
  const next = structuredClone(world);
  next.league = league(next);
  next.league.meetings = [...next.league.meetings.filter((m) => !(m.state === "void" && !m.entries.length)), ...missing].sort((a, b) => a.startsAt - b.startsAt || CLASSES.indexOf(a.class) - CLASSES.indexOf(b.class) || (a.id < b.id ? -1 : 1));
  // the record keeps the last KEEP_RUN meetings that were run or called off
  const done = next.league.meetings.filter((m) => m.state === "run" || m.state === "void");
  const drop = new Set(done.slice(0, Math.max(0, done.length - KEEP_RUN)).map((m) => m.id));
  next.league.meetings = next.league.meetings.filter((m) => !drop.has(m.id));
  return next;
}

const meetingOfId = (world, id) => league(world).meetings.find((m) => m.id === id) ?? refuse("no such meeting", "meeting");

/** Who paid an entry, and how much each: the entrant alone, or rider and owner of a leased horse. */
const partsOf = (entry) => entry.parts ?? [{ userId: entry.userId, amount: entry.paid }];
/** An entry's fee goes back to whoever paid it. */
const refund = (world, entry) => { for (const part of partsOf(entry)) move(world, "stakes", part.userId, part.amount, "entry"); };

/**
 * Enter a registered horse in a meeting: the fee is held until the race is run.
 * A leased horse's fee is shared as its prize will be: the rider pays her share of it, the owner the rest.
 */
export function enter(world, { userId, horseId, value, meetingId, now, left = null, away = true }) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state !== "open" || now >= meeting.closesAt) refuse("entries for that meeting are closed", "closed");
  const stall = world.stalls.find((s) => s.horseId === horseId);
  if (!stall) refuse("that horse is not registered", "registered");
  // a horse on lease is entered by its rider, not by its owner (server/lease.mjs)
  const lease = (world.leases ?? {})[horseId];
  const leased = lease && lease.state === "taken" && lease.until > now ? lease : null;
  if (leased && stall.userId === userId) refuse("that horse is leased out: its rider enters it", "leased");
  if (leased ? leased.rider !== userId : stall.userId !== userId) refuse("that horse is not registered", "registered");
  if (stall.until <= meeting.startsAt) refuse("the horse's stall is not paid up to the day of the race", "stall");
  if (!away) refuse("that horse is at home: send it to the League to enter it", "home");
  if (left !== null && left <= 0) refuse("that horse has run its career in the League", "career");
  if (classOf(value) !== meeting.class) refuse(`that meeting is for class ${meeting.class} horses`, "class");
  // a player rides one race at a time, so a stable has one horse in a slot, whatever its class
  const sameSlot = (m) => (m.slot ?? m.id) === (meeting.slot ?? meeting.id) && (m.state === "open" || m.state === "posted");
  if (league(world).meetings.some((m) => sameSlot(m) && m.entries.some((e) => e.userId === userId))) refuse("one horse per stable in a meeting", "one");
  if (meeting.entries.length >= MAX_ENTRIES) refuse("that meeting is full", "full");
  if (league(world).meetings.some((m) => (m.state === "open" || m.state === "posted") && m.entries.some((e) => e.horseId === horseId))) refuse("that horse is already entered in a meeting", "entered");
  // ...nor in a race the players made for themselves (server/custom.mjs)
  if ((world.custom?.races ?? []).some((r) => (r.state === "open" || r.state === "posted") && r.entries.some((e) => e.horseId === horseId))) refuse("that horse is already entered in a race", "entered");
  const next = structuredClone(world);
  let parts = null;
  if (leased) {
    const riders = Math.ceil((ENTRY_FEE * leased.share) / 100);
    parts = [{ userId, amount: riders }, { userId: stall.userId, amount: ENTRY_FEE - riders }];
    if ((next.balances[stall.userId] ?? 0) < parts[1].amount) refuse("the owner of that horse cannot pay its part of the entry", "ownerMoney");
    for (const part of parts) move(next, part.userId, "stakes", part.amount, "entry");
  } else move(next, userId, "stakes", ENTRY_FEE, "entry");
  meetingOfId(next, meetingId).entries.push({ userId, horseId, horseName: stall.horseName, harasId: stall.harasId, paid: ENTRY_FEE, ...(leased ? { ownerId: stall.userId, share: leased.share, parts } : {}) });
  return next;
}

/** Take a horse out before entries close: the fee comes back. */
export function withdraw(world, { userId, meetingId, now }) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state !== "open" || now >= meeting.closesAt) refuse("entries for that meeting are closed", "closed");
  const entry = meeting.entries.find((e) => e.userId === userId) ?? refuse("you have no horse in that meeting", "entry");
  const next = structuredClone(world);
  refund(next, entry);
  const mine = meetingOfId(next, meetingId);
  mine.entries = mine.entries.filter((e) => e.userId !== userId);
  return next;
}

/** A horse that cannot run after all (it is gone, its stall lapsed): out, with its fee back. */
export function scratch(world, meetingId, userId) {
  const meeting = meetingOfId(world, meetingId);
  const entry = meeting.entries.find((e) => e.userId === userId);
  if (!entry || meeting.state === "run" || meeting.state === "void") return world;
  const next = structuredClone(world);
  refund(next, entry);
  const mine = meetingOfId(next, meetingId);
  mine.entries = mine.entries.filter((e) => e.userId !== userId);
  dayBook(next, mine.startsAt).lost += 1;
  return next;
}

/**
 * A meeting with more entries than a field holds is divided into as many races as it needs, the
 * entries dealt evenly between them (nine are five and four, never eight and one). The first
 * keeps the meeting's id; the others take it with ".2", ".3"... Each is then a meeting of its own.
 * Returns the same world if there is nothing to divide.
 */
export function divide(world, meetingId) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state !== "open" || meeting.entries.length <= FIELD) return world;
  const parts = Math.ceil(meeting.entries.length / FIELD);
  const next = structuredClone(world);
  const first = meetingOfId(next, meetingId);
  const all = first.entries;
  const fields = Array.from({ length: parts }, () => []);
  all.forEach((entry, index) => fields[index % parts].push(entry));
  first.entries = fields[0];
  first.divisions = parts;
  first.division = 1;
  const extra = fields.slice(1).map((entries, index) => ({ ...first, id: `${meetingId}.${index + 2}`, division: index + 2, entries }));
  const at = next.league.meetings.indexOf(first);
  next.league.meetings.splice(at + 1, 0, ...extra);
  return next;
}
/** The division of a meeting a player's horse is in, or the meeting itself. */
export function divisionFor(world, meetingId, userId) {
  const all = league(world).meetings.filter((m) => m.id === meetingId || m.id.startsWith(`${meetingId}.`));
  return (all.find((m) => m.entries.some((e) => e.userId === userId)) ?? all.find((m) => m.id === meetingId) ?? null)?.id ?? meetingId;
}

/** Entries are closed: the meeting goes to post, or is called off if nobody entered. */
export function post(world, meetingId) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state !== "open") return world;
  const next = structuredClone(world);
  meetingOfId(next, meetingId).state = meeting.entries.length ? "posted" : "void";
  if (!meeting.entries.length) dayBook(next, meeting.startsAt).empty += 1;
  return next;
}

/** Call a meeting off (nobody to race against, a fault): every fee comes back. */
export function callOff(world, meetingId) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state === "run" || meeting.state === "void") return world;
  const next = structuredClone(world);
  const mine = meetingOfId(next, meetingId);
  for (const entry of mine.entries) refund(next, entry);
  mine.state = "void";
  const day = dayBook(next, mine.startsAt);
  if (mine.entries.length) { day.off += 1; day.lost += mine.entries.length; } else day.empty += 1;
  return next;
}

/** The subsidy the prize pool adds to a purse right now. */
export const subsidyOf = (world) => Math.min(SUBSIDY_CAP, Math.floor((world.balances.prizes ?? 0) * SUBSIDY_SHARE));

/**
 * Settle a meeting that was run. `order` is the finishing order, first home first:
 * [{ horseId, userId (null for a house horse), name }]. `now` dates the points.
 */
export function settle(world, meetingId, { order, hash = null, now }) {
  const meeting = meetingOfId(world, meetingId);
  if (meeting.state !== "posted") refuse("that meeting is not at the post", "state");
  const entered = new Set(meeting.entries.map((e) => e.horseId));
  const ran = new Set(order.filter((row) => row.userId).map((row) => row.horseId));
  if (entered.size !== ran.size || [...entered].some((id) => !ran.has(id))) refuse("the result does not name the horses that were entered", "result");
  const next = structuredClone(world);
  next.league = league(next);
  const mine = meetingOfId(next, meetingId);
  const fees = mine.entries.reduce((n, e) => n + e.paid, 0);
  const purseFromFees = Math.floor(fees * FEE_SPLIT.purse);
  const burned = Math.floor(fees * FEE_SPLIT.burned);
  const treasury = fees - purseFromFees - burned;
  const subsidy = subsidyOf(next);
  move(next, "stakes", "burned", burned, "entry");
  move(next, "stakes", "treasury", treasury, "entry");
  // the purse is gathered in the prize pool, then paid out of it
  move(next, "stakes", "prizes", purseFromFees, "entry", "purse");
  const purse = purseFromFees + subsidy;
  const prizes = [];
  let paid = 0;
  const month = monthOf(now);
  PURSE_SPLIT.forEach((share, place) => {
    const runner = order[place];
    if (!runner) return;
    const amount = place === 0 ? 0 : Math.floor(purse * share); // the winner takes what rounding leaves
    prizes.push({ place: place + 1, horseId: runner.horseId, userId: runner.userId ?? null, name: runner.name, amount });
    if (place > 0) paid += amount;
  });
  if (prizes.length) prizes[0].amount = purse - paid;
  for (const prize of prizes) {
    // a house horse's prize never leaves the pool
    const entry = mine.entries.find((e) => e.horseId === prize.horseId);
    if (prize.userId && entry?.ownerId && entry.ownerId !== prize.userId) {
      // a leased horse: the rider's share as it was agreed at the entry, the rest to its owner
      prize.rider = Math.floor((prize.amount * entry.share) / 100);
      move(next, "prizes", prize.userId, prize.rider, "purse", "prize");
      move(next, "prizes", entry.ownerId, prize.amount - prize.rider, "purse", "leasePrize");
    } else if (prize.userId) move(next, "prizes", prize.userId, prize.amount, "purse", "prize");
    if (prize.userId) {
      const table = (next.league.points[month] ??= {});
      table[prize.userId] = (table[prize.userId] ?? 0) + POINTS[prize.place - 1];
    }
  }
  order.forEach((runner, index) => {
    if (!runner.userId) return;
    const row = (next.league.record[runner.horseId] ??= { starts: 0, wins: 0, places: 0, earned: 0 });
    row.starts += 1;
    if (index === 0) row.wins += 1;
    if (index < PURSE_SPLIT.length) { row.places += 1; row.earned += prizes[index]?.amount ?? 0; }
    if (index !== 0) return;
    // the winner: its trophies, and a win for the haras it is stabled in
    const entry = mine.entries.find((e) => e.horseId === runner.horseId);
    const base = { at: now, horseId: runner.horseId, horseName: runner.name, userId: runner.userId, ...(entry?.ownerId && entry.ownerId !== runner.userId ? { ownerId: entry.ownerId } : {}), meetingId };
    if (row.wins === 1) award(next, { kind: "firstWin", ...base });
    if (row.wins === 5) award(next, { kind: "fiveWins", ...base });
    if (row.wins === 1 && (next.registry ?? {})[runner.horseId]?.how === "born") award(next, { kind: "homebred", ...base });
    if (entry?.harasId) { const wins = (next.league.harasWins ??= {}); wins[entry.harasId] = (wins[entry.harasId] ?? 0) + 1; }
  });
  const day = dayBook(next, mine.startsAt);
  day.run += 1;
  day.starts += mine.entries.length;
  day.fees += fees;
  for (const entry of mine.entries) {
    playerOf(day, entry.userId).s += 1;
    for (const part of partsOf(entry)) playerOf(day, part.userId).f += part.amount;
  }
  for (const prize of prizes) {
    if (!prize.userId) continue;
    const entry = mine.entries.find((e) => e.horseId === prize.horseId);
    const riders = prize.rider ?? prize.amount;
    playerOf(day, prize.userId).p += riders;
    if (prize.rider !== undefined && entry?.ownerId) playerOf(day, entry.ownerId).p += prize.amount - prize.rider;
    day.prizes += prize.amount;
  }
  mine.state = "run";
  mine.result = { at: now, hash, fees, purse, subsidy, burned, order: order.map((runner, index) => ({ place: index + 1, horseId: runner.horseId, name: runner.name, house: !runner.userId, userId: runner.userId ?? null, prize: prizes[index]?.amount ?? 0, ...(prizes[index]?.rider !== undefined ? { rider: prizes[index].rider } : {}) })) };
  return next;
}

/** The pool a month would pay if it ended with this much burned in it. */
export const monthPool = (burned) => Math.max(0, Math.min(MONTH_CAP, Math.floor(burned * MONTH_BURN_RATIO)));
/** How a pool is shared: every stable with points, in proportion to them; rounding goes to the leader. */
export function monthShares(table, pool) {
  const top = Object.entries(table ?? {}).filter(([, points]) => points > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MONTH_PLACES);
  const total = top.reduce((n, [, points]) => n + points, 0);
  if (!total || pool <= 0) return top.map(([userId, points]) => ({ userId, points, amount: 0 }));
  const rows = top.map(([userId, points]) => ({ userId, points, amount: Math.floor((pool * points) / total) }));
  rows[0].amount += pool - rows.reduce((n, row) => n + row.amount, 0);
  return rows;
}
/** What was burned since the month being played began. */
export const burnedThisMonth = (world) => Math.max(0, (world.balances.burned ?? 0) - (league(world).season?.burnedAtStart ?? 0));

/**
 * Keep the league's calendar: note the month being played and, when the clock has moved into a
 * new one, close the old month and pay its prize. Returns the same world if there is nothing to do.
 * The first month ever noted counts everything burned so far (the world began inside it).
 */
export function closeMonth(world, now) {
  const month = monthOf(now);
  const season = league(world).season;
  if (season?.month === month) return world;
  const next = structuredClone(world);
  next.league = league(next);
  if (!season) {
    // first note: if points were already scored in an earlier month, that month is the one being
    // played, so that the next look closes it and pays it rather than forgetting it
    const earlier = Object.keys(next.league.points).filter((m) => m < month).sort()[0];
    next.league.season = { month: earlier ?? month, burnedAtStart: 0 };
    return next;
  }
  const burnedNow = next.balances.burned ?? 0;
  if (season && season.month < month) {
    const burned = Math.max(0, burnedNow - season.burnedAtStart);
    const pool = monthPool(burned);
    const paid = monthShares(next.league.points[season.month], pool);
    for (const row of paid) move(next, "rewards", row.userId, row.amount, "emission", "monthPrize");
    if (paid.length) { const day = dayBook(next, now); for (const row of paid) { playerOf(day, row.userId).p += row.amount; day.monthPrize = (day.monthPrize ?? 0) + row.amount; } }
    const emitted = paid.reduce((n, row) => n + row.amount, 0);
    // the first three of the table keep the month's trophy, whether or not there was a pool to share
    ["monthChampion", "monthSecond", "monthThird"].slice(0, MONTH_PODIUM).forEach((kind, place) => { if (paid[place]) award(next, { kind, at: now, userId: paid[place].userId, month: season.month, points: paid[place].points }); });
    next.league.closed = { ...(next.league.closed ?? {}), [season.month]: { at: now, burned, pool: emitted, cap: MONTH_CAP, paid } };
    for (const old of Object.keys(next.league.closed).sort().slice(0, -KEEP_MONTHS)) delete next.league.closed[old];
    for (const old of Object.keys(next.league.points).sort().slice(0, -KEEP_MONTHS)) delete next.league.points[old];
  } else {
    return world; // a clock that went backwards closes nothing
  }
  next.league.season = { month, burnedAtStart: burnedNow };
  return next;
}

/** Trophies as one player may see them: her own, and the latest of everybody by stable name. */
export function trophyView(world, userId, { nameOf = () => null } = {}) {
  const all = league(world).trophies ?? [];
  const told = (t) => ({ kind: t.kind, at: t.at, horse: t.horseName ?? null, month: t.month ?? null, points: t.points ?? null, stable: nameOf(t.userId) ?? "—", mine: t.userId === userId, owned: t.ownerId === userId, leased: Boolean(t.ownerId) });
  const count = {};
  for (const t of all) if (t.horseId) count[t.horseId] = (count[t.horseId] ?? 0) + 1;
  return {
    mine: all.filter((t) => t.userId === userId || t.ownerId === userId).slice(-30).reverse().map(told),
    hall: all.slice(-10).reverse().map(told),
    // how many each of this player's registered horses holds
    horses: Object.fromEntries(world.stalls.filter((s) => s.userId === userId && count[s.horseId]).map((s) => [s.horseId, count[s.horseId]])),
  };
}
/** How many trophies a horse holds (told of any horse shown to a player). */
export const trophiesOf = (world, horseId) => (league(world).trophies ?? []).filter((t) => t.horseId === horseId).length;

/** What one player sees of the league. `nameOf(userId)` gives a stable's public name. */
export function leagueView(world, userId, { now, nameOf = () => null } = {}) {
  const l = league(world);
  const month = monthOf(now);
  const burned = burnedThisMonth(world);
  const pool = monthPool(burned);
  const share = new Map(monthShares(l.points[month], pool).map((row) => [row.userId, row.amount]));
  const table = Object.entries(l.points[month] ?? {}).map(([id, points]) => ({ stable: nameOf(id) ?? "—", points, mine: id === userId, prize: share.get(id) ?? 0 })).sort((a, b) => b.points - a.points);
  const lastMonth = Object.keys(l.closed ?? {}).sort().pop() ?? null;
  const last = lastMonth ? l.closed[lastMonth] : null;
  const card = (m) => ({
    id: m.id,
    slot: m.slot ?? null,
    division: m.division ?? null,
    divisions: m.divisions ?? null,
    class: m.class,
    going: m.going,
    startsAt: m.startsAt,
    closesAt: m.closesAt,
    state: m.state,
    entered: m.entries.length,
    mine: m.entries.find((e) => e.userId === userId)?.horseId ?? null,
    runners: m.entries.map((e) => ({ horse: e.horseName, stable: nameOf(e.userId) ?? "—", mine: e.userId === userId })),
    result: m.result
      ? { purse: m.result.purse, subsidy: m.result.subsidy, order: m.result.order.map(({ userId: owner, ...row }) => ({ ...row, stable: owner ? nameOf(owner) ?? "—" : "a casa", mine: owner === userId })) }
      : null,
  });
  return {
    fee: ENTRY_FEE,
    field: FIELD,
    purseSplit: PURSE_SPLIT,
    subsidy: subsidyOf(world),
    upcoming: l.meetings.filter((m) => m.state === "open" || m.state === "posted").map(card),
    results: l.meetings.filter((m) => m.state === "run").slice(-6).reverse().map(card),
    month,
    // the month's prize so far: what the pool would be if the month ended now, and its rule
    prize: { burned, pool, cap: MONTH_CAP, ratio: MONTH_BURN_RATIO, places: Number.isFinite(MONTH_PLACES) ? MONTH_PLACES : null, endsAt: Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1) },
    last: last ? { month: lastMonth, burned: last.burned, pool: last.pool, winners: last.paid.length, paid: last.paid.map((row, index) => ({ place: index + 1, stable: nameOf(row.userId) ?? "—", points: row.points, amount: row.amount, mine: row.userId === userId })).filter((row) => row.place <= 20 || row.mine) } : null,
    table: table.slice(0, 20),
    trophies: trophyView(world, userId, { nameOf }),
    record: Object.fromEntries(world.stalls.filter((s) => s.userId === userId).map((s) => [s.horseId, l.record[s.horseId] ?? { starts: 0, wins: 0, places: 0, earned: 0 }])),
  };
}


/**
 * The operator's reading of the day book: the last `days` days up to `now`, added up.
 * Rates are null where there is nothing to divide by, never a made-up zero.
 */
export function report(world, now, days) {
  const book = league(world).days ?? {};
  const keys = Array.from({ length: days }, (_, i) => dayOf(now - i * 86_400_000));
  const sum = { run: 0, off: 0, empty: 0, starts: 0, lost: 0, fees: 0, prizes: 0, monthPrize: 0 };
  const players = new Map();
  let recorded = 0;
  for (const key of keys) {
    const day = book[key];
    if (!day) continue;
    recorded += 1;
    for (const field of Object.keys(sum)) sum[field] += day[field] ?? 0;
    for (const [userId, row] of Object.entries(day.players ?? {})) {
      const mine = players.get(userId) ?? { s: 0, f: 0, p: 0 };
      mine.s += row.s; mine.f += row.f; mine.p += row.p;
      players.set(userId, mine);
    }
  }
  const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);
  const mean = (list) => (list.length ? Math.round((list.reduce((n, v) => n + v, 0) / list.length) * 10) / 10 : null);
  const rows = [...players.values()];
  const asked = sum.starts + sum.lost;
  return {
    days, daysRecorded: recorded,
    meetings: { run: sum.run, calledOff: sum.off, empty: sum.empty, calledOffRate: rate(sum.off, sum.run + sum.off) },
    starts: { asked, run: sum.starts, lost: sum.lost, runRate: rate(sum.starts, asked) },
    playersPerRace: rate(sum.starts, sum.run),
    players: {
      active: rows.length,
      // entry fees and prizes only: the rent of a stall and the registry are in `allTime` below
      feesMean: mean(rows.map((r) => r.f)),
      prizesMean: mean(rows.map((r) => r.p)),
      resultMean: mean(rows.map((r) => r.p - r.f)),
      aheadRate: rate(rows.filter((r) => r.p - r.f > 0).length, rows.length),
    },
    fees: sum.fees, prizes: sum.prizes, monthPrize: sum.monthPrize,
  };
}

/**
 * Every account that ever spent or received $STUD, with everything counted (registry, stalls,
 * services, fees, prizes, rent received, haras bought) except what the test faucet gave.
 */
export function allTime(world) {
  const moved = Object.entries(world.books ?? {}).filter(([account]) => !SYSTEM_ACCOUNTS.includes(account)).map(([, kinds]) => kinds).filter((kinds) => Object.keys(kinds).some((kind) => kind !== "faucet"));
  const list = moved.map((kinds) => Object.entries(kinds).filter(([kind]) => kind !== "faucet").reduce((n, [, v]) => n + v, 0));
  return {
    players: list.length,
    resultMean: list.length ? Math.round((list.reduce((n, v) => n + v, 0) / list.length) * 10) / 10 : null,
    aheadRate: list.length ? Math.round((list.filter((v) => v > 0).length / list.length) * 1000) / 1000 : null,
  };
}
