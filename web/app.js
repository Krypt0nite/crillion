'use strict';
// Silly Point: daily cricket rarity game. Static front end; data lives in /data.
const $ = (id) => document.getElementById(id);
const WORD = { 6: 'SIX!', 5: 'FIVE!', 4: 'FOUR!', 3: 'THREE RUNS', 2: 'TWO RUNS', 1: 'SINGLE', 0: 'DOT BALL' };
const SQUARE = { 6: '🟨', 5: '🟪', 4: '🟦', 3: '🟩', 2: '⬜', 1: '⬜', 0: '⬛' };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
// local testing only: http://localhost:8787/?date=2026-12-26 plays that day's over (production ignores it)
const DEV_DATE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^\d{4}-\d{2}-\d{2}$/.test(new URLSearchParams(location.search).get('date') || '') ? new URLSearchParams(location.search).get('date') : null;
const todayStr = () => { if (DEV_DATE) return DEV_DATE; const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('sp:' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('sp:' + k, JSON.stringify(v)); } catch { /* private mode or full storage: play goes on, it just isn't saved */ } },
};

let PLAYERS = []; let NAMES = []; let PH = []; let PHSUR = []; let TOKENS = []; let FAME = []; let NICKS = {}; let META = null;
const S = { mode: 'daily', no: 0, date: '', balls: [], idx: 0, picks: [] };

// ---------- data ----------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
async function boot() {
  [PLAYERS, META, NICKS] = await Promise.all([getJSON('data/players.json'), getJSON('data/meta.json'), getJSON('data/nicknames.json').catch(() => ({}))]);
  NAMES = PLAYERS.map((p) => norm(p[0])); PH = NAMES.map(phon); PHSUR = PH.map((n) => n.split(' ').pop()); TOKENS = NAMES.map((n) => n.split(' ')); FAME = PLAYERS.map((p) => p[4] || 0);
  const wasView = store.get('view', 'home'); // read before the home screen overwrites it
  SFX.sync();
  renderHome();
  if ($('howto').open) renderHelp(); // it opened before the game data arrived
  const qs = new URLSearchParams(location.search);
  if (qs.get('ch') || qs.get('join')) history.replaceState(null, '', location.pathname);
  if (/^[A-Z0-9]{8}$/.test(qs.get('ch') || '')) startChallenge(qs.get('ch'));
  else if (/^[A-Z0-9]{6}$/.test(qs.get('join') || '')) joinLeague(qs.get('join'));
  else restore(wasView).catch(() => renderHome());
}
async function loadDaily(date = todayStr()) {
  try { return await getJSON(`data/daily/${date}.json`); } catch {
    const k = Math.floor((new Date(date) - new Date(META.start)) / 864e5);
    const d = new Date(new Date(META.start).getTime() + (((k % META.days) + META.days) % META.days) * 864e5).toISOString().slice(0, 10);
    const o = await getJSON(`data/daily/${d}.json`); o.no = k + 1; o.date = date; return o;
  }
}

// ---------- name matching: exact, then up to 1-2 typos ----------
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1); // swapped letters
      cur.push(v); rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
// sound-alike spelling: Ryder/Rider, Sehwag/Sewag, Wasim/Vasim, Chris/Kris, Laxman/Lakshman
const phon = (s) => s.replace(/ksh/g, 'x').replace(/ph/g, 'f').replace(/([bcdgjkt])h/g, '$1').replace(/w/g, 'v').replace(/[cq]/g, 'k').replace(/z/g, 's')
  .replace(/y/g, 'i').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/([a-z])\1+/g, '$1').replace(/(\w)h\b/g, '$1');
// typos allowed grow with the name: short names 1, normal 2, long full names 3-4
const allowed = (len) => (len <= 4 ? 1 : len <= 8 ? 2 : len <= 13 ? 3 : 4);
// returns {i, fuzzy} or {error}
function resolveName(text, ball) {
  const q = norm(text);
  if (!q) return null;
  // same name for several players: the most famous one, never the one that happens to fit this ball
  const best = (ids) => ids.slice().sort((x, y) => FAME[y] - FAME[x])[0];
  const exact = []; NAMES.forEach((n, i) => n === q && exact.push(i));
  if (exact.length) return { i: best(exact), fuzzy: false };
  // fan nicknames: Mahi, Hitman, ABD, Gabbar, Boss Baby...
  if (NICKS[q] != null) return { i: NICKS[q], fuzzy: true };
  // the same name without spaces/initial dots, e.g. "ms dhoni" vs "m s dhoni"
  const squash = q.replace(/ /g, '');
  const sq = []; NAMES.forEach((n, i) => n.replace(/ /g, '') === squash && sq.push(i));
  if (sq.length) return { i: best(sq), fuzzy: false };
  const pq = phon(q);
  const max = allowed(q.length);
  let bestD = max + 1, cands = [];
  PH.forEach((n, i) => {
    const d = Math.min(editDistance(pq, n, max), editDistance(q, NAMES[i], max));
    if (d < bestD) { bestD = d; cands = [i]; } else if (d === bestD && d <= max) cands.push(i);
  });
  if (cands.length && bestD <= max) return { i: best(cands), fuzzy: true };
  // one name only ("Sachin", "Dhoni", "Shikhar"): take the famous player if they clearly own that name
  if (!q.includes(' ')) {
    const own = []; TOKENS.forEach((ts, i) => { if (ts.includes(q) || ts.some((t) => t.length > 3 && phon(t) === pq)) own.push(i); });
    if (own.length) {
      own.sort((a, b) => FAME[b] - FAME[a]);
      const top = FAME[own[0]], next = own[1] != null ? FAME[own[1]] : 0;
      if (top >= 40 && top >= next * 4) return { i: own[0], fuzzy: true };
      if (top >= 40 && next >= 40) return { error: `More than one ${text.trim()}. Type the full name.`, ambiguous: true };
    }
  }
  // surname only: accepted when it points to exactly one player in the database
  if (!q.includes(' ')) {
    const sur = []; NAMES.forEach((n, i) => n.split(' ').pop() === q && sur.push(i));
    if (sur.length === 1) return { i: sur[0], fuzzy: true };
    if (sur.length > 1) return { error: `Several players called ${text.trim()}. Type the full name.`, ambiguous: true };
    // misspelt surname, e.g. "Muralitharan" -> Muralidaran, only if it points to one player
    const sm = q.length <= 5 ? 1 : 2;
    const near = []; PHSUR.forEach((n, i) => editDistance(pq, n, sm) <= sm && near.push(i));
    if (near.length === 1) return { i: near[0], fuzzy: true };
    if (near.length > 1) return { error: 'Type the full name, please.', ambiguous: true };
  }
  return { error: "We don't know that player. Check the spelling." };
}

