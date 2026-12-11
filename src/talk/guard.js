// Guard: while a focus session runs, the pet watches which window is in front. Open YouTube (or whatever
// the answer listed) and it jumps up and yells until you switch back. Only window titles are read, once a
// second and only while a guard is on; nothing is stored or sent anywhere.
const { spawn } = require('child_process');

const ps = (script) => Buffer.from(script, 'utf16le').toString('base64');

// one long running helper per platform that prints the focused window's title every second
const WATCHERS = {
  // the script goes in as -EncodedCommand (base64 UTF-16), so no quoting can break on the way to PowerShell
  win32: [
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      ps(`[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PixpawFg { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
while ($true) { $b = New-Object System.Text.StringBuilder 512; [void][PixpawFg]::GetWindowText([PixpawFg]::GetForegroundWindow(), $b, 512); [Console]::Out.WriteLine($b.ToString()); [Console]::Out.Flush(); Start-Sleep -Milliseconds 1000 }`),
    ],
  ],
  darwin: [
    'sh',
    [
      '-c',
      `while true; do osascript -e 'tell application "System Events" to tell (first process whose frontmost is true) to get name of front window' 2>/dev/null || echo; sleep 1; done`,
    ],
  ],
  linux: ['sh', ['-c', 'while true; do xdotool getwindowfocus getwindowname 2>/dev/null || echo; sleep 1; done']],
};

// how each app usually shows up in a window title
const ALIASES = {
  x: [/ \/ x\b/i, /\bx\.com\b/i, /twitter/i],
  twitter: [/ \/ x\b/i, /\bx\.com\b/i, /twitter/i],
  youtube: [/youtube/i],
  reddit: [/reddit/i],
  instagram: [/instagram/i],
  tiktok: [/tiktok/i],
  netflix: [/netflix/i],
  twitch: [/twitch/i],
  discord: [/discord/i],
  facebook: [/facebook/i],
};
const NAGS = ['HEY! Back to work!', "I'm watching you...", 'focus, human!', "I'll knock your stuff off", 'nope. close it.'];

function matcher(apps) {
  const tests = apps
    .map((a) => String(a).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 8)
    .flatMap((a) => ALIASES[a] || (a.length >= 3 ? [new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')] : []));
  return (title) => !!title && !/pixpaw/i.test(title) && tests.some((t) => t.test(title));
}

let current = null; // { id, proc, until, isBad, warning, caught, lastNag, nags, timer }
let hooks = { act: () => {}, notify: () => {} };

function stop(id, why) {
  if (!current || (id && id !== current.id)) return;
  const c = current;
  current = null;
  clearTimeout(c.timer);
  try {
    c.proc?.kill();
  } catch {
    /* already gone */
  }
  if (why === 'done') hooks.act({ say: 'guard shift over!', secs: 3, anim: 'wave' });
}

function onTitle(title) {
  const c = current;
  if (!c) return;
  if (c.isBad(title)) {
    c.clean = 0;
    // caught: jump and yell, then nag every 6 seconds while it stays open
    if (Date.now() - c.lastNag < 6000) return;
    c.lastNag = Date.now();
    const line = c.caught ? NAGS[c.nags++ % NAGS.length] : c.warning;
    if (!c.caught) hooks.notify(c.warning);
    c.caught = true;
    hooks.act({ leap: true, say: line, secs: 4, anim: 'cry', sound: 'warn' });
  } else if (c.caught && ++c.clean >= 2) {
    // two clean readings in a row (one blank title can just be alt tab in progress)
    c.caught = false;
    c.lastNag = 0;
    hooks.act({ say: 'good human.', secs: 2.5, anim: 'smile', sound: 'smile' });
  }
}

function blind(id) {
  stop(id);
  hooks.act({
    say: process.platform === 'linux' ? "can't watch windows (needs xdotool)" : "can't watch your windows here",
    secs: 4,
    anim: 'cry',
  });
}

// start watching; returns an id, or null if this platform has no way to read window titles
function start({ apps, minutes, warning }) {
  stop();
  const w = WATCHERS[process.platform];
  if (!w) return null;
  const mins = Math.min(120, Math.max(1, Number(minutes) || 25));
  const id = `guard${Date.now()}`;
  let proc;
  try {
    proc = spawn(w[0], w[1], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  current = {
    id,
    proc,
    isBad: matcher(Array.isArray(apps) ? apps : []),
    warning: String(warning || 'HEY! No distractions!').slice(0, 28),
    caught: false,
    clean: 0,
    lastNag: 0,
    nags: 0,
    timer: setTimeout(() => stop(id, 'done'), mins * 60000),
  };
  let buf = '',
    heard = false;
  // no title at all after 12 s (PowerShell blocked by policy, no xdotool on Linux): say so instead of
  // pretending to guard
  const deaf = setTimeout(() => !heard && current?.id === id && blind(id), 12000);
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    heard = true;
    clearTimeout(deaf);
    buf += d;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const l of lines) onTitle(l.trim());
  });
  proc.on('error', () => current?.id === id && blind(id));
  proc.on('exit', () => current?.id === id && (heard ? stop(id) : blind(id)));
  hooks.act({ say: `on guard for ${mins} min!`, secs: 3, anim: 'wave' });
  return id;
}

function init(h) {
  hooks = { ...hooks, ...h };
  require('electron').app.on('before-quit', () => stop());
}

module.exports = { init, start, stop, matcher, onTitle };
