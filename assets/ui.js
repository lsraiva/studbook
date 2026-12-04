// Studbook screen — renders the view and talks to the game socket.
// The rules live in engine.js; this file only draws them and sends actions.

import { CloudSocket, apiCall, detectServer, tokenStore } from "./net.js?v=0.9.2";
import { SERVER_URL, HAS_QUERY_SERVER } from "./config.js?v=0.9.2";
import { appearanceFor, coatSvg, setLooks } from "./phenotype.js?v=0.92.0";
import { paintCoat } from "./coat-portrait.js?v=0.92.0";
import { bank, tabIndicator, eliteStamp } from "./micro.js?v=0.92.0";
import { Ambience, sceneFor } from "./ambience.js?v=0.92.0";

import {
  applyAction,
  copy,
  fateNote,
  horseName,
  log,
  meta,
  round,
  setRaceEngine,
  setup,
  validateAction,
  viewFor,
} from "./engine.js";

const SAVE_PREFIX = "studbook:standalone:v2:";

function localPlayerId() {
  return playerId();
}

function loadSaved(playerId) {
  const raw = readStore(SAVE_PREFIX + playerId);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

class LocalSocket {
  constructor() {
    this.readyState = 1; // WebSocket.OPEN, which is all the client checks
    this.listeners = { open: [], message: [], close: [] };
    this.playerId = localPlayerId();
    this.game = loadSaved(this.playerId);
    setTimeout(() => this.emit("open", {}), 0);
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, event) { for (const fn of this.listeners[type] || []) fn(event); }
  post(data) { this.emit("message", { data: JSON.stringify(data) }); }
  save() {
    const ok = writeStore(SAVE_PREFIX + this.playerId, JSON.stringify(this.game));
    if (!ok && !this.warned) {
      this.warned = true;
      toast("this browser is out of storage — progress is held in memory only", true);
    }
  }
  fresh(playerId) {
    return { status: "playing", seats: [playerId], state: setup([playerId]), result: null };
  }
  broadcast() {
    this.post({
      type: "state",
      status: this.game.status,
      seats: this.game.seats,
      you: this.playerId,
      connected: 1,
      view: viewFor(this.game.state, this.playerId),
      result: this.game.result,
      meta,
    });
  }
  send(raw) {
    if (raw === "__ping") return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "join") {
      this.playerId = msg.playerId;
      // look the save up under the id the client actually claims
      if (!this.game) this.game = loadSaved(msg.playerId) || this.fresh(msg.playerId);
      // ?engine=causal (or legacy) switches how this offline game decides official results
      const engine = new URLSearchParams(location.search).get("engine");
      if (engine === "causal" || engine === "legacy") setRaceEngine(this.game.state, engine);
      this.save();
      this.broadcast();
      return;
    }
    if (!this.game) return;
    if (msg.type === "action") {
      const verdict = validateAction(this.game.state, this.playerId, msg.action);
      if (!verdict.ok) {
        this.post({ type: "error", error: verdict.error || "invalid action" });
        return;
      }
      this.game.state = applyAction(this.game.state, this.playerId, msg.action);
      this.save();
      this.broadcast();
      return;
    }
    if (msg.type === "clock") {
      // This local room is the room: it owns the clock exactly as the Durable Object does
      // in production. A plain timer is right here because nothing hibernates in a tab.
      const seconds = Math.min(3600, Math.max(1, Number(msg.seconds) || 0));
      const endsAt = Date.now() + seconds * 1000;
      const open = { type: "openWindow", endsAt };
      const verdict = validateAction(this.game.state, this.playerId, open);
      if (!verdict.ok) {
        this.post({ type: "error", error: verdict.error || "invalid window" });
        return;
      }
      this.game.state = applyAction(this.game.state, this.playerId, open);
      this.save();
      this.broadcast();
      if (this.clockTimer) clearTimeout(this.clockTimer);
      this.clockTimer = setTimeout(() => {
        const close = { type: "closeWindow" };
        const can = validateAction(this.game.state, this.playerId, close);
        if (!can.ok) return;
        this.game.state = applyAction(this.game.state, this.playerId, close);
        this.save();
        this.broadcast();
      }, seconds * 1000);
      return;
    }
    if (msg.type === "reset") {
      this.game = this.fresh(this.playerId);
      this.save();
      this.broadcast();
    }
  }
}

/**
 * Studbook client. The net half is the platform's standard harness; the view half
 * renders whatever the authoritative room sends. This file decides nothing about
 * the game — it sends intents and draws.
 */

// ── net (keep) ─────────────────────────────────────────────────────────────
const room = new URLSearchParams(location.search).get("room") || "main";
/** A link that starts a fresh game: ?reset=1 is consumed once, then stripped. */
const WANTS_RESET = new URLSearchParams(location.search).get("reset") === "1";
let resetSent = false;

/**
 * Storage can THROW, not just fail: in-app browsers (Instagram, TikTok, Facebook
 * webviews), private modes and cross-origin frames raise a SecurityError on the
 * property itself. Reading it unguarded killed the whole module and the game never
 * started. Every access is guarded now, with an in-memory fallback so a session
 * still works even when nothing can be persisted.
 */
const MEMORY_STORE = {};

/** Whether this browser's player has opened a rideable race yet (the first-ride invitation). */
const RODE_KEY = "studbook:rode";

function readStore(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return Object.prototype.hasOwnProperty.call(MEMORY_STORE, key) ? MEMORY_STORE[key] : null;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Out of quota: the value survives this session only. The caller warns the player,
    // because a save that quietly stops saving is worse than one that says so.
    MEMORY_STORE[key] = value;
    return false;
  }
}

function playerId() {
  const key = "hf:game:playerId";
  const saved = readStore(key);
  if (saved) return saved;
  const id = Math.random().toString(36).slice(2, 10);
  writeStore(key, id);
  return id;
}

const PING = "__ping";
const PONG = "__pong";
let socket = null;
let retry = 0;

/** Where the rules run: the server if there is one, this tab otherwise. */
let cloudBase = null;
const CLOUD = () => cloudBase !== null;
/** A server that exists even while this tab plays the offline demo (F1-07). */
let serverBase = null;

/**
 * The only door to the account API. The offline demo is a separate world: nothing it does may
 * reach the online stable, even when a token from an earlier session is still in this browser.
 */
function cloudApi(path, options = {}) {
  if (!CLOUD()) {
    const error = new Error("offline demo — sign in to use your online stable");
    error.code = "offline";
    return Promise.reject(error);
  }
  return apiCall(cloudBase, path, options);
}

/** Says, on every screen, which world this tab is in (F1-07). */
function markMode() {
  const mode = CLOUD() ? "cloud" : "offline";
  document.body.dataset.mode = mode;
  let banner = document.getElementById("mode-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "mode-banner";
    banner.setAttribute("role", "status");
    const bar = document.querySelector(".bar");
    if (bar) bar.after(banner);
    else document.body.prepend(banner);
  }
  banner.className = `mode-banner ${mode}`;
  if (mode === "cloud") {
    banner.innerHTML = `<b>Online</b> · estábulo salvo no servidor`;
    return;
  }
  banner.innerHTML =
    `<b>Demonstração offline</b> · salva apenas neste navegador. Nada aqui altera um estábulo online.` +
    (serverBase !== null ? ` <button class="tiny" type="button" data-mode-signin>Entrar na conta</button>` : "");
  banner.querySelector("[data-mode-signin]")?.addEventListener("click", () => {
    const url = new URL(location.href);
    url.searchParams.delete("offline");
    location.href = url.toString(); // a clean start goes through the account gate
  });
}

function connect(makeSocket = () => new LocalSocket()) {
  socket = makeSocket();
  markMode();
  socket.addEventListener("open", () => {
    retry = 0;
    net("live", CLOUD() ? "cloud" : "offline");
    setStatus(CLOUD() ? "connected — the stable is on the server" : "ring open — reading the catalogue…");
    // The flag is set BEFORE joining. On the standalone the whole room is local and
    // answers the join synchronously, so a state can land inside the send below —
    // arming the start-over afterwards meant the link never fired there.
    if (WANTS_RESET && !resetSent) {
      resetSent = true;
      pendingStart = true;
    }
    send({ type: "join", playerId: playerId() });
  });
  socket.addEventListener("message", (event) => {
    if (event.data === PONG) return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type === "state") onState(msg);
    else if (msg.type === "error") {
      setStatus(msg.error, true);
      // A refusal that vanishes in 2.8 s reads as "nothing happened": it stays 8 s, with a close
      // button, and the same refusal twice is counted rather than stacked.
      toast(msg.error, true);
    }
  });
  socket.addEventListener("close", () => {
    retry = Math.min(retry + 1, 6);
    const wait = 500 * 2 ** (retry - 1);
    net("bad", "reconnecting");
    setStatus(`link lost — retrying in ${Math.round(wait / 1000)}s`, true);
    setTimeout(connect, wait);
  });
}

/**
 * THE WALLET SEAM. Nothing in the game asks about a wallet except here, at the moment a
 * purchase starts - playing, breeding, racing, selling are all wallet-free. Swapping the
 * sandbox below for a real chain adapter is the whole job: settle the payment, then tell
 * the room which coin pack was paid for, exactly as this does.
 */
function connectWallet() {
  // No chain is wired into this build. This authorises the purchase locally and says so on
  // screen: it takes no money and promises no asset. Replace this body, keep this shape.
  return Promise.resolve({ authorised: true, sandbox: true });
}

/**
 * The off. Racing has a clock, a card and now a field, but between clicking Run and seeing the
 * result there was no moment at all: the race happened while the button was still under the
 * finger. This holds the screen for a beat at the start, with the field just studied, then lets
 * the result through. It decides nothing - the rules have already run - so it cannot move a
 * placing. It only gives the start a moment of its own.
 */
let offAt = 0;
let offTimer = null;
/** Honour the system setting: no race animation, and no waiting for the off. */
const REDUCED_MOTION = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
const OFF_MILLISECONDS = REDUCED_MOTION ? 0 : 1600;

function theOffBlock(v) {
  const box = el("meeting");
  if (!box || !box.parentElement) return;
  let wrap = document.getElementById("the-off");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "the-off";
    box.parentElement.insertBefore(wrap, box);
  }
  const going = String(v.goingNote ?? "").replace(/\s+/g, " ").trim();
  const field = Array.isArray(v.paddock) ? v.paddock : [];
  const mine = field.filter((row) => row.mine);
  wrap.innerHTML =
    `<div class="kv"><b>THE OFF</b><span>` +
    `${going ? `${going} · ` : ""}${nf(field.length)} declared · they are running</span></div>` +
    (mine.length
      ? `<div class="kv"><span>yours: ${mine
          .map((row) => `${esc(row.name)} (${esc(row.tactic)})`)
          .join(", ")}</span></div>`
      : "");
}

document.addEventListener(
  "click",
  (event) => {
    const run = event.target.closest?.("button");
    if (!run || !/^Run meeting/.test(run.textContent.trim())) return;
    offAt = Date.now();
    theOffBlock(view);
    if (offTimer) clearTimeout(offTimer);
    offTimer = setTimeout(() => {
      offAt = 0;
      const gone = document.getElementById("the-off");
      if (gone) gone.remove();
      draw();
    }, OFF_MILLISECONDS);
  },
  true,
);

document.addEventListener("click", (event) => {
  const offer = event.target.closest?.("[data-starter-offer]");
  const pack = event.target.closest?.("[data-coin-pack]");
  if (offer) {
    act({ type: "takeStarterOffer" });
    return;
  }
  // Card actions are declared, not built: one handler decides what each one does, and the
  // guards live in the button's own disabled/title state where the player can read them.
  const horseButton = event.target.closest?.("[data-horse-act]");
  if (horseButton && view && view.stable) {
    const horseId = horseButton.getAttribute("data-horse-id");
    const kind = horseButton.getAttribute("data-horse-act");
    const horse = view.horses.find((row) => row.id === horseId);
    if (!horse) return;
    if (kind === "enter") {
      const entered = view.stable.entries.includes(horse.id);
      const next = entered
        ? view.stable.entries.filter((id) => id !== horse.id)
        : [...view.stable.entries, horse.id].slice(0, 3);
      act({ type: "enter", horseIds: next });
      return;
    }
    if (kind === "breed") {
      const strawId = selectedStraw ?? view?.selectedStraw ?? null;
      if (!strawId) return toast("pick a covering first", true);
      act({ type: "breed", mareId: horse.id, strawId, care: careChoice });
      return;
    }
    if (kind === "sell") {
      confirmSale(horseButton, horse);
      return;
    }
    if (kind === "consign") {
      act({ type: "listHorse", horseId: horse.id, price: Math.max(25, horse.suggestedPrice ?? 100) });
      return;
    }
  }

  if (!pack) return;
  const name = pack.getAttribute("data-coin-pack");
  connectWallet().then((settled) => {
    if (!settled || !settled.authorised) return;
    // The room credits the coins; the rules decide what a pack is worth.
    act({ type: "addCoins", pack: name });
  });
});

function send(msg) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}
setInterval(() => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(PING);
}, 30_000);

// ── view ───────────────────────────────────────────────────────────────────
const el = (id) => document.getElementById(id);
const nf = (n, digits = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(Number.isFinite(n) ? n : 0);

/** Every name in this game is typed by a player. Nothing reaches innerHTML unescaped. */
function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

let view = null;
let seats = [];
let me = null;
let selectedStraw = null;
let askedSeat = false;

// ── screens ────────────────────────────────────────────────────────────────
// One screen per job, routable by hash so a screen can be linked and reloaded.
// the first nine answer to the keys 1 to 9; the League's two screens come after them
const SCREENS = ["yard", "racing", "goings", "breeding", "studs", "horses", "shop", "ranking", "ledger", "league", "haras"];

function screenFromHash() {
  const name = (location.hash || "").replace("#", "");
  return SCREENS.includes(name) ? name : "yard";
}

let screen = screenFromHash();

/**
 * The sound of the place (assets/ambience.js): wind and birds in the yard, crickets after dark,
 * the murmur of the course on the racing screens, silence over the tables of money. It follows the
 * sound switch, and steps aside while a race or a birth is on stage (they have their own sound).
 */
const ambience = new Ambience();
window.__studbookAmbience = ambience;
function ambienceScene() {
  // ?pasture=dusk or ?pasture=day pins the light, as it does for the living stable
  const pinned = new URLSearchParams(location.search).get("pasture");
  const hour = new Date().getHours();
  const dusk = pinned === "dusk" ? true : pinned === "day" ? false : hour >= 17 || hour < 6;
  ambience.setScene(sceneFor(screen, dusk));
}
new MutationObserver(() => ambience.duck(document.body.classList.contains("stage-open")))
  .observe(document.body, { attributes: true, attributeFilter: ["class"] });
// the light changes while the page stays open: look again now and then
setInterval(ambienceScene, 5 * 60 * 1000);

/** For a moment after a screen is arrived at, its cards may rise into place; a redraw later may not. */
let arrivingTimer = 0;
function arriving() {
  document.body.classList.add("arriving");
  clearTimeout(arrivingTimer);
  arrivingTimer = setTimeout(() => document.body.classList.remove("arriving"), 900);
}
arriving();
function showScreen(name) {
  let next = SCREENS.includes(name) ? name : "yard";
  // the League's screens exist only where the server has the League: offline, or without it, a
  // link to one of them lands on the ledger (known once the first state has arrived)
  if ((next === "league" || next === "haras") && view && !(view.world && view.cloud)) next = "ledger";
  const changing = document.body.dataset.screen && document.body.dataset.screen !== next;
  screen = next;
  // a short cross-fade between screens where the browser can do it; the masthead and tabs stay put
  if (changing && !REDUCED_MOTION && typeof document.startViewTransition === "function") {
    try {
      const transition = document.startViewTransition(() => { document.body.dataset.screen = next; });
      // a quick second click skips the first transition: that rejection is expected, not an error
      for (const step of [transition.ready, transition.finished, transition.updateCallbackDone]) step?.catch?.(() => {});
    } catch {
      document.body.dataset.screen = next;
    }
  } else {
    document.body.dataset.screen = next;
  }
  if (location.hash.replace("#", "") !== screen) history.replaceState(null, "", `#${screen}`);
  arriving();
  for (const button of document.querySelectorAll(".tab")) {
    button.setAttribute("aria-current", String(button.dataset.screen === screen));
  }
  el("tab-more")?.classList.toggle("current", !["yard", "racing", "breeding", "studs"].includes(screen));
  tabIndicator(el("tabs"));
  ambienceScene();
}
window.addEventListener("resize", () => tabIndicator(el("tabs")));

window.addEventListener("hashchange", () => showScreen(screenFromHash()));

/**
 * The testing bank this browser prefers for a fresh run. Kept with the guarded
 * storage helpers: a webview that refuses storage still plays, it just forgets.
 */
const BANK_KEY = "hf:studbook:bank";
let bankChoice = Number(readStore(BANK_KEY)) || 0;
let pendingStart = false;

/** The remembered bank if the game still offers it, else the standard one. */
function bankFor(v) {
  const choices = Array.isArray(v.bankChoices) && v.bankChoices.length ? v.bankChoices : [2000];
  return choices.includes(bankChoice) ? bankChoice : choices[0];
}

/**
 * The breeding moment: the care choice, the sound, and the reveal. Everything here
 * reads what the rules already decided — nothing invents an outcome.
 */
const SOUND_KEY = "hf:studbook:sound";
const CARE_KEY = "hf:studbook:care";
const FOAL_KEY = "hf:studbook:foalSeen";
let soundOn = readStore(SOUND_KEY) !== "off";
ambience.setEnabled(soundOn);
let careChoice = readStore(CARE_KEY) || "plain";
// every moment already shown, not only the last one: with a single stamp, two moments taking
// turns in the state (a birth, a covering, the birth again) were each shown again and again
const seenFoals = (() => {
  const raw = readStore(FOAL_KEY) || "";
  try { const list = JSON.parse(raw); if (Array.isArray(list)) return list.map(String); } catch { /* the old single stamp */ }
  return raw ? [raw] : [];
})();
function foalSeen(stamp) {
  if (seenFoals.includes(stamp)) return;
  seenFoals.push(stamp);
  while (seenFoals.length > 60) seenFoals.shift();
  writeStore(FOAL_KEY, JSON.stringify(seenFoals));
}
let revealQueue = [];
let revealIndex = 0;
let revealTimers = [];
let audio = null;
const TIERS = ["ordinary", "promising", "excellent", "exceptional", "stakes class"];
const CARE_WORDS = { plain: "plain care", prepared: "prepared care", studcare: "stud care" };
/** Lineage coat colours, so a stable reads as a set of animals rather than rows. */
const COATS = {
  L1: "#b5651d", L2: "#5a4632", L3: "#8c6239", L4: "#cfbe9c",
  L5: "#a8703f", L6: "#6f6b6b", L7: "#c98a4b", L8: "#7a5c46",
};

/** A code-drawn horse, coloured by lineage. Placeholder art pending credits. */
function portraitOf(lineage, age) {
  // One plate per lineage: an animal you can recognise across the yard.
  // The 2026-11 plates: full-body thoroughbreds, bay with black points and no white markings,
  // on transparent ground, so the coat repaint is exact (docs/art/BRIEF-HORSE-ART.md).
  if (age !== null && age !== undefined && age <= 1) return "assets/art/plate-foal.webp";
  const file = String(lineage ?? "").toLowerCase();
  return /^l[1-8]$/.test(file) ? `assets/art/plate-${file}.webp` : "assets/art/plate-stallion.webp";
}

function horseArt(lineage, age = null) {
  const img = document.createElement("img");
  img.className = "horseart";
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.src = portraitOf(lineage, age);
  img.style.color = COATS[lineage] ?? "#a8703f";
  return img;
}

function iconArt(id, colour) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.style.color = colour;
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#${id}`);
  svg.append(use);
  return svg;
}

function setStatus(text, bad = false) {
  const node = el("status");
  node.textContent = text;
  node.classList.toggle("bad", bad);
}
function net(kind, text) {
  el("net").className = "dot " + (kind === "live" ? "live" : kind === "bad" ? "bad" : "");
  el("nettext").textContent = text;
}
/**
 * The one way a toast reaches the screen. The same message again is not a second toast: the
 * first one counts it ("×2") and stays a little longer. At most three are shown, oldest first
 * out. Every toast closes on its own (errors after 8 s, so they can be read) and has a close
 * button; nothing stacks up over the buttons for minutes any more.
 */
const TOAST_LIMIT = 3;
function showToast(node, ms = 3200) {
  const box = el("toasts");
  if (!box || !node) return null;
  const key = node.dataset.toastKey ?? node.textContent;
  const same = [...box.children].find((child) => child.dataset.toastKey === key);
  if (same) {
    const count = Number(same.dataset.count ?? 1) + 1;
    same.dataset.count = String(count);
    let badge = same.querySelector(".toast-count");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "toast-count";
      badge.setAttribute("data-no-i18n", "");
      same.insertBefore(badge, same.querySelector(".toast-close"));
    }
    badge.textContent = `×${count}`;
    clearTimeout(Number(same.dataset.timer));
    same.dataset.timer = String(setTimeout(() => same.remove(), ms));
    return same;
  }
  node.dataset.toastKey = key;
  node.style.pointerEvents = "auto";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.setAttribute("aria-label", "close");
  close.textContent = "×";
  close.addEventListener("click", () => node.remove());
  node.append(close);
  box.append(node);
  while (box.children.length > TOAST_LIMIT) box.firstElementChild.remove();
  node.dataset.timer = String(setTimeout(() => node.remove(), ms));
  return node;
}
function toast(text, bad = false) {
  const node = document.createElement("div");
  node.className = "toast" + (bad ? " bad" : "");
  const body = document.createElement("span");
  body.textContent = text;
  node.append(body);
  node.dataset.toastKey = `${bad ? "bad" : "ok"}:${text}`;
  return showToast(node, bad ? 8000 : 3200);
}
/**
 * Selling to the house cannot be undone, so it takes two presses: the first turns the button
 * into "confirm sale · ₲ X" for five seconds, the second sells. Survives a redraw in between,
 * because the pending sale is remembered here rather than on the button.
 */
let pendingSale = null;
function confirmSale(button, horse) {
  const now = Date.now();
  if (pendingSale && pendingSale.horseId === horse.id && now - pendingSale.at < 5000) {
    pendingSale = null;
    act({ type: "sell", horseId: horse.id });
    return;
  }
  pendingSale = { horseId: horse.id, at: now };
  const offer = horse.houseOffer ?? Math.round((horse.suggestedPrice ?? 0) * 0.6);
  if (button) {
    button.dataset.armed = "1";
    button.textContent = `confirm sale · ₲ ${nf(offer)}`;
    button.classList.add("armed");
  }
  toast(`Press again to sell ${horse.name} to the house for ₲ ${nf(offer)}.`);
  setTimeout(() => {
    if (pendingSale && pendingSale.horseId === horse.id && Date.now() - pendingSale.at >= 5000) pendingSale = null;
    if (button && button.isConnected && button.dataset.armed === "1") {
      button.dataset.armed = "";
      button.textContent = "sell";
      button.classList.remove("armed");
    }
  }, 5000);
}

function act(action) {
  send({ type: "action", action });
}

