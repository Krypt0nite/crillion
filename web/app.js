'use strict';
// Silly Point: daily cricket rarity game. Static front end; data lives in /data.
const $ = (id) => document.getElementById(id);
const WORD = { 6: 'SIX!', 5: 'FIVE!', 4: 'FOUR!', 3: 'THREE RUNS', 2: 'TWO RUNS', 1: 'SINGLE', 0: 'DOT BALL' };
const COMM = {
  6: ['Out of the ground! Nobody saw that one coming.', 'Into the night sky. The scorers had to look that one up.', 'Deep cut. Pure obscurity.'],
  5: ['Overthrows! The fielder shied at the stumps and missed. Five.', 'Five to the total. A proper deep pick.'],
  4: ['Pierced the gap. Not many would think of that.', 'Raced away to the rope. Nice pick.'],
  3: ['Well run. A solid, thoughtful answer.', 'Good running between the wickets.'],
  2: ['Pushed into the gap for two.', 'Sensible. Plenty would have said the same.'],
  1: ['A single. Half the ground said it with you.', 'Nudged for one. The obvious pick.'],
  0: ['Played and missed.', 'Dot ball. No wickets here, keep batting.'],
};
const SQUARE = { 6: '🟨', 5: '🟪', 4: '🟦', 3: '🟩', 2: '⬜', 1: '⬜', 0: '⬛' };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('sp:' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('sp:' + k, JSON.stringify(v)),
};

let PLAYERS = []; let NAMES = []; let PH = []; let PHSUR = []; let TOKENS = []; let FAME = []; let NICKS = {}; let META = null;
const S = { mode: 'daily', no: 0, date: '', balls: [], idx: 0, picks: [] };

// ---------- data ----------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
async function boot() {
  [PLAYERS, META, NICKS] = await Promise.all([getJSON('data/players.json'), getJSON('data/meta.json'), getJSON('data/nicknames.json').catch(() => ({}))]);
  NAMES = PLAYERS.map((p) => norm(p[0])); PH = NAMES.map(phon); PHSUR = PH.map((n) => n.split(' ').pop()); TOKENS = NAMES.map((n) => n.split(' ')); FAME = PLAYERS.map((p) => p[4] || 0);
  renderHome();
  const qs = new URLSearchParams(location.search);
  if (qs.get('ch') || qs.get('join')) history.replaceState(null, '', location.pathname);
  if (/^[A-Z0-9]{8}$/.test(qs.get('ch') || '')) startChallenge(qs.get('ch'));
  else if (/^[A-Z0-9]{6}$/.test(qs.get('join') || '')) joinLeague(qs.get('join'));
}
async function loadDaily() {
  const date = todayStr();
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
  const inBall = (i) => ball.answers.some((a) => a[0] === i);
  const best = (ids) => ids.find(inBall) ?? ids[0];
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
      if (top >= 40 && next >= 40) return { error: `More than one ${text.trim()}. Type the full name.` };
    }
  }
  // surname only: accepted when it points to exactly one player in the database
  if (!q.includes(' ')) {
    const sur = []; NAMES.forEach((n, i) => n.split(' ').pop() === q && sur.push(i));
    if (sur.length === 1) return { i: sur[0], fuzzy: true };
    if (sur.length > 1) return { error: `Several players called ${text.trim()}. Type the full name.` };
    // misspelt surname, e.g. "Muralitharan" -> Muralidaran, only if it points to one player
    const sm = q.length <= 5 ? 1 : 2;
    const near = []; PHSUR.forEach((n, i) => editDistance(pq, n, sm) <= sm && near.push(i));
    if (near.length === 1) return { i: near[0], fuzzy: true };
    if (near.length > 1) return { error: 'Type the full name, please.' };
  }
  return { error: "We don't know that player. Check the spelling." };
}

