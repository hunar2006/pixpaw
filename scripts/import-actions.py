# Swap drawn action frames into a pet pack: a Gemini sheet of 6 rows x 6 frames (wave, happy, cry,
# picked up, fall, swat) for one animal, drawn in the same style as the lineup.
#   python scripts/import-actions.py art/mango-actions.jpg assets/pets/mango   (needs Pillow, numpy, scipy)
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, PACK = sys.argv[1], sys.argv[2]
ROWS = ['wave', 'smile', 'cry', 'dragged', 'fall', 'swat']
FPS = dict(wave=8, smile=10, cry=6, dragged=6, fall=1, swat=12)

man = json.load(open(os.path.join(PACK, 'manifest.json')))
sheet = Image.open(os.path.join(PACK, 'sheet.png')).convert('RGBA')
C = man['cell']
GROUND = C - 3

im = np.array(Image.open(SRC).convert('RGB')).astype(np.float64)
H, W, _ = im.shape
white = (im.min(axis=2) > 222) & (im.max(axis=2) - im.min(axis=2) < 30)
# white animals: JPEG can leave tiny gaps in the outline, and a plain flood fill would leak through them
# and eat the white fur. So the fill can't pass within 2px of any outline pixel; the thin white halo that
# leaves outside the outline is trimmed afterwards.
barrier = ndimage.binary_dilation(~white, iterations=2)
lab, _ = ndimage.label(white & ~barrier)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = ndimage.binary_dilation(np.isin(lab, list(edge)), iterations=3) & white
fg = ndimage.binary_opening(~bg, iterations=1)
lab2, n2 = ndimage.label(fg)
sizes = ndimage.sum(fg, lab2, range(1, n2 + 1))
objs = ndimage.find_objects(lab2)
big = [objs[i] for i in range(n2) if sizes[i] > 3000 * (W / 2576) ** 2]

# rows and columns from the big sprites' centers, then cell bands halfway between them
def centers(vals, k):
    vals = sorted(vals)
    gaps = sorted(range(1, len(vals)), key=lambda i: vals[i] - vals[i - 1])[-(k - 1):]
    cuts = sorted(gaps)
    groups, start = [], 0
    for c in cuts + [len(vals)]:
        groups.append(vals[start:c]); start = c
    return [sum(g) / len(g) for g in groups]
rc = centers([(o[0].start + o[0].stop) / 2 for o in big], 6)
cc = centers([(o[1].start + o[1].stop) / 2 for o in big], 6)
rb = [0] + [int((rc[i] + rc[i + 1]) / 2) for i in range(5)] + [H]
cb = [0] + [int((cc[i] + cc[i + 1]) / 2) for i in range(5)] + [W]

# scale: the drawn standing pose (wave, frame 1) should be as tall as the pack's idle frame
idle_h = int(np.ptp(np.nonzero(np.array(sheet.crop((0, 0, C, C)))[:, :, 3].any(axis=1))[0])) + 1
ys0 = np.nonzero(fg[rb[0]:rb[1], cb[0]:cb[1]].any(axis=1))[0]
scale = (np.ptp(ys0) + 1) / idle_h
if len(sys.argv) > 3:  # override when the lineup idle is a different pose (otter sits upright)
    scale = float(sys.argv[3])

GAPS = os.environ.get('GAPS') == '1'

def shrink(mask, rgb):
    h, w = mask.shape
    nh, nw = max(1, round(h / scale)), max(1, round(w / scale))
    out = np.zeros((nh, nw, 4), np.uint8)
    for y in range(nh):
        for x in range(nw):
            y0, y1 = int(y * h / nh), max(int(y * h / nh) + 1, int((y + 1) * h / nh))
            x0, x1 = int(x * w / nw), max(int(x * w / nw) + 1, int((x + 1) * w / nw))
            mm = mask[y0:y1, x0:x1]
            if mm.mean() < 0.5:
                continue
            out[y, x, :3] = np.median(rgb[y0:y1, x0:x1][mm], axis=0)
            out[y, x, 3] = 255
    # paper showing between legs: small near white specks in the lower part (legs, never eyes)
    # next to the outside become transparent. Opt in (GAPS=1): it would also eat white paws.
    opaque = out[:, :, 3] > 0
    if GAPS and opaque.any():
        paper = opaque & (out[:, :, :3].min(axis=2) >= 215)
        paper[: int(nh * 0.6)] = False
        lab, n = ndimage.label(paper)
        near_out = ndimage.binary_dilation(~opaque, np.ones((3, 3)), iterations=2)
        near_out[-2:] = True
        gap = np.zeros_like(paper)
        for i in range(1, n + 1):
            comp = lab == i
            if comp.sum() <= 6 and (comp & near_out).any():
                gap |= comp
        out[gap] = 0
    return Image.fromarray(out, 'RGBA')

