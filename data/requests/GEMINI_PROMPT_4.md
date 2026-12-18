# Prompt for Google Gemini (round 4): copy everything below the line

---

I'm building **Silly Point**, a free daily cricket quiz web game for young Indian fans (mostly aged 15–28, "Gen Z").
Each day there are 6 questions, such as "Name a CSK player who has taken an IPL hat-trick". The player types one cricketer's
name. The fewer matches that cricketer played in that context, the more runs they score (6, 5, 4, 3, 2, 1).
The data covers men's Tests, ODIs and T20Is since 1960, plus the IPL. It comes from Cricsheet and ESPNcricinfo scorecards.

I need help with **five data gaps**. Rules for every task:

- Give each task as a **separate CSV file** with exactly the columns shown. The first row must be the header.
- Fill `espncricinfo_id` with the number from the player's ESPNcricinfo profile URL
  (e.g. espncricinfo.com/cricketers/virat-kohli-253802 → 253802). If you are not sure, leave it empty. Never guess.
- Add a `source_url` column where asked. It must be a real page you used.
- If you don't know a value, leave it empty. Don't invent matches, scores or players. A shorter, correct file is better than a long, wrong one.
- Use the player's full name as ESPNcricinfo shows it (e.g. "Ravindra Jadeja", not "RA Jadeja").
- If a task is too long for one reply, stop and say "Continue for task N" and I'll ask for the rest.

---

## Task H: How famous is each cricketer to young Indian fans?
File: `task_H_genz_familiarity.csv`

List about **800 men's cricketers** that an Indian fan born 2000–2010 has heard of, from any country and any era.
Give each one a familiarity tier:

- **3**: household name (Kohli, Dhoni, Rohit, Bumrah, AB de Villiers, Chris Gayle, Shane Warne, Sachin, Kapil Dev).
- **2**: a regular fan knows them (Axar Patel, Mitchell Santner, Jesse Ryder, Steven Finn, Ashish Nehra, Rishi Dhawan).
- **1**: a keen fan knows them (Paul Valthaty, Kamran Khan, Dinesh Mongia, Ajay Ratra).
- Leave out names almost nobody remembers (e.g. Yajurvindra Singh, Surinder Amarnath).

Include every IPL regular since 2008, every current international from the top 12 teams, and famous legends from the 1970s onward.

Columns: `name,espncricinfo_id,country,tier,why_known`
(`why_known` is a few words, e.g. "MI captain, 5 IPL titles", "2011 WC hero", "fastest IPL 50".)

## Task I: Nicknames fans actually type
File: `task_I_nicknames.csv`

List up to **250 nicknames or short names** that fans use for one specific player. Examples: Mahi → MS Dhoni,
Hitman → Rohit Sharma, ABD → AB de Villiers, Bhajji → Harbhajan Singh, Jaddu → Ravindra Jadeja, SKY → Suryakumar Yadav,
KP → Kevin Pietersen, Punter → Ricky Ponting, Universe Boss → Chris Gayle, Gabbar → Shikhar Dhawan.
Leave out any nickname that is shared by two well-known players.

Columns: `nickname,player_name,espncricinfo_id`

## Task J: Full names for 47 players
File: `task_J_full_names.csv`

The attached `short_names.csv` (columns `cricinfo_id,current_name,nation`) has players whose names I only have as initials,
e.g. "LG Pretorius". For each row, give the full name as ESPNcricinfo shows it.

Columns: `cricinfo_id,full_name,source_url`

## Task K: Afghanistan men's internationals, January 2024 – December 2026
File: `task_K_afghanistan_2024_2026.csv`

My data source is missing most Afghanistan matches since 2024. List **every** men's Test, ODI and T20I
Afghanistan played between 2024-01-01 and 2026-12-31, with **both playing XIs**.

Columns: `espncricinfo_match_id,date,format,venue,city,host_country,team1,team2,winner,team1_xi,team2_xi,player_of_match,source_url`
(`team1_xi`/`team2_xi` = 11 full names separated by `|`, in batting order.)

If some XIs aren't available to you, still list the match and leave those XI columns empty.

## Task L: IPL captains, every season 2008–2026
File: `task_L_ipl_captains.csv`

For every IPL season and every team, list **every player who captained at least one match** that season, with the
number of matches they captained. Use today's team names (Delhi Daredevils → Delhi Capitals, Kings XI Punjab →
Punjab Kings, Royal Challengers Bangalore → Royal Challengers Bengaluru). Include the stand-in captains too
(e.g. Kevin Pietersen for Delhi in 2014, Suresh Raina for CSK when Dhoni was out).

Columns: `season,team,captain,espncricinfo_id,matches_as_captain,source_url`

---

Please start with **Task H**, then I, J, L and K. Check each file's columns before sending.
