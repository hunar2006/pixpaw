# Turn the 14 animal lineup sheet (art/animals-lineup.jpg, drawn with Gemini) into Pixpaw pet packs:
# cut each sprite, shrink it to its native pixel size, then build every animation from the 5 drawn
# poses (idle, walk A, walk B, sit, sleep).
#   python scripts/import-lineup.py art/animals-lineup.jpg assets/pets   (needs Pillow, numpy, scipy)
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC = sys.argv[1]
OUT = sys.argv[2]
PIX = 4.0          # sheet pixels per art pixel
C = 64             # cell size of the pack
GROUND = 61        # feet line inside the cell

ANIMALS = [
    ('mango', 'Mango', 'orange tabby cat'), ('pepper', 'Pepper', 'black cat'),
    ('snowball', 'Snowball', 'fluffy white Persian cat'), ('smokey', 'Smokey', 'gray tabby kitten'),
    ('kenji', 'Kenji', 'shiba inu puppy'), ('honey', 'Honey', 'golden retriever puppy'),
    ('noodle', 'Noodle', 'dachshund'), ('frost', 'Frost', 'polar bear cub'),
    ('pebble', 'Pebble', 'sea otter'), ('maple', 'Maple', 'red panda'),
    ('clover', 'Clover', 'white bunny'), ('nugget', 'Nugget', 'hamster'),
    ('bubbles', 'Bubbles', 'axolotl'), ('chill', 'Chill', 'capybara'),
]

im = np.array(Image.open(SRC).convert('RGB')).astype(np.float64)
H, W, _ = im.shape
scale = W / 2576 * PIX  # the sheet may arrive at other sizes
white = (im.min(axis=2) > 222) & (im.max(axis=2) - im.min(axis=2) < 30)
lab, _ = ndimage.label(white)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
fg = ndimage.binary_opening(~np.isin(lab, list(edge)), iterations=1)
lab2, n2 = ndimage.label(fg)
sizes = ndimage.sum(fg, lab2, range(1, n2 + 1))
objs = ndimage.find_objects(lab2)
sprites = [(objs[i], i + 1) for i in range(n2) if sizes[i] > 1500 * (W / 2576) ** 2]
assert len(sprites) == 70, f'found {len(sprites)} sprites, expected 70'
# 7 rows by vertical center, 10 per row by x
sprites.sort(key=lambda s: (s[0][0].start + s[0][0].stop) / 2)
rows = [sorted(sprites[r * 10:(r + 1) * 10], key=lambda s: s[0][1].start) for r in range(7)]

def shrink(sl, lid):
    """cut one sprite and shrink it to art pixels: average only its own pixels, so no white fringe"""
    ys, xs = sl
    m = fg[ys, xs]  # the whole foreground in the box, holes included (eye shines, white fur)
    rgb = im[ys, xs]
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
            c = rgb[y0:y1, x0:x1][mm]
            # the most common color in the block (median is crisper than mean for pixel art)
            out[y, x, :3] = np.median(c, axis=0)
            out[y, x, 3] = 255
    return Image.fromarray(out, 'RGBA')

def quantize(frames, colors=24):
    """one shared palette per animal keeps every frame the same colors"""
    strip = Image.new('RGBA', (sum(f.width for f in frames), max(f.height for f in frames)))
    x = 0
    for f in frames:
        strip.paste(f, (x, 0)); x += f.width
    pal = strip.convert('RGB').quantize(colors, method=Image.Quantize.MEDIANCUT)
    out = []
    for f in frames:
        q = f.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA')
        q.putalpha(f.getchannel('A'))
        out.append(q)
    return out

def place(sprite, dx=0, dy=0, sx=1.0, sy=1.0, rot=0, flip=False):
    """put a sprite in a cell, feet on the ground line, with squash/stretch, offset and rotation"""
    s = sprite
    if sx != 1 or sy != 1:
        s = s.resize((max(1, round(s.width * sx)), max(1, round(s.height * sy))), Image.NEAREST)
    if flip:
        s = s.transpose(Image.FLIP_LEFT_RIGHT)
    if rot:
        s = s.rotate(rot, resample=Image.NEAREST, expand=True)
    x = round((C - s.width) / 2 + dx)
    y = round(GROUND - s.height + dy)
    # draw on a bigger canvas and crop, so anything poking past the cell edge is simply cut off
    tmp = Image.new('RGBA', (C * 3, C * 3))
    tmp.alpha_composite(s, (x + C, y + C))
    return tmp.crop((C, C, 2 * C, 2 * C))

