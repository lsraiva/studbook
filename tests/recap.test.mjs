#!/usr/bin/env node
/**
 * "Enquanto você esteve fora": the difference between two visits, from real game states.
 *
 *   node tests/recap.test.mjs
 */
import { setup, runRound, viewFor, applyAction, validateAction } from "../assets/engine.js";
import { snapshotOf, computeRecap, awayText } from "../assets/recap.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};

let state = setup(["p"], "recap:test");
const act = (action) => { if (validateAction(state, "p", action).ok) state = applyAction(state, "p", action); };
const mare = viewFor(state, "p").horses.find((h) => h.age >= 2);
act({ type: "enter", horseIds: [mare.id] });
act({ type: "takeStarterOffer" });
const straw = viewFor(state, "p").straws[0];
act({ type: "selectStraw", strawId: straw.id });
act({ type: "breed", mareId: mare.id, strawId: straw.id, care: "plain" });

const before = snapshotOf(viewFor(state, "p"));
ok("nothing happened yet: no recap", computeRecap(before, snapshotOf(viewFor(state, "p"))) === null);
ok("no earlier visit: no recap", computeRecap(null, before) === null);

// a season and a half goes by while the owner is away
for (let i = 0; i < 6; i += 1) {
  state = runRound(state, "The clock ran out —");
  const v = viewFor(state, "p");
  if (!v.stable.entries.length) { const runner = v.horses.find((h) => h.age >= 2 && !h.retired); if (runner) act({ type: "enter", horseIds: [runner.id] }); }
}
const after = snapshotOf(viewFor(state, "p"));
after.at = before.at + 3 * 3600 * 1000;
const recap = computeRecap(before, after);

ok("six meetings are counted as one season and two meetings", recap.meetings === 6 && recap.seasons === 1 && recap.restMeetings === 2, JSON.stringify([recap.meetings, recap.seasons, recap.restMeetings]));
const view = viewFor(state, "p");
const total = (key) => view.horses.reduce((a, h) => a + (h[key] ?? 0), 0);
ok("races, wins and prizes are the difference in the horses' own records", recap.starts === total("starts") && recap.wins === total("wins") && recap.prizes === total("earnings"), JSON.stringify([recap.starts, recap.wins, recap.prizes]));
ok("the balance change is the bank's own difference", recap.balance === view.stable.guineas - before.guineas, String(recap.balance));
const foals = view.horses.filter((h) => !before.horses.some((b) => b.id === h.id));
ok("a foal born meanwhile is named", foals.length === 0 || recap.born.some((b) => b.id === foals[0].id), JSON.stringify(recap.born));
ok("the star is the horse that did best, or nobody", recap.star === null || (recap.star.wins + recap.star.places > 0 && view.horses.some((h) => h.id === recap.star.id)));
ok("three hours away is said as hours", awayText(recap.awayMs) === "3 horas" && awayText(20 * 60000) === "20 min" && awayText(3 * 86400000) === "3 dias");

// a horse that left, and one that retired
{
  const prev = { at: 0, clock: 4, per: 4, guineas: 100, horses: [{ id: "a", name: "A", starts: 2, wins: 0, places: 0, earnings: 0, retired: false, age: 9 }, { id: "b", name: "B", starts: 0, wins: 0, places: 0, earnings: 0, retired: false, age: 3 }] };
  const now = { at: 9e6, clock: 9, per: 4, guineas: 60, horses: [{ id: "a", name: "A", starts: 2, wins: 0, places: 0, earnings: 0, retired: true, age: 10 }, { id: "c", name: "C", starts: 0, wins: 0, places: 0, earnings: 0, retired: false, age: 4 }] };
  const r = computeRecap(prev, now);
  ok("a retirement, a departure and an arrival are told apart", r.retired[0]?.id === "a" && r.left[0]?.id === "b" && r.arrived[0]?.id === "c" && r.born.length === 0);
  ok("a falling balance is negative, and no races means no star", r.balance === -40 && r.star === null && r.starts === 0);
}

// the League (R10-33): its races are told, and a recap is owed for them even when the stable's own clock stood still
{
  const horses = [{ id: "a", name: "Ravvale", starts: 0, wins: 0, places: 0, earnings: 0, retired: false, age: 4 }];
  const lg = (stud, prize, starts) => ({ stud, prize, horses: [{ id: "a", name: "Ravvale", starts }] });
  const prev = { at: 0, clock: 4, per: 4, guineas: 100, horses, online: true, league: lg(4700, 0, 0) };
  const still = computeRecap(prev, { ...prev, at: 4e6, league: lg(4703, 53, 1) });
  ok("a race in the League is a recap even with no meeting of the stable run", still !== null && still.meetings === 0 && still.league.starts === 1 && still.league.prizes === 53 && still.league.balance === 3 && still.league.runners[0].name === "Ravvale", JSON.stringify(still?.league));
  ok("nothing in the League and nothing in the stable: still no recap", computeRecap(prev, { ...prev, at: 4e6 }) === null);
  const both = computeRecap(prev, { ...prev, at: 4e6, clock: 6, league: lg(4650, 0, 0) });
  ok("a balance in the token that moved is told even with no race", both.league && both.league.starts === 0 && both.league.balance === -50);
  ok("with no League to look at there is nothing said of it", computeRecap({ ...prev, league: null }, { ...prev, at: 4e6, clock: 6, league: null }).league === null);
  ok("a horse registered meanwhile counts from its first start", computeRecap({ ...prev, league: { stud: 0, prize: 0, horses: [] } }, { ...prev, at: 4e6, league: lg(10, 0, 2) }).league.starts === 2);
  ok("an online stable is known to stop its clock, an offline one is not", both.paused === true && computeRecap({ ...prev, online: false }, { ...prev, online: false, at: 4e6, clock: 6 }).paused === false);
  const w = { balance: 4753, books: [{ kind: "entry", amount: -50 }, { kind: "prize", amount: 53 }], registered: [{ horseId: "a", horse: "Ravvale" }], career: { a: { starts: 1 } } };
  const snap = snapshotOf({ season: 1, round: 2, stable: { guineas: 5 }, horses: [], room: { id: "r" } }, w);
  ok("the snapshot keeps the League's balance, prizes and starts", snap.league.stud === 4753 && snap.league.prize === 53 && snap.league.horses[0].starts === 1 && snap.online === true && snapshotOf({ horses: [] }).league === null);
}

console.log(bad ? `\n${bad} recap case(s) failed.` : "\nrecap cases passed.");
process.exit(bad ? 1 : 0);