// ---------- sound: off on every page load; only an explicit Sound on tap enables it, for this page only ----------
// No ambience, no loops, no synthesised effects. One short cue per newly finished delivery, from recordings
// bundled with the game: web/sfx/<name>.mp3, listed in web/data/meta.json as "sfx": ["tap", "bat", ...].
// A cue whose file is missing stays silent. Nothing about play, scoring or saving waits for audio.
// Bat sounds only, kept light: no crowd, no cheers. [file, max seconds, volume]
// Until meta.json lists at least one recording, the speaker button stays hidden (no toggle that does nothing).
const SFX_CUES = { 1: [['tap', .35, .45]], 2: [['tap', .35, .45]], 3: [['tap', .38, .5]], 4: [['bat', .5, .6]], 5: [['crack', .6, .7]], 6: [['crack', .6, .75]] };
const SFX = {
  on: false, ctx: null, master: null, files: {}, live: new Set(), timers: new Set(), gen: 0,
  // called from the Sound button's own click, so browsers that need a gesture get one
  enable() {
    this.on = true; this.gen++;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('no Web Audio');
      if (!this.ctx) { this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination); }
      this.master.gain.value = 1;
      const r = this.ctx.state === 'suspended' && this.ctx.resume(); if (r && r.catch) r.catch(() => this.disable());
      this.load();
    } catch { this.disable(); }
  },
  disable() {
    this.on = false; this.gen++; this.stopAll();
    if (this.master) this.master.gain.value = 0;
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    this.paint();
  },
  toggle() { if (this.on) this.disable(); else this.enable(); this.paint(); },
  available: () => !!(META && Array.isArray(META.sfx) && META.sfx.length),
  // show the speaker only when recordings are configured; otherwise stay hidden and muted
  sync() { const ok = this.available(); document.querySelectorAll('.sound-btn').forEach((b) => { b.hidden = !ok; }); if (!ok && this.on) this.disable(); },
  paint() { document.querySelectorAll('.sound-btn').forEach((b) => { b.setAttribute('aria-pressed', String(this.on)); b.title = this.on ? 'Sound on' : 'Sound off'; }); },
  // recordings load only after Sound on, only when meta.json lists them; a decode that lands after mute is dropped
  load() {
    const list = (META && Array.isArray(META.sfx) && META.sfx) || []; const gen = this.gen; const c = this.ctx;
    for (const n of list) {
      if (this.files[n] !== undefined) continue; this.files[n] = null;
      fetch(`sfx/${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
        .then((buf) => new Promise((res, rej) => { const p = c.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }))
        .then((a) => { if (gen === this.gen || this.on) this.files[n] = a; })
        .catch(() => { this.files[n] = false; });
    }
  },
  // one cue for a newly locked shot; dots, leaves, wrong names and timeouts stay silent
  shot(runs) {
    if (!this.on || !this.ctx || !SFX_CUES[runs]) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    for (const [name, maxLen, vol] of SFX_CUES[runs]) this.play(name, maxLen, vol);
  },
  play(name, maxLen, vol = .5) {
    const buf = this.files[name]; if (!this.on || !buf) return;
    try {
      const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain();
      s.buffer = buf; s.loop = false; s.connect(g); g.connect(this.master);
      const len = Math.min(buf.duration, maxLen);
      g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + Math.max(0, len - .25)); g.gain.linearRampToValueAtTime(0, t + len); // a natural fade, never a cut-off click
      const cue = { s, g }; s.onended = () => this.live.delete(cue); this.live.add(cue);
      s.start(t); s.stop(t + len + .02);
    } catch { /* audio is optional */ }
  },
  stopAll() {
    for (const t of this.timers) clearTimeout(t); this.timers.clear();
    // disconnect first: a source whose stop() is already scheduled cannot be stopped again in every browser
    for (const { s, g } of this.live) { try { g.disconnect(); } catch {} try { s.disconnect(); } catch {} try { s.stop(); } catch {} } this.live.clear();
  },
};
document.querySelectorAll('.sound-btn').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); SFX.toggle(); }; });
SFX.paint();
try { localStorage.removeItem('sp:sound'); } catch {} // the old "sound on" preference no longer applies: every load starts muted
// leaving the page or the app stops everything; coming back never replays a sound
window.addEventListener('pagehide', () => SFX.stopAll());
document.addEventListener('visibilitychange', () => { if (document.hidden) { SFX.stopAll(); if (SFX.ctx && SFX.ctx.state === 'running') SFX.ctx.suspend().catch(() => {}); } });

// ---------- the ground: drawn, never read by the game ----------
// Everything here is decoration. It reads the colour tokens from style.css, uses its own seeded random numbers
// (so the game's own Math.random draws never change), and never touches scores, timers or storage.
const stage = $('stage'), world = $('world'), ballEl = $('ball'), shadowEl = $('shadow');
const ROOTCSS = getComputedStyle(document.documentElement);
const TOK = (n) => ROOTCSS.getPropertyValue('--' + n).trim();
const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const still = () => RM.matches;
let artSeed = 1;
const arand = (a = 0, b = 1) => { artSeed = (Math.imul(artSeed, 1664525) + 1013904223) >>> 0; return a + (artSeed / 4294967296) * (b - a); };
const apick = (arr) => arr[Math.floor(arand(0, arr.length))];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// --- figures: articulated ink silhouettes built from joints, each limb an ink stroke under a colour stroke ---
const INK = '#12151C', PAD = '#FAF5E8', TROU = '#EFE6D2', WILLOW = '#E3C58A', HELM = '#1E2A44';
const pts = (a) => a.map((q) => q.join(',')).join(' ');
const limb = (p, col, w, o) => `<polyline points="${pts(p)}" fill="none" stroke="${INK}" stroke-width="${w + o * 2}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${pts(p)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const disc = (c, r, col, o) => `<circle cx="${c[0]}" cy="${c[1]}" r="${r}" fill="${col}" stroke="${INK}" stroke-width="${o * 1.4}"/>`;
const shape = (d, col, o) => `<path d="${d}" fill="${col}" stroke="${INK}" stroke-width="${o * 1.4}" stroke-linejoin="round"/>`;
const foot = (f, dir, o) => limb([[f[0], f[1]], [f[0] + dir * 4.5, f[1]]], INK, 3, o * .3);
const gshadow = (cx, rx) => `<ellipse cx="${cx}" cy="97" rx="${rx}" ry="2.6" fill="#0A0D0F" fill-opacity=".45"/>`;
// a helmet with a grille; dir -1 faces left, 1 faces right, 0 faces the camera
function helmet([x, y], dir, o) {
  const skin = TOK('skin');
  if (!dir) return disc([x, y + .5], 5.6, skin, o) + shape(`M${x - 6.6} ${y + 1}C${x - 7} ${y - 8.5} ${x + 7} ${y - 8.5} ${x + 6.6} ${y + 1}L${x + 5} ${y - 1}H${x - 5}Z`, HELM, o)
    + `<path d="M${x - 4.6} ${y + 1.2}H${x + 4.6}M${x - 4.4} ${y + 3.6}H${x + 4.4}M${x} ${y - 1}V${y + 6}" stroke="${PAD}" stroke-width="1.1" fill="none"/>`;
  const d = dir;
  return disc([x + d * .8, y + .6], 5.6, skin, o)
    + shape(`M${x - d * 6.4} ${y + 3.4}C${x - d * 7.6} ${y - 6.5} ${x + d * 3} ${y - 10} ${x + d * 6.8} ${y - 2.6}L${x + d * 9.6} ${y - 1.6}L${x + d * 9.2} ${y}L${x + d * 4.4} ${y - .6}L${x - d * 1.2} ${y + .4}L${x - d * 2.2} ${y + 4.4}Z`, HELM, o)
    + `<path d="M${x + d * 3.4} ${y + 1.2}H${x + d * 8.4}M${x + d * 3.4} ${y + 3.8}H${x + d * 8}M${x + d * 7.4} ${y}V${y + 5.6}" stroke="${PAD}" stroke-width="1.1" fill="none"/>`;
}
const cap = ([x, y], o, back) => disc([x, y], 5.8, TOK('skin'), o) + shape(`M${x - 6.2} ${y - .6}C${x - 6} ${y - 9} ${x + 6} ${y - 9} ${x + 6.2} ${y - .6}Z`, TOK('gold'), o) + (back ? '' : shape(`M${x - 7} ${y - 1.4}H${x + 7}V${y + .6}H${x - 7}Z`, TOK('gold'), o * .7));
// the batter: side-on, facing the off side (screen left), knees bent, pads on, both hands on the handle
const BAT_POSES = {
  stance: { ff: [30, 96], fk: [27, 81], bf: [47, 96], bk: [45, 81], hip: [37, 66], sh: [35, 47], head: [31, 38], fe: [37, 57], be: [42, 55], hands: [43, 62], bat: [50, 94] },
  defend: { ff: [23, 96], fk: [21, 81], bf: [46, 96], bk: [42, 81], hip: [35, 66], sh: [30, 48], head: [26, 40], fe: [28, 56], be: [34, 55], hands: [29, 63], bat: [25, 93] },
  swing: { ff: [27, 96], fk: [26, 81], bf: [47, 96], bk: [46, 82], hip: [37, 66], sh: [36, 47], head: [32, 38], fe: [30, 44], be: [38, 41], hands: [37, 33], bat: [60, 20] },
  leave: { ff: [28, 96], fk: [27, 81], bf: [46, 96], bk: [44, 81], hip: [37, 66], sh: [37, 47], head: [33, 38], fe: [42, 41], be: [46, 43], hands: [45, 31], bat: [50, 4] },
  celebrate: { ff: [29, 96], fk: [28, 82], bf: [46, 96], bk: [45, 82], hip: [37, 66], sh: [37, 46], head: [36, 37], fe: [31, 33], be: [43, 32], hands: [38, 21], bat: [32, 1] },
};
function batterSVG(P) {
  const o = 2.4, kit = TOK('cherry'), grip = [P.hands[0] + (P.bat[0] - P.hands[0]) * .3, P.hands[1] + (P.bat[1] - P.hands[1]) * .3];
  return gshadow(39, 15) + limb([P.hip, P.bk, P.bf], TROU, 7, o) + limb([P.bk, P.bf], PAD, 8.6, o) + foot(P.bf, -1, o)
    + limb([[P.sh[0] + 2, P.sh[1] + 1], P.be, P.hands], kit, 4.6, o)
    + limb([P.hands, grip], TOK('cherry-dk'), 2.8, o) + limb([grip, P.bat], WILLOW, 6.2, o)
    + limb([P.hip, P.sh], kit, 11.5, o)
    + limb([P.hip, P.fk, P.ff], TROU, 7, o) + limb([P.fk, P.ff], PAD, 8.6, o) + foot(P.ff, -1, o)
    + limb([[P.sh[0] - 2, P.sh[1] + 1], P.fe, P.hands], kit, 4.6, o) + disc(P.hands, 2.7, PAD, o)
    + helmet(P.head, -1, o);
}
// the bowler, seen from behind as he runs in: run, gather, release, follow-through
const BOWL_POSES = {
  stand: { lf: [34, 96], lk: [35, 81], rf: [46, 96], rk: [45, 81], hip: [40, 64], sh: [40, 42], head: [40, 32], le: [31, 54], lh: [30, 63], re: [49, 54], rh: [50, 63] },
  run1: { lf: [34, 96], lk: [33, 82], rf: [48, 90], rk: [48, 79], hip: [40, 64], sh: [40, 42], head: [40, 32], le: [30, 51], lh: [26, 58], re: [50, 53], rh: [54, 61] },
  run2: { lf: [32, 90], lk: [32, 79], rf: [46, 96], rk: [47, 82], hip: [40, 64], sh: [40, 42], head: [40, 32], le: [30, 53], lh: [26, 61], re: [50, 51], rh: [54, 58] },
  gather: { lf: [35, 88], lk: [31, 76], rf: [46, 84], rk: [49, 72], hip: [40, 60], sh: [40, 38], head: [40, 28], le: [33, 30], lh: [37, 21], re: [47, 30], rh: [43, 21] },
  release: { lf: [36, 96], lk: [35, 82], rf: [48, 89], rk: [47, 78], hip: [40, 63], sh: [39, 41], head: [37, 31], le: [29, 49], lh: [22, 56], re: [46, 25], rh: [47, 9] },
  follow: { lf: [34, 96], lk: [35, 84], rf: [50, 93], rk: [48, 81], hip: [40, 65], sh: [39, 47], head: [38, 39], le: [48, 54], lh: [55, 61], re: [33, 58], rh: [28, 68] },
};
function bowlerSVG(P) {
  const o = 1.5, kit = TOK('kit'), skin = TOK('skin'), sl = [P.sh[0] - 7, P.sh[1] + 2], sr = [P.sh[0] + 7, P.sh[1] + 2];
  return gshadow(40, 14) + limb([P.hip, P.lk, P.lf], TROU, 7.5, o) + limb([P.hip, P.rk, P.rf], TROU, 7.5, o) + foot(P.lf, 0, o) + foot(P.rf, 0, o)
    + limb([[P.hip[0], P.hip[1] - 2], P.sh], kit, 16, o)
    + limb([sl, P.le, P.lh], kit, 5.2, o) + limb([sr, P.re, P.rh], kit, 5.2, o) + disc(P.lh, 2.4, skin, o) + disc(P.rh, 2.4, skin, o)
    + cap(P.head, o, true);
}
// fielders: ready in the deep, crouched close in, the keeper, the umpire and the helmeted silly point
function fielderSVG() {
  const o = 2.3, kit = TOK('kit'), skin = TOK('skin');
  return gshadow(30, 12) + limb([[30, 66], [22, 82], [22, 96]], TROU, 6.5, o) + limb([[30, 66], [38, 82], [38, 96]], TROU, 6.5, o) + foot([22, 96], -1, o) + foot([38, 96], 1, o)
    + limb([[30, 64], [30, 44]], kit, 13, o) + limb([[24, 46], [21, 56], [23, 70]], kit, 4.6, o) + limb([[36, 46], [39, 56], [37, 70]], kit, 4.6, o)
    + disc([23, 70], 2.2, skin, o) + disc([37, 70], 2.2, skin, o) + cap([30, 35], o);
}
function slipSVG() {
  const o = 2.3, kit = TOK('kit'), skin = TOK('skin');
  return gshadow(30, 13) + limb([[27, 74], [17, 84], [19, 96]], TROU, 6.5, o) + limb([[33, 74], [43, 84], [41, 96]], TROU, 6.5, o) + foot([19, 96], -1, o) + foot([41, 96], 1, o)
    + limb([[30, 74], [30, 56]], kit, 13, o) + limb([[25, 58], [22, 70], [27, 79]], kit, 4.6, o) + limb([[35, 58], [38, 70], [33, 79]], kit, 4.6, o)
    + disc([27, 79], 2.3, skin, o) + disc([33, 79], 2.3, skin, o) + cap([30, 48], o);
}
function keeperSVG() {
  const o = 2.3, kit = TOK('kit');
  return gshadow(30, 15) + limb([[26, 76], [15, 84], [17, 96]], TROU, 7, o) + limb([[15, 84], [17, 96]], PAD, 8.6, o) + limb([[34, 76], [45, 84], [43, 96]], TROU, 7, o) + limb([[45, 84], [43, 96]], PAD, 8.6, o)
    + limb([[30, 76], [30, 57]], kit, 14, o) + limb([[24, 60], [22, 72], [27, 80]], kit, 4.8, o) + limb([[36, 60], [38, 72], [33, 80]], kit, 4.8, o)
    + disc([26.5, 80], 3.6, TOK('gold'), o) + disc([33.5, 80], 3.6, TOK('gold'), o) + helmet([30, 49], 0, o);
}
function sillySVG() { // crouched low and close, facing the batter (to its right), hands low and ready
  const o = 2.4, kit = TOK('kit'), skin = TOK('skin');
  return gshadow(30, 15) + limb([[24, 70], [30, 82], [20, 96]], TROU, 7, o) + foot([20, 96], 1, o)
    + limb([[24, 68], [38, 58]], kit, 13, o)
    + limb([[34, 61], [38, 71], [45, 77]], kit, 4.6, o)
    + limb([[26, 70], [38, 80], [36, 96]], TROU, 7, o) + limb([[38, 81], [36, 95]], PAD, 8, o) + foot([36, 96], 1, o)
    + limb([[38, 61], [44, 70], [48, 77]], kit, 4.6, o) + disc([45, 78], 2.4, skin, o) + disc([48.5, 77.5], 2.4, skin, o)
    + helmet([44, 50], 1, o);
}
function umpireSVG() { // wide-brimmed hat, white coat, dark trousers, hands behind the back
  const o = 1.6, skin = TOK('skin');
  return gshadow(30, 12) + limb([[30, 64], [25, 80], [25, 96]], '#2A2F3A', 7, o) + limb([[30, 64], [35, 80], [35, 96]], '#2A2F3A', 7, o) + foot([25, 96], -1, o) + foot([35, 96], 1, o)
    + limb([[24, 46], [21, 56], [25, 64]], '#EDE4CF', 5, o) + limb([[36, 46], [39, 56], [35, 64]], '#EDE4CF', 5, o)
    + limb([[30, 66], [30, 44]], '#EDE4CF', 15, o) + `<path d="M30 45L30 60" stroke="${INK}" stroke-width=".9"/>`
    + disc([30, 35], 5.8, skin, o) + `<ellipse cx="30" cy="32.4" rx="12" ry="2.8" fill="${PAD}" stroke="${INK}" stroke-width="${o * 1.4}"/>`
    + shape('M24.6 32.4C24.8 24 35.2 24 35.4 32.4Z', PAD, o) + `<path d="M24.8 30.6H35.2" stroke="${INK}" stroke-width="1.6"/>`;
}
function buildFigures() {
  $('figdefs').innerHTML = [['f-field', fielderSVG()], ['f-slip', slipSVG()], ['f-keeper', keeperSVG()], ['f-silly', sillySVG()], ['f-umpire', umpireSVG()]]
    .map(([id, g]) => `<symbol id="${id}" viewBox="0 0 60 100">${g}</symbol>`).join('');
  $('batter').innerHTML = Object.entries(BAT_POSES).map(([k, P]) => `<g data-p="${k}">${batterSVG(P)}</g>`).join('');
  $('bowler').innerHTML = Object.entries(BOWL_POSES).map(([k, P]) => `<g data-p="${k}">${bowlerSVG(P)}</g>`).join('');
}
const setPose = (id, p) => { $(id).setAttribute('data-pose', p); };

// --- the ground's layout in world pixels; portrait and landscape use the same anchors from style.css ---
let worldW = 0, worldH = 0, G = null;
function groundGeo() {
  const W = world.clientWidth, H = world.clientHeight;
  const fk = parseFloat(ROOTCSS.getPropertyValue('--fk')) || .44;
  const fieldTop = H * (1 - fk), fieldH = H * fk;
  const boardH = Math.max(22, H * .034), boardTop = fieldTop - boardH;
  const standH = Math.max(44, H * (W > H ? .15 : .13)), standTop = boardTop - standH;
  const roofTop = standTop - Math.max(26, H * .07);
  const pav = W > H ? [W * .08, W * .34] : [W * .05, W * .47];
  return { W, H, fieldTop, fieldH, boardTop, standTop, roofTop, pav };
}
// the boundary rope is the curve drawn in #turf (viewBox 1000x300, "M-20 46 Q500 -14 1020 46")
const ropeY = (x) => { const t = clamp((x / G.W * 1000 + 20) / 1040, 0, 1); return G.fieldTop + G.fieldH * (46 - 120 * t * (1 - t)) / 300; };
function sizeWorld() {
  const W = window.innerWidth, H = window.innerHeight;
  if (W === worldW && (H === worldH || (H < worldH && kbOpen()))) return;
  worldW = W; worldH = H;
  document.documentElement.style.setProperty('--H', H + 'px');
  try { G = groundGeo(); drawScene(); buildCrowd(); drawCrowd(0); } catch { /* artwork is optional: the game runs without it */ }
}
// --vh is what you can see right now. When the keyboard opens it shrinks, body.kb turns on,
// and the ball screen squeezes so the question, the answer box and PLAY SHOT all stay above the keyboard.
let fullH = 0, fullW = 0;
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); };
function kbOpen() { const vv = window.visualViewport; return typing() && !!vv && fullH > 0 && vv.height < fullH * 0.8; }
function sizeViewport() {
  const vv = window.visualViewport, root = document.documentElement.style;
  const h = vv ? vv.height : window.innerHeight;
  if (window.innerWidth !== fullW) { fullW = window.innerWidth; fullH = 0; }
  if (!typing() || h > fullH) fullH = Math.max(h, window.innerHeight);
  root.setProperty('--vh', Math.round(h) + 'px');
  root.setProperty('--vvtop', Math.round(vv ? vv.offsetTop : 0) + 'px'); // iOS slides the page up under the keyboard; follow it
  document.body.classList.toggle('kb', kbOpen());
  if (kbOpen() && !$('ballScreen').hidden) $('app').scrollTop = 0; // keep the question in view
}
function fitCanvas(c, maxDpr) {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1); const W = c.clientWidth, H = c.clientHeight;
  c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr));
  const g = c.getContext('2d'); if (g) g.setTransform(dpr, 0, 0, dpr, 0, 0); return g;
}
// static scenery, drawn once per size: horizon glow, stars, moon, floodlights and beams, stands, pavilion
function drawScene() {
  const g = fitCanvas($('scene'), 2); if (!g) return; const { W, H } = G; artSeed = 26;
  const glowTop = G.roofTop - H * .16;
  const gl = g.createLinearGradient(0, glowTop, 0, G.boardTop);
  gl.addColorStop(0, 'rgba(217,107,67,0)'); gl.addColorStop(.62, 'rgba(217,107,67,.5)'); gl.addColorStop(1, 'rgba(217,107,67,.2)');
  g.fillStyle = gl; g.fillRect(0, glowTop, W, G.boardTop - glowTop);
  for (let i = 0; i < Math.round(W / 6); i++) { g.fillStyle = `rgba(250,245,232,${arand(.25, .8).toFixed(2)})`; const r = arand(.5, 1.3); g.fillRect(arand(0, W), arand(0, glowTop), r, r); }
  const mx = W * .78, my = Math.max(40, H * .1), mr = clamp(W * .045, 14, 30);
  g.fillStyle = TOK('paper'); g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
  g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(mx - mr * .45, my - mr * .2, mr * .92, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over';
  // floodlight towers and restrained beams behind the action
  const towers = W > H ? [W * .04, W * .96] : [W * .03, W * .97];
  const bankW = clamp(W * .08, 30, 70), bankH = bankW * .55, towerTop = Math.max(H * .05, G.roofTop - H * .3);
  for (const tx of towers) {
    const by = towerTop + bankH, dir = tx < W / 2 ? 1 : -1;
    g.fillStyle = 'rgba(255,244,214,.05)';
    g.beginPath(); g.moveTo(tx - bankW / 2, by); g.lineTo(tx + bankW / 2, by); g.lineTo(W / 2 + dir * W * .05, G.fieldTop + G.fieldH * .5); g.lineTo(W / 2 - dir * W * .32, G.fieldTop + G.fieldH * .5); g.closePath(); g.fill();
    g.strokeStyle = '#3B3352'; g.lineWidth = 1.5; g.beginPath();
    g.moveTo(tx - 7, G.standTop); g.lineTo(tx - 3, by); g.moveTo(tx + 7, G.standTop); g.lineTo(tx + 3, by);
    for (let y = G.standTop, k = 0; y > by; y -= 12, k++) { const w0 = 7 - 4 * (G.standTop - y) / (G.standTop - by); g.moveTo(tx - w0, y); g.lineTo(tx + w0, y - 12); }
    g.stroke();
    g.fillStyle = INK; g.fillRect(tx - bankW / 2, towerTop, bankW, bankH);
    g.fillStyle = '#FFF6D8'; const cols = 5, rows = 3;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { g.beginPath(); g.arc(tx - bankW / 2 + bankW * (i + .5) / cols, towerTop + bankH * (j + .5) / rows, bankW / cols * .32, 0, 7); g.fill(); }
  }
  // stand tiers across the ground
  const tiers = 6;
  for (let i = 0; i < tiers; i++) { g.fillStyle = i % 2 ? '#2A2142' : '#221A37'; const y0 = G.standTop + (G.boardTop - G.standTop) * i / tiers; g.fillRect(0, y0, W, (G.boardTop - G.standTop) / tiers + 1); }
  // the far stand's roof canopy, right of the pavilion
  const [p0, p1] = G.pav, cy = G.standTop - 6;
  g.fillStyle = '#382C52'; g.strokeStyle = INK; g.lineWidth = 2;
  g.beginPath(); g.moveTo(p1, cy - 4); g.lineTo(W + 4, cy - 16); g.lineTo(W + 4, cy - 6); g.lineTo(p1, cy + 4); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); for (let x = p1 + 30; x < W; x += 60) { g.moveTo(x, cy + 4 - (x - p1) * 12 / (W - p1)); g.lineTo(x, G.standTop + 4); } g.stroke();
  // the pavilion: balconies, arches, a terracotta pediment
  const fTop = G.roofTop + 12; const pw = p1 - p0;
  g.fillStyle = '#2E2346'; g.fillRect(p0, fTop, pw, G.boardTop - fTop); g.strokeStyle = INK; g.lineWidth = 2.5; g.strokeRect(p0, fTop, pw, G.boardTop - fTop);
  const levels = 3, lh = (G.boardTop - fTop - 6) / levels, bays = Math.max(4, Math.round(pw / 26));
  for (let l = 0; l < levels; l++) {
    const y0 = fTop + 6 + l * lh;
    for (let b = 0; b < bays; b++) {
      const x0 = p0 + 4 + b * (pw - 8) / bays, bw = (pw - 8) / bays - 4;
      g.fillStyle = 'rgba(242,184,75,.38)'; g.beginPath(); g.moveTo(x0, y0 + lh - 3); g.lineTo(x0, y0 + bw * .5); g.arc(x0 + bw / 2, y0 + bw * .5, bw / 2, Math.PI, 0); g.lineTo(x0 + bw, y0 + lh - 3); g.closePath(); g.fill();
    }
  }
  g.fillStyle = '#A8482C'; g.beginPath(); g.moveTo(p0 - 6, fTop); g.lineTo((p0 + p1) / 2, G.roofTop - 6); g.lineTo(p1 + 6, fTop); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = TOK('paper'); g.beginPath(); g.arc((p0 + p1) / 2, fTop - (fTop - G.roofTop + 6) * .45, Math.min(9, pw * .05), 0, 7); g.fill(); g.stroke();
}
// --- the crowd: batched spectators, balcony rails, pennants and the odd camera flash, stepped at 11 frames a second ---
let CROWD = [], RAILS = [], FLAGS = [], crowdTop = 0;
const cheer = { x: 0, amp: 0, until: 0, len: 1 };
function cheerAt(x, amp, ms) { Object.assign(cheer, { x, amp, until: performance.now() + ms, len: ms }); }
function buildCrowd() {
  const c = $('crowd'); crowdTop = Math.max(0, G.roofTop - 22);
  c.style.top = crowdTop + 'px'; c.style.height = Math.max(10, G.boardTop - crowdTop) + 'px';
  fitCanvas(c, 1.5);
  artSeed = 7; CROWD = []; RAILS = []; FLAGS = [];
  const shirts = [TOK('cherry'), TOK('gold'), TOK('paper'), '#2F6F9F', '#3F8A5A', TOK('glow'), '#7A4E9C', '#E9DFC8'];
  const skins = ['#A8673F', '#7A4A2C', '#C68A5E', '#8B5A3A', '#D9A57A'];
  const [p0, p1] = G.pav; const rows = Math.max(4, Math.round((G.boardTop - G.standTop) / 10));
  const add = (x, y, s) => CROWD.push({ x, y: y - crowdTop, s, shirt: apick(shirts), skin: apick(skins), ph: Math.floor(arand(0, 23)) });
  for (let r = 0; r < rows; r++) {
    const y = G.standTop + (r + 1) * ((G.boardTop - G.standTop) / (rows + .25)), s = 2 + r * .28;
    for (let x = arand(0, s * 2); x < G.W; x += s * arand(2.3, 3.1)) { if (x > p0 - 2 && x < p1 + 2) continue; if (arand() < .07) continue; add(x, y, s); }
  }
  const fTop = G.roofTop + 12, lh = (G.boardTop - fTop - 6) / 3;
  for (let l = 0; l < 3; l++) {
    const y = fTop + 6 + (l + 1) * lh - 4, s = 2 + l * .3; RAILS.push(y - crowdTop - s * .2);
    for (let x = p0 + 6 + arand(0, 4); x < p1 - 6; x += s * arand(2.6, 4.2)) if (arand() > .2) add(x, y, s);
  }
  for (let x = p0 + 10; x < p1 - 6; x += Math.max(26, (p1 - p0) / 6)) FLAGS.push({ x, y: fTop - crowdTop, col: apick([TOK('cherry'), TOK('gold'), TOK('paper')]), ph: Math.floor(arand(0, 4)) });
  for (let x = p1 + 40; x < G.W - 10; x += 70) FLAGS.push({ x, y: G.standTop - 10 - (x - p1) * 12 / (G.W - p1) - crowdTop, col: apick([TOK('cherry'), TOK('gold'), '#2F6F9F']), ph: Math.floor(arand(0, 4)) });
}
const WAVE = [0, 1.2, 2, 1.2];
function drawCrowd(t) {
  const c = $('crowd'); const g = c.getContext('2d'); if (!g || !G) return;
  const W = G.W, Hc = c.clientHeight; g.clearRect(0, 0, W, Hc);
  const frame = still() ? 0 : Math.floor(t * 11); const now = performance.now();
  const amp = now < cheer.until ? cheer.amp * Math.min(1, (cheer.until - now) / (cheer.len * .5)) : 0;
  const bodies = new Map(), heads = new Map(), arms = new Map();
  const path = (m, k) => { let p = m.get(k); if (!p) { p = new Path2D(); m.set(k, p); } return p; };
  for (const p of CROWD) {
    const e = amp ? amp * Math.exp(-(((p.x - cheer.x) / (W * .22)) ** 2)) : 0;
    let bob = 0;
    if (e > .12) bob = (frame + p.ph) & 1 ? -p.s * (.5 + e) : 0;
    else if ((frame + p.ph) % 29 === 0) bob = -p.s * .3;
    const y = p.y + bob, s = p.s;
    path(bodies, p.shirt).rect(p.x - s * .8, y - s * 1.4, s * 1.6, s * 1.4);
    const h = path(heads, p.skin); h.moveTo(p.x + s * .6, y - s * 1.95); h.arc(p.x, y - s * 1.95, s * .6, 0, 6.3);
    if (e > .35) { const a = path(arms, p.skin); a.moveTo(p.x - s * .7, y - s * 1.2); a.lineTo(p.x - s * 1.1, y - s * 2.8); a.moveTo(p.x + s * .7, y - s * 1.2); a.lineTo(p.x + s * 1.1, y - s * 2.8); }
  }
  for (const [col, p] of bodies) { g.fillStyle = col; g.fill(p); }
  for (const [col, p] of heads) { g.fillStyle = col; g.fill(p); }
  g.lineWidth = 1.2; for (const [col, p] of arms) { g.strokeStyle = col; g.stroke(p); }
  g.strokeStyle = '#E9DFC8'; g.lineWidth = 1.5; g.beginPath(); for (const y of RAILS) { g.moveTo(G.pav[0] + 3, y); g.lineTo(G.pav[1] - 3, y); } g.stroke();
  g.strokeStyle = INK; g.lineWidth = 1.2;
  for (const f of FLAGS) {
    const w = still() ? 0 : WAVE[(frame + f.ph) % 4];
    g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(f.x, f.y - 14); g.stroke();
    g.fillStyle = f.col; g.beginPath(); g.moveTo(f.x, f.y - 14); g.lineTo(f.x + 11, f.y - 11 + w); g.lineTo(f.x, f.y - 8); g.closePath(); g.fill(); g.stroke();
  }
  if (still() || !CROWD.length) return;
  // camera flashes: tiny and brief, more of them where the crowd is cheering
  const n = (arand() < .3 ? 1 : 0) + Math.round(amp * 4 * arand());
  g.fillStyle = '#FFFDF2';
  for (let k = 0; k < n; k++) {
    const p = amp && k ? CROWD.reduce((b, q) => (Math.abs(q.x - cheer.x - arand(-W * .2, W * .2)) < Math.abs(b.x - cheer.x) ? q : b), apick(CROWD)) : apick(CROWD);
    const x = p.x, y = p.y - p.s * 2; g.fillRect(x - 3, y - .5, 6, 1); g.fillRect(x - .5, y - 3, 1, 6); g.beginPath(); g.arc(x, y, 1.3, 0, 7); g.fill();
  }
}
let lastCrowd = 0;
function crowdLoop(now) {
  if (!document.hidden && !still() && G && now - lastCrowd >= 1000 / 11) { lastCrowd = now; try { drawCrowd(now / 1000); } catch { G = null; } }
  requestAnimationFrame(crowdLoop);
}
requestAnimationFrame(crowdLoop);

