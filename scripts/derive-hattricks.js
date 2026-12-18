// Detects hat-tricks from Cricsheet ball-by-ball data. Every delivery counts (a wide in between
// breaks the sequence, a stumping off a wide counts), across overs and innings of the same match.
const fs = require('fs'); const path = require('path');
const R = path.join(__dirname, '..', 'data', 'raw');
const NOT = new Set(['run out', 'retired hurt', 'retired out', 'obstructing the field', 'retired not out']);
const FMT = { tests_male_json: 'Test', odis_male_json: 'ODI', t20s_male_json: 'T20I', ipl_male_json: 'IPL' };
const hats = [];
for (const d of Object.keys(FMT)) for (const f of fs.readdirSync(path.join(R, d))) {
  if (!f.endsWith('.json')) continue;
  const j = JSON.parse(fs.readFileSync(path.join(R, d, f))); const i = j.info; const seq = {};
  for (const inn of j.innings || []) { if (inn.super_over) continue; for (const ov of inn.overs || []) for (const dl of ov.deliveries) (seq[dl.bowler] = seq[dl.bowler] || []).push((dl.wickets || []).some((x) => !NOT.has(x.kind))); }
  for (const [b, s] of Object.entries(seq)) for (let k = 2; k < s.length; k++) if (s[k] && s[k - 1] && s[k - 2]) { hats.push([FMT[d], i.dates[0], b, i.registry.people[b], f.replace('.json', ''), i.teams.join(' v '), i.venue]); break; }
}
hats.sort((a, b) => a[1].localeCompare(b[1]));
fs.mkdirSync(path.join(R, '..', 'derived'), { recursive: true });
fs.writeFileSync(path.join(R, '..', 'derived', 'hattricks_cricsheet.csv'), 'format,date,bowler,cricsheet_id,match_id,match,venue\n' + hats.map((h) => h.map((x) => '"' + x + '"').join(',')).join('\n'));
console.log('hat-tricks', hats.length);
