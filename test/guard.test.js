// Synthetic tests for src/talk/guard.js: matcher false alarms, hysteresis, Windows/Mac/Linux watchers,
// bounded teardown on failure, copy style, and privacy invariants (never reads host window titles).
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { spawn: realSpawn } = require('child_process');
const {
  matcher,
  createGuard,
  buildWinScript,
  buildMacScript,
  parseXpropId,
  parseXpropTitle,
  NAGS,
  DEFAULT_WARNING,
} = require('../src/talk/guard');

// Fake child process with controllable stdout, kill tracking, and exit/close/error events.
function makeFakeProc() {
  const proc = new EventEmitter();
  proc.stdout = new PassThrough();
  proc.exitCode = null;
  proc.signalCode = null;
  proc.kills = [];
  proc.kill = (sig = 'SIGTERM') => {
    proc.kills.push(sig);
    if (proc.ignoreSigterm && sig !== 'SIGKILL') return true;
    proc.signalCode = sig;
    queueMicrotask(() => {
      proc.emit('exit', null, sig);
      proc.emit('close', null, sig);
    });
    return true;
  };
  proc.finish = (code = 0, out = '') => {
    if (out) proc.stdout.write(out);
    proc.stdout.end();
    proc.exitCode = code;
    proc.emit('exit', code, null);
    proc.emit('close', code, null);
  };
  proc.failError = (code = 'ENOENT') => {
    const err = new Error(`spawn ${code}`);
    err.code = code;
    proc.emit('error', err);
  };
  return proc;
}

// Deterministic fake timer queue so tests run in milliseconds with zero real sleeps.
function makeClock(startAt = 10000) {
  let time = startAt;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      const handle = { id, unref() {} };
      timers.set(id, { fn, at: time + Math.max(0, ms) });
      return handle;
    },
    clearTimeout: (handle) => {
      if (handle && typeof handle === 'object') timers.delete(handle.id);
    },
    advance(ms) {
      const target = time + ms;
      while (true) {
        let soonest = null;
        for (const [id, t] of timers) {
          if (t.at <= target && (!soonest || t.at < soonest.at)) soonest = { id, ...t };
        }
        if (!soonest) break;
        timers.delete(soonest.id);
        time = soonest.at;
        soonest.fn();
      }
      time = target;
    },
    pendingCount: () => timers.size,
  };
}

test('matcher catches distracting titles and rejects substring and Pixpaw false alarms', () => {
  const bad = matcher(['YouTube', 'X', 'Reddit', 'Steam', 'Discord', 'Twitch', 'Mail']);
  assert.strictEqual(bad.hasRules, true);

  // true positives (synthetic titles)
  assert.ok(bad('lofi beats to study to - YouTube - Google Chrome'));
  assert.ok(bad('YouTube — Mozilla Firefox'));
  assert.ok(bad('Home / X — Mozilla Firefox'));
  assert.ok(bad('(3) Home / X - Google Chrome'));
  assert.ok(bad('Explore / X'));
  assert.ok(bad('x.com - Microsoft Edge'));
  assert.ok(bad('r/cats - Reddit'));
  assert.ok(bad('#general | Hangout - Discord'));
  assert.ok(bad('Steam'));
  assert.ok(bad('Live stream - Twitch'));

  // false alarm rejections
  assert.ok(!bad('main.js - pixpaw - Visual Studio Code'));
  assert.ok(!bad('Pixpaw Talk YouTube'));
  assert.ok(!bad('Pixpaw - Reddit'));
  assert.ok(!bad('Windows x64 build log'));
  assert.ok(!bad('1920x1080 wallpaper'));
  assert.ok(!bad('ratio = y / x - Notes'));
  assert.ok(!bad('f(X) = A / X + B'));
  assert.ok(!bad('upstream-fix.js - Visual Studio Code'));
  assert.ok(!bad('subreddits.json - Visual Studio Code'));
  assert.ok(!bad('youtube_helper.js - Visual Studio Code'));
  assert.ok(!bad('twitching.css - Visual Studio Code'));
  assert.ok(!bad('discordant notes.txt'));
  assert.ok(!bad('thumbnail.png'));
  assert.ok(!bad(''));
  assert.ok(!bad(null));
});

