// Candidate Daily selector (NOT live). Builds a separate schedule for unpublished dates and fresh practice packs,
// simulates fan cohorts on it and on the live schedule, and writes a spoiler-free summary.
//   node scripts/build-candidate.js [--from 2026-12-28] [--out candidate] [--days N] [--packs N] [--no-sim] [--overs-per-date N] [--allow-past]
// Writes only inside --out (default candidate/, gitignored: it holds future answers) plus, unless --no-sim,
// docs/CANDIDATE.md and docs/data/candidate-summary.json (no future questions or answers in either).
// Scoring is the production rules-v2 code with balance.config.json; nothing in web/ or worker/ is read for writing.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const cfg = require('./balance.config.json');
const CC = require('./candidate.config.json');
const R = require('./lib/rules-v2');
const E = require('./lib/era');

// ---------- arguments ----------
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const FROM = arg('from', CC.defaultFrom);
const OUT = path.resolve(ROOT, arg('out', 'candidate'));
const NO_SIM = argv.includes('--no-sim');
const PACKS = +arg('packs', CC.practicePacks);
const PER_DATE = +arg('overs-per-date', CC.simulation.oversPerDate);
if (!/^\d{4}-\d{2}-\d{2}$/.test(FROM)) throw new Error('--from must be YYYY-MM-DD');
// published and in-progress overs stay as they are. The client's day key is the device's local date, so date D is in play
// from D 00:00 at UTC+14, which is still the day before in UTC: refuse any date up to and including tomorrow (UTC).
if (FROM < cfg.firstDate) throw new Error(`--from ${FROM} is before rules v2 (${cfg.firstDate}): those overs are published`);
const TODAY = process.env.SP_TODAY || new Date().toISOString().slice(0, 10); // SP_TODAY: tests only
const TOMORROW = new Date(new Date(TODAY + 'T00:00:00Z').getTime() + 864e5).toISOString().slice(0, 10);
if (FROM <= TOMORROW && !argv.includes('--allow-past')) throw new Error(`--from ${FROM} may already be in play somewhere (today or tomorrow UTC): pick a later date, or pass --allow-past for a dry comparison`);
const rel = path.relative(path.join(ROOT, 'web'), OUT);
if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('--out must not be inside web/: live files stay unchanged until release');

const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
const BQ = quiet(() => require('./build-questions.js')); // appearances + clue logic (writes nothing when required)
const V1 = quiet(() => require('./build-daily.js'));     // wording, Gen Z tiers
const V2 = quiet(() => require('./build-v2.js'));        // every scored question, production rules
const WEB = path.join(ROOT, 'web', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(WEB, 'meta.json')));
const players = V1.players; const P = BQ.P; const apps = BQ.apps;
const catById = new Map(BQ.cats.map((c) => [c.id, c]));
const FAM = cfg.familiar.threshold;
const fame = V2.fame;

const dayIndex = (d) => Math.round((new Date(d + 'T00:00:00Z') - new Date(meta.start + 'T00:00:00Z')) / 864e5);
const dateOf = (k) => new Date(new Date(meta.start + 'T00:00:00Z').getTime() + k * 864e5).toISOString().slice(0, 10);
const K0 = dayIndex(FROM);
if (K0 < 0 || K0 >= meta.days) throw new Error(`--from ${FROM} is outside the year of overs`);
const KEND = Math.min(meta.days, K0 + +(arg('days', meta.days)));

// ---------- audience ----------
const feat = P.map((p, i) => {
  const as = apps[i]; let intl = 0, lastIntl = 0, ipl = 0;
  for (const a of as) { if (a.fmt === 'IPL') ipl++; else { intl++; if (a.year > lastIntl) lastIntl = a.year; } }
  return { intl, lastIntl, ipl, tier: (V1.TIER.get(i) || {}).tier || 0 };
});
const COH = Object.keys(CC.cohorts);
const known = Object.fromEntries(COH.map((c) => [c, feat.map((f) => E.knows(CC.cohorts[c], f))]));
const cohortSize = Object.fromEntries(COH.map((c) => [c, known[c].filter(Boolean).length]));

// ---------- award years: the same lists build-data.js tags players from, read here only for the year ----------
const { parse } = require('csv-parse/sync');
const nrm = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const ALIAS = { 'steve smith': 'steven smith', 'vaibhav sooryavanshi': 'vaibhav suryavanshi' };
const AWARD_ROWS = [];
{
  const req = (f) => path.join(ROOT, 'data', 'requested', f);
  const rows = (f) => (fs.existsSync(req(f)) ? parse(fs.readFileSync(req(f)), { columns: true }) : []);
  for (const r of rows('task8_player_of_tournament.csv')) AWARD_ROWS.push({ tag: 'POT:' + r.tournament, year: +r.year, name: r.player_name });
  for (const r of rows('task8_icc_awards.csv')) AWARD_ROWS.push({ tag: 'ICC:' + r.award, year: +r.year, name: r.player_name });
  for (const r of rows('task_G_icc_awards_decade_and_2025.csv')) if (/Decade/.test(r.award)) AWARD_ROWS.push({ tag: 'ICC:' + r.award, year: +String(r.year).slice(-4), name: r.player_name });
}
const sameName = (a, b) => { a = ALIAS[nrm(a)] || nrm(a); b = ALIAS[nrm(b)] || nrm(b); if (a === b) return true; const x = a.split(' '), y = b.split(' '); return x[x.length - 1] === y[y.length - 1] && x[0][0] === y[0][0]; };
const awardYearsOf = (i) => (re) => {
  const tags = P[i].awards || []; let y = null;
  for (const r of AWARD_ROWS) if (re.test(r.tag) && tags.includes(r.tag) && sameName(r.name, P[i].name) && (y == null || r.year > y)) y = r.year;
  return y;
};

