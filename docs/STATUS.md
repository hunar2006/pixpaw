# Pixpaw 1.3.0 · Burn The Chat

Windows recording handoff for Hunar, December 11, 2026. Wildcard.

**Open on the drop.** Show the live OpenUI program beside the checklist for a beat. Click **drop**, then **nap here**. Let Mango land before cutting away. The [README loop](drop.gif) shows the whole trick. For a recording use **Nebius GLM 5.3 Flash**. Fresh installs still open in offline demo mode.

## Changes ranked by impact

1. **A reliable first five seconds.** The first prompt makes a tiny break checklist. The green drop control appears on finished, eligible answers. Each dropped card has its own nap and knock controls. A click during the bounce waits for the card to settle. No second model call or random wait is needed to get the cat onto the right card.
2. **OpenUI is visible as it runs.** Tap `</>` before asking. Watch OpenUI Lang arrive next to the pixel controls. The session and [eval](../scripts/eval.js) share final parsing and local fixes, then allow one model repair. The prompt distinguishes a focus session from a plain timer. Offline reminders now use the requested task and duration. If the time is missing, the pet offers a choice.
3. **Timers survive the trip to the desktop.** The countdown by Mango follows running timers. Focus protection follows the timer through dropping, pausing, resuming, closing and removing a pin. Only `settings.talkPinned` stores panel pins. Dropped timers move to `settings.talkToys`. Restoring a timer leaves title watching off. The card says **guard off until resume**. The Windows helper starts without compiling C# and stops with the session. It reads only the front window title once per second while active. Two consecutive matches trigger a warning. Two clear readings end it.
4. **Safer model switching.** Key testing and saving use the same endpoint checks. Changing the provider or address cannot carry a saved key over to the new destination. Switching models clears conversation history. Image repair uses text only. The look control is hidden for models without image support.
5. **Release and first run.** Integrated the latest work on pixel styling, timer persistence, hats and Windows dragging from main. Built unsigned Windows x64 setup and portable executables. The release workflow also builds macOS and Linux when a version tag is pushed.

## What the models actually did

Each run used the same [46 synthetic prompts](../scripts/eval-prompts.js), one fresh turn at a time. First and final counts use all attempts, including timeouts. Voice and component checks use responses only. Short means at most five words and 24 characters. Fit requires every requested component group on prompts with an expectation. The extra column counts answers with a forbidden component. Times are medians through any retry, excluding failed requests.

| Run                                    | First clean | Repairs fixed | Final clean | Pet first | Short | Lowercase |   Fit | Extra |  Median |
| -------------------------------------- | ----------: | ------------: | ----------: | --------: | ----: | --------: | ----: | ----: | ------: |
| Nebius GLM 5.3 Flash, initial          |       46/46 |          none |       46/46 |     46/46 | 45/46 |     46/46 | 38/38 |     1 |  4.22 s |
| Ollama qwen3:8b, initial               |       35/46 |          8/10 |       43/46 |     45/45 | 39/45 |     34/45 | 24/37 |     5 | 12.54 s |
| Nebius GLM 5.3 Flash, recording prompt |       45/46 |           1/1 |       46/46 |     46/46 | 42/46 |     46/46 | 37/38 |     0 |  5.71 s |
| Nebius GLM 5.3 Flash, merge check      |       44/46 |           2/2 |       46/46 |     46/46 | 45/46 |     46/46 | 36/38 |     0 |  4.89 s |

The first runs preceded the local parser changes and the plain timer instruction. The first Nebius run put a guard on a plain timer. The recording run needed no local patches. One answer had a missing reference and needed a second request. Its wizard hat used DrawHat instead of the expected Wear. Four pet lines ran long. Qwen timed out on the day plan and two repairs still failed. These samples check structure and component selection. They do not establish factual accuracy, conversational quality or a guaranteed response time.

The merge check covered all 46 prompts after verifying that `astra/win` includes `origin/main` at `d05e4f1`. The sunglasses and birthday prompts returned empty first responses. Both succeeded on the repair request. The wizard used DrawHat again and the budget used Progress instead of a table, stat or list. The water reminder had the only long pet line. No transport errors or local repairs occurred in this complete run. A previous launch stopped with a broken output pipe and is excluded from the table.

**No live scores** for OpenUI Cloud or direct Gemini because credentials were unavailable. OpenAI, OpenRouter, custom endpoints and image input were also untested. Test the intended provider before filming. The offline set parsed 46/46 with all pet lines short and lowercase, 28/38 component matches and zero forbidden components. Demo answers cover selected tricks.

Run `node scripts/eval.js` offline or `node scripts/eval.js --provider ollama --model qwen3:8b` locally. For paid or hosted tests supply only the selected provider's key through `PIXPAW_EVAL_KEY`. Start with `node scripts/eval.js --provider nebius --easy`. Remove `--easy` for all 46, up to 92 requests. Use `--provider openui --gap 6` for a paced Cloud run and `--provider gemini` for Gemini. Keep raw reports local.

## Evidence and remaining risks