rows = {}
for r, name in enumerate(ROWS):
    cells = []
    floor = max(np.nonzero(fg[rb[r]:rb[r + 1]].any(axis=1))[0]) + rb[r]  # the row's lowest pixel = its ground
    for c in range(6):
        m = fg[rb[r]:rb[r + 1], cb[c]:cb[c + 1]]
        ys, xs = np.nonzero(m)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        spr = shrink(m[y0:y1, x0:x1], im[rb[r]:rb[r + 1], cb[c]:cb[c + 1]][y0:y1, x0:x1])
        # keep the drawn height above the ground (jumps stay jumps) and the offset from the column center
        lift = (floor - (rb[r] + y1)) / scale
        dx = ((cb[c] + (x0 + x1) / 2) - cc[c]) / scale
        cells.append((spr, lift, dx))
    rows[name] = cells

# MATCH=1: Gemini drew this sheet in a different shade than the lineup; scale the new
# frames' colors so their median matches the pack's idle frame
if os.environ.get('MATCH') == '1':
    idle = np.array(sheet.crop((0, 0, C, C))).astype(float)
    target = np.median(idle[idle[:, :, 3] > 0][:, :3], axis=0)
    allpx = np.concatenate([np.array(s)[np.array(s)[:, :, 3] > 0][:, :3] for cells in rows.values() for s, _, _ in cells])
    gain = target / np.maximum(np.median(allpx, axis=0), 1)
    print('color gain', np.round(gain, 2))
    for name, cells in rows.items():
        fixed = []
        for spr, lift, dx in cells:
            arr = np.array(spr).astype(float)
            arr[:, :, :3] = np.clip(arr[:, :, :3] * gain, 0, 255)
            fixed.append((Image.fromarray(arr.astype(np.uint8), 'RGBA'), lift, dx))
        rows[name] = fixed

# one palette with the pack's own colors plus the new frames
def pal_strip(imgs):
    strip = Image.new('RGBA', (sum(i.width for i in imgs), max(i.height for i in imgs)))
    x = 0
    for i in imgs:
        strip.paste(i, (x, 0)); x += i.width
    return strip
new = [s for cells in rows.values() for s, _, _ in cells]
pal = pal_strip([sheet] + new).convert('RGB').quantize(64, method=Image.Quantize.FASTOCTREE)

def place(spr, lift, dx):
    q = spr.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA')
    q.putalpha(spr.getchannel('A'))
    tmp = Image.new('RGBA', (C * 3, C * 3))
    tmp.alpha_composite(q, (round((C - q.width) / 2 + dx) + C, round(GROUND - q.height - lift) + C))
    return tmp.crop((C, C, 2 * C, 2 * C))

# rebuild the sheet: untouched rows copied over, drawn rows replaced
order = sorted(man['animations'], key=lambda k: man['animations'][k]['row'])
frames = {k: [sheet.crop((f * C, a['row'] * C, (f + 1) * C, (a['row'] + 1) * C)) for f in range(a['frames'])]
          for k, a in man['animations'].items()}
for name, cells in rows.items():
    placed = [place(*cell) for cell in cells]
    # fall plays frame 0 in the air and frame 1 on landing: the upside down tumble, then the squashed landing
    frames[name] = [placed[1], placed[4]] if name == 'fall' else placed
    if name not in order:
        order.append(name)
cols = max(len(v) for v in frames.values())
out = Image.new('RGBA', (cols * C, len(order) * C))
for r, k in enumerate(order):
    for f, cell in enumerate(frames[k]):
        out.alpha_composite(cell, (f * C, r * C))
    fps = FPS.get(k, man['animations'].get(k, {}).get('fps', 6))
    man['animations'][k] = {'row': r, 'frames': len(frames[k]), 'fps': fps}
out.save(os.path.join(PACK, 'sheet.png'))
json.dump(man, open(os.path.join(PACK, 'manifest.json'), 'w'), indent=2)
print('scale', round(scale, 2), 'rows', [len(frames[k]) for k in order])
