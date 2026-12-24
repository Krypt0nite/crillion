// Silly Point rules v2 builder.
//   node scripts/build-v2.js            -> web/data/daily/<firstDate..end>.json (v2), web/data/practice2/*.json,
//                                          web/data/why.json, players.json / nicknames.json (indices kept stable),
//                                          docs/data/v2-build-report.json
//   node scripts/build-v2.js --dry      -> only the report, nothing in web/ changes
// Daily Overs before balance.config.json "firstDate" stay exactly as they were published (rules v1).
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const cfg = require('./balance.config.json');
const R = require('./lib/rules-v2');
const V1 = require('./build-daily.js'); // question wording, categories, exposure, Gen Z tiers, nicknames
const DRY = process.argv.includes('--dry');
const WEB = path.join(ROOT, 'web', 'data');
const { cats, players, EXPOSURE, TIER, NICK, question } = V1;
const cells = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions', 'cells.json')));
const meta = JSON.parse(fs.readFileSync(path.join(WEB, 'meta.json')));

// ---------- fame v2: exposure with documented familiarity floors, no blanket 0.35 discount ----------
const fame = players.map((_, i) => {
  const e = EXPOSURE[i]; const base = e.raw * e.rec;
  const t = TIER.get(i);
  return Math.round(t ? Math.max(base, cfg.familiar.tierFloor[t.tier] || 0) : base * cfg.familiar.unlistedFactor);
});
const FAM = cfg.familiar.threshold;
const tier3 = (i) => (TIER.get(i) || {}).tier === 3;

// ---------- standard-play filters ----------
const EX = cfg.excludeFromStandard;
const catRe = EX.categoryPatterns.map((p) => new RegExp(p));
const quarRe = EX.quarantinePatterns.map((p) => new RegExp(p));
function standardExclusion(A, B) {
  const ids = [A.id, B.id]; const kinds = [A.kind, B.kind];
  if (ids.some((id) => catRe.some((re) => re.test(id)))) return 'exact-one or fewer-than-ten matches';
  const has = (k) => kinds.includes(k);
  const other = (k) => (A.kind === k ? B : A);
  if (has('venue') && ids.some((id) => /^ach:duck:/.test(id))) return 'duck at a ground';
  if (A.kind === 'venue' && B.kind === 'venue') return 'ground x ground';
  if (has('venue') && !EX.iconicVenues.includes(A.kind === 'venue' ? A.id : B.id)) return 'obscure ground';
  if (has('venue') && has('franchise')) { const f = other('venue'); const v = A.kind === 'venue' ? A : B;
    if (EX.defunctFranchises.includes(f.id) || !EX.indianVenues.includes(v.id)) return 'IPL team at an unlikely ground'; }
  if (has('venue') && has('country') && EX.minorTeamsNoVenue.includes(other('venue').id)) return 'minor team at a ground';
  if (has('venue') && ids.includes('ach:st')) return 'stumping at a ground';
  if (has('venue') && ['career', 'decade', 'style', 'award', 'tour', 'host', 'region', 'opponent'].includes(other('venue').kind)) return 'ground trivia';
  if (ids.some((id) => /^ach:debut:/.test(id))) { const o = [A, B].find((c) => !/^ach:debut:/.test(c.id)); if (o && ['venue', 'decade', 'host', 'opponent', 'region'].includes(o.kind)) return 'debut trivia'; }
  return null;
}
const quarantined = (A, B) => [A.id, B.id].some((id) => quarRe.some((re) => re.test(id)));

// ---------- score every question ----------
const Q = []; const stats = { cells: cells.length, quarantined: 0, excluded: {}, tooFewFamiliar: 0, payoutRejected: {}, allTie: 0, specialist: 0, standard: 0, byBand: {} };
for (const c of cells) {
  const A = cats[c.a], B = cats[c.b];
  if (quarantined(A, B)) { stats.quarantined++; continue; }
  const ans = c.answers.map((a) => ({ i: a[0], m: a[2], career: a[3], joint: a[4] === 1, mA: a[5], mB: a[6], year: a[7], fame: fame[a[0]] }));
  const famAns = ans.filter((a) => a.fame >= FAM);
  const diff = R.difficulty({ A, B, familiarCount: famAns.length, tier3Count: ans.filter((a) => tier3(a.i)).length, familiarYears: famAns.map((a) => a.year) }, cfg);
  const sc = R.scoreQuestion(ans, diff.band, cfg);
  const chk = R.payoutCheck(ans, sc.runs, cfg);
  const q = { c, A, B, ans, famCount: famAns.length, t3: ans.filter((a) => tier3(a.i)).length, diff, runs: sc.runs, allTie: sc.allTie, chk };
  const ex = standardExclusion(A, B); q.excludedReason = ex;
  if (ex) stats.excluded[ex] = (stats.excluded[ex] || 0) + 1;
  else if (sc.allTie) stats.allTie++;
  else if (famAns.length < cfg.over.minFamiliar) stats.tooFewFamiliar++;
  else if (diff.band === 'specialist') stats.specialist++;
  else if (!chk.ok) chk.reasons.forEach((r) => (stats.payoutRejected[r.replace(/\d+%/, 'N%')] = (stats.payoutRejected[r.replace(/\d+%/, 'N%')] || 0) + 1));
  else { q.standard = true; stats.standard++; stats.byBand[diff.band] = (stats.byBand[diff.band] || 0) + 1; }
  Q.push(q);
}

