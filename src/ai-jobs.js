// AI pets. Cloudflare (default) runs in the app in a worker, no Python. Local GPU runs ai/pixpaw_ai.py.
const { ipcMain, dialog, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { spawn } = require('child_process');
const { estimate } = require('./ai');
const { settings, cfCreds, setCfToken } = require('./settings');
const { petsDir, slug, claimId } = require('./pets');
const { say, openSetup, setupWindow, fromWindow, openNewPet, newPetWindow, toNewPet } = require('./windows');

const AI_SCRIPT = path.join(__dirname, '..', 'ai', 'pixpaw_ai.py');
let aiJob = null,
  aiBusy = false,
  pickPending = false;

// the GPU setup script (ai/setup-gpu.ps1) makes a .venv in the app folder; use it when it's there
function pythonCmd() {
  const venv =
    process.platform === 'win32'
      ? path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe')
      : path.join(__dirname, '..', '.venv', 'bin', 'python');
  return fs.existsSync(venv) ? venv : settings.python;
}

// local GPU job: same window, progress parsed from the script's PROGRESS lines (no base picker)
function startLocalJob(opts, dir, progress, done, fail) {
  let tail = '';
  const py = pythonCmd();
  const args = [AI_SCRIPT, opts.photo, dir, '--species', opts.species, '--name', opts.name];
  args.push('--details', opts.details || '', '--quality', opts.quality, '--backend', 'local');
  const child = spawn(py, args, { windowsHide: true });
  child.stdout.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      const m = line.match(/^PROGRESS (\d+)\/(\d+) (.*)/);
      if (m) progress({ done: +m[1], total: +m[2], label: m[1] === m[2] ? 'almost done...' : m[3] });
      else if (line.trim()) {
        tail = (tail + '\n' + line).slice(-1500);
        if (/loading|downloads|GPU:/.test(line)) toNewPet('progress', { done: 0, total: 11, label: line.trim() });
      }
    }
  });
  child.stderr.on('data', (d) => {
    tail = (tail + d).slice(-1500);
  });
  // a failed spawn fires both 'error' and 'close'; fail() only acts on the first
  child.on('error', (e) => fail(`Couldn't run Python (${py}): ${e.message}\n\nRun ai\\setup-gpu.ps1 once to set up your GPU.`));
  // killed (out of memory, task manager): no exit code, only a signal
  child.on('close', (code, signal) => {
    if (code === 0) done();
    else fail(signal ? `The drawing was stopped (${signal}).\n\n${tail.trim()}`.trim() : tail.trim() || `exit code ${code}`);
  });
}

