// Pet behavior: a small state machine that moves the window around the work area.
const BUBBLE_H = 36;
const NAP_AFTER = 300; // seconds without mouse/keyboard input
const SAY = {
  wave: ['hi!', 'hello!', 'o/'],
  smile: ['hehe', '<3', ':3'],
};

const c = document.getElementById('c');
const ctx = c.getContext('2d', { willReadFrequently: true });
const bubble = document.getElementById('bubble');

let pet,
  sheet,
  settings,
  area,
  W = 200,
  H = 230;
let x = 0,
  y = 0,
  vy = 0,
  dir = 1;
let state = 'idle',
  timer = 2,
  anim = 'idle',
  animT = 0,
  fixedFrame = null;
let drag = null,
  ignoring = true,
  bubbleT = 0,
  idleSecs = 0,
  idleCheck = 0,
  zT = 0,
  zN = 0;
let lastPos = '';
let held = false; // the talk panel is open: stay put next to it
let hat = null;
let gotoX = null, // walking somewhere on purpose (to knock a card off the screen)
  gotoFace = 0,
  gotoTrip = null,
  gotoUntil = 0;

// tiny pixel hats, one character per pixel; each gets a dark outline when drawn
const HAT_COLORS = {
  W: '#ffffff',
  P: '#ff7eb6',
  Y: '#ffd23f',
  R: '#e03131',
  B: '#3b5bdb',
  L: '#74c0fc',
  G: '#40c057',
  K: '#1e161e',
  O: '#f08c28',
  N: '#8b5a2b',
};
let customHat = null; // rows drawn by the model (DrawHat)
const HATS = {
  party: ['...W...', '...P...', '..PYP..', '..PPP..', '.PYPYP.', '.PPPPP.', 'PYPYPYP'],
  crown: ['Y...Y...Y', 'YY.YYY.YY', 'YYYYYYYYY', 'YRYYLYYRY', 'YYYYYYYYY'],
  santa: ['.......WW', '......RWW', '.....RR..', '...RRRR..', '..RRRRRR.', '.RRRRRRRR', 'WWWWWWWWW', 'WWWWWWWWW'],
  wizard: ['....B....', '...BB....', '...BBB...', '..BBYBB..', '..BBBBB..', '.BBBBYBB.', '.BBBBBBB.', 'LLLLLLLLL'],
  bow: ['PP...PP', 'PPPRPPP', 'PPPRPPP', 'PP...PP'],
  flower: ['.P.P.', 'PPYPP', '.PPP.', '..G..', '.GG..'],
};

// where the hat goes in each animation frame: { x0, y0, s }, worked out once (reading pixels back is slow)
let hatCache = new Map();
function drawHat(cell, frameKey, anim, f, flip) {
  const grid = hat === 'custom' ? customHat : HATS[hat];
  if (!grid) return;
  let at = hatCache.get(frameKey);
  if (at === undefined) {
    at = anchoredHat(cell, grid, anim, f, flip) || placeHat(cell, grid, flip);
    if (hatCache.size > 400) hatCache.clear();
    hatCache.set(frameKey, at);
  }
  if (!at) return;
  const { x0, y0, s } = at;
  const each = (fn) => grid.forEach((row, gy) => [...row].forEach((ch, gx) => ch !== '.' && fn(x0 + gx * s, y0 + gy * s, ch)));
  ctx.fillStyle = '#1e161e';
  each((x, y) => ctx.fillRect(x - s, y - s, s * 3, s * 3)); // outline
  each((x, y, ch) => {
    ctx.fillStyle = HAT_COLORS[ch];
    ctx.fillRect(x, y, s, s);
  });
}