// ---------- annotate a question: dated evidence per answer, audience counts, type ----------
const CUT = { modern: CC.era.modern, y2007: CC.era.y2007 };
const isIpl = (A, B) => [A, B].some((c) => /IPL/.test(c.label) || c.kind === 'franchise' || /^tour:(ipl|oc|pc)$/.test(c.id) || c.id === 'awd:pot:ipl');
const reList = (xs) => xs.map((x) => new RegExp(x));
const T = CC.types; const favAch = reList(T.favouredAch), spAch = reList(T.specialistAch), spCar = reList(T.specialistCareer);
const specialistClue = (c) => T.specialist.includes(c.kind) || (c.kind === 'ach' && spAch.some((r) => r.test(c.id))) || (c.kind === 'career' && spCar.some((r) => r.test(c.id)));
const favouredClue = (c) => T.favoured.includes(c.kind) || (c.kind === 'ach' && favAch.some((r) => r.test(c.id)));
const altCfg = { ...cfg, scoring: { ...cfg.scoring, weights: CC.altWeights } };
const ANN = new Map(); const undatedFlags = new Map();
const qById = new Map(V2.Q.map((q) => [q.c.id, q]));
// band, runs and standard status (cheap); the dated evidence below runs only for questions that can be picked
const QUICK = new Map();
function quick(q0) {
  if (QUICK.has(q0.c.id)) return QUICK.get(q0.c.id);
  const ipl = isIpl(q0.A, q0.B);
  // no IPL age penalty: an IPL question is banded as if its familiar answers were recent
  let { diff, runs, famCount, t3 } = q0; let standard = !!q0.standard; let rebanded = false;
  if (ipl) {
    const d2 = R.difficulty({ A: q0.A, B: q0.B, familiarCount: famCount, tier3Count: t3, familiarYears: q0.ans.filter((a) => a.fame >= FAM).map(() => CC.ipl.neutralEra) }, cfg);
    if (d2.band !== diff.band) {
      rebanded = true; diff = d2; const sc = R.scoreQuestion(q0.ans, d2.band, cfg); runs = sc.runs;
      standard = !q0.excludedReason && !sc.allTie && famCount >= cfg.over.minFamiliar && d2.band !== 'specialist' && R.payoutCheck(q0.ans, runs, cfg).ok;
    }
  }
  const r = { ipl, diff, runs, famCount, t3, standard, rebanded }; QUICK.set(q0.c.id, r); return r;
}
// one clue for one player, cached: it depends only on the clue, the other clue's setting (joint questions) and the relation
const CLUE = new Map();
function clueOf(C, O, relation, i, ay) {
  const key = i + '|' + C.id + '|' + relation + '|' + (relation === 'joint' && C.scope !== 'career' ? O.id : '') + (C.scope === 'career' && relation === 'joint' ? '|' + O.id : '');
  let v = CLUE.get(key); if (!v) { v = E.clueDate(C, BQ.clueApps(C, O, relation, P[i], apps[i]), ay); CLUE.set(key, v); } return v;
}
function annotate(id) {
  if (ANN.has(id)) return ANN.get(id);
  const q0 = qById.get(id); if (!q0) { ANN.set(id, null); return null; }
  const A = catById.get(q0.c.a), B = catById.get(q0.c.b);
  const relation = q0.c.rel;
  const { ipl, diff, runs, famCount, t3, standard, rebanded } = quick(q0);
  const ans = q0.ans.map((a, k) => {
    const ay = awardYearsOf(a.i);
    const clues = [clueOf(A, B, relation, a.i, ay), clueOf(B, A, relation, a.i, ay)];
    const year = E.answerYear(clues);
    const iplYears = clues.filter((c) => c.ipl).flatMap((c) => c.years);
    return { i: a.i, runs: runs[k], fame: a.fame, year, clues, iplYears };
  });
  const missing = ans.filter((a) => a.clues.some((c) => c.missing)).length;
  const undated = [A, B].filter((c, k) => ans.some((a) => a.clues[k].missing)).map((c) => c.id);
  if (undated.length) undatedFlags.set(id, { clues: undated, answers: missing });
  const fan = ans.filter((a) => known.fan2015[a.i]);
  const plausible = fan.filter((a) => E.passes(a.year, CUT.y2007));
  const era = E.ballEra(fan.map((a) => a.year), CUT);
  const top = [...fan].sort((x, y) => y.fame - x.fame).slice(0, CC.repeats.topN).map((a) => a.i);
  const iplY = fan.flatMap((a) => a.iplYears).sort((x, y) => x - y);
  const specialist = specialistClue(A) || specialistClue(B);
  const iconic = [A, B].every((c) => CC.iconic.allowedKinds.includes(c.kind)) && t3 >= CC.iconic.minTier3 && !specialist;
  const r = {
    id, c: q0.c, A: q0.A, B: q0.B, diff, band: diff.band, runs, standard, rebanded, ipl, ans, era, top, specialist, iconic,
    favoured: favouredClue(A) && favouredClue(B), plausible: plausible.length, t3, famCount, missing, undated,
    bucket: ipl && iplY.length ? E.iplBucket(iplY[iplY.length >> 1]) : null, iplSeasons: [...new Set(iplY)],
    cx: diff.parts.complexity, ids: q0.ans.map((a) => a.i),
  };
  ANN.set(id, r); return r;
}

// ---------- wording: the v1/v2 template, with fixes for joint clues that read badly (published overs keep their text) ----------
const wording = (c) => V1.question(c)
  .replace(' (any format) in ', ' in ')
  .replace('has played in a World Cup final (ODI or T20) in a T20I', 'has played in a T20 World Cup final')
  .replace('has played in a World Cup final (ODI or T20) in an ODI', 'has played in an ODI World Cup final')
  .replace(/ in (UAE|West Indies)\b/g, ' in the $1')
  .replace(/has played in (the )?([A-Z][\w ]*?) against \2\b/, 'has played against $2 in $1$2');
// Test/ODI hat-tricks 2002-2006 are incomplete (Cricsheet has only part of those years; the supplied list stops at 2001):
// a hat-trick clue is used only where it cannot be met by one of them (T20I, IPL, a franchise, the 2010s or 2020s)
const HAT = new Set(['ach:hat', 'ach:hat:Test', 'ach:hat:ODI']);
const SAFE_CTX = new Set(['fmt:T20I', 'fmt:IPL', 'dec:2010', 'dec:2020']);
const hatGap = (q) => { const h = [q.A, q.B].find((c) => HAT.has(c.id)); if (!h) return false; const o = h === q.A ? q.B : q.A; return !(q.c.rel === 'joint' && (SAFE_CTX.has(o.id) || o.kind === 'franchise')); };
// "away in Asia / SENA" only reads naturally with a country, style, format, feat or career clue, and never with the IPL
const awkward = (q) => q.c.rel === 'joint' && [q.A, q.B].some((c) => c.kind === 'region') && [q.A, q.B].some((c) => ['franchise', 'host', 'opponent'].includes(c.kind) || /ipl/i.test(c.id));

