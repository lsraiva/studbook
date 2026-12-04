#!/usr/bin/env node
/**
 * Studbook server — the rules run here.
 *
 * The browser never owns the state: it sends an action and receives a view. Every action is
 * judged by the same engine module the tests use (assets/engine.js), so a client cannot invent
 * a horse, a price or a balance. Accounts, sessions and saves live here too, which is what makes
 * a stable reachable from any device.
 *
 *   node server/index.mjs            # serves the game AND the API on :8787
 *
 * Env: PORT, DATA_DIR, ALLOWED_ORIGINS, ACTION_LIMIT, ACTION_WINDOW_MS,
 *      AUTH_IP_LIMIT, LOGIN_FAIL_LIMIT, AUTH_WINDOW_MS, CODE_ATTEMPTS
 */
import { createServer } from "node:http";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomInt,
  scryptSync,
  sign,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { publicAsset, sendAsset } from "./public-files.mjs";
import { planRoomTransfer } from "./room-transfer.mjs";
import { writeJsonDurable, roomSnapshots, commitRoomTransfer, recoverRoomTransfers } from "./transfer-store.mjs";
import { createWindowLimiter, clientAddress, sameCode } from "./auth-guard.mjs";
import { prepareExhibition, runExhibition, cleanRide } from "../assets/race/exhibition.js";
import { prepareLive, prepareField, runLive, livePace, liveWindow, cleanInputs } from "../assets/race/live.js";
import { lookGenesOf, packLook, lookCode, isLookGenes } from "../assets/phenotype.js";
import * as World from "./world.mjs";
import * as League from "./league.mjs";
import * as Lease from "./lease.mjs";
import * as Custom from "./custom.mjs";

import {
  LOCI as LOCUS_ORDER,
  applyAction,
  archiveSire,
  scorePopulation,
  horseById,
  leagueAway,
  STALLION_MAX_AGE,
  MARE_MAX_AGE,
  meta,
  runRound,
  book,
  economyOf,
  openPost,
  postOf,
  canPost,
  liveField,
  setRaceEngine,
  setup,
  stableOf,
  validateAction,
  viewFor,
} from "../assets/engine.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
/** One source of truth for the release label: package.json. The commit comes from the image build
 * (COMMIT_SHA build arg → STUDBOOK_RELEASE_SHA); a build without it reports null, never a fake id. */
const RELEASE_VERSION = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const RELEASE_SHA = /^[0-9a-f]{7,40}$/.test(process.env.STUDBOOK_RELEASE_SHA ?? "") ? process.env.STUDBOOK_RELEASE_SHA : null;
const dataDir = process.env.DATA_DIR ?? join(here, "data");
const port = Number(process.env.PORT ?? 8787);
const maintenanceMode = process.env.STUDBOOK_MAINTENANCE === "1";
// F0-02: how official results are decided. Unset leaves every room as it is (legacy unless a room
// was switched before); "causal" or "legacy" applies to every room from its next meeting on.
const RACE_ENGINE = ["causal", "legacy"].includes(process.env.STUDBOOK_RACE_ENGINE) ? process.env.STUDBOOK_RACE_ENGINE : null;
const origins = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((o) => o.trim());
const ACTION_LIMIT = Number(process.env.ACTION_LIMIT ?? 40);
const ACTION_WINDOW_MS = Number(process.env.ACTION_WINDOW_MS ?? 10_000);
const SESSION_DAYS = Number(process.env.SESSION_DAYS ?? 30);
const MAX_BODY = 16 * 1024;
/** F1-06: every unauthenticated account endpoint shares one per-address budget; wrong passwords
 * are additionally counted per email, and a mailed code dies after a few wrong guesses. */
const AUTH_WINDOW_MS = Number(process.env.AUTH_WINDOW_MS ?? 15 * 60_000);
const AUTH_IP_LIMIT = Number(process.env.AUTH_IP_LIMIT ?? 60);
const LOGIN_FAIL_LIMIT = Number(process.env.LOGIN_FAIL_LIMIT ?? 5);
const CODE_ATTEMPTS = Number(process.env.CODE_ATTEMPTS ?? 5);
const authByAddress = createWindowLimiter({ limit: AUTH_IP_LIMIT, windowMs: AUTH_WINDOW_MS });
const loginFailures = createWindowLimiter({ limit: LOGIN_FAIL_LIMIT, windowMs: AUTH_WINDOW_MS });

/* ---------------------------------------------------------------- storage */

const users = new Map();   // id -> { id, email, salt, hash, createdAt }
const emails = new Map();  // email -> id
const sessions = new Map(); // token -> { userId, expiresAt }
const rooms = new Map();   // roomId -> { id, code, state, closesAt, version }
const mints = new Map();   // nullifier -> { roomId, horseId, owner, address, bornSeason, tokenId|null, status }
const userRoom = new Map(); // userId -> roomId
const traffic = new Map(); // userId -> number[] (action timestamps)
const roomLocks = new Set();
let storageFault = false;
function assertRoomsWritable(...ids) {
  if (storageFault) throw httpError(503, "storage recovery required; writes are paused", "storage");
  if (ids.some((id) => roomLocks.has(id))) throw httpError(409, "room transfer in progress; retry shortly", "busy");
}

const userFile = join(dataDir, "users.json");
const sessionFile = join(dataDir, "sessions.json");
const roomDir = join(dataDir, "rooms");
const transferDir = join(dataDir, "room-transfers");
/** A meeting closes on a clock, never on a click. Rooms with a second human are given longer. */
const MEETING_SECONDS = Number(process.env.MEETING_SECONDS ?? 43_200); // 12 h
const SOLO_SECONDS = Number(process.env.SOLO_SECONDS ?? 120);          // two minutes alone

async function writeJsonAtomic(path, value) {
  return writeJsonDurable(path, value);
}

