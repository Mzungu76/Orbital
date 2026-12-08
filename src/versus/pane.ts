// Disegno del pannello "avversario" della Versus Mode: una versione semplificata
// dell'arena che mostra cosa sta facendo l'altro giocatore (pianeta, stelle, satelliti, livello, morte).
import type { Opponent } from './bot';

const TAU = Math.PI * 2;
const bg = (() => { let s = 91; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; return Array.from({ length: 70 }, () => ({ x: r(), y: r(), r: r() * 1.1 + 0.2, p: r() * 6 })); })();

export function drawOpponent(c: CanvasRenderingContext2D, w: number, h: number, headH: number, o: Opponent, t: number) {
  const v = o.view;
  c.clearRect(0, 0, w, h);
  const g = c.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, '#10153a'); g.addColorStop(1, '#04050d');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  for (const s of bg) { c.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(t + s.p)); c.fillStyle = '#dfe6ff'; c.beginPath(); c.arc(s.x * w, s.y * h, s.r, 0, TAU); c.fill(); }
  c.globalAlpha = 1;

  const k = Math.min(w, h - headH) / 520;           // scala: l'arena sta tutta nel pannello
  const cx = w / 2, cy = headH + (h - headH) / 2;
  const R = (ring: number) => (100 + 65 * ring) * k;
  const at = (a: number, rf: number) => ({ x: cx + Math.cos(a) * R(rf), y: cy + Math.sin(a) * R(rf) });

  // anelli e Sole
  for (let i = 0; i < 3; i++) { c.strokeStyle = 'rgba(160,190,255,.2)'; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, R(i), 0, TAU); c.stroke(); }
  const sg = c.createRadialGradient(cx, cy, 4, cx, cy, 80 * k); sg.addColorStop(0, 'rgba(255,200,110,.95)'); sg.addColorStop(0.35, 'rgba(255,140,60,.45)'); sg.addColorStop(1, 'rgba(255,120,50,0)');
  c.fillStyle = sg; c.beginPath(); c.arc(cx, cy, 80 * k, 0, TAU); c.fill();
  const sc = c.createRadialGradient(cx - 5 * k, cy - 5 * k, 2, cx, cy, 30 * k); sc.addColorStop(0, '#fff6c8'); sc.addColorStop(1, '#ff9a2e');
  c.fillStyle = sc; c.beginPath(); c.arc(cx, cy, 30 * k, 0, TAU); c.fill();

  // stelle
  for (const s of v.stars) {
    const p = at(s.a, s.ring), z = (s.val >= 3 ? 11 : 8) * k * (1 + 0.12 * Math.sin(t * 5 + s.a)), fade = Math.min(1, s.life);
    c.globalAlpha = fade; c.fillStyle = s.val >= 5 ? '#ff9dff' : s.val >= 3 ? '#fff0b0' : s.val === 2 ? '#6fb8ff' : '#ffd25e';
    c.shadowColor = c.fillStyle as string; c.shadowBlur = 10;
    c.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? z * 0.4 : z; const a = i / 8 * TAU - Math.PI / 2; c.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); } c.closePath(); c.fill();
    c.shadowBlur = 0; c.globalAlpha = 1;
  }
  // satelliti
  for (const s of v.sats) {
    const p = at(s.a, s.ring), z = 7 * k, blink = s.rolled && !s.deadly ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(t * 6 + s.a));
    c.save(); c.translate(p.x, p.y); c.rotate(s.a + Math.PI / 2); c.globalAlpha = blink;
    c.fillStyle = '#ff4d5e'; c.shadowColor = '#ff4d5e'; c.shadowBlur = 8; c.fillRect(-z * 0.6, -z, z * 1.2, z * 2);
    c.shadowBlur = 0; c.fillStyle = '#ffb3b9'; c.fillRect(-z * 2, -z * 0.4, z * 1.2, z * 0.8); c.fillRect(z * 0.8, -z * 0.4, z * 1.2, z * 0.8);
    c.restore(); c.globalAlpha = 1;
  }
  // pianeta e scia
  if (!o.dead) {
    for (let i = 0; i < v.trail.length - 1; i++) {
      const p0 = at(v.trail[i].a, v.trail[i].rf), p1 = at(v.trail[i + 1].a, v.trail[i + 1].rf);
      if (Math.abs(v.trail[i].a - v.trail[i + 1].a) > 1) continue;
      c.strokeStyle = `rgba(255,178,107,${i / v.trail.length * 0.8})`; c.lineWidth = 1 + 5 * k * i / v.trail.length; c.lineCap = 'round';
      c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.stroke();
    }
    const p = at(v.a, v.ringF), r = 12 * k;
    c.shadowColor = '#ffb26b'; c.shadowBlur = 16;
    const pg = c.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, 1, p.x, p.y, r); pg.addColorStop(0, '#fff2d6'); pg.addColorStop(0.5, '#ffb26b'); pg.addColorStop(1, '#a8501c');
    c.fillStyle = pg; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill(); c.shadowBlur = 0;
  } else {
    // esplosione e schermata "fuori"
    const p = at(v.a, v.ringF);
    for (let i = 0; i < 3; i++) { const q = Math.max(0, v.boomT - i * 0.15); if (q > 0 && q < 1.2) { c.strokeStyle = `rgba(255,${120 + i * 40},90,${1 - q / 1.2})`; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, q * 120 * k, 0, TAU); c.stroke(); } }
    c.fillStyle = 'rgba(4,5,13,.55)'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ff4d5e'; c.font = `800 ${Math.max(16, 26 * k)}px Orbitron, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('ELIMINATED', cx, cy);
  }
  // punti presi
  for (const p of v.pops) {
    const q = at(p.a, p.ring);
    c.globalAlpha = 1 - p.t / 0.9; c.fillStyle = '#ffe9a8'; c.font = `700 ${Math.max(11, 14 * k)}px "Space Grotesk", sans-serif`; c.textAlign = 'center';
    c.fillText('+' + p.val, q.x, q.y - 14 * k - p.t * 30); c.globalAlpha = 1;
  }
  // banner di livello
  if (v.banner && !o.dead) {
    c.globalAlpha = Math.min(1, v.banner.t * 1.5); c.fillStyle = '#ffffff'; c.font = `800 ${Math.max(16, 24 * k)}px Orbitron, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ffb26b'; c.shadowBlur = 16;
    c.fillText(v.banner.txt, cx, cy + R(2) + 26 * k > h - 8 ? h - 20 : cy + R(2) + 26 * k); c.shadowBlur = 0; c.globalAlpha = 1;
  }
}
