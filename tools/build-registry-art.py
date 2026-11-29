#!/usr/bin/env python3
"""
Build the production art of the official horse card (assets/registry-card.js) from the source
paintings, which are kept outside the repository.

    python tools/build-registry-art.py <folder with the source PNGs>

Sources (2026-11-29, see assets/art/NOTICE-generated.md): for each bloodline l1..l8 and the foal,
`bust-<line>.png`, `gallop-<line>.png` (not the foal) and, for every pose, a twin of the same
painting with a full white blaze and four white stockings (`<pose>-<line>-marked.png`; the
standing twins are twins of assets/art/plate-<line>.webp). Seven backgrounds `bg-<going>.png`.

Written to assets/art/:
  reg-bust-<line>.webp, reg-gallop-<line>.webp      the plates, bay, no white
  reg-<pose>-<line>-marks.webp                       only the white the twin adds, on transparent
  reg-bg-<going>.webp                                1080 x 1350
and assets/registry-meta.js: for every marks layer, where the face mark and each leg's white are
(fractions of the plate), so the card can show a star, a stripe or a blaze and any number of socks.

Needs Pillow and numpy. Deterministic: the same sources give the same files.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ART = os.path.join(ROOT, "assets", "art")
SRC = sys.argv[1]
LINES = ["l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "foal"]
SIZE = {"bust": 880, "gallop": 1120, "stand": 1024}  # width in pixels
GOINGS = ["sprint", "flying", "mile", "classic", "yielding", "heavy", "staying"]


def alpha_box(img):
    return img.getchannel("A").point(lambda v: 255 if v > 128 else 0).getbbox()


def register(base, twin):
    """Lay the twin on the plate: stretched to its frame, or by the box of its silhouette."""
    twin = twin.convert("RGBA")
    plain = twin.resize(base.size, Image.LANCZOS)
    bb, tb = alpha_box(base), alpha_box(twin)
    boxed = Image.new("RGBA", base.size, (0, 0, 0, 0))
    boxed.paste(twin.crop(tb).resize((bb[2] - bb[0], bb[3] - bb[1]), Image.LANCZOS), (bb[0], bb[1]))
    ba = np.asarray(base.getchannel("A")) > 128
    def iou(img):
        ma = np.asarray(img.getchannel("A")) > 128
        return (ba & ma).sum() / max(1, (ba | ma).sum())
    a, b = iou(plain), iou(boxed)
    return (plain, a) if a >= b else (boxed, b)


def marks_of(base, twin):
    """The white the twin adds: where it is much lighter than the plate and nearly colourless."""
    fitted, score = register(base, twin)
    b = np.asarray(base).astype(np.float32) / 255
    m = np.asarray(fitted).astype(np.float32) / 255
    lum = lambda x: 0.2126 * x[..., 0] + 0.7152 * x[..., 1] + 0.0722 * x[..., 2]
    sat = (m[..., :3].max(-1) - m[..., :3].min(-1)) / np.maximum(m[..., :3].max(-1), 1e-6)
    w = np.clip((lum(m) - lum(b) - 0.12) / 0.18, 0, 1) * np.clip((0.45 - sat) / 0.2, 0, 1) * b[..., 3] * m[..., 3]
    # stray specks (a highlight the twin painted a little brighter) are not markings: keep only
    # the white that belongs to a solid patch, with a margin for its soft edge
    core = np.asarray(Image.fromarray((w * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))) > 128
    near = np.asarray(Image.fromarray((core * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(17))) > 128
    w = w * near
    layer = Image.fromarray((np.dstack([m[..., :3], w]) * 255).astype(np.uint8), "RGBA").filter(ImageFilter.GaussianBlur(0.6))
    return layer, core, score


def runs(profile, floor):
    """Stretches of a 1-D profile above a floor: [(start, end)]."""
    out, start = [], None
    for i, v in enumerate(profile):
        if v > floor and start is None: start = i
        if v <= floor and start is not None: out.append((start, i)); start = None
    if start is not None: out.append((start, len(profile)))
    return out


def regions(w, pose):
    """Where the face mark is, and each leg's white, as fractions [x0, y0, x1, y1] of the plate."""
    h, wd = w.shape
    solid = w.astype(bool)
    ys, xs = np.nonzero(solid)
    if not len(xs): return None, []
    if pose == "bust":
        return [round(xs.min() / wd, 4), round(ys.min() / h, 4), round((xs.max() + 1) / wd, 4), round((ys.max() + 1) / h, 4)], []
    # the horse faces left: the face mark is the white in the front quarter and upper part
    fx, fy = xs < wd * 0.3, ys < h * 0.62
    face = None
    if (fx & fy).any():
        sel = fx & fy
        face = [round(xs[sel].min() / wd, 4), round(ys[sel].min() / h, 4), round((xs[sel].max() + 1) / wd, 4), round((ys[sel].max() + 1) / h, 4)]
    # the legs: the white that is not the face mark, split into four columns of white
    legs_mask = solid.copy()
    if face: legs_mask[: int(face[3] * h) + 2, : int(face[2] * wd) + 2] = False
    cols = legs_mask.sum(0)
    spans = runs(cols, max(1, cols.max() * 0.04))
    spans = [s for s in spans if s[1] - s[0] > wd * 0.006]
    while len(spans) < 4 and spans:  # two legs seen as one: cut the widest at its thinnest column
        k = max(range(len(spans)), key=lambda i: spans[i][1] - spans[i][0])
        a, b = spans[k]
        if b - a < 6: break
        inner = cols[a + (b - a) // 4: b - (b - a) // 4]
        cut = a + (b - a) // 4 + int(np.argmin(inner))
        spans[k: k + 1] = [(a, cut), (cut, b)]
    legs = []
    for a, b in spans[:4]:
        rows = np.nonzero(legs_mask[:, a:b].any(1))[0]
        legs.append([round(a / wd, 4), round(max(0, rows.min() - 2) / h, 4), round(b / wd, 4), round(min(h, rows.max() + 3) / h, 4)])
    return face, legs


def save(img, name, quality=82):
    path = os.path.join(ART, name)
    img.save(path, "WEBP", quality=quality, method=4)
    return os.path.getsize(path)


meta, total, worst = {}, 0, 1.0
for line in LINES:
    for pose in ("bust", "gallop", "stand"):
        if pose == "gallop" and line == "foal": continue
        if pose == "stand":
            base = Image.open(os.path.join(ART, f"plate-{line}.webp")).convert("RGBA")
        else:
            base = Image.open(os.path.join(SRC, f"{pose}-{line}.png")).convert("RGBA")
            base = base.resize((SIZE[pose], round(base.height * SIZE[pose] / base.width)), Image.LANCZOS)
            total += save(base, f"reg-{pose}-{line}.webp")
        layer, w, score = marks_of(base, Image.open(os.path.join(SRC, f"{pose}-{line}-marked.png")))
        worst = min(worst, score)
        total += save(layer, f"reg-{pose}-{line}-marks.webp", 86)
        face, legs = regions(w, pose)
        assert face, f"no face mark found in {pose}-{line}"
        assert pose == "bust" or len(legs) == 4, f"{pose}-{line}: {len(legs)} legs found"
        meta[f"{pose}-{line}"] = {"w": base.width, "h": base.height, "face": face, "legs": legs}
        print(f"{pose:6} {line:5} {base.width}x{base.height} match {score:.3f} legs {len(legs)}")

for going in GOINGS:
    bg = Image.open(os.path.join(SRC, f"bg-{going}.png")).convert("RGB")
    r = max(1080 / bg.width, 1350 / bg.height)
    bg = bg.resize((round(bg.width * r), round(bg.height * r)), Image.LANCZOS)
    x = int((bg.width - 1080) * 0.35); y = (bg.height - 1350) // 2
    total += save(bg.crop((x, y, x + 1080, y + 1350)), f"reg-bg-{going}.webp", 80)

with open(os.path.join(ROOT, "assets", "registry-meta.js"), "w", encoding="utf8", newline="\n") as out:
    out.write("// Generated by tools/build-registry-art.py: do not edit by hand.\n")
    out.write("// For every plate of the official card: its size, and where the white of its markings twin is\n")
    out.write("// (fractions of the plate): the face mark, and each leg from the front of the horse to the back.\n")
    out.write("export const REGISTRY_PLATES = " + json.dumps(meta, indent=1, sort_keys=True) + ";\n")
    out.write("export const REGISTRY_GOINGS = " + json.dumps(GOINGS) + ";\n")
print(f"total {total / 1024:.0f} KB · worst silhouette match {worst:.3f}")