// ---------- sound: made in the browser (Web Audio), no downloads needed ----------
// To use recorded sounds instead, drop CC0 files at web/sfx/bat.mp3, cheer.mp3, crowd.mp3; they replace the synth.
const SFX = {
  on: store.get('sound', true), ctx: null, master: null, noise: null, amb: null, files: {},
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.on ? 1 : 0; this.master.connect(c.destination);
    const len = c.sampleRate * 2; const buf = c.createBuffer(1, len, c.sampleRate); const d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = w * 0.6 + last * 3; } // white + brown
    this.noise = buf;
    for (const n of ['bat', 'cheer', 'crowd']) fetch(`sfx/${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => b && c.decodeAudioData(b)).then((a) => { if (a) this.files[n] = a; }).catch(() => {});
    this.ambience();
  },
  toggle() {
    this.on = !this.on; store.set('sound', this.on);
    if (this.master) this.master.gain.setTargetAtTime(this.on ? 1 : 0, this.ctx.currentTime, .05);
    document.querySelectorAll('.sound-btn').forEach((b) => (b.textContent = this.on ? '🔊' : '🔇'));
    if (this.on) this.init();
  },
  src(buf, loop = false) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop; return s; },
  chain(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; },
  filt(type, f, q = 1) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; },
  gain(v) { const g = this.ctx.createGain(); g.gain.value = v; return g; },
  // a low murmur of the crowd that is always there
  ambience() {
    const c = this.ctx; if (this.amb) return;
    const g = this.gain(0.05);
    if (this.files.crowd) { const s = this.src(this.files.crowd, true); this.chain(s, g, this.master); s.start(); this.amb = g; return; }
    const s = this.src(this.noise, true); s.playbackRate.value = .9;
    const lfo = c.createOscillator(); lfo.frequency.value = .23; const lg = this.gain(.02); lfo.connect(lg); lg.connect(g.gain); lfo.start();
    this.chain(s, this.filt('bandpass', 600, .6), this.filt('lowpass', 1400), g, this.master); s.start(); this.amb = g;
  },
  // willow on leather: a sharp crack plus a woody knock
  // a stadium echo for big hits
  echo() {
    if (this._echo) return this._echo; const c = this.ctx; const d = c.createDelay(1); d.delayTime.value = .17; const fb = this.gain(.38); const out = this.gain(.5);
    d.connect(fb); fb.connect(d); d.connect(this.filt('lowpass', 2500)).connect(out); out.connect(this.master); return (this._echo = d);
  },
  bat(power = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    if (power > 1.1) { // the six: a fat CRACK that rings round the stands
      const s2 = this.src(this.noise); const g2 = this.gain(0); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(1, t + .001); g2.gain.exponentialRampToValueAtTime(.001, t + .16);
      const f2 = this.filt('bandpass', 1500, .9); s2.connect(f2).connect(g2); g2.connect(this.master); g2.connect(this.echo()); s2.start(t, Math.random()); s2.stop(t + .2);
      const o2 = c.createOscillator(); o2.frequency.setValueAtTime(140, t); o2.frequency.exponentialRampToValueAtTime(50, t + .15); const og2 = this.gain(.7); og2.gain.exponentialRampToValueAtTime(.001, t + .2); this.chain(o2, og2, this.master); o2.start(t); o2.stop(t + .22);
    }
    if (this.files.bat) { const s = this.src(this.files.bat); this.chain(s, this.gain(.5 + power * .5), this.master); s.start(); return; }
    const s = this.src(this.noise); const g = this.gain(0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.9 * power, t + .002); g.gain.exponentialRampToValueAtTime(.001, t + .09);
    this.chain(s, this.filt('bandpass', 2200, 1.4), this.filt('highpass', 900), g, this.master); s.start(t, Math.random()); s.stop(t + .12);
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(320, t + .05);
    const og = this.gain(0); og.gain.setValueAtTime(.5 * power, t); og.gain.exponentialRampToValueAtTime(.001, t + .08);
    this.chain(o, og, this.master); o.start(t); o.stop(t + .1);
  },
  // the run-up and the ball through the air
  whoosh(dur = .5, vol = .12) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const s = this.src(this.noise); const f = this.filt('bandpass', 400, 2); const g = this.gain(0);
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1800, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * .7); g.gain.linearRampToValueAtTime(0, t + dur);
    this.chain(s, f, g, this.master); s.start(t, Math.random()); s.stop(t + dur + .05);
  },
  tick() { // the last five seconds
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.ctx.createOscillator(); o.frequency.value = 1300; const g = this.gain(0);
    g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .06); this.chain(o, g, this.master); o.start(t); o.stop(t + .07);
  },
  thud() { // ball into the advertising board / keeper's gloves
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime; const o = c.createOscillator(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(60, t + .12);
    const g = this.gain(0); g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .18); this.chain(o, g, this.master); o.start(t); o.stop(t + .2);
  },
  pop() { // a firework bursting
    if (!this.ctx) return; const t = this.ctx.currentTime; const s = this.src(this.noise); const g = this.gain(0);
    g.gain.setValueAtTime(.35, t); g.gain.exponentialRampToValueAtTime(.001, t + .5);
    this.chain(s, this.filt('lowpass', 900), g, this.master); s.start(t, Math.random()); s.stop(t + .55);
    for (let k = 0; k < 14; k++) { // the crackle as sparks fall
      const st = t + .15 + Math.random() * .9; const n = this.src(this.noise); const ng = this.gain(0);
      ng.gain.setValueAtTime(.12 + Math.random() * .12, st); ng.gain.exponentialRampToValueAtTime(.001, st + .03);
      this.chain(n, this.filt('highpass', 3000), ng, this.master); n.start(st, Math.random()); n.stop(st + .04);
    }
  },
  // the crowd reacting: bigger shots get a longer, louder roar; a dot gets an "ooh"
  cheer(level) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const peak = [.12, .14, .2, .28, .42, .5, .6][level] ?? .3, dur = .9 + level * .45;
    if (this.files.cheer) { const s = this.src(this.files.cheer); const g = this.gain(peak * 1.4); g.gain.setTargetAtTime(0, t + dur, .4); this.chain(s, g, this.master); s.start(); return; }
    for (const [f, q, mul] of [[900, .8, 1], [2200, 1.2, .5], [450, .9, .7]]) {
      const s = this.src(this.noise); const g = this.gain(0); const fl = this.filt('bandpass', level ? f : f * .5, q);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * mul, t + .25); g.gain.setTargetAtTime(peak * mul * .8, t + .4, .3); g.gain.setTargetAtTime(0, t + dur, .5);
      const lfo = c.createOscillator(); lfo.frequency.value = 5 + Math.random() * 3; const lg = this.gain(peak * mul * .25); lfo.connect(lg); lg.connect(g.gain); lfo.start(t); lfo.stop(t + dur + 2);
      this.chain(s, fl, g, this.master); s.start(t, Math.random()); s.stop(t + dur + 2);
    }
    if (level >= 5) for (let k = 0; k < (level === 6 ? 4 : 2); k++) { // whistles from the stands
      const o = c.createOscillator(); const g = this.gain(0); const st = t + .3 + k * .35 + Math.random() * .2; const base = 1800 + Math.random() * 900;
      o.frequency.setValueAtTime(base, st); o.frequency.linearRampToValueAtTime(base * 1.35, st + .25); o.frequency.linearRampToValueAtTime(base * .9, st + .5);
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(.05, st + .05); g.gain.linearRampToValueAtTime(0, st + .5);
      this.chain(o, g, this.master); o.start(st); o.stop(st + .55);
    }
    if (level === 0) { // "ooh" from the crowd
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t); o.frequency.linearRampToValueAtTime(150, t + .8);
      const g = this.gain(0); g.gain.linearRampToValueAtTime(.04, t + .15); g.gain.linearRampToValueAtTime(0, t + .9);
      this.chain(o, this.filt('lowpass', 700), g, this.master); o.start(t); o.stop(t + 1);
    }
  },
};
document.querySelectorAll('.sound-btn').forEach((b) => { b.textContent = SFX.on ? '🔊' : '🔇'; b.onclick = (e) => { e.stopPropagation(); SFX.toggle(); }; });
window.addEventListener('pointerdown', () => SFX.init(), { once: true });
window.addEventListener('keydown', () => SFX.init(), { once: true });

// ---------- the ground ----------
const stage = $('stage'), world = $('world'), ballEl = $('ball');
function sizeWorld() {
  const H = window.innerHeight;
  document.documentElement.style.setProperty('--H', H + 'px');
  drawStars(); buildCrowd();
}
function drawStars() {
  const c = $('stars'); c.width = c.clientWidth; c.height = c.clientHeight; const g = c.getContext('2d');
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,248,230,${rand(.2, .9)})`; const r = rand(.5, 1.6); g.beginPath(); g.arc(rand(0, c.width), rand(0, c.height), r, 0, 7); g.fill(); }
}
// the crowd is redrawn a few times a second so people fidget, wave flags and jump on big hits
let CROWD = [], excite = 0, exciteTarget = 0;
function buildCrowd() {
  const c = $('crowd'); const W = c.clientWidth, H = c.clientHeight;
  const shirts = ['#c8302f', '#f2b632', '#3aa0e8', '#f6ecd5', '#48b675', '#e07a3c', '#8e6bd1', '#ffffff', '#1d4f80'];
  const skins = ['#c98e62', '#a86f48', '#e0b48c', '#7a4d32', '#f0c9a0'];
  const rows = 9; CROWD = [];
  for (let r = 0; r < rows; r++) {
    const y = (r + 1) * (H / (rows + .4)); const s = 3 + r * .55;
    for (let x = rand(0, s * 2); x < W; x += s * rand(2.1, 2.9)) {
      if (Math.random() < .06) continue;
      CROWD.push({ x, y, s, row: r, shirt: pick(shirts), skin: pick(skins), ph: rand(0, 7), sp: rand(2, 4), jump: rand(.6, 1.2),
        flag: Math.random() < .025 ? pick(['#c8302f', '#f2b632', '#3aa0e8', '#48b675']) : null });
    }
  }
  drawCrowd(0);
}
function drawCrowd(t) {
  const c = $('crowd'); const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = c.clientWidth, H = c.clientHeight;
  if (c.width !== Math.round(W * dpr)) { c.width = W * dpr; c.height = H * dpr; }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#1b2733'; g.fillRect(0, 0, W, H);
  for (let r = 0; r < 9; r++) { const y = (r + 1) * (H / 9.4); const s = 3 + r * .55; g.fillStyle = r % 3 === 2 ? '#0f1a24' : '#24313d'; g.fillRect(0, y - s * .2, W, 2); }
  for (const p of CROWD) {
    const e = excite * p.jump;
    const bob = -Math.max(0, Math.sin(t * p.sp * (1 + excite * 1.5) + p.ph)) * p.s * (.15 + e * 1.1);
    const y = p.y + bob, s = p.s;
    g.fillStyle = p.shirt; g.fillRect(p.x - s * .8, y - s * 1.5, s * 1.6, s * 1.5);
    if (e > .35) { // arms up
      g.strokeStyle = p.skin; g.lineWidth = Math.max(1, s * .35);
      g.beginPath(); g.moveTo(p.x - s * .7, y - s * 1.3); g.lineTo(p.x - s * 1.1, y - s * 2.9); g.moveTo(p.x + s * .7, y - s * 1.3); g.lineTo(p.x + s * 1.1, y - s * 2.9); g.stroke();
    }
    g.fillStyle = p.skin; g.beginPath(); g.arc(p.x, y - s * 2, s * .62, 0, 7); g.fill();
    if (p.flag) { // a waving flag on a stick
      const wv = Math.sin(t * 3 + p.ph) * s * (1 + excite);
      g.strokeStyle = '#ddd'; g.lineWidth = 1; g.beginPath(); g.moveTo(p.x + s, y - s); g.lineTo(p.x + s, y - s * 5); g.stroke();
      g.fillStyle = p.flag; g.beginPath(); g.moveTo(p.x + s, y - s * 5); g.quadraticCurveTo(p.x + s * 3, y - s * 5 + wv, p.x + s * 5, y - s * 4.6 + wv * .5); g.lineTo(p.x + s * 5, y - s * 3.4 + wv * .5); g.quadraticCurveTo(p.x + s * 3, y - s * 3.8 + wv, p.x + s, y - s * 3.6); g.fill();
    }
  }
  const grad = g.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, '#0c1a24cc'); grad.addColorStop(.5, '#0c1a2400'); g.fillStyle = grad; g.fillRect(0, 0, W, H);
}
let lastCrowd = 0;
function crowdLoop(now) {
  excite += (exciteTarget - excite) * .08;
  const fps = excite > .1 ? 24 : 8; // calm crowd = cheap redraws
  if (now - lastCrowd > 1000 / fps && !document.hidden) { lastCrowd = now; drawCrowd(now / 1000); }
  requestAnimationFrame(crowdLoop);
}
requestAnimationFrame(crowdLoop);

