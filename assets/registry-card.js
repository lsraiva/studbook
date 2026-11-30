/**
 * The official card of a horse ("Registro oficial"): the one picture of it, the same in the game,
 * when it is shared, and as the picture of its token.
 *
 * It is not generated per horse. It is composed, always the same way, from layers:
 *
 *   background   the racecourse of one of the seven goings
 *   plate        a painting of the horse's bloodline in one of three poses, bay, no white
 *   coat         the plate repainted in the horse's coat (assets/coat-portrait.js)
 *   markings     the white of a twin of the same painting, shown where the horse's look says:
 *                a star, a stripe or a blaze, and one to four socks
 *   frame        name, line, look, number and seal
 *
 * What it shows comes from what the token stores (bloodline, season of birth, look genes), so
 * anyone can draw the same card again. 1080 × 1350, drawn on a canvas in the browser.
 */
import { remapPixels } from "./coat-portrait.js?v=0.69.0"; // same URL as ui.js: one module, one cache
import { REGISTRY_PLATES, REGISTRY_GOINGS } from "./registry-meta.js?v=0.69.0";

export const CARD_W = 1080, CARD_H = 1350;
export const POSES = Object.freeze(["bust", "stand", "gallop"]);
const BRASS = "#d6b26e", GOLD = "#f0cd78", PAPER = "#f3ead8", MUTED = "#beb8aa", INK = "#090e0c";
/** Where each pose sits on the card: width of the plate, its centre, where its foot rests. */
const PLACE = { bust: [0.74, 0.44, 0.8, false], gallop: [1.0, 0.5, 0.64, false], stand: [0.98, 0.5, 0.72, true] };
const SPECIALTY = { 1: "velocista", 2: "fundista", 3: "arrancada", 4: "recuperação", 5: "temperamento", 6: "solidez", 7: "velocista", 8: "fundista" };

const load = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`card art failed to load: ${src}`));
    img.src = src;
  });

function digest(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619) >>> 0; }
  return hash >>> 0;
}

const lineNumber = (lineage) => Number(String(lineage ?? "").replace(/\D/g, "")) || 1;

/** The plate a horse is painted from: its bloodline, or the foal's until it is two. */
export function plateOf(horse, pose = "bust") {
  const line = (horse.age ?? 2) < 2 ? "foal" : `l${Math.min(8, Math.max(1, lineNumber(horse.lineage)))}`;
  // a foal is not painted at a gallop
  const shown = REGISTRY_PLATES[`${pose}-${line}`] ? pose : "stand";
  const key = `${shown}-${line}`;
  return {
    key,
    pose: shown,
    line,
    src: shown === "stand" ? `assets/art/plate-${line}.webp` : `assets/art/reg-${shown}-${line}.webp`,
    marks: `assets/art/reg-${shown}-${line}-marks.webp`,
    meta: REGISTRY_PLATES[key],
  };
}

/** The racecourse behind a horse: fixed by what the token stores, so it never changes. */
export function goingOf(horse) {
  const seed = digest(`studbook:registry-bg:1|${horse.bornSeason ?? 0}|${horse.sire ?? 0}|${horse.dam ?? 0}|${horse.lineage ?? ""}|${horse.id ?? ""}`);
  return REGISTRY_GOINGS[seed % REGISTRY_GOINGS.length];
}

/**
 * The face mark the look asks for, cut from the twin's full blaze. `data` is the RGBA of the
 * face box only. A blaze is the whole of it; a stripe is its middle third; a star is a small
 * patch high on the forehead. Pure, exported for tests.
 */
