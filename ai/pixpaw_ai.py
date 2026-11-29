#!/usr/bin/env python3
"""Pixpaw AI generator (optional).

Turns one photo into a pet pack with AI drawn poses, using FLUX.2 klein 4B
(Apache 2.0). It draws one base sprite from the photo, then one animation row
per call with that base sprite as the reference, and cleans every frame up in
code (key out, slice, scale, palette lock, align) into Pixpaw's 64px sheet.

  python ai/pixpaw_ai.py photo.jpg out_dir --species cat                  # local GPU
  python ai/pixpaw_ai.py photo.jpg out_dir --species dog --backend cloudflare
  python ai/pixpaw_ai.py photo.jpg out_dir --backend mock                 # no model, for testing

Cloudflare needs CF_ACCOUNT_ID and CF_API_TOKEN (your own free account,
Workers AI permission). One pet costs about 1,400 to 2,000 of the 10,000 free
daily neurons.

Prints "PROGRESS done/total label" lines so the app can show progress.
"""
import argparse
import base64
import io
import json
import os
import random
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageOps

CELL = 64          # frame size; set from --quality in main()
TARGET_H = 52      # base pet height in the cell
MAX_SIZE = 62      # no frame may pass this
QUALITY = {
    # high: 1.5x canvases, 96px frames, every row drawn at least twice and the best kept
    "standard": dict(cell=64, target_h=52, canvas_scale=1.0, min_attempts=1),
    "high": dict(cell=96, target_h=78, canvas_scale=1.5, min_attempts=2),
}
PALETTE = 20
MAGENTA = (255, 0, 255)
LABEL_DS = 4       # connected components are found at 1/4 resolution for speed

# name, frames, grid cols, grid rows, canvas (w, h), anchor, fps, frame descriptions
ROWS = [
    ("idle", 4, 2, 2, (1024, 1024), "bottom", 5,
     "1 standing relaxed; 2 chest slightly raised, breathing in; 3 standing with eyes closed in a blink; 4 chest slightly lowered, breathing out"),
    ("walk", 4, 2, 2, (1024, 1024), "bottom", 8,
     "1 front right leg and back left leg forward; 2 legs passing under the body; 3 front left leg and back right leg forward; 4 legs passing under the body, head bobbing slightly"),
    ("sit", 2, 2, 1, (1024, 512), "bottom", 2,
     "1 sitting upright on its haunches, tail around its paws; 2 same pose, head tilted slightly"),
    ("sleep", 2, 2, 1, (1024, 512), "bottom", 1.5,
     "1 curled up asleep, eyes closed; 2 same pose, body slightly expanded as it breathes, no letters or Z symbols"),
    ("wave", 4, 2, 2, (1024, 1024), "bottom", 6,
     "1 sitting, one front paw down; 2 paw raised to shoulder height; 3 paw raised high and tilted outward; 4 paw back at shoulder height"),
    ("smile", 4, 2, 2, (1024, 1024), "bottom", 6,
     "1 standing with a big happy smile and happy closed eyes; 2 crouching to hop; 3 small hop in the air; 4 landing, still smiling"),
    ("cry", 4, 2, 2, (1024, 1024), "bottom", 6,
     "1 sitting, ears down, teary eyes; 2 tears running down its cheeks; 3 head lowered, sobbing; 4 tears dripping, mouth wobbling"),
    ("dragged", 2, 2, 1, (1024, 512), "top", 4,
     "1 hanging by the scruff of its neck, legs dangling, body limp, nothing visible holding it; 2 same pose swung slightly, legs swaying"),
    ("fall", 2, 2, 1, (1024, 512), "center", 1,
     "1 falling with all four legs spread and ears up; 2 falling with legs flailing in another position, mouth open in surprise"),
    ("play", 6, 3, 2, (1536, 1024), "bottom", 10,
     "1 crouching low, eyeing a small red ball; 2 pouncing forward; 3 batting the ball with a front paw; 4 ball bouncing above its head; 5 catching the ball between its paws; 6 rolling onto its back holding the ball"),
]
LOOPING = {"idle", "walk", "sleep"}
FOUR_LEGGED = {"cat", "dog", "hamster", "rabbit", "fox", "guinea pig", "pet", "puppy", "kitten"}