const center = (el) => { const r = el.getBoundingClientRect(), w = world.getBoundingClientRect(); return { x: r.left - w.left + r.width / 2, y: r.top - w.top + r.height / 2 }; };
let skipFlight = null;
const anims = [];
function anim(el, frames, opts) { const a = el.animate(frames, { fill: 'forwards', ...opts }); anims.push(a); return a.finished.catch(() => {}); }
function wait(ms) { return new Promise((r) => { const t = setTimeout(r, ms); anims.push({ cancel: () => clearTimeout(t), finish: () => { clearTimeout(t); r(); } }); }); }
const T = (p, s = 1) => `translate(${p.x}px, ${p.y}px) scale(${s})`;
const later = (ms, fn) => { const t = setTimeout(fn, ms); anims.push({ cancel: () => clearTimeout(t) }); };
function hitBoard(el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
// the fielder closest to where the ball is going sets off after it
function chase(target) {
  const fs = [...document.querySelectorAll('.field .fielder:not(#bowler)')];
  let best = null, bd = 1e9; for (const f of fs) { const p = center(f); const d = Math.hypot(p.x - target.x, p.y - target.y); if (d < bd) { bd = d; best = f; } }
  if (!best) return; const p = center(best);
  anim(best, [{ transform: 'translate(0,0)' }, { transform: `translate(${(target.x - p.x) * .55}px, ${(target.y - p.y) * .55}px) rotate(${target.x > p.x ? 8 : -8}deg)` }], { duration: 900, easing: 'ease-out' });
}

// one delivery; the ball ends on the board for the runs scored
async function deliver(runs) {
  const H = window.innerHeight;
  // run-up: the bowler charges in from behind
  SFX.whoosh(.55, .05);
  await anim($('bowler'), [{ transform: `translate(${-H * .02}px, ${H * .09}px) scale(1.15)` }, { transform: 'translate(0,-6px)', offset: .5 }, { transform: 'translate(0,0)', offset: .65 }, { transform: 'translate(0,-6px)', offset: .82 }, { transform: 'translate(0,0) rotate(-10deg)' }], { duration: 700, easing: 'linear' });
  later(400, () => anim($('bowler'), [{ transform: 'translate(0,0) rotate(-10deg)' }, { transform: 'translate(0,0)' }], { duration: 300 }));
  const bowl = center($('bowler')); bowl.y -= 14;
  const bat = center($('batter')); bat.x -= 4;
  const bounce = { x: bat.x + rand(-6, 6), y: bat.y + (bowl.y - bat.y) * .28 };
  ballEl.style.opacity = 1;
  SFX.whoosh(.5, .08);
  await anim(ballEl, [{ transform: T(bowl, 1.5) }, { transform: T(bounce, 1.05), offset: .72 }, { transform: T(bat, .95) }], { duration: 550, easing: 'linear' });
  $('batter').classList.add('swing'); later(300, () => $('batter').classList.remove('swing'));
  if (runs === 0) {
    const keeper = center(document.querySelector('.keeper'));
    await anim(ballEl, [{ transform: T(bat, .95) }, { transform: T(keeper, .8) }], { duration: 240, easing: 'ease-out' });
    SFX.thud(); SFX.cheer(0);
    await wait(700);
    return;
  }
  SFX.bat(runs === 6 ? 1.5 : runs >= 4 ? 1 : .55 + runs * .1);
  later(120, () => SFX.cheer(runs));
  exciteTarget = runs >= 6 ? 1 : runs >= 4 ? .7 : runs * .12;
  if (runs === 6) {
    // the camera climbs with the ball into the night sky, then follows it down onto the six board
    const board = $('z6'); const target = center(board);
    const pan = H * .9;
    const apex = { x: (bat.x + target.x) / 2 + rand(-40, 40), y: world.clientHeight - H - pan + H * .12 };
    stage.classList.add('roar');
    anim(world, [{ transform: 'translateY(0)' }, { transform: `translateY(${pan}px)`, offset: .55 }, { transform: `translateY(${pan}px)`, offset: .62 }, { transform: `translateY(${H * .32}px)` }], { duration: 2600, easing: 'cubic-bezier(.35,.05,.25,1)' });
    await anim(ballEl, [{ transform: T(bat, .95), easing: 'cubic-bezier(.2,.7,.4,1)' }, { transform: T(apex, .9), offset: .6, easing: 'cubic-bezier(.6,0,.9,.6)' }, { transform: T(target, .55) }], { duration: 2600 });
    hitBoard(board); SFX.thud(); celebrate(6);
    stage.classList.add('flash'); later(600, () => stage.classList.remove('flash'));
    await wait(1100);
    anim(world, [{ transform: `translateY(${H * .32}px)` }, { transform: 'translateY(0)' }], { duration: 800, easing: 'ease-in-out' });
    await wait(800);
  } else {
    const board = $('z' + runs); const target = center(board); target.y += 4;
    chase(target);
    const lift = runs === 4 ? 0 : H * (.02 + runs * .025);
    const mid = { x: (bat.x + target.x) / 2, y: Math.min(bat.y, target.y) - lift };
    if (runs >= 4) { const side = target.x < window.innerWidth / 2 ? 1 : -1; anim(world, [{ transform: 'translate(0,0)' }, { transform: `translate(${side * window.innerWidth * .05}px, ${H * .04}px)` }, { transform: 'translate(0,0)' }], { duration: 1500, easing: 'ease-in-out' }); }
    if (runs >= 4) stage.classList.add('roar');
    await anim(ballEl, [{ transform: T(bat, .95) }, { transform: T(mid, runs === 4 ? .9 : 1.15) }, { transform: T(target, .8) }], { duration: runs === 4 ? 800 : 900 + runs * 80, easing: runs === 4 ? 'cubic-bezier(.2,.8,.4,1)' : 'ease-out' });
    hitBoard(board); SFX.thud(); celebrate(runs);
    await wait(runs >= 4 ? 900 : 650);
  }
}
function resetGround() {
  anims.splice(0).forEach((a) => a.cancel());
  document.querySelectorAll('#world *').forEach((el) => el.getAnimations().forEach((a) => { if (a.effect && !(a instanceof CSSAnimation)) a.cancel(); }));
  world.getAnimations().forEach((a) => a.cancel());
  ballEl.style.opacity = 0; stage.classList.remove('roar', 'flash');
  document.querySelectorAll('.celebrate, .sulk').forEach((e) => e.classList.remove('celebrate', 'sulk'));
  exciteTarget = 0;
}

// ---------- celebrations: fireworks for a six, confetti for fours and fives ----------
const FX = { parts: [], running: false };
function fxLoop() {
  const c = $('fx'); const g = c.getContext('2d');
  if (c.width !== innerWidth) { c.width = innerWidth; c.height = innerHeight; }
  g.clearRect(0, 0, c.width, c.height);
  FX.parts = FX.parts.filter((p) => p.life > 0);
  for (const p of FX.parts) {
    p.vy += p.grav; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.life--; p.rot += p.spin;
    if (p.rocket && p.vy >= -1) { p.life = 0; burst(p.x, p.y, p.color, 70); SFX.pop(); continue; }
    g.globalAlpha = Math.min(1, p.life / 30); g.fillStyle = p.color;
    if (p.confetti) { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-4, -2, 8, 4); g.restore(); }
    else { g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill(); }
  }
  g.globalAlpha = 1;
  if (FX.parts.length) requestAnimationFrame(fxLoop); else FX.running = false;
}
function fxStart() { if (!FX.running) { FX.running = true; requestAnimationFrame(fxLoop); } }
const FXC = ['#f2b632', '#c8302f', '#3aa0e8', '#48b675', '#f6ecd5', '#8e6bd1'];
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 7, s = rand(1.5, 5.5);
    FX.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav: .05, drag: .98, life: rand(50, 90), r: rand(1.5, 2.8), color: Math.random() < .7 ? color : '#fff8e0', rot: 0, spin: 0 }); }
  fxStart();
}
function fireworks(count) {
  for (let k = 0; k < count; k++) setTimeout(() => {
    FX.parts.push({ rocket: true, x: rand(innerWidth * .15, innerWidth * .85), y: innerHeight, vx: rand(-1, 1), vy: -rand(11, 14), grav: .18, drag: 1, life: 200, r: 2.5, color: pick(FXC), rot: 0, spin: 0 });
    fxStart();
  }, k * 380);
}
function confetti(n) {
  for (let i = 0; i < n; i++) { const left = i % 2 === 0;
    FX.parts.push({ confetti: true, x: left ? 0 : innerWidth, y: innerHeight * rand(.5, .8), vx: (left ? 1 : -1) * rand(4, 11), vy: -rand(6, 13), grav: .22, drag: .985, life: rand(110, 170), color: pick(FXC), rot: rand(0, 7), spin: rand(-.3, .3) }); }
  fxStart();
}
let celebrated = false;
function celebrate(runs) {
  if (runs < 4) return; celebrated = true;
  const b = $('batter'); b.classList.add('celebrate'); later(2000, () => b.classList.remove('celebrate'));
  document.querySelectorAll('.field .fielder:not(#bowler)').forEach((f) => { f.classList.add('sulk'); later(1600, () => f.classList.remove('sulk')); });
  if (runs === 6) { fireworks(6); confetti(120); } else confetti(runs === 5 ? 90 : 60);
}

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  $('scorebug').hidden = id === 'home';
}
function renderHome() {
  const done = store.get('daily:' + todayStr(), null);
  const k = Math.floor((new Date(todayStr()) - new Date(META.start)) / 864e5) + 1;
  $('playDaily').textContent = done && done.length === 6 ? "SEE TODAY'S SCORECARD" : done && done.length ? "RESUME TODAY'S OVER" : "PLAY TODAY'S OVER";
  $('homeMeta').textContent = `Daily Over #${k} · Can you score 36?`;
  show('home');
}
function renderTrack(el, picks, now) {
  el.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const li = document.createElement('li');
    if (i < picks.length) { li.className = 'r' + picks[i].runs; li.textContent = picks[i].runs || '•'; } else if (i === now) li.className = 'now';
    el.appendChild(li);
  }
}
const total = () => S.picks.reduce((s, p) => s + p.runs, 0);
function renderBug(hidePending) {
  $('bugMode').textContent = S.mode === 'daily' ? 'DAILY OVER' : S.mode === 'challenge' ? 'CHALLENGE' : 'PRACTICE NETS';
  $('bugNo').textContent = S.mode === 'daily' ? '#' + S.no : S.mode === 'challenge' ? 'vs ' + S.no : 'Over ' + S.no;
  const shown = hidePending ? S.picks.slice(0, -1) : S.picks;
  renderTrack($('overTrack'), shown, S.idx - (hidePending ? 1 : 0));
  $('total').textContent = shown.reduce((s, p) => s + p.runs, 0);
}