def tears(cell, color=(110, 180, 255, 255)):
    """two little tear streaks under the eyes: find the eyes as the darkest pixels in the top third"""
    a = np.array(cell)
    ys, xs = np.nonzero(a[:, :, 3])
    if not len(ys):
        return cell
    top, bot = ys.min(), ys.max()
    head = a[top:top + (bot - top) // 2]
    lum = head[:, :, :3].sum(axis=2) + (head[:, :, 3] == 0) * 999
    flat = np.argsort(lum, axis=None)[:6]
    pts = [np.unravel_index(i, lum.shape) for i in flat]
    for (yy, xx) in pts[:2]:
        for k in range(2, 4):
            if top + yy + k < C:
                a[top + yy + k, xx] = color
    return Image.fromarray(a)

def build_pet(slug, name, frames):
    idle, wa, wb, sit, sleep = frames
    A = {}
    A['idle'] = [place(idle), place(idle, sy=0.97, sx=1.02), place(idle, sy=0.95, sx=1.03), place(idle, sy=0.97, sx=1.02)]
    A['walk'] = [place(wa), place(wa, dy=-1), place(wb), place(wb, dy=-1)]
    A['sit'] = [place(sit), place(sit, sy=0.97, sx=1.02)]
    A['sleep'] = [place(sleep), place(sleep, sy=0.95, sx=1.03), place(sleep, sy=0.92, sx=1.05), place(sleep, sy=0.95, sx=1.03)]
    A['wave'] = [place(sit, rot=r) for r in (0, 6, 10, 6, 0, -4)]
    A['smile'] = [place(idle, sy=0.9, sx=1.08), place(idle, dy=-4, sy=1.05), place(idle, dy=-7), place(idle, dy=-4), place(idle, sy=0.92, sx=1.06), place(idle)]
    A['cry'] = [tears(place(sit, dx=d, sy=0.97)) for d in (0, 1, 0, -1)]
    # held up by the scruff: head up, body and legs hanging, swinging a little
    A['dragged'] = [place(idle, rot=62 + s, dy=-2, sy=1.06, sx=0.95) for s in (0, 6, 0, -6)]
    A['fall'] = [place(wa, rot=10, dy=-4, sy=1.05), place(idle, sy=0.82, sx=1.15)]
    A['play'] = [place(wa, sy=0.85, sx=1.1), place(wa, sy=0.85, sx=1.1, dx=-1), place(wa, sy=0.85, sx=1.1, dx=1), place(wb, dy=-8, rot=-8, sx=0.95, sy=1.08), place(wb, dy=-5, dx=3, rot=-4), place(idle, sy=0.9, sx=1.08)]
    A['swat'] = [place(idle, sx=1.04, sy=0.95, dx=-1), place(idle, rot=8, dx=-2), place(wb, rot=-10, dx=3, sx=1.06), place(wb, rot=-14, dx=5, sx=1.08), place(wa, rot=-6, dx=3), place(idle)]
    fps = dict(idle=4, walk=8, sit=2, sleep=1.5, wave=8, smile=10, cry=7, dragged=6, fall=1, play=10, swat=14)
    order = ['idle', 'walk', 'sit', 'sleep', 'wave', 'smile', 'cry', 'dragged', 'fall', 'play', 'swat']
    cols = max(len(A[k]) for k in order)
    sheet = Image.new('RGBA', (cols * C, len(order) * C))
    man = {'format': 'pixpaw-pet/1', 'name': name, 'cell': C, 'facing': 'right', 'animations': {}}
    for r, k in enumerate(order):
        for f, cell in enumerate(A[k]):
            sheet.alpha_composite(cell, (f * C, r * C))
        man['animations'][k] = {'row': r, 'frames': len(A[k]), 'fps': fps[k]}
    d = os.path.join(OUT, slug)
    os.makedirs(d, exist_ok=True)
    sheet.save(os.path.join(d, 'sheet.png'))
    A['idle'][0].save(os.path.join(d, 'sprite.png'))
    json.dump(man, open(os.path.join(d, 'manifest.json'), 'w'), indent=2)
    return sheet

previews = []
for r in range(7):
    for half in range(2):
        slug, name, kind = ANIMALS[r * 2 + half]
        raw = [shrink(sl, lid) for sl, lid in rows[r][half * 5:(half + 1) * 5]]
        frames = quantize(raw)
        sheet = build_pet(slug, name, frames)
        previews.append((name, raw, sheet))
        print(slug, [f.size for f in raw])

