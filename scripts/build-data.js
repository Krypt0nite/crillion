// Builds one unified dataset of men's international (Test/ODI/T20I) + IPL appearances, 1960 onward.
// Sources:
//   - Hugging Face bhuvaneshprasad Test (1877-2023), ODI (1971-2023), T20I (2005-2023) scorecards (cricinfo ids)
//   - Cricsheet JSON (Tests/ODIs not in HF, all T20Is, all IPL)
// Output: data/processed/matches.json, data/processed/players.json
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'data', 'raw');
const OUT = path.join(ROOT, 'data', 'processed');
fs.mkdirSync(OUT, { recursive: true });

const START_DATE = '1960-01-01';
const csv = (f) => parse(fs.readFileSync(path.join(RAW, f)), { columns: true, relax_quotes: true });
const num = (x) => (x === '' || x == null ? null : Math.round(parseFloat(x)));
const idList = (s) => (s ? (s.match(/\d+/g) || []) : []);

// ---------- team name normalisation ----------
const TEAM_ALIAS = {
  'U.A.E.': 'United Arab Emirates', UAE: 'United Arab Emirates',
  'U.S.A.': 'United States of America', USA: 'United States of America',
  'P.N.G.': 'Papua New Guinea', 'Hong Kong': 'Hong Kong',
  // IPL franchises -> current franchise identity
  'Delhi Daredevils': 'Delhi Capitals',
  'Kings XI Punjab': 'Punjab Kings',
  'Royal Challengers Bangalore': 'Royal Challengers Bengaluru',
  'Rising Pune Supergiants': 'Rising Pune Supergiant',
};
const team = (t) => TEAM_ALIAS[t] || t;

// ---------- players ----------
// pid = "c<cricinfo object id>" when known, else "s<cricsheet id>"
const players = new Map(); // pid -> {pid, name, bat, bowl, countryId, dob}
const hfInternalToPid = new Map();
const countryIdToName = new Map();

function addHfPlayers(file) {
  for (const r of csv(file)) {
    if (r.gender && r.gender !== 'M') continue;
    const pid = 'c' + r.player_object_id;
    hfInternalToPid.set(String(num(r.player_id)), pid);
    if (!players.has(pid)) {
      players.set(pid, {
        pid, name: r.player_name, bat: r.batting_style || null, bowl: r.bowling_style || null,
        countryId: r.country_id ? String(num(r.country_id)) : null, dob: r.dob || null,
        img: r.image_url || null,
      });
    }
  }
}
addHfPlayers('test-cricket-dataset-1877-2014/players_info.csv');
addHfPlayers('odi-cricket-dataset-1971-2014/players_info.csv');
addHfPlayers('t20i-cricket-dataset-2005-2014/players_info.csv');

const WD_NAMES = fs.existsSync(path.join(RAW, 'wikidata', 'cricinfo_names.json')) ? JSON.parse(fs.readFileSync(path.join(RAW, 'wikidata', 'cricinfo_names.json'))) : {};
// full names Gemini found for players we only had as initials (task J)
for (const r of csv('../requested/task_J_full_names.csv')) if (r.full_name && r.full_name.trim()) WD_NAMES[r.cricinfo_id] = r.full_name.trim();
const csToPid = new Map();
const csName = new Map();
for (const r of csv('people.csv')) {
  const pid = r.key_cricinfo ? 'c' + r.key_cricinfo : 's' + r.identifier;
  csToPid.set(r.identifier, pid);
  csName.set(r.identifier, r.unique_name || r.name);
}
function csPlayer(csId) {
  const pid = csToPid.get(csId) || 's' + csId;
  const wd = pid[0] === 'c' ? WD_NAMES[pid.slice(1)] : null;
  if (!players.has(pid)) players.set(pid, { pid, name: (wd && wd.replace(/ \(.*\)$/, '')) || csName.get(csId) || csId, bat: null, bowl: null, countryId: null, dob: null, nameFromCricsheet: !wd });
  return pid;
}

