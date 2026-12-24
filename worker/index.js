// Silly Point backend: one Cloudflare Worker that serves the game (web/) and a small API.
// Scores are worked out on the server from the player picks, so nobody can post 36 by hand.
//   POST /api/score          {date, uid, name, picks[6]}         daily over → global board + every league you are in
//   GET  /api/board?date=&uid=                                      today's global board
//   POST /api/league         {name, uid}                           create a friends league → {code}
//   GET  /api/league/CODE?date=&uid=                               league: today + all-time table
//   POST /api/challenge      {pack, over, pv?, uid, name, picks[6]} start a head-to-head on a practice over → {id}  (pv 2 = rules v2 packs, pv 3 = newer selector packs)
//   GET  /api/challenge/ID                                         challenge: the over + everyone's scores
//   POST /api/challenge/ID   {uid, name, picks[6]}                 answer a challenge
import { DurableObject } from 'cloudflare:workers';
import { score } from './score.js';
import { dailyAllowed } from './dates.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const bad = (msg, status = 400) => json({ error: msg }, status);
const clean = (s) => String(s || '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 20);
const okUid = (u) => typeof u === 'string' && /^[a-z0-9]{8,32}$/i.test(u);
const okPicks = (p) => Array.isArray(p) && p.length === 6 && p.every((x) => x === null || (Number.isInteger(x) && x >= 0 && x < 100000));
const code = (n) => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(n))) s += a[b % a.length]; return s; };

async function asset(env, req, path) {
  const r = await env.ASSETS.fetch(new Request(new URL(path, req.url)));
  return r.ok ? r.json() : null;
}
// challenges made before rules v2 have no pv and keep scoring against the original packs
// pv 3 = rules v2 packs from the newer question selector (data/practice3, served once released)
const practicePath = (pv, pack) => (pv === 3 ? `/data/practice3/${pack}.json` : pv === 2 ? `/data/practice2/${pack}.json` : `/data/practice/${pack}.json`);
const stub = (env, name) => env.BOARD.get(env.BOARD.idFromName(name));
const dayOk = (d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const t = Date.parse(d + 'T00:00:00Z'); return Math.abs(t - Date.now()) < 40 * 3600e3; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url); const p = url.pathname;
    // future Daily Overs stay private until their date has started somewhere (local wrangler dev is exempt for tests)
    if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname) && !dailyAllowed(p)) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (p === '/api/score' && req.method === 'POST') {
        const b = await req.json(); const name = clean(b.name);
        if (!dayOk(b.date) || !okUid(b.uid) || !name || !okPicks(b.picks)) return bad('bad score');
        const over = await asset(env, req, `/data/daily/${b.date}.json`);
        if (!over) return bad('no over for that day', 404);
        // the over file carries its rules version; a client on another version is told, never silently rescored
        if (b.v != null && b.v !== (over.v || 1)) return bad('schedule version mismatch', 409);
        const s = score(over.balls, b.picks);
        const row = { day: b.date, uid: b.uid, name, total: s.total, runs: s.runs };
        const g = await stub(env, 'global').add(row);
        for (const c of (Array.isArray(b.leagues) ? b.leagues : []).slice(0, 10)) if (/^[A-Z0-9]{6}$/.test(c)) await stub(env, 'lg:' + c).add(row, true);
        return json({ ...s, ...g });
      }
      if (p === '/api/board' && req.method === 'GET') {
        const d = url.searchParams.get('date'); if (!dayOk(d)) return bad('bad date');
        return json(await stub(env, 'global').board(d, url.searchParams.get('uid') || ''));
      }
      if (p === '/api/league' && req.method === 'POST') {
        const b = await req.json(); const name = clean(b.name); if (!name || !okUid(b.uid)) return bad('bad league');
        const c = code(6); await stub(env, 'lg:' + c).init({ kind: 'league', name, owner: b.uid, created: Date.now() });
        return json({ code: c, name });
      }
      let m;
      if ((m = p.match(/^\/api\/league\/([A-Z0-9]{6})$/)) && req.method === 'GET') {
        const s = stub(env, 'lg:' + m[1]); const meta = await s.meta(); if (!meta) return bad('no such league', 404);
        const d = url.searchParams.get('date');
        const { owner, ...pub } = meta;
        return json({ code: m[1], ...pub, today: dayOk(d) ? await s.board(d, url.searchParams.get('uid') || '') : null, table: await s.table() });
      }
      if (p === '/api/challenge' && req.method === 'POST') {
        const b = await req.json(); const name = clean(b.name);
        const pv = b.pv === 2 || b.pv === 3 ? b.pv : 1;
        if (!okUid(b.uid) || !name || !okPicks(b.picks) || !Number.isInteger(b.pack) || !Number.isInteger(b.over)) return bad('bad challenge');
        const pack = await asset(env, req, practicePath(pv, b.pack)); const balls = pack && pack[b.over]; if (!balls) return bad('no such over', 404);
        const id = code(8); const s = stub(env, 'ch:' + id);
        await s.init({ kind: 'challenge', pack: b.pack, over: b.over, pv, owner: name, created: Date.now() });
        const sc = score(balls, b.picks); await s.add({ day: 'c', uid: b.uid, name, total: sc.total, runs: sc.runs, picks: b.picks });
        return json({ id, ...sc });
      }
      if ((m = p.match(/^\/api\/challenge\/([A-Z0-9]{8})$/))) {
        const s = stub(env, 'ch:' + m[1]); const meta = await s.meta(); if (!meta) return bad('no such challenge', 404);
        if (req.method === 'POST') {
          const b = await req.json(); const name = clean(b.name); if (!okUid(b.uid) || !name || !okPicks(b.picks)) return bad('bad answer');
          const pack = await asset(env, req, practicePath(meta.pv, meta.pack)); const sc = score(pack[meta.over], b.picks);
          await s.add({ day: 'c', uid: b.uid, name, total: sc.total, runs: sc.runs, picks: b.picks });
        }
        return json({ id: m[1], ...meta, players: await s.entries('c') });
      }
      return bad('not found', 404);
    } catch (e) { return bad('server error: ' + e.message, 500); }
  },
};

