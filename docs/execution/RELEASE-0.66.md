# Release 0.66.0 — the official card

State: **deployed** 2026-11-29 to `studbook-luann` (gru), revision `550c9ba483e65f9b4cad5830eea575c817b6a313`. Pre-deploy backup `20261129T143938Z` (SHA256 `bc459963…b63b`, matched on the machine), restore tested: 20 accounts, 636 horses, 0 problems. All 50 card art files answer 200 in production.

Every horse now has one official picture, the **Registro oficial**: the same in the game, when shared, and (later) as the picture of its token. It replaces the share card of 0.58.

## How the card is made

It is not generated per horse. It is composed in the browser, always the same way, from layers:

| Layer | From |
|---|---|
| Background | one of seven racecourses (one per going), fixed by the horse's bloodline, season of birth, parents and id |
| Plate | a painting of the horse's bloodline (or of the foal, until it is two) in one of three poses: portrait, standing, gallop |
| Coat | the plate repainted in the horse's coat (`remapPixels`) |
| Markings | the white of a twin of the same painting, shown where the look says: star, stripe or blaze; one to four socks |
| Frame | name, bloodline and specialty, look, number, season of birth, seal (gold for a stakes winner) |

`Compartilhar` hands the PNG (1080 × 1350) to the system share sheet, or saves it. Nothing is uploaded.

## What changed

- `assets/registry-card.js` (new): `drawRegistryCard`, `shareRegistryCard`, `plateOf`, `goingOf`, `shapeFace`.
- `assets/registry-meta.js` (generated): size, face-mark box and leg boxes of each plate.
- `tools/build-registry-art.py` (new): builds the production art and the meta from the source paintings.
- `assets/art/reg-*.webp`: 50 files, 4.3 MB. Loaded only when a card is opened.
- `assets/coat-portrait.js`: **light coats fixed everywhere** (yard, market, birth, race card): grey, palomino and cremello had lost their form (they looked like plaster); they now get a steeper curve, warm darks and less white specular. A roan now has white hairs through its coat instead of being a pinkish chestnut. Bay, chestnut, buckskin and black are painted exactly as before (asserted on fixed pixels).
- `assets/ui.js`: the horse sheet's and the birth scene's button is now `ficha oficial`; it opens the card with the three poses. `assets/share-card.js` is removed.
- `assets/engine.js`: the view of a horse carries `bornSeason` (public: its age already tells it).

## Tests

- `tests/registry.test.mjs` (27 checks): all art present and within size; regions sane; plate and racecourse rules; face shapes; coats (form on grey, cream stays cream, dark coats unchanged, roan speckle repeatable).
- `tests/browser/registry-card.spec.mjs`: the sheet opens the card, three poses, PNG saved, nothing sent; markings appear where and only where asked (socks 0/2/4, star < stripe < blaze); eight coats; gold frame; foal; fits a phone.
- Proof drawn by the game's own code: `docs/execution/registry-0.66-proof.jpg`.

## Known limits

- **The yard's small portraits still draw markings geometrically**, while the card uses the painted ones. Same marks, slightly different shape. Unifying them is the next step.
- A horse's racecourse depends on its game id, which the token does not store as such; before the token exists the rule must be re-based on token fields only (a one-line change, but it will move some backgrounds).
- The number on the card is the game id, not a token id.
- Commercial terms of the art for use as token media are **not confirmed** (see `assets/art/NOTICE-generated.md`).
- The native share sheet on a phone was not tested (no device here); the download path is.

## Prompts

Portrait: "Head-and-shoulders portrait of the thoroughbred shown full-body in the first reference image, painted in exactly the pose, framing, crop, lighting and painterly photorealistic style of the second reference image: three-quarter view, head facing left … Keep this horse's own build: [bloodline line]. Rich bay coat with black mane and forelock, no white markings at all … transparent background, no tack."

Gallop: "The thoroughbred shown standing in the first reference image, now at full gallop without rider, in exactly the pose, framing, scale, lighting and painterly photorealistic style of the second reference image … no white markings at all … transparent background."

Markings twin: "Edit this exact image and change only the white markings; keep the horse, pose, size, position, lighting, colours and transparent background pixel-for-pixel identical everywhere else. Add a wide pure white blaze … and four tall pure white stockings … Nothing else changes."

Backgrounds: "Empty turf racecourse [going and light], painterly photorealism, premium editorial style … a clear open area in the centre and lower two thirds for a subject to be placed there later. No horses, no people, no text, no logos."

## Rollback

Deploy the previous revision; nothing to migrate.