// packs made with scripts/hat-anchors.py say where the head is in every frame ("hat" in the manifest):
// the brim's center point, facing right, and the hat's pixel size
function anchoredHat(cell, grid, anim, f, flip) {
  const a = pet.hat?.frames?.[anim]?.[f];
  if (!Array.isArray(a) || a.length !== 2 || !a.every((n) => Number.isInteger(n) && n >= 0 && n < cell)) return null;
  const s = pet.hat.s ?? 1;
  if (!Number.isInteger(s) || s < 1 || s > Math.ceil(cell / 32)) return null;
  const w = Math.max(...grid.map((r) => r.length)) * s,
    h = grid.length * s;
  const side = hat === 'bow' || hat === 'flower'; // these sit to one side of the head, not on top
  const cx = (flip ? cell - 1 - a[0] : a[0]) + (side ? (flip ? -4 : 4) * s : 0);
  return { x0: Math.round(cx - w / 2), y0: a[1] - h + s + (side ? 2 * s : 0), s };
}

// any other pack (photo pets): find the head from the pixels of this frame. One hat size for the whole pack,
// measured on the standing idle frame, so the hat doesn't grow and shrink as the body changes shape
let hatScale = 0;
function placeHat(cell, grid, flip) {
  const img = ctx.getImageData(0, 0, cell, cell).data;
  let xa = cell,
    xb = -1,
    ya = cell,
    yb = -1;
  for (let y = 0; y < cell; y++)
    for (let x = 0; x < cell; x++)
      if (img[(y * cell + x) * 4 + 3] > 0) {
        xa = Math.min(xa, x);
        xb = Math.max(xb, x);
        ya = Math.min(ya, y);
        yb = Math.max(yb, y);
      }
  if (xb < 0) return null;
  // lying down or curled up (much wider than tall): the top of the body is its back, and the head is at the end
  // it faces, so only look at that half (a tail sticking up at the other end doesn't count either)
  if (xb - xa > (yb - ya) * 1.4) {
    const facesRight = (pet.facing === 'left') === flip;
    const half = Math.round((xb - xa + 1) / 2);
    if (facesRight) xa = xb + 1 - half;
    else xb = xa + half - 1;
  }
  const head = findHead(img, cell, xa, xb + 1);
  if (!head) return null;
  const s = hatScale || Math.max(1, Math.floor(head.width / 13)); // scale with the head, not the cell
  const w = Math.max(...grid.map((r) => r.length)) * s,
    h = grid.length * s;
  const side = hat === 'bow' || hat === 'flower';
  const x0 = Math.round(head.cx - w / 2) + (side ? (flip ? -4 : 4) * s : 0);
  const y0 = Math.max(0, head.crown - h + s) + s * (side ? 3 : 1);
  return { x0, y0, s };
}

// the head in one frame's pixels (RGBA, cell x cell), looking only at columns xa..xb-1:
// { crown: the row the hat sits on, cx: its center, width: the head's width }, or null
function findHead(img, cell, xa = 0, xb = cell) {
  const on = (x, y) => img[(y * cell + x) * 4 + 3] > 0;
  // the top of the head: the first opaque row with body below it and no gap (so a floating heart or sparkle
  // above the head doesn't count)
  const rowHas = Array.from({ length: cell }, (_, y) => {
    for (let x = xa; x < xb; x++) if (on(x, y)) return true;
    return false;
  });
  const run = Math.min(10, Math.floor(cell / 6));
  let top = -1;
  for (let y = 0; y + run < cell && top < 0; y++) if (rowHas.slice(y, y + run).every(Boolean)) top = y;
  if (top < 0) return null;
  // the widest unbroken run of pixels in a row is the head; an upright tail beside it is a separate, thinner run
  const widest = (y) => {
    let best = [0, 0],
      start = -1;
    for (let x = xa; x <= xb; x++) {
      const o = x < xb && on(x, y);
      if (o && start < 0) start = x;
      if (!o && start >= 0) {
        if (x - start > best[1]) best = [start, x - start];
        start = -1;
      }
    }
    return best;
  };
  // ears poke up above the skull: sit the hat on the first row that's most of the head's width
  const widths = [];
  // look only at the head (the first dozen rows): further down a walking cat's back is wider than its skull
  for (let y = top; y < Math.min(cell, top + 12); y++) widths.push(widest(y)[1]);
  const width = Math.max(...widths);
  const crown =
    top +
    Math.max(
      0,
      widths.findIndex((n) => n >= width * 0.5),
    );
  let sum = 0,
    n = 0;
  for (let y = crown; y < Math.min(cell, crown + 6); y++) {
    const [x, len] = widest(y);
    if (len) {
      sum += x + (len - 1) / 2;
      n++;
    }
  }
  return n ? { crown, cx: sum / n, width } : null;
}

