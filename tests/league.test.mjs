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
  const slots = [...new Set(card.map((m) => m.slot))];
  ok("the card holds the next four slots, a quarter of an hour apart", slots.length === 4 && slots.every((slot, i) => i === 0 || slot - slots[i - 1] === 1) && card[0].startsAt > T0 && card.every((m) => m.startsAt === m.slot * EVERY));
  ok("every slot has a meeting for each class, so no horse waits for its class to come round", card.length === 12 && slots.every((slot) => League.CLASSES.every((cls) => card.filter((m) => m.slot === slot && m.class === cls).length === 1)));
  ok("entries close a minute before the off", card.every((m) => m.startsAt - m.closesAt === CLOSE && m.state === "open"));
  ok("the classes of a slot run over different courses, and the courses take turns", slots.every((slot) => new Set(card.filter((m) => m.slot === slot).map((m) => m.going)).size === 3) && new Set(card.map((m) => m.going)).size === 7 && new Set(card.filter((m) => m.class === "C").map((m) => m.going)).size === 4);
  ok("asking again adds nothing", League.ensureMeetings(w, T0, opts) === w && League.ensureMeetings(w, T0 + MIN, opts) === w);
  ok("...until time moves on, and then the card is topped up", League.ensureMeetings(w, T0 + EVERY, opts).league.meetings.length === 15);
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

