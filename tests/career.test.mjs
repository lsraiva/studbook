#!/usr/bin/env node
/**
 * A registered horse's career is counted in League starts, not in the time of its owner's room.
 *
 *   node tests/career.test.mjs
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as Engine from "../assets/engine.js";
import * as World from "../server/world.mjs";
import * as League from "../server/league.mjs";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const refused = (fn, code) => { try { fn(); return false; } catch (error) { return error instanceof World.WorldError && (!code || error.code === code); } };

/* ---------------------------------------------------------------- the arithmetic */
{
  ok("six starts are a year", League.STARTS_PER_YEAR === 6 && League.yearsRun(0) === 0 && League.yearsRun(5) === 0 && League.yearsRun(6) === 1 && League.yearsRun(13) === 2);
  ok("a two-year-old colt has 54 starts in front of him, a mare of the same age 66", League.startsLeft({ age: 2, limit: 10 }) === 54 && League.startsLeft({ age: 2, limit: 12 }) === 66);
  ok("a horse at its limit still has its last year", League.startsLeft({ age: 10, limit: 10 }) === 6 && League.startsLeft({ age: 11, limit: 10 }) === 0);
  ok("each start is one fewer, and the League age moves every six", League.startsLeft({ age: 2, limit: 10, starts: 7 }) === 47 && League.leagueAge({ age: 2, starts: 7 }) === 3 && League.leagueAge({ age: 2, starts: 5 }) === 2);
  ok("the last start ends the career, and not one before", League.startsLeft({ age: 2, limit: 10, starts: 53 }) === 1 && League.startsLeft({ age: 2, limit: 10, starts: 54 }) === 0 && League.leagueAge({ age: 2, starts: 54 }) === 11);
  // years written home are not counted twice: after 12 starts the horse came home two years older
  ok("years already written to the horse's age are not counted again", League.leagueAge({ age: 4, starts: 12, applied: 2 }) === 4 && League.startsLeft({ age: 4, limit: 10, starts: 12, applied: 2 }) === 42 && League.startsLeft({ age: 2, limit: 10, starts: 12 }) === 42);
}

/* ---------------------------------------------------------------- the engine */
{
  let state = Engine.setup(["p1"], "career");
  const stable = state.stables.find((s) => s.player) ?? state.stables[0];
  const pid = stable.player ?? "p1";
  const mine = () => stable.horses.map((id) => Engine.horseById(state, id));
  // make sure there are two horses of racing age to compare: one goes away, one stays
  const racers = mine().filter((h) => !h.retired);
  for (const h of racers) if (h.age < 2) h.age = 2;
  if (racers.length < 2) {
    const rival = state.stables.find((s) => s !== stable && s.horses.length > 2);
    const id = rival.horses.find((x) => { const h = Engine.horseById(state, x); return h && !h.retired && h.age >= 2; });
    rival.horses = rival.horses.filter((x) => x !== id);
    stable.horses.push(id);
    Engine.horseById(state, id).owner = stable.id;
  }
  Engine.scorePopulation(state);
  const [goer, stayer] = mine().filter((h) => !h.retired && h.age >= 2);
  const before = { age: goer.age, stayerAge: stayer.age, upkeep: goer.upkeep };
  ok("a horse at home costs keep", before.upkeep > 0);
  stable.entries = [goer.id, stayer.id];
  const out = Engine.leagueAway(state, goer.id, { away: true });
  ok("sent to the League, the horse is away, out of the room's entries, and costs no keep", out?.away === true && goer.away === true && !stable.entries.includes(goer.id) && stable.entries.includes(stayer.id) && goer.upkeep === 0);
  ok("sending it twice does nothing", Engine.leagueAway(state, goer.id, { away: true }) === null);
  const no = (action) => Engine.validateAction(state, pid, action);
  ok("away, it cannot be entered in the room", no({ type: "enter", horseIds: [goer.id] }).ok === false && /away at the League/.test(no({ type: "enter", horseIds: [goer.id] }).error) && no({ type: "enter", horseIds: [stayer.id] }).ok === true);
  ok("...nor sold, consigned or retired", [{ type: "sell", horseId: goer.id }, { type: "listHorse", horseId: goer.id, price: 100 }, { type: "retire", horseId: goer.id }].every((a) => no(a).ok === false && /away at the League/.test(no(a).error)));
  if (goer.sex === "F") ok("...nor covered", /away at the League/.test(no({ type: "breed", mareId: goer.id, strawId: "none", care: "plain" }).error));
  ok("the view says it is away", Engine.viewFor(state, pid).horses.find((h) => h.id === goer.id).away === true && Engine.viewFor(state, pid).horses.find((h) => h.id === stayer.id).away === false);
  // seasons go by in the room
  let rounds = 0;
  const season = state.season;
  while (state.season < season + 3 && rounds < 40) { state = Engine.runRound(state) ?? state; rounds += 1; }
  const g = Engine.horseById(state, goer.id), st = Engine.horseById(state, stayer.id);
  ok("three seasons later the horse at the League is the same age, and the one at home is three years older", state.season >= season + 3 && g && g.age === before.age && (!st || st.age === before.stayerAge + (state.season - season)), `${before.age} → ${g?.age}; ${before.stayerAge} → ${st?.age}; seasons ${state.season - season}`);
  ok("it was not taken for a debt, retired by time, or billed", g && !g.retired && g.away === true && g.upkeep === 0);
  ok("a stallion away makes no coverings in the room", g.sex !== "M" || !(state.stables.find((s) => s.horses.includes(g.id)).straws ?? []).some((straw) => straw.sire === g.id && straw.vintage > season));
  // home again, with the years it ran
  const home = Engine.leagueAway(state, g.id, { away: false, years: 2 });
  ok("home again, the League's years are written to its age and it costs keep", home?.away === false && home.added === 2 && g.age === before.age + 2 && !g.away && g.upkeep > 0);
  ok("bringing it home twice does nothing", Engine.leagueAway(state, g.id, { away: false, years: 2 }) === null && g.age === before.age + 2);
  Engine.leagueAway(state, g.id, { away: true });
  const old = Engine.leagueAway(state, g.id, { away: false, years: 20 });
  ok("a horse that comes home past its limit is retired", old.retired === true && g.retired === true);
  ok("a retired horse, or a foal, is not sent to the League", Engine.leagueAway(state, g.id, { away: true }) === null);
}

