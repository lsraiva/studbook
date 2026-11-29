/**
 * Visual identity for every horse.
 *
 * A horse's look comes from its own look genes (see below), which are separate from the
 * performance genotype: it looks the same in the yard, the market, the race, the 3D viewer
 * and the token, without revealing an uncertified genotype, and has no effect on racing.
 * Horses born before 0.65 keep the look their public id always gave them.
 */

const COATS = [
  { key: "bay", en: "Bay", pt: "Castanho", body: "#7a4b2e", mane: "#241a14", filter: "sepia(.45) saturate(1.25) brightness(.82)" },
  { key: "chestnut", en: "Chestnut", pt: "Alazão", body: "#8f4b2b", mane: "#a9603a", filter: "sepia(.65) saturate(1.5) brightness(.95)" },
  { key: "buckskin", en: "Buckskin", pt: "Baio", body: "#b58a57", mane: "#2a2019", filter: "sepia(.55) saturate(1.15) brightness(1.12)" },
  { key: "grey", en: "Grey", pt: "Tordilho", body: "#a9a9a2", mane: "#e2ded4", filter: "grayscale(.92) brightness(1.18) contrast(.95)" },
  { key: "black", en: "Black", pt: "Preto", body: "#332e2a", mane: "#1a1816", filter: "grayscale(1) brightness(.42) contrast(1.15)" },
  { key: "roan", en: "Roan", pt: "Rosilho", body: "#9c6b58", mane: "#6b4a3e", filter: "grayscale(.45) sepia(.4) brightness(1.02)" },
  { key: "palomino", en: "Palomino", pt: "Palomino", body: "#c9a263", mane: "#f0e3c3", filter: "sepia(.45) saturate(1.35) brightness(1.28)" },
  { key: "cremello", en: "Cremello", pt: "Isabelino", body: "#d8c9ad", mane: "#f7efdd", filter: "grayscale(.65) sepia(.3) brightness(1.4)" },
];

const BLAZES = [
  { key: "plain", en: "plain face", pt: "cara limpa", width: 0 },
  { key: "star", en: "star", pt: "estrela", width: 1 },
  { key: "stripe", en: "stripe", pt: "lista", width: 2 },
  { key: "blaze", en: "blaze", pt: "blaze", width: 3 },
];

export const PHENOTYPE_VERSION = 1;

