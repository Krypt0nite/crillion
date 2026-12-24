// Generates every grid cell (row category x column category) with all valid answers and
// match-rarity runs (6/4/3/2/1). Input: data/processed/*.json  Output: questions/*.json
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/processed/matches.json')));
const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/processed/players.json')));
const OUT = path.join(ROOT, 'questions');
fs.mkdirSync(OUT, { recursive: true });

const MIN_ANSWERS = 3;
const FULL = ['India', 'Australia', 'England', 'Pakistan', 'South Africa', 'New Zealand', 'Sri Lanka', 'West Indies', 'Bangladesh', 'Zimbabwe', 'Afghanistan', 'Ireland'];
const FULLSET = new Set(FULL);
const SENA = new Set(['South Africa', 'England', 'New Zealand', 'Australia']);
const ASIA = new Set(['India', 'Pakistan', 'Sri Lanka', 'Bangladesh', 'United Arab Emirates']);
const FR_SHORT = {
  'Chennai Super Kings': 'CSK', 'Mumbai Indians': 'MI', 'Royal Challengers Bengaluru': 'RCB', 'Kolkata Knight Riders': 'KKR',
  'Delhi Capitals': 'DC (Daredevils)', 'Punjab Kings': 'PBKS (Kings XI)', 'Rajasthan Royals': 'RR', 'Sunrisers Hyderabad': 'SRH',
  'Deccan Chargers': 'Deccan Chargers', 'Kochi Tuskers Kerala': 'Kochi Tuskers', 'Pune Warriors': 'Pune Warriors',
  'Gujarat Lions': 'Gujarat Lions', 'Rising Pune Supergiant': 'Rising Pune Supergiant', 'Gujarat Titans': 'GT', 'Lucknow Super Giants': 'LSG',
};

// IPL captains by season (task L). Captaincy is marked on a captain's first N games that season.
const nm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const IPL_CAPT = new Map(); // season|team -> [{name, left}]
{
  const { parse } = require('csv-parse/sync');
  const f = path.join(ROOT, 'data/requested/task_L_ipl_captains.csv');
  if (fs.existsSync(f)) for (const r of parse(fs.readFileSync(f), { columns: true })) {
    const team = r.team === 'Pune Warriors India' ? 'Pune Warriors' : r.team;
    const k = r.season + '|' + team; if (!IPL_CAPT.has(k)) IPL_CAPT.set(k, []);
    IPL_CAPT.get(k).push({ name: nm(r.captain), left: +r.matches_as_captain || 1 });
  }
}
const sameName = (a, b) => { if (a === b) return true; const x = a.split(' '), y = b.split(' '); return x[x.length - 1] === y[y.length - 1] && x[0][0] === y[0][0]; };
function iplCapt(m, t, name) {
  const list = IPL_CAPT.get(m.date.slice(0, 4) + '|' + t); if (!list) return 0;
  const c = list.find((c) => c.left > 0 && sameName(nm(name), c.name)); if (!c) return 0;
  c.left--; return 1;
}

