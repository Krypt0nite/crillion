// Sound lifecycle checks on Chromium, Firefox and WebKit (emulated, not real phones).
//   node tests/e2e/sound.mjs [label]        writes docs/data/sound-<label>.json
// The page's AudioContext is wrapped so every buffer source that starts or ends is counted, and everything sent to the
// speakers passes through an analyser, so the test reads the real output level, not just the icon.
// The game ships no recordings, so the test serves generated tones as stand-in cue files (and garbage for the decode test).
import { chromium, firefox, webkit } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LABEL = process.argv[2] || 'run'; const LONG = process.env.SOUND_IDLE !== '0';
const PORT = 8793; const BASE = `http://127.0.0.1:${PORT}`;
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-snd-'));
const wr = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist], { cwd: ROOT, shell: process.platform === 'win32', stdio: 'ignore' });
const stop = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(wr.pid), '/T', '/F'], { stdio: 'ignore' }); else wr.kill(); } catch {} };
for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

// a 16-bit mono WAV: a tone (tap/crack) or a noise burst
function wav(seconds, kind) {
  const rate = 22050, n = Math.round(rate * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let seed = 7; for (let i = 0; i < n; i++) { const v = kind === 'noise' ? ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff * 2 - 1) * .4 : Math.sin(2 * Math.PI * 440 * i / rate) * .5; b.writeInt16LE(Math.round(v * 32767), 44 + i * 2); }
  return b;
}
// bat sounds only (no crowd); the crack file is longer than its 0.6 s cap, to prove the cut-off and the mute
const CUES = { tap: wav(.3, 'tone'), bat: wav(.3, 'tone'), crack: wav(2, 'tone') };

const INIT = `(() => {
  localStorage.setItem('sp:seenHowto', 'true');
  const st = window.__audio = { contexts: 0, started: 0, ended: 0, live: 0, loops: 0, oscillators: 0 };
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { st.started++; st.live++; if (this.loop) st.loops++; this.addEventListener('ended', () => { st.live--; st.ended++; }); return start.apply(this, a); };
  const osc = AC.prototype.createOscillator; AC.prototype.createOscillator = function () { st.oscillators++; return osc.call(this); };
  const connect = AudioNode.prototype.connect; const tapped = [];
  AudioNode.prototype.connect = function (dest, ...r) {
    if (dest instanceof AudioDestinationNode && !this.__tap) { const an = this.context.createAnalyser(); an.__tap = true; an.fftSize = 2048; tapped.push(an); connect.call(this, an); connect.call(an, dest); return dest; }
    return connect.call(this, dest, ...r);
  };
  class Counted extends AC { constructor(...a) { super(...a); st.contexts++; window.__ctx = this; } }
  window.AudioContext = Counted; if (window.webkitAudioContext) window.webkitAudioContext = Counted;
  window.__level = () => { let m = 0; for (const an of tapped) { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); for (const v of d) m = Math.max(m, Math.abs(v)); } return m; };
})();`;

const results = [];
const check = (eng, name, ok, detail = '') => { results.push({ engine: eng, name, ok: !!ok, detail: String(detail) }); if (!ok) console.log(`FAIL ${eng} ${name} ${detail}`); };

