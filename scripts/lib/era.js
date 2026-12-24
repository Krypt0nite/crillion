// Dated evidence for the candidate selector: when did each clue of an answer happen, and which fans know the name.
// Pure functions, no file access. Used by scripts/build-candidate.js and tests/candidate.test.js.
'use strict';

const byYear = (as) => [...as].sort((a, b) => a.year - b.year);
// first appearance at which a running total reaches t (a milestone is dated by the match that crossed it)
function crossing(as, key, t) {
  let s = 0;
  for (const a of byYear(as)) { s += key ? a[key] || 0 : 1; if (s >= t) return [a]; }
  return [];
}

// Which of a clue's qualifying matches carry the dated event.
// Returns { type: 'dated', pick(apps) } | { type: 'static' } (a fixed trait, needs no date) | { type: 'undated' } (a date we do not have).
function eventRule(C) {
  const id = C.id;
  const where = (f) => ({ type: 'dated', pick: (as) => as.filter(f) });
  if (C.kind === 'style') return { type: 'static' };
  if (C.kind === 'award') { if (!AWARD_RE[id]) throw new Error('no award pattern for ' + id); return { type: 'award', re: AWARD_RE[id] }; } // dated from the award lists
  if (['country', 'franchise', 'format', 'decade', 'venue', 'host', 'region', 'opponent'].includes(C.kind)) return where(() => true);
  if (C.kind === 'ach') {
    if (/^ach:100:/.test(id)) return where((a) => a.h100 > 0);
    if (/^ach:50:/.test(id)) return where((a) => a.h50 + a.h100 > 0);
    if (/^ach:duck:/.test(id)) return where((a) => a.duck > 0);
    if (/^ach:mom:/.test(id)) return where((a) => a.mom);
    if (/^ach:debut100:/.test(id)) return where((a) => a.debut && a.h100);
    if (/^ach:debut:/.test(id)) return where((a) => a.debut);
    if (/^ach:5w:/.test(id)) return where((a) => a.bestInn >= 5);
    if (/^ach:4w:/.test(id)) return where((a) => a.bestInn >= 4);
    if (/^ach:capt/.test(id)) return where((a) => a.capt && (id !== 'ach:capt' || a.fmt !== 'IPL'));
    if (/^ach:200:/.test(id)) return where((a) => a.h200 > 0);
    if (/^ach:6s:/.test(id)) return where((a) => a.six1 >= 7);
    if (/^ach:hat/.test(id)) return where((a) => a.hat);
    if (id === 'ach:10w:Test') return where((a) => a.wk >= 10);
    if (id === 'ach:st') return where((a) => a.st > 0);
  }
  if (C.kind === 'career') {
    let m;
    if ((m = /^car:(runs|wk)(\d+):/.exec(id))) { const k = m[1], t = +m[2]; return { type: 'dated', pick: (as) => crossing(as, k, t) }; }
    if (/^car:m100:/.test(id)) return { type: 'dated', pick: (as) => crossing(as, null, 100) };
    if (/^car:(one|u10):/.test(id) || id === 'car:2countries') return where(() => true);
    if (id === 'car:allfmt') return { type: 'dated', pick: (as) => { const seen = new Set(); for (const a of byYear(as)) { if (a.fmt !== 'IPL') seen.add(a.fmt); if (seen.size === 3) return [a]; } return []; } };
  }
  if (C.kind === 'tour') {
    const won = (t) => where((a) => a.tourWon === t);
    switch (id) {
      case 'tour:odiwc': return won('ODI World Cup');
      case 'tour:t20wc': return won('T20 World Cup');
      case 'tour:ct': return won('Champions Trophy');
      case 'tour:asia': return won('Asia Cup');
      case 'tour:ipl': return won('IPL');
      case 'tour:wcfinal': return where((a) => a.final && /World Cup/.test(a.tour || ''));
      case 'tour:wtc': return where((a) => a.final && /^WTC/.test(a.tour || ''));
      case 'tour:oc': return where((a) => a.oc);
      case 'tour:pc': return where((a) => a.pc);
    }
  }
  throw new Error('no event rule for ' + id); // every category must be mapped explicitly
}

// award clues: which award tags (as in players.json) satisfy them; the year comes from data/requested award lists
const AWARD_RE = {
  'awd:pot:icc': /^POT:(ODI World Cup|T20 World Cup|Champions Trophy)/, 'awd:pot:ipl': /^POT:IPL/, 'awd:icc': /^ICC:/, 'awd:sobers': /Sobers/,
};

// One clue of one answer: { type, y: latest event year, ipl: any event in the IPL, missing: the event was expected but not found }
// awardYears(re) -> latest year of this player's awards whose tag matches re, or null when no year is known
function clueDate(C, own, awardYears) {
  const r = eventRule(C);
  if (r.type === 'award') {
    const y = awardYears ? awardYears(r.re) : null;
    return y == null ? { type: 'undated', missing: true } : { type: 'dated', y, ipl: C.id === 'awd:pot:ipl', years: [y] };
  }
  if (r.type !== 'dated') return { type: r.type };
  const ev = r.pick(own || []);
  if (!ev.length) return { type: 'undated', missing: true };
  return { type: 'dated', y: Math.max(...ev.map((a) => a.year)), ipl: ev.some((a) => a.fmt === 'IPL'), years: [...new Set(ev.map((a) => a.year))] };
}

// An answer's era is its weakest clue: an IPL event or a fixed trait never ages; an undated clue fails every era test.
// Returns the year every dated clue reaches (Infinity = only IPL events and traits), or null when a clue is undated.
function answerYear(clues) {
  if (clues.some((c) => c.type === 'undated')) return null;
  let y = Infinity;
  for (const c of clues) if (c.type === 'dated' && !c.ipl) y = Math.min(y, c.y);
  return y;
}
const passes = (y, from) => y != null && y >= from;

// ball era from its accessible answers: 'modern' (IPL / 2015+), '07' (2007+), 'pre07' (only older or undated evidence)
function ballEra(years, cut) {
  if (years.some((y) => passes(y, cut.modern))) return 'modern';
  if (years.some((y) => passes(y, cut.y2007))) return '07';
  return 'pre07';
}

// ---------- audience cohorts ----------
// feat: { intl, lastIntl, ipl, tier } per player. A cohort rule says whether that fan knows the name.
// Steven Finn (126 internationals, last 2017, no IPL) is the breadth marker: a 2015-16 fan knows him, so the bar sits below him.
function knows(rule, f) {
  if (rule.tierAtLeast && f.tier >= rule.tierAtLeast) return true;
  if (rule.ipl && f.ipl >= rule.ipl) return true;
  if (rule.intl && f.intl >= rule.intl && f.lastIntl >= (rule.lastIntlFrom || 0)) return true;
  return false;
}

// IPL season bucket of a question for rotation: early 2008-12, middle 2013-19, recent 2020+
const iplBucket = (y) => (y <= 2012 ? 'early' : y <= 2019 ? 'middle' : 'recent');

module.exports = { AWARD_RE, eventRule, clueDate, answerYear, passes, ballEra, knows, iplBucket, crossing };
