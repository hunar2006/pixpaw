# Pixpaw

Turn one photo of your cat, dog, hamster or yourself into a pixel art pet that lives on your desktop. It walks along the taskbar, naps when you're away, and reacts when you poke it.

Free, open source (MIT), fully offline. Your photo never leaves your computer.

![screenshot](docs/screenshot.png)

## Features

- **Photo to pet**: pick a photo and get a pixel art pet with 10 animations in a few seconds
- Walks, sits, plays, and naps after 5 minutes without mouse or keyboard input
- Click it to get a wave, a smile or a cry. Drag it around and drop it to watch it fall
- Speech bubbles, little chirp sounds (can be muted), and a low battery warning
- Clicks pass through everywhere except the pet itself
- Small, medium and large sizes. Roam or stay still. Hide it from the tray
- **Pet packs**: export your pet as a folder, share it, import other people's pets
- Comes with a starter kitten

## Run it

```bash
git clone https://github.com/hunar2006/pixpaw
cd pixpaw
npm install
npm start
```

Right click the pet (or the tray icon) and choose **New AI pet from photo…** (see [AI pets](#ai-pets-the-cute-ones)) or **Quick pet from photo (no AI)…**

For the best cutout, install rembg (`pip install "rembg[cpu]"`). Pixpaw uses it automatically when it's installed, still on your machine. Without it, Pixpaw cuts the pet out with a border flood fill, which works well on plain backgrounds. A PNG that already has a transparent background always works.

Build an installer with `npm run dist` (output goes in `dist/`). Pushing a `v*` tag builds Windows, Mac and Linux versions through GitHub Actions. Mac builds are unsigned, so right click and choose Open the first time.

Make a pet without the app: `npm run make-pet -- photo.jpg Biscuit`

## Pet pack format

A pet is a folder with two files. Anything that writes this format works, so a better generator (for example an AI model) can drop in without touching the app.

```
biscuit/
  manifest.json
  sheet.png
```

`sheet.png` is a grid of square frames, one row per animation, one column per frame, facing right.

```json
{
  "format": "pixpaw-pet/1",
  "name": "Biscuit",
  "cell": 64,
  "facing": "right",
  "animations": {
    "idle":    { "row": 0, "frames": 4, "fps": 5 },
    "walk":    { "row": 1, "frames": 4, "fps": 8 },
    "sit":     { "row": 2, "frames": 2, "fps": 2 },
    "sleep":   { "row": 3, "frames": 2, "fps": 1.5 },
    "wave":    { "row": 4, "frames": 4, "fps": 6 },
    "smile":   { "row": 5, "frames": 4, "fps": 6 },
    "cry":     { "row": 6, "frames": 4, "fps": 6 },
    "dragged": { "row": 7, "frames": 2, "fps": 4 },
    "fall":    { "row": 8, "frames": 2, "fps": 1 },
    "play":    { "row": 9, "frames": 6, "fps": 10 }
  }
}
```

`fall` frame 0 plays in the air and frame 1 plays on landing. Your pets live in the app's data folder (right click, then **Open pets folder**).

![kitten sheet](docs/kitten-sheet.png)

## How the generator works

`src/generator.js` is pure JavaScript with no native modules:

1. Decode the photo and apply its EXIF rotation
2. Cut out the pet (rembg if installed, otherwise flood fill from the borders, keeping the biggest blob)
3. Crop, shrink to about 42px, and boost saturation and contrast
4. Reduce to a 20 color palette (median cut) and add a 1px dark outline
5. Draw every animation frame by squashing, stretching, leaning, flipping and dimming the sprite, then add small stamps (hearts, tears, sparkles)

## AI pets (the cute ones)

**Quick pet** shrinks your photo into pixels. **AI pet** has FLUX.2 klein 4B (Apache 2.0) redraw your pet as a chibi pixel art character with real poses: legs walking, a paw waving, curling up to sleep.

### Easiest: free Cloudflare key (no Python, no GPU)

1. Right click the pet → **AI settings → Set up Cloudflare key…**
2. Follow the 3 steps in that window (free account, copy Account ID, create a Workers AI token) and paste them in
3. Right click → **New AI pet from photo…**: choose a photo, say what animal it is, optionally describe it ("black cat, yellow green eyes, purple collar with a star tag"), and pick a quality
4. Pick your favorite of the base drawings, then wait a few minutes

| Quality | What it does | Free pets a day |
|---|---|---|
| **High** (default) | Pick from 4 base drawings, 1.5x bigger canvases, 96px frames, every animation drawn twice and the best kept | about 1 to 2 |
| Standard | Pick from 2 drawings, 64px frames, one try per animation unless it fails | about 5 |

Both use your photo as a second reference for every animation so colors, eyes and accessories stay true. The free tier resets 00:00 UTC. Your photo is sent to Cloudflare. The token is stored encrypted with your OS keychain.

### Free GPU: Google Colab

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/hunar2006/pixpaw/blob/main/colab/pixpaw_colab.ipynb) Set the runtime to T4 GPU, press play, upload a photo, and a pet pack zip downloads in about 10 minutes. Unzip it and use **Import pet pack…**

### Your own NVIDIA GPU (free, unlimited, offline)

One time setup, from the pixpaw folder (installs Python packages into `.venv` and downloads the model, about 20GB in total):

```powershell
powershell -ExecutionPolicy Bypass -File ai\setup-gpu.ps1
```

Then right click → **AI settings → Draw with my NVIDIA GPU**, and use **New AI pet from photo…** as usual. Needs Python 3.10 to 3.13 and a recent NVIDIA driver.

| Card | How it runs |
|---|---|
| 20GB+ | Full quality, all on the GPU |
| 12 to 20GB (RTX 4070 Ti Super, 4080, 5070 Ti, 5080) | Full quality, each half of the model moves onto the GPU only while it runs (needs about 16GB of free system RAM) |
| Under 12GB, Colab T4 | 4 bit text encoder, 8 bit image model, about 7GB of VRAM |

Or run it directly: `.venv\Scripts\python ai\pixpaw_ai.py photo.jpg my-pet --species cat --details "black cat, yellow green eyes"`

### How it works

1. Draw one base pixel art sprite from the photo
2. Draw each animation row as a small grid with the base sprite as the reference (one row per call keeps the pet consistent; one giant sheet loses likeness)
3. Clean up in code: key out the background, slice the grid, one scale per row (matched to the base by silhouette area), shrink to 64px, lock colors to the base palette, fix facing, anchor each frame
4. Redraw rows with missing frames, drifting colors, or jumpy loops (3 tries each)

The same pipeline exists in JavaScript (`src/ai.js`, used by the app with Cloudflare) and Python (`ai/pixpaw_ai.py`, for GPUs). `node src/ai.js photo.jpg out --mock` tests it without a model.

### Saving and sharing pets

Every pet you make stays in the **Pets** menu. They live in the app's data folder (right click → **Open pets folder**). **Export this pet…** saves one as a folder you can back up or send to a friend, who adds it with **Import pet pack…**

## Roadmap

- Browse and install community pet packs from a GitHub index
- Per pet custom sayings

## Credits

Inspired by the idea of desktop pets in general. Pixpaw doesn't use any code, art or services from another app.
