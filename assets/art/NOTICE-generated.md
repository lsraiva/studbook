# Generated artwork

| Files | Source | Date | Model |
|---|---|---|---|
| `plate-l1.webp` … `plate-l8.webp`, `plate-foal.webp`, `plate-stallion.webp` | Higgsfield (owner's account), generated for this game | 2026-11-25 | GPT Image 2.6 via Higgsfield, quality high, 2K, transparent background |

- **Brief and prompts:** `docs/art/BRIEF-HORSE-ART.md`. `plate-l1` was generated from the base prompt with a sprinter conformation line. The other nine used `plate-l1` as a style reference, with the lineage conformation lines from the brief.
- **Processing here:** downscaled to 1024 × 680 and encoded as WebP (quality 0.82) with alpha; no other edits. In the game they are repainted per coat by `assets/coat-portrait.js`.
- **Terms:** use is subject to Higgsfield's and the model provider's terms for the owner's plan. Confirm commercial use before any sale of the images themselves. The images are not NFT media.
- **Other art:** older plates (`l1`–`l8`, `foal`, `stallion`, hero images) are unchanged and still used by the landing page and some scenes. The 3D model has its own licence (`assets/models/NOTICE.txt`).

## Race art (2026-11-26)

| Files | Source | Model |
|---|---|---|
| `race-gallop.webp` | Higgsfield, owner's account | GPT Image 2.6, high, 2K, transparent; 8-frame gallop cycle in a 4 × 2 grid, using `plate-l1` as the style reference. Jockey in plain white silks so the game can tint them per stable. |
| `race-grandstand.webp` | Higgsfield, owner's account | GPT Image 2.6, high, 2K; wide grandstand panorama at golden hour. |

- Cost: 4 credits. Downscaled to WebP (1600 px and 2048 px wide); no other edits.
- Same terms note as above.

## Stable art (2026-11-26)

| Files | Source | Model |
|---|---|---|
| `paddock-day.webp`, `paddock-dusk.webp` | Higgsfield, owner's account | GPT Image 2.6, high, 2K, 21:9; empty stud-farm paddock (barn, white rail fence, open pasture), morning and dusk. No animals, so the game places the player's own horses on it. |

- Cost: 4 credits. Downscaled to 1920 px wide WebP (quality 0.8); no other edits.
- Same terms note as above.

## Landing hero loop (2026-11-26)

| Files | Source | Model |
|---|---|---|
| `hero-loop.mp4`, `hero-loop.webm` | Higgsfield, owner's account | MAGI-2 (Sand AI), 1080p, 21:9, 8 s, no audio, with `hero-wide.webp` as first and last frame; a still-camera cinemagraph (mane, mist, light). |

- Cost: 64 credits. Two MAGI-2 takes (40) and one Seedance 2.5 480p draft (24) for comparison; the first MAGI-2 take was used and the Seedance draft was not finalised.
- **Processing here:** the last second is blended frame by frame into the first, so the loop has no seam (wrap SSIM 0.983 against 0.990 between ordinary frames). Scaled to 1920 px wide and encoded as H.264 (CRF 23, 1.9 MB) and VP9 (CRF 36, 0.6 MB). No audio.
- Same terms note as above.

## Official card art (2026-11-28 and 2026-11-29)

| Files | Source | Model |
|---|---|---|
| `reg-bust-l1.webp` … `reg-bust-l8.webp`, `reg-bust-foal.webp` | Higgsfield, owner's account | GPT Image 2.6, high, 2K, transparent, 4:5; head-and-shoulders portrait of each bloodline, using its `plate-*` as the subject reference and the L1 portrait as the pose reference. |
| `reg-gallop-l1.webp` … `reg-gallop-l8.webp` | Higgsfield, owner's account | GPT Image 2.6, high, 2K, transparent, 3:2; each bloodline at full gallop, no rider. |
| `reg-<pose>-<line>-marks.webp` (26 files) | Higgsfield, owner's account, then processed here | Seedream 5.5, 2K, transparent: an edit of each plate adding a full white blaze and four white stockings. Only the white the twin adds is kept (`tools/build-registry-art.py`). |
| `reg-bg-sprint.webp` … `reg-bg-staying.webp` (7 files) | Higgsfield, owner's account | GPT Image 2.6, high, 2K, 4:5; an empty racecourse for each going. |

- Cost: 11 credits (pilot, 6 images) and 76 credits (set, 44 images); no image was redone.
- Processing here: `tools/build-registry-art.py` resizes the plates (880 px and 1120 px wide), registers each twin on its plate, keeps the white as a transparent layer, finds where the face mark and each leg's white are (`assets/registry-meta.js`), and crops the backgrounds to 1080 × 1350. The source PNGs are kept outside the repository.
- Prompts: in `docs/execution/RELEASE-0.66.md`.
- **Terms: these images are meant to become the picture of the horse token. Confirm, in the terms of the owner's Higgsfield plan and of each model provider, that this use (including sale) is allowed before any token with this picture is sold. Not confirmed yet.**
