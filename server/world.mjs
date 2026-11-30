/**
 * The world above the rooms (stage 2 of docs/MONETIZATION-PLAN.md).
 *
 * A room is one player's game. The world is what players share: the test token ($STUD de teste),
 * the haras and their stalls, and the horses registered for the official league. Nothing here has
 * real value yet: the token is handed out by a faucet and lives in this file, not on a chain.
 * What is being tried out is the economy itself, so the rules are the ones meant for the real
 * thing:
 *
 *   - a horse runs in the league only if it is registered and has a stall in a haras;
 *   - registering burns a fee;
 *   - a stall is rented by the week from the haras's owner, at the owner's price (inside a band);
 *   - every rent is split: 70% owner, 15% treasury, 10% burned, 5% prize pool;
 *   - a haras is bought from a limited stock: 80% to the company, 20% to the prize pool.
 *
 * Every movement of the token goes through `move`, between named accounts: a player's id, or one
 * of "faucet", "burned", "treasury", "prizes", "company", "stakes" (entry fees held until a league
 * meeting is settled). Tokens are never created or destroyed
 * anywhere else, so the accounts always sum to zero (the faucet goes negative by what it gave).
 *
 * Pure: every function takes the world and returns a new one, or throws a WorldError the server
 * turns into a refusal. No clock, no disk, no randomness in here.
 */

export const WORLD_VERSION = 1;
export const FAUCET = 5_000;            // test tokens an account may draw, once
export const REGISTER_FEE = 100;        // burned
export const RENT_BAND = Object.freeze({ min: 20, max: 200 });
export const HOUSE_RENT = RENT_BAND.max; // the house charges the top of the band, so players' haras are the better deal
export const STALL_DAYS = 7;
export const MAX_HARAS_PER_ACCOUNT = 3;
export const MAX_REGISTERED_PER_ACCOUNT = 6;
export const SPLIT = Object.freeze({ owner: 0.7, treasury: 0.15, burned: 0.1, prizes: 0.05 });
export const SALE_SPLIT = Object.freeze({ company: 0.8, prizes: 0.2 });
export const TIERS = Object.freeze({
  house: { stalls: 12, price: null },
  small: { stalls: 6, price: 3_000 },
});
export const SYSTEM_ACCOUNTS = Object.freeze(["faucet", "burned", "treasury", "prizes", "company", "stakes"]);
const DAY_MS = 86_400_000;

export class WorldError extends Error {
  constructor(message, code = "refused") {
    super(message);
    this.code = code;
  }
}
export const refuse = (message, code) => { throw new WorldError(message, code); };

/** A new world: the house's haras, and the first lot of small ones for sale. */
export function freshWorld({ lot = 12 } = {}) {
  const haras = [{ id: "casa", tier: "house", name: "Haras da Casa", stalls: TIERS.house.stalls, owner: null, rent: HOUSE_RENT, price: null }];
  for (let i = 1; i <= lot; i += 1) {
    haras.push({ id: `h${String(i).padStart(3, "0")}`, tier: "small", name: `Haras Nº ${i}`, stalls: TIERS.small.stalls, owner: null, rent: Math.round((RENT_BAND.min + RENT_BAND.max) / 2), price: TIERS.small.price });
  }
  return { version: WORLD_VERSION, balances: {}, books: {}, granted: {}, haras, stalls: [] };
}

const copy = (world) => structuredClone(world);
const balanceOf = (world, account) => world.balances[account] ?? 0;

/** Move tokens from one account to another, and write down what it was for. Mutates `world`. */
export function move(world, from, to, amount, kind, kindTo = kind) {
  if (!Number.isInteger(amount) || amount < 0) refuse("an amount is a whole number of tokens", "amount");
  if (amount === 0) return;
  if (from !== "faucet" && balanceOf(world, from) < amount) refuse("not enough $STUD", "money");
  world.balances[from] = balanceOf(world, from) - amount;
  world.balances[to] = balanceOf(world, to) + amount;
  for (const [account, signed, what] of [[from, -amount, kind], [to, amount, kindTo]]) {
    const row = (world.books[account] ??= {});
    row[what] = (row[what] ?? 0) + signed;
  }
}

/** Split an amount by shares, in whole tokens; what rounding leaves goes to the first share. */
export function splitAmount(amount, shares) {
  const out = {};
  let given = 0;
  const keys = Object.keys(shares);
  for (const key of keys) { out[key] = Math.floor(amount * shares[key]); given += out[key]; }
  out[keys[0]] += amount - given;
  return out;
}