module.exports = { Q, fame, stats, standardExclusion, quarantined };
if (require.main !== module) return; // the balance report and the inspector reuse the scored questions

// ---------- stable player indices: v1 files already point into players.json ----------
const pub = JSON.parse(fs.readFileSync(path.join(WEB, 'players.json')));
const keyOf = (name, nation, from, to) => [name, nation, from, to].join('|');
const slots = new Map(); pub.forEach((p, k) => { const key = keyOf(p[0], p[1], p[2], p[3]); slots.set(key, [...(slots.get(key) || []), k]); });
const remap = new Map(); const taken = new Set();
players.forEach((p, i) => { const s = slots.get(keyOf(p.name, p.nation, p.from, p.to)); if (s && s.length) { const k = s.shift(); remap.set(i, k); taken.add(k); } });
const outPlayers = pub.map((p) => [...p]);
function idx(i) {
  if (!remap.has(i)) { remap.set(i, outPlayers.length); outPlayers.push([players[i].name, players[i].nation, players[i].from, players[i].to, fame[i]]); }
  return remap.get(i);
}

// ---------- deterministic schedule ----------
let seed = cfg.version * 7919 + 20261226;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isIpl = (q) => [q.A, q.B].some((c) => /IPL/.test(c.label) || c.kind === 'franchise' || /^tour:(ipl|oc|pc)$/.test(c.id) || c.id === 'awd:pot:ipl');
const isVenue = (q) => q.A.kind === 'venue' || q.B.kind === 'venue';
const pre2000 = (q) => q.diff.parts.decade != null && q.diff.parts.decade < 2000;
const BANDS = ['very easy', 'easy', 'medium', 'hard'];
const pools = Object.fromEntries(BANDS.map((b) => [b, []]));
for (const q of shuffle(Q.filter((x) => x.standard))) { q.ids = q.ans.map((a) => a.i); pools[q.diff.band].push(q); }
const ptr = Object.fromEntries(BANDS.map((b) => [b, 0]));
const lastUsed = new Map();
const fallbacks = { cooldown60: 0, softPrefs: 0, easierBand: 0 };
const fallbackLog = [];

function fits(q, over, day, slot, level) {
  const cool = level >= 1 ? cfg.over.fallbackCooldownDays : cfg.over.cooldownDays;
  if (lastUsed.has(q.c.id) && day - lastUsed.get(q.c.id) < cool) return false;
  if (over.some((o) => o.c.id === q.c.id)) return false; // never the same question twice in an over
  if (level >= 2) return true; // soft preferences relaxed
  if (q.t3 < slot.minTier3) return false;
  if (over.some((o) => [o.c.a, o.c.b].some((x) => x === q.c.a || x === q.c.b))) return false;
  if (isVenue(q) && over.filter(isVenue).length >= cfg.over.maxVenueClues) return false;
  if (isIpl(q) && over.filter(isIpl).length >= cfg.over.maxIpl) return false;
  if (pre2000(q) && over.filter(pre2000).length >= cfg.over.maxPre2000) return false;
  if (over.some((o) => R.jaccard(o.ids, q.ids) > cfg.over.maxJaccard)) return false;
  return true;
}
function take(band, over, day, slot, level) {
  const pool = pools[band]; if (!pool.length) return null;
  for (let tries = 0; tries < pool.length; tries++) {
    const q = pool[ptr[band]++ % pool.length];
    if (fits(q, over, day, slot, level)) return q;
  }
  return null;
}
const easier = { hard: 'medium', medium: 'easy', easy: 'very easy' };
function makeOver(day, label) {
  const over = [];
  cfg.over.slots.forEach((slot, s) => {
    let q = null, used = null;
    for (const [level, band] of [[0, slot.band], [1, slot.band], [2, slot.band], [2, easier[slot.band]]]) {
      if (!band) continue;
      q = take(band, over, day, slot, level);
      if (q) { used = { level, band }; break; }
    }
    if (!q) throw new Error(`no question for ${label} ball ${s + 1} (${slot.band})`);
    if (used.level === 1) fallbacks.cooldown60++;
    if (used.level === 2 && used.band === slot.band) fallbacks.softPrefs++;
    if (used.band !== slot.band) fallbacks.easierBand++;
    if (used.level || used.band !== slot.band) fallbackLog.push({ over: label, ball: s + 1, wanted: slot.band, got: used.band, step: used.level });
    lastUsed.set(q.c.id, day);
    over.push(q);
  });
  return over.map((q, s) => ({ q, slot: cfg.over.slots[s] }));
}
function ballJson({ q, slot }) {
  const joint = q.c.rel === 'joint';
  return {
    id: q.c.id, q: question(q.c), n: q.ans.length, known: q.famCount, level: q.diff.band, d: q.diff.D, t: slot.seconds, rel: joint ? 'joint' : 'indep',
    answers: q.ans.map((a, k) => (joint ? [idx(a.i), q.runs[k], a.m] : [idx(a.i), q.runs[k], a.m, a.mA, a.mB])),
  };
}

