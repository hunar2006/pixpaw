# Redraw a pack's base poses from a Gemini strip of 4 poses in one row (stand, walk, sit, sleep),
# sized to match the pack's drawn wave frame. Rebuilds idle, walk, sit, sleep and play; keeps the rest.
# For a pet whose action sheet came out in a different body shape than its lineup poses.
#   python scripts/import-poses.py art/noodle-poses.jpg assets/pets/noodle   (needs Pillow, numpy, scipy)
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, PACK = sys.argv[1], sys.argv[2]
man = json.load(open(os.path.join(PACK, 'manifest.json')))
sheet = Image.open(os.path.join(PACK, 'sheet.png')).convert('RGBA')
C = man['cell']
GROUND = C - 3

im = np.array(Image.open(SRC).convert('RGB')).astype(np.float64)
white = (im.min(axis=2) > 222) & (im.max(axis=2) - im.min(axis=2) < 30)
barrier = ndimage.binary_dilation(~white, iterations=2)
lab, _ = ndimage.label(white & ~barrier)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = ndimage.binary_dilation(np.isin(lab, list(edge)), iterations=3) & white
fg = ndimage.binary_opening(~bg, iterations=1)
lab2, n2 = ndimage.label(fg)
sizes = ndimage.sum(fg, lab2, range(1, n2 + 1))
objs = ndimage.find_objects(lab2)
big = sorted([objs[i] for i in range(n2) if sizes[i] > sizes.max() * 0.2], key=lambda s: s[1].start)
assert len(big) == 4, f'found {len(big)} poses, expected 4'

# scale: the standing pose as tall as the pack's drawn wave frame
wave = man['animations']['wave']['row']
a = np.array(sheet.crop((0, wave * C, C, (wave + 1) * C)))[:, :, 3]
target_h = int(np.ptp(np.nonzero(a.any(axis=1))[0])) + 1
scale = (big[0][0].stop - big[0][0].start) / target_h

def shrink(sl):
    m, rgb = fg[sl], im[sl]
    h, w = m.shape
    nh, nw = max(1, round(h / scale)), max(1, round(w / scale))
    out = np.zeros((nh, nw, 4), np.uint8)
    for y in range(nh):
        for x in range(nw):
            y0, y1 = int(y * h / nh), max(int(y * h / nh) + 1, int((y + 1) * h / nh))
            x0, x1 = int(x * w / nw), max(int(x * w / nw) + 1, int((x + 1) * w / nw))
            mm = m[y0:y1, x0:x1]
            if mm.mean() < 0.5:
                continue
            out[y, x, :3] = np.median(rgb[y0:y1, x0:x1][mm], axis=0)
            out[y, x, 3] = 255
    return Image.fromarray(out, 'RGBA')

raw = [shrink(s) for s in big]
strip = Image.new('RGBA', (sum(r.width for r in raw) + sheet.width, max(max(r.height for r in raw), sheet.height)))
strip.paste(sheet, (0, 0))
x = sheet.width
for r in raw:
    strip.paste(r, (x, 0)); x += r.width
pal = strip.convert('RGB').quantize(64, method=Image.Quantize.FASTOCTREE)
def q(s):
    o = s.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA')
    o.putalpha(s.getchannel('A'))
    return o
stand, walk, sit, sleep = [q(r) for r in raw]

def place(s, dx=0, dy=0, sx=1.0, sy=1.0, rot=0):
    if sx != 1 or sy != 1:
        s = s.resize((max(1, round(s.width * sx)), max(1, round(s.height * sy))), Image.NEAREST)
    if rot:
        s = s.rotate(rot, resample=Image.NEAREST, expand=True)
    tmp = Image.new('RGBA', (C * 3, C * 3))
    tmp.alpha_composite(s, (round((C - s.width) / 2 + dx) + C, round(GROUND - s.height + dy) + C))
    return tmp.crop((C, C, 2 * C, 2 * C))

new = {
    'idle': [place(stand), place(stand, sy=0.97, sx=1.02), place(stand, sy=0.95, sx=1.03), place(stand, sy=0.97, sx=1.02)],
    'walk': [place(stand), place(stand, dy=-1), place(walk), place(walk, dy=-1)],
    'sit': [place(sit), place(sit, sy=0.97, sx=1.02)],
    'sleep': [place(sleep), place(sleep, sy=0.95, sx=1.03), place(sleep, sy=0.92, sx=1.05), place(sleep, sy=0.95, sx=1.03)],
    'play': [place(walk, sy=0.85, sx=1.1), place(walk, sy=0.85, sx=1.1, dx=-1), place(walk, sy=0.85, sx=1.1, dx=1),
             place(walk, dy=-8, rot=-8, sx=0.95, sy=1.08), place(walk, dy=-5, dx=3, rot=-4), place(stand, sy=0.9, sx=1.08)],
}
order = sorted(man['animations'], key=lambda k: man['animations'][k]['row'])
frames = {k: new.get(k) or [sheet.crop((f * C, v['row'] * C, (f + 1) * C, (v['row'] + 1) * C)) for f in range(v['frames'])]
          for k, v in man['animations'].items()}
cols = max(len(v) for v in frames.values())
out = Image.new('RGBA', (cols * C, len(order) * C))
for r, k in enumerate(order):
    for f, cell in enumerate(frames[k]):
        out.alpha_composite(cell, (f * C, r * C))
    man['animations'][k]['frames'] = len(frames[k])
out.save(os.path.join(PACK, 'sheet.png'))
frames['idle'][0].save(os.path.join(PACK, 'sprite.png'))
json.dump(man, open(os.path.join(PACK, 'manifest.json'), 'w'), indent=2)
print('scale', round(scale, 2), 'poses', [r.size for r in raw])
