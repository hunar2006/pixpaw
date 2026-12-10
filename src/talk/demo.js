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
  ["What is a cat's favorite color?", 'Purr-ple.'],
];
let jokeN = 0;

// follow ups from the tired answer's choices
const WALK = `root = Stack([pet, card])
pet = Pet("Fresh air time!", "happy")
card = Card([steps, t], "10 minute walk", "good")
steps = List(["Shoes on, phone on silent", "Walk to the end of the block and back", "Look at something far away", "Drink water when you're back"], true)
t = Timer(10, "Walk")`;
const TINY = `root = Stack([pet, card])
pet = Pet("Tiny steps count!", "happy")
card = Card([todo], "Just three things", "good")
todo = Checklist(["Drink a glass of water", "Reply to one message", "Stretch for a minute"])`;

const ANSWERS = [
  {
    match: /frog/i,
    text: `root = Stack([pet, hat, btns])
pet = Pet("Ribbit! Best hat ever", "playful")
hat = DrawHat(["...G...G...", "..GWG.GWG..", "..GKG.GKG..", ".GGGGGGGGG.", "GGGGGGGGGGG", "GGRRRRRRRGG", ".GGGGGGGGG."], "a tiny frog")
btns = Buttons([crown, off])
crown = Button("Now a crown", @ToAssistant("crown me, I aced my exam"), "secondary")
off = Button("Take it off", @ToAssistant("take off your hat"))`,
  },
  {
    match: /take off/i,
    text: `root = Stack([pet, hat])
pet = Pet("Hat off, hair messy", "happy")
hat = Wear("none")`,
  },
  { match: /short walk/i, text: WALK },
  { match: /tiny to-?do/i, text: TINY },
  {
    match: /christmas|holiday|santa|december|winter/i,
    get text() {
      return `root = Stack([pet, hat, card, btns])
pet = Pet("Ho ho ho!", "excited")
hat = Wear("santa")
card = Card([days, todo], "Holiday mode", "good")
days = Stat("Days to Christmas", "${daysToChristmas()}")
todo = Checklist(["Buy gifts", "Call family", "Finish finals first"], "Before the break")
btns = Buttons([crown, off])
crown = Button("Try the crown", @ToAssistant("I aced my exam, crown me"), "secondary")
off = Button("Dance!", @PetDo("play"))`;
    },
  },
  {
    match: /crown|aced|birthday|won|party/i,
    text: `root = Stack([pet, hat, card])
pet = Pet("A champion appears!", "proud")
hat = Wear("crown")
card = Card([t], "Royal decree", "good")
t = Text("You did great. Snack break is now mandatory.")`,
  },
  {
    match: /1 min to stretch/i,
    text: `root = Stack([pet, rm])
pet = Pet("Stretch time soon!", "playful")
rm = Reminder(1, "Stand up and stretch!")`,
  },
  {
    match: /remind|remember|note|water/i,
    text: `root = Stack([pet, rm, note, btns])
pet = Pet("I won't forget!", "proud")
rm = Reminder(20, "Drink some water!")
note = Sticky("Drink water every hour", "blue")
btns = Buttons([sooner])
sooner = Button("Remind me in 1 min", @ToAssistant("remind me in 1 min to stretch"), "secondary")`,
  },
  {
    match: /50 min/i,
    text: `root = Stack([pet, card])
pet = Pet("Big brain mode!", "excited")
card = Card([timer, note], "Long focus", "info")
timer = Timer(50, "Deep work")
note = Text("I'll nap next to you and wake you at the end.", "small")`,
  },
  {
    match: /shorter/i,
    text: `root = Stack([pet, plan])
pet = Pet("Less is more", "happy")
plan = Card([todo], "Just the big two", "good")
todo = Checklist(["Finish the MP", "Gym at 6"])`,
  },
  {
    match: /joke/i,
    get text() {
      const [q, a] = JOKES[jokeN++ % JOKES.length];
      return `root = Stack([pet, card, btns])
pet = Pet("Hehe, listen to this", "playful")
card = Card([q, a], "Joke time")
q = Text("${q}", "big")
a = Text("${a}")
btns = Buttons([again, dance])
again = Button("Another one", @ToAssistant("Tell me another joke"), "secondary")
dance = Button("Do a dance", @PetDo("play"))`;
    },
  },
  {
    match: /focus|study|pomodoro|work|exam|final/i,
    text: `root = Stack([pet, card, btns])
pet = Pet("Locking in with you!", "proud")
card = Card([timer, guard, tips], "Focus session", "info")
timer = Timer(25, "Deep work")
guard = Guard(["YouTube", "X", "Reddit"], 25, "HEY! No YouTube!")
tips = Checklist(["Phone face down", "One tab open", "Water bottle filled"], "Before you start")
btns = Buttons([longer, cheer])
longer = Button("Make it 50 min", @ToAssistant("Make the focus timer 50 minutes"), "secondary")
cheer = Button("Cheer me on", @PetDo("play"))`,
  },
  {
    match: /plan|day|todo|to do|tasks|schedule/i,
    text: `root = Stack([pet, plan, stats, btns])
pet = Pet("Ooh, a busy day!", "excited")
plan = Card([todo], "Today", "info")
todo = Checklist(["Finish the MP", "Reply to emails", "Gym at 6", "Call home"], "Tap when done")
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
pet = Pet("Come here, hug!", "sad")
card = Card([t, breathe], "Small reset", "good")
t = Text("You don't have to fix everything today.")
breathe = Timer(3, "Breathe with me")
pick = Choice("What would help most?", ["A short walk plan", "A tiny to-do list", "Just a joke"])`,
  },
];

const FALLBACK = `root = Stack([pet, card, pick])
pet = Pet("Hi! Ask me stuff!", "curious")
card = Card([t], "I answer with buttons, not walls of text")
t = Text("Try planning your day, starting a focus timer, or telling me how you feel.", "small")
pick = Choice("Try one", ["Plan my day", "Help me focus", "Remind me to drink water", "It's almost Christmas!"])`;

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });

function pickAnswer(messages) {
  const last = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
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