// One object per board: "global", "lg:CODE" (a friends league) or "ch:ID" (a challenge). SQLite inside.
export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (day TEXT, uid TEXT, name TEXT, total INTEGER, runs TEXT, picks TEXT, ts INTEGER, PRIMARY KEY (day, uid));
      CREATE INDEX IF NOT EXISTS by_day ON scores (day, total DESC, ts);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);`);
  }
  async init(meta) { this.sql.exec('INSERT OR REPLACE INTO meta VALUES (?, ?)', 'meta', JSON.stringify(meta)); }
  async meta() { const r = this.sql.exec("SELECT v FROM meta WHERE k = 'meta'").toArray(); return r.length ? JSON.parse(r[0].v) : null; }
  // first score of the day counts; later tries are ignored
  async add(row, needMeta = false) {
    if (needMeta && !(await this.meta())) return {};
    this.sql.exec('INSERT OR IGNORE INTO scores VALUES (?, ?, ?, ?, ?, ?, ?)', row.day, row.uid, row.name, row.total, JSON.stringify(row.runs), JSON.stringify(row.picks || null), Date.now());
    if (needMeta) this.sql.exec('UPDATE scores SET name = ? WHERE uid = ?', row.name, row.uid); // keep one name per friend
    return this.board(row.day, row.uid);
  }
  async board(day, uid) {
    const top = this.sql.exec('SELECT uid, name, total, runs FROM scores WHERE day = ? ORDER BY total DESC, ts LIMIT 50', day).toArray()
      .map((r) => ({ name: r.name, total: r.total, runs: JSON.parse(r.runs), me: r.uid === uid }));
    const played = this.sql.exec('SELECT COUNT(*) AS n, AVG(total) AS avg FROM scores WHERE day = ?', day).one();
    const hist = Array(37).fill(0); for (const r of this.sql.exec('SELECT total, COUNT(*) AS n FROM scores WHERE day = ? GROUP BY total', day)) hist[r.total] = r.n;
    let you = null;
    const mine = this.sql.exec('SELECT total, ts FROM scores WHERE day = ? AND uid = ?', day, uid).toArray()[0];
    if (mine) you = { total: mine.total, rank: this.sql.exec('SELECT COUNT(*) AS n FROM scores WHERE day = ? AND (total > ? OR (total = ? AND ts < ?))', day, mine.total, mine.total, mine.ts).one().n + 1 };
    return { day, played: played.n, avg: played.avg == null ? null : Math.round(played.avg * 10) / 10, top, hist, you };
  }
  async table() {
    return this.sql.exec('SELECT name, SUM(total) AS runs, COUNT(*) AS days, MAX(total) AS best FROM scores GROUP BY uid ORDER BY runs DESC LIMIT 50').toArray();
  }
  async entries(day) {
    return this.sql.exec('SELECT name, total, runs, picks FROM scores WHERE day = ? ORDER BY ts', day).toArray()
      .map((r) => ({ name: r.name, total: r.total, runs: JSON.parse(r.runs) })); // picks stay private: no spoilers before you bat
  }
}
