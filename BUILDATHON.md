# Burn The Chat: Pixpaw Talk

Working notes for the Burn The Chat buildathon entry. Delete this file (or move it out of the repo) before the final release if you like.

- **Track:** Wildcard ("Playing with Fire"). OpenUI inside a desktop pet that lives on your taskbar.
- **Deadline:** submissions close Sun Dec 20, 11:59 PM PT (Mon Dec 21, 1:59 AM CT). Treat Sunday before midnight CT as the real one.
- **Hottest Build:** most upvotes when voting closes, Tue Dec 22, 1:59 AM CT. Submit early so votes have time to build.

## Status (updated Dec 10, 7:15 AM CT)

Done, all on branch `burn-the-chat`:

- `src/talk/library.js`: the OpenUI component library (Stack, Pet, Card, Row, Text, List, Checklist, Stat, Progress, Table, Timer, Choice, Button, Buttons) plus a custom `@PetDo(move)` action. The system prompt comes from `library.prompt()` in `@openuidev/lang-core`.
- `src/talk/llm.js`: streaming chat completions from any OpenAI compatible endpoint (Nebius Token Factory, OpenAI, OpenRouter, Ollama, custom). Cleans fences and `<think>` blocks out of the stream.
- `src/talk/demo.js`: demo mode with canned answers streamed a few characters at a time. No key, no network. Good for filming.
- `src/talk/session.js`: the panel window (opens above the pet, tail points at it), Ctrl+Shift+Space hotkey, streaming parser (`createStreamingParser`, re-parsed at most every 40ms), keys saved encrypted, and the pet's reactions.
- `src/talk-view.js` + `src/talk.js` + `src/talk.css`: draws the parsed tree as pixel art widgets while it streams (half arrived parts get a dashed outline), runs timers and checklists, and handles button actions.
- `src/pet.js`: the pet sits still while the panel is open, says the answer's `Pet(...)` line in its bubble with a matching animation, cheers when a checklist is finished, dances and notifies when a timer ends. Double click the pet to open the panel.
- Menu item "Ask me anything…", README section, `docs/talk.png`.
- `src/talk/desk.js`: `Sticky(text, color)` makes the pet pin a real sticky note window on your desktop (draggable, x to remove, survives restarts). `Reminder(minutes, text)` makes the pet come back later with a bubble and a Windows notification, even with the panel closed, and also survives restarts. Both are tested end to end in Electron.
- `Wear(item)`: the pet puts on a pixel hat (santa, crown, party, wizard, bow, flower). The hat finds the top of the head in every frame, so it bobs along with the walk and works on any AI pet. Demo: "it's almost Christmas!"
- **Drop** (`src/talk/toys.js`, `src/toy.*`): the panel's drop button turns each answer card into its own window that falls onto the taskbar with gravity, bounces, stacks on other cards, keeps working, and can be grabbed and thrown (throw it hard off the side and it's gone). Every 20 to 40 seconds (first time about 6 seconds after a drop) the cat walks over and bats one toward the nearest screen edge: "_bonk_", "oops!". `@PetDo("knock")` does it on demand. Cards are platforms for the cat: it hops onto them, naps on one when you're idle (or on `@PetDo("sleep")`), and falls off with a "!?" if you grab or knock the card out from under it. Tested end to end, including stacking and the knock.
- Review fixes from Gemini Neon are in (new chat id bug, key leak, effect doubling, caps, stream errors and timeout, shorter panel on small screens, hotkey fallback, demo follow ups).
- **New kitten** (`scripts/draw-kitten.py`): a rigged pixel cat with 4 to 8 frame animations and a new swat move for knocking cards off.
- **DrawHat**: the model draws a pixel hat (rows of color letters) and the pet wears it live, row by row, while it streams. Demo: "Put a tiny frog on your head".
- **Guard** (`src/talk/guard.js`): during a focus session, if YouTube, X or Reddit comes to the front, the cat leaps up yelling "HEY! No YouTube!", nags every 6 seconds, and says "good human." when you switch back. Tested end to end on Linux; the Windows watcher (PowerShell, GetForegroundWindow) still needs a check on a real PC.
- A running timer moves to a strip at the top of the panel when you ask something else. Timers keep exact time while the panel is hidden.
- The panel follows the pet when you drag it. The panel and note windows can't navigate away or open other windows.
- A packaged build (`electron-builder --linux dir`) includes lang-core and zod and runs the whole talk flow.
- One automatic repair: if the model's OpenUI Lang has errors, the panel shows what parsed and asks the model once for a fixed version (tested against a fake OpenAI compatible server).
- Tests: `test/talk.test.js` (15 tests: every demo answer parses with no errors, streaming every prefix, widgets, actions, URL safety, SSE parsing, fence cleanup). `npm test` passes 40 out of 40, and `npm run lint` is clean.
- An end to end run in real Electron (Linux, xvfb): the panel opens above the pet, the demo answer streams in, the pet says "Locking in with you!", the timer counts, the follow up button asks the next question, and Esc hides the panel.