// --- one delivery and the shot it earns. The outcome is already locked; this only draws it. ---
const anims = [];
let skipFlight = null, flightTok = 0;
function anim(el, frames, opts) { const a = el.animate(frames, { fill: 'forwards', ...opts }); anims.push(a); return a.finished.catch(() => {}); }
function wait(ms) { return new Promise((r) => { const t = setTimeout(r, ms); anims.push({ cancel: () => { clearTimeout(t); r(); }, finish: () => { clearTimeout(t); r(); } }); }); }
const later = (ms, fn) => { const t = setTimeout(fn, ms); anims.push({ cancel: () => clearTimeout(t) }); };
// elapsed-time tween on requestAnimationFrame; cancelling resolves it so nothing waits forever
function tween(ms, fn) {
  return new Promise((res) => {
    let raf = 0; const t0 = performance.now();
    anims.push({ cancel: () => { cancelAnimationFrame(raf); res(); } });
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); fn(k); if (k < 1) raf = requestAnimationFrame(step); else res(); };
    raf = requestAnimationFrame(step);
  });
}
const local = (el) => { const r = el.getBoundingClientRect(), w = world.getBoundingClientRect(); return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height }; };
const feet = (el, ax = .5) => { const r = local(el); return { x: r.x + r.w * ax, y: r.y + r.h * .96, w: r.w, h: r.h }; };
const center = (el) => { const r = local(el); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
// the ball is drawn at its ground point lifted by its height; the shadow stays on the ground
let trailPts = [];
function placeBall(x, y, z, shadow = true) {
  const near = clamp((y - G.fieldTop) / G.fieldH, 0, 1), k = .7 + near * .7 + Math.min(1.2, z / G.H * 1.6);
  ballEl.style.transform = `translate(${x}px, ${y - z}px) scale(${k.toFixed(3)})`;
  shadowEl.style.opacity = shadow ? String(clamp(.5 - z / G.H, .15, .5)) : '0';
  shadowEl.style.transform = `translate(${x}px, ${y}px) scale(${(.7 + near * .7).toFixed(3)})`;
  const last = trailPts[trailPts.length - 1];
  if (!last || Math.hypot(last.x - x, last.y - (y - z)) > 9) { trailPts.push({ x, y: y - z }); drawTrailDot(x, y - z); }
}
function drawTrailDot(x, y) { const g = $('trail').getContext('2d'); if (!g) return; g.fillStyle = 'rgba(246,239,224,.85)'; g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
function clearTrail() { trailPts = []; const c = $('trail'); if (c.width !== c.clientWidth || c.height !== c.clientHeight) { c.width = c.clientWidth; c.height = c.clientHeight; } const g = c.getContext('2d'); if (g) g.clearRect(0, 0, c.width, c.height); }
const easeOut = (k) => 1 - (1 - k) ** 2.2;
// fly from a to b on the ground with a lift that peaks at `peak` px
function fly(a, b, peak, ms, ease = easeOut, opts = {}) {
  return tween(ms, (k) => {
    const e = ease(k); const x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e;
    const z = (a.z || 0) * (1 - e) + (b.z || 0) * e + peak * 4 * e * (1 - e);
    placeBall(x, y, z, !(opts.shadowUntil && y < opts.shadowUntil));
  });
}
// the fielder nearest the ball sets off after it, in stepped frames
function chase(target, share = .55, ms = 900) {
  let best = null, bd = 1e9;
  for (const f of document.querySelectorAll('.field .fielder')) { const p = feet(f); const d = Math.hypot(p.x - target.x, p.y - target.y); if (d < bd) { bd = d; best = f; } }
  if (!best) return null; const p = feet(best);
  anim(best, [{ transform: 'translate(0,0)' }, { transform: `translate(${(target.x - p.x) * share}px, ${(target.y - p.y) * share}px) rotate(${target.x > p.x ? 6 : -6}deg)` }], { duration: ms, easing: `steps(${Math.round(ms / 91)}, end)` });
  return best;
}
async function runUp(tok) {
  const bw = $('bowler'); const start = G.fieldH * .5; const n = 7;
  for (let i = 0; i <= n; i++) {
    if (tok !== flightTok) return;
    setPose('bowler', i === n ? 'gather' : i % 2 ? 'run2' : 'run1');
    bw.style.transform = `translateY(${(start * (1 - i / n)).toFixed(1)}px)`;
    await wait(i === n ? 150 : 91);
  }
  setPose('bowler', 'release'); bw.style.transform = '';
}
// a drawing error must never stop the score from showing
async function deliver(runs, kind) { try { await deliverArt(runs, kind); } catch { /* the animation is decoration */ } }
async function deliverArt(runs, kind) {
  if (!G) { SFX.shot(runs); return; }
  if (still()) { setPose('batter', kind === 'leave' ? 'leave' : runs ? 'swing' : 'defend'); SFX.shot(runs); return; } // reduced motion: the pose, no flight
  const tok = ++flightTok; const ok = () => tok === flightTok;
  clearTrail();
  await runUp(tok); if (!ok()) return;
  later(260, () => setPose('bowler', 'follow'));
  const bw = feet($('bowler')), bt = feet($('batter'), .47);
  const rel = { x: bw.x + bw.w * .08, y: bw.y - 2, z: bw.h * .88 };
  const contact = { x: bt.x - bt.w * .14, y: bt.y + 2, z: bt.h * .18 };
  const bounce = { x: rel.x + (contact.x - rel.x) * .8, y: rel.y + (contact.y - rel.y) * .8, z: 0 };
  ballEl.style.opacity = 1;
  await fly(rel, bounce, 0, 380, (k) => k); if (!ok()) return;
  await fly(bounce, contact, 6, 150, (k) => k); if (!ok()) return;
  if (kind === 'leave') { // shoulder arms: the ball carries past the bat to the keeper
    setPose('batter', 'leave');
    const kp = feet(document.querySelector('.keeper'));
    await fly(contact, { x: kp.x, y: kp.y, z: kp.h * .3 }, 4, 260, (k) => k); if (!ok()) return;
    await wait(700); return;
  }
  if (runs === 0) { // a defensive dot: dead bat, the ball drops close
    setPose('batter', 'defend');
    await fly(contact, { x: contact.x - bt.w * .25, y: contact.y + G.fieldH * .04, z: 0 }, 3, 420); if (!ok()) return;
    await wait(600); return;
  }
  setPose('batter', 'swing');
  SFX.shot(runs); // the one cue for this delivery, at bat contact
  const sq = local(document.querySelector('.square'));
  const side = runs === 4 ? (arand() < .7 ? -1 : 1) : arand() < .5 ? -1 : 1;
  const sp = document.querySelector('.sillyp');
  if (runs <= 2) anim(sp, [{ transform: 'none' }, { transform: 'translate(-2px,2px) rotate(-10deg)' }, { transform: 'none' }], { duration: 540, easing: 'steps(5, end)' });
  if (runs === 6) {
    const tx = G.W * (.5 + side * arand(.12, .34)), land = { x: tx, y: G.standTop + (G.boardTop - G.standTop) * .45, z: 0 };
    await fly(contact, land, G.H * .42, 1700, (k) => k, { shadowUntil: ropeY(tx) }); if (!ok()) return;
    ballEl.style.opacity = 0; cheerAt(tx, 1, 2600); celebrate(6); await wait(1100); return;
  }
  let target, peak, ms;
  if (runs === 1) { target = { x: contact.x - sq.w * .14, y: contact.y + G.fieldH * .12 }; peak = 4; ms = 750; }
  else if (runs === 2) { target = { x: contact.x + side * sq.w * .28, y: contact.y + G.fieldH * .2 }; peak = 8; ms = 950; }
  else if (runs === 3) { target = { x: G.W * (.5 + side * .38), y: contact.y + G.fieldH * .42 }; peak = 16; ms = 1150; }
  else { const x = G.W * (.5 + side * (runs === 4 ? .4 : .34)); target = { x, y: ropeY(x) + (runs === 5 ? G.fieldH * .09 : 2) }; peak = runs === 4 ? 0 : 38; ms = runs === 4 ? 1050 : 1150; }
  chase(target, runs >= 4 ? .5 : .6, ms);
  if (runs === 4) { // a low, racing ball: one skip off the turf, then it runs to the rope
    const hop = { x: contact.x + (target.x - contact.x) * .22, y: contact.y + (target.y - contact.y) * .22, z: 0 };
    await fly(contact, hop, 10, 220, (k) => k); if (!ok()) return;
    await fly(hop, target, 2, ms - 220, (k) => 1 - (1 - k) ** 1.4); if (!ok()) return;
  } else { await fly(contact, target, peak, ms); if (!ok()) return; }
  if (runs === 5) { // the deep chase, then the throw back to the keeper
    const f = chase(target, .95, 500); await wait(520); if (!ok()) return;
    const kp = feet(document.querySelector('.keeper'));
    await fly({ ...target, z: f ? feet(f).h * .5 : 10 }, { x: kp.x, y: kp.y, z: kp.h * .3 }, 30, 700, (k) => k); if (!ok()) return;
  }
  if (runs >= 4) cheerAt(target.x, runs === 5 ? .7 : .85, 2000); celebrate(runs);
  await wait(runs >= 4 ? 900 : 650);
}
function resetGround() {
  flightTok++; SFX.stopAll();
  anims.splice(0).forEach((a) => a.cancel());
  document.querySelectorAll('#world *').forEach((el) => el.getAnimations && el.getAnimations().forEach((a) => { if (!(window.CSSAnimation && a instanceof CSSAnimation)) a.cancel(); }));
  ballEl.style.opacity = 0; shadowEl.style.opacity = 0; clearTrail();
  setPose('batter', 'stance'); setPose('bowler', 'stand'); $('bowler').style.transform = '';
  document.querySelectorAll('.sulk').forEach((e) => e.classList.remove('sulk'));
}

// ---------- celebrations: printed confetti for boundaries; a six lights up the stand it lands in ----------
const FX = { parts: [], running: false };
function fxLoop() {
  const c = $('fx'); const g = c.getContext('2d');
  if (c.width !== innerWidth) { c.width = innerWidth; c.height = innerHeight; }
  g.clearRect(0, 0, c.width, c.height);
  FX.parts = FX.parts.filter((p) => p.life > 0);
  for (const p of FX.parts) {
    p.vy += p.grav; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.life--; p.rot += p.spin;
    g.globalAlpha = Math.min(1, p.life / 30); g.fillStyle = p.color;
    g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-4, -2, 8, 4); g.restore();
  }
  g.globalAlpha = 1;
  if (FX.parts.length) requestAnimationFrame(fxLoop); else FX.running = false;
}
function fxStart() { if (!FX.running) { FX.running = true; requestAnimationFrame(fxLoop); } }
const FXC = () => [TOK('gold'), TOK('cherry'), TOK('paper'), TOK('r4'), TOK('r3')];
function confetti(n) {
  if (still()) return; const cols = FXC();
  for (let i = 0; i < n; i++) { const left = i % 2 === 0;
    FX.parts.push({ x: left ? 0 : innerWidth, y: innerHeight * arand(.5, .8), vx: (left ? 1 : -1) * arand(4, 11), vy: -arand(6, 13), grav: .22, drag: .985, life: arand(110, 170), color: apick(cols), rot: arand(0, 7), spin: arand(-.3, .3) }); }
  fxStart();
}
// no full-screen fireworks: the stand reacts where the ball came down
function fireworks() { if (!still() && G) cheerAt(G.W / 2, 1, 2400); }
let celebrated = false;
function celebrate(runs) {
  if (runs < 4) return; celebrated = true;
  setPose('batter', 'celebrate'); later(1600, () => setPose('batter', 'stance'));
  document.querySelectorAll('.field .fielder').forEach((f) => { f.classList.add('sulk'); later(1600, () => f.classList.remove('sulk')); });
  confetti(runs === 6 ? 110 : runs === 5 ? 80 : 60);
}
try { buildFigures(); } catch { /* figures are decoration */ }
// ---------- How to Play: the rules of the over in front of you ----------
// The version comes from the active attempt (a daily's v, a practice or challenge pack's pv). Outside a game it comes
// from meta.json, which says from which date the Daily Over uses rules v2.
const dailyRulesFor = (date) => (META && META.v2 && date >= META.v2.firstDate ? 2 : 1);
const RULE_DETAILS = {
  2: ['Every correct answer scores at least <b>2 runs</b> on an easy ball and <b>3 runs</b> on a medium or hard one.',
    'Rarer scores more: fewer matches in the question\'s setting, a less famous name and a shorter career all count. A six needs one of the rarest answers.',
    'The over runs very easy, easy, medium, easy, medium, hard, with <b>25 to 40 seconds</b> a ball.'],
  1: ['Correct answers score <b>1 to 6 runs</b> by how few matches the player had in the question\'s setting, so a <b>single</b> is possible.',
    'A correct name most fans would not know scores a six.',
    'You get <b>20 seconds</b> a ball.'],
};
// practice pack versions 2 and 3 are both scored with rules v2 (3 = packs from the newer question selector)
const rulesOf = (pv) => (pv >= 2 ? 2 : 1);
const ruleName = (v) => (v === 2 ? 'current rules' : 'classic rules');
const details = (v, open) => `<details class="rules-more"${open ? ' open' : ''}><summary>Scoring details (${ruleName(v)})</summary><ul>${RULE_DETAILS[v].map((x) => `<li>${x}</li>`).join('')}</ul></details>`;
function renderHelp() {
  const base = `<ol class="rules"><li><b>Six balls</b>, one question each, like <i>"Name an Indian player who has played for CSK."</i></li>
    <li>Type <b>any</b> player who fits. Nicknames and small typos are fine: <i>SKY</i>, <i>ABD</i>, <i>Mahi</i>.</li>
    <li><b>Rarer correct names score more</b>, up to a six. A miss (wrong name, unknown name, leave or time up) is a dot: no wickets.</li>
    <li>After each ball you see only your runs. Every answer comes in the scorecard after ball 6.</li></ol>`;
  const inGame = !$('scorebug').hidden && S.balls && S.balls.length;
  let more;
  if (inGame) {
    const v = rulesOf(S.mode === 'daily' ? S.v || 1 : S.pv || S.v || 1);
    const what = S.mode === 'daily' ? `Daily Over #${S.no}` : S.mode === 'challenge' ? 'this challenge' : 'this practice over';
    more = `<p class="rules-for">Rules for ${what}: <b>${ruleName(v)}</b>.</p>${details(v)}`;
  } else {
    const dv = META ? dailyRulesFor(todayStr()) : 2, pv = META ? rulesOf(PV()) : 2;
    more = dv === pv ? details(dv) : `<p class="rules-for">Today's Daily Over #${META ? dayNo(todayStr()) : ''} uses the <b>${ruleName(dv)}</b>; Practice Nets use the <b>${ruleName(pv)}</b>.</p>${details(dv)}${details(pv)}`;
  }
  $('howtoBody').innerHTML = base + more;
}

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  $('scorebug').hidden = id === 'home';
  store.set('view', id === 'home' ? 'home' : 'play');
  if ($('howto').open) renderHelp(); // the rules follow the game that just started (e.g. a challenge link on a first visit)
}
const dayNo = (d) => Math.floor((new Date(d) - new Date(META.start)) / 864e5) + 1;
function renderHome() {
  const done = store.get('daily:' + todayStr(), null);
  const k = dayNo(todayStr());
  $('playDaily').textContent = done && done.length === 6 ? `SEE TODAY'S SCORECARD · #${k}` : done && done.length ? `RESUME TODAY'S OVER · #${k}` : `PLAY TODAY'S OVER · #${k}`;
  $('homeMeta').textContent = 'A new over every day at midnight. Can you score 36?';
  show('home');
}
function renderTrack(el, picks, now, just = -1) {
  el.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const li = document.createElement('li');
    if (i < picks.length) { li.className = 'r' + picks[i].runs + (i === just ? ' just' : ''); li.textContent = picks[i].runs || '•'; }
    else if (i === now) li.className = 'now';
    el.appendChild(li);
  }
}
const total = () => S.picks.reduce((s, p) => s + p.runs, 0);
function renderBug(hidePending) {
  $('bugMode').textContent = S.mode === 'daily' ? 'DAILY OVER' : S.mode === 'challenge' ? 'CHALLENGE' : 'PRACTICE NETS';
  $('bugNo').textContent = S.mode === 'daily' ? '#' + S.no : S.mode === 'challenge' ? 'vs ' + S.no : 'Over ' + S.no;
  const shown = hidePending ? S.picks.slice(0, -1) : S.picks;
  const just = !hidePending && S.stage === 'feedback' ? S.picks.length - 1 : -1; // the just-played ball stays lit until NEXT BALL
  renderTrack($('overTrack'), shown, just >= 0 ? -1 : hidePending ? S.idx - 1 : S.idx, just); // on the score screen the just-played ball is the only lit chip
  $('total').textContent = shown.reduce((s, p) => s + p.runs, 0);
}

