# The starter kitten: a rigged pixel cat drawn from parts (body, head, ears, legs, tail, face) at 1x in a
# 64px cell, posed frame by frame. Run it to rebuild assets/pets/kitten and docs/kitten-sheet.png.
import math, json, sys
from PIL import Image, ImageDraw

C = 64
OUT = (52, 30, 38, 255)
FUR = (247, 160, 72, 255)
FUR_D = (214, 112, 46, 255)
FUR_L = (255, 206, 140, 255)
BELLY = (255, 239, 214, 255)
PINK = (255, 150, 170, 255)
EYE = (40, 26, 40, 255)
WHITE = (255, 255, 255, 255)
BLUSH = (255, 128, 128, 255)
TEAR = (120, 190, 255, 255)

def ell(d, cx, cy, rx, ry, c):
    d.ellipse([round(cx - rx), round(cy - ry), round(cx + rx), round(cy + ry)], fill=c)

def poly(d, pts, c):
    d.polygon([(round(x), round(y)) for x, y in pts], fill=c)

def outline(img):
    px = img.load(); w, h = img.size
    src = [[px[x, y][3] > 0 for x in range(w)] for y in range(h)]
    for y in range(h):
        for x in range(w):
            if src[y][x]: continue
            for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                nx, ny = x+dx, y+dy
                if 0 <= nx < w and 0 <= ny < h and src[ny][nx]:
                    px[x, y] = OUT; break
    return img

def tail(d, x0, y0, ang, curl, length=16, thick=3.2):
    # a chain of circles, bending more toward the tip
    pts = []
    x, y, a = x0, y0, ang
    for i in range(length):
        pts.append((x, y, thick * (1 - i / length * 0.35)))
        a += curl / length
        x += math.cos(a); y += math.sin(a)
    for i, (px_, py_, r) in enumerate(pts):
        ell(d, px_, py_, r, r, FUR if i < length - 4 else FUR_D)
    # stripes
    for i in range(3, length - 3, 4):
        px_, py_, r = pts[i]
        ell(d, px_, py_, r * 0.55, r * 0.55, FUR_D)