// ---------- matches ----------
// match: {id, fmt, date, venue, city, country, teams:[a,b], winner, event, eventKey, final,
//         xi:{team:[pid]}, capt:{team:pid}, mom:[pid], debut:[pid],
//         bat:[[pid,team,inn,runs,balls,out,sixes]], bowl:[[pid,team,inn,wkts,conceded]], field:[[pid,kind]]}
const matches = [];
const seenIds = new Set();
const cityCountry = new Map(Object.entries({
  'New Chandigarh': 'India', Mohali: 'India', 'Navi Mumbai': 'India', Guwahati: 'India', Lucknow: 'India', Dharamsala: 'India', Raipur: 'India', Ranchi: 'India', Indore: 'India', Thiruvananthapuram: 'India', Visakhapatnam: 'India', Pune: 'India', Ahmedabad: 'India',
  'New York': 'United States of America', Dallas: 'United States of America', Houston: 'United States of America', Lauderhill: 'United States of America', 'Grand Prairie': 'United States of America', Morrisville: 'United States of America',
  'George Town': 'Cayman Islands', Dundee: 'Scotland', Edinburgh: 'Scotland', Aberdeen: 'Scotland', Dublin: 'Ireland', Belfast: 'Ireland', Malahide: 'Ireland', Bready: 'Ireland',
}));

function hfMatches(prefix, fmt, dateCol) {
  const ms = csv(`${prefix}_Matches_Data.csv`);
  const bat = csv(`${prefix}_Batting_Card.csv`);
  const bowl = csv(`${prefix}_Bowling_Card.csv`);
  const P = (x) => hfInternalToPid.get(String(num(x)));
  const byId = new Map();
  for (const r of ms) {
    const date = r[dateCol];
    if (r['Match Venue (City)'] && r['Match Venue (Country)']) cityCountry.set(r['Match Venue (City)'], r['Match Venue (Country)']);
    countryIdToName.set(String(num(r['Team1 ID'])), team(r['Team1 Name']));
    countryIdToName.set(String(num(r['Team2 ID'])), team(r['Team2 Name']));
    if (!date || date < START_DATE) continue;
    const t1 = team(r['Team1 Name']), t2 = team(r['Team2 Name']);
    const m = {
      id: String(r['Match ID']), fmt, date,
      venue: r['Match Venue (Stadium)'], city: r['Match Venue (City)'], country: r['Match Venue (Country)'],
      teams: [t1, t2], winner: r['Match Winner'] ? team(r['Match Winner']) : null,
      event: r['Series Name'] || '', name: r['Match Name'] || '',
      xi: { [t1]: idList(r['Team1 Playing 11']).map(P).filter(Boolean), [t2]: idList(r['Team2 Playing 11']).map(P).filter(Boolean) },
      capt: { [t1]: P(r['Team1 Captain']), [t2]: P(r['Team2 Captain']) },
      mom: [P(r['MOM Player'])].filter(Boolean),
      debut: idList(r['Debut Players']).map(P).filter(Boolean),
      bat: [], bowl: [], field: [],
    };
    byId.set(m.id, m);
  }
  for (const r of bat) {
    const m = byId.get(String(r['Match ID'])); if (!m) continue;
    const pid = P(r.batsman); if (!pid) continue;
    m.bat.push([pid, team(r.team), num(r.innings), num(r.runs) || 0, num(r.balls) || 0, r.isOut === 'True' ? 1 : 0, num(r.sixes) || 0]);
    if (r.wicketType === 'stumped') idList(r.fielders).forEach((f) => { const fp = P(f); if (fp) m.field.push([fp, 'st']); });
    if (r.wicketType === 'caught') idList(r.fielders).forEach((f) => { const fp = P(f); if (fp) m.field.push([fp, 'ct']); });
  }
  for (const r of bowl) {
    const m = byId.get(String(r['Match ID'])); if (!m) continue;
    const pid = P(r['bowler id']); if (!pid) continue;
    m.bowl.push([pid, team(r.team), num(r.innings), num(r.wickets) || 0, num(r.conceded) || 0]);
  }
  for (const m of byId.values()) { matches.push(m); seenIds.add(m.id); }
  console.log(`HF ${fmt}: ${byId.size} matches`);
}
hfMatches('test-cricket-dataset-1877-2014/test', 'Test', 'Match Start Date');
hfMatches('odi-cricket-dataset-1971-2014/odi', 'ODI', 'Match Date');
hfMatches('t20i-cricket-dataset-2005-2014/t20i', 'T20I', 'Match Date');

