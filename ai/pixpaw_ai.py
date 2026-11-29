#!/usr/bin/env python3
"""Pixpaw AI generator (optional).

Turns one photo into a pet pack with AI drawn poses, using FLUX.2 klein 4B
(Apache 2.0). It draws one base sprite from the photo, then one animation row
per call with that base sprite as the reference, and cleans every frame up in
code (key out, slice, scale, palette lock, align) into a Pixpaw sheet.

  python ai/pixpaw_ai.py photo.jpg out_dir --species cat                  # local GPU
  python ai/pixpaw_ai.py photo.jpg out_dir --species dog --backend cloudflare
  python ai/pixpaw_ai.py photo.jpg out_dir --backend mock                 # no model, for testing

Cloudflare needs CF_ACCOUNT_ID and CF_API_TOKEN (your own free account,
Workers AI permission); one standard pet uses about 1,700 of the 10,000 free
daily neurons, one high quality pet about 5,400. Pick --quality high (the
default: 96px frames, bigger canvases, every row drawn twice and the better
one kept) or standard (64px frames). The animation rows, quality levels and
prompts come from ai/rows.json, shared with the app's JS pipeline (src/ai.js).

Prints "PROGRESS done/total label" lines so the app can show progress.
"""
import argparse
import base64
import io
import json
import math
import os
import random
import re
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageOps

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rows.json"), encoding="utf-8") as _f:
    DATA = json.load(_f)
QUALITY = DATA["quality"]
ROWS = DATA["rows"]
LOOPING = set(DATA["looping"])
FOUR_LEGGED = set(DATA["fourLegged"])
PALETTE = 20
MAGENTA = (255, 0, 255)
LABEL_DS = 4       # connected components are found at 1/4 resolution for speed
MAX_CANVAS = 1920  # Cloudflare's largest image side


class RowError(ValueError):
    """A generated grid that can't be used (empty cell, two pets in a cell): draw it again."""


def js_round(x):
    """Round halves up like JavaScript's Math.round, so both pipelines place pixels the same way."""
    return int(math.floor(x + 0.5))


def fill(tpl, **vals):
    return re.sub(r"\{(\w+)\}", lambda m: str(vals[m.group(1)]), tpl)


def detail_text(details):
    return fill(DATA["prompts"]["details"], details=details) if details else ""


def prompt_base(species, details=""):
    return fill(DATA["prompts"]["base"], species=species, details=detail_text(details))


def prompt_row(species, details, row, frames):
    return fill(DATA["prompts"]["row"], species=species, details=detail_text(details),
                cols=row["cols"], rows=row["rows"], n=row["frames"], frames=frames)


def leg_wording(text, species):
    if species in FOUR_LEGGED:
        return text
    for old, new in DATA["legWording"]:
        text = text.replace(old, new)
    return text


def canvas_for(row, cfg):
    w, h = row["canvas"]
    k = min(cfg["canvasScale"], MAX_CANVAS / w, MAX_CANVAS / h)
    return js_round(w * k / 16) * 16, js_round(h * k / 16) * 16


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- backends

REPO = "black-forest-labs/FLUX.2-klein-4B"