test('matcher normalizes URLs, shorthands, custom names and skips empty/short noise', () => {
  const fromUrls = matcher([
    'https://www.youtube.com/watch?v=1',
    'X (Twitter)',
    'twitch.tv',
    'yt',
    'ig',
    'fb',
    'C++',
    'Hacker News',
  ]);
  assert.ok(fromUrls('Video - YouTube'));
  assert.ok(fromUrls('Home / X - Chrome'));
  assert.ok(fromUrls('Channel - Twitch'));
  assert.ok(fromUrls('Feed - Instagram'));
  assert.ok(fromUrls('News - Facebook'));
  assert.ok(fromUrls('C++ Reference - Chrome'));
  assert.ok(fromUrls('Hacker News - Firefox'));
  assert.ok(!fromUrls('ac++ notes'));
  assert.ok(matcher(['Twitter/X'])('Home / X — Firefox'));

  const empty = matcher(['', '  ', 'a', 'tv']);
  assert.strictEqual(empty.hasRules, false);
  assert.ok(!empty('tv show'));
});

test('all pet copy in guard is short, lowercase, and contains no hyphens', () => {
  const lines = [
    DEFAULT_WARNING,
    ...NAGS,
    'on guard for 25 min!',
    'guard shift over!',
    'good human.',
    "can't watch windows here",
  ];
  for (const line of lines) {
    assert.strictEqual(line, line.toLowerCase(), `expected lowercase: ${line}`);
    assert.ok(!line.includes('-'), `unexpected hyphen: ${line}`);
    assert.ok(line.length <= 28, `too long for bubble: ${line}`);
  }
});

test('hysteresis prevents 1-tick alt-tab false alarms, respects 6s nag cooldown, and praises after 2 clean ticks', () => {
  const clock = makeClock(10000);
  const proc = makeFakeProc();
  const acts = [];
  const notifies = [];
  const g = createGuard({
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    pid: 4321,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    spawn: () => proc,
    onBeforeQuit: () => {},
    onProcessExit: () => {},
  });
  g.init({ act: (a) => acts.push(a), notify: (t) => notifies.push(t) });
  const id = g.start({ apps: ['YouTube'], minutes: 10, warning: 'hey! eyes back here!' });
  assert.ok(id);
  acts.length = 0;

  // 1-tick fly-by (alt-tab past YouTube) then clean -> zero false alarms
  g.onTitle('Cat Video - YouTube - Chrome');
  assert.strictEqual(acts.length, 0);
  assert.strictEqual(notifies.length, 0);
  g.onTitle('notes.md - Editor');
  g.onTitle('Cat Video - YouTube - Chrome');
  assert.strictEqual(acts.length, 0);

  // 2nd consecutive bad tick -> caught!
  clock.advance(1000);
  g.onTitle('Cat Video - YouTube - Chrome');
  assert.strictEqual(notifies.length, 1);
  assert.strictEqual(notifies[0], 'hey! eyes back here!');
  assert.strictEqual(acts.length, 1);
  assert.strictEqual(acts[0].leap, true);
  assert.strictEqual(acts[0].say, 'hey! eyes back here!');

  // privacy: title itself never leaks into act or notify
  assert.ok(!JSON.stringify(acts).includes('Cat Video'));
  assert.ok(!JSON.stringify(notifies).includes('Cat Video'));

  // within 6s cooldown -> no spam
  clock.advance(3000);
  g.onTitle('Cat Video - YouTube - Chrome');
  assert.strictEqual(acts.length, 1);

  // 1 blank tick during alt-tab while caught does not clear or praise
  clock.advance(1000);
  g.onTitle('');
  assert.strictEqual(acts.length, 1);

  // still on YouTube after 6s -> rotates to NAGS without second OS notification
  clock.advance(2500);
  g.onTitle('Cat Video - YouTube - Chrome');
  assert.strictEqual(notifies.length, 1);
  assert.strictEqual(acts.length, 2);
  assert.strictEqual(acts[1].say, NAGS[0]);

  // 2 consecutive clean ticks -> clears and praises
  clock.advance(1000);
  g.onTitle('notes.md - Editor');
  assert.strictEqual(acts.length, 2);
  clock.advance(1000);
  g.onTitle('notes.md - Editor');
  assert.strictEqual(acts.length, 3);
  assert.strictEqual(acts[2].say, 'good human.');

  // clean teardown leaves zero pending timers
  assert.strictEqual(g.stop(id), true);
  assert.strictEqual(clock.pendingCount(), 0);
});

