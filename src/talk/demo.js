// Demo provider: canned OpenUI Lang answers (specific follow ups first, so they win over the broad ones) streamed a few characters at a time, so the panel works
// (and can be filmed) with no API key and no network. Picked by keywords in the last user message.
// whole days until the next Dec 25, for the holiday demo
function daysToChristmas(now = new Date()) {
  let xmas = new Date(now.getFullYear(), 11, 25);
  if (now > xmas) xmas = new Date(now.getFullYear() + 1, 11, 25);
  return Math.ceil((xmas - now) / 86400000);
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
    match: /wind down|can't sleep|cant sleep|bedtime|night/i,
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
    match: /take off/i,
    text: `root = Stack([pet, hat])
pet = Pet("hat off, hair messy", "happy")
hat = Wear("none")`,
  },
  { match: /short walk/i, text: WALK },
  { match: /tiny to[ -]?do/i, text: TINY },
  {
    match: /christmas|holiday|santa|december|winter/i,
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
    match: /crown|aced|birthday|won|party/i,
    text: `root = Stack([pet, hat, card])
pet = Pet("a champion appears!", "proud")
hat = Wear("crown")
card = Card([t], "Royal decree", "good")
t = Text("You did great. Snack break is now mandatory.")`,
  },
  {
    match: /50 min/i,
    text: `root = Stack([pet, card])
pet = Pet("big brain mode!", "excited")
card = Card([timer, note], "Long focus", "info")
timer = Timer(50, "Deep work")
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
    match: /what can you do|who are you|what are you|^\s*(hi|hello|hey|yo|sup)\b/i,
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
    match: /^(typing|drawing|carrying it all day)$/i,
    text: `root = Stack([pet, card])
pet = Pet("easy pick!", "proud")
card = Card([t, row], "Go with the laptop", "good")
t = Text("For notes and essays a real keyboard wins. Add a cheap tablet later if you draw.")
row = Row([Stat("Typing", "Great"), Stat("Battery", "8 h")])`,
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
    match: /cut spending|weekly spending/i,
    text: `root = Stack([pet, card])
pet = Pet("easy wins first", "proud")
card = Card([row, tips], "Save about $90", "good")
row = Row([Stat("Weekly limit", "$85"), Stat("Fun budget", "$35", "per week")])
tips = Checklist(["Cook twice more each week", "Pause one subscription", "Set a $10 a day fun cap"])`,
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
    match: /focus|study|pomodoro|work|exam|final/i,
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
    match: /plan|day|todo|to do|tasks|schedule/i,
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
    match: /sad|tired|stress|bad day|anxious|burn/i,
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

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });

// clip: turn the copied text itself into a checklist, so demo mode is useful even offline
const quote = (t) => JSON.stringify(t.replace(/\s+/g, ' ').trim().slice(0, 48));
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

// Only schedule a desktop notification for a direct request with a clear time.
// Keep the reminder text quoted so a copied phrase cannot add more components.
function demoReminder(request) {
  const when = request.match(/\bin (an?|\d{1,4})\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i);
  if (!when) {
    const task = request.match(/^to (.+)$/i)?.[1];
    if (!task) return null;
    const ask = (mins) => JSON.stringify(`remind me in ${mins} min to ${task.slice(0, 48)}`);
    return `root = Stack([pet, card])
pet = Pet("when should i nudge?", "curious")
card = Card([label, choices], "Reminder", "info")
label = Text(${quote(task)})
choices = Buttons([soon, later])
soon = Button("In 10 min", @ToAssistant(${ask(10)}))
later = Button("In 20 min", @ToAssistant(${ask(20)}), "secondary")`;
  }
  const task = request
    .replace(when[0], '')
    .trim()
    .replace(/^to\s+/i, '');
  const minutes = (/^a/i.test(when[1]) ? 1 : Number(when[1])) * (/^h/i.test(when[2]) ? 60 : 1);
  if (!task || minutes < 1 || minutes > 1440) return null;
  return `root = Stack([pet, rm])
pet = Pet("i won't forget!", "proud")
rm = Reminder(${minutes}, ${quote(task)})`;
}

function pickAnswer(messages) {
  const last = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const clip = last.match(/^Turn this text I copied[^\n]*\n\n([\s\S]+)/);
  if (clip) return clipAnswer(clip[1]);
  const note = last.match(
    /^(?:jot (?:this )?down|(?:make |pin )?(?:a )?(?:sticky )?note(?: that)?|remember(?: that)?)[: ,]+(.+)/i,
  );
  if (note) return 'root = Stack([pet, n])\npet = Pet("stuck it up!", "proud")\nn = Sticky(' + quote(note[1]) + ', "blue")';
  const reminder = last.trim().match(/^(?:please |can you )?remind me (.+)$/i);
  if (reminder) return demoReminder(reminder[1]) || FALLBACK;
  const timer = last
    .trim()
    .match(/^(?:(?:start|set|make) )?(?:a )?(?:timer (?:for )?)?(\d{1,3})\s*min(?:ute)?s?(?: timer)?[.!?]?$/i);
  if (timer && /\btimer\b/i.test(last) && Number(timer[1]) > 0 && Number(timer[1]) <= 180)
    return `root = Stack([pet, card])
pet = Pet("ready when you are", "happy")
card = Card([t], "Timer", "info")
t = Timer(${Number(timer[1])}, "Countdown")`;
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
  await sleep(350, signal); // a little thinking time, like a real model
  for (let i = 4; i < text.length + 4; i += 4) {
    onText(text.slice(0, i));
    await sleep(delay, signal);
  }
  return text;
}

module.exports = { demoAnswer, pickAnswer, ANSWERS, FALLBACK };
