// Which Daily Over files may be served. The client's day key is the device's local date, so date D starts at
// D 00:00 in the earliest time zone (UTC+14), which is D-1 10:00 UTC. Anything later stays private until then.
const EARLIEST_OFFSET_MS = 14 * 3600e3;
export function dailyVisible(date, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(t) && t - EARLIEST_OFFSET_MS <= now;
}
export const dailyFromPath = (p) => { const m = /^\/data\/daily\/(\d{4}-\d{2}-\d{2})\.json$/.exec(p); return m ? m[1] : null; };
// any request under /data/daily/ (after decoding) must be exactly a visible date file; everything else passes through
export function dailyAllowed(pathname, now = Date.now()) {
  let p; try { p = decodeURIComponent(pathname); } catch { return false; }
  if (!p.toLowerCase().startsWith('/data/daily/')) return true;
  const d = dailyFromPath(p); return !!d && dailyVisible(d, now);
}