// the hat size for a pack without anchors, from its idle frame's pixels
function measureHatScale(img, cell) {
  const head = findHead(img, cell);
  // like scripts/hat-anchors.py: 1 sheet pixel per hat pixel on a 64 pixel pet, more only on bigger frames with
  // a big head (the measured width takes in ears and cheeks, so it runs wide)
  hatScale = head ? Math.max(1, Math.min(Math.floor(head.width / 13), Math.round(cell / 64))) : 0;
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
// dropped answer cards are platforms: the cat stands, walks and naps on them. [{ x, y, w }] in screen px
let platforms = [];
const FEET = 3; // the sprite's paws sit this far above the bottom of the window
const local = (p) =>
  p.y >= area.y && p.y < area.y + area.height && p.x + p.w / 2 >= area.x && p.x + p.w / 2 < area.x + area.width;
const underfoot = (p) => local(p) && x + W / 2 > p.x + 12 && x + W / 2 < p.x + p.w - 12;
const floorY = () => {
  let f = area.y + area.height - H;
  for (const p of platforms) if (underfoot(p) && p.y - H + FEET >= y - 6) f = Math.min(f, p.y - H + FEET);
  return f;
};
const onPlatform = () => floorY() < area.y + area.height - H;
// the highest card under the cat's middle, wherever the cat is (for hopping up), or null
const platformTop = () => {
  const tops = platforms
    .filter(underfoot)
    .map((p) => p.y - H + FEET)
    .filter((top) => y - top <= 540 && top + H > area.y + H * 0.75);
  return tops.length ? Math.min(...tops) : null;
};
const clampX = () => {
  x = Math.min(Math.max(x, area.x), area.x + area.width - W);
};

// ---------- setup ----------

async function start() {
  const init = await api.init();
  settings = init.settings;
  area = init.workArea;
  await setPet(init.pet);
  // the hat it had on last time
  if (init.hat === 'custom' && Array.isArray(init.hatGrid)) {
    customHat = init.hatGrid;
    hat = 'custom';
  } else if (HATS[init.hat]) hat = init.hat;
  x = area.x + Math.random() * (area.width - W);
  y = floorY();

  api.on('settings', (s) => {
    const resized = s.size !== settings.size;
    settings = s;
    if (resized) layout();
    if (!s.roam && state === 'walk') setState('idle', 2);
  });
  api.on('pet', (p) => setPet(p));
  api.on('platforms', (list) => {
    platforms = Array.isArray(list) ? list : [];
    wake();
  });
  api.on('say', (t) => (typeof t === 'string' ? say(t, 2.5) : say(t.text, t.secs)));
  // Pixpaw Talk asks the pet to react: { say, secs, anim, sound, hold }
  api.on('act', (a) => {
    wake();
    if ('hold' in a) {
      held = !!a.hold;
      if (held && state === 'walk') setState('sit', 3);
    }
    if ('wear' in a) hat = HATS[a.wear] ? a.wear : null; // hats go on even mid drag
    if (Array.isArray(a.wearGrid) && a.wearGrid.some((r) => /[^.]/.test(r))) {
      customHat = a.wearGrid;
      hat = 'custom';
    }
    if (a.nap && state !== 'drag') nap(a.nap, a.bed);
    if ('goto' in a && state !== 'drag') {
      napAfter = null;
      walkTo(a.goto, a.face || 0, a.walkSecs, a.trip);
    }
    // busted: yell, then a big jump straight up (the guard caught you on YouTube)
    if (a.leap && state !== 'drag') {
      if (a.say) say(a.say, a.secs || 3);
      if (a.sound) sound(a.sound);
      if (state !== 'fall') {
        vy = -1250;
        setState('fall');
      }
      return;
    }
    if ('countdown' in a) setClock(a.countdown);
    if (['drag', 'fall', 'land'].includes(state)) return;
    if (a.say) say(a.say, a.secs || 3);
    else if ('say' in a) bubbleT = 0.001; // empty say: clear the bubble
    if (a.anim && pet.animations[a.anim]) {
      if (state === 'sleep') setState('idle', 1);
      play(a.anim);
      setState('react', Math.min(a.secs || 2.5, 6));
    }
    if (a.sound) sound(a.sound);
  });
  api.on('work-area', (a) => {
    area = a;
    clampX();
    wake();
  });

  setupBattery();
  startAnimation();
}

// A sitting or sleeping pet animates at only a few frames per second. Wait between
// poses, but wake immediately for input, new cards, and streamed hat pixels.
let wake = () => {};
function startAnimation() {
  let last = performance.now(),
    waiting = null;
  const resting = () => state === 'idle' || state === 'sit' || state === 'sleep';
  const loop = (now) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    tick(Math.min(resting() ? 0.25 : 0.05, dt));
    if (!resting()) return requestAnimationFrame(loop);
    const fps = (pet.animations[anim] || pet.animations.idle).fps;
    const untilFrame = ((1 - ((animT * fps) % 1)) * 1000) / fps;
    waiting = setTimeout(wake, Math.min(180, Math.max(0, untilFrame - 10)));
  };
  wake = () => {
    if (waiting === null) return;
    clearTimeout(waiting);
    waiting = null;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// the time left on the soonest running timer, shown by the pet's feet (main sends null when none)
let clockEnds = 0,
  clockIv = null;
function setClock(c) {
  const el = document.getElementById('clock');
  clearInterval(clockIv);
  clockEnds = c && Number.isFinite(c.endsAt) ? c.endsAt : 0;
  el.hidden = !clockEnds;
  if (!clockEnds) return;
  el.title = c.label ? `${c.label}: time left` : 'time left';
  const draw = () => {
    const left = Math.max(0, Math.ceil((clockEnds - Date.now()) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!left) {
      clearInterval(clockIv);
      el.hidden = true;
    }
  };
  draw();
  clockIv = setInterval(draw, 1000);
}

function setPet(p) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      pet = p.manifest;
      sheet = img;
      measureHead();
      layout();
      resolve();
    };
    img.src = p.sheet;
  });
}