/* ---------- the day book, for the operator (0.83) ---------- */
{
  let w = start();
  const [m1, m2, m3] = [0, 3, 6].map((i) => w.league.meetings[i]); // three slots, the same class
  const v = VALUE[m1.class];
  const empty = League.report(w, T0, 7);
  ok("a League that has run nothing reports nothing, and no made-up rates", empty.meetings.run === 0 && empty.starts.runRate === null && empty.meetings.calledOffRate === null && empty.players.resultMean === null && empty.daysRecorded === 0);
  // a meeting run with three entered
  for (const [userId, horseId] of [["ana", "a1"], ["bia", "b1"], ["cid", "c1"]]) w = League.enter(w, { userId, horseId, value: v, meetingId: m1.id, now: T0 });
  w = League.post(w, m1.id);
  const before = { ana: w.balances.ana, bia: w.balances.bia, cid: w.balances.cid };
  w = League.settle(w, m1.id, { order: [{ horseId: "b1", userId: "bia", name: "Beta" }, { horseId: "hc1", userId: null, name: "Da Casa 1" }, { horseId: "a1", userId: "ana", name: "Alfa" }, { horseId: "hc2", userId: null, name: "Da Casa 2" }, { horseId: "c1", userId: "cid", name: "Gama" }], now: m1.startsAt + 2 * MIN });
  // a meeting called off with two entered, and one horse scratched from another before it
  for (const [userId, horseId] of [["ana", "a1"], ["bia", "b1"]]) w = League.enter(w, { userId, horseId, value: v, meetingId: m2.id, now: m1.startsAt + 3 * MIN });
  w = League.callOff(w, m2.id);
  w = League.enter(w, { userId: "cid", horseId: "c1", value: v, meetingId: m3.id, now: m1.startsAt + 3 * MIN });
  w = League.scratch(w, m3.id, "cid");
  w = League.post(w, m3.id); // nobody left in it
  const r = League.report(w, m3.startsAt, 1);
  ok("the day book counts the meetings run, called off and empty", r.meetings.run === 1 && r.meetings.calledOff === 1 && r.meetings.empty === 1, JSON.stringify(r.meetings));
  ok("...the rate of meetings called off is of those that had horses entered", r.meetings.calledOffRate === 0.5);
  ok("...starts asked are those that ran and those that did not", r.starts.asked === 6 && r.starts.run === 3 && r.starts.lost === 3 && r.starts.runRate === 0.5, JSON.stringify(r.starts));
  ok("...three players to a race", r.playersPerRace === 3);
  const day = w.league.days[new Date(m1.startsAt).toISOString().slice(0, 10)];
  ok("...each player's fees and prizes are what her balance says", ["ana", "bia", "cid"].every((id) => day.players[id].p === w.balances[id] - before[id] && day.players[id].f === League.ENTRY_FEE && day.players[id].s === 1), JSON.stringify(day.players));
  ok("...fees and prizes add up to the meeting's", r.fees === 3 * League.ENTRY_FEE && r.prizes === Object.values(day.players).reduce((n, p) => n + p.p, 0));
  ok("...the mean result is prizes less fees, and the share ahead is counted", r.players.active === 3 && r.players.feesMean === League.ENTRY_FEE && r.players.resultMean === Math.round(((r.prizes - r.fees) / 3) * 10) / 10 && r.players.aheadRate === Math.round((Object.values(day.players).filter((p) => p.p > p.f).length / 3) * 1000) / 1000, JSON.stringify(r.players));
  ok("...the fees that came back are not counted as spent", day.players.ana.f === League.ENTRY_FEE && w.balances.ana === before.ana + day.players.ana.p);
  ok("the day book changes no balance, and the world still adds up", World.audit(w).ok);
  ok("a day outside the window is not read", League.report(w, m3.startsAt + 3 * DAY, 2).meetings.run === 0 && League.report(w, m3.startsAt + 3 * DAY, 7).meetings.run === 1);
  // only the last KEEP_DAYS days are kept
  let long = w;
  for (let d = 1; d <= League.KEEP_DAYS + 5; d += 1) {
    long = League.ensureMeetings(long, T0 + d * DAY, opts);
    const m = long.league.meetings.find((x) => x.state === "open" && x.startsAt > T0 + d * DAY);
    long = League.post(long, m.id);
  }
  ok("the day book keeps a fixed number of days", Object.keys(long.league.days).length === League.KEEP_DAYS, String(Object.keys(long.league.days).length));
  // all time: every account that moved tokens, the faucet's gift left out, the system's own accounts too
  const all = League.allTime(w);
  const nets = ["ana", "bia", "cid"].map((id) => w.balances[id] - World.FAUCET);
  ok("all time counts registry, stalls, fees and prizes, without the faucet", all.players === 3 && all.resultMean === Math.round((nets.reduce((n, x) => n + x, 0) / 3) * 10) / 10 && all.aheadRate === Math.round((nets.filter((x) => x > 0).length / 3) * 1000) / 1000, JSON.stringify(all));
  // the panel in words: the same figures, and "sem dados" where there is nothing to divide
  const { leagueReport } = await import("../tools/league-report.mjs");
  const metrics = { at: "t", league: { today: r, last7: r, last30: r, allTime: all, now: { registered: 3, stallsPaid: 3, entriesHeld: 0 } } };
  const text = leagueReport(metrics);
  ok("the panel in words gives the starts, the meetings and the plan's two tests", text.includes("Largadas pedidas: 6 · realizadas: 3 (50%)") && text.includes("canceladas com inscritos: 1 (50%)") && text.includes("Largadas realizadas acima de 95% das pedidas: 50% · não cumprido") && text.includes("Menos de 20% das reuniões canceladas: 50% · não cumprido"), text);
  ok("...and says there is no data instead of a zero", leagueReport({ league: { today: empty, last7: empty, last30: empty, allTime: { players: 0, resultMean: null, aheadRate: null }, now: { registered: 0, stallsPaid: 0, entriesHeld: 0 } } }).includes("acima de 95% das pedidas: sem dados · sem dados"));
  ok("...and a server without the League says so", leagueReport({ league: null }).includes("não está ligada"));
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
  ok("a player sees the card, the last results and the month's table", view.upcoming.length === 11 && view.results.length === 1 && view.table[0].stable === "Haras B" && view.table[0].points === 10 && view.table.find((r) => r.mine).points === 4);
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

/* ---------- a race for every class, and divisions ---------- */
{
  let w = World.freshWorld();
  const crowd = Array.from({ length: 19 }, (_, i) => `u${String(i).padStart(2, "0")}`);
  for (const id of crowd) { w = World.grant(w, id); w = World.registerHorse(w, { userId: id, horseId: `h-${id}`, horseName: `Cavalo ${id}`, harasId: id < "u12" ? "casa" : id < "u18" ? "h001" : "h003", now: T0 }); }
  w = World.grant(w, "ana");
  w = World.registerHorse(w, { userId: "ana", horseId: "a1", horseName: "Alfa", harasId: "h002", now: T0 });
  w = World.registerHorse(w, { userId: "ana", horseId: "a2", horseName: "Aurora", harasId: "h002", now: T0 });
  w = League.ensureMeetings(w, T0, opts);
  const slot = w.league.meetings[0].slot;
  const of = (cls, at = slot) => w.league.meetings.find((m) => m.slot === at && m.class === cls);
  // one horse a stable in a slot, whatever the class
  w = League.enter(w, { userId: "ana", horseId: "a1", value: VALUE.C, meetingId: of("C").id, now: T0 });
  ok("a stable has one horse in a slot, whatever its class", refused(() => League.enter(w, { userId: "ana", horseId: "a2", value: VALUE.A, meetingId: of("A").id, now: T0 }), "one"));
  ok("...and another in the next slot", League.enter(w, { userId: "ana", horseId: "a2", value: VALUE.A, meetingId: of("A", slot + 1).id, now: T0 }).league.meetings.find((m) => m.id === of("A", slot + 1).id).entries.length === 1);
  // nineteen horses of one class in one slot: more than two fields hold
  const b = of("B");
  for (const id of crowd) w = League.enter(w, { userId: id, horseId: `h-${id}`, value: VALUE.B, meetingId: b.id, now: T0 });
  ok("a class takes more entries than one field holds", w.league.meetings.find((m) => m.id === b.id).entries.length === 19 && World.audit(w).ok);
  ok("a meeting that fits a field is not divided", League.divide(w, of("C").id) === w);
  const d = League.divide(w, b.id);
  const parts = d.league.meetings.filter((m) => m.id === b.id || m.id.startsWith(`${b.id}.`));
  ok("nineteen entries are three races, dealt evenly", parts.length === 3 && parts.map((m) => m.entries.length).sort().join() === "6,6,7" && parts.map((m) => m.id).join() === `${b.id},${b.id}.2,${b.id}.3` && parts.every((m) => m.divisions === 3 && m.class === "B" && m.going === b.going && m.startsAt === b.startsAt));
  ok("no entry is lost or doubled, and no token moves", new Set(parts.flatMap((m) => m.entries.map((e) => e.horseId))).size === 19 && JSON.stringify(d.balances) === JSON.stringify(w.balances) && World.audit(d).ok);
  ok("dividing again changes nothing", League.divide(d, b.id) === d && League.divide(d, `${b.id}.2`) === d);
  ok("a player is found in the division her horse went to", League.divisionFor(d, b.id, "u01") === parts.find((m) => m.entries.some((e) => e.userId === "u01")).id && League.divisionFor(d, b.id, "nobody") === b.id && League.divisionFor(d, "L0-X", "u01") === "L0-X");
  // each division is a race of its own: posted, run and settled apart
  let r = d;
  for (const part of parts) r = League.post(r, part.id);
  const second = parts[1];
  const order = [...second.entries.map((e) => ({ horseId: e.horseId, userId: e.userId, name: e.horseName })), { horseId: "hx", userId: null, name: "Casa" }];
  r = League.settle(r, second.id, { order, now: b.startsAt + MIN });
  const done = r.league.meetings.find((m) => m.id === second.id), waiting = r.league.meetings.find((m) => m.id === parts[0].id);
  ok("a division is settled by itself: its own fees make its own purse", done.state === "run" && done.result.fees === second.entries.length * League.ENTRY_FEE && waiting.state === "posted" && World.audit(r).ok);
  ok("the stakes still held are the entries of the races not yet run", r.balances.stakes === League.ENTRY_FEE * (parts[0].entries.length + parts[2].entries.length + 1));
  ok("the view tells a player which division she is in", League.leagueView(d, "u01", { now: T0 }).upcoming.find((m) => m.mine).divisions === 3);
  // meetings nobody entered are not kept once called off
  let v = League.ensureMeetings(World.freshWorld(), T0, opts);
  const first = v.league.meetings[0];
  v = League.post(v, first.id);
  ok("a meeting nobody entered is called off", v.league.meetings.find((m) => m.id === first.id).state === "void");
  ok("...and dropped at the next look, so the record is not filled with empty meetings", !League.ensureMeetings(v, T0 + MIN, opts).league.meetings.some((m) => m.id === first.id));
  let kept = League.enter(League.ensureMeetings(World.grant(World.registerHorse(World.grant(World.freshWorld(), "zed"), { userId: "zed", horseId: "z1", horseName: "Z", harasId: "casa", now: T0 }), "yan"), T0, opts), { userId: "zed", horseId: "z1", value: VALUE.C, meetingId: `L${slot}-C`, now: T0 });
  kept = League.callOff(kept, `L${slot}-C`);
  ok("a meeting called off with entries is kept, so its players are told", League.ensureMeetings(kept, T0 + MIN, opts).league.meetings.some((m) => m.id === `L${slot}-C` && m.state === "void"));
  // a world from before this release: its meetings carry no class in their id, and still run
  const old = start();
  old.league.meetings = [{ id: "L999", slot: 999, class: "B", going: "mile", startsAt: T0 + 10 * MIN, closesAt: T0 + 9 * MIN, state: "open", entries: [] }];
  ok("a meeting of the old kind is still entered and run", League.enter(old, { userId: "ana", horseId: "a1", value: VALUE.B, meetingId: "L999", now: T0 }).league.meetings[0].entries.length === 1);
}

/* ---------- trophies ---------- */
{
  const Lease = await import("../server/lease.mjs");
  const names = { ana: "Haras da Ana", bia: "Haras da Bia", cid: "Haras do Cid" };
  const nameOf = (id) => names[id] ?? null;
  // run meeting after meeting of ana's horse's class, with ana's horse first home
  const win = (world, { horseId = "a1", rider = "ana", at }) => {
    let w = League.ensureMeetings(world, at, opts);
    const m = w.league.meetings.find((x) => x.state === "open" && x.closesAt > at);
    w = League.enter(w, { userId: rider, horseId, value: VALUE[m.class], meetingId: m.id, now: at });
    w = League.post(w, m.id);
    return League.settle(w, m.id, { order: [{ horseId, userId: rider, name: "Alfa" }, { horseId: "hx", userId: null, name: "Casa" }], now: m.startsAt + MIN });
  };
  let w = start();
  const before = JSON.stringify(w.balances);
  ok("a world with no trophies shows none", League.trophyView(w, "ana", { nameOf }).mine.length === 0 && League.trophyView(w, "ana", { nameOf }).hall.length === 0 && League.trophiesOf(w, "a1") === 0);
  w = win(w, { at: T0 });
  const first = w.league.trophies ?? [];
  ok("a horse's first win in the league leaves a trophy", first.length === 1 && first[0].kind === "firstWin" && first[0].horseId === "a1" && first[0].userId === "ana" && first[0].meetingId);
  ok("...and a win for the haras it is stabled in", w.league.harasWins.casa === 1 && World.worldView(w, "bia", { now: T0 }).haras[0].wins === 1 && World.worldView(w, "bia", { now: T0 }).haras[1].wins === 0);
  let t = T0;
  for (let i = 0; i < 3; i += 1) { t += EVERY; w = win(w, { at: t }); }
  ok("the second, third and fourth wins leave none", w.league.trophies.length === 1 && w.league.record.a1.wins === 4);
  t += EVERY; w = win(w, { at: t });
  ok("the fifth win leaves another", w.league.trophies.length === 2 && w.league.trophies[1].kind === "fiveWins" && w.league.harasWins.casa === 5);
  ok("a horse that only places gets no trophy", !w.league.trophies.some((x) => x.horseId === "hx"));
  ok("a trophy moves no token: only fees and purses did", World.audit(w).ok && JSON.stringify(start().balances) === before);
  const seen = League.trophyView(w, "ana", { nameOf });
  ok("the winner sees her trophies, newest first, and how many each horse holds", seen.mine.length === 2 && seen.mine[0].kind === "fiveWins" && seen.mine[0].mine === true && seen.horses.a1 === 2 && League.trophiesOf(w, "a1") === 2);
  const others = League.trophyView(w, "bia", { nameOf });
  ok("everybody sees them in the hall, by stable name, and no account is in it", others.mine.length === 0 && others.hall.length === 2 && others.hall[0].stable === "Haras da Ana" && others.hall[0].mine === false && !/"ana"|"bia"|"cid"/.test(JSON.stringify(others)));
  ok("the league's view carries the trophies", League.leagueView(w, "ana", { now: t, nameOf }).trophies.mine.length === 2);

  // a horse born registered that wins is a homebred winner
  let h = start();
  h = World.payCare(h, { userId: "ana", horseId: "a1", now: T0 });
  h = World.bornRegistered(h, { userId: "ana", damId: "a1", foals: [{ id: "f1", name: "Cria" }], now: T0 });
  h = World.renewStall(h, { userId: "ana", horseId: "f1", now: T0 });
  h = win(h, { horseId: "f1", at: T0 });
  ok("a horse born registered that wins is also a homebred winner", h.league.trophies.map((x) => x.kind).join() === "firstWin,homebred");

  // on lease: the trophy is the rider's and names the owner
  let l = start();
  l = Lease.offer(l, { userId: "ana", horseId: "a1", share: 40, now: T0 });
  l = Lease.take(l, { userId: "bia", horseId: "a1", now: T0 });
  l = win(l, { rider: "bia", at: T0 });
  ok("a win on lease is the rider's trophy, and the owner sees it as her horse's", l.league.trophies[0].userId === "bia" && l.league.trophies[0].ownerId === "ana" && League.trophyView(l, "bia", { nameOf }).mine[0].mine === true && League.trophyView(l, "ana", { nameOf }).mine[0].owned === true && League.trophyView(l, "ana", { nameOf }).mine[0].stable === "Haras da Bia" && League.trophyView(l, "cid", { nameOf }).mine.length === 0);
  ok("...and the market tells how many trophies a horse holds", Lease.leaseView(Lease.offer(Lease.end(l, { userId: "ana", horseId: "a1", now: T0 + DAY }), { userId: "ana", horseId: "a1", share: 40, now: T0 + DAY }), "cid", { now: T0 + DAY }).market[0].trophies === 1);

  // the month's podium
  let m = start();
  m = League.closeMonth(m, Date.UTC(2026, 10, 30, 12));
  m.league.points["2026-11"] = { ana: 30, bia: 20, cid: 10 };
  const closed = League.closeMonth(m, Date.UTC(2026, 11, 1, 0, 0, 5));
  const podium = closed.league.trophies;
  ok("when a month closes its first three keep a trophy each", podium.map((x) => `${x.kind}:${x.userId}`).join() === "monthChampion:ana,monthSecond:bia,monthThird:cid" && podium.every((x) => x.month === "2026-11") && podium[0].points === 30);
  ok("a month's trophy is seen with its month and points", League.trophyView(closed, "ana", { nameOf }).mine[0].month === "2026-11" && League.trophyView(closed, "ana", { nameOf }).mine[0].points === 30);
  const nobody = structuredClone(m); nobody.league.points = {};
  const wide = structuredClone(m); wide.league.points["2026-11"] = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`p${String(i).padStart(2, "0")}`, 50 - i]));
  for (const id of Object.keys(wide.league.points["2026-11"])) wide.balances[id] = 0;
  const wideClosed = League.closeMonth(wide, Date.UTC(2026, 11, 1, 0, 0, 5));
  ok("with twenty-five stables on the table, all are paid and three keep a trophy", wideClosed.league.closed["2026-11"].paid.length === 25 && wideClosed.league.closed["2026-11"].paid.every((r) => r.amount > 0) && wideClosed.league.trophies.length === 3 && World.audit(wideClosed).ok);
  const told = League.leagueView(wideClosed, "p24", { now: Date.UTC(2026, 11, 1, 0, 0, 5) }).last;
  ok("a long list of winners is told in part: the first twenty, and the viewer's own line", told.winners === 25 && told.paid.length === 21 && told.paid[20].mine === true && told.paid[20].place === 25);
  ok("a month nobody scored in gives no trophy", !(League.closeMonth(nobody, Date.UTC(2026, 11, 1, 0, 0, 5)).league.trophies ?? []).length);
  const dry = structuredClone(m); dry.balances.faucet += dry.balances.burned; dry.books.faucet.x = dry.balances.burned; dry.books.burned.x = -dry.balances.burned; dry.balances.burned = 0;
  ok("a month with points and no pool still gives its trophies", League.closeMonth(dry, Date.UTC(2026, 11, 1, 0, 0, 5)).league.trophies.length === 3 && League.closeMonth(dry, Date.UTC(2026, 11, 1, 0, 0, 5)).league.closed["2026-11"].pool === 0);
}

