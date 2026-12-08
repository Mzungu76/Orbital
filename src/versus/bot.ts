// Avversario simulato per la Versus Mode.
// Un avversario online dovra' solo esporre la stessa forma (`Opponent`): nickname, livello,
// avanzamento, stato (vivo/morto) e `view`, lo snapshot che il pannello laterale disegna.

export interface LevelInfo { target: number; maxSat: number; satSpeed: number; gap: number; pSpeed: number }
export interface OppSat { ring: number; a: number; w: number; life: number; rolled: boolean; deadly: boolean }
export interface OppStar { ring: number; a: number; val: number; life: number; chase: boolean }
export interface OppView {
  a: number; ringF: number; dir: number;
  sats: OppSat[]; stars: OppStar[];
  trail: { a: number; rf: number }[];
  pops: { ring: number; a: number; t: number; val: number }[];
  banner: { t: number; txt: string } | null;
  boomT: number;
}
export interface Opponent {
  readonly nick: string;
  readonly lvl: number;
  readonly progress: number;
  readonly dead: boolean;
  readonly view: OppView;
  update(dt: number): void;
}

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const norm = (x: number) => { x %= TAU; if (x > Math.PI) x -= TAU; if (x < -Math.PI) x += TAU; return x; };
const STAR_VALUES = [1, 1, 1, 1, 1, 2, 3, 5];

export function createBot(nick: string, level: (n: number) => LevelInfo): Opponent {
  const skill = rand(0.45, 0.7);   // quante stelle insegue davvero
  const missBase = rand(0.004, 0.007); // probabilita' base di sbagliare una schivata (cresce col livello)
  let n = 1, pts = 0, dead = false, tr = 1, starT = 0.5, satT = 2, wanderT = rand(2, 4);
  const v: OppView = { a: -Math.PI / 2, ringF: 1, dir: 1, sats: [], stars: [], trail: [], pops: [], banner: { t: 1.6, txt: 'LEVEL 1' }, boomT: 0 };

  function update(dt: number) {
    if (v.banner) { v.banner.t -= dt; if (v.banner.t <= 0) v.banner = null; }
    for (const p of v.pops) p.t += dt;
    v.pops = v.pops.filter(p => p.t < 0.9);
    if (dead) { v.boomT += dt; return; }
    const L = level(n);
    v.a = norm(v.a + v.dir * L.pSpeed * dt);
    v.ringF += (tr - v.ringF) * Math.min(1, dt * 8);
    const ring = Math.round(v.ringF);
    v.trail.push({ a: v.a, rf: v.ringF }); if (v.trail.length > 20) v.trail.shift();

    // stelle: compaiono, il bot ne insegue una parte e le raccoglie passandoci sopra
    starT -= dt;
    if (starT <= 0 && v.stars.length < (n >= 3 ? 3 : 2)) {
      v.stars.push({ ring: Math.floor(rand(0, 3)), a: rand(-Math.PI, Math.PI), val: STAR_VALUES[Math.floor(rand(0, STAR_VALUES.length))], life: rand(6, 9), chase: Math.random() < skill });
      starT = rand(0.6, 1.6);
    } else if (starT <= 0) starT = 0.4;
    let chasing = false;
    for (const s of v.stars) {
      s.life -= dt;
      const ahead = norm((s.a - v.a) * v.dir);
      if (s.chase && ahead > 0 && ahead < 1.2 && !chasing) { tr = s.ring; chasing = true; }
      if (s.ring === ring && Math.abs(norm(s.a - v.a)) < 0.16) {
        s.life = -1; pts += s.val; v.pops.push({ ring: s.ring, a: s.a, t: 0, val: s.val });
      }
    }
    v.stars = v.stars.filter(s => s.life > 0);

    // satelliti: piu' ce ne sono, piu' e' probabile sbagliare una schivata
    satT -= dt;
    if (satT <= 0 && v.sats.length < Math.min(L.maxSat, 6)) {
      v.sats.push({ ring: Math.floor(rand(0, 3)), a: rand(-Math.PI, Math.PI), w: (Math.random() < 0.5 ? -1 : 1) * L.satSpeed * rand(0.45, 0.8), life: rand(9, 14), rolled: false, deadly: false });
      satT = L.gap;
    } else if (satT <= 0) satT = 0.5;
    const miss = missBase + 0.0045 * n;
    for (const s of v.sats) {
      s.a = norm(s.a + s.w * dt); s.life -= dt;
      const ahead = norm((s.a - v.a) * v.dir);
      if (s.ring === ring && !s.rolled && ahead > 0 && ahead < 0.6) {
        s.rolled = true;
        if (Math.random() < miss) s.deadly = true;
        else { tr = ring === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1; chasing = true; }
      }
      if (s.deadly && s.ring === ring && Math.abs(norm(s.a - v.a)) < 0.13) { dead = true; v.boomT = 0; return; }
    }
    v.sats = v.sats.filter(s => s.life > 0);

    // senza stelle da inseguire il bot vaga: cambia anello o inverte il senso
    wanderT -= dt;
    if (wanderT <= 0) {
      wanderT = rand(2.5, 5.5);
      if (!chasing) { if (Math.random() < 0.25) v.dir *= -1; else tr = Math.max(0, Math.min(2, tr + (Math.random() < 0.5 ? -1 : 1))); }
    }

    // livello
    let tg: number;
    while (pts >= (tg = level(n).target)) {
      pts -= tg; n++; v.sats = []; satT = 1.8;
      v.banner = { t: 1.6, txt: 'LEVEL ' + n };
    }
  }

  return { nick, get lvl() { return n; }, get progress() { return pts / level(n).target; }, get dead() { return dead; }, view: v, update };
}