/** The test faucet: once per account. */
export function grant(world, userId) {
  if (world.granted[userId]) refuse("this account has already drawn its test tokens", "granted");
  const next = copy(world);
  move(next, "faucet", userId, FAUCET, "faucet");
  next.granted[userId] = true;
  return next;
}

const harasOf = (world, id) => world.haras.find((h) => h.id === id) ?? refuse("no such haras", "haras");
/** Stalls of a haras that are paid up at `now`. */
export const occupied = (world, harasId, now) => world.stalls.filter((s) => s.harasId === harasId && s.until > now);

/** Buy a haras from the stock. */
export function buyHaras(world, userId, harasId) {
  const haras = harasOf(world, harasId);
  if (haras.owner) refuse("that haras already has an owner", "owned");
  if (haras.price === null) refuse("that haras is not for sale", "notforsale");
  if (world.haras.filter((h) => h.owner === userId).length >= MAX_HARAS_PER_ACCOUNT) refuse(`an account holds at most ${MAX_HARAS_PER_ACCOUNT} haras`, "limit");
  const next = copy(world);
  const share = splitAmount(haras.price, SALE_SPLIT);
  move(next, userId, "company", share.company, "harasSale");
  move(next, userId, "prizes", share.prizes, "harasSale");
  const mine = harasOf(next, harasId);
  mine.owner = userId;
  mine.price = null;
  return next;
}

/** The owner sets the weekly rent of a stall, inside the band. */
export function setRent(world, userId, harasId, rent) {
  const haras = harasOf(world, harasId);
  if (haras.owner !== userId) refuse("only the owner sets the rent", "owner");
  if (!Number.isInteger(rent) || rent < RENT_BAND.min || rent > RENT_BAND.max) refuse(`the rent is between ${RENT_BAND.min} and ${RENT_BAND.max} $STUD a week`, "band");
  const next = copy(world);
  harasOf(next, harasId).rent = rent;
  return next;
}

/** The owner names the haras. */
export function nameHaras(world, userId, harasId, name) {
  const haras = harasOf(world, harasId);
  if (haras.owner !== userId) refuse("only the owner names the haras", "owner");
  const clean = String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 28);
  if (clean.length < 3) refuse("a haras name has at least three letters", "name");
  if (world.haras.some((h) => h.id !== harasId && h.name.toLowerCase() === clean.toLowerCase())) refuse("another haras already has that name", "name");
  const next = copy(world);
  harasOf(next, harasId).name = clean;
  return next;
}

/** One week of a stall: paid by the tenant, split between the owner, the treasury, the fire and the prizes. */
function payRent(world, userId, haras) {
  const share = splitAmount(haras.rent, SPLIT);
  // the house's own haras has no owner to pay: its share goes to the treasury
  // in the tenant's books it is the cost of a stall; in the owner's, rent earned
  if (haras.owner !== userId) move(world, userId, haras.owner ?? "treasury", share.owner, "stall", "rent");
  move(world, userId, "treasury", share.treasury, "stall", "rent");
  move(world, userId, "burned", share.burned, "stall", "rent");
  move(world, userId, "prizes", share.prizes, "stall", "rent");
}

/**
 * Register a horse for the league and stable it: the fee is burned and the first week is paid.
 * The caller has already checked that the horse is this player's (the world does not see rooms).
 */
export function registerHorse(world, { userId, horseId, horseName, harasId, now }) {
  if (world.stalls.some((s) => s.horseId === horseId)) refuse("that horse is already registered", "registered");
  if (world.stalls.filter((s) => s.userId === userId).length >= MAX_REGISTERED_PER_ACCOUNT) refuse(`an account registers at most ${MAX_REGISTERED_PER_ACCOUNT} horses`, "limit");
  const haras = harasOf(world, harasId);
  if (occupied(world, harasId, now).length >= haras.stalls) refuse("that haras has no free stall", "full");
  const next = copy(world);
  move(next, userId, "burned", REGISTER_FEE, "register");
  payRent(next, userId, harasOf(next, harasId));
  next.stalls.push({ horseId, horseName: String(horseName ?? "").slice(0, 40), userId, harasId, since: now, until: now + STALL_DAYS * DAY_MS });
  return next;
}

/** Pay another week of a horse's stall (from now if it had lapsed). */
export function renewStall(world, { userId, horseId, now }) {
  const stall = world.stalls.find((s) => s.horseId === horseId) ?? refuse("that horse is not registered", "registered");
  if (stall.userId !== userId) refuse("that is not your horse", "owner");
  const haras = harasOf(world, stall.harasId);
  // a lapsed stall may have been taken: it needs a free one again
  if (stall.until <= now && occupied(world, haras.id, now).length >= haras.stalls) refuse("that haras has no free stall", "full");
  if (stall.until - now > STALL_DAYS * DAY_MS * 3) refuse("a stall is paid at most four weeks ahead", "ahead");
  const next = copy(world);
  payRent(next, userId, harasOf(next, stall.harasId));
  const mine = next.stalls.find((s) => s.horseId === horseId);
  mine.until = Math.max(mine.until, now) + STALL_DAYS * DAY_MS;
  return next;
}

