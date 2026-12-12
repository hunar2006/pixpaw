// Pixpaw home panel: pick a pet, change how it behaves, reach the AI settings.
const $ = (id) => document.getElementById(id);
const TALK_NAMES = {
  demo: 'demo answers (no model yet)',
  nebius: 'Nebius',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  ollama: 'Ollama on this computer',
  openui: 'OpenUI Cloud',
  gemini: 'Gemini',
  custom: 'your own endpoint',
};
const TILE = 56;
let st = {};

function drawPets(pets) {
  // one tile height for all, feet on the same line, without the empty rows above the tallest ears
  const air = Math.min(...pets.map((p) => p.top / p.cell));
  const tileH = Math.round(TILE * (1 - air)) + 2;
  $('pets').replaceChildren(
    ...pets.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pet' + (p.id === st.pet ? ' on' : '');
      b.dataset.id = p.id;
      b.title = p.name;
      const s = document.createElement('div');
      s.className = 'sprite';
      const k = TILE / p.cell;
      s.style.backgroundImage = `url("${p.sheet}")`;
      s.style.backgroundSize = `${p.cols * TILE}px auto`;
      s.style.height = `${tileH}px`;
      s.style.backgroundPosition = `0 ${-(p.row * p.cell * k) - (TILE - tileH)}px`;
      s.style.setProperty('--frames', p.frames);
      s.style.setProperty('--end', `${-p.frames * TILE}px`);
      s.style.setProperty('--dur', `${p.frames / 4}s`);
      const n = document.createElement('span');
      n.className = 'name';
      n.textContent = p.name;
      b.append(s, n);
      b.onclick = () => {
        st.pet = p.id;
        for (const el of document.querySelectorAll('.pet')) el.classList.toggle('on', el.dataset.id === p.id);
        home.do('pet', p.id);
      };
      return b;
    }),
  );
}

function drawState(s) {
  st = s;
  for (const el of document.querySelectorAll('.pet')) el.classList.toggle('on', el.dataset.id === s.pet);
  for (const b of $('size').children) b.classList.toggle('on', Number(b.dataset.v) === s.size);
  for (const b of $('ai-backend').children) b.classList.toggle('on', b.dataset.v === s.aiBackend);
  $('roam').checked = s.roam;
  $('sound').checked = s.sound;
  $('greet').checked = s.greet;
  document.querySelector('[data-do="hide"]').textContent = s.hidden ? 'show all' : 'hide all';
  $('login').checked = s.login;
  $('login-row').hidden = s.platform === 'linux';
  $('login-label').textContent = s.platform === 'darwin' ? 'Open at login' : 'Start with Windows';
  $('shortcut-row').hidden = s.platform !== 'win32';
  $('talk-model').textContent = TALK_NAMES[s.talkProvider] || s.talkProvider;
  // still on canned answers: point at the free real models
  $('talk-change').textContent = s.talkProvider === 'demo' ? 'connect a free model' : 'change';
  $('talk-change').classList.toggle('secondary', s.talkProvider !== 'demo');
}

for (const b of $('size').children) b.onclick = () => home.do('size', Number(b.dataset.v));
for (const b of $('ai-backend').children) b.onclick = () => home.do('aiBackend', b.dataset.v);
for (const id of ['roam', 'sound', 'login', 'greet']) $(id).onchange = (e) => home.do(id, e.target.checked);
for (const b of document.querySelectorAll('[data-do]')) b.onclick = () => home.do(b.dataset.do);
for (const b of document.querySelectorAll('[data-hat]')) b.onclick = () => home.do('hat', b.dataset.hat);
$('close-btn').onclick = () => home.close();
addEventListener('keydown', (e) => e.key === 'Escape' && home.close());

home.on('home-state', drawState);
home.on('home-pets', drawPets);
home.init().then((r) => {
  if (!r) return;
  st = r.state;
  drawPets(r.pets);
  drawState(r.state);
  // keep the chosen pet in view
  document.querySelector('.pet.on')?.scrollIntoView({ block: 'nearest' });
});
