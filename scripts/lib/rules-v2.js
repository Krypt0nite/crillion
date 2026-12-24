// Silly Point rules v2: pure functions, no file access. Used by the v2 builder, the balance report and the tests.
// Every number comes from scripts/balance.config.json, so the rules can be tuned in one place.
'use strict';

// Inverse midrank percentile, 0..100. Lower underlying value = rarer = higher score.
// For n > 1: 100 * (count strictly greater + (count equal - 1) / 2) / (n - 1).
// A constant or missing feature gives a neutral 50 for everyone.
function inversePercentiles(values) {
  const n = values.length;
  if (n <= 1 || values.every((v) => v == null)) return values.map(() => 50);
  if (values.some((v) => v == null)) return values.map(() => 50); // missing data must never look rare
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted[0] === sorted[n - 1]) return values.map(() => 50);
  // counts via binary search on the sorted copy
  const lower = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < x) lo = m + 1; else hi = m; } return lo; };
  const upper = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= x) lo = m + 1; else hi = m; } return lo; };
  return values.map((x) => { const eq = upper(x) - lower(x); const greater = n - upper(x); return (100 * (greater + (eq - 1) / 2)) / (n - 1); });
}

const round9 = (x) => Math.round(x * 1e9) / 1e9;

// Runs for every valid answer of one question.
// answers: [{ fame, m, joint, mA, mB, career }]; band: 'very easy' | 'easy' | 'medium' | 'hard' | 'specialist'
function scoreQuestion(answers, band, cfg) {
  const S = cfg.scoring; const famT = cfg.familiar.threshold;
  const floor = S.floor[band];
  const unf = inversePercentiles(answers.map((a) => a.fame));
  // a joint question counts matches played in the combined setting of both clues; an independent one normalizes each clue on its own
  const joint = answers.every((a) => a.joint);
  let ctx;
  if (joint) ctx = inversePercentiles(answers.map((a) => a.m));
  else { const pa = inversePercentiles(answers.map((a) => a.mA)), pb = inversePercentiles(answers.map((a) => a.mB)); ctx = pa.map((x, i) => (x + pb[i]) / 2); }
  const car = inversePercentiles(answers.map((a) => a.career));
  const W = S.weights;
  const R = answers.map((_, i) => round9(W.unfamiliarity * unf[i] + W.contextual * ctx[i] + W.career * car[i]));

  const allTie = R.every((r) => r === R[0]);
  if (allTie) return { runs: answers.map(() => 3), R, allTie: true };

  const famR = R.filter((_, i) => answers[i].fame >= famT).sort((a, b) => a - b);
  const allR = [...R].sort((a, b) => a - b);
  const pos = (arr, r) => { let below = 0, eq = 0; for (const x of arr) { if (x < r) below++; else if (x === r) eq++; } return { below, eq }; };
  const runs = R.map((r) => {
    let award = floor;
    if (famR.length) {
      const { below, eq } = pos(famR, r);
      const p = (below + 0.5 * eq) / famR.length;
      for (const [cut, v] of S.cutoffs) if (p >= cut) { award = v; break; }
    }
    award = Math.max(floor, award);
    if (award === 6) {
      // a six must also be in the top share of ALL valid answers, so it is never an automatic jackpot
      const { below, eq } = pos(allR, r);
      const pAll = (below + 0.5 * eq) / allR.length;
      if (pAll < 1 - S.sixTopShareOfAll) award = 5;
    }
    return award;
  });
  return { runs, R, allTie: false };
}

// Is a scored question fit for standard (daily / standard practice) play?
function payoutCheck(answers, runs, cfg) {
  const famT = cfg.familiar.threshold;
  const fam = runs.filter((_, i) => answers[i].fame >= famT);
  const counts = {}; fam.forEach((r) => (counts[r] = (counts[r] || 0) + 1));
  const distinct = Object.keys(counts).length;
  const maxShare = fam.length ? Math.max(...Object.values(counts)) / fam.length : 1;
  const hasSix = runs.includes(6);
  const familiarBoundary = fam.some((r) => r >= 4);
  const reasons = [];
  if (!hasSix) reasons.push('no six possible');
  if (distinct < 2) reasons.push('fewer than two payouts');
  if (maxShare > cfg.scoring.maxOnePayoutShare) reasons.push('one payout covers ' + Math.round(maxShare * 100) + '% of familiar answers');
  return { ok: reasons.length === 0, reasons, hasSix, distinct, maxShare, familiarBoundary };
}