// ---------- seeded generator ----------
// SP_SEED: a private seed for the real Step B build, so the public code alone cannot regenerate the schedule
let seed = process.env.SP_SEED ? Number(process.env.SP_SEED) >>> 0 : CC.seed;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const BANDS = ['very easy', 'easy', 'medium', 'hard'];
const pools = Object.fromEntries(BANDS.map((b) => [b, []]));
for (const q0 of V2.Q) { const k = quick(q0); if (k.standard && pools[k.diff.band]) { const q = annotate(q0.c.id); if (!awkward(q) && !hatGap(q)) pools[k.diff.band].push(q); } }
for (const b of BANDS) shuffle(pools[b]);
const ptr = Object.fromEntries(BANDS.map((b) => [b, 0]));

// ---------- history: live overs before --from keep their cooldown and era window ----------
const lastUsed = new Map(); const eraByDay = new Map();
const liveFiles = new Map();
for (let k = 0; k < meta.days; k++) {
  const d = dateOf(k); const f = path.join(WEB, 'daily', d + '.json'); if (!fs.existsSync(f)) continue;
  const o = JSON.parse(fs.readFileSync(f)); liveFiles.set(d, o);
  if (k < K0) { o.balls.forEach((b) => lastUsed.set(b.id, k)); eraByDay.set(k, o.balls.map((b) => (annotate(b.id) || {}).era || 'unknown')); }
}

// published practice packs (v1, v2) are public with their answers: the daily prefers questions not in them (a preference
// dropped before any other), and never takes one until 75 days after today
const seenPractice = new Set();
for (const dir of ['practice', 'practice2']) { const d = path.join(WEB, dir); if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) JSON.parse(fs.readFileSync(path.join(d, f))).flat().forEach((b) => seenPractice.add(b.id)); }
const TODAY_K = dayIndex(TODAY);
// which daily overs (day numbers) used a question: a reused question should not come back beside one from the same over
const usedOn = new Map();
for (const [d, o] of liveFiles) if (d < FROM) o.balls.forEach((b) => usedOn.set(b.id, (usedOn.get(b.id) || []).concat(dayIndex(d))));
const sameOverAgain = (q, over) => { const a = usedOn.get(q.id); if (!a) return false; return over.some((o) => (usedOn.get(o.id) || []).some((k) => a.includes(k))); };
const seenSince = (q, day, min) => !seenPractice.has(q.id) || day - TODAY_K >= min;
// practice3 is public too: once the daily year is built, none of its questions may go into a practice pack
const dailyOnly = new Set();
const COOL = CC.cooldown;

// ---------- selector ----------
const MIN = CC.familiarMinPerSlot; const ERA = CC.era;
const shortGap = []; let seenUsed = 0; let shortCool = false; // shortCool: every preference kept, the 75-day minimum gap instead of 120
 const fallbackLog = []; const shortages = []; const repeatFlags = [];
