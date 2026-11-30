/**
 * The official race, live: the meeting at the post, shown as it is run and ridden by its owners.
 *
 * Unlike an exhibition, THIS race decides. It is built by the same `raceSetup` the result uses
 * (assets/race/official.js), from the seed fixed when the meeting went to post, so what a rider
 * sees with the orders given so far is exactly what `runRound` settles with those same orders.
 *
 * The object `prepareLive` returns holds traits and the seed: it stays where the state lives (the
 * server's memory, or the offline browser that owns the save). Only `runLive`'s answer, positions
 * and names, goes to a screen.
 */
import { liveField, postOf, traitsOf, CONDITION_LABELS } from "../engine.js";
import { appearanceFor } from "../phenotype.js";
import { runRace, ENGINE_VERSION, RACE_PARAMS } from "./causal.js";
import { raceSetup, COURSE_FOR, cleanInputs } from "./official.js";

/**
 * A field ready to be run live: `field` is [{ horse, stableId, stableName, tactic }], from one
 * room (a room's own meeting) or from many (the official league). `stableId` is whatever tells
 * the viewers apart: a stable id in a room, an account in the league.
 */
export function prepareField({ condition, seed, field, season = null, meeting = null }) {
  const course = COURSE_FOR[condition] ? condition : "classic";
  const runners = field.map((entry) => ({ id: entry.horse.id, traits: traitsOf(entry.horse.genome), tactic: entry.tactic }));
  const { keyOf } = raceSetup({ runners, condition: course, seed });
  const cards = field
    .map(({ horse, stableId, stableName, tactic }) => {
      const look = appearanceFor(horse);
      return {
        key: keyOf.get(horse.id),
        horseId: horse.id,
        stableId,
        name: horse.name,
        stable: stableName,
        tactic,
        coat: look.bodyColor,
        mane: look.maneColor,
        coatName: look.labelPt,
      };
    })
    .sort((a, b) => Number(a.key.slice(1)) - Number(b.key.slice(1)))
    .map((card, index) => ({ ...card, number: index + 1 }));
  return { condition: course, label: CONDITION_LABELS[course] ?? course, seed, runners, cards, season, meeting };
}

/** The meeting at the post, ready to be run again and again as orders arrive. Null if none. */
export function prepareLive(state) {
  const post = postOf(state);
  if (!post) return null;
  const field = liveField(state);
  if (field.map((entry) => `${entry.horse.id}:${entry.tactic}`).sort().join("|") !== post.field) return null;
  return prepareField({
    condition: state.condition,
    seed: post.seed,
    field: field.map(({ horse, stable, tactic }) => ({ horse, stableId: stable.id, stableName: stable.name, tactic })),
    season: post.season,
    meeting: post.meeting,
  });
}

/**
 * Run the meeting at the post with the orders given so far.
 *
 * @param prep    from prepareLive
 * @param rides   { [horseId]: [{ tick, order }] }
 * @param viewer  stable id of whoever is watching: its runners are "mine" and show their energy
 * @param rideKey the runner key the viewer rides (receipts are reported for it)
 */
export function runLive(prep, { rides = {}, viewer = null, rideKey = null } = {}) {
  const setup = raceSetup({ runners: prep.runners, condition: prep.condition, seed: prep.seed, rides });
  const result = runRace(setup.spec, { policies: setup.policies, inputs: setup.inputs, params: RACE_PARAMS });
  const mine = new Set(prep.cards.filter((card) => viewer && card.stableId === viewer).map((card) => card.key));
  const out = {
    kind: "official",
    engine: ENGINE_VERSION,
    params: RACE_PARAMS.version,
    condition: prep.condition,
    label: prep.label,
    season: prep.season,
    meeting: prep.meeting,
    distance: setup.spec.distance,
    going: setup.spec.going,
    tickHz: RACE_PARAMS.tickHz,
    snapshotEvery: RACE_PARAMS.snapshotEvery,
    runners: prep.cards.map(({ stableId, ...card }) => ({ ...card, mine: mine.has(card.key), ridden: Boolean(setup.ridden[card.horseId]) })),
    // positions only; the viewer's own runners also carry their energy, which a rider would feel
    frames: result.frames.map((frame) => ({
      t: frame.t,
      r: frame.r.map(([key, x, lane, , energy]) => (mine.has(key) ? [key, round2(x), round2(lane), round2(energy)] : [key, round2(x), round2(lane)])),
    })),
    placings: result.placings.map((p) => ({ key: p.key, position: p.position, time: round2(p.time) })),
    deadHeat: result.deadHeat,
    hash: result.hash,
  };
  if (rideKey && mine.has(rideKey)) {
    out.ride = {
      key: rideKey,
      receipts: result.receipts.filter((row) => row.key === rideKey && !row.bot).map((row) => ({ tick: row.tick, order: row.order, ok: row.ok, reason: row.reason ?? null })),
      cooldowns: { hold: RACE_PARAMS.orders.hold.cooldown, push: RACE_PARAMS.orders.push.cooldown, kick: RACE_PARAMS.orders.kick.cooldown, lane: RACE_PARAMS.laneChangeCooldown },
      kickMinEnergy: RACE_PARAMS.orders.kick.minEnergy,
    };
  }
  return out;
}

/**
 * What a screen may know of a race that is still being run: the frames up to `until` (the race's
 * own seconds), the runners that are already home, and the receipts of orders up to then. Not the
 * finish, not the hash, not how it would end. A rider decides with what is on the course, as on a
 * real one; nobody can read the result out of the answer.
 *
 * Once the last runner is home (`until` at or past the end) the whole race is given.
 */
export function liveWindow(race, until) {
  const end = Math.max(0, ...race.placings.map((p) => p.time), (race.frames.length * race.snapshotEvery) / race.tickHz);
  if (until >= end) return { ...race, complete: true };
  const dt = race.snapshotEvery / race.tickHz;
  const count = Math.max(1, Math.min(race.frames.length, Math.ceil(Math.max(0, until) / dt) + 1));
  const { hash, deadHeat, ...open } = race;
  const out = {
    ...open,
    complete: false,
    frames: race.frames.slice(0, count),
    // a runner that is home is home; its place among those home is known, the rest is not
    placings: race.placings.filter((p) => p.time <= until),
  };
  if (race.ride) {
    const tick = Math.floor(until * race.tickHz);
    out.ride = { ...race.ride, receipts: race.ride.receipts.filter((row) => row.tick <= tick) };
  }
  return out;
}

/** How long the race lasts in its own seconds, and how fast a live screen plays it. */
export function livePace(race) {
  // a race where somebody did not finish runs until its last frame
  const end = Math.max(0, ...race.placings.map((p) => p.time), (race.frames.length * race.snapshotEvery) / race.tickHz);
  // a sprint near real time, a staying race brought to about a minute: time to decide, not to wait
  return { end, speed: Math.max(1.1, Math.min(2.2, end / 70)) };
}

export { cleanInputs };

const round2 = (n) => Math.round(n * 100) / 100;
