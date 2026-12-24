// Browser checks with Playwright on Chromium, Firefox and WebKit (emulated devices, not real hardware).
//   node tests/e2e/run.mjs [label]      label names the screenshot folder (docs/screenshots/local/<label>, gitignored) and the result file
// Starts `wrangler dev` with a throwaway local store, so nothing touches production.
import { chromium, firefox, webkit } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LABEL = process.argv[2] || 'run';
const SHOTS = path.join(ROOT, 'docs', 'screenshots', 'local', LABEL); // large generated sets stay local (gitignored) fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 8791; const BASE = `http://127.0.0.1:${PORT}`;
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-'));
const wr = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist], { cwd: ROOT, shell: process.platform === 'win32', stdio: 'ignore' });
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(wr.pid), '/T', '/F'], { stdio: 'ignore' }); else wr.kill(); } catch {} };
for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

const results = []; const traces = {};
const check = (browser, vp, name, ok, detail = '') => { results.push({ browser, vp, name, ok: !!ok, detail }); if (!ok) console.log(`FAIL ${browser} ${vp} ${name} ${detail}`); };
// seeded Math.random + skip the first-visit rules popup, so runs are identical before and after the art pass
const INIT = `(() => { let s = 12345; Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  try { localStorage.setItem('sp:seenHowto', 'true'); } catch {} })();`;

