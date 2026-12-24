// Balance report: old (v1) vs new (v2) rules, by SIMULATION (no real player data exists yet).
//   node scripts/balance-report.js [overs=10000]  -> docs/BALANCE.md, docs/data/balance.json
// It separates the effect of easier question selection from the effect of the new payouts:
//   A = old schedule + old payouts   B = old schedule + new payouts
//   C = new schedule + old payouts   D = new schedule + new payouts (what ships)
// The simulated fans are assumptions, not observations. They are the same for every version and were not tuned to hit a target.
'use strict';
const fs = require('fs'); const path = require('path'); const os = require('os'); const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const cfg = require('./balance.config.json');
const N = +(process.argv[2] || 10000);
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
const V1 = quiet(() => require('./build-daily.js'));     // V1.cells carry the v1 Daily Over runs (known players ranked, obscure = 6)
const V2 = quiet(() => require('./build-v2.js'));        // scored v2 questions (every non-quarantined question)
const players = V1.players;
const FAM = cfg.familiar.threshold;
const v1ById = new Map(V1.cells.map((c) => [c.id, c]));
const v2ById = new Map(V2.Q.map((q) => [q.c.id, q]));

// ---- schedules for the same dates: old = v1 rebuilt to a temp folder, new = the published v2 files ----
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/meta.json')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-v1-'));
execFileSync(process.execPath, [path.join(__dirname, 'build-daily.js')], { env: { ...process.env, SP_OUT: tmp }, stdio: 'ignore' });
const dates = []; { const s = new Date(meta.start + 'T00:00:00Z'); for (let k = 0; k < meta.days; k++) { const d = new Date(s.getTime() + k * 864e5).toISOString().slice(0, 10); if (d >= cfg.firstDate) dates.push(d); } }
const oldSched = dates.map((d) => JSON.parse(fs.readFileSync(path.join(tmp, 'daily', d + '.json'))).balls.map((b) => b.id));
const newFiles = dates.map((d) => JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/daily', d + '.json'))));
if (newFiles.some((f) => f.v !== 2)) throw new Error('run node scripts/build-v2.js first: some daily files after firstDate are not v2');
const newSched = newFiles.map((f) => f.balls.map((b) => b.id));
fs.rmSync(tmp, { recursive: true, force: true });

// ---- per question: valid answers with fame, v1 runs and v2 runs, plus its v2 band ----
// Old-schedule questions that v2 quarantines still get a band from the same difficulty formula, so fans are treated alike.
const R = require('./lib/rules-v2');
const cats = V1.cats;
function info(id) {
  const q2 = v2ById.get(id); const c1 = v1ById.get(id);
  const v1runs = new Map(c1.answers.map((a) => [a[0], a[1]]));
  let band, v2runs;
  if (q2) { band = q2.diff.band; v2runs = new Map(q2.ans.map((a, k) => [a.i, q2.runs[k]])); }
  else { // quarantined in v2: score it anyway for the "same questions" comparison
    const ans = c1.answers.map((a) => ({ i: a[0], m: a[2], fame: V2.fame[a[0]], career: 0, joint: true }));
    const fam = ans.filter((a) => a.fame >= FAM);
    band = R.difficulty({ A: cats[c1.a], B: cats[c1.b], familiarCount: fam.length, tier3Count: ans.filter((a) => (V1.TIER.get(a.i) || {}).tier === 3).length, familiarYears: [] }, cfg).band;
    const sc = R.scoreQuestion(ans, band, cfg); v2runs = new Map(ans.map((a, k) => [a.i, sc.runs[k]]));
  }
  const familiar = c1.answers.map((a) => a[0]).filter((i) => V2.fame[i] >= FAM);
  return { id, band, v1runs, v2runs, familiar };
}
const cache = new Map(); const get = (id) => { if (!cache.has(id)) cache.set(id, info(id)); return cache.get(id); };

// ---- simulated fans ----
let seed = 20261226; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const BANDP = { 'very easy': 0, easy: 1, medium: 2, hard: 3, specialist: 3 };
const PROFILES = {
  'obvious-name fan': { p: [0.85, 0.70, 0.50, 0.30], alpha: null },   // always the most recognizable valid name
  'regular fan': { p: [0.95, 0.85, 0.70, 0.50], alpha: 1.0 },
  'regular fan, recall -10pp': { p: [0.85, 0.75, 0.60, 0.40], alpha: 1.0 },
  'regular fan, recall +10pp': { p: [1.0, 0.95, 0.80, 0.60], alpha: 1.0 },
  'regular fan, more star-focused': { p: [0.95, 0.85, 0.70, 0.50], alpha: 1.6 },
  'regular fan, less star-focused': { p: [0.95, 0.85, 0.70, 0.50], alpha: 0.6 },
  'regular fan, only the most famous name': { p: [0.95, 0.85, 0.70, 0.50], alpha: null },
  'knowledgeable fan': { p: [0.98, 0.93, 0.85, 0.70], alpha: 0.5 },
};
function pickName(q, alpha) {
  const f = q.familiar; if (!f.length) return null;
  if (alpha == null) return f.reduce((a, b) => (V2.fame[b] > V2.fame[a] ? b : a));
  const w = f.map((i) => Math.pow(V2.fame[i], alpha)); const tot = w.reduce((s, x) => s + x, 0);
  let r = rnd() * tot; for (let k = 0; k < f.length; k++) { r -= w[k]; if (r <= 0) return f[k]; } return f[f.length - 1];
}
// one simulated over: the same random draws feed every payout version, so only the payouts differ
function simulate(sched, prof) {
  const out = { v1: [], v2: [] };
  const over = sched[Math.floor(rnd() * sched.length)];
  for (const id of over) {
    const q = get(id); const p = prof.p[BANDP[q.band]];
    const correct = rnd() < p; const name = correct ? pickName(q, prof.alpha) : null;
    out.v1.push(name == null ? 0 : q.v1runs.get(name)); out.v2.push(name == null ? 0 : q.v2runs.get(name));
  }
  return out;
}
function stats(overs) {
  const tot = overs.map((o) => o.reduce((s, r) => s + r, 0)).sort((a, b) => a - b);
  const q = (p) => tot[Math.floor(p * (tot.length - 1))];
  const balls = overs.flat();
  const per = [0, 1, 2, 3, 4, 5].map((k) => +(overs.reduce((s, o) => s + o[k], 0) / overs.length).toFixed(2));
  return { mean: +(tot.reduce((s, x) => s + x, 0) / tot.length).toFixed(2), median: q(0.5), p10: q(0.1), p90: q(0.9),
    under12: +(tot.filter((t) => t < 12).length / tot.length).toFixed(3), in12to20: +(tot.filter((t) => t >= 12 && t <= 20).length / tot.length).toFixed(3),
    over20: +(tot.filter((t) => t > 20).length / tot.length).toFixed(3), dotRate: +(balls.filter((r) => r === 0).length / balls.length).toFixed(3),
    correctPerOver: +(balls.filter((r) => r > 0).length / overs.length).toFixed(2), foursPerOver: +(balls.filter((r) => r === 4).length / overs.length).toFixed(2),
    sixesPerOver: +(balls.filter((r) => r === 6).length / overs.length).toFixed(2), perBall: per };
}
const results = {};
for (const [name, prof] of Object.entries(PROFILES)) {
  const old = []; const neu = [];
  for (let k = 0; k < N; k++) old.push(simulate(oldSched, prof));
  for (let k = 0; k < N; k++) neu.push(simulate(newSched, prof));
  results[name] = {
    'A old schedule + old payouts': stats(old.map((o) => o.v1)), 'B old schedule + new payouts': stats(old.map((o) => o.v2)),
    'C new schedule + old payouts': stats(neu.map((o) => o.v1)), 'D new schedule + new payouts': stats(neu.map((o) => o.v2)),
  };
}

// ---- worked traces from real questions ----
function trace(id, i) {
  const q = v2ById.get(id); const k = q.ans.findIndex((a) => a.i === i); const a = q.ans[k];
  return { question: V1.question(q.c), band: q.diff.band, D: q.diff.D, player: players[i].name, fame: a.fame, familiar: a.fame >= FAM, matches: a.m, career: a.career,
    R: +R.scoreQuestion(q.ans, q.diff.band, cfg).R[k].toFixed(1), runs: q.runs[k], v1runs: v1ById.get(id).answers.find((x) => x[0] === i)[1] };
}
const sample = newFiles[0];
const b0 = v2ById.get(sample.balls[0].id);
const famSorted = b0.ans.filter((a) => a.fame >= FAM).sort((x, y) => y.fame - x.fame);
const rare = b0.ans.filter((a) => a.fame < FAM).sort((x, y) => x.m - y.m)[0];
const traces = { common: trace(b0.c.id, famSorted[0].i), rareFamiliar: trace(b0.c.id, famSorted[famSorted.length - 1].i), obscure: rare ? trace(b0.c.id, rare.i) : null };
// an over with two misses (balls 2 and 5), the other picks being the most famous valid name
const twoMiss = sample.balls.map((b, k) => { if (k === 1 || k === 4) return { q: b.q, pick: 'wrong or left', runs: 0 }; const q = v2ById.get(b.id); const f = q.ans.filter((a) => a.fame >= FAM).sort((x, y) => y.fame - x.fame)[0]; return { q: b.q, pick: players[f.i].name, runs: q.runs[q.ans.indexOf(f)] }; });

const outJson = { rules: cfg.version, simulatedOversPerProfile: N, dates: [dates[0], dates[dates.length - 1]], results, traces, twoMissOver: { date: sample.date, balls: twoMiss, total: twoMiss.reduce((s, b) => s + b.runs, 0) }, build: JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/data/v2-build-report.json'))) };
fs.writeFileSync(path.join(ROOT, 'docs/data/balance.json'), JSON.stringify(outJson, null, 1));

// ---- markdown ----
const row = (s) => `| ${s.mean} | ${s.median} | ${s.p10}–${s.p90} | ${(s.under12 * 100).toFixed(0)}% | ${(s.in12to20 * 100).toFixed(0)}% | ${(s.over20 * 100).toFixed(0)}% | ${(s.dotRate * 100).toFixed(0)}% | ${s.correctPerOver} | ${s.foursPerOver} | ${s.sixesPerOver} | ${s.perBall.join(' / ')} |`;
let md = `# Balance report: rules v1 vs v2\n\n**Every number here is a simulation, not real players.** Generated by \`node scripts/balance-report.js ${N}\` on ${new Date().toISOString().slice(0, 10)}.\n` +
  `${N.toLocaleString('en')} seeded overs per profile and version, drawn from the Daily Overs ${dates[0]} to ${dates[dates.length - 1]}.\n\n` +
  `- **A:** old schedule, old payouts. **B:** old schedule, new payouts (only the payout effect).\n- **C:** new schedule, old payouts (only the question-selection effect). **D:** new schedule, new payouts (what ships).\n\n` +
  `Simulated fans: each ball's chance of a correct answer depends only on the v2 difficulty band (very easy / easy / medium / hard). A correct fan types a *familiar* valid player, weighted by fame^alpha (alpha=null means always the most famous valid name). The same random draws feed both payout versions. The fans were set before looking at results and were not tuned to reach 12–20.\n\n`;
for (const [name, r] of Object.entries(results)) {
  const p = PROFILES[name];
  md += `## ${name}\nCorrect chance by band: ${p.p.join(' / ')}. Name choice: ${p.alpha == null ? 'always the most famous valid name' : 'fame^' + p.alpha}.\n\n| | mean | median | p10–p90 | <12 | 12–20 | >20 | dot rate | correct/over | 4s/over | 6s/over | runs per ball 1–6 |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const [k, s] of Object.entries(r)) md += `| ${k} ` + row(s) + '\n';
  md += '\n';
}
md += `## Worked score traces (real v2 questions)\n\nThe question is "${traces.common.question}" (${traces.common.band}, D ${traces.common.D}).\n\n| | player | fame | familiar | matches | R | v2 runs | v1 runs |\n|---|---|---|---|---|---|---|---|\n`;
for (const [k, t] of Object.entries(traces)) if (t) md += `| ${k} | ${t.player} | ${t.fame} | ${t.familiar ? 'yes' : 'no'} | ${t.matches} | ${t.R} | ${t.runs} | ${t.v1runs} |\n`;
md += `\n**All-tie question:** none of the ${V2.Q.length} scored questions ends up with every composite value equal (the unit test \`an all-tie question scores a neutral 3\` covers it). Such a question scores 3 for every answer and is removed from standard play.\n\n`;
md += `**An over with two misses** (Daily Over ${sample.date}; balls 2 and 5 missed, the most famous valid name on the rest):\n\n| ball | question | pick | runs |\n|---|---|---|---|\n` + twoMiss.map((b, k) => `| ${k + 1} | ${b.q} | ${b.pick} | ${b.runs} |`).join('\n') + `\n| | | **total** | **${outJson.twoMissOver.total}** |\n`;
fs.writeFileSync(path.join(ROOT, 'docs/BALANCE.md'), md);
console.log(md.split('## Worked')[0]);