/** The first screen should say what this is and how the stable stands, in one look. */
function renderHero() {
  const hero = el("hero");
  if (!hero || !view || !view.stable) return;
  hero.hidden = false;
  if (el("hero-season")) el("hero-season").textContent = nf(view.season);
  if (el("hero-line")) el("hero-line").textContent = view.advice ?? "";
  const stats = el("hero-stats");
  if (!stats) return;
  const rows = [
    ["guineas", `₲ ${nf(view.stable.guineas)}`],
    ["in training", nf(view.horses.length)],
    ["season", nf(view.season)],
    ["meeting", `${nf(view.round)} of ${nf(view.meetingsPerSeason ?? 4)}`],
    ["going", view.conditionLabel ?? view.condition],
    ["field average", nf(view.field.mean, 2)],
  ];
  stats.innerHTML = rows
    .map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`)
    .join("");
}


/** The first win, the first foal: said out loud once, with the sound that goes with it. */
const FIRST_LABELS = {
  win: "first win",
  place: "first placing",
  foal: "first foal",
  stakes: "first stakes horse",
  sold: "first sale",
};
const celebratedFirsts = new Set();

function celebrateFirsts(v) {
  if (!v || !v.firsts) return;
  for (const [key, label] of Object.entries(FIRST_LABELS)) {
    const entry = v.firsts[key];
    if (!entry) continue;
    const name = entry.horse ?? entry.name ?? "";
    const id = `${key}:${entry.season}:${name}`;
    if (celebratedFirsts.has(id)) continue;
    celebratedFirsts.add(id);
    chime(3, true);
    toast(`${label} — ${name}`, false);
  }
}

/**
 * Online the room moves on its own clock, and the server never calls: the page has to ask. Until
 * now it asked only when the player did something, so a meeting that closed (or a race that was
 * run) showed only after a reload. The page now asks by itself: just after the meeting's clock
 * runs out, every few seconds while a result is due, and once a minute otherwise (the clock of
 * this device may be wrong, and other rooms move the market). Quietly: a failed ask says nothing
 * and is tried again, and an answer that brings nothing new redraws nothing.
 */
let roomVersion = null;
let roomTimer = 0;
const roomMark = (msg) => `${msg.version}|${msg.room?.closesAt}|${msg.room?.live ? 1 : 0}`;
function watchRoom(delay) {
  clearTimeout(roomTimer);
  if (!CLOUD() || !view?.room || document.hidden) return;
  const left = Number(view.room.closesAt) - Date.now();
  const due = view.room.live || view.post || left <= 0;
  const wait = delay ?? (due ? 3000 : Math.min(left + 2500, 60_000));
  roomTimer = setTimeout(async () => {
    // a race or a birth on stage refreshes for itself when it ends
    if (document.body.classList.contains("stage-open")) return watchRoom(3000);
    try {
      const out = await cloudApi("/api/me", { token: tokenStore.get() });
      if (out?.state && roomMark(out.state) !== roomVersion) return onState(out.state);
    } catch { /* the link is down or the server is busy: ask again */ }
    watchRoom();
  }, Math.max(1000, wait));
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) watchRoom(300); });
window.__studbookRoomWatch = { timer: () => roomTimer, mark: () => roomVersion };

/**
 * What a state would draw, in two parts: everything but the field's odds, and the field. The odds
 * of a causal race arrive in instalments, one a second, and the page used to build every screen
 * again for each of them: while a player waited for a race the whole game blinked. A state that
 * changes nothing draws nothing, and one that only sharpens the odds draws only the field.
 */
let drawnRest = "";
let drawnField = "";
function stateParts(msg) {
  if (!msg?.view) return null;
  const { paddock, oddsPending, ...rest } = msg.view;
  try {
    return { rest: `${roomMark(msg)}|${msg.world ? 1 : 0}|${JSON.stringify(msg.account ?? null)}|${JSON.stringify(msg.seats ?? null)}|${JSON.stringify(rest)}`, field: JSON.stringify([paddock ?? null, oddsPending ?? null]) };
  } catch { return null; }
}
function onState(msg) {
  const parts = stateParts(msg);
  if (parts && view && drawnRest && parts.rest === drawnRest) {
    roomVersion = roomMark(msg);
    const sameField = parts.field === drawnField;
    drawnField = parts.field;
    view = { ...view, paddock: msg.view.paddock, oddsPending: msg.view.oddsPending };
    if (!sameField) renderPaddock(view);
    refineOdds(view);
    watchRoom();
    return;
  }
  drawnRest = parts?.rest ?? "";
  drawnField = parts?.field ?? "";
  roomVersion = roomMark(msg);
  setLooks(msg.view?.looks); // inherited coats and markings, before anything is drawn
  view = msg.view ? { ...msg.view, room: msg.room ?? msg.view.room ?? null, cloud: Boolean(msg.cloud ?? msg.view.cloud), world: Boolean(msg.world), account: msg.account ?? msg.view.account ?? null } : null;
  appReady();
  el("advance").hidden = Boolean(view?.cloud);
  seats = msg.seats ?? [];
  me = msg.you;
  // a ?reset=1 link: join is processed by now, so start the run on the chosen bank
  if (pendingStart && view && view.stable && !view.cloud && !view.room) {
    pendingStart = false;
    act({ type: "startOver", bank: bankFor(view) });
    const url = new URL(location.href);
    url.searchParams.delete("reset");
    history.replaceState(null, "", url);
    toast("starting over from season one");
  }
  const seated = seats.includes(me);
  if (!seated) setStatus("this tab is a spectator — the seat is held elsewhere");
  if (seated && view && !view.stable && !askedSeat) {
    askedSeat = true;
    send({ type: "action", action: { type: "takeSeat" } });
  }
  draw();
  renderHero();
  celebrateFirsts(view);
  watchRoom();
}

const TRAIT_PT = { speed: "Velocidade", stamina: "Resistência", accel: "Arranque", recovery: "Recuperação", temperament: "Temperamento", soundness: "Solidez" };
const TRAIT_SHORT = { speed: "Vel", stamina: "Res", accel: "Arr", recovery: "Rec", temperament: "Tem", soundness: "Sol" };
/** A horse in a word, from its own figures: where its speed and kick stand against its stamina and recovery. */
function horseType(traits) {
  if (!traits) return null;
  const quick = (traits.speed + traits.accel) / 2;
  const long = (traits.stamina + traits.recovery) / 2;
  if (quick - long >= 0.8) return "velocista";
  if (long - quick >= 0.8) return "fundista";
  return "equilibrado";
}
const TYPE_NOTE = { velocista: "rende mais em provas curtas e na arrancada", fundista: "rende mais em provas longas e guarda fôlego", equilibrado: "sem ponto forte nem fraco de distância" };
/** The six figures on one line, for places with no room for bars. */
const traitLine = (traits) => (traits ? Object.keys(TRAIT_SHORT).map((key) => `${TRAIT_SHORT[key]} ${nf(traits[key], 1)}`).join(" · ") : "");
/** The six bars, each with its name and its number: a bar alone told nobody which trait it was. */
function traitBars(traits) {
  const wrap = document.createElement("div");
  wrap.className = "traits labelled";
  wrap.dataset.noI18n = "";
  for (const key of ["speed", "stamina", "accel", "recovery", "temperament", "soundness"]) {
    const item = document.createElement("div");
    item.className = "trait-item";
    const name = document.createElement("span");
    name.className = "trait-name";
    name.textContent = TRAIT_PT[key];
    const num = document.createElement("b");
    num.className = "trait-num";
    num.textContent = traits ? nf(traits[key], 1) : "?";
    const cell = document.createElement("div");
    cell.className = "trait";
    cell.title = `${TRAIT_PT[key]}: ${traits ? traits[key] : "?"} de 12`;
    cell.setAttribute("role", "meter");
    cell.setAttribute("aria-label", key);
    cell.setAttribute("aria-valuemin", "0");
    cell.setAttribute("aria-valuemax", "12");
    cell.setAttribute("aria-valuenow", String(traits ? traits[key] : 0));
    const fill = document.createElement("i");
    fill.style.width = `${Math.min(100, ((traits ? traits[key] : 0) / 12) * 100)}%`;
    cell.append(fill);
    item.append(name, num, cell);
    wrap.append(item);
  }
  return wrap;
}
/** A horse's card for the moments before a race: its name, what kind of horse it is, and its six figures. */
function horseBrief(horse) {
  const box = document.createElement("div");
  box.className = "horse-brief";
  box.dataset.noI18n = "";
  const type = horseType(horse.traits);
  const head = document.createElement("p");
  head.className = "horse-brief-head";
  head.innerHTML = `<b>${esc(horse.name)}</b>${type ? ` <span class="world-tag type-${type}">${type}</span> <span class="hint">${esc(TYPE_NOTE[type])}</span>` : ""}`;
  box.append(head);
  if (horse.traits) box.append(traitBars(horse.traits));
  else { const none = document.createElement("p"); none.className = "hint"; none.textContent = "Atributos não revelados."; box.append(none); }
  return box;
}

let replayTimer = null;
let playedSeason = null;

/**
 * Replays the beats the rules computed. Each checkpoint's spread is normalised to
 * the rail so the pack stays readable, but the order inside a checkpoint, and who
 * wins the last one, are exactly what the engine decided.
 */
function playReplay(replay, force) {
  const track = el("track");
  if (!track || !replay || !replay.length) return;
  const season = view && view.meeting ? view.meeting.season : null;
  if (!force && playedSeason === season) return;
  playedSeason = season;
  if (replayTimer) clearInterval(replayTimer);
  let step = 0;
  const paint = () => {
    const beat = replay[step];
    if (!beat) return;
    const values = beat.order.map((row) => row.progress);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const spread = Math.max(0.001, hi - lo);
    for (const row of beat.order) {
      const marker = track.querySelector(`[data-horse="${row.horseId}"] .runner`);
      if (marker) marker.style.left = `${6 + 78 * ((row.progress - lo) / spread)}%`;
    }
    const note = el("track-note");
    if (note) {
      note.textContent =
        step === replay.length - 1
          ? `finish — ${beat.order[0].name} wins`
          : `checkpoint ${step + 1} of ${replay.length} — ${beat.order[0].name} leads`;
    }
    step += 1;
    if (step >= replay.length) {
      clearInterval(replayTimer);
      replayTimer = null;
    }
  };
  if (REDUCED_MOTION) {
    // show the finish, not the journey
    while (step < replay.length) paint();
    return;
  }
  paint();
  replayTimer = setInterval(paint, 700);
}

/** A short synthesised flourish, bigger for a better foal. No assets, no samples. */
function chime(tierIndex, ok) {
  if (!soundOn) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    const now = audio.currentTime;
    const gain = audio.createGain();
    gain.connect(audio.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(ok ? 0.15 + tierIndex * 0.02 : 0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (ok ? 1.2 : 0.5));
    const notes = ok ? [0, 4, 7, 12, 19].slice(0, 2 + Math.max(0, tierIndex)) : [0, -3];
    const base = ok ? 349.23 * (1 + tierIndex * 0.05) : 174.61;
    notes.forEach((semi, index) => {
      const osc = audio.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = base * 2 ** (semi / 12);
      osc.connect(gain);
      const at = now + index * 0.1;
      osc.start(at);
      osc.stop(at + 0.5);
    });
  } catch {
    /* sound is a nicety: if it cannot play, the moment still happens */
  }
}

/** A soft settling motif for a covering that caught: the wait, not the win. */
function settle() {
  if (!soundOn) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    const now = audio.currentTime;
    const gain = audio.createGain();
    gain.connect(audio.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    [0, 7].forEach((semi, index) => {
      const osc = audio.createOscillator();
      osc.type = "sine";
      osc.frequency.value = 261.63 * 2 ** (semi / 12);
      osc.connect(gain);
      const at = now + index * 0.16;
      osc.start(at);
      osc.stop(at + 0.7);
    });
  } catch {
    /* sound is a nicety */
  }
}

/** A short tag for a flagged pregnancy, shown while the player waits. */
function fateTag(fate, note) {
  const row = document.createElement("div");
  const bad = fate === "scare" || fate === "slipped";
  row.className = "pairing" + (bad ? " risk" : "");
  row.textContent = note ?? fate;
  return row;
}

function kvRow(label, value) {
  const row = document.createElement("div");
  const left = document.createElement("span");
  left.className = "k";
  left.textContent = label;
  const right = document.createElement("span");
  right.textContent = value;
  row.append(left, right);
  return row;
}

/** Trait bars that start empty, so they can be filled one at a time. */
function revealTraits(traits) {
  const wrap = document.createElement("div");
  wrap.className = "traits traits-grid";
  const bars = [];
  for (const key of ["speed", "stamina", "accel", "recovery", "temperament", "soundness"]) {
    const cell = document.createElement("div");
    cell.className = "trait";
    cell.title = `${key}: ${traits ? traits[key] : "?"}`;
    cell.setAttribute("role", "meter");
    cell.setAttribute("aria-label", `${key} of 12`);
    cell.setAttribute("aria-valuemin", "0");
    cell.setAttribute("aria-valuemax", "12");
    cell.setAttribute("aria-valuenow", String(traits ? traits[key] : 0));
    const fill = document.createElement("i");
    fill.style.width = "0%";
    cell.append(fill);
    wrap.append(cell);
    bars.push({ fill, width: Math.min(100, ((traits ? traits[key] : 0) / 12) * 100) });
  }
  return { wrap, bars };
}

let focusBeforeReveal = null;

/** Closing always returns focus to whatever the player was on before the dialog. */
function closeReveal() {
  const box = el("reveal");
  if (box) box.hidden = true;
  // Several foals can be born in the same turn: closing one opens the next, so a run of
  // births is a run of moments rather than one card and a silent yard.
  if (revealIndex + 1 < revealQueue.length) {
    revealIndex += 1;
    if (view) openReveal(revealQueue[revealIndex], view, { index: revealIndex, total: revealQueue.length });
    return;
  }
  revealQueue = [];
  if (focusBeforeReveal && typeof focusBeforeReveal.focus === "function") focusBeforeReveal.focus();
  focusBeforeReveal = null;
  // a moment that waited for this one to close has its turn now
  if (view) maybeReveal(view);
}

/**
 * One way in as well as one way out. The first pass only wired the focus into the
 * born/miss card, and a covering that catches takes the "in foal" card instead, which
 * returns early - so the dialog that opens most often was the one that never took focus.
 */
function mountDialog(card) {
  const box = el("reveal");
  if (!box) return;
  card.setAttribute("tabindex", "-1");
  box.append(card);
  try {
    card.focus();
  } catch {
    /* focus is a courtesy; the dialog still works without it */
  }
}

function openReveal(foal, v, progress) {
  const box = el("reveal");
  if (!box) return;
  for (const timer of revealTimers) clearTimeout(timer);
  revealTimers = [];
  box.innerHTML = "";
  box.hidden = false;
  focusBeforeReveal = document.activeElement;

  const event = foal.event ?? (foal.ok ? "born" : "miss");
  const tierIndex = event === "born" ? Math.max(0, TIERS.indexOf(foal.tier)) : -1;
  const card = document.createElement("div");
  card.className = "card";
  // a way out at the top: on a phone the card is long, and its own button sits at the bottom
  const shut = document.createElement("button");
  shut.type = "button";
  shut.className = "reveal-close";
  shut.setAttribute("aria-label", "close");
  shut.textContent = "×";
  shut.addEventListener("click", () => closeReveal());
  card.append(shut);

  // A birth is the one moment the game can afford to be theatrical about.
  if (event === "born") {
    const scene = document.createElement("div");
    scene.className = "scene";
    const portrait = document.createElement("img");
    portrait.alt = "";
    portrait.decoding = "async";
    // the foal itself, in its own coat and markings, as the birth scene just showed it
    const born = (v?.horses ?? []).find((horse) => horse.id === foal.id);
    if (born) paintCoat(portrait, portraitOf(born.lineage, born.age ?? 0), appearanceFor(born));
    else portrait.src = "assets/art/plate-foal.webp";
    const tag = document.createElement("span");
    tag.className = "scene-tag";
    tag.textContent = "first look";
    scene.append(tag, portrait);
    card.append(scene);
    const parents = document.createElement("p");
    parents.className = "scene-line hint";
    parents.textContent = `out of ${foal.damName ?? "her"} by ${foal.sireName ?? "him"}`;
    card.append(parents);
  }

  // The rare loss: gentler than the fanfare, and honest about what it cost.
  if (event === "slipped") {
    const lostStamp = document.createElement("span");
    lostStamp.className = "stamp miss";
    lostStamp.textContent = "lost";
    card.append(lostStamp);
    const lostHead = document.createElement("h3");
    lostHead.textContent = "She slipped the foal";
    card.append(lostHead);
    const lostSub = document.createElement("p");
    lostSub.className = "hint";
    lostSub.textContent = `${foal.damName} lost the foal by ${foal.sireName}. The covering and the care are gone; there is no foal to name.`;
    card.append(lostSub);
    const lostRow = document.createElement("div");
    lostRow.className = "row";
    lostRow.style.marginTop = "0.7rem";
    const lostClose = document.createElement("button");
    lostClose.className = "tiny";
    lostClose.textContent = "try again";
    lostClose.addEventListener("click", () => {
      closeReveal();
    });
    lostRow.append(lostClose);
    card.append(lostRow);
    mountDialog(card);
    chime(0, false);
    return;
  }

  // The conception: the payoff is deferred, so this card is deliberately quiet.
  if (event === "expecting") {
    const waitStamp = document.createElement("span");
    waitStamp.className = "stamp";
    waitStamp.textContent = "in foal";
    card.append(waitStamp);
    const waitHead = document.createElement("h3");
    waitHead.textContent = "She is in foal";
    card.append(waitHead);
    const waitSub = document.createElement("p");
    waitSub.className = "hint";
    waitSub.textContent = `${foal.damName} caught to ${foal.sireName}, with ${CARE_WORDS[foal.care] ?? "plain care"} — the chance was ${Math.round((foal.chance ?? 0) * 100)}%.`;
    card.append(waitSub);
    const waitLines = document.createElement("div");
    waitLines.className = "lines";
    waitLines.append(
      kvRow("due", "next season"),
      kvRow("what now", "run the season to bring the foal into the yard"),
    );
    card.append(waitLines);
    if (foal.fate) card.append(fateTag(foal.fate, foal.fateNote));
    const waitClose = document.createElement("div");
    waitClose.className = "row";
    waitClose.style.marginTop = "0.7rem";
    const waitButton = document.createElement("button");
    waitButton.className = "brass";
    waitButton.textContent = "wait for the season";
    waitButton.addEventListener("click", () => {
      closeReveal();
    });
    waitClose.append(waitButton);
    card.append(waitClose);
    mountDialog(card);
    settle();
    return;
  }

  if (tierIndex >= 2) {
    const burst = document.createElement("div");
    burst.className = "burst";
    for (let i = 0; i < 20; i += 1) {
      const bit = document.createElement("i");
      bit.style.left = `${8 + Math.random() * 84}%`;
      bit.style.top = `${18 + Math.random() * 45}%`;
      bit.style.setProperty("--dx", `${(Math.random() - 0.5) * 240}px`);
      bit.style.setProperty("--dy", `${90 + Math.random() * 170}px`);
      bit.style.animationDelay = `${i * 35}ms`;
      burst.append(bit);
    }
    card.append(burst);
  }

  const stamp = document.createElement("span");
  stamp.className = "stamp" + (event === "born" ? (tierIndex >= 2 ? " high" : "") : " miss");
  stamp.textContent = event === "born" ? foal.tier : "no foal";
  card.append(stamp);
  if (progress && progress.total > 1) {
    const many = document.createElement("span");
    many.className = "hint";
    many.style.marginLeft = "0.5rem";
    many.textContent = `${progress.index + 1} of ${progress.total} this turn`;
    card.append(many);
  }

  const heading = document.createElement("h3");
  heading.textContent = event === "born" ? (foal.sex === "M" ? "A colt is born" : "A filly is born") : "The covering missed";
  card.append(heading);

  const sub = document.createElement("p");
  sub.className = "hint";
  sub.textContent = event === "born"
    ? `${foal.damName} out of ${foal.sireName}, with ${CARE_WORDS[foal.care] ?? "plain care"}.`
    : `${foal.damName} was covered by ${foal.sireName} and did not catch — the chance was ${Math.round((foal.chance ?? 0) * 100)}%. The straw and the care are spent either way.`;
  card.append(sub);

  if (event === "born") {
    const line = document.createElement("div");
    line.className = "foal";
    const mine = v.horses.find((horse) => horse.id === foal.id);
    line.append(horseArt(mine ? mine.lineage : null));
    const big = document.createElement("div");
    big.className = "big";
    big.textContent = "0.00";
    line.append(big);
    card.append(line);

    const traits = revealTraits(foal.traits);
    card.append(traits.wrap);
    traits.bars.forEach((bar, index) => {
      revealTimers.push(
        setTimeout(() => {
          bar.fill.style.width = `${bar.width}%`;
        }, 260 + index * 120),
      );
    });

    const lines = document.createElement("div");
    lines.className = "lines";
    lines.append(
      kvRow("against her dam", `${nf(foal.damValue, 2)} → ${nf(foal.value, 2)} (${foal.improvement >= 0 ? "+" : ""}${nf(foal.improvement, 2)})`),
      kvRow("the field", `${nf(foal.place)} of ${nf(foal.field)} living horses`),
      kvRow("inbreeding", `${nf(foal.f, 3)} · ${foal.fLabel}`),
      kvRow("care", CARE_WORDS[foal.care] ?? "plain care"),
    );
    if (foal.personalBest) lines.append(kvRow("your yard", "best foal you have bred"));
    card.append(lines);
    if (foal.fate && foal.fate !== "twins") {
      card.append(fateTag(foal.fate, foal.fateNote));
    }
    if (foal.fate === "twins") {
      const sibling = (v.lastFoals ?? []).find(
        (row) => row.id !== foal.id && row.damId === foal.damId && row.event === "born",
      );
      const twin = document.createElement("div");
      twin.className = "pairing";
      twin.textContent = sibling
        ? `twins — ${sibling.name} came too, both a little smaller for it`
        : "twins — two foals, both a little smaller for it";
      card.append(twin);
    }

    if (foal.nextTier) {
      const meter = document.createElement("div");
      meter.className = "meter";
      const fill = document.createElement("i");
      meter.append(fill);
      card.append(meter);
      const near = document.createElement("p");
      near.className = "hint";
      near.textContent = `${nf(foal.nearMiss, 2)} short of ${foal.nextTier}`;
      card.append(near);
      revealTimers.push(
        setTimeout(() => {
          fill.style.width = `${Math.max(6, Math.min(100, (foal.value / (foal.value + foal.nearMiss)) * 100))}%`;
        }, 520),
      );
    } else {
      const top = document.createElement("p");
      top.className = "hint";
      top.textContent = "Nothing in the catalogue is above this foal.";
      card.append(top);
    }

    const start = performance.now();
    const count = (now) => {
      const t = Math.min(1, (now - start) / 900);
      big.textContent = nf(foal.value * t, 2);
      if (t < 1) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);

    const nameRow = document.createElement("div");
    nameRow.className = "row";
    nameRow.style.marginTop = "0.7rem";
    const input = document.createElement("input");
    input.value = foal.name;
    input.maxLength = 24;
    input.setAttribute("aria-label", "Name the foal");
    nameRow.append(input);
    const keep = document.createElement("button");
    keep.className = "brass";
    keep.textContent = "keep the name";
    keep.addEventListener("click", () => {
      act({ type: "nameHorse", horseId: foal.id, name: input.value });
      toast("named");
    });
    nameRow.append(keep);
    // a newborn is the thing most worth showing someone: the card, one press from the moment
    const newborn = (v?.horses ?? []).find((horse) => horse.id === foal.id);
    if (newborn) {
      const share = document.createElement("button");
      share.type = "button";
      share.setAttribute("data-share-card", foal.id);
      share.textContent = "official card";
      share.addEventListener("click", () => {
        const current = (view?.horses ?? []).find((horse) => horse.id === foal.id) ?? newborn;
        shareHorse(current, { button: share });
      });
      nameRow.append(share);
    }
    card.append(nameRow);
  }

  const closeRow = document.createElement("div");
  closeRow.className = "row";
  closeRow.style.marginTop = "0.6rem";
  const close = document.createElement("button");
  close.className = "tiny";
  close.textContent = event === "born" ? "back to the yard" : "try again";
  close.addEventListener("click", () => {
    closeReveal();
  });
  closeRow.append(close);
  card.append(closeRow);

  mountDialog(card);
  const fateTier = foal.fate === "strong" ? 4 : foal.fate === "twins" ? 3 : 0;
  const fanfare = () => chime(Math.max(tierIndex, fateTier), event === "born");
  // a birth is staged once per foal; the card underneath keeps every number
  if (event === "born" && foal.id && !stagedBirths.has(foal.id)) {
    stagedBirths.add(foal.id);
    stageBirth(foal, v, fanfare).catch(fanfare);
    return;
  }
  fanfare();
}

const stagedBirths = new Set();

/** The cinematic birth (assets/birth-scene.js): parents in their coats, then the foal in its own. */
async function stageBirth(foal, v, fanfare) {
  const { playBirth } = await import("./birth-scene.js?v=0.92.0");
  const find = (id) => (v.horses ?? []).find((horse) => horse.id === id) ?? null;
  const who = (horse, fallbackName, fallbackSrc, age) => ({
    name: horse?.name ?? fallbackName ?? "",
    src: horse ? portraitOf(horse.lineage, age ?? horse.age) : fallbackSrc,
    appearance: horse ? appearanceFor(horse) : null,
  });
  const foalHorse = find(foal.id);
  const look = foalHorse ? appearanceFor(foalHorse) : null;
  playBirth({
    dam: who(find(foal.damId), foal.damName, "assets/art/plate-l1.webp"),
    sire: who(find(foal.sireId), foal.sireName, "assets/art/plate-stallion.webp"),
    foal: { name: foal.name, src: portraitOf(foalHorse?.lineage, 0), appearance: look },
    eyebrow: `Temporada ${nf(foal.bornSeason ?? v.season)} · nasce ${foal.sex === "M" ? "um potro" : "uma potra"}`,
    tier: window.__studbookI18n?.translate?.(foal.tier) ?? foal.tier,
    coat: look?.labelPt ?? "",
    reducedMotion: REDUCED_MOTION,
    onSound: (moment) => { if (moment === "join") settle(); if (moment === "reveal") fanfare(); },
    // naming at the height of the scene: the same action the result card's field sends
    onName: foalHorse ? (chosen) => act({ type: "nameHorse", horseId: foal.id, name: chosen }) : null,
    onDone: () => el("reveal")?.querySelector(".card")?.focus(),
  });
}

/** Show the moment once per foal, not on every redraw. */
function maybeReveal(v) {
  const foal = v.lastFoal;
  if (!foal) return;
  const event = foal.event ?? (foal.ok ? "born" : "miss");
  const all = (v.lastFoals && v.lastFoals.length ? v.lastFoals : [foal]).filter(Boolean);
  // the stamp as it was written until 0.80, so what was already seen is not shown again
  const legacy = `${event}:${all.map((row) => row.id ?? row.damId).join("|")}`;
  // The births of one turn come together. A covering that took or missed stands alone: the state
  // still holds the batch of the last births, and it used to ride along with every covering,
  // which showed the same foals being born again each time a mare was covered.
  const mine = (row) => row.stableId == null || !v.stable || row.stableId === v.stable.id;
  const together = event === "born" && all.some((row) => row.id === foal.id);
  const batch = (together ? all : [foal]).filter(mine);
  if (!batch.length) return;
  const stamp = `${event}:${batch.map((row) => row.id ?? row.damId).join("|")}${event === "miss" && foal.season != null ? `@${foal.season}` : ""}`;
  if (seenFoals.includes(stamp)) return;
  if (seenFoals.includes(legacy)) return void foalSeen(stamp);
  // one scene at a time: a race, the "while you were away" card or another birth has the floor,
  // and this one waits for the next draw instead of opening on top of it
  if (typeof document !== "undefined" && document.querySelector?.(".race-stage, .recap-stage")) return;
  if (revealQueue.length && el("reveal") && !el("reveal").hidden) return;
  foalSeen(stamp);
  // a birth of an earlier season is old news on a device that never saw it: the yard already shows the horse
  if (event === "born" && batch.every((row) => row.bornSeason != null && row.bornSeason < v.season)) return;
  revealQueue = batch;
  revealIndex = 0;
  openReveal(revealQueue[0], v, { index: 0, total: batch.length });
}

/** The covering in hand and what goes into it, so the decision happens here. */
function renderCovering(v) {
  const covering = el("covering");
  const care = el("care");
  if (!covering || !care) return;
  covering.innerHTML = "";
  care.innerHTML = "";
  renderSireBoard(v, covering);

  const chosen = (v.careChoices ?? []).find((entry) => entry.care === careChoice) ?? (v.careChoices ?? [])[0];
  for (const choice of v.careChoices ?? []) {
    const button = document.createElement("button");
    button.className = "pick";
    button.setAttribute("aria-pressed", String(choice.care === careChoice));
    const title = document.createElement("b");
    title.textContent = `${CARE_WORDS[choice.care] ?? choice.care}${choice.cost ? ` · ${nf(choice.cost)} ₲` : " · free"}`;
    const detail = document.createElement("span");
    detail.textContent = choice.catch
      ? `+${Math.round(choice.catch * 100)}% catch · +${Math.round(choice.value * 100)}% value`
      : "nothing extra";
    button.append(title, detail);
    button.disabled = v.stable.guineas < choice.cost;
    button.addEventListener("click", () => {
      careChoice = choice.care;
      writeStore(CARE_KEY, choice.care);
      draw();
    });
    care.append(button);
  }
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent =
    chosen && v.stable.guineas >= chosen.cost
      ? `Breeding spends the covering and ${chosen.cost ? `charges ${nf(chosen.cost)} ₲ for care` : "costs nothing extra"}.`
      : `You cannot afford ${CARE_WORDS[careChoice] ?? careChoice} right now — pick something cheaper.`;
  care.append(note);
}

/** Her in foal, and how long the wait is: the season button ends it. */
function renderFoaling(v) {
  const due = el("due");
  if (due) {
    due.textContent = v.dueNextSeason
      ? `${nf(v.dueNextSeason)} foal${v.dueNextSeason === 1 ? "" : "s"} due when the season turns.`
      : "";
  }
  const list = el("foaling");
  if (!list) return;
  list.innerHTML = "";
  const rows = v.foaling ?? [];
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "hint empty-state";
    empty.textContent = "No mares in foal. Pick a covering and breed a mare above.";
    list.append(empty);
    return;
  }
  for (const row of rows) {
    const card = document.createElement("div");
    card.className = "lot mine";
    const head = document.createElement("div");
    head.className = "name";
    head.textContent = row.mareName;
    card.append(head);
    const meta = document.createElement("div");
    meta.className = "kv";
    meta.innerHTML = `<span>in foal to ${esc(row.sireName)}</span><b>due season ${nf(row.dueSeason)}</b>`;
    card.append(meta);
    const when = document.createElement("div");
    when.className = "kv";
    when.innerHTML = `<span>care</span><b>${CARE_WORDS[row.care] ?? row.care}</b>`;
    card.append(when);
    if (row.fate) card.append(fateTag(row.fate, row.fateNote));
    list.append(card);
  }
}

/** The foal book: what this yard has bred, and what each one landed as. */
function renderFoals(v) {
  const list = el("foals");
  if (!list) return;
  list.innerHTML = "";
  const foals = (v.stable && v.stable.foals) || [];
  const count = el("foal-count");
  if (count) count.textContent = nf(foals.length);
  if (!foals.length) {
    const empty = document.createElement("p");
    empty.className = "hint empty-state";
    empty.textContent = "No foals bred yet. Cover a mare on the Breeding screen and the book starts here.";
    list.append(empty);
    return;
  }
  for (const foal of foals) {
    const card = document.createElement("div");
    card.className = "lot" + (foal.inYard ? " mine" : "");
    const head = document.createElement("div");
    head.className = "name";
    head.textContent = foal.name;
    card.append(head);
    const meta = document.createElement("div");
    meta.className = "kv";
    meta.innerHTML = `<span>${esc(foal.sireName)} out of ${esc(foal.damName)} · S${nf(foal.bornSeason)}</span><b>${nf(foal.value, 2)}</b>`;
    card.append(meta);
    const where = document.createElement("div");
    where.className = "kv";
    where.innerHTML = `<span>${foal.inYard ? "in the yard" : foal.retired ? "retired" : "sold on"}</span><b>${foal.tier ?? "—"}</b>`;
    card.append(where);
    list.append(card);
  }
}

/**
 * One tiny line icon per trait, drawn in code like the rest of the art: no assets, no
 * credits. They exist so a reader identifies a trait before reading its name.
 */
const TRAIT_ICONS = {
  speed: "M13 2 L5 13 h5 l-1 9 8-11 h-5 z",
  accel: "M6 13l6-6 6 6M6 19l6-6 6 6",
  stamina: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z",
  recovery: "M12 20s-7-4.5-7-9a4 4 0 017-2.5A4 4 0 0119 11c0 4.5-7 9-7 9z",
  temperament: "M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h.01M15 10h.01M9 15h6",
  soundness: "M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z",
};

function traitIcon(trait) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ticon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", TRAIT_ICONS[trait] ?? "M12 5v14");
  path.setAttribute("fill", trait === "speed" ? "currentColor" : "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

/** The race cards: every going, with the live weights the engine scores with. */
function renderGoings(v) {
  const list = el("goings");
  if (!list) return;
  list.innerHTML = "";
  for (const going of v.goings ?? []) {
    const card = document.createElement("div");
    card.className = "going" + (going.next ? " next" : "");
    const head = document.createElement("h3");
    head.textContent = going.next ? `${going.label} · next up` : going.label;
    card.append(head);
    if (going.next) {
      // the next card is the one the live race runs on: watch it from here
      const watch = document.createElement("button");
      watch.type = "button";
      watch.className = "tiny going-watch";
      watch.dataset.liveRace = "";
      watch.textContent = "Assistir à corrida ao vivo";
      card.append(watch);
    }
    // the immediate read: two chips that matter, one that does not, before any bar
    const chips = document.createElement("div");
    chips.className = "chips";
    const wants = document.createElement("span");
    wants.className = "chiplabel";
    wants.textContent = "wants";
    chips.append(wants);
    for (const trait of going.wins ?? []) {
      const chip = document.createElement("span");
      chip.className = "chip top";
      chip.append(traitIcon(trait), document.createTextNode(trait));
      chips.append(chip);
    }
    const least = document.createElement("span");
    least.className = "chip least";
    least.append(traitIcon(going.punishes), document.createTextNode(going.punishes));
    chips.append(least);
    card.append(chips);

    const weights = document.createElement("div");
    weights.className = "weights";
    for (const row of going.weights ?? []) {
      const line = document.createElement("div");
      line.className = `w ${row.tier ?? "mid"}`;
      const marker = document.createElement("span");
      marker.className = "dot";
      marker.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "tname";
      name.append(traitIcon(row.trait), document.createTextNode(row.trait));
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("i");
      // 2.2x so the biggest weight on the card (40) fills most of the rail and the
      // smallest (2) is still a visible mark rather than nothing
      fill.style.width = `${Math.max(2, row.weight * 2.2)}%`;
      bar.append(fill);
      const pct = document.createElement("span");
      pct.textContent = `${row.weight}%`;
      line.append(marker, name, bar, pct);
      weights.append(line);
    }
    card.append(weights);

    const prose = document.createElement("p");
    prose.className = "profile";
    prose.textContent = `Favours ${going.character}. It rewards ${(going.wins ?? []).join(" and ")}; it punishes a horse short of ${going.punishes}.`;
    card.append(prose);
    const tips = document.createElement("div");
    tips.className = "tips";
    const lines = [
      ["Prioritise", `${(going.wins ?? []).join(" and ")} — the two weights that decide this card`],
      ["Don't overpay for", `${going.punishes} — the cheapest part of the card`],
      ["Instruction", `${going.bestInstruction ?? "steady"}: ${going.instructionWhy ?? ""}`],
    ];
    for (const [label, text] of lines) {
      const row = document.createElement("p");
      row.className = "tip";
      const tag = document.createElement("b");
      tag.textContent = label;
      row.append(tag, document.createTextNode(` ${text}`));
      tips.append(row);
    }
    if (going.strategy) {
      const strategy = document.createElement("p");
      strategy.className = "tip";
      strategy.textContent = going.strategy;
      tips.append(strategy);
    }
    card.append(tips);
    list.append(card);
  }
}

let clockTicker = null;

/** Who is at this table, and how to bring someone else to it. */
function renderPlayers(v) {
  const list = el("players");
  if (!list) return;
  list.innerHTML = "";
  // The single-file build replaces the socket with a local room, and a game with no server
  // cannot have a second player. Say so rather than offering an invite that cannot work.
  const local = Boolean(socket && socket.constructor && socket.constructor.name === "LocalSocket");

  for (const row of v.players ?? []) {
    const line = document.createElement("div");
    line.className = "kv";
    const who = document.createElement("span");
    who.textContent = row.mine ? `${row.name} (you)` : row.name;
    const seat = document.createElement("b");
    seat.textContent = row.mine ? "your seat" : "another stable";
    line.append(who, seat);
    list.append(line);
  }

  const room = new URLSearchParams(location.search).get("room") || "main";
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = local
    ? "This build is one file with no server, so it is single-player by nature. The hosted build seats up to four stables in the same room."
    : v.cloud && v.room
      ? ""
      : `Room “${room}”. Anyone opening the link below joins this table.`;
  if (note.textContent) list.append(note);

  if (v.cloud && v.room) {
    // Online a table is a room with a code. The old block offered a link to a room called "main",
    // which is the offline build's and opens nothing here.
    const box = document.createElement("div");
    box.dataset.noI18n = "";
    box.id = "table-online";
    const where = `temporada ${nf(v.room.season ?? v.season)}, reunião ${nf(v.room.meeting ?? 1)}`;
    box.innerHTML =
      `<p class="hint">Sua sala é a <b id="table-code">${esc(v.room.code)}</b>, na ${esc(where)}. Para alguém sentar à sua mesa, passe esse código: a pessoa digita abaixo, na tela dela.</p>` +
      `<p class="hint">Um estábulo só muda de sala quando as duas estão na mesma temporada e reunião, sem inscrição, prenhez ou lote à venda em aberto. Cada sala anda no próprio relógio, então na prática isso pede combinar o momento com a outra pessoa.</p>` +
      `<div class="row"><input type="text" id="table-join-code" maxlength="6" placeholder="código da outra sala" aria-label="Código da outra sala" autocomplete="off"><button class="tiny" type="button" id="table-join">Entrar nessa sala</button><button class="tiny" type="button" id="table-copy">Copiar meu código</button></div>` +
      `<p class="hint" id="table-join-note" role="status" ${tableJoinNote ? "" : "hidden"}>${esc(tableJoinNote)}</p>`;
    list.append(box);
    box.querySelector("#table-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(v.room.code); toast("código copiado"); } catch { toast(`o código é ${v.room.code}`, true); }
    });
    box.querySelector("#table-join").addEventListener("click", async () => {
      const code = String(box.querySelector("#table-join-code").value ?? "").trim().toUpperCase();
      if (!code) return;
      try {
        await socket.joinRoom(code);
        tableJoinNote = "";
        toast("você mudou de sala");
      } catch (error) {
        // the answer stays on the page: a toast that leaves in a few seconds told nobody what to do
        tableJoinNote = translateMessage(error?.message ?? String(error));
        const out = box.querySelector("#table-join-note");
        out.textContent = tableJoinNote;
        out.hidden = false;
      }
    });
  } else if (!local) {
    const link = document.createElement("input");
    link.readOnly = true;
    link.value = `${location.origin}${location.pathname}?room=${encodeURIComponent(room)}`;
    link.setAttribute("aria-label", "Invite link");
    list.append(link);
    const row = document.createElement("div");
    row.className = "row";
    const copy = document.createElement("button");
    copy.className = "tiny brass";
    copy.textContent = "copy the link";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(link.value);
        toast("invite link copied");
      } catch {
        link.select();
        toast("the browser kept the clipboard — the link is selected to copy", true);
      }
    });
    const other = document.createElement("input");
    other.placeholder = "or another room";
    other.setAttribute("aria-label", "Room name");
    const go = document.createElement("button");
    go.className = "tiny";
    go.textContent = "switch room";
    go.addEventListener("click", () => {
      const next = String(other.value ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (next.length < 2) return toast("a room name is at least two characters", true);
      location.href = `${location.pathname}?room=${encodeURIComponent(next)}`;
    });
    row.append(copy, other, go);
    list.append(row);
  }

  const nameRow = document.createElement("div");
  nameRow.className = "row";
  const field = document.createElement("input");
  field.value = v.stable.name;
  field.maxLength = 24;
  field.setAttribute("aria-label", "Stable name");
  const save = document.createElement("button");
  save.className = "tiny good";
  save.textContent = "use this name";
  save.addEventListener("click", () => act({ type: "nameStable", name: field.value }));
  nameRow.append(field, save);
  list.append(nameRow);
}

let tableJoinNote = ""; // why the last try to join a room was refused, kept on the page
/**
 * The markets' filters (0.86): ninety lots with no way to look for one. Search by name, bloodline,
 * what the balance can pay, and an order. The choices live here, so a redraw keeps them.
 */
const marketFilters = { studs: { text: "", line: "any", afford: false, sort: "default" }, horses: { text: "", line: "any", sex: "any", afford: false, sort: "default" } };
const MARKET_SORT = { default: "como listado", cheap: "menor preço", dear: "maior preço", best: "maior valor" };
function marketPick(kind, lots, v) {
  const f = marketFilters[kind];
  const nameOf = (lot) => String(kind === "studs" ? lot.sireName : lot.horseName).toLowerCase();
  const lineOf = (lot) => (kind === "studs" ? lot.sireLineage : lot.horseLineage);
  const valueOf = (lot) => (kind === "studs" ? lot.sireValue : lot.horseValue) ?? 0;
  const text = f.text.trim().toLowerCase();
  let out = lots.filter((lot) =>
    (!text || nameOf(lot).includes(text) || String(lot.sellerName ?? "").toLowerCase().includes(text)) &&
    (f.line === "any" || lineOf(lot) === f.line) &&
    (kind !== "horses" || f.sex === "any" || lot.horseSex === f.sex) &&
    (!f.afford || lot.mine || lot.price <= (v.stable?.guineas ?? 0)));
  if (f.sort === "cheap") out = [...out].sort((a, b) => a.price - b.price);
  if (f.sort === "dear") out = [...out].sort((a, b) => b.price - a.price);
  if (f.sort === "best") out = [...out].sort((a, b) => valueOf(b) - valueOf(a));
  return out;
}
function marketFilterBar(kind, lots, shown) {
  const host = el(`filter-${kind}`);
  if (!host) return;
  const f = marketFilters[kind];
  const lines = [...new Set(lots.map((lot) => (kind === "studs" ? lot.sireLineage : lot.horseLineage)).filter(Boolean))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const mark = lines.join(",");
  if (host.dataset.lines !== mark || !host.firstChild) {
    // built once, and again only when the bloodlines on offer change: what is being typed stays
    host.dataset.lines = mark;
    host.innerHTML =
      `<input type="search" data-f="text" placeholder="buscar por nome${kind === "studs" ? " do garanhão" : ""} ou vendedor" aria-label="Buscar">` +
      `<select data-f="line" aria-label="Linhagem"><option value="any">linhagem: todas</option>${lines.map((line) => `<option value="${esc(line)}">linhagem: ${esc(line)}</option>`).join("")}</select>` +
      (kind === "horses" ? `<select data-f="sex" aria-label="Sexo"><option value="any">sexo: todos</option><option value="F">sexo: fêmea</option><option value="M">sexo: macho</option></select>` : "") +
      `<select data-f="sort" aria-label="Ordem">${Object.entries(MARKET_SORT).map(([value, label]) => `<option value="${value}">ordem: ${label}</option>`).join("")}</select>` +
      `<label class="market-afford"><input type="checkbox" data-f="afford"> cabem no meu saldo</label>` +
      `<button class="tiny" type="button" data-f="clear">limpar</button>` +
      `<span class="hint market-count" aria-live="polite"></span>`;
    for (const node of host.querySelectorAll("[data-f]")) {
      const key = node.dataset.f;
      if (key === "clear") { node.addEventListener("click", () => { Object.assign(f, { text: "", line: "any", afford: false, sort: "default" }, kind === "horses" ? { sex: "any" } : {}); host.dataset.lines = ""; draw(); }); continue; }
      if (node.type === "checkbox") node.checked = Boolean(f[key]); else node.value = f[key];
      node.addEventListener(node.type === "search" ? "input" : "change", () => { f[key] = node.type === "checkbox" ? node.checked : node.value; draw(); });
    }
    if (f.line !== "any" && !lines.includes(f.line)) f.line = "any";
  }
  const count = host.querySelector(".market-count");
  if (count) count.textContent = shown === lots.length ? `${nf(lots.length)} ${lots.length === 1 ? "lote" : "lotes"}` : `mostrando ${nf(shown)} de ${nf(lots.length)}`;
  host.hidden = lots.length === 0;
}

/**
 * The account, online (0.86): who is signed in, the password, the stable's name and the way out, in
 * one place. Drawn again only when what it shows changes, and never while a field of it is in use.
 */
function renderAccountOnline(v) {
  const host = el("account-online");
  if (!host) return;
  const on = Boolean(v.cloud && v.account);
  host.hidden = !on;
  if (!on) { host.innerHTML = ""; host.dataset.mark = ""; return; }
  const mark = `${v.account.email}|${v.account.verified}|${v.stable?.name}`;
  if (host.dataset.mark === mark || host.contains(document.activeElement)) return;
  host.dataset.mark = mark;
  host.innerHTML =
    `<div class="account-card"><h3>Sua conta</h3>` +
    `<p class="account-line"><span>E-mail</span><b id="account-email">${esc(v.account.email ?? "")}</b> <span class="world-tag">${v.account.verified ? "confirmado" : "não confirmado"}</span></p>` +
    `<p class="hint">A troca de e-mail ainda não existe: ela depende do envio de um código para o endereço novo, e o jogo ainda não envia e-mail de verdade.</p>` +
    `<form id="account-name" class="account-form" novalidate><label>Nome do estábulo <input name="name" type="text" maxlength="24" value="${esc(v.stable?.name ?? "")}" autocomplete="off"></label><button class="tiny" type="submit">Salvar nome</button></form>` +
    `<form id="account-password" class="account-form" novalidate><label>Senha atual <input name="current" type="password" autocomplete="current-password"></label>` +
    `<label>Senha nova <input name="next" type="password" autocomplete="new-password" minlength="8"></label><button class="tiny" type="submit">Trocar senha</button></form>` +
    `<p class="hint" id="account-note" role="status" hidden></p>` +
    `<p class="hint">Trocar a senha encerra as outras sessões desta conta; esta continua aberta.</p>` +
    `<button class="tiny" type="button" id="account-signout">Sair da conta</button></div>`;
  const note = host.querySelector("#account-note");
  const say = (text, bad) => { note.textContent = text; note.hidden = false; note.classList.toggle("bad", Boolean(bad)); };
  host.querySelector("#account-name").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = String(event.target.name.value ?? "").trim();
    if (name.length < 2) return say("O nome precisa de pelo menos dois caracteres.", true);
    act({ type: "nameStable", name });
    say("Nome enviado.");
  });
  host.querySelector("#account-password").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const current = form.current.value, next = form.next.value;
    if (!current) return say("Digite a senha atual.", true);
    if (next.length < 8) return say("A senha nova precisa de pelo menos 8 caracteres.", true);
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const out = await cloudApi("/api/password", { method: "POST", token: tokenStore.get(), body: { current, next } });
      form.reset();
      say(`Senha trocada.${out.sessionsEnded ? ` ${nf(out.sessionsEnded)} ${out.sessionsEnded === 1 ? "outra sessão foi encerrada" : "outras sessões foram encerradas"}.` : ""}`);
    } catch (error) {
      say(translateMessage(error?.message ?? String(error)), true);
    } finally { button.disabled = false; }
  });
  host.querySelector("#account-signout").addEventListener("click", () => document.querySelector(".bar .whoami button")?.click());
}

/** The room sets the deadline; the screen only reads it, once a second, while it is open. */
function tickClock() {
  const node = el("clock-count");
  if (!node) return;
  const clock = view && view.clock;
  if (!clock || !clock.open) {
    if (clockTicker) {
      clearInterval(clockTicker);
      clockTicker = null;
    }
    return;
  }
  const secondsLeft = Math.max(0, Math.round((clock.endsAt - Date.now()) / 1000));
  node.textContent =
    secondsLeft > 0
      ? `entries close in ${secondsLeft}s — the meeting then runs by itself`
      : "time is up: the meeting is running";
  if (!clockTicker) clockTicker = setInterval(tickClock, 1000);
}

/**
 * The opening, said in one place. A new stable holds one mare and no covering, and the
 * three moves that turn that into a game each live on a different screen. This strip names
 * them in order, ticks them off as they happen, and takes itself away once the first
 * meeting has run: after that the player has a game, not a to-do list.
 */
/**
 * The Yard's cards. A spreadsheet row says what a horse IS; a card has to say what he has
 * DONE, because that is the part a player owns emotionally. Every number here is already
 * published by the rules - starts, wins, placings, earnings, the best result he ever ran -
 * and the actions are declared as data attributes instead of being built again, so exactly
 * one place decides what each button does.
 */
/**
 * The Yard's filters. The state lives out here and the controls are built ONCE: rebuilding
 * an input on every redraw is what steals a caret mid-word, and a search box that fights
 * the person typing in it is worse than no search box.
 */
const yardFilters = { text: "", sex: "any", age: "any", wins: "any", value: "any", sort: "default" };

const YARD_FILTERS = [
  { key: "sex", label: "sex", options: [["any", "any"], ["f", "mares"], ["m", "colts"]] },
  {
    key: "age",
    label: "age",
    options: [["any", "any"], ["young", "0-1"], ["mid", "2-3"], ["prime", "4-6"], ["veteran", "7+"]],
  },
  {
    key: "wins",
    label: "wins",
    options: [["any", "any"], ["unraced", "unraced"], ["none", "raced, none"], ["one", "1+"], ["three", "3+"]],
  },
  {
    key: "value",
    label: "value",
    options: [["any", "any"], ["above", "above the field"], ["below", "below the field"], ["elite", "near elite"]],
  },
  {
    // Order rides the same machinery as the filters: one state object, one set of controls
    // built once, one redraw. A second mechanism for the same job would drift apart.
    key: "sort",
    label: "order",
    options: [
      ["default", "as listed"],
      ["young", "age: youngest first"],
      ["old", "age: oldest first"],
      ["wins", "wins: most first"],
      ["value", "value: highest first"],
      ["name", "name: A-Z"],
    ],
  },
];

function yardMatches(horse, v) {
  const f = yardFilters;
  if (f.text) {
    const hay = `${horse.name} ${horse.sireName ?? ""} ${horse.damName ?? ""}`.toLowerCase();
    if (!hay.includes(f.text.toLowerCase())) return false;
  }
  if (f.sex !== "any" && (f.sex === "f" ? horse.sex !== "F" : horse.sex !== "M")) return false;

  const age = horse.age ?? 0;
  if (f.age === "young" && age > 1) return false;
  if (f.age === "mid" && (age < 2 || age > 3)) return false;
  if (f.age === "prime" && (age < 4 || age > 6)) return false;
  if (f.age === "veteran" && age < 7) return false;

  const starts = horse.starts ?? 0;
  const wins = horse.wins ?? 0;
  if (f.wins === "unraced" && starts > 0) return false;
  if (f.wins === "none" && !(starts > 0 && wins === 0)) return false;
  if (f.wins === "one" && wins < 1) return false;
  if (f.wins === "three" && wins < 3) return false;

  // Value is read against the field, because that is how the card states it: an absolute
  // number means nothing without the company a horse keeps.
  const mean = (v.field && v.field.mean) || 0;
  if (f.value !== "any" && mean) {
    if (f.value === "above" && horse.value < mean) return false;
    if (f.value === "below" && horse.value >= mean) return false;
    if (f.value === "elite" && horse.value < (v.field.eliteCut ?? Infinity)) return false;
  }
  return true;
}

/** Built once, then only ever updated: see the note on yardFilters. */
function yardFilterBar(v, total, shown) {
  if (document.getElementById("yard-filters")) return;
  const bar = document.createElement("div");
  bar.id = "yard-filters";
  bar.className = "kv";

  const search = document.createElement("input");
  search.type = "search";
  search.value = yardFilters.text;
  search.placeholder = "search by name, sire or dam";
  search.setAttribute("data-filter", "text");
  search.addEventListener("input", () => {
    yardFilters.text = search.value;
    renderYardCards(view);
  });
  bar.append(search);

  for (const spec of YARD_FILTERS) {
    const select = document.createElement("select");
    select.setAttribute("data-filter", spec.key);
    select.title = `filter by ${spec.label}`;
    for (const [value, text] of spec.options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = `${spec.label}: ${text}`;
      if (yardFilters[spec.key] === value) option.selected = true;
      select.append(option);
    }
    select.addEventListener("change", () => {
      yardFilters[spec.key] = select.value;
      renderYardCards(view);
    });
    bar.append(select);
  }

  const clear = document.createElement("button");
  clear.className = "tiny";
  clear.textContent = "clear";
  clear.addEventListener("click", () => {
    Object.assign(yardFilters, {
      text: "",
      sex: "any",
      age: "any",
      wins: "any",
      value: "any",
      sort: "default",
    });
    for (const node of bar.querySelectorAll("[data-filter]")) {
      // Each control's first option is its neutral value, so clearing cannot miss one that
      // gets added later.
      if (node.tagName === "SELECT") node.value = node.options[0].value;
      else node.value = "";
    }
    renderYardCards(view);
  });
  bar.append(clear);

  const count = document.createElement("span");
  count.id = "yard-count";
  count.className = "hint";
  bar.append(count);
  count.textContent = `showing ${shown} of ${total}`;

  const table = el("herd") && el("herd").closest("table");
  if (table && table.parentElement) table.parentElement.insertBefore(bar, table);
}

function renderYardCards(v) {
  const herd = el("herd");
  const table = herd && herd.closest("table");
  if (!table || !table.parentElement) return;
  const old = document.getElementById("yard-cards");
  if (old) old.remove();
  table.hidden = v.horses.length > 0; // the cards are the Yard now

  const cards = document.createElement("div");
  cards.id = "yard-cards";

  // The filters narrow what is DRAWN. Nothing is hidden from the rules, and the count says
  // so rather than leaving a player to wonder where a horse went.
  const shown = v.horses.filter((horse) => yardMatches(horse, v));
  // Ordering happens on the list that survived the filters: sorting the whole barn and then
  // filtering would leave the top of the yard at the top of nothing. Ties fall back to the
  // name, so two horses of the same age never swap places between redraws.
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  const order = yardFilters.sort;
  if (order === "young") shown.sort((a, b) => (a.age ?? 0) - (b.age ?? 0) || byName(a, b));
  if (order === "old") shown.sort((a, b) => (b.age ?? 0) - (a.age ?? 0) || byName(a, b));
  if (order === "wins") shown.sort((a, b) => (b.wins ?? 0) - (a.wins ?? 0) || byName(a, b));
  if (order === "value") shown.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || byName(a, b));
  if (order === "name") shown.sort(byName);

  yardFilterBar(v, v.horses.length, shown.length);
  const count = document.getElementById("yard-count");
  if (count) count.textContent = `showing ${nf(shown.length)} of ${nf(v.horses.length)}`;

  if (!shown.length) {
    const none = document.createElement("p");
    none.className = "hint";
    none.textContent = "No horse matches those filters - clear them above to see the yard again.";
    cards.append(none);
  }

  for (const horse of shown) {
    const card = document.createElement("div");
    card.className = "lot";
    if (horse.id === selectedHorse) card.classList.add("selected");

    const head = document.createElement("div");
    head.className = "name";
    head.append(horseArt(horse.lineage, horse.age));
    const coat = document.createElement("span");
    coat.className = "coat-inline";
    coat.innerHTML = coatSvg(appearanceFor(horse));
    coat.title = appearanceFor(horse).label;
    head.append(coat);
    const title = document.createElement("span");
    title.textContent = horse.name;
    head.append(title);
    const tags = [
      [horse.sex === "M" ? "colt" : "filly", ""],
      [`age ${nf(horse.age)}`, ""],
      [horse.stakes ? "stakes" : null, "stakes"],
      [horse.retired ? "retired" : null, "retired"],
      [horse.soulbound ? "soulbound" : null, "brass"],
      [horse.inFoal ? "in foal" : null, "brass"],
    ];
    for (const [text, cls] of tags) {
      if (!text) continue;
      const tag = document.createElement("span");
      tag.className = `tag ${cls}`.trim();
      tag.textContent = text;
      head.append(tag);
    }
    card.append(head);

    // The record. It is the one block a player reads to remember the horse by.
    const record = document.createElement("div");
    record.className = "kv";
    const times = (count, one, many) => `${nf(count)} ${count === 1 ? one : many}`;
    record.textContent = horse.starts
      ? `${times(horse.starts, "run", "runs")} · ${times(horse.wins, "win", "wins")} · ` +
        `${times(horse.places, "placing", "placings")} · ₲ ${nf(horse.earnings)} earned` +
        (horse.best
          ? ` · best: ${nf(horse.best.place)} of ${nf(horse.best.of)}, season ${nf(horse.best.season)}`
          : "")
      : "Unraced: nothing on his card yet.";
    card.append(record);

    const ratio = v.field && v.field.mean ? horse.value / v.field.mean : 1;
    const stats = document.createElement("div");
    stats.className = "kv";
    stats.textContent =
      `value ${nf(horse.value, 2)} = ${nf(ratio, 2)}x the field` +
      (horse.condition ? ` · ${horse.condition}` : "") +
      ` · upkeep ₲ ${nf(horse.upkeep)}`;
    card.append(stats);

    if (horse.traits) card.append(traitBars(horse.traits));

    const actions = document.createElement("div");
    actions.className = "kv";
    const entered = v.stable.entries.includes(horse.id);
    const action = (kind, label, off, why) => {
      const node = document.createElement("button");
      node.className = "tiny";
      node.textContent = label;
      node.disabled = Boolean(off);
      node.title = why;
      node.setAttribute("data-horse-act", kind);
      node.setAttribute("data-horse-id", horse.id);
      return node;
    };
    actions.append(
      action(
        "enter",
        horse.away ? "na Liga" : entered ? "entered" : "enter",
        horse.age < 2 || horse.retired || horse.away,
        horse.away ? "Está na Liga Oficial: lá não envelhece nem custa manutenção aqui. Traga para casa no painel da Liga para usar no haras." : entered ? "Withdraw from this meeting." : "Enter this meeting.",
      ),
      action(
        "breed",
        "breed",
        horse.sex !== "F" || !selectedStraw || Boolean(horse.inFoal) || horse.away || horse.age < 2,
        horse.away
          ? "Está na Liga Oficial: traga para casa no painel da Liga para cobrir."
          : horse.sex !== "F"
          ? "Only a mare can be covered."
          : horse.age < 2
            ? "Too young to be covered: a filly breeds from two."
          : horse.inFoal
            ? "She is in foal: the foal arrives when the season turns."
            : !selectedStraw
              ? v.straws.length
                ? "Pick a covering first."
                : "You hold no covering - take the first covering in your account, or buy one in the Stud market."
              : "Cover her: the covering is spent and the foal arrives when the season turns.",
      ),
      action(
        "sell",
        horse.soulbound ? "soulbound" : "sell",
        horse.soulbound || horse.away,
        horse.away
          ? "Está na Liga Oficial: traga para casa antes de vender."
          : horse.soulbound
          ? "A gift horse: she can never be sold or consigned, but her foals can."
          : "Sell to the house at once.",
      ),
      action(
        "consign",
        "consign",
        v.horses.length <= 1 || Boolean(horse.soulbound) || horse.away,
        horse.away
          ? "Está na Liga Oficial: traga para casa antes de consignar."
          : horse.soulbound
          ? "Soulbound: she cannot be consigned, but her foals can."
          : v.horses.length <= 1
            ? "This is your last horse: sell or breed another before consigning her."
            : `Offer her in the ring for ₲ ${nf(Math.max(25, horse.suggestedPrice ?? 100))}.`,
      ),
    );
    card.append(actions);
    cards.append(card);
  }

  table.parentElement.insertBefore(cards, table);
}

/**
 * The closing moment. A season hands the player bills, births, sales and results as separate
 * log lines; this says the whole of it in one breath, above the herd, and stays there as the
 * recap of where the yard stands.
 */
/**
 * The paddock. The runners used to appear only in the result, so a player read "finished 7 of 10"
 * without ever seeing the nine. This is the field as declared: who runs, for which stable, how he
 * stands against this field, what he has done, and the instruction he is likely to run with.
 */
/**
 * The stable's firsts. A yard is mostly told what it IS - bank, horses, values - and rarely what
 * it has DONE for the first time. This is the part of progress that never shows in a balance.
 */
function renderFirsts(v) {
  const herd = el("herd");
  const table = herd && herd.closest("table");
  if (!table || !table.parentElement) return;
  const old = document.getElementById("firsts");
  if (old) old.remove();
  const firsts = v.firsts;
  if (!firsts) return;

  const lines = [];
  if (firsts.win) lines.push(`first win — season ${nf(firsts.win.season)}, ${firsts.win.where}, with ${firsts.win.horse}`);
  if (firsts.place) lines.push(`first placing — ${firsts.place.at === 2 ? "2nd" : "3rd"} in season ${nf(firsts.place.season)}, ${firsts.place.where}`);
  if (firsts.foal) lines.push(`first foal — season ${nf(firsts.foal.season)}, ${firsts.foal.name}`);
  if (firsts.stakes) lines.push(`first stakes horse — ${firsts.stakes.name}, season ${nf(firsts.stakes.season)}`);

  const strip = document.createElement("div");
  strip.id = "firsts";
  // The strip ALWAYS renders. A stable with no firsts yet is not a stable with nothing to say:
  // the empty state is where the aim belongs, and an aim is exactly what the opening seasons
  // were missing - they offered a balance and no goal. It also makes the check for this
  // feature deterministic, because the strip's presence no longer depends on luck.
  // each line is a sentence of its own to the translator; joined, none of them would be found
  const body = lines.length
    ? lines.map((line) => window.__studbookI18n?.translate?.(line) ?? line).join(" · ")
    : "none yet — win a meeting, or breed your first foal";
  strip.innerHTML =
    `<div class="kv"><b>FIRSTS${lines.length ? ` · ${nf(lines.length)}` : ""}</b><span>${esc(body)}</span></div>`;
  table.parentElement.insertBefore(strip, table);
}

let paddockDrawn = "";
function renderPaddock(v) {
  const box = el("meeting");
  if (!box || !box.parentElement) return;
  const old = document.getElementById("paddock");
  const rows = Array.isArray(v.paddock) ? v.paddock : [];
  if (!rows.length) { if (old) old.remove(); paddockDrawn = ""; return; }

  const mean = v.field && v.field.mean ? v.field.mean : 0;
  const wrap = document.createElement("div");
  wrap.id = "paddock";
  wrap.className = "field-card";
  // A runner table: name and line, stable and record, form against this field as a bar, and
  // the instruction he is likely to run with. The same facts as before, readable at a glance.
  const tactic = (value) => (["push", "steady", "hold"].includes(value) ? value : "steady");
  wrap.innerHTML =
    `<div class="field-head"><h3>The field</h3><span class="count">${nf(rows.length)} declared</span>` +
    `<p>who runs, before the off: study the rival now, not at the finish line</p>` +
    `<p class="field-odds-note">odds come from running this meeting many times with the rule that decides it; change an instruction and they move</p>` +
    (v.oddsPending ? `<p class="field-odds-note pending" id="odds-pending">first odds: still being worked out, they sharpen in a few seconds</p>` : "") +
    `</div>` +
    `<ol class="field-list">` +
    rows
      .map((row) => {
        const ratio = mean ? row.value / mean : 0;
        const width = Math.max(4, Math.min(100, Math.round((ratio / 1.6) * 100)));
        const against = mean ? `${nf(ratio, 2)}x the field` : `value ${nf(row.value, 2)}`;
        const record = row.runs ? `${nf(row.runs)} runs, ${nf(row.wins)} won` : "unraced";
        const line = String(row.name ?? "").match(/^(.*?)\s*\((L\d+)\)$/);
        const name = line ? line[1] : row.name;
        // the odds: the chance found by running this very meeting many times, said as a price
        let odds = "";
        if (typeof row.win === "number") {
          const p = Math.max(0.001, Math.min(0.999, row.win));
          const against = (1 - p) / p;
          // the extremes are said in words: "1 to 499" and "0%" read as noise
          const price = against >= 50 ? "50+ to 1" : against >= 1 ? `${nf(Math.round(against))} to 1` : 1 / against > 20 ? "near certain" : `1 to ${nf(Math.round(1 / against))}`;
          const pct = Math.round(row.win * 100);
          const chance = pct < 1 ? "under 1% to win" : pct > 99 ? "over 99% to win" : `${nf(pct)}% to win`;
          const favourite = row.win === Math.max(...rows.map((r) => r.win ?? 0));
          odds =
            `<span class="runner-odds${favourite ? " fav" : ""}" title="chance of winning this meeting, from simulated runs of it">` +
            `<b>${price}</b><small>${chance}</small>` +
            (row.mine && typeof row.prize === "number" ? `<small class="runner-ev">expected prize ₲ ${nf(Math.round(row.prize))} · entry ₲ ${nf(v.entryFee ?? 0)}</small>` : "") +
            `</span>`;
        }
        return (
          `<li class="runner${row.mine ? " mine" : ""}">` +
          `<span class="runner-name">${row.mine ? "<em>your runner</em>" : ""}${esc(name)}${line ? `<small>${esc(line[2])}</small>` : ""}</span>` +
          `<span class="runner-stable">${esc(row.stable)}<span>${record}</span></span>` +
          `<span class="runner-form"><span>${against}</span><i style="--form:${width}%"></i></span>` +
          odds +
          `<span class="runner-tags"><span class="tag">${tactic(row.tactic)}</span>` +
          `${row.stakes ? `<span class="tag elite">stakes class</span>` : ""}</span>` +
          (row.mine && row.traits ? `<span class="runner-traits" data-no-i18n><b>${horseType(row.traits)}</b> · ${esc(traitLine(row.traits))}</span>` : "") +
          `</li>`
        );
      })
      .join("") +
    `</ol>`;
  // the same field as is on the page: leave it there (what is on the page was translated since, so
  // it is compared as it was written)
  if (old && paddockDrawn === wrap.innerHTML) return;
  paddockDrawn = wrap.innerHTML;
  if (old) old.replaceWith(wrap); else box.parentElement.insertBefore(wrap, box);
}

function renderSeasonReport(v) {
  const herd = el("herd");
  const table = herd && herd.closest("table");
  if (!table || !table.parentElement) return;
  const old = document.getElementById("season-report");
  if (old) old.remove();
  const report = v.seasonReport;
  if (!report) return;

  const strip = document.createElement("div");
  strip.id = "season-report";
  strip.className = "kv";
  const money =
    report.bank >= 0 ? `₲ ${nf(report.bank)} up` : `₲ ${nf(-report.bank)} down`;
  const foals = report.born.length === 1 ? "foal" : "foals";
  strip.innerHTML =
    `<div class="kv"><b>Season ${nf(report.season)} closed</b><span>` +
    `the yard finished ${money} · ${nf(report.runs)} runs, ${nf(report.wins)} won, ` +
    `${nf(report.places)} placed, ₲ ${nf(report.prizes)} in prizes` +
    (report.born.length ? ` · ${nf(report.born.length)} ${foals} born: ${esc(report.born.join(", "))}` : "") +
    (report.retired ? ` · ${nf(report.retired)} retired` : "") +
    (report.forced ? ` · ${nf(report.forced)} sold to pay debts` : "") +
    `</span></div>`;
  table.parentElement.insertBefore(strip, table);
}

function renderOpening(v) {
  const herd = el("herd");
  const anchor = herd && herd.closest("table");
  if (!anchor || !anchor.parentElement) return;
  const old = document.getElementById("opening");
  if (old) old.remove();

  const round = v.round ?? 1;
  if (round > 1 || (v.season ?? 1) > 1) return; // the opening is over

  const covering = v.straws.length;
  const taken = Boolean(v.starterOffer && v.starterOffer.taken);
  const mare = v.horses.find((horse) => horse.sex === "F" && !horse.retired);
  const inFoal = Boolean(mare && mare.inFoal);
  const price = v.starterOffer ? v.starterOffer.price : 20;

  const strip = document.createElement("div");
  strip.id = "opening";
  strip.innerHTML =
    `<div class="kv"><b>Getting started</b><span>One mare, no covering. The covering is what ` +
    `makes her a breeding stable, and her foal is the first horse you may sell.</span></div>`;

  const steps = [
    {
      done: taken || covering > 0,
      label: taken || covering > 0 ? "a covering is in the barn" : `take the first covering in your account · ₲ ${nf(price)}`,
      why: "Once per stable, at the cheapest price you will ever see.",
      run: () => act({ type: "takeStarterOffer" }),
    },
    {
      done: inFoal,
      label: inFoal ? "she is in foal: the foal arrives when the season turns" : "cover her with it",
      why: "The covering is spent and the foal is due next season.",
      run: () => showScreen("breeding"),
    },
    {
      done: false,
      label: `run meeting ${nf(round)} of ${nf(v.meetingsPerSeason ?? 4)}`,
      why: "The meeting pays the yard, and upkeep is charged when the season turns.",
      // this button says "run": it runs, instead of walking the player to a screen that looks the same
      run: () => {
        if (view?.stable?.entries?.length) {
          act({ type: "advance" });
          showScreen("racing");
        } else {
          showScreen("racing");
          toast("enter a runner first — the enter button sits on each row", true);
        }
      },
    },
  ];

  steps.forEach((step, index) => {
    const row = document.createElement("div");
    row.className = "kv";
    const mark = document.createElement("b");
    mark.textContent = step.done ? "✓" : `${index + 1}.`;
    row.append(mark);
    if (step.done) {
      const text = document.createElement("span");
      text.textContent = step.label;
      row.append(text);
    } else {
      const button = document.createElement("button");
      button.className = "tiny";
      button.textContent = step.label;
      button.title = step.why;
      button.addEventListener("click", step.run);
      const why = document.createElement("span");
      why.className = "hint";
      why.textContent = step.why;
      row.append(button, why);
    }
    strip.append(row);
  });

  anchor.parentElement.insertBefore(strip, anchor);
}

/** The weakest trait a horse has: what conditioning should fix first. */
function weakestTrait(traits) {
  const entries = Object.entries(traits ?? {});
  if (!entries.length) return "speed";
  return entries.sort((a, b) => a[1] - b[1])[0][0];
}

function shopTarget(v) {
  const id = selectedHorse ?? v.horses.find((horse) => !horse.retired)?.id ?? null;
  return v.horses.find((horse) => horse.id === id) ?? null;
}

/** A horse you do not own: what a catalogue page is actually for. */
function marketTarget(v) {
  const lot = (v.listings ?? []).find((entry) => entry.kind === "horse" && !entry.mine);
  return lot ? { id: lot.horseId, name: lot.horseName, traits: lot.horseTraits } : null;
}

const SHOP_ICONS = {
  catalogue:
    '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M8 9c4-2 8-2 12 1v22c-4-3-8-3-12-1z"/><path d="M32 9c-4-2-8-2-12 1v22c4-3 8-3 12-1z"/><path d="M11 15h5M11 20h5M24 15h5M24 20h5"/></svg>',
  feed:
    '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 12h16l3 20H9z"/><path d="M14 12c0-3 2-5 6-5s6 2 6 5"/><path d="M15 20c3 2 7 2 10 0M16 26c2 1.5 6 1.5 8 0"/></svg>',
  pass:
    '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 13h26v5a3 3 0 0 0 0 6v5H7v-5a3 3 0 0 0 0-6z"/><path d="M24 13v16" stroke-dasharray="2 3"/><path d="M12 19h7M12 23h5"/></svg>',
};

function renderShop(v) {
  const box = el("shop");
  if (box) {
    box.innerHTML = "";
    for (const item of v.items ?? []) {
      const card = document.createElement("div");
      card.className = "lot shop-item";
      // a drawn mark for each thing on the shelf: the catalogue page, the feed sack, the pass
      const icon = document.createElement("span");
      icon.className = "shop-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = SHOP_ICONS[item.key] ?? SHOP_ICONS.catalogue;
      card.append(icon);
      const name = document.createElement("div");
      name.className = "name";
      name.textContent = item.name;
      const blurb = document.createElement("div");
      blurb.className = "hint";
      blurb.textContent = item.blurb;
      const price = document.createElement("div");
      price.className = "kv";
      price.innerHTML = `<span>price</span><b>${nf(item.price)} ₲</b>`;
      const held = document.createElement("div");
      held.className = "kv";
      held.innerHTML = `<span>in the barn</span><b>${nf(item.held)}</b>`;
      const row = document.createElement("div");
      row.className = "row";
      const buy = document.createElement("button");
      buy.className = "tiny brass";
      buy.textContent = `buy · ${nf(item.price)} ₲`;
      buy.addEventListener("click", () => act({ type: "buyItem", item: item.key }));
      const use = document.createElement("button");
      use.className = "tiny";
      use.textContent = "use";
      use.disabled = !(item.held > 0);
      if (use.disabled) use.title = "You hold none of this: buy one first.";
      use.addEventListener("click", () => {
        if (item.key === "pass") {
          act({ type: "useItem", item: "pass" });
          return;
        }
        const horse = item.key === "catalogue" ? marketTarget(v) : shopTarget(v);
        if (!horse) {
          return toast(item.key === "catalogue" ? "open it on a lot in the horse market" : "pick a horse in the yard first", true);
        }
        act({ type: "useItem", item: item.key, horseId: horse.id, trait: weakestTrait(horse.traits) });
      });
      row.append(buy, use);
      card.append(name, blurb, price, held, row);
      box.append(card);
    }
  }

  const yard = el("yearlings");
  if (!yard) return;
  yard.innerHTML = "";
  const young = (v.horses ?? []).filter((horse) => horse.age <= 1 && !horse.retired);
  const head = document.createElement("h3");
  head.textContent = young.length ? "Yearlings: bring one on" : "No yearlings in the yard";
  yard.append(head);
  if (!young.length) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "A foal arrives when the season turns. Cover a mare and wait for it.";
    yard.append(hint);
    return;
  }
  for (const horse of young) {
    const row = document.createElement("div");
    row.className = "entry";
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = `${horse.name} · age ${nf(horse.age)}`;
    const prep = document.createElement("button");
    prep.className = "tiny";
    prep.textContent = `prep ${weakestTrait(horse.traits)} · ${nf(v.prepCost)} ₲`;
    payButton(prep, `prep|${horse.id}`, v.prepCost, v.stable.guineas, gns, () => act({ type: "prepFoal", horseId: horse.id, trait: weakestTrait(horse.traits) }));
    row.append(who, prep);
    yard.append(row);
  }
}


/** The catalogue that spans rooms: only meaningful when there is a server. */
let worldLots = null;
let worldError = null;

async function loadWorldMarket() {
  if (!CLOUD() || !socket?.call) return;
  try {
    const out = await cloudApi("/api/market", {});
    const here = view?.room?.id;
    worldLots = (out.lots ?? []).filter((lot) => lot.roomId !== here);
    setLooks(Object.fromEntries(worldLots.filter((lot) => lot.look && lot.lookId).map((lot) => [lot.lookId, lot.look])));
    worldError = null;
  } catch (error) {
    worldError = error.message;
  }
  renderWorldMarket();
  renderTokens();
}

function renderWorldMarket() {
  const box = el("world-market");
  if (!box) return;
  box.innerHTML = "";
  if (!CLOUD()) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "Offline: the world market needs the server. Play online to trade across rooms.";
    box.append(hint);
    return;
  }
  if (worldError) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = `Could not read the catalogue: ${worldError}`;
    box.append(hint);
    return;
  }
  if (!worldLots) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "reading the catalogue…";
    box.append(hint);
    loadWorldMarket();
    return;
  }
  if (!worldLots.length) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "No lots from other rooms just now.";
    box.append(hint);
    return;
  }
  // the same lot many times over (a room listing five doses of one stallion at one price) is one
  // card with a count, as in the local catalogue
  const grouped = new Map();
  for (const lot of worldLots) {
    const key = [lot.kind, lot.horseName, lot.roomId, lot.sellerName, lot.price].join("|");
    const entry = grouped.get(key);
    if (entry) entry.count += 1;
    else grouped.set(key, { lot, count: 1 });
  }
  for (const { lot, count } of [...grouped.values()].slice(0, 24)) {
    const card = document.createElement("div");
    card.className = "lot";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = lot.horseName;
    if (count > 1) {
      const badge = document.createElement("span");
      badge.className = "tag";
      badge.textContent = `${nf(count)} doses`;
      name.append(" ", badge);
    }
    const meta = document.createElement("div");
    meta.className = "kv";
    meta.innerHTML = `<span>${esc(lot.kind)} · room ${esc(lot.roomCode)} · ${esc(lot.sellerName)}</span><b>₲ ${nf(lot.price)}</b>`;
    const row = document.createElement("div");
    row.className = "row";
    const buy = document.createElement("button");
    buy.className = "tiny brass";
    buy.textContent = `buy · ${nf(lot.price)} ₲`;
    payButton(buy, `far|${lot.roomId}|${lot.listingId}`, lot.price, view?.stable?.guineas ?? 0, gns, async () => {
      buy.disabled = true;
      try {
        await cloudApi("/api/market/buy", {
          method: "POST",
          token: tokenStore.get(),
          body: { roomId: lot.roomId, listingId: lot.listingId },
        });
        toast(`bought ${lot.horseName}`);
        worldLots = null;
        socket.send(JSON.stringify({ type: "join" })); // refresh the yard
        loadWorldMarket();
      } catch (error) {
        buy.disabled = false;
        toast(translateMessage(error.message), true);
      }
    });
    row.append(buy);
    card.append(name, meta, row);
    box.append(card);
  }
}


/** Your tokens: what the server holds, and the one button that puts it on chain. */
let tokenRows = null;
let tokenError = null;

async function loadTokens() {
  if (!CLOUD()) return;
  try {
    const out = await cloudApi("/api/mints", { token: tokenStore.get() });
    tokenRows = out.mints ?? [];
    tokenError = null;
  } catch (error) {
    tokenError = error.message;
  }
  renderTokens();
}

function renderTokens() {
  const box = el("tokens");
  if (!box) return;
  box.innerHTML = "";
  // the first thing read in this section: nothing here is on a real chain
  const sim = document.createElement("p");
  sim.className = "sim-banner";
  sim.innerHTML = `<b>SIMULATED</b><span>No token here exists on a real blockchain. Tokens, receipts and claims are a demonstration; nothing can be sold for real money.</span>`;
  box.append(sim);

  if (!CLOUD()) {
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = "Tokens need the server. Play online to hold horses on chain.";
    box.append(note);
    return;
  }
  if (tokenError) {
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = `Could not read your tokens: ${tokenError}`;
    box.append(note);
    return;
  }
  if (!tokenRows) {
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = "reading…";
    box.append(note);
    loadTokens();
    return;
  }
  if (!tokenRows.length) {
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = "No horses yet. Cover a mare and wait for the foal.";
    box.append(note);
    return;
  }

  const table = document.createElement("table");
  table.setAttribute("aria-label", "Your tokens");
  table.innerHTML =
    `<thead><tr><th scope="col">horse</th><th scope="col">status</th>` +
    `<th scope="col">token</th><th scope="col">receipt</th><th scope="col"></th></tr></thead>`;
  const body = document.createElement("tbody");
  for (const row of tokenRows) {
    const tr = document.createElement("tr");
    tr.className = row.status === "minted" ? "entered" : "";
    const chip = row.status === "minted" ? "minted" : row.status === "pending" ? "pending" : "unclaimed";
    tr.innerHTML =
      `<td>${esc(row.name ?? row.horseId)}<div class="hint">born season ${nf(row.bornSeason ?? 0)} · ${row.sex === 0 ? "mare" : "colt"}</div></td>` +
      `<td><span class="tag ${chip === "minted" ? "stakes" : ""}">${esc(chip)}</span></td>` +
      `<td class="num">${row.tokenId ? "#" + nf(row.tokenId) : "—"}</td>` +
      `<td class="hint">${esc(String(row.txHash ?? "—").slice(0, 18))}</td>`;
    const cell = document.createElement("td");
    if (row.status === "pending") {
      const mint = document.createElement("button");
      mint.type = "button";
      mint.className = "tiny brass";
      mint.textContent = "mint";
      mint.addEventListener("click", async () => {
        mint.disabled = true;
        try {
          await cloudApi("/api/mints/sign", {
            method: "POST",
            token: tokenStore.get(),
            body: { nullifier: row.nullifier },
          });
          await cloudApi("/api/mints/confirm", {
            method: "POST",
            token: tokenStore.get(),
            body: { nullifier: row.nullifier },
          });
          toast(`${row.name} is on chain`);
          tokenRows = null;
          loadTokens();
        } catch (error) {
          mint.disabled = false;
          toast(error.message, true);
        }
      });
      cell.append(mint);
    } else if (row.status === "unclaimed") {
      const note = document.createElement("span");
      note.className = "hint";
      note.textContent = "bind a wallet";
      cell.append(note);
    }
    tr.append(cell);
    body.append(tr);
  }
  table.append(body);
  box.append(table);

  const boundWallet = tokenRows.map((row) => row.address).find(Boolean) ?? null;
  if (boundWallet) {
    const line = document.createElement("div");
    line.className = "row wallet-row";
    const shown = document.createElement("span");
    shown.className = "hint";
    shown.textContent = `wallet ${boundWallet.slice(0, 6)}…${boundWallet.slice(-4)}`;
    const change = document.createElement("button");
    change.type = "button";
    change.className = "tiny";
    change.textContent = "change";
    change.addEventListener("click", () => {
      line.replaceWith(bindForm(tokenRows, "bind a different wallet:"));
    });
    line.append(shown, change);
    box.append(line);
  }

  // Anyone still unclaimed gets the one field that fixes it.
  if (tokenRows.some((row) => row.status === "unclaimed")) {
    box.append(bindForm(tokenRows, "bind a wallet to claim them:"));
  }
}

/** The address field, used both to bind the first wallet and to change it. */
function bindForm(rows, labelText) {
    const row = document.createElement("div");
    row.className = "row wallet-row";
    const label = document.createElement("span");
    label.className = "hint";
    label.textContent = labelText;
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "0x…";
    input.maxLength = 42;
    input.spellcheck = false;
    input.setAttribute("aria-label", "Wallet address");
    const bind = document.createElement("button");
    bind.type = "button";
    bind.className = "tiny brass";
    bind.textContent = "bind";
    bind.addEventListener("click", async () => {
      const address = input.value.trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
        toast("that is not an address: 0x and 40 hex characters", true);
        return;
      }
      bind.disabled = true;
      try {
        await cloudApi("/api/wallet", {
          method: "POST",
          token: tokenStore.get(),
          body: { address },
        });
        toast("wallet bound — your horses are claimable");
        tokenRows = null;
        loadTokens();
      } catch (error) {
        bind.disabled = false;
        toast(error.message, true);
      }
    });
    row.append(label, input, bind);
    return row;
}

function renderRanking(v) {
  const box = el("ranking");
  if (!box) return;
  box.tabIndex = 0;
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Stable rankings; scroll horizontally on small screens");
  box.innerHTML = "";
  // the podium: the top three as medals, gold in the middle, before the full table
  const top = (v.ranking ?? []).slice(0, 3);
  if (top.length) {
    const podium = document.createElement("div");
    podium.className = "podium";
    const order = top.length === 3 ? [1, 0, 2] : top.map((_, i) => i);
    for (const index of order) {
      const row = top[index];
      const step = document.createElement("div");
      step.className = `podium-step place-${index + 1}` + (row.id === v.stable?.id ? " mine" : "");
      const medal = document.createElement("span");
      medal.className = "podium-medal";
      medal.textContent = String(index + 1);
      const name = document.createElement("b");
      name.className = "podium-name";
      name.textContent = row.name;
      const who = document.createElement("span");
      who.className = "podium-who";
      who.textContent = row.id === v.stable?.id ? "you" : row.rival ? "house" : "rival";
      const prize = document.createElement("span");
      prize.className = "podium-prize";
      prize.textContent = `₲ ${nf(row.prizes)}`;
      const line = document.createElement("span");
      line.className = "podium-line";
      for (const [i, text] of [`${nf(row.wins)} ${row.wins === 1 ? "win" : "wins"}`, `best ${nf(row.best, 2)}`].entries()) {
        if (i) line.append(document.createTextNode(" · "));
        const part = document.createElement("span");
        part.textContent = text;
        line.append(part);
      }
      const block = document.createElement("span");
      block.className = "podium-block";
      step.append(medal, name, who, prize, line, block);
      podium.append(step);
    }
    box.append(podium);
  }
  const table = document.createElement("table");
  table.setAttribute("aria-label", "Stables ranked by prize money");
  table.innerHTML =
    `<thead><tr><th scope="col">#</th><th scope="col">stable</th><th scope="col">wins</th>` +
    `<th scope="col">prizes</th><th scope="col">best horse</th><th scope="col">horses</th></tr></thead>`;
  const body = document.createElement("tbody");
  (v.ranking ?? []).forEach((row, index) => {
    const tr = document.createElement("tr");
    if (row.id === v.stable?.id) tr.className = "entered";
    tr.innerHTML =
      `<td class="num">${index + 1}</td>` +
      `<td>${esc(row.name)}${row.rival ? ' <span class="hint">house</span>' : ""}</td>` +
      `<td class="num">${nf(row.wins)}</td>` +
      `<td class="num">₲ ${nf(row.prizes)}</td>` +
      `<td class="num">${nf(row.best, 2)}</td>` +
      `<td class="num">${nf(row.horses)}</td>`;
    body.append(tr);
  });
  table.append(body);
  box.append(table);

  const board = v.honours ?? [];
  if (board.length) {
    const head = document.createElement("h3");
    head.textContent = "Champions";
    head.className = "board-head";
    box.append(head);
    const list = document.createElement("ul");
    list.className = "board";
    list.innerHTML = board
      .map(
        (row) =>
          `<li><b>S${nf(row.season)}</b> ${esc(row.name)} <span class="hint">· ₲ ${nf(row.prizes)} · ${nf(row.wins)} won</span></li>`,
      )
      .join("");
    box.append(list);
  }
}