const easier = { hard: 'medium', medium: 'easy', easy: 'very easy' };
const isVenue = (q) => q.A.kind === 'venue' || q.B.kind === 'venue';
const pre2000 = (q) => q.diff.parts.decade != null && q.diff.parts.decade < 2000;
let rotation = 0;
function eraOk(q, over, s, day, daily) {
  const eras = over.map((o) => o.era).concat(q.era);
  if (ERA.modernSlots.includes(s) && q.era !== 'modern') return false;
  const modern = eras.filter((e) => e === 'modern').length, left = 5 - s;
  if (modern + left < ERA.minModernPerOver) return false;
  if (eras.filter((e) => e === 'pre07').length > 6 - ERA.min2007PerOver) return false;
  if (q.era === 'pre07') {
    if (!q.iconic) return false;
    if (daily) { let n = 1; for (let k = day - ERA.windowDays + 1; k < day; k++) n += (eraByDay.get(k) || []).filter((e) => e === 'pre07').length; if (n > ERA.maxPre2007InWindow) return false; }
  }
  return true;
}
function repeatOver(over, q) {
  const c = new Map(); for (const o of over.concat(q)) for (const i of o.top) c.set(i, (c.get(i) || 0) + 1);
  return [...c.values()].some((n) => n > CC.repeats.maxBalls);
}
// level 0: every preference; 1: minimum cooldown (75), no type/rotation preference; 2: the old soft preferences relaxed too;
// 3: same as 2 one band easier; 4: era and audience minimums relaxed (a shortage, reported). Never a harder band.
function fits(q, over, s, day, slot, level, daily, seen) {
  const cool = level >= 1 || shortCool ? COOL.minimumDays : COOL.preferredDays;
  if (!daily && dailyOnly.has(q.id)) return false; // every level: practice never spoils a future daily
  if (daily && !seen && seenPractice.has(q.id)) return false;
  if (daily && !seenSince(q, day, COOL.minimumDays) && level < 4) return false;
  if (lastUsed.has(q.id) && day - lastUsed.get(q.id) < cool) return false;
  if (over.some((o) => o.id === q.id)) return false;
  if (level < 4) {
    if (q.plausible < MIN[s]) return false;
    if (!eraOk(q, over, s, day, daily)) return false;
    if (repeatOver(over, q)) return false; // audited as a rule: kept until the last-resort level
  }
  if (level === 0) {
    if (daily && sameOverAgain(q, over)) return false;
    if (q.specialist && over.filter((o) => o.specialist).length >= T.maxSpecialistPerOver) return false;
    if (q.specialist && q.plausible < 2 * MIN[s]) return false;
  }
  if (level >= 2) return true;
  if (q.t3 < slot.minTier3) return false;
  if (over.some((o) => [o.c.a, o.c.b].some((x) => x === q.c.a || x === q.c.b))) return false;
  if (isVenue(q) && over.filter(isVenue).length >= cfg.over.maxVenueClues) return false;
  if (q.ipl && over.filter((o) => o.ipl).length >= cfg.over.maxIpl) return false;
  if (pre2000(q) && over.filter(pre2000).length >= cfg.over.maxPre2000) return false;
  if (over.some((o) => R.jaccard(o.ids, q.ids) > cfg.over.maxJaccard)) return false;
  return true;
}
// IPL rotation keeps the IPL share the pool gives, and swaps an IPL question for one from the season bucket whose turn it is
function take(band, over, s, day, slot, level, daily, rot, seen) {
  const pool = pools[band]; if (!pool.length) return null;
  for (let tries = 0; tries < pool.length; tries++) {
    // a fresh order each time the scan wraps, so questions freed by the cooldown on the same day do not come back together
    if (ptr[band] >= pool.length) { ptr[band] = 0; shuffle(pool); }
    const q = pool[ptr[band]++];
    if (!fits(q, over, s, day, slot, level, daily, seen)) continue;
    const want = CC.ipl.rotate[rotation % CC.ipl.rotate.length];
    if (rot && q.ipl && q.bucket && q.bucket !== want) {
      const k0 = iptr[band] || 0;
      for (let j = 0; j < pool.length; j++) {
        const k = (k0 + j) % pool.length; const q2 = pool[k];
        if (q2.ipl && q2.bucket === want && fits(q2, over, s, day, slot, level, daily, seen)) { iptr[band] = k + 1; return q2; }
      }
    }
    return q;
  }
  return null;
}
const iptr = {};
function makeOver(day, label, daily, dry) {
  const over = [];
  cfg.over.slots.forEach((slot, s) => {
    let q = null, used = null;
    // seen: may use a question from a published practice pack; short: every preference kept, the minimum gap instead of
    // the preferred one. Both are tried before any other preference is relaxed.
    const steps = [[0, slot.band, true, false], [0, slot.band, false, false], [0, slot.band, true, true], [0, slot.band, false, true], [0, slot.band, false, true, true], [1, slot.band, false, true], [2, slot.band, false, true], [3, easier[slot.band], false, true], [4, slot.band, false, true], [4, easier[slot.band], false, true]];
    for (const [level, band, rot, seen, short] of steps) {
      if (!band) continue;
      shortCool = !!short;
      q = take(band, over, s, day, slot, level, daily, rot, seen);
      if (q) { used = { level, band, rot, seen, short: !!short }; break; }
    }
    shortCool = false;
    if (q && used.short && !dry) shortGap.push(label);
    if (!q) throw new Error(`no question for ${label} ball ${s + 1} (${slot.band})`);
    if (!dry) {
      if (used.level > 0 || used.band !== slot.band) fallbackLog.push({ over: label, ball: s + 1, wanted: slot.band, got: used.band, step: used.level });
      if (used.level === 4) shortages.push({ over: label, ball: s + 1, band: used.band });
      if (q.ipl && q.bucket) rotation++;
      if (daily && seenPractice.has(q.id)) seenUsed++;
      lastUsed.set(q.id, day);
      if (daily) usedOn.set(q.id, (usedOn.get(q.id) || []).concat(day));
    }
    over.push(q);
  });
  if (!dry) {
    if (daily) eraByDay.set(day, over.map((q) => q.era));
    const c = new Map(); over.forEach((q, b) => q.top.forEach((i) => c.set(i, [...(c.get(i) || []), b + 1])));
    for (const [i, balls] of c) if (balls.length > CC.repeats.maxBalls) repeatFlags.push({ over: label, player: players[i].name, balls });
  }
  return over;
}

// ---------- player indices: keep the published players.json order ----------
const pub = JSON.parse(fs.readFileSync(path.join(WEB, 'players.json')));
const keyOf = (name, nation, from, to) => [name, nation, from, to].join('|');
const slots = new Map(); pub.forEach((p, k) => { const key = keyOf(p[0], p[1], p[2], p[3]); slots.set(key, [...(slots.get(key) || []), k]); });
const remap = new Map();
players.forEach((p, i) => { const s = slots.get(keyOf(p.name, p.nation, p.from, p.to)); if (s && s.length) remap.set(i, s.shift()); });
const back = new Map([...remap].map(([i, k]) => [k, i]));
const outPlayers = pub.map((p) => [...p]); let appended = 0;
function idx(i) {
  if (!remap.has(i)) { remap.set(i, outPlayers.length); back.set(outPlayers.length, i); outPlayers.push([players[i].name, players[i].nation, players[i].from, players[i].to, fame[i]]); appended++; }
  return remap.get(i);
}
function ballJson(q, s) {
  const slot = cfg.over.slots[s]; const joint = q.c.rel === 'joint';
  const a0 = qById.get(q.id).ans;
  return {
    id: q.id, q: wording(q.c), n: q.ans.length, known: q.famCount, level: q.band, d: q.diff.D, t: slot.seconds, rel: joint ? 'joint' : 'indep',
    answers: a0.map((a, k) => (joint ? [idx(a.i), q.runs[k], a.m] : [idx(a.i), q.runs[k], a.m, a.mA, a.mB])),
  };
}

// ---------- build ----------
const daily = [];
for (let k = K0; k < KEND; k++) { const date = dateOf(k); daily.push({ v: 2, no: k + 1, date, balls: makeOver(k, date, true).map(ballJson) }); }
daily.forEach((d) => d.balls.forEach((b) => dailyOnly.add(b.id)));
const PER = CC.oversPerPack; const practice = [];
for (let p = 0; p < PACKS; p++) { const overs = []; for (let o = 0; o < PER; o++) overs.push(makeOver(meta.days + p * PER + o, `practice ${p}/${o}`, false).map(ballJson)); practice.push(overs); }