export function shapeFace(data, w, h, kind) {
  if (kind === "blaze") return data;
  const out = new Uint8ClampedArray(data);
  let top = h, bottom = -1;
  const rows = [];
  for (let y = 0; y < h; y += 1) {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x += 1) if (data[(y * w + x) * 4 + 3] > 60) { if (x0 < 0) x0 = x; x1 = x; }
    rows.push(x0 < 0 ? null : [x0, x1]);
    if (x0 >= 0) { if (y < top) top = y; bottom = y; }
  }
  if (bottom < 0) return out;
  const span = bottom - top + 1;
  // the star sits a fifth of the way down the mark; the stripe starts there too and runs on
  const starY = top + span * 0.2, starR = Math.max(3, span * 0.13);
  for (let y = 0; y < h; y += 1) {
    const row = rows[y];
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4 + 3;
      if (!row) { out[i] = 0; continue; }
      const cx = (row[0] + row[1]) / 2, half = Math.max(1, (row[1] - row[0]) / 2);
      let keep;
      if (kind === "star") {
        const dy = (y - starY) / starR, dx = (x - cx) / (half * 0.95);
        keep = 1 - (dx * dx + dy * dy);
      } else {
        // a stripe: narrow, fading out toward the muzzle
        const along = (y - top) / span;
        const reach = half * (along > 0.82 ? 0 : 0.34);
        keep = along < 0.08 || along > 0.82 ? -1 : (reach - Math.abs(x - cx)) / 2 + 0.5;
      }
      out[i] = Math.round(data[i] * Math.max(0, Math.min(1, keep * 3)));
    }
  }
  return out;
}

/** The horse of the card: its plate in its coat, with its markings. Returns a canvas. */
async function paintHorse(plate, appearance) {
  const [img, marks] = await Promise.all([load(plate.src), load(plate.marks).catch(() => null)]);
  const w = plate.meta.w, h = plate.meta.h;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h);
  frame.data.set(remapPixels(frame.data, appearance.bodyColor, appearance.maneColor, { roan: appearance.coat === "roan" }));
  ctx.putImageData(frame, 0, 0);
  if (!marks) return canvas;

  // the white: only the parts this horse has
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  const lctx = layer.getContext("2d", { willReadFrequently: true });
  const px = ([x0, y0, x1, y1]) => [Math.floor(x0 * w), Math.floor(y0 * h), Math.ceil((x1 - x0) * w), Math.ceil((y1 - y0) * h)];
  const face = plate.meta.face;
  if (face && appearance.blaze && appearance.blaze !== "plain") {
    const [x, y, bw, bh] = px(face);
    lctx.drawImage(marks, x, y, bw, bh, x, y, bw, bh);
    const box = lctx.getImageData(x, y, bw, bh);
    box.data.set(shapeFace(box.data, bw, bh, appearance.blaze));
    lctx.putImageData(box, x, y);
  }
  // socks are counted from the front of the horse to the back, as the yard's portraits do
  for (const leg of appearance.sockLegs ?? []) {
    const box = plate.meta.legs[leg - 1];
    if (!box) continue;
    const [x, y, bw, bh] = px(box);
    lctx.drawImage(marks, x, y, bw, bh, x, y, bw, bh);
  }
  ctx.drawImage(layer, 0, 0);
  return canvas;
}

function fitText(ctx, text, maxWidth, size, min, font) {
  let px = size;
  do {
    ctx.font = font(px);
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  } while (px > min);
  return px;
}

