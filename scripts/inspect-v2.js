// Prints the v2 difficulty distribution with samples, to tune the bands in balance.config.json.
//   node scripts/inspect-v2.js
'use strict';
const log = console.log; console.log = () => {};
const { Q } = require('./build-v2.js');
console.log = log;
const cfg = require('./balance.config.json');
const ok = Q.filter((q) => !q.excludedReason && q.famCount >= cfg.over.minFamiliar && q.chk.ok && !q.allTie);
const Ds = ok.map((q) => q.diff.D).sort((a, b) => a - b);
const pct = (p) => Ds[Math.floor(p * (Ds.length - 1))];
console.log('eligible (before band filter)', ok.length);
console.log('D percentiles', [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1].map((p) => `${p * 100}%:${pct(p)}`).join('  '));
const parts = ['scarcity', 'complexity', 'starScarcity', 'era'];
for (const k of parts) { const v = ok.map((q) => q.diff.parts[k]).sort((a, b) => a - b); console.log(k, 'p10', v[Math.floor(.1 * v.length)], 'p50', v[v.length >> 1], 'p90', v[Math.floor(.9 * v.length)]); }
const at = (lo, hi) => ok.filter((q) => q.diff.D >= lo && q.diff.D < hi);
const { question } = require('./build-daily.js');
for (const [lo, hi] of [[0, 15], [15, 20], [20, 25], [25, 30], [30, 35], [35, 40], [40, 50], [50, 100]]) {
  const s = at(lo, hi); console.log(`\nD ${lo}-${hi}: ${s.length}`);
  s.filter((_, i) => i % Math.max(1, Math.floor(s.length / 5)) === 0).slice(0, 5).forEach((q) => console.log(`  ${q.diff.D}  fam ${q.famCount} t3 ${q.t3}  ${question(q.c)}`));
}
