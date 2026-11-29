#!/usr/bin/env node
/**
 * The official card: its art is all there, its regions make sense, and its rules are fixed.
 *
 *   node tests/registry.test.mjs
 */
import { existsSync, statSync, readFileSync } from "node:fs";
import { REGISTRY_PLATES, REGISTRY_GOINGS } from "../assets/registry-meta.js";
import { remapPixels } from "../assets/coat-portrait.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};
const art = (name) => new URL(`../assets/art/${name}`, import.meta.url);

// registry-card.js imports with ?v= (a browser URL): read its pure parts by evaluating the source
const source = readFileSync(new URL("../assets/registry-card.js", import.meta.url), "utf8");
const module = await import(`data:text/javascript,${encodeURIComponent(source
  .replace(/^import .*coat-portrait.*$/m, "const remapPixels = null;")
  .replace(/^import .*registry-meta.*$/m, `const REGISTRY_PLATES = ${JSON.stringify(REGISTRY_PLATES)}; const REGISTRY_GOINGS = ${JSON.stringify(REGISTRY_GOINGS)};`))}`);
const { plateOf, goingOf, shapeFace, POSES } = module;

/* ---------- the art ---------- */
const lines = ["l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "foal"];
const expected = lines.flatMap((line) => POSES.filter((pose) => !(pose === "gallop" && line === "foal")).map((pose) => `${pose}-${line}`));
ok("every bloodline has its three poses, and the foal two", JSON.stringify(Object.keys(REGISTRY_PLATES).sort()) === JSON.stringify([...expected].sort()), `${Object.keys(REGISTRY_PLATES).length} plates`);
let missing = [], heavy = [];
for (const key of expected) {
  const [pose, line] = key.split("-");
  for (const name of [pose === "stand" ? `plate-${line}.webp` : `reg-${pose}-${line}.webp`, `reg-${pose}-${line}-marks.webp`]) {
    if (!existsSync(art(name))) missing.push(name);
    else if (statSync(art(name)).size > 260_000) heavy.push(name);
  }
}
for (const going of REGISTRY_GOINGS) {
  if (!existsSync(art(`reg-bg-${going}.webp`))) missing.push(`reg-bg-${going}.webp`);
  else if (statSync(art(`reg-bg-${going}.webp`)).size > 320_000) heavy.push(`reg-bg-${going}.webp`);
}
ok("every plate, markings layer and background is in the repository", missing.length === 0, missing.join(", "));
ok("no file is heavier than a card should need", heavy.length === 0, heavy.join(", "));
ok("the seven goings each have a racecourse", REGISTRY_GOINGS.length === 7 && new Set(REGISTRY_GOINGS).size === 7);
ok("the server may serve every file (flat names under assets/art)", expected.every((key) => /^[a-z]+-[a-z0-9]+$/.test(key)));

/* ---------- the regions ---------- */
const inside = ([x0, y0, x1, y1]) => x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1 && x1 > x0 && y1 > y0;
ok("every plate has a face mark inside the picture", Object.values(REGISTRY_PLATES).every((p) => p.face && inside(p.face)));
ok("a face mark is a part of the plate, not all of it", Object.values(REGISTRY_PLATES).every((p) => (p.face[2] - p.face[0]) * (p.face[3] - p.face[1]) < 0.12));
const bodies = Object.entries(REGISTRY_PLATES).filter(([key]) => !key.startsWith("bust-"));
ok("standing and galloping plates have four legs, front to back", bodies.every(([, p]) => p.legs.length === 4 && p.legs.every(inside) && p.legs.every((leg, i) => i === 0 || leg[0] >= p.legs[i - 1][0])));
ok("the legs are in the lower half", bodies.every(([, p]) => p.legs.every((leg) => leg[3] > 0.6)));
ok("busts have no legs", Object.entries(REGISTRY_PLATES).filter(([key]) => key.startsWith("bust-")).every(([, p]) => p.legs.length === 0));

/* ---------- the rules ---------- */
ok("a horse is painted from its bloodline, a foal from the foal's plates", plateOf({ lineage: "L3", age: 4 }, "bust").key === "bust-l3" && plateOf({ lineage: "L3", age: 1 }, "bust").key === "bust-foal");
ok("a foal asked for at a gallop is shown standing", plateOf({ lineage: "L5", age: 0 }, "gallop").pose === "stand");
ok("the standing plate is the one the yard already uses", plateOf({ lineage: "L8", age: 5 }, "stand").src === "assets/art/plate-l8.webp");
const horse = { id: "h77", lineage: "L2", bornSeason: 3, sire: "h12", dam: "h9" };
ok("a horse's racecourse never changes", goingOf(horse) === goingOf({ ...horse, name: "other", age: 9, wins: 4 }) && REGISTRY_GOINGS.includes(goingOf(horse)));
ok("horses are spread over all seven", new Set(Array.from({ length: 300 }, (_, i) => goingOf({ id: `h${i}`, lineage: "L1", bornSeason: 1 }))).size === 7);

/* ---------- the face shapes ---------- */
{
  // a blaze: a band 8 wide down a 20 x 60 box
  const w = 20, h = 60, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 4; y < 56; y += 1) for (let x = 6; x < 14; x += 1) data.set([255, 255, 255, 255], (y * w + x) * 4);
  const count = (px) => { let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 128) n += 1; return n; };
  const rowsOf = (px) => { const rows = new Set(); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (px[(y * w + x) * 4 + 3] > 128) rows.add(y); return [...rows]; };
  const blaze = shapeFace(data, w, h, "blaze"), stripe = shapeFace(data, w, h, "stripe"), star = shapeFace(data, w, h, "star");
  ok("a blaze is the whole mark", count(blaze) === count(data));
  ok("a stripe is narrower than a blaze", count(stripe) > 0 && count(stripe) < count(blaze) * 0.6, `${count(stripe)} of ${count(blaze)}`);
  ok("a star is smaller than a stripe, and high on the face", count(star) > 0 && count(star) < count(stripe) && Math.max(...rowsOf(star)) < h * 0.5, `${count(star)} px, rows ${Math.min(...rowsOf(star))}–${Math.max(...rowsOf(star))}`);
  ok("a stripe stops before the muzzle", Math.max(...rowsOf(stripe)) < 52);
  ok("no shape paints outside the mark", [stripe, star].every((px) => { for (let i = 3; i < px.length; i += 4) if (px[i] > data[i]) return false; return true; }));
}