test('Windows watcher uses fast Reflection.Emit script, windowsHide, UTF-8 streaming, and bounded teardown', () => {
  const clock = makeClock();
  const calls = [];
  const proc = makeFakeProc();
  const acts = [];
  const stops = [];
  const g = createGuard({
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    pid: 9876,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    spawn: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return proc;
    },
    onBeforeQuit: () => {},
    onProcessExit: () => {},
  });
  g.init({ act: (a) => acts.push(a), notify: () => {}, onStop: (id, why) => stops.push({ id, why }) });

  const id = g.start({ apps: ['X'], minutes: 15, warning: 'hey! eyes back here!' });
  assert.ok(id);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.strictEqual(calls[0].opts.windowsHide, true);
  assert.deepStrictEqual(calls[0].opts.stdio, ['ignore', 'pipe', 'ignore']);
  assert.ok(calls[0].args.includes('-NoLogo'));
  assert.ok(calls[0].args.includes('-NoProfile'));
  assert.ok(calls[0].args.includes('-NonInteractive'));
  assert.ok(calls[0].args.includes('-Mta'));
  assert.ok(calls[0].args.includes('-WindowStyle'));
  assert.ok(calls[0].args.includes('Hidden'));
  assert.ok(calls[0].args.includes('-EncodedCommand'));

  const encoded = calls[0].args[calls[0].args.indexOf('-EncodedCommand') + 1];
  const script = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.ok(script.includes('DefinePInvokeMethod'), 'uses Reflection.Emit instead of Add-Type');
  assert.ok(!script.includes('Add-Type'), 'must not invoke csc.exe via Add-Type');
  assert.ok(!script.includes('New-Object'), 'must not auto-load PowerShell utility module');
  assert.ok(!script.includes('Start-Sleep'), 'must use Thread.Sleep instead of Start-Sleep cmdlet');
  assert.ok(!script.includes('OutputEncoding'), 'must avoid SetConsoleOutputCP error under windowsHide');
  assert.ok(script.includes('OpenStandardOutput'), 'writes UTF-8 directly to stdout stream');
  assert.ok(!script.includes('GetWindowThreadProcessId'), 'never looks up the foreground process');
  assert.ok(script.includes('$ppid = [int]9876'), 'tracks parent PID for orphan exit');
  assert.ok(script.includes('$parent.HasExited'), 'exits if parent dies');
  assert.ok(script.includes('AddSeconds(900)'), 'bounded wall clock deadline');
  assert.ok(!script.includes('eyes back here'), 'never interpolates user text into script');

  // chunked UTF-8 across chunk boundary (em-dash split in UTF-8 bytes)
  acts.length = 0;
  const line = Buffer.from('Home / X — Mozilla Firefox\r\n', 'utf8');
  proc.stdout.write(line.subarray(0, 10));
  proc.stdout.write(line.subarray(10));
  assert.strictEqual(acts.length, 0); // first hit only
  clock.advance(1000);
  proc.stdout.write('Home / X — Mozilla Firefox\r\n');
  assert.strictEqual(acts.length, 1);
  assert.strictEqual(acts[0].leap, true);

  // startup watchdog was cleared after first line, so advancing past 10s does not fail
  clock.advance(15000);
  assert.strictEqual(g.isActive(), true);

  // duration ends -> clean teardown and wave
  clock.advance(15 * 60000);
  assert.strictEqual(g.isActive(), false);
  assert.strictEqual(proc.kills.length, 1);
  assert.strictEqual(acts.at(-1).say, 'guard shift over!');
  assert.deepStrictEqual(stops, [{ id, why: 'done' }]);
  assert.strictEqual(clock.pendingCount(), 0);
});