// ---------- difficulty ----------
function clueCostKey(cat) {
  const id = cat.id;
  switch (cat.kind) {
    case 'country': return 'country';
    case 'franchise': return 'franchise';
    case 'format': return 'format';
    case 'style': return 'style';
    case 'tour': return 'tour';
    case 'award': return 'award';
    case 'decade': return 'decade';
    case 'opponent': return 'opponent';
    case 'host': return 'host';
    case 'region': return 'region';
    case 'venue': return 'venue';
  }
  if (cat.kind === 'ach') {
    if (/^ach:100:/.test(id)) return 'ach:century';
    if (/^ach:50:/.test(id)) return 'ach:fifty';
    if (/^ach:mom:/.test(id)) return 'ach:mom';
    if (/^ach:capt/.test(id)) return 'ach:captain';
    if (/^ach:200:/.test(id)) return 'ach:double';
    if (/^ach:hat/.test(id)) return 'ach:hattrick';
    if (/^ach:debut100:/.test(id)) return 'ach:debut100';
    if (/^ach:debut:/.test(id)) return 'ach:debut';
    if (/^ach:duck:/.test(id)) return 'ach:duck';
    if (/^ach:5w:/.test(id)) return 'ach:fivefor';
    if (/^ach:4w:/.test(id)) return 'ach:fourfor';
    if (/^ach:6s:/.test(id)) return 'ach:sixes';
    if (/^ach:10w:/.test(id)) return 'ach:tenwkts';
    if (id === 'ach:st') return 'ach:stumping';
  }
  if (cat.kind === 'career') {
    if (/^car:(runs|wk)\d+:/.test(id)) return 'career:milestone';
    if (/^car:m100:/.test(id)) return 'career:100matches';
    if (/^car:one:/.test(id)) return 'career:exact';
    if (/^car:u10:/.test(id)) return 'career:fewer';
    if (id === 'car:allfmt') return 'career:allformats';
    if (id === 'car:2countries') return 'career:twocountries';
  }
  throw new Error('no clue cost for ' + id); // every category must be mapped explicitly
}
const isMilestone = (c) => c.kind === 'career' && /^car:(runs|wk)\d+:/.test(c.id);
function complexity(A, B, cfg) {
  const D = cfg.difficulty;
  const cost = (c) => D.clueCost[clueCostKey(c)];
  let pen = 0;
  if ((A.kind === 'style' && isMilestone(B)) || (B.kind === 'style' && isMilestone(A))) pen += D.interaction.styleMilestone;
  if (isMilestone(A) && isMilestone(B)) pen += D.interaction.twoCareerThresholds;
  if ((A.kind === 'venue' && B.kind === 'ach') || (B.kind === 'venue' && A.kind === 'ach')) pen += D.interaction.groundFeat;
  return Math.max(0, Math.min(100, (cost(A) + cost(B)) / 2 + pen));
}
const bin = (bins, x) => { for (const [min, v] of bins) if (x >= min) return v; return bins[bins.length - 1][1]; };
// era: the decade of the qualifying matches (a decade clue wins), else the median year of the familiar answers
function eraDecade(A, B, familiarYears) {
  const dec = [A, B].find((c) => c.kind === 'decade');
  if (dec) return +dec.id.split(':')[1];
  if (!familiarYears.length) return null;
  const ys = [...familiarYears].sort((a, b) => a - b);
  return Math.floor(ys[ys.length >> 1] / 10) * 10;
}
function difficulty({ A, B, familiarCount, tier3Count, familiarYears }, cfg) {
  const D = cfg.difficulty;
  const scarcity = bin(D.knownBins, familiarCount);
  const starScarcity = bin(D.tier3Bins, tier3Count);
  const cx = complexity(A, B, cfg);
  const decade = eraDecade(A, B, familiarYears);
  const era = decade == null ? 50 : D.eraCost[String(Math.max(1960, Math.min(2020, decade)))];
  const W = D.weights;
  const value = W.scarcity * scarcity + W.complexity * cx + W.starScarcity * starScarcity + W.era * era;
  let band = D.bands[D.bands.length - 1][1];
  for (const [max, name] of D.bands) if (value <= max) { band = name; break; }
  return { D: Math.round(value * 10) / 10, band, parts: { scarcity, complexity: cx, starScarcity, era, decade } };
}

// Jaccard overlap of two answer sets (arrays of player ids)
function jaccard(a, b) {
  const sa = new Set(a); let inter = 0; for (const x of b) if (sa.has(x)) inter++;
  const uni = sa.size + b.length - inter; return uni ? inter / uni : 0;
}

module.exports = { inversePercentiles, scoreQuestion, payoutCheck, difficulty, complexity, clueCostKey, jaccard };
