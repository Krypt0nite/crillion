// Production check after a deploy. Read-only: fresh browser profiles, no score POST, no challenge or league created,
// the Daily Over is only opened (ball 1 shown) and never answered, so nobody's daily attempt is used.
//   node tests/e2e/prod.mjs [https://silly-point.nocosal.workers.dev]   -> docs/data/prod-check.json
import { chromium, webkit, firefox } from 'playwright';
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = (process.argv[2] || 'https://silly-point.nocosal.workers.dev').replace(/\/$/, '');
const OLD = /kaushlendra8191/;
const results = [];
const check = (where, name, ok, detail = '') => { results.push({ where, name, ok: !!ok, detail: String(detail).slice(0, 300) }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${name} ${ok ? '' : detail}`); };
const utc = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

// ---- HTTP: hostname, guard, API reads ----
{
  const r = await fetch(BASE + '/'); check('http', 'homepage 200', r.ok, r.status);
  const html = await r.text(); check('http', 'page has no old hostname', !OLD.test(html));
  const meta = await (await fetch(BASE + '/data/meta.json')).json();
  check('http', 'meta.json loads, no sound recordings configured (speaker hidden)', meta && meta.v2 && !(meta.sfx && meta.sfx.length), JSON.stringify({ v2: meta.v2, sfx: meta.sfx }));
  const yday = await fetch(`${BASE}/data/daily/${utc(-1)}.json`); check('http', 'yesterday\'s daily file served', yday.ok, yday.status);
  const fut = await fetch(`${BASE}/data/daily/${utc(3)}.json`); check('http', 'a daily file 3 days ahead is NOT served (future guard)', fut.status === 404, fut.status);
  const far = await fetch(`${BASE}/data/daily/2027-12-17.json`); check('http', 'the last daily file of the year is NOT served', far.status === 404, far.status);
  const enc = await fetch(`${BASE}/data/daily/2027%2D12%2D17.json`); check('http', 'encoded future path is NOT served', enc.status === 404, enc.status);
  const pr = await fetch(`${BASE}/data/practice2/0.json`); check('http', 'practice pack served', pr.ok, pr.status);
  const pr3 = await fetch(`${BASE}/data/practice3/0.json`); check('http', 'practice3 pack served (new selector)', pr3.ok, pr3.status);
  const tom = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); const fut = await fetch(`${BASE}/data/daily/${tom}.json`); check('http', 'a date two days ahead (UTC) is refused', fut.status === 404, fut.status);
  const uid = 'prodcheck' + Math.random().toString(36).slice(2, 10);
  const board = await fetch(`${BASE}/api/board?date=${utc(0)}&uid=${uid}`); const bj = await board.json().catch(() => null);
  check('http', 'leaderboard API answers (read)', board.ok && bj && !bj.error, board.status + ' ' + JSON.stringify(bj).slice(0, 80));
  const lg = await fetch(`${BASE}/api/league/ZZZZZZ?date=${utc(0)}&uid=${uid}`); const lj = await lg.json().catch(() => null);
  check('http', 'league API answers a missing code cleanly', lg.status === 404 && lj && lj.error, lg.status + ' ' + JSON.stringify(lj));
  const ch = await fetch(`${BASE}/api/challenge/ZZZZZZZZ`); const cj = await ch.json().catch(() => null);
  check('http', 'challenge API answers a missing id cleanly', ch.status === 404 && cj && cj.error, ch.status + ' ' + JSON.stringify(cj));
}

// ---- browsers ----
const AUDIO_SPY = `(() => { window.__ac = 0; for (const k of ['AudioContext', 'webkitAudioContext']) { const C = window[k]; if (!C) continue; window[k] = class extends C { constructor(...a) { super(...a); window.__ac++; } }; } try { localStorage.setItem('sp:seenHowto', 'true'); } catch {} })();`;
async function session(label, type, vp, fn) {
  const b = await type.launch(); const ctx = await b.newContext({ viewport: vp, hasTouch: vp.width < 900 });
  await ctx.addInitScript(AUDIO_SPY);
  const page = await ctx.newPage(); const errors = []; const nonGet = []; const old = []; const bad = []; const aborted = [];
  // the broken-link probes (ZZZZZZ) answer 404 on purpose; any other 4xx is reported through the response list
  page.on('console', (m) => { if (m.type() === 'error' && !/interactive-widget|status of 404/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('request', (r) => { if (OLD.test(r.url())) old.push(r.url()); if (r.method() !== 'GET') nonGet.push(r.method() + ' ' + r.url()); });
  page.on('requestfailed', (r) => { if (/ZZZZZZ/.test(r.url())) return; const why = (r.failure() || {}).errorText || ''; if (/abort|cancel/i.test(why)) aborted.push(why + ' ' + r.url()); else bad.push('failed (' + why + ') ' + r.url()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/\/api\/(league|challenge)\/Z+/.test(r.url())) bad.push(r.status() + ' ' + r.url()); });
  try { await fn(page); } catch (e) { check(label, 'run completed', false, e.message.split('\n')[0]); }
  check(label, 'no console errors', errors.length === 0, errors.join(' | '));
  check(label, 'no broken asset references (failed or 4xx requests)', bad.length === 0, bad.concat(aborted.length ? ['note: ' + aborted.length + ' aborted by navigation: ' + aborted.join(' | ')] : []).join(' | '));
  check(label, 'no requests to the old hostname', old.length === 0, old.join(' | '));
  check(label, 'no POST/PUT requests (read-only check)', nonGet.length === 0, nonGet.join(' | '));
  await b.close();
}
const ready = (page) => page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0, null, { timeout: 30000 });
const famous = (page) => page.evaluate(() => { const b = S.balls[S.idx]; return PLAYERS[[...b.answers].sort((x, y) => FAME[y[0]] - FAME[x[0]])[0][0]][0]; });

for (const [label, type, vp] of [['chromium 390x844', chromium, { width: 390, height: 844 }], ['webkit 390x844', webkit, { width: 390, height: 844 }], ['firefox 1366x768', firefox, { width: 1366, height: 768 }], ['chromium 1366x768', chromium, { width: 1366, height: 768 }]]) {
  await session(label, type, vp, async (page) => {
    await page.goto(BASE + '/'); await ready(page);
    check(label, 'homepage: PLAY and Practice buttons visible', (await page.isVisible('#playDaily')) && (await page.isVisible('#playPractice')));
    check(label, 'default muted: speaker hidden, no audio context', await page.evaluate(() => [...document.querySelectorAll('.sound-btn')].every((b) => !b.offsetParent) && window.__ac === 0));
    // Practice: a full over; feedback shows only the runs; a nickname is understood
    await page.click('#playPractice'); await page.waitForFunction(() => S.mode === 'practice' && S.stage === 'ball', null, { timeout: 20000 });
    const leaks = [];
    for (let k = 0; k < 6; k++) {
      let typed = null;
      if (k === 1) typed = 'ABD'; else if (k === 4) typed = null; else typed = await famous(page);
      if (typed == null) await page.click('#leaveBtn'); else { await page.fill('#answer', typed); await page.press('#answer', 'Enter'); }
      await page.waitForTimeout(150); const fl = page.locator('#flightScreen'); if (await fl.isVisible()) await fl.click({ force: true }).catch(() => {});
      await page.waitForFunction(() => S.stage === 'feedback', null, { timeout: 20000 });
      if (k === 1) { const p = await page.evaluate(() => S.picks[1]); check(label, 'nickname ABD is matched to a player', p.kind !== 'unknown' && p.p != null, JSON.stringify(p)); }
      const txt = await page.evaluate(() => document.getElementById('resultScreen').innerText);
      if (typed && typed.length > 3 && txt.toLowerCase().includes(typed.toLowerCase())) leaks.push(k + 1);
      if (k === 0 && vp.width < 900) { // keyboard layout: the visible area shrinks while typing
        await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball');
        await page.focus('#answer'); await page.setViewportSize({ width: 390, height: 400 }); await page.waitForTimeout(500);
        const inv = await page.evaluate(() => ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn'].every((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= -1 && r.bottom <= (window.visualViewport || window).height + 1; }));
        check(label, 'keyboard open (390x400): question, answer, PLAY SHOT, Leave it in view', inv);
        await page.setViewportSize(vp); await page.waitForTimeout(300);
        continue;
      }
      await page.click('#nextBtn');
    }
    await page.waitForFunction(() => S.stage === 'done', null, { timeout: 20000 });
    check(label, 'score-only feedback (no answer names shown before the scorecard)', leaks.length === 0, leaks.join(','));
    check(label, 'complete scorecard: 6 balls', (await page.locator('#recap > li').count()) === 6);
    check(label, 'no audio after a whole over', await page.evaluate(() => window.__ac === 0));
    // Daily Over: open it, see ball 1, leave the page without answering (nothing is posted)
    await page.click('#homeBtn').catch(() => {});
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playDaily'); await page.waitForFunction(() => S.mode === 'daily' && S.stage === 'ball', null, { timeout: 20000 });
    const d = await page.evaluate(() => ({ no: S.no, date: S.date, v: S.v, q: document.getElementById('question').textContent.length }));
    check(label, 'Daily Over loads ball 1 (not answered, nothing posted)', d.q > 10 && d.no > 0, JSON.stringify({ no: d.no, v: d.v }));
    // broken links are handled: a missing challenge and a missing league
    await page.goto(BASE + '/?ch=ZZZZZZZZ'); await ready(page);
    await page.waitForSelector('#toast:not([hidden])', { timeout: 10000 });
    check(label, 'a broken challenge link shows a clear message', /broken|challenge/i.test(await page.textContent('#toast')), await page.textContent('#toast'));
    await page.goto(BASE + '/?join=ZZZZZZ'); await ready(page); await page.waitForTimeout(1500);
    check(label, 'a broken league link does not break the page', await page.isVisible('#playDaily') || await page.isVisible('#toast'));
  });
}
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(ROOT, 'docs', 'data', 'prod-check.json'), JSON.stringify({ when: new Date().toISOString(), base: BASE, note: 'Read-only. Playwright emulation, not real devices.', total: results.length, failed: fail.length, results }, null, 1));
console.log(`\n${results.length - fail.length}/${results.length} production checks passed, ${fail.length} failed.`);
process.exit(fail.length ? 1 : 0);
