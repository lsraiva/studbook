#!/usr/bin/env node
/**
 * Leasing a horse for the official league: an owner offers, a rider takes, the prize is split.
 *
 *   node tests/lease.test.mjs
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as World from "../server/world.mjs";
import * as League from "../server/league.mjs";
import * as Lease from "../server/lease.mjs";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const refused = (fn, code) => { try { fn(); return false; } catch (error) { return error instanceof World.WorldError && (!code || error.code === code); } };
const MIN = 60_000, DAY = 86_400_000;
const EVERY = 15 * MIN, CLOSE = MIN;
const T0 = Math.floor(1_800_000_000_000 / EVERY) * EVERY + 5 * MIN;
const opts = { every: EVERY, closeBefore: CLOSE, ahead: 4 };
const VALUE = { C: 4, B: 5.5, A: 7 };

function start() {
  let w = World.freshWorld();
  for (const id of ["ana", "bia", "cid"]) w = World.grant(w, id);
  w = World.registerHorse(w, { userId: "ana", horseId: "a1", horseName: "Alfa", harasId: "casa", now: T0 });
  w = World.registerHorse(w, { userId: "ana", horseId: "a2", horseName: "Aurora", harasId: "casa", now: T0 });
  w = World.registerHorse(w, { userId: "ana", horseId: "a3", horseName: "Astro", harasId: "casa", now: T0 });
  w = World.registerHorse(w, { userId: "cid", horseId: "c1", horseName: "Gama", harasId: "casa", now: T0 });
  return League.ensureMeetings(w, T0, opts);
}

/* ---------------------------------------------------------------- the rules */
{
  const w0 = start();
  ok("a world saved before leasing has no leases and nothing to sweep", Lease.sweep({ ...w0, leases: undefined }, T0).leases === undefined && Lease.leaseView({ ...w0, leases: undefined }, "bia", { now: T0 }).market.length === 0);
  ok("only the owner offers a horse, and only a registered one", refused(() => Lease.offer(w0, { userId: "bia", horseId: "a1", share: 40, now: T0 }), "owner") && refused(() => Lease.offer(w0, { userId: "ana", horseId: "zz", share: 40, now: T0 }), "registered"));
  ok("the rider's share is inside its band, in whole percent", refused(() => Lease.offer(w0, { userId: "ana", horseId: "a1", share: 19, now: T0 }), "band") && refused(() => Lease.offer(w0, { userId: "ana", horseId: "a1", share: 71, now: T0 }), "band") && refused(() => Lease.offer(w0, { userId: "ana", horseId: "a1", share: 40.5, now: T0 }), "band"));
  let w = Lease.offer(w0, { userId: "ana", horseId: "a1", share: 40, now: T0 });
  ok("an offer costs nothing and moves no token", JSON.stringify(w.balances) === JSON.stringify(w0.balances) && w.leases.a1.state === "offered" && World.audit(w).ok);
  ok("a horse is offered once", refused(() => Lease.offer(w, { userId: "ana", horseId: "a1", share: 50, now: T0 }), "leased"));
  ok("nobody takes her own horse, or one that is not on offer", refused(() => Lease.take(w, { userId: "ana", horseId: "a1", now: T0 }), "own") && refused(() => Lease.take(w, { userId: "bia", horseId: "a2", now: T0 }), "offer"));
  ok("a horse whose stall has lapsed cannot be taken", refused(() => Lease.take(w, { userId: "bia", horseId: "a1", now: T0 + 8 * DAY }), "stall"));

  // a certificate is part of what the market tells
  {
    const sheet = { value: 5.52, class: "B", age: 3, courses: [{ going: "mile", score: 5.9 }] };
    const cw = World.certify(w, { userId: "ana", horseId: "a1", sheet, now: T0 });
    ok("a certified horse shows its certificate on the market, an uncertified one none", Lease.leaseView(cw, "bia", { now: T0 }).market[0].cert.value === 5.52 && Lease.leaseView(w, "bia", { now: T0 }).market[0].cert === null);
  }

  // seen from each side while it is on offer
  const names = { ana: "Haras da Ana", bia: "Haras da Bia" };
  const see = (world, who, now = T0) => Lease.leaseView(world, who, { now, nameOf: (id) => names[id] ?? null, infoOf: () => ({ class: "B", age: 3, sex: "M" }) });
  ok("others see it on the market, by stable name, with its share and class", see(w, "bia").market.length === 1 && see(w, "bia").market[0].stable === "Haras da Ana" && see(w, "bia").market[0].share === 40 && see(w, "bia").market[0].class === "B");
  ok("the owner sees it among her own, not on the market", see(w, "ana").market.length === 0 && see(w, "ana").mine[0].state === "offered");
  ok("no account id is in a view of the leases", !/"ana"|"bia"|"cid"/.test(JSON.stringify(see(w, "bia"))));

  // while only offered, the owner still enters it herself
  const m = w.league.meetings[0];
  const v = VALUE[m.class];
  ok("a horse merely on offer is still its owner's to enter", League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: m.id, now: T0 }).league.meetings[0].entries.length === 1);
  ok("...and cannot be taken while it is entered", refused(() => Lease.take(League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: m.id, now: T0 }), { userId: "bia", horseId: "a1", now: T0 }), "entered"));

  // taken
  w = Lease.take(w, { userId: "bia", horseId: "a1", now: T0 });
  ok("a lease is for a week, and nothing is paid for it", w.leases.a1.state === "taken" && w.leases.a1.until === T0 + 7 * DAY && JSON.stringify(w.balances) === JSON.stringify(w0.balances));
  ok("it is no longer on the market", see(w, "cid").market.length === 0 && see(w, "bia").riding.length === 1 && see(w, "ana").mine[0].rider === "Haras da Bia");
  ok("a leased horse is entered by its rider, not its owner, nor anybody else", refused(() => League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: m.id, now: T0 }), "leased") && refused(() => League.enter(w, { userId: "cid", horseId: "a1", value: v, meetingId: m.id, now: T0 }), "registered"));
  let two = Lease.offer(w, { userId: "ana", horseId: "a2", share: 30, now: T0 });
  two = Lease.take(two, { userId: "bia", horseId: "a2", now: T0 });
  two = Lease.offer(two, { userId: "ana", horseId: "a3", share: 30, now: T0 });
  ok("an account rides at most two leased horses", refused(() => Lease.take(two, { userId: "bia", horseId: "a3", now: T0 }), "limit"));

  // the rider enters, and the prize is split
  const before = { ana: w.balances.ana, bia: w.balances.bia };
  let e = League.enter(w, { userId: "bia", horseId: "a1", value: v, meetingId: m.id, now: T0 });
  const fee = { rider: Math.ceil((League.ENTRY_FEE * 40) / 100), owner: League.ENTRY_FEE - Math.ceil((League.ENTRY_FEE * 40) / 100) };
  ok("the entry fee is shared as the prize will be: 40% the rider, 60% the owner", fee.rider === 20 && fee.owner === 30 && e.balances.bia === before.bia - fee.rider && e.balances.ana === before.ana - fee.owner && e.balances.stakes === League.ENTRY_FEE && e.league.meetings[0].entries[0].ownerId === "ana" && e.league.meetings[0].entries[0].share === 40 && World.audit(e).ok);
  ok("taken out before entries close, each side has its part back", JSON.stringify(League.withdraw(e, { userId: "bia", meetingId: m.id, now: T0 }).balances) === JSON.stringify({ ...w.balances, stakes: 0 }) || (League.withdraw(e, { userId: "bia", meetingId: m.id, now: T0 }).balances.bia === before.bia && League.withdraw(e, { userId: "bia", meetingId: m.id, now: T0 }).balances.ana === before.ana));
  ok("...and so too if the meeting is called off", League.callOff(e, m.id).balances.bia === before.bia && League.callOff(e, m.id).balances.ana === before.ana && World.audit(League.callOff(e, m.id)).ok);
  const broke = structuredClone(w); const drained = broke.balances.ana - 10; broke.balances.ana = 10; broke.balances.treasury = (broke.balances.treasury ?? 0) + drained; broke.books.ana.x = -drained; (broke.books.treasury ??= {}).x = drained;
  ok("an owner who cannot pay her part stops the entry, and nothing is charged", refused(() => League.enter(broke, { userId: "bia", horseId: "a1", value: v, meetingId: m.id, now: T0 }), "ownerMoney"));
  ok("a lease cannot end while the horse is entered", refused(() => Lease.end(e, { userId: "ana", horseId: "a1", now: T0 }), "entered") && refused(() => Lease.end(e, { userId: "bia", horseId: "a1", now: T0 }), "entered"));
  e = League.enter(e, { userId: "cid", horseId: "c1", value: v, meetingId: m.id, now: T0 });
  e = League.post(e, m.id);
  const order = [{ horseId: "a1", userId: "bia", name: "Alfa" }, { horseId: "h1", userId: null, name: "Casa" }, { horseId: "c1", userId: "cid", name: "Gama" }];
  const s = League.settle(e, m.id, { order, now: m.startsAt + MIN });
  const won = s.league.meetings[0].result.order[0];
  const riders = Math.floor((won.prize * 40) / 100);
  ok("the winner's prize is split: 40% to the rider, the rest to the owner", s.balances.bia === before.bia - fee.rider + riders && s.balances.ana === before.ana - fee.owner + won.prize - riders && won.rider === riders && World.audit(s).ok, `${won.prize} = ${riders} + ${won.prize - riders}`);
  ok("rider and owner end the race with the same return on what each put in", Math.abs((riders - fee.rider) / fee.rider - (won.prize - riders - fee.owner) / fee.owner) < 0.05, `${riders}/${fee.rider} vs ${won.prize - riders}/${fee.owner}`);
  ok("each side has it in her books under its own name", s.books.bia.prize === riders && s.books.ana.leasePrize === won.prize - riders);
  ok("the points are the rider's, the record the horse's", s.league.points[new Date(m.startsAt).toISOString().slice(0, 7)].bia === 10 && !s.league.points[new Date(m.startsAt).toISOString().slice(0, 7)].ana && s.league.record.a1.wins === 1 && s.league.record.a1.earned === won.prize);
  ok("a horse that is not leased is paid whole, as before", s.balances.cid === w.balances.cid - League.ENTRY_FEE + s.league.meetings[0].result.order[2].prize && s.league.meetings[0].result.order[2].rider === undefined);
  ok("no account id is in the league's view of a leased runner", !/"ana"|"bia"|"cid"/.test(JSON.stringify(League.leagueView(s, "cid", { now: T0, nameOf: (id) => names[id] ?? null }))));

  // ending
  ok("only the two sides end a lease", refused(() => Lease.end(s, { userId: "cid", horseId: "a1", now: T0 }), "owner") && refused(() => Lease.end(s, { userId: "ana", horseId: "zz", now: T0 }), "offer"));
  const ended = Lease.end(s, { userId: "bia", horseId: "a1", now: m.startsAt + MIN });
  ok("after the race either side ends it, and the horse is its owner's to enter again", !ended.leases.a1 && Lease.end(s, { userId: "ana", horseId: "a1", now: m.startsAt + MIN }).leases.a1 === undefined);
  const m2 = ended.league.meetings.find((x) => x.state === "open" && x.class === m.class) ?? null;
  ok("...by its owner", !m2 || League.enter(ended, { userId: "ana", horseId: "a1", value: v, meetingId: m2.id, now: T0 }).league.meetings.find((x) => x.id === m2.id).entries.length === 1);
  ok("the owner takes an offer back", !Lease.end(Lease.offer(w0, { userId: "ana", horseId: "a2", share: 30, now: T0 }), { userId: "ana", horseId: "a2", now: T0 }).leases.a2);

  // the week runs out
  ok("when the week is over the lease is swept, and not before", Lease.sweep(w, T0 + 6 * DAY) === w && !Lease.sweep(w, T0 + 7 * DAY).leases.a1);
  ok("...and a lapsed lease no longer binds the horse", Lease.activeLease(w, "a1", T0 + 7 * DAY) === null && Lease.activeLease(w, "a1", T0) !== null && see(w, "bia", T0 + 7 * DAY).riding.length === 0);
  ok("an offer does not lapse by itself", Lease.sweep(Lease.offer(w0, { userId: "ana", horseId: "a2", share: 30, now: T0 }), T0 + 30 * DAY).leases.a2.state === "offered");
  ok("a horse that is gone takes its lease with it", !World.forget(w, ["a1"]).leases.a1 && World.audit(World.forget(w, ["a1"])).ok);
  let foal = World.payCare(w0, { userId: "ana", horseId: "a2", now: T0 });
  foal = World.bornRegistered(foal, { userId: "ana", damId: "a2", foals: [{ id: "f1", name: "Potro" }], now: T0 });
  ok("a foal at foot cannot be offered", refused(() => Lease.offer(foal, { userId: "ana", horseId: "f1", share: 40, now: T0 }), "stall"));
}