fs.mkdirSync(path.join(OUT, 'daily'), { recursive: true });
fs.mkdirSync(path.join(OUT, CC.practiceDir), { recursive: true });
for (const d of daily) fs.writeFileSync(path.join(OUT, 'daily', d.date + '.json'), JSON.stringify({ v: d.v, no: d.no, date: d.date, balls: d.balls }));
practice.forEach((p, n) => fs.writeFileSync(path.join(OUT, CC.practiceDir, n + '.json'), JSON.stringify(p)));
if (appended) fs.writeFileSync(path.join(OUT, 'players.json'), JSON.stringify(outPlayers));
fs.writeFileSync(path.join(OUT, 'meta.patch.json'), JSON.stringify({ v3: { from: FROM, practicePacks: PACKS, practiceDir: CC.practiceDir, practiceVersion: CC.practiceVersion } }, null, 1));
// audit (no spoilers): written on every build so tests can check the rules without the simulation
const asSched = (overs, label) => overs.map((o, k) => ({ date: label(o, k), balls: o.map((b) => ({ q: annotate(b.id) })) }));
const audit = {
  from: FROM, to: dateOf(KEND - 1), dailyOvers: daily.length, practiceOvers: PACKS * PER,
  daily: ruleAudit(asSched(daily.map((d) => d.balls), (o, k) => daily[k].date), true),
  practice: ruleAudit(asSched(practice.flat(), (o, k) => 'p' + k), false),
  sixes: sixAudit(), separation: separationAudit(), fallbacks: fallbackLog.length, shortages: shortages.length, repeatFlags: repeatFlags.length,
};
fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(audit, null, 1));

// ---------- isolated local preview (--preview <dir>): 12 themed overs from questions that are in no schedule ----------
// A copy of web/ whose Practice Nets play only these overs. Local only (gitignored), never deployed.
const PREVIEW = arg('preview', null);
if (PREVIEW) {
  const dir = path.resolve(ROOT, PREVIEW);
  const r2 = path.relative(path.join(ROOT, 'web'), dir); if (!r2.startsWith('..') && !path.isAbsolute(r2)) throw new Error('--preview must not be inside web/');
  const has = (q, re) => re.test(q.c.a) || re.test(q.c.b);
  const THEMES = [
    ['Modern IPL', (q) => q.ipl && q.bucket === 'recent'],
    ['Early IPL', (q) => q.ipl && (q.bucket === 'early' || has(q, /^ipl:(Deccan Chargers|Kochi Tuskers|Pune Warriors|Gujarat Lions|Rising Pune Supergiant)$/))],
    ['International cricket', (q) => !q.ipl && has(q, /^team:/)],
    ['World Cups', (q) => has(q, /^(tour:(odiwc|t20wc|wcfinal)|awd:pot:icc)$/)],
    ['Franchise history', (q) => has(q, /^(tour:(ipl|oc|pc)|ach:capt:IPL|awd:pot:ipl)$/)],
    ['All-rounders', (q) => has(q, /^(car:runs|ach:(100|50):)/) && has(q, /^(car:wk|ach:(5w|4w):)/) || has(q, /^car:allfmt$/)],
    ['Fast bowlers', (q) => has(q, /^sty:(raf|lapace)$/)],
    ['Spinners', (q) => has(q, /^sty:(off|leg|lspin)$/)],
    ['Memorable achievements', (q) => has(q, /^ach:(hat|200|debut100|10w|6s)/) || has(q, /^ach:hat$/)],
    ['Mixed', () => false], ['Mixed', () => false], ['Mixed', () => false],
  ];
  const blocked = new Set([...liveFiles.values()].flatMap((o) => o.balls.map((b) => b.id)).concat(daily.flatMap((d) => d.balls.map((b) => b.id))).concat(practice.flat(2).map((b) => b.id)));
  for (const id of seenPractice) blocked.add(id); // published v1 and v2 practice packs
  const saved = new Map(lastUsed); const savedP = { ...ptr };
  for (const id of blocked) lastUsed.set(id, 4e9); // "used in the future": day - 4e9 < cooldown always blocks it
  const overs = []; const key = [];
  THEMES.forEach(([theme, pred], t) => {
    const day = 2e9 + 1000 + t * 200; const over = [];
    cfg.over.slots.forEach((slot, s) => {
      let q = null;
      const themed = over.filter(pred).length < 3;
      for (const [level, band] of [[0, slot.band], [1, slot.band], [2, slot.band], [3, easier[slot.band]], [4, slot.band]]) {
        if (!band || !pools[band]) continue;
        if (themed) { const pool = pools[band]; for (let j = 0; j < pool.length && !q; j++) { const c = pool[(ptr[band] + j) % pool.length]; if (pred(c) && fits(c, over, s, day, slot, level, false)) q = c; } }
        if (!q) q = take(band, over, s, day, slot, level, false);
        if (q) break;
      }
      if (!q) throw new Error('preview: no question for ' + theme + ' ball ' + (s + 1));
      lastUsed.set(q.id, 4e9); over.push(q);
    });
    overs.push(over.map(ballJson));
    key.push({ over: t + 1, theme, balls: over.map((q, s) => ({ ball: s + 1, band: q.band, era: q.era, themed: pred(q), question: wording(q.c), validAnswers: q.ans.length, familiarToFan2015: q.plausible })) });
  });
  lastUsed.clear(); for (const [k, v] of saved) lastUsed.set(k, v); Object.assign(ptr, savedP);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'web'), dir, { recursive: true, filter: (src) => !src.includes(path.join('data', 'daily')) });
  fs.mkdirSync(path.join(dir, 'data', 'preview'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'preview', '0.json'), JSON.stringify(overs));
  if (appended) fs.writeFileSync(path.join(dir, 'data', 'players.json'), JSON.stringify(outPlayers));
  const m = JSON.parse(fs.readFileSync(path.join(WEB, 'meta.json')));
  fs.writeFileSync(path.join(dir, 'data', 'meta.json'), JSON.stringify({ ...m, v3: { from: '9999-12-31', practicePacks: 1, practiceDir: 'preview' }, preview: true }));
  fs.writeFileSync(path.join(dir, 'PREVIEW-KEY.json'), JSON.stringify(key, null, 1));
  console.log(`preview: ${overs.length} overs -> ${path.relative(ROOT, dir)} (SP_ROOT=${path.relative(ROOT, dir)} node scripts/serve.js)`);
}
console.log(`candidate: ${daily.length} daily overs from ${FROM}, ${PACKS} practice packs -> ${path.relative(ROOT, OUT)}`);
if (NO_SIM) return;

// ================= evaluation =================
const ann = (id) => annotate(id);
// a ball as the simulator sees it: answers in P indices with the runs actually stored in the file
function simBall(b) {
  const q = ann(b.id); if (!q) throw new Error('unknown question ' + b.id);
  const runs = new Map(); for (const a of b.answers) runs.set(back.get(a[0]), a[1]);
  const byI = new Map(q.ans.map((a) => [a.i, a]));
  const recallSet = {};
  for (const c of COH) {
    const C = CC.cohorts[c];
    recallSet[c] = q.ans.filter((a) => known[c][a.i] && (feat[a.i].tier >= 3 || E.passes(a.year, C.eventFrom ?? 0))).map((a) => a.i);
  }
  const famAll = q.ans.filter((a) => a.fame >= FAM).map((a) => a.i);
  return { id: b.id, q, runs, byI, recallSet, famAll, alt: null };
}

