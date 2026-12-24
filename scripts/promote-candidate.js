// Release step for the candidate selector. Dry run by default: lists what would change and writes nothing.
//   node scripts/promote-candidate.js [--from 2026-12-28] [--dir candidate]          -> dry run
//   node scripts/promote-candidate.js --from <date> --write                           -> copy into web/data (needs release approval)
// Copies candidate daily files from --from to the end of the year, the practice3 packs and (if the candidate appended
// players) players.json, and adds meta.json "v3". Dates before --from, v1/v2 practice packs and every played over stay as they are.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const DIR = path.resolve(ROOT, arg('dir', 'candidate'));
const WRITE = argv.includes('--write');
const WEB = path.join(ROOT, 'web', 'data');
const patch = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.patch.json')));
const FROM = arg('from', patch.v3.from);
// the client's day key is the device's local date: at UTC+14 tomorrow (UTC) is already in play
const now = process.env.SP_TODAY ? new Date(process.env.SP_TODAY + 'T00:00:00Z').getTime() : Date.now(); // SP_TODAY: tests only
const tomorrow = new Date(now + 864e5).toISOString().slice(0, 10);
if (FROM <= tomorrow) throw new Error(`--from ${FROM} may already be in play somewhere (today or tomorrow UTC). Rebuild the candidate with a later --from.`);
if (FROM < patch.v3.from) throw new Error(`the candidate starts at ${patch.v3.from}; rebuild it with --from ${FROM}`);
const audit = JSON.parse(fs.readFileSync(path.join(DIR, 'audit.json')));
// daily and practice separately: merging them would let a clean practice value hide a daily break
const broken = [...Object.entries(audit.daily).map(([k, v]) => ['daily.' + k, v]), ...Object.entries(audit.practice).map(([k, v]) => ['practice.' + k, v])].filter(([, v]) => v);
if (broken.length || audit.sixes.sixOutsideTop15 || audit.sixes.runsDifferFromScorer) throw new Error('candidate audit is not clean: ' + JSON.stringify(broken));
const sep = audit.separation || {};
if (sep.practiceInDaily !== 0) throw new Error('practice packs hold ' + sep.practiceInDaily + ' questions from the daily year (they are public): rebuild');
if (sep.minGapDays != null && sep.minGapDays < 75) throw new Error('a daily question repeats after ' + sep.minGapDays + ' days (minimum 75): rebuild');

const dailies = fs.readdirSync(path.join(DIR, 'daily')).filter((f) => f.slice(0, 10) >= FROM).sort();
const packs = fs.readdirSync(path.join(DIR, patch.v3.practiceDir));
const plan = [
  ...dailies.map((f) => ['daily/' + f, path.join(DIR, 'daily', f)]),
  ...packs.map((f) => [patch.v3.practiceDir + '/' + f, path.join(DIR, patch.v3.practiceDir, f)]),
  ...(fs.existsSync(path.join(DIR, 'players.json')) ? [['players.json', path.join(DIR, 'players.json')]] : []),
];
console.log(`${WRITE ? 'promoting' : 'dry run'}: ${dailies.length} daily overs ${dailies[0]?.slice(0, 10)}..${dailies[dailies.length - 1]?.slice(0, 10)}, ${packs.length} ${patch.v3.practiceDir} packs${plan.some((p) => p[0] === 'players.json') ? ', players.json (appended players)' : ''}, meta.json v3`);
if (!WRITE) process.exit(0);
fs.mkdirSync(path.join(WEB, patch.v3.practiceDir), { recursive: true });
for (const [to, from] of plan) fs.copyFileSync(from, path.join(WEB, to));
const meta = JSON.parse(fs.readFileSync(path.join(WEB, 'meta.json')));
fs.writeFileSync(path.join(WEB, 'meta.json'), JSON.stringify({ ...meta, v3: { from: FROM, practicePacks: patch.v3.practicePacks, practiceDir: patch.v3.practiceDir } }));
console.log('written: run npm test, the e2e suite on a local Worker, then deploy only with release approval');
