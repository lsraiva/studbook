/**
 * Races the players make for themselves (0.89): one player sets a race up, others join it, and it
 * is run and ridden live exactly as a League meeting is. The platform's own meetings are in
 * league.mjs; nothing here touches them.
 *
 * Whoever creates a race chooses:
 *   - the course (one of the League's seven);
 *   - the class it is for, or any class;
 *   - how few horses it needs to be run and how many it takes (2 to 8);
 *   - whether it is open to anybody or closed with a password;
 *   - whether it is friendly or has an entry fee in the test token;
 *   - how the purse of a race with a fee is divided: all to the winner, or among the first two,
 *     three or four (0.90);
 *   - how many minutes from now it is off.
 *
 * A friendly race moves no token and costs a horse nothing: it does not count as a start of its
 * career. A race with a fee holds every fee until it is run, then divides them as the League does
 * (80% to the purse, 10% burned, 10% to the treasury), pays the purse as its maker chose, with the
 * winner taking what a short field leaves over, and counts as a start for every horse that ran.
 *
 * What a race made by players never does, whatever its kind: score points for the month's table,
 * leave a trophy, or take the prize pool's subsidy. Two friends racing each other all day must not
 * be a way to the month's prize.
 *
 * Only the players' own horses run: the house does not fill the field. A race that does not have
 * its minimum when entries close is called off and every fee goes back.
 *
 * Pure, like league.mjs: no clock, no disk. The password is kept as a salted hash and never told.
 */
import { createHash } from "node:crypto";
import { move, refuse } from "./world.mjs";
import { GOINGS, CLASSES, FIELD, FEE_SPLIT, PURSE_SPLIT, classOf } from "./league.mjs";

export const MIN_RUNNERS = 2;
export const MAX_RUNNERS = FIELD;
export const FEE_BAND = Object.freeze({ min: 10, max: 1000 });
export const MINUTES = Object.freeze([3, 5, 10, 15, 30, 60]);
export const CLOSE_BEFORE_MS = 30_000; // entries close this long before the off
export const KEEP_DONE = 30;
export const ANY = "any";
/** How a purse may be divided (0.90). Its maker chooses; the winner takes any share nobody ran for. */
export const PRIZES = Object.freeze({ all: Object.freeze([1]), two: Object.freeze([0.7, 0.3]), three: Object.freeze([0.6, 0.3, 0.1]), four: PURSE_SPLIT });
export const PRIZE_DEFAULT = "all";
/** A race made before the choice existed was divided among the first four. */
const sharesOf = (race) => PRIZES[race.prize] ?? PRIZES.four;

const racesOf = (world) => world.custom?.races ?? [];
const live = (race) => race.state === "open" || race.state === "posted";
const raceOf = (world, id) => racesOf(world).find((r) => r.id === id) ?? refuse("no such race", "race");
const lockOf = (id, salt, pass) => createHash("sha256").update(`${id}:${salt}:${pass}`).digest("hex");
const refund = (world, entry) => move(world, "stakes", entry.userId, entry.paid, "entry");

/** A horse is in one race at a time, the League's meetings and the players' races counted together. */
export function enteredAnywhere(world, horseId) {
  const inLeague = (world.league?.meetings ?? []).some((m) => (m.state === "open" || m.state === "posted") && m.entries.some((e) => e.horseId === horseId));
  return inLeague || racesOf(world).some((r) => live(r) && r.entries.some((e) => e.horseId === horseId));
}

/** What every entry must pass, at creation and when joining. */
function checkHorse(world, { userId, horseId, value, away, left }, race, now) {
  const stall = world.stalls.find((s) => s.horseId === horseId);
  if (!stall || stall.userId !== userId) refuse("that horse is not registered", "registered");
  const lease = (world.leases ?? {})[horseId];
  if (lease && lease.state === "taken" && lease.until > now) refuse("that horse is leased out: it cannot run in a race of yours", "leased");
  if (stall.until <= race.startsAt) refuse("the horse's stall is not paid up to the day of the race", "stall");
  if (!away) refuse("that horse is at home: send it to the League to enter it", "home");
  if (race.fee > 0 && left !== null && left !== undefined && left <= 0) refuse("that horse has run its career in the League", "career");
  if (race.class !== ANY && classOf(value) !== race.class) refuse(`that race is for class ${race.class} horses`, "class");
  if (enteredAnywhere(world, horseId)) refuse("that horse is already entered in a race", "entered");
  return stall;
}