/** FNV-1a over stable public fields. */
function digest(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function pick(bits, shift, size) {
  return Math.floor((bits >>> shift) % size);
}

/* ------------------------------------------------------------------ look genes
 *
 * Since 0.65 a horse's look is inherited. Four loci, two alleles each, an allele is 0..3:
 *
 *   coatA  the base colour, by dominance: the higher allele shows
 *            0 chestnut · 1 bay · 2 black · 3 grey
 *   coatB  dilution, recessive: only two alleles of 2 or more dilute the base
 *            chestnut → palomino · bay → buckskin · black → roan · grey → cremello
 *   blaze  the face marking, by dominance: 0 plain · 1 star · 2 stripe · 3 blaze
 *   socks  additive: the two alleles add up to the number of white socks (four at most)
 *
 * The side the mane falls on is the parity of all eight alleles.
 *
 * Sixteen bits in all: `packLook` writes them low bit first (locus order above, two bits an
 * allele), which is the `look` field of the token's core word (assets/token.js).
 *
 * A horse born before this rule has no stored genes. Its genes are DERIVED, always the same
 * way, from the look it always had (`legacyLook`), so nothing that exists changed its coat and
 * nothing had to be migrated. Its hidden alleles (the ones that do not show) come from the
 * same public hash. Foals born from 0.65 on store the genes they drew from their parents.
 */
export const LOOK_LOCI = Object.freeze(["coatA", "coatB", "blaze", "socks"]);
const COAT_BY_GENES = [["chestnut", "palomino"], ["bay", "buckskin"], ["black", "roan"], ["grey", "cremello"]];
const validPair = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((a) => Number.isInteger(a) && a >= 0 && a <= 3);
export const isLookGenes = (genes) => Boolean(genes) && typeof genes === "object" && LOOK_LOCI.every((locus) => validPair(genes[locus]));

/** What the genes show: { coat (key), blaze (0..3), socks (0..4), mane ("left" | "right") }. */
export function expressLook(genes) {
  const base = Math.max(genes.coatA[0], genes.coatA[1]);
  const dilute = Math.min(genes.coatB[0], genes.coatB[1]) >= 2 ? 1 : 0;
  const sum = LOOK_LOCI.reduce((n, locus) => n + genes[locus][0] + genes[locus][1], 0);
  return {
    coat: COAT_BY_GENES[base][dilute],
    blaze: Math.max(genes.blaze[0], genes.blaze[1]),
    socks: Math.min(4, genes.socks[0] + genes.socks[1]),
    mane: sum % 2 === 0 ? "left" : "right",
  };
}

/** The look a horse had before looks were inherited: a hash of its public id and line. Frozen. */
function legacySpec(id, lineage) {
  const seed = digest(`studbook:appearance:${PHENOTYPE_VERSION}|${lineage}|${id}`);
  return {
    seed,
    coat: COATS[seed % COATS.length].key,
    socks: pick(seed, 5, 5),
    blaze: pick(seed, 9, BLAZES.length),
    mane: pick(seed, 14, 2) === 0 ? "left" : "right",
  };
}

const SOCK_PAIRS = [[[0, 0]], [[0, 1], [1, 0]], [[0, 2], [1, 1], [2, 0]], [[0, 3], [1, 2], [2, 1], [3, 0]], [[1, 3], [2, 2], [3, 1], [2, 3], [3, 2], [3, 3]]];
const DILUTE_PAIRS = [[2, 2], [2, 3], [3, 2], [3, 3]];
const PLAIN_PAIRS = [[0, 0], [0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [0, 3], [3, 0], [1, 2], [2, 1], [1, 3], [3, 1]];

/** The genes of a horse born before looks were inherited: they show exactly the look it had. */
export function legacyLook(id, lineage) {
  const spec = legacySpec(String(id ?? "unknown"), String(lineage ?? ""));
  const hidden = digest(`studbook:look-genes:1|${lineage ?? ""}|${id ?? "unknown"}`);
  const base = COAT_BY_GENES.findIndex((row) => row.includes(spec.coat));
  const dilute = COAT_BY_GENES[base].indexOf(spec.coat);
  const coatA = [base, hidden % (base + 1)];
  const blaze = [spec.blaze, (hidden >>> 3) % (spec.blaze + 1)];
  const sockOptions = SOCK_PAIRS[spec.socks];
  const socks = [...sockOptions[(hidden >>> 6) % sockOptions.length]];
  // the dilution pair is chosen last, among those that leave the mane on the side it was
  const so_far = coatA[0] + coatA[1] + blaze[0] + blaze[1] + socks[0] + socks[1];
  const want = spec.mane === "left" ? 0 : 1;
  const options = (dilute ? DILUTE_PAIRS : PLAIN_PAIRS).filter((pair) => (so_far + pair[0] + pair[1]) % 2 === want);
  const coatB = [...options[(hidden >>> 9) % options.length]];
  return { coatA, coatB, blaze, socks };
}

/** A horse's look genes: the ones it was born with, or the ones its old look stands for. */
export function lookGenesOf(horse) {
  return isLookGenes(horse?.look) ? horse.look : legacyLook(horse?.id, horse?.lineage);
}

/** One allele from each parent at every locus. `draw` returns a number in [0, 1). */
export function inheritLook(sire, dam, draw) {
  const out = {};
  for (const locus of LOOK_LOCI) out[locus] = [sire[locus][draw() < 0.5 ? 0 : 1], dam[locus][draw() < 0.5 ? 0 : 1]];
  return out;
}

/** The sixteen bits of the token's `look` field. */
export function packLook(genes) {
  let word = 0;
  LOOK_LOCI.forEach((locus, i) => { word |= (genes[locus][0] & 3) << (i * 4); word |= (genes[locus][1] & 3) << (i * 4 + 2); });
  return word;
}
export function unpackLook(word) {
  const out = {};
  LOOK_LOCI.forEach((locus, i) => { out[locus] = [(word >>> (i * 4)) & 3, (word >>> (i * 4 + 2)) & 3]; });
  return out;
}

/** What shows, in four digits (coat, blaze, socks, mane): all a page needs, and no hidden allele. */
export function lookCode(genes) {
  const shown = expressLook(genes);
  return `${COATS.findIndex((coat) => coat.key === shown.coat)}${shown.blaze}${shown.socks}${shown.mane === "left" ? 0 : 1}`;
}
const fromCode = (code) => ({ coat: COATS[Number(code[0])].key, blaze: Number(code[1]), socks: Number(code[2]), mane: code[3] === "0" ? "left" : "right" });
const isCode = (code) => typeof code === "string" && /^[0-7][0-3][0-4][01]$/.test(code);

/**
 * The looks a page has been told about, by horse id (the view's `looks` table). A page never
 * holds genes; it holds what shows, for the horses whose look is not the one their id stands for.
 */
const known = new Map();
export function setLooks(table) {
  if (!table || typeof table !== "object") return;
  for (const [id, code] of Object.entries(table)) if (isCode(code)) known.set(id, code);
}

/**
 * A stable appearance for one horse: the same in the yard, the market, the race and the token.
 * From its genes when the caller holds them (the engine and the server do), from the table the
 * page was given, or, for a horse born before looks were inherited, from its public id and line.
 */
export function appearanceFor(horse) {
  const id = String(horse?.id ?? "unknown");
  const lineage = String(horse?.lineage ?? "");
  const legacy = legacySpec(id, lineage);
  const shown = isLookGenes(horse?.look) ? expressLook(horse.look) : isCode(horse?.look) ? fromCode(horse.look) : known.has(id) ? fromCode(known.get(id)) : legacy;
  const coat = COATS.find((entry) => entry.key === shown.coat) ?? COATS[0];
  const footwear = shown.socks;
  const legs = [1, 2, 3, 4].filter((leg) => footwear >= leg);
  const blaze = BLAZES[shown.blaze];
  return {
    version: PHENOTYPE_VERSION,
    seed: legacy.seed,
    coat: coat.key,
    coatName: coat.en,
    coatNamePt: coat.pt,
    bodyColor: coat.body,
    maneColor: coat.mane,
    filter: coat.filter,
    blaze: blaze.key,
    blazeWidth: blaze.width,
    blazeName: blaze.en,
    socksMask: footwear,
    sockCount: footwear,
    sockLegs: [...new Set(legs)],
    maneSide: shown.mane,
    label: `${coat.en} · ${blaze.key === "plain" ? "plain face" : blaze.key}${footwear ? ` · ${footwear} sock${footwear === 1 ? "" : "s"}` : ""}`,
    labelPt: `${coat.pt} · ${blaze.pt}${footwear ? ` · ${footwear} ${footwear === 1 ? "meia" : "meias"}` : ""}`,
  };
}

/** Explicit look for studio renders; same shape as appearanceFor. */
export function appearanceFromSpec({ coat = "bay", socks = 0, blaze = 0 } = {}) {
  const chosen = COATS.find((entry) => entry.key === coat) ?? COATS[0];
  const mark = BLAZES[Math.max(0, Math.min(3, Number(blaze) || 0))];
  const count = Math.max(0, Math.min(4, Number(socks) || 0));
  return {
    version: PHENOTYPE_VERSION, seed: 0, coat: chosen.key,
    coatName: chosen.en, coatNamePt: chosen.pt,
    bodyColor: chosen.body, maneColor: chosen.mane,
    filter: chosen.filter,
    blaze: mark.key, blazeWidth: mark.width, blazeName: mark.en,
    socksMask: count, sockCount: count,
    sockLegs: [1, 2, 3, 4].filter((leg) => count >= leg),
    maneSide: "right",
    label: `${chosen.en} · ${mark.en}${count ? ` · ${count} sock${count === 1 ? "" : "s"}` : ""}`,
    labelPt: `${chosen.pt} · ${mark.pt}${count ? ` · ${count} ${count === 1 ? "meia" : "meias"}` : ""}`,
  };
}

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

/**
 * Coat-coloured identity badge reusing the page's own horse symbol. No new art
 * files and no user text inside the markup.
 */
export function coatSvg(appearance, className = "coat-badge") {
  if (!appearance) return "";
  const socks = appearance.sockLegs ?? [];
  const legX = { 1: 30, 2: 44, 3: 58, 4: 70 };
  const white = "#f2ece0";
  const blaze = appearance.blazeWidth ?? 0;
  return `<svg class="${escape(className)}" viewBox="0 0 120 90" role="img" aria-label="${escape(appearance.label)}">` +
    `<use href="#horse" style="color:${escape(appearance.bodyColor)}"/>` +
    `<path d="M26 33 q10-11 23-11 l0 6 q-13 0-20 9 z" fill="${escape(appearance.maneColor)}" opacity=".9"/>` +
    `<rect x="17" y="32" width="5" height="30" rx="2" fill="${escape(appearance.maneColor)}" opacity=".7"/>` +
    socks.map((leg) => `<rect x="${legX[leg] - 1}" y="67" width="9" height="10" rx="2" fill="${white}"/>`).join("") +
    (blaze ? `<g transform="rotate(-32 93 15)"><rect x="${blaze === 3 ? 90 : 91.5}" y="7" width="${blaze === 1 ? 3 : blaze === 2 ? 1.7 : 4.5}" height="${blaze === 1 ? 5 : blaze === 2 ? 14 : 17}" rx="1.3" fill="${white}"/></g>` : "") +
    `</svg>`;
}