test('Windows watcher fails cleanly on startup hang, spawn throw, async error, and premature exit', () => {
  // 1) Startup timeout (hung PowerShell)
  {
    const clock = makeClock();
    const proc = makeFakeProc();
    const acts = [];
    const stops = [];
    const g = createGuard({
      platform: 'win32',
      env: {},
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: () => proc,
      onBeforeQuit: () => {},
      onProcessExit: () => {},
    });
    g.init({ act: (a) => acts.push(a), onStop: (id, why) => stops.push({ id, why }) });
    const id = g.start({ apps: ['YouTube'], minutes: 5 });
    clock.advance(10000);
    assert.strictEqual(g.isActive(), false);
    assert.strictEqual(proc.kills.length, 1);
    assert.strictEqual(acts.at(-1).say, "can't watch windows here");
    assert.deepStrictEqual(stops, [{ id, why: 'fail' }]);
    assert.strictEqual(clock.pendingCount(), 0);
  }

  // 2) Synchronous spawn throw returns null with no leaked timers
  {
    const clock = makeClock();
    const g = createGuard({
      platform: 'win32',
      env: {},
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: () => {
        throw new Error('blocked');
      },
    });
    assert.strictEqual(g.start({ apps: ['YouTube'], minutes: 5 }), null);
    assert.strictEqual(g.isActive(), false);
    assert.strictEqual(clock.pendingCount(), 0);
  }

  // 3) Async error tears down cleanly
  {
    const clock = makeClock();
    const proc = makeFakeProc();
    const stops = [];
    const g = createGuard({
      platform: 'win32',
      env: {},
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: () => proc,
      onBeforeQuit: () => {},
      onProcessExit: () => {},
    });
    g.init({ onStop: (id, why) => stops.push({ id, why }) });
    const id = g.start({ apps: ['YouTube'], minutes: 5 });
    proc.failError('ENOENT');
    assert.strictEqual(g.isActive(), false);
    assert.deepStrictEqual(stops, [{ id, why: 'fail' }]);
    assert.strictEqual(clock.pendingCount(), 0);
  }

  // 4) Premature process exit tears down cleanly
  {
    const clock = makeClock();
    const proc = makeFakeProc();
    const stops = [];
    const g = createGuard({
      platform: 'win32',
      env: {},
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: () => proc,
      onBeforeQuit: () => {},
      onProcessExit: () => {},
    });
    g.init({ onStop: (id, why) => stops.push({ id, why }) });
    const id = g.start({ apps: ['YouTube'], minutes: 5 });
    proc.finish(1);
    assert.strictEqual(g.isActive(), false);
    assert.deepStrictEqual(stops, [{ id, why: 'fail' }]);
    assert.strictEqual(clock.pendingCount(), 0);
  }
});

test('a clean Windows deadline after sleep is completion, even before the JS timeout runs', () => {
  const clock = makeClock(),
    proc = makeFakeProc(),
    stops = [];
  let now = 0;
  const g = createGuard({
    platform: 'win32',
    env: {},
    now: () => now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    spawn: () => proc,
    onBeforeQuit: () => {},
    onProcessExit: () => {},
  });
  g.init({ onStop: (id, why) => stops.push({ id, why }) });
  const id = g.start({ apps: ['YouTube'], minutes: 5 });
  now = 301000;
  proc.finish(0);
  assert.deepEqual(stops, [{ id, why: 'done' }]);
  assert.equal(clock.pendingCount(), 0);
});

