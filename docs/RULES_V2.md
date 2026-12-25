# Silly Point rules v2

Rules v2 makes the game easier and fairer for regular fans, and shows no answers between balls. It applies to
Daily Overs from **2026-12-26** and to every new Practice over. Daily Overs 2026-12-18 to 2026-12-25 keep the v1
schedule and v1 scoring, so their results and any challenge already made on them stay as they were.

Every number used below lives in [`scripts/balance.config.json`](../scripts/balance.config.json). The scoring code is
[`scripts/lib/rules-v2.js`](../scripts/lib/rules-v2.js), with no I/O, covered by `tests/rules-v2.test.js`.

## 1. The over flow

```
QUESTION → LOCK PICK → SCORE ONLY → NEXT BALL     (balls 1–5)
QUESTION → LOCK PICK → SCORE ONLY → VIEW SCORECARD → FULL REVIEW     (ball 6)
```

- One function (`play` in `web/app.js`) locks every outcome: a valid player, a wrong player, a name we can't match,
  *Leave it*, and time running out. It runs once per ball. A second Enter, a second tap or a timeout racing a submit
  finds the stage already moved on. An ambiguous name ("Sharma") is not an answer yet: the game asks for the full name
  and the clock keeps running.
- On lock, the input is cleared and blurred, the clock stops, and the pick is saved before anything is drawn. A refresh
  after that point shows the same score screen. It never replays the ball and never adds time.
- The score screen shows only the scoreboard, the outcome stamp (SIX! / FOUR! / THREE RUNS / TWO RUNS / SINGLE /
  DOT BALL / SHOULDER ARMS), the runs, the stadium and one button. It shows no name, spelling correction, alternative,
  answer count, explanation or hint.
- The review (every answer, why a player is known, a familiar alternative for a miss) renders only after six locked
  balls of *this* attempt. `renderEnd` and `openAll` both check this.
- The next ball's clock starts only when the player presses NEXT BALL. A held Enter cannot advance two screens.

### UI concealment versus server secrecy

The over files are static JSON (`web/data/daily/*.json`, `web/data/practice2/*.json`). Each one carries every valid
answer, because the game marks answers offline in the browser. Hiding answers between balls is therefore
**UI concealment**: someone who opens the network tab can read them. It is not server secrecy. The server
(`worker/index.js` with `worker/score.js`) still recomputes every daily and challenge score from the raw picks and never
trusts a client total. A schedule-version mismatch is rejected with HTTP 409. Making the answers secret would need a
per-ball check endpoint, which is a backend change outside this release.

## 2. Difficulty D (0–100, lower is easier)

```
D = 0.35·scarcity + 0.30·complexity + 0.25·starScarcity + 0.10·era
```

| Part | How it is measured |
|---|---|
| scarcity | the number of *familiar* valid answers (fame ≥ 40), binned: 50+ → 5, 35+ → 15, 25+ → 25, 15+ → 40, 10+ → 55, 8+ → 70, 5+ → 85, fewer → 100 |
| complexity | the cost of each clue (country 5 … venue 60, exact match count 95), plus a penalty for hard pairings (10 / 15 / 25) |
| starScarcity | how many top-tier (Gen Z tier 3) players fit: 8+ → 0 … none → 100 |
| era | the decade most answers come from: 1960s 90 … 2020s 5 |

Bands: very easy < 12, easy < 20, medium < 30, hard < 45, specialist 45+ (specialist questions never appear in
standard overs).

**Kept out of standard overs** (with the count from the latest build, `docs/data/v2-build-report.json`):
obscure grounds (1,959), "exactly one" / "fewer than ten" match counts (1,019), ground trivia (1,101), ground × ground
(1,035), debut trivia (162), ducks at a ground (149), IPL teams at unlikely grounds (65), minor teams at grounds (29),
stumpings at grounds (14), fewer than 8 familiar answers (1,388), quarantined data (762: Afghanistan, international
captaincy), and payout checks failed (3). That leaves **6,612 standard questions**: very easy 1,559, easy 2,433,
medium 1,683, hard 937.

**The over** always runs: VE 25s · E 25s · M 30s · E 25s · M 30s · H 40s. The schedule is seeded
(`version × 7919 + 20261226`). It allows at most 1 venue clue, 3 IPL clues and 1 pre-2000 question per over, keeps
question overlap (Jaccard) at or under 0.65, and does not repeat a question within 120 days. Fallbacks, in order,
are a 60-day cooldown, then relaxed soft preferences, then an easier band. All of them are logged. The latest build used
**0 fallbacks**: 357 Daily Overs (2,142 balls, all unique questions) and 500 Practice overs.

## 3. Scoring: recall first, rarity second