let sseed = CC.simulation.seed;
const srnd = () => ((sseed = (sseed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pickW = (ids, alpha) => {
  if (!ids.length) return null;
  if (alpha == null) return ids.reduce((a, b) => (fame[b] > fame[a] ? b : a));
  const w = ids.map((i) => Math.pow(Math.max(1, fame[i]), alpha)); const tot = w.reduce((s, x) => s + x, 0);
  let r = srnd() * tot; for (let k = 0; k < ids.length; k++) { r -= w[k]; if (r <= 0) return ids[k]; } return ids[ids.length - 1];
};
const BANDP = { 'very easy': 0, easy: 1, medium: 2, hard: 3, specialist: 3 };
const PROFILES = { ...Object.fromEntries(COH.map((c) => [c, { label: CC.cohorts[c].label, kind: 'cohort', c }])), baseline: { label: CC.baseline.label, kind: 'fixed' } };
// one ball for one fan -> picked player (P index) or null
function playBall(sb, prof) {
  if (prof.kind === 'fixed') {
    if (srnd() >= CC.baseline.p[BANDP[sb.q.band]]) return null;
    return pickW(sb.famAll, CC.baseline.alpha);
  }
  const C = CC.cohorts[prof.c]; const F = sb.recallSet[prof.c];
  const r = C.recall * (1 - sb.q.cx / CC.recallModel.complexityScale);
  const pc = CC.recallModel.ceiling[BANDP[sb.q.band]] * (1 - Math.pow(1 - r, F.length));
  if (srnd() >= pc) return null;
  return pickW(F, C.alpha);
}
function altRuns(sb) {
  if (sb.alt) return sb.alt;
  const q0 = qById.get(sb.id); const sc = R.scoreQuestion(q0.ans, sb.q.band, altCfg);
  sb.alt = new Map(q0.ans.map((a, k) => [a.i, sc.runs[k]])); return sb.alt;
}
function simulate(schedule, withAlt) {
  const res = {};
  for (const [name, prof] of Object.entries(PROFILES)) {
    const totals = [], alt = [], correct = [], perDate = [];
    for (const day of schedule) {
      const dt = [];
      for (let n = 0; n < PER_DATE; n++) {
        let t = 0, ta = 0, c = 0;
        for (const sb of day.balls) { const i = playBall(sb, prof); if (i == null) continue; c++; t += sb.runs.get(i); if (withAlt) ta += altRuns(sb).get(i); }
        totals.push(t); correct.push(c); dt.push(t); if (withAlt) alt.push(ta);
      }
      perDate.push({ date: day.date, median: med(dt), totals: dt });
    }
    res[name] = { all: stats(totals, correct), perDate, alt: withAlt ? stats(alt, correct) : null };
  }
  return res;
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const { lo, hi } = CC.simulation.target;
function stats(tot, cor) {
  const n = tot.length; const share = (f) => +(tot.filter(f).length / n).toFixed(3);
  return { overs: n, median: med(tot), mean: +(tot.reduce((s, x) => s + x, 0) / n).toFixed(2), under12: share((t) => t < lo), in12to20: share((t) => t >= lo && t <= hi), over20: share((t) => t > hi), fivePlusCorrect: cor ? +(cor.filter((c) => c >= 5).length / n).toFixed(3) : null };
}
const candSched = daily.map((d) => ({ date: d.date, balls: d.balls.map(simBall) }));
const liveSched = daily.map((d) => ({ date: d.date, balls: liveFiles.get(d.date).balls.map(simBall) }));
const simCand = simulate(candSched, true);
const simLive = simulate(liveSched, false);
const dateSummary = (r) => { const meds = r.perDate.map((p) => p.median); return { dates: meds.length, medianOfDateMedians: med(meds), datesMedianInRange: +(meds.filter((m) => m >= lo && m <= hi).length / meds.length).toFixed(3), datesMedianUnder12: meds.filter((m) => m < lo).length, datesMedianOver20: meds.filter((m) => m > hi).length, worstDateMedian: Math.min(...meds), bestDateMedian: Math.max(...meds) }; };

// ---------- audits ----------
const eraCount = (sched) => { const c = { modern: 0, '07': 0, pre07: 0 }; sched.forEach((d) => d.balls.forEach((b) => c[b.q.era]++)); return c; };
function ruleAudit(sched, daily) {
  const v = { ballsOneTwoNotModern: 0, oversUnder4Modern: 0, oversOver1Pre07: 0, windowsOver2Pre07: 0, pre07NotIconic: 0, familiarBelowMin: 0, repeatTop3: 0, harderThanSlot: 0, sameQuestionTwice: 0 };
  const order = ['very easy', 'easy', 'medium', 'hard'];
  sched.forEach((d, k) => {
    const q = d.balls.map((b) => b.q);
    if (q.slice(0, 2).some((x) => x.era !== 'modern')) v.ballsOneTwoNotModern++;
    if (q.filter((x) => x.era === 'modern').length < ERA.minModernPerOver) v.oversUnder4Modern++;
    if (q.filter((x) => x.era === 'pre07').length > 6 - ERA.min2007PerOver) v.oversOver1Pre07++;
    v.pre07NotIconic += q.filter((x) => x.era === 'pre07' && !x.iconic).length;
    q.forEach((x, s) => { if (x.plausible < MIN[s]) v.familiarBelowMin++; if (order.indexOf(x.band) > order.indexOf(cfg.over.slots[s].band)) v.harderThanSlot++; });
    const c = new Map(); q.forEach((x) => x.top.forEach((i) => c.set(i, (c.get(i) || 0) + 1))); if ([...c.values()].some((n) => n > CC.repeats.maxBalls)) v.repeatTop3++;
    if (new Set(q.map((x) => x.id)).size < 6) v.sameQuestionTwice++;
    if (daily && k >= ERA.windowDays - 1) { let n = 0; for (let j = k - ERA.windowDays + 1; j <= k; j++) n += sched[j].balls.filter((b) => b.q.era === 'pre07').length; if (n > ERA.maxPre2007InWindow) v.windowsOver2Pre07++; }
  });
  return v;
}
function iplAudit(sched) {
  const seasons = {}; for (let y = 2008; y <= 2026; y++) seasons[y] = 0;
  const buckets = { early: 0, middle: 0, recent: 0 }; let iplBalls = 0;
  sched.forEach((d) => d.balls.forEach((b) => { if (!b.q.ipl) return; iplBalls++; if (b.q.bucket) buckets[b.q.bucket]++; b.q.iplSeasons.forEach((y) => { if (y in seasons) seasons[y]++; }); }));
  return { iplBalls, buckets, ballsTouchingSeason: seasons };
}
function typeMix(sched) { let fav = 0, spec = 0, n = 0; const kinds = {}; sched.forEach((d) => d.balls.forEach((b) => { n++; if (b.q.favoured) fav++; if (b.q.specialist) spec++; for (const c of [b.q.A, b.q.B]) kinds[c.kind] = (kinds[c.kind] || 0) + 1; })); return { balls: n, bothCluesFavoured: fav, specialist: spec, clueKinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1])) }; }
// a six must be in the top 15% of ALL valid answers (rules v2); recheck every six on every candidate ball
function sixAudit() {
  let sixes = 0, bad = 0, mismatch = 0, ballsWithSix = 0, ballsChecked = 0;
  for (const b of daily.flatMap((d) => d.balls).concat(practice.flat(2))) {
    ballsChecked++; const q0 = qById.get(b.id); const q = annotate(b.id);
    const sc = R.scoreQuestion(q0.ans, q.band, cfg); const allR = [...sc.R].sort((x, y) => x - y);
    let has = false;
    sc.R.forEach((r, k) => {
      let below = 0, eq = 0; for (const x of allR) { if (x < r) below++; else if (x === r) eq++; }
      const pAll = (below + 0.5 * eq) / allR.length;
      if (b.answers[k][1] === 6) { sixes++; has = true; if (pAll < 1 - cfg.scoring.sixTopShareOfAll) bad++; }
    });
    if (has) ballsWithSix++;
    if (sc.runs.some((x, k) => x !== b.answers[k][1])) mismatch++; // stored runs must equal the production scorer
  }
  return { ballsChecked, ballsWithSix, sixes, sixOutsideTop15: bad, runsDifferFromScorer: mismatch };
}
// repeat gaps (days) between uses of one daily question, from the live overs before --from through the candidate year;
// practice/daily overlap must be 0 (practice packs are public)
function clumping() {
  const byQ = new Map(); daily.forEach((d, k) => d.balls.forEach((b) => byQ.set(b.id, (byQ.get(b.id) || []).concat(k))));
  const pair = new Map(); for (const ks of byQ.values()) for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const key = ks[i] + ',' + ks[j]; pair.set(key, (pair.get(key) || 0) + 1); }
  const v = [...pair.values()];
  return { maxSharedBetweenTwoOvers: v.length ? Math.max(...v) : 0, overPairsSharing2Plus: v.filter((n) => n >= 2).length, overPairsSharing3Plus: v.filter((n) => n >= 3).length };
}
function separationAudit() {
  const uses = new Map();
  for (const [d, o] of liveFiles) if (d < FROM) o.balls.forEach((b) => uses.set(b.id, (uses.get(b.id) || []).concat(dayIndex(d))));
  for (const d of daily) d.balls.forEach((b) => uses.set(b.id, (uses.get(b.id) || []).concat(dayIndex(d.date))));
  const gaps = []; for (const ks of uses.values()) { ks.sort((a, b) => a - b); for (let j = 1; j < ks.length; j++) gaps.push(ks[j] - ks[j - 1]); }
  gaps.sort((a, b) => a - b);
  const pIds = new Set(practice.flat(2).map((b) => b.id));
  const dIds = new Set(daily.flatMap((d) => d.balls.map((b) => b.id)));
  return { dailyBalls: daily.length * 6, dailyUnique: dIds.size, repeatedQuestions: [...uses.values()].filter((k) => k.length > 1).length, repeats: gaps.length,
    minGapDays: gaps[0] ?? null, gapsUnder75: gaps.filter((g) => g < 75).length, gapsUnder120: gaps.filter((g) => g < 120).length,
    practiceBalls: practice.flat(2).length, practiceUnique: pIds.size, practiceInDaily: [...pIds].filter((i) => dIds.has(i)).length,
    dailyFromPublishedPractice: seenUsed, ...clumping(), picksAtMinimumGap: { daily: shortGap.filter((l) => !/^practice/.test(l)).length, practice: shortGap.filter((l) => /^practice/.test(l)).length } };
}
// a sanity check that "played for" means an appearance, and defunct franchises stay separate
function franchiseAudit() {
  const out = {};
  for (const [a, b] of [['ipl:Deccan Chargers', 'ipl:SRH'], ['ipl:Gujarat Lions', 'ipl:GT']]) {
    const A = catById.get(a), B = catById.get(b);
    const withApps = (C) => P.map((p, i) => i).filter((i) => apps[i].some((x) => x.fmt === 'IPL' && x.team === C.dims.franchise));
    const sa = withApps(A), sb = new Set(withApps(B));
    out[a + ' vs ' + b] = { teamA: A.dims.franchise, teamB: B.dims.franchise, playersA: sa.length, playersB: sb.size, both: sa.filter((i) => sb.has(i)).length };
  }
  return out;
}