function layout() {
  wake();
  // sizes are tuned for 64px pets; bigger frames (high quality, 96px) get the nearest whole number scale
  const cell = pet.cell,
    size = cell * Math.max(1, Math.round((64 * settings.size) / cell));
  c.width = cell;
  c.height = cell; // resizing clears the canvas
  lastDrawn = '';
  c.style.width = c.style.height = size + 'px';
  W = Math.max(size, 140);
  H = size + BUBBLE_H;
  c.style.left = (W - size) / 2 + 'px';
  bubbleAt = -1;
  api.resize(W, H);
  if (area) {
    clampX();
    if (['idle', 'walk', 'sit', 'sleep', 'play', 'react'].includes(state)) y = floorY();
  }
}

// ---------- behavior ----------

function play(name) {
  if (anim !== name) {
    anim = name;
    animT = 0;
  }
}
function setState(s, t = 0) {
  state = s;
  timer = t;
  wake();
  fixedFrame = null;
}

function pickNext() {
  if (held) return setState('sit', rand(3, 6));
  const r = Math.random();
  if (settings.roam && r < 0.55) {
    dir = Math.random() < 0.5 ? -1 : 1;
    setState('walk', rand(3, 9));
  } else if (r < 0.75) setState('sit', rand(4, 10));
  else if (r < 0.85) setState('play', rand(1.5, 3));
  else setState('idle', rand(3, 6));
}

