You are helping me fill data gaps for a cricket trivia game. Please use web search (ESPNcricinfo, Cricbuzz, IPLT20.com, ICC, Wikipedia) and give me **clean CSV files** as described below.

## About the project
I am building a free, browser-based daily cricket trivia game, working name "Silly Point". It is a grid puzzle: each cell joins two categories, such as "India × Scored an IPL hundred" or "Played at Lord's × Won the T20 World Cup". The player names any cricketer who fits both. Every correct answer is accepted, and rarer answers score more. A cricketer who played fewer matches in that context earns more runs (6/4/3/2/1). For example, Dinesh Mongia (1 T20I for India) earns 6 runs and Rohit Sharma (150+ T20Is) earns 1.

Scope: **men's cricket, 1 Jan 1960 to today**, covering the 12 full-member nations (India, Australia, England, Pakistan, South Africa, New Zealand, Sri Lanka, West Indies, Bangladesh, Zimbabwe, Afghanistan, Ireland) and the **IPL (2008 to the latest season)**.

### What I already have
- Ball-by-ball and scorecard data: Tests 1960–2026, ODIs 1971–2026, T20Is 2005–2026, IPL 2008–2026 (sources: Cricsheet and an ESPNcricinfo-derived scorecard dataset).
- Player IDs are **ESPNcricinfo player IDs**, the number at the end of the profile URL, e.g. `espncricinfo.com/cricketers/sachin-tendulkar-35320` → `35320`.
- Match IDs are **ESPNcricinfo match IDs**.
- Batting and bowling style, MoM, venue, result and Test/ODI captains are known up to 2023.

**Please always include the ESPNcricinfo player ID (and the match ID where one is asked for).** That is how I join your data to mine. If you cannot find an ID, leave it blank. Do not guess.

## Data I need (one CSV per task)

### 1. Missing men's T20I matches (full members only)
My T20I data is missing some matches, e.g. parts of the 2022 Asia Cup (India v Pakistan 28 Aug 2022, India v Hong Kong 31 Aug 2022, India v Afghanistan 8 Sep 2022, where Kohli scored 122*).
For **each full-member team**, list every men's T20I from 2005 to today:
`match_id, date, team1, team2, venue, city, country, winner, player_of_match_id`
If that is too large, start with India, Pakistan, Sri Lanka, Afghanistan and Bangladesh, and the Asia Cup 2016 and 2022 T20I editions.
For any match in that list, also give a playing-XI file:
`match_id, team, player_id, player_name, runs, balls, sixes, out(yes/no), overs_bowled, wickets, runs_conceded`

### 2. Captains
- **T20I captains**, every men's T20I of the 12 teams, 2005–today: `match_id, date, team, captain_id, captain_name`
- **Test and ODI captains for 2024 to today**: same columns plus `format`
- **IPL captains** per match (or per season per team if per-match is not available): `season, team, captain_id, captain_name, matches_as_captain`

### 3. Nationality of IPL players who never played international cricket
I have 291 such players, listed in the attached file `uncapped_ipl.csv` (cricinfo_id, name). For each one, give:
`cricinfo_id, name, country, domestic_team`
(Most are Indian, but some are overseas, e.g. Graham Napier is English.)

### 4. Full names for 47 players
The attached file `short_names.csv` holds names like "LG Pretorius" or "S Joseph". For each one, give:
`cricinfo_id, full_name (as on ESPNcricinfo), country`

### 5. Hat-tricks (1960 to today)
Tests, ODIs, T20Is and IPL:
`format, date, match_id, bowler_id, bowler_name, team, opponent, venue`

### 6. Wicketkeepers
Every player who kept wicket in at least one Test, ODI, T20I or IPL match since 1960:
`player_id, name, country, formats_kept_in, matches_as_keeper (per format if available)`

### 7. Tournament winners and finals (to verify my data)
For each edition, give the winner, runner-up, final venue and the **winning team's playing XI in the final** (player IDs):
- ODI World Cup (1975–2023)
- T20 World Cup (2007–2026)
- Champions Trophy (1998–2025)
- Asia Cup (1984–today, ODI and T20 editions)
- World Test Championship finals (2021, 2023, 2025)
- IPL (2008–today)

Columns: `tournament, year, winner, runner_up, final_date, final_venue, final_match_id, player_id, player_name, team`

### 8. Awards (for new question categories)
- Player of the Tournament: ODI World Cup, T20 World Cup, Champions Trophy and IPL (MVP), all years. Columns: `tournament, year, player_id, player_name`
- IPL Orange Cap and Purple Cap winners by season, to verify mine: `season, cap, player_id, player_name, team, runs_or_wickets`
- ICC Cricketer of the Year (Sir Garfield Sobers Trophy), ICC Test, ODI and T20I Player of the Year, and Emerging Player: `award, year, player_id, player_name`
- Wisden Cricketers of the Year (1960 to today): `year, player_id, player_name`

### 9. Optional extras (nice to have, for more question types)
- Players who played international cricket for **two different countries** (e.g. Eoin Morgan, Ireland and England): `player_id, name, country1, country2`
- Players born outside the country they played for: `player_id, name, birth_country, played_for`
- IPL auction: the highest-paid player each season and every player sold for ₹10 crore or more: `season, player_id, name, team, price_inr_crore`

## Output rules
1. Give each task as a **separate CSV block** with exactly the column headers shown above.
2. Use **ESPNcricinfo IDs**. Do not invent rows or IDs: if you are unsure, leave the cell blank and add a short note column.
3. Use dates in `YYYY-MM-DD` format. Use team names in full ("United Arab Emirates", not "UAE"), and IPL teams under their current names (Delhi Capitals, Punjab Kings, Royal Challengers Bengaluru).
4. If a list is too long for one reply, say **"continue"** points clearly (e.g. "Part 1 of 4: India T20Is 2005–2015"), and I will ask for the next part.
5. At the end, list the sources you used, as URLs.

Start with tasks 3, 4 and 7, which are the most important, then the rest.