async function newPage(type, { cues = 'good', legacy = false, vp = { width: 390, height: 844 } } = {}) {
  const b = await type.launch(); const ctx = await b.newContext({ viewport: vp });
  await ctx.addInitScript(INIT);
  if (legacy) await ctx.addInitScript(() => localStorage.setItem('sp:sound', 'true'));
  if (cues) {
    await ctx.route('**/data/meta.json', async (r) => { const res = await r.fetch(); const j = await res.json(); j.sfx = Object.keys(CUES); r.fulfill({ response: res, json: j }); });
    await ctx.route('**/sfx/*.mp3', (r) => { const n = decodeURIComponent(r.request().url().split('/sfx/')[1].replace('.mp3', '')); r.fulfill({ status: 200, contentType: 'audio/wav', body: cues === 'garbage' ? Buffer.from('not audio at all') : CUES[n] }); });
  }
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/interactive-widget/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '/'); await page.waitForFunction(() => typeof PLAYERS !== 'undefined' && PLAYERS.length > 0);
  return { page, errors, close: () => b.close() };
}
const A = (page) => page.evaluate(() => ({ ...window.__audio, alive: SFX.live.size, level: window.__level ? window.__level() : 0, state: window.__ctx ? window.__ctx.state : 'none', pressed: [...document.querySelectorAll('.sound-btn')].map((b) => b.getAttribute('aria-pressed')) }));
const answerFor = (page, runs) => page.evaluate((r) => { const b = S.balls[S.idx]; const a = b.answers.find((x) => x[1] === r); return a ? PLAYERS[a[0]][0] : null; }, runs);
const wrong = (page) => page.evaluate(() => { const b = S.balls[S.idx]; const ids = new Set(b.answers.map((a) => a[0])); return PLAYERS[FAME.findIndex((f, i) => f >= 100 && !ids.has(i))][0]; });
// start practice and move to the first ball that has an answer worth `runs`
async function ballWith(page, runs) {
  if ((await page.evaluate(() => S.stage)) !== 'ball') { await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball'); }
  for (let k = 0; k < 6; k++) {
    const name = await answerFor(page, runs); if (name) return name;
    await page.click('#leaveBtn'); await page.click('#flightScreen', { force: true }).catch(() => {});
    await page.waitForFunction(() => S.stage === 'feedback' && !document.getElementById('resultScreen').hidden);
    if ((await page.evaluate(() => S.picks.length)) >= 6) return null; await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball');
  }
  return null;
}
const toFeedback = (page) => page.waitForFunction(() => S.stage === 'feedback' && !document.getElementById('resultScreen').hidden, null, { timeout: 20000 });
async function peakDuring(page, ms) { let m = 0; const t0 = Date.now(); while (Date.now() - t0 < ms) { m = Math.max(m, await page.evaluate(() => (window.__level ? window.__level() : 0))); await page.waitForTimeout(40); } return m; }

async function suite(eng, type) {
  // 0. production today: no recordings configured -> no speaker button at all, and nothing ever plays
  { const { page, errors, close } = await newPage(type, { cues: null });
    const vis = await page.evaluate(() => [...document.querySelectorAll('.sound-btn')].map((b) => b.hidden && !b.offsetParent));
    check(eng, 'no recordings configured: speaker button hidden everywhere', vis.length === 2 && vis.every(Boolean), JSON.stringify(vis));
    await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball');
    check(eng, 'no recordings configured: speaker hidden in play too', await page.evaluate(() => !document.querySelector('.scorebug .sound-btn').offsetParent));
    const a = await A(page); check(eng, 'no recordings configured: no audio context', a.contexts === 0 && a.started === 0, JSON.stringify(a));
    check(eng, 'no console errors (no recordings)', errors.length === 0, errors.slice(0, 2).join(' | '));
    await close(); }
  // 1. a returning player with the old "sound on" flag: muted, and no tap, typing, PLAY or NEXT BALL unlocks audio
  { const { page, errors, close } = await newPage(type, { legacy: true });
    let a = await A(page); check(eng, 'legacy flag ignored: both buttons show sound off', a.pressed.every((p) => p === 'false'), a.pressed);
    await page.mouse.click(20, 400); await page.keyboard.press('a');
    await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball');
    await page.fill('#answer', await answerFor(page, (await page.evaluate(() => S.balls[0].answers[0][1])))); await page.press('#answer', 'Enter');
    await toFeedback(page); await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball');
    a = await A(page); check(eng, 'no audio context after taps, typing, PLAY, a shot and NEXT BALL', a.contexts === 0 && a.started === 0, JSON.stringify(a));
    await page.reload(); await page.waitForFunction(() => PLAYERS.length > 0);
    a = await A(page); check(eng, 'reload starts muted', a.pressed.every((p) => p === 'false') && a.contexts === 0, a.pressed);
    check(eng, 'old flag removed from storage', (await page.evaluate(() => localStorage.getItem('sp:sound'))) === null);
    check(eng, 'no console errors (legacy run)', errors.length === 0, errors.slice(0, 2).join(' | '));
    await close(); }
  // 2. toggling is silent and stays in sync; repeated toggles end where they should
  const hasAudio = await (async () => { const { page, close } = await newPage(type); const h = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext)); await close(); return h; })();
  if (!hasAudio) {
    const { page, errors, close } = await newPage(type);
    await page.click('#home .sound-btn'); await page.waitForTimeout(300);
    const a = await A(page);
    check(eng, 'no Web Audio in this engine: Sound on falls back to muted, silently', a.pressed.every((p) => p === 'false') && errors.length === 0, a.pressed);
    await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball'); await page.click('#leaveBtn'); await page.click('#flightScreen', { force: true }).catch(() => {}); await toFeedback(page);
    check(eng, 'no Web Audio: play goes on', (await page.evaluate(() => S.picks.length)) === 1);
    results.push({ engine: eng, name: 'output, cue, mute, background and decode checks', ok: true, skipped: true, detail: 'SKIPPED: this engine build has no Web Audio (Playwright WebKit on Windows); real Safari does' });
    await close(); return;
  }
  { const { page, close } = await newPage(type);
    await page.click('#home .sound-btn'); await page.waitForTimeout(400);
    let a = await A(page); check(eng, 'Sound on: both buttons pressed', a.pressed.every((p) => p === 'true'), a.pressed);
    check(eng, 'Sound on is itself silent', a.started === 0 && a.level < 1e-4, JSON.stringify(a));
    for (let i = 0; i < 5; i++) await page.click('#home .sound-btn');
    a = await A(page); check(eng, 'six toggles end muted, in sync', a.pressed.every((p) => p === 'false'), a.pressed);
    check(eng, 'toggles start nothing', a.started === 0 && a.oscillators === 0, JSON.stringify(a));
    await close(); }
  // 3. one cue per new shot, it ends by itself within 2 s, nothing loops; dots and leaves are silent
  { const { page, errors, close } = await newPage(type);
    await page.click('#home .sound-btn'); await page.waitForTimeout(600); // the cue files decode
    const six = await ballWith(page, 6);
    if (!six) check(eng, 'found a ball with a six', false);
    else {
      const before = (await A(page)).started;
      await page.fill('#answer', six); await page.press('#answer', 'Enter'); await page.press('#answer', 'Enter').catch(() => {});
      await page.click('#answerForm button[type=submit]', { timeout: 500 }).catch(() => {});
      const peak = await peakDuring(page, 1200);
      await toFeedback(page); await page.waitForTimeout(2000);
      const a = await A(page);
      check(eng, 'six: one crack, no crowd, even after a double submit', a.started - before === 1, `${a.started - before} sources`);
      check(eng, 'six: something reached the output', a.state !== 'running' || peak > 0.01, `peak ${peak.toFixed(3)}, state ${a.state}`);
      check(eng, 'six: no source alive and no output 2 s after the score', a.live === 0 && a.alive === 0 && a.level < 1e-4, `live ${a.live}, level ${a.level}`);
      check(eng, 'no loops, no synth oscillators', a.loops === 0 && a.oscillators === 0, JSON.stringify(a));
      await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball');
      const s0 = (await A(page)).started;
      await page.click('#leaveBtn'); await page.click('#flightScreen', { force: true }).catch(() => {}); await toFeedback(page); await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball');
      await page.fill('#answer', await wrong(page)); await page.press('#answer', 'Enter'); await toFeedback(page); await page.waitForTimeout(600);
      check(eng, 'leave and wrong name are silent', (await A(page)).started === s0);
    }
    check(eng, 'no console errors (cue run)', errors.length === 0, errors.slice(0, 2).join(' | '));
    await close(); }
  // 4. muting mid-cue stops the output at once; leaving the app stops it and coming back replays nothing
  for (const how of ['mute', 'background', 'skip']) {
    const { page, close } = await newPage(type);
    await page.click('#home .sound-btn'); await page.waitForTimeout(600);
    const six = await ballWith(page, 6); if (!six) { check(eng, `${how}: found a six`, false); await close(); continue; }
    await page.fill('#answer', six); await page.press('#answer', 'Enter');
    await page.waitForFunction(() => window.__audio.live > 0, null, { timeout: 8000 }).catch(() => {});
    if (how === 'mute') await page.click('.scorebug .sound-btn');
    if (how === 'skip') await page.click('#flightScreen', { force: true });
    if (how === 'background') await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(150);
    const a = await A(page);
    check(eng, `${how}: no source left playing`, a.alive === 0, `alive ${a.alive}`);
    // a suspended context renders nothing (its analyser just keeps showing the last buffer), so suspended counts as silent
    check(eng, `${how}: output silent within 150 ms`, a.state === 'suspended' || a.level < 1e-3, `state ${a.state}, level ${a.level}`);
    if (how === 'background') {
      const s0 = a.started;
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
      await page.waitForTimeout(1500); check(eng, 'back from background: nothing replays', (await A(page)).started === s0);
      await toFeedback(page); await page.reload(); await page.waitForFunction(() => S.stage === 'feedback', null, { timeout: 15000 }); await page.waitForTimeout(800);
      const r = await A(page); check(eng, 'restored score screen: muted, no replay', r.contexts === 0 && r.pressed.every((p) => p === 'false'));
    }
    await close();
  }
  // 5. a cue file that fails to decode: silence, no errors, play goes on
  { const { page, errors, close } = await newPage(type, { cues: 'garbage' });
    await page.click('#home .sound-btn'); await page.waitForTimeout(600);
    const six = await ballWith(page, 6);
    if (six) { await page.fill('#answer', six); await page.press('#answer', 'Enter'); await toFeedback(page); }
    const a = await A(page);
    check(eng, 'failed decode: silent, the score still shows, no errors', six && a.started === 0 && errors.length === 0, `${a.started} ${errors.join(' | ')}`);
    await close(); }
}