/** Set a race up and enter it with one's own horse. */
export function create(world, { userId, horseId, value, going, cls = ANY, min = MIN_RUNNERS, max = MAX_RUNNERS, fee = 0, prize = PRIZE_DEFAULT, open = true, pass = "", minutes = 10, now, away = true, left = null, salt = "", minuteMs = 60_000, closeBefore = CLOSE_BEFORE_MS }) {
  if (!GOINGS.includes(going)) refuse("choose one of the League's courses", "going");
  if (cls !== ANY && !CLASSES.includes(cls)) refuse("choose a class, or any class", "class");
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < MIN_RUNNERS || max > MAX_RUNNERS || min > max) refuse(`a race takes from ${MIN_RUNNERS} to ${MAX_RUNNERS} horses, and its minimum is not above its maximum`, "runners");
  if (!Number.isInteger(fee) || fee < 0 || (fee > 0 && (fee < FEE_BAND.min || fee > FEE_BAND.max))) refuse(`an entry fee is between ${FEE_BAND.min} and ${FEE_BAND.max} $STUD, or the race is friendly`, "fee");
  if (!Object.hasOwn(PRIZES, prize)) refuse("choose how the purse is divided from the ways offered", "prize");
  if (!MINUTES.includes(minutes)) refuse("choose when the race is off from the times offered", "minutes");
  const word = String(pass ?? "");
  if (!open && (word.length < 3 || word.length > 32)) refuse("a password has from 3 to 32 characters", "pass");
  if (racesOf(world).some((r) => r.by === userId && live(r))) refuse("you already have a race open: wait for it to be run, or cancel it", "one");
  // (a minute is a minute; the server's tests make it shorter so a race can be run in a test)
  const startsAt = now + minutes * minuteMs;
  const next = structuredClone(world);
  next.custom = { seq: 0, races: [], ...(next.custom ?? {}) };
  next.custom.seq += 1;
  const id = `P${next.custom.seq}`;
  const race = { id, by: userId, going, class: cls, min, max, fee, prize, open: Boolean(open), ...(open ? {} : { salt: String(salt), lock: lockOf(id, String(salt), word) }), createdAt: now, startsAt, closesAt: startsAt - closeBefore, state: "open", entries: [] };
  const stall = checkHorse(next, { userId, horseId, value, away, left }, race, now);
  move(next, userId, "stakes", fee, "entry");
  race.entries.push({ userId, horseId, horseName: stall.horseName, harasId: stall.harasId, paid: fee });
  next.custom.races.push(race);
  return next;
}

/** Join somebody's race with one's own horse. A closed race asks for its password. */
export function join(world, { userId, raceId, horseId, value, pass = "", now, away = true, left = null }) {
  const race = raceOf(world, raceId);
  if (race.state !== "open" || now >= race.closesAt) refuse("entries for that race are closed", "closed");
  if (race.entries.some((e) => e.userId === userId)) refuse("you already have a horse in that race", "one");
  if (race.entries.length >= race.max) refuse("that race is full", "full");
  if (!race.open && lockOf(race.id, race.salt, String(pass ?? "")) !== race.lock) refuse("that is not the password of this race", "pass");
  const next = structuredClone(world);
  const mine = raceOf(next, raceId);
  const stall = checkHorse(next, { userId, horseId, value, away, left }, mine, now);
  move(next, userId, "stakes", mine.fee, "entry");
  mine.entries.push({ userId, horseId, horseName: stall.horseName, harasId: stall.harasId, paid: mine.fee });
  return next;
}

/** Leave a race before its entries close: the fee comes back. Who created it cancels it instead. */
export function leave(world, { userId, raceId, now }) {
  const race = raceOf(world, raceId);
  if (race.state !== "open" || now >= race.closesAt) refuse("entries for that race are closed", "closed");
  if (race.by === userId) refuse("you created this race: cancel it to leave it", "creator");
  const entry = race.entries.find((e) => e.userId === userId) ?? refuse("you have no horse in that race", "entry");
  const next = structuredClone(world);
  refund(next, entry);
  const mine = raceOf(next, raceId);
  mine.entries = mine.entries.filter((e) => e.userId !== userId);
  return next;
}

function voided(world, raceId, why) {
  const race = raceOf(world, raceId);
  if (!live(race)) return world;
  const next = structuredClone(world);
  const mine = raceOf(next, raceId);
  for (const entry of mine.entries) refund(next, entry);
  mine.state = "void";
  mine.why = why;
  return prune(next);
}
/** Its creator calls the race off before entries close: every fee goes back. */
export function cancel(world, { userId, raceId, now }) {
  const race = raceOf(world, raceId);
  if (race.by !== userId) refuse("only who created a race cancels it", "creator");
  if (race.state !== "open" || now >= race.closesAt) refuse("entries for that race are closed", "closed");
  return voided(world, raceId, "cancelled");
}
/** Called off by the server (a fault, a restart): every fee goes back. */
export const callOff = (world, raceId, why = "fault") => voided(world, raceId, why);

