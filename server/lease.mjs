/**
 * Leasing a horse for the official league (stage 2 of docs/MONETIZATION-PLAN.md).
 *
 * The owner of a registered horse offers it to be ridden by somebody else, naming the rider's
 * share of what it wins. Another player takes it for a week: from then on it is the rider who
 * enters it in meetings and rides it live. The entry fee and each prize are split between the
 * two at the share that was agreed when the horse was entered: who takes 40% of the prize pays
 * 40% of the fee. The horse stays in its
 * owner's yard and in its owner's stall, which the owner goes on paying.
 *
 * Nothing is paid to take a lease: each side risks its part of the entry fees, and the owner
 * gives the horse and its stall. So a player with no registered horse of her own has a way into the
 * league, and an owner with more horses than time has a way to have them run.
 *
 * Pure, like world.mjs and league.mjs: no clock, no disk, no randomness.
 */
import { refuse, certificateOf } from "./world.mjs";

export const SHARE_BAND = Object.freeze({ min: 20, max: 70 }); // the rider's share of a prize, in %
export const LEASE_DAYS = 7;
export const MAX_RIDING = 2;          // horses one account may hold on lease at a time
const DAY_MS = 86_400_000;

const leasesOf = (world) => world.leases ?? {};
/** The lease under which a horse is being ridden right now, or null. */
export function activeLease(world, horseId, now) {
  const lease = leasesOf(world)[horseId];
  return lease && lease.state === "taken" && lease.until > now ? lease : null;
}
const entered = (world, horseId) => (world.league?.meetings ?? []).some((m) => (m.state === "open" || m.state === "posted") && m.entries.some((e) => e.horseId === horseId));

/** The owner offers a registered horse, naming the rider's share of its prizes. */
export function offer(world, { userId, horseId, share, now }) {
  const stall = world.stalls.find((s) => s.horseId === horseId) ?? refuse("that horse is not registered", "registered");
  if (stall.userId !== userId) refuse("that is not your horse", "owner");
  if (stall.atFoot) refuse("a foal at foot has no stall to race from", "stall");
  if (!Number.isInteger(share) || share < SHARE_BAND.min || share > SHARE_BAND.max) refuse(`the rider's share is between ${SHARE_BAND.min} and ${SHARE_BAND.max} percent`, "band");
  const had = leasesOf(world)[horseId];
  if (had && (had.state === "offered" || had.until > now)) refuse("that horse is already on offer or leased", "leased");
  const next = structuredClone(world);
  (next.leases ??= {})[horseId] = { owner: userId, horseName: stall.horseName, share, state: "offered", at: now };
  return next;
}

/** Another player takes a horse on offer, for a week. */
export function take(world, { userId, horseId, now }) {
  const lease = leasesOf(world)[horseId];
  if (!lease || lease.state !== "offered") refuse("that horse is not on offer", "offer");
  if (lease.owner === userId) refuse("that is your own horse", "own");
  const stall = world.stalls.find((s) => s.horseId === horseId);
  if (!stall || stall.until <= now) refuse("that horse has no paid stall", "stall");
  if (Object.values(leasesOf(world)).filter((l) => l.state === "taken" && l.until > now && l.rider === userId).length >= MAX_RIDING) refuse(`an account rides at most ${MAX_RIDING} leased horses`, "limit");
  if (entered(world, horseId)) refuse("that horse is entered in a meeting; it can be taken after the race", "entered");
  const next = structuredClone(world);
  Object.assign(next.leases[horseId], { state: "taken", rider: userId, since: now, until: now + LEASE_DAYS * DAY_MS });
  return next;
}

/** Either side ends it (or the owner takes the offer back). Not while the horse is entered by its rider. */
export function end(world, { userId, horseId, now }) {
  const lease = leasesOf(world)[horseId] ?? refuse("that horse is not on offer or leased", "offer");
  if (lease.owner !== userId && lease.rider !== userId) refuse("that lease is not yours", "owner");
  if (lease.state === "taken" && lease.until > now && entered(world, horseId)) refuse("that horse is entered in a meeting; the lease can end after the race", "entered");
  const next = structuredClone(world);
  delete next.leases[horseId];
  return next;
}

/** Leases whose week is over are dropped. Returns the same world if there is none. */
export function sweep(world, now) {
  const over = Object.entries(leasesOf(world)).filter(([, lease]) => lease.state === "taken" && lease.until <= now).map(([id]) => id);
  if (!over.length) return world;
  const next = structuredClone(world);
  for (const id of over) delete next.leases[id];
  return next;
}

/**
 * What one player sees of the leases. `nameOf(userId)` gives a stable's public name;
 * `infoOf(horseId, ownerId)` what may be told of the horse (its class, its age), or null if it is gone.
 */
export function leaseView(world, userId, { now, nameOf = () => null, infoOf = () => ({}) } = {}) {
  const rows = Object.entries(leasesOf(world)).map(([horseId, lease]) => ({ horseId, lease, stall: world.stalls.find((s) => s.horseId === horseId) }));
  const record = (horseId) => world.league?.record?.[horseId] ?? { starts: 0, wins: 0, places: 0, earned: 0 };
  const told = ({ horseId, lease, stall }) => ({
    horseId,
    horse: lease.horseName,
    stable: nameOf(lease.owner) ?? "—",
    haras: world.haras.find((h) => h.id === stall?.harasId)?.name ?? "—",
    share: lease.share,
    stallPaid: Boolean(stall && stall.until > now),
    record: record(horseId),
    cert: certificateOf(world, horseId),
    trophies: (world.league?.trophies ?? []).filter((t) => t.horseId === horseId).length,
    ...(infoOf(horseId, lease.owner) ?? {}),
  });
  return {
    band: SHARE_BAND,
    days: LEASE_DAYS,
    max: MAX_RIDING,
    // on offer by others, with a stall paid: what can be taken now
    market: rows.filter((r) => r.lease.state === "offered" && r.lease.owner !== userId && r.stall && r.stall.until > now).map(told),
    // what this player rides
    riding: rows.filter((r) => r.lease.state === "taken" && r.lease.until > now && r.lease.rider === userId).map((r) => ({ ...told(r), until: r.lease.until })),
    // this player's own horses on offer or leased out
    mine: rows.filter((r) => r.lease.owner === userId && (r.lease.state === "offered" || r.lease.until > now)).map((r) => ({ horseId: r.horseId, horse: r.lease.horseName, share: r.lease.share, state: r.lease.state, rider: r.lease.state === "taken" ? nameOf(r.lease.rider) ?? "—" : null, until: r.lease.until ?? null })),
  };
}
