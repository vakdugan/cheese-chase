// Cheese Bandits: the meeting place for multiplayer. One small room for every 4-digit code.
// It introduces the devices to each other, and passes the game on where a network does not let them talk directly.
// Nothing is stored: no names, no addresses, no scores. When everybody has left, nothing is left.
const joins = new Map(); let minute = 0;
function tooMany(ip) { // nobody gets to try out codes; only counted in memory, for one minute
  const m = Math.floor(Date.now() / 6e4); if (m !== minute) { minute = m; joins.clear(); }
  const n = (joins.get(ip) || 0) + 1; joins.set(ip, n); return n > 40;
}
export default {
  async fetch(req, env) {
    const u = new URL(req.url), code = /^\/(\d{4})$/.exec(u.pathname)?.[1];
    if (req.headers.get('Upgrade') !== 'websocket') return new Response(u.pathname === '/' ? 'Cheese Bandits' : 'Not here', { status: u.pathname === '/' ? 200 : 404 });
    const r = u.searchParams.get('r'), id = u.searchParams.get('id') || '', t = u.searchParams.get('t') || '';
    if (!code || !/^[hg]$/.test(r) || !/^[a-z0-9]{12}$/.test(id) || !/^[a-z0-9]{24}$/.test(t)) return new Response('No', { status: 400 });
    if (tooMany(req.headers.get('cf-connecting-ip') || '?')) return new Response('Slow down', { status: 429 });
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  }
};

const GUESTS = 6, BIG = 16000, PER_SECOND = 90;
export class Room {
  constructor(ctx) {
    this.ctx = ctx; this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'o')); // keeps the line open without waking the room
  }
  who() { return this.ctx.getWebSockets().map(ws => ({ ws, a: ws.deserializeAttachment() || {} })).filter(o => o.ws.readyState === 1 && !o.a.gone); }
  drop(o, why) { o.ws.serializeAttachment({ ...o.a, gone: 1 }); try { o.ws.close(1000, why); } catch {} }
  alive(o) { return Date.now() - Math.max(o.a.at, this.ctx.getWebSocketAutoResponseTimestamp(o.ws)?.getTime() || 0) < 45000; }
  async fetch(req) {
    const q = new URL(req.url).searchParams, r = q.get('r'), id = q.get('id'), t = q.get('t'), [mine, theirs] = Object.values(new WebSocketPair());
    let all = this.who(), host = all.find(o => o.a.r === 'h');
    if (host && !this.alive(host)) { this.drop(host, 'old'); host = null; }
    const no = k => { theirs.accept(); theirs.send(JSON.stringify({ k })); theirs.close(1000, k); return new Response(null, { status: 101, webSocket: mine }); };
    if (r === 'h') { if (host) { if (host.a.t !== t) return no('taken'); this.drop(host, 'again'); } }
    else {
      if (!host) return no('none');
      const old = all.find(o => o.a.r === 'g' && o.a.id === id); if (old) { if (old.a.t !== t) return no('full'); this.drop(old, 'again'); }
      for (const o of all) if (o.a.r === 'g' && o !== old && !this.alive(o)) this.drop(o, 'old');
      if (this.who().filter(o => o.a.r === 'g').length >= GUESTS) return no('full');
    }
    this.ctx.acceptWebSocket(theirs); theirs.serializeAttachment({ r, id, t, at: Date.now() });
    theirs.send(JSON.stringify({ k: 'ok' }));
    all = this.who();
    if (r === 'h') { for (const o of all) if (o.a.r === 'g') theirs.send(JSON.stringify({ k: 'in', id: o.a.id })); }
    else host.ws.send(JSON.stringify({ k: 'in', id }));
    return new Response(null, { status: 101, webSocket: mine });
  }
  webSocketMessage(ws, m) {
    const a = ws.deserializeAttachment() || {}; if (typeof m !== 'string' || m.length > BIG || a.gone) return;
    const s = Math.floor(Date.now() / 1000), c = this.rate.get(a.id); if (c && c[0] === s) { if (++c[1] > PER_SECOND * (a.r === 'h' ? 4 : 1)) return; } else this.rate.set(a.id, [s, 1]);
    let d; try { d = JSON.parse(m); } catch { return; } if (!d || typeof d !== 'object') return;
    const out = JSON.stringify({ k: 'm', id: a.r === 'h' ? 'host' : a.id, s: d.s, d: d.d });
    for (const o of this.who()) if (a.r === 'h' ? o.a.r === 'g' && o.a.id === d.to : o.a.r === 'h') try { o.ws.send(out); } catch {}
  }
  webSocketClose(ws) {
    const a = ws.deserializeAttachment() || {}; this.rate.delete(a.id); if (a.gone || a.r !== 'g') return;
    for (const o of this.who()) if (o.a.r === 'h') try { o.ws.send(JSON.stringify({ k: 'out', id: a.id })); } catch {}
  }
  webSocketError(ws) { this.webSocketClose(ws); }
}