function react() {
  if (state === 'sleep') {
    say('!?');
    sound('pick');
    setState('idle', 2);
    return;
  }
  const r = pick(['wave', 'smile']);
  const a = pet.animations[r];
  play(r);
  setState('react', a ? (a.frames / a.fps) * 2 : 1.5);
  say(pick(SAY[r]));
  sound(r);
}

// walked up to a card that's higher than the ground under it: jump onto it
function hopUp() {
  const top = platformTop();
  if (top == null || top >= y - 6 || y - top > 540) return false;
  vy = -Math.sqrt(2 * 1800 * (y - top + 20));
  if (state === 'goto') keepGoing = true;
  setState('fall');
  sound('pick');
  return true;
}
let keepGoing = false, // a hop in the middle of a goto: carry on afterwards
  napAfter = null, // seconds to sleep after walking to bed (zero for an idle nap)
  napUntil = 0; // a nap asked for on purpose lasts a while even if you're typing

function walkTo(goal, face, secs, trip = null) {
  gotoX = goal;
  gotoFace = face;
  gotoTrip = trip;
  gotoUntil = performance.now() + secs * 1000;
  if (state === 'fall' || state === 'land') keepGoing = true;
  else setState('goto', secs);
}

// go to sleep, on a card if there is one
function sleepFor(secs) {
  napAfter = null;
  napUntil = performance.now() + secs * 1000;
  zT = 2.5;
  setState('sleep');
}
function nap(secs, chosen) {
  const beds = platforms.filter(local);
  const bed = chosen || (!onPlatform() && beds.length ? pick(beds) : null);
  if (bed) {
    const goal = Math.max(area.x, Math.min(bed.x + bed.w / 2 - W / 2, area.x + area.width - W));
    napAfter = secs;
    walkTo(goal, 0, Math.max(12, Math.ceil(Math.abs(goal - x) / 150) + 6));
  } else sleepFor(secs);
}