async function loadAll() {
  if (WORLD_ON) {
    try {
      world = JSON.parse(await readFile(worldFile, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error; // a broken world file is not an empty world
      world = World.freshWorld();
    }
  }
  try {
    for (const row of JSON.parse(await readFile(mintFile, "utf8"))) {
      keptMints.set(row.nullifier, row);
      if (Number.isInteger(row.tokenId) && row.mintMode === "simulated") simulatedMints = Math.max(simulatedMints, row.tokenId);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error; // corruption is not "nothing was ever minted"
  }
  try {
    for (const user of JSON.parse(await readFile(userFile, "utf8"))) {
      users.set(user.id, user);
      emails.set(user.email, user.id);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error; // corruption is not an empty new game
  }
  try {
    const saved = JSON.parse(await readFile(sessionFile, "utf8"));
    for (const [token, session] of Object.entries(saved)) {
      if (session.expiresAt > Date.now()) sessions.set(token, session);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error; // corruption is not an empty new game
  }
  try {
    await mkdir(roomDir, { recursive: true });
  } catch {
    /* exists */
  }
  try {
    const files = await readdir(roomDir);
    const written = new Set(files.filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")));
    // A crash between writing the temp file and renaming it leaves only the temp: recover instead of
    // losing a room, because the alternative is a player who comes back with a fresh stable.
    const recover = files.filter((f) => {
      const match = f.match(/^(.*)\.json\.[0-9]+\.tmp$/);
      return match && !written.has(match[1]);
    });
    for (const file of files.filter((f) => f.endsWith(".json"))) {
      const room = JSON.parse(await readFile(join(roomDir, file), "utf8"));
      rooms.set(room.id, room);
      for (const player of room.state.players ?? []) userRoom.set(player, room.id);
    }
    for (const file of recover) {
      const room = JSON.parse(await readFile(join(roomDir, file), "utf8"));
      rooms.set(room.id, room);
      for (const player of room.state.players ?? []) userRoom.set(player, room.id);
      await writeJsonAtomic(join(roomDir, `${room.id}.json`), room);
      console.log("recovered room from a partial write:", room.id);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error; // corruption is not an empty new game
  }
}

/**
 * What has been done with a mint intent (a wallet bound to it, a token id, a receipt) is kept on
 * disk. The intents themselves are rebuilt from the rooms at start; without this file a restart
 * forgot every token id and handed the same simulated ids out again.
 */
const mintFile = join(dataDir, "mints.json");
const keptMints = new Map(); // nullifier -> { status, address, tokenId, txHash, mintMode }
async function persistMints() {
  const rows = [...mints.values()].filter((m) => m.status !== "unclaimed").map(({ nullifier, status, address, tokenId, txHash, mintMode }) => ({ nullifier, status, address, tokenId, txHash: txHash ?? null, mintMode: mintMode ?? null }));
  try {
    await writeJsonAtomic(mintFile, rows);
  } catch (error) {
    storageFault = true;
    console.error("mints write failed:", error.message);
    throw httpError(503, "save interrupted; writes paused pending recovery", "storage");
  }
}

/**
 * The world above the rooms (server/world.mjs): the test token, the haras, the registered horses.
 * Off unless STUDBOOK_WORLD=test. Kept in one file; every change is written before it is
 * acknowledged, one at a time.
 */
const WORLD_ON = process.env.STUDBOOK_WORLD === "test";
const worldFile = join(dataDir, "world.json");
let world = null;
let worldQueue = Promise.resolve();
/** Apply one change to the world: `change(world)` returns the next world, or throws a refusal. */
function worldChange(change) {
  const run = worldQueue.then(async () => {
    if (storageFault) throw httpError(503, "storage recovery required; writes are paused", "storage");
    let next;
    try {
      next = change(world);
    } catch (error) {
      if (error instanceof World.WorldError) throw httpError(error.code === "money" ? 400 : 409, error.message, error.code);
      throw error;
    }
    if (next === world) return world;
    const check = World.audit(next);
    if (!check.ok) { console.error("world audit failed:", JSON.stringify(check)); throw httpError(500, "the token accounts do not add up; nothing was changed", "audit"); }
    try {
      await writeJsonAtomic(worldFile, next);
    } catch (error) {
      storageFault = true;
      console.error("world write failed:", error.message);
      throw httpError(503, "save interrupted; writes paused pending recovery", "storage");
    }
    world = next;
    return world;
  });
  worldQueue = run.catch(() => {});
  return run;
}
const stableNameOf = (userId) => { const room = roomOf(userId); return room ? stableOf(room.state, userId)?.name ?? null : null; };
/**
 * The official league on this server: the card is kept topped up, a meeting whose entries have
 * closed goes to post with its field (the players' horses and, to fill it, the house's), is run
 * live on the server's clock exactly as a room's race is, and is settled from the race that was
 * ridden. A meeting found at the post after a restart is called off and every fee returned.
 */
const LEAGUE_EVERY_MS = Number(process.env.LEAGUE_EVERY_MS ?? 15 * 60_000);
const LEAGUE_CLOSE_MS = Number(process.env.LEAGUE_CLOSE_MS ?? 60_000);
const leagueOpts = { every: LEAGUE_EVERY_MS, closeBefore: LEAGUE_CLOSE_MS, ahead: 4 };
// the players' own races: how long one of their "minutes" is, and how long before the off entries close (shorter in tests)
const RACE_MINUTE_MS = Number(process.env.RACE_MINUTE_MS ?? 60_000);
const RACE_CLOSE_MS = Number(process.env.RACE_CLOSE_MS ?? Custom.CLOSE_BEFORE_MS);
const leagueLives = new Map();   // meeting id -> the race being run
const leagueDone = new Map();    // meeting id -> the race just run, for those who rode it
let leagueBusy = false;
const houseTag = (roomId) => `house:${roomId}`;
/** The horses of a meeting: each entrant's own, and the house's best fit for the class to fill the field. */
function leagueField(meeting) {
  const field = [];
  const scratched = [];
  const seen = new Set();
  for (const entry of meeting.entries) {
    // a leased horse lives in its owner's yard and runs under its rider's name
    const keeper = entry.ownerId ?? entry.userId;
    const room = roomOf(keeper);
    const stable = room ? stableOf(room.state, keeper) : null;
    const horse = stable?.horses.includes(entry.horseId) ? horseById(room.state, entry.horseId) : null;
    const stall = world.stalls.find((s) => s.horseId === entry.horseId);
    if (!horse || horse.retired || !stall || stall.until <= meeting.startsAt) { scratched.push(entry.userId); continue; }
    field.push({ horse, stableId: entry.userId, stableName: stableNameOf(entry.userId) ?? stable.name, tactic: (stable.tactics && stable.tactics[horse.id]) || "steady" });
    seen.add(horse.id);
  }
  // the house fills the field from the rivals of the entrants' own rooms, nearest the class first
  const [low, high] = League.classRange(meeting.class);
  const mid = Math.min(8.5, (low + Math.min(high, 9)) / 2);
  const pool = [];
  for (const userId of new Set(field.map((entry) => entry.stableId))) {
    const room = roomOf(userId);
    if (!room) continue;
    for (const stable of room.state.stables) {
      if (stable.player) continue;
      for (const id of stable.horses) {
        const horse = horseById(room.state, id);
        if (!horse || horse.retired || horse.age < 2 || seen.has(horse.id)) continue;
        seen.add(horse.id);
        const inClass = horse.value >= low && horse.value < high;
        pool.push({ horse, stableId: houseTag(room.id), stableName: stable.name, tactic: "steady", fit: (inClass ? 0 : 10) + Math.abs(horse.value - mid) });
      }
    }
  }
  pool.sort((a, b) => a.fit - b.fit || (a.horse.id < b.horse.id ? -1 : 1));
  for (const entry of pool) { if (field.length >= League.FIELD) break; field.push(entry); }
  return { field, scratched };
}
/** The horses of a race the players made: each entrant's own, and nobody else's. */
function raceField(race) {
  const field = [];
  const scratched = [];
  for (const entry of race.entries) {
    const room = roomOf(entry.userId);
    const stable = room ? stableOf(room.state, entry.userId) : null;
    const horse = stable?.horses.includes(entry.horseId) ? horseById(room.state, entry.horseId) : null;
    const stall = world.stalls.find((s) => s.horseId === entry.horseId);
    if (!horse || horse.retired || !stall || stall.until <= race.startsAt) { scratched.push(entry.userId); continue; }
    field.push({ horse, stableId: entry.userId, stableName: stableNameOf(entry.userId) ?? stable.name, tactic: (stable.tactics && stable.tactics[horse.id]) || "steady" });
  }
  return { field, scratched };
}
async function leagueTick(now) {
  if (!WORLD_ON || !world || leagueBusy || storageFault || maintenanceMode) return;
  leagueBusy = true;
  try {
    await worldChange((w) => League.ensureMeetings(w, now, leagueOpts));
    await worldChange((w) => Lease.sweep(w, now));
    await syncLeagueHorses(now);
    await worldChange((w) => League.closeMonth(w, now));
    for (const meeting of world.league.meetings) {
      // a meeting at the post that nobody is running: the server restarted, or the race failed
      if (meeting.state === "posted" && !leagueLives.has(meeting.id)) { await worldChange((w) => League.callOff(w, meeting.id)); continue; }
      if (meeting.state !== "open" || meeting.closesAt > now) continue;
      // more entries than a field holds: the meeting becomes as many races as it needs, and each
      // is taken to the post on a later pass of this loop
      if (meeting.entries.length > League.FIELD) { await worldChange((w) => League.divide(w, meeting.id)); continue; }
      const { field, scratched } = leagueField(meeting);
      for (const userId of scratched) await worldChange((w) => League.scratch(w, meeting.id, userId));
      const humans = field.filter((entry) => !String(entry.stableId).startsWith("house:")).length;
      if (!humans || field.length < 2) { await worldChange((w) => League.callOff(w, meeting.id)); continue; }
      const prep = prepareField({ condition: meeting.going, seed: randomBytes(16).toString("hex"), field });
      const auto = runLive(prep);
      const pace = livePace(auto);
      // the session exists before the meeting is marked at the post, so the tick above never calls it off
      leagueLives.set(meeting.id, { prep, startsAt: Math.max(meeting.startsAt, now + 1000), speed: LIVE_SPEED > 0 ? LIVE_SPEED : pace.speed, tickHz: auto.tickHz, rides: new Map(), version: 0, cache: { version: 0, views: new Map(), end: pace.end }, auto: auto.placings });
      try { await worldChange((w) => League.post(w, meeting.id)); } catch (error) { leagueLives.delete(meeting.id); throw error; }
    }
    // the races the players made (server/custom.mjs): only their own horses, no house in the field
    for (const race of world.custom?.races ?? []) {
      if (race.state === "posted" && !leagueLives.has(race.id)) { await worldChange((w) => Custom.callOff(w, race.id, "restart")); continue; }
      if (race.state !== "open" || race.closesAt > now) continue;
      const { field, scratched } = raceField(race);
      for (const userId of scratched) await worldChange((w) => Custom.scratch(w, race.id, userId));
      if (field.length < Math.max(Custom.MIN_RUNNERS, race.min)) { await worldChange((w) => Custom.post(w, race.id)); continue; }
      const prep = prepareField({ condition: race.going, seed: randomBytes(16).toString("hex"), field });
      const auto = runLive(prep);
      const pace = livePace(auto);
      leagueLives.set(race.id, { prep, startsAt: Math.max(race.startsAt, now + 1000), speed: LIVE_SPEED > 0 ? LIVE_SPEED : pace.speed, tickHz: auto.tickHz, rides: new Map(), version: 0, cache: { version: -1, views: new Map(), end: null }, auto, custom: true });
      try { await worldChange((w) => Custom.post(w, race.id)); } catch (error) { leagueLives.delete(race.id); throw error; }
      if (world.custom.races.find((r) => r.id === race.id)?.state !== "posted") leagueLives.delete(race.id);
    }
    for (const [meetingId, live] of leagueLives) {
      if (liveClock(live, now).elapsed < liveEnd(live) + 1.5) continue;
      const race = runLive(live.prep, { rides: ridesOf(live) });
      const cardOf = new Map(live.prep.cards.map((card) => [card.key, card]));
      const home = race.placings.map((p) => p.key);
      const order = [...home, ...live.prep.cards.map((card) => card.key).filter((key) => !home.includes(key))].map((key) => {
        const card = cardOf.get(key);
        return { horseId: card.horseId, userId: String(card.stableId).startsWith("house:") ? null : card.stableId, name: card.name };
      });
      try {
        await worldChange((w) => (live.custom ? Custom.settle(w, meetingId, { order, hash: race.hash, now }) : League.settle(w, meetingId, { order, hash: race.hash, now })));
        leagueDone.set(meetingId, { at: Date.now(), prep: live.prep, rides: live.rides, speed: live.speed, auto: live.auto, version: live.version });
      } catch (error) {
        console.error("league settle failed for", meetingId, error.message);
        await worldChange((w) => (live.custom ? Custom.callOff(w, meetingId) : League.callOff(w, meetingId))).catch(() => {});
      }
      leagueLives.delete(meetingId);
    }
    for (const [meetingId, done] of leagueDone) if (now - done.at > LIVE_RESULT_MS) leagueDone.delete(meetingId);
  } catch (error) {
    console.error("league tick:", error.message);
  } finally {
    leagueBusy = false;
  }
}
/** A league race as one player may see it now. In a league race a viewer is told apart by account. */
function leagueRaceFor(live, userId) {
  const rideKey = live.rides.get(userId)?.key ?? live.prep.cards.find((card) => card.stableId === userId)?.key ?? null;
  const cacheKey = `${userId}:${rideKey}`;
  if (live.cache.version !== live.version) live.cache = { version: live.version, views: new Map(), end: null };
  if (!live.cache.views.has(cacheKey)) {
    const race = runLive(live.prep, { rides: ridesOf(live), viewer: userId, rideKey });
    live.cache.views.set(cacheKey, race);
    live.cache.end = livePace(race).end;
  }
  return live.cache.views.get(cacheKey);
}
function leagueAnswer(asked, userId, now) {
  const meetingId = League.divisionFor(world, asked, userId);
  const live = leagueLives.get(meetingId);
  const publicRace = (race) => ({ ...race, runners: race.runners.map((runner) => ({ ...runner, horseId: undefined })) });
  if (live) {
    const clock = liveClock(live, now);
    const until = Math.max(0, clock.elapsed) + (LIVE_AHEAD_MS / 1000) * live.speed;
    const race = liveWindow(leagueRaceFor(live, userId), until);
    return {
      phase: now < live.startsAt ? "countdown" : "running",
      startsIn: Math.max(0, live.startsAt - now),
      elapsed: Math.round(clock.elapsed * 1000) / 1000,
      speed: live.speed,
      race: { ...publicRace(race), rev: live.version, ...(race.complete ? { autoPlace: autoPlaceOf(live, race) } : {}) },
    };
  }
  const done = leagueDone.get(meetingId);
  if (done) {
    done.views ??= new Map();
    if (!done.views.has(userId)) done.views.set(userId, runLive(done.prep, { rides: ridesOf(done), viewer: userId, rideKey: done.rides.get(userId)?.key ?? done.prep.cards.find((card) => card.stableId === userId)?.key ?? null }));
    const race = done.views.get(userId);
    return { phase: "finished", race: { ...publicRace(race), complete: true, rev: done.version, autoPlace: autoPlaceOf(done, race) }, speed: done.speed };
  }
  const meeting = world.league?.meetings.find((m) => m.id === meetingId) ?? world.custom?.races.find((r) => r.id === meetingId);
  if (!meeting) throw httpError(404, "no such meeting", "meeting");
  return { phase: "waiting", closesIn: Math.max(0, meeting.startsAt - now), countdown: 0, possible: meeting.state === "open", mine: meeting.entries.some((e) => e.userId === userId), state: meeting.state };
}

/** A horse in the yard of the account that keeps it, or null. */
function keptHorse(userId, horseId) {
  const room = roomOf(userId);
  const stable = room ? stableOf(room.state, userId) : null;
  return stable?.horses.includes(horseId) ? horseById(room.state, horseId) : null;
}
/** A horse's career in the League: its starts, its League age and how many starts it has left. */
function careerOf(horse, horseId) {
  const starts = world.league?.record?.[horseId]?.starts ?? 0;
  const applied = (world.registry ?? {})[horseId]?.yearsHome ?? 0;
  const limit = horse.sex === "M" ? STALLION_MAX_AGE : MARE_MAX_AGE;
  return { starts, applied, limit, age: League.leagueAge({ age: horse.age, starts, applied }), left: League.startsLeft({ age: horse.age, limit, starts, applied }) };
}
/**
 * Every registered horse is where the world says it is. With a paid stall, of racing age, with
 * starts left and not brought home by its owner, it is away at the League: out of its room's
 * time (assets/engine.js, leagueAway). Otherwise it is home, and the years it ran in the League
 * are written to its age as it arrives. A room at the post is left alone until its race is over,
 * and a horse entered in a meeting stays until that meeting is run.
 */
async function syncLeagueHorses(now) {
  if (!WORLD_ON || !world || storageFault) return;
  const entered = new Set([...(world.league?.meetings ?? []), ...(world.custom?.races ?? [])].filter((m) => m.state === "open" || m.state === "posted").flatMap((m) => m.entries.map((e) => e.horseId)));
  for (const stall of [...world.stalls]) {
    if (stall.atFoot) continue;
    const room = roomOf(stall.userId);
    const horse = room ? keptHorse(stall.userId, stall.horseId) : null;
    if (!horse) continue;
    const career = careerOf(horse, stall.horseId);
    const want = stall.until > now && !stall.home && horse.age >= 2 && !horse.retired && career.left > 0;
    if (want === Boolean(horse.away)) continue;
    if (room.state.post) continue;
    if (!want && entered.has(stall.horseId)) continue;
    try {
      if (want) leagueAway(room.state, stall.horseId, { away: true });
      else {
        const years = Math.max(0, League.yearsRun(career.starts) - career.applied);
        // the world notes the years first: if anything fails between the two, the horse is not aged twice
        if (years) await worldChange((w) => World.yearsHome(w, stall.horseId, career.applied + years));
        leagueAway(room.state, stall.horseId, { away: false, years });
      }
      room.version += 1;
      await persistRoom(room);
    } catch (error) {
      console.error("league sync:", stall.horseId, error.message);
    }
  }
}

/** What a player is sent of the world: the token and the haras, the league, and the class of each of her horses. */
function worldPayload(userId) {
  const now = Date.now();
  const room = roomOf(userId);
  const stable = room ? stableOf(room.state, userId) : null;
  const classes = Object.fromEntries((stable?.horses ?? []).map((id) => horseById(room.state, id)).filter((horse) => horse && !horse.retired && horse.age >= 2).map((horse) => [horse.id, League.classOf(horse.value)]));
  // a horse on offer or on lease is told by its class, age and sex: enough to choose, and no more
  const infoOf = (horseId, ownerId) => {
    const horse = keptHorse(ownerId, horseId);
    return horse && !horse.retired && horse.age >= 2 ? { class: League.classOf(horse.value), age: horse.age, sex: horse.sex } : null;
  };
  const leases = Lease.leaseView(world, userId, { now, nameOf: stableNameOf, infoOf });
  leases.market = leases.market.filter((row) => row.class);
  for (const row of leases.riding) if (row.class) classes[row.horseId] = row.class;
  const career = {};
  const tell = (ownerId, horseId) => {
    const horse = keptHorse(ownerId, horseId);
    if (horse) { const c = careerOf(horse, horseId); career[horseId] = { away: Boolean(horse.away), age: c.age, left: c.left, starts: c.starts }; }
  };
  for (const stall of world.stalls) if (stall.userId === userId && !stall.atFoot) tell(userId, stall.horseId);
  for (const [horseId, lease] of Object.entries(world.leases ?? {})) if (lease.rider === userId && lease.state === "taken") tell(lease.owner, horseId);
  // the card as it will be at the next tick, so a first look already shows the coming meetings
  const carded = League.ensureMeetings(world, now, leagueOpts);
  return { ...World.worldView(world, userId, { now, nameOf: stableNameOf }), leases, career, races: Custom.view(world, userId, { nameOf: stableNameOf }), startsPerYear: League.STARTS_PER_YEAR, league: { ...League.leagueView(carded, userId, { now, nameOf: stableNameOf }), every: LEAGUE_EVERY_MS, classes } };
}
function requireWorld() {
  if (!WORLD_ON || !world) throw httpError(404, "no such endpoint", "noworld");
}

const writeUsersFile = () => writeJsonAtomic(userFile, [...users.values()]);
/** Accounts are acknowledged only once durable. A failed write leaves memory ahead of disk,
 * so writes pause until an operator reconciles — the same rule rooms already follow. */
async function persistUsers() {
  try {
    await writeUsersFile();
  } catch (error) {
    storageFault = true;
    console.error("users write failed:", error.message);
    throw httpError(503, "save interrupted; writes paused pending recovery", "storage");
  }
}
/** Losing a session only means signing in again, so this stays best-effort — but it is logged. */
const persistSessions = () =>
  writeJsonAtomic(sessionFile, Object.fromEntries(sessions)).catch((error) => console.error("sessions write failed:", error.message));
const persistRoom = (room) => writeJsonAtomic(join(roomDir, `${room.id}.json`), room);

const newCode = () => randomBytes(3).toString("hex").toUpperCase();

/** A block of ids per room, derived from its id: stable across restarts, disjoint between rooms. */
const idBaseFor = (roomId) =>
  (parseInt(createHash("sha1").update(roomId).digest("hex").slice(0, 8), 16) % 1_000_000) * 10_000;

/**
 * The nullifier of a horse is its identity, not a counter: the same animal can be presented twice
 * and still produce one token. Rebuilding it from the state means it survives a restart.
 */
const nullifierOf = (room, horse) =>
  createHash("sha256")
    .update(`studbook:${horse.originRoomId ?? room.id}:${horse.id}:${horse.sire ?? 0}:${horse.dam ?? 0}:${horse.bornSeason ?? 0}`)
    .digest("hex");

const isAddress = (value) => /^0x[0-9a-fA-F]{40}$/.test(String(value ?? ""));

/**
 * Every horse a human owns gets one mint intent. Pending means the chain has not confirmed it;
 * unclaimed means the account has no wallet yet, so the animal is playable but not withdrawable.
 */
function issueMints(room) {
  const fresh = [];
  for (const stable of room.state.stables) {
    if (!stable.player) continue; // the house's own yards are not tokenized
    for (const horseId of stable.horses) {
      const horse = horseById(room.state, horseId);
      if (!horse) continue;
      const nullifier = nullifierOf(room, horse);
      if (mints.has(nullifier)) {
        // an intent written before looks were part of the token learns its look here
        const held = mints.get(nullifier);
        if (held.look === undefined) held.look = packLook(lookGenesOf(horse));
        continue;
      }
      const address = users.get(stable.player)?.wallet ?? null;
      const intent = {
        nullifier,
        roomId: room.id,
        horseId: horse.id,
        name: horse.name,
        owner: stable.player,
        address: isAddress(address) ? address : null,
        bornSeason: horse.bornSeason ?? 0,
        genome: packGenome(horse.genome),
        look: packLook(lookGenesOf(horse)), // coat, dilution, face marking, socks: 16 bits of the core word
        lineage: horse.lineage,
        sex: horse.sex === "F" ? 0 : 1,
        sireId: horse.sire ?? 0,
        damId: horse.dam ?? 0,
        tokenId: null,
        // "unclaimed" means the account has no wallet. With one, a horse that came later (a foal, a
        // purchase) is as claimable as those that were there when the wallet was bound: before 0.84
        // it stayed "unclaimed" for ever, asking for a wallet that was already there.
        status: isAddress(address) ? "pending" : "unclaimed",
      };
      // what was already done with this horse's token before the last restart
      const kept = keptMints.get(nullifier);
      if (kept) Object.assign(intent, { status: kept.status, address: kept.address ?? intent.address, tokenId: kept.tokenId ?? null, ...(kept.txHash ? { txHash: kept.txHash } : {}), ...(kept.mintMode ? { mintMode: kept.mintMode } : {}) });
      mints.set(nullifier, intent);
      fresh.push(intent);
    }
  }
  return fresh;
}

/** The genotype as the token stores it: 12 loci x 2 alleles x 2 bits, low bit first. */
function packGenome(genome) {
  let word = 0n;
  let bit = 0n;
  for (const locus of Object.keys(genome).sort((a, b) => LOCUS_ORDER.indexOf(a) - LOCUS_ORDER.indexOf(b))) {
    for (const allele of genome[locus]) {
      word |= BigInt(allele & 3) << bit;
      bit += 2n;
    }
  }
  return word.toString();
}

/** A seat in a room is a stable: the engine already knew how to add one mid-game. */
function openRoom(userId) {
  const id = `r${randomBytes(5).toString("hex")}`;
  const room = {
    id,
    code: newCode(),
    state: setup([userId], `room:${id}`, idBaseFor(id)),
    closesAt: Date.now() + SOLO_SECONDS * 1000,
    version: 1,
  };
  // a new room decides its races the way the server does from its first meeting, so it can be ridden live
  if (RACE_ENGINE) setRaceEngine(room.state, RACE_ENGINE);
  rooms.set(id, room);
  userRoom.set(userId, id);
  issueMints(room);
  return room;
}

function roomOf(userId) {
  const id = userRoom.get(userId);
  return id ? rooms.get(id) : null;
}

function humanSeats(room) {
  return (room.state.players ?? []).length;
}

/** Deadline: a room with one human runs fast, a league waits for the others. */
function rearm(room) {
  room.closesAt = Date.now() + (humanSeats(room) > 1 ? MEETING_SECONDS : SOLO_SECONDS) * 1000;
}

/* ---------------------------------------------------------------- accounts */

const hashPassword = (password, salt) => scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");

const newToken = () => randomBytes(32).toString("base64url");

/**
 * Mail without a mail provider. The code is always written to the server log; with DEV_MAIL=1 it is
 * also returned to the caller, which is what lets the test (and a local player) finish the flow.
 * Wiring a real sender means replacing this one function.
 */
function deliver(email, code, purpose) {
  console.log(`[mail:${purpose}] ${email} → ${code}`);
  return process.env.DEV_MAIL === "1" ? code : null;
}

const newCode6 = () => String(randomInt(100000, 999999));
const CODE_MINUTES = 15;

const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;

function createAccount(email, password) {
  if (!validEmail(email)) throw httpError(400, "that is not an email address", "email");
  if (typeof password !== "string" || password.length < 8) throw httpError(400, "a password is at least 8 characters", "password");
  if (emails.has(email)) throw httpError(409, "this email already has a stable", "taken");
  const id = `u${randomBytes(6).toString("hex")}`;
  const salt = randomBytes(16).toString("hex");
  const user = {
    id,
    email,
    salt,
    hash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
    verified: false,
    verifyCode: newCode6(),
    verifyExpires: Date.now() + CODE_MINUTES * 60_000,
  };
  users.set(id, user);
  emails.set(email, id);
  openRoom(id);
  return user;
}

/** Undo an account whose first save failed, so nothing unsaved is ever served as real. */
function forgetAccount(user) {
  const roomId = userRoom.get(user.id);
  users.delete(user.id);
  emails.delete(user.email);
  userRoom.delete(user.id);
  if (roomId) rooms.delete(roomId);
  for (const [nullifier, intent] of mints) if (intent.owner === user.id) mints.delete(nullifier);
}

const DUMMY_SALT = randomBytes(16).toString("hex");
function checkPassword(user, password) {
  if (!user) {
    hashPassword(String(password ?? ""), DUMMY_SALT); // same cost whether or not the email exists
    return false;
  }
  const attempt = Buffer.from(hashPassword(String(password ?? ""), user.salt), "hex");
  const known = Buffer.from(user.hash, "hex");
  return attempt.length === known.length && timingSafeEqual(attempt, known);
}

function openSession(user) {
  const token = newToken();
  sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_DAYS * 86_400_000 });
  persistSessions();
  return token;
}

/** Throws 429 when this address has spent its account-endpoint budget; otherwise spends one. */
function spendAuthBudget(req) {
  const key = `ip:${clientAddress(req)}`;
  const wait = authByAddress.retryAfter(key);
  if (wait) throw Object.assign(httpError(429, "too many attempts: wait a few minutes", "rate"), { retryAfter: wait });
  authByAddress.hit(key);
}

/** A mailed code survives CODE_ATTEMPTS wrong guesses, then must be requested again. */
function checkMailedCode(user, field, given) {
  const expires = field === "verifyCode" ? "verifyExpires" : "resetExpires";
  const attempts = field === "verifyCode" ? "verifyAttempts" : "resetAttempts";
  if (!user?.[field] || Date.now() > (user[expires] ?? 0)) return "expired";
  if (sameCode(given, user[field])) return "ok";
  user[attempts] = (user[attempts] ?? 0) + 1;
  if (user[attempts] >= CODE_ATTEMPTS) {
    user[field] = null;
    user[expires] = null;
    user[attempts] = 0;
    return "burned";
  }
  return "wrong";
}

/* ---------------------------------------------------------------- replies */

function httpError(status, message, code = "invalid") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function cors(req, res) {
  const origin = req.headers.origin ?? "";
  const allowed = origins.includes("*") ? origin || "*" : origins.find((o) => o === origin);
  if (!allowed) return;
  res.setHeader("access-control-allow-origin", allowed);
  res.setHeader("vary", "origin");
  res.setHeader("access-control-allow-headers", "content-type, authorization");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-max-age", "600");
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(payload);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw httpError(413, "request too large", "large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw httpError(400, "body is not JSON", "json");
  }
}

/* ---------------------------------------------------------------- the game */

/** The browser gets a view, never the state: this is the whole anti-cheat boundary. */
function frame(room, userId) {
  const stable = stableOf(room.state, userId);
  const seats = room.state.players ?? [];
  return {
    type: "state",
    status: "playing",
    seats: [...seats],
    you: userId,
    connected: seats.length,
    view: viewFor(room.state, userId),
    result: null,
    meta,
    version: room.version,
    account: {
      id: userId,
      email: users.get(userId)?.email ?? null,
      verified: Boolean(users.get(userId)?.verified),
    },
    cloud: true,
    // the shared world (test token, haras, league) is switched on for this server
    world: WORLD_ON,
    stable: Boolean(stable),
    // The room owns the clock. The player only owns what they enter.
    room: {
      id: room.id,
      code: room.code,
      seats: seats.length,
      closesAt: room.closesAt,
      // an official race is being run live (or about to be): when it starts, on the server's clock
      live: lives.has(room.id) ? { startsIn: Math.max(0, lives.get(room.id).startsAt - Date.now()) } : null,
      season: room.state.season,
      meeting: room.state.meeting ?? 1,
    },
  };
}

/**
 * Official races, live. When a meeting's clock runs out and a player with a runner is waiting for
 * the off, the meeting goes to post (the seed of its race is fixed and saved with the room) and
 * the race is run in real time: riders' orders are stamped against the server's clock, never the
 * client's, and when the last runner is home the meeting is settled from that seed with those
 * orders. With nobody waiting, a meeting is settled at once, as it always was.
 *
 * Memory only: after a restart a room found at the post is settled with no orders.
 */
const LIVE_COUNTDOWN_MS = Number(process.env.LIVE_COUNTDOWN_MS ?? 15_000); // from the post to the off
const LIVE_SPEED = Number(process.env.LIVE_SPEED ?? 0); // tests only: play the race faster than a screen would
const LIVE_WAIT_TTL_MS = 8_000;   // a waiting player asks again every second or two
const LIVE_AHEAD_MS = Number(process.env.LIVE_AHEAD_MS ?? 3_000); // how far ahead of now a screen is told the race
const LIVE_RESULT_MS = 120_000;   // how long the finished race stays available to those who rode it
const LIVE_LIMIT = 300;           // requests per minute: a poll a second, and the orders
const liveWaiting = new Map();    // user id -> last time they asked
const lives = new Map();          // room id -> the race being run
const liveResults = new Map();    // room id -> the race just run
const liveTraffic = new Map();
function liveLimit(userId) {
  const now = Date.now();
  const recent = (liveTraffic.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIVE_LIMIT) throw httpError(429, "too many actions: wait a moment", "rate");
  recent.push(now);
  liveTraffic.set(userId, recent);
}
/** Is a human with a runner in this field waiting for the off? */
function riderWaiting(room, now) {
  const field = liveField(room.state);
  return (room.state.players ?? []).some((userId) => {
    if (now - (liveWaiting.get(userId) ?? 0) > LIVE_WAIT_TTL_MS) return false;
    const stable = stableOf(room.state, userId);
    return Boolean(stable) && field.some((entry) => entry.stable.id === stable.id);
  });
}
const ridesOf = (live) => Object.fromEntries([...live.rides.values()].map((ride) => [ride.horseId, ride.inputs]));
/** The race's own seconds elapsed (negative before the off), and the tick that is being run now. */
function liveClock(live, now) {
  const elapsed = ((now - live.startsAt) / 1000) * live.speed;
  return { elapsed, tick: Math.max(0, Math.floor(elapsed * live.tickHz)) };
}
/** The race as it stands with the orders given so far, for one viewer. Run once per change. */
function liveRaceFor(live, state, userId) {
  const stable = stableOf(state, userId);
  const rideKey = live.rides.get(userId)?.key ?? live.prep.cards.find((card) => stable && card.stableId === stable.id)?.key ?? null;
  const cacheKey = `${userId}:${rideKey}`;
  if (live.cache.version !== live.version) live.cache = { version: live.version, views: new Map(), end: null };
  if (!live.cache.views.has(cacheKey)) {
    const race = runLive(live.prep, { rides: ridesOf(live), viewer: stable?.id ?? null, rideKey });
    live.cache.views.set(cacheKey, race);
    live.cache.end = livePace(race).end;
  }
  return live.cache.views.get(cacheKey);
}
function liveEnd(live) {
  if (live.cache.version !== live.version || live.cache.end === null) {
    live.cache = { version: live.version, views: new Map(), end: livePace(runLive(live.prep, { rides: ridesOf(live) })).end };
  }
  return live.cache.end;
}
/** Where the viewer's ridden runner finished with no rider at all: what the ride is measured against. */
function autoPlaceOf(live, race) {
  const key = race.ride?.key;
  return key ? live.auto.find((p) => p.key === key)?.position ?? null : null;
}
function liveAnswer(room, userId, now) {
  const live = lives.get(room.id);
  if (live) {
    const clock = liveClock(live, now);
    // The race is run whole on the server each time an order arrives, but a screen is told only
    // a few seconds of it ahead of now: enough to play it smoothly, not enough to read the finish.
    const until = Math.max(0, clock.elapsed) + (LIVE_AHEAD_MS / 1000) * live.speed;
    const race = liveWindow(liveRaceFor(live, room.state, userId), until);
    return {
      phase: now < live.startsAt ? "countdown" : "running",
      startsIn: Math.max(0, live.startsAt - now),
      elapsed: Math.round(clock.elapsed * 1000) / 1000,
      speed: live.speed,
      // which run of the race this is: it changes when any rider's order is taken
      race: { ...race, rev: live.version, ...(race.complete ? { autoPlace: autoPlaceOf(live, race) } : {}) },
    };
  }
  const done = liveResults.get(room.id);
  if (done && now - done.at < LIVE_RESULT_MS) {
    const stable = stableOf(room.state, userId);
    const rideKey = done.rides.get(userId)?.key ?? null;
    done.views ??= new Map();
    if (!done.views.has(userId)) done.views.set(userId, runLive(done.prep, { rides: ridesOf(done), viewer: stable?.id ?? null, rideKey }));
    const race = done.views.get(userId);
    return { phase: "finished", race: { ...race, complete: true, rev: done.version, autoPlace: autoPlaceOf(done, race) }, speed: done.speed, season: done.prep.season, meeting: done.prep.meeting };
  }
  const stable = stableOf(room.state, userId);
  const draft = RACE_ENGINE && room.state.raceEngine !== RACE_ENGINE ? null : room.state;
  return {
    phase: "waiting",
    closesIn: Math.max(0, room.closesAt - now),
    countdown: LIVE_COUNTDOWN_MS,
    possible: draft ? canPost(draft) : true,
    mine: Boolean(stable) && liveField(room.state).some((entry) => entry.stable.id === stable.id),
    season: room.state.season,
    meeting: room.state.meeting ?? 1,
  };
}

/** Exhibitions being ridden: user id -> { session, prep, at }. Memory only, one per player. */
const rides = new Map();
const RIDE_TTL_MS = 15 * 60 * 1000;
const RIDE_LIMIT = 90; // orders per minute: a ride is a few dozen presses at most
const rideTraffic = new Map();
function rideLimit(userId) {
  const now = Date.now();
  const recent = (rideTraffic.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= RIDE_LIMIT) throw httpError(429, "too many actions: wait a moment", "rate");
  recent.push(now);
  rideTraffic.set(userId, recent);
  // forget rides nobody came back to
  for (const [id, held] of rides) if (now - held.at > RIDE_TTL_MS) rides.delete(id);
}

function rateLimit(userId) {
  const now = Date.now();
  const recent = (traffic.get(userId) ?? []).filter((t) => now - t < ACTION_WINDOW_MS);
  if (recent.length >= ACTION_LIMIT) throw httpError(429, "too many actions: wait a moment", "rate");
  recent.push(now);
  traffic.set(userId, recent);
}

async function applyAuthoritative(userId, action) {
  const room = roomOf(userId);
  if (!room) throw httpError(404, "no room for this account", "noroom");
  assertRoomsWritable(room.id);
  if (!action || typeof action !== "object" || Array.isArray(action)) throw httpError(400, "an action is an object", "action");
  if (action.type === "startOver") {
    // an online stable is permanent: its horses, balance and pedigrees are never wiped
    throw httpError(400, "online your stable is permanent — starting over is only in the offline demo", "permanent");
  }
  if (["advance", "post", "openWindow", "closeWindow"].includes(action.type)) {
    throw httpError(400, "the meeting closes on the clock — enter your runners and wait", "clock");
  }
  const verdict = validateAction(room.state, userId, action);
  if (!verdict.ok) throw httpError(400, verdict.error ?? "invalid action", "refused");
  const updated = { ...room, state: applyAction(room.state, userId, action), version: room.version + 1 };
  roomLocks.add(room.id);
  try {
    await persistRoom(updated);
    rooms.set(room.id, updated);
    return updated;
  } catch {
    storageFault = true;
    throw httpError(503, "save interrupted; writes paused pending recovery", "storage");
  } finally { roomLocks.delete(room.id); }
}

/* ---------------------------------------------------------------- the market */

/** Every lot in every room, keyed by room and lot id. Built by reading the rooms, never cached. */
function catalogue() {
  const rows = [];
  for (const room of rooms.values()) {
    if (!humanSeats(room)) continue;
    for (const listing of room.state.listings ?? []) {
      const horse = listing.kind === "horse" ? horseById(room.state, listing.horseId) : null;
      const sire = listing.straw ? horseById(room.state, listing.straw.sire) : null;
      rows.push({
        key: `${room.id}:${listing.id}`,
        roomId: room.id,
        roomCode: room.code,
        listingId: listing.id,
        kind: listing.kind === "horse" ? "horse" : "covering",
        price: listing.price,
        season: listing.season,
        seller: listing.seller,
        sellerName: members(room).get(listing.seller) ?? "the house",
        horseName: horse?.name ?? (sire ? `${sire.name} covering` : "lot"),
        horseId: horse?.id ?? null,
        lineage: horse?.lineage ?? sire?.lineage ?? null,
        age: horse?.age ?? null,
        value: horse?.value ?? sire?.value ?? null,
        // an inherited look travels with the lot: what shows, never the genes
        lookId: (horse ?? sire)?.id ?? null,
        look: isLookGenes((horse ?? sire)?.look) ? lookCode((horse ?? sire).look) : null,
      });
    }
  }
  return rows.sort((a, b) => a.price - b.price);
}

/** Stable ids to the names a person reads. */
function members(room) {
  return new Map(room.state.stables.map((stable) => [stable.id, stable.name]));
}

/**
 * A sale across rooms. Two states change at once, which is exactly what the engine's own actions
 * cannot express — and exactly what a global market needs.
 */
async function buyAcrossRooms(buyerId, roomId, listingId) {
  const liveSeller = rooms.get(roomId);
  if (!liveSeller) throw httpError(404, "no such room", "room");
  const liveBuyer = roomOf(buyerId);
  if (!liveBuyer) throw httpError(404, "no room for this account", "noroom");
  assertRoomsWritable(liveSeller.id, liveBuyer.id);
  if (liveBuyer.id === liveSeller.id) throw httpError(400, "that lot is in your own room", "same");
  if (postOf(liveSeller.state) || postOf(liveBuyer.state)) throw httpError(409, "the race is being run — wait for the finish", "post");
  // Work on copies: the live rooms change only after the sale is journaled (F1-06).
  const sellerRoom = structuredClone(liveSeller);
  const buyerRoom = structuredClone(liveBuyer);

  const index = (sellerRoom.state.listings ?? []).findIndex((lot) => lot.id === listingId);
  if (index < 0) throw httpError(404, "that lot is gone", "lot");
  const listing = sellerRoom.state.listings[index];

  const buyer = stableOf(buyerRoom.state, buyerId);
  const seller = sellerRoom.state.stables.find((stable) => stable.id === listing.seller) ?? null;
  if (!buyer) throw httpError(409, "take a seat first", "noseat");
  if (seller && seller.player === buyerId) throw httpError(400, "that is your own lot", "own");
  if (buyer.guineas < listing.price) throw httpError(400, "not enough guineas", "money");

  const rake = Math.round(listing.price * 500 / 10_000); // the same 5% the in-room market charges

  if (listing.kind === "horse") {
    const horseIndex = sellerRoom.state.horses.findIndex((horse) => horse.id === listing.horseId);
    if (horseIndex < 0) throw httpError(409, "that horse has left the room", "horse");
    const [horse] = sellerRoom.state.horses.splice(horseIndex, 1);
    horse.owner = buyer.id;
    horse.listed = false;
    buyerRoom.state.horses.push(horse);
    buyer.horses.push(horse.id);
  } else {
    const straw = listing.straw;
    if (!straw) throw httpError(409, "that covering is gone", "straw");
    // The stallion stays in his room; what the straw needs of him comes with it. Without this the
    // buyer held a covering with no sire: it showed as "unknown" and no mare could be covered.
    const sire = horseById(sellerRoom.state, straw.sire);
    if (!sire) throw httpError(409, "that covering is gone", "straw");
    archiveSire(buyerRoom.state, sire);
    buyer.straws = [...(buyer.straws ?? []), { ...straw, id: `s${randStraw()}`, elite: Boolean(listing.select) }];
  }

  book(buyerRoom.state, buyer, -listing.price, "marketBuy");
  if (seller) {
    book(sellerRoom.state, seller, listing.price - rake, "marketSale");
    seller.tally = { ...(seller.tally ?? { wins: 0, bred: 0 }), sold: (seller.tally?.sold ?? 0) + 1 };
  }
  sellerRoom.state.listings.splice(index, 1);
  buyer.tally = { ...(buyer.tally ?? { wins: 0, bred: 0 }) };

  scorePopulation(sellerRoom.state);
  scorePopulation(buyerRoom.state);
  sellerRoom.version += 1;
  buyerRoom.version += 1;
  // Two rooms change together: the same durable journal as a room transfer is the commit point,
  // so a crash between the two room files is replayed on start instead of losing or doubling money.
  roomLocks.add(sellerRoom.id); roomLocks.add(buyerRoom.id);
  try {
    let committed;
    try {
      committed = await commitRoomTransfer({
        directory: transferDir, snapshots: [sellerRoom, buyerRoom], userId: buyerId, writeRoom: persistRoom,
        publish: (states) => { for (const room of states) rooms.set(room.id, room); },
      });
    } catch (error) {
      storageFault = true;
      console.error("sale journal failed:", error.message);
      throw httpError(503, "sale interrupted; writes paused pending recovery", "storage");
    }
    if (!committed.materialized) storageFault = true; // journaled: replayed on restart
  } finally {
    roomLocks.delete(sellerRoom.id); roomLocks.delete(buyerRoom.id);
  }
  return { roomId: sellerRoom.id, listingId, price: listing.price, rake, seller: seller?.id ?? null, buyer: buyer.id };
}

const randStraw = () => Math.floor(Math.random() * 1_000_000);

/**
 * Coverings bought between rooms before 0.81 came without their sire. Horse ids are unique
 * across rooms, so the sire is found where he stands (or in that room's archive) and his record
 * is added to the room that holds the straw. Returns the rooms that changed.
 */
function repairForeignStraws(all) {
  const changed = [];
  for (const room of all) {
    let touched = false;
    for (const stable of room.state.stables ?? []) {
      for (const straw of stable.straws ?? []) {
        if (!straw?.sire || horseById(room.state, straw.sire)) continue;
        for (const other of all) {
          if (other === room) continue;
          const sire = horseById(other.state, straw.sire);
          if (sire && archiveSire(room.state, sire)) { touched = true; break; }
        }
      }
    }
    if (touched) changed.push(room);
  }
  return changed;
}

/* ------------------------------------------------------------------ minting */

/**
 * MINT_MODE=simulated signs with a key generated at boot and never touches a chain: the whole
 * flow — wallet, intent, signature, confirmation — can be exercised today, and the same call path
 * switches to the relayer once MINT_MODE=chain and the Sepolia keys are in place.
 */
const MINT_MODE = process.env.MINT_MODE === "chain" ? "chain" : "simulated";
const minterKey = MINT_MODE === "simulated"
  ? generateKeyPairSync("ec", { namedCurve: "secp256k1" })
  : null;
const simulatedAddress = minterKey
  ? `0x${createHash("sha256").update(minterKey.publicKey.export({ type: "spki", format: "der" })).digest("hex").slice(-40)}`
  : (process.env.MINTER_ADDRESS ?? null);
let simulatedMints = 900_000;
let mintNonce = 0;

/** The bytes a mint signs: the animal, its parents and a nonce that never repeats. */
function mintPayload(intent, nonce) {
  return {
    nullifier: intent.nullifier,
    genome: intent.genome,
    lineage: intent.lineage,
    sex: intent.sex,
    bornSeason: intent.bornSeason,
    sireId: intent.sireId,
    damId: intent.damId,
    nonce,
  };
}

const digestOf = (payload) => createHash("sha256").update(JSON.stringify(payload)).digest();

function signPayload(payload) {
  if (MINT_MODE !== "simulated") {
    // the real relayer signs the same bytes with the Sepolia key; wired when MINT_MODE=chain
    throw httpError(501, "the chain relayer is not wired yet — set MINT_MODE=simulated to test", "mode");
  }
  return sign(null, digestOf(payload), minterKey.privateKey).toString("hex");
}

/* ---------------------------------------------------------------- routing */

async function serveStatic(req, res) {
  if (!["GET", "HEAD"].includes(req.method ?? "")) {
    return res.writeHead(405, { allow: "GET, HEAD" }).end();
  }
  const asset = await publicAsset(root, (req.url ?? "/").split("?")[0]);
  sendAsset(req, res, asset);
}

const bearer = (req) => {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
};

/**
 * A room with one human does not run while that human is away. Its clock used to run on for as
 * long as the machine was awake: horses aged, were retired and were sold to pay for a yard nobody
 * was looking at (rooms were found past season 150, half of them with an empty bank). Now a solo
 * room stops when its player has asked for nothing in ROOM_IDLE_MS, and starts a fresh meeting
 * clock when they come back. Rooms with several humans keep their appointments.
 */
const ROOM_IDLE_MS = Number(process.env.ROOM_IDLE_MS ?? 15 * 60 * 1000);
const lastSeen = new Map(); // user id -> the last time they asked for anything
const soloIdle = (room, now) => humanSeats(room) === 1 && now - (lastSeen.get(room.state.players[0]) ?? 0) > ROOM_IDLE_MS;
function touch(userId) {
  const now = Date.now();
  const room = roomOf(userId);
  // coming back to a room that stopped: the meeting they find gets a whole clock, not an expired one
  if (room && soloIdle(room, now) && room.closesAt < now && !lives.has(room.id) && !roomLocks.has(room.id)) rearm(room);
  lastSeen.set(userId, now);
  // the days this account played (days since 1970, the last ACTIVE_DAYS_KEPT of them): what
  // retention is measured from. Written once per account per day, in the background.
  const user = users.get(userId);
  const day = Math.floor(now / DAY_MS);
  if (user && !(user.days ?? []).includes(day)) {
    user.days = [...(user.days ?? []), day].slice(-ACTIVE_DAYS_KEPT);
    writeUsersFile().catch((error) => console.error("activity write failed:", error.message));
  }
}

/**
 * What the operator needs to see before anything is sold: who comes back, and whether the
 * currency drains or floods. Read on the machine only (see /api/metrics).
 *
 * Retention here is rolling: of the accounts opened at least N days ago, the share that played
 * on day N or later. Activity is recorded since 0.68, so older accounts read as not returned
 * until they play again.
 */
const DAY_MS = 86_400_000;
const ACTIVE_DAYS_KEPT = 120;
function metrics(now = Date.now()) {
  const today = Math.floor(now / DAY_MS);
  const accounts = [...users.values()];
  const active = (days) => accounts.filter((u) => (u.days ?? []).some((d) => today - d < days)).length;
  const retention = (n) => {
    const cohort = accounts.filter((u) => today - Math.floor(new Date(u.createdAt).getTime() / DAY_MS) >= n);
    const back = cohort.filter((u) => { const born = Math.floor(new Date(u.createdAt).getTime() / DAY_MS); return (u.days ?? []).some((d) => d - born >= n); });
    return { cohort: cohort.length, returned: back.length, rate: cohort.length ? Math.round((back.length / cohort.length) * 1000) / 1000 : null };
  };
  const economy = { stables: 0, sources: 0, sinks: 0, market: 0, byKind: {}, unbalanced: 0 };
  let humanStables = 0, broke = 0, guineas = 0;
  for (const room of rooms.values()) {
    for (const stable of room.state.stables) {
      if (!stable.player) continue;
      humanStables += 1;
      guineas += stable.guineas;
      if (stable.guineas < 15) broke += 1; // cannot pay one entry fee
    }
    const e = economyOf(room.state);
    economy.stables += e.stables; economy.sources += e.sources; economy.sinks += e.sinks; economy.market += e.market; economy.unbalanced += e.unbalanced;
    for (const [kind, amount] of Object.entries(e.byKind)) economy.byKind[kind] = Math.round((economy.byKind[kind] ?? 0) + amount);
  }
  return {
    at: new Date(now).toISOString(),
    accounts: { total: accounts.length, verified: accounts.filter((u) => u.verified).length, withWallet: accounts.filter((u) => u.wallet).length, activeToday: active(1), active7: active(7), active30: active(30) },
    retention: { d1: retention(1), d7: retention(7), d30: retention(30) },
    stables: { human: humanStables, broke, guineas: Math.round(guineas) },
    // since each stable's books were opened: what the house created and destroyed for players
    economy: { ...economy, sources: Math.round(economy.sources), sinks: Math.round(economy.sinks), market: Math.round(economy.market), sinksOverSources: economy.sources > 0 ? Math.round((economy.sinks / economy.sources) * 100) / 100 : null },
    // the test token: what the faucet gave, what was burned, where the rest is, and whether it adds up
    world: WORLD_ON && world ? { ...World.supply(world), haras: world.haras.length, harasOwned: world.haras.filter((h) => h.owner).length, stalls: world.stalls.length, audit: World.audit(world).ok } : null,
    // the League's day book: what was asked of it and what it gave (0.83). The plan's test for
    // leaving phase 1 reads here: starts run over starts asked, and meetings called off.
    league: WORLD_ON && world ? {
      today: League.report(world, now, 1), last7: League.report(world, now, 7), last30: League.report(world, now, 30),
      allTime: League.allTime(world),
      now: { registered: world.stalls.length, stallsPaid: world.stalls.filter((s) => s.until > now).length, entriesHeld: (world.league?.meetings ?? []).filter((m) => m.state === "open" || m.state === "posted").reduce((n, m) => n + m.entries.length, 0) },
    } : null,
    mints: { total: mints.size, minted: [...mints.values()].filter((m) => m.status === "minted").length, pending: [...mints.values()].filter((m) => m.status === "pending").length },
  };
}

function requireUser(req) {
  const token = bearer(req);
  const session = token ? sessions.get(token) : null;
  if (!session || session.expiresAt < Date.now()) throw httpError(401, "sign in again", "auth");
  const user = users.get(session.userId);
  if (!user) throw httpError(401, "sign in again", "auth");
  touch(user.id);
  return user;
}

const server = createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;

  if (!path.startsWith("/api/")) return serveStatic(req, res);
  if (maintenanceMode && req.method === "POST") return send(res, 503, { error: "maintenance: writes are temporarily paused", code: "maintenance" });
  if (storageFault && req.method === "POST") return send(res, 503, { error: "storage recovery required; writes are paused", code: "storage" });

  try {
    if (path === "/api/health" && req.method === "GET") {
      // The public answer says the game is up and which version runs. How many accounts exist,
      // the exact commit and the uptime are for the operator: only a request made on the
      // machine itself (loopback, not through the Fly edge) gets them — `fly ssh console` then
      // `wget -qO- localhost:PORT/api/health`.
      const publicHealth = { ok: true, game: meta.game, cloud: true, version: RELEASE_VERSION, maintenance: maintenanceMode };
      const onMachine = /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket?.remoteAddress ?? "") && !req.headers["fly-client-ip"];
      return send(res, 200, onMachine
        ? { ...publicHealth, accounts: users.size, revision: RELEASE_SHA, uptime: Math.round(process.uptime()) }
        : publicHealth);
    }

    // The operator's numbers: accounts, who comes back, the currency's balance. On the machine
    // only (`fly ssh console`, then `wget -qO- localhost:PORT/api/metrics`); elsewhere it does not exist.
    if (path === "/api/metrics" && req.method === "GET") {
      const onMachine = /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket?.remoteAddress ?? "") && !req.headers["fly-client-ip"];
      if (!onMachine) return send(res, 404, { error: "no such endpoint" });
      return send(res, 200, metrics());
    }

    if ((path === "/api/register" || path === "/api/login") && req.method === "POST") {
      spendAuthBudget(req);
      const body = await readBody(req);
      const email = String(body.email ?? "").trim().toLowerCase();
      if (path === "/api/register") {
        const user = createAccount(email, body.password);
        try {
          await writeUsersFile();
          await persistRoom(roomOf(user.id));
        } catch (error) {
          // Nothing was acknowledged yet: undo in memory and drop the account from disk again.
          forgetAccount(user);
          await writeUsersFile().catch((again) => {
            storageFault = true;
            console.error("users rollback failed:", again.message);
          });
          console.error("register write failed:", error.message);
          throw httpError(503, "could not save the new stable; try again shortly", "storage");
        }
        const token = openSession(user);
        const devCode = deliver(user.email, user.verifyCode, "verify");
        return send(res, 201, {
          token,
          user: { id: user.id, email: user.email, verified: false },
          devCode,
          state: frame(roomOf(user.id), user.id),
        });
      }
      const failKey = `email:${email}`;
      const wait = loginFailures.retryAfter(failKey);
      if (wait) throw Object.assign(httpError(429, "too many wrong passwords: wait a few minutes", "locked"), { retryAfter: wait });
      const id = emails.get(email);
      const user = id ? users.get(id) : null;
      if (!checkPassword(user, body.password)) {
        loginFailures.hit(failKey); // unknown emails count too, so the lockout reveals nothing
        throw httpError(401, "wrong email or password", "credentials");
      }
      loginFailures.clear(failKey);
      const token = openSession(user);
      return send(res, 200, { token, user: { id: user.id, email: user.email }, state: frame(roomOf(user.id) ?? openRoom(user.id), user.id) });
    }

    if (path === "/api/ranking" && req.method === "GET") {
      // Across every account: the table is public, the emails are not.
      const rows = [];
      for (const room of rooms.values()) {
        if (!humanSeats(room)) continue;
        for (const stable of room.state.stables) {
          const horses = (stable.horses ?? []).map((id) => horseById(room.state, id)).filter(Boolean);
          rows.push({
            stable: stable.name,
            household: stable.id.startsWith("ai"),
            wins: horses.reduce((n, horse) => n + (horse.wins ?? 0), 0),
            prizes: Math.round(horses.reduce((n, horse) => n + (horse.earnings ?? 0), 0)),
            horses: horses.length,
            account: stable.player ? `#${stable.player.slice(-4)}` : null,
          });
        }
      }
      rows.sort((a, b) => b.prizes - a.prizes || b.wins - a.wins);
      return send(res, 200, { ranking: rows.slice(0, 20), accounts: users.size });
    }

    if (path === "/api/verify" && req.method === "POST") {
      spendAuthBudget(req);
      const user = requireUser(req);
      const body = await readBody(req);
      const code = String(body.code ?? "").trim();
      const outcome = checkMailedCode(user, "verifyCode", code);
      if (outcome === "expired") throw httpError(400, "the code has expired — ask for another", "expired");
      if (outcome !== "ok") {
        await persistUsers(); // the attempt counter must survive a restart
        if (outcome === "burned") throw httpError(400, "too many wrong codes — ask for another", "expired");
        throw httpError(400, "that is not the code", "code");
      }
      user.verifyAttempts = 0;
      user.verified = true;
      user.verifyCode = null;
      user.verifyExpires = null;
      await persistUsers();
      return send(res, 200, { verified: true, user: { id: user.id, email: user.email, verified: true } });
    }

    if (path === "/api/recover" && req.method === "POST") {
      spendAuthBudget(req);
      const body = await readBody(req);
      const email = String(body.email ?? "").trim().toLowerCase();
      const user = users.get(emails.get(email));
      // Never say whether an account exists: the answer is the same either way.
      let devCode = null;
      if (user) {
        user.resetCode = newCode6();
        user.resetExpires = Date.now() + CODE_MINUTES * 60_000;
        user.resetAttempts = 0;
        await persistUsers();
        devCode = deliver(email, user.resetCode, "reset");
      }
      return send(res, 200, { sent: true, devCode });
    }

    if (path === "/api/reset" && req.method === "POST") {
      spendAuthBudget(req);
      const body = await readBody(req);
      const email = String(body.email ?? "").trim().toLowerCase();
      const user = users.get(emails.get(email));
      const code = String(body.code ?? "").trim();
      const password = String(body.password ?? "");
      if (password.length < 8) throw httpError(400, "a password is at least 8 characters", "password");
      const outcome = user ? checkMailedCode(user, "resetCode", code) : "expired";
      if (outcome !== "ok") {
        if (outcome === "wrong" || outcome === "burned") await persistUsers();
        throw httpError(400, "that code is not valid for this address", "code");
      }
      user.resetAttempts = 0;
      loginFailures.clear(`email:${email}`);
      user.salt = randomBytes(16).toString("hex");
      user.hash = hashPassword(password, user.salt);
      user.resetCode = null;
      user.resetExpires = null;
      await persistUsers();
      // Every old session dies with the old password.
      for (const [token, session] of sessions) {
        if (session.userId === user.id) sessions.delete(token);
      }
      persistSessions();
      const token = openSession(user);
      return send(res, 200, { token, user: { id: user.id, email: user.email } });
    }

    // Change the password while signed in: the current one is asked for, and every other session
    // of the account ends. (Changing the e-mail waits for real mail: it needs a code sent to the new address.)
    if (path === "/api/password" && req.method === "POST") {
      spendAuthBudget(req);
      const user = requireUser(req);
      const body = await readBody(req);
      const current = String(body.current ?? "");
      const next = String(body.next ?? "");
      const failKey = `password:${user.id}`;
      const wait = loginFailures.retryAfter(failKey);
      if (wait) throw Object.assign(httpError(429, "too many wrong passwords: wait a few minutes", "locked"), { retryAfter: wait });
      if (!checkPassword(user, current)) { loginFailures.hit(failKey); throw httpError(401, "the current password is wrong", "credentials"); }
      if (next.length < 8) throw httpError(400, "a password is at least 8 characters", "password");
      if (next === current) throw httpError(400, "the new password is the same as the current one", "same");
      loginFailures.clear(failKey);
      user.salt = randomBytes(16).toString("hex");
      user.hash = hashPassword(next, user.salt);
      await persistUsers();
      const mine = bearer(req);
      let ended = 0;
      for (const [token, session] of sessions) {
        if (session.userId === user.id && token !== mine) { sessions.delete(token); ended += 1; }
      }
      persistSessions();
      return send(res, 200, { ok: true, sessionsEnded: ended });
    }

    if (path === "/api/me" && req.method === "GET") {
      const user = requireUser(req);
      const room = roomOf(user.id);
      if (!room) throw httpError(409, "no stable linked to this account; sign in again to initialize it", "noroom");
      return send(res, 200, {
        user: { id: user.id, email: user.email, verified: Boolean(user.verified) },
        state: frame(room, user.id),
      });
    }

    if (path === "/api/action" && req.method === "POST") {
      const user = requireUser(req);
      rateLimit(user.id);
      const body = await readBody(req);
      const room = await applyAuthoritative(user.id, body.action);
      return send(res, 200, { state: frame(room, user.id) });
    }

    if (path === "/api/wallet" && req.method === "POST") {
      const user = requireUser(req);
      const body = await readBody(req);
      assertRoomsWritable(userRoom.get(user.id));
      const address = String(body.address ?? "").trim();
      if (!isAddress(address)) throw httpError(400, "that is not an address", "address");
      // A mint already signed for the old address would land on the wrong wallet.
      const inFlight = [...mints.values()].some((m) => m.owner === user.id && m.status === "pending");
      if (user.wallet && user.wallet !== address && inFlight) {
        throw httpError(409, "a mint is in flight — wait for it before changing the address", "inflight");
      }
      user.wallet = address;
      await persistUsers();
      // whatever was unclaimed for this account becomes claimable now
      for (const intent of mints.values()) {
        if (intent.owner === user.id && !intent.address) {
          intent.address = address;
          intent.status = "pending";
        }
      }
      await persistMints();
      return send(res, 200, { wallet: address });
    }

    if (path === "/api/minter" && req.method === "GET") {
      return send(res, 200, {
        mode: MINT_MODE,
        address: simulatedAddress,
        publicKey:
          MINT_MODE === "simulated"
            ? minterKey.publicKey.export({ type: "spki", format: "pem" }).toString()
            : null,
        note:
          MINT_MODE === "simulated"
            ? "simulated: signatures are real ECDSA, nothing is broadcast, no chain involved"
            : "chain: set the Sepolia keys before minting",
      });
    }

    if (path === "/api/mints/sign" && req.method === "POST") {
      const user = requireUser(req);
      rateLimit(user.id);
      const body = await readBody(req);
      const nullifier = String(body.nullifier ?? "");
      const intent = mints.get(nullifier);
      assertRoomsWritable(userRoom.get(user.id));
      if (!intent || intent.owner !== user.id) throw httpError(404, "no such mint", "mint");
      if (intent.status === "minted") throw httpError(409, "that horse is already on chain", "done");
      if (!intent.address) throw httpError(409, "bind a wallet first", "unclaimed");
      const nonce = ++mintNonce;
      const payload = mintPayload(intent, nonce);
      const signature = signPayload(payload);
      intent.signature = signature;
      intent.payload = payload;
      intent.signedAt = new Date().toISOString();
      return send(res, 200, { mode: MINT_MODE, payload, signature, minter: simulatedAddress });
    }

    if (path === "/api/mints" && req.method === "GET") {
      const user = requireUser(req);
      // a horse bought since the room last turned has its intent when the list is asked for, not a meeting later
      const home = roomOf(user.id);
      if (home) issueMints(home);
      const mine = [...mints.values()].filter((intent) => intent.owner === user.id);
      return send(res, 200, {
        mints: mine,
        pending: mine.filter((intent) => intent.status === "pending").length,
        minted: mine.filter((intent) => intent.status === "minted").length,
      });
    }

    if (path === "/api/mints/confirm" && req.method === "POST") {
      const user = requireUser(req);
      const body = await readBody(req);
      const nullifier = String(body.nullifier ?? "");
      let tokenId = Number(body.tokenId);
      const intent = mints.get(nullifier);
      assertRoomsWritable(userRoom.get(user.id));
      if (!intent || intent.owner !== user.id) throw httpError(404, "no such mint", "mint");
      if (intent.status === "minted") throw httpError(409, "that horse is already on chain", "done");
      if (!intent.address) throw httpError(409, "bind a wallet first", "unclaimed");
      if (MINT_MODE === "simulated" && (!Number.isInteger(tokenId) || tokenId <= 0)) {
        tokenId = ++simulatedMints; // the chain would return this from the receipt
        intent.txHash = `sim:${createHash("sha256").update(intent.nullifier + tokenId).digest("hex").slice(0, 40)}`;
      } else if (!Number.isInteger(tokenId) || tokenId <= 0) {
        throw httpError(400, "a token id is required", "token");
      }
      intent.tokenId = tokenId;
      intent.status = "minted";
      intent.mintMode = MINT_MODE;
      await persistMints();
      return send(res, 200, { mint: intent });
    }

    if (path === "/api/market" && req.method === "GET") {
      const rows = catalogue();
      return send(res, 200, { lots: rows, rooms: new Set(rows.map((row) => row.roomCode)).size });
    }

    if (path === "/api/market/buy" && req.method === "POST") {
      const user = requireUser(req);
      rateLimit(user.id);
      const body = await readBody(req);
      const roomId = String(body.roomId ?? "");
      const listingId = String(body.listingId ?? "");
      const sale = await buyAcrossRooms(user.id, roomId, listingId);
      return send(res, 200, { sale, state: frame(roomOf(user.id), user.id) });
    }

    // An exhibition: the declared field run through the causal engine, positions only. It reads
    // the room and writes nothing, so it stays available in maintenance; a fresh seed each time.
    if (path === "/api/race/exhibition" && req.method === "GET") {
      const user = requireUser(req);
      rateLimit(user.id);
      const room = roomOf(user.id);
      if (!room) throw httpError(404, "no room for this account", "noroom");
      const prep = prepareExhibition(room.state, { seed: randomBytes(16).toString("hex"), mine: stableOf(room.state, user.id)?.id ?? "-" });
      if (!prep) throw httpError(409, "declare at least two runners first", "field");
      // The field as it stood is kept in memory for a while, so the player can ride it: each
      // order re-runs this same race. It holds traits, so it never leaves the server.
      const session = randomBytes(8).toString("hex");
      rides.set(user.id, { session, prep, at: Date.now() });
      return send(res, 200, { race: { ...runExhibition(prep), session } });
    }

    // Riding the exhibition: the caller's own runner takes these orders and the same race is
    // run again. Reads memory only and writes nothing: no result, money or record changes.
    if (path === "/api/race/ride" && req.method === "POST") {
      const user = requireUser(req);
      rideLimit(user.id);
      const body = await readBody(req);
      const held = rides.get(user.id);
      if (!held || held.session !== body.session || Date.now() - held.at > RIDE_TTL_MS) {
        throw httpError(409, "that race is over — open the live race again", "ride");
      }
      const ride = cleanRide(held.prep, { key: body.key, inputs: body.inputs });
      if (!ride) throw httpError(400, "you can only ride your own runner", "ride");
      return send(res, 200, { race: { ...runExhibition(held.prep, { ride }), session: held.session } });
    }

    // Waiting for the off, and watching the official race once it is. Asking is what says "I am
    // here": a meeting goes to post only if a player with a runner asked in the last few seconds.
    if (path === "/api/race/live" && req.method === "GET") {
      const user = requireUser(req);
      liveLimit(user.id);
      const room = roomOf(user.id);
      if (!room) throw httpError(404, "no room for this account", "noroom");
      const now = Date.now();
      liveWaiting.set(user.id, now);
      return send(res, 200, liveAnswer(room, user.id, now));
    }

    // An order in the official race. The server decides when it was given: an order can only
    // take effect from the tick being run now, never earlier, and each rider rides one runner.
    if (path === "/api/race/live/order" && req.method === "POST") {
      const user = requireUser(req);
      liveLimit(user.id);
      const body = await readBody(req);
      const room = roomOf(user.id);
      if (!room) throw httpError(404, "no room for this account", "noroom");
      const live = lives.get(room.id);
      const now = Date.now();
      if (!live) throw httpError(409, "that race is over", "ride");
      const stable = stableOf(room.state, user.id);
      const cards = live.prep.cards.filter((card) => stable && card.stableId === stable.id);
      const held = live.rides.get(user.id);
      const card = held ? cards.find((row) => row.key === held.key) : cards.find((row) => row.key === body.key) ?? cards[0];
      if (!card) throw httpError(400, "you can only ride your own runner", "ride");
      const ride = held ?? { key: card.key, horseId: card.horseId, inputs: [] };
      const clock = liveClock(live, now);
      const last = ride.inputs.length ? ride.inputs[ride.inputs.length - 1].tick : -1;
      const ahead = clock.tick + Math.ceil((LIVE_AHEAD_MS / 1000) * live.speed * live.tickHz); // nobody orders further ahead than a screen is shown
      // An order that arrives a moment late (the network, a busy phone) is given now, not lost:
      // it takes effect at the tick being run. It can never take effect earlier than that.
      const behind = clock.tick - Math.ceil(3 * live.speed * live.tickHz);
      const fresh = cleanInputs(body.inputs)
        .filter((row) => row.tick > last && row.tick >= behind && row.tick <= ahead)
        .map((row) => ({ tick: Math.max(row.tick, clock.tick + 1), order: row.order }));
      if (fresh.length && now >= live.startsAt) {
        ride.inputs = cleanInputs([...ride.inputs, ...fresh]);
        live.rides.set(user.id, ride);
        live.version += 1;
      }
      liveWaiting.set(user.id, now);
      return send(res, 200, liveAnswer(room, user.id, now));
    }

    // The world: the test token, the haras and the horses registered for the league.
    if (path === "/api/world" && req.method === "GET") {
      requireWorld();
      const user = requireUser(req);
      const room = roomOf(user.id);
      const stable = room ? stableOf(room.state, user.id) : null;
      // a registered horse that is no longer this player's (sold, lost) gives up its stall
      const gone = world.stalls.filter((s) => s.userId === user.id && !(stable?.horses ?? []).includes(s.horseId)).map((s) => s.horseId);
      if (gone.length) await worldChange((w) => World.forget(w, gone));
      // the foals of mares whose breeding care was paid are registered as they are found
      for (const [damId, care] of Object.entries(world.care ?? {})) {
        if (care.userId !== user.id) continue;
        const foals = (stable?.horses ?? []).map((id) => horseById(room.state, id)).filter((horse) => horse && horse.dam === damId && (horse.bornSeason ?? 0) > (care.season ?? 0) && !world.stalls.some((s) => s.horseId === horse.id));
        const born = foals.filter((foal) => !(world.registry ?? {})[foal.id]);
        if (born.length) await worldChange((w) => World.bornRegistered(w, { userId: user.id, damId, foals: born.map((foal) => ({ id: foal.id, name: foal.name })), now: Date.now() }));
      }
      return send(res, 200, { world: worldPayload(user.id) });
    }
    // The league race, live: waiting for the off, the race in windows, and the finish.
    if (path === "/api/league/live" && req.method === "GET") {
      requireWorld();
      const user = requireUser(req);
      liveLimit(user.id);
      return send(res, 200, leagueAnswer(String(url.searchParams.get("meeting") ?? ""), user.id, Date.now()));
    }
    // An order in a league race: stamped by the server's clock, for the rider's own runner only.
    if (path === "/api/league/live/order" && req.method === "POST") {
      requireWorld();
      const user = requireUser(req);
      liveLimit(user.id);
      const body = await readBody(req);
      const meetingId = League.divisionFor(world, String(body.meeting ?? ""), user.id);
      const live = leagueLives.get(meetingId);
      const now = Date.now();
      if (!live) throw httpError(409, "that race is over", "ride");
      const card = live.prep.cards.find((row) => row.stableId === user.id);
      if (!card) throw httpError(400, "you can only ride your own runner", "ride");
      const ride = live.rides.get(user.id) ?? { key: card.key, horseId: card.horseId, inputs: [] };
      const clock = liveClock(live, now);
      const last = ride.inputs.length ? ride.inputs[ride.inputs.length - 1].tick : -1;
      const ahead = clock.tick + Math.ceil((LIVE_AHEAD_MS / 1000) * live.speed * live.tickHz);
      const behind = clock.tick - Math.ceil(3 * live.speed * live.tickHz);
      const fresh = cleanInputs(body.inputs)
        .filter((row) => row.tick > last && row.tick >= behind && row.tick <= ahead)
        .map((row) => ({ tick: Math.max(row.tick, clock.tick + 1), order: row.order }));
      if (fresh.length && now >= live.startsAt) {
        ride.inputs = cleanInputs([...ride.inputs, ...fresh]);
        live.rides.set(user.id, ride);
        live.version += 1;
      }
      return send(res, 200, leagueAnswer(meetingId, user.id, now));
    }
    if (path.startsWith("/api/world/") && req.method === "POST") {
      requireWorld();
      const user = requireUser(req);
      rateLimit(user.id);
      const body = await readBody(req);
      const now = Date.now();
      const what = path.slice("/api/world/".length);
      if (what === "grant") await worldChange((w) => World.grant(w, user.id));
      else if (what === "haras/buy") await worldChange((w) => World.buyHaras(w, user.id, String(body.harasId ?? "")));
      else if (what === "haras/rent") await worldChange((w) => World.setRent(w, user.id, String(body.harasId ?? ""), Number(body.rent)));
      else if (what === "haras/cert") await worldChange((w) => World.setCert(w, user.id, String(body.harasId ?? ""), Number(body.fee)));
      else if (what === "haras/care") await worldChange((w) => World.setCare(w, user.id, String(body.harasId ?? ""), Number(body.fee)));
      else if (what === "haras/name") await worldChange((w) => World.nameHaras(w, user.id, String(body.harasId ?? ""), body.name));
      else if (what === "register") {
        const room = roomOf(user.id);
        const stable = room ? stableOf(room.state, user.id) : null;
        const horse = stable?.horses.includes(String(body.horseId)) ? horseById(room.state, String(body.horseId)) : null;
        if (!horse) throw httpError(400, "that is not your horse", "owner");
        if (horse.retired) throw httpError(400, "a retired horse cannot be registered for the league", "retired");
        await worldChange((w) => World.registerHorse(w, { userId: user.id, horseId: horse.id, horseName: horse.name, harasId: String(body.harasId ?? ""), now }));
      } else if (what === "certify") {
        const horse = keptHorse(user.id, String(body.horseId ?? ""));
        if (!horse) throw httpError(400, "that is not your horse", "owner");
        if (horse.retired || horse.age < 2) throw httpError(400, "that horse is not of an age to race", "age");
        // the sheet is read from the horse as it is today: its rating, and the three courses it is best over
        const courses = Object.entries(horse.conditions ?? {}).filter(([going]) => League.GOINGS.includes(going)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([going, score]) => ({ going, score: Math.round(score * 100) / 100 }));
        const sheet = { value: Math.round(horse.value * 100) / 100, class: League.classOf(horse.value), age: horse.age, courses };
        await worldChange((w) => World.certify(w, { userId: user.id, horseId: horse.id, sheet, now }));
      } else if (what === "care") {
        const room = roomOf(user.id);
        const stable = room ? stableOf(room.state, user.id) : null;
        const mare = stable?.horses.includes(String(body.horseId)) ? horseById(room.state, String(body.horseId)) : null;
        if (!mare) throw httpError(400, "that is not your horse", "owner");
        if (mare.sex !== "F" || mare.retired) throw httpError(400, "breeding care is for a mare that can be covered", "mare");
        await worldChange((w) => World.payCare(w, { userId: user.id, horseId: mare.id, season: room.state.season, now }));
      } else if (what === "renew") await worldChange((w) => World.renewStall(w, { userId: user.id, horseId: String(body.horseId ?? ""), now }));
      else if (what === "move") await worldChange((w) => World.moveStall(w, { userId: user.id, horseId: String(body.horseId ?? ""), harasId: String(body.harasId ?? ""), now }));
      else if (what === "league/home" || what === "league/away") await worldChange((w) => World.setHome(w, { userId: user.id, horseId: String(body.horseId ?? ""), home: what === "league/home" }));
      else if (what === "league/enter") {
        const id = String(body.horseId ?? "");
        const lease = Lease.activeLease(world, id, now);
        const horse = keptHorse(user.id, id) ?? (lease?.rider === user.id ? keptHorse(lease.owner, id) : null);
        if (!horse) throw httpError(400, "that is not your horse", "owner");
        if (horse.retired || horse.age < 2) throw httpError(400, "that horse is not of an age to race", "age");
        // the card a player was shown may be a tick ahead of the one on disk: put it there first
        await worldChange((w) => League.ensureMeetings(w, now, leagueOpts));
        await syncLeagueHorses(now);
        await worldChange((w) => League.enter(w, { userId: user.id, horseId: horse.id, value: horse.value, meetingId: String(body.meetingId ?? ""), now, left: careerOf(horse, horse.id).left, away: Boolean(horse.away) }));
      } else if (what === "lease/offer") {
        const horse = keptHorse(user.id, String(body.horseId ?? ""));
        if (!horse) throw httpError(400, "that is not your horse", "owner");
        if (horse.retired || horse.age < 2) throw httpError(400, "that horse is not of an age to race", "age");
        await worldChange((w) => Lease.offer(w, { userId: user.id, horseId: horse.id, share: Number(body.share), now }));
      } else if (what === "lease/take") await worldChange((w) => Lease.take(w, { userId: user.id, horseId: String(body.horseId ?? ""), now }));
      else if (what === "lease/end") await worldChange((w) => Lease.end(w, { userId: user.id, horseId: String(body.horseId ?? ""), now }));
      else if (what === "league/withdraw") await worldChange((w) => League.withdraw(w, { userId: user.id, meetingId: String(body.meetingId ?? ""), now }));
      else if (what === "race/create" || what === "race/join") {
        // a race the players make: with one's own registered horse, as it is today
        const horse = keptHorse(user.id, String(body.horseId ?? ""));
        if (!horse) throw httpError(400, "that is not your horse", "owner");
        if (horse.retired || horse.age < 2) throw httpError(400, "that horse is not of an age to race", "age");
        await syncLeagueHorses(now);
        const mine = { userId: user.id, horseId: horse.id, value: horse.value, now, left: careerOf(horse, horse.id).left, away: Boolean(horse.away) };
        if (what === "race/create") {
          await worldChange((w) => Custom.create(w, { ...mine, going: String(body.going ?? ""), cls: String(body.class ?? Custom.ANY), min: Number(body.min), max: Number(body.max), fee: Number(body.fee ?? 0), prize: String(body.prize ?? Custom.PRIZE_DEFAULT), open: body.open !== false, pass: String(body.pass ?? ""), minutes: Number(body.minutes), salt: randomBytes(8).toString("hex"), minuteMs: RACE_MINUTE_MS, closeBefore: RACE_CLOSE_MS }));
        } else {
          await worldChange((w) => Custom.join(w, { ...mine, raceId: String(body.raceId ?? ""), pass: String(body.pass ?? "") }));
        }
      } else if (what === "race/leave") await worldChange((w) => Custom.leave(w, { userId: user.id, raceId: String(body.raceId ?? ""), now }));
      else if (what === "race/cancel") await worldChange((w) => Custom.cancel(w, { userId: user.id, raceId: String(body.raceId ?? ""), now }));
      else throw httpError(404, "no such endpoint", "noworld");
      await syncLeagueHorses(Date.now());
      return send(res, 200, { world: worldPayload(user.id) });
    }

    if (path === "/api/room" && req.method === "GET") {
      const user = requireUser(req);
      const room = roomOf(user.id);
      if (!room) throw httpError(404, "no room", "noroom");
      return send(res, 200, { state: frame(room, user.id) });
    }

    if (path === "/api/room/join" && req.method === "POST") {
      const user = requireUser(req);
      const body = await readBody(req);
      const code = String(body.code ?? "").trim().toUpperCase();
      const target = [...rooms.values()].find((room) => room.code === code);
      if (!target) throw httpError(404, "no room with that code", "code");
      const current = roomOf(user.id);
      if (!current) throw httpError(404, "no room for this account", "noroom");
      assertRoomsWritable(current.id, target.id);
      if (current.id === target.id) return send(res, 200, { state: frame(target, user.id) });
      rateLimit(user.id);
      if (!humanSeats(target)) throw httpError(409, "that room is archived", "archived");
      if (user.wallet) throw httpError(409, "an account with a wallet cannot change rooms yet: its tokens would have to follow", "mint");
      roomLocks.add(current.id); roomLocks.add(target.id);
      try {
        let plan;
        try {
          plan = planRoomTransfer({ source: current, target, userId: user.id, now: Date.now(), mintIntents: [...mints.values()] });
        } catch (error) { throw httpError(409, error.message, error.code ?? "transfer"); }
        const snapshots = roomSnapshots(plan, current, target, Date.now() + MEETING_SECONDS * 1000);
        for (const room of snapshots) scorePopulation(room.state);
        let committed;
        try {
          committed = await commitRoomTransfer({
            directory: transferDir, snapshots, userId: user.id, writeRoom: persistRoom,
            publish: (states) => {
              for (const room of states) rooms.set(room.id, room);
              userRoom.set(user.id, target.id);
              for (const intent of mints.values()) if (intent.owner === user.id) intent.roomId = target.id;
            },
          });
        } catch {
          storageFault = true; // an uncertain journal commit must be recovered before any retry
          throw httpError(503, "transfer interrupted; writes paused pending recovery", "storage");
        }
        if (!committed.materialized) storageFault = true;
        return send(res, 200, { state: frame(rooms.get(target.id), user.id), storageRecoveryRequired: storageFault });
      } finally {
        roomLocks.delete(current.id); roomLocks.delete(target.id);
      }
    }

    if (path === "/api/logout" && req.method === "POST") {
      const token = bearer(req);
      if (token) {
        sessions.delete(token);
        persistSessions();
      }
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: "no such endpoint" });
  } catch (error) {
    const status = error.status ?? 500;
    if (status >= 500) console.error("server error:", error);
    if (error.retryAfter) res.setHeader("retry-after", String(error.retryAfter));
    return send(res, status, { error: error.message ?? "server error", code: error.code ?? "error" });
  }
});