/** The stable as a wall of animals, not a spreadsheet: the Axie lesson, taken seriously. */

/** Clicking a horse should show the horse: a plate, the pedigree, the record, the decision. */
/**
 * The official card (assets/registry-card.js): the one picture of a horse, composed by rule from
 * its bloodline, its coat and its markings, on the racecourse its record fixes. It opens over the
 * page; the player picks the pose and shares or saves it. Nothing is uploaded.
 */
const POSE_LABEL = { bust: "Retrato", stand: "Corpo inteiro", gallop: "Galope" };
let registryOpen = false;
async function shareHorse(horse, { button = null } = {}) {
  if (!horse || registryOpen) return;
  registryOpen = true;
  if (button) button.disabled = true;
  const overlay = document.createElement("div");
  overlay.className = "registry-stage";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", `Ficha oficial de ${horse.name}`);
  overlay.setAttribute("data-no-i18n", "");
  const frame = document.createElement("div");
  frame.className = "registry-frame";
  const picture = document.createElement("div");
  picture.className = "registry-picture loading";
  picture.setAttribute("aria-live", "polite");
  picture.textContent = "Montando a ficha…";
  const poses = document.createElement("div");
  poses.className = "registry-poses";
  poses.setAttribute("role", "group");
  poses.setAttribute("aria-label", "Pose");
  const actions = document.createElement("div");
  actions.className = "registry-actions";
  const share = document.createElement("button");
  share.type = "button";
  share.className = "brass";
  share.id = "registry-share";
  share.textContent = "Compartilhar";
  share.disabled = true;
  const shut = document.createElement("button");
  shut.type = "button";
  shut.id = "registry-close";
  shut.textContent = "Fechar";
  actions.append(share, shut);
  const note = document.createElement("p");
  note.className = "registry-note";
  note.textContent = "A ficha é montada no seu aparelho a partir da linhagem, da pelagem e das marcas do cavalo. Nada é enviado.";
  frame.append(picture, poses, actions, note);
  overlay.append(frame);
  document.body.append(overlay);

  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
    registryOpen = false;
    if (button) { button.disabled = false; button.focus?.(); }
  };
  const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  shut.addEventListener("click", close);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });

  let module = null;
  let canvas = null;
  let drawing = 0;
  const champion = Boolean(horse.stakes) || (horse.stakesWins ?? 0) > 0;
  const wins = horse.wins ?? 0;
  const draw = async (pose) => {
    const turn = (drawing += 1);
    share.disabled = true;
    picture.classList.add("loading");
    for (const node of poses.children) node.setAttribute("aria-pressed", String(node.dataset.pose === pose));
    try {
      module ??= await import("./registry-card.js?v=0.92.0");
      const drawn = await module.drawRegistryCard({
        horse,
        appearance: appearanceFor(horse),
        pose,
        champion,
        record: wins ? `${nf(wins)} ${wins === 1 ? "vitória" : "vitórias"}` : "",
        season: view?.season ?? 1,
      });
      if (turn !== drawing || !overlay.isConnected) return;
      canvas = drawn;
      canvas.className = "registry-canvas";
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Ficha oficial de ${horse.name}`);
      picture.replaceChildren(canvas);
      picture.classList.remove("loading");
      share.disabled = false;
      window.__studbookRegistry = { canvas, pose, horse: horse.id };
    } catch (error) {
      if (turn !== drawing) return;
      picture.textContent = "Não foi possível montar a ficha agora.";
      toast(translateMessage(error?.message ?? String(error)), true);
    }
  };
  // a foal is not painted at a gallop
  for (const pose of (horse.age ?? 2) < 2 ? ["bust", "stand"] : ["bust", "stand", "gallop"]) {
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "tiny";
    pick.dataset.pose = pose;
    pick.textContent = POSE_LABEL[pose];
    pick.addEventListener("click", () => draw(pose));
    poses.append(pick);
  }
  share.addEventListener("click", async () => {
    if (!canvas || !module) return;
    share.disabled = true;
    try {
      const outcome = await module.shareRegistryCard(canvas, { name: horse.name, text: `${horse.name} · ${view?.stable?.name ?? "Studbook"}` });
      if (outcome === "saved") toast("card saved as an image");
      if (outcome === "shared") toast("card shared");
    } catch (error) {
      toast(translateMessage(error?.message ?? String(error)), true);
    } finally {
      share.disabled = false;
    }
  });
  shut.focus();
  await draw("bust");
}

/**
 * "Enquanto você esteve fora" (assets/recap.js). A snapshot of what the player last saw is kept
 * in this browser while the page is visible; coming back after ten minutes or more, with at
 * least one meeting run in between, opens the recap. Checked once per visit, and again when a
 * background tab is brought back to the front.
 */
const RECAP_AWAY_MS = 10 * 60 * 1000;
let recapModule = null;
let recapChecked = false;
let recapSavedAt = 0;
function recapTick(v) {
  if (!v || !v.stable) return;
  // where there is a League, wait for it: its races are part of what happened (R10-33)
  if (v.world && v.cloud && !worldData) return;
  const key = `studbook:seen:${v.room?.id ?? "offline"}:${v.stable.id}`;
  recapModule ??= import("./recap.js?v=0.92.0");
  recapModule.then(({ snapshotOf, computeRecap, showRecap }) => {
    const now = snapshotOf(v, v.world && v.cloud ? worldData : null);
    if (!recapChecked) {
      recapChecked = true;
      let prev = null;
      try { prev = JSON.parse(readStore(key) ?? "null"); } catch { prev = null; }
      const recap = computeRecap(prev, now);
      if (recap && recap.awayMs >= RECAP_AWAY_MS) {
        const open = () => {
          // a birth being staged has the floor; the recap waits its turn
          if (document.querySelector(".birth-stage, .race-stage")) return setTimeout(open, 600);
          showRecap(recap, {
            portrait: (id) => {
              const horse = (view?.horses ?? []).find((row) => row.id === id);
              if (!horse) return null;
              const img = document.createElement("img");
              img.alt = "";
              paintCoat(img, portraitOf(horse.lineage, horse.age), appearanceFor(horse));
              return img;
            },
            onShare: (id) => shareHorse((view?.horses ?? []).find((row) => row.id === id)),
          });
        };
        open();
      }
    }
    // remember what was seen, but only while someone can actually see it
    if (!document.hidden && Date.now() - recapSavedAt > 4000) {
      recapSavedAt = Date.now();
      writeStore(key, JSON.stringify(now));
    }
  }).catch(() => {});
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { recapChecked = false; recapSavedAt = 0; if (view) recapTick(view); }
});

/**
 * The album and the achievements (Ranking screen). The album is coat × face marking: eight
 * coats by four markings, thirty-two places, each filled by the first horse of this yard to
 * wear it (bred here at any time, or held now). The achievements read the same view: firsts,
 * the album, how many foals the yard has bred and how deep its own line goes.
 */
const ALBUM_COATS = ["bay", "chestnut", "buckskin", "grey", "black", "roan", "palomino", "cremello"];
const ALBUM_FACES = ["plain", "star", "stripe", "blaze"];
function albumSlots(v) {
  const slots = new Map();
  for (const row of v.stable?.album ?? []) {
    const look = appearanceFor(row);
    const key = `${look.coat}|${look.blaze}`;
    const held = slots.get(key);
    // a horse bred here takes the place over one merely bought
    if (!held || (row.bred && !held.row.bred)) slots.set(key, { row, look });
  }
  return slots;
}

function renderAlbum(v) {
  const box = el("album");
  if (!box || !v.stable) return;
  const slots = albumSlots(v);
  const count = el("album-count");
  if (count) count.textContent = nf(slots.size);
  box.innerHTML = "";
  for (const coat of ALBUM_COATS) {
    const rowEl = document.createElement("div");
    rowEl.className = "album-row";
    let coatName = null;
    for (const face of ALBUM_FACES) {
      const slot = slots.get(`${coat}|${face}`);
      const cell = document.createElement("div");
      cell.className = "album-slot" + (slot ? " have" : "");
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      if (slot) {
        coatName ??= slot.look.labelPt.split(" · ")[0];
        paintCoat(img, portraitOf(slot.row.lineage, 4), slot.look);
        const name = document.createElement("span");
        name.className = "album-name";
        name.textContent = slot.row.name;
        const mark = document.createElement("small");
        mark.textContent = slot.look.labelPt.split(" · ")[1] ?? "";
        cell.append(img, name, mark);
        cell.title = slot.look.labelPt;
        if (slot.row.bred) cell.classList.add("bred");
      } else {
        img.src = "assets/art/plate-l1.webp";
        const q = document.createElement("span");
        q.className = "album-name";
        q.textContent = "?";
        cell.append(img, q);
      }
      rowEl.append(cell);
    }
    const label = document.createElement("div");
    label.className = "album-coat";
    label.setAttribute("data-no-i18n", "");
    label.textContent = coatName ?? ALBUM_COAT_PT[coat];
    rowEl.prepend(label);
    box.append(rowEl);
  }
}
const ALBUM_COAT_PT = { bay: "Castanho", chestnut: "Alazão", buckskin: "Baio", grey: "Tordilho", black: "Preto", roan: "Rosilho", palomino: "Palomino", cremello: "Isabelino" };

/**
 * The official league's world (server/world.mjs), on the Ledger screen: the test token, the haras
 * and the horses registered for the league. Only online, and only where the server has it switched
 * on. The page holds nothing of its own: every button asks the server and shows what it answers.
 */
let worldData = null;
let worldLoading = false;
let worldAsked = 0;
const stud = (n) => `${nf(n)} $STUD`;
/**
 * A button that spends asks twice. The first press changes nothing: the button says what will be
 * paid and what is left after it. The second press, within a few seconds, pays. Pressing anything
 * else, or waiting, puts the button back as it was.
 */
const PAY_WINDOW = 8_000;
let payArmed = null; // { key, at, button, label }
const payFresh = (key) => Boolean(payArmed && payArmed.key === key && Date.now() - payArmed.at < PAY_WINDOW);
const payText = (cost, balance, unit) => { const text = `confirm · ${unit(cost)} · leaves ${unit(balance - cost)}`; return window.__studbookI18n?.translate?.(text) ?? text; };
function disarmPay() {
  if (!payArmed) return;
  const { button, label } = payArmed;
  payArmed = null;
  if (button?.isConnected) { button.textContent = label; button.classList.remove("armed"); }
}
/** True when the press is the second one and the payment may go ahead. */
function confirmPay(button, key, cost, balance, unit = stud) {
  if (!(cost > 0) || !(balance >= cost)) return true; // nothing to pay, or the refusal will say why
  if (payFresh(key)) { payArmed = null; return true; }
  disarmPay();
  payArmed = { key, at: Date.now(), button, label: button.textContent };
  button.textContent = payText(cost, balance, unit);
  button.classList.add("armed");
  setTimeout(() => { if (payArmed?.key === key && !payFresh(key)) disarmPay(); }, PAY_WINDOW + 60);
  return false;
}
/** A button built anew at each draw keeps its question: the label follows the armed state. */
function payButton(button, key, cost, balance, unit, run) {
  const label = button.textContent;
  if (payFresh(key)) { payArmed.button = button; payArmed.label = label; button.textContent = payText(cost, balance, unit); button.classList.add("armed"); }
  button.addEventListener("click", () => { if (confirmPay(button, key, cost, balance, unit)) run(); });
}
document.addEventListener("click", (event) => {
  if (payArmed && !event.target.closest?.("button.armed")) disarmPay();
}, true);
const gns = (n) => `₲ ${nf(n)}`;
/** The choices made in the panel's forms, to put back after it is drawn again. */
function formChoices(host) {
  const kept = new Map();
  for (const form of host.querySelectorAll("form")) {
    const name = form.id || form.dataset.worldHaras || form.dataset.leagueEnter || form.dataset.raceJoin;
    if (!name) continue;
    for (const field of form.querySelectorAll("select, input:not([type=hidden])")) {
      const touched = field.tagName === "SELECT"
        ? ![...field.options].some((o, i) => o.selected && (o.defaultSelected || (i === 0 && ![...field.options].some((x) => x.defaultSelected))))
        : field.value !== field.defaultValue;
      if (touched) kept.set(`${name}/${field.name}`, { value: field.value, select: field.tagName === "SELECT" });
    }
  }
  return kept;
}
function restoreChoices(host, kept, selectsOnly) {
  if (!kept.size) return;
  for (const form of host.querySelectorAll("form")) {
    const name = form.id || form.dataset.worldHaras || form.dataset.leagueEnter || form.dataset.raceJoin;
    if (!name) continue;
    for (const field of form.querySelectorAll("select, input:not([type=hidden])")) {
      const was = kept.get(`${name}/${field.name}`);
      if (!was) continue;
      if (was.select) { if ([...field.options].some((o) => o.value === was.value)) field.value = was.value; }
      else if (!selectsOnly) field.value = was.value;
    }
  }
}

const WORLD_KIND = { faucet: "Torneira de teste", harasSale: "Compra de haras", register: "Registro de cavalo", stall: "Aluguel de baia", rent: "Aluguel recebido", care: "Cuidado na cruza", careFee: "Cuidado na cruza recebido", entry: "Inscrições", prize: "Prêmios", leasePrize: "Prêmios de cavalo arrendado", monthPrize: "Prêmio do mês", certify: "Certificados", certifyFee: "Certificados emitidos" };
function daysLeft(until) {
  const ms = until - Date.now();
  if (ms <= 0) return "vencida";
  const days = Math.floor(ms / 86_400_000), hours = Math.floor((ms % 86_400_000) / 3_600_000);
  return days >= 1 ? `${nf(days)} ${days === 1 ? "dia" : "dias"}` : `${nf(Math.max(1, hours))} h`;
}
let worldEpoch = 0; // moves each time the player changes something
async function worldCall(path, body) {
  const change = body !== undefined;
  if (change) worldEpoch += 1;
  const asked = worldEpoch;
  const out = await cloudApi(path, change ? { method: "POST", token: tokenStore.get(), body } : { token: tokenStore.get() });
  // a look that was asked before a change and answered after it is old news: the change's own
  // answer is the newer picture, and must not be painted over
  if (!change && asked !== worldEpoch) return worldData;
  if (change) worldEpoch += 1;
  // a change in the world may move a horse in or out of the yard (away at the League, home
  // again): ask for the room afresh, so the yard does not show yesterday's horse
  if (change && CLOUD()) { try { socket?.send?.(JSON.stringify({ type: "join" })); } catch { /* the next frame will tell */ } }
  worldData = out.world;
  renderWorld(change);
  if (view) recapTick(view);
  return out.world;
}
function worldTick(v) {
  const panel = el("world-panel");
  if (!panel) return;
  const on = Boolean(v?.world && v?.cloud);
  for (const id of ["world-panel", "haras-panel", "tab-league", "tab-haras"]) if (el(id)) el(id).hidden = !on;
  if (!on) {
    worldData = null;
    renderWallet(v);
    renderGuide();
    // a link to a screen that is not there (offline, or a server without the League) lands on the ledger
    if (["league", "haras"].includes(document.body.dataset.screen)) showScreen("ledger");
    return;
  }
  // ask when the panel first appears, and again now and then: other players rent and buy too
  const soon = [...(worldData?.league?.upcoming ?? []), ...(worldData?.races?.open ?? [])].some((m) => m.startsAt - Date.now() < 90_000);
  if (!worldLoading && Date.now() - worldAsked > (soon ? 5_000 : 20_000)) {
    worldLoading = true;
    worldAsked = Date.now();
    worldCall("/api/world").catch(() => {}).finally(() => { worldLoading = false; });
  }
  renderWorld();
}
// the league moves on its own clock: look again while the panel is there, whatever else is happening
setInterval(() => { if (view?.world && !document.hidden && !officialOpen) worldTick(view); }, 5_000);
async function worldDo(button, path, body, done) {
  if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); button.classList.add("busy"); button.textContent = "Aguarde…"; }
  try {
    await worldCall(path, body);
    if (done) toast(done);
  } catch (error) {
    toast(translateMessage(error?.message ?? String(error)), true);
    renderWorld(true);
  }
}
const LEAGUE_GOING = { sprint: "Sprint · 1.200 m", mile: "Milha · 1.600 m", classic: "Clássico · 2.000 m", flying: "Largada lançada · 1.000 m", yielding: "Pista macia · 2.200 m", staying: "Fundo · 2.800 m", heavy: "Pista pesada · 2.000 m" };
/**
 * The races the players make for themselves (server/custom.mjs), on the League's screen: the ones
 * open to join, the form that makes one, and the last that were run. The page decides nothing: it
 * offers what the rules sent with the list allow, and the server answers.
 */
function renderRaces(w) {
  const R = w.races;
  const l = w.league;
  if (!R || !l) return "";
  const rules = R.rules;
  const classOfHorse = (id) => l.classes?.[id] ?? null;
  // her horses that may run today: registered, stall paid, at the League, with a class
  const ready = w.registered.filter((r) => r.active && !r.atFoot && classOfHorse(r.horseId) && w.career?.[r.horseId]?.away);
  const busy = new Set([...l.upcoming.map((m) => m.mine), ...R.open.map((r) => r.mine)].filter(Boolean));
  const free = ready.filter((r) => !busy.has(r.horseId));
  const PRIZE_NAME = { all: "tudo para o vencedor", two: "dois primeiros", three: "três primeiros", four: "quatro primeiros" };
  const sharesText = (key) => (rules.prizes?.[key] ?? []).map((x) => nf(Math.round(x * 100))).join(" / ");
  const prizeText = (key) => (key === "all" ? "prêmio todo para o vencedor" : `prêmio ${sharesText(key)} para os ${PRIZE_NAME[key] ?? key}`);
  const kindOf = (r) => (r.fee ? `inscrição de ${stud(r.fee)} · ${prizeText(r.prize)}` : "amistosa");
  const classText = (cls) => (cls === rules.any ? "qualquer classe" : `Classe ${cls}`);
  const now = Date.now();
  const card = (r) => {
    const fit = free.filter((h) => r.class === rules.any || classOfHorse(h.horseId) === r.class);
    let act = "";
    if (r.mine) {
      act = `<button class="brass" type="button" data-league-ride="${esc(r.id)}">Aguardar a largada e montar</button>` +
        (r.state === "open" && r.closesAt > now ? (r.creator ? `<button class="tiny" type="button" data-race-cancel="${esc(r.id)}">Cancelar corrida</button>` : `<button class="tiny" type="button" data-race-leave="${esc(r.id)}">Sair</button>`) : "");
    } else if (r.state === "posted") act = `<button class="tiny" type="button" data-league-ride="${esc(r.id)}">Assistir</button>`;
    else if (r.closesAt <= now) act = `<span class="hint">inscrições encerradas</span>`;
    else if (r.entered >= r.max) act = `<span class="hint">corrida lotada</span>`;
    else if (fit.length) {
      act = `<form class="league-enter race-join" data-race-join="${esc(r.id)}" novalidate>` +
        (fit.length > 1 ? `<select name="horse" aria-label="Cavalo">${fit.map((h) => `<option value="${esc(h.horseId)}">${esc(h.horse)}</option>`).join("")}</select>` : `<input type="hidden" name="horse" value="${esc(fit[0].horseId)}"><span class="league-horse">${esc(fit[0].horse)}</span>`) +
        (r.open ? "" : `<input name="pass" type="password" maxlength="32" placeholder="senha da corrida" aria-label="Senha da corrida" autocomplete="off">`) +
        `<button class="brass" type="submit">${r.fee ? `Entrar · ${esc(stud(r.fee))}` : "Entrar"}</button></form>`;
    } else act = `<span class="hint">${ready.length ? "sem cavalo seu livre para esta corrida" : "sem cavalo seu na Liga com baia paga"}</span>`;
    return `<article class="league-meeting race${r.mine ? " mine" : ""}" data-race="${esc(r.id)}"><div><h4>${esc(LEAGUE_GOING[r.going] ?? r.going)} · ${esc(classText(r.class))}</h4>` +
      `<p class="world-meta">criada por ${esc(r.by)}${r.creator ? " (você)" : ""} · ${r.state === "posted" ? "na largada" : `largada em <span class="countdown" data-closes="${r.startsAt}" role="timer">${remaining(r.startsAt)}</span>`} · ` +
      `${nf(r.entered)} de ${nf(r.max)} inscritos, mínimo de ${nf(r.min)} · ${esc(kindOf(r))} · ${r.open ? "aberta" : "fechada, com senha"}</p>` +
      `<p class="world-meta race-runners">${r.runners.map((x) => `${esc(x.horse)} <span class="hint">(${x.mine ? "seu" : esc(x.stable)})</span>`).join(" · ")}</p></div>` +
      `<div class="league-act">${act}</div></article>`;
  };
  const mineOpen = R.open.some((r) => r.creator);
  const form = mineOpen
    ? `<p class="hint">Você já tem uma corrida aberta. Quando ela for corrida ou cancelada, pode criar outra.</p>`
    : !free.length
      ? `<p class="hint" id="race-none">${ready.length ? "Seus cavalos na Liga já estão inscritos em outra corrida." : "Para criar ou entrar numa corrida você precisa de um cavalo registrado, com baia paga, na Liga."}</p>`
      : `<form class="world-form race-create" id="race-create" novalidate>` +
        `<label>Cavalo <select name="horse">${free.map((h) => `<option value="${esc(h.horseId)}">${esc(h.horse)} · Classe ${esc(classOfHorse(h.horseId))}</option>`).join("")}</select></label>` +
        `<label>Pista <select name="going">${rules.goings.map((g) => `<option value="${esc(g)}">${esc(LEAGUE_GOING[g] ?? g)}</option>`).join("")}</select></label>` +
        `<label>Quem pode correr <select name="cls"><option value="own">só a classe do meu cavalo</option><option value="${esc(rules.any)}">qualquer classe</option></select></label>` +
        `<label>Mínimo de cavalos <input name="min" type="number" inputmode="numeric" min="${rules.minRunners}" max="${rules.maxRunners}" value="${rules.minRunners}"></label>` +
        `<label>Máximo de cavalos <input name="max" type="number" inputmode="numeric" min="${rules.minRunners}" max="${rules.maxRunners}" value="${rules.maxRunners}"></label>` +
        `<label>Tipo <select name="kind"><option value="friendly">amistosa, sem inscrição</option><option value="fee">com inscrição em $STUD</option></select></label>` +
        `<label>Inscrição ($STUD) <input name="fee" type="number" inputmode="numeric" min="${rules.fee.min}" max="${rules.fee.max}" value="50"></label>` +
        `<label>Prêmio (com inscrição) <select name="prize">${Object.keys(rules.prizes ?? {}).map((k) => `<option value="${esc(k)}"${k === rules.prizeDefault ? " selected" : ""}>${k === "all" ? "tudo para o vencedor" : `${esc(sharesText(k))} · ${esc(PRIZE_NAME[k] ?? k)}`}</option>`).join("")}</select></label>` +
        `<label>Sala <select name="room"><option value="open">aberta a qualquer jogador</option><option value="closed">fechada, com senha</option></select></label>` +
        `<label>Senha <input name="pass" type="text" maxlength="32" placeholder="só para sala fechada" autocomplete="off"></label>` +
        `<label>Largada em <select name="minutes">${rules.minutes.map((m) => `<option value="${m}"${m === 10 ? " selected" : ""}>${nf(m)} minutos</option>`).join("")}</select></label>` +
        `<button class="brass" type="submit">Criar corrida</button></form>`;
  const result = (r) => (r.state === "void"
    ? `<article class="league-result"><h4>${esc(LEAGUE_GOING[r.going] ?? r.going)} · ${esc(classText(r.class))}</h4><p class="hint">${r.why === "short" ? `Não chegou ao mínimo de ${nf(r.min)} cavalos: não foi corrida${r.fee ? ", e as inscrições foram devolvidas" : ""}.` : r.why === "cancelled" ? `Cancelada por quem criou${r.fee ? "; as inscrições foram devolvidas" : ""}.` : `Não foi corrida${r.fee ? "; as inscrições foram devolvidas" : ""}.`}</p></article>`
    : `<article class="league-result"><h4>${esc(LEAGUE_GOING[r.going] ?? r.going)} · ${esc(classText(r.class))} · ${esc(kindOf(r))}</h4><ol>` +
      (r.result?.order ?? []).slice(0, 4).map((row) => `<li class="${row.mine ? "mine" : ""}"><b>${esc(row.name)}</b> <span>${esc(row.stable)}</span> <em>${row.prize ? esc(stud(row.prize)) : "—"}</em></li>`).join("") + `</ol></article>`);
  return `<h3>Corridas de jogadores</h3>` +
    `<p class="world-note">Qualquer jogador monta uma corrida e os outros entram: você escolhe a pista, quem pode correr, o mínimo e o máximo de cavalos, se a sala é aberta ou fechada com senha, e se é amistosa ou com inscrição. Só correm os cavalos dos jogadores; a casa não completa o campo.</p>` +
    `<p class="world-note">A amistosa não custa nada e não gasta largada da carreira do cavalo. A corrida com inscrição divide as inscrições como a Liga (${nf(rules.split.purse * 100)}% viram prêmio, ${nf(rules.split.burned * 100)}% são queimados, ${nf(rules.split.treasury * 100)}% vão para a tesouraria) e conta como uma largada. Quem cria escolhe como o prêmio é dividido: tudo para o vencedor, ou entre os dois, três ou quatro primeiros; se correrem menos cavalos do que lugares premiados, o que sobra fica com o vencedor. Nenhuma das duas pontua na tabela do mês nem dá troféu. Sem o mínimo de cavalos no fechamento das inscrições, a corrida não acontece e toda inscrição volta.</p>` +
    `<div class="league-card races-open" id="races-open">${R.open.map(card).join("") || `<p class="hint" id="races-empty">Nenhuma corrida de jogador aberta agora.</p>`}</div>` +
    `<h4 class="race-create-title">Criar uma corrida</h4>` + form +
    (R.last.length ? `<h4 class="race-create-title">Últimas corridas de jogadores</h4><div class="league-results" id="races-last">${R.last.slice(0, 4).map(result).join("")}</div>` : "");
}
/** The league's part of the panel: the card, the last results and the month's table. */
function renderLeague(w) {
  const l = w.league;
  if (!l) return "";
  const out = new Set((w.leases?.mine ?? []).filter((row) => row.state === "taken").map((row) => row.horseId));
  const racing = (id) => { const c = w.career?.[id]; return !c || (c.away && c.left > 0); };
  const active = new Map(w.registered.filter((r) => r.active && !out.has(r.horseId) && racing(r.horseId)).map((r) => [r.horseId, r]));
  for (const row of w.leases?.riding ?? []) if (row.stallPaid && racing(row.horseId)) active.set(row.horseId, { horseId: row.horseId, horse: `${row.horse} · arrendado` });
  const busy = new Set(l.upcoming.map((m) => m.mine).filter(Boolean));
  // a stable has one horse in a slot: where she already has one, the other classes of that slot are closed to her
  const slotOf = (m) => m.slot ?? m.id;
  const mySlots = new Set(l.upcoming.filter((m) => m.mine).map(slotOf));
  const myClasses = new Set([...active.values()].map((r) => l.classes[r.horseId]).filter(Boolean));
  // every slot has a race for each class: the card shows the ones this player has something to do with
  const shown = l.upcoming.filter((m) => m.mine || (myClasses.has(m.class) && !mySlots.has(slotOf(m))) || (m.state === "posted" && m.entered > 0)).slice(0, 9);
  const traitsOf = (horseId) => (view?.horses ?? []).find((h) => h.id === horseId)?.traits ?? null;
  const meeting = (m) => {
    const fit = [...active.values()].filter((r) => l.classes[r.horseId] === m.class && !busy.has(r.horseId));
    const purse = Math.floor(m.entered * l.fee * 0.8) + l.subsidy;
    let act = "";
    if (m.mine) {
      act = `<button class="brass" type="button" data-league-ride="${esc(m.id)}">Aguardar a largada e montar</button>` +
        (m.state === "open" && m.closesAt > Date.now() ? `<button class="tiny" type="button" data-league-withdraw="${esc(m.id)}">Retirar</button>` : "");
    } else if (m.state === "posted") {
      act = `<button class="tiny" type="button" data-league-ride="${esc(m.id)}">Assistir</button>`;
    } else if (m.closesAt <= Date.now()) {
      act = `<span class="hint">inscrições encerradas</span>`;
    } else if (fit.length) {
      act = `<form class="league-enter" data-league-enter="${esc(m.id)}">` +
        (fit.length > 1 ? `<select name="horse" aria-label="Cavalo">${fit.map((r) => `<option value="${esc(r.horseId)}">${esc(r.horse)}</option>`).join("")}</select>` : `<input type="hidden" name="horse" value="${esc(fit[0].horseId)}"><span class="league-horse">${esc(fit[0].horse)}</span>`) +
        `<button class="brass" type="submit">Inscrever · ${esc(stud(l.fee))}</button></form>` +
        fit.slice(0, 3).map((r) => { const t = traitsOf(r.horseId); return t ? `<p class="league-traits"><b>${esc(String(r.horse).replace(/ · arrendado$/, ""))}</b> · <span class="world-tag type-${horseType(t)}">${horseType(t)}</span> ${esc(traitLine(t))}</p>` : ""; }).join("");
    } else {
      const taken = [...active.values()].some((r) => l.classes[r.horseId] === m.class && busy.has(r.horseId));
      act = `<span class="hint">${taken ? "seu cavalo desta classe já está inscrito em outra reunião" : "sem cavalo seu desta classe com baia paga"}</span>`;
    }
    return `<article class="league-meeting${m.mine ? " mine" : ""}" data-meeting="${esc(m.id)}"><div><h4>Classe ${esc(m.class)} · ${esc(LEAGUE_GOING[m.going] ?? m.going)}${m.divisions ? ` · divisão ${nf(m.division)} de ${nf(m.divisions)}` : ""}</h4>` +
      `<p class="world-meta">${m.state === "posted" ? "na largada" : `largada em <span class="countdown" data-closes="${m.startsAt}" role="timer">${remaining(m.startsAt)}</span>`} · ${nf(m.entered)} ${m.entered === 1 ? "inscrito" : "inscritos"} · bolsa estimada ${esc(stud(purse))}</p></div>` +
      `<div class="league-act">${act}</div></article>`;
  };
  const result = (m) =>
    `<article class="league-result"><h4>Classe ${esc(m.class)} · ${esc(LEAGUE_GOING[m.going] ?? m.going)} · bolsa ${esc(stud(m.result.purse))}</h4><ol>` +
    m.result.order.slice(0, 4).map((row) => `<li class="${row.mine ? "mine" : ""}"><b>${esc(row.name)}</b> <span>${esc(row.stable)}</span> <em>${row.prize ? esc(stud(row.prize)) : "—"}${row.mine && row.rider !== undefined ? ` · sua parte ${esc(stud(row.rider))}` : ""}</em></li>`).join("") +
    `</ol>${m.result.order.some((row) => row.mine && row.place > 4) ? `<p class="hint">O seu chegou em ${nf(m.result.order.find((row) => row.mine).place)}.º.</p>` : ""}</article>`;
  const P = l.prize;
  const monthName = (m) => { const [y, mo] = String(m).split("-"); return `${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][Number(mo) - 1] ?? mo} de ${y}`; };
  const table = l.table.length
    ? `<table aria-label="Tabela do mês"><thead><tr><th scope="col">Haras</th><th scope="col">Pontos</th>${P ? `<th scope="col">Prêmio hoje</th>` : ""}</tr></thead><tbody>${l.table.map((row) => `<tr class="${row.mine ? "mine" : ""}"><th scope="row">${esc(row.stable)}</th><td>${nf(row.points)}</td>${P ? `<td>${row.prize ? esc(stud(row.prize)) : "—"}</td>` : ""}</tr>`).join("")}</tbody></table>`
    : `<p class="hint">Ninguém pontuou neste mês ainda. Os quatro primeiros de cada reunião marcam 10, 6, 4 e 2 pontos.</p>`;
  const T = l.trophies ?? { mine: [], hall: [], horses: {} };
  const TROPHY = { firstWin: "Primeira vitória na Liga", fiveWins: "Cinco vitórias na Liga", homebred: "Cria da casa vencedora", monthChampion: "Campeão do mês", monthSecond: "Vice-campeão do mês", monthThird: "Terceiro do mês" };
  const trophyRow = (t, own) => `<li class="${t.mine || t.owned ? "mine" : ""}"><b>${esc(TROPHY[t.kind] ?? t.kind)}</b> <span>${t.month ? `${esc(monthName(t.month))} · ${nf(t.points ?? 0)} pontos` : esc(t.horse ?? "")}${own ? (t.owned && !t.mine ? ` · montado por ${esc(t.stable)}` : t.leased && t.mine ? " · arrendado" : "") : ` · ${esc(t.stable)}`}</span> <em>${new Date(t.at).toLocaleDateString("pt-BR")}</em></li>`;
  const trophies =
    `<h3>Troféus</h3>` +
    (T.mine.length
      ? `<ul class="trophy-list" id="trophies-mine" aria-label="Seus troféus">${T.mine.map((t) => trophyRow(t, true)).join("")}</ul>`
      : `<p class="hint" id="trophies-none">Nenhum troféu ainda. A primeira vitória de um cavalo na Liga, a quinta, a vitória de um potro nascido registrado e o pódio do mês ficam marcados para sempre. Troféu não vale token.</p>`) +
    (T.hall.length ? `<h4 class="trophy-hall-title">Últimos troféus da Liga</h4><ul class="trophy-list hall" id="trophies-hall" aria-label="Últimos troféus da Liga">${T.hall.map((t) => trophyRow(t, false)).join("")}</ul>` : "");
  const prize = P
    ? `<div class="month-prize" id="month-prize"><div><span class="world-eyebrow">Prêmio do mês, se fechasse agora</span><b>${esc(stud(P.pool))}</b></div>` +
      `<p class="world-note">Fecha em <span class="countdown" data-closes="${P.endsAt}" role="timer">${remaining(P.endsAt)}</span>. O prêmio é ${P.ratio === 1 ? "igual ao" : `${String(P.ratio).replace(".", ",")} vez o`} que foi queimado no mês (${esc(stud(P.burned))} até agora), com teto de ${esc(stud(P.cap))}, dividido entre ${P.places ? `os ${nf(P.places)} primeiros haras da tabela` : "todos os haras que pontuaram"}, na proporção dos pontos. É o único token novo que o jogo cria: mês sem uso não cria nada.</p></div>`
    : "";
  const last = l.last
    ? `<div class="month-last"><h4>Prêmio de ${esc(monthName(l.last.month))}: ${esc(stud(l.last.pool))}</h4>` +
      (l.last.paid.length
        ? `<ol>${l.last.paid.map((row) => `<li class="${row.mine ? "mine" : ""}" value="${row.place ?? ""}"><b>${esc(row.stable)}</b> <span>${nf(row.points)} pontos</span> <em>${esc(stud(row.amount))}</em></li>`).join("")}</ol>` + ((l.last.winners ?? 0) > l.last.paid.length ? `<p class="hint">${nf(l.last.winners)} haras receberam prêmio naquele mês.</p>` : "")
        : `<p class="hint">Ninguém pontuou naquele mês.</p>`) +
      `</div>`
    : "";
  return `<h3>Próximas reuniões</h3>` +
    `<p class="world-note">A cada ${nf(Math.round(l.every / 60_000))} minutos há uma corrida para cada classe (C, B e A), então o seu cavalo sempre tem corrida no próximo horário. Um haras inscreve um cavalo por horário. Com mais de ${nf(l.field)} inscritos numa classe, ela corre em divisões. A inscrição custa ${esc(stud(l.fee))}: 80% viram bolsa, 10% são queimados e 10% vão para a tesouraria. A bolsa de prêmios completa o prêmio, que paga os quatro primeiros (50, 25, 15 e 10%). A casa completa o campo até ${nf(l.field)} cavalos.</p>` +
    `<div class="league-card">${shown.map(meeting).join("") || `<p class="hint" id="league-none">${myClasses.size ? "Nenhuma reunião aberta para os seus cavalos neste momento." : "Você ainda não tem cavalo na Liga com baia paga. Registre um cavalo para ver as reuniões da classe dele."}</p>`}</div>` +
    (l.results.length ? `<h3>Últimos resultados</h3><div class="league-results">${l.results.map(result).join("")}</div>` : "") +
    // the races the players make come right after the platform's own, before the month's table
    renderRaces(w) +
    `<h3>Tabela de ${esc(monthName(l.month))}</h3>` + prize + table + last + trophies;
}
// the same decimal mark as every other figure of the game (the certificate alone used a comma)
const nf2 = (value) => Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** A certificate in one line: rating, class, best courses, who signed it and when. */
function certLine(cert) {
  const courses = (cert.courses ?? []).map((c) => String(LEAGUE_GOING[c.going] ?? c.going).split(" · ")[0]).join(", ");
  return `nota ${nf2(cert.value)} · Classe ${esc(cert.class)}${courses ? ` · melhores pistas: ${esc(courses)}` : ""} · ${esc(cert.haras)}, ${new Date(cert.at).toLocaleDateString("pt-BR")}`;
}
/** The ledger's first block: what the player holds, in guineas and in the League's token. */
function renderWallet(v = view) {
  const host = el("wallet");
  if (!host) return;
  const w = worldData;
  const html =
    `<div class="wallet-grid"><div><span class="world-eyebrow">Guinéus</span><b id="wallet-gns">${esc(gns(v?.stable?.guineas ?? 0))}</b>` +
    `<p class="world-note">A moeda do seu estábulo: corridas da sala, mercados, criação e manutenção. Não vira $STUD.</p></div>` +
    (w
      ? `<div><span class="world-eyebrow">$STUD de teste</span><b id="wallet-stud">${esc(stud(w.balance))}</b>` +
        `<p class="world-note">A moeda da Liga Oficial: registro, baia, inscrição e prêmio. Token de teste, sem valor. Você recebe e gasta nas telas <a href="#league">Liga</a> e <a href="#haras">Haras</a>.</p></div>`
      : "") +
    `</div>`;
  if (host.dataset.drawn !== html) { host.innerHTML = html; host.dataset.drawn = html; }
  const books = el("statement-stud");
  if (!books) return;
  const rows = w?.books ?? [];
  const net = rows.reduce((n, row) => n + row.amount, 0);
  const signedStud = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${stud(Math.abs(n))}`;
  const table = !w ? "" :
    `<h3>Liga Oficial · $STUD de teste</h3>` +
    (rows.length
      ? `<table aria-label="Extrato em $STUD"><tbody>${rows.map((row) => `<tr class="${row.amount >= 0 ? "in" : "out"}"><th scope="row">${esc(WORLD_KIND[row.kind] ?? row.kind)}</th><td>${esc(signedStud(row.amount))}</td></tr>`).join("")}</tbody>` +
        `<tfoot><tr class="${net >= 0 ? "in" : "out"}"><th scope="row">Resultado</th><td>${esc(signedStud(net))}</td></tr></tfoot></table>`
      : `<p class="hint">Nenhum movimento em $STUD ainda.</p>`) +
    // the prize pool is part of what circulates: said so, because the three figures were being added up
    `<p class="world-supply">Token de teste emitido: ${esc(stud(w.supply.minted ?? w.supply.circulating + w.supply.burned))} · queimado: ${esc(stud(w.supply.burned))} · em circulação: ${esc(stud(w.supply.circulating))}, dos quais ${esc(stud(w.supply.prizes))} na bolsa de prêmios.</p>`;
  if (books.dataset.drawn !== table) { books.innerHTML = table; books.dataset.drawn = table; }
}
/** One of the League's screens, drawn only when it changed and with the forms' choices put back. */
const worldDrawn = {};
/**
 * What a screen shows, without the figures of its clocks. A countdown is kept moving by its own
 * ticker (tickCountdowns), so "8s" turning into "3s" is not a reason to build the screen again:
 * that rebuilt the whole League panel every five seconds while a meeting was near, and it blinked.
 */
