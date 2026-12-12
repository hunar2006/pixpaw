# Pixpaw

![Live Windows recording of Mango turning a Nebius answer into a desktop checklist, napping on it, then swatting it away](docs/drop.gif)

**The pet is the chat.** Ask Mango for a tiny break. A model writes [OpenUI Lang](https://openui.com) as you watch. Press **drop** and the checklist lands on your taskbar as a real window. Mango can sleep on it while you work.

[Download Pixpaw](https://github.com/hunar2006/pixpaw/releases) · Windows, macOS and Linux · Free and open source (MIT)

**Try it without a key.** Double click Mango, choose **make a tiny break checklist**, then **drop → nap here**. Tick the last box and tap **knock**. These first tricks work offline. Tap **demo** to connect a live model. The clip above was recorded with Nebius GLM 5.3 Flash in the actual Electron app on Windows.

- **Ask it anything** (Ctrl+Shift+Space or double click the pet): it answers with timers, checklists, tables, choices, sticky notes and reminders instead of a wall of text, and acts each answer out
- **It can look at your screen** when you press look: an error becomes a checklist of fixes, a long page its key points
- **Real desktop effects**: sticky notes become windows, reminders become notifications, hats get drawn onto its head, a focus guard watches for distractions while your timer runs
- **Cards that leave the chat**: drop an answer onto the desktop as little physical cards that stack, fall and survive restarts
- 14 ready made pets: Mango, Pepper, Snowball and Smokey the cats, Kenji the shiba, Honey the golden retriever, Noodle the dachshund, Frost the polar bear cub, Pebble the sea otter, Maple the red panda, Clover the bunny, Nugget the hamster, Bubbles the axolotl and Chill the capybara
- Walks along the taskbar, naps when you're away, waves, cries, gets picked up and falls. Clicks pass through everywhere except the pet
- Make your own pet from a photo (on your computer, or drawn by AI), and share pets as packs

![The 14 pets](docs/pets.png)

<img src="docs/screenshot.png" alt="Ask Mango: it's almost Christmas, and it answers with a countdown, a checklist and a santa hat on its head" width="420" />

## Install

Get [the latest release](https://github.com/hunar2006/pixpaw/releases/latest). These builds are unsigned. Only open a download you trust.

- **Windows** — Choose the `Setup` executable to install, or the other `.exe` for a portable copy. Windows may show a SmartScreen warning.
- **Mac** — Choose the `arm64.dmg` for Apple silicon or the other `.dmg` for Intel. Drag Pixpaw to Applications and open it there. If macOS blocks the first launch because it cannot verify the developer, follow [Apple’s first launch instructions](https://support.apple.com/en-us/102445) in System Settings → Privacy & Security. Pixpaw lives in the menu bar.
- **Linux** — Make the `.AppImage` executable and open it.

To update, quit Pixpaw from its tray or menu bar icon and install the new version. Pixpaw keeps your pets and settings separately. Installed builds can draw AI pets with a Cloudflare key. Drawing on your GPU needs the source version below.

**From source** (needed for the GPU option). You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
git clone https://github.com/hunar2006/pixpaw
cd pixpaw
npm install
npm start
```

Mango waves above the taskbar. Double click to open Talk. Sounds and daily greetings start off. Turn them on in **Pets and settings…**.

Before sharing your screen, right click the pet and choose **Hide all**. The pet, notes and dropped cards disappear together. Timers keep running and reminders can still notify you. Choose **Show all** from the tray or menu bar to bring them back. Opening Talk also restores the desktop.

## Ask your pet (it answers with UI)

Press **Ctrl+Shift+Space** (Cmd+Shift+Space on Mac), double click the pet, or right click → **Ask me anything…**. A panel pops up next to your pet. Ask "plan my day" and you get a checklist you can tick. Ask "help me focus" and you get a real timer. Say you're tired and it gives you a breathing timer and a few choices. Ask it to remind you of something and it comes back later, or to note something and it pins a real sticky note on your desktop. Tell it it's almost Christmas and it puts on a santa hat, or ask it to wear a tiny frog and it draws one, pixel by pixel, right onto its head. Ask for help focusing and it stands guard: press start on the timer, then open YouTube or X and it jumps up and yells at you until you switch back (it only reads the title of the window in front, once a second, and only while the guard is on).

Copied a messy email, a recipe or a syllabus? Press **clip** and the pet eats your clipboard and hands back a checklist. Stuck on an error, a form or a long page? Type your question (or nothing) and press **look**: the pet takes one screenshot of the screen it's on and answers about it, say with a checklist of fixes. It only looks when you press look, sends the shot only to the model you picked, and doesn't keep it. Looking needs a model that can see: OpenUI Cloud, Gemini, OpenAI or OpenRouter. Up arrow brings back what you asked before, and **test** in settings checks your key in one click.

Press **drop** in the panel and the answer's cards fall out onto your taskbar as real little windows. The desktop holds six cards. When there isn't enough room, the answer stays in Talk until you put a card away and try again. They stack, keep working (a timer keeps ticking), stay where you left them after a restart, and you can pick them up and throw them. And once you've finished a card (timer done, everything ticked), the cat eventually walks over and knocks it off the screen, because it's a cat. It leaves the ones you're still using alone, and the **knock** button sends it after that particular card. It also hops up onto the cards, and when you've been away for a while it naps on one. Pick that card up and it falls off, surprised. The pet acts it out too: it says its line in its speech bubble, cheers when you tick everything off, and does a dance when the timer ends.

The model never writes paragraphs. It writes [OpenUI Lang](https://www.openui.com/docs/openui-lang/syntax), a few lines that describe an interface, and Pixpaw draws it in pixel art **while it streams in**. Buttons can ask a follow up (`@ToAssistant`), open a link (`@OpenUrl`), or make the pet move (`@PetDo("play")`). Press `</>` before you ask to watch the code and the answer appear side by side.

**Who answers.** Out of the box it runs in demo mode with canned answers, so you can try it with no key. Press **demo** in the panel's header to connect a real model. Any OpenAI compatible endpoint works:

| Provider             | Setup                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenUI Cloud         | Free Gemini model. Create a key at [console.thesys.dev/keys](https://console.thesys.dev/keys). It checks every answer against Pixpaw's components as it streams |
| Gemini               | Free key, no card: [aistudio.google.com/apikey](https://aistudio.google.com/apikey)                                                                             |
| Nebius Token Factory | Paste a key from [tokenfactory.nebius.com](https://tokenfactory.nebius.com)                                                                                     |
| OpenAI, OpenRouter   | Paste your key                                                                                                                                                  |
| Ollama (offline)     | Install [Ollama](https://ollama.com), run `ollama pull qwen2.5:7b`, pick Ollama, done                                                                           |
| Custom               | Any server with `/chat/completions`                                                                                                                             |

On a Mac, **look** needs [screen recording permission](https://support.apple.com/guide/mac-help/mchld6aa7d23/mac). If asked, enable Pixpaw in System Settings → Privacy & Security → Screen & System Audio Recording, then quit and reopen Pixpaw. Click **look** again when you’re ready. Regular Talk works without this permission.

**Privacy.** Demo answers stay local. A connected provider gets the system prompt, your request and up to four earlier exchanges. **clip** includes copied text. **look** is only available on providers that accept images and sends a screenshot of the pet's display. Close sensitive windows first. **new** clears the model conversation. The focus guard only checks the front window title locally while active. Keys use the OS keychain when available. On systems without secure storage, settings can contain readable keys. The OpenUI parser runs locally and sends nothing at runtime. (Its npm install step sends one anonymous install ping; set `OPENUI_TELEMETRY_DISABLED=1` before `npm install` to skip it.)

## Making pets

**AI pets** are the cute ones: FLUX.2 klein 4B (Apache 2.0) redraws your pet as a chibi pixel art character with real poses, like legs walking, a paw waving, or curling up to sleep. **Quick pets** shrink your photo into pixels in a few seconds, with no model at all.

### AI pet with a free Cloudflare key (easiest)

No Python and no GPU needed.

1. Right click the pet, then **Pets and settings… → Cloudflare key**
2. Follow the 3 steps in that window (free account, copy the Account ID, create a Workers AI token) and paste them in
3. In **Pets and settings…**, press **new AI pet**: choose a photo, say what animal it is, optionally describe it ("black cat, yellow green eyes, purple collar with a star tag"), and pick a quality
4. Pick your favorite of the base drawings, then wait a few minutes

| Quality            | What it does                                                                                                | Free pets a day |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | --------------- |
| **High** (default) | Pick from 4 base drawings, 1.5x bigger canvases, 96px frames, every animation drawn twice and the best kept | about 1 to 2    |
| Standard           | Pick from 2 drawings, 64px frames, one try per animation unless it fails                                    | about 5         |

Both use your photo as a second reference for every animation so colors, eyes and accessories stay true. The free tier resets at 00:00 UTC. Your photo is sent to Cloudflare. The token is stored encrypted with your OS keychain.

### AI pet on a free Colab GPU

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/hunar2006/pixpaw/blob/main/colab/pixpaw_colab.ipynb)

Set the runtime to T4 GPU, press play, and upload a photo. A pet pack zip downloads in about 10 minutes. Unzip it and use **Import pet pack…**

### AI pet on your own NVIDIA GPU (free, unlimited, offline)

One time setup on Windows, from the pixpaw folder (installs Python packages into `.venv` and downloads the model, about 20GB in total):

```powershell
powershell -ExecutionPolicy Bypass -File ai\setup-gpu.ps1
```

Then in **Pets and settings…** set **Draw new pets with** to **my GPU**, and press **new AI pet** as usual. Needs Python 3.10 to 3.13 and a recent NVIDIA driver. On Mac or Linux, install PyTorch with CUDA and then `pip install -r ai/requirements.txt` into a `.venv` in the pixpaw folder.

| Card                                                | How it runs                                                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 20GB+                                               | Full quality, all on the GPU                                                                                     |
| 12 to 20GB (RTX 4070 Ti Super, 4080, 5070 Ti, 5080) | Full quality, each half of the model moves onto the GPU only while it runs (needs about 16GB of free system RAM) |
| Under 12GB, Colab T4                                | 4 bit text encoder, 8 bit image model, about 7GB of VRAM                                                         |

You can also run the pipeline directly:

```bash
.venv\Scripts\python ai\pixpaw_ai.py photo.jpg my-pet --species cat --details "black cat, yellow green eyes"
```

`--quality standard` draws 64px frames instead of 96px. `--backend cloudflare` uses Cloudflare instead of your GPU (set `CF_ACCOUNT_ID` and `CF_API_TOKEN`). `--candidates 4` saves base drawings and stops, and `--base base_candidate_2.png` finishes the pet from the one you like. `python ai/pixpaw_ai.py --help` lists the rest.

### Quick pet (no AI, offline)

In **Pets and settings…**, press **quick pet from photo**

For the best cutout, install rembg (`pip install "rembg[cpu]"`). Pixpaw uses it automatically when it's installed, still on your machine. Without it, Pixpaw cuts the pet out with a border flood fill, which works well on plain backgrounds. A PNG that already has a transparent background always works.

From a terminal: `npm run make-pet -- photo.jpg Biscuit`

### Saving and sharing pets

Every pet you make shows up in **Pets and settings…**. They live in the app's data folder (**pets folder** in that panel). **export this pet** saves one as a folder you can back up or send to a friend, who adds it with **import pack**

## Pet pack format

A pet is a folder with two files. Anything that writes this format works, so a different generator can drop in without touching the app.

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
    "idle": { "row": 0, "frames": 4, "fps": 5 },
    "walk": { "row": 1, "frames": 4, "fps": 8 },
    "sit": { "row": 2, "frames": 2, "fps": 2 },
    "sleep": { "row": 3, "frames": 2, "fps": 1.5 },
    "wave": { "row": 4, "frames": 4, "fps": 6 },
    "smile": { "row": 5, "frames": 4, "fps": 6 },
    "cry": { "row": 6, "frames": 4, "fps": 6 },
    "dragged": { "row": 7, "frames": 2, "fps": 4 },
    "fall": { "row": 8, "frames": 2, "fps": 1 },
    "play": { "row": 9, "frames": 6, "fps": 10 }
  }
}
```

Only `idle` is required. A missing animation falls back to `idle`. `fall` frame 0 plays in the air and frame 1 plays on landing. Pixpaw checks a pack when it imports or loads it and says what is wrong if every animation doesn't fit inside `sheet.png`.

![kitten sheet](docs/kitten-sheet.png)

## How it works

### Quick pets

`src/generator.js` is pure JavaScript with no native modules:

1. Decode the photo and apply its EXIF rotation
2. Cut out the pet (rembg if installed, otherwise flood fill from the borders, keeping the biggest blob)
3. Crop, shrink to about 42px, and boost saturation and contrast
4. Reduce to a 20 color palette (median cut) and add a 1px dark outline
5. Draw every animation frame by squashing, stretching, leaning, flipping and dimming the sprite, then add small stamps (hearts, tears, sparkles)

### AI pets

1. Draw one base pixel art sprite from the photo
2. Draw each animation row as a small grid with the base sprite and the photo as references (one row per call keeps the pet consistent; one giant sheet loses likeness)
3. Clean up in code: key out the background, slice the grid, one scale per row (matched to the base by silhouette area), shrink to the cell size, lock colors to the base palette, fix facing, anchor each frame
4. Redraw rows with missing frames, drifting colors or jumpy loops (3 tries each), and keep the try that looks most like the base

The same pipeline exists in JavaScript (`src/ai.js`, used by the app with Cloudflare) and Python (`ai/pixpaw_ai.py`, for GPUs). Both read the animation rows, quality levels and prompts from `ai/rows.json`, so a change there reaches both.

### Talk (OpenUI)

1. Your question goes to the model with a system prompt built from Pixpaw's own component library (`library.prompt()` from `@openuidev/lang-core`). With OpenUI Cloud the library goes as its `]]>openui:config` block instead (`generateSystemPrompt({ cloud: true })`), and the gateway checks the answer against it while it streams.
2. The answer streams back as OpenUI Lang. `createStreamingParser` re-parses the text so far every 40 ms, and `src/talk-view.js` turns the tree into pixel art widgets, so the panel fills in top down while the model is still typing.
3. Common slips are patched on the spot when the answer finishes: a forgotten root, parts left out of the tree, named arguments, numbers in quotes. Anything still broken goes back to the model once with the parser's errors.
4. Side effects run once the answer is final: the Pet line and its mood, hats (worn or drawn pixel by pixel), sticky notes, reminders, the focus guard, and `@PetDo` moves.

### The app

| File                                          | What it does                                                         |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `src/main.js`                                 | Starts the app and wires the pet window's messages                   |
| `src/windows.js`                              | The pet, setup and new pet windows                                   |
| `src/menu.js`                                 | The short right click menu and the tray                              |
| `src/home-window.js`, `src/home.*`            | Pets and settings panel                                              |
| `src/pets.js`, `src/pack.js`                  | Listing, importing and exporting pets, and checking pet packs        |
| `src/settings.js`                             | Settings file and the encrypted Cloudflare token                     |
| `src/ai-jobs.js`                              | Runs AI pets in a worker (Cloudflare) or a Python process (your GPU) |
| `src/image.js`                                | Shared image helpers (decode, crop, scale, palette, outline, PNG)    |
| `src/pet.js`, `src/newpet.js`, `src/setup.js` | The pages shown in each window                                       |
| `src/talk/library.js`                         | The OpenUI component library and system prompt the pet answers with  |
| `src/talk/session.js`, `src/talk/llm.js`      | The talk panel, model streaming, the streaming OpenUI parser         |
| `src/talk/toys.js`, `src/talk/desk.js`        | Cards dropped on the desktop, sticky notes and reminders             |
| `src/talk/guard.js`                           | The focus guard (reads the front window's title while it's on)       |
| `src/talk-view.js`, `src/talk.js`             | Draws parsed OpenUI as pixel art widgets and runs them               |

## Development

```bash
npm test                         # node:test suite
node scripts/eval.js             # 46 synthetic prompts in offline demo mode
node scripts/eval.js --help      # live model options and request limits
pip install numpy pillow pytest
pytest test                      # Python pipeline with the mock backend
npm run lint                     # ESLint and Prettier
npm run format                   # fix formatting
```

Try the AI pipeline without a model or network:

```bash
node src/ai.js photo.jpg out --mock
python ai/pixpaw_ai.py photo.jpg out --backend mock
```

Build an installer with `npm run dist` (output goes in `dist/`). Pushing a `v*` tag builds Windows, Mac and Linux versions through GitHub Actions. Mac builds are unsigned, so right click and choose Open the first time.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Roadmap

- Browse and install community pet packs from a GitHub index
- Per pet custom sayings

## Credits

Inspired by the idea of desktop pets in general. Pixpaw doesn't use any code, art or services from another app.