// ---------- appearances ----------
const pidx = new Map(P.map((p, i) => [p.pid, i]));
const apps = P.map(() => []);
const firstInFmt = new Map(); // pid|fmt -> match id
// IPL season caps
const seasonRuns = new Map(); const seasonWkts = new Map();
for (const m of M) {
  const bat = new Map(); const bowl = new Map(); const fld = new Map();
  for (const b of m.bat) { if (!bat.has(b[0])) bat.set(b[0], []); bat.get(b[0]).push(b); }
  for (const b of m.bowl) { if (!bowl.has(b[0])) bowl.set(b[0], []); bowl.get(b[0]).push(b); }
  for (const [p, k] of m.field) { if (!fld.has(p)) fld.set(p, { st: 0, ct: 0 }); fld.get(p)[k]++; }
  const tourWinners = m.final && m.tour ? (m.tourWinners || []) : [];
  for (const [t, xi] of Object.entries(m.xi)) {
    const opp = m.teams.find((x) => x !== t);
    for (const pid of xi) {
      const i = pidx.get(pid); if (i === undefined) continue;
      const fk = pid + '|' + m.fmt;
      if (!firstInFmt.has(fk)) firstInFmt.set(fk, m.id);
      const inns = bat.get(pid) || []; const bw = bowl.get(pid) || []; const f = fld.get(pid) || { st: 0, ct: 0 };
      const a = {
        fmt: m.fmt, team: t, opp, year: +m.date.slice(0, 4), venue: m.venue || '', host: m.country,
        runs: inns.reduce((s, b) => s + b[3], 0),
        hi: inns.reduce((s, b) => Math.max(s, b[3]), 0),
        h100: inns.filter((b) => b[3] >= 100).length,
        h50: inns.filter((b) => b[3] >= 50 && b[3] < 100).length,
        h200: inns.filter((b) => b[3] >= 200).length,
        duck: inns.filter((b) => b[3] === 0 && b[5]).length,
        six: inns.reduce((s, b) => s + b[6], 0), six1: inns.reduce((s, b) => Math.max(s, b[6]), 0),
        wk: bw.reduce((s, b) => s + b[3], 0), bestInn: bw.reduce((s, b) => Math.max(s, b[3]), 0),
        st: f.st, ct: f.ct,
        capt: m.fmt === 'IPL' ? iplCapt(m, t, P[i].name) : m.capt && m.capt[t] === pid ? 1 : 0,
        mom: m.mom.includes(pid) ? 1 : 0,
        won: m.winner === t ? 1 : 0,
        debut: firstInFmt.get(fk) === m.id ? 1 : 0,
        tour: m.tour || null, final: m.final ? 1 : 0,
        tourWon: tourWinners.includes(t) ? m.tour.replace(/ \d{4}$/, '') : null,
        hat: m.hat && m.hat.includes(pid) ? 1 : 0,
      };
      apps[i].push(a);
      if (m.fmt === 'IPL') {
        const s = m.date.slice(0, 4);
        const k = s + '|' + pid;
        seasonRuns.set(k, (seasonRuns.get(k) || 0) + a.runs);
        seasonWkts.set(k, (seasonWkts.get(k) || 0) + a.wk);
      }
    }
  }
}
// orange / purple cap per season
const capOf = (map) => {
  const best = new Map();
  for (const [k, v] of map) { const [s, pid] = k.split('|'); if (!best.has(s) || v > best.get(s)[1]) best.set(s, [pid, v]); }
  return new Set([...best].map(([s, [pid]]) => s + '|' + pid));
};
const orange = capOf(seasonRuns); const purple = capOf(seasonWkts);
P.forEach((p, i) => apps[i].forEach((a) => {
  if (a.fmt !== 'IPL') return;
  if (orange.has(a.year + '|' + p.pid)) a.oc = 1;
  if (purple.has(a.year + '|' + p.pid)) a.pc = 1;
}));

// player universe: played for a full member or in the IPL
const eligible = P.map((p, i) => apps[i].some((a) => a.fmt === 'IPL' || FULLSET.has(a.team)));

// ---------- categories ----------
// dims: constraints on an appearance, by dimension. cond(apps, player) decides validity.
// scope 'ctx' -> cond evaluated on apps inside the cell context; 'career' -> on all apps of own dims.
const cats = [];
const sum = (as, k) => as.reduce((s, a) => s + (a[k] || 0), 0);
const any = (as, k) => as.some((a) => a[k]);
function cat(id, kind, label, dims, cond = null, scope = 'ctx') { cats.push({ id, kind, label: label.replace(/\ba (IPL|ODI)\b/g, 'an $1'), dims, cond, scope }); }

