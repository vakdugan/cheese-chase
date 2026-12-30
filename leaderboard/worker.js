// Cheese Bandits leaderboard. Every game adds to a mouse's points: this week and all time.
// Never stored: real names, addresses, places, devices. Typed names arrive as "Sa****", and are masked again here.
const FIRST = 'Sir,Captain,Princess,Professor,Wobbly,Giggly,Sneaky,Bouncy,Stinky,Turbo,Sleepy,Dizzy,Fluffy,Jolly,Wiggly,Cheesy,Grumpy,Silly,Zoomy,Mega,Lady,Doctor,Super,Snoozy'.split(',');
const LAST = 'Squeak,Nibbles,Cheddar,Waffles,Whiskers,Pancake,Gouda,Toots,Pudding,Sprout,Bubbles,Biscuit,Pajamas,Crumbs,Popcorn,Pretzel,Pumpkin,Sneakers,Giggles,Gravy,Marshmallow,Bananaface,Snorkel,Socks'.split(',');
const COLORS = /^#[0-9a-f]{6}$/, DAY = 864e5, MOST = 125, LONG = 10, TOP = 100, FAR = 5000;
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

// one game of one mouse: a game sent twice, or sent again with more points, only adds the difference
function save(db, pid, name, color, p, g, at, now) {
  const wk = week(at), had = "COALESCE((SELECT p FROM games WHERE pid=?1 AND g=?2),0)", fresh = "NOT EXISTS(SELECT 1 FROM games WHERE pid=?1 AND g=?2)";
  return [
    db.prepare("INSERT INTO mice(pid,name,color,total,total_at,wk,wtotal,wtotal_at,games,upd) VALUES(?1,?2,?3,0,?4,?5,0,?4,0,?6) ON CONFLICT(pid) DO UPDATE SET name=excluded.name,color=excluded.color,upd=excluded.upd").bind(pid, name, color, at, wk, now),
    db.prepare("UPDATE mice SET total_at=CASE WHEN ?3>" + had + " THEN MAX(total_at,?4) ELSE total_at END, total=total+MAX(0,?3-" + had + "), games=games+" + fresh + ", wtotal=CASE WHEN ?5>wk THEN ?3 WHEN ?5=wk THEN wtotal+MAX(0,?3-" + had + ") ELSE wtotal END, wtotal_at=CASE WHEN ?5>=wk THEN MAX(wtotal_at,?4) ELSE wtotal_at END, wk=MAX(wk,?5) WHERE pid=?1").bind(pid, g, p, at, wk),
    db.prepare("INSERT INTO games(pid,g,p,at) VALUES(?1,?2,?3,?4) ON CONFLICT(pid,g) DO UPDATE SET p=MAX(p,excluded.p)").bind(pid, g, p, at)];
}

let kept = null; const calls = new Map(); let minute = 0;
function tooMany(ip) { // only counted in memory, for one minute
  const m = Math.floor(Date.now() / 6e4); if (m !== minute) { minute = m; calls.clear(); }
  const n = (calls.get(ip) || 0) + 1; calls.set(ip, n); return n > 90;
}
async function lists(db, now, fresh) {
  if (!fresh && kept && now - kept.t < 1500 && kept.wk === week(now)) return kept;
  const [w, a] = await db.batch([
    db.prepare('SELECT pid,name,color,wtotal AS p FROM mice WHERE wk=?1 ORDER BY wtotal DESC,wtotal_at,pid LIMIT ' + TOP).bind(week(now)),
    db.prepare('SELECT pid,name,color,total AS p FROM mice ORDER BY total DESC,total_at,pid LIMIT ' + TOP)]);
  return kept = { t: now, wk: week(now), week: w.results, all: a.results };
}
async function place(db, L, pid, me, now) { // where one mouse stands, also outside the top 100
  const i = L.findIndex(r => r.pid === pid); if (i >= 0) return [i + 1, L[i].p];
  if (!me) return null;
  const [p, at, w] = me;
  const q = w ? db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM mice WHERE wk=?4 AND (wtotal>?1 OR (wtotal=?1 AND (wtotal_at<?2 OR (wtotal_at=?2 AND pid<?3)))) LIMIT ' + FAR + ')').bind(p, at, pid, week(now))
    : db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM mice WHERE total>?1 OR (total=?1 AND (total_at<?2 OR (total_at=?2 AND pid<?3))) LIMIT ' + FAR + ')').bind(p, at, pid);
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
      if (d.forget === 1 && okKey(d.k)) { // "Delete my scores"
        const pid = await playerId(d.k); await db.batch([db.prepare('DELETE FROM games WHERE pid=?1').bind(pid), db.prepare('DELETE FROM mice WHERE pid=?1').bind(pid)]); kept = null;
        return new Response(JSON.stringify({ ok: 1, forgotten: 1 }), { headers: HEAD });
      }
      const rows = [];
      for (const r of Array.isArray(d.rows) ? d.rows.slice(0, 10) : []) {
        const m = r?.m === undefined ? 2 : r.m;
        if (!r || !okKey(r.k) || !Number.isInteger(m) || m < 1 || m > LONG || !Number.isInteger(r.p) || r.p < 0 || r.p > MOST * m) continue;
        const at = Number.isFinite(r.at) && r.at <= now && r.at > now - 60 * DAY ? Math.floor(r.at) : now, pid = await playerId(r.k);
        const g = typeof r.g === 'string' && /^[a-z0-9]{8,24}$/.test(r.g) ? r.g : 't' + at;
        if ((await db.prepare('SELECT COUNT(*) AS n FROM games WHERE pid=?1 AND at>?2').bind(pid, now - 36e5).first('n')) >= 80) continue; // nobody plays 80 games in an hour
        rows.push(...save(db, pid, publicName(r.n), COLORS.test(r.h) ? r.h : '#d32f3c', r.p, g, at, now));
      }
      if (rows.length) { if (Math.random() < .005) rows.push(db.prepare('DELETE FROM mice WHERE upd<?1').bind(now - 400 * DAY), db.prepare('DELETE FROM games WHERE at<?1').bind(now - 70 * DAY)); await db.batch(rows); }
      let L = await lists(db, now, rows.length > 0); const me = {};
      if (okKey(d.k)) {
        const pid = await playerId(d.k), m = await db.prepare('SELECT * FROM mice WHERE pid=?1').bind(pid).first();
        const mw = m && m.wk === week(now) ? [m.wtotal, m.wtotal_at, 1] : null, ma = m ? [m.total, m.total_at, 0] : null;
        me.week = await place(db, L.week, pid, mw, now); me.all = await place(db, L.all, pid, ma, now);
        if ((me.week && me.week[0] <= TOP && L.week[me.week[0] - 1]?.pid !== pid) || (me.all && me.all[0] <= TOP && L.all[me.all[0] - 1]?.pid !== pid)) L = await lists(db, now, true);
      }
      const out = l => l.map(r => [r.name, r.color, r.p]);
      return new Response(JSON.stringify({ ok: 1, week: out(L.week), all: out(L.all), me, far: FAR, wk: L.wk }), { headers: HEAD });
    } catch (e) { console.error(e); return no(500, 'server'); }
  }
};