- Windows 11 desktop capture with Playwright driving real Electron windows and FFmpeg recording a bounded area over a pixel landscape. The live [GIF](drop.gif) and local 61 second video use Nebius. The silent video has captions, close ups and cuts through some wait time. The local copy is in `dist/Pixpaw Demo.mp4`. Its two takes used the source app and the packaged app, with a temporary landscape window behind them to keep personal content out of frame. The Christmas count reflects December 11. The first clip predates hiding look on Nebius.
- Local checks passed with 71 Node tests, 8 Python tests, ESLint and Prettier. A separate compatibility run used an adapted copy of the old review harness and passed 19 checks.
- Windows testing covered Ctrl+Shift+Space through the OS, focused typing, dropping, ticking, napping and knocking. At 125%, a card followed the Windows cursor 68 logical pixels horizontally and 50 up, then settled on the taskbar after release. The packaged app restored a running pin, foot clock, frog hat, sticky and partially checked card across a relaunch from forced 150% to 125% scaling.
- A restart with both a running pin and a dropped focus timer restored each original deadline once. The foot clock switched to the later pin when the dropped timer paused. Resume rearmed the guard. Closing the card and removing the pin cleared both clocks.
- One Windows guard check timed out. With the controlled test window confirmed in front, the guard caught `Study beats - YouTube` in 1.64 seconds at 125% and 1.73 seconds at 150%, then cleared on `Study notes`. Pause, resume and close controlled the watcher.
- Windows placed both the pet and the card above a focused fullscreen Electron window playing the local demo video. Provider selection showed **look** for OpenUI Cloud and Gemini and hid it for Nebius and demo. This check made no network requests. The portable executable extracted successfully, opened in demo mode, dropped a working checklist and exited cleanly.
- Actual browser titles, browser fullscreen video, physical mixed DPI monitors, sound, notification delivery and setup installation still need a human pass. macOS and Linux were not run here. macOS may need Accessibility permission and native Wayland windows may hide their titles.

The local Windows artifacts are `dist/Pixpaw Setup 1.3.0.exe` and `dist/Pixpaw 1.3.0.exe`. Every tracked source file matched its copy under `dist/win-unpacked/resources/app/src`.

## Windows checklist before recording

1. Quit every running copy from the tray. Install the reviewed setup build or open the portable executable. Keep one instance running. Check Mango and the transparent edges on a light and a dark background. Use the tray to open Pets and settings. Switch size and pet, then return to Mango.
2. At Windows **Settings → System → Display**, try 125% and 150%. Drag Mango to both edges and between screens. Check that the tail points to the pet, the controls stay in view and the sprite holds its size. Press Ctrl+Shift+Space from another app, type immediately, press it again, then double click Mango. Confirm focus and dismissal.
3. On a fresh profile try **make a tiny break checklist** offline. Drop it, drag the card, tap **nap here**, finish the boxes and tap **knock**. Check that only that card leaves. Drop two more and check stacking over a fullscreen browser video.
4. Press **demo** or **model**, select Nebius, press **test**, then save. Keep keys and private windows out of the capture. Press **new** and **</>**. Ask for a tiny break checklist. Confirm the source and working controls appear together. Rehearse the frog and focus prompts below. Never present demo mode as live inference.
5. Start **help me focus for 25 minutes**. Open YouTube in front for three seconds. Expect a warning, then praise after returning to work. Pause, resume, drop, then close the timer. Confirm the clock and warnings stop. Listen for duplicate sounds or a console flash.
6. Start another timer and press **new** to pin it. Add a sticky, a reminder for one minute and a partly checked dropped list. Quit and reopen. Check the pin, remaining time, list, note and notification. Confirm the guard stays off. Clear the test items.
7. For the take, use one screen, Mango at medium or large size, roaming off and a clean background. Silence unrelated notifications. Keep the taskbar visible in a fresh recording. Read the result once on a phone before upload.

## Shot list for a fresh take

| Seconds  | Action                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0 to 6   | Start with the final lines of “make a tiny break checklist, just 3 steps, no timer”. Drop it and tap **nap here**.                 |
| 6 to 16  | Ask “put a tiny green frog on your head”. Keep DrawHat and Mango in view.                                                          |
| 16 to 32 | Ask “help me focus for 25 minutes”. Press start, hide the panel, hold on the ticking clock, reopen and pause.                      |
| 32 to 54 | Ask “it's almost christmas! wear a santa hat and give me 3 things to do”. Tick all three, drop the stack and let Mango nap on top. |
| 54 to 62 | Return to the first checklist, tick the last box and tap **knock**. Hold on the swat.                                              |

## Launch drafts

**X**

> my desktop pet is the chat. i asked for a checklist, dropped it onto my taskbar and the cat fell asleep on it. then he knocked it off. 🐾
>
> built with @openuidev for #BurnTheChat
>
> https://github.com/hunar2006/pixpaw

**LinkedIn**

> I asked my desktop cat to plan a break. He made a checklist, curled up on it, then knocked it off my screen.
>
> Pixpaw renders OpenUI Lang as the model streams it. Each card can become a real desktop window that keeps working after the conversation closes.
>
> I built this for the Wildcard track of #BurnTheChat with @openuidev. Try it without a key at https://github.com/hunar2006/pixpaw

**Publication is pending.** The existing local `v1.3.0` tag and local `main` still point to `0701627`. The guard badge fix is on `astra/win` at `198aa5c`. Wait for Hunar’s approval before updating any tag or pushing. A tag push publishes installers. Verify the release downloads, attach the video natively to a public X or LinkedIn post, make sure @openuidev resolves to the official account, and include the post link in the submission by December 20. Voting closes December 21. See [BUILDATHON.md](../BUILDATHON.md) for the longer script.
