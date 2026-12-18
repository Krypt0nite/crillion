# Cricket Grid: data and question bank

A daily cricket trivia grid. Each cell joins two categories (for example "India × Scored an IPL hundred").
Every correct player is accepted. The runs a player earns depend on **how few matches they played**
within that cell's context, not on what other users picked.

## Scoring (match rarity)
The valid answers for a cell are sorted by the number of matches the player played inside both
categories (for example IPL matches for India × IPL hundred). The percentile of a player's rank gives the runs:

| Rank (fewest matches first) | Runs |
|---|---|
| bottom 8% | 6 |
| 8–18% | 5 |
| 18–32% | 4 |
| 32–50% | 3 |
| 50–75% | 2 |
| top 25% | 1 |
| wrong answer or left alone | 0 (no wickets) |

Ties share the same rank. When two players have the same match count, the one with fewer career matches ranks rarer.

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
- Captaincy covers only Tests, ODIs and T20Is up to 2023. IPL captains are not used: Gemini's list has only 37 captains and is missing some (e.g. Kevin Pietersen), so it would mark correct answers wrong.
- Afghanistan 2024+: Gemini's scorecards cover only ~9 of ~60 matches, often with incomplete XIs, so they are not merged yet (`data/requested/task_A_*`).
- Hat-tricks are available only from 2002 onward.
- There is no wicketkeeper flag, so "Made a stumping" is used instead.
- About 47 recent players still have short names, and 29 uncapped IPL players have an unknown country (treated as Indian).
- A few T20Is are still missing (Kohli shows 122 of his 125).

## Sound

All sound is synthesised in the browser with Web Audio: bat crack, run-up whoosh,
crowd murmur, cheers that grow with the runs, whistles on 5s and 6s, and an "ooh" on a dot.
To use recordings instead, put CC0 files at `web/sfx/bat.mp3`, `web/sfx/cheer.mp3` and
`web/sfx/crowd.mp3` (loop). Each one present replaces its synth sound.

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
npm run deploy    # → https://silly-point.<account>.workers.dev
```