/* ---------- the month's prize ---------- */
{
  const NOV = Date.UTC(2026, 10, 30, 12), DEC = Date.UTC(2026, 11, 1, 0, 0, 5), JAN = Date.UTC(2027, 0, 1, 0, 0, 5);
  ok("the pool is what was burned, never above the cap, never below nothing", League.MONTH_BURN_RATIO === 1 && League.monthPool(0) === 0 && League.monthPool(100) === 100 && League.monthPool(333) === 333 && League.monthPool(1_000_000) === League.MONTH_CAP && League.monthPool(-5) === 0);
  const shares = League.monthShares({ a: 30, b: 20, c: 10 }, 100);
  ok("the pool is shared in proportion to points, and rounding goes to the leader", shares.map((r) => r.amount).join() === "51,33,16" && shares.reduce((n, r) => n + r.amount, 0) === 100, JSON.stringify(shares));
  const crowd = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`u${String(i).padStart(2, "0")}`, 20 - i]));
  const everyone = League.monthShares(crowd, 1000);
  ok("every stable that scored shares it, the last of fourteen too", everyone.length === 14 && everyone.every((r) => r.amount > 0) && everyone.reduce((n, r) => n + r.amount, 0) === 1000 && everyone[0].amount > everyone[13].amount, JSON.stringify(everyone.map((r) => r.amount)));
  ok("...in proportion to points: twice the points, twice the prize, but for rounding", Math.abs(League.monthShares({ a: 20, b: 10, c: 10 }, 4000)[0].amount - 2 * League.monthShares({ a: 20, b: 10, c: 10 }, 4000)[1].amount) <= 1);
  ok("the cap of the test is far above what a small league burns", League.MONTH_CAP >= 500_000);
  ok("a tie is broken the same way every time, and nobody without points is paid", League.monthShares({ b: 5, a: 5, z: 0 }, 11).map((r) => `${r.userId}${r.amount}`).join() === "a6,b5");
  ok("no pool, or no points: nothing to pay", League.monthShares({ a: 3 }, 0)[0].amount === 0 && League.monthShares({}, 500).length === 0);

  // a month is played and closed
  let w = start();
  w = League.closeMonth(w, NOV);
  ok("the first look notes the month, counting everything burned so far", w.league.season.month === "2026-11" && w.league.season.burnedAtStart === 0 && League.burnedThisMonth(w) === w.balances.burned);
  ok("asking again in the same month changes nothing", League.closeMonth(w, NOV + 60 * MIN) === w);
  w.league.points["2026-11"] = { ana: 30, bia: 20, cid: 10 };
  const burned = w.balances.burned;                 // three registrations and their first rents
  const pool = League.monthPool(burned);
  const before = { ...w.balances };
  const view = League.leagueView(w, "bia", { now: NOV, nameOf: (id) => ({ ana: "Haras da Ana", bia: "Haras da Bia" })[id] ?? null });
  ok("while it is played, the table shows what each would win if it ended now", view.prize.pool === pool && view.prize.burned === burned && view.table[0].prize === League.monthShares(w.league.points["2026-11"], pool)[0].amount && view.prize.endsAt === Date.UTC(2026, 11, 1) && view.last === null);
  const closed = League.closeMonth(w, DEC);
  const paid = closed.league.closed["2026-11"];
  ok("when the month turns, it is closed and its prize paid", paid.pool === pool && paid.burned === burned && closed.balances.ana - before.ana === paid.paid[0].amount && closed.balances.bia - before.bia === paid.paid[1].amount && closed.balances.cid - before.cid === paid.paid[2].amount, JSON.stringify(paid));
  ok("under the cap the supply in circulation is what it was before anything was burned", World.supply(closed).circulating === World.supply(closed).minted - World.supply(closed).burned && World.supply(closed).emitted === World.supply(closed).burned);
  ok("the prize is emitted, and the token still adds up", World.supply(closed).emitted === pool && World.supply(closed).minted === World.supply(w).minted + pool && closed.balances.rewards === -pool && World.audit(closed).ok);
  ok("it is in each winner's books as the month's prize", closed.books.ana.monthPrize === paid.paid[0].amount && closed.books.rewards.emission === -pool);
  ok("the new month starts counting its own burn from nothing", closed.league.season.month === "2026-12" && League.burnedThisMonth(closed) === 0 && League.leagueView(closed, "ana", { now: DEC }).prize.pool === 0);
  ok("a month is closed once", League.closeMonth(closed, DEC + MIN) === closed);
  const seen = League.leagueView(closed, "bia", { now: DEC, nameOf: (id) => ({ ana: "Haras da Ana", bia: "Haras da Bia" })[id] ?? null });
  ok("the last month's prize is shown, by stable name, with no account in it", seen.last.month === "2026-11" && seen.last.pool === pool && seen.last.paid[0].stable === "Haras da Ana" && seen.last.paid[1].mine === true && !/"ana"|"bia"|"cid"/.test(JSON.stringify(seen)));

  // the rule holds at the edges
  const quiet = League.closeMonth(closed, JAN);
  ok("a month in which nothing was burned emits nothing", quiet.league.closed["2026-12"].pool === 0 && World.supply(quiet).emitted === pool && World.audit(quiet).ok);
  const busy = structuredClone(w); busy.balances.burned += 5_000_000; busy.balances.faucet -= 5_000_000; busy.books.burned.x = 5_000_000; busy.books.faucet.x = -5_000_000;
  ok("a month of heavy burning emits the cap and no more", League.closeMonth(busy, DEC).league.closed["2026-11"].pool === League.MONTH_CAP && World.audit(League.closeMonth(busy, DEC)).ok);
  const empty = structuredClone(w); empty.league.points = {};
  ok("a month nobody scored in emits nothing, whatever was burned", League.closeMonth(empty, DEC).league.closed["2026-11"].pool === 0 && World.supply(League.closeMonth(empty, DEC)).emitted === 0);
  ok("a clock that goes backwards closes nothing", League.closeMonth(closed, NOV) === closed);
  // a world that scored before the calendar existed (production, 0.70 to 0.72)
  const old = start(); old.league.points["2026-11"] = { ana: 10 };
  const first = League.closeMonth(old, DEC);
  ok("points scored before the calendar existed are not forgotten: that month is noted first", first.league.season.month === "2026-11" && !first.league.closed);
  const second = League.closeMonth(first, DEC);
  ok("...and closed and paid at the next look", second.league.closed["2026-11"].paid[0].userId === "ana" && second.balances.ana === old.balances.ana + League.monthPool(old.balances.burned) && second.league.season.month === "2026-12" && World.audit(second).ok);
}

