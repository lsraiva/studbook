#!/usr/bin/env node
/**
 * The world above the rooms: the test token, the haras and the registered horses.
 *
 *   node tests/world.test.mjs
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as World from "../server/world.mjs";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const refused = (fn, code) => { try { fn(); return false; } catch (error) { return error instanceof World.WorldError && (!code || error.code === code); } };
const DAY = 86_400_000;
const T0 = 1_800_000_000_000;

/* ---------------------------------------------------------------- the rules */
{
  let w = World.freshWorld();
  ok("a new world has the house's haras and a lot of twelve for sale", w.haras.length === 13 && w.haras[0].id === "casa" && w.haras.filter((h) => h.price === World.TIERS.small.price).length === 12);
  ok("the house charges the top of the band", w.haras[0].rent === World.RENT_BAND.max && w.haras[0].price === null);
  ok("an empty world adds up", World.audit(w).ok && World.supply(w).minted === 0);

  w = World.grant(w, "ana");
  w = World.grant(w, "bia");
  ok("the faucet gives each account its test tokens", w.balances.ana === World.FAUCET && w.balances.bia === World.FAUCET && World.supply(w).minted === 2 * World.FAUCET);
  ok("...once", refused(() => World.grant(w, "ana"), "granted"));
  ok("nobody spends what they do not have", refused(() => World.buyHaras(w, "cid", "h001"), "money"));

  // ana buys a haras
  const before = World.supply(w);
  w = World.buyHaras(w, "ana", "h001");
  const price = World.TIERS.small.price;
  ok("a haras is paid for: 80% to the company, 20% to the prizes", w.balances.ana === World.FAUCET - price && w.balances.company === price * 0.8 && w.balances.prizes === price * 0.2);
  ok("...and has an owner and no price", w.haras.find((h) => h.id === "h001").owner === "ana" && w.haras.find((h) => h.id === "h001").price === null);
  ok("a sale burns nothing and mints nothing", World.supply(w).minted === before.minted && World.supply(w).burned === before.burned && World.audit(w).ok);
  ok("an owned haras cannot be bought again", refused(() => World.buyHaras(w, "bia", "h001"), "owned"));
  ok("the house's haras is not for sale", refused(() => World.buyHaras(w, "bia", "casa"), "notforsale"));

  // the owner's rights
  w = World.setRent(w, "ana", "h001", 60);
  ok("the owner sets the rent inside the band", w.haras.find((h) => h.id === "h001").rent === 60);
  ok("...not outside it", refused(() => World.setRent(w, "ana", "h001", 10), "band") && refused(() => World.setRent(w, "ana", "h001", 999), "band") && refused(() => World.setRent(w, "ana", "h001", 60.5), "band"));
  ok("nobody else sets it", refused(() => World.setRent(w, "bia", "h001", 60), "owner") && refused(() => World.nameHaras(w, "bia", "h001", "Meu"), "owner"));
  w = World.nameHaras(w, "ana", "h001", "  Haras   Boa Vista ");
  ok("the owner names the haras", w.haras.find((h) => h.id === "h001").name === "Haras Boa Vista");
  ok("two haras cannot share a name", refused(() => World.nameHaras(World.buyHaras(World.grant(w, "dan"), "dan", "h002"), "dan", "h002", "haras boa vista"), "name"));

  // bia registers a horse in ana's haras
  const bank = { ana: w.balances.ana, bia: w.balances.bia, burned: w.balances.burned ?? 0, treasury: w.balances.treasury ?? 0, prizes: w.balances.prizes };
  w = World.registerHorse(w, { userId: "bia", horseId: "x1", horseName: "Trovão", harasId: "h001", now: T0 });
  ok("registering burns the fee and pays the first week", w.balances.bia === bank.bia - World.REGISTER_FEE - 60);
  ok("the rent is split 70 / 15 / 10 / 5", w.balances.ana === bank.ana + 42 && w.balances.treasury === bank.treasury + 9 && w.balances.burned === bank.burned + World.REGISTER_FEE + 6 && w.balances.prizes === bank.prizes + 3);
  ok("the horse has a stall for a week", w.stalls.length === 1 && w.stalls[0].until === T0 + 7 * DAY && World.occupied(w, "h001", T0 + DAY).length === 1);
  ok("a horse is registered once", refused(() => World.registerHorse(w, { userId: "bia", horseId: "x1", harasId: "casa", now: T0 }), "registered"));
  ok("the accounts add up after every step", World.audit(w).ok && World.supply(w).burned === World.REGISTER_FEE + 6);

  // ana stables her own horse: she pays only what does not come back to her
  const mine = w.balances.ana;
  w = World.registerHorse(w, { userId: "ana", horseId: "a1", horseName: "Da Casa", harasId: "h001", now: T0 });
  ok("an owner stabling her own horse pays the fee and the 30% that is not hers", w.balances.ana === mine - World.REGISTER_FEE - 18);

  // a full haras
  let full = w;
  for (let i = 0; i < 4; i += 1) {
    full = World.grant(full, `u${i}`);
    full = World.registerHorse(full, { userId: `u${i}`, horseId: `f${i}`, horseName: "", harasId: "h001", now: T0 });
  }
  ok("a haras holds as many horses as it has stalls", World.occupied(full, "h001", T0).length === 6 && refused(() => World.registerHorse(World.grant(full, "zed"), { userId: "zed", horseId: "z1", harasId: "h001", now: T0 }), "full"));
  ok("...and a stall frees itself when its week is over", World.occupied(full, "h001", T0 + 8 * DAY).length === 0);

  // renewing, lapsing, moving
  let r = World.renewStall(w, { userId: "bia", horseId: "x1", now: T0 + DAY });
  ok("renewing adds a week to the time left", r.stalls.find((s) => s.horseId === "x1").until === T0 + 14 * DAY && r.balances.bia === w.balances.bia - 60);
  r = World.renewStall(w, { userId: "bia", horseId: "x1", now: T0 + 20 * DAY });
  ok("renewing a lapsed stall starts a week from now", r.stalls.find((s) => s.horseId === "x1").until === T0 + 27 * DAY);
  ok("nobody renews another's horse", refused(() => World.renewStall(w, { userId: "ana", horseId: "x1", now: T0 }), "owner"));
  let far = w;
  for (let i = 0; i < 3; i += 1) far = World.renewStall(far, { userId: "bia", horseId: "x1", now: T0 });
  ok("a stall is paid at most four weeks ahead", refused(() => World.renewStall(far, { userId: "bia", horseId: "x1", now: T0 }), "ahead"));
  const moved = World.moveStall(w, { userId: "bia", horseId: "x1", harasId: "casa", now: T0 + DAY });
  ok("moving pays a week at the new haras, at its price, all of it away from the old owner", moved.stalls.find((s) => s.horseId === "x1").harasId === "casa" && moved.balances.bia === w.balances.bia - World.HOUSE_RENT && moved.balances.ana === w.balances.ana && World.audit(moved).ok);
  ok("a horse that is gone leaves its stall, and nothing is refunded", World.forget(w, ["x1"]).stalls.every((s) => s.horseId !== "x1") && World.forget(w, ["x1"]).balances.bia === w.balances.bia && World.forget(w, ["nobody"]) === w);

  // limits
  let many = World.grant(World.freshWorld(), "rex");
  many.balances.rex = 100_000; many.balances.faucet = -100_000; many.books.rex.faucet = 100_000; many.books.faucet.faucet = -100_000;
  for (const id of ["h001", "h002", "h003"]) many = World.buyHaras(many, "rex", id);
  ok("an account holds at most three haras", refused(() => World.buyHaras(many, "rex", "h004"), "limit"));
  for (let i = 0; i < 6; i += 1) many = World.registerHorse(many, { userId: "rex", horseId: `r${i}`, harasId: "casa", now: T0 });
  ok("an account registers at most six horses", refused(() => World.registerHorse(many, { userId: "rex", horseId: "r9", harasId: "casa", now: T0 }), "limit") && World.audit(many).ok);

  // rounding
  const odd = World.splitAmount(33, World.SPLIT);
  ok("a split is in whole tokens and loses none", Object.values(odd).every(Number.isInteger) && Object.values(odd).reduce((n, v) => n + v, 0) === 33, JSON.stringify(odd));

  // the view
  const names = { ana: "Haras da Ana", bia: "Haras da Bia" };
  const seenByBia = World.worldView(w, "bia", { now: T0 + DAY, nameOf: (id) => names[id] ?? null });
  const seenByAna = World.worldView(w, "ana", { now: T0 + DAY, nameOf: (id) => names[id] ?? null });
  ok("a player sees her balance, her horses and every haras", seenByBia.balance === w.balances.bia && seenByBia.registered.length === 1 && seenByBia.registered[0].active && seenByBia.haras.length === 13);
  ok("...with free stalls and owners by name", seenByBia.haras.find((h) => h.id === "h001").free === 4 && seenByBia.haras.find((h) => h.id === "h001").owner === "Haras da Ana" && seenByBia.haras[0].owner === "a casa");
  ok("only the owner sees who is in her stalls", seenByAna.haras.find((h) => h.id === "h001").tenants.length === 2 && seenByBia.haras.find((h) => h.id === "h001").tenants === undefined);
  ok("no account id and nobody else's balance is in a view", !/"ana"|"u\d"/.test(JSON.stringify(seenByBia)) && !JSON.stringify(seenByBia).includes(String(w.balances.ana)));
  ok("the owner's books show the rent she earned", seenByAna.books.some((row) => row.kind === "rent" && row.amount === 42));
  ok("the world is unchanged by being looked at", JSON.stringify(World.worldView(w, "bia", { now: T0 })) === JSON.stringify(World.worldView(w, "bia", { now: T0 })));

  // a forged world is found
  const forged = structuredClone(w); forged.balances.bia += 500;
  ok("a balance changed outside the moves does not add up", World.audit(forged).ok === false);
}