const NOT_BOWLER_WKT = new Set(['run out', 'retired hurt', 'retired out', 'retired not out', 'obstructing the field', 'handled the ball', 'timed out']);
function csMatches(dir, fmt) {
  let n = 0;
  const d = path.join(RAW, dir);
  for (const f of fs.readdirSync(d)) {
    if (!f.endsWith('.json')) continue;
    const id = f.replace('.json', '');
    if (seenIds.has(id)) continue;
    const j = JSON.parse(fs.readFileSync(path.join(d, f)));
    const i = j.info;
    if (i.gender !== 'male') continue;
    const date = i.dates[0];
    if (date < START_DATE) continue;
    const reg = i.registry.people;
    const R = (name) => (reg[name] ? csPlayer(reg[name]) : null);
    const teams = i.teams.map(team);
    const venue = i.venue.split(',')[0].trim();
    const city = i.city || (i.venue.includes(',') ? i.venue.split(',').pop().trim() : null);
    const m = {
      id, fmt, date, venue, city, country: cityCountry.get(city) || null,
      teams, winner: i.outcome && i.outcome.winner ? team(i.outcome.winner) : null,
      event: i.event ? i.event.name : '', name: i.event && i.event.stage ? i.event.stage : '',
      season: String(i.season),
      xi: {}, capt: {}, mom: (i.player_of_match || []).map(R).filter(Boolean), debut: [],
      bat: [], bowl: [], field: [],
    };
    for (const [t, ps] of Object.entries(i.players)) m.xi[team(t)] = ps.map(R).filter(Boolean);
    const batAgg = new Map(); const bowlAgg = new Map();
    (j.innings || []).forEach((inn, idx) => {
      if (inn.super_over) return;
      const bt = team(inn.team);
      const ft = teams.find((t) => t !== bt);
      const innNo = idx + 1;
      for (const ov of inn.overs || []) for (const dl of ov.deliveries) {
        const bk = dl.batter + '|' + innNo;
        if (!batAgg.has(bk)) batAgg.set(bk, [R(dl.batter), bt, innNo, 0, 0, 0, 0]);
        const b = batAgg.get(bk);
        b[3] += dl.runs.batter;
        if (!(dl.extras && dl.extras.wides)) b[4] += 1;
        if (dl.runs.batter === 6) b[6] += 1;
        const wk = dl.bowler + '|' + innNo;
        if (!bowlAgg.has(wk)) bowlAgg.set(wk, [R(dl.bowler), ft, innNo, 0, 0]);
        const w = bowlAgg.get(wk);
        w[4] += dl.runs.batter + ((dl.extras && (dl.extras.wides || 0)) || 0) + ((dl.extras && (dl.extras.noballs || 0)) || 0);
        for (const x of dl.wickets || []) {
          const ok = x.player_out + '|' + innNo;
          if (!batAgg.has(ok)) batAgg.set(ok, [R(x.player_out), bt, innNo, 0, 0, 0, 0]);
          batAgg.get(ok)[5] = x.kind.startsWith('retired') ? 0 : 1;
          if (!NOT_BOWLER_WKT.has(x.kind)) w[3] += 1;
          if (x.kind === 'stumped') (x.fielders || []).forEach((fl) => fl.name && m.field.push([R(fl.name), 'st']));
          if (x.kind === 'caught') (x.fielders || []).forEach((fl) => fl.name && m.field.push([R(fl.name), 'ct']));
          if (x.kind === 'caught and bowled') m.field.push([R(dl.bowler), 'ct']);
        }
      }
    });
    m.bat = [...batAgg.values()].filter((b) => b[0]);
    m.bowl = [...bowlAgg.values()].filter((b) => b[0]);
    m.field = m.field.filter((x) => x[0]);
    matches.push(m); seenIds.add(id); n++;
  }
  console.log(`Cricsheet ${fmt}: +${n} matches`);
}
csMatches('tests_male_json', 'Test');
csMatches('odis_male_json', 'ODI');
csMatches('t20s_male_json', 'T20I');
csMatches('ipl_male_json', 'IPL');