test('macOS watcher polls osascript without shell, catches distractions, and fails on repeated startup errors', () => {
  const clock = makeClock();
  const spawned = [];
  const acts = [];
  const stops = [];
  const g = createGuard({
    platform: 'darwin',
    pid: 555,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    spawn: (cmd, args) => {
      const proc = makeFakeProc();
      spawned.push({ cmd, args, proc });
      return proc;
    },
    onBeforeQuit: () => {},
    onProcessExit: () => {},
  });
  g.init({ act: (a) => acts.push(a), onStop: (id, why) => stops.push({ id, why }) });

  const id = g.start({ apps: ['Reddit'], minutes: 5 });
  assert.ok(id);
  assert.strictEqual(spawned.length, 1);
  assert.strictEqual(spawned[0].cmd, 'osascript');
  assert.ok(!spawned[0].args[1].includes('unix id'));
  assert.ok(spawned[0].args[1].includes('count of windows of p'));

  acts.length = 0;
  spawned[0].proc.finish(0, 'r/cats - Reddit\n');
  clock.advance(1000);
  assert.strictEqual(spawned.length, 2);
  spawned[1].proc.finish(0, 'r/cats - Reddit\n');
  assert.strictEqual(acts.length, 1);
  assert.strictEqual(acts[0].leap, true);

  // Stop while poll #3 is in flight and ignores SIGTERM -> escalates to SIGKILL after grace period
  clock.advance(1000);
  assert.strictEqual(spawned.length, 3);
  spawned[2].proc.ignoreSigterm = true;
  g.stop(id);
  assert.deepStrictEqual(spawned[2].proc.kills, ['SIGTERM']);
  clock.advance(500);
  assert.deepStrictEqual(spawned[2].proc.kills, ['SIGTERM', 'SIGKILL']);

  // Repeated startup failures (e.g. Accessibility denied) stop cleanly after 3 misses
  const stops2 = [];
  g.init({ onStop: (gid, why) => stops2.push({ gid, why }) });
  const id2 = g.start({ apps: ['Reddit'], minutes: 5 });
  for (let i = 0; i < 3; i++) {
    spawned.at(-1).proc.finish(1);
    if (i < 2) clock.advance(1000);
  }
  assert.strictEqual(g.isActive(), false);
  assert.deepStrictEqual(stops2, [{ gid: id2, why: 'fail' }]);
  assert.strictEqual(clock.pendingCount(), 0);
});

test('Linux watcher checks DISPLAY, falls back from xdotool to xprop, and fails cleanly when neither exists', () => {
  // No DISPLAY (pure Wayland / headless) -> null immediately, zero spawns
  {
    let count = 0;
    const g = createGuard({
      platform: 'linux',
      env: {},
      spawn: () => {
        count++;
        return makeFakeProc();
      },
    });
    assert.strictEqual(g.start({ apps: ['YouTube'], minutes: 5 }), null);
    assert.strictEqual(count, 0);
  }

  // xdotool ENOENT -> automatic xprop fallback
  {
    const clock = makeClock();
    const spawned = [];
    const acts = [];
    const g = createGuard({
      platform: 'linux',
      env: { DISPLAY: ':0' },
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: (cmd, args) => {
        const proc = makeFakeProc();
        spawned.push({ cmd, args, proc });
        return proc;
      },
      onBeforeQuit: () => {},
      onProcessExit: () => {},
    });
    g.init({ act: (a) => acts.push(a) });
    const id = g.start({ apps: ['YouTube'], minutes: 5 });
    assert.ok(id);
    acts.length = 0;

    // 1st tick: xdotool missing -> falls back to xprop
    assert.strictEqual(spawned[0].cmd, 'xdotool');
    spawned[0].proc.failError('ENOENT');
    assert.strictEqual(spawned[1].cmd, 'xprop');
    spawned[1].proc.finish(0, '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2a00001\n');
    assert.strictEqual(spawned[2].cmd, 'xprop');
    assert.deepStrictEqual(spawned[2].args, ['-id', '0x2a00001', '_NET_WM_NAME', 'WM_NAME']);
    spawned[2].proc.finish(0, '_NET_WM_NAME(UTF8_STRING) = "Music - YouTube"\n');

    // 2nd tick: stays on xprop, catches on 2nd bad title
    clock.advance(1000);
    assert.strictEqual(spawned[3].cmd, 'xprop');
    spawned[3].proc.finish(0, '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2a00001\n');
    spawned[4].proc.finish(0, 'WM_NAME(STRING) = "Music - YouTube"\n');
    assert.strictEqual(acts.length, 1);
    assert.strictEqual(acts[0].leap, true);

    g.stop(id);
    assert.strictEqual(clock.pendingCount(), 0);
  }

  // Both xdotool and xprop missing -> fails cleanly
  {
    const clock = makeClock();
    const spawned = [];
    const stops = [];
    const g = createGuard({
      platform: 'linux',
      env: { DISPLAY: ':0' },
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      spawn: (cmd, args) => {
        const proc = makeFakeProc();
        spawned.push({ cmd, args, proc });
        return proc;
      },
      onBeforeQuit: () => {},
      onProcessExit: () => {},
    });
    g.init({ onStop: (id, why) => stops.push({ id, why }) });
    const id = g.start({ apps: ['YouTube'], minutes: 5 });
    spawned[0].proc.failError('ENOENT');
    spawned[1].proc.failError('ENOENT');
    assert.strictEqual(g.isActive(), false);
    assert.deepStrictEqual(stops, [{ id, why: 'fail' }]);
    assert.strictEqual(clock.pendingCount(), 0);
  }
});