async function newPage(type, vp, opts = {}) {
  const ctx = await type.launch().then((b) => b.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: !!opts.touch, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' }).then((c) => ({ b, c })));
  await ctx.c.addInitScript(INIT);
  const page = await ctx.c.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|sfx\/|fonts\.g|interactive-widget/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('requestfailed', (r) => { if (!/fonts\.g|sfx\//.test(r.url())) errors.push('requestfailed ' + r.url()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/sfx\/|favicon/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
  return { page, errors, close: () => ctx.b.close() };
}
const state = (page) => page.evaluate(() => ({ stage: S.stage, idx: S.idx, picks: S.picks.map((p) => ({ runs: p.runs, kind: p.kind, p: p.p })), total: S.picks.reduce((s, p) => s + p.runs, 0), mode: S.mode, v: S.v || 1 }));
// the most famous valid answer for the current ball, as the player would type it
const famousAnswer = (page) => page.evaluate(() => { const b = S.balls[S.idx]; const a = [...b.answers].sort((x, y) => FAME[y[0]] - FAME[x[0]])[0]; return PLAYERS[a[0]][0]; });
const wrongAnswer = (page) => page.evaluate(() => { const b = S.balls[S.idx]; const ids = new Set(b.answers.map((a) => a[0])); const i = FAME.map((f, i) => [f, i]).filter(([f, i]) => f >= 100 && !ids.has(i)).sort((a, b) => b[0] - a[0])[0][1]; return PLAYERS[i][0]; });
async function waitStage(page, st, ms = 15000) { await page.waitForFunction((x) => S.stage === x, st, { timeout: ms }); }
async function skipFlight(page) { await page.waitForTimeout(150); const fl = page.locator('#flightScreen'); if (await fl.isVisible()) await fl.click({ force: true }).catch(() => {}); }
// nothing about the answer may show during score feedback: visible text, aria labels, title, URL
async function leakCheck(page, names) {
  const text = await page.evaluate(() => [document.body.innerText, [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' '), document.title, location.href, [...document.querySelectorAll('#recap, #allList')].map((e) => e.innerHTML).join('')].join('\n'));
  return names.filter((n) => n && n.length > 2 && text.toLowerCase().includes(n.toLowerCase()));
}
async function inViewport(page, sels) {
  return page.evaluate((sels) => { const vv = window.visualViewport; const H = vv ? vv.height : innerHeight; const W = innerWidth;
    return sels.map((s) => { const e = document.querySelector(s); if (!e) return [s, false, 'missing']; const r = e.getBoundingClientRect(); return [s, r.top >= -1 && r.bottom <= H + 1 && r.left >= -1 && r.right <= W + 1 && r.width > 0, `${Math.round(r.top)}-${Math.round(r.bottom)} of ${Math.round(H)}`]; }); }, sels);
}
const hOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1);

// full over: balls 1,3,4,6 the most famous valid name, ball 2 a wrong famous name, ball 5 leave
async function fullOver(name, type, vp, url, shots) {
  const { page, errors, close } = await newPage(type, vp);
  const tag = `${name} ${vp.width}x${vp.height}`; const trace = [];
  try {
    await page.goto(BASE + url); await page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0);
    if (shots) await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-home.png`) });
    // practice: pin one over (pack 3, over 7) through a saved attempt, so the over never depends on how many random numbers the scenery used
    if (!url.includes('date=')) await page.evaluate(() => { localStorage.setItem('sp:attempt', JSON.stringify({ mode: 'practice', no: 1, pack: 3, over: 7, pv: 2, chId: null, picks: [], stage: 'ball', deadline: null })); localStorage.setItem('sp:lastMode', '"practice"'); });
    await page.click(url.includes('date=') ? '#playDaily' : '#playPractice');
    await waitStage(page, 'ball');
    for (let k = 0; k < 6; k++) {
      const q = await page.textContent('#question');
      check(name, vp.width + 'x' + vp.height, `ball ${k + 1} question shown`, q && q.length > 10);
      const ctl = await inViewport(page, ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn', '#timer']);
      ctl.forEach(([s, ok, d]) => check(name, `${vp.width}x${vp.height}`, `ball ${k + 1} ${s} visible`, ok, d));
      let typed = null;
      if (k === 4) await page.click('#leaveBtn');
      else { typed = k === 1 ? await wrongAnswer(page) : await famousAnswer(page); await page.fill('#answer', typed); await page.press('#answer', 'Enter'); }
      if (k === 0 && shots) { /* nothing: the screenshot of the question is taken below for ball 2 */ }
      await skipFlight(page); await waitStage(page, 'feedback');
      await page.waitForSelector('#resultScreen:not([hidden])');
      const leaks = await leakCheck(page, [typed]);
      check(name, `${vp.width}x${vp.height}`, `ball ${k + 1} feedback shows no answer details`, leaks.length === 0, leaks.join(','));
      const slip = (await page.textContent('#slip')).replace(/\s+/g, ' ').trim();
      const st = await state(page);
      trace.push({ ball: k + 1, typed, stored: await page.evaluate(() => JSON.stringify(S.mode === 'daily' ? JSON.parse(localStorage.getItem('sp:daily:' + S.date)) : JSON.parse(localStorage.getItem('sp:attempt')).picks)), slip, runs: st.picks[k].runs, kind: st.picks[k].kind, total: st.total, button: (await page.textContent('#nextBtn')).trim() });
      check(name, `${vp.width}x${vp.height}`, `ball ${k + 1} feedback button in view`, (await inViewport(page, ['#nextBtn']))[0][1]);
      if (shots && (k === 4 || st.picks[k].runs === 6 || k === 5)) await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-feedback-ball${k + 1}.png`) });
      if (k === 2) { // refresh after ball 3: same stage, same score, no replay
        await page.reload(); await page.waitForFunction(() => typeof S !== 'undefined' && S.stage === 'feedback', null, { timeout: 15000 });
        const st2 = await state(page); check(name, `${vp.width}x${vp.height}`, 'refresh after ball 3 restores the score screen', st2.picks.length === 3 && st2.total === st.total);
      }
      await page.click('#nextBtn');
      if (k < 5) { await waitStage(page, 'ball'); if (k === 0 && shots) await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-question.png`) }); }
    }
    await waitStage(page, 'done');
    await page.waitForSelector('#endScreen:not([hidden])');
    if (url.includes('date=')) { // daily: the name dialog opens; post to the LOCAL dev board and check the server agrees
      await page.waitForSelector('#nameDlg[open]', { timeout: 5000 });
      await page.fill('#nameInput', 'E2E ' + type); await page.press('#nameInput', 'Enter');
      await page.waitForFunction(() => /TODAY'S BOARD|Couldn|error/i.test(document.querySelector('#recap')?.closest('section')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
      const boardTxt = await page.evaluate(() => [...document.querySelectorAll('#endScreen *')].map((e) => e.children.length ? '' : e.textContent).join(' '));
      check(name, `${vp.width}x${vp.height}`, 'daily score accepted by the local server', /TODAY'S BOARD/.test(boardTxt), boardTxt.match(/Server said \d+|schedule version mismatch/)?.[0] || '');
    }
    const items = await page.locator('#recap > li').count();
    check(name, `${vp.width}x${vp.height}`, 'scorecard lists all six balls', items === 6, String(items));
    const st = await state(page);
    check(name, `${vp.width}x${vp.height}`, 'two misses are dots', st.picks[1].runs === 0 && st.picks[4].runs === 0 && st.picks[4].kind === 'leave');
    const revText = await page.textContent('#recap');
    check(name, `${vp.width}x${vp.height}`, 'review explains the misses', /doesn't fit|shoulder arms/i.test(revText));
    if (shots) await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-scorecard.png`), fullPage: false });
    // view all answers for ball 1: every valid answer, after paging
    await page.click('#recap [data-all="0"]');
    const n = await page.evaluate(() => S.balls[0].n);
    for (let i = 0; i < 40 && await page.locator('#allMore').isVisible(); i++) await page.click('#allMore');
    const rows = await page.locator('#allList li:not(.grp)').count();
    check(name, `${vp.width}x${vp.height}`, 'view all lists every valid answer', rows === n, `${rows}/${n}`);
    if (shots) await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-all-answers.png`) });
    await page.keyboard.press('Escape');
    // refresh after ball 6: the scorecard comes back, the over does not restart
    await page.reload(); await page.waitForFunction(() => typeof S !== 'undefined' && S.stage === 'done', null, { timeout: 15000 });
    check(name, `${vp.width}x${vp.height}`, 'refresh after ball 6 restores the scorecard', (await page.locator('#recap > li').count()) === 6);
    // share text is spoiler-free
    const share = await page.evaluate(() => `Silly Point ${S.mode === 'daily' ? '#' + S.no : 'Practice'} 🏏 ${S.picks.reduce((s, p) => s + p.runs, 0)}/36\n${S.picks.map((p) => SQUARE[p.runs]).join('')}`);
    check(name, `${vp.width}x${vp.height}`, 'share text has no answers', !trace.some((t) => t.typed && share.includes(t.typed)));
    check(name, `${vp.width}x${vp.height}`, 'no console errors or failed requests', errors.length === 0, errors.slice(0, 3).join(' | '));
    check(name, `${vp.width}x${vp.height}`, 'no horizontal overflow', !(await hOverflow(page)));
  } catch (e) { check(name, `${vp.width}x${vp.height}`, 'full over completed', false, e.message.split('\n')[0]); }
  finally { await close(); }
  return trace;
}

// edge cases on one browser
async function edges(name, type) {
  const vp = { width: 390, height: 844 }; const { page, errors, close } = await newPage(type, vp);
  const T = (n, ok, d) => check(name, '390x844', n, ok, d);
  try {
    await page.goto(BASE + '/'); await page.waitForFunction(() => PLAYERS.length > 0);
    await page.click('#playPractice'); await waitStage(page, 'ball');
    // ambiguous surname asks for the full name and does not lock
    await page.fill('#answer', 'Sharma'); await page.press('#answer', 'Enter'); await page.waitForTimeout(300);
    T('ambiguous name asks for the full name, ball not locked', (await state(page)).stage === 'ball' && (await page.isVisible('#answerHint')));
    // double submit and a timeout racing it: one pick only
    const ans = await famousAnswer(page);
    await page.fill('#answer', ans);
    await page.evaluate(() => { const f = document.getElementById('answerForm'); f.requestSubmit(); f.requestSubmit(); S.deadline = Date.now() - 1; });
    await skipFlight(page); await waitStage(page, 'feedback');
    T('double submit + timeout race commits once', (await state(page)).picks.length === 1);
    // held Enter on the score screen moves on exactly once (after the 350 ms that protects the score from the shot's own Enter)
    await page.waitForTimeout(400);
    await page.keyboard.down('Enter'); await page.waitForTimeout(80); await page.keyboard.up('Enter');
    await page.waitForTimeout(500);
    const s2 = await state(page); T('Enter on the score screen advances one ball only', s2.stage === 'ball' && s2.picks.length === 1, JSON.stringify(s2.stage));
    // pasted markup is treated as text
    await page.waitForTimeout(400);
    await page.fill('#answer', '<img src=x onerror="window.__xss=1">'); await page.press('#answer', 'Enter');
    await skipFlight(page); await waitStage(page, 'feedback');
    T('unknown name locks as a dot', (await state(page)).picks[1].kind === 'unknown' && (await state(page)).picks[1].runs === 0);
    // timeout: empty box when the clock ends
    await page.click('#nextBtn'); await waitStage(page, 'ball');
    await page.evaluate(() => { S.deadline = Date.now() + 300; }); await page.waitForTimeout(900); await skipFlight(page); await waitStage(page, 'feedback');
    T('timeout is a dot', (await state(page)).picks[2].kind === 'timeout');
    for (let k = 3; k < 6; k++) { await page.click('#nextBtn'); await waitStage(page, 'ball'); await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback'); }
    await page.click('#nextBtn'); await waitStage(page, 'done');
    T('pasted markup is escaped in the review', !(await page.evaluate(() => window.__xss)) && (await page.textContent('#recap')).includes('<img src=x'));
    // keyboard open: emulate the visible area shrinking to 400px while typing
    await page.click('#againBtn'); await waitStage(page, 'ball');
    await page.focus('#answer'); await page.setViewportSize({ width: 390, height: 400 }); await page.waitForTimeout(600);
    const kb = await inViewport(page, ['#question', '#timer', '#answer', '#answerForm button[type=submit]', '#leaveBtn']);
    kb.forEach(([s, ok, d]) => T(`keyboard open (400px tall): ${s} reachable`, ok, d));
    await page.screenshot({ path: path.join(SHOTS, `${name}-390x400-keyboard.png`) });
    await page.setViewportSize(vp); await page.waitForTimeout(300);
    // the longest question in the v2 data still fits with the keyboard open
    const longest = await page.evaluate(async () => { let L = ''; const pv = PV(); for (let n = 0; n < practicePacks(pv); n++) { const p = await (await fetch(`data/${practiceDir(pv)}/${n}.json`)).json(); p.flat().forEach((b) => { if (b.q.length > L.length) L = b.q; }); } return L; });
    await page.evaluate((q) => { document.getElementById('question').textContent = q; }, longest);
    await page.setViewportSize({ width: 360, height: 800 }); await page.waitForTimeout(300); await page.focus('#answer');
    await page.setViewportSize({ width: 360, height: 400 }); await page.waitForTimeout(600);
    const kb2 = await inViewport(page, ['#question', '#answer', '#answerForm button[type=submit]']);
    kb2.forEach(([s, ok, d]) => T(`longest question (${longest.length} chars), 360x400 keyboard: ${s} reachable`, ok, d));
    await page.screenshot({ path: path.join(SHOTS, `${name}-360x400-longest-keyboard.png`) });
    T('edge run: no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { T('edge cases completed', false, e.message.split('\n')[0]); }
  finally { await close(); }
}

// layout on many sizes: home + question + score screen, no overflow, controls in view
async function layout(name, type, vp, opts = {}) {
  const { page, errors, close } = await newPage(type, vp, opts);
  const tag = `${vp.width}x${vp.height}${opts.reduced ? '-reduced' : ''}${opts.slowFonts ? '-slowfonts' : ''}`;
  try {
    if (opts.slowFonts) await page.route(/fonts\.(googleapis|gstatic)\.com|\/fonts\//, (r) => new Promise((res) => setTimeout(() => res(r.continue()), 4000)));
    await page.goto(BASE + '/'); await page.waitForFunction(() => PLAYERS.length > 0);
    check(name, tag, 'home: main buttons in view', (await inViewport(page, ['#playDaily', '#friendsBtn', '#playPractice'])).every((x) => x[1]));
    check(name, tag, 'home: no horizontal overflow', !(await hOverflow(page)));
    await page.screenshot({ path: path.join(SHOTS, `${name}-${tag}-home.png`) });
    await page.click('#playPractice'); await waitStage(page, 'ball');
    const c = await inViewport(page, ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn']);
    c.forEach(([s, ok, d]) => check(name, tag, `question: ${s} in view`, ok, d));
    const tgt = await page.evaluate(() => ['#answer', '#answerForm button[type=submit]', '#leaveBtn', '#homeBtn'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, Math.round(r.width), Math.round(r.height)]; }));
    tgt.forEach(([s, w, h]) => check(name, tag, `touch target ${s} >= 44px`, w >= 44 && h >= 44, `${w}x${h}`));
    const fs16 = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('answer')).fontSize));
    check(name, tag, 'answer input font >= 16px', fs16 >= 16, String(fs16));
    await page.screenshot({ path: path.join(SHOTS, `${name}-${tag}-question.png`) });
    await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback');
    check(name, tag, 'score screen: slip and button in view', (await inViewport(page, ['#slip', '#nextBtn'])).every((x) => x[1]));
    await page.screenshot({ path: path.join(SHOTS, `${name}-${tag}-leave.png`) });
    check(name, tag, 'no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  } catch (e) { check(name, tag, 'layout run completed', false, e.message.split('\n')[0]); }
  finally { await close(); }
}

const engines = { chromium, firefox, webkit };
const SIZES = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [414, 736], [430, 932], [768, 1024], [1366, 768], [1920, 1080], [844, 390], [740, 360], [683, 384]];
const TRACES_ONLY = process.env.TRACES_ONLY === '1';
try {
  for (const [name, type] of Object.entries(engines)) {
    traces[name] = await fullOver(name, type, { width: 390, height: 844 }, '/', true);
    traces[name + '-daily-v2'] = await fullOver(name, type, { width: 390, height: 844 }, '/?date=2026-12-26', name === 'chromium');
    if (TRACES_ONLY) continue;
    await edges(name, type);
    for (const [w, h] of name === 'chromium' ? SIZES : [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [1366, 768], [844, 390]]) await layout(name, type, { width: w, height: h }, { touch: w < 900 });
  }
  if (!TRACES_ONLY) await layout('chromium', chromium, { width: 390, height: 844 }, { reduced: true });
  if (!TRACES_ONLY) await layout('chromium', chromium, { width: 390, height: 844 }, { slowFonts: true });
} finally { stop(); }
const fail = results.filter((r) => !r.ok);
fs.mkdirSync(path.join(ROOT, 'docs', 'data'), { recursive: true });
// Daily traces quote daily questions and answers (maybe not yet started): keep them out of the committed report
const publicTraces = Object.fromEntries(Object.entries(traces).filter(([k]) => !/daily/.test(k)));
fs.writeFileSync(path.join(ROOT, 'docs', 'data', `e2e-${LABEL}.json`), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: fail.length, results, traces: publicTraces }, null, 1));
console.log(`\n${results.length - fail.length}/${results.length} checks passed, ${fail.length} failed. Screenshots: docs/screenshots/local/${LABEL}`);
process.exit(fail.length ? 1 : 0);