// ---------- play ----------
async function startDaily() {
  const o = await loadDaily();
  Object.assign(S, { mode: 'daily', no: o.no, date: o.date, balls: o.balls, picks: store.get('daily:' + o.date, []) });
  S.idx = S.picks.length;
  if (S.idx >= 6) return renderEnd(false);
  renderBall();
}
let practicePack = null, packNo = 0, left = [];
async function startPractice() {
  if (!practicePack || !left.length) { packNo = Math.floor(Math.random() * META.practicePacks); practicePack = await getJSON(`data/practice/${packNo}.json`); left = practicePack.map((_, i) => i); }
  const over = left.splice(Math.floor(Math.random() * left.length), 1)[0];
  const n = store.get('practiceCount', 0) + 1; store.set('practiceCount', n);
  Object.assign(S, { mode: 'practice', no: n, balls: practicePack[over], picks: [], idx: 0, pack: packNo, over });
  renderBall();
}
function renderBall() {
  resetGround();
  const b = S.balls[S.idx];
  renderBug();
  $('ballNo').textContent = `Ball ${S.idx + 1} of 6`;
  $('question').textContent = b.q;
  $('answer').value = '';
  show('ballScreen');
  setTimeout(() => $('answer').focus(), 60);
  startTimer();
}
// 20 seconds a ball. The clock starts when the ball appears (after NEXT BALL) and stops when you play.
const BALL_TIME = 20;
let timerEnd = 0, timerRaf = 0, lastTick = 0;
function startTimer() {
  stopTimer(); timerEnd = performance.now() + BALL_TIME * 1000; lastTick = BALL_TIME + 1;
  const bar = $('timerBar'), num = $('timerNum'), box = $('timer');
  const step = (now) => {
    const left = Math.max(0, (timerEnd - now) / 1000);
    bar.style.transform = `scaleX(${left / BALL_TIME})`; const s = Math.ceil(left); num.textContent = s;
    box.classList.toggle('hurry', left <= 5);
    if (s !== lastTick) { lastTick = s; if (s <= 5 && s > 0) SFX.tick(); }
    if (left <= 0) { timerRaf = 0; return play($('answer').value.trim() ? $('answer').value : null, true); }
    timerRaf = requestAnimationFrame(step);
  };
  timerRaf = requestAnimationFrame(step);
}
function stopTimer() { if (timerRaf) cancelAnimationFrame(timerRaf); timerRaf = 0; }