test('parseXpropId and parseXpropTitle handle valid, fallback, escaped and empty xprop output', () => {
  assert.strictEqual(parseXpropId('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3a00007\n'), '0x3a00007');
  assert.strictEqual(parseXpropId('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0\n'), null);
  assert.strictEqual(parseXpropId('_NET_ACTIVE_WINDOW:  not found.\n'), null);

  assert.strictEqual(
    parseXpropTitle('_NET_WM_NAME(UTF8_STRING) = "A \\"quoted\\" \\\\ title"\nWM_NAME(STRING) = "old"\n'),
    'A "quoted" \\ title',
  );
  assert.strictEqual(parseXpropTitle('_NET_WM_NAME:  not found.\nWM_NAME(STRING) = "Fallback Title"\n'), 'Fallback Title');
  assert.strictEqual(parseXpropTitle(''), '');
});

test('rapid start/stop, wrong id, stale watcher output, empty apps, and quit hooks stay isolated and leak-free', () => {
  const clock = makeClock();
  const procs = [];
  const acts = [];
  const quitHandlers = [];
  const exitHandlers = [];
  const g = createGuard({
    platform: 'win32',
    env: {},
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    spawn: () => {
      const p = makeFakeProc();
      procs.push(p);
      return p;
    },
    onBeforeQuit: (fn) => quitHandlers.push(fn),
    onProcessExit: (fn) => exitHandlers.push(fn),
  });

  // Calling init twice registers quit/exit hooks only once
  g.init({ act: (a) => acts.push(a) });
  g.init({ act: (a) => acts.push(a) });
  assert.strictEqual(quitHandlers.length, 1);
  assert.strictEqual(exitHandlers.length, 1);

  // Empty or non-matchable apps -> null, zero spawns
  assert.strictEqual(g.start({ apps: [], minutes: 5 }), null);
  assert.strictEqual(procs.length, 0);

  // Rapid restart kills old watcher and assigns distinct ids
  const id1 = g.start({ apps: ['YouTube'], minutes: 5 });
  const id2 = g.start({ apps: ['Reddit'], minutes: 5 });
  assert.notStrictEqual(id1, id2);
  assert.strictEqual(procs[0].kills.length, 1);

  // Stopping with old id does not affect new guard
  assert.strictEqual(g.stop(id1), false);
  assert.strictEqual(g.isActive(), true);

  // Late data from old watcher is ignored
  acts.length = 0;
  procs[0].stdout.write('YouTube\r\nYouTube\r\n');
  assert.strictEqual(acts.length, 0);

  // before-quit stops active guard cleanly
  quitHandlers[0]();
  assert.strictEqual(g.isActive(), false);
  assert.strictEqual(procs[1].kills.length, 1);
  assert.strictEqual(clock.pendingCount(), 0);

  // Double stop is idempotent
  assert.strictEqual(g.stop(id2), false);
  assert.strictEqual(g.stop(), false);

  // Unsupported platform returns null without spawning
  const unsupported = createGuard({ platform: 'freebsd', spawn: () => assert.fail('must not spawn') });
  assert.strictEqual(unsupported.start({ apps: ['YouTube'], minutes: 5 }), null);
});