function tick(dt) {
  if (!pet) return;

  idleCheck += dt;
  if (idleCheck > 1) {
    idleCheck = 0;
    api.idle().then((v) => {
      idleSecs = v;
    });
  }
  if (['idle', 'walk', 'sit', 'play'].includes(state) && idleSecs > NAP_AFTER) {
    // a card on the taskbar is the comfiest bed: walk over, hop up, then nap
    if (!held) nap(0);
    else setState('sleep');
  }
  // the ground moved away (a card got knocked or picked up), or the cat walked off an edge: fall
  if (['idle', 'walk', 'sit', 'play', 'sleep', 'react', 'goto'].includes(state) && y < floorY() - 3) {
    if (state === 'sleep') say('!?', 1.5);
    if (state === 'goto') keepGoing = true; // walked off a card on the way somewhere: keep going after landing
    vy = 0;
    setState('fall');
  } else if (state === 'sleep' && idleSecs < 2 && performance.now() > napUntil) {
    // back after a long break (lunch, a meeting): a proper hello instead of a yawn
    const long = performance.now() - sleptAt > 20 * 60000;
    setState(long ? 'react' : 'idle', 2);
    if (long && pet.animations.wave) {
      play('wave');
      say('welcome back!', 2.5);
      sound('wave');
    } else say('*yawn*');
  }
  if (state === 'sleep' && !sleptAt) sleptAt = performance.now();
  else if (state !== 'sleep') sleptAt = 0;

  timer -= dt;
  switch (state) {
    case 'idle':
      play('idle');
      y = floorY();
      if (timer <= 0) pickNext();
      break;
    case 'sit':
      play('sit');
      y = floorY();
      if (timer <= 0) pickNext();
      break;
    case 'play':
      play('play');
      y = floorY();
      if (timer <= 0) setState('idle', rand(2, 4));
      break;
    case 'walk':
      play('walk');
      x += 60 * dir * dt;
      if (x <= area.x) dir = 1;
      if (x >= area.x + area.width - W) dir = -1;
      clampX();
      if (hopUp() || y < floorY() - 3) break; // leave y alone: next tick starts the fall
      y = floorY();
      if (timer <= 0) setState('idle', rand(2, 5));
      break;
    case 'goto': {
      // trot over a bit faster than a stroll; when there, tell main (it does the knocking)
      play('walk');
      const dx = gotoX - x;
      if (timer <= 0 && Math.abs(dx) >= 2) {
        gotoX = null;
        if (napAfter !== null) sleepFor(napAfter);
        else setState('idle', 1);
        break;
      }
      dir = dx < 0 ? -1 : 1;
      x += Math.sign(dx) * Math.min(Math.abs(dx), 150 * dt);
      clampX();
      if (hopUp() || y < floorY() - 3) break;
      y = floorY();
      if (Math.abs(gotoX - x) < 2) {
        gotoX = null;
        if (napAfter !== null) {
          sleepFor(napAfter);
          break;
        }
        if (gotoFace) dir = gotoFace;
        play(pet.animations.swat ? 'swat' : 'play'); // pets drawn with a swat use it
        setState('react', 0.8);
        // the paw connects partway through the swing
        const trip = gotoTrip;
        setTimeout(
          () => {
            if (state === 'react' && gotoTrip === trip) api.arrived(trip);
          },
          pet.animations.swat ? 250 : 0,
        );
      }
      break;
    }
    case 'sleep':
      play('sleep');
      y = floorY();
      zT += dt;
      if (zT > 3) {
        zT = 0;
        zN = (zN % 3) + 1;
        say('z'.repeat(zN), 2.6);
      }
      break;
    case 'react':
      y = floorY();
      if (timer <= 0) setState('idle', rand(1, 3));
      break;
    case 'drag':
      play('dragged');
      break;
    case 'fall': {
      play('fall');
      fixedFrame = 0;
      const floor = floorY(); // compare the old and new feet against the same surface
      y += (vy + 900 * dt) * dt;
      vy += 1800 * dt;
      if (vy >= 0 && y >= floor) {
        y = floor;
        vy = 0;
        setState('land', 0.25);
        fixedFrame = 1;
        sound('land');
      }
      break;
    }
    case 'land':
      play('fall');
      fixedFrame = 1;
      if (timer <= 0) {
        if (keepGoing && gotoX != null) setState('goto', (gotoUntil - performance.now()) / 1000);
        else setState('idle', rand(1, 3));
        keepGoing = false;
      }
      break;
  }

  if (bubbleT > 0 && (bubbleT -= dt) <= 0) bubble.style.display = 'none';
  draw(dt);

  const pos = `${Math.round(x)},${Math.round(y)}`;
  if (pos !== lastPos) {
    lastPos = pos;
    api.move(x, y);
  }
}

// the speech bubble sits just above the pet's head (or its hat), not at the top of the window
let headTop = 0, // first opaque row of the idle frame, in sheet pixels
  bubbleAt = -1;
function measureHead() {
  const a = pet.animations.idle || Object.values(pet.animations)[0];
  const cv = document.createElement('canvas');
  cv.width = cv.height = pet.cell;
  const cx = cv.getContext('2d');
  cx.drawImage(sheet, 0, a.row * pet.cell, pet.cell, pet.cell, 0, 0, pet.cell, pet.cell);
  const d = cx.getImageData(0, 0, pet.cell, pet.cell).data;
  headTop = 0;
  outer: for (; headTop < pet.cell; headTop++)
    for (let x = 0; x < pet.cell; x++) if (d[(headTop * pet.cell + x) * 4 + 3] > 0) break outer;
  measureHatScale(d, pet.cell);
  // a new pet: everything cached about the last one's frames goes
  bubbleAt = headSent = -1;
  topCache = new Map();
  hatCache = new Map();
  lastDrawn = '';
}
let headSent = -1,
  topCache = new Map(); // `${anim}:${frame}:${hat}` -> first opaque row, so pixels are read once per frame