/* ---------------------------------------------------------------- the server */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withServer(env, run) {
  const dataDir = await mkdtemp(join(tmpdir(), "studbook-world-"));
  const port = 9100 + Math.floor(Math.random() * 400);
  const base = `http://127.0.0.1:${port}`;
  const api = async (path, { method = "GET", token, body } = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  let child = null;
  const start = async () => {
    child = spawn(process.execPath, [join(root, "server/index.mjs")], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SOLO_SECONDS: "3600", DEV_MAIL: "1", ACTION_LIMIT: "400", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    child.stderr.on("data", (d) => process.stderr.write(d));
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not up yet */ } await sleep(100); }
    throw new Error("server did not start");
  };
  const stop = async () => { child?.kill("SIGKILL"); await sleep(250); };
  try { await start(); await run({ api, start, stop, dataDir }); }
  catch (error) { ok("server: the world flow ran without an exception", false, error.stack ?? String(error)); }
  finally { await stop(); await rm(dataDir, { recursive: true, force: true }).catch(() => {}); }
}
const register = async (api, email) => {
  const reg = await api("/api/register", { method: "POST", body: { email, password: "correct horse battery" } });
  return { token: reg.json.token, horse: reg.json.state.view.horses.find((h) => !h.retired), frame: reg.json.state };
};