/* ---------------------------------------------------------------- the world's rules */
{
  const T0 = 1_800_000_000_000, MIN = 60_000, EVERY = 15 * MIN;
  const opts = { every: EVERY, closeBefore: MIN, ahead: 4 };
  let w = World.grant(World.freshWorld(), "ana");
  w = World.registerHorse(w, { userId: "ana", horseId: "a1", horseName: "Alfa", harasId: "casa", now: T0 });
  w = League.ensureMeetings(w, T0, opts);
  const m = w.league.meetings[0];
  const value = { C: 4, B: 5.5, A: 7 }[m.class];
  const enter = (extra) => League.enter(w, { userId: "ana", horseId: "a1", value, meetingId: m.id, now: T0, ...extra });
  ok("a horse with starts left, at the League, is entered", enter({ left: 12, away: true }).league.meetings[0].entries.length === 1 && enter({}).league.meetings[0].entries.length === 1);
  ok("a horse whose career is run is not", refused(() => enter({ left: 0, away: true }), "career"));
  ok("a horse at home is not", refused(() => enter({ left: 12, away: false }), "home"));
  const home = World.setHome(w, { userId: "ana", horseId: "a1", home: true });
  ok("the owner brings a horse home and sends it back; its stall is as it was paid", home.stalls[0].home === true && home.stalls[0].until === w.stalls[0].until && JSON.stringify(home.balances) === JSON.stringify(w.balances) && !World.setHome(home, { userId: "ana", horseId: "a1", home: false }).stalls[0].home && World.setHome(w, { userId: "ana", horseId: "a1", home: false }) === w);
  ok("only its owner, and only a registered horse", refused(() => World.setHome(w, { userId: "bia", horseId: "a1", home: true }), "owner") && refused(() => World.setHome(w, { userId: "ana", horseId: "zz", home: true }), "registered"));
  ok("not while it is entered in a meeting", refused(() => World.setHome(enter({}), { userId: "ana", horseId: "a1", home: true }), "entered"));
  ok("the view tells where each horse is", World.worldView(home, "ana", { now: T0 }).registered[0].home === true && World.worldView(w, "ana", { now: T0 }).registered[0].home === false);
  const noted = World.yearsHome(w, "a1", 2);
  ok("the years written home are noted once", noted.registry.a1.yearsHome === 2 && World.yearsHome(noted, "a1", 2) === noted && World.audit(noted).ok);
}