/** A horse that cannot run after all (it is gone, its stall lapsed): out, with its fee back. */
export function scratch(world, raceId, userId) {
  const race = raceOf(world, raceId);
  const entry = race.entries.find((e) => e.userId === userId);
  if (!entry || !live(race)) return world;
  const next = structuredClone(world);
  refund(next, entry);
  const mine = raceOf(next, raceId);
  mine.entries = mine.entries.filter((e) => e.userId !== userId);
  return next;
}

/** Entries are closed: with its minimum the race goes to the post, without it the race is called off. */
export function post(world, raceId) {
  const race = raceOf(world, raceId);
  if (race.state !== "open") return world;
  if (race.entries.length < Math.max(MIN_RUNNERS, race.min)) return voided(world, raceId, "short");
  const next = structuredClone(world);
  raceOf(next, raceId).state = "posted";
  return next;
}

/** Settle a race that was run. `order` is the finishing order: [{ horseId, userId, name }]. */
export function settle(world, raceId, { order, hash = null, now }) {
  const race = raceOf(world, raceId);
  if (race.state !== "posted") refuse("that race is not at the post", "state");
  const entered = new Set(race.entries.map((e) => e.horseId));
  if (order.length !== entered.size || order.some((row) => !entered.has(row.horseId))) refuse("the result does not name the horses that were entered", "result");
  const next = structuredClone(world);
  const mine = raceOf(next, raceId);
  const fees = mine.entries.reduce((n, e) => n + e.paid, 0);
  const purse = Math.floor(fees * FEE_SPLIT.purse);
  const burned = Math.floor(fees * FEE_SPLIT.burned);
  const treasury = fees - purse - burned;
  move(next, "stakes", "burned", burned, "entry");
  move(next, "stakes", "treasury", treasury, "entry");
  move(next, "stakes", "prizes", purse, "entry", "purse");
  const shares = sharesOf(mine);
  const prizes = order.map((runner, place) => ({ place: place + 1, horseId: runner.horseId, userId: runner.userId, name: runner.name, amount: place > 0 && shares[place] ? Math.floor(purse * shares[place]) : 0 }));
  // the winner takes what the others leave: all of a share nobody ran for, and what rounding left
  if (prizes.length) prizes[0].amount = purse - prizes.slice(1).reduce((n, p) => n + p.amount, 0);
  for (const prize of prizes) move(next, "prizes", prize.userId, prize.amount, "purse", "prize");
  if (mine.fee > 0) {
    // a race with a fee is a start of the horse's career in the League; a friendly one is not
    next.league = next.league ?? { meetings: [], points: {}, record: {} };
    next.league.record = next.league.record ?? {};
    for (const runner of order) {
      const row = (next.league.record[runner.horseId] ??= { starts: 0, wins: 0, places: 0, earned: 0 });
      row.starts += 1;
    }
  }
  mine.state = "run";
  mine.result = { at: now, hash, fees, purse, burned, order: prizes.map(({ amount, ...row }) => ({ ...row, prize: amount })) };
  return prune(next);
}

/** Only the last KEEP_DONE finished races are kept. */
function prune(world) {
  const done = world.custom.races.filter((r) => !live(r));
  const drop = new Set(done.slice(0, Math.max(0, done.length - KEEP_DONE)).map((r) => r.id));
  if (drop.size) world.custom.races = world.custom.races.filter((r) => !drop.has(r.id));
  return world;
}

/** The players' races as one player may see them. Nobody's account, and no password, leaves the server. */
export function view(world, userId, { nameOf = () => null } = {}) {
  const told = (r) => ({
    id: r.id,
    by: nameOf(r.by) ?? "—",
    creator: r.by === userId,
    going: r.going,
    class: r.class,
    min: r.min,
    max: r.max,
    fee: r.fee,
    prize: PRIZES[r.prize] ? r.prize : "four",
    open: r.open,
    startsAt: r.startsAt,
    closesAt: r.closesAt,
    state: r.state,
    why: r.why ?? null,
    entered: r.entries.length,
    mine: r.entries.find((e) => e.userId === userId)?.horseId ?? null,
    runners: r.entries.map((e) => ({ horse: e.horseName, stable: nameOf(e.userId) ?? "—", mine: e.userId === userId })),
    result: r.result ? { purse: r.result.purse, order: r.result.order.map(({ userId: who, ...row }) => ({ ...row, stable: nameOf(who) ?? "—", mine: who === userId })) } : null,
  });
  const all = racesOf(world);
  return {
    open: all.filter(live).sort((a, b) => a.startsAt - b.startsAt).map(told),
    last: all.filter((r) => !live(r)).slice(-8).reverse().map(told),
    rules: { minRunners: MIN_RUNNERS, maxRunners: MAX_RUNNERS, fee: FEE_BAND, minutes: MINUTES, goings: GOINGS, classes: CLASSES, any: ANY, split: FEE_SPLIT, purse: PURSE_SPLIT, prizes: PRIZES, prizeDefault: PRIZE_DEFAULT, closeBefore: CLOSE_BEFORE_MS },
  };
}
