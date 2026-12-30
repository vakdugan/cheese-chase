// Cheese Bandits leaderboard. One row per mouse: its best 2-minute game ever, and its best one this week.
// Never stored: real names, addresses, places, devices. Typed names arrive as "Sa****", and are masked again here.
const FIRST = 'Sir,Captain,Princess,Professor,Wobbly,Giggly,Sneaky,Bouncy,Stinky,Turbo,Sleepy,Dizzy,Fluffy,Jolly,Wiggly,Cheesy,Grumpy,Silly,Zoomy,Mega,Lady,Doctor,Super,Snoozy'.split(',');
const LAST = 'Squeak,Nibbles,Cheddar,Waffles,Whiskers,Pancake,Gouda,Toots,Pudding,Sprout,Bubbles,Biscuit,Pajamas,Crumbs,Popcorn,Pretzel,Pumpkin,Sneakers,Giggles,Gravy,Marshmallow,Bananaface,Snorkel,Socks'.split(',');
const COLORS = /^#[0-9a-f]{6}$/, DAY = 864e5, MOST = 250, TOP = 100, FAR = 5000;
const HEAD = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
const week = t => Math.floor((t / DAY + 3) / 7); // weeks start on Monday, UTC

function publicName(n) {
  n = String(n ?? '').slice(0, 40);
  const [a, b, ...more] = n.split(' ');
  if (!more.length && FIRST.includes(a) && LAST.includes(b)) return n;
  const l = [...n.replace(/[^\p{L}\p{N}]/gu, '')].slice(0, 2).join('');
  return (l || 'Mo') + '****';
}
async function playerId(k) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cheese-bandits:' + k));
  return [...new Uint8Array(h)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}
const okKey = k => typeof k === 'string' && /^[a-z0-9]{20,40}$/.test(k);

const SAVE = "INSERT INTO players(pid,name,color,best,best_at,wk,wbest,wbest_at,upd) VALUES(?1,?2,?3,?4,?5,?6,?4,?5,?7) " +
"ON CONFLICT(pid) DO UPDATE SET name=excluded.name,color=excluded.color,upd=excluded.upd," +
"best_at=CASE WHEN excluded.best>best THEN excluded.best_at ELSE best_at END,best=MAX(best,excluded.best)," +
"wbest_at=CASE WHEN excluded.wk>wk OR (excluded.wk=wk AND excluded.wbest>wbest) THEN excluded.wbest_at ELSE wbest_at END," +
"wbest=CASE WHEN excluded.wk>wk THEN excluded.wbest WHEN excluded.wk=wk THEN MAX(wbest,excluded.wbest) ELSE wbest END," +
"wk=MAX(wk,excluded.wk)";

let kept = null; const calls = new Map(); let minute = 0;
function tooMany(ip) { // only counted in memory, for one minute
  const m = Math.floor(Date.now() / 6e4); if (m !== minute) { minute = m; calls.clear(); }
  const n = (calls.get(ip) || 0) + 1; calls.set(ip, n); return n > 90;
}
async function lists(db, now, fresh) {
  if (!fresh && kept && now - kept.t < 10000 && kept.wk === week(now)) return kept;
  const [w, a] = await db.batch([
    db.prepare('SELECT pid,name,color,wbest AS p FROM players WHERE wk=?1 ORDER BY wbest DESC,wbest_at,pid LIMIT ' + TOP).bind(week(now)),
    db.prepare('SELECT pid,name,color,best AS p FROM players ORDER BY best DESC,best_at,pid LIMIT ' + TOP)]);
  return kept = { t: now, wk: week(now), week: w.results, all: a.results };
}
async function place(db, L, pid, me, now) { // where one mouse stands, also outside the top 100
  const i = L.findIndex(r => r.pid === pid); if (i >= 0) return [i + 1, L[i].p];
  if (!me) return null;
  const [p, at, w] = me; if (!p) return null;
  const q = w ? db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM players WHERE wk=?4 AND (wbest>?1 OR (wbest=?1 AND (wbest_at<?2 OR (wbest_at=?2 AND pid<?3)))) LIMIT ' + FAR + ')').bind(p, at, pid, week(now))
    : db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM players WHERE best>?1 OR (best=?1 AND (best_at<?2 OR (best_at=?2 AND pid<?3))) LIMIT ' + FAR + ')').bind(p, at, pid);
  return [(await q.first('n')) + 1, p];
}
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...HEAD, 'access-control-allow-methods': 'GET,POST', 'access-control-allow-headers': 'content-type' } });
    const no = (status, why) => new Response(JSON.stringify({ ok: 0, why }), { status, headers: HEAD });
    if (req.method !== 'POST' && req.method !== 'GET') return no(405, 'method');
    if (tooMany(req.headers.get('cf-connecting-ip') || '?')) return no(429, 'slow down');
    try {
      const db = env.DB, now = Date.now(); let d = {};
      if (req.method === 'POST') { const t = await req.text(); if (t.length > 6000) return no(413, 'too big'); try { d = JSON.parse(t) || {}; } catch { return no(400, 'json'); } }
      const rows = [];
      for (const r of Array.isArray(d.rows) ? d.rows.slice(0, 10) : []) {
        if (!r || !okKey(r.k) || !Number.isInteger(r.p) || r.p < 1 || r.p > MOST) continue;
        const at = Number.isFinite(r.at) && r.at <= now && r.at > now - 60 * DAY ? Math.floor(r.at) : now;
        rows.push(db.prepare(SAVE).bind(await playerId(r.k), publicName(r.n), COLORS.test(r.h) ? r.h : '#d32f3c', r.p, at, week(at), now));
      }
      if (rows.length) { if (Math.random() < .005) rows.push(db.prepare('DELETE FROM players WHERE upd<?1').bind(now - 400 * DAY)); await db.batch(rows); }
      let L = await lists(db, now, rows.length > 0); const me = {};
      if (okKey(d.k)) {
        const pid = await playerId(d.k), m = await db.prepare('SELECT * FROM players WHERE pid=?1').bind(pid).first();
        const mw = m && m.wk === week(now) ? [m.wbest, m.wbest_at, 1] : null, ma = m ? [m.best, m.best_at, 0] : null;
        me.week = await place(db, L.week, pid, mw, now); me.all = await place(db, L.all, pid, ma, now);
        if ((me.week && me.week[0] <= TOP && L.week[me.week[0] - 1]?.pid !== pid) || (me.all && me.all[0] <= TOP && L.all[me.all[0] - 1]?.pid !== pid)) L = await lists(db, now, true);
      }
      const out = l => l.map(r => [r.name, r.color, r.p]);
      return new Response(JSON.stringify({ ok: 1, week: out(L.week), all: out(L.all), me, far: FAR, wk: L.wk }), { headers: HEAD });
    } catch (e) { console.error(e); return no(500, 'server'); }
  }
};
