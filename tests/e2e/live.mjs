// After a deploy: play one clean PRACTICE over on the live site, in a fresh browser profile.
// It never opens the Daily Over, never posts a score and never creates a challenge.
//   node tests/e2e/live.mjs https://silly-point.nocosal.workers.dev
import { chromium, webkit } from 'playwright';
const BASE = process.argv[2]; if (!BASE) throw new Error('give the live URL');
const out = [];
for (const [name, type, vp, mobile] of [['chromium mobile', chromium, { width: 390, height: 844 }, true], ['webkit mobile', webkit, { width: 390, height: 844 }, true], ['chromium desktop', chromium, { width: 1366, height: 768 }, false]]) {
  const b = await type.launch(); const ctx = await b.newContext({ viewport: vp, hasTouch: mobile }); const page = await ctx.newPage();
  const errors = []; const posts = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/interactive-widget/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => errors.push('failed ' + r.url()));
  page.on('request', (r) => { if (r.method() !== 'GET') posts.push(r.method() + ' ' + r.url()); });
  await ctx.addInitScript(() => localStorage.setItem('sp:seenHowto', 'true'));
  await page.goto(BASE + '/'); await page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0, null, { timeout: 30000 });
  const label = await page.textContent('#playDaily');
  await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball' && S.mode === 'practice');
  const leaks = []; const runs = [];
  for (let k = 0; k < 6; k++) {
    let typed = null;
    if (k === 4) await page.click('#leaveBtn');
    else { typed = await page.evaluate(() => { const b = S.balls[S.idx]; return PLAYERS[[...b.answers].sort((x, y) => FAME[y[0]] - FAME[x[0]])[0][0]][0]; }); await page.fill('#answer', typed); await page.press('#answer', 'Enter'); }
    await page.waitForFunction(() => S.stage === 'feedback' && !document.getElementById('resultScreen').hidden, null, { timeout: 30000 });
    const txt = await page.evaluate(() => document.body.innerText);
    if (typed && txt.toLowerCase().includes(typed.toLowerCase())) leaks.push(k + 1);
    runs.push(await page.evaluate(() => S.picks[S.picks.length - 1].runs));
    await page.click('#nextBtn');
  }
  await page.waitForFunction(() => S.stage === 'done');
  const slips = await page.locator('#recap > li').count();
  const fonts = await page.evaluate(async () => { await document.fonts.ready; return ['800 20px "Barlow Condensed"', '600 16px Inter', '700 16px "JetBrains Mono"'].map((f) => document.fonts.check(f)); });
  out.push({ name, homeButton: label.trim(), runs, total: runs.reduce((s, r) => s + r, 0), leaksDuringFeedback: leaks, scorecardSlips: slips, fontsLoaded: fonts, nonGetRequests: posts, consoleErrors: errors });
  await b.close();
}
console.log(JSON.stringify(out, null, 1));
