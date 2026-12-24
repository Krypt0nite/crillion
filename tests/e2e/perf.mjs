// Profile one full practice over with every flight played out (not skipped), in Chromium with CPU throttling.
// This is THROTTLED EMULATION on a desktop machine, not a real Android phone.
//   node tests/e2e/perf.mjs [baseUrl] [cpuRate]     e.g. node tests/e2e/perf.mjs http://127.0.0.1:8792 4
import { chromium } from 'playwright';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = process.argv[2] || 'http://127.0.0.1:8787'; const RATE = +(process.argv[3] || 4);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  localStorage.setItem('sp:seenHowto', 'true');
  window.__frames = []; window.__long = [];
  let prev = 0; const loop = (t) => { if (prev) window.__frames.push(t - prev); prev = t; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: true }); } catch {}
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
const t0 = Date.now();
await page.goto(BASE + '/'); await page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0, null, { timeout: 60000 });
const loadMs = Date.now() - t0;
await page.evaluate(() => { window.__frames = []; window.__long = []; });
await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball');
const want = [6, 4, 3, 2, 0, null]; // a six, a four, a three, a two, a wrong name, a leave
for (let k = 0; k < 6; k++) {
  if (want[k] == null) await page.click('#leaveBtn');
  else {
    const name = await page.evaluate((r) => { const b = S.balls[S.idx]; const a = r ? b.answers.find((x) => x[1] === r) || b.answers[0] : null;
      if (a) return PLAYERS[a[0]][0]; const ids = new Set(b.answers.map((x) => x[0])); return PLAYERS[FAME.findIndex((f, i) => f >= 100 && !ids.has(i))][0]; }, want[k]);
    await page.fill('#answer', name); await page.press('#answer', 'Enter');
  }
  await page.waitForFunction(() => S.stage === 'feedback' && !document.getElementById('resultScreen').hidden, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.click('#nextBtn');
}
await page.waitForFunction(() => S.stage === 'done');
const r = await page.evaluate(() => ({ frames: window.__frames, long: window.__long, heap: performance.memory ? performance.memory.usedJSHeapSize : null,
  dpr: devicePixelRatio, crowd: [document.getElementById('crowd').width, document.getElementById('crowd').height], scene: [document.getElementById('scene').width, document.getElementById('scene').height] }));
await b.close();
const f = r.frames.slice().sort((a, b) => a - b); const q = (p) => f[Math.min(f.length - 1, Math.floor(p * f.length))];
const out = { when: new Date().toISOString(), label: `Chromium, CPU throttled ${RATE}x, 393x851 @ DPR 2.75 (emulation, not a real device)`, loadMs,
  frames: f.length, frameMsP50: +q(.5).toFixed(1), frameMsP95: +q(.95).toFixed(1), frameMsP99: +q(.99).toFixed(1), framesOver50ms: f.filter((x) => x > 50).length,
  longTasks: r.long.length, longTaskMsTotal: Math.round(r.long.reduce((s, x) => s + x, 0)), longTaskMsMax: Math.round(Math.max(0, ...r.long)),
  heapMB: r.heap ? +(r.heap / 1048576).toFixed(1) : null, canvasPx: { crowd: r.crowd, scene: r.scene, dpr: r.dpr } };
fs.mkdirSync(path.join(ROOT, 'docs', 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'data', `perf-cpu${RATE}x.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
