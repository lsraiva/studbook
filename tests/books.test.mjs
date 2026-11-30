#!/usr/bin/env node
/**
 * The books: every movement of a balance is written down, and the balance always adds up.
 *
 *   node tests/books.test.mjs
 *
 * First the rules, then the real server: the operator's metrics, and mint state across a restart.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setup, runRound, viewFor, applyAction, validateAction, book, booksBalance, economyOf, BOOK_SOURCES, BOOK_SINKS, BOOK_TRANSFERS } from "../assets/engine.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/* ---------------------------------------------------------------- the rules */
{
  const source = await readFile(join(root, "assets/engine.js"), "utf8");
  const outside = source.replace(/function book\(state, stable, amount, kind\) \{[\s\S]*?\n\}/, "").match(/[A-Za-z]+\.guineas\s*(?:[-+]=|=(?!=))/g) ?? [];
  ok("nothing in the engine moves a balance outside the books", outside.length === 0, outside.join(" "));
  const server = await readFile(join(root, "server/index.mjs"), "utf8");
  ok("...nor does the server", !/[A-Za-z]+\.guineas\s*(?:[-+]=|=(?!=))/.test(server));
  ok("a kind is a source, a sink or a transfer, and only one", new Set([...BOOK_SOURCES, ...BOOK_SINKS, ...BOOK_TRANSFERS]).size === BOOK_SOURCES.length + BOOK_SINKS.length + BOOK_TRANSFERS.length);
}
{
  const s = setup(["p"], "books:new");
  const stable = s.stables.find((x) => x.player);
  ok("a new stable opens its books on its starting bank", stable.books.open === stable.guineas && booksBalance(stable).ok && Object.keys(stable.books.life).length === 0);
  let threw = false;
  try { book(s, stable, 10, "gift"); } catch { threw = true; }
  ok("a movement of no known kind is refused", threw && booksBalance(stable).ok);
}