Not yet checked (needs your Windows PC):

1. `npm install`, then `npm start` on Windows. Press Ctrl+Shift+Space. Check the panel position above the pet, the transparent corners, and the focus going to the input.
2. A real model. Claim the $50 Nebius credits, create a key at tokenfactory.nebius.com, press `*` in the panel, and pick Nebius. The default model is `meta-llama/Llama-3.3-70B-Instruct`. Try `Qwen/Qwen3-235B-A22B-Instruct-2507` or similar if the answers are weak. Look for: does it start with `root = Stack(`, does it use Checklist and Timer, does it skip markdown. If not, tweak `additionalRules` in `src/talk/library.js`.
3. Ollama offline: `ollama pull qwen2.5:7b`, then pick Ollama. Small models may break the syntax more often; the parser drops bad parts instead of crashing.

## Next ideas, in priority order

1. Test with a real model and tune the prompt (above).
2. A few more pet aware components, e.g. `Mood` (the pet's face changes with your day) or `Snack` (feed the pet when a task is done). Reaction is a third of the Wildcard score, so lean into the silly.
3. Record the demo, publish a release so voters can download an .exe, and post.

## Demo video (about 60 seconds)

Record the real desktop on Windows (Win+G or OBS), 1080p, with the kitten on the taskbar.

| Time     | Shot                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0 to 4   | Kitten walking on the taskbar. Text on screen: "my desktop pet answers with UI now"                                             |
| 4 to 12  | Press Ctrl+Shift+Space. The panel pops up above the pet. Type "help me focus for my final". The timer card builds as it streams |
| 12 to 20 | Press start. The kitten waves. Cut to the timer ending: the kitten dances, "time's up!", a Windows notification                 |
| 20 to 32 | "plan my day": a checklist streams in. Tick every item, and the kitten cheers "all done! yay!"                                  |
| 30 to 32 | Press drop: the cards fall onto the taskbar. Pick one up and toss it. Wait: the cat walks over and knocks one off the screen    |
| 32 to 38 | "remind me to drink water": a sticky note drops onto the desktop, and the reminder is set                                       |
| 38 to 42 | "ugh i'm so tired": the kitten cries "Come here, hug!", and a breathing timer and choices appear. Tap "Just a joke"             |
| 42 to 50 | Press `</>` to show the OpenUI Lang streaming behind it. Caption: "the model writes OpenUI Lang, the pet draws it"              |
| 50 to 60 | Tap "Do a dance". End card: Pixpaw, github.com/hunar2006/pixpaw, built with OpenUI                                              |

Use a real model for the recording if it answers well. Demo mode is the fallback, and it looks the same.

## Post (X, tag @openuidev)

> my desktop pet answers with UI now 🐾
>
> ask it anything and instead of a wall of text it builds you a little interface: a focus timer, a checklist you can tick, choices to tap. it streams in live, and the cat acts it all out on your taskbar.
>
> built on @openuidev for #BurnTheChat. free and open source:
> github.com/hunar2006/pixpaw

LinkedIn version: same text, tag OpenUI, and add one line on how it works ("the model writes OpenUI Lang and Pixpaw draws it in pixel art as it streams").

## Submission form

- **Name:** Pixpaw Talk
- **One line:** A pixel art desktop pet that answers your questions with a live interface (timers, checklists, choices) instead of text, and acts it out on your taskbar.
- **Track:** Wildcard
- **Repo:** https://github.com/hunar2006/pixpaw
- **Demo video:** YouTube or Loom link, about 1 minute, running on the real desktop.

## How to resume

Branch `burn-the-chat`. Run `npm test` and `npm run lint`. The talk code is in `src/talk/`, `src/talk-view.js`, `src/talk.js` and `src/talk.css`; this file has the status.