class LocalBackend:
    """FLUX.2 klein 4B through diffusers (>= 0.43) on an NVIDIA GPU (yours, or Colab's).

    The weights are about 16GB (7.8GB image model + 8.1GB text encoder). Cards with 16GB+ load them as is.
    Smaller cards, and Colab's free T4, use low memory mode: text encoder in 4 bit and image model in
    8 bit (bitsandbytes), about 7GB of VRAM in total.
    """

    def __init__(self, low_memory=None, dtype="auto"):
        try:
            import torch
            from diffusers import Flux2KleinPipeline
        except ImportError as e:
            sys.exit(
                f"The GPU packages aren't installed for this Python ({sys.executable}): {e.name} is missing.\n\n"
                "Run this once in PowerShell from the pixpaw folder, then try again:\n"
                "    powershell -ExecutionPolicy Bypass -File ai\\setup-gpu.ps1"
            )
        self.torch = torch
        if not torch.cuda.is_available():
            sys.exit("No NVIDIA GPU found. Use --backend cloudflare, or run this in Google Colab with a GPU runtime.")
        props = torch.cuda.get_device_properties(0)
        vram = props.total_memory / 2**30
        if dtype == "auto":  # older cards (T4, 20 series) have no native bfloat16
            dtype = "bf16" if (props.major, props.minor) >= (8, 0) else "fp16"
        self.dtype = torch.bfloat16 if dtype == "bf16" else torch.float16
        # 20GB+: everything on the GPU. 12 to 20GB (e.g. RTX 5070 Ti, 4080): full quality, each half of the model
        # moves onto the GPU only while it runs. Under 12GB, or --low-memory: 4/8 bit quantized, about 7GB.
        if low_memory is None:
            low_memory = vram < 11.5
        offload = not low_memory and vram < 20
        mode = "low memory (quantized)" if low_memory else "full quality, offload" if offload else "full quality"
        log(f"GPU: {props.name}, {vram:.0f}GB, {dtype}, {mode}")
        log("loading FLUX.2 klein 4B (first run downloads about 16GB)...")
        if low_memory:
            from transformers import Qwen3ForCausalLM, BitsAndBytesConfig as TextQuant
            from diffusers import Flux2Transformer2DModel, BitsAndBytesConfig as ImageQuant
            text_encoder = Qwen3ForCausalLM.from_pretrained(
                REPO, subfolder="text_encoder", torch_dtype=self.dtype,
                quantization_config=TextQuant(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=self.dtype))
            transformer = Flux2Transformer2DModel.from_pretrained(
                REPO, subfolder="transformer", torch_dtype=self.dtype,
                quantization_config=ImageQuant(load_in_8bit=True))
            self.pipe = Flux2KleinPipeline.from_pretrained(REPO, text_encoder=text_encoder, transformer=transformer, torch_dtype=self.dtype)
        else:
            self.pipe = Flux2KleinPipeline.from_pretrained(REPO, torch_dtype=self.dtype)
        if offload:
            self.pipe.enable_model_cpu_offload()
        else:
            self.pipe.to("cuda")

    def __call__(self, prompt, refs, w, h, seed, meta=None):
        gen = self.torch.Generator("cuda").manual_seed(seed)
        img = self.pipe(prompt=prompt, image=refs, width=w, height=h, num_inference_steps=4,
                        guidance_scale=1.0, generator=gen).images[0]
        if img.convert("L").getextrema() == (0, 0):
            raise RuntimeError("The model returned a blank image (fp16 overflow). Rerun with --dtype bf16.")
        return img


class CloudflareBackend:
    """Same model on Cloudflare Workers AI with the user's own account."""

    def __init__(self):
        import requests
        self.requests = requests
        acct, self.token = os.environ.get("CF_ACCOUNT_ID"), os.environ.get("CF_API_TOKEN")
        if not acct or not self.token:
            sys.exit("Set CF_ACCOUNT_ID and CF_API_TOKEN (Cloudflare dashboard, API token with Workers AI access).")
        self.url = f"https://api.cloudflare.com/client/v4/accounts/{acct}/ai/run/@cf/black-forest-labs/flux-2-klein-4b"

    def __call__(self, prompt, refs, w, h, seed, meta=None):
        files = {}
        for i, ref in enumerate(refs[:4]):
            small = ref.convert("RGB")
            small.thumbnail((448, 448))  # inputs must stay under 512x512
            buf = io.BytesIO()
            small.save(buf, "PNG")
            files[f"input_image_{i}"] = (f"ref{i}.png", buf.getvalue(), "image/png")
        data = {"prompt": prompt, "width": str(w), "height": str(h), "seed": str(seed)}
        r = self.requests.post(self.url, headers={"Authorization": f"Bearer {self.token}"},
                               data=data, files=files, timeout=300)
        if r.headers.get("content-type", "").startswith("image/"):
            return Image.open(io.BytesIO(r.content))
        try:
            body = r.json()
        except ValueError:
            raise RuntimeError(f"Cloudflare returned HTTP {r.status_code}: {r.text[:300]}")
        if r.status_code != 200 or body.get("success") is False:
            raise RuntimeError(f"Cloudflare error: {body.get('errors') or body}")
        img = _find_image(body)
        if img is None:
            raise RuntimeError(f"Couldn't find an image in Cloudflare's response: {str(body)[:300]}")
        return img


def _find_image(obj):
    # the response shape isn't documented: look for the first base64 string that decodes to an image
    if isinstance(obj, str) and len(obj) > 500:
        try:
            raw = base64.b64decode(obj.split(",", 1)[-1])
            return Image.open(io.BytesIO(raw))
        except Exception:
            return None
    if isinstance(obj, dict):
        obj = list(obj.values())
    if isinstance(obj, list):
        for v in obj:
            img = _find_image(v)
            if img is not None:
                return img
    return None