function init({ update, setPet, setHidden }) {
  const selectedPhotos = new WeakMap();
  ipcMain.handle(
    'cf-current',
    (e) => fromWindow(e, setupWindow()) && { accountId: settings.cfAccountId, hasToken: !!settings.cfToken },
  );
  ipcMain.handle('cf-save', (e, accountId, token) => {
    if (!fromWindow(e, setupWindow())) return { ok: false };
    if (typeof accountId !== 'string' || !/^[0-9a-f]{32}$/i.test(accountId) || typeof token !== 'string')
      return { ok: false, error: 'Check the account ID and token.' };
    if (!token && !settings.cfToken) return { ok: false, error: 'Paste your API token.' };
    try {
      if (token) setCfToken(token);
    } catch {
      return { ok: false, error: 'Could not save the key. Unlock your keychain and try again.' };
    }
    settings.cfAccountId = accountId;
    update({ aiBackend: 'cloudflare' });
    say('ready to draw!');
    return { ok: true };
  });

  ipcMain.handle(
    'np-estimates',
    (e) =>
      fromWindow(e, newPetWindow()) && { backend: settings.aiBackend, high: estimate('high'), standard: estimate('standard') },
  );
  ipcMain.handle('np-pick-photo', async (e) => {
    if (!fromWindow(e, newPetWindow())) return null;
    const r = await dialog.showOpenDialog(newPetWindow(), {
      title: 'Pick one clear photo of your pet',
      filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0] || !fromWindow(e, newPetWindow())) return null;
    const file = r.filePaths[0];
    const thumb = nativeImage.createFromPath(file).resize({ width: 160 }).toDataURL();
    selectedPhotos.set(e.sender, file);
    return { thumb, name: path.basename(file, path.extname(file)).replace(/[_-]+/g, ' ').slice(0, 40) };
  });
  // the worker waits for exactly one answer per pick: send it once, even on a double click or a closed window
  const answerPick = (index) => {
    if (aiJob && pickPending) {
      pickPending = false;
      aiJob.postMessage({ index });
    }
  };

  ipcMain.on('np-start', (e, opts) => {
    if (!fromWindow(e, newPetWindow())) return;
    // Only use the file the user picked in this window. Never accept a renderer supplied path.
    const photo = selectedPhotos.get(e.sender);
    if (
      !photo ||
      !['standard', 'high'].includes(opts?.quality) ||
      ![opts.name, opts.species, opts.details].every((v) => typeof v === 'string' && !v.includes('\0'))
    )
      return toNewPet('error', 'Choose a photo and try again.');
    opts = {
      photo,
      name: opts.name.slice(0, 80),
      species: opts.species.slice(0, 80),
      details: opts.details.slice(0, 1000),
      quality: opts.quality,
    };
    if (aiBusy) return toNewPet('error', 'Already drawing a pet. Wait for it to finish.');
    const local = settings.aiBackend === 'local';
    const creds = cfCreds();
    if (!local && !creds)
      return toNewPet('error', 'Set up your Cloudflare key first: right click the pet → AI settings → Set up Cloudflare key.');
    const id = claimId(slug(opts.name)),
      dir = path.join(petsDir(), id);
    aiBusy = true;
    if (settings.hidden) setHidden(false);
    const status = (text) => say({ text, secs: 900 });
    status('drawing...');
    let ended = false;
    const end = () => {
      ended = true;
      aiBusy = false;
      aiJob = null;
      pickPending = false;
    };
    const fail = (message) => {
      if (ended) return;
      end();
      fs.rmSync(dir, { recursive: true, force: true });
      say('oops');
      toNewPet('error', message);
      if (!newPetWindow()) dialog.showErrorBox('AI pet failed', message);
    };
    const done = () => {
      if (ended) return;
      end();
      setPet(id);
      say('tada!');
      toNewPet('done');
    };
    const progress = (p) => {
      toNewPet('progress', p);
      status(p.done === p.total ? 'almost done...' : `${p.label} (${p.done}/${p.total})`);
    };
    if (local) return startLocalJob(opts, dir, progress, done, fail);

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
    worker.on('message', (m) => {
      if (m.type === 'progress') progress(m);
      else if (m.type === 'pick') {
        pickPending = true;
        const w = newPetWindow();
        if (!w) return answerPick(0); // window closed: keep the first drawing
        w.once('closed', () => answerPick(0)); // closed while choosing: same
        toNewPet('pick', m);
        status('pick your favorite!');
      } else if (m.type === 'done') done();
      else if (m.type === 'error') fail(m.message);
    });
    // a crash (out of memory, a bug) skips the error message above
    worker.once('error', (e) => fail(e.message));
    worker.once('exit', (code) => fail(`The drawing stopped unexpectedly (exit code ${code}).`));
  });
  ipcMain.on(
    'np-picked',
    (e, index) => fromWindow(e, newPetWindow()) && Number.isInteger(index) && index >= 0 && answerPick(index),
  );
}

function newAiPet() {
  if (aiBusy) return say('still drawing...');
  if (settings.aiBackend === 'cloudflare' && !cfCreds()) {
    say('set me up first!');
    return openSetup();
  }
  openNewPet();
}

module.exports = { init, newAiPet };
