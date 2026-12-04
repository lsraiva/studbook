/** Races the players make for themselves (server/custom.mjs): rules only, no server. */
import * as World from "../server/world.mjs";
import * as League from "../server/league.mjs";
import * as Custom from "../server/custom.mjs";

let bad = 0, count = 0;
const ok = (label, cond, extra = "") => {
  count += 1;
  if (!cond) bad += 1;
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
};
const refused = (fn, code) => { try { fn(); return false; } catch (error) { return error instanceof World.WorldError && (!code || error.code === code); } };
const MIN = 60_000;
const T0 = 1_800_000_000_000;
const V = 4; // a class C horse

/** Four players with tokens and a registered horse each. */
function start() {
  let w = World.freshWorld();
  for (const [id, horse, name] of [["ana", "a1", "Alfa"], ["bia", "b1", "Beta"], ["cid", "c1", "Gama"], ["dri", "d1", "Delta"]]) {
    w = World.grant(w, id);
    w = World.registerHorse(w, { userId: id, horseId: horse, horseName: name, harasId: "casa", now: T0 });
  }
  return w;
}
const base = { userId: "ana", horseId: "a1", value: V, going: "mile", cls: "C", min: 2, max: 4, fee: 0, prize: "four", open: true, minutes: 10, now: T0, salt: "s" };
const order = (...rows) => rows.map(([horseId, userId, name]) => ({ horseId, userId, name }));

/* ---------- creating ---------- */
{
  const w0 = start();
  const w = Custom.create(w0, base);
  const race = w.custom.races[0];
  ok("a race is created with its maker's horse in it", race.id === "P1" && race.by === "ana" && race.entries.length === 1 && race.entries[0].horseId === "a1" && race.state === "open");
  ok("...off at the time chosen, its entries closing a little before", race.startsAt === T0 + 10 * MIN && race.closesAt === race.startsAt - Custom.CLOSE_BEFORE_MS);
  ok("a friendly race moves no token", w.balances.ana === w0.balances.ana && (w.balances.stakes ?? 0) === 0 && World.audit(w).ok);
  ok("the world given is not changed", (w0.custom?.races ?? []).length === 0);
  ok("a course that is not the League's is refused", refused(() => Custom.create(w0, { ...base, going: "moon" }), "going"));
  ok("a class that does not exist is refused", refused(() => Custom.create(w0, { ...base, cls: "Z" }), "class"));
  ok("a horse of another class cannot open a race for a class", refused(() => Custom.create(w0, { ...base, cls: "A" }), "class"));
  ok("...but a race for any class takes it", Custom.create(w0, { ...base, cls: Custom.ANY }).custom.races[0].class === Custom.ANY);
  ok("fewer than two, more than a field, or a minimum above the maximum are refused", refused(() => Custom.create(w0, { ...base, min: 1 }), "runners") && refused(() => Custom.create(w0, { ...base, max: 9 }), "runners") && refused(() => Custom.create(w0, { ...base, min: 5, max: 4 }), "runners") && refused(() => Custom.create(w0, { ...base, min: 2.5 }), "runners"));
  ok("a fee outside the band is refused", refused(() => Custom.create(w0, { ...base, fee: 5 }), "fee") && refused(() => Custom.create(w0, { ...base, fee: Custom.FEE_BAND.max + 1 }), "fee") && refused(() => Custom.create(w0, { ...base, fee: -10 }), "fee") && refused(() => Custom.create(w0, { ...base, fee: 12.5 }), "fee"));
  ok("a time that is not on offer is refused", refused(() => Custom.create(w0, { ...base, minutes: 7 }), "minutes"));
  ok("a closed race needs a password of a decent length", refused(() => Custom.create(w0, { ...base, open: false, pass: "ab" }), "pass") && refused(() => Custom.create(w0, { ...base, open: false, pass: "x".repeat(33) }), "pass"));
  ok("one race at a time for whoever makes them", refused(() => Custom.create(w, { ...base, horseId: "a1" }), "one"));
  ok("somebody else's horse cannot be entered", refused(() => Custom.create(w0, { ...base, horseId: "b1" }), "registered"));
  ok("a horse at home is not entered", refused(() => Custom.create(w0, { ...base, away: false }), "home"));
  const lapsed = structuredClone(w0);
  lapsed.stalls.find((s) => s.horseId === "a1").until = T0 + MIN;
  ok("a horse whose stall is not paid to the race is refused", refused(() => Custom.create(lapsed, base), "stall"));
  const poor = structuredClone(w0);
  poor.balances.ana = 5;
  ok("a fee needs the tokens", refused(() => Custom.create(poor, { ...base, fee: 50 }), "money"));
  ok("a horse whose career is over runs friendly races and not races with a fee", Custom.create(w0, { ...base, left: 0 }).custom.races.length === 1 && refused(() => Custom.create(w0, { ...base, fee: 50, left: 0 }), "career"));
}