const withoutClocks = (html) => html.replace(/(<span class="countdown[^>]*>)[^<]*/g, "$1");
/**
 * First steps in the League (0.91). The room has had its "next step" since the beginning; the League,
 * the haras and the players' races had nothing, and a new player had to find the order of things alone:
 * test tokens, a registered horse, a meeting, a race of players, the wallet.
 *
 * Nothing here is kept by the server and nothing is paid for it. A step is done when the world says so
 * (and stays done on this device afterwards, since the world forgets old races); the player may put the
 * guide away and bring it back. It is drawn again only when what it says has changed.
 */
const GUIDE_KEY = "studbook:guide";
let guideDrawn = null;
const guideKey = () => `${GUIDE_KEY}:${view?.account?.id ?? view?.account?.email ?? "me"}`;
function guideKept() { try { return JSON.parse(readStore(guideKey()) || "{}") ?? {}; } catch { return {}; } }
function guideKeep(change) { const kept = { ...guideKept(), ...change }; writeStore(guideKey(), JSON.stringify(kept)); return kept; }
function guideSteps(w) {
  const l = w.league ?? {};
  const R = w.races ?? { open: [], last: [] };
  const ran = Object.values(w.career ?? {}).some((c) => c.starts > 0);
  const atLeague = w.registered.some((r) => r.active && !r.atFoot && w.career?.[r.horseId]?.away);
  const entered = (l.upcoming ?? []).some((m) => m.mine) || R.open.some((r) => r.mine);
  return [
    { key: "grant", title: `Receba ${stud(w.faucet)} de teste`, done: w.granted,
      why: "É o dinheiro da Liga. É de teste: não tem valor e não pode ser sacado.", go: "Receber", sel: "#world-grant" },
    { key: "register", title: "Registre um cavalo num haras", done: w.registered.length > 0,
      why: `Só cavalo registrado, com baia paga, corre na Liga. O registro custa ${stud(w.fees.register)} e a baia é paga por semana ao haras que você escolher. O cavalo precisa ter 2 anos ou mais.`, go: "Registrar", sel: "#world-register",
      wait: "Você precisa de um cavalo de 2 anos ou mais no seu haras e de um haras com baia livre." },
    { key: "enter", title: "Inscreva o cavalo numa reunião", done: entered || ran,
      why: "As reuniões têm hora marcada e são por classe. A inscrição é paga em $STUD e vira o prêmio de quem chega na frente.", go: "Ver as reuniões", sel: "[data-league-enter]",
      wait: atLeague ? "Não há reunião aberta para a classe do seu cavalo agora; as próximas aparecem na lista." : "Seu cavalo está a caminho da Liga. Em instantes ele pode ser inscrito." },
    { key: "run", title: "Monte a corrida ao vivo", done: ran,
      why: "Na hora da largada, abra a corrida e dê as ordens: poupar no começo e atacar no fim costuma render mais. Quem não aparece corre do mesmo jeito, sem ordens.", go: "Aguardar a largada", sel: "[data-league-ride]",
      wait: "Inscreva um cavalo primeiro; o botão para aguardar a largada aparece na reunião." },
    { key: "race", title: "Crie ou entre numa corrida de jogadores", done: R.open.some((r) => r.mine) || R.last.some((r) => (r.result?.order ?? []).some((row) => row.mine)),
      why: "Corridas que os próprios jogadores montam: você escolhe a pista, o número de cavalos, se é amistosa ou com inscrição e como o prêmio é dividido. A amistosa não custa nada.", go: "Ver as corridas", sel: "#race-create, #races-open",
      wait: "Para criar ou entrar você precisa de um cavalo na Liga que não esteja inscrito em outra corrida." },
    { key: "wallet", title: "Confira o extrato na Carteira", done: false,
      why: "Tudo o que entrou e saiu em $STUD e em guinéus fica lá, linha por linha.", go: "Abrir a Carteira", screen: "ledger", sel: "#wallet-panel" },
  ];
}
function renderGuide() {
  const panel = el("guide-panel");
  const host = el("guide");
  const back = el("guide-back");
  if (!panel || !host) return;
  const w = worldData;
  const on = Boolean(w && view?.world && view?.cloud);
  let kept = on ? guideKept() : {};
  const steps = on ? guideSteps(w) : [];
  // a step once done stays done here: the world keeps only the last few races
  const fresh = steps.filter((s) => s.done && !kept[s.key]).map((s) => [s.key, 1]);
  if (fresh.length) kept = guideKeep(Object.fromEntries(fresh));
  for (const step of steps) step.done = Boolean(step.done || kept[step.key]);
  const show = on && !kept.off;
  if (back && back.hidden !== !(on && kept.off)) back.hidden = !(on && kept.off);
  if (panel.hidden !== !show) panel.hidden = !show;
  if (!show) { guideDrawn = null; return; }
  const count = steps.filter((s) => s.done).length;
  const current = steps.find((s) => !s.done) ?? null;
  const html =
    `<div class="guide-head"><h2 id="guide-title">Primeiros passos na Liga</h2><span class="guide-count">${nf(count)} de ${nf(steps.length)}</span>` +
    `<button class="tiny" type="button" id="guide-hide">${current ? "Dispensar" : "Fechar"}</button></div>` +
    (current
      ? `<p class="hint">A Liga é o andar de cima do jogo: corridas com hora marcada, em $STUD de teste. Estes passos mostram o caminho; faça no seu tempo.</p>`
      : `<p class="guide-done">Você já fez o caminho todo. Daqui em diante: um <a href="#haras">haras</a> próprio recebe o aluguel das baias, um cavalo pode ser cedido em arrendamento, e o certificado mostra a nota dele a quem for arrendar.</p>`) +
    `<ol class="guide-steps">` + steps.map((s, i) => {
      const here = s === current;
      const there = here && s.sel ? [...document.querySelectorAll(s.sel)].length > 0 : true;
      return `<li class="guide-step${s.done ? " done" : here ? " here" : ""}" data-guide-step="${esc(s.key)}"${here ? ` aria-current="step"` : ""}>` +
        `<span class="guide-mark" aria-hidden="true">${s.done ? "✓" : nf(i + 1)}</span>` +
        `<div><b>${esc(s.title)}</b>${s.done ? ` <span class="guide-ok">feito</span>` : ""}` +
        (here ? `<p>${esc(s.why)}</p>${!there && s.wait ? `<p class="hint">${esc(s.wait)}</p>` : ""}<button class="brass" type="button" data-guide-go="${esc(s.key)}">${esc(s.go)}</button>` : "") +
        `</div></li>`;
    }).join("") + `</ol>`;
  if (html === guideDrawn && host.innerHTML) return;
  host.innerHTML = html;
  guideDrawn = html;
}
/** Take the player to where a step is done, and show the place. */
function guideGo(key) {
  const step = worldData ? guideSteps(worldData).find((s) => s.key === key) : null;
  if (!step) return;
  if (key === "wallet") guideKeep({ wallet: 1 });
  const find = () => (step.sel ? document.querySelector(step.sel) : null);
  const target = find();
  const screenOf = (node) => (node?.closest?.("#world-haras") ? "haras" : step.screen ?? "league");
  showScreen(screenOf(target));
  renderGuide();
  setTimeout(() => {
    const node = find() ?? el(step.screen === "ledger" ? "wallet-panel" : "world-panel");
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: REDUCED_MOTION ? "auto" : "smooth" });
    node.classList.add("guide-flash");
    setTimeout(() => node.classList.remove("guide-flash"), 2400);
    const focus = node.matches("button, input, select") ? node : node.querySelector("select, input, button");
    try { focus?.focus({ preventScroll: true }); } catch { /* nothing to focus */ }
  }, 320);
}
document.addEventListener("click", (event) => {
  const go = event.target.closest?.("[data-guide-go]");
  if (go) return void guideGo(go.dataset.guideGo);
  if (event.target.closest?.("#guide-hide")) { guideKeep({ off: 1 }); return void renderGuide(); }
  if (event.target.closest?.("#guide-show")) { guideKeep({ off: 0 }); renderGuide(); el("guide-panel")?.scrollIntoView({ block: "start", behavior: REDUCED_MOTION ? "auto" : "smooth" }); }
});

