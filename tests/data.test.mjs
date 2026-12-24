// Checks the generated data: the v2 schedule rules, untouched v1 overs, stable player indices,
// and that the client lookup and the Worker's score() agree for every question and player.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { score } from '../worker/score.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p)));
const cfg = J('scripts/balance.config.json');
const meta = J('web/data/meta.json');
const players = J('web/data/players.json');
const dailyDir = path.join(ROOT, 'web/data/daily');
const dates = fs.readdirSync(dailyDir).map((f) => f.slice(0, 10)).sort();
const v2dates = dates.filter((d) => d >= cfg.firstDate);
const v2 = v2dates.map((d) => J(`web/data/daily/${d}.json`));
const practice = Array.from({ length: meta.v2.practicePacks }, (_, n) => J(`web/data/practice2/${n}.json`));
const allV2Balls = [...v2.flatMap((o) => o.balls), ...practice.flat(2)];
// the last commit that tracked the published v1 files (daily files are no longer tracked: future answers stay out of Git)
const PUBLISHED_V1 = 'a7d7be5';
const head = (p) => JSON.parse(execFileSync('git', ['show', PUBLISHED_V1 + ':' + p], { cwd: ROOT, maxBuffer: 64 << 20 }).toString());

test('every date of the year has an over; v2 starts on firstDate and runs to the end', () => {
  assert.equal(dates.length, meta.days);
  assert.ok(v2.every((o) => o.v === 2 && o.balls.length === 6));
  assert.equal(v2dates[0], cfg.firstDate);
});
test('overs before firstDate are the published v1 overs (same questions, same answers, same runs)', () => {
  for (const d of dates.filter((x) => x < cfg.firstDate)) {
    const now = J(`web/data/daily/${d}.json`); const was = head(`web/data/daily/${d}.json`);
    assert.equal(now.v, undefined);
    assert.deepEqual(now.balls.map((b) => [b.id, b.answers]), was.balls.map((b) => [b.id, b.answers]), d);
  }
});
test('player indices used by v1 files did not move', () => {
  const was = head('web/data/players.json');
  assert.ok(players.length >= was.length);
  was.forEach((p, i) => assert.deepEqual(players[i].slice(0, 4), p.slice(0, 4)));
});
test('v1 practice packs are untouched (old challenges still score the same)', () => {
  for (let n = 0; n < meta.practicePacks; n++) assert.deepEqual(J(`web/data/practice/${n}.json`).map((o) => o.map((b) => b.answers)), head(`web/data/practice/${n}.json`).map((o) => o.map((b) => b.answers)));
});
test('v2 balls: slot band and clock, runs in bounds, a six exists, enough familiar answers', () => {
  const famT = cfg.familiar.threshold;
  for (const o of [...v2, ...practice.flat().map((balls) => ({ balls }))]) {
    o.balls.forEach((b, k) => {
      const slot = cfg.over.slots[k];
      assert.equal(b.t, slot.seconds);
      assert.ok(b.level === slot.band || ({ hard: 'medium', medium: 'easy', easy: 'very easy' })[slot.band] === b.level, `${b.id} level ${b.level} in slot ${k + 1}`);
      const floor = cfg.scoring.floor[b.level];
      for (const a of b.answers) assert.ok(Number.isInteger(a[1]) && a[1] >= floor && a[1] <= 6, `${b.id} runs ${a[1]}`);
      assert.ok(b.answers.some((a) => a[1] === 6), `${b.id} has no six`);
      assert.ok(b.answers.filter((a) => players[a[0]][4] >= famT).length >= cfg.over.minFamiliar, `${b.id} familiar`);
      assert.equal(new Set(b.answers.map((a) => a[0])).size, b.answers.length);
    });
    assert.equal(new Set(o.balls.map((b) => b.id)).size, 6, 'duplicate question in an over');
  }
});
test('excluded trivia and quarantined data never appear in v2', () => {
  const bad = [/car:one:/, /car:u10:/, /Afghanistan/, /^ach:capt:(Test|ODI)\|/, /\|ach:capt:(Test|ODI)$/, /(^|\|)ach:capt($|\|)/];
  for (const b of allV2Balls) {
    for (const re of bad) assert.ok(!re.test(b.id), b.id);
    const [x, y] = b.id.split('|');
    assert.ok(!(x.startsWith('ven:') && y.startsWith('ven:')), 'ground x ground ' + b.id);
    if (x.startsWith('ven:') || y.startsWith('ven:')) { assert.ok(!/ach:duck:/.test(b.id), 'duck at a ground ' + b.id); assert.ok(cfg.excludeFromStandard.iconicVenues.includes(x.startsWith('ven:') ? x : y), 'obscure ground ' + b.id); }
  }
  assert.ok(!allV2Balls.some((b) => /exactly 1 T20I match and has won the Champions Trophy/.test(b.q)));
});
test('daily cooldown: no question repeats within 60 days', () => {
  const last = new Map();
  v2.forEach((o, k) => o.balls.forEach((b) => { if (last.has(b.id)) assert.ok(k - last.get(b.id) >= cfg.over.fallbackCooldownDays, b.id); last.set(b.id, k); }));
});
test('client lookup and Worker score() agree for every question and every valid player', () => {
  for (const b of allV2Balls) {
    for (const a of b.answers) { const s = score([b], [a[0]]); assert.equal(s.runs[0], a[1]); }
    const outsider = players.findIndex((_, i) => !b.answers.some((a) => a[0] === i));
    assert.equal(score([b], [outsider]).runs[0], 0);
    assert.equal(score([b], [null]).runs[0], 0);
  }
});
test('fixture over 2, 0, 3, 4, 0, 6 totals 15; all dots 0; six sixes 36', () => {
  const balls = [2, 0, 3, 4, 0, 6].map((r, k) => ({ answers: [[k * 10 + 1, r || 3], [k * 10 + 2, 6]] }));
  const picks = [1, 999, 21, 31, null, 52];
  assert.deepEqual(score(balls, picks).runs, [2, 0, 3, 4, 0, 6]);
  assert.equal(score(balls, picks).total, 15);
  assert.equal(score(balls, Array(6).fill(null)).total, 0);
  assert.equal(score(balls, balls.map((_, k) => k * 10 + 2)).total, 36);
});
test('a forged total is ignored: only the picks count', () => {
  const b = v2[0].balls; const picks = b.map((x) => x.answers[0][0]);
  const s = score(b, picks); assert.equal(s.total, b.reduce((t, x) => t + x.answers[0][1], 0));
});
test('nicknames in the placeholder resolve (SKY, ABD)', () => {
  const n = J('web/data/nicknames.json');
  assert.equal(players[n.sky][0], 'Suryakumar Yadav'); assert.equal(players[n.abd][0], 'AB de Villiers');
});