PROMPT_BASE = (
    "Redraw the {species} in image 1 as a brand new cute chibi pixel art desktop pet character.{details} "
    "Copy only who it is: fur or skin colors, patterns and markings, eye color, ear and face shape, and accessories such as a collar or tag. "
    "Do not copy the photo's pose, posture, camera angle, crop, lighting or background. "
    "New pose: sitting upright, three quarter view facing slightly right, head toward the viewer, big expressive eyes, small happy face, "
    "full body with paws and tail visible, centered with a wide margin, filling about 60 percent of the image height. "
    "Clean dark outline, flat shading, limited palette. Plain solid magenta (#FF00FF) background, no shadow, no ground, no text."
)
PROMPT_ROW = (
    "Image 1 is the reference pet sprite. Image 2 is a real photo of the same pet: use it only to check exact colors, "
    "markings and accessories; ignore its pose, angle, lighting and style.{details} Draw a sprite sheet of this exact "
    "same {species}: a grid of {cols} columns by {rows} rows of equal square cells, {n} frames in total, on a plain solid "
    "magenta (#FF00FF) background. No borders, no grid lines, no text, no numbers. Each cell holds one full body frame, "
    "drawn at the same size and the same position in every cell, filling about 70 percent of the cell height, three "
    "quarter view facing right, with the same colors, markings, proportions and pixel art style as image 1. "
    "Frames in reading order: {frames}"
)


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
        import torch
        from diffusers import Flux2KleinPipeline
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


def place(frame, anchor):
    """Put a downscaled frame into a 64px cell by its anchor rule."""
    cell = np.zeros((CELL, CELL, 4), np.uint8)
    a = frame[..., 3] > 0
    ys, xs = np.nonzero(a)
    cx = xs.mean()
    if anchor == "bottom":
        ox, oy = round(CELL / 2 - cx), CELL - CELL // 32 - ys.max()
    elif anchor == "top":
        ox, oy = round(CELL / 2 - cx), CELL // 32 - ys.min()
    else:
        ox = round(CELL / 2 - (xs.min() + xs.max() + 1) / 2)
        oy = round(CELL / 2 - (ys.min() + ys.max() + 1) / 2)
    for y, x in zip(ys, xs):
        X, Y = x + ox, y + oy
        if 0 <= X < CELL and 0 <= Y < CELL:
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

    def __init__(self, img):
        rgba = largest_only(key_out(np.array(img.convert("RGB"))))
        b = bbox(rgba[..., 3])
        self.rgba = rgba[b[1]:b[3], b[0]:b[2]]
        self.h = self.rgba.shape[0]
        self.area = int((self.rgba[..., 3] > 0).sum())
        k = TARGET_H / self.h
        self.small = downscale(self.rgba, round(self.rgba.shape[1] * k), TARGET_H)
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
    name, n, cols, rows = row[:4]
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
            raise ValueError(f"{name}: frame {i + 1} is empty")
        if len(parts) > 1 and parts[1][0] > 0.5 * parts[0][0]:
            raise ValueError(f"{name}: frame {i + 1} has two pets")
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


