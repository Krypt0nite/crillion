// Candidate selector: era evidence, audience rules, date boundaries, reproducibility, and that live files never change.
// Builds a short candidate twice (in parallel) into temp folders; about a minute.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const E = require('../scripts/lib/era');

const ROOT = path.join(__dirname, '..');
const J = (p) => JSON.parse(fs.readFileSync(p));
const meta = J(path.join(ROOT, 'web/data/meta.json'));
const cfg = J(path.join(ROOT, 'scripts/balance.config.json'));
const CC = J(path.join(ROOT, 'scripts/candidate.config.json'));
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
const BQ = quiet(() => require('../scripts/build-questions.js'));

// ---------- era evidence ----------
test('every category has an event rule (no silent default)', () => {
  for (const c of BQ.cats) assert.doesNotThrow(() => E.eventRule(c), c.id);
});
test('a milestone is dated by the match that crossed it', () => {
  const as = [{ year: 2009, runs: 600, fmt: 'ODI' }, { year: 2011, runs: 300, fmt: 'ODI' }, { year: 2016, runs: 400, fmt: 'ODI' }];
  const C = BQ.cats.find((c) => c.id === 'car:runs1000:ODI');
  assert.deepEqual(E.clueDate(C, as).y, 2016);
  assert.equal(E.clueDate(BQ.cats.find((c) => c.id === 'car:m100:IPL'), as.slice(0, 2)).type, 'undated'); // never reached: flagged
});
test('IPL events and traits never age; an undated clue fails every era test', () => {
  const ipl = { type: 'dated', y: 2008, ipl: true }, old = { type: 'dated', y: 2009, ipl: false }, trait = { type: 'static' }, none = { type: 'undated' };
  assert.equal(E.answerYear([ipl, trait]), Infinity);
  assert.equal(E.answerYear([ipl, old]), 2009); // both clues of the same answer count
  assert.equal(E.answerYear([old, none]), null);
  assert.equal(E.passes(null, 2007), false);
  assert.equal(E.ballEra([2016, 2003], { modern: 2015, y2007: 2007 }), 'modern');
  assert.equal(E.ballEra([2010], { modern: 2015, y2007: 2007 }), '07');
  assert.equal(E.ballEra([2003, null], { modern: 2015, y2007: 2007 }), 'pre07');
});
test('award clues take their year from the award lists; missing years are flagged', () => {
  const C = BQ.cats.find((c) => c.id === 'awd:sobers');
  assert.deepEqual(E.clueDate(C, [], (re) => (re.test('ICC:Sir Garfield Sobers Trophy') ? 2018 : null)), { type: 'dated', y: 2018, ipl: false, years: [2018] });
  assert.equal(E.clueDate(C, [], () => null).missing, true);
});
test('a same-match clue pair is evaluated on the same matches', () => {
  const i = BQ.P.findIndex((p) => p.name === 'Virat Kohli');
  const A = BQ.cats.find((c) => c.id === 'team:India'), B = BQ.cats.find((c) => c.id === 'ach:100:Test');
  assert.equal(BQ.relation(A, B), 'joint');
  const own = BQ.clueApps(B, A, 'joint', BQ.P[i], BQ.apps[i]);
  assert.ok(own.every((a) => a.team === 'India' && a.fmt === 'Test'));
  assert.ok(E.clueDate(B, own).y >= 2015);
});
test('audience: Steven Finn is the breadth marker of the 2015-16 fan', () => {
  const f = { intl: 126, lastIntl: 2017, ipl: 0, tier: 0 };
  assert.ok(E.knows(CC.cohorts.fan2015, f));
  assert.ok(E.knows(CC.cohorts.fan2007, f));
  assert.ok(!E.knows(CC.cohorts.fan2015, { intl: 126, lastIntl: 2010, ipl: 0, tier: 0 }));
  assert.ok(E.knows(CC.cohorts.fan2015, { intl: 0, lastIntl: 0, ipl: 30, tier: 0 })); // any IPL season
  assert.ok(!E.knows(CC.cohorts.celebrity, f));
});
test('Deccan Chargers stay separate from SRH, Gujarat Lions from GT; played-for needs an appearance', () => {
  const dims = (id) => BQ.cats.find((c) => c.id === id).dims.franchise;
  assert.notEqual(dims('ipl:Deccan Chargers'), dims('ipl:SRH'));
  assert.notEqual(dims('ipl:Gujarat Lions'), dims('ipl:GT'));
  const cells = J(path.join(ROOT, 'questions/cells.json')).filter((c) => c.a === 'ipl:Deccan Chargers' || c.b === 'ipl:Deccan Chargers').slice(0, 20);
  assert.ok(cells.length);
  for (const c of cells) for (const a of c.answers) assert.ok(BQ.apps[a[0]].some((x) => x.fmt === 'IPL' && x.team === 'Deccan Chargers'), BQ.P[a[0]].name);
});