class MockBackend:
    """No model. Copies the reference into each grid cell with small changes, on an off magenta background.
    Lets you test the whole cleanup pipeline without a GPU or an account."""

    def __call__(self, prompt, refs, w, h, seed, meta=None):
        rnd = random.Random(seed)
        bg = (248, 6, 250)
        canvas = Image.new("RGB", (w, h), bg)
        ref = key_out(np.array(refs[0].convert("RGB")))
        ref = Image.fromarray(ref).crop(Image.fromarray(ref[..., 3]).getbbox())
        if not meta:  # base sprite
            k = (0.6 * h) / ref.height
            spr = ref.resize((int(ref.width * k), int(ref.height * k)), Image.NEAREST)
            canvas.paste(spr, ((w - spr.width) // 2, (h - spr.height) // 2), spr)
            return canvas
        cols, rows = meta["cols"], meta["rows"]
        cw, ch = w // cols, h // rows
        for i in range(meta["n"]):
            cx, cy = (i % cols) * cw, (i // cols) * ch
            sx, sy = rnd.uniform(0.92, 1.08), rnd.uniform(0.9, 1.06)
            k = 0.7 * ch / ref.height
            spr = ref.resize((int(ref.width * k * sx), int(ref.height * k * sy)), Image.NEAREST)
            if meta["name"] == "fall" or (meta["name"] == "play" and i == 5):
                spr = spr.rotate(rnd.choice([20, -20, 180]), expand=True)
            canvas.paste(spr, (cx + (cw - spr.width) // 2 + rnd.randint(-8, 8), cy + ch - spr.height - 40), spr)
        return canvas


# ---------------------------------------------------------------- image helpers

def key_out(rgb, tol=60):
    """Clear the background: median color of the four 16px corners, cleared within RGB distance tol."""
    h, w, _ = rgb.shape
    corners = np.concatenate([rgb[:16, :16], rgb[:16, -16:], rgb[-16:, :16], rgb[-16:, -16:]]).reshape(-1, 3)
    bg = np.median(corners, axis=0)
    dist = np.sqrt(((rgb.astype(np.float32) - bg) ** 2).sum(-1))
    alpha = np.where(dist > tol, 255, 0).astype(np.uint8)
    return np.dstack([rgb, alpha])


def components(mask):
    """Label 4-connected regions of a boolean mask. Returns (labels, sizes)."""
    h, w = mask.shape
    labels = np.zeros((h, w), np.int32)
    sizes = [0]
    for y0, x0 in zip(*np.nonzero(mask)):
        if labels[y0, x0]:
            continue
        lab = len(sizes)
        labels[y0, x0] = lab
        q, n = deque([(y0, x0)]), 0
        while q:
            y, x = q.popleft()
            n += 1
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not labels[ny, nx]:
                    labels[ny, nx] = lab
                    q.append((ny, nx))
        sizes.append(n)
    return labels, sizes


def largest_only(rgba):
    small = rgba[::LABEL_DS, ::LABEL_DS, 3] > 0
    labels, sizes = components(small)
    if len(sizes) < 2:
        raise RuntimeError("no pet found in the image")
    keep = np.repeat(np.repeat(labels == int(np.argmax(sizes)), LABEL_DS, 0), LABEL_DS, 1)[: rgba.shape[0], : rgba.shape[1]]
    out = rgba.copy()
    out[..., 3] = np.where(keep & (rgba[..., 3] > 0), 255, 0)
    return out


def bbox(alpha):
    ys, xs = np.nonzero(alpha)
    return (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1) if len(xs) else None


def downscale(rgba, w, h):
    im = Image.fromarray(rgba, "RGBA").convert("RGBa").resize((max(1, w), max(1, h)), Image.BOX).convert("RGBA")
    a = np.array(im)
    a[..., 3] = np.where(a[..., 3] >= 128, 255, 0)
    return a


def build_palette(rgba, k=PALETTE):
    px = rgba[rgba[..., 3] > 0][:, :3]
    im = Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), "RGB")
    q = im.quantize(k, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[: 3 * k]).reshape(-1, 3)
    used = np.unique(np.array(q))
    return pal[used].astype(np.float32)


def lock_palette(rgba, pal):
    """Snap every opaque pixel to the nearest palette color. Returns (image, mean color error)."""
    out = rgba.copy()
    m = out[..., 3] > 0
    px = out[m][:, :3].astype(np.float32)
    if not len(px):
        return out, 0.0
    d = ((px[:, None, :] - pal[None, :, :]) ** 2).sum(-1)
    idx = d.argmin(1)
    out[m, :3] = pal[idx].astype(np.uint8)
    return out, float(np.sqrt(d[np.arange(len(px)), idx]).mean())


def silhouette(alpha, size=32):
    b = bbox(alpha)
    crop = Image.fromarray(np.where(alpha[b[1]:b[3], b[0]:b[2]] > 0, 255, 0).astype(np.uint8))
    return np.array(crop.resize((size, size), Image.NEAREST)) > 0


def iou(a, b):
    u = (a | b).sum()
    return (a & b).sum() / u if u else 1.0


def place(frame, anchor, C):
    """Put a downscaled frame into a C px cell by its anchor rule."""
    cell = np.zeros((C, C, 4), np.uint8)
    a = frame[..., 3] > 0
    ys, xs = np.nonzero(a)
    mid, pad = C / 2, js_round(C / 32)
    if anchor == "bottom":
        ox, oy = js_round(mid - xs.mean()), C - pad - ys.max()
    elif anchor == "top":
        ox, oy = js_round(mid - xs.mean()), pad - ys.min()
    else:
        ox = js_round(mid - (xs.min() + xs.max() + 1) / 2)
        oy = js_round(mid - (ys.min() + ys.max() + 1) / 2)
    for y, x in zip(ys, xs):
        X, Y = x + ox, y + oy
        if 0 <= X < C and 0 <= Y < C:
            cell[Y, X] = frame[y, x]
    return cell


# ---------------------------------------------------------------- pipeline steps

def prep_photo(path):
    """Cut the pet out (rembg with BiRefNet when installed), pad square, flatten on magenta at 1024."""
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGBA")
    try:
        from rembg import new_session, remove
    except ImportError:
        remove = None
        log("rembg not available, sending the photo as is")
    if remove:
        small = im.copy()
        small.thumbnail((1024, 1024))
        # u2net: small and light. BiRefNet is sharper but needs about 6GB of RAM (set PIXPAW_CUTOUT=birefnet-general)
        for model in (os.environ.get("PIXPAW_CUTOUT", "u2net"), "u2net"):
            try:
                log(f"cutting out the pet ({model})...")
                session = new_session(model)
                im = remove(small, session=session)
                del session
                break
            except Exception as e:
                log(f"  {model} failed: {e}")
        import gc
        gc.collect()
    b = im.getchannel("A").point(lambda v: 255 if v > 128 else 0).getbbox()
    if b:
        im = im.crop(b)
    side = int(max(im.size) * 1.25)
    sq = Image.new("RGBA", (side, side), MAGENTA + (255,))
    sq.alpha_composite(im, ((side - im.width) // 2, (side - im.height) // 2))
    return sq.convert("RGB").resize((1024, 1024), Image.LANCZOS)


class Base:
    """The chosen base sprite and everything the rows are measured against."""

    def __init__(self, img, cfg):
        rgba = largest_only(key_out(np.array(img.convert("RGB"))))
        b = bbox(rgba[..., 3])
        self.rgba = rgba[b[1]:b[3], b[0]:b[2]]
        self.h = self.rgba.shape[0]
        self.area = int((self.rgba[..., 3] > 0).sum())
        k = cfg["targetH"] / self.h
        self.small = downscale(self.rgba, js_round(self.rgba.shape[1] * k), cfg["targetH"])
        self.palette = build_palette(self.small)
        self.sil = silhouette(self.small[..., 3])
        self.sil_flip = silhouette(self.small[:, ::-1, 3])
        # reference image for the model: base on magenta, square, generous margin
        side = int(max(self.rgba.shape[:2]) * 1.4)
        ref = Image.new("RGB", (side, side), MAGENTA)
        spr = Image.fromarray(self.rgba, "RGBA")
        ref.paste(spr, ((side - spr.width) // 2, (side - spr.height) // 2), spr)
        self.ref = ref.resize((1024, 1024), Image.NEAREST)


def slice_row(img, row):
    """Split a generated grid into its frames (full resolution RGBA crops). Raises on a bad grid."""
    name, n, cols, rows = row["name"], row["frames"], row["cols"], row["rows"]
    rgba = key_out(np.array(img.convert("RGB")))
    H, W = rgba.shape[:2]
    cw, ch = W / cols, H / rows
    small = rgba[::LABEL_DS, ::LABEL_DS, 3] > 0
    labels, sizes = components(small)
    min_size = 0.005 * (cw * ch) / LABEL_DS**2
    cells = {i: [] for i in range(n)}
    for lab in range(1, len(sizes)):
        if sizes[lab] < min_size:
            continue
        ys, xs = np.nonzero(labels == lab)
        cx, cy = xs.mean() * LABEL_DS, ys.mean() * LABEL_DS
        i = int(cy // ch) * cols + int(cx // cw)
        if i in cells:
            cells[i].append((sizes[lab], lab, (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)))
    frames = []
    for i in range(n):
        parts = sorted(cells[i], reverse=True)
        if not parts:
            raise RowError(f"{name}: frame {i + 1} is empty")
        if len(parts) > 1 and parts[1][0] > 0.5 * parts[0][0]:
            raise RowError(f"{name}: frame {i + 1} has two pets")
        x0, y0, x1, y1 = parts[0][2]
        near = max(x1 - x0, y1 - y0) * 0.3
        keep = [p for p in parts if p is parts[0] or (
            p[2][0] < x1 + near and p[2][2] > x0 - near and p[2][1] < y1 + near and p[2][3] > y0 - near)]
        mask = np.isin(labels, [p[1] for p in keep])
        full = np.repeat(np.repeat(mask, LABEL_DS, 0), LABEL_DS, 1)[:H, :W] & (rgba[..., 3] > 0)
        b = bbox(full)
        crop = rgba[b[1]:b[3], b[0]:b[2]].copy()
        crop[..., 3] = np.where(full[b[1]:b[3], b[0]:b[2]], 255, 0)
        frames.append(crop)
    return frames


def clean_row(frames, row, base, cfg):
    """Scale, downscale, palette lock, face and place a row. Returns (cells, err, problems, score), lower score is better."""
    name, anchor, C = row["name"], row["anchor"], cfg["cell"]
    max_size = C - 2 * js_round(C / 32)
    areas = sorted(int((f[..., 3] > 0).sum()) for f in frames)
    k = (cfg["targetH"] / base.h) * math.sqrt(base.area / areas[len(areas) // 2])
    k = min(k, min(max_size / max(f.shape[0], f.shape[1]) for f in frames))
    cells, errs, problems, likeness = [], [], [], []
    for f in frames:
        small = downscale(f, js_round(f.shape[1] * k), js_round(f.shape[0] * k))
        if not (small[..., 3] > 0).any():
            problems.append("frame vanished when shrunk")
            cells.append(np.zeros((C, C, 4), np.uint8))
            continue
        small, err = lock_palette(small, base.palette)
        errs.append(err)
        s = silhouette(small[..., 3])
        same, mirrored = iou(s, base.sil), iou(s, base.sil_flip)
        if mirrored > same + 0.1:
            small = small[:, ::-1].copy()
        likeness.append(max(same, mirrored))
        cells.append(place(small, anchor, C))
    if name in LOOPING:
        for a, b in zip(cells, cells[1:] + cells[:1]):
            if iou(a[..., 3] > 0, b[..., 3] > 0) < 0.6:
                problems.append("frames jump in a looping animation")
                break
    err = float(np.mean(errs)) if errs else 999.0
    if err > 40:
        problems.append(f"colors drift from the base (error {err:.0f})")
    like = float(np.mean(likeness)) if likeness else 0.0
    # problems dominate, then color drift, then how far the shape strays from the base
    return cells, err, problems, len(problems) * 1000 + err + (1 - like) * 40


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("photo")
    ap.add_argument("out")
    ap.add_argument("--species", default="pet", help="one word: cat, dog, rabbit, person...")
    ap.add_argument("--name", help="pet name (defaults to the photo's file name)")
    ap.add_argument("--details", default="", help='what the pet looks like, e.g. "black cat, yellow green eyes, purple collar"')
    ap.add_argument("--quality", choices=sorted(QUALITY), default="high",
                    help="high (default): 96px frames, 1.5x canvases, every row drawn twice and the better one kept. standard: 64px frames")
    ap.add_argument("--backend", choices=["local", "cloudflare", "mock"], default="local")
    ap.add_argument("--candidates", type=int, default=None,
                    help="draw this many base sprites, save them and stop so you can pick one with --base "
                         "(default: draw until one is usable, up to 2 for standard or 4 for high)")
    ap.add_argument("--base", help="use this base sprite image instead of drawing one")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--retries", type=int, default=None, help="most tries per animation row (default: 3)")
    ap.add_argument("--low-memory", action=argparse.BooleanOptionalAction, default=None,
                    help="local: quantize to fit about 7GB of VRAM (default: on when the GPU has under 12GB)")
    ap.add_argument("--dtype", choices=["auto", "bf16", "fp16"], default="auto")
    args = ap.parse_args()

    cfg = QUALITY[args.quality]
    C = cfg["cell"]
    max_attempts = args.retries or cfg["maxAttempts"]
    os.makedirs(args.out, exist_ok=True)
    name = args.name or os.path.splitext(os.path.basename(args.photo))[0]
    species = args.species.strip().lower()
    details = " ".join(args.details.split())[:200]
    seed = args.seed if args.seed is not None else random.randint(0, 2**31 - 1)
    # cut the photo out before the model loads, so both never sit in memory at once.
    # it's the second reference for every row, so it's needed even with --base
    photo = prep_photo(args.photo)
    if args.backend == "local":
        gen = LocalBackend(low_memory=args.low_memory, dtype=args.dtype)
    else:
        gen = {"cloudflare": CloudflareBackend, "mock": MockBackend}[args.backend]()
    total = (0 if args.base else 1) + len(ROWS)
    done = 0

    # 1. base sprite
    if args.base:
        base_img = Image.open(args.base)
        base = Base(base_img, cfg)
    elif args.candidates and args.candidates > 1:
        for c in range(args.candidates):
            log(f"PROGRESS {done}/{total} base sprite")
            gen(prompt_base(species, details), [photo], 1024, 1024, seed + c).save(
                os.path.join(args.out, f"base_candidate_{c + 1}.png"))
        log(f"saved {args.candidates} base candidates in {args.out}. Rerun with --base <file> to use one.")
        return
    else:
        base = None
        for c in range(args.candidates or cfg["candidates"]):
            log(f"PROGRESS {done}/{total} base sprite")
            base_img = gen(prompt_base(species, details), [photo], 1024, 1024, seed + c)
            try:
                base = Base(base_img, cfg)
                break
            except (RuntimeError, ValueError, TypeError) as e:
                log(f"  base sprite {c + 1} isn't usable ({e}), drawing another")
        if base is None:
            sys.exit("The AI didn't draw a usable pet. Try again, or try a clearer photo.")
        done += 1
    base_img.save(os.path.join(args.out, "base.png"))

    # 2. one row per call with the base sprite and the photo as references; keep the best attempt
    sheet = np.zeros((len(ROWS) * C, 6 * C, 4), np.uint8)
    animations = {}
    for r, row in enumerate(ROWS):
        rname, n = row["name"], row["frames"]
        w, h = canvas_for(row, cfg)
        prompt = prompt_row(species, details, row, leg_wording(row["describe"], species))
        log(f"PROGRESS {done}/{total} {rname}")
        best = None  # (score, cells, problems)
        for attempt in range(max_attempts):
            if best and attempt >= cfg["minAttempts"] and not best[2]:
                break
            try:
                img = gen(prompt, [base.ref, photo], w, h, seed + 1000 * (r + 1) + attempt,
                          meta={"name": rname, "n": n, "cols": row["cols"], "rows": row["rows"]})
                cells, err, problems, score = clean_row(slice_row(img, row), row, base, cfg)
            except RowError as e:
                log(f"  {rname} attempt {attempt + 1}: {e}")
                continue
            if problems:
                log(f"  {rname} attempt {attempt + 1}: {'; '.join(problems)}")
            if best is None or score < best[0]:
                best = (score, cells, problems)
        if best is None:
            sys.exit(f"Couldn't get a usable {rname} row after {max_attempts} tries. Try again with another --seed.")
        if best[2]:
            log(f"  kept {rname} with warnings: {'; '.join(best[2])}")
        for i, cell in enumerate(best[1]):
            sheet[r * C:(r + 1) * C, i * C:(i + 1) * C] = cell
        animations[rname] = {"row": r, "frames": n, "fps": row["fps"]}
        done += 1

    # 3. write the pet pack
    Image.fromarray(sheet, "RGBA").save(os.path.join(args.out, "sheet.png"))
    Image.fromarray(base.small, "RGBA").save(os.path.join(args.out, "sprite.png"))
    manifest = {"format": "pixpaw-pet/1", "name": name, "cell": C, "facing": "right",
                "generator": f"pixpaw-ai flux.2-klein-4b ({args.backend}) {args.quality}", "seed": seed,
                "animations": animations}
    with open(os.path.join(args.out, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    log(f"PROGRESS {total}/{total} done")
    log(f"pet pack written to {args.out}")


if __name__ == "__main__":
    main()
