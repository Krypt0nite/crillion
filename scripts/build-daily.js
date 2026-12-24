// Turns the question bank into small files the browser can load:
//   web/data/players.json          -> [name, nation, fromYear, toYear] for every answerable player
//   web/data/daily/YYYY-MM-DD.json -> the Daily Over: 6 balls (2 easy, 2 medium, 2 hard)
//   web/data/practice/N.json       -> packs of 20 extra overs for Practice mode
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Q = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'questions', f)));
const cells = Q('cells.json');
const cats = Object.fromEntries(Q('categories.json').map((c) => [c.id, c]));
const players = Q('players.json');
const OUT = process.env.SP_OUT || path.join(ROOT, 'web', 'data'); // SP_OUT: rebuild the v1 schedule somewhere else (balance report)

const START = process.argv[2] || '2026-12-18';
const DAYS = +(process.argv[3] || 365);
const NO_REPEAT_DAYS = 60;
const PRACTICE_PACKS = 25; // x 20 overs

// deterministic RNG so a rebuild gives the same overs
let seed = 20261218;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- fame: how likely a young fan has heard of a player ----------
// matches played (IPL counts a lot), scaled down for careers that ended long ago; legends keep most of it.
const FAMOUS = 40;   // fame at or above this = a known name
const MIN_KNOWN = 5; // every ball needs at least this many known answers
const EXPOSURE = []; // v2 reads this: weighted matches before any familiarity adjustment
const fame = (() => {
  const pv = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'players.json'))));
  const cnt = {};
  for (const g of JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'matches.json'))))
    for (const t of Object.values(g.xi)) for (const id of t) { const c = cnt[id] || (cnt[id] = {}); c[g.fmt] = (c[g.fmt] || 0) + 1; }
  return players.map((p, i) => {
    const c = cnt[pv[i].pid] || {};
    const raw = (c.Test || 0) * 1.3 + (c.ODI || 0) + (c.T20I || 0) * 0.8 + (c.IPL || 0) * 1.1;
    let rec = p.to >= 2012 ? 1 : p.to >= 2005 ? 0.75 : p.to >= 1990 ? 0.5 : 0.35;
    if (raw >= 200) rec = Math.max(rec, 0.8); // Kapil, Gavaskar, Lara...
    EXPOSURE[i] = { raw, rec, matches: (c.Test || 0) + (c.ODI || 0) + (c.T20I || 0) + (c.IPL || 0) };
    return Math.round(raw * rec);
  });
})();
// Gemini's Gen Z familiarity list (task H) and nicknames (task I), matched to our players by name.
const { parse } = require('csv-parse/sync');
const nrm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const phn = (s) => s.replace(/ksh/g, 'x').replace(/ph/g, 'f').replace(/([bcdgjkt])h/g, '$1').replace(/w/g, 'v').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/y/g, 'i').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/([a-z])\1+/g, '$1');
const byName = new Map(); players.forEach((p, i) => { const k = nrm(p.name); byName.set(k, [...(byName.get(k) || []), i]); });
const bestOf = (ids) => ids.reduce((a, b) => (fame[b] > fame[a] ? b : a));
function findPlayer(name) {
  const k = nrm(name); if (byName.has(k)) return bestOf(byName.get(k));
  const t = k.split(' '), last = phn(t[t.length - 1]);
  // same surname (sound-alike) and same first initial: "Muttiah Muralitharan" -> "Muthiah Muralidaran"
  let c = players.map((p, i) => i).filter((i) => { const u = nrm(players[i].name).split(' '); return phn(u[u.length - 1]) === last && u[0][0] === t[0][0]; });
  if (!c.length) c = players.map((p, i) => i).filter((i) => { const u = nrm(players[i].name).split(' '); return u[0][0] === t[0][0] && lev(phn(u[u.length - 1]), last) <= 2 && u[u.length - 1].length > 4; });
  return c.length ? bestOf(c) : null;
}
function lev(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
const REQ = (f) => path.join(ROOT, 'data', 'requested', f);
const listed = new Set(); const unmatched = []; const TIER = new Map(); // player -> {tier, why}
if (fs.existsSync(REQ('task_H_genz_familiarity.csv'))) {
  const FLOOR = { 3: 400, 2: 120, 1: 50 }; // known-name fame by tier
  for (const r of parse(fs.readFileSync(REQ('task_H_genz_familiarity.csv')), { columns: true })) {
    const i = findPlayer(r.name); if (i == null) { unmatched.push(r.name); continue; }
    fame[i] = Math.max(fame[i], FLOOR[r.tier] || 50); listed.add(i);
    if (!TIER.has(i) || TIER.get(i).tier < +r.tier) TIER.set(i, { tier: +r.tier, why: (r.why_known || '').trim() });
  }
  // not on the list: still known if they played a lot recently, but pushed down
  fame.forEach((f, i) => { if (!listed.has(i)) fame[i] = Math.round(f * 0.35); });
  console.log(`familiarity list: ${listed.size} matched, ${unmatched.length} not in our data: ${unmatched.join(', ')}`);
}
const NICK = {};
if (fs.existsSync(REQ('task_I_nicknames.csv'))) {
  for (const r of parse(fs.readFileSync(REQ('task_I_nicknames.csv')), { columns: true })) { const i = findPlayer(r.player_name); if (i != null) NICK[nrm(r.nickname)] = i; }
}

// Runs are ranked among the known names only (fewest matches = most runs). An obscure name that fits is a six.
const runsFor = (rank, n) => { const q = rank / n; return q < 0.08 ? 6 : q < 0.18 ? 5 : q < 0.32 ? 4 : q < 0.50 ? 3 : q < 0.75 ? 2 : 1; };
for (const c of cells) {
  const known = c.answers.filter((a) => fame[a[0]] >= FAMOUS).sort((a, b) => a[2] - b[2]);
  const runs = new Map(); let rank = 0;
  known.forEach((a, k) => { if (k > 0 && a[2] !== known[k - 1][2]) rank = k; runs.set(a[0], runsFor(rank, known.length)); });
  c.answers = c.answers.map(([i, , m]) => [i, runs.get(i) ?? 6, m]);
  c.known = known.length;
  c.level = c.known >= 25 ? 'easy' : c.known >= 10 ? 'medium' : 'hard';
}
const isModern = (id) => /^(ipl:|fmt:IPL|dec:20[12])/.test(id) || /IPL/.test((cats[id] || {}).label || '');
const PLAYABLE = [];
for (const c of cells) {
  if (c.known < MIN_KNOWN) continue;
  PLAYABLE.push(c);
  if (isModern(c.a) || isModern(c.b)) PLAYABLE.push(c); // IPL / modern questions come up twice as often
}

// ---------- one natural question per ball ----------
// Subject: "an India player", "a CSK player", "a left-handed batter"; predicates: "has played T20Is", ...
const STYLE_NOUN = { 'sty:lhb': 'left-handed batter', 'sty:lapace': 'left-arm pace bowler', 'sty:raf': 'right-arm fast bowler',
  'sty:off': 'off-spinner', 'sty:leg': 'leg-spinner', 'sty:lspin': 'left-arm spinner' };
const article = (w) => (/^[aeiou]/i.test(w) || /^(IPL|ODI|MI|RR|SRH|LSG|RCB)\b/.test(w) ? 'an ' : 'a ');
function predicate(c) {
  const L = c.label;
  if (c.kind === 'country') return 'has played for ' + L;
  if (c.kind === 'franchise') return 'has played for ' + L.replace(' (IPL)', '') + ' in the IPL';
  if (c.kind === 'format') return c.id === 'fmt:IPL' ? 'has played in the IPL' : 'has played ' + L.replace('Played ', '');
  if (c.kind === 'decade') return 'played ' + L.replace('Played ', '');
  if (c.kind === 'host') return 'has played a match in ' + L.replace('Played in ', '').replace(' (any team)', '');
  if (c.kind === 'region') return 'has played ' + L.replace('Played ', '').replace('in SENA', 'in SENA (South Africa, England, NZ, Australia)');
  const rules = [[/^Played (exactly|fewer|100)/, 'has played $1'], [/^Played in a /, 'has played in a '], [/^Played (all|international)/, 'has played $1'],
    [/^Played /, 'has played '], [/^Scored /, 'has scored '], [/^Took /, 'has taken '], [/^Made (\w+) debut/, 'has made their $1 debut'], [/^Made /, 'has made '],
    [/^Out for /, 'has been out for '], [/^Hit /, 'has hit '], [/^Player of the Match/, 'has been Player of the Match'], [/^Captained /, 'has captained '],
    [/^Hundred on /, 'has scored a hundred on '], [/^Won /, 'has won '], [/^Player of the Tournament/, 'has been Player of the Tournament'],
    [/^IPL Man of the Tournament \/ MVP/, 'has been IPL Man of the Tournament (MVP)'], [/^ICC Cricketer of the Year \(Sobers Trophy\)/, 'has won the ICC Cricketer of the Year award (Sobers Trophy)'],
    [/^([\d,]+\+ career)/, 'has $1']];
  for (const [re, to] of rules) if (re.test(L)) return L.replace(re, to).replace(/ \(till 2023\)/, ' (up to 2023)').replace(/ in an IPL$/, ' in an IPL match');
  return 'is ' + L.toLowerCase();
}
const CTX = new Set(['country', 'franchise', 'format', 'decade', 'venue', 'host', 'region', 'opponent']);
const FMT_OBJ = { 'fmt:Test': 'Tests', 'fmt:ODI': 'ODIs', 'fmt:T20I': 'T20Is', 'fmt:IPL': 'in the IPL' };
// modifier for a context category: "at Lord's", "against England", "in the 1980s", ...
function modifier(c) {
  const L = c.label;
  switch (c.kind) {
    case 'country': return 'for ' + L;
    case 'franchise': return 'for ' + L.replace(' (IPL)', '') + (/IPL/.test(L) ? '' : '');
    case 'format': return { 'fmt:Test': 'in a Test', 'fmt:ODI': 'in an ODI', 'fmt:T20I': 'in a T20I', 'fmt:IPL': 'in the IPL' }[c.id];
    case 'decade': return 'in the ' + L.replace('Played in the ', '');
    case 'venue': return 'at ' + L.replace('Played at ', '');
    case 'host': return 'in ' + L.replace('Played in ', '').replace(' (any team)', '');
    case 'region': return c.id === 'reg:SENA' ? 'away in SENA (South Africa, England, NZ, Australia)' : 'away in Asia';
    case 'opponent': return L.replace('Played ', '');
  }
}
function question(cell) {
  const A = cats[cell.a], B = cats[cell.b];
  const ctx = [A, B].filter((c) => CTX.has(c.kind));
  const other = [A, B].find((c) => !CTX.has(c.kind));
  const style = [A, B].find((c) => c.kind === 'style');
  let subject = style ? STYLE_NOUN[style.id] : 'player';
  let body;
  if (cell.rel === 'joint' && ctx.length) {
    // a country becomes the subject ("an India player") unless a style already is
    const country = ctx.find((c) => c.kind === 'country');
    if (country && !style) subject = country.label + ' player';
    const mods = ctx.filter((c) => c !== country || style).map(modifier);
    if (other && (other.kind === 'ach' || other.kind === 'tour')) {
      body = predicate(other) + (mods.length ? ' ' + mods.join(' ') : '');           // the feat happened in that context
    } else {
      const fmt = ctx.find((c) => c.kind === 'format');
      const rest = mods.filter((m, i) => ctx.filter((c) => c !== country || style)[i] !== fmt);
      const played = fmt ? 'has played ' + FMT_OBJ[fmt.id] : 'has played';
      const playedPart = (fmt || rest.length) ? (played + (rest.length ? ' ' + rest.join(' ') : '')) : '';
      if (other && other.kind !== 'style') body = predicate(other) + (playedPart ? ' and ' + playedPart : '');
      else body = playedPart || 'has played international cricket';
    }
  } else {
    // independent clues: both must hold, not necessarily together
    const preds = [A, B].filter((c) => c !== style).map(predicate);
    if (!preds.length) preds.push('has played international cricket');
    body = preds[0] + (preds[1] ? ' and ' + (preds[0].startsWith('has played ') && preds[1].startsWith('has played ') && A.kind === B.kind ? preds[1].slice(11) : preds[1]) : '');
  }
  return `Name ${article(subject)}${subject} who ${body.replace(/ \(wicketkeeper\)/, ' as wicketkeeper')}.`;
}

module.exports = { cells, cats, players, fame, EXPOSURE, TIER, NICK, question, FAMOUS };
if (require.main !== module) return;

// remap player index -> compact index of answerable players only
const used = new Set(); PLAYABLE.forEach((c) => c.answers.forEach((a) => used.add(a[0])));
const keep = [...used].sort((a, b) => a - b);
const remap = new Map(keep.map((i, k) => [i, k]));
fs.mkdirSync(path.join(OUT, 'daily'), { recursive: true });
const nickOut = {}; for (const [n, i] of Object.entries(NICK)) if (remap.has(i)) nickOut[n] = remap.get(i);
fs.writeFileSync(path.join(OUT, 'nicknames.json'), JSON.stringify(nickOut));
console.log('nicknames', Object.keys(nickOut).length);
fs.mkdirSync(path.join(OUT, 'practice'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'players.json'), JSON.stringify(keep.map((i) => [players[i].name, players[i].nation, players[i].from, players[i].to, fame[i]])));

const ball = (c) => ({
  id: c.id, q: question(c), n: c.n, known: c.known, level: c.level,
  answers: c.answers.map(([i, runs, m]) => [remap.get(i), runs, m]),
});

// pools by level; skip cells that only differ by a near-duplicate pair already in the same over
const pools = { easy: [], medium: [], hard: [] };
shuffle([...PLAYABLE]).filter((c) => { const d = [c.a, c.b].find((x) => /^ach:debut:/.test(x)); if (!d) return true; const o = cats[d === c.a ? c.b : c.a]; return c.rel === 'joint' && ['venue', 'decade', 'host', 'opponent', 'region'].includes(o.kind); }).forEach((c) => pools[c.level].push(c));
const lastUsed = new Map();
const ptr = { easy: 0, medium: 0, hard: 0 };
function take(level, day, over) {
  const pool = pools[level];
  for (let tries = 0; tries < pool.length; tries++) {
    const c = pool[ptr[level]++ % pool.length];
    if (lastUsed.has(c.id) && day - lastUsed.get(c.id) < NO_REPEAT_DAYS) continue;
    // one over should not reuse a category
    if (over.some((o) => o.a === c.a || o.b === c.b || o.a === c.b || o.b === c.a)) continue;
    lastUsed.set(c.id, day);
    return c;
  }
  throw new Error('pool exhausted: ' + level);
}
function makeOver(day) {
  const over = [];
  for (const lv of ['easy', 'medium', 'medium', 'hard', 'easy', 'hard']) over.push(take(lv, day, over));
  return over;
}

const d0 = new Date(START + 'T00:00:00Z');
const index = [];
for (let k = 0; k < DAYS; k++) {
  const date = new Date(d0.getTime() + k * 864e5).toISOString().slice(0, 10);
  fs.writeFileSync(path.join(OUT, 'daily', date + '.json'), JSON.stringify({ no: k + 1, date, balls: makeOver(k).map(ball) }));
  index.push(date);
}
for (let p = 0; p < PRACTICE_PACKS; p++) {
  const overs = [];
  for (let o = 0; o < 20; o++) overs.push(makeOver(DAYS + p * 20 + o).map(ball));
  fs.writeFileSync(path.join(OUT, 'practice', p + '.json'), JSON.stringify(overs));
}
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ start: START, days: DAYS, practicePacks: PRACTICE_PACKS, built: new Date().toISOString() }));
const size = (d) => fs.readdirSync(d).reduce((s, f) => s + fs.statSync(path.join(d, f)).size, 0);
console.log(`players ${keep.length}, daily ${DAYS} (${(size(path.join(OUT, 'daily')) / DAYS / 1024).toFixed(0)} KB avg), practice ${PRACTICE_PACKS} packs (${(size(path.join(OUT, 'practice')) / PRACTICE_PACKS / 1024).toFixed(0)} KB avg)`);