// ---------- the attempt: saved after every step, so a refresh lands on the same stage ----------
// Daily: 'daily:DATE' keeps the picks (the old shape plus typed/kind), 'dailyStage:DATE' the stage and the ball's deadline.
// Practice and challenge: one 'attempt' record. Stages: ball -> feedback -> (next ball ...) -> done.
const pickRec = ({ p, runs, m, typed, kind }) => ({ p, runs, m, typed, kind });
function saveAttempt() {
  const picks = S.picks.map(pickRec);
  store.set('lastMode', S.mode);
  if (S.mode === 'daily') {
    store.set('daily:' + S.date, picks);
    store.set('dailyStage:' + S.date, { stage: S.stage, deadline: S.deadline || null });
    store.set('dailyCurrent', S.stage === 'done' ? null : S.date);
  } else store.set('attempt', { mode: S.mode, no: S.no, pack: S.pack, over: S.over, pv: S.pv || 1, chId: S.chId || null, picks, stage: S.stage, deadline: S.deadline || null });
}
function resumeAt(picks, stage, deadline) {
  S.picks = picks.map((p) => ({ ...p })); S.idx = S.picks.length;
  if (S.idx >= 6 && stage !== 'feedback') return renderEnd(false);
  if (stage === 'feedback' && S.idx > 0) return renderFeedback();
  renderBall(stage === 'ball' ? deadline : null);
}