// ---------- weakest overs (private: they name future questions) ----------
const fanDates = simCand.fan2015.perDate.map((p, k) => ({ date: p.date, median: p.median, k })).sort((a, b) => Math.abs(b.median - 15) - Math.abs(a.median - 15) || a.median - b.median);
const weakest = fanDates.slice(0, 20).map(({ date, median, k }) => {
  const d = candSched[k];
  return { date, fan2015Median: median, baselineMedian: simCand.baseline.perDate[k].median,
    balls: d.balls.map((b, s) => ({ ball: s + 1, band: b.q.band, era: b.q.era, plausible: b.q.plausible, recallFan2015: b.recallSet.fan2015.length, complexity: b.q.cx, q: wording(b.q.c) })) };
});
const weakReasons = weakest.map((w) => ({ date: w.date, fan2015Median: w.fan2015Median, thinBalls: w.balls.filter((b) => b.recallFan2015 < 4).map((b) => b.ball), hardBalls: w.balls.filter((b) => b.complexity >= 40).map((b) => b.ball) }));

// ---------- six new non-scheduled sample prompts, with 4- and 5-correct traces ----------
const scheduled = new Set([...liveFiles.values()].flatMap((o) => o.balls.map((b) => b.id)).concat(daily.flatMap((d) => d.balls.map((b) => b.id))).concat(practice.flat(2).map((b) => b.id)));
const saveSeed = seed; const savedPtr = { ...ptr }; const savedLast = new Map(lastUsed);
for (const id of scheduled) lastUsed.set(id, 1e9); // anything scheduled is "just used": never picked
const sampleOver = makeOver(1e9 + 7, 'sample', false, true);
seed = saveSeed; Object.assign(ptr, savedPtr); lastUsed.clear(); for (const [k, v] of savedLast) lastUsed.set(k, v);
const sample = sampleOver.map((q, s) => {
  const obvious = q.ans.filter((a) => known.fan2015[a.i]).sort((x, y) => y.fame - x.fame);
  const rare = q.ans.filter((a) => known.fan2015[a.i]).sort((x, y) => x.fame - y.fame)[0];
  return { ball: s + 1, slot: cfg.over.slots[s].band, band: q.band, era: q.era, seconds: cfg.over.slots[s].seconds, question: wording(q.c), answers: q.ans.length, familiarToFan2015: q.plausible,
    obviousPick: { player: players[obvious[0].i].name, runs: obvious[0].runs }, rarerFamiliarPick: { player: players[rare.i].name, runs: rare.runs } };
});
const trace = (missed) => { const balls = sample.map((b) => (missed.includes(b.ball) ? { ball: b.ball, pick: 'missed (wrong, leave or timeout)', runs: 0 } : { ball: b.ball, pick: b.obviousPick.player, runs: b.obviousPick.runs })); return { balls, total: balls.reduce((s, b) => s + b.runs, 0) }; };
const traces = { fourCorrect: trace([5, 6]), fiveCorrect: trace([6]), fiveCorrectRarerNames: (() => { const balls = sample.map((b) => (b.ball === 6 ? { ball: 6, pick: 'missed', runs: 0 } : { ball: b.ball, pick: b.rarerFamiliarPick.player, runs: b.rarerFamiliarPick.runs })); return { balls, total: balls.reduce((s, b) => s + b.runs, 0) }; })() };