async function idle(eng, type) { // 60 s idle on a ball (it times out, a silent dot) and 60 s idle after a six, sound on
  const { page, close } = await newPage(type);
  await page.click('#home .sound-btn'); await page.waitForTimeout(600);
  await page.click('#playPractice'); await page.waitForFunction(() => S.stage === 'ball');
  let maxLive = 0, maxLevel = 0; const s0 = (await A(page)).started;
  for (let t = 0; t < 60; t += 5) { await page.waitForTimeout(5000); const a = await A(page); maxLive = Math.max(maxLive, a.live); maxLevel = Math.max(maxLevel, a.level); }
  check(eng, '60 s idle before a shot: nothing started, silent', (await A(page)).started === s0 && maxLevel < 1e-4, `live ${maxLive}, level ${maxLevel}`);
  if ((await page.evaluate(() => S.stage)) === 'feedback') { await page.click('#nextBtn'); await page.waitForFunction(() => S.stage === 'ball'); }
  const six = await ballWith(page, 6);
  if (six) {
    await page.fill('#answer', six); await page.press('#answer', 'Enter'); await toFeedback(page); await page.waitForTimeout(2000);
    const s1 = (await A(page)).started; maxLive = 0; maxLevel = 0;
    for (let t = 0; t < 60; t += 5) { await page.waitForTimeout(5000); const a = await A(page); maxLive = Math.max(maxLive, a.live); maxLevel = Math.max(maxLevel, a.level); }
    check(eng, '60 s idle after a six: no new source, nothing alive, silent', (await A(page)).started === s1 && maxLive === 0 && maxLevel < 1e-4, `live ${maxLive}, level ${maxLevel}`);
  } else check(eng, 'idle: found a six', false);
  await close();
}

try {
  for (const [eng, type] of Object.entries({ chromium, firefox, webkit })) { await suite(eng, type); if (LONG && eng === 'chromium') await idle(eng, type); }
} finally { stop(); }
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(ROOT, 'docs', 'data', `sound-${LABEL}.json`), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: fail.length, results }, null, 1));
console.log(`${results.length - fail.length}/${results.length} sound checks passed`);
process.exit(fail.length ? 1 : 0);