def clean_row(frames, row, base):
    """Scale, downscale, palette lock, face and place a row. Returns (cells, score, problems)."""
    name, anchor = row[0], row[5]
    areas = [int((f[..., 3] > 0).sum()) for f in frames]
    k = (TARGET_H / base.h) * np.sqrt(base.area / np.median(areas))
    k = min(k, min(MAX_SIZE / max(f.shape[0], f.shape[1]) for f in frames))
    cells, errs, problems = [], [], []
    for f in frames:
        small = downscale(f, round(f.shape[1] * k), round(f.shape[0] * k))
        if not (small[..., 3] > 0).any():
            problems.append("frame vanished when shrunk")
            cells.append(np.zeros((CELL, CELL, 4), np.uint8))
            continue
        small, err = lock_palette(small, base.palette)
        errs.append(err)
        s = silhouette(small[..., 3])
        if iou(s, base.sil_flip) > iou(s, base.sil) + 0.1:
            small = small[:, ::-1].copy()
        cells.append(place(small, anchor))
    if name in LOOPING:
        for a, b in zip(cells, cells[1:] + cells[:1]):
            if iou(a[..., 3] > 0, b[..., 3] > 0) < 0.6:
                problems.append("frames jump in a looping animation")
                break
    err = float(np.mean(errs)) if errs else 999.0
    if err > 40:
        problems.append(f"colors drift from the base (error {err:.0f})")
    return cells, err, problems


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("photo")
    ap.add_argument("out")
    ap.add_argument("--species", default="pet", help="one word: cat, dog, rabbit, person...")
    ap.add_argument("--name", help="pet name (defaults to the photo's file name)")
    ap.add_argument("--backend", choices=["local", "cloudflare", "mock"], default="local")
    ap.add_argument("--candidates", type=int, default=1, help="base sprites to draw; >1 saves them and stops so you can pick")
    ap.add_argument("--base", help="use this base sprite image instead of drawing one")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--quality", choices=["high", "standard"], default="high")
    ap.add_argument("--details", default="", help='optional description, e.g. "black cat, yellow green eyes, purple collar"')
    ap.add_argument("--low-memory", action=argparse.BooleanOptionalAction, default=None,
                    help="local: quantize to fit about 7GB of VRAM (default: on when the GPU has under 16GB)")
    ap.add_argument("--dtype", choices=["auto", "bf16", "fp16"], default="auto")
    args = ap.parse_args()

    global CELL, TARGET_H, MAX_SIZE
    cfg = QUALITY[args.quality]
    CELL, TARGET_H = cfg["cell"], cfg["target_h"]
    MAX_SIZE = CELL - 2 * (CELL // 32)
    details = " ".join(args.details.split())[:200]
    details_txt = f" Details about this pet: {details}." if details else ""
    os.makedirs(args.out, exist_ok=True)
    name = args.name or os.path.splitext(os.path.basename(args.photo))[0]
    species = args.species.strip().lower()
    seed = args.seed if args.seed is not None else random.randint(0, 2**31 - 1)
    # cut the photo out before the model loads, so both never sit in memory at once
    photo = None if args.base else prep_photo(args.photo)
    if args.backend == "local":
        gen = LocalBackend(low_memory=args.low_memory, dtype=args.dtype)
    else:
        gen = {"cloudflare": CloudflareBackend, "mock": MockBackend}[args.backend]()
    total = (0 if args.base else args.candidates) + len(ROWS)
    done = 0

    # 1. base sprite
    if args.base:
        base_img = Image.open(args.base)
    else:
        cands = []
        for c in range(args.candidates):
            log(f"PROGRESS {done}/{total} base sprite")
            cands.append(gen(PROMPT_BASE.format(species=species, details=details_txt), [photo], 1024, 1024, seed + c))
            done += 1
        if args.candidates > 1:
            for i, im in enumerate(cands):
                im.save(os.path.join(args.out, f"base_candidate_{i + 1}.png"))
            log(f"saved {len(cands)} base candidates in {args.out}. Rerun with --base <file> to use one.")
            return
        base_img = cands[0]
    base = Base(base_img)
    refs = [base.ref] + ([photo] if photo is not None else [])  # photo: second reference for colors and accessories
    base_img.save(os.path.join(args.out, "base.png"))

    # 2. one row per call, retry bad rows with new seeds
    sheet = np.zeros((len(ROWS) * CELL, 6 * CELL, 4), np.uint8)
    animations = {}
    four_legged = species in FOUR_LEGGED
    for r, row in enumerate(ROWS):
        rname, n, cols, rows, (w, h), anchor, fps, frames_txt = row
        k = min(cfg["canvas_scale"], 1920 / w, 1920 / h)
        w, h = round(w * k / 16) * 16, round(h * k / 16) * 16
        if not four_legged:
            frames_txt = frames_txt.replace("front right leg and back left leg", "right leg").replace(
                "front left leg and back right leg", "left leg").replace("all four legs", "arms and legs").replace(
                "by the scruff of its neck", "by the back of its collar").replace("front paw", "hand").replace("paw", "hand")
        prompt = PROMPT_ROW.format(species=species, details=details_txt, cols=cols, rows=rows, n=n, frames=frames_txt)
        log(f"PROGRESS {done}/{total} {rname}")
        best = None
        for attempt in range(max(args.retries, cfg["min_attempts"])):
            if best is not None and attempt >= cfg["min_attempts"] and not best[2]:
                break
            try:
                img = gen(prompt, refs, w, h, seed + 1000 * (r + 1) + attempt,
                          meta={"name": rname, "n": n, "cols": cols, "rows": rows})
                cells, err, problems = clean_row(slice_row(img, row), row, base)
            except ValueError as e:
                log(f"  {rname} attempt {attempt + 1}: {e}")
                continue
            score = (len(problems), err)
            if best is None or score < best[0]:
                best = (score, cells, problems)
            if problems:
                log(f"  {rname} attempt {attempt + 1}: {'; '.join(problems)}")
        if best is None:
            sys.exit(f"Couldn't get a usable {rname} row after {args.retries} tries. Try again with another --seed.")
        if best[2]:
            log(f"  kept {rname} with warnings: {'; '.join(best[2])}")
        for i, cell in enumerate(best[1]):
            sheet[r * CELL:(r + 1) * CELL, i * CELL:(i + 1) * CELL] = cell
        animations[rname] = {"row": r, "frames": n, "fps": fps}
        done += 1

    # 3. write the pet pack
    Image.fromarray(sheet, "RGBA").save(os.path.join(args.out, "sheet.png"))
    Image.fromarray(base.small, "RGBA").save(os.path.join(args.out, "sprite.png"))
    manifest = {"format": "pixpaw-pet/1", "name": name, "cell": CELL, "facing": "right",
                "generator": f"pixpaw-ai flux.2-klein-4b ({args.backend})", "seed": seed, "animations": animations}
    with open(os.path.join(args.out, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    log(f"PROGRESS {total}/{total} done")
    log(f"pet pack written to {args.out}")


if __name__ == "__main__":
    main()