// ---------- schedule diff (spoiler-free counts) ----------
const diff = daily.map((d) => { const live = liveFiles.get(d.date); const ids = new Set(live.balls.map((b) => b.id)); return { date: d.date, liveVersion: live.v || 1, sameQuestions: d.balls.filter((b) => ids.has(b.id)).length, sameSlot: d.balls.filter((b, s) => live.balls[s].id === b.id).length }; });
const diffSummary = { dates: diff.length, from: FROM, to: daily[daily.length - 1].date, oversIdentical: diff.filter((x) => x.sameSlot === 6).length, oversWithNoSharedQuestion: diff.filter((x) => x.sameQuestions === 0).length, sharedQuestionsTotal: diff.reduce((s, x) => s + x.sameQuestions, 0), liveRulesVersions: [...new Set(diff.map((x) => x.liveVersion))] };

const pick = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { all: v.all, byDate: dateSummary(v), alt: v.alt }]));
const summary = {
  built: new Date().toISOString().slice(0, 10), from: FROM, to: daily[daily.length - 1].date, dailyOvers: daily.length, practicePacks: PACKS, practiceOvers: PACKS * PER,
  oversPerDate: PER_DATE, simulatedOversPerProfile: PER_DATE * daily.length,
  cohorts: Object.fromEntries(COH.map((c) => [c, { ...CC.cohorts[c], knownPlayers: cohortSize[c] }])),
  finn: (() => { const i = P.findIndex((p) => p.name === 'Steven Finn'); return { ...feat[i], knownBy: COH.filter((c) => known[c][i]) }; })(),
  pools: Object.fromEntries(BANDS.map((b) => [b, pools[b].length])), iplRebanded: [...ANN.values()].filter((q) => q && q.rebanded).length,
  undatedAwardQuestions: [...undatedFlags.keys()].length, answersWithMissingEventDate: [...ANN.values()].reduce((s, q) => s + (q ? q.missing : 0), 0),
  candidate: { sim: pick(simCand), eras: eraCount(candSched), rules: ruleAudit(candSched, true), ipl: iplAudit(candSched), types: typeMix(candSched) },
  live: { sim: pick(simLive), eras: eraCount(liveSched), rules: ruleAudit(liveSched, true), ipl: iplAudit(liveSched), types: typeMix(liveSched) },
  fallbacks: { total: fallbackLog.length, byStep: fallbackLog.reduce((o, f) => ((o[f.step] = (o[f.step] || 0) + 1), o), {}), easierBand: fallbackLog.filter((f) => f.wanted !== f.got).length, dailyFallbacks: fallbackLog.filter((f) => !/^practice/.test(f.over)).length },
  shortages: shortages.length, repeatFlags: repeatFlags.length,
  sixes: audit.sixes, separation: audit.separation, cooldown: CC.cooldown, franchises: franchiseAudit(),
  scheduleDiff: diffSummary, weakest20: weakReasons,
  sample: { prompts: sample, traces },
};
summary.practiceRules = audit.practice;
fs.writeFileSync(path.join(OUT, 'report-private.json'), JSON.stringify({ weakest, fallbackLog, shortages, repeatFlags, undated: Object.fromEntries(undatedFlags), diff }, null, 1));
fs.mkdirSync(path.join(ROOT, 'docs', 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'data', 'candidate-summary.json'), JSON.stringify(summary, null, 1));
require('./lib/candidate-md')(summary, CC, path.join(ROOT, 'docs', 'CANDIDATE.md'));
console.log(JSON.stringify({ fan2015: summary.candidate.sim.fan2015, liveFan2015: summary.live.sim.fan2015, rules: summary.candidate.rules, fallbacks: summary.fallbacks, shortages: summary.shortages }, null, 1));