// ---------- play ----------
async function startDaily() {
  // an over started before midnight stays that day's over (and that day's rules) until it is finished
  const cur = store.get('dailyCurrent', null);
  const open = cur && (store.get('daily:' + cur, []).length < 6 || (store.get('dailyStage:' + cur, {}) || {}).stage === 'feedback');
  const date = open && cur !== todayStr() && new Date(todayStr()) - new Date(cur) <= 864e5 ? cur : todayStr();
  const o = await loadDaily(date);
  Object.assign(S, { mode: 'daily', no: o.no, date: o.date, v: o.v || 1, balls: o.balls, pack: null, over: null, pv: null, chId: null, deadline: null });
  const st = store.get('dailyStage:' + o.date, {}) || {};
  resumeAt(store.get('daily:' + o.date, []), st.stage, st.deadline);
}
// practice pack versions: 1 classic, 2 rules v2, 3 rules v2 packs from the newer selector (only once meta.json has v3)
const PV = () => (META.v3 ? 3 : META.v2 ? 2 : 1);
const practiceDir = (pv) => (pv === 3 ? (META.v3 && META.v3.practiceDir) || 'practice3' : pv === 2 ? META.v2.practiceDir : 'practice');
const practicePacks = (pv) => (pv === 3 ? META.v3.practicePacks : pv === 2 ? META.v2.practicePacks : META.practicePacks);
let practicePack = null, packNo = -1, left = [];
async function startPractice(fresh = false) {
  const a = store.get('attempt', null);
  if (!fresh && a && a.mode === 'practice' && a.stage !== 'done') return resumePractice(a);
  const pv = PV(); const packs = practicePacks(pv);
  if (!practicePack || practicePack.pv !== pv || !left.length) { packNo = Math.floor(Math.random() * packs); practicePack = { pv, overs: await getJSON(`data/${practiceDir(pv)}/${packNo}.json`) }; left = practicePack.overs.map((_, i) => i); }
  const over = left.splice(Math.floor(Math.random() * left.length), 1)[0];
  const n = store.get('practiceCount', 0) + 1; store.set('practiceCount', n);
  Object.assign(S, { mode: 'practice', no: n, v: pv, pv, balls: practicePack.overs[over], picks: [], idx: 0, pack: packNo, over, chId: null, deadline: null });
  renderBall();
}
async function resumePractice(a) {
  const overs = await getJSON(`data/${practiceDir(a.pv)}/${a.pack}.json`);
  Object.assign(S, { mode: a.mode, no: a.no, v: a.pv, pv: a.pv, balls: overs[a.over], pack: a.pack, over: a.over, chId: a.chId, deadline: null });
  resumeAt(a.picks, a.stage, a.deadline);
}
const LEGACY_SECONDS = 20; // rules v1 overs keep their 20-second clock
function renderBall(deadline = null) {
  resetGround();
  const b = S.balls[S.idx];
  const secs = b.t || LEGACY_SECONDS;
  S.stage = 'ball';
  S.deadline = deadline || Date.now() + secs * 1000; // a restored ball keeps its original deadline: refreshing never adds time
  renderBug();
  $('ballNo').textContent = `Ball ${S.idx + 1} of 6`;
  $('ballLevel').textContent = b.level || '';
  $('question').textContent = b.q;
  $('answer').value = ''; hint('');
  show('ballScreen');
  saveAttempt();
  setTimeout(() => { if (S.stage === 'ball' && !$('ballScreen').hidden) $('answer').focus(); }, 60);
  startTimer(secs);
}
function hint(msg) { const h = $('answerHint'); h.textContent = msg || ''; h.hidden = !msg; }
// The clock runs on the wall clock, so a background tab or a refresh still counts. It waits only while a popup covers the ball.
let timerRaf = 0, lastTick = 0, lastSave = 0;
function startTimer(secs) {
  stopTimer(); lastTick = secs + 1;
  const bar = $('timerBar'), num = $('timerNum'), box = $('timer');
  let prev = performance.now();
  const step = (now) => {
    if (document.querySelector('dialog[open]')) { S.deadline += now - prev; if (now - lastSave > 1000) { lastSave = now; saveAttempt(); } }
    prev = now;
    const left = Math.max(0, (S.deadline - Date.now()) / 1000);
    bar.style.transform = `scaleX(${Math.min(1, left / secs)})`; const s = Math.ceil(left); num.textContent = s;
    box.classList.toggle('hurry', left <= 5);
    if (s !== lastTick) lastTick = s;
    if (left <= 0) { timerRaf = 0; const v = $('answer').value; return play(v.trim() ? v : null, true); }
    timerRaf = requestAnimationFrame(step);
  };
  timerRaf = requestAnimationFrame(step);
}
function stopTimer() { if (timerRaf) cancelAnimationFrame(timerRaf); timerRaf = 0; }