async function play(text, timeUp = false) {
  const b = S.balls[S.idx];
  if (!b || $('ballScreen').hidden) return;
  let p = null, fuzzy = false;
  if (text != null) {
    const r = resolveName(text, b);
    if (r && r.error && !timeUp) return toast(r.error);
    if (r && r.error) text = null;
    if (r) { p = r.i; fuzzy = r.fuzzy; }
  }
  const hit = p == null ? null : b.answers.find((a) => a[0] === p);
  stopTimer();
  if (timeUp) toast(p == null ? "Time's up! Dot ball." : "Time's up! We played your shot.");
  const res = { p, runs: hit ? hit[1] : 0, m: hit ? hit[2] : null, fuzzy, typed: text };
  S.picks.push(res);
  if (S.mode === 'daily') store.set('daily:' + S.date, S.picks.map(({ p, runs, m }) => ({ p, runs, m })));
  S.idx++;
  // the flight
  $('answer').blur();
  renderBug(true);
  $('namePlate').textContent = p != null ? PLAYERS[p][0] : 'Shouldering arms';
  show('flightScreen');
  celebrated = false;
  await Promise.race([deliver(res.runs), new Promise((r) => (skipFlight = r))]);
  skipFlight = null;
  resetGround();
  if (!celebrated && res.runs >= 4) { if (res.runs === 6) fireworks(5); confetti(80); } // flight was skipped
  renderResult(b, res);
}
function renderResult(b, res) {
  renderBug();
  $('burst').className = 'runs-burst r' + res.runs + 'x';
  $('runsWord').textContent = WORD[res.runs];
  $('runsSub').textContent = res.runs ? `+${res.runs} ${res.runs === 1 ? 'RUN' : 'RUNS'}` : '0 RUNS';
  const p = res.p != null ? PLAYERS[res.p] : null;
  $('resName').textContent = p ? p[0] : 'Left alone';
  let fact = res.runs ? `${res.m} ${res.m === 1 ? 'match' : 'matches'} that fit this question · career ${p[2]}–${p[3]}`
    : p ? `${p[0]} doesn't fit this question.` : 'No shot offered.';
  if (res.runs && p && FAME[res.p] < 40) fact = `A name very few fans know: straight six! ${res.m} ${res.m === 1 ? 'match' : 'matches'} that fit · career ${p[2]}–${p[3]}`;
  if (res.fuzzy && p) fact += ` (we read "${res.typed.trim()}" as ${p[0]})`;
  $('resFact').textContent = fact;
  $('resComm').textContent = pick(COMM[res.runs]);
  const rare = b.answers.filter((a) => a[0] !== res.p && FAME[a[0]] >= 40).sort((x, y) => y[1] - x[1] || x[2] - y[2]).slice(0, 3);
  $('rareList').innerHTML = rare.map((a) => `<li><i class="r${a[1]}">${a[1]}</i>${PLAYERS[a[0]][0]}<small>${a[2]} ${a[2] === 1 ? 'match' : 'matches'}</small></li>`).join('');
  $('resPool').textContent = `${b.n} correct answers in all.`;
  $('nextBtn').textContent = S.idx >= 6 ? 'SEE SCORECARD' : 'NEXT BALL';
  show('resultScreen');
}
function renderEnd(fresh = true) {
  S.idx = 6; renderBug();
  const t = total();
  $('endKicker').textContent = S.mode === 'daily' ? `END OF DAILY OVER #${S.no}` : S.mode === 'challenge' ? `${S.no.toUpperCase()}'S CHALLENGE` : `END OF PRACTICE OVER ${S.no}`;
  $('endTotal').textContent = t;
  $('endVerdict').textContent = t >= 30 ? 'Encyclopaedia. Statsguru would be proud.' : t >= 22 ? 'Proper cricket brain.' : t >= 14 ? 'Solid knock.' : t >= 6 ? 'Got a start. Come back tomorrow.' : 'Rough day at the crease.';
  renderTrack($('endTrack'), S.picks, -1);
  $('recap').innerHTML = S.balls.map((b, i) => {
    const r = S.picks[i]; const p = r.p != null ? PLAYERS[r.p][0] : 'Left alone';
    return `<li><i class="r${r.runs}">${r.runs || '•'}</i><div><b>${p}</b><span>${b.q}</span></div></li>`;
  }).join('');
  $('againBtn').innerHTML = S.mode === 'daily' ? 'PRACTICE NETS <small>unlimited overs</small>' : 'NEXT PRACTICE OVER';
  $('nextOver').textContent = S.mode === 'daily' ? 'A new over drops at midnight.' : '';
  if (S.mode === 'daily' && fresh) saveStats(t);
  const card = $('onlineCard'); card.hidden = true;
  $('challengeBtn').innerHTML = S.mode === 'daily' ? 'FRIENDS LEAGUE <small>see how your mates scored today</small>' : S.mode === 'challenge' ? 'SEND TO MORE FRIENDS <small>same over, same six balls</small>' : 'CHALLENGE A FRIEND <small>they bat the same over</small>';
  show('endScreen');
  if (S.mode === 'daily') postDaily(card);
  else if (S.mode === 'challenge' && fresh) postChallenge(card);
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
  const r = await api('score', { date: S.date, uid, name, picks: S.picks.map((p) => p.p), leagues: leagues().map((l) => l.code) });
  if (r.error) { card.innerHTML = `<p>${esc(errMsg(r.error))}</p>`; return; }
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
  const r = await api('challenge', { pack: S.pack, over: S.over, uid, name, picks: S.picks.map((p) => p.p) });
  if (r.error) return toast(errMsg(r.error));
  store.set('ch:' + r.id, S.picks.map((p) => p.p));
  shareText(challengeText(r.id, r.total));
}
const challengeText = (id, t) => `I scored ${t}/36 on this cricket over. Beat it? 🏏\n${location.origin}/?ch=${id}`;
async function startChallenge(id) {
  const r = await api('challenge/' + id);
  if (r.error) return toast(r.error === 'no such challenge' ? 'That challenge link is broken.' : errMsg(r.error));
  if (store.get('ch:' + id, false)) { S.mode = 'challenge'; S.chId = id; return showVersus(r); }
  const pack = await getJSON(`data/practice/${r.pack}.json`);
  Object.assign(S, { mode: 'challenge', chId: id, no: r.owner, balls: pack[r.over], picks: [], idx: 0, pack: r.pack, over: r.over });
  toast(`${r.owner} has challenged you. Six balls, go!`);
  renderBall();
}
async function postChallenge(card) {
  card.hidden = false; card.innerHTML = '<p>Sending your score…</p>';
  const name = await askName(); if (!name) { card.innerHTML = '<p>Add a name to see the head-to-head.</p>'; return; }
  const r = await api('challenge/' + S.chId, { uid, name, picks: S.picks.map((p) => p.p) });
  if (r.error) { card.innerHTML = `<p>${esc(errMsg(r.error))}</p>`; return; }
  store.set('ch:' + S.chId, S.picks.map((p) => p.p));
  card.innerHTML = versusHTML(r);
}
function versusHTML(r) {
  const ps = [...r.players].sort((a, b) => b.total - a.total);
  return `<h4>HEAD TO HEAD</h4><p>${esc(r.owner)}'s challenge · ${ps.length} batted</p><ol class="lb vs">${ps.map((p) => `<li><span>${esc(p.name)}</span>${dots(p.runs)}<span class="tot">${p.total}</span></li>`).join('')}</ol>`;
}
async function showVersus(r) {
  const pack = await getJSON(`data/practice/${r.pack}.json`);
  const mine = r.players.find((p) => p.name === store.get('name', '')); const picks = store.get('ch:' + S.chId, []);
  S.balls = pack[r.over]; S.picks = S.balls.map((_, i) => ({ p: Array.isArray(picks) ? picks[i] ?? null : null, runs: mine ? mine.runs[i] : 0 }));
  S.no = r.owner; renderEnd(false);
  const card = $('onlineCard'); card.hidden = false; card.innerHTML = versusHTML(r);
}

