// node --test tests/   (Node's built-in runner, no extra packages)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const cfg = require('../scripts/balance.config.json');
const R = require('../scripts/lib/rules-v2');

test('inverse midrank percentile follows the formula, ties stay equal', () => {
  const p = R.inversePercentiles([1, 2, 2, 5]);
  // value 1: 3 greater, 1 equal -> 100 * (3 + 0) / 3 = 100
  assert.equal(p[0], 100);
  // value 2: 1 greater, 2 equal -> 100 * (1 + 0.5) / 3 = 50
  assert.equal(p[1], 50); assert.equal(p[2], 50);
  assert.equal(p[3], 0);
});
test('constant, single or missing features are a neutral 50', () => {
  assert.deepEqual(R.inversePercentiles([7, 7, 7]), [50, 50, 50]);
  assert.deepEqual(R.inversePercentiles([3]), [50]);
  assert.deepEqual(R.inversePercentiles([3, null, 5]), [50, 50, 50]);
});

// a joint question: 12 familiar players with growing fame and matches, 30 obscure ones
function fixture() {
  const a = [];
  for (let i = 0; i < 12; i++) a.push({ fame: 60 + i * 40, m: 3 + i * 4, career: 50 + i * 20, joint: true });
  for (let i = 0; i < 30; i++) a.push({ fame: 5 + (i % 10), m: 1 + (i % 3), career: 5 + i, joint: true });
  return a;
}
test('runs are 0..6 integers, floors hold, wrong answers are not scored here', () => {
  for (const band of ['very easy', 'easy', 'medium', 'hard']) {
    const { runs } = R.scoreQuestion(fixture(), band, cfg);
    for (const r of runs) { assert.ok(Number.isInteger(r) && r >= cfg.scoring.floor[band] && r <= 6); }
  }
});
test('the most famous, most-capped familiar answer gets the floor; obscure answers can reach six', () => {
  const a = fixture(); const { runs } = R.scoreQuestion(a, 'easy', cfg);
  assert.equal(runs[11], 2);
  assert.ok(runs.slice(12).includes(6));
});
test('equal composite values always give equal runs (no random tie breaks)', () => {
  const a = fixture(); a.push({ ...a[3] }); const { runs } = R.scoreQuestion(a, 'medium', cfg);
  assert.equal(runs[3], runs[a.length - 1]);
});
test('an all-tie question scores a neutral 3 and is flagged', () => {
  const a = Array.from({ length: 9 }, () => ({ fame: 100, m: 1, career: 10, joint: true }));
  const s = R.scoreQuestion(a, 'easy', cfg);
  assert.equal(s.allTie, true); assert.deepEqual([...new Set(s.runs)], [3]);
});
test('a six needs the top 15% of ALL answers, otherwise it is capped at 5', () => {
  // familiar-only question: the rarest familiar player is top of the familiar pool and of all answers
  const a = Array.from({ length: 20 }, (_, i) => ({ fame: 50 + i * 30, m: 1 + i, career: 10 + i, joint: true }));
  const { runs } = R.scoreQuestion(a, 'easy', cfg);
  assert.equal(runs[0], 6);
  assert.ok(runs.filter((r) => r === 6).length <= Math.ceil(20 * cfg.scoring.sixTopShareOfAll));
});
test('independent clues are normalized per clue', () => {
  const a = Array.from({ length: 10 }, (_, i) => ({ fame: 100 + i * 50, m: 0, mA: 1 + i, mB: 200 - i * 10, career: 100, joint: false }));
  const { R: comp } = R.scoreQuestion(a, 'medium', cfg);
  // mA and mB move in opposite directions, so the context part cancels out; fame decides
  assert.ok(comp[0] > comp[9]);
});
test('payout check rejects questions with no six or one dominant payout', () => {
  const a = Array.from({ length: 10 }, () => ({ fame: 100 }));
  assert.equal(R.payoutCheck(a, Array(10).fill(3), cfg).ok, false);
  assert.equal(R.payoutCheck(a, [6, 5, 4, 4, 3, 3, 3, 2, 2, 2], cfg).ok, true);
});
test('difficulty maps every category and stays within 0..100', () => {
  const cats = require('../questions/categories.json');
  for (const c of cats) assert.ok(R.clueCostKey(c));
  const A = cats.find((c) => c.id === 'team:India'), B = cats.find((c) => c.id === 'fmt:T20I');
  const d = R.difficulty({ A, B, familiarCount: 120, tier3Count: 30, familiarYears: [2015, 2020, 2022] }, cfg);
  assert.ok(d.D >= 0 && d.D <= 100); assert.equal(d.band, 'very easy');
});
test('the default schedule floors add up to 15', () => {
  const sum = cfg.over.slots.reduce((s, x) => s + cfg.scoring.floor[x.band], 0);
  assert.equal(sum, 15);
});
test('jaccard overlap', () => { assert.equal(R.jaccard([1, 2, 3], [2, 3, 4]), 0.5); });

// future Daily Over files stay private until their date starts in the earliest time zone (UTC+14)
test('worker serves a daily file only once its date has started somewhere', async () => {
  const { dailyVisible, dailyAllowed } = await import('../worker/dates.js');
  const now = Date.parse('2026-12-25T09:59:00Z');
  assert.equal(dailyVisible('2026-12-25', now), true);
  assert.equal(dailyVisible('2026-12-26', now), false);
  assert.equal(dailyVisible('2026-12-26', now + 60e3), true); // 26 Dec 00:00 at UTC+14
  assert.equal(dailyVisible('2026-12-18', now), true);       // archive stays open
  assert.equal(dailyAllowed('/data/daily/2027-12-17.json', now), false);
  assert.equal(dailyAllowed('/data/daily/2027%2D12%2D17.json', now), false);
  assert.equal(dailyAllowed('/DATA/DAILY/2027-12-17.json', now), false);
  assert.equal(dailyAllowed('/data/daily/x.json', now), false);
  assert.equal(dailyAllowed('/data/daily/%E0%A4', now), false);
  assert.equal(dailyAllowed('/data/daily/2026-12-24.json', now), true);
  assert.equal(dailyAllowed('/data/practice2/0.json', now), true);
  assert.equal(dailyAllowed('/index.html', now), true);
});
