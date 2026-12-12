// Demo provider: canned OpenUI Lang answers (specific follow ups first, so they win over the broad ones) streamed a few characters at a time, so the panel works
// (and can be filmed) with no API key and no network. Picked by keywords in the last user message.
const { setTimeout: sleep } = require('node:timers/promises');

// Count calendar days, including all of Christmas Day itself.
function daysToChristmas(now = new Date()) {
  const year = now.getFullYear();
  const today = Date.UTC(year, now.getMonth(), now.getDate());
  const xmas = Date.UTC(today > Date.UTC(year, 11, 25) ? year + 1 : year, 11, 25);
  return (xmas - today) / 86400000;
}

const JOKES = [
  ['Why did the cat sit on the computer?', 'To keep an eye on the mouse.'],
  ['What do cats eat for breakfast?', 'Mice Krispies.'],
  ['Why are cats bad at video games?', 'They have nine lives but zero patience.'],
  ["What is a cat's favorite color?", 'Purrple.'],
];
let jokeN = 0;

// follow ups from the tired answer's choices
const WALK = `root = Stack([pet, card])
pet = Pet("fresh air time!", "happy")
card = Card([steps, t], "10 minute walk", "good")
steps = List(["Shoes on, phone on silent", "Walk to the end of the block and back", "Look at something far away", "Drink water when you're back"], true)
t = Timer(10, "Walk")`;
const TINY = `root = Stack([pet, card])
pet = Pet("tiny steps count!", "happy")
card = Card([todo], "Just three things", "good")
todo = Checklist(["Drink a glass of water", "Reply to one message", "Stretch for a minute"])`;

