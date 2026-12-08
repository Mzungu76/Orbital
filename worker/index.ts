// Orbit: serve il gioco e abbina i giocatori del Versus.
//  /ws/queue?nick=..&stake=..  -> Lobby (coda): abbina due giocatori con la stessa puntata
//  /ws/room/<id>?nick=..       -> Room: inoltra lo stato tra i due avversari
// Tutto il resto e' servito dagli asset statici (cartella dist).

export interface Env { ASSETS: Fetcher; LOBBY: DurableObjectNamespace; ROOM: DurableObjectNamespace }

const STAKES = [75, 300, 1000];
const cleanNick = (v: string | null) => String(v || '').replace(/[<>]/g, '').trim().slice(0, 14);
const notWs = (req: Request) => req.headers.get('Upgrade') !== 'websocket';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws/queue') {
      if (notWs(req)) return new Response('Expected WebSocket', { status: 426 });
      return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(req);
    }
    const m = url.pathname.match(/^\/ws\/room\/([a-f0-9]{16})$/);
    if (m) {
      if (notWs(req)) return new Response('Expected WebSocket', { status: 426 });
      return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

function pair(): [WebSocket, WebSocket] { const p = new WebSocketPair(); return [p[0], p[1]]; }

// ---------- coda ----------
type Waiter = { ws: WebSocket; nick: string };
export class Lobby implements DurableObject {
  queues = new Map<number, Waiter[]>();
  constructor(_s: DurableObjectState, _e: Env) {}
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const nick = cleanNick(url.searchParams.get('nick')) || 'Player';
    const stake = STAKES.includes(+(url.searchParams.get('stake') || 0)) ? +(url.searchParams.get('stake')!) : 75;
    const [client, server] = pair();
    server.accept();
    const q = this.queues.get(stake) ?? []; this.queues.set(stake, q);
    const me: Waiter = { ws: server, nick };
    const drop = () => { const i = q.indexOf(me); if (i >= 0) q.splice(i, 1); };
    server.addEventListener('close', drop); server.addEventListener('error', drop);
    const other = q.shift();
    if (other) {
      const room = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
      const send = (w: Waiter, o: Waiter) => { try { w.ws.send(JSON.stringify({ t: 'match', room, nick: o.nick })); w.ws.close(1000, 'matched'); } catch {} };
      send(other, me); send(me, other);
    } else {
      q.push(me);
      setTimeout(() => { drop(); try { server.close(1000, 'timeout'); } catch {} }, 30000); // nessuno sta in coda per sempre
    }
    return new Response(null, { status: 101, webSocket: client });
  }
}

// ---------- stanza ----------
type Side = { ws: WebSocket; nick: string; lvl: number; dead: boolean; last: number };
const MAX_MSG = 200;
export class Room implements DurableObject {
  sides: Side[] = [];
  started = 0;
  constructor(_s: DurableObjectState, _e: Env) {}
  async fetch(req: Request): Promise<Response> {
    if (this.sides.length >= 2) return new Response('Room full', { status: 409 });
    const qs = new URL(req.url).searchParams, wait = qs.get('p') === '1' ? 300000 : 15000; // stanze private: 5 minuti per far arrivare l'amico
    const nick = cleanNick(qs.get('nick')) || 'Player';
    const [client, server] = pair();
    server.accept();
    const me: Side = { ws: server, nick, lvl: 1, dead: false, last: 0 };
    this.sides.push(me);
    server.addEventListener('message', ev => this.onMsg(me, ev.data));
    const gone = () => {
      const i = this.sides.indexOf(me); if (i < 0) return; this.sides.splice(i, 1);
      for (const s of this.sides) { try { s.ws.send(JSON.stringify({ t: 'left' })); } catch {} }
    };
    server.addEventListener('close', gone); server.addEventListener('error', gone);
    if (this.sides.length === 2) {
      this.started = Date.now();
      const [a, b] = this.sides;
      a.ws.send(JSON.stringify({ t: 'start', nick: b.nick })); b.ws.send(JSON.stringify({ t: 'start', nick: a.nick }));
    } else {
      setTimeout(() => { if (this.sides.length < 2) { try { server.send(JSON.stringify({ t: 'timeout' })); server.close(1000, 'timeout'); } catch {} } }, wait);
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  // Controlli leggeri: formato, frequenza e un livello plausibile per il tempo trascorso.
  onMsg(me: Side, raw: unknown) {
    if (typeof raw !== 'string' || raw.length > MAX_MSG || this.sides.length < 2) return;
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    if (!m || m.t !== 'state') return;
    const now = Date.now(); if (m.dead !== true) { if (now - me.last < 80) return; me.last = now; }
    const lvl = Math.floor(+m.lvl), progress = +m.progress, secs = (now - this.started) / 1000;
    if (!Number.isFinite(lvl) || !Number.isFinite(progress) || me.dead) return;
    if (lvl < me.lvl || lvl > 2 + secs / 4) return;             // i livelli non scendono e non salgono troppo in fretta
    me.lvl = lvl; if (m.dead === true) me.dead = true;
    const out = JSON.stringify({ t: 'state', lvl, progress: Math.max(0, Math.min(1, progress)), dead: me.dead });
    for (const s of this.sides) if (s !== me) { try { s.ws.send(out); } catch {} }
  }
}
