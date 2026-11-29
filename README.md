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

Right click the pet (or the tray icon) and choose **New pet from photo…**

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

## AI poses (optional, beta)

The built in generator fakes motion by bending one sprite. **New AI pet from photo (beta)** draws real poses (legs walking, a paw waving, curling up to sleep) with [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B), which is Apache 2.0, so it's fine in an MIT app.

How it works (`ai/pixpaw_ai.py`):

1. Cut the pet out of the photo (BiRefNet through rembg) and place it on magenta
2. Draw one base pixel art sprite from the photo
3. Draw each animation row as a small grid with the base sprite as the reference. One row per call keeps the pet consistent, since one giant sheet loses likeness
4. Clean up in code: key out the background, slice the grid, give the whole row one scale (matched to the base by silhouette area), shrink to 64px, lock colors to the base palette, fix facing, and anchor each frame
5. Reject and redraw rows with missing frames, drifting colors, or jumpy loops (3 tries each)

**No GPU? Use Google Colab's free one:** [![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/hunar2006/pixpaw/blob/main/colab/pixpaw_colab.ipynb)
Upload a photo, wait about 10 minutes, download the pet pack zip, unzip it, and use **Import pet pack…** in the app. On cards under 16GB (including Colab's T4) the generator automatically loads the model quantized (4 bit text encoder, 8 bit image model, about 7GB of VRAM).

Three ways to run it, all free:

| | Local GPU | Cloudflare Workers AI |
|---|---|---|
| Needs | NVIDIA card, about 13GB VRAM (less with CPU offload, slower) | A free Cloudflare account of your own |
| Cost | Free | Free tier covers about 5 pets a day |
| Privacy | Fully offline | Photo goes to Cloudflare |

Setup:

```bash
pip install -r ai/requirements.txt          # PyTorch with CUDA first for local
# Cloudflare only: create an API token with Workers AI access, then
setx CF_ACCOUNT_ID "your-account-id"         # Windows (export on Mac/Linux)
setx CF_API_TOKEN "your-token"
```

Pick the backend in the right click menu under **AI generator**. Or run it directly:

```bash
python ai/pixpaw_ai.py photo.jpg my-pet --species cat                  # local
python ai/pixpaw_ai.py photo.jpg my-pet --species dog --backend cloudflare
python ai/pixpaw_ai.py photo.jpg my-pet --candidates 4                 # draw 4 base sprites to choose from
python ai/pixpaw_ai.py photo.jpg my-pet --base my-pet/base_candidate_2.png
python ai/pixpaw_ai.py photo.jpg my-pet --backend mock                 # test the pipeline, no model
```

Then import the folder with **Import pet pack…** (the app does this for you when you start it from the menu).

Not yet tested on real hardware: generation speed, results on 8GB cards, and the exact shape of Cloudflare's response (the parser looks for any base64 image in it).

## Roadmap

- Browse and install community pet packs from a GitHub index
- Per pet custom sayings

## Credits

Inspired by the idea of desktop pets in general. Pixpaw doesn't use any code, art or services from another app.