function placeBubble(frameKey) {
  const cell = pet.cell,
    k = parseFloat(c.style.width) / cell,
    canvasTop = H - parseFloat(c.style.height);
  // the Talk panel lines its tail up with the standing pet's head, which doesn't bob
  const stand = Math.round(canvasTop + headTop * k);
  if (stand !== headSent) {
    headSent = stand;
    api.head(stand);
  }
  // the bubble rides on whatever is on top right now: ears, a hat, a crouch (only worked out while it shows)
  if (bubble.style.display !== 'block') return;
  let top = topCache.get(frameKey);
  if (top === undefined) {
    const d = ctx.getImageData(0, 0, cell, cell).data;
    top = 0;
    outer: for (; top < cell; top++) for (let x = 0; x < cell; x++) if (d[(top * cell + x) * 4 + 3] > 0) break outer;
    if (top >= cell) top = headTop;
    if (topCache.size > 400) topCache.clear();
    topCache.set(frameKey, top);
  }
  const at = Math.round(canvasTop + top * k);
  if (at === bubbleAt) return;
  bubbleAt = at;
  bubble.style.top = 'auto';
  bubble.style.bottom = `${Math.max(0, Math.min(H - 30, H - at + 6))}px`;
}

let lastDrawn = '',
  sleptAt = 0;
function draw(dt) {
  const a = pet.animations[anim] || pet.animations.idle;
  animT += dt;
  const f = fixedFrame ?? Math.floor(animT * a.fps) % a.frames;
  const cell = pet.cell;
  // sheets face right; flip when walking left (manifest can say facing: "left")
  const flip = (pet.facing === 'left' ? -dir : dir) < 0;
  const key = `${pet.cell}:${anim}:${f}:${flip}:${hat === 'custom' ? customHat.join('/') : hat}`;
  // same picture as last frame: leave the canvas alone (the pet runs all day; redrawing 60 times a second costs battery)
  if (key === lastDrawn) return placeBubble(key);
  lastDrawn = key;
  ctx.clearRect(0, 0, cell, cell);
  ctx.save();
  if (flip) {
    ctx.translate(cell, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(sheet, f * cell, a.row * cell, cell, cell, 0, 0, cell, cell);
  ctx.restore();
  if (hat) drawHat(cell, key, anim, f, flip);
  placeBubble(key);
}

function say(text, secs = 1.6) {
  wake();
  bubble.textContent = text;
  bubble.style.display = 'block';
  bubbleAt = -1; // place it on the next frame
  bubbleT = secs;
}

// ---------- mouse: clicks pass through everything except the pet's pixels ----------

function onPet(cx, cy) {
  const r = c.getBoundingClientRect();
  if (cx < r.left || cy < r.top || cx >= r.right || cy >= r.bottom) return false;
  const px = Math.floor(((cx - r.left) / r.width) * c.width);
  const py = Math.floor(((cy - r.top) / r.height) * c.height);
  return ctx.getImageData(px, py, 1, 1).data[3] > 0;
}

function setIgnore(v) {
  if (v !== ignoring) {
    ignoring = v;
    api.ignore(v);
  }
}

window.addEventListener('mousemove', (e) => {
  if (!drag) setIgnore(!onPet(e.clientX, e.clientY));
});
document.addEventListener('mouseleave', () => {
  if (!drag) setIgnore(true);
});

// where the pointer is on the desktop. On Windows a mouse drag asks main, which knows the real point across
// monitors with different scaling (the page's screenX/Y can be off there and the pet would jump)
const nativeCursor = api.platform === 'win32';
async function pointerAt(e) {
  if (nativeCursor && e.pointerType === 'mouse') {
    try {
      return await api.cursor();
    } catch {
      /* fall back to the page's numbers */
    }
  }
  return { x: e.screenX, y: e.screenY };
}

let tap;
c.addEventListener('pointerdown', async (e) => {
  if (e.button !== 0 || drag) return;
  clearTimeout(tap);
  c.setPointerCapture(e.pointerId);
  const d = { pointerId: e.pointerId, ox: 0, oy: 0, sx: 0, sy: 0, moved: false, ready: false };
  drag = d;
  const p = await pointerAt(e);
  Object.assign(d, { ox: p.x - x, oy: p.y - y, sx: p.x, sy: p.y, ready: true });
});

c.addEventListener('pointermove', async (e) => {
  if (!drag || drag.pointerId !== e.pointerId) return;
  const d = drag;
  const p = await pointerAt(e);
  if (drag !== d || !d.ready) return; // let go while we were asking, or the press isn't placed yet
  if (!d.moved && Math.abs(p.x - d.sx) + Math.abs(p.y - d.sy) > 4) {
    d.moved = true;
    setState('drag');
    sound('pick');
  }
  if (d.moved) {
    x = p.x - d.ox;
    y = p.y - d.oy;
  }
});

async function release(e) {
  const d = drag;
  if (!d || d.pointerId !== e.pointerId) return;
  drag = null;
  if (!d.moved) {
    // Let a double click open Talk without two extra greetings and chirps.
    if (e.type === 'pointerup')
      tap = setTimeout(() => {
        if (!drag && !held) react();
      }, 260);
    return;
  }
  const next = await api.workArea(x + W / 2, y + H);
  if (drag || !next) return;
  area = next;
  clampX();
  vy = 0;
  setState('fall');
}
c.addEventListener('pointerup', release);
c.addEventListener('lostpointercapture', release);
c.addEventListener('dblclick', () => {
  clearTimeout(tap);
  api.talk();
});

c.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.menu();
});