// fill missing venue countries via venue name seen elsewhere
const venueCountry = new Map();
for (const m of matches) if (m.country) venueCountry.set(m.venue, m.country);
let unknownCountry = 0;
for (const m of matches) { if (!m.country) m.country = venueCountry.get(m.venue) || null; if (!m.country) unknownCountry++; }

// ---------- tournaments: finals & winners (authoritative list in data/derived/finals.csv) ----------
const FIN_FMT = { 'ODI World Cup': ['ODI'], 'T20 World Cup': ['T20I'], 'Champions Trophy': ['ODI'], 'Asia Cup': ['ODI', 'T20I'], IPL: ['IPL'], 'WTC Final': ['Test'] };
const dayDiff = (x, y) => Math.abs(new Date(x) - new Date(y)) / 864e5;
const finalsMissing = [];
for (const r of csv('../derived/finals.csv')) {
  const winners = r.winner.split('|').map(team);
  const need = [...winners, r.runner_up && team(r.runner_up)].filter(Boolean);
  const cands = matches.filter((m) => FIN_FMT[r.tournament].includes(m.fmt) && dayDiff(m.date, r.final_date) <= 3 && need.every((t) => m.teams.includes(t)));
  if (!cands.length) { finalsMissing.push(r.tournament + ' ' + r.year); continue; }
  for (const m of cands) { m.final = true; m.tour = r.tournament + ' ' + r.year; m.tourWinners = winners; }
}
if (finalsMissing.length) console.log('finals not found in match data:', finalsMissing.join(', '));

// ---------- hat-tricks (from Cricsheet ball-by-ball, 2002+) ----------
for (const r of csv('../derived/hattricks_cricsheet.csv')) {
  const m = matches.find((x) => x.id === r.match_id);
  const pid = csToPid.get(r.cricsheet_id);
  if (m && pid) (m.hat = m.hat || []).push(pid);
}

// ---------- hat-tricks before 2002 (Gemini list, verified: bowler must be in that match's XI) ----------
const normN = (x) => x.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const hatMissing = [];
for (const r of csv('../requested/task_E_test_odi_hat_tricks_1960_2001.csv')) {
  const m = matches.find((x) => x.fmt === r.format && x.teams.includes(team(r.team)) && x.teams.includes(team(r.opponent)) && (r.format === 'ODI' ? x.date === r.date : (new Date(r.date) - new Date(x.date)) / 864e5 >= -1 && (new Date(r.date) - new Date(x.date)) / 864e5 <= 5));
  const last = normN(r.bowler_name).split(' ').pop();
  const pid = m && (m.xi[team(r.team)] || []).find((p) => normN(players.get(p).name).split(' ').pop() === last);
  if (!pid) { hatMissing.push(r.bowler_name + ' ' + r.date); continue; }
  (m.hat = m.hat || []).includes(pid) || (m.hat = m.hat || []).push(pid);
}
if (hatMissing.length) console.log('pre-2002 hat-tricks not matched:', hatMissing.join(', '));

// ---------- nationality ----------
const intlTeamCount = new Map();
for (const m of matches) if (m.fmt !== 'IPL') for (const [t, xi] of Object.entries(m.xi)) for (const p of xi) {
  if (!intlTeamCount.has(p)) intlTeamCount.set(p, {});
  const c = intlTeamCount.get(p); c[t] = (c[t] || 0) + 1;
}
for (const p of players.values()) {
  const c = intlTeamCount.get(p.pid);
  if (c) p.nation = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
  else if (p.countryId && countryIdToName.has(p.countryId)) p.nation = countryIdToName.get(p.countryId);
  else p.nation = null; // uncapped; resolved later (IPL uncapped -> India)
  if (c) p.teams = Object.keys(c).filter((t) => !['ICC World XI', 'World XI', 'Asia XI', 'Africa XI'].includes(t));
}