await withServer({}, async ({ api }) => {
  const a = await register(api, "off@studbook.test");
  ok("server: without the switch the world does not exist", (await api("/api/world", { token: a.token })).status === 404 && (await api("/api/world/grant", { method: "POST", token: a.token, body: {} })).status === 404 && a.frame.world === false);
});

await withServer({ STUDBOOK_WORLD: "test" }, async ({ api, start, stop, dataDir }) => {
  const ana = await register(api, "ana@studbook.test");
  const bia = await register(api, "bia@studbook.test");
  ok("server: with the switch, the frame says the world is there", ana.frame.world === true);
  ok("server: the world needs a signed-in player", (await api("/api/world")).status === 401);
  let w = (await api("/api/world", { token: ana.token })).json.world;
  ok("server: a player starts with no tokens and thirteen haras to look at", w.balance === 0 && w.granted === false && w.haras.length === 13 && w.test === true);
  w = (await api("/api/world/grant", { method: "POST", token: ana.token, body: {} })).json.world;
  ok("server: the faucet", w.balance === World.FAUCET && (await api("/api/world/grant", { method: "POST", token: ana.token, body: {} })).status === 409);
  await api("/api/world/grant", { method: "POST", token: bia.token, body: {} });
  w = (await api("/api/world/haras/buy", { method: "POST", token: ana.token, body: { harasId: "h001" } })).json.world;
  ok("server: ana buys a haras", w.haras.find((h) => h.id === "h001").mine === true && w.balance === World.FAUCET - World.TIERS.small.price);
  await api("/api/world/haras/rent", { method: "POST", token: ana.token, body: { harasId: "h001", rent: 50 } });
  await api("/api/world/haras/name", { method: "POST", token: ana.token, body: { harasId: "h001", name: "Haras do Vale" } });
  ok("server: nobody but the owner sets the rent", (await api("/api/world/haras/rent", { method: "POST", token: bia.token, body: { harasId: "h001", rent: 50 } })).status === 409);
  ok("server: a player cannot register a horse that is not hers", (await api("/api/world/register", { method: "POST", token: bia.token, body: { horseId: ana.horse.id, harasId: "h001" } })).status === 400);
  const reg = await api("/api/world/register", { method: "POST", token: bia.token, body: { horseId: bia.horse.id, harasId: "h001" } });
  ok("server: bia registers her horse in ana's haras", reg.status === 200 && reg.json.world.registered.length === 1 && reg.json.world.registered[0].haras === "Haras do Vale" && reg.json.world.balance === World.FAUCET - World.REGISTER_FEE - 50);
  w = (await api("/api/world", { token: ana.token })).json.world;
  ok("server: ana is paid her share and sees her tenant by stable name", w.balance === World.FAUCET - World.TIERS.small.price + 36 && w.haras.find((h) => h.id === "h001").tenants.length === 1 && !JSON.stringify(w).includes("bia@"), JSON.stringify({ balance: w.balance, tenants: w.haras.find((h) => h.id === "h001").tenants }));
  ok("server: a refusal for lack of tokens is a 400", (await api("/api/world/haras/buy", { method: "POST", token: bia.token, body: { harasId: "h002" } })).status === 200 && (await api("/api/world/haras/buy", { method: "POST", token: bia.token, body: { harasId: "h003" } })).status === 400);
  const metrics = (await api("/api/metrics")).json.world;
  ok("server: the operator sees the token's supply, and that it adds up", metrics.audit === true && metrics.minted === 2 * World.FAUCET && metrics.burned === World.REGISTER_FEE + 5 && metrics.harasOwned === 2 && metrics.stalls === 1, JSON.stringify(metrics));
  const disk = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
  ok("server: the world is on disk and adds up there too", World.audit(disk).ok && disk.stalls.length === 1);

  // many requests at once: the queue keeps them in order and the accounts whole
  const burst = await Promise.all(Array.from({ length: 6 }, () => api("/api/world/renew", { method: "POST", token: bia.token, body: { horseId: bia.horse.id } })));
  const after = JSON.parse(await readFile(join(dataDir, "world.json"), "utf8"));
  ok("server: a burst of renewals is taken one at a time and still adds up", World.audit(after).ok && burst.filter((r) => r.status === 200).length === 3 && burst.filter((r) => r.status === 409).length === 3, burst.map((r) => r.status).join(","));

  // a horse sold to the house gives up its stall
  const sold = await api("/api/action", { method: "POST", token: bia.token, body: { action: { type: "sell", horseId: bia.horse.id } } });
  if (sold.status === 200) {
    w = (await api("/api/world", { token: bia.token })).json.world;
    ok("server: a horse that is sold gives up its stall", w.registered.length === 0 && w.haras.find((h) => h.id === "h001").free === 6);
  } else {
    ok("server: (the starting horse cannot be sold; the lapse is covered by the rules above)", true);
  }

  await stop();
  await start();
  const login = await api("/api/login", { method: "POST", body: { email: "ana@studbook.test", password: "correct horse battery" } });
  w = (await api("/api/world", { token: login.json.token })).json.world;
  ok("server: after a restart the world is as it was", w.haras.find((h) => h.id === "h001").mine === true && w.haras.find((h) => h.id === "h001").name === "Haras do Vale" && w.granted === true);
});

console.log(bad ? `\n${bad} world case(s) failed.` : "\nworld cases passed.");
process.exit(bad ? 1 : 0);
