// AI pets. Cloudflare (default) runs in the app in a worker, no Python. Local GPU runs ai/pixpaw_ai.py.
const { ipcMain, dialog, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { spawn } = require('child_process');
const { estimate } = require('./ai');
const { settings, cfCreds, setCfToken } = require('./settings');
const { petsDir, slug, claimId } = require('./pets');
const { say, openSetup, openNewPet, newPetWindow, toNewPet } = require('./windows');

const AI_SCRIPT = path.join(__dirname, '..', 'ai', 'pixpaw_ai.py');
const SPECIES = ['Cat', 'Dog', 'Hamster', 'Rabbit', 'Person', 'Other'];

let aiJob = null,
  aiBusy = false,
  pickPending = false;
let actions; // { update, setPet, setHidden } from main.js

async function pickPhotoAndSpecies() {
  const r = await dialog.showOpenDialog({
    title: 'Pick one clear photo of your pet',
    filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const pick = await dialog.showMessageBox({
    message: "What's in the photo?",
    buttons: [...SPECIES, 'Cancel'],
    cancelId: SPECIES.length,
    noLink: true,
  });
  if (pick.response === SPECIES.length) return null;
  const file = r.filePaths[0];
  const name = path.basename(file, path.extname(file));
  const id = claimId(slug(name));
  return {
    file,
    name,
    id,
    dir: path.join(petsDir(), id),
    species: pick.response === SPECIES.length - 1 ? 'pet' : SPECIES[pick.response].toLowerCase(),
  };
}

function init(a) {
  actions = a;
  const { update, setPet, setHidden } = actions;

  ipcMain.handle('cf-current', () => ({ accountId: settings.cfAccountId, hasToken: !!settings.cfToken }));
  ipcMain.handle('cf-save', (_e, accountId, token) => {
    if (!token && !settings.cfToken) return { ok: false, error: 'Paste your API token.' };
    settings.cfAccountId = accountId;
    if (token) setCfToken(token);
    update({ aiBackend: 'cloudflare' });
    say('ready to draw!');
    return { ok: true };
  });

  ipcMain.handle('np-estimates', () => ({ high: estimate('high'), standard: estimate('standard') }));
  ipcMain.handle('np-pick-photo', async () => {
    const r = await dialog.showOpenDialog(newPetWindow(), {
      title: 'Pick one clear photo of your pet',
      filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    const thumb = nativeImage.createFromPath(file).resize({ width: 160 }).toDataURL();
    return { path: file, thumb, name: path.basename(file, path.extname(file)).replace(/[_-]+/g, ' ').slice(0, 40) };
  });
  // the worker waits for exactly one answer per pick: send it once, even on a double click or a closed window
  const answerPick = (index) => {
    if (aiJob && pickPending) {
      pickPending = false;
      aiJob.postMessage({ index });
    }
  };

  ipcMain.on('np-start', (_e, opts) => {
    if (aiBusy) return toNewPet('error', 'Already drawing a pet. Wait for it to finish.');
    const creds = cfCreds();
    if (!creds)
      return toNewPet('error', 'Set up your Cloudflare key first: right click the pet → AI settings → Set up Cloudflare key.');
    const id = claimId(slug(opts.name)),
      dir = path.join(petsDir(), id);
    aiBusy = true;
    if (settings.hidden) setHidden(false);
    const status = (text) => say({ text, secs: 900 });
    status('drawing...');
    const worker = new Worker(path.join(__dirname, 'ai-worker.js'), {
      workerData: {
        photo: opts.photo,
        outDir: dir,
        name: opts.name,
        species: opts.species,
        details: opts.details,
        quality: opts.quality,
        creds,
        interactive: true,
      },
    });
    aiJob = worker;
    let ended = false;
    const end = () => {
      ended = true;
      aiBusy = false;
      aiJob = null;
      pickPending = false;
    };
    const fail = (message) => {
      end();
      fs.rmSync(dir, { recursive: true, force: true });
      say('oops');
      toNewPet('error', message);
      if (!newPetWindow()) dialog.showErrorBox('AI pet failed', message);
    };
    worker.on('message', (m) => {
      if (m.type === 'progress') {
        toNewPet('progress', m);
        status(m.done === m.total ? 'almost done...' : `${m.label} (${m.done}/${m.total})`);
      } else if (m.type === 'pick') {
        pickPending = true;
        const w = newPetWindow();
        if (!w) return answerPick(0); // window closed: keep the first drawing
        w.once('closed', () => answerPick(0)); // closed while choosing: same
        toNewPet('pick', m);
        status('pick your favorite!');
      } else if (m.type === 'done') {
        end();
        setPet(id);
        say('ta-da!');
        toNewPet('done');
      } else if (m.type === 'error') fail(m.message);
    });
    // a crash (out of memory, a bug) skips the error message above
    worker.once('error', (e) => fail(e.message));
    worker.once('exit', (code) => {
      if (!ended) fail(`The drawing stopped unexpectedly (exit code ${code}).`);
    });
  });
  ipcMain.on('np-picked', (_e, index) => answerPick(index));
}

async function newAiPet() {
  const { setPet, setHidden } = actions;
  if (aiBusy) return say('still drawing...');
  if (settings.aiBackend === 'cloudflare') {
    if (!cfCreds()) {
      say('set me up first!');
      return openSetup();
    }
    return openNewPet();
  }
  aiBusy = true; // claim it before the dialogs, or a second click while they're open starts a second run
  let job = null;
  try {
    job = await pickPhotoAndSpecies();
  } finally {
    if (!job) aiBusy = false;
  }
  if (!job) return;
  if (settings.hidden) setHidden(false);
  const status = (text) => say({ text, secs: 900 });
  let finished = false;
  const finish = (ok, error) => {
    if (finished) return; // a failed spawn fires both 'error' and 'close'
    finished = true;
    aiBusy = false;
    if (ok) {
      setPet(job.id);
      say('ta-da!');
      return;
    }
    say('oops');
    fs.rmSync(job.dir, { recursive: true, force: true });
    dialog.showErrorBox('AI pet failed', error);
  };
  status('getting ready to draw...');

  let tail = '';
  const child = spawn(
    settings.python,
    [AI_SCRIPT, job.file, job.dir, '--species', job.species, '--name', job.name, '--backend', 'local'],
    { windowsHide: true },
  );
  child.stdout.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      const m = line.match(/^PROGRESS (\d+)\/(\d+) (.*)/);
      if (m) status(m[1] === m[2] ? 'almost done...' : `drawing ${m[3]} (${m[1]}/${m[2]})`);
      else if (line.trim()) tail = (tail + '\n' + line).slice(-1500);
    }
  });
  child.stderr.on('data', (d) => {
    tail = (tail + d).slice(-1500);
  });
  child.on('error', (e) =>
    finish(
      false,
      `Couldn't run "${settings.python}": ${e.message}\n\nThe local GPU option needs Python 3.10+ and the packages in ai/requirements.txt.`,
    ),
  );
  // killed (out of memory, task manager): no exit code, only a signal
  child.on('close', (code, signal) =>
    finish(
      code === 0,
      signal ? `The drawing was stopped (${signal}).\n\n${tail.trim()}`.trim() : tail.trim() || `exit code ${code}`,
    ),
  );
}

module.exports = { init, newAiPet };
