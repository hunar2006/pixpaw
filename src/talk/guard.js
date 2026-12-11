// Guard: while a focus session runs, the pet watches which window is in front. Open YouTube (or whatever
// the answer listed) and it jumps up and yells until you switch back. Only the front window title is read,
// once a second and only while a guard is on; nothing is stored, logged or sent anywhere.
const { spawn: nodeSpawn } = require('child_process');
const path = require('path');

const POLL_MS = 1000;
const NAG_MS = 6000;
const CONFIRM_HITS = 2; // two bad readings in a row so an alt tab fly by never false alarms
const CLEAR_HITS = 2; // two clean readings in a row before praising
const WIN_STARTUP_MS = 10000;
const POSIX_POLL_TIMEOUT_MS = 1500;
const POSIX_FAIL_LIMIT = 3;
const KILL_GRACE_MS = 500;
const MAX_BUF = 4096;

const DEFAULT_WARNING = 'hey! no distractions!';
const NAGS = ['hey! back to work!', "i'm watching you...", 'focus, human!', "i'll knock your stuff off", 'nope. close it.'];

const ps = (script) => Buffer.from(script, 'utf16le').toString('base64');

// how each app usually shows up in a window title (word boundaries prevent substring false alarms)
const X_PATTERNS = [/ \/ X(?:\s*[-–—|·•([]|\s*$)/, /\bx\.com\b/i, /\btwitter\b/i];
const ALIASES = {
  x: X_PATTERNS,
  twitter: X_PATTERNS,
  youtube: [/\byoutube\b/i],
  yt: [/\byoutube\b/i],
  reddit: [/\breddit\b/i],
  instagram: [/\binstagram\b/i],
  ig: [/\binstagram\b/i],
  tiktok: [/\btiktok\b/i],
  netflix: [/\bnetflix\b/i],
  twitch: [/\btwitch\b/i],
  discord: [/\bdiscord\b/i],
  facebook: [/\bfacebook\b/i],
  fb: [/\bfacebook\b/i],
};

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeApp(raw) {
  const trimmed = String(raw || '')
    .trim()
    .toLowerCase();
  if (!trimmed) return '';
  if (ALIASES[trimmed]) return trimmed;
  if (/^(?:x\s*[/(-]\s*twitter|twitter\s*[/(-]\s*x)\)?$/.test(trimmed)) return 'x';
  const host = trimmed
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
  if (ALIASES[host]) return host;
  const base = host.replace(/\.(com|tv|org|net|app|io|gg)$/, '');
  if (ALIASES[base]) return base;
  return trimmed;
}

function wordPattern(term) {
  const pre = /^[a-z0-9_]/i.test(term) ? '\\b' : '(?:^|\\s)';
  const post = /[a-z0-9_]$/i.test(term) ? '\\b' : '(?:$|\\s|[-–—|·•.,:;!?])';
  return new RegExp(`${pre}${escapeRegex(term)}${post}`, 'i');
}

function matcher(apps) {
  const list = Array.isArray(apps) ? apps : [];
  const unique = [...new Set(list.map(normalizeApp).filter(Boolean))].slice(0, 8);
  const tests = unique.flatMap((a) => ALIASES[a] || (a.length >= 3 ? [wordPattern(a)] : []));
  const fn = (title) => {
    if (typeof title !== 'string' || !title) return false;
    const sample = title.length > 512 ? title.slice(0, 512) : title;
    return !/pixpaw/i.test(sample) && tests.some((t) => t.test(sample));
  };
  fn.hasRules = tests.length > 0;
  return fn;
}

// Windows watcher: uses Reflection.Emit (no Add-Type / csc.exe compile, no temp files, no PowerShell module load),
// writes pure UTF-8 directly to stdout (avoids SetConsoleOutputCP error under windowsHide), skips Pixpaw's own
// windows by PID, and self exits on parent exit, broken pipe or wall clock deadline.
function buildWinScript({ parentPid = 0, maxSecs = 1530, pollMs = POLL_MS } = {}) {
  const ppid = Math.max(0, Math.trunc(Number(parentPid) || 0));
  const max = Math.max(10, Math.min(7500, Math.trunc(Number(maxSecs) || 1530)));
  const poll = Math.max(250, Math.min(10000, Math.trunc(Number(pollMs) || POLL_MS)));
  return [
    "$ErrorActionPreference = 'Stop'",
    '$w = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), [Text.UTF8Encoding]::new($false))',
    '$w.AutoFlush = $true',
    "$ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly([Reflection.AssemblyName]::new('PixpawFgAsm'), [Reflection.Emit.AssemblyBuilderAccess]::Run)",
    "$tb = $ab.DefineDynamicModule('PixpawFgMod').DefineType('PixpawFg', 'Public,Abstract,Sealed')",
    "[void]$tb.DefinePInvokeMethod('GetForegroundWindow', 'user32.dll', 'Public,Static,PinvokeImpl', [Reflection.CallingConventions]::Standard, [IntPtr], [Type[]]@(), [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode)",
    "[void]$tb.DefinePInvokeMethod('GetWindowTextW', 'user32.dll', 'Public,Static,PinvokeImpl', [Reflection.CallingConventions]::Standard, [int], [Type[]]@([IntPtr], [Text.StringBuilder], [int]), [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode)",
    "[void]$tb.DefinePInvokeMethod('GetWindowThreadProcessId', 'user32.dll', 'Public,Static,PinvokeImpl', [Reflection.CallingConventions]::Standard, [uint32], [Type[]]@([IntPtr], [uint32].MakeByRefType()), [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode)",
    '$fg = $tb.CreateType()',
    '$sb = [Text.StringBuilder]::new(512)',
    `$deadline = [DateTime]::UtcNow.AddSeconds(${max})`,
    `$ppid = [int]${ppid}`,
    '$parent = $null',
    'if ($ppid -gt 0) { try { $parent = [Diagnostics.Process]::GetProcessById($ppid) } catch [ArgumentException] { exit 0 } catch {} }',
    'try {',
    '  while ([DateTime]::UtcNow -lt $deadline) {',
    '    if ($null -ne $parent) {',
    '      try { if ($parent.HasExited) { break } } catch [ComponentModel.Win32Exception] { $parent.Dispose(); $parent = $null } catch { break }',
    '    }',
    '    $h = $fg::GetForegroundWindow()',
    "    $t = ''",
    '    if ($h -ne [IntPtr]::Zero) {',
    '      [uint32]$wpid = 0',
    '      [void]$fg::GetWindowThreadProcessId($h, [ref]$wpid)',
    '      if ($ppid -eq 0 -or $wpid -ne [uint32]$ppid) {',
    '        [void]$sb.Clear()',
    '        $n = $fg::GetWindowTextW($h, $sb, 512)',
    '        if ($n -gt 0) { $t = $sb.ToString().Replace("`r", \' \').Replace("`n", \' \') }',
    '      }',
    '    }',
    '    try { $w.WriteLine($t) } catch { break }',
    `    [Threading.Thread]::Sleep(${poll})`,
    '  }',
    '} finally {',
    '  if ($null -ne $parent) { $parent.Dispose() }',
    '  try { $w.Dispose() } catch {}',
    '}',
  ].join('\n');
}

function buildMacScript(parentPid = 0) {
  const ppid = Math.max(0, Math.trunc(Number(parentPid) || 0));
  const checkPid = ppid > 0 ? `unix id of p is not ${ppid} and ` : '';
  return [
    'tell application "System Events"',
    '  set p to first process whose frontmost is true',
    `  if ${checkPid}(count of windows of p) > 0 then`,
    '    return name of front window of p',
    '  end if',
    'end tell',
  ].join('\n');
}

function parseXpropId(out) {
  const m = String(out || '').match(/0x[0-9a-f]+/i);
  if (!m || /^0x0+$/i.test(m[0])) return null;
  return m[0];
}

function parseXpropTitle(out) {
  for (const line of String(out || '').split(/\r?\n/)) {
    const m = line.match(/^(?:_NET_WM_NAME|WM_NAME)\([^)]+\)\s*=\s*"((?:\\.|[^"\\])*)"\s*$/);
    if (m) return m[1].replace(/\\(["\\])/g, '$1');
  }
  return '';
}

function killChild(proc, { platform, setT, clearT, killGraceMs }) {
  if (!proc) return;
  try {
    proc.stdout?.removeAllListeners?.();
    proc.stdout?.destroy?.();
  } catch {
    /* already closed */
  }
  if (proc.exitCode !== null && proc.exitCode !== undefined) return;
  if (proc.signalCode !== null && proc.signalCode !== undefined) return;
  try {
    proc.kill();
  } catch {
    /* already gone */
  }
  if (platform !== 'win32') {
    const t = setT(() => {
      const exited =
        (proc.exitCode !== null && proc.exitCode !== undefined) || (proc.signalCode !== null && proc.signalCode !== undefined);
      if (!exited) {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* already gone */
        }
      }
    }, killGraceMs);
    t?.unref?.();
    proc.once?.('exit', () => clearT(t));
  }
}

function createGuard(deps = {}) {
  const spawn = deps.spawn || nodeSpawn;
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const pid = deps.pid ?? process.pid;
  const now = deps.now || Date.now;
  const setT = deps.setTimeout || setTimeout;
  const clearT = deps.clearTimeout || clearTimeout;
  const pollMs = deps.pollMs ?? POLL_MS;
  const nagMs = deps.nagMs ?? NAG_MS;
  const confirmHits = deps.confirmHits ?? CONFIRM_HITS;
  const clearHits = deps.clearHits ?? CLEAR_HITS;
  const winStartupMs = deps.winStartupMs ?? WIN_STARTUP_MS;
  const posixPollTimeoutMs = deps.posixPollTimeoutMs ?? POSIX_POLL_TIMEOUT_MS;
  const posixFailLimit = deps.posixFailLimit ?? POSIX_FAIL_LIMIT;
  const killGraceMs = deps.killGraceMs ?? KILL_GRACE_MS;

  let seq = 0;
  let current = null;
  let hooks = { act: () => {}, notify: () => {}, onStop: () => {} };
  let quitHooked = false;
  let exitHooked = false;

  function stop(id, why) {
    if (!current || (id && id !== current.id)) return false;
    const c = current;
    c.stopping = true;
    current = null;
    clearT(c.timer);
    clearT(c.startTimer);
    clearT(c.pollTimer);
    clearT(c.cmdTimer);
    killChild(c.proc, { platform, setT, clearT, killGraceMs });
    c.proc = null;
    if (why === 'done') hooks.act({ say: 'guard shift over!', secs: 3, anim: 'wave' });
    else if (why === 'fail') hooks.act({ say: "can't watch windows here", secs: 3, anim: 'cry' });
    hooks.onStop(c.id, why || 'stop');
    return true;
  }

  function onTitle(title) {
    const c = current;
    if (!c || c.stopping) return;
    const sample = typeof title === 'string' ? title.slice(0, 512).trim() : '';
    if (c.isBad(sample)) {
      c.clean = 0;
      if (!c.caught && ++c.hits < confirmHits) return;
      const t = now();
      if (t - c.lastNag < nagMs) return;
      c.lastNag = t;
      const line = c.caught ? NAGS[c.nags++ % NAGS.length] : c.warning;
      const firstCatch = !c.caught;
      c.caught = true;
      if (firstCatch) hooks.notify(c.warning);
      hooks.act({ leap: true, say: line, secs: 4, anim: 'cry', sound: 'warn' });
    } else {
      c.hits = 0;
      if (c.caught && ++c.clean >= clearHits) {
        c.caught = false;
        c.clean = 0;
        c.lastNag = -Infinity;
        hooks.act({ say: 'good human.', secs: 2.5, anim: 'smile', sound: 'smile' });
      }
    }
  }

  function runCommandOnce(c, cmd, args, done) {
    if (current !== c || c.stopping) return;
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (err) {
      done({ ok: false, error: err, out: '' });
      return;
    }
    c.proc = child;
    let out = '';
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearT(c.cmdTimer);
      c.cmdTimer = null;
      if (c.proc === child) c.proc = null;
      done(res);
    };
    c.cmdTimer = setT(() => {
      killChild(child, { platform, setT, clearT, killGraceMs });
      finish({ ok: false, timedOut: true, out: '' });
    }, posixPollTimeoutMs);
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        if (out.length < MAX_BUF) out += String(chunk).slice(0, MAX_BUF - out.length);
      });
    }
    child.on('error', (err) => finish({ ok: false, error: err, out: '' }));
    child.on('close', (code) => finish({ ok: code === 0, code, out }));
  }

  function startWin32(c, mins) {
    const psExe = env.SystemRoot
      ? path.win32.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'powershell.exe';
    const script = buildWinScript({ parentPid: pid, maxSecs: Math.ceil(mins * 60) + 30, pollMs });
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Mta', '-WindowStyle', 'Hidden', '-EncodedCommand', ps(script)];
    let proc;
    try {
      proc = spawn(psExe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return false;
    }
    if (!proc || !proc.stdout) {
      killChild(proc, { platform, setT, clearT, killGraceMs });
      return false;
    }
    c.proc = proc;
    c.startTimer = setT(() => {
      if (current === c && !c.ready && !c.stopping) stop(c.id, 'fail');
    }, winStartupMs);
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      if (current !== c || c.stopping) return;
      buf += d;
      if (buf.length > MAX_BUF && !buf.includes('\n')) {
        buf = buf.slice(-512);
        return;
      }
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      if (buf.length > MAX_BUF) buf = buf.slice(-512);
      for (const l of lines) {
        if (!c.ready) {
          c.ready = true;
          clearT(c.startTimer);
          c.startTimer = null;
        }
        onTitle(l);
        if (current !== c || c.stopping) break;
      }
    });
    proc.on('error', () => current === c && !c.stopping && stop(c.id, 'fail'));
    proc.on('exit', () => current === c && !c.stopping && stop(c.id, 'fail'));
    return true;
  }

  function startDarwin(c) {
    const script = buildMacScript(pid);
    const scheduleNext = () => {
      if (current !== c || c.stopping) return;
      c.pollTimer = setT(poll, pollMs);
    };
    const poll = () => {
      runCommandOnce(c, 'osascript', ['-e', script], (res) => {
        if (current !== c || c.stopping) return;
        if (res.error) {
          stop(c.id, 'fail');
          return;
        }
        if (res.ok) {
          c.ready = true;
          c.failStreak = 0;
          onTitle(res.out.replace(/[\r\n]+/g, ' ').trim());
        } else {
          c.failStreak += 1;
          if (!c.ready && c.failStreak >= posixFailLimit) {
            stop(c.id, 'fail');
            return;
          }
          onTitle('');
        }
        scheduleNext();
      });
    };
    poll();
    return true;
  }

  function startLinux(c) {
    if (!env.DISPLAY) return false;
    let backend = 'xdotool';
    const scheduleNext = () => {
      if (current !== c || c.stopping) return;
      c.pollTimer = setT(poll, pollMs);
    };
    const pollXprop = () => {
      runCommandOnce(c, 'xprop', ['-root', '_NET_ACTIVE_WINDOW'], (res) => {
        if (current !== c || c.stopping) return;
        if (res.error) {
          stop(c.id, 'fail');
          return;
        }
        if (!res.ok) {
          c.failStreak += 1;
          if (!c.ready && c.failStreak >= posixFailLimit) {
            stop(c.id, 'fail');
            return;
          }
          onTitle('');
          scheduleNext();
          return;
        }
        c.ready = true;
        c.failStreak = 0;
        const winId = parseXpropId(res.out);
        if (!winId) {
          onTitle('');
          scheduleNext();
          return;
        }
        runCommandOnce(c, 'xprop', ['-id', winId, '_NET_WM_NAME', 'WM_NAME'], (res2) => {
          if (current !== c || c.stopping) return;
          onTitle(res2.ok ? parseXpropTitle(res2.out) : '');
          scheduleNext();
        });
      });
    };
    const poll = () => {
      if (backend === 'xprop') return pollXprop();
      runCommandOnce(c, 'xdotool', ['getactivewindow', 'getwindowname'], (res) => {
        if (current !== c || c.stopping) return;
        if (res.error) {
          backend = 'xprop';
          pollXprop();
          return;
        }
        if (res.ok) {
          c.ready = true;
          c.failStreak = 0;
          onTitle(res.out.replace(/[\r\n]+/g, ' ').trim());
        } else {
          if (res.timedOut && !c.ready && ++c.failStreak >= posixFailLimit) {
            stop(c.id, 'fail');
            return;
          }
          // On X11/XWayland, a native Wayland window or desktop click can exit non-zero transiently.
          onTitle('');
        }
        scheduleNext();
      });
    };
    poll();
    return true;
  }

  // start watching; returns an id, or null if this platform or app list cannot be watched
  function start({ apps, minutes, warning } = {}) {
    stop();
    if (!['win32', 'darwin', 'linux'].includes(platform)) return null;
    if (platform === 'linux' && !env.DISPLAY) return null;
    const isBad = matcher(apps);
    if (!isBad.hasRules) return null;
    const rawMins = Number(minutes);
    const mins = Number.isFinite(rawMins) && rawMins > 0 ? Math.min(120, Math.max(1, rawMins)) : 25;
    const warnText =
      String(warning || '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 28) || DEFAULT_WARNING;
    const id = `guard${++seq}`;
    const c = {
      id,
      proc: null,
      isBad,
      warning: warnText,
      caught: false,
      hits: 0,
      clean: 0,
      lastNag: -Infinity,
      nags: 0,
      ready: false,
      failStreak: 0,
      stopping: false,
      timer: null,
      startTimer: null,
      pollTimer: null,
      cmdTimer: null,
    };
    current = c;
    c.timer = setT(() => stop(id, 'done'), mins * 60000);
    let started = false;
    if (platform === 'win32') started = startWin32(c, mins);
    else if (platform === 'darwin') started = startDarwin(c);
    else if (platform === 'linux') started = startLinux(c);
    if (!started) {
      if (current === c) {
        current = null;
        clearT(c.timer);
      }
      return null;
    }
    if (current === c && !c.stopping) {
      hooks.act({ say: `on guard for ${Math.round(mins)} min!`, secs: 3, anim: 'wave' });
    }
    return current === c ? id : null;
  }

  function init(h = {}) {
    hooks = { ...hooks, ...h };
    if (!quitHooked) {
      quitHooked = true;
      if (deps.onBeforeQuit) deps.onBeforeQuit(() => stop());
      else require('electron')?.app?.on?.('before-quit', () => stop());
    }
    if (!exitHooked) {
      exitHooked = true;
      if (deps.onProcessExit) deps.onProcessExit(() => stop());
      else process.once('exit', () => stop());
    }
  }

  const isActive = () => !!current && !current.stopping;

  return { init, start, stop, onTitle, isActive };
}

const defaultGuard = createGuard();

module.exports = {
  init: defaultGuard.init,
  start: defaultGuard.start,
  stop: defaultGuard.stop,
  onTitle: defaultGuard.onTitle,
  isActive: defaultGuard.isActive,
  matcher,
  createGuard,
  buildWinScript,
  buildMacScript,
  parseXpropId,
  parseXpropTitle,
  NAGS,
  DEFAULT_WARNING,
};
