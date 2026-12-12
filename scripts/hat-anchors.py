# Where hats sit on each pet, frame by frame, stored in the pack's manifest as "hat".
#
# Finding a head from pixels at run time can't cope with every body (ears, gills, a walking cat's back), so
# instead: mark the head once on the pet's idle frame (HEADS below, in sheet pixels: center x, top of the
# skull between the ears, head width), then follow that head through every frame of every animation by
# matching the idle head's pixels (alpha and color) within a small window. The result per frame is the
# point where the hat's brim sits: [x, y], facing right as in the sheet (the app mirrors it when the pet
# turns). s is the hat's pixel size, from the head width.
#   python scripts/hat-anchors.py            all packs listed in HEADS
#   python scripts/hat-anchors.py mango      one pack
import json, os, sys
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'pets')

# pet: (center x, skull top y, head width) on frame 0 of "idle"
HEADS = {
    'mango': (40, 25, 22),
    'pepper': (40, 26, 24),
    'snowball': (43, 25, 24),
    'smokey': (41, 26, 24),
    'kenji': (41, 25, 23),
    'honey': (41, 23, 22),
    'noodle': (41, 24, 22),
    'frost': (42, 27, 24),
    'pebble': (37, 21, 24),
    'maple': (45, 27, 24),
    'clover': (41, 26, 22),
    'nugget': (41, 31, 24),
    'bubbles': (40, 32, 20),
    'chill': (43, 27, 24),
}

# frames the tracker gets wrong, set by hand after looking at every frame with a hat on: (anim, frame) -> [x, y]
# Clover's leap and its sobbing frame fold the ears over the head, so the idle head's outline matches somewhere
# else; Mango curls up to sleep with its head turned, and the outline match lands on its back
FIXES = {
    'clover': {('smile', 2): [41, 20], ('cry', 4): [42, 22]},
    'mango': {('sleep', 0): [44, 39], ('sleep', 1): [44, 40], ('sleep', 2): [44, 41], ('sleep', 3): [44, 40]},
}


def track(pack, head, fixes=None):
    man = json.load(open(os.path.join(pack, 'manifest.json')))
    sheet = Image.open(os.path.join(pack, 'sheet.png')).convert('RGBA')
    c = man['cell']
    cx, top, w = head
    idle = man['animations']['idle']
    ref = np.asarray(sheet.crop((0, idle['row'] * c, c, (idle['row'] + 1) * c))).astype(np.float32)
    # the head patch: from a few rows above the skull (ear tips and empty air: a clear outline even on an
    # all black cat) down about two thirds of a head
    above = 7
    h = max(8, round(w * 0.7)) + above
    x0, y0 = cx - w // 2 - 2, top - above
    w2 = w + 4
    patch = ref[y0 : y0 + h, x0 : x0 + w2]
    pa = patch[..., 3:] / 255
    out = {}

    def best_at(img, cxy, R, pull):
        bx, by = cxy
        best, at = None, (cxy, 0)
        for dy in range(-R, R + 1):
            for dx in range(-R, R + 1):
                xx, yy = x0 + (bx - cx) + dx, y0 + (by - top) + dy
                # off the cell: pad with empty air
                pad = np.zeros((h, w2, 4), np.float32)
                sx0, sy0 = max(0, xx), max(0, yy)
                sx1, sy1 = min(c, xx + w2), min(c, yy + h)
                if sx1 <= sx0 or sy1 <= sy0:
                    continue
                pad[sy0 - yy : sy1 - yy, sx0 - xx : sx1 - xx] = img[sy0:sy1, sx0:sx1]
                wa = pad[..., 3:] / 255
                # the outline counts most; color only where both are opaque
                cost = np.abs(pa - wa).sum() * 4 + (np.abs(patch[..., :3] - pad[..., :3]) * pa * wa).sum() / 255
                cost += pull * (dx * dx + dy * dy)
                if best is None or cost < best:
                    best, at = cost, (bx + dx, by + dy)
        return at, best

    # every frame: a wide search from the idle head and a close one around the frame before (heads rarely
    # teleport); keep whichever matches better. The close one wins ties on look alike blobs (a black cat)
    for name, a in man['animations'].items():
        prev = None
        for f in range(a['frames']):
            img = np.asarray(sheet.crop((f * c, a['row'] * c, (f + 1) * c, (a['row'] + 1) * c))).astype(np.float32)
            at, cost = best_at(img, (cx, top), 24, 0.03)
            if prev is not None:
                at2, cost2 = best_at(img, prev, 6, 0.05)
                if cost2 <= cost * 1.08:
                    at = at2
            out.setdefault(name, []).append([int(at[0]), int(at[1])])
            prev = at
    for (name, f), at in (fixes or {}).items():
        out[name][f] = at
    man['hat'] = {'w': w, 's': 1 if w < 26 else 2, 'frames': out}
    json.dump(man, open(os.path.join(pack, 'manifest.json'), 'w'), indent=2)
    return out


if __name__ == '__main__':
    names = sys.argv[1:] or list(HEADS)
    for n in names:
        out = track(os.path.join(ROOT, n), HEADS[n], FIXES.get(n))
        print(n, {k: v[:3] for k, v in list(out.items())[:4]})