/* ---------- the coats ---------- */
{
  const mid = new Uint8ClampedArray([95, 55, 30, 255]); // a bay's lit flank
  const shade = new Uint8ClampedArray([40, 22, 12, 255]);
  const sum = (px) => px[0] + px[1] + px[2];
  const GREY = ["#a9a9a2", "#e2ded4"], CREAM = ["#d8c9ad", "#f7efdd"], BAY = ["#7a4b2e", "#241a14"], ROAN = ["#9c6b58", "#6b4a3e"];
  ok("a grey has form: its shade is much darker than its lit flank", sum(remapPixels(mid, ...GREY)) - sum(remapPixels(shade, ...GREY)) > 90, `${sum(remapPixels(mid, ...GREY))} vs ${sum(remapPixels(shade, ...GREY))}`);
  ok("a cream stays a cream: light, and warmer than a grey", sum(remapPixels(mid, ...CREAM)) > sum(remapPixels(mid, ...GREY)) && remapPixels(mid, ...CREAM)[0] - remapPixels(mid, ...CREAM)[2] > 20);
  // the values the old code gave, written down from it
  ok("a chestnut and a black too", JSON.stringify([...remapPixels(mid, "#8f4b2b", "#a9603a")]) === JSON.stringify([120, 63, 36, 255]) && JSON.stringify([...remapPixels(mid, "#332e2a", "#1a1816")]) === JSON.stringify([44, 39, 36, 255]));
  ok("a bay is painted as before the light coats were fixed", JSON.stringify([...remapPixels(mid, ...BAY)]) === JSON.stringify([102, 63, 39, 255]), JSON.stringify([...remapPixels(mid, ...BAY)]));
  // a roan: over many pixels, lighter than the same coat without the white hairs, and repeatable
  const many = new Uint8ClampedArray(4000); for (let i = 0; i < many.length; i += 4) many.set([95, 55, 30, 255], i);
  const plain = remapPixels(many, ...ROAN), roan = remapPixels(many, ...ROAN, { roan: true });
  const total = (px) => px.reduce((n, v, i) => (i % 4 === 3 ? n : n + v), 0);
  ok("a roan has white hairs through its coat", total(roan) > total(plain) * 1.1 && new Set(Array.from({ length: 1000 }, (_, i) => roan[i * 4])).size > 1);
  ok("the same pixel is always the same hair", JSON.stringify([...remapPixels(many, ...ROAN, { roan: true })]) === JSON.stringify([...roan]));
}

console.log(bad ? `\n${bad} registry case(s) failed.` : "\nregistry cases passed.");
process.exit(bad ? 1 : 0);