function paintWorld(host, html, force) {
  if (!host) return;
  const mark = withoutClocks(html);
  if (!force && mark === worldDrawn[host.id] && host.innerHTML) return;
  // a choice made in a form (which haras, which horse) outlives the redraw. Before 0.81 the
  // register form went back to the first haras every few seconds, and the player paid the wrong one.
  const kept = formChoices(host);
  host.innerHTML = html;
  worldDrawn[host.id] = mark;
  restoreChoices(host, kept, force);
}
function renderWorld(force = false) {
  const host = el("world");
  const hostHaras = el("world-haras");
  if (!host) return;
  renderWallet();
  // the screens are redrawn every few seconds, by the clock and by each look at the server. That must
  // not happen under somebody's fingers: what was being typed in a field would be lost.
  // The player's own change, or the next tick once the field is left, draws it.
  // (the guide is not under her fingers: it follows the world even while a field is in use)
  if (!force && host.innerHTML && document.activeElement?.matches?.(".world-host input, .world-host select")) return void renderGuide();
  // nor while a button is asking "confirm?": the answer would be lost with the button
  if (!force && host.innerHTML && payArmed?.button?.isConnected && payArmed.button.closest(".world-host") && payFresh(payArmed.key)) return;
  const w = worldData;
  if (!w) { for (const h of [host, hostHaras]) if (h) { h.innerHTML = `<p class="hint">Carregando a Liga…</p>`; worldDrawn[h.id] = ""; } renderGuide(); return; }
  const horses = (view?.horses ?? []).filter((h) => !h.retired);
  const registered = new Set(w.registered.map((r) => r.horseId));
  const free = horses.filter((h) => !registered.has(h.id));
  const open = w.haras.filter((h) => h.free > 0 && (h.house || h.owner));
  const mine = w.haras.filter((h) => h.mine);
  const earned = w.books.find((row) => row.kind === "rent")?.amount ?? 0;
  const earnedCare = w.books.find((row) => row.kind === "careFee")?.amount ?? 0;
  const sexOf = new Map(horses.map((h) => [h.id, h.sex]));
  const careAt = (id) => w.haras.find((h) => h.id === id)?.care ?? 0;
  const rentAt = (id) => w.haras.find((h) => h.id === id)?.rent ?? 0;
  const certAt = (id) => w.haras.find((h) => h.id === id)?.cert ?? 0;
  const earnedCert = w.books.find((row) => row.kind === "certifyFee")?.amount ?? 0;

  const wallet =
    `<div class="world-wallet"><div><span class="world-eyebrow">Seu saldo</span><b id="world-balance">${esc(stud(w.balance))}</b></div>` +
    (w.granted ? "" : `<button class="brass" type="button" id="world-grant">Receber ${esc(stud(w.faucet))} de teste</button>`) +
    `</div>` +
    `<p class="world-note">Token de teste: não tem valor, não pode ser sacado nem vendido. Serve para experimentar as regras da Liga.</p>`;

  const reg = w.registered.length
    ? `<table aria-label="Cavalos registrados"><thead><tr><th scope="col">Cavalo</th><th scope="col">Haras</th><th scope="col">Baia paga por</th><th scope="col"></th></tr></thead><tbody>` +
      w.registered.map((r) => {
        const tags = (r.born ? ` <span class="world-tag">nascido no haras</span>` : "") + (r.care ? ` <span class="world-tag care">cuidado na cruza pago</span>` : "") + (r.cert ? ` <span class="world-tag cert">certificado · nota ${nf2(r.cert.value)}</span>` : "") + (w.league?.trophies?.horses?.[r.horseId] ? ` <span class="world-tag trophy">${nf(w.league.trophies.horses[r.horseId])} ${w.league.trophies.horses[r.horseId] === 1 ? "troféu" : "troféus"}</span>` : "");
        const c = w.career?.[r.horseId];
        const where = !c || r.atFoot ? "" : c.left <= 0
          ? ` <span class="world-tag">carreira encerrada</span>`
          : c.away
            ? ` <span class="world-tag league">na Liga · ${nf(c.age)} anos · ${nf(c.left)} ${c.left === 1 ? "largada restante" : "largadas restantes"}</span>`
            : ` <span class="world-tag">${r.home ? "em casa" : r.active ? "a caminho da Liga" : "em casa: baia vencida"} · ${nf(c.left)} ${c.left === 1 ? "largada restante" : "largadas restantes"}</span>`;
        const move = c && !r.atFoot && r.active && c.left > 0
          ? ` <button class="tiny" type="button" data-league-${r.home ? "away" : "home"}="${esc(r.horseId)}">${r.home ? "Mandar para a Liga" : "Trazer para casa"}</button>` : "";
        const certify = r.active && !r.atFoot && w.league?.classes?.[r.horseId]
          ? ` <button class="tiny" type="button" data-world-certify="${esc(r.horseId)}">${r.cert ? "Novo certificado" : "Certificar"} · ${esc(stud(certAt(r.harasId)))}</button>` : "";
        const care = r.active && !r.care && sexOf.get(r.horseId) === "F"
          ? ` <button class="tiny" type="button" data-world-care="${esc(r.horseId)}">Cuidado na cruza · ${esc(stud(careAt(r.harasId)))}</button>` : "";
        return `<tr class="${r.atFoot ? "at-foot" : r.active ? "" : "lapsed"}"><th scope="row">${esc(r.horse)}${where}${tags}</th><td>${esc(r.haras)}</td><td>${r.atFoot ? "ao pé da mãe" : esc(daysLeft(r.until))}</td>` +
          `<td><button class="tiny" type="button" data-world-renew="${esc(r.horseId)}">${r.atFoot ? "Dar baia" : "Renovar"} · ${esc(stud(rentAt(r.harasId)))}</button>${move}${care}${certify}</td></tr>`;
      }).join("") +
      `</tbody></table>` +
      (w.registered.some((r) => r.cert) ? `<ul class="cert-list" aria-label="Certificados">${w.registered.filter((r) => r.cert).map((r) => `<li><b>${esc(r.horse)}</b> · ${certLine(r.cert)}</li>`).join("")}</ul>` : "") +
      `<p class="world-note">Carreira na Liga: o cavalo registrado, com baia paga, sai do tempo do seu haras. Lá ele não envelhece com as temporadas, não corre nas reuniões do haras e não custa manutenção em guinéus. A idade dele na Liga sobe um ano a cada ${nf(w.startsPerYear ?? 6)} largadas, até o limite da carreira. Em casa ele volta ao tempo do haras, e é em casa que uma égua é coberta.</p>` +
      `<p class="world-note">Certificado: o haras onde o cavalo está assina a nota, a classe e as três melhores pistas dele na data. Fica no registro e aparece para quem for arrendar o cavalo. Não muda nada no cavalo.</p>` +
      `<p class="world-note">Cuidado na cruza: pago ao haras onde a égua está, vale para o próximo potro dela. O potro nasce registrado, sem taxa de registro, e fica ao pé da mãe até você dar uma baia a ele.</p>`
    : `<p class="hint">Nenhum cavalo registrado. Só cavalo registrado, com baia paga, corre na Liga Oficial.</p>`;
  const form = free.length && open.length
    ? `<form class="world-form" id="world-register"><label>Cavalo <select name="horse">${free.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("")}</select></label>` +
      `<label>Haras <select name="haras">${open.map((h) => `<option value="${esc(h.id)}">${esc(h.name)} · ${esc(stud(h.rent))}/semana · ${nf(h.free)} ${h.free === 1 ? "baia livre" : "baias livres"}</option>`).join("")}</select></label>` +
      `<button class="brass" type="submit">Registrar · ${esc(stud(w.fees.register))} + 1ª semana</button></form>` +
      `<p class="world-note">A taxa de registro é queimada. Do aluguel, 70% vão para o dono do haras, 15% para a tesouraria do jogo, 10% são queimados e 5% vão para a bolsa de prêmios.</p>`
    : "";

  const L = w.leases ?? { market: [], riding: [], mine: [], band: { min: 20, max: 70 }, days: 7, max: 2 };
  const SEX = { F: "égua", M: "macho" };
  const about = (row) => `Classe ${esc(row.class ?? "—")}${row.age ? ` · ${nf(row.age)} anos` : ""}${SEX[row.sex] ? ` · ${SEX[row.sex]}` : ""} · na Liga: ${nf(row.record?.starts ?? 0)} ${(row.record?.starts ?? 0) === 1 ? "corrida" : "corridas"}, ${nf(row.record?.wins ?? 0)} ${(row.record?.wins ?? 0) === 1 ? "vitória" : "vitórias"}${row.trophies ? `, ${nf(row.trophies)} ${row.trophies === 1 ? "troféu" : "troféus"}` : ""}`;
  const leasedOut = new Set(L.mine.map((row) => row.horseId));
  const offerable = w.registered.filter((r) => r.active && !r.atFoot && !leasedOut.has(r.horseId) && w.league?.classes?.[r.horseId]);
  const leaseNote = `<p class="world-note">O dono cede o cavalo por ${nf(L.days)} dias; quem arrenda inscreve e monta. A inscrição e o prêmio são divididos na mesma proporção: quem fica com 40% do prêmio paga 40% da inscrição. O cavalo continua na baia do dono, que segue pagando o aluguel. Arrendar não custa nada.</p>`;
  // what the player rides, and what she may take to ride, is the League's business
  const leaseRide =
    `<h3>Arrendamento · cavalos para montar</h3>` + leaseNote +
    (L.riding.length
      ? `<ul class="lease-list" aria-label="Cavalos que você monta">${L.riding.map((row) => `<li class="lease-row riding"><div><b>${esc(row.horse)}</b> <span class="world-tag">de ${esc(row.stable)}</span><p class="world-meta">${about(row)} · sua parte: ${nf(row.share)}% do prêmio e da inscrição · ${row.stallPaid ? `por mais ${esc(daysLeft(row.until))}` : "baia vencida: o dono precisa renovar"}</p></div><button class="tiny" type="button" data-lease-end="${esc(row.horseId)}">Devolver</button></li>`).join("")}</ul>`
      : "") +
    (L.market.length
      ? `<ul class="lease-list" aria-label="Cavalos para arrendar">${L.market.map((row) => `<li class="lease-row market"><div><b>${esc(row.horse)}</b> <span class="world-tag">de ${esc(row.stable)}</span><p class="world-meta">${about(row)} · ${esc(row.haras)}</p><p class="world-meta lease-cert">${row.cert ? `Certificado: ${certLine(row.cert)}` : "sem certificado"}</p></div><button class="brass" type="button" data-lease-take="${esc(row.horseId)}">Arrendar · ${nf(row.share)}% do prêmio e da inscrição</button></li>`).join("")}</ul>`
      : `<p class="hint">Nenhum cavalo de outro haras em oferta agora.</p>`);
  // what she offers of her own is her haras's
  const leaseOwn =
    `<h3>Arrendamento · seus cavalos</h3>` + leaseNote +
    (L.mine.length
      ? `<ul class="lease-list" aria-label="Seus cavalos para arrendar">${L.mine.map((row) => `<li class="lease-row"><div><b>${esc(row.horse)}</b><p class="world-meta">${row.state === "taken" ? `montado por ${esc(row.rider)} · por mais ${esc(daysLeft(row.until))}` : "em oferta, aguardando quem monte"} · ${nf(row.share)}% do prêmio e da inscrição para quem monta, ${nf(100 - row.share)}% para você</p></div><button class="tiny" type="button" data-lease-end="${esc(row.horseId)}">${row.state === "taken" ? "Encerrar" : "Retirar oferta"}</button></li>`).join("")}</ul>`
      : "") +
    (offerable.length
      ? `<form class="world-form lease-offer" id="lease-offer" novalidate><label>Cavalo seu <select name="horse">${offerable.map((r) => `<option value="${esc(r.horseId)}">${esc(r.horse)}</option>`).join("")}</select></label>` +
        `<label class="lease-share">Parte de quem monta (%) <input name="share" type="number" inputmode="numeric" min="${L.band.min}" max="${L.band.max}" value="40"></label>` +
        `<button class="tiny" type="submit">Oferecer para arrendamento</button></form>`
      : "") +
    (!L.mine.length && !offerable.length ? `<p class="hint">Para oferecer um cavalo em arrendamento ele precisa estar registrado, com baia paga e classe na Liga.</p>` : "");

  const buyHaras = (h, label) => w.balance >= h.price
    ? `<button class="brass" type="button" data-world-buy="${esc(h.id)}">${esc(label)}</button>`
    : `<button class="brass" type="button" data-world-buy="${esc(h.id)}" disabled>${esc(label)}</button><p class="hint world-short">Faltam ${esc(stud(h.price - w.balance))} no seu saldo.</p>`;
  const card = (h) => {
    const head = `<h4>${esc(h.name)}</h4><p class="world-meta">${h.house ? "da casa" : h.owner ? `de ${esc(h.owner)}` : "à venda"} · ${nf(h.free)} de ${nf(h.stalls)} baias livres${h.wins ? ` · ${nf(h.wins)} ${h.wins === 1 ? "vitória" : "vitórias"} na Liga` : ""}</p>`;
    const rent = `<p class="world-rent"><b>${esc(stud(h.rent))}</b> por semana · cuidado na cruza <b>${esc(stud(h.care))}</b> · certificado <b>${esc(stud(h.cert))}</b></p>`;
    let foot = "";
    if (h.price) foot = buyHaras(h, `Comprar · ${stud(h.price)}`);
    if (h.mine) {
      foot =
        `<form class="world-owner" data-world-haras="${esc(h.id)}" novalidate><label>Aluguel <input name="rent" type="number" inputmode="numeric" min="${w.fees.rent.min}" max="${w.fees.rent.max}" value="${h.rent}"></label>` +
        `<label>Cuidado na cruza <input name="care" type="number" inputmode="numeric" min="${w.fees.care.min}" max="${w.fees.care.max}" value="${h.care}"></label>` +
        `<label>Certificado <input name="cert" type="number" inputmode="numeric" min="${w.fees.cert.min}" max="${w.fees.cert.max}" value="${h.cert}"></label>` +
        `<label>Nome <input name="name" type="text" maxlength="28" value="${esc(h.name)}"></label><button class="tiny" type="submit">Salvar</button></form>` +
        (h.tenants?.length
          ? `<ul class="world-tenants">${h.tenants.map((t) => `<li><b>${esc(t.horse)}</b> · ${t.own ? "seu" : esc(t.stable)} · ${esc(daysLeft(t.until))}</li>`).join("")}</ul>`
          : `<p class="hint">Nenhuma baia ocupada ainda.</p>`);
    }
    return `<article class="world-haras${h.mine ? " mine" : ""}${h.house ? " house" : ""}" data-haras="${esc(h.id)}">${head}${rent}${foot}</article>`;
  };
  const others = w.haras.filter((h) => !h.mine).sort((a, b) => Number(Boolean(b.owner)) - Number(Boolean(a.owner)) || Number(b.house) - Number(a.house));
  // ten haras for sale that differ in nothing but the number are one lot with a count, not ten cards
  const lots = new Map();
  const shown = [];
  for (const h of others) {
    if (h.owner || h.house || !h.price) { shown.push(card(h)); continue; }
    const key = [h.price, h.stalls, h.free, h.rent, h.care, h.cert].join("|");
    if (lots.has(key)) { lots.get(key).count += 1; continue; }
    const lot = { h, count: 1, at: shown.length };
    lots.set(key, lot);
    shown.push(null);
  }
  for (const lot of lots.values()) {
    const h = lot.h;
    shown[lot.at] = lot.count === 1 ? card(h)
      : `<article class="world-haras lot" data-haras="${esc(h.id)}" data-lot="${lot.count}"><h4>${nf(lot.count)} haras à venda <small>· iguais</small></h4>` +
        `<p class="world-meta">${nf(h.stalls)} baias cada · nenhum dono ainda</p>` +
        `<p class="world-rent"><b>${esc(stud(h.rent))}</b> por semana · cuidado na cruza <b>${esc(stud(h.care))}</b> · certificado <b>${esc(stud(h.cert))}</b> <span class="hint">(o dono muda depois)</span></p>` +
        buyHaras(h, `Comprar ${h.name} · ${stud(h.price)}`) + `</article>`;
  }

  const chip = `<p class="world-chip">Seu saldo: <b>${esc(stud(w.balance))}</b></p>`;
  paintWorld(host,
    wallet +
    `<h3>Seus cavalos na Liga</h3>` + reg + form +
    renderLeague(w) +
    leaseRide,
    force);
  paintWorld(hostHaras,
    chip +
    (mine.length ? `<h3>Seu haras</h3><p class="world-note">Aluguel recebido até agora: <b>${esc(stud(earned))}</b> · cuidado na cruza recebido: <b id="world-care-earned">${esc(stud(earnedCare))}</b> · certificados: <b id="world-cert-earned">${esc(stud(earnedCert))}</b>. Você define o aluguel entre ${nf(w.fees.rent.min)} e ${nf(w.fees.rent.max)} $STUD por semana e o cuidado na cruza entre ${nf(w.fees.care.min)} e ${nf(w.fees.care.max)} $STUD por potro e o certificado entre ${nf(w.fees.cert.min)} e ${nf(w.fees.cert.max)} $STUD.</p>` : "") +
    (mine.length ? `<div class="world-grid">${mine.map(card).join("")}</div>` : `<h3>Seu haras</h3><p class="hint">Você ainda não tem um haras. Quem compra um define o aluguel e os serviços, e recebe 70% de cada pagamento feito a ele.</p>`) +
    leaseOwn +
    `<h3>Todos os haras</h3><p class="world-note">Onde alojar um cavalo, e os que estão à venda. O registro e a renovação da baia ficam na tela <a href="#league">Liga</a>.</p><div class="world-grid">${shown.join("")}</div>`,
    force);
  renderGuide();
}
document.addEventListener("click", (event) => {
  const grant = event.target.closest?.("#world-grant");
  if (grant) return void worldDo(grant, "/api/world/grant", {}, "tokens de teste recebidos");
  const buy = event.target.closest?.("[data-world-buy]");
  const W = worldData;
  const feeAt = (id, what) => W?.haras.find((h) => h.id === W.registered.find((r) => r.horseId === id)?.harasId)?.[what] ?? 0;
  const sure = (button, cost) => confirmPay(button, JSON.stringify({ ...button.dataset }), cost, W?.balance ?? 0); // which button, by what it acts on: its class changes when it is armed
  if (buy) return void (sure(buy, W?.haras.find((h) => h.id === buy.dataset.worldBuy)?.price ?? 0) && worldDo(buy, "/api/world/haras/buy", { harasId: buy.dataset.worldBuy }, "haras comprado"));
  const ride = event.target.closest?.("[data-league-ride]");
  if (ride) {
    if (officialOpen) return;
    ride.disabled = true; // one press is enough: a second one used to be needed while the first was still loading
    return void rideOfficialOnline(leagueRace(ride.dataset.leagueRide)).catch((error) => {
      document.querySelectorAll(".race-stage").forEach((node) => node.remove());
      document.body.classList.remove("stage-open");
      officialOpen = false;
      toast(translateMessage(error?.message ?? String(error)), true);
    });
  }
  const out = event.target.closest?.("[data-league-withdraw]");
  if (out) return void worldDo(out, "/api/world/league/withdraw", { meetingId: out.dataset.leagueWithdraw }, "inscrição retirada e devolvida");
  const raceLeave = event.target.closest?.("[data-race-leave]");
  if (raceLeave) return void worldDo(raceLeave, "/api/world/race/leave", { raceId: raceLeave.dataset.raceLeave }, "você saiu da corrida");
  const raceCancel = event.target.closest?.("[data-race-cancel]");
  if (raceCancel) return void worldDo(raceCancel, "/api/world/race/cancel", { raceId: raceCancel.dataset.raceCancel }, "corrida cancelada");
  const leaseTake = event.target.closest?.("[data-lease-take]");
  if (leaseTake) return void worldDo(leaseTake, "/api/world/lease/take", { horseId: leaseTake.dataset.leaseTake }, "cavalo arrendado: agora é você quem inscreve e monta");
  const leaseEnd = event.target.closest?.("[data-lease-end]");
  if (leaseEnd) return void worldDo(leaseEnd, "/api/world/lease/end", { horseId: leaseEnd.dataset.leaseEnd }, "arrendamento encerrado");
  const certify = event.target.closest?.("[data-world-certify]");
  if (certify) return void (sure(certify, feeAt(certify.dataset.worldCertify, "cert")) && worldDo(certify, "/api/world/certify", { horseId: certify.dataset.worldCertify }, "certificado emitido"));
  const care = event.target.closest?.("[data-world-care]");
  if (care) return void (sure(care, feeAt(care.dataset.worldCare, "care")) && worldDo(care, "/api/world/care", { horseId: care.dataset.worldCare }, "cuidado na cruza contratado para o próximo potro"));
  const goHome = event.target.closest?.("[data-league-home]");
  if (goHome) return void worldDo(goHome, "/api/world/league/home", { horseId: goHome.dataset.leagueHome }, "cavalo trazido para casa");
  const goAway = event.target.closest?.("[data-league-away]");
  if (goAway) return void worldDo(goAway, "/api/world/league/away", { horseId: goAway.dataset.leagueAway }, "cavalo mandado para a Liga");
  const renew = event.target.closest?.("[data-world-renew]");
  if (renew) return void (sure(renew, feeAt(renew.dataset.worldRenew, "rent")) && worldDo(renew, "/api/world/renew", { horseId: renew.dataset.worldRenew }, "baia renovada por mais uma semana"));
});
document.addEventListener("submit", (event) => {
  const form = event.target;
  if (form?.id === "world-register") {
    event.preventDefault();
    const W = worldData;
    const cost = (W?.fees.register ?? 0) + (W?.haras.find((h) => h.id === form.haras.value)?.rent ?? 0);
    // the question names the horse and the haras: the key changes with either, so a changed choice asks again
    if (!confirmPay(form.querySelector("button"), `register|${form.horse.value}|${form.haras.value}`, cost, W?.balance ?? 0)) return;
    return void worldDo(form.querySelector("button"), "/api/world/register", { horseId: form.horse.value, harasId: form.haras.value }, "cavalo registrado na Liga");
  }
  if (form?.id === "lease-offer") {
    event.preventDefault();
    return void worldDo(form.querySelector("button"), "/api/world/lease/offer", { horseId: form.horse.value, share: Number(form.share.value) }, "cavalo oferecido para arrendamento");
  }
  if (form?.id === "race-create") {
    event.preventDefault();
    const W = worldData;
    const horseId = form.horse.value;
    const fee = form.kind.value === "fee" ? Number(form.fee.value) : 0;
    const body = {
      horseId, going: form.going.value,
      class: form.cls.value === "own" ? W?.league?.classes?.[horseId] : form.cls.value,
      min: Number(form.min.value), max: Number(form.max.value), fee, prize: form.prize.value,
      open: form.room.value === "open", pass: form.pass.value, minutes: Number(form.minutes.value),
    };
    if (!confirmPay(form.querySelector("button"), `race-create|${JSON.stringify(body)}`, fee, W?.balance ?? 0)) return;
    return void worldDo(form.querySelector("button"), "/api/world/race/create", body, body.open ? "corrida criada: ela aparece para todos na tela Liga" : "corrida criada: passe a senha para quem vai correr");
  }
  if (form?.dataset?.raceJoin) {
    event.preventDefault();
    const W = worldData;
    const race = W?.races?.open?.find((r) => r.id === form.dataset.raceJoin);
    const fee = race?.fee ?? 0;
    if (!confirmPay(form.querySelector("button"), `race-join|${form.dataset.raceJoin}|${form.horse.value}`, fee, W?.balance ?? 0)) return;
    return void worldDo(form.querySelector("button"), "/api/world/race/join", { raceId: form.dataset.raceJoin, horseId: form.horse.value, pass: form.pass?.value ?? "" }, "você entrou na corrida");
  }
  if (form?.dataset?.leagueEnter) {
    event.preventDefault();
    const W = worldData;
    const riding = (W?.leases?.riding ?? []).find((row) => row.horseId === form.horse.value);
    const fee = W?.league?.fee ?? 0;
    const cost = riding ? Math.ceil(fee * riding.share / 100) : fee;
    if (!confirmPay(form.querySelector("button"), `enter|${form.dataset.leagueEnter}|${form.horse.value}`, cost, W?.balance ?? 0)) return;
    return void worldDo(form.querySelector("button"), "/api/world/league/enter", { meetingId: form.dataset.leagueEnter, horseId: form.horse.value }, "cavalo inscrito na reunião");
  }
  if (form?.dataset?.worldHaras) {
    event.preventDefault();
    const id = form.dataset.worldHaras;
    const current = worldData?.haras.find((h) => h.id === id);
    const button = form.querySelector("button");
    (async () => {
      button.disabled = true;
      try {
        if (current && Number(form.rent.value) !== current.rent) await worldCall("/api/world/haras/rent", { harasId: id, rent: Number(form.rent.value) });
        if (current && Number(form.cert.value) !== current.cert) await worldCall("/api/world/haras/cert", { harasId: id, fee: Number(form.cert.value) });
        if (current && Number(form.care.value) !== current.care) await worldCall("/api/world/haras/care", { harasId: id, fee: Number(form.care.value) });
        if (current && form.name.value.trim() !== current.name) await worldCall("/api/world/haras/name", { harasId: id, name: form.name.value });
        toast("haras atualizado");
      } catch (error) {
        toast(translateMessage(error?.message ?? String(error)), true);
        renderWorld(true);
      }
    })();
  }
});