// keep only players who appear in a kept match
const used = new Set();
for (const m of matches) for (const xi of Object.values(m.xi)) xi.forEach((p) => used.add(p));
const outPlayers = [...players.values()].filter((p) => used.has(p.pid));
for (const p of outPlayers) if (!p.nation) p.nation = 'India';
for (const r of csv('../derived/nationality_overrides.csv')) { const p = players.get('c' + r.cricinfo_id); if (p && !intlTeamCount.has(p.pid)) p.nation = r.nation; }

// ---------- awards (Gemini lists, matched by name) ----------
const norm = (x) => x.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const appYears = new Map();
for (const m of matches) for (const xi of Object.values(m.xi)) for (const p of xi) { const y = +m.date.slice(0, 4); const r = appYears.get(p) || [y, y, 0]; appYears.set(p, [Math.min(r[0], y), Math.max(r[1], y), r[2] + 1]); }
const byName = new Map();
for (const p of outPlayers) for (const n of new Set([norm(p.name), norm(csName.get([...csToPid].find(([, v]) => v === p.pid)?.[0]) || '')])) if (n) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(p); }
const ALIAS = { 'vaibhav sooryavanshi': 'vaibhav suryavanshi', 'steve smith': 'steven smith', 'mitchell johnson': 'mitchell johnson' };
function findPlayer(name, year) {
  let ps = [...(byName.get(norm(name)) || []), ...(byName.get(ALIAS[norm(name)] || '') || [])];
  if (!ps.length) { const last = norm(name).split(' ').pop(); ps = outPlayers.filter((p) => norm(p.name).endsWith(' ' + last) && norm(p.name)[0] === norm(name)[0]); }
  ps = ps.filter((p) => { const r = appYears.get(p.pid); return r && (!year || (r[0] <= year + 1 && r[1] >= year - 1)); });
  return ps.sort((x, y) => appYears.get(y.pid)[2] - appYears.get(x.pid)[2])[0];
}
const unmatched = [];
const award = (name, year, tag) => { const p = findPlayer(name, +year); if (!p) return unmatched.push(name + ' (' + tag + ' ' + year + ')'); (p.awards = p.awards || []).includes(tag) || p.awards.push(tag); };
for (const r of csv('../requested/task8_player_of_tournament.csv')) award(r.player_name, r.year, 'POT:' + r.tournament);
for (const r of csv('../requested/task8_icc_awards.csv')) award(r.player_name, r.year, 'ICC:' + r.award);
// decade awards only; the 2025 rows in this file could not be verified (ODI 2025 repeats the 2024 winner)
for (const r of csv('../requested/task_G_icc_awards_decade_and_2025.csv')) if (/Decade/.test(r.award)) award(r.player_name, 2015, 'ICC:' + r.award);
for (const r of csv('../requested/task8_ipl_orange_purple_caps.csv')) award(r.player_name, r.season, r.cap);
if (unmatched.length) console.log('award names not matched:', unmatched.join(', '));

matches.sort((a, b) => a.date.localeCompare(b.date));
fs.writeFileSync(path.join(OUT, 'matches.json'), JSON.stringify(matches));
fs.writeFileSync(path.join(OUT, 'players.json'), JSON.stringify(outPlayers));
const byFmt = {}; matches.forEach((m) => (byFmt[m.fmt] = (byFmt[m.fmt] || 0) + 1));
console.log('matches', byFmt, 'unknown venue country', unknownCountry);
console.log('players', outPlayers.length, 'cricsheet-only names', outPlayers.filter((p) => p.nameFromCricsheet).length);
console.log('finals', matches.filter((m) => m.final).length);