/** A played game: enters, breeds, buys, sells, certifies, over many seasons. */
function playedGame(seed, rounds) {
  let state = setup(["p"], seed);
  const act = (action) => { const v = validateAction(state, "p", action); if (v.ok) state = applyAction(state, "p", action); return v.ok; };
  act({ type: "takeStarterOffer" });
  let checks = 0, broken = 0;
  for (let round = 0; round < rounds; round += 1) {
    let view = viewFor(state, "p");
    const runners = view.horses.filter((h) => h.age >= 2 && !h.retired).slice(0, 3).map((h) => h.id);
    if (runners.length) act({ type: "enter", horseIds: runners });
    for (const mare of view.horses.filter((h) => h.sex === "F" && !h.retired && !h.inFoal)) {
      view = viewFor(state, "p");
      let straw = view.straws[0];
      if (!straw) {
        const lot = view.listings.filter((l) => l.kind !== "horse" && !l.mine).sort((a, b) => a.price - b.price)[0];
        if (lot && act({ type: "buyStraw", listingId: lot.id })) straw = viewFor(state, "p").straws[0];
      }
      if (!straw) break;
      act({ type: "selectStraw", strawId: straw.id });
      act({ type: "breed", mareId: mare.id, strawId: straw.id, care: round % 3 === 0 ? "prepared" : "plain" });
    }
    view = viewFor(state, "p");
    if (round % 5 === 2) { const lot = view.listings.find((l) => l.kind === "horse" && !l.mine && l.price <= view.stable.guineas); if (lot) act({ type: "buyHorse", listingId: lot.id }); }
    if (round % 7 === 3) { const spare = view.horses.filter((h) => !h.retired && !h.soulbound && !h.inFoal)[1]; if (spare) act({ type: "sell", horseId: spare.id }); }
    if (round % 4 === 1) { const item = (view.shop ?? [])[0]; if (item) act({ type: "buyItem", itemId: item.id ?? item.key }); }
    state = runRound(state, "");
    for (const stable of state.stables) { checks += 1; if (!booksBalance(stable).ok) broken += 1; }
  }
  return { state, checks, broken };
}
{
  const { state, checks, broken } = playedGame("books:played", 60);
  ok("through a played game every stable's balance adds up, at every meeting", broken === 0 && checks > 200, `${checks} checks`);
  const mine = state.stables.find((x) => x.player);
  const kinds = Object.keys(mine.books.life);
  ok("the player's books name what happened", ["fee", "upkeep"].every((k) => kinds.includes(k)) && kinds.length >= 4, kinds.join(", "));
  ok("fees and upkeep are money out, prizes money in", mine.books.life.fee < 0 && mine.books.life.upkeep < 0 && (mine.books.life.prize ?? 0) >= 0);
  ok("at most eight seasons are kept by season; the life total keeps everything", Object.keys(mine.books.seasons).length <= 8 && state.season > 8, `season ${state.season}, kept ${Object.keys(mine.books.seasons).join(",")}`);

  const st = viewFor(state, "p").stable.statement;
  ok("the player sees a statement: this season, the last, and since the start", st.season === state.season && Array.isArray(st.now) && Array.isArray(st.last) && st.adds === true);
  ok("...whose lines add up to its results", st.now.reduce((n, r) => n + r.amount, 0) === st.nowNet && st.life.reduce((n, r) => n + r.amount, 0) === st.lifeNet);
  ok("...and whose life total is the change in the balance", Math.abs(st.lifeNet - (mine.guineas - mine.books.open)) <= st.life.length);
  ok("a statement says what sort each line is", st.life.every((r) => ["source", "sink", "transfer"].includes(r.sort)));
  ok("nobody else's books are in the view", !JSON.stringify(viewFor(state, "p")).includes('"books"'));

  const eco = economyOf(state);
  ok("the room's economy is read from the books of its human stables", eco.stables === 1 && eco.sources >= 0 && eco.sinks > 0 && eco.unbalanced === 0, JSON.stringify({ sources: eco.sources, sinks: eco.sinks, market: eco.market }));
  ok("counting the rivals too gives more", economyOf(state, { humansOnly: false }).stables === state.stables.length);

  // a tampered balance is found
  const forged = structuredClone(state);
  forged.stables.find((x) => x.player).guineas += 500;
  ok("a balance changed outside the books does not add up", booksBalance(forged.stables.find((x) => x.player)).ok === false && economyOf(forged).unbalanced === 1 && viewFor(forged, "p").stable.statement.adds === false);
}
{
  // a stable that existed before the books: they open on the balance it had, and nothing changes
  const s = setup(["p"], "books:old");
  for (const stable of s.stables) delete stable.books;
  const twin = structuredClone(s);
  let a = s, b = twin;
  for (let i = 0; i < 9; i += 1) { a = runRound(a, ""); b = runRound(b, ""); }
  ok("an old stable gets its books at its first movement, opened on what it had", a.stables.every((x) => x.books && booksBalance(x).ok));
  ok("the books change nothing in the game", JSON.stringify(a.stables.map((x) => x.guineas)) === JSON.stringify(b.stables.map((x) => x.guineas)) && a.rng === b.rng);
  ok("an old stable with no movement yet has nothing to check", booksBalance({ guineas: 77 }).ok);
}

/* ---------------------------------------------------------------- the server */
const dataDir = await mkdtemp(join(tmpdir(), "studbook-books-"));
const port = 9590 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, { method = "GET", token, body, headers = {} } = {}) => {
  const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
let child = null;
const start = async () => {
  child = spawn(process.execPath, [join(root, "server/index.mjs")], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "2", DEV_MAIL: "1", ACTION_LIMIT: "400" }, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.on("data", (d) => process.stderr.write(d));
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await sleep(100); }
  throw new Error("server did not start");
};
const stop = async () => { child?.kill("SIGKILL"); await sleep(250); };

