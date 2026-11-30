#!/usr/bin/env node
/**
 * Official races, live: the meeting at the post, ridden, and settled from what was ridden.
 *
 *   node tests/live.test.mjs
 *
 * First the rules (engine and race modules), then the real server over HTTP with a fast clock.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setup, viewFor, applyAction, validateAction, setRaceEngine, runRound, openPost } from "../assets/engine.js";
import { prepareLive, runLive, livePace, liveWindow } from "../assets/race/live.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};

/* ---------------------------------------------------------------- the rules */
{
  let s = setup(["p"], "live:rules");
  const act = (action) => { const v = validateAction(s, "p", action); if (v.ok) s = applyAction(s, "p", action); return v; };
  const mare = viewFor(s, "p").horses.find((h) => h.age >= 2);
  act({ type: "enter", horseIds: [mare.id] });
  ok("a game on the form score has no live race", viewFor(s, "p").liveRace.possible === false && act({ type: "post" }).ok === false);
  setRaceEngine(s, "causal");
  ok("a causal game with a declared field can be run live, and says the player has a runner", viewFor(s, "p").liveRace.possible && viewFor(s, "p").liveRace.mine);
  ok("the view shows no post before the meeting goes to it", viewFor(s, "p").post === null && prepareLive(s) === null);
  const rng = s.rng;
  ok("the meeting goes to post", act({ type: "post" }).ok && viewFor(s, "p").post?.meeting === 1 && s.rng !== rng);
  ok("the view never carries the seed", !JSON.stringify(viewFor(s, "p")).includes(s.post.seed));
  ok("at the post the room waits: entries, tactics and the market are closed",
    ["enter", "setTactic", "buyHorse", "takeStarterOffer", "post"].every((type) => validateAction(s, "p", { type, horseIds: [], horseId: mare.id, tactic: "push" }).ok === false));

  const prep = prepareLive(s);
  const stableId = s.stables.find((x) => x.player).id;
  const auto = runLive(prep, { viewer: stableId });
  const mine = auto.runners.find((r) => r.mine);
  ok("the live race shows the field, and which runner is the player's", auto.kind === "official" && mine?.horseId === mare.id && auto.runners.length === viewFor(s, "p").paddock.length);
  ok("only the player's runner carries its energy; no traits or seed leave", auto.frames[0].r.every((row) => (row[0] === mine.key ? row.length === 4 : row.length === 3)) && !JSON.stringify(auto).includes(s.post.seed) && !/speed"|stamina/.test(JSON.stringify(auto.runners)));
  const pace = livePace(auto);
  ok("a live race lasts about a minute on screen", pace.end / pace.speed > 20 && pace.end / pace.speed < 110, `${Math.round(pace.end / pace.speed)} s`);

  const rides = { [mare.id]: [{ tick: 40, order: "push" }, { tick: 600, order: "kick" }] };
  const rode = runLive(prep, { rides, viewer: stableId, rideKey: mine.key });
  ok("orders change the race, and each gets a receipt", rode.hash !== auto.hash && rode.ride.receipts.length === 2 && rode.runners.find((r) => r.mine).ridden === true);

  const settledRidden = applyAction(s, "p", { type: "advance", rides });
  const settledAuto = applyAction(s, "p", { type: "advance" });
  ok("the result that pays IS the race that was ridden", settledRidden.lastRace.official.hash === rode.hash && settledRidden.lastRace.official.seed === s.post.seed);
  ok("...and with no orders it is the race shown on autopilot", settledAuto.lastRace.official.hash === auto.hash);
  ok("the orders are kept with the result, so it can be run again", JSON.stringify(settledRidden.lastRace.official.rides) === JSON.stringify({ [mare.id]: [[40, "push"], [600, "kick"]] }));
  ok("the placings of the live race are the official order", JSON.stringify(rode.placings.map((p) => rode.runners.find((r) => r.key === p.key).horseId)) === JSON.stringify(settledRidden.lastRace.table.map((row) => row.horseId).slice(0, rode.placings.length)));
  ok("after the finish the post is gone and the next meeting is open", settledRidden.post === null && settledRidden.meeting === 2 && viewFor(settledRidden, "p").post === null);

  // what a screen is told while the race is being run
  {
    const half = liveWindow(rode, 30);
    const dt = rode.snapshotEvery / rode.tickHz;
    ok("mid-race a screen gets only the frames up to now", half.complete === false && half.frames.length === Math.ceil(30 / dt) + 1 && half.frames.length < rode.frames.length, `${half.frames.length} of ${rode.frames.length}`);
    ok("...no finish, no hash, no photo: nobody is home yet", half.placings.length === 0 && !("hash" in half) && !("deadHeat" in half));
    ok("...and nothing in it tells how the race ends", !JSON.stringify(half).includes(rode.hash) && !JSON.stringify(half.frames).includes(JSON.stringify(rode.frames[rode.frames.length - 1])));
    const due = rode.ride.receipts.filter((r) => r.tick <= 30 * rode.tickHz).length;
    const early = liveWindow(rode, 1);
    ok("...only the receipts of orders already due", half.ride.receipts.length === due && early.ride.receipts.length === 0 && rode.ride.receipts.length === 2, `${early.ride.receipts.length}, ${half.ride.receipts.length}, ${rode.ride.receipts.length}`);
    const first = [...rode.placings].sort((a, b) => a.time - b.time)[0];
    const justAfter = liveWindow(rode, first.time + 0.01);
    ok("a runner that is home is told, the others are not", justAfter.placings.length >= 1 && justAfter.placings.every((p) => p.time <= first.time + 0.01) && justAfter.placings.length < rode.placings.length);
    const whole = liveWindow(rode, livePace(rode).end);
    ok("once the last runner is home the whole race is given", whole.complete === true && whole.hash === rode.hash && whole.frames.length === rode.frames.length && whole.placings.length === rode.placings.length);
    ok("the window never changes the race itself", JSON.stringify(rode.frames.slice(0, half.frames.length)) === JSON.stringify(half.frames));
  }

  // a rider cannot order somebody else's horse
  const other = auto.runners.find((r) => !r.mine);
  const cheat = applyAction(s, "p", { type: "advance", rides: { [other.horseId]: [{ tick: 10, order: "hold" }] } });
  ok("orders for another stable's runner are ignored", cheat.lastRace.official.hash === auto.hash && !cheat.lastRace.official.rides);

  // a meeting that never goes to post is settled as before
  let plain = setup(["p"], "live:rules");
  setRaceEngine(plain, "causal");
  const twin = structuredClone(plain);
  ok("without a post nothing changes: same result as before this feature", JSON.stringify(runRound(plain, "").lastRace) === JSON.stringify(runRound(twin, "", { rides: { x: [] } }).lastRace) && !plain.lastRace.official.rides);

  // a post left behind by another meeting is void
  let stale = setup(["p"], "live:stale");
  setRaceEngine(stale, "causal");
  openPost(stale);
  stale.post.meeting = 3;
  ok("a post from another meeting is void", viewFor(stale, "p").post === null && validateAction(stale, "p", { type: "enter", horseIds: [] }).ok);
}

/* ---------------------------------------------------------------- the server */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = await mkdtemp(join(tmpdir(), "studbook-live-"));
const port = 8890 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const child = spawn(process.execPath, [join(root, "server/index.mjs")], {
  env: {
    ...process.env,
    PORT: String(port),
    DATA_DIR: dataDir,
    ACTION_LIMIT: "400",
    SOLO_SECONDS: "3",
    LIVE_COUNTDOWN_MS: "1200",
    LIVE_SPEED: "30",
    LIVE_AHEAD_MS: "400",
    ROOM_IDLE_MS: "5000",
    STUDBOOK_RACE_ENGINE: "causal",
    DEV_MAIL: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stderr.on("data", (d) => process.stderr.write(d));
const roomOnDisk = async () => {
  const dir = join(dataDir, "rooms");
  const file = (await readdir(dir)).find((name) => name.endsWith(".json"));
  return JSON.parse(await readFile(join(dir, file), "utf8"));
};

try {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ }
    await sleep(100);
  }
  const reg = await api("/api/register", { method: "POST", body: { email: "rider@studbook.test", password: "correct horse battery" } });
  const token = reg.json.token;
  const view = async () => (await api("/api/room", { token })).json.state;
  const horse = reg.json.state.view.horses.find((h) => h.age >= 2 && !h.retired);
  const entered = await api("/api/action", { method: "POST", token, body: { action: { type: "enter", horseIds: [horse.id] } } });
  ok("server: a new stable enters its runner", entered.status === 200 && Boolean(horse));
  ok("server: a player cannot send the meeting to post or run it by hand", (await api("/api/action", { method: "POST", token, body: { action: { type: "post" } } })).status === 400);

  // nobody waiting for the off: the meeting is settled at once, as it always was
  for (let i = 0; i < 40 && (await view()).room.meeting === 1; i += 1) await sleep(250);
  const first = await view();
  ok("server: with nobody waiting, the clock settles the meeting at once", first.room.meeting === 2 && first.view.post === null && first.room.live === null);
  ok("server: ...with no rider's orders in its record", !(await roomOnDisk()).state.lastRace.official.rides);

  // waiting for the off: the meeting goes to post and is run live
  let answer = (await api("/api/race/live", { token })).json;
  ok("server: the waiting room says when the meeting closes and that this stable can ride", answer.phase === "waiting" && answer.mine === true && answer.closesIn <= 3000, JSON.stringify({ phase: answer.phase, closesIn: answer.closesIn }));
  for (let i = 0; i < 60 && answer.phase === "waiting"; i += 1) { await sleep(200); answer = (await api("/api/race/live", { token })).json; }
  ok("server: at the clock the meeting goes to post, with a countdown", answer.phase === "countdown" && answer.startsIn > 0 && answer.race?.kind === "official", answer.phase);
  const mineKey = answer.race.runners.find((r) => r.mine)?.key;
  ok("server: the race names this player's runner and hides the rest", Boolean(mineKey) && !JSON.stringify(answer).includes("seed") && !JSON.stringify(answer).includes("genome"));
  const during = await view();
  ok("server: the room shows the post, and the live race on its frame", during.view.post?.meeting === 2 && during.room.live !== null);
  const refused = await api("/api/action", { method: "POST", token, body: { action: { type: "enter", horseIds: [] } } });
  ok("server: at the post the field is closed", refused.status === 400 && /race is being run/.test(refused.json.error), refused.json.error);
  const early = (await api("/api/race/live/order", { method: "POST", token, body: { key: mineKey, inputs: [{ tick: 5, order: "push" }] } })).json;
  ok("server: no order is taken before the off", early.phase === "countdown" && early.race.rev === answer.race.rev && !early.race.ride?.receipts.length);
  ok("server: before the off a screen has the gate and little else", answer.race.complete === false && answer.race.placings.length === 0 && !("hash" in answer.race) && answer.race.frames.length <= Math.ceil((0.4 * answer.speed) / (answer.race.snapshotEvery / answer.race.tickHz)) + 1, `${answer.race.frames.length} frames`);

  for (let i = 0; i < 40 && answer.phase !== "running"; i += 1) { await sleep(100); answer = (await api("/api/race/live", { token })).json; }
  ok("server: the race is off", answer.phase === "running" && answer.elapsed >= 0, `elapsed ${answer.elapsed}`);
  {
    const dt = answer.race.snapshotEvery / answer.race.tickHz;
    const cap = Math.ceil((answer.elapsed + 0.4 * answer.speed + 3) / dt) + 2; // the window, with room for the time the answer took
    ok("server: mid-race the answer stops a moment ahead of now", answer.race.complete === false && answer.race.frames.length <= cap && !("hash" in answer.race) && !("autoPlace" in answer.race), `${answer.race.frames.length} frames, cap ${cap}, elapsed ${answer.elapsed}`);
    ok("server: ...and names nobody home who is not", answer.race.placings.every((p) => p.time <= answer.elapsed + 0.4 * answer.speed + 3));
  }
  const now = Math.floor(answer.elapsed * answer.race.tickHz);
  const late = (await api("/api/race/live/order", { method: "POST", token, body: { key: mineKey, inputs: [{ tick: 0, order: "hold" }] } })).json;
  ok("server: an order stamped in the past takes effect now, never back then", late.race.ride?.receipts.length === 1 && late.race.ride.receipts[0].tick > now, JSON.stringify(late.race.ride?.receipts));
  const tick = Math.floor(late.elapsed * answer.race.tickHz) + 6 * answer.race.tickHz; // a fifth of a second of real time ahead at this test's speed
  const rode = (await api("/api/race/live/order", { method: "POST", token, body: { key: mineKey, inputs: [{ tick, order: "push" }] } })).json;
  ok("server: an order for now is taken, at the tick it asked for", rode.race.ride?.receipts.some((r) => r.tick === tick && r.order === "push" && r.ok), JSON.stringify(rode.race.ride?.receipts));
  const far = (await api("/api/race/live/order", { method: "POST", token, body: { key: mineKey, inputs: [{ tick: 15000, order: "kick" }] } })).json;
  ok("server: an order far in the future is not taken", far.race.rev === rode.race.rev);
  const stranger = rode.race.runners.find((r) => !r.mine).key;
  const foreign = (await api("/api/race/live/order", { method: "POST", token, body: { key: stranger, inputs: [{ tick: tick + 60, order: "hold" }] } })).json;
  ok("server: a rider rides only their own runner", foreign.race.ride?.key === mineKey);

  let done = foreign;
  for (let i = 0; i < 80 && done.phase !== "finished"; i += 1) { await sleep(250); done = (await api("/api/race/live", { token })).json; }
  ok("server: the race finishes and stays available to its rider", done.phase === "finished" && done.race.complete === true && done.race.placings.length >= 2 && Number.isInteger(done.race.autoPlace), done.phase);
  const disk = (await roomOnDisk()).state;
  ok("server: the saved result is the race that was ridden", disk.lastRace.official.hash === done.race.hash && Array.isArray(disk.lastRace.official.rides?.[horse.id]), `${disk.lastRace.official.hash} vs ${done.race.hash}`);
  const after = await view();
  ok("server: the room moves on to the next meeting, the post gone", after.room.meeting === 3 && after.view.post === null && after.room.live === null && disk.post === null);
  ok("server: the field opens again", (await api("/api/action", { method: "POST", token, body: { action: { type: "enter", horseIds: [horse.id] } } })).status === 200);

  // a solo room does not run while its player is away. The race the player was waiting for is
  // still run (they were there when it went to post); after that, nothing.
  await sleep(16000); // nothing is asked meanwhile: the idle limit here is 5 s and a meeting is 3 s
  const stopped = await roomOnDisk();
  await sleep(8000); // two more meetings' worth of clock
  const still = await roomOnDisk();
  ok("server: with its player away, a solo room stops", still.version === stopped.version && still.state.meeting === stopped.state.meeting && still.state.season === stopped.state.season, `version ${stopped.version} -> ${still.version}`);
  const back = await view();
  ok("server: coming back, the player finds a whole meeting clock", back.room.closesAt - Date.now() > 2000 && back.version === still.version, `${back.room.closesAt - Date.now()} ms`);
  let resumed = back;
  for (let i = 0; i < 40 && resumed.version === back.version; i += 1) { await sleep(250); resumed = await view(); }
  ok("server: ...and the room runs again", resumed.version > back.version);
} catch (error) {
  ok("server: the live flow ran without an exception", false, error.stack ?? String(error));
} finally {
  child.kill("SIGKILL");
  await sleep(200);
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}

console.log(bad ? `\n${bad} live case(s) failed.` : "\nlive cases passed.");
process.exit(bad ? 1 : 0);