def draw_cat(p):
    """p: dict of pose params"""
    img = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    g = 59 + p.get('y', 0)                     # ground line for the paws
    sq = p.get('squash', 0)                    # +: squashed, -: stretched
    bx, by = 28 + p.get('bx', 0), g - 9 + sq * 0.5 + p.get('by', 0)
    brx, bry = 12 + sq * 0.8, 8 - sq * 0.6
    hx, hy = 40 + p.get('hx', 0), g - 23 + sq + p.get('hy', 0)
    # tail behind everything
    if not p.get('notail'):
        tail(d, bx - brx + 3, by - 2, p.get('tail_a', -2.4), p.get('tail_c', 1.6), p.get('tail_len', 16))
    # back legs, then body, then front legs
    legs = p.get('legs', [0, 0, 0, 0])  # x offsets for back-far, back-near, front-far, front-near
    lift = p.get('lift', [0, 0, 0, 0])
    def leg(x, ly, c):
        d.rectangle([round(x), round(by + 2 - ly), round(x + 3), round(g - ly)], fill=c)
        ell(d, x + 1.5, g - ly, 2.2, 1.6, BELLY if c == FUR else FUR)   # white socks on the near paws
    if not p.get('noleg'):
        leg(bx - 9 + legs[0], lift[0], FUR_D)
        leg(bx + 5 + legs[2], lift[2], FUR_D)
    ell(d, bx, by, brx, bry, FUR)
    ell(d, bx - 1, by + bry * 0.55, brx * 0.7, bry * 0.35, FUR_L)   # soft underside
    for i in (-5, -1, 3):  # back stripes
        d.line([(round(bx + i), round(by - bry + 1)), (round(bx + i - 1), round(by - bry + 4))], fill=FUR_D, width=2)
    if not p.get('noleg'):
        leg(bx - 6 + legs[1], lift[1], FUR)
        leg(bx + 8 + legs[3], lift[3], FUR)
    # a raised arm goes behind the head; the paw itself is drawn in front later
    if p.get('paw'):
        ax, ay = p['paw']
        d.line([(round(hx + 4), round(by - 2)), (round(hx + ax), round(hy + ay))], fill=FUR, width=5)
    # head
    hr = 13
    # ears
    et = p.get('ear', 0)
    for side, ex in ((-1, hx - 8), (1, hx + 8)):
        tip = (ex + side * 2 + (et if side > 0 else 0), hy - hr - 4 + abs(et) * 0.3)
        poly(d, [(ex - 5, hy - hr + 6), tip, (ex + 5, hy - hr + 6)], FUR)
        poly(d, [(ex - 2.5, hy - hr + 5), (tip[0], tip[1] + 4), (ex + 2.5, hy - hr + 5)], PINK)
    ell(d, hx - 3, hy + hr - 3, 6, 5, BELLY)                 # chest bib under the chin
    ell(d, hx, hy, hr + 1, hr - 1, FUR)
    ell(d, hx, hy + 4, hr - 3, hr - 6, FUR_L)        # muzzle and cheeks
    for i in (-4, 0, 4):                              # forehead stripes
        d.line([(round(hx + i), round(hy - hr + 1)), (round(hx + i), round(hy - hr + 4))], fill=FUR_D, width=1)
    # face
    ey = hy + 1 + p.get('look_y', 0)
    lx = p.get('look_x', 0)
    eyes = p.get('eyes', 'open')
    for ex in (hx - 5.5 + lx, hx + 5.5 + lx):
        if eyes == 'open':
            d.rectangle([round(ex - 1.5), round(ey - 2.5), round(ex + 1.5), round(ey + 2.5)], fill=EYE)
            d.point((round(ex - 0.5), round(ey - 1.5)), fill=WHITE)
            d.point((round(ex + 0.5), round(ey - 1.5)), fill=WHITE)
        elif eyes == 'closed':
            d.line([(round(ex - 2), round(ey + 1)), (round(ex + 2), round(ey + 1))], fill=EYE, width=1)
        elif eyes == 'happy':
            d.line([(round(ex - 2), round(ey + 1)), (round(ex), round(ey - 1)), (round(ex + 2), round(ey + 1))], fill=EYE, width=1)
        elif eyes == 'sad':
            d.rectangle([round(ex - 1.5), round(ey - 1), round(ex + 1.5), round(ey + 2.5)], fill=EYE)
            d.line([(round(ex - 2), round(ey - 3)), (round(ex + 2), round(ey - 4 if ex > hx else ey - 2))], fill=EYE)
        elif eyes == 'wide':
            ell(d, ex, ey, 2.5, 3, EYE)
            d.point((round(ex - 1), round(ey - 1)), fill=WHITE)
    if p.get('blush', True):
        for bx_ in (hx - 9 + lx, hx + 9 + lx):
            d.rectangle([round(bx_ - 1), round(ey + 3), round(bx_ + 1), round(ey + 4)], fill=BLUSH)
    # nose + mouth
    nx, ny = hx + lx, ey + 4
    d.point((round(nx), round(ny)), fill=PINK); d.point((round(nx) - 1, round(ny)), fill=PINK)
    mouth = p.get('mouth', 'w')
    if mouth == 'w':
        d.line([(round(nx - 3), round(ny + 1)), (round(nx - 1.5), round(ny + 2)), (round(nx), round(ny + 1)), (round(nx + 1.5), round(ny + 2)), (round(nx + 3), round(ny + 1))], fill=EYE)
    elif mouth == 'open':
        ell(d, nx, ny + 3, 2, 2, EYE); ell(d, nx, ny + 4, 1.2, 0.8, PINK)
    elif mouth == 'frown':
        d.line([(round(nx - 2), round(ny + 3)), (round(nx), round(ny + 2)), (round(nx + 2), round(ny + 3))], fill=EYE)
    if p.get('tears'):
        t = p['tears']
        for ex in (hx - 5.5, hx + 5.5):
            d.line([(round(ex), round(ey + 3)), (round(ex), round(ey + 3 + t))], fill=TEAR, width=2)
    # raised paw (wave)
    if p.get('paw'):
        ax, ay = p['paw']
        ell(d, hx + ax, hy + ay, 2.6, 2.6, BELLY)
    img = outline(img)
    if p.get('rot'):
        img = img.rotate(p['rot'], resample=Image.NEAREST, center=(hx, hy - 10))
        img = img.transform(img.size, Image.AFFINE, (1, 0, 0, 0, 1, p.get('rot_dy', 0)), resample=Image.NEAREST)
    return img