/* ---------------------------------------------------------------- the server */
{
  const { spawn } = await import("node:child_process");
  const { mkdtemp, rm, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-league-"));
  const port = 9900 + Math.floor(Math.random() * 90);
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
    const newPlayer = async (email) => {
      const reg = await api("/api/register", { method: "POST", body: { email, password: "correct horse battery" } });
      const token = reg.json.token;
      const horse = reg.json.state.view.horses.find((h) => !h.retired && h.age >= 2);
      await api("/api/world/grant", { method: "POST", token, body: {} });
      await api("/api/world/register", { method: "POST", token, body: { horseId: horse.id, harasId: "casa" } });
      return { token, horse };
    };
    const ana = await newPlayer("liga-a@studbook.test");
    const bia = await newPlayer("liga-b@studbook.test");
    let w = (await api("/api/world", { token: ana.token })).json.world;
    for (let i = 0; i < 20 && !w.league?.upcoming.length; i += 1) { await sleep(500); w = (await api("/api/world", { token: ana.token })).json.world; }
    ok("server: the league has a card", w.league.upcoming.length >= 3 && w.league.fee === League.ENTRY_FEE, JSON.stringify(w.league?.upcoming.map((m) => m.class)));
    const mine = w.league.classes[ana.horse.id];
    ok("server: a player is told the class of each of her horses", League.CLASSES.includes(mine));
    const wrong = w.league.upcoming.find((m) => m.class !== mine);
    ok("server: a horse cannot enter a meeting of another class", (await api("/api/world/league/enter", { method: "POST", token: ana.token, body: { meetingId: wrong.id, horseId: ana.horse.id } })).status === 409);
    ok("server: nobody enters a horse that is not theirs", (await api("/api/world/league/enter", { method: "POST", token: ana.token, body: { meetingId: wrong.id, horseId: bia.horse.id } })).status === 400);
    // the next meeting of the right class with time left to enter
    let target = null;
    for (let i = 0; i < 60 && !target; i += 1) {
      w = (await api("/api/world", { token: ana.token })).json.world;
      target = w.league.upcoming.find((m) => m.class === mine && m.state === "open" && m.closesAt - Date.now() > 1500);
      if (!target) await sleep(500);
    }
    const before = w.balance;
    const entered = await api("/api/world/league/enter", { method: "POST", token: ana.token, body: { meetingId: target.id, horseId: ana.horse.id } });
    ok("server: ana enters, and the fee is held", entered.status === 200 && entered.json.world.balance === before - League.ENTRY_FEE && entered.json.world.league.upcoming.find((m) => m.id === target.id).mine === ana.horse.id, JSON.stringify(entered.json.error ?? ""));
    const biaClass = (await api("/api/world", { token: bia.token })).json.world.league.classes[bia.horse.id];
    if (biaClass === mine) await api("/api/world/league/enter", { method: "POST", token: bia.token, body: { meetingId: target.id, horseId: bia.horse.id } });
    let live = (await api(`/api/league/live?meeting=${target.id}`, { token: ana.token })).json;
    ok("server: before the post the player waits", live.phase === "waiting" && live.mine === true && live.closesIn > 0, live.phase);
    for (let i = 0; i < 220 && live.phase === "waiting"; i += 1) { /* the meeting of the right class can be three slots away */ await sleep(200); live = (await api(`/api/league/live?meeting=${target.id}`, { token: ana.token })).json; }
    ok("server: the meeting goes to post with a full field", ["countdown", "running"].includes(live.phase) && live.race.runners.length === League.FIELD && live.race.runners.filter((r) => r.mine).length === 1, `${live.phase}, ${live.race?.runners.length} runners`);
    ok("server: the race is told in windows, and no account or seed is in it", live.race.complete === false && !("hash" in live.race) && !/liga-|seed|stableId/.test(JSON.stringify(live)));
    for (let i = 0; i < 60 && live.phase !== "running"; i += 1) { await sleep(100); live = (await api(`/api/league/live?meeting=${target.id}`, { token: ana.token })).json; }
    const tick = Math.floor(live.elapsed * live.race.tickHz) + 6 * live.race.tickHz;
    const rode = (await api("/api/league/live/order", { method: "POST", token: ana.token, body: { meeting: target.id, inputs: [{ tick, order: "push" }] } })).json;
    ok("server: the entrant rides her horse in the league race", rode.race.rev > live.race.rev && rode.race.ride?.receipts.some((r) => r.order === "push"), JSON.stringify(rode.race.ride?.receipts));
    const watcher = await newPlayer("liga-c@studbook.test");
    const watched = (await api(`/api/league/live?meeting=${target.id}`, { token: watcher.token })).json;
    ok("server: somebody with no horse in it watches, and cannot ride", watched.race.runners.every((r) => !r.mine) && (await api("/api/league/live/order", { method: "POST", token: watcher.token, body: { meeting: target.id, inputs: [{ tick: tick + 40, order: "hold" }] } })).status === 400);
    let done = rode;
    for (let i = 0; i < 100 && done.phase !== "finished"; i += 1) { await sleep(250); done = (await api(`/api/league/live?meeting=${target.id}`, { token: ana.token })).json; }
    ok("server: the race finishes", done.phase === "finished" && done.race.complete === true && done.race.placings.length >= 2, done.phase);
    w = (await api("/api/world", { token: ana.token })).json.world;
    const result = w.league.results.find((m) => m.id === target.id);
    ok("server: the meeting is settled from that race", Boolean(result) && result.result.order.length === League.FIELD && result.result.purse > 0, JSON.stringify(result?.result?.order.map((r) => r.prize)));
    const place = result.result.order.find((r) => r.mine);
    ok("server: the balance is the fee out and the prize in", w.balance === before - League.ENTRY_FEE + place.prize, `${before} - 50 + ${place.prize} = ${w.balance}`);
    ok("server: her horse has a league record", w.league.record[ana.horse.id].starts === 1);
    ok("server: the trophies follow the result: a first win leaves one, anything else none", place.place === 1 ? w.league.trophies.mine.some((t) => t.kind === "firstWin" && t.mine) && w.league.trophies.horses[ana.horse.id] === 1 : w.league.trophies.mine.length === 0, JSON.stringify(w.league.trophies));
    ok("server: the runners of the house are named as such", result.result.order.some((r) => r.house && r.stable === "a casa"));
    const metrics = (await api("/api/metrics")).json.world;
    ok("server: the token still adds up, and racing minted nothing", metrics.audit === true && metrics.minted === 3 * World.FAUCET, JSON.stringify(metrics));
    const book = (await api("/api/metrics")).json.league;
    ok("server: the operator reads the League's day: the meeting run, its start, the player's fee and prize", book.today.meetings.run >= 1 && book.today.starts.run >= 1 && book.today.starts.runRate === 1 && book.today.players.active >= 1 && book.last7.fees >= League.ENTRY_FEE && book.now.registered >= 1 && typeof book.allTime.resultMean === "number", JSON.stringify(book.today));
    ok("server: ...and nobody's account is in it", !JSON.stringify(book).includes("@") && (!ana.id || !JSON.stringify(book).includes(ana.id)));
    const disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
    ok("server: nothing is left held in stakes without a meeting to answer for it", (disk.balances.stakes ?? 0) === disk.league.meetings.filter((m) => m.state === "open" || m.state === "posted").reduce((n, m) => n + m.entries.reduce((k, e) => k + e.paid, 0), 0));
  } catch (error) {
    ok("server: the league flow ran without an exception", false, error.stack ?? String(error));
  } finally {
    child.kill("SIGKILL");
    await sleep(250);
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ---------- the server closes a month ---------- */
{
  const { spawn } = await import("node:child_process");
  const { mkdtemp, rm, readFile, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-month-"));
  const port = 9990 + Math.floor(Math.random() * 9);
  const base = `http://127.0.0.1:${port}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // a world left by last month: two stables scored, 400 were burned in it
  let seed = World.grant(World.grant(World.freshWorld(), "u-ana"), "u-bia");
  World.move(seed, "u-ana", "burned", 400, "register");
  const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
  seed.league = { meetings: [], points: { [lastMonth]: { "u-ana": 30, "u-bia": 10 } }, record: {}, season: { month: lastMonth, burnedAtStart: 0 } };
  await writeFile(join(dataDir, "world.json"), JSON.stringify(seed));
  const child = spawn(process.execPath, [join(root, "server/index.mjs")], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "3600", DEV_MAIL: "1", STUDBOOK_WORLD: "test" }, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.on("data", (d) => process.stderr.write(d));
  try {
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await sleep(100); }
    let disk = null;
    for (let i = 0; i < 60; i += 1) { disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8")); if (disk.league?.closed?.[lastMonth]) break; await sleep(250); }
    const paid = disk.league?.closed?.[lastMonth];
    ok("server: a month that ended while the server was away is closed at its first tick", Boolean(paid) && paid.pool === 400 && paid.burned === 400, JSON.stringify(paid ?? disk.league?.season));
    ok("server: ...and paid in proportion to points", disk.balances["u-ana"] === World.FAUCET - 400 + 300 && disk.balances["u-bia"] === World.FAUCET + 100 && World.audit(disk).ok);
    const metrics = (await (await fetch(`${base}/api/metrics`)).json()).world;
    ok("server: the operator sees what was emitted", metrics.emitted === 400 && metrics.minted === 2 * World.FAUCET + 400 && metrics.circulating === 2 * World.FAUCET && metrics.audit === true, JSON.stringify(metrics));
    const reg = await (await fetch(`${base}/api/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "mes@studbook.test", password: "correct horse battery" }) })).json();
    const seen = (await (await fetch(`${base}/api/world`, { headers: { authorization: `Bearer ${reg.token}` } })).json()).world;
    ok("server: a player is shown the month's prize so far and last month's, with no account in it", seen.league.prize.cap === League.MONTH_CAP && seen.league.prize.pool === 0 && seen.league.last?.month === lastMonth && seen.league.last.pool === 400 && !/u-ana|u-bia/.test(JSON.stringify(seen)), JSON.stringify(seen.league.last));
  } catch (error) {
    ok("server: the month flow ran without an exception", false, error.stack ?? String(error));
  } finally {
    child.kill("SIGKILL");
    await sleep(250);
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

console.log(bad ? `\n${bad} league case(s) failed.` : "\nleague cases passed.");
process.exit(bad ? 1 : 0);
