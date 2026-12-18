Thanks for the first batch. It was very useful, and your IPL hat-trick list matched my own ball-by-ball calculation exactly. I still need the data below.

**Reminder of the project:** this is a free daily cricket trivia grid game covering men's cricket from 1960 to today: the 12 full-member nations and the IPL. Each cell joins two categories (e.g. "Afghanistan × Took a T20I hat-trick"). Any correct player is accepted, and players with **fewer matches** in that context score more runs. So I need complete and accurate **playing XIs and per-player match data**. Player IDs are **ESPNcricinfo player IDs** (the number at the end of the profile URL, e.g. `.../rashid-khan-793463` → `793463`). If you are not sure of an ID, leave it blank, and **never guess a value**.

---

## A. Afghanistan men's international matches, 1 Jan 2024 to today (MOST IMPORTANT)
My sources have **no Afghanistan matches after 2023** in any format (Tests, ODIs, T20Is). Please list every one.

**A1. Matches:**
`format, match_id, date, team1, team2, venue, city, country, winner, player_of_match_name, afghanistan_captain_name, tournament_or_series, stage (e.g. Final / Semi-final / blank)`

**A2. Per-player scorecard for each of those matches, both teams:**
`match_id, team, player_id, player_name, runs, balls, sixes, out (yes/no), wickets, runs_conceded, stumpings, catches`

If this is too long, send it in parts: Part 1 = T20Is 2024, Part 2 = T20Is 2025–26, Part 3 = ODIs, Part 4 = Tests.

## B. Captains
- **IPL captains** by season and team (2008 to today): `season, team, captain_name, captain_id, matches_as_captain`
- **International captains from 1 Jan 2024 to today** (all 12 teams, Test/ODI/T20I): `format, team, captain_name, captain_id, first_match_date, last_match_date, matches_as_captain`

## C. Full names for 47 players (attached `short_names.csv`)
`cricinfo_id, full_name (as on ESPNcricinfo), country`

## D. Nationality of 29 IPL players who never played internationally (attached `uncapped_ipl_unknown.csv`)
`cricinfo_id, name, country`

## E. Hat-tricks in Tests and ODIs, 1960 to 2001
(I already have every hat-trick from 2002 on.)
`format, date, bowler_name, bowler_id, team, opponent, venue`

## F. Wicketkeepers
Every player who kept wicket in at least one men's Test, ODI, T20I or IPL match since 1960, for the 12 full members and the IPL:
`player_id, name, country, kept_in_test (yes/no), kept_in_odi (yes/no), kept_in_t20i (yes/no), kept_in_ipl (yes/no)`
Split it by country if it is long (start with India, Australia, England, Pakistan).

## G. ICC awards announced in 2025 and 2026
Your earlier list stops at the awards for 2024. Please add the awards for 2025 (announced in early 2026), plus any ICC "Cricketer of the Decade" awards:
`award, year, player_name, player_id`

## H. India T20Is, quick check
I have 122 T20Is for Virat Kohli, but ESPNcricinfo says 125. Please list **all of Kohli's T20I matches** (`date, opponent, venue, match_id`) so I can find the 3 I am missing.

---

### Output rules (same as before)
- One CSV block per task, with exactly these headers.
- Dates as `YYYY-MM-DD`. Team names in full; IPL teams under their current names.
- Leave unknown cells blank and add a `note` column. Do not invent IDs or numbers.
- For long lists, say clearly "Part X of Y" and I will ask for the next part.
- List your source URLs at the end.

Priority order: **A → C → D → B → E → F → G → H**.