for (const c of FULL) cat('team:' + c, 'country', c, { country: c });
for (const [f, s] of Object.entries(FR_SHORT)) cat('ipl:' + s, 'franchise', s + ' (IPL)', { franchise: f, fmt: 'IPL' });
for (const f of ['Test', 'ODI', 'T20I', 'IPL']) cat('fmt:' + f, 'format', f === 'IPL' ? 'Played in IPL' : 'Played ' + f + 's', { fmt: f });
for (let d = 1960; d <= 2020; d += 10) cat('dec:' + d, 'decade', 'Played in the ' + d + 's', { decade: d });
const VENUES = [
  ["Lord's", /^lord'?s/i], ['The Oval', /kennington oval|^the oval/i], ['Old Trafford', /old trafford/i], ['Headingley', /headingley/i],
  ['Edgbaston', /edgbaston/i], ['Trent Bridge', /trent bridge/i], ['MCG', /melbourne cricket ground/i], ['SCG', /sydney cricket ground/i],
  ['Adelaide Oval', /adelaide oval/i], ['The Gabba', /brisbane cricket ground|gabba/i], ['Perth (WACA / Optus)', /w\.?a\.?c\.?a|perth stadium|optus/i],
  ['Eden Gardens', /eden gardens/i], ['Wankhede', /wankhede/i], ['Chepauk', /chidambaram|chepauk/i],
  ['Kotla / Arun Jaitley', /feroz shah kotla|arun jaitley/i], ['Chinnaswamy', /chinnaswamy/i], ['Motera / Narendra Modi', /sardar patel stadium, motera|narendra modi|motera/i],
  ['Newlands', /newlands/i], ['Wanderers', /wanderers/i], ['Kingsmead', /kingsmead/i], ['Centurion', /supersport park|centurion/i],
  ['Galle', /galle/i], ['SSC Colombo', /sinhalese sports club/i], ['R Premadasa', /premadasa/i],
  ['Gaddafi Stadium', /gaddafi/i], ['National Stadium Karachi', /national stadium.*karachi|^national stadium$/i],
  ['Sharjah', /sharjah/i], ['Dubai', /dubai international|dubai \(dsc\)/i],
  ['Basin Reserve', /basin reserve/i], ['Eden Park', /^eden park/i], ['Hagley Oval', /hagley/i],
  ['Kensington Oval', /kensington oval/i], ['Sabina Park', /sabina park/i], ["Queen's Park Oval", /queen'?s park oval/i],
  ['Mirpur (Sher-e-Bangla)', /shere bangla|sher-e-bangla/i], ['Harare Sports Club', /harare sports club/i],
  // IPL homes
  ['Ekana, Lucknow', /ekana/i], ['Uppal, Hyderabad', /rajiv gandhi international stadium/i], ['Sawai Mansingh, Jaipur', /sawai mansingh/i],
  ['Mohali / Mullanpur', /bindra|punjab cricket association|yadavindra|mullanpur/i], ['Dharamsala', /himachal pradesh cricket association|dharamsala/i],
  ['Guwahati (Barsapara)', /barsapara/i], ['Visakhapatnam', /visakhapatnam|y\.?s\.? rajasekhara/i], ['Brabourne', /brabourne/i], ['DY Patil', /dy patil|d\.y\. patil/i], ['Pune (MCA)', /maharashtra cricket association/i],
];
for (const [name, re] of VENUES) cat('ven:' + name, 'venue', 'Played at ' + name, { venue: re });
const HOSTS = ['India', 'Australia', 'England', 'South Africa', 'New Zealand', 'West Indies', 'Pakistan', 'Sri Lanka', 'United Arab Emirates', 'Bangladesh'];
for (const h of HOSTS) cat('host:' + h, 'host', 'Played in ' + (h === 'United Arab Emirates' ? 'UAE' : h) + ' (any team)', { host: h });
cat('reg:SENA', 'region', 'Played an away match in SENA', { region: 'SENA' });
cat('reg:ASIA', 'region', 'Played an away match in Asia', { region: 'ASIA' });
for (const o of FULL) cat('opp:' + o, 'opponent', 'Played against ' + o, { opp: o });

// achievements (scoped to the cell context)
const FMTS = ['Test', 'ODI', 'T20I', 'IPL'];
for (const f of FMTS) {
  const F = { fmt: f };
  cat(`ach:100:${f}`, 'ach', `Scored a ${f} hundred`, F, (as) => sum(as, 'h100') > 0);
  cat(`ach:50:${f}`, 'ach', `Scored a ${f} fifty`, F, (as) => sum(as, 'h50') + sum(as, 'h100') > 0);
  cat(`ach:duck:${f}`, 'ach', `Out for a duck in a ${f}`, F, (as) => sum(as, 'duck') > 0);
  cat(`ach:mom:${f}`, 'ach', `Player of the Match in a ${f}`, F, (as) => any(as, 'mom'));
  cat(`ach:debut:${f}`, 'ach', `Made ${f} debut`, F, (as) => any(as, 'debut'));
  if (f === 'Test' || f === 'ODI') {
    cat(`ach:5w:${f}`, 'ach', `Took a ${f} five-wicket haul`, F, (as) => as.some((a) => a.bestInn >= 5));
    cat(`ach:capt:${f}`, 'ach', `Captained in a ${f} (till 2023)`, F, (as) => any(as, 'capt'));
    cat(`ach:200:${f}`, 'ach', `Scored a ${f} double hundred`, F, (as) => sum(as, 'h200') > 0);
  } else {
    cat(`ach:4w:${f}`, 'ach', `Took 4+ wickets in a ${f} innings`, F, (as) => as.some((a) => a.bestInn >= 4));
    cat(`ach:6s:${f}`, 'ach', `Hit 7+ sixes in a ${f} innings`, F, (as) => as.some((a) => a.six1 >= 7));
  }
  cat(`ach:debut100:${f}`, 'ach', `Hundred on ${f} debut`, F, (as) => as.some((a) => a.debut && a.h100));
}
for (const f of FMTS) cat(`ach:hat:${f}`, 'ach', `Took a ${f} hat-trick`, { fmt: f }, (as) => any(as, 'hat'));
cat('ach:hat', 'ach', 'Took a hat-trick (any format)', {}, (as) => any(as, 'hat'));
cat('ach:10w:Test', 'ach', 'Took 10 wickets in a Test', { fmt: 'Test' }, (as) => as.some((a) => a.wk >= 10));
cat('ach:st', 'ach', 'Made a stumping (wicketkeeper)', {}, (as) => sum(as, 'st') > 0);
cat('ach:capt:IPL', 'ach', 'Captained in the IPL', { fmt: 'IPL' }, (as) => any(as, 'capt'));
cat('ach:capt', 'ach', 'Captained in international cricket (Test/ODI, till 2023)', {}, (as) => as.some((a) => a.capt && a.fmt !== 'IPL'));
// career milestones (whole career in that format, not limited by the cell context)
const careerT = [
  ['Test', 'runs', [1000, 5000, 10000]], ['ODI', 'runs', [1000, 5000, 10000]], ['T20I', 'runs', [1000, 2000]], ['IPL', 'runs', [1000, 3000, 5000]],
  ['Test', 'wk', [100, 300]], ['ODI', 'wk', [100, 250]], ['T20I', 'wk', [50, 100]], ['IPL', 'wk', [50, 100, 150]],
];
for (const [f, k, ts] of careerT) for (const t of ts) {
  cat(`car:${k}${t}:${f}`, 'career', `${t.toLocaleString('en-IN')}+ career ${f} ${k === 'runs' ? 'runs' : 'wickets'}`, { fmt: f }, (as) => sum(as, k) >= t, 'career');
}
for (const f of FMTS) {
  cat(`car:m100:${f}`, 'career', `Played 100+ ${f} matches`, { fmt: f }, (as) => as.length >= 100, 'career');
  cat(`car:one:${f}`, 'career', `Played exactly 1 ${f} match`, { fmt: f }, (as) => as.length === 1, 'career');
  cat(`car:u10:${f}`, 'career', `Played fewer than 10 ${f} matches`, { fmt: f }, (as) => as.length < 10, 'career');
}
cat('car:allfmt', 'career', 'Played all three formats (Test, ODI, T20I)', {}, (as) => ['Test', 'ODI', 'T20I'].every((f) => as.some((a) => a.fmt === f)), 'career');
// tournaments
cat('tour:odiwc', 'tour', 'Won the ODI World Cup', {}, (as) => as.some((a) => a.tourWon === 'ODI World Cup'));
cat('tour:t20wc', 'tour', 'Won the T20 World Cup', {}, (as) => as.some((a) => a.tourWon === 'T20 World Cup'));
cat('tour:ct', 'tour', 'Won the Champions Trophy', {}, (as) => as.some((a) => a.tourWon === 'Champions Trophy'));
cat('tour:asia', 'tour', 'Won the Asia Cup', {}, (as) => as.some((a) => a.tourWon === 'Asia Cup'));
cat('tour:ipl', 'tour', 'Won the IPL', { fmt: 'IPL' }, (as) => as.some((a) => a.tourWon === 'IPL'));
cat('tour:wcfinal', 'tour', 'Played in a World Cup final (ODI or T20)', {}, (as) => as.some((a) => a.final && /World Cup/.test(a.tour || '')));
cat('tour:wtc', 'tour', 'Played in a WTC final', { fmt: 'Test' }, (as) => as.some((a) => a.final && /^WTC/.test(a.tour || '')));
cat('tour:oc', 'tour', 'Won the IPL Orange Cap', { fmt: 'IPL' }, (as) => any(as, 'oc'));
cat('tour:pc', 'tour', 'Won the IPL Purple Cap', { fmt: 'IPL' }, (as) => any(as, 'pc'));
// awards & special careers (player-level, need an appearance inside the cell context)
const hasAward = (re) => (as, p) => (p.awards || []).some((a) => re.test(a));
cat('awd:pot:icc', 'award', 'Player of the Tournament at an ICC event (WC / T20 WC / CT)', {}, hasAward(/^POT:(ODI World Cup|T20 World Cup|Champions Trophy)/));
cat('awd:pot:ipl', 'award', 'IPL Man of the Tournament / MVP', {}, hasAward(/^POT:IPL/));
cat('awd:icc', 'award', 'Won an ICC individual award (yearly or decade)', {}, hasAward(/^ICC:/));
cat('awd:sobers', 'award', 'ICC Cricketer of the Year (Sobers Trophy)', {}, hasAward(/Sobers/));
cat('car:2countries', 'career', 'Played international cricket for two countries', {}, (as, p) => (p.teams || []).length >= 2, 'career');
// player traits (style), need an appearance inside the cell context
const style = (re, k = 'bowl') => (as, p) => re.test(p[k] || '');
cat('sty:lhb', 'style', 'Left-handed batter', {}, style(/left-hand/, 'bat'));
cat('sty:lapace', 'style', 'Left-arm pace bowler', {}, style(/left-arm (fast|medium)/));
cat('sty:raf', 'style', 'Right-arm fast bowler', {}, style(/right-arm fast(?!-medium)|right-arm fast$/));
cat('sty:off', 'style', 'Off-spinner', {}, style(/offbreak/));
cat('sty:leg', 'style', 'Leg-spinner', {}, style(/legbreak/));
cat('sty:lspin', 'style', 'Left-arm spinner', {}, style(/slow left-arm|left-arm wrist|chinaman/));

// ---------- dimension matching ----------
function appOk(a, p, dims) {
  for (const [d, v] of Object.entries(dims)) {
    if (d === 'fmt' && a.fmt !== v) return false;
    if (d === 'country' && (a.fmt === 'IPL' ? p.nation !== v : a.team !== v)) return false;
    if (d === 'franchise' && a.team !== v) return false;
    if (d === 'decade' && Math.floor(a.year / 10) * 10 !== v) return false;
    if (d === 'venue' && !v.test(a.venue)) return false;
    if (d === 'host' && a.host !== v) return false;
    if (d === 'opp' && a.opp !== v) return false;
    if (d === 'region') {
      if (a.host === a.team || !a.host) return false;
      if (v === 'SENA' && !SENA.has(a.host)) return false;
      if (v === 'ASIA' && !ASIA.has(a.host)) return false;
    }
  }
  return true;
}
const same = (x, y) => (x instanceof RegExp ? String(x) === String(y) : x === y);
// how two categories relate: 'skip' (redundant/meaningless), 'indep' (evaluate separately), 'joint'
const CTX_KINDS = new Set(['country', 'franchise', 'format', 'decade', 'venue', 'host', 'region', 'opponent']);
function relation(A, B) {
  if (A.kind === B.kind && ['opponent', 'decade', 'region', 'style'].includes(A.kind)) return 'skip';
  const shared = Object.keys(A.dims).filter((d) => d in B.dims);
  if (shared.some((d) => same(A.dims[d], B.dims[d])) && (CTX_KINDS.has(A.kind) && Object.keys(A.dims).length === 1 || CTX_KINDS.has(B.kind) && Object.keys(B.dims).length === 1)) return 'skip';
  if (A.kind === 'country' && (B.kind === 'host' || B.kind === 'opponent') && A.dims.country === B.dims[B.kind === 'host' ? 'host' : 'opp']) return 'skip';
  if ((A.kind === 'host' && B.kind === 'venue') || (A.kind === 'venue' && B.kind === 'host')) return 'skip';
  if (shared.length) return 'indep';
  return 'joint';
}
const ctxDims = (C) => (CTX_KINDS.has(C.kind) ? C.dims : {});

// the matches that make one clue true for one player inside a question (null = the clue does not hold)
function clueApps(C, O, rel, p, as) {
  const dims = C.scope === 'career' || rel === 'indep' ? C.dims : { ...ctxDims(O), ...C.dims };
  const own = as.filter((a) => appOk(a, p, dims));
  if (!own.length) return null;
  if (C.scope === 'career' && rel === 'joint' && !as.some((a) => appOk(a, p, { ...C.dims, ...ctxDims(O) }))) return null;
  if (C.cond && !C.cond(own, p)) return null;
  return own;
}
// the candidate selector (scripts/build-candidate.js) reuses the appearances and clue logic and writes nothing here
module.exports = { P, apps, cats, eligible, appOk, relation, ctxDims, clueApps };
if (require.main !== module) return;

// ---------- generate cells ----------
function runsFor(rank, n) {
  const q = rank / n;
  return q < 0.08 ? 6 : q < 0.18 ? 5 : q < 0.32 ? 4 : q < 0.50 ? 3 : q < 0.75 ? 2 : 1;
}
// candidate players per category (conds are monotone "exists" checks or career-scoped, so the
// joint answer set is always a subset of the intersection of these)
const cand = cats.map((C) => {
  const set = [];
  for (let i = 0; i < P.length; i++) {
    if (!eligible[i]) continue;
    const own = apps[i].filter((a) => appOk(a, P[i], C.dims));
    if (own.length && (!C.cond || C.cond(own, P[i]))) set.push(i);
  }
  return set;
});
const cells = [];
const stats = { pairs: 0, skipped: 0, tooFew: 0 };
for (let x = 0; x < cats.length; x++) for (let y = x + 1; y < cats.length; y++) {
  const A = cats[x], B = cats[y];
  stats.pairs++;
  const rel = relation(A, B);
  if (rel === 'skip') { stats.skipped++; continue; }
  const ans = [];
  const bSet = new Set(cand[y]);
  for (const i of cand[x]) {
    if (!bSet.has(i)) continue;
    const p = P[i]; const as = apps[i];
    const evalCat = (C, O) => clueApps(C, O, rel, p, as);
    const ra = evalCat(A, B); if (!ra) continue;
    const rb = evalCat(B, A); if (!rb) continue;
    // rarity metric: matches satisfying both categories' constraints (or both sets if independent)
    const jointApps = rel === 'joint' ? as.filter((a) => appOk(a, p, { ...A.dims, ...B.dims })) : [];
    const both = jointApps.length;
    const metric = both || (ra.length + rb.length);
    // v2 extras: each clue's own count, career matches, mean year of the qualifying matches
    const ev = both ? jointApps : ra.concat(rb);
    const year = Math.round(ev.reduce((s, a) => s + a.year, 0) / ev.length);
    ans.push([i, metric, as.length, both ? 1 : 0, ra.length, rb.length, year]);
  }
  if (ans.length < MIN_ANSWERS) { stats.tooFew++; continue; }
  ans.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  let rank = 0;
  // [player, v1 runs, matches (joint count, or the sum of both clues), career matches, joint?, clue A count, clue B count, mean year]
  const out = ans.map((a, k) => { if (k > 0 && a[1] !== ans[k - 1][1]) rank = k; return [a[0], runsFor(rank, ans.length), a[1], a[2], a[3], a[4], a[5], a[6]]; });
  const n = out.length;
  cells.push({ id: A.id + '|' + B.id, a: A.id, b: B.id, rel, n, level: n >= 40 ? 'easy' : n >= 12 ? 'medium' : 'hard', answers: out });
}

// ---------- write ----------
const catsOut = cats.map(({ id, kind, label }) => ({ id, kind, label }));
fs.writeFileSync(path.join(OUT, 'categories.json'), JSON.stringify(catsOut, null, 1));
fs.writeFileSync(path.join(OUT, 'cells.json'), JSON.stringify(cells));
const lite = P.map((p, i) => ({ i, name: p.name, nation: p.nation, eligible: eligible[i] || undefined, from: apps[i].length ? Math.min(...apps[i].map((a) => a.year)) : null, to: apps[i].length ? Math.max(...apps[i].map((a) => a.year)) : null }));
fs.writeFileSync(path.join(OUT, 'players.json'), JSON.stringify(lite));

// human-readable list of every question
const L = Object.fromEntries(cats.map((c) => [c.id, c.label]));
const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const rows = ['question,row_category,column_category,answers,level,six_run_answers,one_run_answers'];
for (const c of cells) {
  const six = c.answers.filter((a) => a[1] === 6).slice(0, 8).map((a) => P[a[0]].name).join('; ');
  const one = c.answers.filter((a) => a[1] === 1).slice(-5).map((a) => P[a[0]].name).join('; ');
  rows.push([L[c.a] + '  ×  ' + L[c.b], L[c.a], L[c.b], c.n, c.level, six, one].map(q).join(','));
}
fs.writeFileSync(path.join(OUT, 'questions.csv'), '\ufeff' + rows.join('\n'));
const byLevel = {}; cells.forEach((c) => (byLevel[c.level] = (byLevel[c.level] || 0) + 1));
const byKind = {}; cells.forEach((c) => { const k = cats.find((z) => z.id === c.a).kind + '×' + cats.find((z) => z.id === c.b).kind; byKind[k] = (byKind[k] || 0) + 1; });
// per-player cell coverage
const cover = new Array(P.length).fill(0); cells.forEach((c) => c.answers.forEach(([i]) => cover[i]++));
const summary = {
  categories: cats.length, catsByKind: cats.reduce((o, c) => ((o[c.kind] = (o[c.kind] || 0) + 1), o), {}),
  pairsConsidered: stats.pairs, skippedAsRedundant: stats.skipped, droppedUnder3Answers: stats.tooFew,
  cells: cells.length, byLevel, eligiblePlayers: eligible.filter(Boolean).length,
  playersInAtLeastOneCell: cover.filter((c) => c > 0).length,
  cellKinds: Object.fromEntries(Object.entries(byKind).sort((a, b) => b[1] - a[1])),
};
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
