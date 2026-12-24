# Cricket Grid: data and question bank

A daily cricket trivia grid. Each cell joins two categories (for example "India × Scored an IPL hundred").
Every correct player is accepted. The runs a player earns depend on **how few matches they played**
within that cell's context, not on what other users picked.

## Scoring (rules v2, from the 2026-12-26 Daily Over)
Any correct answer scores at least 2 runs (very easy and easy balls) or 3 runs (medium and hard balls). Rarer
correct answers score more, up to a six, by a composite of match rarity, fame and career length. A wrong name, an
unknown name, *Leave it* or a timeout is a dot (0). The over always runs very easy, easy, medium, easy, medium, hard
(25, 25, 30, 25, 30 and 40 seconds). You see only your runs after each ball; every answer and the reasons come in
the scorecard after ball 6.

Full rules, numbers and commands: [docs/RULES_V2.md](docs/RULES_V2.md). Balance simulation: `npm run balance` writes docs/BALANCE.md locally (not in Git: it quotes future overs).
Daily Overs up to 2026-12-25 keep the v1 rules (rank by matches in the cell; obscure players always 6).

## Data sources (`data/raw/`)
| Source | Coverage | Used for |
|---|---|---|
| [Cricsheet](https://cricsheet.org) (ODC-BY licence) | Tests/ODIs 2002+, all T20Is, all IPL, people register | Ball-by-ball → batting/bowling per match |
| [HF: Test dataset](https://huggingface.co/datasets/bhuvaneshprasad/test-cricket-dataset-1877-2014) | Tests 1877–Dec 2023 | Scorecards, captains, MoM, player styles |
| [HF: ODI dataset](https://huggingface.co/datasets/bhuvaneshprasad/odi-cricket-dataset-1971-2014) | ODIs 1971–Dec 2023 | Same |
| [HF: T20I dataset](https://huggingface.co/datasets/bhuvaneshprasad/t20i-cricket-dataset-2005-2014) | T20Is 2005–Dec 2023 | Same, including T20I captains |
| Gemini (`data/requested/`) | Tournament finals, IPL hat-tricks, awards, caps, dual-country players | Checked against our own data before use |
| Wikidata (nationality) | Country of IPL players who never played internationally | `data/derived/nationality_overrides.csv` |
| Wikidata (ESPNcricinfo ID → name) | — | Full names for players who appear only in Cricsheet |

Matches are joined on the ESPNcricinfo match ID and players on the ESPNcricinfo player ID. The HF data is used up to 2023, and Cricsheet fills in the rest.
Only men's matches **from 1960-01-01** are kept.

## Pipeline
```
npm install
node scripts/derive-hattricks.js  # -> data/derived/hattricks_cricsheet.csv         (~5 s)
node scripts/build-data.js        # -> data/processed/matches.json, players.json   (~10 s)
node scripts/build-questions.js   # -> questions/*                                  (~4 min)
```

## Output (`questions/`)
- `categories.json`: 193 categories (12 countries, 15 IPL franchises, 4 formats, 7 decades, 36 grounds,
  10 host countries, SENA/Asia away, 12 opponents, 42 achievements including hat-tricks, 34 career milestones including
  "played for two countries", 9 tournaments, 4 awards, 6 playing styles)
- `cells.json`: every valid cell with all of its answers as `[playerIndex, runs, matches]`
- `players.json`: player index → name, nation, career years
- `questions.csv`: every question, readable in Excel, with sample 6-run and 1-run answers
- `summary.json`: counts

A cell is kept only if it has at least 3 answers. Difficulty: easy ≥ 40 answers, medium 12–39, hard 3–11.
The player pool is everyone who played for a full-member team (the 12 Test nations) or in the IPL since 1960.

## Derived data (`data/derived/`)
- `finals.csv`: winner and date of every final (ODI WC, T20 WC, Champions Trophy, Asia Cup, WTC, IPL). This list is authoritative; matches are linked to it by date and teams.
- `hattricks_cricsheet.csv`: hat-tricks from ball-by-ball data. Every delivery counts, including wides and no-balls, so a wide in between breaks the sequence (this is the official rule: Rabada, IPL 2020, was not credited).
- `nationality_overrides.csv`: overseas players who never played internationally.

## Known gaps (requested from Gemini in `data/requests/GEMINI_PROMPT_2.md`)
- **Afghanistan has no matches from 2024 onward** in any format, because Cricsheet does not include them.
- International captaincy covers only Tests, ODIs and T20Is up to 2023, so those questions are kept out of v2 standard overs. IPL captains come from task L.
- Afghanistan 2024+: Gemini's scorecards cover only ~9 of ~60 matches, often with incomplete XIs, so they are not merged yet (`data/requested/task_A_*`).
- Hat-tricks are available only from 2002 onward.
- There is no wicketkeeper flag, so "Made a stumping" is used instead.
- About 47 recent players still have short names, and 29 uncapped IPL players have an unknown country (treated as Indian).
- A few T20Is are still missing (Kohli shows 122 of his 125).

## Sound

Sound is **off on every load**, even if an older version saved it as on. Only a tap on the speaker button turns it on,
for that page only. There is no crowd, no background loop and no synthesised sound: each newly scored ball plays one
short, quiet bat recording (1–3 runs a dry tap under 0.4 s, a four a bat hit under 0.6 s, 5–6 a crack under 0.75 s).
Dots, leaves, timeouts and wrong answers are silent. Mute, skip, next ball, going home,
leaving the page or switching tabs stops everything at once.

**No recordings ship yet, so the game is silent and the speaker button is hidden.** To add them, put real, licensed
recordings (CC0 or bought with a licence that allows bundling) at `web/sfx/tap.mp3`, `bat.mp3` and `crack.mp3`, and
list the ones present in `web/data/meta.json` as `"sfx": ["tap", "bat", "crack"]`; the button appears then. A missing
or broken file is skipped silently. Tests: `node tests/e2e/sound.mjs <label>` (they measure the real audio output with test tones).

## Look and feel

A vintage Indian night-match poster with a printed scorecard. All colours are tokens at the top of `web/style.css`,
and the canvas renderer reads the same tokens. Fonts are bundled in `web/fonts/` (Barlow Condensed, Inter,
JetBrains Mono, all under the SIL Open Font License; the licence files sit next to them). The stadium is drawn,
not photographed: static scenery on one canvas, a stepped 11 fps crowd on another, the field and figures as SVG, and
shot paths that depend on the runs already scored. With `prefers-reduced-motion` the poses are static and there is no
flight. Browser checks (emulated devices, not real phones) run with `node tests/e2e/run.mjs <label>` and
`node tests/e2e/robust.mjs <label>`; see [docs/DEVICES.md](docs/DEVICES.md).

## Question selector (Daily Overs from 2026-12-28, practice packs v3)

`SP_SEED=<private seed> node scripts/build-candidate.js --from <date>` builds the schedule for dates no one has played
yet, plus practice packs, into `candidate/` (gitignored: it holds future answers), and writes the spoiler-free
[docs/CANDIDATE.md](docs/CANDIDATE.md). `node scripts/promote-candidate.js` shows what a release would copy; `--write`
copies it into `web/data` (it refuses dates already in play somewhere, a practice pack holding a daily question, or a
repeat under 75 days). The seed and the built schedule live only in the private backup.

## Multiplayer (Cloudflare Worker + Durable Objects, free plan)

`worker/index.js` serves the game from `web/` and an API. The server computes every score
from the player's picks, so a hand-made "36" is impossible.

- **Today's board**: everyone's daily score, your rank, and a 0–36 histogram.
- **Friends leagues**: create one, share `/?join=CODE` on WhatsApp, and see today's table plus all-time runs.
- **1-v-1 challenge**: after a practice over, send `/?ch=ID`. The friend bats the same six balls and you see a head-to-head.

Names only, no sign-up. A random id kept in the browser identifies a player.

```
npm run dev       # game + API at http://127.0.0.1:8787 (local Durable Objects)
npx wrangler login   # once, if the token expired
npm run deploy    # → https://silly-point.nocosal.workers.dev (Worker "silly-point")
```

### Private data (not in Git) and a fresh clone

`web/data/daily/` (every Daily Over, past and future) is gitignored, so a fresh clone cannot deploy the game as is.
`wrangler deploy` uploads `web/` from disk, so restore the folder first:

1. Copy `web-data/daily/` from the newest folder of the private backup into `web/data/daily/` (365 files).
2. Check it: `npm test` (the data tests read every daily file) and `npx wrangler deploy --dry-run` (about 470 assets).
3. Deploy with `npm run deploy`.

The backup folder also holds `candidate/`, the selector seed and a `MANIFEST.sha256` (`sha256sum -c MANIFEST.sha256`).
The Worker refuses `/data/daily/<date>.json` until that date has started somewhere (UTC+14), so future overs are not
served even though they are uploaded.