test('buildWinScript and buildMacScript sanitize numeric inputs and exclude user strings', () => {
  const win = buildWinScript({ parentPid: -5, maxSecs: 999999, pollMs: 10 });
  assert.ok(win.includes('$ppid = [int]0'));
  assert.ok(win.includes('AddSeconds(7500)'));
  assert.ok(win.includes('Sleep(1000)'));

  const mac = buildMacScript(0);
  assert.ok(!mac.includes('unix id'));
});

test('real child process synthetic pipeline: streams UTF-8 titles and tears down cleanly without reading host titles', async () => {
  const acts = [];
  const notifies = [];
  // Uses Node itself as a synthetic watcher emitting fixed strings (never touches OS windows)
  const fakeWatcherCode = [
    'const out = ["notes.md", "Study Beats - YouTube", "Study Beats - YouTube", "notes.md", "notes.md"];',
    'let i = 0;',
    'const iv = setInterval(() => {',
    '  process.stdout.write((out[i] || "notes.md") + "\\n");',
    '  i++;',
    '}, 40);',
    'process.on("SIGTERM", () => { clearInterval(iv); process.exit(0); });',
  ].join('');

  let spawnedChild = null;
  const g = createGuard({
    platform: 'win32',
    pollMs: 40,
    nagMs: 6000,
    onBeforeQuit: () => {},
    onProcessExit: () => {},
    spawn: () => {
      spawnedChild = realSpawn(process.execPath, ['-e', fakeWatcherCode], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return spawnedChild;
    },
  });
  g.init({ act: (a) => acts.push(a), notify: (t) => notifies.push(t) });
  const id = g.start({ apps: ['YouTube'], minutes: 1, warning: 'hey! eyes back here!' });
  assert.ok(id);

  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('timed out waiting for synthetic catch + clear')), 3000);
    const check = setInterval(() => {
      if (acts.some((a) => a.say === 'good human.')) {
        clearTimeout(deadline);
        clearInterval(check);
        resolve();
      }
    }, 20);
  });

  assert.deepStrictEqual(notifies, ['hey! eyes back here!']);
  assert.ok(acts.some((a) => a.leap && a.say === 'hey! eyes back here!'));

  const closed = new Promise((resolve) => spawnedChild.once('exit', resolve));
  assert.strictEqual(g.stop(id), true);
  await closed;
  assert.strictEqual(g.isActive(), false);
});

test(
  'Windows watcher returns a real character count on an isolated hidden test window',
  {
    skip: process.platform !== 'win32',
  },
  async () => {
    const psExe = process.env.SystemRoot
      ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
      : 'powershell.exe';
    // A null handle always returns zero and misses a lost native return value. Only read our own hidden form.
    const full = buildWinScript({ parentPid: process.pid, maxSecs: 30, pollMs: 1000 });
    const setup = full.slice(0, full.indexOf('\ntry {\n'));
    const probe = [
      setup,
      "$ProgressPreference = 'SilentlyContinue'",
      'Add-Type -AssemblyName System.Windows.Forms',
      '$window = [System.Windows.Forms.Form]::new()',
      '$window.Text = "Synthetic"',
      '$n = $fg::GetWindowTextW($window.Handle, $sb, 512)',
      '$window.Dispose()',
      '$w.WriteLine("OK:" + $n + ":\u2014")',
      'if ($null -ne $parent) { $parent.Dispose() }',
      '$w.Dispose()',
    ].join('\n');
    const encoded = Buffer.from(probe, 'utf16le').toString('base64');

    const res = await new Promise((resolve, reject) => {
      const t0 = Date.now();
      const p = realSpawn(
        psExe,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Mta', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d.toString('utf8')));
      p.stderr.on('data', (d) => (err += d.toString('utf8')));
      p.on('error', reject);
      p.on('close', (code) => resolve({ code, out: out.trim(), err, ms: Date.now() - t0 }));
    });

    assert.strictEqual(res.code, 0, res.err);
    assert.strictEqual(res.err, '');
    assert.strictEqual(res.out, 'OK:9:—');
  },
);
