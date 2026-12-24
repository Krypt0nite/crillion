# Answer privacy: audit and recommendation

## Audit (25 Dec 2026)

| Where | What was exposed | Status |
|---|---|---|
| Live site (before Step A) | Every Daily Over file for the whole year at `/data/daily/<date>.json`, including the rules-v2 overs from 26 Dec. | **Compromised.** Closed by Step A: the Worker now serves a date only once it has started in UTC+14. |
| Public GitHub repo (commit `a7d7be5` and earlier) | `web/data/daily/` for all 365 dates, as the **rules-v1** schedule. From 26 Dec those dates use different (v2) overs, so these v1 answers are no longer the live answers. Dates up to 25 Dec are already played. | Compromised but stale. History is not rewritten (needs your decision). |
| Public GitHub repo, generator code | The question bank, builder scripts and seeds are deterministic: whoever has the repo can regenerate the live v2 schedule. | **Treat the v2 schedule as compromised.** Making the repo private stops new exposure; the candidate schedule (Step B) replaces those dates. |
| From this commit on | `web/data/daily/`, `candidate/`, `preview/` and the spoiler reports (`docs/BALANCE.md`, `docs/data/balance.json`, `docs/data/v2-build-report.json`) are gitignored. Deploys upload from the local disk, so nothing is lost. A copy of the daily files is kept in a private backup outside the repo. | Kept private. |
| Step B | Build with a private seed (`SP_SEED=<private value> node scripts/build-candidate.js ...`), so the public code alone cannot regenerate it. | Ready |

Practice Nets packs (`practice/`, `practice2/`) are not ranked and stay public and offline by design.

## Recommendation: server-side validation for ranked play

The Daily Over is the only ranked mode, so it is the only one that needs secret answers. Today the browser downloads the
whole over with every valid answer and its runs, then the server re-scores the picks. The future-date guard hides
tomorrow's over, but **today's** over still reaches the browser with all its answers. A determined player can read them.

Proposed design (Step C, after Step B):

1. **The Daily file loses its answers.** The browser gets only `{ no, date, v, balls: [{ q, n, level, t }] }`.
2. **Name matching stays on the device.** Players type and pick a player id from `players.json` exactly as now
   (nicknames, typos, ambiguity). So no answer list is needed for that.
3. **One call per ball:** `POST /api/ball { date, uid, ball, pick }` returns `{ runs }`, which the server looks up in the
   private over. The Durable Object stores the first pick per uid, date and ball and ignores later ones, so a refresh or
   double tap cannot change the score. The timer stays on the client; the server rejects picks older than the over
   deadline + slack.
4. **The scorecard after ball 6:** `GET /api/reveal?date=&uid=` returns the full answer lists only for a uid that has
   locked all six balls, or for anyone once the date is over everywhere. `POST /api/score` becomes a sum of the stored
   per-ball runs, so the client never sends a total.
5. **Offline:** the Daily Over needs a connection for each ball. A failed call keeps the typed pick and offers retry, and
   the clock pauses while waiting. Practice Nets keep full static packs and work fully offline, as now.
6. **Where the answers live:** in a private Worker asset folder that is not served directly (for example `/private/daily/`
   blocked by the same `run_worker_first` check), or in Workers KV. Both are on the free plan.
7. **Cost:** six extra requests per daily player. That is far inside the free plan's 100,000 requests a day.

What this does not solve: a player can still look answers up elsewhere. It only stops the answers being shipped to the browser.