# ---------------- animations ----------------
def ease(t): return 0.5 - 0.5 * math.cos(t * 2 * math.pi)

A = {}
# idle: breathing, tail swish, a blink on frame 6
A['idle'] = dict(fps=6, frames=[dict(squash=ease(i/8)*0.8, tail_a=-2.3 + math.sin(i/8*2*math.pi)*0.25, tail_c=1.6,
                 eyes='closed' if i == 6 else 'open', ear=1 if i == 3 else 0) for i in range(8)])
# walk: 8 frame leg cycle, head bob, tail sway
def walk(i, n=8):
    ph = i / n * 2 * math.pi
    s = math.sin(ph)
    return dict(legs=[s*2.5, -s*2.5, -s*2.5, s*2.5], lift=[max(0, s)*2, max(0, -s)*2, max(0, -s)*2, max(0, s)*2],
                by=-abs(math.sin(ph))*0.8, hy=-abs(math.sin(ph))*1.2, tail_a=-2.0 + math.sin(ph)*0.3, tail_c=1.2)
A['walk'] = dict(fps=10, frames=[walk(i) for i in range(8)])
# sit: haunches down, tail wraps forward, slow blink
def sit(i):
    return dict(by=2, bx=2, hy=1, squash=1.2, legs=[2, 2, -1, -1], tail_a=0.4, tail_c=-1.4, tail_len=14,
                eyes='closed' if i == 3 else 'open', look_x=1 if i in (1, 2) else 0)
A['sit'] = dict(fps=3, frames=[sit(i) for i in range(4)])
# sleep: loaf with breathing
A['sleep'] = dict(fps=1.5, frames=[dict(noleg=True, squash=3 + ease(i/4)*0.8, hy=5, hx=-2, eyes='closed', blush=True, mouth='w',
                  tail_a=0.2, tail_c=-2.2, tail_len=15, ear=-1) for i in range(4)])
# wave: paw up and down
A['wave'] = dict(fps=8, frames=[dict(paw=(15 + math.sin(i/6*2*math.pi)*1.5, -9 + math.cos(i/6*2*math.pi)*2.5), eyes='happy', mouth='open',
                 legs=[0, 0, 0, -2], tail_a=-2.2 + math.sin(i/6*2*math.pi)*0.4) for i in range(6)])
# smile: happy bounce
A['smile'] = dict(fps=8, frames=[dict(y=-round(abs(math.sin(i/6*math.pi))*3), squash=(1.5 if i == 0 else -0.6*abs(math.sin(i/6*math.pi))),
                  eyes='happy', mouth='open', tail_a=-2.6, tail_c=2.2) for i in range(6)])
# cry: tears grow, shaking
A['cry'] = dict(fps=7, frames=[dict(eyes='sad', mouth='frown', tears=2 + i % 3 * 2, hx=(-1 if i % 2 else 1) * 0.6, ear=-2,
                tail_a=1.0, tail_c=-0.6, squash=0.8) for i in range(6)])
# dragged: dangling by the scruff, legs swinging
A['dragged'] = dict(fps=6, frames=[dict(rot=-28 + math.sin(i/4*2*math.pi)*6, rot_dy=-2, squash=-2.5, y=-2, legs=[math.sin(i/4*2*math.pi)*2]*2 + [math.sin(i/4*2*math.pi+1)*2]*2,
                    lift=[-2, -2, -2, -2], eyes='wide', mouth='open', tail_a=1.6, tail_c=0.3 * math.sin(i/4*2*math.pi), ear=2) for i in range(4)])