try {
  await start();
  const reg = await api("/api/register", { method: "POST", body: { email: "books@studbook.test", password: "correct horse battery" } });
  const token = reg.json.token;
  const horse = reg.json.state.view.horses.find((h) => h.age >= 2 && !h.retired);
  await api("/api/action", { method: "POST", token, body: { action: { type: "enter", horseIds: [horse.id] } } });
  ok("server: a new player's view has a statement", reg.json.state.view.stable.statement?.adds === true);
  // let a few meetings run, asking now and then so the room does not go idle
  for (let i = 0; i < 28; i += 1) { await sleep(250); if (i % 4 === 0) await api("/api/room", { token }); }

  const metrics = await api("/api/metrics");
  ok("server: on the machine, the operator's metrics answer", metrics.status === 200 && metrics.json.accounts?.total === 1, JSON.stringify(metrics.json.accounts));
  ok("server: ...with who is active", metrics.json.accounts.activeToday === 1 && metrics.json.accounts.active7 === 1);
  ok("server: ...retention by cohort (nobody is a day old yet)", metrics.json.retention.d1.cohort === 0 && metrics.json.retention.d1.rate === null);
  ok("server: ...and the currency: what the house created and destroyed for players", metrics.json.economy.stables === 1 && metrics.json.economy.unbalanced === 0 && typeof metrics.json.economy.sources === "number" && typeof metrics.json.economy.sinks === "number", JSON.stringify(metrics.json.economy));
  ok("server: no e-mail, password or token is in the metrics", !/books@|studbook\.test|hash|salt/.test(JSON.stringify(metrics.json)));
  const outside = await api("/api/metrics", { headers: { "fly-client-ip": "203.0.113.9" } });
  ok("server: through the public edge the metrics do not exist", outside.status === 404);

  // mint state across a restart
  await api("/api/wallet", { method: "POST", token, body: { address: "0x00000000000000000000000000000000000a11ce" } });
  const before = (await api("/api/mints", { token })).json.mints ?? [];
  const target = before.find((m) => m.status === "pending");
  ok("server: binding a wallet makes the horse's token claimable", Boolean(target), JSON.stringify(before.map((m) => m.status)));
  const done = await api("/api/mints/confirm", { method: "POST", token, body: { nullifier: target.nullifier } });
  const tokenId = done.json.mint?.tokenId;
  ok("server: the mint is confirmed with a token id", done.status === 200 && Number.isInteger(tokenId));
  const saved = JSON.parse(await readFile(join(dataDir, "mints.json"), "utf8"));
  ok("server: what was done with the token is on disk", saved.some((m) => m.nullifier === target.nullifier && m.status === "minted" && m.tokenId === tokenId));
  const days = JSON.parse(await readFile(join(dataDir, "users.json"), "utf8"))[0].days;
  ok("server: the day the account played is kept with it", Array.isArray(days) && days.length === 1 && days[0] === Math.floor(Date.now() / 86_400_000));

  await stop();
  await start();
  const login = await api("/api/login", { method: "POST", body: { email: "books@studbook.test", password: "correct horse battery" } });
  const after = (await api("/api/mints", { token: login.json.token })).json.mints ?? [];
  const same = after.find((m) => m.nullifier === target.nullifier);
  ok("server: after a restart the token is still minted, with the same id", same?.status === "minted" && same.tokenId === tokenId, JSON.stringify(same));
  const other = after.find((m) => m.status === "pending");
  if (other) {
    const next = await api("/api/mints/confirm", { method: "POST", token: login.json.token, body: { nullifier: other.nullifier } });
    ok("server: the next simulated token id is a new one, not one given before", next.json.mint?.tokenId > tokenId, `${next.json.mint?.tokenId} after ${tokenId}`);
  }
  ok("server: the books still add up after the restart", (await api("/api/metrics")).json.economy.unbalanced === 0);
} catch (error) {
  ok("server: the books flow ran without an exception", false, error.stack ?? String(error));
} finally {
  await stop();
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}

console.log(bad ? `\n${bad} books case(s) failed.` : "\nbooks cases passed.");
process.exit(bad ? 1 : 0);