// ---------- the builder ----------
const hashDir = (dir) => { const h = crypto.createHash('sha256'); const walk = (d) => { for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else h.update(f).update(fs.readFileSync(p)); } }; walk(dir); return h.digest('hex'); };
const run = (args, env = {}) => new Promise((res, rej) => execFile(process.execPath, [path.join(ROOT, 'scripts/build-candidate.js'), ...args], { cwd: ROOT, maxBuffer: 1 << 26, env: { ...process.env, ...env } }, (e, out, err) => (e ? rej(new Error(err || e.message)) : res(out))));
const FROM = '2026-12-30', DAYS = 5; // crosses the year boundary
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-cand-'));
const outA = path.join(tmp, 'a'), outB = path.join(tmp, 'b');
let liveBefore;
const built = (async () => {
  liveBefore = hashDir(path.join(ROOT, 'web'));
  const args = (o) => ['--from', FROM, '--days', String(DAYS), '--packs', '1', '--no-sim', '--allow-past', '--out', o];
  await Promise.all([run(args(outA)), run(args(outB))]);
})();
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('builds are reproducible: same seed, same files', async () => {
  await built;
  assert.equal(hashDir(outA), hashDir(outB));
});
test('date boundaries: exactly the requested dates, numbered like the live year, nothing before --from', async () => {
  await built;
  const files = fs.readdirSync(path.join(outA, 'daily')).sort();
  assert.deepEqual(files, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map((d) => d + '.json'));
  const start = new Date(meta.start + 'T00:00:00Z');
  for (const f of files) {
    const o = J(path.join(outA, 'daily', f)); const d = f.slice(0, 10);
    assert.equal(o.date, d); assert.equal(o.v, 2); assert.equal(o.balls.length, 6);
    assert.equal(o.no, Math.round((new Date(d + 'T00:00:00Z') - start) / 864e5) + 1);
  }
  assert.equal(fs.readdirSync(path.join(outA, CC.practiceDir)).length, 1);
});
test('every era, audience and payout rule holds, with no fallback', async () => {
  await built;
  const a = J(path.join(outA, 'audit.json'));
  for (const part of ['daily', 'practice']) for (const [k, v] of Object.entries(a[part])) assert.equal(v, 0, `${part} ${k}`);
  assert.equal(a.sixes.sixOutsideTop15, 0);
  assert.equal(a.sixes.runsDifferFromScorer, 0);
  assert.equal(a.sixes.ballsWithSix, a.sixes.ballsChecked);
  assert.equal(a.shortages, 0);
});
test('balls follow the over shape and clocks; never a harder band than the slot', async () => {
  await built;
  const easier = { hard: 'medium', medium: 'easy', easy: 'very easy' };
  for (const f of fs.readdirSync(path.join(outA, 'daily'))) J(path.join(outA, 'daily', f)).balls.forEach((b, k) => {
    const slot = cfg.over.slots[k];
    assert.equal(b.t, slot.seconds);
    assert.ok(b.level === slot.band || easier[slot.band] === b.level);
    for (const x of b.answers) assert.ok(x[1] >= cfg.scoring.floor[b.level] && x[1] <= 6);
  });
});
test('the candidate respects the cooldown of the live overs before it', async () => {
  await built;
  const k0 = Math.round((new Date(FROM + 'T00:00:00Z') - new Date(meta.start + 'T00:00:00Z')) / 864e5);
  const recent = new Set();
  for (let k = Math.max(0, k0 - CC.cooldown.minimumDays); k < k0; k++) {
    const d = new Date(new Date(meta.start + 'T00:00:00Z').getTime() + k * 864e5).toISOString().slice(0, 10);
    J(path.join(ROOT, 'web/data/daily', d + '.json')).balls.forEach((b) => recent.add(b.id));
  }
  for (const f of fs.readdirSync(path.join(outA, 'daily'))) for (const b of J(path.join(outA, 'daily', f)).balls) assert.ok(!recent.has(b.id), b.id);
});
test('practice packs never hold a daily question; repeat gaps keep the minimum; no hat-trick gap or awkward wording', async () => {
  await built;
  const sep = J(path.join(outA, 'audit.json')).separation;
  assert.equal(sep.practiceInDaily, 0);
  assert.ok(sep.minGapDays == null || sep.minGapDays >= CC.cooldown.minimumDays, String(sep.minGapDays));
  const daily = new Set(); const balls = [];
  for (const f of fs.readdirSync(path.join(outA, 'daily'))) J(path.join(outA, 'daily', f)).balls.forEach((b) => { daily.add(b.id); balls.push(b); });
  for (const f of fs.readdirSync(path.join(outA, CC.practiceDir))) J(path.join(outA, CC.practiceDir, f)).flat().forEach((b) => { assert.ok(!daily.has(b.id), b.id); balls.push(b); });
  for (const b of balls) {
    // Test/ODI hat-tricks 2002-2006 are incomplete: such a clue only with T20I, IPL, a franchise or the 2010s/2020s
    const [x, y] = b.id.split('|');
    for (const [h, o] of [[x, y], [y, x]]) if (/^ach:hat(:Test|:ODI)?$/.test(h)) assert.ok(b.rel === 'joint' && /^(fmt:(T20I|IPL)|dec:20[12]0|ipl:)/.test(o), b.id);
    assert.ok(!/\(any format\) in |\(ODI or T20\) in a|away in .*IPL|IPL.* away in /.test(b.q), b.q);
  }
});
test('promotion refuses a candidate whose practice packs hold daily questions', async () => {
  await built;
  const bad = path.join(tmp, 'bad'); fs.cpSync(outA, bad, { recursive: true });
  const au = J(path.join(bad, 'audit.json')); au.separation.practiceInDaily = 1; fs.writeFileSync(path.join(bad, 'audit.json'), JSON.stringify(au));
  const promote = (dir) => new Promise((res, rej) => execFile(process.execPath, [path.join(ROOT, 'scripts/promote-candidate.js'), '--dir', dir], { cwd: ROOT, env: { ...process.env, SP_TODAY: '2026-12-20' } }, (e, out, err) => (e ? rej(new Error(err || e.message)) : res(out))));
  await assert.rejects(promote(bad), /practice packs hold 1/);
  assert.match(await promote(outA), /dry run/); // the clean build passes the checks (dry run writes nothing)
});
test('live files are untouched, and the builder refuses to write into web/ or over published dates', async () => {
  await built;
  assert.equal(hashDir(path.join(ROOT, 'web')), liveBefore);
  await assert.rejects(run(['--from', FROM, '--days', '1', '--no-sim', '--allow-past', '--out', 'web/data/x']), /inside web/);
  await assert.rejects(run(['--from', '2026-12-25', '--days', '1', '--no-sim', '--allow-past', '--out', path.join(tmp, 'c')]), /before rules v2/);
  await assert.rejects(run(['--from', '2027-01-05', '--days', '1', '--no-sim', '--out', path.join(tmp, 'd')], { SP_TODAY: '2027-01-04' }), /already be in play/);
});
