// Robustness, rules-by-version and layout checks (Playwright: Chromium, WebKit, Firefox; emulation, not real hardware).
//   node tests/e2e/robust.mjs [label]    -> docs/data/robust-<label>.json, screenshots in docs/screenshots/local/robust-<label>/ (gitignored)
// Starts `wrangler dev` with a throwaway local store: the only POST goes to that local server, nothing touches production.
import { chromium, firefox, webkit } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LABEL = process.argv[2] || 'run';
const SHOTS = path.join(ROOT, 'docs', 'screenshots', 'local', 'robust-' + LABEL); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 8794; const BASE = `http://127.0.0.1:${PORT}`;
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-rob-'));
const wr = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist], { cwd: ROOT, shell: process.platform === 'win32', stdio: 'ignore' });
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(wr.pid), '/T', '/F'], { stdio: 'ignore' }); else wr.kill(); } catch {} };
for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

const results = [];
const check = (eng, vp, name, ok, detail = '') => { results.push({ browser: eng, vp, name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${eng} ${vp} ${name} ${ok ? '' : detail}`); };
const SEEN = `try { localStorage.setItem('sp:seenHowto', 'true'); } catch {}`;
async function open(type, vp, { init = SEEN, touch = vp.width < 900, dsf = 1, route } = {}) {
  const browser = await type.launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf, hasTouch: touch });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|sfx\/|fonts\.g|interactive-widget|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  if (route) await route(page);
  return { page, errors, ctx, close: () => browser.close() };
}
const ready = (page) => page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0, null, { timeout: 20000 });
const waitStage = (page, st, ms = 15000) => page.waitForFunction((x) => S.stage === x, st, { timeout: ms });
async function skipFlight(page) { await page.waitForTimeout(150); const fl = page.locator('#flightScreen'); if (await fl.isVisible()) await fl.click({ force: true }).catch(() => {}); }
const famous = (page) => page.evaluate(() => { const b = S.balls[S.idx]; const a = [...b.answers].sort((x, y) => FAME[y[0]] - FAME[x[0]])[0]; return PLAYERS[a[0]][0]; });
const helpText = async (page) => { await page.evaluate(() => { renderHelp(); if (!document.getElementById('howto').open) document.getElementById('howto').showModal(); }); return (await page.textContent('#howtoBody')).replace(/\s+/g, ' '); };
async function inView(page, sels) {
  return page.evaluate((sels) => { const vv = window.visualViewport; const H = vv ? vv.height : innerHeight; const W = innerWidth;
    return sels.map((s) => { const e = document.querySelector(s); if (!e) return [s, false, 'missing']; const r = e.getBoundingClientRect(); return [s, r.top >= -1 && r.bottom <= H + 1 && r.left >= -1 && r.right <= W + 1 && r.width > 0, `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} in ${W}x${Math.round(H)}`]; }); }, sels);
}
const visibleSound = (page) => page.evaluate(() => { const e = [...document.querySelectorAll('.sound-btn')].find((b) => b.offsetParent); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: r.top, bottom: r.bottom, right: r.right, H: (window.visualViewport || window).height ?? innerHeight, W: innerWidth }; });
const hOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
// layout checks for the speaker run as if recordings were configured (production hides the button until then)
const withSfx = (p) => Promise.all([p.route('**/data/meta.json', async (r) => { const res = await r.fetch(); const j = await res.json(); j.sfx = ['tap', 'bat', 'crack']; r.fulfill({ response: res, json: j }); }), p.route('**/sfx/*.mp3', (r) => r.fulfill({ status: 404, body: '' }))]);
const T = (eng, vp, fn) => fn().catch((e) => check(eng, vp, 'run completed', false, e.message.split('\n')[0]));

// ---------- rules shown by version ----------
async function rules(eng, type) {
  const vp = '390x844';
  await T(eng, vp, async () => {
    let { page, close } = await open(type, { width: 390, height: 844 });
    await page.goto(BASE + '/?date=2026-12-25'); await ready(page);
    let t = await helpText(page);
    check(eng, vp, 'home on 25 Dec (daily v1, practice v2): both rule sets shown separately', /#8 uses the classic rules/.test(t) && /Practice Nets use the current rules/.test(t) && (await page.locator('#howtoBody details').count()) === 2, t.slice(0, 160));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-help-home-dec25.png`) });
    await page.evaluate(() => document.getElementById('howto').close());
    await page.click('#playDaily'); await waitStage(page, 'ball');
    t = await helpText(page);
    check(eng, vp, 'Daily #8 (v1) in play: classic rules, a single is possible', /Daily Over #8/.test(t) && /classic rules/.test(t) && /single/.test(t) && !/at least 2 runs/.test(t), t.slice(0, 200));
    await close();
    ({ page, close } = await open(type, { width: 390, height: 844 }));
    await page.goto(BASE + '/?date=2026-12-26'); await ready(page);
    t = await helpText(page);
    check(eng, vp, 'home on 26 Dec (both v2): one rule set', /current rules/.test(t) && !/classic/.test(t) && (await page.locator('#howtoBody details').count()) === 1, t.slice(0, 160));
    await page.evaluate(() => document.getElementById('howto').close());
    await page.click('#playDaily'); await waitStage(page, 'ball');
    t = await helpText(page);
    check(eng, vp, 'Daily #9 (v2) in play: current rules with the 2/3 floors', /Daily Over #9/.test(t) && /current rules/.test(t) && /at least 2 runs/.test(t) && /3 runs/.test(t), t.slice(0, 200));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-help-daily9.png`) });
    await page.evaluate(() => document.getElementById('howto').close());
    await page.click('#homeBtn'); await page.click('#playPractice');
    await page.waitForFunction(() => S.mode === 'practice' && S.stage === 'ball' && !document.getElementById('scorebug').hidden, null, { timeout: 15000 });
    t = await helpText(page);
    check(eng, vp, 'practice in play: current rules', /this practice over/.test(t) && /current rules/.test(t), t.slice(0, 120));
    check(eng, vp, 'help is short: 4 essentials, details collapsed', (await page.locator('#howtoBody ol.rules > li').count()) === 4 && !(await page.locator('#howtoBody details[open]').count()) && /played for CSK/.test(t));
    await close();
    // a legacy (rules v1) challenge opened on a first visit: the popup follows the challenge, not today's date
    const uid = 'e2erules' + eng;
    const r = await (await fetch(BASE + '/api/challenge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pack: 0, over: 0, uid, name: 'E2E', picks: [null, null, null, null, null, null] }) })).json();
    ({ page, close } = await open(type, { width: 390, height: 844 }, { init: null }));
    await page.goto(BASE + '/?date=2026-12-26&ch=' + r.id); await ready(page);
    await page.waitForFunction(() => document.getElementById('howto').open && !document.getElementById('scorebug').hidden && S.mode === 'challenge', null, { timeout: 10000 });
    t = (await page.textContent('#howtoBody')).replace(/\s+/g, ' ');
    check(eng, vp, 'legacy v1 challenge link on a first visit: classic rules', /this challenge/.test(t) && /classic rules/.test(t), t.slice(0, 160));
    await close();
  });
}

// ---------- chips, desktop composition, zoom, sizes ----------
async function chips(eng, type) {
  await T(eng, '390x844', async () => {
    const { page, close } = await open(type, { width: 390, height: 844 });
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playPractice'); await waitStage(page, 'ball');
    await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback');
    const c = await page.evaluate(() => ({ now: document.querySelectorAll('#overTrack li.now').length, just: document.querySelectorAll('#overTrack li.just').length }));
    check(eng, '390x844', 'score screen: the just-played chip is the only highlighted chip', c.now === 0 && c.just === 1, JSON.stringify(c));
    await page.click('#nextBtn'); await waitStage(page, 'ball');
    const d = await page.evaluate(() => ({ now: document.querySelectorAll('#overTrack li.now').length, just: document.querySelectorAll('#overTrack li.just').length }));
    check(eng, '390x844', 'next ball: only the current chip is highlighted', d.now === 1 && d.just === 0, JSON.stringify(d));
    await close();
  });
}
async function desktop(eng, type, w, h) {
  const vp = `${w}x${h}`;
  await T(eng, vp, async () => {
    const { page, close } = await open(type, { width: w, height: h }, { touch: false });
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playPractice'); await waitStage(page, 'ball');
    const figs = await inView(page, ['#bowler', '.umpire']);
    figs.forEach(([s, ok, d]) => check(eng, vp, `question: ${s} not clipped`, ok, d));
    await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback');
    const al = await page.evaluate(() => { const a = document.getElementById('slip').getBoundingClientRect(), b = document.getElementById('nextBtn').getBoundingClientRect(); return { dx: Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2), dw: Math.abs(a.width - b.width), slipH: Math.round(a.height) }; });
    check(eng, vp, 'score screen: result slip and NEXT BALL share a centre line and width', al.dx <= 2 && al.dw <= 2, JSON.stringify(al));
    check(eng, vp, 'score screen: compact slip (<= 150px tall)', al.slipH <= 150, String(al.slipH));
    (await inView(page, ['#slip', '#nextBtn'])).forEach(([s, ok, d]) => check(eng, vp, `score screen: ${s} in view`, ok, d));
    await page.waitForTimeout(1200); await page.screenshot({ path: path.join(SHOTS, `${eng}-${vp}-leave.png`) }); // after the stamp lands
    await close();
  });
}
// browser zoom 200% on a 1366x768 laptop = a 683x384 CSS viewport at 2 device pixels per CSS pixel
async function zoom(eng, type, w, h, label) {
  const vp = `${w}x${h}@2x (${label})`;
  await T(eng, vp, async () => {
    const { page, errors, close } = await open(type, { width: w, height: h }, { touch: false, dsf: 2 });
    await page.goto(BASE + '/'); await ready(page);
    check(eng, vp, 'home: no horizontal overflow', !(await hOverflow(page)));
    for (const s of ['#playDaily', '#playPractice']) { await page.locator(s).scrollIntoViewIfNeeded(); check(eng, vp, `home: ${s} reachable`, (await inView(page, [s]))[0][1]); }
    await page.click('#playPractice'); await waitStage(page, 'ball');
    (await inView(page, ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn'])).forEach(([s, ok, d]) => check(eng, vp, `question: ${s} in view`, ok, d));
    await page.fill('#answer', await famous(page)); await page.press('#answer', 'Enter'); await skipFlight(page); await waitStage(page, 'feedback');
    await page.locator('#nextBtn').scrollIntoViewIfNeeded();
    check(eng, vp, 'score screen: NEXT BALL reachable', (await inView(page, ['#nextBtn']))[0][1]);
    check(eng, vp, 'no horizontal overflow in play', !(await hOverflow(page)));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-${w}x${h}-zoom200.png`) });
    check(eng, vp, 'no console errors', errors.length === 0, errors.join(' | '));
    await close();
  });
}
async function size(eng, type, w, h) {
  const vp = `${w}x${h}`;
  await T(eng, vp, async () => {
    const { page, errors, close } = await open(type, { width: w, height: h }, { route: withSfx });
    await page.goto(BASE + '/'); await ready(page);
    check(eng, vp, 'home: buttons in view', (await inView(page, ['#playDaily', '#playPractice'])).every((x) => x[1]));
    let s = await visibleSound(page); check(eng, vp, 'home: sound toggle (when configured) visible and >= 44px', s && s.w >= 44 && s.h >= 44 && s.bottom <= s.H + 1 && s.right <= s.W + 1, JSON.stringify(s));
    await page.click('#playPractice'); await waitStage(page, 'ball');
    s = await visibleSound(page); check(eng, vp, 'in play: sound toggle (when configured) visible and >= 44px', s && s.w >= 44 && s.h >= 44 && s.right <= s.W + 1, JSON.stringify(s));
    (await inView(page, ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn', '#homeBtn'])).forEach(([x, ok, d]) => check(eng, vp, `question: ${x} in view`, ok, d));
    check(eng, vp, 'no horizontal overflow', !(await hOverflow(page)));
    await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback');
    check(eng, vp, 'score screen: slip and button in view', (await inView(page, ['#slip', '#nextBtn'])).every((x) => x[1]));
    await page.waitForTimeout(1200); await page.screenshot({ path: path.join(SHOTS, `${eng}-${vp}-leave.png`) }); // after the stamp lands
    check(eng, vp, 'no console errors', errors.length === 0, errors.join(' | '));
    await close();
  });
}

// ---------- phone flow: keyboard, Go key, nickname, search, rotation, tab switch ----------
async function phone(eng, type) {
  const vp = '390x844';
  await T(eng, vp, async () => {
    const { page, errors, close } = await open(type, { width: 390, height: 844 }, { route: withSfx });
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playPractice'); await waitStage(page, 'ball');
    // keyboard open at the smallest phone: sound toggle and the controls stay reachable
    await page.setViewportSize({ width: 320, height: 568 }); await page.focus('#answer'); await page.setViewportSize({ width: 320, height: 300 }); await page.waitForTimeout(500);
    const s = await visibleSound(page);
    check(eng, '320x300 kb', 'keyboard open at 320px: sound toggle reachable, >= 44px', s && s.w >= 44 && s.h >= 44 && s.top >= -1 && s.right <= s.W + 1, JSON.stringify(s));
    (await inView(page, ['#answer', '#answerForm button[type=submit]'])).forEach(([x, ok, d]) => check(eng, '320x300 kb', `keyboard open at 320px: ${x} reachable`, ok, d));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-320x300-keyboard.png`) });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
    // a nickname resolves to a known player (a miss is "wrong", never "unknown")
    await page.fill('#answer', 'ABD'); await page.press('#answer', 'Enter'); await skipFlight(page); await waitStage(page, 'feedback');
    const k = await page.evaluate(() => S.picks[0]);
    check(eng, vp, 'nickname ABD resolves to a player', k.kind !== 'unknown' && k.p != null, JSON.stringify(k));
    await page.click('#nextBtn'); await waitStage(page, 'ball');
    // Go key twice fast: one pick
    await page.fill('#answer', await famous(page));
    await page.press('#answer', 'Enter'); await page.press('#answer', 'Enter').catch(() => {});
    await skipFlight(page); await waitStage(page, 'feedback'); await page.waitForTimeout(500);
    check(eng, vp, 'Go/Enter pressed twice: one pick, still on that ball', (await page.evaluate(() => [S.picks.length, S.stage].join())) === '2,feedback');
    await page.click('#nextBtn'); await waitStage(page, 'ball');
    // tab switch mid-ball: same ball, clock still running, answer still accepted
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(300);
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    check(eng, vp, 'tab switch mid-ball: same ball still open', (await page.evaluate(() => [S.idx, S.stage].join())) === '2,ball');
    // rotation mid-ball
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(500);
    (await inView(page, ['#question', '#answer', '#answerForm button[type=submit]', '#leaveBtn'])).forEach(([x, ok, d]) => check(eng, '844x390 rotated', `rotate to landscape: ${x} in view`, ok, d));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-844x390-rotated.png`) });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
    check(eng, vp, 'rotate back: answer box in view', (await inView(page, ['#answer']))[0][1]);
    for (let b = 3; b <= 6; b++) { await page.click('#leaveBtn'); await skipFlight(page); await waitStage(page, 'feedback'); await page.click('#nextBtn'); if (b < 6) await waitStage(page, 'ball'); }
    await waitStage(page, 'done');
    // search in "view all answers"
    await page.click('#recap [data-all="1"]');
    const name = await page.evaluate(() => PLAYERS[S.balls[1].answers[0][0]][0]);
    await page.fill('#allSearch', name.split(' ').pop());
    await page.waitForTimeout(300);
    const hits = await page.evaluate(() => [...document.querySelectorAll('#allList li:not(.grp)')].filter((l) => l.offsetParent).map((l) => l.textContent));
    check(eng, vp, 'search in all answers finds the player', hits.some((h) => h.includes(name)), `${hits.length} rows`);
    check(eng, vp, 'phone flow: no console errors', errors.length === 0, errors.join(' | '));
    await close();
  });
}

// ---------- failures: essential data retries, optional parts never block ----------
async function failures(eng, type) {
  const vp = '390x844';
  await T(eng, vp, async () => {
    // essential data fails once: a visible retry, then the game works
    let fail = true;
    let { page, close } = await open(type, { width: 390, height: 844 }, { route: (p) => p.route('**/data/players.json', (r) => (fail ? r.abort() : r.continue())) });
    await page.goto(BASE + '/');
    await page.waitForSelector('#bootFail:not([hidden])', { timeout: 10000 });
    check(eng, vp, 'players.json fails: retry message and button shown', await page.isVisible('#retryBoot'));
    await page.screenshot({ path: path.join(SHOTS, `${eng}-boot-retry.png`) });
    fail = false; await page.click('#retryBoot'); await ready(page);
    check(eng, vp, 'retry loads the game', (await page.isHidden('#bootFail')) && (await page.isVisible('#playPractice')));
    await close();
    // the practice pack fails once: a toast says to tap again; the second tap plays
    fail = true;
    ({ page, close } = await open(type, { width: 390, height: 844 }, { route: (p) => p.route(/data\/practice[23]?\/\d+\.json/, (r) => (fail ? r.abort() : r.continue())) }));
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playPractice'); await page.waitForSelector('#toast:not([hidden])');
    check(eng, vp, 'practice pack fails: toast tells the player to tap again', /tap again/i.test(await page.textContent('#toast')));
    fail = false; await page.click('#playPractice'); await waitStage(page, 'ball');
    check(eng, vp, 'second tap starts practice', true);
    await close();
    // storage that throws (old Safari private mode, full quota, blocked storage), no canvas art, no fonts, no nicknames: play goes on
    const init = `(() => { ${SEEN}
      Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); };
      HTMLCanvasElement.prototype.getContext = function () { return null; }; })();`;
    let errors;
    ({ page, close, errors } = await open(type, { width: 390, height: 844 }, { init, route: (p) => Promise.all([p.route(/fonts\.(googleapis|gstatic)\.com|\/fonts\//, (r) => r.abort()), p.route('**/data/nicknames.json', (r) => r.abort())]) }));
    await page.goto(BASE + '/'); await ready(page);
    await page.click('#playPractice'); await waitStage(page, 'ball');
    await page.fill('#answer', await famous(page)); await page.press('#answer', 'Enter'); await skipFlight(page); await waitStage(page, 'feedback');
    check(eng, vp, 'storage throws, no canvas, no fonts, no nicknames: a ball still scores', (await page.evaluate(() => S.picks[0].runs)) > 0);
    check(eng, vp, 'no page errors with optional parts missing', !errors.some((e) => e.startsWith('pageerror')), errors.join(' | '));
    await close();
    // localStorage itself unavailable (getter throws)
    ({ page, close, errors } = await open(type, { width: 390, height: 844 }, { init: `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });` }));
    await page.goto(BASE + '/'); await ready(page);
    await page.evaluate(() => { const d = document.getElementById('howto'); if (d.open) d.close(); });
    await page.click('#playPractice'); await waitStage(page, 'ball');
    check(eng, vp, 'localStorage blocked entirely: practice still starts', true);
    check(eng, vp, 'no page errors with storage blocked', !errors.some((e) => e.startsWith('pageerror')), errors.join(' | '));
    await close();
    // no <dialog> support: How to Play still opens and closes
    ({ page, close, errors } = await open(type, { width: 390, height: 844 }, { init: `${SEEN}; delete HTMLDialogElement.prototype.showModal; delete HTMLDialogElement.prototype.close;` }));
    await page.goto(BASE + '/'); await ready(page);
    await page.click('[data-open="howto"]'); await page.waitForTimeout(200);
    const shown = await page.evaluate(() => { const d = document.getElementById('howto'); const r = d.getBoundingClientRect(); return d.hasAttribute('open') && r.height > 50; });
    check(eng, vp, 'no showModal: How to Play opens', shown);
    await page.click('#howto button[value], #howto form[method=dialog] button').catch(() => {});
    await page.waitForTimeout(200);
    check(eng, vp, 'no showModal: How to Play closes', !(await page.evaluate(() => document.getElementById('howto').hasAttribute('open'))));
    check(eng, vp, 'no page errors without dialog support', !errors.some((e) => e.startsWith('pageerror')), errors.join(' | '));
    await close();
    // cold load then cached reload
    ({ page, close } = await open(type, { width: 390, height: 844 }));
    const t0 = Date.now(); await page.goto(BASE + '/'); await ready(page); const cold = Date.now() - t0;
    const t1 = Date.now(); await page.reload(); await ready(page); const warm = Date.now() - t1;
    check(eng, vp, 'cold load and cached reload both reach the home screen', await page.isVisible('#playDaily'), `cold ${cold} ms, reload ${warm} ms (local server)`);
    await close();
  });
}

const ENG = { chromium, webkit, firefox };
try {
  for (const [eng, type] of Object.entries(ENG)) {
    await rules(eng, type);
    await chips(eng, type);
    await failures(eng, type);
    await phone(eng, type);
    for (const [w, h] of [[1366, 768], [1280, 720], [1440, 700], [1280, 600]]) await desktop(eng, type, w, h);
    await zoom(eng, type, 683, 384, '1366x768 at 200%');
    if (eng !== 'firefox') await zoom(eng, type, 640, 360, '1280x720 at 200%');
    for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [844, 390], [740, 360], [768, 1024], [1024, 768]]) await size(eng, type, w, h);
  }
} finally { stop(); }
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(ROOT, 'docs', 'data', `robust-${LABEL}.json`), JSON.stringify({ when: new Date().toISOString(), note: 'Playwright emulation on Windows. Not real iPhone/Android hardware.', total: results.length, failed: fail.length, results }, null, 1));
console.log(`\n${results.length - fail.length}/${results.length} checks passed, ${fail.length} failed.`);
process.exit(fail.length ? 1 : 0);