// ---------- sounds: tiny synth chirps, no audio files ----------

let actx;
function sound(kind) {
  if (!settings.sound || document.hidden) return;
  try {
    actx = actx || new AudioContext();
    const notes = {
      wave: [660, 880],
      smile: [784, 988, 1175],
      cry: [520, 390],
      pick: [900],
      land: [180],
      warn: [440, 330, 440],
      done: [523, 659, 784, 1047, 784, 1047], // time's up: a little rising tune you can hear across the room
      yay: [659, 784, 988, 1319], // everything ticked
    }[kind] || [800];
    const gap = kind === 'done' ? 0.14 : 0.08;
    notes.forEach((freq, i) => {
      const o = actx.createOscillator(),
        g = actx.createGain();
      const t = actx.currentTime + i * gap;
      o.type = kind === 'done' || kind === 'yay' ? 'triangle' : 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(kind === 'done' ? 0.09 : 0.035, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + gap + 0.06);
      o.connect(g).connect(actx.destination);
      o.start(t);
      o.stop(t + gap + 0.07);
    });
  } catch {
    /* no audio device */
  }
}

// ---------- low battery warning ----------

async function setupBattery() {
  if (!navigator.getBattery) return;
  try {
    const b = await navigator.getBattery();
    let warned = false;
    const check = () => {
      if (!b.charging && b.level <= 0.2) {
        if (!warned) {
          warned = true;
          say(`battery ${Math.round(b.level * 100)}%!`, 4);
          sound('warn');
          if (!['drag', 'fall'].includes(state)) {
            play('cry');
            setState('react', 3);
          }
        }
      } else if (b.charging || b.level > 0.25) warned = false;
    };
    b.addEventListener('levelchange', check);
    b.addEventListener('chargingchange', check);
    check();
  } catch {
    /* no battery */
  }
}

start();