/* ---------------------------------------------------------------- the server */
{
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-career-"));
  const port = 9700 + Math.floor(Math.random() * 90);
  const base = `http://127.0.0.1:${port}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = async (path, { method = "GET", token, body } = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  // a fast room: a meeting a second, so seasons go by while the test watches
  const child = spawn(process.execPath, [join(root, "server/index.mjs")], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "1", DEV_MAIL: "1", ACTION_LIMIT: "900", STUDBOOK_WORLD: "test", LEAGUE_EVERY_MS: "600000", LIVE_SPEED: "40" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (d) => process.stderr.write(d));
  try {
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await sleep(100); }
    const reg = await api("/api/register", { method: "POST", body: { email: "carreira@studbook.test", password: "correct horse battery" } });
    const token = reg.json.token;
    const viewOf = (r) => (r.json.state ?? r.json).view;
    const horse = reg.json.state.view.horses.find((h) => !h.retired && h.age >= 2);
    const post = (path, body) => api(`/api/world/${path}`, { method: "POST", token, body: body ?? {} });
    await post("grant");
    const registered = await post("register", { horseId: horse.id, harasId: "casa" });
    const career = registered.json.world?.career?.[horse.id];
    const limit = horse.sex === "M" ? 10 : 12;
    ok("server: a registered horse goes to the League at once, with its career in front of it", registered.status === 200 && career?.away === true && career.age === horse.age && career.left === 6 * (limit - horse.age + 1) && career.starts === 0 && registered.json.world.startsPerYear === 6, JSON.stringify(career));
    let v = viewOf(await api("/api/room", { token }));
    const seen = v.horses.find((h) => h.id === horse.id);
    ok("server: the room shows it away, and costing no keep", seen.away === true && seen.upkeep === 0);
    ok("server: it cannot be entered in the room's own meeting", (await api("/api/action", { method: "POST", token, body: { action: { type: "enter", horseIds: [horse.id] } } })).status >= 400);
    // let seasons go by
    const season = v.season;
    for (let i = 0; i < 240 && v.season < season + 2; i += 1) { await sleep(250); v = viewOf(await api("/api/room", { token })); }
    const later = v.horses.find((h) => h.id === horse.id);
    ok("server: two seasons of the room later, the horse is the age it was", v.season >= season + 2 && later?.age === horse.age && later.away === true && !later.retired, `season ${season} → ${v.season}; age ${horse.age} → ${later?.age}`);
    ok("server: ...and its career has not moved", (await api("/api/world", { token })).json.world.career[horse.id].left === career.left);
    // home and back
    const home = await post("league/home", { horseId: horse.id });
    ok("server: brought home, it is in the yard again", home.status === 200 && home.json.world.career[horse.id].away === false && home.json.world.registered.find((r) => r.horseId === horse.id).home === true);
    v = viewOf(await api("/api/room", { token }));
    ok("server: ...where it costs keep and ages with the room", v.horses.find((h) => h.id === horse.id).away === false && v.horses.find((h) => h.id === horse.id).upkeep > 0);
    const w = (await api("/api/world", { token })).json.world;
    const meeting = w.league.upcoming.find((m) => m.class === w.league.classes[horse.id]);
    if (meeting) ok("server: a horse at home cannot be entered in the League", (await post("league/enter", { meetingId: meeting.id, horseId: horse.id })).status === 409);
    const back = await post("league/away", { horseId: horse.id });
    ok("server: sent back, it is away again", back.status === 200 && back.json.world.career[horse.id].away === true);
    ok("server: nobody moves a horse that is not hers", (await post("league/home", { horseId: "h999999" })).status === 409);
    const disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
    ok("server: the token is untouched by any of it", World.audit(disk).ok);
  } catch (error) {
    ok("server: the career flow ran without an exception", false, error.stack ?? String(error));
  } finally {
    child.kill("SIGKILL");
    await sleep(250);
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

console.log(bad ? `\n${bad} career case(s) failed.` : "\ncareer cases passed.");
process.exit(bad ? 1 : 0);
