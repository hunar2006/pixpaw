# Burn The Chat: Pixpaw submission kit

Everything needed to submit, film and launch. Code status lives in the commit log and the README.

## Dates (all CT)

| When                | What                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| Fri Dec 18          | Code freeze. Last release tag pushed, installers on GitHub Releases                                          |
| Sat Dec 19          | Windows checklist (below), record the video, edit                                                            |
| Sun Dec 20, morning | Submit the form and publish the X and LinkedIn posts (the post is required, and has to be live). Then Reddit |
| Sun Dec 20          | Entries close (no time given on the site: treat noon CT as the real deadline)                                |
| Mon Dec 21          | Second push for votes with a new clip. Voting closes (no time given)                                         |
| Tue Dec 22          | Winners announced                                                                                            |

Edits are allowed until Dec 20, but changing the track, repo link or demo video needs a new post and another review. So submit once, with the final video.

## How we're scored (Wildcard: "put OpenUI somewhere surprising")

Each criterion is 1 to 5. What we show for each:

- **Originality:** the chat is the pet. Answers aren't in a window you read, they're interface the pet acts out on your desktop: it wears the santa hat it was told about, pins real sticky notes, guards your focus, and knocks finished cards off the screen.
- **Real demo:** record the real Windows desktop with a live model (OpenUI Cloud or Nebius), and press `</>` once while an answer streams so judges watch OpenUI Lang turn into pixels.
- **Audience reaction:** the knock, the frog hat drawn pixel by pixel, the guard yelling at YouTube. Each is a 3 second clip that works on its own.

**Hottest Build** (PS5 bundle) is upvotes from anyone, across every track. The GIF at the top of the README and the first 3 seconds of the video carry it.

## Submission form

- **Name:** Pixpaw
- **One line:** A pixel art pet on your desktop that answers with live interface instead of text, acts it out, and drops the cards onto your taskbar.
- **Track:** Wildcard
- **Repo:** https://github.com/hunar2006/pixpaw
- **Demo video:** the YouTube (unlisted is fine) or X link from below
- **Post link:** the live X or LinkedIn post tagging @openuidev

Longer description, if the form has room:

> Pixpaw is an open source desktop pet. Press Ctrl+Shift+Space (or double click it) and ask it anything. The model answers in OpenUI Lang, and Pixpaw draws it in pixel art while it streams: checklists you tick, timers that keep running, choices, tables. The pet acts every answer out. It puts on the santa hat it mentions, draws a tiny frog hat pixel by pixel, pins real sticky notes, sets reminders, and stands guard while you focus (open YouTube and it yells at you). Press drop and the cards fall onto your taskbar as real little windows: they stack, survive restarts, the cat naps on them, and it knocks the finished ones off the screen. Works with OpenUI Cloud (which checks every answer against Pixpaw's components as it streams), Gemini, Nebius, OpenAI, OpenRouter, Ollama offline, or a demo mode with no key. Installers for Windows, Mac and Linux.

## Demo video (60 to 75 seconds)

Record on Windows at 1080p with OBS (Display Capture, 60 fps) or Win+Alt+R. Use a clean wallpaper, hide desktop icons, and keep the taskbar visible. Mango at size L. A live model, with demo mode only as a fallback. Do two or three takes of each shot and cut the best ones together. No voiceover needed; short captions plus soft lo-fi music work better on X.

| Time     | Shot                                                                                                                                                                | Caption                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 0 to 3   | **Hook.** Cards already sit on the taskbar. Mango walks up, swats one, and it flies off the screen: "_bonk_"                                                        | my desktop pet answers with UI now             |
| 3 to 12  | Ctrl+Shift+Space. The bubble pops up above Mango. Type "it's almost christmas". The card streams in, and Mango puts on a santa hat                                  | ask it anything                                |
| 12 to 20 | Press `</>` while the next answer streams: the OpenUI Lang on one side, pixels on the other (ask "plan my day")                                                     | the model writes OpenUI Lang, the pet draws it |
| 20 to 28 | Tick the plan. On the last tick Mango cheers "all done! yay!"                                                                                                       | real interface, not text                       |
| 28 to 40 | "help me focus". Press start. Open YouTube in the browser: Mango leaps up, "hey! eyes back here!". Switch back: "good human."                                       | it guards your focus                           |
| 40 to 48 | "put a tiny frog on your head". The frog is drawn row by row onto Mango's head as it streams                                                                        | it draws its own hats                          |
| 48 to 58 | Press drop. The cards fall onto the taskbar and stack. Mango hops on top and naps. Grab the card out from under it: "!?" Then press the knock button: one flies off | answers leave the chat                         |
| 58 to 65 | End card over the desktop: Pixpaw, free and open source, github.com/hunar2006/pixpaw, built with OpenUI                                                             |                                                |

Before recording: the guard needs a browser tab titled YouTube in front. Have one ready in a second window. Clear old cards and notes first (right click the cards' x).

Also cut **three 6 to 10 second clips** from the same footage for replies and the Dec 21 push: the knock, the frog hat, the guard.

## Posts

### X (required; tag @openuidev)

> my desktop pet answers with UI now 🐾
>
> ask it anything and it builds the answer as a little interface: timers, checklists, choices. then it acts it out. tell it it's christmas and it puts on a santa hat. open youtube during a focus timer and it yells at you.
>
> press drop and the answers fall onto your taskbar. it naps on them. it knocks the finished ones off the screen. it's a cat.
>
> built on @openuidev for #BurnTheChat, free and open source 👇
> github.com/hunar2006/pixpaw

Attach the video natively (not a YouTube link). Then reply to yourself with the frog clip: "it draws its own hats, pixel by pixel, while the answer streams". The reply should also say how it works: "the model writes OpenUI Lang and Pixpaw draws it in pixel art as it streams. works with OpenUI Cloud, Gemini, Ollama offline, or a demo mode with no key."

### LinkedIn (tag OpenUI)

> I built a desktop pet that answers your questions with an interface instead of text.
>
> Pixpaw lives on your taskbar. Ask it anything and the model answers in OpenUI Lang, a compact language for describing UI, which Pixpaw draws in pixel art while it streams: checklists you can tick, timers that keep running, choices to tap. The pet acts each answer out. It wears the hat it mentions, pins real sticky notes, sets reminders, and keeps you off YouTube during a focus session. Press drop and the answer cards fall onto your taskbar as real windows, where the cat naps on them and knocks the finished ones off.
>
> It's my entry for Burn The Chat, the OpenUI buildathon. Free, open source, Windows, Mac and Linux: github.com/hunar2006/pixpaw
>
> Upvotes on the leaderboard help a lot: [burnthechat.com link to the entry]

### Reddit (after the X post; follow each sub's rules on self promotion)

- **r/desktoppets, r/pixelart (show the pets sheet), r/SideProject, r/electronjs, r/OpenSourceAI**
- Title: "I made a desktop pet that answers questions with tiny pixel UIs and knocks them off my screen". Use the GIF, the repo link in a comment, and one line on the buildathon with a vote link.

### Discord

The OpenUI Discord's showcase channel (if there is one), and the UIUC CS and Revamp servers. Ask friends to upvote on the leaderboard: one vote per person, and downvotes don't count.

## Windows checklist (run on the installed release before recording)

1. Install the latest `Pixpaw.Setup.x.y.z.exe`. First launch: Mango waves, "double click me! (Ctrl+Shift+Space)".
2. Ctrl+Shift+Space opens the panel and typing goes straight into the box. Clicking elsewhere hides it, but not the moment it opens.
3. Connect a live model (the yellow **demo** button). Ask 5 different things. Every answer has a pet line and cards, never a wall of text.
4. "help me focus", start, open YouTube: note how long the first nag takes (the PowerShell watcher warms up once). Switch back: "good human."
5. Settings > Display at 125% and 150%: the pet keeps its size while walking, and the panel's tail points at it.
6. Drop cards. Move a fullscreen video in front: are the cards above it? (They're "screen saver" level.)
7. Pets and settings: no grey box around it, switching pets renames the panel, and S/M/L works.
8. Quit and relaunch: dropped cards, sticky notes and reminders come back.

## Code status

- **Latest:** see the commit log on `main`. Releases: https://github.com/hunar2006/pixpaw/releases
- Astra is working on the code on `astra/*` branches and merging into `main`.
- Tests: `npm test`, `npx eslint .`, `npx prettier --check .`.