/** Move a registered horse to another haras: a week is paid there, the time left here is lost. */
export function moveStall(world, { userId, horseId, harasId, now }) {
  const stall = world.stalls.find((s) => s.horseId === horseId) ?? refuse("that horse is not registered", "registered");
  if (stall.userId !== userId) refuse("that is not your horse", "owner");
  if (stall.harasId === harasId) refuse("the horse is already in that haras", "same");
  const haras = harasOf(world, harasId);
  if (occupied(world, harasId, now).length >= haras.stalls) refuse("that haras has no free stall", "full");
  const next = copy(world);
  payRent(next, userId, harasOf(next, harasId));
  const mine = next.stalls.find((s) => s.horseId === horseId);
  mine.harasId = harasId;
  mine.until = now + STALL_DAYS * DAY_MS;
  return next;
}

/** A horse that no longer exists (sold to the house, dead) leaves its stall. */
export function forget(world, horseIds) {
  const gone = new Set(horseIds);
  if (!world.stalls.some((s) => gone.has(s.horseId))) return world;
  const next = copy(world);
  next.stalls = next.stalls.filter((s) => !gone.has(s.horseId));
  return next;
}

/** Do the accounts add up? Tokens are only moved, so every balance together is zero. */
export function audit(world) {
  const sum = Object.values(world.balances).reduce((n, v) => n + v, 0);
  const negative = Object.entries(world.balances).filter(([account, value]) => value < 0 && account !== "faucet").map(([account]) => account);
  const booksOk = Object.entries(world.balances).every(([account, value]) => Object.values(world.books[account] ?? {}).reduce((n, v) => n + v, 0) === value);
  return { ok: sum === 0 && negative.length === 0 && booksOk, sum, negative, booksOk };
}

/** The supply: what the faucet gave, what was burned, and where the rest is. */
export function supply(world) {
  const minted = -balanceOf(world, "faucet");
  const burned = balanceOf(world, "burned");
  const held = Object.entries(world.balances).filter(([account]) => !SYSTEM_ACCOUNTS.includes(account)).reduce((n, [, v]) => n + v, 0);
  return { minted, burned, circulating: minted - burned, players: held, treasury: balanceOf(world, "treasury"), prizes: balanceOf(world, "prizes"), company: balanceOf(world, "company") };
}

/**
 * What one player sees of the world. `nameOf(userId)` gives a stable's public name; nobody's id
 * or balance but the viewer's own leaves the server.
 */
export function worldView(world, userId, { now, nameOf = () => null } = {}) {
  const mine = (world.books[userId] ?? {});
  return {
    test: true,
    token: "$STUD de teste",
    balance: balanceOf(world, userId),
    granted: Boolean(world.granted[userId]),
    faucet: FAUCET,
    fees: { register: REGISTER_FEE, rent: RENT_BAND, stallDays: STALL_DAYS, split: SPLIT },
    limits: { haras: MAX_HARAS_PER_ACCOUNT, registered: MAX_REGISTERED_PER_ACCOUNT },
    haras: world.haras.map((h) => {
      const taken = occupied(world, h.id, now);
      return {
        id: h.id,
        tier: h.tier,
        name: h.name,
        stalls: h.stalls,
        free: Math.max(0, h.stalls - taken.length),
        rent: h.rent,
        price: h.owner ? null : h.price,
        house: h.tier === "house",
        owner: h.owner ? nameOf(h.owner) ?? "outro haras" : h.tier === "house" ? "a casa" : null,
        mine: h.owner === userId,
        // the owner sees who is in the stalls; others see only how many are free
        tenants: h.owner === userId ? taken.map((s) => ({ horse: s.horseName, stable: nameOf(s.userId) ?? "—", until: s.until, own: s.userId === userId })) : undefined,
      };
    }),
    registered: world.stalls.filter((s) => s.userId === userId).map((s) => ({ horseId: s.horseId, horse: s.horseName, harasId: s.harasId, haras: world.haras.find((h) => h.id === s.harasId)?.name ?? "—", until: s.until, active: s.until > now })),
    // the viewer's own books in the token: what came in and went out, by kind
    books: Object.entries(mine).filter(([, v]) => v !== 0).map(([kind, amount]) => ({ kind, amount })),
    supply: supply(world),
  };
}
