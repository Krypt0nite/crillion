// Compact before/after screenshots: "before" = the live production site (read-only: practice only, no POSTs, no names),
// "after" = this working copy on a local `wrangler dev`. Writes docs/screenshots/before-after/*.jpg (kept in git, small).
//   node tests/e2e/before-after.mjs
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'docs', 'screenshots', 'before-after'); fs.mkdirSync(OUT, { recursive: true });
const LIVE = 'https://silly-point.nocosal.workers.dev';
const PORT = 8796; const LOCAL = `http://127.0.0.1:${PORT}`;
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-ba-'));
const wr = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist], { cwd: ROOT, shell: process.platform === 'win32', stdio: 'ignore' });
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(wr.pid), '/T', '/F'], { stdio: 'ignore' }); else wr.kill(); } catch {} };
for (let i = 0; i < 90; i++) { try { if ((await fetch(LOCAL + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

const shots = [
  { name: 'help-desktop', vp: [1366, 768], flow: 'help' },
  { name: 'score-1366x768', vp: [1366, 768], flow: 'leave' },
  { name: 'score-1280x600', vp: [1280, 600], flow: 'leave' },
  { name: 'ball-320x568', vp: [320, 568], flow: 'ball', touch: true },
  { name: 'score-390x844', vp: [390, 844], flow: 'leave', touch: true },
];
const browser = await chromium.launch();
try {
  for (const [tag, base] of [['before', LIVE], ['after', LOCAL]]) {
    for (const s of shots) {
      const ctx = await browser.newContext({ viewport: { width: s.vp[0], height: s.vp[1] }, hasTouch: !!s.touch });
      await ctx.addInitScript(`try { localStorage.setItem('sp:seenHowto', 'true'); localStorage.removeItem('sp:sound'); } catch {}`);
      const page = await ctx.newPage();
      await page.goto(base + '/'); await page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0, null, { timeout: 30000 });
      if (s.flow === 'help') { await page.click('[data-open="howto"]'); await page.waitForTimeout(400); }
      else {
        await page.click('#playPractice'); await page.waitForFunction(() => S.mode === 'practice' && S.stage === 'ball', null, { timeout: 20000 });
        if (s.flow === 'leave') {
          await page.click('#leaveBtn'); await page.waitForTimeout(200);
          const fl = page.locator('#flightScreen'); if (await fl.isVisible()) await fl.click({ force: true }).catch(() => {});
          await page.waitForFunction(() => S.stage === 'feedback', null, { timeout: 15000 }); await page.waitForTimeout(1400);
        } else await page.waitForTimeout(600);
      }
      await page.screenshot({ path: path.join(OUT, `${tag}-${s.name}.jpg`), type: 'jpeg', quality: 70 });
      await ctx.close();
      console.log(tag, s.name);
    }
  }
} finally { await browser.close(); stop(); }
