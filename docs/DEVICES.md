# Browser and device matrix

**Everything marked TESTED is browser automation with emulated viewports (Playwright 1.57 on Windows). It is not a real
phone.** Chromium, Firefox and WebKit are the real engines. WebKit on Windows is Safari's engine, not iOS Safari: no
iOS keyboard, no iOS audio session, no Web Audio in this build. Nothing here claims Safari or iPhone hardware verification.
Rows that need a real device are **BLOCKED** (no hardware was available). Send friends [IPHONE_CHECKLIST.md](IPHONE_CHECKLIST.md) (8 steps, iPhone or Android).

Run it yourself (each starts `wrangler dev` with a throwaway local store; the only POSTs go to that local server):

| Suite | Command | Output |
|---|---|---|
| Full overs, edge cases, layout | `node tests/e2e/run.mjs <label>` | `docs/data/e2e-<label>.json` |
| Rules by version, failures, zoom, phone flow, sizes | `node tests/e2e/robust.mjs <label>` | `docs/data/robust-<label>.json` |
| Sound output and lifecycle | `node tests/e2e/sound.mjs <label>` | `docs/data/sound-<label>.json` |
| Before/after pictures (live read-only vs local) | `node tests/e2e/before-after.mjs` | `docs/screenshots/before-after/` |
| Production check after a deploy (read-only) | `node tests/e2e/prod.mjs https://silly-point.nocosal.workers.dev` | `docs/data/prod-check.json` |

Screenshots of the big runs go to `docs/screenshots/local/<label>/` (gitignored). Only the compact before/after set
is kept in the repo.

## Results (final runs, after Step B promotion; practice plays the v3 packs)

| Suite (label `final`) | Chromium | Firefox | WebKit | Total |
|---|---|---|---|---|
| `run.mjs`: full practice + Daily #9 overs, edge cases, 13 sizes on Chromium / 7 on the others | 325/325 | 221/221 | 221/221 | **767/767** |
| `robust.mjs`: rules by version, chips, failures, phone flow, 4 desktop sizes, 200% zoom, 9 sizes | 177/177 | 167/167 | 177/177 | **521/521** |
| `sound.mjs`: speaker hidden with no recordings, no audio context; with test cues: real output via an analyser, source lifecycle, 60 s idle (Chromium) | 30/30 | 28/28 | 12/12 (no Web Audio: falls back to muted; output checks SKIPPED) | **70/70** |
| `npm test` (data, rules v2, daily guard, selector: separation, cooldown, wording, promotion refusals) | | | | **39/39** |
| `prod.mjs` against https://silly-point.nocosal.workers.dev after deploying Step B `cc70ca15` (read-only: HTTP probes incl. practice3 and the date guard, then Chromium 390 and 1366, WebKit 390, Firefox 1366; Daily opened to ball 1 only, nothing posted) | | | | **66/66** |

## Device rows

| Device / browser | Status | What covers it |
|---|---|---|
| iPhone, iOS Safari (cold load, private mode, keyboard, rotation, sound) | **BLOCKED**: no hardware | WebKit emulation at 320–430 px, 844×390 and 740×360, keyboard as a shrinking viewport |
| iPhone, Chrome for iOS (same WebKit) | **BLOCKED** | as above |
| Android phone, Chrome / Samsung Internet | **BLOCKED** | Chromium emulation with touch at 320–430 px |
| iPad / Android tablet | **BLOCKED** | 768×1024 and 1024×768 on all three engines |
| Desktop Chrome / Edge (Chromium) | TESTED (emulated window sizes) | 1366×768, 1280×720, 1440×700, 1280×600, 1920×1080, 200% zoom |
| Desktop Firefox | TESTED | same sizes, 1366×768 at 200% zoom |
| Desktop Safari (macOS) | **BLOCKED** | WebKit on Windows covers the engine, not the browser |

## What the robustness suite checks (every engine)

- **Rules by version:** home on 25 Dec shows Daily #8 (classic) and Practice (current) separately; home on 26 Dec shows
  one set; Daily #8 in play says classic rules and a single is possible; Daily #9 says current rules with the 2/3
  floors; practice says current rules; a legacy v1 challenge link on a first visit shows classic rules. The default
  text is 4 points with the CSK example and collapsed details.
- **Chips:** on the score screen only the just-played chip is highlighted; on the next ball only the current one.
- **Short desktop:** bowler and umpire not clipped at 1366×768, 1280×720, 1440×700 and 1280×600; the result slip and
  NEXT BALL share one centre line and width; the slip is at most 150 px tall.
- **200% zoom:** 1366×768 at 200% (683×384 CSS px, DPR 2) and 1280×720 at 200% (640×360): no horizontal overflow, PLAY
  buttons, question, answer, PLAY SHOT, Leave it and NEXT BALL reachable.
- **Failures:** `players.json` failing shows a visible "try again" box and the retry works; a practice pack failing
  shows "tap again" and the second tap plays; storage that throws on write, storage that is blocked entirely, no canvas,
  no fonts and no nicknames still score a ball with no page errors; a browser without `<dialog>` still opens and closes
  How to Play; cold load and cached reload both reach home.
- **Phone flow:** keyboard open at 320 px (300 px visible): the sound toggle (44×44) and the answer controls stay
  reachable; nickname ABD resolves; Go/Enter pressed twice gives one pick; a tab switch mid-ball keeps the ball open;
  rotating to landscape mid-ball keeps every control in view; search in *View all answers* finds a player.
- **Sizes** 320×568, 360×640, 375×667, 390×844, 430×932, 844×390, 740×360, 768×1024, 1024×768: home buttons, sound
  toggle (with recordings configured: visible, at least 44×44 px; production hides it until then), question controls and the score screen in view, no overflow, no console errors.

## One-minute physical-device checklist (iPhone first, then Android)

Use a phone that has never opened the site, on mobile data. Tick each line; any "no" is a release blocker.

1. Open the link (cold load). The home screen appears within about 3 s. No sound.
2. Close the tab and open the link again (cached reload). Still silent; the speaker shows muted.
3. Tap **?**: the rules are short; today's Daily and Practice rules show separately only if they differ. Close it.
4. Tap **Practice Nets**. The keyboard opens on the answer box; question, clock, PLAY SHOT and Leave it stay visible.
5. Type a nickname (SKY) and press the keyboard's **Go**. One result only, never two.
6. Next ball: tap **Leave it**. Next ball: let the clock run out. Both are dots, silent.
7. Rotate to landscape mid-ball, then back. Nothing is cut off.
8. Switch to another app for 10 s and come back. The same ball is still open.
9. There is no speaker button and the game never makes a sound (no recordings are bundled yet). When recordings
   are added: tap the speaker on, score a correct answer, hear one short bat sound and nothing after; tap it off.
10. Finish the over; on the scorecard open *View all answers* and search a name.
11. Private tab: repeat steps 1 and 4. It plays (scores are not saved, which is expected).
12. Play today's **Daily Over**, type a nickname in the name box, press Go. The board appears.

## Not covered (known gaps)

- Everything in the BLOCKED rows above, including a real software keyboard, iOS audio unlock rules, split screen and
  low-power mode.
- Web Audio on WebKit (not available in Playwright's Windows WebKit): the sound toggle falls back to muted there; the
  real output checks run on Chromium and Firefox.
- High-contrast mode has a `forced-colors` rule for frames, but it was not checked in a real high-contrast theme.
- Performance numbers are throttled emulation (`node tests/e2e/perf.mjs <url> <cpuRate>`), not a real device.