/**
 * The statement (Ledger screen): the stable's own books, as the engine keeps them. Every movement
 * of the balance is in one of these lines; this season beside the last, and the total since the
 * books were opened. Written in Portuguese, like the other newer panels.
 */
const STATEMENT_LABEL = {
  prize: "Prêmios de corrida",
  houseSale: "Cavalos vendidos à casa",
  forcedSale: "Venda forçada para pagar a manutenção",
  relief: "Dívida perdoada",
  premium: "Prêmio de criador",
  grant: "Fundos de teste",
  fee: "Inscrições em corridas",
  upkeep: "Manutenção dos cavalos",
  care: "Cuidado na cruza",
  prep: "Preparo de potro",
  certify: "Certificação",
  item: "Selaria",
  starter: "Cobertura inicial",
  marketBuy: "Compras no mercado",
  marketSale: "Vendas no mercado",
};
const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}₲ ${nf(Math.abs(n))}`;
function renderStatement(v) {
  const host = el("statement");
  if (!host) return;
  const st = v.stable?.statement;
  if (el("statement-season")) el("statement-season").textContent = nf(v.season ?? 1);
  if (!st) {
    host.innerHTML = `<p class="hint">O extrato começa no próximo movimento do seu saldo.</p>`;
    return;
  }
  const column = (title, rows, net) => {
    const lines = rows.length
      ? rows.map((row) => `<tr class="${row.amount >= 0 ? "in" : "out"}"><th scope="row">${esc(STATEMENT_LABEL[row.kind] ?? row.kind)}</th><td>${signed(row.amount)}</td></tr>`).join("")
      : `<tr><td colspan="2" class="hint">Nenhum movimento.</td></tr>`;
    return `<div class="statement-col"><h3>${esc(title)}</h3><table aria-label="${esc(title)}"><tbody>${lines}</tbody>` +
      `<tfoot><tr class="${net >= 0 ? "in" : "out"}"><th scope="row">Resultado</th><td>${signed(net)}</td></tr></tfoot></table></div>`;
  };
  host.innerHTML =
    `<div class="statement-grid">` +
    column("Esta temporada", st.now, st.nowNet) +
    (st.season > st.from ? column("Temporada anterior", st.last, st.lastNet) : "") +
    `</div>` +
    `<p class="statement-life ${st.lifeNet >= 0 ? "in" : "out"}">Desde a temporada ${nf(st.from)}: <b>${signed(st.lifeNet)}</b></p>` +
    (st.adds ? "" : `<p class="statement-warn" role="alert">O saldo não confere com o extrato. Avise o suporte.</p>`);
}

function renderFeats(v) {
  const box = el("feats");
  if (!box || !v.stable) return;
  const slots = albumSlots(v);
  const coats = new Set([...slots.keys()].map((key) => key.split("|")[0])).size;
  const firsts = v.firsts ?? {};
  const bred = v.stable.bredCount ?? 0;
  const depth = v.stable.generations ?? 0;
  const feats = [
    ["first win", "win a meeting with a horse of yours", firsts.win ? 1 : 0, 1],
    // counted from the foals actually bred: the engine's own "first foal" mark is never set
    ["first foal", "breed a foal in your own yard", bred > 0 ? 1 : 0, 1],
    ["first sale", "sell a horse or a covering", firsts.sold ? 1 : 0, 1],
    ["a stakes horse", "own a horse of stakes class", firsts.stakes ? 1 : 0, 1],
    ["breeder", "breed 5 foals", bred, 5],
    ["a yard of tradition", "breed 15 foals", bred, 15],
    ["second generation", "breed a foal out of a horse you bred", depth, 2],
    ["three generations of one line", "three generations bred in your yard", depth, 3],
    ["every coat", "have a horse of each of the 8 coats", coats, 8],
    ["half the album", "fill 16 of the 32 places", slots.size, 16],
    ["the whole album", "fill all 32 places", slots.size, 32],
  ];
  box.innerHTML = "";
  let done = 0;
  for (const [title, how, have, need] of feats) {
    const reached = have >= need;
    if (reached) done += 1;
    const item = document.createElement("div");
    item.className = "feat" + (reached ? " done" : "");
    const seal = document.createElement("span");
    seal.className = "feat-seal";
    seal.textContent = reached ? "✓" : "";
    const copy = document.createElement("div");
    const head = document.createElement("b");
    head.textContent = title;
    const sub = document.createElement("span");
    sub.textContent = how;
    copy.append(head, sub);
    const meter = document.createElement("div");
    meter.className = "feat-meter";
    meter.innerHTML = `<i style="width:${Math.min(100, Math.round((have / need) * 100))}%"></i>`;
    const tally = document.createElement("small");
    tally.setAttribute("data-no-i18n", "");
    tally.textContent = `${nf(Math.min(have, need))} / ${nf(need)}`;
    item.append(seal, copy, need > 1 ? meter : document.createElement("span"), need > 1 ? tally : document.createElement("span"));
    box.append(item);
  }
  const total = el("feats-count");
  if (total) total.textContent = `${nf(done)} / ${nf(feats.length)}`;
}

/**
 * Causal odds arrive in instalments (see fieldOdds): while a view says its odds are pending, ask
 * for the view again a moment later, and they sharpen. One timer at a time, and it stops by
 * itself once they are whole or the page is hidden.
 */
let oddsTimer = 0;
function refineOdds(v) {
  if (!v?.oddsPending || oddsTimer || document.hidden) return;
  oddsTimer = setTimeout(() => {
    oddsTimer = 0;
    // the same join the page opened with: it carries the player's id, which the offline room needs
    try { send({ type: "join", playerId: playerId() }); } catch { /* the next draw will ask again */ }
  }, 900);
}

function openHorse(horseId) {
  const horse = (view?.horses ?? []).find((h) => h.id === horseId);
  const box = el("horseview");
  const card = el("horseview-card");
  if (!horse || !box || !card) return;

  card.innerHTML = "";

  const appearance = appearanceFor(horse);
  const portrait = document.createElement("img");
  portrait.className = "hv-portrait";
  portrait.alt = "";
  paintCoat(portrait, portraitOf(horse.lineage, horse.age), appearance);
  card.append(portrait);

  const coat = document.createElement("div");
  coat.className = "hv-coat";
  coat.innerHTML = `<i class="coat-swatch" style="background:${appearance.bodyColor}"></i>`;
  const coatName = document.createElement("span");
  coatName.textContent = appearance.labelPt;
  coat.append(coatName);
  card.append(coat);

  const stamp = document.createElement("span");
  stamp.className = "stamp" + (horse.stakes ? " high" : "");
  stamp.textContent = horse.stakes ? "stakes class" : horse.band ?? "ordinary";
  card.append(stamp);

  const name = document.createElement("h3");
  name.textContent = horse.name;
  card.append(name);

  const verdict = document.createElement("p");
  verdict.className = "hint";
  verdict.textContent = horse.verdict ?? "";
  card.append(verdict);

  const facts = document.createElement("div");
  facts.className = "lines";
  const rows = [
    ["sex · age", `${horse.sex === "M" ? "colt" : "filly"} · ${nf(horse.age)}`],
    ["value", `₲ ${nf(horse.value, 2)}`],
    ["inbreeding", `${horse.fLabel ?? "—"}`],
    ["record", horse.starts ? `${nf(horse.starts)} runs · ${nf(horse.wins)} won · ${nf(horse.places)} placed` : "unraced"],
    ["upkeep", `₲ ${nf(horse.upkeep)} a season`],
    ["sire × dam", `${horse.sireName ?? "founder"} × ${horse.damName ?? "founder"}`],
  ];
  if (horse.inFoal) rows.push(["in foal", `due season ${nf(horse.inFoal.dueSeason)}`]);
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    const left = document.createElement("span");
    left.className = "k";
    left.textContent = label;
    const right = document.createElement("span");
    right.textContent = value;
    row.append(left, right);
    facts.append(row);
  }
  card.append(facts);

  if (horse.traits) {
    const bars = traitBars(horse.traits);
    bars.className += " hv-traits";
    card.append(bars);
  }

  const share = document.createElement("button");
  share.className = "brass";
  share.type = "button";
  share.style.marginTop = "0.8rem";
  share.setAttribute("data-share-card", horse.id);
  share.textContent = "official card";
  share.addEventListener("click", () => shareHorse(horse, { button: share }));
  card.append(share);

  const close = document.createElement("button");
  close.className = "tiny";
  close.style.marginTop = "0.8rem";
  close.style.marginLeft = "0.5rem";
  close.textContent = "close";
  close.addEventListener("click", () => {
    box.hidden = true;
  });
  card.append(close);

  box.hidden = false;
  close.focus();
}

function openHorse3D(horseId) {
  const horse = view?.horses?.find((h) => h.id === horseId);
  if (!horse) return toast("Select a horse first", true);
  const url = new URL("horse-3d.html", location.href);
  url.searchParams.set("horse", horse.id);
  if (!view.cloud) {
    url.searchParams.set("offline", "1");
    try { sessionStorage.setItem("studbook:3d-selection", JSON.stringify({ id: horse.id, name: horse.name, age: horse.age, sex: horse.sex, lineage: horse.lineage })); } catch {}
  }
  location.href = url.href;
}

el("open3d")?.addEventListener("click", () => openHorse3D(selectedHorse ?? view?.horses?.[0]?.id));

/** Where a value sits against the field: the same bands the engine uses for horses. */
function bandOf(value, stakes, field) {
  if (stakes) return "stakes";
  if (field?.eliteCut && value >= field.eliteCut * 0.85) return "near elite";
  if (value >= (field?.mean ?? 0)) return "above the field";
  return "below the field";
}

/**
 * A market lot as a catalogue card: the animal in its coat, a value meter against the field
 * average and the elite cut, the price, and the actions. `count` > 1 groups identical doses.
 */
function lotCard(lot, v, count) {
  const isHorse = lot.kind === "horse";
  const id = isHorse ? lot.horseId : lot.sireId;
  const lineage = isHorse ? lot.horseLineage : lot.sireLineage;
  const value = isHorse ? lot.horseValue : lot.sireValue;
  const stakes = isHorse ? lot.horseStakes : lot.sireStakes;
  const band = bandOf(value, stakes, v.field);
  const card = document.createElement("div");
  card.className = `lot mlot band-${band.replace(/ /g, "-")}` + (lot.mine ? " mine" : "") + (lot.select ? " select-lot" : "");

  // the animal, repainted in its own coat
  const stage = document.createElement("div");
  stage.className = "mlot-stage";
  const photo = document.createElement("img");
  photo.alt = "";
  photo.loading = "lazy";
  photo.decoding = "async";
  const appearance = appearanceFor({ id, lineage });
  paintCoat(photo, portraitOf(lineage, isHorse ? lot.horseAge : 4), appearance);
  stage.append(photo);
  if (count > 1) {
    const doses = document.createElement("span");
    doses.className = "mlot-count";
    doses.textContent = `${nf(count)} doses`;
    stage.append(doses);
  }
  if (band === "stakes" || band === "near elite") {
    const tag = document.createElement("span");
    tag.className = "mlot-tag";
    tag.textContent = band === "stakes" ? "stakes class" : "near elite";
    stage.append(tag);
  }
  card.append(stage);

  const head = document.createElement("div");
  head.className = "name";
  head.textContent = isHorse ? lot.horseName : lot.sireName;
  card.append(head);
  const coat = document.createElement("div");
  coat.className = "mlot-coat";
  coat.innerHTML = `<i style="background:${appearance.bodyColor}"></i>`;
  const coatText = document.createElement("span");
  coatText.textContent = appearance.labelPt;
  coat.append(coatText);
  card.append(coat);
  if (isHorse) {
    const who = document.createElement("div");
    who.className = "mlot-who";
    who.textContent = `${lot.horseSex === "M" ? "colt" : "filly"} · age ${lot.horseAge}`;
    card.append(who);
  }

  // value against the field: the elite cut sits at 80% of the bar
  const meter = document.createElement("div");
  meter.className = "mlot-meter";
  const cut = v.field?.eliteCut || Math.max(1, value);
  const scale = (n) => Math.max(0, Math.min(100, (n / (cut * 1.25)) * 100));
  meter.innerHTML =
    `<div class="mlot-bar"><i style="width:${scale(value).toFixed(1)}%"></i>` +
    `<b class="mean" style="left:${scale(v.field?.mean ?? 0).toFixed(1)}%" title="field average"></b>` +
    `<b class="cut" style="left:${scale(cut).toFixed(1)}%" title="elite cut"></b></div>`;
  const label = document.createElement("div");
  label.className = "kv";
  label.innerHTML = `<span>${isHorse ? "value" : "sire value"}</span><b>${nf(value, 2)}</b>`;
  meter.append(label);
  card.append(meter);

  const price = document.createElement("div");
  price.className = "mlot-price";
  price.innerHTML = `<b>${nf(lot.price)} ₲</b><span>${esc(lot.sellerName)} · ${isHorse ? "horse lot" : "season " + lot.vintage}${lot.age >= 1 ? " · price cut each season it sits" : ""}</span>`;
  card.append(price);

  if (lot.select) {
    const badge = document.createElement("div");
    badge.className = "select";
    badge.textContent = `select sale: the house's best stallion, this season only · ${nf(lot.price)} ₲`;
    card.append(badge);
  }
  const shownTraits = isHorse ? lot.horseTraits : lot.sireTraits;
  if (shownTraits) {
    card.append(traitBars(shownTraits));
  } else {
    const locked = document.createElement("div");
    locked.className = "hint";
    locked.textContent = `traits are certified — ${nf(v.certifyCost)} ₲ to read this card`;
    card.append(locked);
  }
  if (!isHorse && lot.sireGenotype) {
    const geno = document.createElement("div");
    geno.className = "hint";
    geno.textContent = Object.entries(lot.sireGenotype)
      .map(([locus, pair]) => `${locus}:${pair.join("")}`)
      .join(" ");
    card.append(geno);
  }
  const row = document.createElement("div");
  row.className = "row";
  if (lot.mine) {
    const withdraw = document.createElement("button");
    withdraw.className = "tiny";
    withdraw.textContent = "withdraw";
    withdraw.addEventListener("click", () => act({ type: "unlistStraw", listingId: lot.id }));
    row.append(withdraw);
  } else {
    const buy = document.createElement("button");
    buy.className = "tiny brass";
    buy.textContent = isHorse ? `buy horse ${nf(lot.price)}₲` : `buy ${nf(lot.price)}₲`;
    buy.disabled = v.stable.guineas < lot.price;
    buy.title =
      v.stable.guineas < lot.price
        ? `Costs ₲ ${nf(lot.price)} and you hold ₲ ${nf(v.stable.guineas)}.`
        : "Buy this lot.";
    payButton(buy, `lot|${lot.id}`, lot.price, v.stable.guineas, gns, () => act({ type: isHorse ? "buyHorse" : "buyStraw", listingId: lot.id }));
    row.append(buy);
    if (!isHorse && !lot.sireGenotype) {
      const certify = document.createElement("button");
      certify.className = "tiny";
      certify.textContent = "certify";
      certify.disabled = v.stable.guineas < v.certifyCost;
      certify.title =
        v.stable.guineas < v.certifyCost
          ? `Revealing a genotype costs ₲ ${nf(v.certifyCost)}.`
          : "Reveal this stallion's genotype and his hidden carriers.";
      payButton(certify, `certify|${lot.sireId}`, v.certifyCost, v.stable.guineas, gns, () => act({ type: "certify", horseId: lot.sireId }));
      row.append(certify);
    }
  }
  card.append(row);
  return card;
}

/**
 * The covering, shown: the chosen stallion in his coat beside a short read of what he brings.
 * Sits above the care choices; with no covering chosen it says where to find one.
 */
function renderSireBoard(v, host) {
  const straw = v.straws.find((entry) => entry.id === v.selectedStraw) ?? null;
  const board = document.createElement("div");
  board.className = "sireboard" + (straw ? "" : " empty");
  const stage = document.createElement("div");
  stage.className = "sireboard-stage";
  const photo = document.createElement("img");
  photo.alt = "";
  if (straw) {
    paintCoat(photo, portraitOf(straw.sireLineage, 4), appearanceFor({ id: straw.sire, lineage: straw.sireLineage }));
  } else {
    photo.src = "assets/art/plate-stallion.webp";
  }
  stage.append(photo);
  board.append(stage);
  const copy = document.createElement("div");
  copy.className = "sireboard-copy";
  const name = document.createElement("h3");
  name.textContent = straw ? straw.sireName : "no covering selected";
  copy.append(name);
  const sub = document.createElement("p");
  sub.className = "hint";
  sub.textContent = straw
    ? `collected in season ${straw.vintage}${straw.sireRetired ? " · retired" : ""}`
    : "pick one above";
  copy.append(sub);
  if (straw) {
    const band = bandOf(straw.sireValue, straw.sireStakes, v.field);
    const meter = document.createElement("div");
    meter.className = "mlot-meter";
    const cut = v.field?.eliteCut || Math.max(1, straw.sireValue);
    const scale = (n) => Math.max(0, Math.min(100, (n / (cut * 1.25)) * 100));
    meter.innerHTML =
      `<div class="mlot-bar"><i style="width:${scale(straw.sireValue).toFixed(1)}%"></i>` +
      `<b class="mean" style="left:${scale(v.field?.mean ?? 0).toFixed(1)}%" title="field average"></b>` +
      `<b class="cut" style="left:${scale(cut).toFixed(1)}%" title="elite cut"></b></div>`;
    const label = document.createElement("div");
    label.className = "kv";
    label.innerHTML = `<span>sire value</span><b>${nf(straw.sireValue, 2)}</b>`;
    meter.append(label);
    copy.append(meter);
    if (band === "stakes" || band === "near elite") {
      const tag = document.createElement("span");
      tag.className = "mlot-tag inline";
      tag.textContent = band === "stakes" ? "stakes class" : "near elite";
      copy.append(tag);
    }
  }
  board.append(copy);
  host.append(board);
}

/**
 * The mares as cards: each in her coat, facing the stallion, with what the cross would bring
 * (vigour from a new lineage, or the warning of the same one, and both parents' inbreeding)
 * and the button that covers her. The table stays in the page for small screens' sake as a
 * fallback, hidden while the cards are shown.
 */
function renderMareCards(v) {
  const body = el("mares");
  const table = body && body.closest("table");
  if (!table) return;
  const holder = table.parentElement;
  document.getElementById("mare-cards")?.remove();
  const mares = v.horses.filter((row) => row.sex === "F" && !row.retired);
  holder.hidden = mares.length > 0;
  if (!mares.length) return;
  const cards = document.createElement("div");
  cards.id = "mare-cards";
  const strawId = v.selectedStraw ?? null;
  for (const horse of mares) {
    const card = document.createElement("div");
    card.className = "mare" + (horse.inFoal ? " in-foal" : "");
    const stage = document.createElement("div");
    stage.className = "mare-stage";
    const photo = document.createElement("img");
    photo.alt = "";
    photo.loading = "lazy";
    paintCoat(photo, portraitOf(horse.lineage, horse.age), appearanceFor(horse));
    stage.append(photo);
    card.append(stage);

    const name = document.createElement("div");
    name.className = "name";
    name.textContent = horse.name;
    card.append(name);
    const meta = document.createElement("div");
    meta.className = "mare-meta";
    // separate pieces, so each is translated on its own
    for (const [i, text] of [`age ${nf(horse.age)}`, `value ${nf(horse.value, 2)}`, horse.band].entries()) {
      if (i) meta.append(document.createTextNode(" · "));
      const part = document.createElement("span");
      part.textContent = text;
      meta.append(part);
    }
    card.append(meta);

    const chips = document.createElement("div");
    chips.className = "mare-chips";
    const chip = (text, cls) => {
      const node = document.createElement("span");
      node.className = `chip ${cls}`;
      node.textContent = text;
      chips.append(node);
    };
    if (horse.inFoal) {
      chip("in foal", "gold");
    } else if (horse.pairing) {
      const p = horse.pairing;
      if (p.crossLineage) chip(`+${Math.round(p.vigour * 100)}% vigour`, "gold");
      else chip("same lineage", "warn");
      const worst = Math.max(p.sireF, p.damF);
      chip(`inbreeding ${nf(worst, 3)}`, worst > 0.2 ? "warn" : "calm");
      chip(`${nf(p.foalsLeft)} foals left`, "calm");
    } else {
      chip(horse.fLabel ?? `F ${nf(horse.f ?? 0, 3)}`, "calm");
    }
    card.append(chips);

    const breed = document.createElement("button");
    breed.className = "brass";
    breed.textContent = horse.inFoal ? "in foal" : "breed";
    breed.disabled = Boolean(horse.inFoal) || !strawId;
    breed.title = horse.inFoal
      ? "She is in foal: the foal arrives when the season turns."
      : !strawId
        ? v.straws.length
          ? "Pick a covering first."
          : "You hold no covering - take the first covering in your account, or buy one in the Stud market."
        : "Cover her: the covering is spent and the foal arrives when the season turns.";
    breed.setAttribute("data-horse-act", "breed");
    breed.setAttribute("data-horse-id", horse.id);
    card.append(breed);
    cards.append(card);
  }
  holder.parentElement.insertBefore(cards, holder);
}

/**
 * The living stable (assets/paddock-scene.js): the herd out in the paddock, each in its coat.
 * Loaded on first draw and kept between redraws, so a horse keeps walking where it was.
 */
let pasture = null;
let pastureLoading = null;
function renderPasture(herd) {
  const host = el("pasture");
  if (!host) return;
  host.hidden = !herd.length;
  const list = herd.map((horse) => ({
    id: horse.id,
    name: horse.name,
    age: horse.age,
    src: portraitOf(horse.lineage, horse.age),
    appearance: appearanceFor(horse),
    elite: Boolean(horse.stakes) || horse.band === "near elite",
  }));
  if (pasture) return pasture.set(list);
  pastureLoading ??= import("./paddock-scene.js?v=0.92.0").then(({ Paddock }) => {
    // ?pasture=dusk or ?pasture=day pins the light (previews); otherwise it follows the clock
    const pinned = new URLSearchParams(location.search).get("pasture");
    pasture = new Paddock(host, {
      reducedMotion: REDUCED_MOTION,
      dusk: pinned === "dusk" ? true : pinned === "day" ? false : undefined,
      onPick: (id) => {
        selectedHorse = id;
        openHorse(id);
        draw();
      },
    });
    pasture.start();
    return pasture;
  });
  pastureLoading.then((scene) => scene.set(list)).catch(() => { host.hidden = true; });
}