# fall: frame 0 in the air (spread), frame 1 landing squash
A['fall'] = dict(fps=1, frames=[dict(squash=-2, y=-6, legs=[-3, -2, 2, 3], lift=[2, 2, 2, 2], eyes='wide', mouth='open', tail_a=-1.4, tail_c=-0.8, ear=2),
                                dict(squash=3, eyes='closed', mouth='w', legs=[-2, -1, 1, 2], tail_a=-2.8, tail_c=0.8)])
# play: crouch, wiggle, pounce, land
def play(i):
    seq = [dict(squash=2.5, by=1, eyes='wide', tail_a=-1.2, tail_c=-0.2),
           dict(squash=2.8, by=1, bx=-1, eyes='wide', tail_a=-1.0, tail_c=0.4),
           dict(squash=2.8, by=1, bx=1, eyes='wide', tail_a=-1.4, tail_c=-0.4),
           dict(squash=-2.4, y=-5, hx=2, legs=[-3, -3, 4, 4], lift=[1, 1, 3, 3], eyes='happy', mouth='open', tail_a=-2.9, tail_c=0.4),
           dict(squash=-1.5, y=-7, hx=3, paw=(16, -1), legs=[-2, -2, 4, 4], lift=[2, 2, 3, 3], eyes='happy', mouth='open', tail_a=-2.8, tail_c=0.8),
           dict(squash=2, eyes='happy', mouth='w', tail_a=-2.4, tail_c=1.6)]
    return seq[i]
A['play'] = dict(fps=10, frames=[play(i) for i in range(6)])

# swat: wind up, then a fast paw swipe forward (knocking a card off)
A['swat'] = dict(fps=12, frames=[
    dict(squash=1.5, bx=-1, eyes='open', look_x=1, tail_a=-1.6, tail_c=0.6),
    dict(squash=1, paw=(13, -11), eyes='wide', look_x=1, tail_a=-1.4, tail_c=0.4, ear=2),
    dict(squash=0, paw=(14, -14), eyes='wide', look_x=1, tail_a=-1.3, tail_c=0.3, ear=2),
    dict(squash=-0.5, hx=2, paw=(18, -2), eyes='happy', mouth='open', look_x=1, tail_a=-2.2, tail_c=1.0),
    dict(squash=-0.5, hx=2, paw=(18, 4), eyes='happy', mouth='open', look_x=1, tail_a=-2.4, tail_c=1.4),
    dict(squash=0.5, eyes='happy', mouth='w', tail_a=-2.4, tail_c=1.6)])
ORDER = ['idle', 'walk', 'sit', 'sleep', 'wave', 'smile', 'cry', 'dragged', 'fall', 'play', 'swat']

def build(outdir):
    cols = max(len(A[k]['frames']) for k in ORDER)
    sheet = Image.new('RGBA', (cols * C, len(ORDER) * C), (0, 0, 0, 0))
    man = {'format': 'pixpaw-pet/1', 'name': 'Kitten', 'cell': C, 'facing': 'right', 'animations': {}}
    for r, k in enumerate(ORDER):
        for f, pose in enumerate(A[k]['frames']):
            sheet.alpha_composite(draw_cat(pose), (f * C, r * C))
        man['animations'][k] = {'row': r, 'frames': len(A[k]['frames']), 'fps': A[k]['fps']}
    sheet.save(f'{outdir}/sheet.png')
    json.dump(man, open(f'{outdir}/manifest.json', 'w'), indent=2)
    draw_cat(A['idle']['frames'][0]).save(f'{outdir}/sprite.png')
    return sheet

if __name__ == '__main__':
    # python scripts/draw-kitten.py  ->  assets/pets/kitten (needs Pillow)
    import os
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    sheet = build(os.path.join(root, 'assets', 'pets', 'kitten'))
    big = sheet.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST)
    bg = Image.new('RGBA', big.size, (251, 247, 238, 255))
    bg.alpha_composite(big)
    bg.save(os.path.join(root, 'docs', 'kitten-sheet.png'))