// ---------- events ----------
$('playDaily').onclick = () => startDaily().catch((e) => toast("Could not load today's over: " + e.message));
$('playPractice').onclick = () => startPractice().catch((e) => toast('Could not load practice: ' + e.message));
$('againBtn').onclick = () => startPractice();
$('homeBtn').onclick = () => { stopTimer(); resetGround(); renderHome(); };
$('nextBtn').onclick = () => (S.idx >= 6 ? renderEnd() : renderBall());
$('leaveBtn').onclick = () => play(null);
$('shareBtn').onclick = share;
$('challengeBtn').onclick = () => (S.mode === 'daily' ? openFriends('leagues') : makeChallenge());
$('friendsBtn').onclick = () => openFriends('global');
document.querySelectorAll('#friends .tab').forEach((t) => (t.onclick = () => openFriends(t.dataset.tab)));
$('flightScreen').onclick = () => skipFlight && skipFlight();
document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { if (b.dataset.open === 'stats') renderStats(); $(b.dataset.open).showModal(); }));
$('answerForm').addEventListener('submit', (e) => { e.preventDefault(); play($('answer').value.trim() ? $('answer').value : null); });
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(sizeWorld, 150); });
sizeWorld();
if (!store.get('seenHowto', false)) { store.set('seenHowto', true); setTimeout(() => $('howto').showModal(), 400); }
boot().catch((e) => toast('Could not load game data: ' + e.message));