/* ---------- joining, leaving, the password ---------- */
{
  let w = Custom.create(start(), { ...base, fee: 100, open: false, pass: "galope", max: 3 });
  const id = w.custom.races[0].id;
  ok("the fee is held, not spent", w.balances.stakes === 100 && w.balances.ana === World.FAUCET - World.REGISTER_FEE - World.HOUSE_RENT - 100 && World.audit(w).ok, String(w.balances.ana));
  ok("the password is not kept as it was typed", !JSON.stringify(w.custom).includes("galope") && w.custom.races[0].lock.length === 64);
  ok("a closed race refuses a wrong password, and no password", refused(() => Custom.join(w, { userId: "bia", raceId: id, horseId: "b1", value: V, pass: "trote", now: T0 }), "pass") && refused(() => Custom.join(w, { userId: "bia", raceId: id, horseId: "b1", value: V, now: T0 }), "pass"));
  const before = w.balances.bia;
  w = Custom.join(w, { userId: "bia", raceId: id, horseId: "b1", value: V, pass: "galope", now: T0 });
  ok("the right password lets a horse in, and its fee is held", w.custom.races[0].entries.length === 2 && w.balances.bia === before - 100 && w.balances.stakes === 200);
  ok("one horse per player in a race", refused(() => Custom.join(w, { userId: "bia", raceId: id, horseId: "b1", value: V, pass: "galope", now: T0 }), "one"));
  ok("a horse of another class is refused", refused(() => Custom.join(w, { userId: "cid", raceId: id, horseId: "c1", value: 7, pass: "galope", now: T0 }), "class"));
  w = Custom.join(w, { userId: "cid", raceId: id, horseId: "c1", value: V, pass: "galope", now: T0 });
  ok("a race takes no more than its maximum", refused(() => Custom.join(w, { userId: "dri", raceId: id, horseId: "d1", value: V, pass: "galope", now: T0 }), "full"));
  ok("entries close on time", refused(() => Custom.leave(w, { userId: "cid", raceId: id, now: w.custom.races[0].closesAt }), "closed"));
  const left = Custom.leave(w, { userId: "cid", raceId: id, now: T0 + MIN });
  ok("who leaves gets the fee back", left.custom.races[0].entries.length === 2 && left.balances.cid === w.balances.cid + 100 && left.balances.stakes === 200 && World.audit(left).ok);
  ok("who made the race does not leave it: she cancels it", refused(() => Custom.leave(w, { userId: "ana", raceId: id, now: T0 + MIN }), "creator"));
  ok("only who made it cancels it", refused(() => Custom.cancel(w, { userId: "bia", raceId: id, now: T0 + MIN }), "creator"));
  const off = Custom.cancel(w, { userId: "ana", raceId: id, now: T0 + MIN });
  ok("cancelled, every fee goes back", off.custom.races[0].state === "void" && off.custom.races[0].why === "cancelled" && (off.balances.stakes ?? 0) === 0 && ["ana", "bia", "cid"].every((p) => off.balances[p] === w.balances[p] + 100) && World.audit(off).ok);
  ok("...and its maker may make another", Custom.create(off, { ...base, now: T0 + 2 * MIN }).custom.races.length === 2);
  // a horse is in one race at a time, the League's meetings counted
  const lg = League.ensureMeetings(start(), T0, { every: 15 * MIN, closeBefore: MIN, ahead: 4 });
  const meeting = lg.league.meetings.find((m) => m.class === "C");
  const inLeague = League.enter(lg, { userId: "ana", horseId: "a1", value: V, meetingId: meeting.id, now: T0 });
  ok("a horse entered in a League meeting does not open a race", refused(() => Custom.create(inLeague, base), "entered"));
  const inRace = Custom.create(lg, base);
  ok("...and a horse in a players' race is not entered in a League meeting", refused(() => League.enter(inRace, { userId: "ana", horseId: "a1", value: V, meetingId: meeting.id, now: T0 }), "entered"));
}

