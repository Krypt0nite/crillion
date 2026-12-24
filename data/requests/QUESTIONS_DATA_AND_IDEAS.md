# Silly Point: the questions, the scoring, and what to improve next

All the numbers below come from the current build (`questions/` and `web/data/`, built 18 Dec 2026).

---

## 1. Questions at a glance

| | Count |
|---|---|
| Matches in the data (men's Tests, ODIs, T20Is since 1960, plus every IPL) | 12,603 (last match 17 Dec 2026) |
| Players who can be an answer | 3,384 |
| Building blocks ("categories") | 204, in 13 kinds |
| Category pairs that were tried | 20,706 |
| Pairs kept as possible questions (3+ answers, not repeating the same thing twice) | 14,379 (in `questions/questions.csv`) |
| **Questions actually in the game** | **4,645** |
| Daily Overs | 365 (18 Dec 2026 → 17 Dec 2027), 6 balls each = 2,190 balls, 2,112 different questions |
| Practice Nets | 25 packs × 20 overs × 6 balls = 3,000 balls |

**Difficulty of the 4,645 game questions.** The level depends on how many *known* players fit the question:

| Level | Rule | Questions |
|---|---|---|
| Easy | 25+ known answers | 1,675 |
| Medium | 10–24 known answers | 1,579 |
| Hard | 5–9 known answers | 1,391 |

A question needs at least **5 known answers** to get into the game. Per question, the median is **21 correct answers, 17 of them known**. The biggest has 1,284.

**Daily Over shape:** easy, medium, medium, hard, easy, hard. The same question doesn't come back within 60 days, and one over never uses the same category twice. IPL and 2020s questions go into the pool twice, so **46% of daily balls (998 of 2,190) are about the IPL**.

### Where the data comes from
- **Cricsheet:** ball-by-ball data for Tests and ODIs from 2002, every T20I and every IPL match.
- **An open scorecard dataset** (up to 2023) fills in the older Tests and ODIs.
- **Gemini files** (in `data/requested/`): the Gen Z familiarity list (task H), nicknames (I), full names (J), IPL captains (L), ICC awards, finals, hat-tricks before 2002, and players who played for two countries.

Matches per format and decade:

| | 1960s | 1970s | 1980s | 1990s | 2000s | 2010s | 2020s |
|---|---|---|---|---|---|---|---|
| Test | 186 | 198 | 266 | 347 | 464 | 433 | 264 |
| ODI | – | 82 | 516 | 933 | 1,405 | 1,287 | 837 |
| T20I | – | – | – | – | 127 | 897 | 3,118 |
| IPL | – | – | – | – | 115 | 641 | 487 |

---

## 2. How a question is made

Every question joins **two categories**: "Name a player who is **[A]** and **[B]**." The game checks each player against both.

### The 13 kinds of category (204 in all)

| Kind | How many | What's in it |
|---|---|---|
| Country | 12 | India, Australia, England, Pakistan, South Africa, New Zealand, Sri Lanka, West Indies, Bangladesh, Zimbabwe, Afghanistan, Ireland |
| IPL team | 15 | CSK, MI, RCB, KKR, DC (Daredevils), PBKS (Kings XI), RR, SRH, Deccan Chargers, Kochi Tuskers, Pune Warriors, Gujarat Lions, Rising Pune Supergiant, GT, LSG |
| Format | 4 | Tests, ODIs, T20Is, IPL |
| Decade | 7 | 1960s to 2020s |
| Ground | 46 | Lord's, The Oval, Old Trafford, Headingley, Edgbaston, Trent Bridge, MCG, SCG, Adelaide Oval, Gabba, Perth, Eden Gardens, Wankhede, Chepauk, Kotla, Chinnaswamy, Motera, Newlands, Wanderers, Kingsmead, Centurion, Galle, SSC, Premadasa, Gaddafi, Karachi, Sharjah, Dubai, Basin Reserve, Eden Park, Hagley Oval, Kensington Oval, Sabina Park, Queen's Park Oval, Mirpur, Harare, Ekana, Uppal, Sawai Mansingh, Mohali/Mullanpur, Dharamsala, Guwahati, Visakhapatnam, Brabourne, DY Patil, Pune |
| Host country | 10 | Played in India / Australia / England / SA / NZ / WI / Pakistan / SL / UAE / Bangladesh |
| Region | 2 | Played away in SENA, played away in Asia |
| Opponent | 12 | Played against each of the 12 teams |
| Feat (in a match) | 43 | Hundred, fifty, duck, Player of the Match, debut, five-for, double hundred, hundred on debut, 4-for, 7+ sixes in an innings, hat-trick, 10 wickets in a Test, stumping, captaincy. Each one per format where it makes sense |
| Career | 34 | Run milestones (1k/5k/10k Test and ODI, 1k/2k T20I, 1k/3k/5k IPL), wicket milestones, 100+ matches, exactly 1 match, fewer than 10 matches, played all three formats, played for two countries |
| Trophy | 9 | Won the ODI WC / T20 WC / Champions Trophy / Asia Cup / IPL, played a WC final or WTC final, Orange Cap, Purple Cap |
| Award | 4 | Player of the Tournament at an ICC event, IPL MVP, an ICC individual award, Sobers Trophy |
| Playing style | 6 | Left-handed batter, left-arm pace, right-arm fast, off-spin, leg-spin, left-arm spin |

### Most common pairings in the game

| Pairing | Questions | Example |
|---|---|---|
| Feat × Career | 385 | "...scored a Test double hundred and has played fewer than 10 IPL matches" |
| Feat × Ground | 373 | "...scored an IPL fifty at Chinnaswamy" |
| Career × Ground | 343 | "...played fewer than 10 Test matches and has played at SSC Colombo" |
| Feat × IPL team | 221 | "...a CSK player who has taken an IPL hat-trick" |
| Feat × Feat | 218 | "...been Player of the Match in an ODI and has been IPL MVP" |
| Ground × Ground | 191 | "...played at Lord's and at Eden Gardens" |
| Career × IPL team | 188 | |
| Career × Career | 143 | |
| Opponent × Ground | 141 | "...played at Mirpur against West Indies" |
| IPL team × Ground | 138 | |
| Country × Ground | 136 | "...a West Indies player who has played at Wankhede" |
| Feat × Country | 126 | "...a Pakistan player who has scored a Test hundred" |

There are 80 pairing types in total. Most questions start with "Name a player who...". About 400 start with a country ("Name an India player...") and about 320 with a playing style ("Name a leg-spinner who...").

### Example questions

**Easy**
- Name a player who has scored an IPL fifty at Chinnaswamy. *(93 answers. 1 run: Kohli, ABD, Gayle. 6 runs: Nitin Saini, Unmukt Chand)*
- Name a Pakistan player who has scored a Test hundred. *(74 answers. 1 run: Miandad, Inzamam, Younis. 6 runs: Billy Ibadulla)*
- Name a West Indies player who has played at Wankhede. *(104 answers. 1 run: Pollard, Bravo, Narine)*

**Medium**
- Name a player who has played all three formats and has won the IPL Purple Cap. *(11 answers)*
- Name a player who has been out for a duck in an IPL at Visakhapatnam. *(19 answers)*
- Name a player who has scored a Test double hundred and has played fewer than 10 IPL matches. *(14 answers)*

**Hard**
- Name a player who has scored a Test hundred and has 100+ career T20I wickets. *(5: Shakib, Santner, Holder, Hardik...)*
- Name a player who has 1,000+ career T20I runs and has been IPL MVP. *(7 answers)*
- Name a left-arm spinner who has 5,000+ career Test runs. *(6 answers)*

---

## 3. The scoring

**In short: the fewer matches your player played in that question's context, the more runs you get. Popularity only decides which players are in the ranking.**

1. **Count the matches.** For each correct player, count the matches that fit *both* parts of the question. For "IPL fifty at Chinnaswamy", that's that player's IPL matches at Chinnaswamy. When the two parts aren't about the same match (for example "has 5,000+ Test runs and has played at Lord's"), the two counts are added.
2. **Fame score: how well a young Indian fan knows the player.**
   - Weighted matches: Test × 1.3, ODI × 1, T20I × 0.8, IPL × 1.1.
   - Older careers count less: played until 2012 or later = 100%, 2005–11 = 75%, 1990–2004 = 50%, before that 35%. Legends with 200+ weighted matches keep at least 80%.
   - Players on Gemini's Gen Z list get a minimum score of 50 / 120 / 400 for tier 1 / 2 / 3. Everyone **not** on the list drops to 35%.
   - A fame score of **40 or more = a "known" player.**
3. **Rank the known players**, fewest matches first, and give runs by position:

   | Position in the ranking | Runs |
   |---|---|
   | first 8% | 6 |
   | 8–18% | 5 |
   | 18–32% | 4 |
   | 32–50% | 3 |
   | 50–75% | 2 |
   | last 25% (the most matches) | 1 |

   Players with the same match count get the same runs.
4. **An obscure player** (fame under 40) who fits the question = **always 6**.
5. Wrong answer, Leave it, or time up = 0. The server works out the score again, so nobody can post 36 by hand.

**Name matching:** exact name, then 1–2 typos, sound-alike surnames (Muralidaran / Muralitharan), one-word names for clear stars (Sachin, Dhoni), and nicknames from task I (Mahi, Hitman, ABD).

### How runs are spread across all correct answers (331,564)

| Runs | 6 | 5 | 4 | 3 | 2 | 1 |
|---|---|---|---|---|---|---|
| Answers | 143,003 (43%) | 19,648 | 27,615 | 37,302 | 52,437 | 51,559 |

Most of the 6s are obscure players nobody will type. Among the known players, the spread runs from 6 down to 1 as planned.

---

## 4. Problems found in the current data

1. **155 questions give a six for every answer.** All known players have the same match count, so they all rank first. Examples: "played for GT at Uppal", "played exactly 1 T20I and won the Champions Trophy", "played fewer than 10 Test matches and played at Trent Bridge". "Exactly 1 match" questions do this a lot.
2. **Obscure = always 6 can be gamed.** One forgotten name that fits a lot of questions (an old Pakistan or Zimbabwe player) is an easy six.
3. **Some questions sound robotic:** "has been out for a duck in an IPL at Visakhapatnam", "has played for Kochi Tuskers at Wankhede". ("Player of the Match in an IPL" is already fixed to "...in an IPL match".)
4. **78 questions come back** within the year of Daily Overs (60 days or more apart). That's fine, but it can be wider.
5. **Gaps that still need data:**
   - Afghanistan has no matches from 2024 onward.
   - International captaincy only goes to 2023.
   - There's no wicketkeeper flag, so the game uses "made a stumping" instead.
   - About 47 recent players still have short names.
   - A few T20Is are missing (Kohli shows 122 of his 125).
6. The README still says IPL captains aren't used, but the IPL captains question ("Captained in the IPL") now uses task L.

---

## 5. Scoring ideas (most useful first)

1. **Break ties by fame.** When match counts are equal, the less famous player should get more runs. This fixes the 155 all-six questions with a few lines in `scripts/build-daily.js`.
2. **Rank by what real players answer** (the main game idea from shows like *Pointless*). Save every daily answer on the server (the Worker already gets `picks`), and from the next day score by **how few people gave that answer**. Match counts can stay as the score until a question has about 50 plays. This makes "rare" mean *rare among real fans*, not *few matches*.
3. **Make obscure answers less easy to farm.** Options: a full name is required for an obscure player, or an obscure answer gives 5 instead of 6, or the same obscure player gives a six only once per over.
4. **Use fame and match count together** (for example rarity = matches × fame). Then a famous player with few matches somewhere (Kohli at Dharamsala) doesn't count as rare.
5. **A difficulty bonus:** a six on a hard ball shows a different animation or a "+1 bonus" badge, so hard balls feel worth trying.
6. **Remove weak questions:** drop questions where 70%+ of known answers get the same runs, and questions with fewer than 8 known answers. Raise the repeat gap from 60 days to 120.
7. **A question template per pairing**, so the wording is natural ("...has made a duck in an IPL match in Visakhapatnam", "...has played for Kochi Tuskers in a match at Wankhede").

---

## 6. UI ideas

**Already done (Dec 2026):** the page is exactly one screen tall, the answer box sits right under the question, the layout gets compact when the keyboard opens, and the clock waits while a popup is open.

1. **Show why a player is known on the result screen.** Task H already has `why_known` ("2011 WC hero", "fastest IPL 50"). Show it under the name. It costs nothing and is fun.
2. **Show the rarest answer** that real players gave (needs idea 2 in section 5), e.g. "Only 3% said Paul Valthaty".
3. **"Did you mean...?"** when a name is read with a typo, before scoring it. Today the game only says "we read X as Y" afterwards.
4. **A share image**, not just emoji squares: a scorecard picture with the 6 balls and the total, for WhatsApp/Instagram stories.
5. **Haptics:** a short vibration on a six or four (`navigator.vibrate`), on Android only.
6. **A one-ball tutorial** instead of the "How to play" text box for first-time players.
7. **A streak and a calendar** on the home screen (the stats already track streaks but hide them in a dialog).
8. **Hindi/Hinglish commentary** as an option ("Kya shot hai!", "Chakka!").
9. **Make it an installable app (PWA):** an icon on the home screen and a daily reminder.
10. **A custom domain** (e.g. sillypoint.in, about ₹500–800 a year) instead of `*.workers.dev`. It looks more trustworthy when shared, and it helps if a network ever has trouble with workers.dev.
11. **Practice by theme:** "only IPL", "only the 90s", "only India", so people can practise what they like.

---

## 7. What to ask Gemini next (round 5)

Copy the block below into Gemini. It uses the same rules as round 4.

---

I'm building **Silly Point**, a free daily cricket quiz for young Indian fans. Each question is like "Name a CSK player who has taken an IPL hat-trick". The fewer matches the named player played in that context, the more runs they score. The data covers men's Tests, ODIs and T20Is since 1960, plus the IPL.

Rules for every task:
- Give each task as a **separate CSV file** with exactly the columns shown. The first row must be the header.
- `espncricinfo_id` = the number from the player's ESPNcricinfo profile URL (e.g. virat-kohli-253802 → 253802). Leave it empty if you're not sure. Never guess.
- `source_url` must be a real page you used.
- Leave unknown values empty. Never invent players, matches or numbers. A shorter, correct file is better than a long, wrong one.
- If a task is too long for one reply, stop and say "Continue for task N".

### Task M: Wicketkeepers
File: `task_M_wicketkeepers.csv`
Every men's player who kept wicket in at least one Test, ODI, T20I or IPL match since 1960 for the 12 Test nations or in the IPL.
Columns: `name,espncricinfo_id,country,formats_kept (Test|ODI|T20I|IPL),main_keeper (yes/no),source_url`

### Task N: International captains, 2024 to today
File: `task_N_intl_captains_2024_2026.csv`
Every player who captained a men's Test, ODI or T20I for the 12 Test nations from 1 Jan 2024 to today, including stand-in captains.
Columns: `name,espncricinfo_id,country,format,matches_as_captain,first_match_date,last_match_date,source_url`

### Task O: Indian domestic teams
File: `task_O_india_domestic_teams.csv`
For every India player and every Indian IPL player since 2008: the Ranji Trophy team (or teams) they have played for.
Columns: `name,espncricinfo_id,domestic_teams (separated by |),source_url`

### Task P: U19 World Cup players
File: `task_P_u19_world_cup.csv`
Players from the 12 Test nations who played in a men's U19 World Cup and later played international cricket or the IPL.
Columns: `name,espncricinfo_id,country,u19_wc_years (separated by |),u19_captain (yes/no),source_url`

### Task Q: Gen Z familiarity, new names
File: `task_Q_genz_new_names.csv`
The same idea as task H (tiers 3 / 2 / 1), but only for players who **debuted in internationals or the IPL in 2025 or 2026** and are not well known yet, plus any big name you think is missing from a list of ~800 known players.
Columns: `name,espncricinfo_id,country,tier,why_known`

### Task K (still pending): Afghanistan men's internationals, 2024 to today
File: `task_K_afghanistan_2024_2026.csv`
Every men's Test, ODI and T20I Afghanistan played from 1 Jan 2024 to today, with **both playing XIs**.
Columns: `espncricinfo_match_id,date,format,venue,city,host_country,team1,team2,winner,team1_xi,team2_xi,player_of_match,source_url`
(`team1_xi` / `team2_xi` = 11 full names separated by `|`. If an XI isn't available, still list the match and leave that column empty.)

Please start with **M**, then N, Q, O, P and K. Check each file's columns before sending.

---

**What each task adds to the game:**
- **M:** a real "wicketkeeper" style category instead of "made a stumping".
- **N:** captaincy questions up to today.
- **O:** new "Ranji team" questions ("a Mumbai player who has played for KKR"). These are very Indian and very Gen Z.
- **P:** "U19 World Cup" questions.
- **Q:** fixes fame scores for new players.
- **K:** fills the Afghanistan gap.