function renderGallery(v) {
  const box = el("gallery");
  if (!box) return;
  box.innerHTML = "";
  const herd = (v.horses ?? []).filter((horse) => !horse.retired).slice(0, 8);
  renderPasture(herd);
  for (const horse of herd) {
    const card = document.createElement("button");
    card.type = "button";
    const tier = horse.stakes
      ? "stakes"
      : horse.band === "near elite"
        ? "exceptional"
        : horse.band === "above the field"
          ? "promising"
          : "ordinary";
    card.className = `gcard tier-${tier}` + (horse.id === selectedHorse ? " picked" : "");
    card.setAttribute("aria-pressed", String(horse.id === selectedHorse));
    card.addEventListener("click", () => {
      selectedHorse = horse.id;
      openHorse(horse.id);
      draw();
    });
    if (tier === "stakes" || tier === "exceptional") {
      // foil: a sheen that sweeps on its own, and a light that follows the pointer with a tilt
      const shine = document.createElement("span");
      shine.className = "gshine";
      shine.setAttribute("aria-hidden", "true");
      card.append(shine);
      if (!REDUCED_MOTION) {
        card.addEventListener("pointermove", (event) => {
          const r = card.getBoundingClientRect();
          const x = (event.clientX - r.left) / r.width, y = (event.clientY - r.top) / r.height;
          card.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
          card.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
          card.style.setProperty("--rx", `${((0.5 - y) * 7).toFixed(2)}deg`);
          card.style.setProperty("--ry", `${((x - 0.5) * 9).toFixed(2)}deg`);
        });
        card.addEventListener("pointerleave", () => {
          for (const k of ["--mx", "--my", "--rx", "--ry"]) card.style.removeProperty(k);
        });
      }
    }

    const appearance = appearanceFor(horse);
    const portrait = document.createElement("span");
    portrait.className = "gportrait";
    portrait.title = appearance.labelPt;
    const photo = document.createElement("img");
    photo.alt = "";
    photo.loading = "lazy";
    paintCoat(photo, portraitOf(horse.lineage, horse.age), appearance);
    portrait.append(photo);
    const seal = document.createElement("span");
    seal.className = "gseal";
    seal.title = "Selo de demonstração do Studbook — não é certificado on-chain";
    seal.innerHTML = `<b>SB</b><small>SEAL</small>`;
    portrait.append(seal);
    card.append(portrait);

    const strip = document.createElement("span");
    strip.className = "coat-strip";
    strip.innerHTML = `<i style="background:${appearance.bodyColor}"></i>`;
    const stripText = document.createElement("span");
    stripText.textContent = appearance.labelPt;
    strip.append(stripText);
    card.append(strip);

    const pedigree = document.createElement("span");
    pedigree.className = "gped";
    pedigree.textContent = `${horse.sireName ?? "founder"} × ${horse.damName ?? "founder"} · ${horse.lineage}`;
    card.append(pedigree);

    const name = document.createElement("span");
    name.className = "gname";
    name.textContent = horse.name;
    card.append(name);

    const meta = document.createElement("span");
    meta.className = "gmeta";
    meta.textContent = `${horse.sex === "M" ? "colt" : "filly"} · age ${nf(horse.age)}${horse.inFoal ? " · in foal" : ""}`;
    card.append(meta);

    const value = document.createElement("span");
    value.className = "gval";
    value.textContent = `₲ ${nf(horse.suggestedPrice)}`;
    card.append(value);

    if (horse.verdict) {
      const verdict = document.createElement("span");
      verdict.className = "gverdict";
      verdict.textContent = horse.verdict;
      card.append(verdict);
    }
    box.append(card);
  }
  if (!herd.length) {
    const empty = document.createElement("p");
    empty.className = "hint empty-state";
    empty.textContent = "No horses in training. Buy one in the horse market, or cover a mare.";
    box.append(empty);
  }
}


/** One instruction, one button. The tutorial that never ends, fed by the engine's own advice. */
const STEP_LABEL = {
  covering: "take it",
  select: "select it",
  breed: "cover her",
  enter: "enter runners",
  run: "run the meeting",
  buy: "to the market",
  rebuild: "buy it",
};

/** A deadline said the way a person reads it. */
function remaining(closesAt) {
  const ms = Math.max(0, Number(closesAt) - Date.now());
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  if (hours >= 48) return `${Math.floor(hours / 24)} dias ${hours % 24}h`;
  return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

/** The meeting clock: brass in the last minute, a red pulse in the last fifteen seconds. */
function tickCountdowns() {
  for (const node of document.querySelectorAll(".countdown")) {
    const left = Number(node.dataset.closes) - Date.now();
    node.textContent = remaining(node.dataset.closes);
    node.classList.toggle("soon", left <= 60_000 && left > 15_000);
    node.classList.toggle("urgent", left <= 15_000);
  }
}
setInterval(tickCountdowns, 1000);

function renderNextStep(v) {
  const box = el("nextstep");
  if (!box) return;
  box.innerHTML = "";
  const step = v.nextStep;
  if (!step || !step.text) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const text = document.createElement("p");
  text.className = "nextstep-text";
  text.textContent = step.text;
  box.append(text);
  // The first ride. With a runner of their own in the field and no ride taken yet, the best
  // next thing is the live race: it is free, changes nothing, and teaches what the orders do.
  const rode = readStore(RODE_KEY) === "1";
  const inField = (v.paddock ?? []).some((row) => row.mine);
  if (!rode && inField && (v.season ?? 1) <= 2) {
    const ride = document.createElement("div");
    ride.className = "first-ride";
    const copy = document.createElement("p");
    copy.textContent = "Your horse is in the field. Ride the live race now: it is an exhibition, so nothing is at stake, and you learn what the orders do before the meeting that counts.";
    const go = document.createElement("button");
    go.type = "button";
    go.className = "brass";
    go.id = "first-ride-go";
    go.textContent = "Ride the live race";
    go.setAttribute("data-live-race", "");
    ride.append(copy, go);
    box.append(ride);
  }
  // The meeting itself can be ridden: wait for the off (online) or start it (offline demo).
  const official = officialLabel(v);
  if (official) {
    const live = document.createElement("button");
    live.type = "button";
    live.className = "brass";
    live.id = "nextstep-ride";
    live.textContent = official;
    live.setAttribute("data-ride-official", "");
    box.append(live);
  }
  // In a room the clock runs the meeting: the player gets a countdown, not a button.
  const clockRunsIt = Boolean(v.room) && step.action?.type === "advance";
  if (step.action && !clockRunsIt) {
    const go = document.createElement("button");
    go.type = "button";
    go.id = "nextstep-go";
    go.className = "brass";
    go.textContent = STEP_LABEL[step.key] ?? "do it";
    go.addEventListener("click", () => act(step.action));
    box.append(go);
  }
  if (v.room) {
    const line = document.createElement("div");
    line.className = "roomline";
    line.innerHTML =
      `<b>room ${esc(v.room.code)}</b> · ${nf(v.room.seats)} seat${v.room.seats === 1 ? "" : "s"} · ` +
      `meeting ${nf(v.room.meeting)} closes in <span class="countdown" data-closes="${v.room.closesAt}" role="timer">${remaining(v.room.closesAt)}</span>`;
    box.append(line);
    if (v.room.seats === 1) {
      const row = document.createElement("div");
      row.className = "row";
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 6;
      input.placeholder = "room code";
      input.setAttribute("aria-label", "Room code");
      const join = document.createElement("button");
      join.className = "tiny";
      join.textContent = "join a friend";
      join.addEventListener("click", async () => {
        const code = input.value.trim();
        if (!code) return;
        try {
          await socket.joinRoom(code);
        } catch (error) {
          toast(translateMessage(error?.message ?? String(error)), true);
        }
      });
      row.append(input, join);
      box.append(row);
    }
  }
  // An account that has not confirmed its address says so, once, where the eye already is.
  if (v.cloud && v.account && v.account.verified === false) {
    const line = document.createElement("div");
    line.className = "roomline";
    line.innerHTML = `<b>unverified</b> · check ${esc(v.account.email ?? "your inbox")} for a six-digit code`;
    const row = document.createElement("div");
    row.className = "row";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.maxLength = 6;
    input.placeholder = "code";
    input.setAttribute("aria-label", "Verification code");
    const confirm = document.createElement("button");
    confirm.className = "tiny";
    confirm.textContent = "verify";
    confirm.addEventListener("click", async () => {
      if (!input.value.trim()) return;
      try {
        await socket.verify(input.value.trim());
        toast("address confirmed");
      } catch (error) {
        toast(error.message, true);
      }
    });
    row.append(input, confirm);
    box.append(line, row);
  }

  if (v.seasonGoals?.length) {
    const goals = document.createElement("div");
    goals.className = "goals";
    goals.innerHTML = v.seasonGoals
      .map((goal) => `<span class="${goal.done ? "done" : ""}">${goal.done ? "✓" : "○"} ${esc(goal.text)}</span>`)
      .join("");
    box.append(goals);
  }
  const luck = (v.luck ?? []).slice(0, 5);
  if (luck.length) {
    const strip = document.createElement("div");
    strip.className = "luck";
    strip.innerHTML = luck
      .map(
        (row) =>
          `<span class="${row.hit ? "hit" : "miss"}">${esc(row.kind)} · ${nf(Math.round(row.odds * 100))}% · ${
            row.hit ? "hit" : "miss"
          }${row.detail ? ` — ${esc(row.detail)}` : ""}</span>`,
      )
      .join("");
    box.append(strip);
  }
}

function draw() {
  const v = view;
  if (!v || !v.stable) return;
  // The server owns the selection. Mirroring it here stops the card saying "selected" while the
  // breed button believes nothing is selected — the drift that made breeding do nothing.
  selectedStraw = v.selectedStraw ?? null;
  // the balance rolls to its new value, with coins on a real gain (assets/micro.js)
  bank(el("guineas"), v.stable.guineas, { format: (n) => nf(n), soundOn });
  eliteStamp(v.horses, (node) => showToast(node, 4200));
  el("season").textContent = nf(v.season);
  el("condition").textContent = v.conditionLabel ?? v.condition;
  el("condition2").textContent = v.conditionLabel ?? v.condition;
  // the old single "stakes cut" pill was replaced by the richer field pill
  if (el("cut")) el("cut").textContent = nf(v.eliteCut, 2);
  if (el("field-mean")) el("field-mean").textContent = nf(v.field.mean, 2);
  if (el("field-cut")) el("field-cut").textContent = nf(v.field.eliteCut, 2);
  if (el("field-stakes")) el("field-stakes").textContent = nf(v.field.stakesCount);
  const advice = el("advice");
  if (advice) {
    advice.hidden = !v.advice;
    advice.textContent = v.advice ?? "";
  }
  // the tab bar, with the count that makes each screen worth visiting
  const badge = (id, value) => {
    const node = el(id);
    if (node) node.textContent = value;
  };
  const horseLots = v.listings.filter((lot) => lot.kind === "horse");
  badge("badge-yard", nf(v.horses.filter((horse) => !horse.retired).length));
  badge("badge-racing", nf(v.stable.entries.length));
  badge("badge-breeding", nf(v.horses.filter((horse) => horse.sex === "F" && !horse.retired).length));
  badge("badge-studs", nf(v.straws.length));
  badge("badge-horses", nf(horseLots.length));
  badge("horse-count", nf(horseLots.length));
  if (document.body.dataset.screen !== screen) showScreen(screen);
  if (el("sound")) el("sound").textContent = `sound: ${soundOn ? "on" : "off"}`;
  renderCovering(v);
  renderFoaling(v);
  renderFoals(v);
  renderGoings(v);
  tickClock();
  renderPlayers(v);
  renderShop(v);
  renderRanking(v);
  renderGallery(v);
  renderNextStep(v);
  renderWorldMarket();
  renderTokens(); // offline too: the section says what it is, instead of standing empty
  renderAlbum(v);
  renderFeats(v);
  renderStatement(v);
  renderWallet(v);
  worldTick(v);
  recapTick(v);
  refineOdds(v);
  maybeReveal(v);
  el("entry-fee").textContent = nf(v.entryFee);
  const advanceButton = el("advance");
  if (advanceButton) advanceButton.dataset.run = "1";
  renderOfficialButton(v);
  if (advanceButton) advanceButton.textContent = `Run meeting ${nf(v.round ?? 1)} of ${nf(v.meetingsPerSeason ?? 1)}`;
  el("herd-count").textContent = nf(v.horses.filter((h) => !h.retired).length);
  el("straw-count").textContent = v.strawStorage ? `${nf(v.straws.length)} of ${nf(v.strawStorage)}` : nf(v.straws.length);
  el("listing-count").textContent = nf(v.listings.length);

  // herd rows: built once, drawn by the Yard and by the Breeding screen's mares
  function herdRow(horse) {
    const tr = document.createElement("tr");
    const entered = v.stable.entries.includes(horse.id);
    tr.className = (entered ? "entered" : "") + (horse.id === selectedHorse ? " selected" : "");

    const name = document.createElement("td");
    const nameline = document.createElement("div");
    nameline.className = "nameline";
    nameline.append(horseArt(horse.lineage, horse.age));
    const coat = document.createElement("span");
    coat.className = "coat-inline";
    coat.innerHTML = coatSvg(appearanceFor(horse));
    coat.title = appearanceFor(horse).label;
    nameline.append(coat);
    const nameSpan = document.createElement("span");
    nameSpan.className = "name";
    nameSpan.textContent = horse.name;
    nameline.append(nameSpan);
    name.append(nameline);
    if (horse.inFoal) {
      const dueLine = document.createElement("div");
      dueLine.className = "pairing";
      dueLine.textContent = `in foal to ${horse.inFoal.sireName} — due ${
        horse.inFoal.seasonsLeft <= 1 ? "next season" : `in ${horse.inFoal.seasonsLeft} seasons`
      }`;
      name.append(dueLine);
      if (horse.inFoal.fate) name.append(fateTag(horse.inFoal.fate, horse.inFoal.fateNote));
    }
    if (horse.sireName || horse.damName) {
      const lineageLine = document.createElement("div");
      lineageLine.className = "lineage";
      lineageLine.textContent = `by ${horse.sireName ?? "unknown"} out of ${horse.damName ?? "unknown"}${horse.bornTier ? ` · landed ${horse.bornTier}` : ""}`;
      name.append(lineageLine);
    }
    if (horse.pairing && !horse.inFoal) {
      const pair = document.createElement("div");
      const risky = horse.pairing.sameLineage || Math.max(horse.pairing.sireF, horse.pairing.damF) > 0.2;
      pair.className = "pairing" + (risky ? " risk" : "");
      pair.textContent =
        `with ${horse.pairing.sireName}: ${horse.pairing.crossLineage ? "cross lineage +" + Math.round(horse.pairing.vigour * 100) + "% vigour" : "same lineage, no vigour"}` +
        ` · inbreeding: sire ${nf(horse.pairing.sireF, 3)}, mare ${nf(horse.pairing.damF, 3)}` +
        ` · ${horse.pairing.foalsLeft} foals left`;
      name.append(pair);
    }
    if (horse.stakes) {
      const tag = document.createElement("span");
      tag.className = "tag stakes";
      tag.textContent = "stakes";
      name.append(tag);
    }
    if (horse.retired) {
      const tag = document.createElement("span");
      tag.className = "tag retired";
      tag.textContent = "retired";
      name.append(tag);
    }

    const sex = document.createElement("td");
    sex.className = "hide-sm";
    sex.textContent = horse.sex === "M" ? "colt" : "filly";

    const age = document.createElement("td");
    age.textContent = nf(horse.age);

    const value = document.createElement("td");
    value.className = "num";
    value.textContent = nf(horse.value, 2);
    const band = document.createElement("span");
    band.className = "band" + (horse.band === "stakes" ? " stakes" : "");
    band.textContent = horse.band;
    value.append(band);

    const f = document.createElement("td");
    f.className = "hide-sm num";
    f.textContent = nf(horse.f, 3);
    const fLabel = document.createElement("span");
    fLabel.className = "band";
    fLabel.textContent = horse.fLabel;
    f.append(fLabel);

    const form = document.createElement("td");
    form.className = "hide-sm";
    form.append(traitBars(horse.traits));

    const upkeep = document.createElement("td");
    upkeep.className = "num";
    upkeep.textContent = nf(horse.upkeep);

    const buttons = document.createElement("td");
    const row = document.createElement("div");
    row.className = "row";
    if (!horse.retired) {
      const enter = document.createElement("button");
      enter.className = "tiny" + (entered ? " brass" : "");
      enter.textContent = entered ? "entered" : "enter";
      enter.disabled = horse.age < 2;
      enter.title = entered
        ? "Withdraw from this meeting."
        : horse.age < 2
          ? "Too young to race: horses run from two."
          : "Enter this meeting.";
      enter.addEventListener("click", () => {
        const next = entered
          ? v.stable.entries.filter((id) => id !== horse.id)
          : [...v.stable.entries, horse.id].slice(0, 3);
        act({ type: "enter", horseIds: next });
      });
      row.append(enter);

      const breed = document.createElement("button");
      breed.className = "tiny good";
      breed.textContent = "breed";
      const filly = horse.sex === "F" && horse.age < 2;
      breed.disabled = horse.sex !== "F" || !selectedStraw || Boolean(horse.inFoal) || filly;
      // A dead button with no reason is the worst kind of dead end: it is the one thing a
      // new stable will click first, holding no covering at all.
      breed.title =
        horse.sex !== "F"
          ? "Only a mare can be covered."
          : filly
            ? "Too young to be covered: a filly breeds from two."
          : horse.inFoal
            ? "She is in foal: the foal arrives when the season turns."
            : !selectedStraw
              ? v.straws.length
                ? "Pick a covering above, then breed her."
                : "You hold no covering — take the first covering in your account, or buy one in the Stud market."
              : "Cover her: the covering is spent and the foal arrives when the season turns.";
      breed.dataset.breed = horse.id;
      breed.addEventListener("click", () => {
        const strawId = selectedStraw ?? view?.selectedStraw ?? null;
        if (!strawId) return toast("pick a covering first", true);
        act({ type: "breed", mareId: horse.id, strawId, care: careChoice });
      });
      row.append(breed);

      const sell = document.createElement("button");
      sell.className = "tiny bad";
      sell.textContent = horse.soulbound ? "soulbound" : "sell";
      sell.disabled = Boolean(horse.soulbound);
      sell.title = horse.soulbound
        ? "A gift horse: she can never be sold or consigned, but her foals can."
        : "Sell to the house at once.";
      sell.addEventListener("click", () => confirmSale(sell, horse));
      row.append(sell);

      const consign = document.createElement("button");
      consign.className = "tiny";
      consign.textContent = "consign";
      consign.disabled = v.horses.length <= 1 || Boolean(horse.soulbound);
      consign.title = horse.soulbound
        ? "Soulbound: she cannot be consigned, but her foals can."
        : v.horses.length <= 1
          ? "This is your last horse: sell or breed another before consigning her."
          : "Offer her in the ring at your price.";
      consign.addEventListener("click", () =>
        act({
          type: "listHorse",
          horseId: horse.id,
          price: Math.max(25, horse.suggestedPrice ?? 100),
        }),
      );
      row.append(consign);
    }
    buttons.append(row);

    tr.append(name, sex, age, value, f, form, upkeep, buttons);
    return tr;
  }

  // herd
  const herd = el("herd");
  if (herd) {
    herd.innerHTML = "";
    for (const horse of v.horses) herd.append(herdRow(horse));
  }
  renderOpening(v);
  renderYardCards(v);
  renderSeasonReport(v);
  renderFirsts(v);

  // the breeding screen shows only the mares, each carrying the pairing line the
  // rules sent for the covering currently selected
  const mares = el("mares");
  if (mares) {
    mares.innerHTML = "";
    for (const horse of v.horses.filter((row) => row.sex === "F" && !row.retired)) {
      mares.append(herdRow(horse));
    }
  }
  renderMareCards(v);

  // the racing screen: who is running, and the instruction each one carries
  const entries = el("race-entries");
  if (entries) {
    entries.innerHTML = "";
    const running = v.stable.entries
      .map((id) => v.horses.find((horse) => horse.id === id))
      .filter(Boolean);
    if (!running.length) {
      const empty = document.createElement("p");
      empty.className = "hint empty-state";
      empty.textContent = "No runners entered. Pick up to three on the Yard screen — the enter button sits on each row.";
      entries.append(empty);
    }
    for (const horse of running) {
      const card = document.createElement("div");
      card.className = "entry";
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = `${horse.name} · value ${nf(horse.value, 2)} · ${horse.band}`;
      card.append(who);
      const group = document.createElement("div");
      group.className = "tactic";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", `Instruction for ${horse.name}`);
      for (const tactic of ["push", "steady", "hold"]) {
        const button = document.createElement("button");
        button.className = "tiny" + (horse.tactic === tactic ? " brass" : "");
        button.textContent = tactic;
        if (tactic !== "steady" && horse.tacticFit) {
          const fit = horse.tacticFit[tactic];
          const note = document.createElement("span");
          note.className = "fit";
          note.textContent = ` ${fit > 0 ? "+" : ""}${nf(fit, 2)}`;
          button.append(note);
        }
        button.title =
          tactic === "push"
            ? "Go early: rewards a fast horse in a race that rewards speed"
            : tactic === "hold"
              ? "Save for the finish: rewards a stayer in a race that rewards stamina"
              : "Run plain, no instruction";
        button.addEventListener("click", () => act({ type: "setTactic", horseId: horse.id, tactic }));
        group.append(button);
      }
      card.append(group);
      entries.append(card);
    }
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = `Entries are open for meeting ${nf(v.round ?? 1)} of ${nf(v.meetingsPerSeason ?? 1)}. ${v.room || v.cloud ? "Add or swap runners before the server deadline — the meeting runs automatically." : "Add or swap runners as long as you like — they run when you run the meeting."} ${v.goingNote}`;
    entries.append(note);

    const when = document.createElement("div");
    when.className = "row";
    // Manual entry windows exist only in offline games; the server owns online deadlines.
    when.hidden = Boolean(v.room || v.cloud);
    when.style.marginTop = "0.4rem";
    const openWindow = document.createElement("button");
    openWindow.className = "tiny";
    openWindow.textContent = `Put entries on a ${nf(v.windowSeconds ?? 90)}s clock`;
    openWindow.disabled = Boolean(v.clock && v.clock.open);
    openWindow.title =
      v.clock && v.clock.open
        ? "The entries are already on the clock."
        : `Entries close by themselves after ${nf(v.windowSeconds ?? 90)} seconds.`;
    openWindow.addEventListener("click", () => send({ type: "clock", seconds: v.windowSeconds ?? 90 }));
    when.append(openWindow);
    const countdown = document.createElement("span");
    countdown.className = "hint";
    countdown.id = "clock-count";
    countdown.textContent =
      v.clock && v.clock.open
        ? "entries are on the clock"
        : "or just run the meeting when you are ready";
    when.append(countdown);
    entries.append(when);
  }

  // straws
  const straws = el("straws");
  straws.innerHTML = "";
  if (v.strawStorage && v.straws.length >= v.strawStorage) {
    const warn = document.createElement("p");
    warn.className = "hint";
    warn.textContent = `Barn full at ${nf(v.strawStorage)}. When the season turns the oldest coverings leave for the market at the floor — sell or use some first, and an elite covering is never the one dropped.`;
    straws.append(warn);
  }
  if (!v.straws.length) {
    const empty = document.createElement("p");
    empty.className = "hint empty-state";
    // A yard with no covering cannot grow at all: it can cover no mare and it breeds no
    // foal. So the empty state names the next step, where it is and what it costs.
    const starter =
      v.starterOffer && v.starterOffer.available
        ? `the first covering in your account at ₲ ${nf(v.starterOffer.price)}`
        : null;
    empty.textContent =
      "No coverings held — without one no mare can be covered and the yard cannot grow. " +
      (starter
        ? `Start with ${starter}, or buy a rival's covering from the Stud market.`
        : "Buy a rival's covering from the Stud market.");
    straws.append(empty);
  }
  for (const straw of v.straws.slice(0, 24)) {
    const card = document.createElement("div");
    card.className = "lot" + (straw.id === (v.selectedStraw ?? selectedStraw) ? " mine" : "");
    // The card itself is the target. Clicking it looked like it should pick the covering and
    // did nothing, so a player had to hunt for a small button inside it. It lives at the card's
    // own declaration, which also keeps it out of the next element's block.
    card.style.cursor = "pointer";
    card.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      const current = v.selectedStraw ?? selectedStraw;
      selectedStraw = straw.id === current ? null : straw.id;
      act({ type: "selectStraw", strawId: selectedStraw });
      draw();
    });
    const head = document.createElement("div");
    head.className = "name";
    head.textContent = straw.sireName;
    card.append(head);
    const meta = document.createElement("div");
    meta.className = "kv";
    meta.innerHTML = `<span>sire value</span><b>${nf(straw.sireValue, 2)}</b>`;
    card.append(meta);
    const meta2 = document.createElement("div");
    meta2.className = "kv";
    meta2.innerHTML = `<span>collected in season ${straw.vintage}</span><b>${straw.sireStakes ? "stakes winner" : "—"}</b>`;
    card.append(meta2);
    if (straw.elite) {
      const tag = document.createElement("div");
      tag.className = "select";
      tag.textContent = "elite covering — the house's best stallion, sold once a season";
      card.append(tag);
    }
    const row = document.createElement("div");
    row.className = "row";
    const select = document.createElement("button");
    select.className = "tiny" + (straw.id === selectedStraw ? " brass" : "");
    select.textContent = straw.id === selectedStraw ? "selected" : "select";
    select.addEventListener("click", () => {
      const current = v.selectedStraw ?? selectedStraw;
      selectedStraw = straw.id === current ? null : straw.id;
      // the rules need the selection too: the pairing preview on each mare comes
      // from the server, which is the only place that knows the pedigree
      act({ type: "selectStraw", strawId: selectedStraw });
      draw();
    });
    row.append(select);
    const list = document.createElement("button");
    list.className = "tiny";
    list.textContent = `list ${nf(Math.max(25, straw.suggestedValue))}₲`;
    list.addEventListener("click", () =>
      act({ type: "listStraw", strawId: straw.id, price: Math.max(25, straw.suggestedValue) }),
    );
    row.append(list);
    const cheap = document.createElement("button");
    cheap.className = "tiny";
    cheap.textContent = "quick 60%";
    cheap.addEventListener("click", () =>
      act({
        type: "listStraw",
        strawId: straw.id,
        price: Math.max(20, Math.round((straw.suggestedValue ?? 40) * 0.6)),
      }),
    );
    row.append(cheap);
    card.append(row);
    straws.append(card);
  }

  // the two markets sit on their own screens, split by what the lot actually is
  const studLots = v.listings.filter((lot) => lot.kind !== "horse");
  const horseMarket = v.listings.filter((lot) => lot.kind === "horse");
  const listings = el("listings");
  if (listings) {
    listings.innerHTML = "";
    if (!studLots.length) {
      const empty = document.createElement("p");
      empty.className = "hint empty-state";
      empty.textContent = "The catalogue is empty right now — rivals list coverings each season.";
      listings.append(empty);
    }
  }
  const horseCards = el("horse-lots");
  if (horseCards) {
    horseCards.innerHTML = "";
    if (!horseMarket.length) {
      const empty = document.createElement("p");
      empty.className = "hint empty-state";
      empty.textContent =
        "No horses in the ring. Rivals consign each season, and you can consign your own from the Yard.";
      horseCards.append(empty);
    }
  }
  // Identical coverings (same stallion, seller and price) are one card with a dose count: five
  // copies of the same lot said nothing a number cannot.
  const groups = new Map();
  const studsShown = marketPick("studs", studLots, v);
  const horsesShown = marketPick("horses", horseMarket, v);
  marketFilterBar("studs", studLots, studsShown.length);
  marketFilterBar("horses", horseMarket, horsesShown.length);
  for (const [box, all, shown] of [[listings, studLots, studsShown], [horseCards, horseMarket, horsesShown]]) {
    if (box && all.length && !shown.length) {
      const none = document.createElement("p");
      none.className = "hint empty-state";
      none.dataset.noI18n = "";
      none.textContent = "Nenhum lote com esses filtros. Use “limpar” para ver todos.";
      box.append(none);
    }
  }
  for (const lot of studsShown) {
    const key = [lot.sireId, lot.seller, lot.price, lot.select, lot.mine, lot.vintage].join("|");
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { lot, count: 1 });
  }
  for (const { lot, count } of [...groups.values()].slice(0, 30)) listings?.append(lotCard(lot, v, count));
  for (const lot of horsesShown.slice(0, 30)) horseCards?.append(lotCard(lot, v, 1));

  // Requests: the demand side of the market, where you name the genetics you want.
  const wantCount = el("want-count");
  if (wantCount) wantCount.textContent = nf(v.wants.length);
  const wants = el("wants");
  if (wants) {
    wants.innerHTML = "";
    for (const want of v.wants) {
      const card = document.createElement("div");
      card.className = "lot" + (want.mine ? " mine" : "");
      const head = document.createElement("div");
      head.className = "name";
      head.textContent = want.mine ? "your request" : want.stableName;
      card.append(head);
      const meta = document.createElement("div");
      meta.className = "kv";
      meta.innerHTML = `<span>${esc(want.lineage || "any lineage")} · open ${want.age} season(s)</span><b>${nf(want.price)} ₲</b>`;
      card.append(meta);
      if (want.mine) {
        const row = document.createElement("div");
        row.className = "row";
        const cancel = document.createElement("button");
        cancel.className = "tiny";
        cancel.textContent = "cancel";
        cancel.addEventListener("click", () => act({ type: "cancelWanted", wantId: want.id }));
        row.append(cancel);
        card.append(row);
      }
      wants.append(card);
    }
  }

  // meeting
  renderPaddock(v);
  const meeting = el("meeting");
  meeting.innerHTML = "";
  // While the off is on screen the result waits, so the start gets its own moment. The race has
  // already been decided by the rules; this only decides when the player reads it.
  if (offAt && Date.now() - offAt < OFF_MILLISECONDS) {
    theOffBlock(v);
  } else if (v.meeting) {
    const line = document.createElement("div");
    line.innerHTML = `<span class="winner">${esc(v.meeting.winner)}</span> took the ${v.meeting.condition} — pot ${nf(v.meeting.pot)} ₲ from ${nf(v.meeting.runners)} runners`;
    meeting.append(line);
    // The margin, then your own horses: the result used to name one winner and leave a player to
    // guess what happened to the rest of them.
    if (typeof v.meeting.margin === "number" && v.meeting.margin > 0) {
      const margin = document.createElement("div");
      margin.className = "hint";
      margin.textContent = `won by ${v.meeting.marginLengths ?? nf(v.meeting.margin, 2)} clear of the runner-up`;
      meeting.append(margin);
    }
    const mine = (Array.isArray(v.meeting.table) ? v.meeting.table : []).filter((row) => row.mine);
    for (const row of mine) {
      const own = document.createElement("div");
      own.className = "kv";
      const placing =
        row.place === 1 ? "won" : row.place === 2 ? "2nd" : row.place === 3 ? "3rd" : `${nf(row.place)}th`;
      own.textContent =
        `${placing} · ${row.name} — ` +
        (row.place === 1 ? `took ${nf(row.prize)} ₲` : `beaten ${row.behindLengths ?? "—"}, won ${nf(row.prize)} ₲`) +
        (row.tactic ? ` · ran ${row.tactic}` : "");
      meeting.append(own);
    }
    for (const placed of v.meeting.places) {
      const row = document.createElement("div");
      row.className = "kv";
      row.innerHTML = `<span>${placed.place}. ${esc(placed.name)} <span class="hint">(${esc(placed.stable)})</span></span><b>${esc(placed.place === 1 ? "winner" : placed.behindLengths ? `${placed.behindLengths} behind` : "—")}</b>`;
      meeting.append(row);
    }
    for (const entry of v.log.filter((row) => row.kind === "race" && row.season === v.meeting.season).slice(0, 4)) {
      const why = document.createElement("div");
      why.className = "why";
      why.textContent = entry.text;
      meeting.append(why);
    }
  } else {
    const line = document.createElement("div");
    line.className = "hint";
    line.textContent =
      "No meeting has run yet. Enter runners and run the meeting — or put the entries on a clock and it runs itself.";
    meeting.append(line);
  }

  // the race itself. The lanes are rebuilt only when the meeting changes, so an
  // animation in progress is not wiped out by a redraw.
  const track = el("track");
  if (track) {
    const replay = v.meeting && v.meeting.replay ? v.meeting.replay : null;
    if (!replay) {
      if (track.dataset.stamp !== "none") {
        track.innerHTML = "";
        const empty = document.createElement("p");
        empty.className = "hint empty-state";
        empty.textContent = "Run the season and the running appears here.";
        track.append(empty);
        track.dataset.stamp = "none";
      }
    } else {
      const lanes = replay[replay.length - 1].order;
      const stamp = `${v.meeting.season}.${v.meeting.round ?? 1}:${lanes.map((row) => row.horseId).join(",")}`;
      if (track.dataset.stamp !== stamp) {
        track.innerHTML = "";
        track.dataset.stamp = stamp;
        const mineNow = new Set(v.horses.map((horse) => horse.id));
        for (const row of lanes) {
          const lane = document.createElement("div");
          lane.className = "lane" + (mineNow.has(row.horseId) ? " mine" : "");
          lane.dataset.horse = row.horseId;
          const label = document.createElement("span");
          label.textContent = row.name;
          const rail = document.createElement("div");
          rail.className = "rail";
          const runner = document.createElement("i");
          runner.className = "runner";
          runner.append(horseArt(row.lineage));
          rail.append(runner);
          lane.append(label, rail);
          track.append(lane);
        }
      }
      playReplay(replay, false);
    }
  }

  renderAccountOnline(v);
  // the account panel: what this save is, and the tools for starting it again
  const account = el("account");
  if (account) {
    account.innerHTML = "";
    const facts = document.createElement("div");
    facts.className = "lot mine";
    facts.innerHTML =
      `<div class="name">Your stable</div>` +
      `<div class="kv"><span>guineas</span><b>₲ ${nf(v.stable.guineas)}</b></div>` +
      (v.starterOffer && v.starterOffer.available
        ? `<div class="kv"><span>first covering</span><button class="tiny" data-starter-offer ` +
          `title="A covering from the best stallion in the world, once per stable. This is what coins are for.">` +
          `take it · ₲ ${nf(v.starterOffer.price)}</button></div>`
        : v.starterOffer && v.starterOffer.taken
          ? `<div class="kv"><span>first covering</span><b>taken</b></div>`
          : "") +
      (Array.isArray(v.coinPacks) && v.coinPacks.length
        ? `<div class="kv"><span>coins</span><span>` +
          v.coinPacks
            .map(
              (entry) =>
                `<button class="tiny" data-coin-pack="${entry.pack}" ` +
                `title="Adds coins. On this build the payment is a sandbox: no money moves.">` +
                `${nf(entry.coins)}</button>`,
            )
            .join(" ") +
          `</span></div><div class="hint">Sandbox payments: no card, no chain, no charge. ` +
          `A real wallet would be asked for here and here only.</div>`
        : "") +
      `<div class="kv"><span>season</span><b>${nf(v.season)}</b></div>` +
      `<div class="kv"><span>horses</span><b>${nf(v.horses.length)}</b></div>` +
      `<div class="kv"><span>forced sales</span><b>${nf(v.stable.forcedSales)}</b></div>`;
    account.append(facts);

    const tools = document.createElement("div");
    tools.className = "lot";
    const head = document.createElement("div");
    head.className = "name";
    head.textContent = "Testing tools";
    tools.append(head);
    if (v.cloud || v.room) {
      // Online the stable is permanent: horses, balance and pedigree are kept, so there is no
      // start-over button here (the server refuses it). The demo offline keeps the tool.
      const note = document.createElement("p");
      note.className = "hint";
      note.textContent =
        "Online your stable is permanent: horses, guineas and pedigrees are kept, so there is no starting over. To replay the opening, use the offline demo. If your yard runs out of horses, the next step above names the cheapest way back in.";
      tools.append(note);
      account.append(tools);
    } else {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent =
      "For replaying the opening. Pick the bank you want to start on, then start over. Funds are a testing grant rather than an earning, and every use is written into the week, so they cannot hide inside a real balance.";
    tools.append(hint);
    if (!v.bankChoices.includes(bankChoice)) bankChoice = v.bankChoices[0];
    const labels = ["standard", "testing", "big"];
    const pickRow = document.createElement("div");
    pickRow.className = "tactic";
    v.bankChoices.forEach((choice, index) => {
      const button = document.createElement("button");
      button.className = "tiny" + (choice === bankChoice ? " brass" : "");
      button.setAttribute("aria-pressed", String(choice === bankChoice));
      button.textContent = `${labels[index] ?? ""} ${nf(choice)} ₲`.trim();
      button.addEventListener("click", () => {
        bankChoice = choice;
        writeStore(BANK_KEY, String(choice));
        draw();
      });
      pickRow.append(button);
    });
    tools.append(pickRow);

    const row = document.createElement("div");
    row.className = "row";
    const restart = document.createElement("button");
    restart.className = "tiny bad";
    restart.textContent = `start over · ${nf(bankChoice)} ₲`;
    restart.addEventListener("click", () => {
      if (!confirm(`Start the whole game again from season one with ${nf(bankChoice)} ₲? This save is replaced.`)) return;
      selectedStraw = null;
      selectedHorse = null;
      playedSeason = null;
      act({ type: "startOver", bank: bankChoice });
      toast(`starting over with ${nf(bankChoice)} ₲`);
    });
    row.append(restart);
    const grant = document.createElement("button");
    grant.className = "tiny brass";
    grant.textContent = `add ${nf(bankChoice)} ₲`;
    grant.addEventListener("click", () => act({ type: "testGrant", amount: bankChoice }));
    if (v.testGrant > 0) row.append(grant);
    tools.append(row);
    account.append(tools);
    }
  }

  // standings
  const standings = el("standings");
  standings.innerHTML = "";
  for (const horse of v.standings) {
    const tr = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = horse.name;
    if (horse.stakes) {
      const tag = document.createElement("span");
      tag.className = "tag stakes";
      tag.textContent = "stakes";
      name.append(tag);
    }
    const stable = document.createElement("td");
    stable.textContent = horse.stable;
    const value = document.createElement("td");
    value.className = "num";
    value.textContent = nf(horse.value, 2);
    tr.append(name, stable, value);
    standings.append(tr);
  }

  // rivals
  const rivals = el("rivals");
  rivals.innerHTML = "";
  for (const rival of v.rivals) {
    const tr = document.createElement("tr");
    const did = rival.lastSeason
      ? `${nf(rival.lastSeason.runs)} runs, ${nf(rival.lastSeason.wins)} won, ` +
        (rival.lastSeason.bank >= 0
          ? `₲ ${nf(rival.lastSeason.bank)} up last season`
          : `₲ ${nf(-rival.lastSeason.bank)} down last season`)
      : "no season closed yet";
    tr.innerHTML =
      `<td>${esc(rival.name)}<div class="hint">${rival.intent ?? ""} · ${did}</div></td>` +
      `<td class="num">${nf(rival.guineas)}</td><td class="num">${nf(rival.horses)}</td>` +
      `<td class="num">${nf(rival.best, 2)}</td>`;
    rivals.append(tr);
  }

  // log
  const log = el("log");
  log.innerHTML = "";
  for (const entry of v.log) {
    const li = document.createElement("li");
    li.textContent = `S${entry.season} · ${entry.text}`;
    log.append(li);
  }
}

