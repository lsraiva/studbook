#!/usr/bin/env node
/**
 * The official league: meetings on a schedule, entries, purses and points.
 *
 *   node tests/league.test.mjs
 */
import * as World from "../server/world.mjs";
import * as League from "../server/league.mjs";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const refused = (fn, code) => { try { fn(); return false; } catch (error) { return error instanceof World.WorldError && (!code || error.code === code); } };
const MIN = 60_000, DAY = 86_400_000;
const EVERY = 15 * MIN, CLOSE = MIN;
const T0 = Math.floor(1_800_000_000_000 / EVERY) * EVERY + 5 * MIN; // five minutes into a slot
const opts = { every: EVERY, closeBefore: CLOSE, ahead: 4 };

/** A world with three players who each hold tokens and a registered horse. */
function start() {
  let w = World.freshWorld();
  for (const id of ["ana", "bia", "cid"]) w = World.grant(w, id);
  w = World.registerHorse(w, { userId: "ana", horseId: "a1", horseName: "Alfa", harasId: "casa", now: T0 });
  w = World.registerHorse(w, { userId: "bia", horseId: "b1", horseName: "Beta", harasId: "casa", now: T0 });
  w = World.registerHorse(w, { userId: "cid", horseId: "c1", horseName: "Gama", harasId: "casa", now: T0 });
  return League.ensureMeetings(w, T0, opts);
}

/* ---------- classes and the card ---------- */
ok("a horse's class comes from its value", League.classOf(4.9) === "C" && League.classOf(5) === "B" && League.classOf(6.49) === "B" && League.classOf(6.5) === "A" && League.classOf(undefined) === "C");
{
  const w = start();
  const card = w.league.meetings;
  ok("the card holds the next four meetings, a quarter of an hour apart", card.length === 4 && card.every((m, i) => i === 0 || m.startsAt - card[i - 1].startsAt === EVERY) && card[0].startsAt > T0);
  ok("entries close a minute before the off", card.every((m) => m.startsAt - m.closesAt === CLOSE && m.state === "open"));
  ok("classes and courses take turns", new Set(card.map((m) => m.class)).size === 3 && new Set(card.map((m) => m.going)).size === 4);
  ok("asking again adds nothing", League.ensureMeetings(w, T0, opts) === w && League.ensureMeetings(w, T0 + MIN, opts) === w);
  ok("...until time moves on, and then the card is topped up", League.ensureMeetings(w, T0 + EVERY, opts).league.meetings.length === 5);
  ok("a meeting whose entries are already closed is not put on the card", League.ensureMeetings(World.freshWorld(), card[0].closesAt + 1, opts).league.meetings[0].id !== card[0].id);
  ok("a world with a card still adds up", World.audit(w).ok);
}

/* ---------- entering ---------- */
const VALUE = { C: 4, B: 5.5, A: 7 };
{
  let w = start();
  const m = w.league.meetings[0];
  const v = VALUE[m.class];
  const before = w.balances.ana;
  w = League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: m.id, now: T0 });
  ok("entering holds the fee", w.balances.ana === before - League.ENTRY_FEE && w.balances.stakes === League.ENTRY_FEE && World.audit(w).ok);
  ok("one horse per stable in a meeting", refused(() => League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: m.id, now: T0 }), "one"));
  ok("a horse of another class is refused", refused(() => League.enter(w, { userId: "bia", horseId: "b1", value: v === 7 ? 4 : 7, meetingId: m.id, now: T0 }), "class"));
  ok("a horse that is not registered, or not yours, is refused", refused(() => League.enter(w, { userId: "bia", horseId: "zz", value: v, meetingId: m.id, now: T0 }), "registered") && refused(() => League.enter(w, { userId: "bia", horseId: "c1", value: v, meetingId: m.id, now: T0 }), "registered"));
  ok("entries close on time", refused(() => League.enter(w, { userId: "bia", horseId: "b1", value: v, meetingId: m.id, now: m.closesAt }), "closed"));
  const same = w.league.meetings.find((x) => x.class === m.class && x.id !== m.id);
  ok("a horse is in one meeting at a time", !same || refused(() => League.enter(w, { userId: "ana", horseId: "a1", value: v, meetingId: same.id, now: T0 }), "entered"));
  const lapsed = structuredClone(w); lapsed.stalls.find((s) => s.horseId === "b1").until = m.startsAt - 1;
  ok("a horse whose stall is not paid up to the race is refused", refused(() => League.enter(lapsed, { userId: "bia", horseId: "b1", value: v, meetingId: m.id, now: T0 }), "stall"));
  const out = League.withdraw(w, { userId: "ana", meetingId: m.id, now: T0 + MIN });
  ok("withdrawing before the close gives the fee back", out.balances.ana === before && (out.balances.stakes ?? 0) === 0 && out.league.meetings[0].entries.length === 0);
  ok("...not after", refused(() => League.withdraw(w, { userId: "ana", meetingId: m.id, now: m.closesAt }), "closed"));
  ok("nobody withdraws a horse they did not enter", refused(() => League.withdraw(w, { userId: "bia", meetingId: m.id, now: T0 }), "entry"));
  const poor = structuredClone(w); poor.balances.faucet += poor.balances.bia; poor.books.faucet.faucet += poor.balances.bia; poor.books.bia.faucet -= poor.balances.bia; poor.balances.bia = 0;
  ok("a fee needs the tokens", refused(() => League.enter(poor, { userId: "bia", horseId: "b1", value: v, meetingId: m.id, now: T0 }), "money"));
}