// One shared transition for every outcome: a valid player, a wrong one, an unknown name, a leave and a timeout.
// It runs once per ball: a second Enter, tap or a timeout racing a submit finds the stage already moved on.
let locking = false, nav = 0;
async function play(text, timeUp = false) {
  const b = S.balls[S.idx];
  if (!b || S.stage !== 'ball' || locking || $('ballScreen').hidden) return;
  const typed = text == null ? '' : String(text).slice(0, 60).trim();
  let p = null, fuzzy = false, kind;
  if (!typed) kind = timeUp ? 'timeout' : 'leave';
  else {
    const r = resolveName(typed, b);
    if (r && r.ambiguous && !timeUp) { hint(r.error); $('answer').focus(); return; } // not an answer yet: ask for the full name
    if (!r || r.error) kind = 'unknown';
    else { p = r.i; fuzzy = r.fuzzy; kind = b.answers.some((a) => a[0] === p) ? 'hit' : 'wrong'; }
  }
  locking = true; stopTimer();
  const hit = p == null ? null : b.answers.find((a) => a[0] === p);
  const res = { p, runs: hit ? hit[1] : 0, m: hit ? hit[2] : null, typed, kind, fuzzy };
  S.picks.push(res); S.idx++; S.stage = 'feedback'; S.deadline = null;
  saveAttempt(); // committed: a refresh from here shows this score, never a replay
  const inp = $('answer'); inp.value = ''; inp.blur(); hint('');
  renderBug(true);
  show('flightScreen');
  celebrated = false;
  const mine = nav;
  try { await Promise.race([deliver(res.runs, kind), new Promise((r) => (skipFlight = r))]); } finally { skipFlight = null; resetGround(); locking = false; }
  if (mine !== nav) return; // the player went home during the flight
  if (!celebrated && res.runs >= 4) { if (res.runs === 6) fireworks(5); confetti(80); } // flight was skipped
  renderFeedback();
}
// Score only: the badge, the runs and one button. No names, no answers, nothing to expand.
let feedbackAt = 0;
function renderFeedback() {
  const r = S.picks[S.picks.length - 1];
  S.stage = 'feedback';
  renderBug();
  $('slip').className = 'slip r' + r.runs + 'x' + (r.runs ? '' : ' zero');
  $('runsWord').textContent = r.kind === 'leave' ? 'SHOULDER ARMS' : WORD[r.runs];
  $('runsSub').textContent = r.runs ? `+${r.runs} ${r.runs === 1 ? 'RUN' : 'RUNS'}` : '0 RUNS';
  $('nextBtn').textContent = S.picks.length >= 6 ? 'VIEW SCORECARD' : 'NEXT BALL';
  feedbackAt = performance.now();
  show('resultScreen');
}
function next(fromKey = false) {
  if (S.stage !== 'feedback') return;
  if (fromKey && performance.now() - feedbackAt < 350) return; // the Enter that played the shot must not also skip its score
  if (S.picks.length >= 6) renderEnd(true); else renderBall();
}