let selectedHorse = null;

const wantButton = el("want-post");
if (wantButton) {
  wantButton.addEventListener("click", () => {
    const price = Number(el("want-price")?.value ?? 0);
    const lineage = el("want-lineage")?.value || null;
    if (!Number.isFinite(price) || price < 20) return toast("offer at least 20 GNS", true);
    act({ type: "postWanted", price, lineage });
    toast("request posted — rivals answer next season");
  });
}


const watchButton = el("watch");
const soundButton = el("sound");
if (soundButton) {
  soundButton.addEventListener("click", () => {
    soundOn = !soundOn;
    writeStore(SOUND_KEY, soundOn ? "on" : "off");
    soundButton.textContent = `sound: ${soundOn ? "on" : "off"}`;
    if (soundOn) chime(2, true);
    ambience.setEnabled(soundOn);
  });
}

const revealBox = el("reveal");
if (revealBox) {
  revealBox.addEventListener("click", (event) => {
    if (event.target === revealBox) closeReveal();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeReveal();
    if (event.key !== "Tab") return;
    // a dialog that lets Tab walk out behind it is not modal, whatever role it carries
    const box = el("reveal");
    if (!box || box.hidden) return;
    const focusable = [...box.querySelectorAll("button, input, a[href]")].filter((node) => !node.disabled);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !box.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !box.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });
}

if (watchButton) {
  watchButton.addEventListener("click", () => {
    playedSeason = null;
    if (view && view.meeting) playReplay(view.meeting.replay, true);
  });
}

/**
 * On a phone the screens are a bar at the foot of the page: four under the thumb, the others
 * behind "Mais". Eleven tabs in a strip that scrolls sideways hid most of the game.
 */
const PHONE_MAIN = ["yard", "racing", "breeding", "studs"];
function closeMore() {
  const sheet = el("more-sheet");
  if (sheet) sheet.hidden = true;
  el("tab-more")?.setAttribute("aria-expanded", "false");
}
function openMore() {
  const sheet = el("more-sheet");
  if (!sheet) return;
  sheet.replaceChildren();
  for (const tab of document.querySelectorAll(".tab")) {
    if (tab.hidden || PHONE_MAIN.includes(tab.dataset.screen)) continue;
    const item = document.createElement("button");
    item.type = "button";
    item.className = "more-item";
    item.setAttribute("role", "menuitem");
    item.dataset.go = tab.dataset.screen;
    item.textContent = (tab.childNodes[0]?.textContent ?? tab.textContent).trim();
    if (tab.getAttribute("aria-current") === "true") item.setAttribute("aria-current", "true");
    const badge = tab.querySelector(".badge");
    if (badge && badge.textContent.trim() !== "0") { const b = document.createElement("span"); b.className = "badge"; b.textContent = badge.textContent; item.append(" ", b); }
    item.addEventListener("click", () => { closeMore(); showScreen(item.dataset.go); draw(); window.scrollTo({ top: 0 }); });
    sheet.append(item);
  }
  const sound = document.createElement("button");
  sound.type = "button";
  sound.className = "more-item more-sound";
  sound.textContent = el("sound")?.textContent ?? "som";
  sound.addEventListener("click", () => { el("sound")?.click(); sound.textContent = el("sound")?.textContent ?? "som"; });
  sheet.append(sound);
  // who is signed in and the way out: on a phone they are here, not in the header, which is one line
  const who = document.querySelector(".bar .whoami");
  if (who) {
    const line = document.createElement("div");
    line.className = "more-who";
    line.dataset.noI18n = "";
    const mail = document.createElement("span");
    mail.textContent = who.querySelector(".hint")?.textContent ?? "";
    const out = document.createElement("button");
    out.type = "button";
    out.className = "tiny";
    out.id = "more-signout";
    out.textContent = "sair";
    out.addEventListener("click", () => who.querySelector("button")?.click());
    line.append(mail, out);
    sheet.append(line);
  }
  sheet.hidden = false;
  el("tab-more")?.setAttribute("aria-expanded", "true");
}
el("tab-more")?.addEventListener("click", () => (el("more-sheet")?.hidden === false ? closeMore() : openMore()));
document.addEventListener("click", (event) => {
  if (el("more-sheet")?.hidden === false && !event.target.closest?.("#more-sheet, #tab-more")) closeMore();
});
for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("phone-main", PHONE_MAIN.includes(tab.dataset.screen));

/** The digit shortcuts can be switched off (R10-40, WCAG 2.1.4): a one-key shortcut gets in the way of voice and switch input. */
const KEYS_KEY = "studbook:keys";
let keysOn = readStore(KEYS_KEY) !== "off";
function paintKeys() {
  const tabs = [...document.querySelectorAll(".tab")];
  for (const tab of tabs) { if (keysOn) tab.setAttribute("aria-keyshortcuts", String(tabs.indexOf(tab) + 1)); else tab.removeAttribute("aria-keyshortcuts"); }
  const button = el("keys");
  if (button) { button.textContent = `atalhos 1–9: ${keysOn ? "ligados" : "desligados"}`; button.setAttribute("aria-pressed", String(keysOn)); button.title = "As teclas de 1 a 9 trocam de tela. Desligue se elas atrapalham."; }
}
el("keys")?.addEventListener("click", () => { keysOn = !keysOn; writeStore(KEYS_KEY, keysOn ? "on" : "off"); paintKeys(); toast(keysOn ? "Atalhos de 1 a 9 ligados." : "Atalhos de 1 a 9 desligados."); });
paintKeys();

/**
 * Why a button is disabled (R10-39). The reason was only in `title`, which a finger never sees.
 * On a touch screen a disabled button lets the tap through (styles.css), and the tap is answered
 * here with the reason. With a mouse the tooltip stays as it was.
 */
document.addEventListener("click", (event) => {
  if (event.target.closest?.("button:not([disabled]), a, input, select, textarea, label")) return;
  const { clientX: x, clientY: y } = event;
  for (const button of document.querySelectorAll("button[disabled][title]")) {
    const box = button.getBoundingClientRect();
    if (!box.width || x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
    if (button.title.trim()) toast(button.title.trim());
    return;
  }
});

for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => {
    showScreen(tab.dataset.screen);
    draw();
  });
}

// 1..6 switch screens, and a dialog owns the keyboard while it is open.
window.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  // typing a digit into a field (a stable name, a 6-digit code, a price) is typing, not a shortcut
  const field = event.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
  if (field || event.isComposing || !keysOn) return;
  const index = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].indexOf(event.key);
  if (index < 0 || index >= SCREENS.length) return;
  const box = el("reveal");
  if (box && !box.hidden) return;
  const target = document.querySelector(`.tab[data-screen="${SCREENS[index]}"]`);
  if (!target) return;
  event.preventDefault();
  showScreen(SCREENS[index]);
  draw();
});
showScreen(screen);

/* ------------------------------------------------------------------ accounts */

/** The gate that stands in front of a cloud stable. */
/** The opening card leaves once there is something to show: a stable, or the account gate. */
function appReady() {
  if (document.body.classList.contains("ready")) return;
  document.body.classList.add("ready");
  // fade out, then leave the page for good: nothing should ever sit over the game again
  const splash = document.getElementById("splash");
  if (splash) setTimeout(() => splash.remove(), REDUCED_MOTION ? 0 : 480);
}

function accountGate(base, message = "") {
  appReady();
  document.querySelectorAll(".gate").forEach((node) => node.remove());
  const gate = document.createElement("div");
  gate.className = "gate";
  gate.setAttribute("role", "dialog");
  gate.setAttribute("aria-modal", "true");
  gate.setAttribute("aria-labelledby", "gate-title");

  const card = document.createElement("form");
  card.className = "gate-card";
  card.innerHTML =
    `<div class="gate-mark">STUD<span>BOOK</span></div>` +
    `<h2 id="gate-title">Seu estábulo. Sua história.</h2>` +
    `<p class="hint">Entre para continuar com seus cavalos e progresso salvo. ` +
    `A demonstração offline fica somente neste navegador.</p>` +
    `<label>email<input name="email" type="email" autocomplete="email" required /></label>` +
    `<label>password <small data-no-i18n>(mínimo de 8 caracteres)</small><input name="password" type="password" minlength="8" autocomplete="current-password" required /></label>` +
    `<label class="gate-stable">stable name <small>(to create a stable · optional)</small><input name="stable" type="text" maxlength="24" autocomplete="organization" /></label>` +
    `<p class="gate-error" role="alert">${esc(message)}</p>` +
    `<div class="row"><button class="good" name="login" type="submit">Entrar</button>` +
    `<button name="register" type="button">Criar estábulo</button>` +
    `<button class="tiny" name="offline" type="button">Demonstração offline</button></div>` +
    `<p class="hint"><a href="welcome.html">Página inicial</a> · <a href="horse-3d.html">Explorar prévia 3D</a></p>`;

  const say = (text) => {
    const node = card.querySelector(".gate-error");
    if (node) node.textContent = text;
  };

  const enter = async (path) => {
    const email = card.querySelector('[name="email"]').value.trim();
    const password = card.querySelector('[name="password"]').value;
    if (!email || password.length < 8) {
      say("an email and a password of at least 8 characters");
      return;
    }
    const buttons = [...card.querySelectorAll("button")];
    buttons.forEach((b) => (b.disabled = true));
    try {
      const stable = (card.querySelector('[name="stable"]')?.value ?? "").trim().replace(/\s+/g, " ");
      if (path === "/api/register" && stable && (stable.length < 2 || stable.length > 24)) {
        say("a stable name is 2 to 24 characters");
        buttons.forEach((b) => (b.disabled = false));
        return;
      }
      const out = await apiCall(base, path, { method: "POST", body: { email, password } });
      tokenStore.set(out.token);
      // a new stable starts with the name its owner chose, instead of finding the field later
      if (path === "/api/register" && stable) {
        await apiCall(base, "/api/action", { method: "POST", token: out.token, body: { action: { type: "nameStable", name: stable } } }).catch(() => {});
      }
      gate.remove();
      mountWho(out.user);
      connect(() => new CloudSocket(base, out.token));
    } catch (error) {
      say(error.message);
      buttons.forEach((b) => (b.disabled = false));
    }
  };

  card.addEventListener("submit", (event) => {
    event.preventDefault();
    enter("/api/login");
  });
  card.querySelector('[name="register"]').addEventListener("click", () => enter("/api/register"));
  card.querySelector('[name="offline"]').addEventListener("click", () => {
    gate.remove();
    cloudBase = null;
    connect();
  });

  card.querySelector('[name="forgot"]')?.addEventListener("click", () => {
    gate.remove();
    resetGate(base);
  });

  gate.append(card);
  document.body.append(gate);
  card.querySelector("input")?.focus();
}

/** Who is signed in, and the way out. */
function mountWho(user) {
  document.querySelectorAll(".whoami").forEach((node) => node.remove());
  if (!user) return;
  const pill = document.createElement("span");
  pill.className = "whoami";
  pill.innerHTML = `<span class="hint">${esc(user.email ?? "")}</span>`;
  const out = document.createElement("button");
  out.className = "tiny";
  out.textContent = "sign out";
  out.addEventListener("click", async () => {
    try {
      await cloudApi("/api/logout", { method: "POST", token: tokenStore.get() });
    } catch {
      /* the token is going away either way */
    }
    tokenStore.set(null);
    try { history.replaceState(null, "", location.pathname + location.search); } catch { /* the reload still signs out */ }
    location.reload();
  });
  pill.append(out);
  (document.querySelector(".bar") ?? document.body).append(pill);
}


/** Locked out: a code by mail, and a new password. */
function resetGate(base) {
  document.querySelectorAll(".gate").forEach((node) => node.remove());
  const gate = document.createElement("div");
  gate.className = "gate";
  gate.setAttribute("role", "dialog");
  gate.setAttribute("aria-modal", "true");
  const card = document.createElement("form");
  card.className = "gate-card";
  card.innerHTML =
    `<div class="gate-mark">STUD<span>BOOK</span></div>` +
    `<h2>Get back in</h2>` +
    `<p class="hint">Send a six-digit code to the address on the account, then choose a new password.</p>` +
    `<label>email<input name="email" type="email" autocomplete="email" required /></label>` +
    `<div class="row"><button class="tiny" name="send" type="button">send a code</button>` +
    `<span class="hint" name="sent"></span></div>` +
    `<label>code<input name="code" inputmode="numeric" maxlength="6" required /></label>` +
    `<label>new password<input name="password" type="password" minlength="8" required /></label>` +
    `<p class="gate-error" role="alert"></p>` +
    `<div class="row"><button class="good" type="submit">set the password</button>` +
    `<button class="tiny" name="back" type="button">back</button></div>`;

  const say = (text) => {
    const node = card.querySelector(".gate-error");
    if (node) node.textContent = text;
  };

  card.querySelector('[name="send"]').addEventListener("click", async () => {
    const email = card.querySelector('[name="email"]').value.trim();
    if (!email) return say("an email first");
    try {
      const out = await apiCall(base, "/api/recover", { method: "POST", body: { email } });
      card.querySelector('[name="sent"]').textContent = out.devCode
        ? `code ${out.devCode} (no mail provider in this build)`
        : "code sent";
    } catch (error) {
      say(error.message);
    }
  });

  card.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = card.querySelector('[name="email"]').value.trim();
    const code = card.querySelector('[name="code"]').value.trim();
    const password = card.querySelector('[name="password"]').value;
    try {
      const out = await apiCall(base, "/api/reset", { method: "POST", body: { email, code, password } });
      tokenStore.set(out.token);
      gate.remove();
      mountWho(out.user);
      connect(() => new CloudSocket(base, out.token));
    } catch (error) {
      say(error.message);
    }
  });

  card.querySelector('[name="back"]').addEventListener("click", () => {
    gate.remove();
    accountGate(base);
  });

  gate.append(card);
  document.body.append(gate);
  card.querySelector("input")?.focus();
}

async function start() {
  const detected = HAS_QUERY_SERVER ? SERVER_URL : await detectServer();
  const base = HAS_QUERY_SERVER ? SERVER_URL : detected;
  if (base === null) {
    connect();
    return;
  }
  serverBase = base;
  cloudBase = base;
  const token = tokenStore.get();
  if (!token) {
    accountGate(base);
    return;
  }
  try {
    const me = await apiCall(base, "/api/me", { token });
    mountWho(me.user);
    connect(() => new CloudSocket(base, token));
  } catch (error) {
    if (error.status === 401) {
      tokenStore.set(null);
      accountGate(base, "that session expired — sign in again");
    } else {
      accountGate(base, "Não foi possível carregar sua conta. Tente entrar novamente; seu progresso online não foi substituído.");
    }
  }
}


/* ------------------------------------------------------------------ diagnosis */

// A click that does nothing is the worst bug report there is. Anything that throws, here or in a
// rejected promise, is written on screen instead of into a console nobody has open.
function surfaceError(where, error) {
  const text = `${where}: ${error && error.message ? error.message : String(error)}`;
  const status = el("status");
  if (status) {
    status.textContent = text;
    status.classList.add("bad");
  }
  // a diagnostic stays long enough to be read (30 s), can be closed, and does not stack
  const node = document.createElement("div");
  node.className = "toast bad";
  const body = document.createElement("span");
  body.textContent = text;
  node.append(body);
  showToast(node, 30000);
}

// One listener for the whole document: buttons are rebuilt on every draw, and a handler bound to a
// node that has been replaced is a click that goes nowhere. This is the fix for that whole class.
document.addEventListener("click", (event) => {
  const run = event.target.closest?.("[data-run]");
  if (run) {
    if (run.disabled || view?.room || view?.cloud) return;
    act({ type: "advance" });
    return;
  }
  const button = event.target.closest?.("[data-breed]");
  if (!button) return;
  const strawId = selectedStraw ?? view?.selectedStraw ?? null;
  if (!strawId) return toast("pick a covering first", true);
  act({ type: "breed", mareId: button.dataset.breed, strawId, care: careChoice });
});

window.addEventListener("error", (event) => surfaceError("error", event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => surfaceError("promise", event.reason));

start();

/* ------------------------------------------------------------------ live race (exhibition) */

/**
 * The declared field, run through the causal engine and shown as a race. An exhibition: it never
 * changes a result, a balance or a record. Online the server simulates it (the genotypes stay
 * there); offline this tab already holds the whole save and runs the same module locally.
 */
function randomSeed() {
  const bytes = new Uint8Array(16);
  (globalThis.crypto ?? window.crypto).getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The exhibition and, when one of the player's own runners is in it, the way to ride it:
 * `send(inputs)` re-runs the same race with the rider's orders. Online that is the server (the
 * traits never leave it); offline it is this browser, which already owns the save.
 */
async function loadExhibition() {
  if (CLOUD()) {
    const out = await cloudApi("/api/race/exhibition", { token: tokenStore.get() });
    const race = out.race;
    const key = race.runners.find((row) => row.mine)?.key ?? null;
    const send = (inputs, chosen = key) =>
      cloudApi("/api/race/ride", { method: "POST", token: tokenStore.get(), body: { session: race.session, key: chosen, inputs } }).then((answer) => answer.race);
    return { race, ride: key ? { key, send } : null };
  }
  const { prepareExhibition, runExhibition } = await import("./race/exhibition.js");
  const state = socket?.game?.state;
  if (!state) throw new Error("the stable is still loading");
  const prep = prepareExhibition(state, { seed: randomSeed() });
  if (!prep) throw new Error("declare at least two runners first");
  const race = runExhibition(prep);
  const key = race.runners.find((row) => row.mine)?.key ?? null;
  return { race, ride: key ? { key, send: async (inputs, chosen = key) => runExhibition(prep, { ride: { key: chosen, inputs } }) } : null };
}

async function openLiveRace() {
  const button = el("live-race");
  if (button) button.disabled = true;
  try {
    // the broadcast camera (side view) is the default; the aerial view remains as its base class
    const [{ race, ride }, { SideRaceScene }] = await Promise.all([loadExhibition(), import("./race/side-scene.js")]);
    document.querySelectorAll(".race-stage").forEach((node) => node.remove());
    const overlay = document.createElement("div");
    overlay.className = "race-stage";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Corrida ao vivo");
    const host = document.createElement("div");
    host.className = "race-stage-host";
    overlay.append(host);
    document.body.append(overlay);
    document.body.classList.add("stage-open");
    const close = () => {
      overlay.remove();
      document.body.classList.remove("stage-open");
      document.removeEventListener("keydown", onKey);
      button?.focus();
    };
    const onKey = (event) => { if (event.key === "Escape") scene.close(); };
    document.addEventListener("keydown", onKey);
    const scene = new SideRaceScene(host, race, {
      reducedMotion: REDUCED_MOTION,
      sound: soundOn,
      onClose: close,
      ride, // your own runner takes your orders: A poupar, S ritmo, D arrancar, ← → raias
      onRideError: (error) => toast(translateMessage(error?.message ?? String(error)), true),
    });
    window.__studbookRace = { race, scene }; // inspection hook for tests and support
    if (ride) { writeStore(RODE_KEY, "1"); draw(); } // the invitation has been taken up
    // start once the painted course and runners are ready; a failed load still runs the race
    scene.loaded.catch(() => {}).finally(() => { if (overlay.isConnected) scene.play(); });
    overlay.querySelector("button")?.focus();
  } catch (error) {
    toast(translateMessage(error.message ?? String(error)), true);
  } finally {
    if (button) button.disabled = false;
  }
}

/* ------------------------------------------------------------------ the official race, live */

/**
 * Every meeting can be ridden for real (assets/race/live.js). Online, the player waits for the
 * off: when the meeting's clock runs out with them waiting, the room sends it to post and runs
 * the race on its own clock; the orders given are the ones the result is settled with. In the
 * offline demo the player starts the meeting when they like, and the race is run in this tab.
 */
function officialLabel(v) {
  if (!v?.liveRace) return null;
  if (v.post) return v.cloud ? "The race is on: watch it" : "Ride this meeting live";
  if (!v.liveRace.possible || !v.liveRace.mine) return null;
  return v.cloud ? "Wait for the off and ride" : "Ride this meeting live";
}
function renderOfficialButton(v) {
  const button = el("ride-official");
  if (!button) return;
  const label = officialLabel(v);
  button.hidden = !label;
  if (label) button.textContent = label;
}

let officialOpen = false;
function officialStage() {
  document.querySelectorAll(".race-stage").forEach((node) => node.remove());
  const overlay = document.createElement("div");
  overlay.className = "race-stage";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Corrida oficial ao vivo");
  const host = document.createElement("div");
  host.className = "race-stage-host";
  overlay.append(host);
  document.body.append(overlay);
  document.body.classList.add("stage-open");
  officialOpen = true;
  return { overlay, host, remove: () => { overlay.remove(); document.body.classList.remove("stage-open"); officialOpen = false; } };
}
const mmss = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m}:${String(sec).padStart(2, "0")}`;
};

/** The offline demo: this tab owns the save, so it sends the meeting to post and runs the race. */
async function rideOfficialOffline() {
  const [{ prepareLive, runLive, livePace }, { SideRaceScene }] = await Promise.all([import("./race/live.js"), import("./race/side-scene.js")]);
  if (!view?.post) act({ type: "post" });
  const state = socket?.game?.state;
  const prep = state ? prepareLive(state) : null;
  if (!prep) throw new Error("a live race needs two to sixteen runners");
  const viewer = state.stables.find((stable) => stable.player)?.id ?? null;
  const first = runLive(prep, { viewer });
  const mine = first.runners.find((row) => row.mine);
  const rides = {};
  let riding = mine?.key ?? null; // which of her runners she rides: hers to change until the first order
  const horseOf = (key) => first.runners.find((row) => row.key === key)?.horseId;
  const run = () => runLive(prep, { rides, viewer, rideKey: riding });
  const pace = livePace(first);
  // ?livespeed=N plays the offline race faster (tests and previews; online the room owns the clock)
  const fast = Number(new URLSearchParams(location.search).get("livespeed"));
  if (fast > 0) pace.speed = fast;
  let startsAt = Infinity; // five seconds at the gate, counted from when the course is on screen
  const stage = officialStage();
  let settled = false;
  const settle = () => { if (!settled) { settled = true; act({ type: "advance", rides }); } };
  const onKey = (event) => { if (event.key === "Escape") scene.close(); };
  document.addEventListener("keydown", onKey);
  const scene = new SideRaceScene(stage.host, run(), {
    reducedMotion: REDUCED_MOTION,
    sound: soundOn,
    official: { speed: pace.speed, clock: () => ((performance.now() - startsAt) / 1000) * pace.speed, onFinish: settle },
    ride: mine ? { key: mine.key, onChoose: (key) => { riding = key; }, send: async (inputs, key = riding) => { riding = key; rides[horseOf(key)] = inputs.map((row) => ({ tick: row.tick, order: row.order })); return run(); } } : null,
    // leaving before the finish: the meeting is settled with the orders given so far
    onClose: () => { settle(); stage.remove(); document.removeEventListener("keydown", onKey); },
    onRideError: (error) => toast(translateMessage(error?.message ?? String(error)), true),
  });
  window.__studbookRace = { race: scene.data, scene, official: true };
  if (mine) writeStore(RODE_KEY, "1");
  scene.loaded.catch(() => {}).finally(() => {
    if (!stage.overlay.isConnected) return;
    startsAt = performance.now() + 5000;
    scene.play();
  });
}

/** Online: the waiting room, then the race on the room's clock. */
const ROOM_RACE = {
  live: () => cloudApi("/api/race/live", { token: tokenStore.get() }),
  order: (key, inputs) => cloudApi("/api/race/live/order", { method: "POST", token: tokenStore.get(), body: { key, inputs } }),
  after: () => send({ type: "join", playerId: playerId() }),
  horses: () => view?.stable?.entries ?? [],
};
/** A league meeting as a race to wait for and ride: the same screen, another source. */
const leagueRace = (meetingId) => ({
  horses: () => [(worldData?.league?.upcoming?.find((m) => m.id === meetingId) ?? worldData?.races?.open?.find((r) => r.id === meetingId))?.mine].filter(Boolean),
  live: () => cloudApi(`/api/league/live?meeting=${encodeURIComponent(meetingId)}`, { token: tokenStore.get() }),
  order: (key, inputs) => cloudApi("/api/league/live/order", { method: "POST", token: tokenStore.get(), body: { meeting: meetingId, inputs } }),
  after: () => { worldAsked = 0; worldCall("/api/world").catch(() => {}); },
  league: true,
});
async function rideOfficialOnline(source = ROOM_RACE) {
  const stage = officialStage();
  let SideRaceScene;
  try { ({ SideRaceScene } = await import("./race/side-scene.js")); } catch (error) { stage.remove(); throw error; }
  const refresh = source.after;
  let scene = null;
  let timer = 0;
  let closed = false;
  let sync = null;      // { elapsed, at }: where the race was on the room's clock, and when we heard
  let speed = 1;
  let closesAt = null;
  let sawRace = false;
  let done = false;
  const stop = () => { closed = true; clearTimeout(timer); clearInterval(countdown); document.removeEventListener("keydown", onKey); };
  const leave = () => { stop(); stage.remove(); refresh(); };
  const onKey = (event) => { if (event.key === "Escape") (scene ? scene.close() : leave()); };
  document.addEventListener("keydown", onKey);

  // the waiting room
  const card = document.createElement("div");
  card.className = "wait-card";
  card.innerHTML =
    `<p class="rs-eyebrow">Corrida oficial · ao vivo</p>` +
    `<h2 id="wait-title">Aguardando a largada</h2>` +
    `<p class="wait-clock" id="wait-clock" aria-live="off">—</p>` +
    `<p class="wait-note" id="wait-note">Fique nesta tela: quando o relógio da reunião zerar, os corredores vão para a largada e você monta o seu cavalo. O resultado desta corrida é o que vale.</p>` +
    `<p class="wait-small">Se você sair antes, a reunião é disputada no piloto automático, como sempre.</p>`;
  const out = document.createElement("button");
  out.type = "button";
  out.className = "tiny";
  out.id = "wait-leave";
  out.textContent = "Sair da espera";
  out.addEventListener("click", leave);
  // who she is about to ride: the wait was a clock on a black screen
  const mounts = (source.horses ? source.horses() : []).map((id) => (view?.horses ?? []).find((h) => h.id === id)).filter(Boolean);
  if (mounts.length) {
    const briefs = document.createElement("div");
    briefs.className = "wait-horses";
    for (const horse of mounts.slice(0, 3)) briefs.append(horseBrief(horse));
    card.append(briefs);
  }
  card.append(out);
  stage.host.append(card);
  const countdown = setInterval(() => {
    const node = card.querySelector("#wait-clock");
    if (node && closesAt !== null) node.textContent = mmss(closesAt - performance.now());
  }, 250);

  const clock = () => (sync ? sync.elapsed + ((performance.now() - sync.at) / 1000) * speed : -1);
  const hear = (answer) => {
    if (typeof answer.elapsed !== "number") return;
    const heard = { elapsed: answer.elapsed, at: performance.now() };
    // small differences are the network, not the race: keep the clock steady unless it has drifted
    if (!sync || Math.abs(clock() - heard.elapsed) > 0.2 * speed) sync = heard;
  };
  const apply = (answer) => {
    if (closed) return;
    if (answer.phase === "waiting") {
      if (sawRace) return leave(); // it finished while we were not looking
      if (source.league && answer.state === "void") { toast("reunião cancelada: a inscrição foi devolvida"); return leave(); }
      closesAt = performance.now() + answer.closesIn;
      const note = card.querySelector("#wait-note");
      if (source.league) note.textContent = answer.mine ? "Fique nesta tela: na hora marcada os cavalos vão para a largada e você monta o seu. O prêmio desta corrida é pago em $STUD de teste." : "Você não tem cavalo nesta reunião. Pode assistir quando ela começar.";
      else if (!answer.mine) note.textContent = "Você não tem corredor inscrito nesta reunião. Inscreva um cavalo para montar a corrida.";
      else if (!answer.possible) note.textContent = "Esta reunião ainda não tem corredores suficientes para uma corrida ao vivo.";
      return;
    }
    sawRace = true;
    speed = answer.speed ?? speed;
    hear(answer);
    if (!scene) {
      clearInterval(countdown);
      card.remove();
      const mine = answer.race.runners.find((row) => row.mine);
      const over = answer.phase === "finished";
      if (over) sync = { elapsed: 1e9, at: performance.now() };
      scene = new SideRaceScene(stage.host, answer.race, {
        reducedMotion: REDUCED_MOTION,
        sound: soundOn,
        official: { speed, clock, onFinish: () => { refresh(); setTimeout(refresh, 2500); } },
        ride: mine && !over ? {
          key: mine.key,
          send: (inputs, key = mine.key) => source.order(key, inputs)
            .then((reply) => { hear(reply); return reply.race; }),
        } : null,
        onClose: leave,
        onRideError: (error) => toast(translateMessage(error?.message ?? String(error)), true),
      });
      window.__studbookRace = { race: answer.race, scene, official: true };
      if (mine) writeStore(RODE_KEY, "1");
      scene.loaded.catch(() => {}).finally(() => { if (stage.overlay.isConnected) scene.play(); });
    } else {
      // the next few seconds of the race, another rider's order, or its finish: the screen follows
      scene.setData(answer.race);
      if (!scene.playing && answer.race.complete) scene.showResult();
    }
    if (answer.phase === "finished") done = true; // settled: nothing more to hear
  };
  const poll = async () => {
    if (closed) return;
    try {
      apply(await source.live());
    } catch (error) {
      if (error?.code === "offline" || error?.status === 401) { toast(translateMessage(error.message), true); return leave(); }
    }
    if (!closed && !done) timer = setTimeout(poll, scene ? 1000 : 1500);
  };
  poll();
}

async function openOfficialRace() {
  if (officialOpen) return;
  const button = el("ride-official");
  if (button) button.disabled = true;
  try {
    await (CLOUD() ? rideOfficialOnline() : rideOfficialOffline());
  } catch (error) {
    document.querySelectorAll(".race-stage").forEach((node) => node.remove());
    document.body.classList.remove("stage-open");
    officialOpen = false;
    toast(translateMessage(error.message ?? String(error)), true);
  } finally {
    if (button) button.disabled = false;
  }
}
document.addEventListener("click", (event) => {
  if (event.target.closest?.("[data-ride-official]")) openOfficialRace();
});

/** Errors arrive in English from the engine and server; the i18n layer owns their wording. */
function translateMessage(message) {
  return window.__studbookI18n?.translateError?.(message) ?? message;
}

el("live-race")?.addEventListener("click", openLiveRace);
// the race card's own button is rebuilt on every draw, so it is reached by delegation
document.addEventListener("click", (event) => {
  if (event.target.closest?.("[data-live-race]")) openLiveRace();
});