/* ---------- running and settling ---------- */
{
  let w = start();
  const m = w.league.meetings[0];
  const v = VALUE[m.class];
  ok("a meeting nobody entered is called off at the post", League.post(w, m.id).league.meetings[0].state === "void");
  for (const [userId, horseId] of [["ana", "a1"], ["bia", "b1"], ["cid", "c1"]]) w = League.enter(w, { userId, horseId, value: v, meetingId: m.id, now: T0 });
  w = League.post(w, m.id);
  ok("with entries the meeting goes to post", w.league.meetings[0].state === "posted" && League.post(w, m.id) === w);
  ok("at the post nobody enters or leaves", refused(() => League.withdraw(w, { userId: "ana", meetingId: m.id, now: T0 }), "closed"));
  const pool = w.balances.prizes;
  const subsidy = League.subsidyOf(w);
  ok("the prize pool adds a twentieth of what it holds, capped", subsidy === Math.min(League.SUBSIDY_CAP, Math.floor(pool * 0.05)) && subsidy > 0);
  const bank = { ana: w.balances.ana, bia: w.balances.bia, cid: w.balances.cid, burned: w.balances.burned, treasury: w.balances.treasury };
  const order = [
    { horseId: "b1", userId: "bia", name: "Beta" },
    { horseId: "hc1", userId: null, name: "Da Casa 1" },
    { horseId: "a1", userId: "ana", name: "Alfa" },
    { horseId: "hc2", userId: null, name: "Da Casa 2" },
    { horseId: "c1", userId: "cid", name: "Gama" },
  ];
  ok("a result that leaves out an entered horse is refused", refused(() => League.settle(w, m.id, { order: order.slice(0, 4), now: m.startsAt + 2 * MIN }), "result"));
  const s = League.settle(w, m.id, { order, hash: "abc", now: m.startsAt + 2 * MIN });
  const fees = 3 * League.ENTRY_FEE;
  const purse = Math.floor(fees * 0.8) + subsidy;
  const second = Math.floor(purse * 0.25), third = Math.floor(purse * 0.15), fourth = Math.floor(purse * 0.1), first = purse - second - third - fourth;
  ok("the fees are split: 80% purse, 10% burned, 10% treasury", s.balances.burned === bank.burned + 15 && s.balances.treasury === bank.treasury + 15 && (s.balances.stakes ?? 0) === 0);
  ok("the purse pays the first four home 50 / 25 / 15 / 10", s.balances.bia === bank.bia + first && s.balances.ana === bank.ana + third && s.balances.cid === bank.cid, JSON.stringify({ first, second, third, fourth }));
  ok("what a house horse wins stays in the prize pool", s.balances.prizes === pool + Math.floor(fees * 0.8) - first - third);
  ok("the winner takes what rounding leaves, and the purse is paid in full", first + second + third + fourth === purse);
  ok("the accounts add up after a meeting", World.audit(s).ok);
  const run = s.league.meetings[0];
  ok("the meeting is on the record with its result", run.state === "run" && run.result.purse === purse && run.result.order.length === 5 && run.result.order[0].prize === first && run.result.order[4].prize === 0);
  const month = new Date(m.startsAt).toISOString().slice(0, 7);
  ok("placings score for the month: 10, 6, 4, 2", s.league.points[month].bia === 10 && s.league.points[month].ana === 4 && s.league.points[month].cid === undefined);
  ok("each horse keeps its league record", s.league.record.b1.wins === 1 && s.league.record.b1.earned === first && s.league.record.a1.places === 1 && s.league.record.c1.starts === 1 && s.league.record.c1.places === 0);
  ok("a meeting is settled once", refused(() => League.settle(s, m.id, { order, now: m.startsAt }), "state"));
  ok("no token was created by racing", World.supply(s).minted === World.supply(w).minted && World.supply(s).burned === World.supply(w).burned + 15);

  // called off: everybody gets the fee back
  let c = start();
  const mc = c.league.meetings[0];
  for (const [userId, horseId] of [["ana", "a1"], ["bia", "b1"]]) c = League.enter(c, { userId, horseId, value: VALUE[mc.class], meetingId: mc.id, now: T0 });
  const held = c.balances.ana;
  c = League.callOff(League.post(c, mc.id), mc.id);
  ok("a meeting called off gives every fee back", c.balances.ana === held + League.ENTRY_FEE && (c.balances.stakes ?? 0) === 0 && c.league.meetings[0].state === "void" && World.audit(c).ok);

  // the view
  const names = { ana: "Haras A", bia: "Haras B", cid: "Haras C" };
  const view = League.leagueView(s, "ana", { now: m.startsAt + 3 * MIN, nameOf: (id) => names[id] });
  ok("a player sees the card, the last results and the month's table", view.upcoming.length === 3 && view.results.length === 1 && view.table[0].stable === "Haras B" && view.table[0].points === 10 && view.table.find((r) => r.mine).points === 4);
  ok("a result names stables, and the house", view.results[0].result.order[0].stable === "Haras B" && view.results[0].result.order[1].stable === "a casa" && view.results[0].result.order[2].mine === true);
  ok("no account id is in the view", !/"(ana|bia|cid)"/.test(JSON.stringify(view)));
  ok("a player sees her own horses' record", view.record.a1.starts === 1 && view.record.a1.earned === third);

  // the record is trimmed
  let long = start();
  for (let i = 0; i < 40; i += 1) {
    const t = T0 + i * EVERY;
    long = League.ensureMeetings(long, t, opts);
    const next = long.league.meetings.find((x) => x.state === "open");
    long = League.post(long, next.id);
  }
  ok("only the last meetings are kept on the record", long.league.meetings.filter((x) => x.state === "void").length <= League.KEEP_RUN + 1, String(long.league.meetings.length));
}

console.log(bad ? `\n${bad} league case(s) failed.` : "\nleague cases passed.");
process.exit(bad ? 1 : 0);