// ---------- the completed scorecard: only after six locked balls of this attempt ----------
let WHY = null;
const loadWhy = async () => (WHY = WHY || (await getJSON('data/why.json').catch(() => ({}))));
const matches = (n) => `${n} ${n === 1 ? 'match' : 'matches'}`;
// what the match count means for this ball: a joint count is matches in the combined setting; independent clues are counted apart, never summed
function factLine(b, a) {
  if (b.rel === 'joint') return `${matches(a[2])} played in this question's setting`; // the setting of both clues (e.g. ODIs for Sri Lanka), not matches where an achievement happened
  if (b.rel === 'indep' && a.length >= 5) return `clue one in ${matches(a[3])}, clue two in ${matches(a[4])}`;
  return `rarity count ${a[2]}`;
}
const famous = (b) => b.answers.filter((a) => FAME[a[0]] >= 40);
function renderEnd(fresh = true) {
  if (S.picks.length < 6) return;
  S.idx = 6; S.stage = 'done'; renderBug(); saveAttempt();
  const t = total(); const correct = S.picks.filter((p) => p.runs > 0).length; const bound = S.picks.filter((p) => p.runs === 4 || p.runs === 6).length;
  $('endKicker').textContent = S.mode === 'daily' ? `END OF DAILY OVER #${S.no}` : S.mode === 'challenge' ? `${String(S.no).toUpperCase()}'S CHALLENGE` : `END OF PRACTICE OVER ${S.no}`;
  $('endTotal').textContent = t;
  $('endCorrect').textContent = `${correct}/6 correct · ${bound} ${bound === 1 ? 'boundary' : 'boundaries'}`;
  $('endVerdict').textContent = t >= 30 ? 'Encyclopaedia. Statsguru would be proud.' : t >= 21 ? 'Proper cricket brain.' : t >= 12 ? 'Solid knock.' : t >= 6 ? 'Got a start. Come back tomorrow.' : 'Rough day at the crease.';
  renderTrack($('endTrack'), S.picks, -1);
  renderReview();
  $('againBtn').innerHTML = S.mode === 'daily' ? 'PRACTICE NETS <small>unlimited overs</small>' : 'NEXT PRACTICE OVER';
  $('nextOver').textContent = S.mode === 'daily' ? 'A new over drops at midnight.' : '';
  if (S.mode === 'daily' && fresh) saveStats(t);
  const card = $('onlineCard'); card.hidden = true;
  $('challengeBtn').innerHTML = S.mode === 'daily' ? 'FRIENDS LEAGUE <small>see how your mates scored today</small>' : S.mode === 'challenge' ? 'SEND TO MORE FRIENDS <small>same over, same six balls</small>' : 'CHALLENGE A FRIEND <small>they bat the same over</small>';
  show('endScreen');
  $('app').scrollTop = 0;
  if (S.mode === 'daily') postDaily(card);
  else if (S.mode === 'challenge' && !store.get('ch:' + S.chId, false)) postChallenge(card);
}
function reasonFor(b, r, hit) {
  const name = r.p != null ? PLAYERS[r.p][0] : null;
  if (r.kind === 'leave') return 'Left alone: shoulder arms, 0 runs.';
  if (r.kind == null && r.p == null) return 'No shot played: dot ball.';
  if (r.kind === 'timeout') return 'Time ran out: dot ball.';
  if (r.kind === 'unknown') return "We couldn't match that name to one player: dot ball.";
  if (!hit) return `${esc(name)} doesn't fit this question: dot ball.`;
  return `Correct: ${factLine(b, hit)}.`;
}
function renderReview() {
  const why = WHY || {};
  $('recap').innerHTML = S.balls.map((b, i) => {
    const r = S.picks[i]; const hit = r.p != null ? b.answers.find((a) => a[0] === r.p) : null;
    const name = r.p != null ? PLAYERS[r.p][0] : null;
    const typed = r.typed || '';
    const who = name ? `<b>${esc(name)}</b>` : `<b>${r.kind === 'leave' ? 'No shot' : typed ? 'Unknown name' : 'No answer'}</b>`;
    const typedLine = typed && (!name || norm(typed) !== norm(name)) ? `<span class="rv-typed">You typed “${esc(typed)}”</span>` : '';
    const tag = name && why[r.p] ? `<span class="rv-why">${esc(why[r.p])}</span>` : '';
    const fam = famous(b).sort((x, y) => y[1] - x[1] || FAME[y[0]] - FAME[x[0]]);
    const top = fam.filter((a) => a[0] !== r.p).slice(0, 3);
    const alt = !hit && fam.length ? [...fam].sort((x, y) => FAME[y[0]] - FAME[x[0]])[0] : null;
    const row = (a) => `<li><span>${esc(PLAYERS[a[0]][0])}</span><i class="dotrule"></i><span class="rv-m">${b.rel === 'joint' ? matches(a[2]) : ''}</span><i class="r${a[1]}">${a[1]}</i></li>`;
    return `<li class="rv"><p class="rv-q"><span>Ball ${i + 1}${b.level ? ' · ' + esc(b.level) : ''}</span>${esc(b.q)}</p>
      <div class="rv-main"><i class="stamp r${r.runs}">${r.runs || '•'}</i><div>${who}${typedLine}<span class="rv-reason">${reasonFor(b, r, hit)}</span>${tag}</div></div>
      ${alt ? `<p class="rv-alt">A familiar answer: <b>${esc(PLAYERS[alt[0]][0])}</b> would have scored ${alt[1]}.</p>` : ''}
      <p class="rv-sub">Rarest familiar answers</p><ol class="rv-top">${top.map(row).join('')}</ol>
      <button class="link-btn" data-all="${i}">View all ${b.n} answers</button></li>`;
  }).join('');
  $('recap').querySelectorAll('[data-all]').forEach((btn) => (btn.onclick = () => openAll(+btn.dataset.all)));
  if (!WHY) loadWhy().then(() => { if (!$('endScreen').hidden && S.stage === 'done') renderReview(); });
}
// every valid answer, searchable, grouped by runs, alphabetical inside a group, rendered in pages
function openAll(i) {
  if (S.stage !== 'done' || S.picks.length < 6) return;
  const b = S.balls[i]; const d = $('allDlg');
  $('allTitle').textContent = `Ball ${i + 1}: all ${b.n} answers`;
  $('allQ').textContent = b.q;
  const rows = b.answers.map((a) => ({ a, name: PLAYERS[a[0]][0], key: norm(PLAYERS[a[0]][0]) }))
    .sort((x, y) => y.a[1] - x.a[1] || x.name.localeCompare(y.name, 'en'));
  const search = $('allSearch'); search.value = '';
  let shown = 0, list = rows;
  const PAGE = 120;
  const draw = (reset) => {
    const ul = $('allList');
    if (reset) { ul.innerHTML = ''; shown = 0; }
    let html = ''; let prev = shown ? list[shown - 1].a[1] : null;
    for (const r of list.slice(shown, shown + PAGE)) {
      if (r.a[1] !== prev) { html += `<li class="grp">${r.a[1]} ${r.a[1] === 1 ? 'run' : 'runs'}</li>`; prev = r.a[1]; }
      html += `<li><span>${esc(r.name)}</span><i class="r${r.a[1]}">${r.a[1]}</i></li>`;
    }
    ul.insertAdjacentHTML('beforeend', html); shown = Math.min(list.length, shown + PAGE);
    $('allMore').hidden = shown >= list.length;
    $('allCount').textContent = `${list.length} of ${rows.length}`;
  };
  search.oninput = () => { const q = norm(search.value); list = q ? rows.filter((r) => r.key.includes(q)) : rows; draw(true); };
  $('allMore').onclick = () => draw(false);
  draw(true);
  d.showModal();
}
function saveStats(t) {
  const st = store.get('stats', { played: 0, runs: 0, best: 0, streak: 0, maxStreak: 0, last: null, sixes: 0 });
  if (st.last === S.date) return;
  const y = new Date(new Date(S.date) - 864e5).toISOString().slice(0, 10);
  st.streak = st.last === y ? st.streak + 1 : 1;
  Object.assign(st, { played: st.played + 1, runs: st.runs + t, best: Math.max(st.best, t), maxStreak: Math.max(st.maxStreak, st.streak), last: S.date,
    sixes: st.sixes + S.picks.filter((p) => p.runs === 6).length });
  store.set('stats', st);
}
function renderStats() {
  const st = store.get('stats', { played: 0, runs: 0, best: 0, streak: 0, maxStreak: 0, sixes: 0 });
  const avg = st.played ? (st.runs / st.played).toFixed(1) : '–';
  $('statGrid').innerHTML = [[st.played, 'Overs played'], [avg, 'Average'], [st.best, 'Best'], [st.sixes, 'Sixes hit'], [st.streak, 'Current streak'], [st.maxStreak, 'Best streak']]
    .map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
}
// spoiler-free: the total and six coloured squares only, never a question, a name or what you typed
async function share() {
  const text = `Silly Point ${S.mode === 'daily' ? '#' + S.no : 'Practice'} 🏏 ${total()}/36\n${S.picks.map((p) => SQUARE[p.runs]).join('')}\n${location.origin}`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); } } catch { /* cancelled */ }
}
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }

// ---------- online: daily board, friends leagues, 1-v-1 challenges (Cloudflare Worker API) ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = (() => { let u = store.get('uid', null); if (!u) { u = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join(''); store.set('uid', u); } return u; })();
const leagues = () => store.get('leagues', []);
async function api(path, body) {
  try {
    const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    const d = await r.json().catch(() => null);
    if (!r.ok) return { error: (d && d.error) || 'Server said ' + r.status };
    return d;
  } catch { return { error: 'offline' }; }
}
const OFFLINE = 'Online features need the live site (or npm run dev).';
const errMsg = (e) => (e === 'offline' || /not found|404/.test(e) ? OFFLINE : e);
function askName() {
  const n = store.get('name', '');
  if (n) return Promise.resolve(n);
  return new Promise((res) => {
    const d = $('nameDlg'); $('nameInput').value = '';
    d.onclose = () => { const v = $('nameInput').value.trim().slice(0, 20); if (v) store.set('name', v); res(v || null); };
    d.showModal(); setTimeout(() => $('nameInput').focus(), 50);
  });
}
const dots = (runs) => `<span class="dots">${runs.map((r) => `<i class="r${r}"></i>`).join('')}</span>`;
function boardHTML(b, limit = 10) {
  if (!b || !b.played) return '<p class="muted">No scores yet today. Be the first.</p>';
  const max = Math.max(...b.hist, 1);
  const hist = `<div class="hist" title="How everyone scored, 0 to 36">${b.hist.map((n, t) => `<i class="${b.you && b.you.total === t ? 'me' : ''}" style="height:${(n / max) * 100}%" title="${t}: ${n}"></i>`).join('')}</div>`;
  const rows = b.top.slice(0, limit).map((r, i) => `<li class="${r.me ? 'me' : ''}"><span class="pos">${i + 1}</span><span>${esc(r.name)}</span>${dots(r.runs)}<span class="tot">${r.total}</span></li>`).join('');
  return `<p class="muted">${b.played} played today · average ${b.avg}${b.you ? ` · you are <b>#${b.you.rank}</b>` : ''}</p>${hist}<ol class="lb">${rows}</ol>`;
}

// end of the daily over: send the picks, show where you stand
async function postDaily(card) {
  card.hidden = false; card.innerHTML = '<p>Checking the scoreboard…</p>';
  const name = await askName();
  if (!name) { card.innerHTML = '<p>Add a name to join the daily board.</p>'; return; }
  const r = await api('score', { date: S.date, v: S.v || 1, uid, name, picks: S.picks.map((p) => p.p), leagues: leagues().map((l) => l.code) });
  if (r.error) return retryCard(card, r.error, () => postDaily(card));
  card.innerHTML = `<h4>TODAY'S BOARD</h4>${boardHTML(r)}`;
}