/* ---------------------------------------------------------------- the server */
{
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-lease-"));
  const port = 9500 + Math.floor(Math.random() * 90);
  const base = `http://127.0.0.1:${port}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = async (path, { method = "GET", token, body } = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  const child = spawn(process.execPath, [join(root, "server/index.mjs")], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "3600", DEV_MAIL: "1", ACTION_LIMIT: "600", STUDBOOK_WORLD: "test", LEAGUE_EVERY_MS: "8000", LEAGUE_CLOSE_MS: "2500", LIVE_SPEED: "30", LIVE_AHEAD_MS: "400" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (d) => process.stderr.write(d));
  try {
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await sleep(100); }
    const signUp = async (email) => {
      const reg = await api("/api/register", { method: "POST", body: { email, password: "correct horse battery" } });
      await api("/api/world/grant", { method: "POST", token: reg.json.token, body: {} });
      return { token: reg.json.token, horse: reg.json.state.view.horses.find((h) => !h.retired && h.age >= 2), foal: reg.json.state.view.horses.find((h) => h.age < 2) };
    };
    const dona = await signUp("dona-arr@studbook.test");
    const joq = await signUp("joquei-arr@studbook.test");
    const post = (who, path, body) => api(`/api/world/${path}`, { method: "POST", token: who.token, body });
    await post(dona, "register", { horseId: dona.horse.id, harasId: "casa" });
    ok("server: nobody offers a horse that is not hers", (await post(joq, "lease/offer", { horseId: dona.horse.id, share: 40 })).status === 400);
    ok("server: a share outside the band is refused", (await post(dona, "lease/offer", { horseId: dona.horse.id, share: 90 })).status === 409);
    const offered = await post(dona, "lease/offer", { horseId: dona.horse.id, share: 40 });
    ok("server: the owner offers her horse", offered.status === 200 && offered.json.world.leases.mine.length === 1 && offered.json.world.leases.mine[0].state === "offered", JSON.stringify(offered.json.error ?? ""));
    let w = (await api("/api/world", { token: joq.token })).json.world;
    const lot = w.leases.market.find((row) => row.horseId === dona.horse.id);
    ok("server: another player sees it on the market, with its class and no account in it", Boolean(lot) && League.CLASSES.includes(lot.class) && lot.share === 40 && !/dona-arr|joquei-arr/.test(JSON.stringify(w)), JSON.stringify(w.leases.market));
    ok("server: the owner cannot take her own offer", (await post(dona, "lease/take", { horseId: dona.horse.id })).status === 409);
    const taken = await post(joq, "lease/take", { horseId: dona.horse.id });
    ok("server: the rider takes it, and is told its class to enter it", taken.status === 200 && taken.json.world.leases.riding.length === 1 && taken.json.world.league.classes[dona.horse.id] === lot.class);
    const mine = lot.class;
    // wait for a meeting of the right class with time to enter
    let target = null;
    for (let i = 0; i < 80 && !target; i += 1) {
      w = (await api("/api/world", { token: joq.token })).json.world;
      target = w.league.upcoming.find((m) => m.class === mine && m.state === "open" && m.closesAt - Date.now() > 1500);
      if (!target) await sleep(500);
    }
    const before = { joq: w.balance, dona: (await api("/api/world", { token: dona.token })).json.world.balance };
    ok("server: the owner cannot enter a horse she has leased out", (await post(dona, "league/enter", { meetingId: target.id, horseId: dona.horse.id })).status === 409);
    const entered = await post(joq, "league/enter", { meetingId: target.id, horseId: dona.horse.id });
    ok("server: the rider enters the leased horse and pays her 40% of the fee", entered.status === 200 && entered.json.world.balance === before.joq - 20 && entered.json.world.league.upcoming.find((m) => m.id === target.id).mine === dona.horse.id, JSON.stringify(entered.json.error ?? ""));
    ok("server: the lease cannot be ended with the horse entered", (await post(dona, "lease/end", { horseId: dona.horse.id })).status === 409);
    let live = (await api(`/api/league/live?meeting=${target.id}`, { token: joq.token })).json;
    for (let i = 0; i < 220 && live.phase !== "running" && live.state !== "void"; i += 1) { await sleep(200); live = (await api(`/api/league/live?meeting=${target.id}`, { token: joq.token })).json; }
    ok("server: the leased horse runs under its rider, who alone may ride it", live.phase === "running" && live.race.runners.filter((r) => r.mine).length === 1, `${live.phase} ${live.state ?? ""}`);
    const tick = Math.floor(live.elapsed * live.race.tickHz) + 6 * live.race.tickHz;
    const rode = await api("/api/league/live/order", { method: "POST", token: joq.token, body: { meeting: target.id, inputs: [{ tick, order: "push" }] } });
    ok("server: the rider's order is taken", rode.status === 200 && rode.json.race.ride?.receipts.some((r) => r.order === "push"), JSON.stringify(rode.json.error ?? ""));
    ok("server: the owner watches, and cannot ride", (await api("/api/league/live/order", { method: "POST", token: dona.token, body: { meeting: target.id, inputs: [{ tick: tick + 40, order: "hold" }] } })).status === 400);
    let done = rode.json;
    for (let i = 0; i < 120 && done.phase !== "finished"; i += 1) { await sleep(250); done = (await api(`/api/league/live?meeting=${target.id}`, { token: joq.token })).json; }
    for (let i = 0; i < 40; i += 1) { w = (await api("/api/world", { token: joq.token })).json.world; if (w.league.results.some((m) => m.id === target.id)) break; await sleep(250); }
    const result = w.league.results.find((m) => m.id === target.id);
    const place = result?.result.order.find((r) => r.mine);
    const riders = Math.floor(((place?.prize ?? 0) * 40) / 100);
    const donaNow = (await api("/api/world", { token: dona.token })).json.world;
    ok("server: the fee and the prize are both split 40 / 60 between rider and owner", Boolean(place) && w.balance === before.joq - 20 + riders && donaNow.balance === before.dona - 30 + place.prize - riders, `prize ${place?.prize}: rider ${w.balance - before.joq}, owner ${donaNow.balance - before.dona}`);
    const ended = await post(dona, "lease/end", { horseId: dona.horse.id });
    ok("server: after the race the owner ends the lease", ended.status === 200 && ended.json.world.leases.mine.length === 0 && (await api("/api/world", { token: joq.token })).json.world.leases.riding.length === 0);
    const disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
    ok("server: the token still adds up", World.audit(disk).ok && Object.keys(disk.leases).length === 0);
  } catch (error) {
    ok("server: the lease flow ran without an exception", false, error.stack ?? String(error));
  } finally {
    child.kill("SIGKILL");
    await sleep(250);
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

console.log(bad ? `\n${bad} lease case(s) failed.` : "\nlease cases passed.");
process.exit(bad ? 1 : 0);