1. **Any correct answer scores.** The floor is 2 runs on very easy and easy balls, and 3 on medium and hard balls.
2. **Rarer scores more.** Each valid answer gets a composite rarity:
   `R = 0.55·(match rarity) + 0.35·(fame rarity) + 0.10·(career rarity)`. Each part is an inverse mid-rank percentile
   among that question's answers. A missing or constant value counts as a neutral 50. For a question whose two clues
   are independent (for example "5,000 Test runs" and "played at Lord's"), each clue's count is ranked on its own. They
   are never added together. For a joint question the count is matches played in the combined setting (for "Sri Lanka
   player, Player of the Match in an ODI": ODIs for Sri Lanka), and the review says so. It does not count the matches
   where the achievement happened.
3. **Cutoffs:** R ≥ 0.92 → 6, ≥ 0.75 → 5, ≥ 0.50 → 4, ≥ 0.25 → 3, then the floor. A six also needs the answer to be in
   the rarest 15% of *all* valid answers, otherwise it scores 5. This stops one forgotten name from being an easy six.
4. **Payout checks** drop a question that has no six, fewer than 2 different payouts, or more than 70% of answers on
   one payout. A question where every answer ties scores 3 for everyone and is removed (0 in the current build).
5. A wrong player, a name we can't match, *Leave it* or a timeout is a dot (0). There are no wickets. 36 is still
   possible: a six on every ball.

## 4. Balance (simulation, not real players)

`node scripts/balance-report.js 10000` simulates 10,000 seeded overs per fan profile on the real v2 schedule. Full
tables are in `docs/BALANCE.md` (generated locally, kept out of Git because it quotes future overs). The regular fan's correct chance by band is 0.95 / 0.85 / 0.70 / 0.50,
and they type a familiar valid name weighted by fame.

| Regular fan | mean | median | p10–p90 | share in 12–20 |
|---|---|---|---|---|
| v1 (old schedule, old payouts) | 11.94 | 12 | 6–19 | 46% |
| **v2 (what ships)** | **14.71** | **15** | **10–20** | **72%** |

The target was a median of 14–17 with at least 60% of overs in 12–20. It is met in simulation. Other profiles: the
knowledgeable fan has a median of 18, the fan who only types the most famous name 12, and the obvious-name fan 9.
These are modelled players. Real scores will come from the daily board once v2 overs are played.

## 5. Commands

```
npm test                          # 23 unit + data tests (node --test)
node scripts/build-questions.js   # ~4 min: questions/cells.json with the extra v2 fields
node scripts/build-v2.js          # v2 daily files from 2026-12-26, practice2/, why.json, meta.json, docs/data/v2-build-report.json
node scripts/build-v2.js --dry    # the build report only, writes no game files
node scripts/balance-report.js 10000   # docs/BALANCE.md + docs/data/balance.json
node scripts/inspect-v2.js        # D distribution and sample questions per band
node tests/e2e/run.mjs pass2      # Chromium + Firefox + WebKit checks, screenshots in docs/screenshots/pass2
TRACES_ONLY=1 node tests/e2e/run.mjs <label>   # only the fixed-input over traces, for before/after comparisons
```

`build-v2.js` keeps every player's index stable: players are matched by name, nation and career years to the published
`web/data/players.json`, and new players are appended. Old saved picks therefore still point at the same player.

## 6. Data audit notes

- **Afghanistan:** there are no Afghanistan matches from 2024 on (Cricsheet does not have them). Every Afghanistan
  question is quarantined from standard overs until task K lands.
- **International captaincy** covers Tests, ODIs and T20Is only up to 2023, so "captained (Test/ODI)" questions are
  quarantined. IPL captains come from task L and are used.
- **Wicketkeepers:** there is no keeper flag, so "made a stumping" stands in. It is kept out of ground pairings (14
  questions), where it reads like a keeper question but misses keepers without a stumping there.
- **Short names:** about 47 recent players still have short names from Cricsheet. They resolve through fuzzy matching,
  but the review shows the short form.
- **Missing T20Is:** a few T20Is are absent (for example Kohli has 122 of 125), so some match counts are a little low.
  That changes rarity slightly and never makes a correct answer wrong.
- **Aliases in the placeholder:** "SKY" resolves to Suryakumar Yadav and "ABD" to AB de Villiers in
  `web/data/nicknames.json`. Both were checked.

## 7. Release and rollback

- Rules v2 data starts on 2026-12-26, the first game date that had not begun anywhere when this was released.
  2026-12-25 and earlier keep v1.
- An over started before midnight stays on that day's over and rules until it is finished (`startDaily`).
- Practice and challenge attempts store their rules version (`pv`), so an old challenge link still loads the v1
  practice pack it was made from.
- **Released** 2026-12-24 18:48 UTC as Worker version `fcb7014d-8dc5-4ac3-a632-36192ad467f7`
  (at the account's previous workers.dev subdomain). Verified live with `node tests/e2e/live.mjs <url>`, a clean
  practice over on Chromium and WebKit mobile and on Chromium desktop: score-only feedback, a 6-slip scorecard, fonts
  loaded, no console errors and no POST requests. The live 2026-12-25 over is v1 (#8) and 2026-12-26 is v2 (#9).
- **Rollback target from now on: `fcb7014d-8dc5-4ac3-a632-36192ad467f7`** (the rules-v2 release). Any later release
  (sound, help-by-version, candidate selector) rolls back to it with `npx wrangler rollback fcb7014d-8dc5-4ac3-a632-36192ad467f7`,
  then `npx wrangler deployments list` to confirm. It serves the same v1 overs up to 2026-12-25 and the same v2 files
  from 2026-12-26, so every score already posted keeps its runs.
- **Do not roll back to `338ab98f-a238-4a85-bc5b-0ee19ebac383` (v1 only) once 2026-12-26 has started anywhere**
  (10:00 UTC on 25 Dec): it has v1 files for every date and no `practice2`, so v2 daily scores would be rescored
  against different overs and v2 challenge links would break. Only before that moment is it a safe target.
- Once a candidate-schedule date has been played, `fcb7014d` is no longer a safe target either: it has the old overs
  for those dates, so their posted picks would score against different questions. Fix forward instead: deploy a build
  that keeps the candidate files for every date already played and changes only the dates still to come.

## 8. Step A and Step B releases

Production URL from 25 Dec 2026: **https://silly-point.nocosal.workers.dev** (same Worker "silly-point", same account,
Durable Objects and data; only the workers.dev account subdomain changed). The old kaushlendra8191 URL no longer answers.
Step A was deployed on 2026-12-24 21:25 UTC as Worker version `8d8d9541-f35a-4473-b052-c677d858da10` (commit 2d00697). Step B was deployed on 2026-12-25 00:19 UTC as Worker version `cc70ca15-28d8-43bb-93ee-d4a8a0da374e` (commit 4b2e6a4).

**Step A: post-release fixes** (code only; no data file changes, scoring unchanged)
- Sound: off on every load, no crowd, no loops, no synth. Bat sounds only (tap for 1–3, bat for 4, crack for 5–6),
  light volume. No recordings are bundled yet, so the game is silent and the speaker button stays hidden until
  `meta.json` lists recordings.
- How to Play follows the attempt's rules version (Daily #8 classic, #9 current; a v1 challenge shows classic), is
  shorter, and shows Daily and Practice separately when they differ. One highlighted chip; compact slip; bowler and
  umpire not clipped on short desktops.
- Visible retry when game data fails; storage, canvas, fonts, nicknames or `<dialog>` failures never block play.
- **Future daily files are private**: the Worker now answers `/data/daily/<date>.json` only once that date has started
  in UTC+14 (`worker/dates.js`, `run_worker_first` in `wrangler.jsonc`). Before Step A every future over was served to anyone.
- Dormant support for practice packs version 3 (client and Worker); inert until `meta.json` has `v3`.
- Checks: see `docs/DEVICES.md` and `docs/data/prod-check.json`.
- Future daily files, the candidate schedule and spoiler reports are no longer in Git (`docs/ANSWER_PRIVACY.md`).
- Rollback target: `fcb7014d` (same data files).

**Step B: new question selector** (data; scoring code unchanged)
- Daily Overs from **2026-12-28** (#11) to 2027-12-17 come from the new selector; 2026-12-18 to 2026-12-27 (#1–#10)
  are byte-identical to before. Practice uses the new `practice3` packs (`meta.json` `v3`); the v1 and v2 practice
  packs stay on the server so old challenge links still load their pack.
- Same scoring: 55/35/10 weights, 2/3 floors, top-15% six, six balls, 36 maximum, same over shape and clocks.
- Built with a private seed and promoted with `node scripts/promote-candidate.js --from 2026-12-28 --write`. Numbers,
  cooldown and separation: `docs/CANDIDATE.md`. A private backup was taken before promotion
  (`silly-point-private-backup/2026-12-25-pre-stepB`) and after it (`2026-12-25-post-stepB`).
- **Rollback.** Before 2026-12-28 has started anywhere (10:00 UTC on 27 Dec): `npx wrangler rollback 8d8d9541-f35a-4473-b052-c677d858da10`
  (Step A, the old v2 files for those dates; nobody has played them). After that moment, do **not** roll back the
  data: overs already played on the new schedule would be rescored against different questions. Fix forward instead:
  change code or future dates only, keep `web/data/daily` for every date already started (restore it from the
  post-Step-B backup if needed) and deploy. A code-only problem can still be rolled back to `8d8d9541` with
  `web/data` kept: redeploy the Step A commit's code with today's `web/data` folder.