/* ---------- the post, and a race with a fee ---------- */
{
  let w = Custom.create(start(), { ...base, fee: 100, min: 3, max: 4 });
  const id = w.custom.races[0].id;
  w = Custom.join(w, { userId: "bia", raceId: id, horseId: "b1", value: V, now: T0 });
  const short = Custom.post(w, id);
  ok("without its minimum a race is called off and every fee returned", short.custom.races[0].state === "void" && short.custom.races[0].why === "short" && (short.balances.stakes ?? 0) === 0 && short.balances.bia === w.balances.bia + 100 && World.audit(short).ok);
  w = Custom.join(w, { userId: "cid", raceId: id, horseId: "c1", value: V, now: T0 });
  w = Custom.post(w, id);
  ok("with its minimum it goes to the post", w.custom.races[0].state === "posted" && Custom.post(w, id) === w);
  ok("at the post nobody joins, leaves or cancels", refused(() => Custom.join(w, { userId: "dri", raceId: id, horseId: "d1", value: V, now: T0 }), "closed") && refused(() => Custom.leave(w, { userId: "bia", raceId: id, now: T0 }), "closed") && refused(() => Custom.cancel(w, { userId: "ana", raceId: id, now: T0 }), "closed"));
  ok("a result that leaves a horse out, or names another, is refused", refused(() => Custom.settle(w, id, { order: order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"]), now: T0 }), "result") && refused(() => Custom.settle(w, id, { order: order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"], ["zz", "cid", "X"]), now: T0 }), "result"));
  const bank = { ...w.balances };
  const points = JSON.stringify(w.league?.points ?? {});
  const done = Custom.settle(w, id, { order: order(["b1", "bia", "Beta"], ["c1", "cid", "Gama"], ["a1", "ana", "Alfa"]), hash: "h", now: T0 + 12 * MIN });
  const r = done.custom.races[0];
  // 300 in fees: 240 to the purse, 30 burned, 30 to the treasury; the purse 50/25/15 and the rest to the winner
  ok("the fees are divided as the League's are", r.result.fees === 300 && r.result.purse === 240 && done.balances.burned === (bank.burned ?? 0) + 30 && done.balances.treasury === (bank.treasury ?? 0) + 30);
  ok("the purse is paid 50 / 25 / 15, the winner taking what nobody ran for", done.balances.cid === bank.cid + 60 && done.balances.ana === bank.ana + 36 && done.balances.bia === bank.bia + 144 && r.result.order.map((x) => x.prize).join() === "144,60,36", r.result.order.map((x) => x.prize).join());
  ok("nothing stays held, the prize pool is as it was, and the world adds up", (done.balances.stakes ?? 0) === 0 && done.balances.prizes === bank.prizes && World.audit(done).ok);
  ok("a race with a fee is a start of each horse's career", ["a1", "b1", "c1"].every((h) => done.league.record[h].starts === 1));
  ok("...and scores nothing else: no points, no trophy, no win in the League's record", JSON.stringify(done.league.points ?? {}) === points && !(done.league.trophies ?? []).length && done.league.record.b1.wins === 0 && done.league.record.b1.earned === 0);
  ok("it is settled once", refused(() => Custom.settle(done, id, { order: order(["b1", "bia", "Beta"], ["c1", "cid", "Gama"], ["a1", "ana", "Alfa"]), now: T0 }), "state"));
  // two runners: the winner takes three quarters
  let duel = Custom.create(start(), { ...base, fee: 200 });
  duel = Custom.join(duel, { userId: "bia", raceId: "P1", horseId: "b1", value: V, now: T0 });
  const d0 = { ...duel.balances };
  duel = Custom.settle(Custom.post(duel, "P1"), "P1", { order: order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"]), now: T0 });
  ok("in a race of two the winner takes 75% of the purse and the other 25%", duel.balances.ana === d0.ana + 240 && duel.balances.bia === d0.bia + 80 && World.audit(duel).ok);
  // the purse divided as its maker chose (0.90)
  const run = (prize, n) => {
    let r = Custom.create(start(), { ...base, fee: 100, ...(prize === undefined ? { prize: undefined } : { prize }) });
    r = Custom.join(r, { userId: "bia", raceId: "P1", horseId: "b1", value: V, now: T0 });
    if (n === 3) r = Custom.join(r, { userId: "cid", raceId: "P1", horseId: "c1", value: V, now: T0 });
    const b0 = { ...r.balances };
    r = Custom.settle(Custom.post(r, "P1"), "P1", { order: n === 3 ? order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"], ["c1", "cid", "Gama"]) : order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"]), now: T0 });
    return { won: [r.balances.ana - b0.ana, r.balances.bia - b0.bia, r.balances.cid - b0.cid], audit: World.audit(r).ok, race: r.custom.races[0] };
  };
  const all2 = run("all", 2);
  ok("winner takes all: in a race of two at 100 the winner has the whole purse of 160 and the other nothing", all2.won[0] === 160 && all2.won[1] === 0 && all2.audit, JSON.stringify(all2.won));
  ok("winner takes all is what a race has when nothing is chosen", run(undefined, 2).won[0] === 160 && Custom.PRIZE_DEFAULT === "all");
  const all3 = run("all", 3);
  ok("winner takes all with three: 240 to the winner", all3.won[0] === 240 && all3.won[1] === 0 && all3.won[2] === 0 && all3.audit);
  const two3 = run("two", 3);
  ok("the first two: 70% and 30%", two3.won[0] === 168 && two3.won[1] === 72 && two3.won[2] === 0 && two3.audit, JSON.stringify(two3.won));
  const three3 = run("three", 3);
  ok("the first three: 60%, 30% and 10%", three3.won[0] === 144 && three3.won[1] === 72 && three3.won[2] === 24 && three3.audit, JSON.stringify(three3.won));
  const three2 = run("three", 2);
  ok("three places and two horses: the winner takes the share nobody ran for", three2.won[0] === 112 && three2.won[1] === 48 && three2.audit, JSON.stringify(three2.won));
  ok("a way of dividing that is not offered is refused", refused(() => Custom.create(start(), { ...base, fee: 100, prize: "mine" }), "prize") && refused(() => Custom.create(start(), { ...base, prize: "__proto__" }), "prize"));
  ok("every way offered adds up to the whole purse", Object.values(Custom.PRIZES).every((shares) => Math.abs(shares.reduce((n, x) => n + x, 0) - 1) < 1e-9));
  {
    // a race made before the choice existed is still divided among the first four
    let old = Custom.create(start(), { ...base, fee: 100 });
    old = Custom.join(old, { userId: "bia", raceId: "P1", horseId: "b1", value: V, now: T0 });
    delete old.custom.races[0].prize;
    const b0 = { ...old.balances };
    ok("an older race, with no choice kept, is shown as the first four", Custom.view(old, "ana").open[0].prize === "four");
    old = Custom.settle(Custom.post(old, "P1"), "P1", { order: order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"]), now: T0 });
    ok("...and paid as it was promised: 120 and 40", old.balances.ana - b0.ana === 120 && old.balances.bia - b0.bia === 40);
  }
  ok("a player is told how each race divides its purse, and the ways on offer", Custom.view(Custom.create(start(), { ...base, fee: 100, prize: "two" }), "bia").open[0].prize === "two" && Object.keys(Custom.view(start(), "ana").rules.prizes).join() === "all,two,three,four" && Custom.view(start(), "ana").rules.prizeDefault === "all");
}

/* ---------- a friendly race ---------- */
{
  let w = Custom.create(start(), base);
  w = Custom.join(w, { userId: "bia", raceId: "P1", horseId: "b1", value: V, now: T0 });
  const bank = JSON.stringify(w.balances);
  w = Custom.post(w, "P1");
  const done = Custom.settle(w, "P1", { order: order(["a1", "ana", "Alfa"], ["b1", "bia", "Beta"]), now: T0 });
  ok("a friendly race moves no token at all", JSON.stringify(done.balances) === bank && done.custom.races[0].result.purse === 0 && World.audit(done).ok);
  ok("...and is not a start of anybody's career", !done.league?.record?.a1 && !done.league?.record?.b1);
  ok("its result is kept, with who won", done.custom.races[0].state === "run" && done.custom.races[0].result.order[0].horseId === "a1");
}

/* ---------- a scratched horse, a fault, and what is kept ---------- */
{
  let w = Custom.create(start(), { ...base, fee: 50 });
  w = Custom.join(w, { userId: "bia", raceId: "P1", horseId: "b1", value: V, now: T0 });
  const s = Custom.scratch(w, "P1", "bia");
  ok("a horse that cannot run is taken out with its fee back", s.custom.races[0].entries.length === 1 && s.balances.bia === w.balances.bia + 50 && World.audit(s).ok);
  const f = Custom.callOff(Custom.post(w, "P1"), "P1", "restart");
  ok("a race found at the post after a fault is called off, fees returned", f.custom.races[0].state === "void" && f.custom.races[0].why === "restart" && (f.balances.stakes ?? 0) === 0 && World.audit(f).ok);
  let many = start();
  for (let i = 0; i < Custom.KEEP_DONE + 6; i += 1) {
    many = Custom.create(many, { ...base, now: T0 + i });
    many = Custom.cancel(many, { userId: "ana", raceId: many.custom.races.at(-1).id, now: T0 + i });
  }
  ok("only the last races are kept", many.custom.races.length === Custom.KEEP_DONE && many.custom.races.at(-1).id === `P${Custom.KEEP_DONE + 6}`);
}

/* ---------- what a player is shown ---------- */
{
  let w = Custom.create(start(), { ...base, fee: 100, open: false, pass: "galope" });
  w = Custom.join(w, { userId: "bia", raceId: "P1", horseId: "b1", value: V, pass: "galope", now: T0 });
  const names = { ana: "Haras Ana", bia: "Haras Bia" };
  const seen = Custom.view(w, "bia", { nameOf: (id) => names[id] ?? null });
  const row = seen.open[0];
  ok("a player sees the race, who made it by stable name, and her own horse in it", row.by === "Haras Ana" && row.creator === false && row.mine === "b1" && row.entered === 2 && row.fee === 100 && row.open === false && row.min === 2 && row.max === 4);
  ok("...and no account, no password and no hash of it", !/ana"|bia"|galope|lock|salt/.test(JSON.stringify(seen).replace(/Haras Ana|Haras Bia/g, "")), JSON.stringify(seen.open[0]).slice(0, 160));
  ok("its maker is told it is hers", Custom.view(w, "ana", {}).open[0].creator === true);
  ok("the rules a form needs come with it", seen.rules.goings.length === 7 && seen.rules.fee.min === Custom.FEE_BAND.min && seen.rules.minutes.includes(10) && seen.rules.maxRunners === League.FIELD);
  const done = Custom.settle(Custom.post(w, "P1"), "P1", { order: order(["b1", "bia", "Beta"], ["a1", "ana", "Alfa"]), now: T0 });
  const after = Custom.view(done, "bia", { nameOf: (id) => names[id] ?? null });
  ok("a race that was run is among the last, with its result and who is who", after.open.length === 0 && after.last[0].result.order[0].mine === true && after.last[0].result.order[0].stable === "Haras Bia" && after.last[0].result.order[0].prize === 120);
}

/* ---------- against the real server: a closed race with a fee, made, joined, ridden and settled ---------- */
{
  const { spawn } = await import("node:child_process");
  const { mkdtemp, rm, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-custom-"));
  const port = 9700 + Math.floor(Math.random() * 90);
  const url = `http://127.0.0.1:${port}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = async (path, { method = "GET", token, body } = {}) => {
    const res = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  const child = spawn(process.execPath, [join(root, "server/index.mjs")], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "3600", DEV_MAIL: "1", ACTION_LIMIT: "600", STUDBOOK_WORLD: "test", LIVE_SPEED: "30", LIVE_AHEAD_MS: "400", RACE_MINUTE_MS: "2500", RACE_CLOSE_MS: "2500" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (d) => process.stderr.write(d));
  try {
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* not up yet */ } await sleep(100); }
    const newPlayer = async (email) => {
      const reg = await api("/api/register", { method: "POST", body: { email, password: "correct horse battery" } });
      const token = reg.json.token;
      const horse = reg.json.state.view.horses.find((h) => !h.retired && h.age >= 2);
      await api("/api/world/grant", { method: "POST", token, body: {} });
      await api("/api/world/register", { method: "POST", token, body: { horseId: horse.id, harasId: "casa" } });
      return { token, horse, id: reg.json.user.id };
    };
    const ana = await newPlayer("corrida-a@studbook.test");
    const bia = await newPlayer("corrida-b@studbook.test");
    const cid = await newPlayer("corrida-c@studbook.test");
    const worldOf = async (p) => (await api("/api/world", { token: p.token })).json.world;
    const before = { ana: (await worldOf(ana)).balance, bia: (await worldOf(bia)).balance };
    const burnedBefore = (await api("/api/metrics")).json.world.burned;
    ok("server: a player is sent the rules a race may have", (await worldOf(ana)).races.rules.goings.length === 7 && (await worldOf(ana)).races.open.length === 0);
    // a race for any class, closed, with a fee, off in three of the server's short minutes
    const made = await api("/api/world/race/create", { method: "POST", token: ana.token, body: { horseId: ana.horse.id, going: "mile", class: "any", min: 2, max: 3, fee: 100, prize: "all", open: false, pass: "galope", minutes: 3 } });
    ok("server: a player makes a race", made.status === 200 && made.json.world.races.open.length === 1 && made.json.world.races.open[0].creator === true && made.json.world.balance === before.ana - 100, JSON.stringify(made.json.error ?? made.json.world?.races?.open?.[0]));
    const raceId = made.json.world.races.open[0].id;
    ok("server: a wrong setting is refused and says why", (await api("/api/world/race/create", { method: "POST", token: cid.token, body: { horseId: cid.horse.id, going: "mile", class: "any", min: 9, max: 3, fee: 0, open: true, minutes: 3 } })).json.code === "runners" && (await api("/api/world/race/create", { method: "POST", token: cid.token, body: { horseId: cid.horse.id, going: "mile", class: "any", min: 2, max: 3, fee: 50, prize: "half", open: true, minutes: 3 } })).json.code === "prize");
    const seen = (await worldOf(bia)).races.open[0];
    ok("server: another player sees it, closed, with its fee, and nobody's account or password", seen.id === raceId && seen.open === false && seen.fee === 100 && seen.creator === false && !JSON.stringify(seen).includes("galope") && !JSON.stringify(seen).includes(ana.id));
    ok("server: the wrong password does not get in, and charges nothing", (await api("/api/world/race/join", { method: "POST", token: bia.token, body: { raceId, horseId: bia.horse.id, pass: "trote" } })).json.code === "pass" && (await worldOf(bia)).balance === before.bia);
    const joined = await api("/api/world/race/join", { method: "POST", token: bia.token, body: { raceId, horseId: bia.horse.id, pass: "galope" } });
    ok("server: the right one does, and the fee is held", joined.status === 200 && joined.json.world.races.open[0].mine === bia.horse.id && joined.json.world.balance === before.bia - 100, joined.json.error);
    ok("server: a horse in a race is not entered in a League meeting meanwhile", await (async () => { const w = await worldOf(bia); const m = w.league.upcoming.find((x) => x.class === w.league.classes[bia.horse.id]); return !m || (await api("/api/world/league/enter", { method: "POST", token: bia.token, body: { meetingId: m.id, horseId: bia.horse.id } })).json.code === "entered"; })());
    // to the post, live, ridden
    let live = (await api(`/api/league/live?meeting=${raceId}`, { token: ana.token })).json;
    ok("server: before the off the race is waited for like a meeting", live.phase === "waiting" && live.mine === true, JSON.stringify(live));
    for (let i = 0; i < 120 && live.phase === "waiting"; i += 1) { await sleep(200); live = (await api(`/api/league/live?meeting=${raceId}`, { token: ana.token })).json; }
    ok("server: it goes to the post with the players' horses and nobody else's", (live.phase === "countdown" || live.phase === "running") && live.race.runners.length === 2 && live.race.runners.filter((r) => r.mine).length === 1, `${live.phase} ${live.race?.runners?.length}`);
    for (let i = 0; i < 60 && live.phase !== "running"; i += 1) { await sleep(100); live = (await api(`/api/league/live?meeting=${raceId}`, { token: ana.token })).json; }
    const tick = Math.ceil(live.elapsed * 10) + 20;
    const rode = (await api("/api/league/live/order", { method: "POST", token: ana.token, body: { meeting: raceId, inputs: [{ tick, order: "push" }] } })).json;
    ok("server: its maker rides her horse", rode.race?.ride?.receipts.some((r) => r.order === "push"), JSON.stringify(rode.race?.ride?.receipts ?? rode));
    ok("server: somebody with no horse in it watches and cannot ride", (await api(`/api/league/live?meeting=${raceId}`, { token: cid.token })).json.race.runners.every((r) => !r.mine) && (await api("/api/league/live/order", { method: "POST", token: cid.token, body: { meeting: raceId, inputs: [{ tick: tick + 5, order: "push" }] } })).status === 400);
    let w = await worldOf(ana);
    for (let i = 0; i < 120 && !w.races.last.some((r) => r.id === raceId); i += 1) { await sleep(250); w = await worldOf(ana); }
    const done = w.races.last.find((r) => r.id === raceId);
    ok("server: the race is settled from the race that was ridden", Boolean(done) && done.state === "run" && done.result.order.length === 2 && done.result.purse === 160, JSON.stringify(done?.result));
    const after = { ana: w.balance, bia: (await worldOf(bia)).balance };
    const prizeOf = (mine) => done.result.order.find((r) => r.mine === mine).prize;
    ok("server: each balance is the fee out and the prize in, the whole purse of 160 to the winner and nothing to the other", after.ana === before.ana - 100 + prizeOf(true) && after.ana + after.bia === before.ana + before.bia - 40 && [160, 0].includes(prizeOf(true)) && prizeOf(true) + prizeOf(false) === 160 && seen.prize === "all", `${before.ana}→${after.ana} ${before.bia}→${after.bia}`);
    ok("server: it counted as a start of each horse's career", w.career[ana.horse.id].starts === 1 && (await worldOf(bia)).career[bia.horse.id].starts === 1);
    ok("server: it scored no points and left no trophy", !w.league.table.length && !w.league.trophies.mine.length);
    const metrics = (await api("/api/metrics")).json.world;
    ok("server: the token adds up, 20 were burned, and nothing was minted for it", metrics.audit === true && metrics.minted === 3 * World.FAUCET && metrics.burned === burnedBefore + 20, `${burnedBefore} → ${metrics.burned}`);
    const disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
    ok("server: on disk nothing is left held, and the password is not there", (disk.balances.stakes ?? 0) === 0 && !JSON.stringify(disk).includes("galope"));
    // a friendly race that does not get its minimum is called off, and its maker may make another
    const lone = await api("/api/world/race/create", { method: "POST", token: cid.token, body: { horseId: cid.horse.id, going: "sprint", class: "any", min: 2, max: 8, fee: 0, open: true, minutes: 3 } });
    ok("server: a friendly race is made at no cost", lone.status === 200 && lone.json.world.balance === (await worldOf(cid)).balance);
    let wc = await worldOf(cid);
    for (let i = 0; i < 80 && wc.races.open.length; i += 1) { await sleep(250); wc = await worldOf(cid); }
    ok("server: alone at the close of entries, it is called off for want of its minimum", wc.races.last[0]?.state === "void" && wc.races.last[0]?.why === "short" && wc.career[cid.horse.id].starts === 0);
  } catch (error) {
    ok("server: the players' race ran end to end", false, error.stack ?? String(error));
  } finally {
    child.kill("SIGKILL");
    await sleep(200);
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

console.log(bad ? `\n${bad} of ${count} custom race case(s) failed.` : `\n${count} custom race cases passed.`);
process.exit(bad ? 1 : 0);