const start = new Date(meta.start + 'T00:00:00Z');
const first = new Date(cfg.firstDate + 'T00:00:00Z');
const k0 = Math.round((first - start) / 864e5);
const daily = [];
for (let k = k0; k < meta.days; k++) {
  const date = new Date(start.getTime() + k * 864e5).toISOString().slice(0, 10);
  daily.push({ v: 2, no: k + 1, date, balls: makeOver(k, date).map(ballJson) });
}
const PACKS = 25, PER = 20; const practice = [];
for (let p = 0; p < PACKS; p++) { const overs = []; for (let o = 0; o < PER; o++) overs.push(makeOver(meta.days + p * PER + o, `practice ${p}/${o}`).map(ballJson)); practice.push(overs); }

// ---------- report ----------
const sel = daily.flatMap((d) => d.balls.map((b) => ({ date: d.date, q: b.q, level: b.level, d: b.d, known: b.known })));
const sorted = [...sel].sort((a, b) => a.d - b.d);
const reachable = daily.flatMap((d) => d.balls).map((b) => b.answers.some((a) => a[1] === 6 && outPlayers[a[0]][4] >= FAM));
const report = {
  rules: cfg.version, firstDate: cfg.firstDate, built: new Date().toISOString().slice(0, 10),
  questions: stats, poolSizes: Object.fromEntries(BANDS.map((b) => [b, pools[b].length])),
  dailyOvers: daily.length, practiceOvers: PACKS * PER, fallbacks, fallbackLog: fallbackLog.slice(0, 200), fallbackLogTotal: fallbackLog.length,
  dailyBalls: sel.length, dailyUniqueQuestions: new Set(daily.flatMap((d) => d.balls.map((b) => b.id))).size,
  familiarSixReachableShare: Math.round((reachable.filter(Boolean).length / reachable.length) * 1000) / 1000,
  easiest20: sorted.slice(0, 20), hardest20: sorted.slice(-20).reverse(),
  playersAppended: outPlayers.length - pub.length,
};
fs.mkdirSync(path.join(ROOT, 'docs', 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'data', 'v2-build-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ...report, easiest20: undefined, hardest20: undefined, fallbackLog: undefined }, null, 1));
if (DRY) process.exit(0);

// ---------- write ----------
for (const d of daily) fs.writeFileSync(path.join(WEB, 'daily', d.date + '.json'), JSON.stringify(d));
fs.mkdirSync(path.join(WEB, 'practice2'), { recursive: true });
practice.forEach((p, n) => fs.writeFileSync(path.join(WEB, 'practice2', n + '.json'), JSON.stringify(p)));
// fame column follows v2 (used only for one-word names on the client); v1 indices are untouched
players.forEach((_, i) => { if (remap.has(i)) outPlayers[remap.get(i)][4] = fame[i]; });
fs.writeFileSync(path.join(WEB, 'players.json'), JSON.stringify(outPlayers));
const nick = {}; for (const [n, i] of Object.entries(NICK)) if (remap.has(i)) nick[n] = remap.get(i);
fs.writeFileSync(path.join(WEB, 'nicknames.json'), JSON.stringify(nick));
const why = {}; for (const [i, t] of TIER) if (remap.has(i) && t.why) why[remap.get(i)] = t.why;
fs.writeFileSync(path.join(WEB, 'why.json'), JSON.stringify(why));
fs.writeFileSync(path.join(WEB, 'meta.json'), JSON.stringify({ ...meta, v2: { firstDate: cfg.firstDate, practicePacks: PACKS, practiceDir: 'practice2' }, built2: new Date().toISOString() }));
console.log('written');