// friends dialog
let tab = 'global';
async function openFriends(which = tab, code = null) {
  tab = which;
  document.querySelectorAll('#friends .tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === which));
  if (!$('friends').open) $('friends').showModal();
  const body = $('friendsBody'); body.innerHTML = '<p class="muted">Loading…</p>';
  if (which === 'global') {
    const b = await api(`board?date=${todayStr()}&uid=${uid}`);
    body.innerHTML = b.error ? `<p class="muted">${esc(errMsg(b.error))}</p>` : boardHTML(b, 50);
    return;
  }
  if (code) return showLeague(code);
  const list = leagues();
  body.innerHTML = `${list.length ? list.map((l) => `<button class="lg-item" data-code="${l.code}">${esc(l.name)}<code>${l.code}</code></button>`).join('') : '<p class="muted">Make a league, send the link on WhatsApp, and see who scores most every day.</p>'}
    <p class="sub">New league</p><form class="row" id="mkLeague"><input class="text-in" id="lgName" maxlength="20" placeholder="League name, e.g. Hostel XI" required><button class="btn primary">CREATE</button></form>
    <p class="sub">Join with a code</p><form class="row" id="joinLeague"><input class="text-in" id="lgCode" maxlength="6" placeholder="6-letter code" required style="text-transform:uppercase"><button class="btn primary">JOIN</button></form>`;
  body.querySelectorAll('.lg-item').forEach((b) => (b.onclick = () => showLeague(b.dataset.code)));
  $('mkLeague').onsubmit = async (e) => {
    e.preventDefault(); const name = await askName(); if (!name) return;
    const r = await api('league', { name: $('lgName').value, uid });
    if (r.error) return toast(errMsg(r.error));
    store.set('leagues', [...leagues(), { code: r.code, name: r.name }]); await resubmit(); showLeague(r.code);
  };
  $('joinLeague').onsubmit = (e) => { e.preventDefault(); joinLeague($('lgCode').value.toUpperCase().trim()); };
}
async function joinLeague(code) {
  const r = await api(`league/${code}?date=${todayStr()}&uid=${uid}`);
  if (r.error) return toast(r.error === 'no such league' ? 'No league with that code.' : errMsg(r.error));
  if (!leagues().some((l) => l.code === code)) store.set('leagues', [...leagues(), { code, name: r.name }]);
  await askName(); await resubmit();
  toast(`You're in ${r.name}!`); openFriends('leagues', code);
}
// already played today? send it again so it lands in a newly joined league (the first score stays)
async function resubmit() {
  const done = store.get('daily:' + todayStr(), null); const name = store.get('name', '');
  if (!done || done.length < 6 || !name) return;
  await api('score', { date: todayStr(), uid, name, picks: done.map((p) => p.p), leagues: leagues().map((l) => l.code) });
}
async function showLeague(code) {
  const body = $('friendsBody'); body.innerHTML = '<p class="muted">Loading…</p>';
  const r = await api(`league/${code}?date=${todayStr()}&uid=${uid}`);
  if (r.error) { body.innerHTML = `<p class="muted">${esc(errMsg(r.error))}</p>`; return; }
  const link = `${location.origin}/?join=${code}`;
  const table = r.table.length ? `<ol class="lb">${r.table.map((t, i) => `<li><span class="pos">${i + 1}</span><span>${esc(t.name)} <small>${t.days} days · best ${t.best}</small></span><span></span><span class="tot">${t.runs}</span></li>`).join('')}</ol>` : '<p class="muted">No scores yet.</p>';
  body.innerHTML = `<button class="lg-item" id="lgBack">← ${esc(r.name)}<code>${code}</code></button>
    <button class="btn primary" id="lgInvite">INVITE FRIENDS</button>
    <p class="sub">Today</p>${boardHTML(r.today, 50)}
    <p class="sub">All-time runs</p>${table}`;
  $('lgBack').onclick = () => openFriends('leagues');
  $('lgInvite').onclick = () => shareText(`Join my Silly Point league "${r.name}" 🏏\nOne cricket over a day. Code ${code}\n${link}`);
}
async function shareText(text) {
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Link copied. Paste it to your friends.'); } } catch { /* cancelled */ }
}

// 1-v-1: send the practice over you just played; the friend bats the same six balls
async function makeChallenge() {
  if (S.mode === 'challenge') return shareText(challengeText(S.chId, total()));
  const name = await askName(); if (!name) return;
  const r = await api('challenge', { pack: S.pack, over: S.over, pv: S.pv || 1, uid, name, picks: S.picks.map((p) => p.p) });
  if (r.error) return toast(errMsg(r.error));
  store.set('ch:' + r.id, S.picks.map((p) => p.p));
  shareText(challengeText(r.id, r.total));
}
const challengeText = (id, t) => `I scored ${t}/36 on this cricket over. Beat it? 🏏\n${location.origin}/?ch=${id}`;
async function startChallenge(id) {
  const r = await api('challenge/' + id);
  if (r.error) return toast(r.error === 'no such challenge' ? 'That challenge link is broken.' : errMsg(r.error));
  const pv = r.pv || 1;
  if (store.get('ch:' + id, false)) { Object.assign(S, { mode: 'challenge', chId: id, pv, v: pv }); return showVersus(r); }
  const a = store.get('attempt', null);
  if (a && a.mode === 'challenge' && a.chId === id) return resumePractice(a); // came back mid-challenge
  const pack = await getJSON(`data/${practiceDir(pv)}/${r.pack}.json`);
  Object.assign(S, { mode: 'challenge', chId: id, no: r.owner, v: pv, pv, balls: pack[r.over], picks: [], idx: 0, pack: r.pack, over: r.over, deadline: null });
  toast(`${r.owner} has challenged you. Six balls, go!`);
  renderBall();
}
async function postChallenge(card) {
  card.hidden = false; card.innerHTML = '<p>Sending your score…</p>';
  const name = await askName(); if (!name) { card.innerHTML = '<p>Add a name to see the head-to-head.</p>'; return; }
  const r = await api('challenge/' + S.chId, { uid, name, picks: S.picks.map((p) => p.p) });
  if (r.error) return retryCard(card, r.error, () => postChallenge(card));
  store.set('ch:' + S.chId, S.picks.map((p) => p.p));
  card.innerHTML = versusHTML(r);
}
// a failed save keeps the finished over; the server keeps only the first score, so retrying is safe
function retryCard(card, err, again) {
  card.innerHTML = `<p>${esc(errMsg(err))}</p><button class="btn ghost" type="button">TRY AGAIN</button>`;
  card.querySelector('button').onclick = again;
}
function versusHTML(r) {
  const ps = [...r.players].sort((a, b) => b.total - a.total);
  return `<h4>HEAD TO HEAD</h4><p>${esc(r.owner)}'s challenge · ${ps.length} batted</p><ol class="lb vs">${ps.map((p) => `<li><span>${esc(p.name)}</span>${dots(p.runs)}<span class="tot">${p.total}</span></li>`).join('')}</ol>`;
}
async function showVersus(r) {
  const pack = await getJSON(`data/${practiceDir(r.pv || 1)}/${r.pack}.json`);
  const mine = r.players.find((p) => p.name === store.get('name', '')); const picks = store.get('ch:' + S.chId, []);
  S.balls = pack[r.over]; S.pack = r.pack; S.over = r.over;
  S.picks = S.balls.map((_, i) => { const p = Array.isArray(picks) ? picks[i] ?? null : null; const runs = mine ? mine.runs[i] : 0; return { p, runs, kind: p == null ? 'leave' : runs ? 'hit' : 'wrong' }; });
  S.no = r.owner; renderEnd(false);
  const card = $('onlineCard'); card.hidden = false; card.innerHTML = versusHTML(r);
}
// back after a refresh: open the over that was in progress (or its scorecard)
async function restore(view) {
  if (view !== 'play') return;
  const last = store.get('lastMode', null); const a = store.get('attempt', null);
  if (last === 'daily') return startDaily();
  if (a && (last === 'practice' || last === 'challenge')) return resumePractice(a);
}

// ---------- events ----------
// essential data that fails to load leaves the button in place: the toast says how to retry
const loadFail = (what) => () => toast(`Couldn't load ${what}. Check your connection and tap again.`);
$('playDaily').onclick = () => startDaily().catch(loadFail("today's over"));
$('playPractice').onclick = () => startPractice().catch(loadFail('practice'));
$('againBtn').onclick = () => startPractice(S.mode !== 'daily').catch(loadFail('practice'));
$('homeBtn').onclick = () => { nav++; stopTimer(); if (skipFlight) skipFlight(); resetGround(); renderHome(); };
$('nextBtn').onclick = () => next();
$('leaveBtn').onclick = () => play(null);
$('shareBtn').onclick = share;
$('challengeBtn').onclick = () => (S.mode === 'daily' ? openFriends('leagues') : makeChallenge());
$('friendsBtn').onclick = () => openFriends('global');
document.querySelectorAll('#friends .tab').forEach((t) => (t.onclick = () => openFriends(t.dataset.tab)));
$('flightScreen').onclick = () => skipFlight && skipFlight();
document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { if (b.dataset.open === 'stats') renderStats(); if (b.dataset.open === 'howto') renderHelp(); $(b.dataset.open).showModal(); }));
$('answerForm').addEventListener('submit', (e) => { e.preventDefault(); play($('answer').value.trim() ? $('answer').value : null); });
// a held Enter or an IME composition never submits; Enter on the score screen moves on once
$('answer').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.repeat || e.isComposing || e.keyCode === 229)) e.preventDefault(); });
$('answer').addEventListener('input', () => hint(''));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.repeat || $('resultScreen').hidden || document.querySelector('dialog[open]')) return;
  if (document.activeElement === $('nextBtn')) return; // the button's own click handles it
  e.preventDefault(); next(true);
});
let rt; window.addEventListener('resize', () => { sizeViewport(); clearTimeout(rt); rt = setTimeout(sizeWorld, 150); });
if (window.visualViewport) { visualViewport.addEventListener('resize', sizeViewport); visualViewport.addEventListener('scroll', sizeViewport); }
document.addEventListener('focusin', () => setTimeout(sizeViewport, 50));
document.addEventListener('focusout', () => setTimeout(sizeViewport, 50));
sizeViewport(); sizeWorld();
// back from a popup on the ball screen: put the cursor in the answer box again
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('close', () => { if (!$('ballScreen').hidden && !document.querySelector('dialog[open]')) setTimeout(() => $('answer').focus(), 30); }));
if (!store.get('seenHowto', false)) { store.set('seenHowto', true); setTimeout(() => { renderHelp(); $('howto').showModal(); }, 400); }
// <dialog> fallback for browsers without it (Safari before 15.4): open, close, and forms that close the dialog
document.querySelectorAll('dialog').forEach((d) => {
  if (typeof d.showModal === 'function') return;
  d.showModal = d.show = () => { d.setAttribute('open', ''); d.classList.add('no-dialog'); };
  d.close = () => { if (!d.hasAttribute('open')) return; d.removeAttribute('open'); d.dispatchEvent(new Event('close')); };
  d.querySelectorAll('form[method="dialog"]').forEach((fm) => fm.addEventListener('submit', (e) => { e.preventDefault(); d.close(); }));
  Object.defineProperty(d, 'open', { get: () => d.hasAttribute('open'), configurable: true });
});
// the game data is essential: if it fails, say so on the page and offer a retry instead of a dead home screen
function startBoot() {
  $('bootFail').hidden = true;
  boot().catch(() => { $('bootFail').hidden = false; $('homeMeta').textContent = ''; });
}
$('retryBoot').onclick = startBoot;
startBoot();