/** Save a turned room and make it the live one. Returns false (and stops writes) if the disk fails. */
async function commitTurn(room, next) {
  try {
    await persistRoom(next);
    rooms.set(room.id, next);
    issueMints(next); // a foal born this turn becomes an intent, once — only after it is saved
    return true;
  } catch (error) {
    // Disk may now hold either version; stop all writes until an operator reconciles.
    storageFault = true;
    console.error("turn save failed for", room.id, error.message);
    return false;
  }
}

/** The world turns here: a closed meeting is resolved by the server, for everyone in the room. */
async function tick() {
  if (storageFault || maintenanceMode) return;
  const now = Date.now();
  for (const [userId, at] of liveWaiting) if (now - at > 60_000) liveWaiting.delete(userId);
  for (const [roomId, done] of liveResults) if (now - done.at > LIVE_RESULT_MS) liveResults.delete(roomId);
  for (const room of rooms.values()) {
    if (roomLocks.has(room.id)) continue;
    const live = lives.get(room.id);
    // a race being run: nothing else happens to the room until the last runner is home
    if (live) {
      let over = true;
      try { over = liveClock(live, now).elapsed >= liveEnd(live) + 1.5; } catch (error) { console.error("live race failed for", room.id, error.message); }
      if (!over) continue;
    } else if (room.closesAt > now || !humanSeats(room) || soloIdle(room, now)) continue;
    roomLocks.add(room.id);
    let next;
    try {
      // runRound mutates what it is given: resolve a copy so a failed save leaves the room untouched.
      const draft = structuredClone(room.state);
      if (RACE_ENGINE) setRaceEngine(draft, RACE_ENGINE);
      // somebody with a runner is waiting for the off: the meeting goes to post instead of being settled
      if (!live && !postOf(draft) && riderWaiting(room, now) && openPost(draft)) {
        const posted = { ...room, state: draft, version: room.version + 1 };
        const prep = prepareLive(draft);
        const auto = runLive(prep);
        const pace = livePace(auto);
        if (await commitTurn(room, posted)) {
          lives.set(room.id, {
            prep,
            startsAt: now + LIVE_COUNTDOWN_MS,
            speed: LIVE_SPEED > 0 ? LIVE_SPEED : pace.speed,
            tickHz: auto.tickHz,
            auto: auto.placings, // the race with no rider, kept to say afterwards what a ride changed
            rides: new Map(),
            version: 0,
            cache: { version: 0, views: new Map(), end: pace.end },
          });
        }
        continue;
      }
      // the orders count only if the race they were given in is the one at the post
      const rides = live && postOf(draft)?.seed === live.prep.seed ? ridesOf(live) : null;
      next = { ...room, state: runRound(draft, live ? "The race is run —" : "The clock ran out —", { rides }), version: room.version + 1 };
      rearm(next);
    } catch (error) {
      console.error("turn failed for", room.id, error.message);
      lives.delete(room.id);
      rearm(room);
      continue;
    } finally {
      if (!next) roomLocks.delete(room.id);
    }
    try {
      if (await commitTurn(room, next) && live) {
        liveResults.set(room.id, { at: Date.now(), prep: live.prep, rides: live.rides, speed: live.speed, auto: live.auto, version: live.version });
      }
    } finally {
      lives.delete(room.id);
      roomLocks.delete(room.id);
    }
  }
}

await loadAll();
await recoverRoomTransfers({ directory: transferDir, rooms, writeRoom: persistRoom });
userRoom.clear();
for (const room of rooms.values()) {
  for (const player of room.state.players ?? []) {
    if (userRoom.has(player)) throw new Error("Conflicting room membership; recovery required");
    userRoom.set(player, room.id);
  }
}
for (const room of repairForeignStraws([...rooms.values()])) {
  room.version = (room.version ?? 0) + 1;
  await persistRoom(room);
  console.log("repaired coverings bought from another room:", room.id);
}
// every horse a human owns has its mint intent from the start, not from its room's next turn:
// a player who asks for their tokens right after a restart sees them, with what was already done
for (const room of rooms.values()) issueMints(room);
setInterval(() => {
  tick().catch((error) => console.error("tick:", error.message));
  leagueTick(Date.now()).catch((error) => console.error("league:", error.message));
}, 2000);
server.listen(port, () => {
  console.log(`studbook server on http://127.0.0.1:${port} · ${users.size} account(s) · data in ${dataDir}`);
});

/** A test harness can import the pieces without opening a port twice. */
export { server, applyAuthoritative, createServer as _createServer };