const ANSWERS = [
  {
    match: /tiny break|break checklist/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("can i nap on it?", "curious")
card = Card([todo], "Tiny break", "info")
todo = Checklist(["Sip some water", "Stretch like a cat", "Look out the window"])
btns = Buttons([focus, cheer])
focus = Button("Focus next", @ToAssistant("help me focus"), "secondary")
cheer = Button("Stretch with me", @PetDo("play"))`,
  },
  {
    match: /wind down|can['’]?t sleep|bedtime|\bgood ?night\b|\bnight ?time\b|\bhelp me sleep\b/i,
    text: `root = Stack([pet, cap, card, btns])
pet = Pet("pajama mode on", "sleepy")
cap = DrawHat(["......Y", ".....BB", "....BBB.", "...BBBB.", "..BBBBBB", ".WWWWWWWW"], "a nightcap")
card = Card([routine, breathe], "Wind down", "info")
routine = Checklist(["Screens off in 10 min", "Glass of water", "Lay out tomorrow's clothes", "Lights low"], "Before bed")
breathe = Timer(4, "Slow breathing")
btns = Buttons([nap])
nap = Button("Sleep with me", @PetDo("sleep"), "secondary")`,
  },
  {
    match: /frog/i,
    text: `root = Stack([pet, hat, btns])
pet = Pet("ribbit! best hat ever", "playful")
hat = DrawHat(["...G...G...", "..GWG.GWG..", "..GKG.GKG..", ".GGGGGGGGG.", "GGGGGGGGGGG", "GGRRRRRRRGG", ".GGGGGGGGG."], "a tiny frog")
btns = Buttons([crown, off])
crown = Button("Now a crown", @ToAssistant("crown me, I aced my exam"), "secondary")
off = Button("Take it off", @ToAssistant("take off your hat"))`,
  },
  {
    match: /\btake (?:it |the hat |your hat )off\b|\btake off (?:the |your )?hat\b|\bhat off\b|\bremove (?:the |your )?hat\b/i,
    text: `root = Stack([pet, hat])
pet = Pet("hat off, hair messy", "happy")
hat = Wear("none")`,
  },
  { match: /short walk/i, text: WALK },
  { match: /tiny to[ -]?do/i, text: TINY },
  {
    match: /christmas|holiday|santa|december/i,
    get text() {
      return `root = Stack([pet, hat, card, btns])
pet = Pet("ho ho ho!", "excited")
hat = Wear("santa")
card = Card([days, todo], "Holiday mode", "good")
days = Stat("Days to Christmas", "${daysToChristmas()}")
todo = Checklist(["Buy gifts", "Call family", "Wrap gifts"], "Before the break")
btns = Buttons([crown, off])
crown = Button("Try the crown", @ToAssistant("I aced my exam, crown me"), "secondary")
off = Button("Dance!", @PetDo("play"))`;
    },
  },
  {
    match: /\bcrown\b|\baced\b|\bbirthday\b|\bwon\b(?!['’]t)|\bparty\b/i,
    text: `root = Stack([pet, hat, card])
pet = Pet("a champion appears!", "proud")
hat = Wear("crown")
card = Card([t], "Royal decree", "good")
t = Text("You did great. Snack break is now mandatory.")`,
  },
  {
    match: /^(?=.*\b(?:focus|study|pomodoro)\b).*\b50\s*m(?:in(?:ute)?s?)?\b/i,
    text: `root = Stack([pet, card])
pet = Pet("big brain mode!", "excited")
card = Card([timer, guard, note], "Long focus", "info")
timer = Timer(50, "Deep work")
guard = Guard(["YouTube", "X", "Reddit"], 50, "hey! eyes back here!")
note = Text("I'll nap next to you and wake you at the end.", "small")`,
  },
  {
    match: /shorter/i,
    text: `root = Stack([pet, plan])
pet = Pet("less is more", "happy")
plan = Card([todo], "Just the big two", "good")
todo = Checklist(["Finish the slides", "Gym at 6"])`,
  },
  {
    match: /joke/i,
    get text() {
      const [q, a] = JOKES[jokeN++ % JOKES.length];
      return `root = Stack([pet, card, btns])
pet = Pet("hehe, listen to this", "playful")
card = Card([q, a], "Joke time")
q = Text("${q}", "big")
a = Text("${a}")
btns = Buttons([again, dance])
again = Button("Another one", @ToAssistant("Tell me another joke"), "secondary")
dance = Button("Do a dance", @PetDo("play"))`;
    },
  },
  {
    match:
      /what can you do|who are you|what are you|^\s*(?:hi|hello|hey|yo|sup)(?:\s+(?:there|buddy|pet|friend|kitty|cat|pal))?[!.,?\s]*$/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("hi! i'm your desk buddy", "excited")
card = Card([what], "Ask me and I build it", "info")
what = List(["Timers and focus sessions (I guard you from YouTube)", "Checklists you can tick", "Sticky notes and reminders on your desktop", "Hats! Even ones I draw myself", "Drop a checklist and tap nap here"])
btns = Buttons([focus, frog, plan])
focus = Button("Help me focus", @ToAssistant("Help me focus"))
frog = Button("Wear a frog", @ToAssistant("Put a tiny frog on your head"), "secondary")
plan = Button("Plan my day", @ToAssistant("Plan my day"), "secondary")`,
  },
  // follow ups from the compare answer's choice
  {
    match: /^typing$/i,
    text: `root = Stack([pet, card])
pet = Pet("easy pick!", "proud")
card = Card([t, row], "Go with the laptop", "good")
t = Text("For notes and essays a real keyboard wins. Add a cheap tablet later if you draw.")
row = Row([Stat("Typing", "Great"), Stat("Battery", "8 h")])`,
  },
  {
    match: /^drawing$/i,
    text: `root = Stack([pet, card])
pet = Pet("stylus time!", "proud")
card = Card([t, row], "Go with the tablet", "good")
t = Text("Sketching and marking up slides feels natural with a pen. Add a clip on keyboard when you need one.")
row = Row([Stat("Drawing", "Great"), Stat("Weight", "0.5 kg")])`,
  },
  {
    match: /^carrying it all day$/i,
    text: `root = Stack([pet, card])
pet = Pet("light as a feather!", "proud")
card = Card([t, row], "Go with the tablet", "good")
t = Text("Half a kilo in your bag and all day battery makes a big difference on campus.")
row = Row([Stat("Weight", "0.5 kg"), Stat("Battery", "11 h")])`,
  },
  // follow ups from the workout, recipe and budget answers
  {
    match: /workout easier/i,
    text: `root = Stack([pet, card])
pet = Pet("gentle mode, got it", "happy")
card = Card([moves, t], "Easy 10 minutes", "good")
moves = Checklist(["10 chair squats", "10 wall push ups", "20 second plank on knees", "1 minute of marching in place"])
t = Timer(10, "Easy workout")`,
  },
  {
    match: /vegetables/i,
    text: `root = Stack([pet, card])
pet = Pet("greens, yes!", "excited")
card = Card([add], "Add to the pasta", "good")
add = Checklist(["A handful of spinach (wilts in 30 seconds)", "Cherry tomatoes, halved", "Frozen peas in the last 2 min of boiling"])`,
  },
  {
    match: /cut spending/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("easy wins first", "proud")
card = Card([row, tips], "Where to cut", "good")
row = Row([Stat("Fun over plan", "$70"), Stat("Could save", "$90")])
tips = Checklist(["Cap fun at $10 a day", "Cook twice more each week", "Pause one subscription"])
btns = Buttons([limit])
limit = Button("Make a weekly limit", @ToAssistant("Make me a weekly spending limit"), "secondary")`,
  },
  {
    match: /weekly spending/i,
    text: `root = Stack([pet, card])
pet = Pet("steady pace wins", "proud")
card = Card([row, tips], "Weekly spending limit", "good")
row = Row([Stat("Weekly limit", "$110", "for 3 weeks"), Stat("Fun budget", "$35", "per week")])
tips = Checklist(["Keep $60 a week for food", "Hold $35 a week for fun", "Leave $15 for transport"])`,
  },
  {
    // before focus: "workout" contains "work"
    match: /workout|exercise|\bgym\b|stretch routine|\babs\b/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("let's get moving!", "playful")
card = Card([moves, t], "15 minute home workout", "good")
moves = Checklist(["20 squats", "10 push ups (knees are fine)", "30 second plank", "20 lunges", "Repeat once more"], "Two rounds")
t = Timer(15, "Workout")
btns = Buttons([easy, cheer])
easy = Button("Make it easier", @ToAssistant("Make the workout easier"), "secondary")
cheer = Button("Cheer me on", @PetDo("play"))`,
  },
  {
    match: /recipe|\bcook|dinner|lunch|pasta|hungry|\beat\b/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("ooh, pasta night!", "excited")
card = Card([need, steps, t], "Garlic butter pasta", "info")
need = Checklist(["200 g spaghetti", "3 cloves garlic", "2 tbsp butter", "Parmesan", "Salt and pepper"], "You need")
steps = List(["Boil salted water, cook the pasta", "Melt butter, fry the garlic 1 min", "Toss pasta in, add a splash of pasta water", "Top with parmesan and pepper"], true)
t = Timer(10, "Pasta")
btns = Buttons([veg, chef])
veg = Button("Add some veggies", @ToAssistant("Add vegetables to this recipe"), "secondary")
chef = Button("Cheer the chef", @PetDo("play"))`,
  },
  {
    match: /budget|money|\bspen[dt]|\bsav(e|ing)\b|\bbroke\b/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("money check!", "curious")
card = Card([row, table, goal], "This month", "info")
row = Row([Stat("Left", "$340", "of $1,200"), Stat("Days to go", "19")])
table = Table(["Spent on", "So far", "Plan"], [["Food", "$410", "$450"], ["Fun", "$220", "$150"], ["Transport", "$90", "$120"], ["Other", "$140", "$180"]])
goal = Progress("Savings goal", 62)
btns = Buttons([cut, why])
cut = Button("Where can I cut?", @ToAssistant("Where can I cut spending this month?"), "secondary")
why = Button("Make a weekly limit", @ToAssistant("Make me a weekly spending limit"), "secondary")`,
  },
  {
    match: /\bvs\b|versus|compare|which (one|should)|or should i/i,
    text: `root = Stack([pet, card, pick])
pet = Pet("let's weigh it up", "curious")
card = Card([table], "Laptop vs tablet for class", "info")
table = Table(["", "Laptop", "Tablet"], [["Typing notes", "Great", "Okay"], ["Drawing", "Okay", "Great"], ["Battery", "8 h", "11 h"], ["Weight", "1.4 kg", "0.5 kg"]])
pick = Choice("What matters most?", ["Typing", "Drawing", "Carrying it all day"])`,
  },
  {
    match: /\bfocus(?:ing)?\b|\bstudy(?:ing)?\b|\bpomodoro\b|\b(?:work|working|homework)\b|\bexams?\b|\bfinals?\b/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("locking in with you!", "proud")
card = Card([timer, guard, tips], "Focus session", "info")
timer = Timer(25, "Deep work")
guard = Guard(["YouTube", "X", "Reddit"], 25, "hey! eyes back here!")
tips = Checklist(["Phone face down", "One tab open", "Water bottle filled"], "Before you start")
btns = Buttons([longer, cheer])
longer = Button("Make it 50 min", @ToAssistant("Make the focus timer 50 minutes"), "secondary")
cheer = Button("Cheer me on", @PetDo("play"))`,
  },
  {
    match: /\b(?:plan|my day|todo|to do|tasks|schedule)\b/i,
    text: `root = Stack([pet, plan, stats, btns])
pet = Pet("ooh, a busy day!", "excited")
plan = Card([todo], "Today", "info")
todo = Checklist(["Finish the slides", "Reply to emails", "Gym at 6", "Call home"], "Tap when done")
stats = Row([s1, s2])
s1 = Stat("Tasks", "4")
s2 = Stat("Free time", "2h", "after 7pm")
btns = Buttons([shorter, focus, nap])
shorter = Button("Make it shorter", @ToAssistant("Make the plan shorter"), "secondary")
focus = Button("Start focusing", @ToAssistant("Start a focus session"))
nap = Button("Nap on it", @PetDo("sleep"), "secondary")`,
  },
  {
    match: /\bsad\b|\btired\b|stress|\bbad day\b|\banxious\b|\bburn\s?out\b|\bburn(?:ed|t) out\b/i,
    text: `root = Stack([pet, card, pick])
pet = Pet("come here, hug!", "sad")
card = Card([t, breathe], "Small reset", "good")
t = Text("You don't have to fix everything today.")
breathe = Timer(3, "Breathe with me")
pick = Choice("What would help most?", ["A short walk plan", "A tiny to do list", "Just a joke"])`,
  },
];

const FALLBACK = `root = Stack([pet, card, pick])
pet = Pet("hmm, demo me only!", "curious")
card = Card([t], "I'm in demo mode", "warn")
t = Text("I only know a few tricks until you connect a model (the demo button up top).", "small")
pick = Choice("Try one", ["Plan my day", "Help me focus", "Remind me to drink water", "It's almost Christmas!"])`;

// clip: turn the copied text itself into a checklist, so demo mode is useful even offline
const quote = (t) => JSON.stringify(t.replace(/\s+/g, ' ').trim().slice(0, 56));
const hasText = (s) => /[\p{L}\p{N}]/u.test(s);
const cleanTask = (s) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[:,\-–—]+\s*/, '')
    .replace(/[.!?]+$/, '')
    .trim();
const LEAD = /^(?:(?:hey|hi|hello)[,!\s]+)?(?:(?:please|can you|could you|would you)\s+)?/i;
const CLOCK_TIME =
  /\b(?:at \d{1,2}(?::\d{2})?\s*(?:am|pm)?|tomorrow|tonight|next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

function clipAnswer(text) {
  const parts = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((p) => p.replace(/^[\s\-*•\d.)]+/, '').trim())
    .filter((p) => p.length > 3 && !/^(hi|hello|hey|dear|thanks|thank you|best|regards|cheers|sincerely)\b/i.test(p))
    .slice(0, 6);
  const words = text.split(/\s+/).filter(Boolean).length;
  const items = parts.length ? parts : [text.slice(0, 48)];
  return `root = Stack([pet, card, stats])
pet = Pet("nom nom! here you go", "happy")
card = Card([todo], "From your clipboard", "info")
todo = Checklist([${items.map(quote).join(', ')}], "Step by step")
stats = Row([Stat("Words", "${words}"), Stat("Steps", "${items.length}"), Stat("Read time", "${Math.max(1, Math.round(words / 230))} min")])`;
}

function parseDuration(str) {
  const hm = str.match(/\b(\d{1,2})\s*(?:hours?|hrs?|h)\s*(?:and\s+)?(\d{1,2})\s*(?:minutes?|mins?|m)\b/i);
  if (hm) return { minutes: Number(hm[1]) * 60 + Number(hm[2]), raw: hm[0] };
  const half = str.match(/\b(?:a\s+)?half(?:\s+an?)?\s+hour\b/i);
  if (half) return { minutes: 30, raw: half[0] };
  const quarter = str.match(/\b(?:a\s+)?quarter(?:\s+of\s+an?)?\s+hour\b/i);
  if (quarter) return { minutes: 15, raw: quarter[0] };
  const hr = str.match(/\b(?:(an?)\s+(?:hours?|hrs?)|(\d{1,3}(?:\.\d+)?)[ -]*(?:hours?|hrs?|h))\b/i);
  if (hr) return { minutes: +((hr[1] ? 1 : Number(hr[2])) * 60).toFixed(2), raw: hr[0] };
  const min = str.match(/\b(?:(a)\s+(?:minutes?|mins?)|(\d{1,4}(?:\.\d+)?)[ -]*(?:minutes?|mins?|m))\b/i);
  if (min) return { minutes: +(min[1] ? 1 : Number(min[2])).toFixed(2), raw: min[0] };
  const sec = str.match(/\b(\d{1,4})[ -]*(?:seconds?|secs?|s)\b/i);
  return sec ? { minutes: Number(sec[1]) / 60, raw: sec[0] } : null;
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Only pin a desktop sticky note for an explicit note request, never a casual question like "remember me?".
function demoSticky(text) {
  const trimmed = text.trim();
  const body = trimmed.replace(LEAD, '');
  let note = null;
  const direct =
    body.match(/^jot (?:this )?down[: ,]+(.+)/i) ||
    body.match(/^(?:make|pin|put|add|leave|create|write) (?:me )?(?:a )?(?:sticky )?note(?: (?:saying|that|to))?[: ,]+(.+)/i) ||
    body.match(/^(?:sticky note|note to self)[: ,]+(.+)/i) ||
    body.match(/^note:\s*(.+)/i) ||
    body.match(/^remember:\s*(.+)/i);
  if (direct) note = direct[1];
  else if (!/\?\s*$/.test(trimmed)) {
    const rem = body.match(/^remember (that|to)\s+(.+)/i);
    if (rem) {
      const words = rem[2].trim().split(/\s+/).filter(Boolean);
      if (rem[1].toLowerCase() === 'to' || words.length >= 2) note = rem[2];
    }
  }
  if (!note) return null;
  note = cleanTask(note);
  if (!hasText(note) || /^(?:me|this|it|that)$/i.test(note)) return null;
  return `root = Stack([pet, n])\npet = Pet("stuck it up!", "proud")\nn = Sticky(${quote(note)}, "blue")`;
}

function reminderAnswer(minutes, task) {
  return `root = Stack([pet, rm])
pet = Pet("i won't forget!", "proud")
rm = Reminder(${minutes}, ${quote(task)})`;
}

function pendingReminderTask(messages) {
  const prev = messages.at(-2)?.role === 'assistant' ? messages.at(-2).content : '';
  if (typeof prev !== 'string' || !prev.includes('Pet("when should i nudge?"')) return null;
  const m = prev.match(/label = Text\(("(?:[^"\\]|\\.)*")\)/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

// Only schedule a desktop notification for a direct request with a clear time.
// Keep the reminder text quoted so a copied phrase cannot add more components.
function demoReminder(text, messages = []) {
  const trimmed = text.trim();
  const body = trimmed.replace(LEAD, '');
  const direct = body.match(/^remind me\b(.*)$/i);
  if (!direct) {
    const pending = pendingReminderTask(messages);
    if (!pending) return null;
    const onlyWhen = trimmed
      .replace(/^(?:in\s+)?/i, '')
      .replace(/[.!?]+$/, '')
      .trim();
    const dur = parseDuration(onlyWhen);
    if (!dur || onlyWhen.replace(dur.raw, '').trim()) return null;
    if (dur.minutes < 0.1 || dur.minutes > 1440) return FALLBACK;
    return reminderAnswer(dur.minutes, pending);
  }
  const request = direct[1].trim();
  if (!request) return FALLBACK;
  const inMatch = request.match(/\bin\s+(.+)/i);
  const dur = inMatch ? parseDuration(inMatch[1]) : null;
  const whenRaw = dur && !CLOCK_TIME.test(request) && request.match(new RegExp(`\\bin\\s+${escRe(dur.raw)}`, 'i'))?.[0];
  if (dur && whenRaw) {
    const task = cleanTask(cleanTask(request.replace(whenRaw, '')).replace(/^to(?:\s+|$)/i, ''));
    if (parseDuration(task)) return FALLBACK;
    if (!hasText(task) || dur.minutes < 0.1 || dur.minutes > 1440) return FALLBACK;
    return reminderAnswer(dur.minutes, task);
  }
  if (CLOCK_TIME.test(request)) {
    return `root = Stack([pet, card])
pet = Pet("use minutes in demo!", "curious")
card = Card([t], "Countdown reminders only", "info")
t = Text("Demo mode only sets countdown reminders. Try: remind me to stretch in 20 min.", "small")`;
  }
  const taskMatch = request.match(/^to\s+(.+)$/i);
  const task = taskMatch ? cleanTask(taskMatch[1]) : '';
  if (!hasText(task)) return FALLBACK;
  const ask = (mins) => JSON.stringify(`remind me in ${mins} min to ${task.slice(0, 48)}`);
  return `root = Stack([pet, card])
pet = Pet("when should i nudge?", "curious")
card = Card([label, choices], "Reminder", "info")
label = Text(${quote(task)})
choices = Buttons([soon, later])
soon = Button("In 10 min", @ToAssistant(${ask(10)}))
later = Button("In 20 min", @ToAssistant(${ask(20)}), "secondary")`;
}

function timerLabel(text, rawDur) {
  const cleaned = cleanTask(
    text
      .replace(rawDur, ' ')
      .replace(LEAD, '')
      .replace(/^(?:(?:start|set|make|put|run|create|add|give me|i need|need|let['’]?s)\s+)+/i, '')
      .replace(/^(?:(?:time me|count down)\s*)/i, '')
      .replace(/\b(?:timer|countdown)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:(?:me|a|an|the|for|to|of|on|called|named|labeled)(?:\s+|$))+/i, '')
      .replace(/(?:(?:^|\s+)(?:please|for|to|of|on|a|an|the))+$/i, ''),
  );
  if (!hasText(cleaned) || cleaned.length > 32) return 'Countdown';
  return cleaned[0].toUpperCase() + cleaned.slice(1);
}

function focusTimerAnswer(minutes) {
  return `root = Stack([pet, card, btns])
pet = Pet("locking in with you!", "proud")
card = Card([timer, guard, tips], "Focus session", "info")
timer = Timer(${minutes}, "Deep work")
guard = Guard(["YouTube", "X", "Reddit"], ${minutes}, "hey! eyes back here!")
tips = Checklist(["Phone face down", "One tab open", "Water bottle filled"], "Before you start")
btns = Buttons([cheer])
cheer = Button("Cheer me on", @PetDo("play"))`;
}

function demoTimer(text) {
  const trimmed = text.trim();
  const body = trimmed.replace(LEAD, '');
  const asksTimer = /\b(?:timer|countdown)\b/i.test(body) || /^(?:time me|count down)\b/i.test(body);
  const asksFocus = /\b(?:focus(?:ing)?|study(?:ing)?|pomodoro|deep work)\b/i.test(body);
  const dur = parseDuration(body);
  if (dur && (asksTimer || asksFocus) && (body.includes('-' + dur.raw) || parseDuration(body.replace(dur.raw, ''))))
    return FALLBACK;

  if (asksTimer) {
    if (!dur) {
      if (
        !/^(?:(?:start|set|make|open|run|give me|i need|need)\s+)?(?:a\s+)?(?:countdown\s+)?timer(?:\s+for\s+[\w ]{1,24})?[.!?]?$/i.test(
          body,
        )
      )
        return null;
      const forWhat = body.match(/\bfor\s+([\w ]{1,24})[.!?]?$/i)?.[1]?.trim();
      const ask = (m) => JSON.stringify(`start a ${m} minute timer${forWhat ? ` for ${forWhat}` : ''}`);
      return `root = Stack([pet, card])
pet = Pet("how long?", "curious")
card = Card([choices], "Pick a timer", "info")
choices = Buttons([t5, t10, t25])
t5 = Button("5 min", @ToAssistant(${ask(5)}))
t10 = Button("10 min", @ToAssistant(${ask(10)}), "secondary")
t25 = Button("25 min", @ToAssistant(${ask(25)}), "secondary")`;
    }
    if (dur.minutes < 0.1 || dur.minutes > 180) return FALLBACK;
    if (asksFocus && dur.minutes >= 1) {
      if (dur.minutes > 120) return FALLBACK;
      if (dur.minutes === 25 || dur.minutes === 50) return null;
      return focusTimerAnswer(dur.minutes);
    }
    const label = timerLabel(trimmed, dur.raw);
    return `root = Stack([pet, card])
pet = Pet("ready when you are", "happy")
card = Card([t], "Timer", "info")
t = Timer(${dur.minutes}, ${quote(label)})`;
  }

  if (asksFocus && dur) {
    const raw = escRe(dur.raw);
    const explicitFocusDur =
      new RegExp(`\\bfor\\s+${raw}`, 'i').test(body) ||
      new RegExp(`${raw}\\s+(?:focus|study|pomodoro|deep work)`, 'i').test(body) ||
      new RegExp(`(?:focus|study|pomodoro)\\s+${raw}`, 'i').test(body);
    if (explicitFocusDur) {
      if (dur.minutes < 1 || dur.minutes > 120) return FALLBACK;
      if (dur.minutes === 25 || dur.minutes === 50) return null;
      return focusTimerAnswer(dur.minutes);
    }
  }
  return null;
}

function splitListItems(raw) {
  const lines = raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  let parts;
  if (lines.length >= 2) {
    parts = lines;
  } else if ((raw.match(/(?:^|\s)\d+[.)]\s+/g) || []).length >= 2) {
    parts = raw.split(/(?:^|\s)\d+[.)]\s+/).filter(Boolean);
  } else {
    const hadCommaAnd = /,\s*(?:and|&)\s+/i.test(raw);
    parts = raw.split(/\s*;\s*|\s*,\s*(?:and\s+|&\s+)?/i);
    if (parts.length === 1 && /\s+and\s+/i.test(parts[0])) {
      const both = parts[0].split(/\s+and\s+/i);
      if (both.every((p) => p.trim().length >= 2)) parts = both;
    } else if (parts.length >= 2 && !hadCommaAnd && /\s+and\s+/i.test(parts.at(-1))) {
      const tail = parts.pop().split(/\s+and\s+/i);
      parts.push(...tail);
    }
  }
  return parts
    .map((p) =>
      p
        .replace(/^[\s\-*•]+|^\s*\d+[.)]\s*/, '')
        .replace(/^and\s+/i, '')
        .replace(/[;,.]+$/, '')
        .trim(),
    )
    .filter((p) => hasText(p))
    .slice(0, 10);
}

function listTitle(prefix) {
  const p = prefix.toLowerCase();
  if (/shopping/.test(p)) return 'Shopping list';
  if (/grocer/.test(p)) return 'Grocery list';
  if (/pack/.test(p)) return 'Packing list';
  if (/task/.test(p)) return 'Your tasks';
  if (/to[ -]?do/.test(p)) return 'Your to do list';
  return 'Your checklist';
}

function demoChecklist(text) {
  const trimmed = text.trim();
  const body = trimmed.replace(LEAD, '');
  let raw = null,
    title = 'Your checklist',
    explicit = false;

  const headed = body.match(
    /^((?:(?:make|create|build|add|start|give me|put these on|turn this into|here are|rank|break)\s+(?:me\s+)?(?:a\s+|an\s+|my\s+|this\s+)?)?(?:(?:shopping|grocery|groceries|packing|pack|daily|today['’]?s|my)\s+)?(?:checklist|to[ -]?do(?:\s+list)?|tasks?(?:\s+list)?|list(?:\s+of\s+things(?:\s+to\s+do)?)?|down)(?:\s+(?:today|(?:for|of)\s+[\w ]{1,24}))?)\s*(?::|\n)\s*([\s\S]+)$/i,
  );
  if (headed) {
    title = listTitle(headed[1]);
    const forTopic = headed[1].match(/\bfor\s+([\w ]{1,24})$/i)?.[1]?.trim();
    if (forTopic && !/^(?:today|tomorrow|me|now|the day)$/i.test(forTopic)) title = forTopic[0].toUpperCase() + forTopic.slice(1);
    raw = headed[2];
    explicit = true;
  }

  if (!raw) {
    const plain = body.match(
      /^((?:(?:make|create|build|add|start|give me)\s+(?:me\s+)?(?:a\s+|an\s+|my\s+)?)?(?:(?:shopping|grocery|groceries|packing|pack|my)\s+)?(?:checklist|to[ -]?do(?:\s+list)?|tasks?(?:\s+list)?|list(?:\s+of\s+things(?:\s+to\s+do)?)?))\s+(?:for|of|with|to)\s+(.+)$/i,
    );
    if (plain) {
      title = listTitle(plain[1]);
      raw = plain[2];
    }
  }

  if (!raw) {
    const need = body.match(/^(?:today\s+)?(?:i\s+)?(?:need|have|got)\s+to\s+(.+[,;].+)$/i);
    if (need) {
      const candidate = splitListItems(need[1]);
      if (
        (candidate.length >= 3 || /,\s*and\s+/i.test(need[1])) &&
        !candidate.some((c) => /^(?:i['’]?m|i am|help me|please|can you)\b/i.test(c))
      ) {
        title = 'Your to do list';
        raw = need[1];
      }
    }
  }

  if (!raw && trimmed.includes('\n')) {
    const lines = trimmed
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2 && lines.every((l) => /^(?:[-*•]|\d+[.)])\s+\S/.test(l))) {
      raw = trimmed;
      explicit = true;
    }
  }

  if (!raw) return null;
  const items = splitListItems(raw);
  if (items.length < (explicit ? 1 : 2)) return null;
  return `root = Stack([pet, card, btns])
pet = Pet("got your list!", "happy")
card = Card([todo], ${quote(title)}, "info")
todo = Checklist([${items.map(quote).join(', ')}], "Tap when done")
btns = Buttons([focus, cheer])
focus = Button("Focus next", @ToAssistant("help me focus"), "secondary")
cheer = Button("Cheer me on", @PetDo("play"))`;
}

function pickAnswer(messages) {
  const content = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content;
  const last = typeof content === 'string' ? content : '';
  const clip = last.match(/^Turn this text I copied[^\n]*\n\n([\s\S]+)/);
  if (clip) return clipAnswer(clip[1]);
  const sticky = demoSticky(last);
  if (sticky) return sticky;
  const reminder = demoReminder(last, messages);
  if (reminder) return reminder;
  const checklist = demoChecklist(last);
  if (checklist) return checklist;
  const timer = demoTimer(last);
  if (timer) return timer;
  const hat = last
    .trim()
    .replace(LEAD, '')
    .match(/^(?:wear|put on|try) (?:a |the |your )?(wizard|party|santa|flower|bow|crown)(?: hat)?[!.?]*$/i);
  if (hat)
    return `root = Stack([pet, hat])
pet = Pet("how do i look?", "proud")
hat = Wear("${hat[1].toLowerCase()}")`;
  const water = last.match(/\b(\d{1,2}) (?:of|out of) (?:my )?([1-9]\d?) (?:glasses|cups) of water\b/i);
  if (water)
    return `root = Stack([pet, card])
pet = Pet("sip sip hooray!", "happy")
card = Card([p], "Water today", "info")
p = Progress("${water[1]} of ${water[2]}", ${Math.min(100, Math.round((100 * water[1]) / water[2]))})`;
  return (ANSWERS.find((a) => a.match.test(last)) || { text: FALLBACK }).text;
}

async function demoAnswer(messages, { signal, onText, delay = 18 }) {
  const text = pickAnswer(messages);
  await sleep(350, undefined, { signal }); // a little thinking time, like a real model
  for (let i = 4; i < text.length + 4; i += 4) {
    onText(text.slice(0, i));
    await sleep(delay, undefined, { signal });
  }
  return text;
}

module.exports = { demoAnswer, pickAnswer, ANSWERS, FALLBACK };