/**
 * @param {object} o
 *  - horse: { id, name, lineage, sex, age, bornSeason, sire, dam }
 *  - appearance: from appearanceFor(horse)
 *  - pose: "bust" | "stand" | "gallop"
 *  - champion: gold frame and seal (a horse that has won a stakes race)
 *  - record: optional short text added to the look line ("3 vitórias")
 *  - season: the season the card was drawn in, for the seal
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function drawRegistryCard(o) {
  const { horse, appearance } = o;
  const plate = plateOf(horse, POSES.includes(o.pose) ? o.pose : "bust");
  const going = goingOf(horse);
  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  const W = CARD_W, H = CARD_H;
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);

  const [bg, painted] = await Promise.all([load(`assets/art/reg-bg-${going}.webp`).catch(() => null), paintHorse(plate, appearance)]);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  // a band of night at the top for the title, and night rising from below for the name
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.2);
  top.addColorStop(0, "rgba(9,14,12,0.82)");
  top.addColorStop(0.45, "rgba(9,14,12,0.42)");
  top.addColorStop(1, "rgba(9,14,12,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.2);
  const fall = ctx.createLinearGradient(0, H * 0.5, 0, H);
  fall.addColorStop(0, "rgba(9,14,12,0.08)");
  fall.addColorStop(0.45, "rgba(9,14,12,0.5)");
  fall.addColorStop(1, "rgba(9,14,12,0.94)");
  ctx.fillStyle = fall;
  ctx.fillRect(0, H * 0.5, W, H * 0.5);

  // the horse
  const [scale, cx, footAt, shadow] = PLACE[plate.pose];
  const hw = W * scale, hh = (painted.height * hw) / painted.width;
  const x = W * cx - hw / 2, y = footAt * H - hh;
  if (shadow) {
    ctx.save();
    ctx.filter = "blur(16px)";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.ellipse(x + hw * 0.51, y + hh * 0.98, hw * 0.39, hh * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(painted, x, y, hw, hh);
  // the foot of the card again, so the name reads over a bust that reaches down to it
  const foot = ctx.createLinearGradient(0, H * 0.7, 0, H);
  foot.addColorStop(0, "rgba(9,14,12,0)");
  foot.addColorStop(0.5, "rgba(9,14,12,0.72)");
  foot.addColorStop(1, "rgba(9,14,12,0.94)");
  ctx.fillStyle = foot;
  ctx.fillRect(0, H * 0.7, W, H * 0.3);

  // frame and words
  const line = o.champion ? GOLD : BRASS;
  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  ctx.strokeRect(27, 27, W - 54, H - 54);
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(39, 39, W - 78, H - 78);
  ctx.globalAlpha = 1;
  ctx.fillStyle = line;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 25px Georgia, 'Times New Roman', serif";
  try { ctx.letterSpacing = "7px"; } catch { /* older browsers: the title is simply tighter */ }
  ctx.fillText("STUDBOOK · REGISTRO OFICIAL", W / 2, 80);
  try { ctx.letterSpacing = "0px"; } catch { /* same */ }

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const name = String(horse.name ?? "").replace(/\s*\(L\d+\)$/, "");
  ctx.fillStyle = PAPER;
  fitText(ctx, name, W - 330, 92, 48, (px) => `700 ${px}px Georgia, 'Times New Roman', serif`);
  ctx.fillText(name, 70, H - 268);
  ctx.fillStyle = line;
  ctx.fillRect(72, H - 242, 178, 3);

  const n = lineNumber(horse.lineage);
  const female = horse.sex === "F";
  const foal = (horse.age ?? 2) < 2;
  const who = foal ? `${female ? "Potra" : "Potro"} · linhagem ${n} · ${SPECIALTY[n] ?? ""}` : `Linhagem ${n} · ${SPECIALTY[n] ?? ""} · ${female ? "égua" : "macho"}`;
  ctx.fillStyle = PAPER;
  ctx.font = "400 34px Georgia, 'Times New Roman', serif";
  ctx.fillText(who.replace(/ · $/, ""), 70, H - 190);
  ctx.fillStyle = MUTED;
  const look = `${appearance.labelPt}${o.record ? ` · ${o.record}` : ""}`;
  fitText(ctx, look, W - 330, 30, 20, (px) => `400 ${px}px Georgia, 'Times New Roman', serif`);
  ctx.fillText(look, 70, H - 140);
  ctx.fillStyle = line;
  ctx.font = "500 25px ui-monospace, Consolas, 'Courier New', monospace";
  const number = String(horse.id ?? "").replace(/\D/g, "").padStart(6, "0");
  ctx.fillText(`Nº ${number} · ${female ? "nascida" : "nascido"} na temporada ${Math.max(1, Number(horse.bornSeason) || 1)}`, 70, H - 78);

  // the seal
  const sx = W - 150, sy = H - 170, r = 78;
  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(sx, sy, r - 10, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = line;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 21px Georgia, 'Times New Roman', serif";
  ctx.fillText(o.champion ? "CAMPEÃO" : "REGISTRO", sx, sy - 14);
  ctx.font = "400 30px Georgia, 'Times New Roman', serif";
  ctx.fillText(`T${Math.max(1, Number(o.season) || 1)}`, sx, sy + 18);
  return canvas;
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, "image/png"));

/**
 * Hand a drawn card to the player: the system share sheet where there is one (phones), otherwise
 * a downloaded PNG. Nothing is uploaded. Returns "shared", "saved" or "cancelled".
 */
export async function shareRegistryCard(canvas, { name, text = "" } = {}) {
  const blob = await toBlob(canvas);
  if (!blob) throw new Error("could not draw the card");
  const slug = String(name ?? "cavalo").normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "cavalo";
  const file = new File([blob], `studbook-${slug}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name, text });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // a share sheet that fails falls through to a plain download
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "saved";
}
