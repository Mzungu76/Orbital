// @ts-nocheck — codice legacy, da tipizzare gradualmente
import './style.css';
import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/800.css';
import '@fontsource/orbitron/900.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import { registerSW } from 'virtual:pwa-register';
import { t as tr, plural, setLang, getLang, detectLang, applyStatic, LANGS } from './i18n';
// Istanza "avversario": un iframe che carica una copia della pagina (srcdoc) e si riconosce dal nome.
// Cosi' funziona anche quando il gioco e' aperto in un visualizzatore o da file, senza un indirizzo a cui ricaricarsi.
const IS_BOT = window.name.startsWith('orbit-bot');
const PRISTINE_HTML = IS_BOT ? '' : '<!DOCTYPE html>' + document.documentElement.outerHTML;
if(!IS_BOT) registerSW({ immediate: true });
(() => {
// Istanza "avversario" (iframe della Versus Mode): e' il gioco vero, ma senza interfaccia, audio, salvataggi
// e senza input umano. La guida un pilota automatico che usa solo le azioni del giocatore.
const BOT = IS_BOT;
const BOT_Q = new URLSearchParams(window.name.split('?')[1] || '');
setLang(detectLang(BOT ? BOT_Q.get('lang') : (() => { try{ return localStorage.getItem('orbita-lang'); }catch(e){ return null; } })()));
let botScale = 0; // l'avversario usa la stessa scala del giocatore
if(BOT){
  document.body.classList.add('bot');
  const mem = {'orbita-gfx': BOT_Q.get('gfx') || null};
  try{ Object.defineProperty(window, 'localStorage', {value: {getItem: k => (k in mem ? mem[k] : null), setItem(){}, removeItem(){}}}); }catch(e){}
}
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);
let W, H, DPR, S, cx, cy, radii = [], bgStars = [];
// ---------- qualità grafica: low / medium / high (auto sceglie in base al dispositivo) ----------
const GFX_LV = {
  superlow:{dpr:.75, bloom:false, starK:.18, sunCorona:0, sunRes:.5, planetRes:.6, satLight:false, starFx:false, trailLayers:1, sparks:0, landRes:.75, fps:30},
  low:    {dpr:1,   bloom:false, starK:.4, sunCorona:10, sunRes:.8, planetRes:.75, satLight:false, starFx:false, trailLayers:1, sparks:.35, landRes:1},
  medium: {dpr:1.5, bloom:true,  starK:.7, sunCorona:18, sunRes:1.2, planetRes:1,  satLight:true,  starFx:true,  trailLayers:2, sparks:.7,  landRes:1.5},
  high:   {dpr:2,   bloom:true,  starK:1,  sunCorona:28, sunRes:1.5, planetRes:1,  satLight:true,  starFx:true,  trailLayers:4, sparks:1,   landRes:2},
};
const isPhone = (() => { try{ return matchMedia('(pointer:coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent); }catch(e){ return false; } })();
let gfxPref = 'auto'; try{ gfxPref = localStorage.getItem('orbita-gfx') || 'auto'; }catch(e){}
if(!GFX_LV[gfxPref] && gfxPref!=='auto') gfxPref = 'auto';
let gfxLevel = gfxPref==='auto' ? (isPhone ? 'medium' : 'high') : gfxPref;
let G = GFX_LV[gfxLevel];
function applyGfx(level){
  gfxLevel = level; G = GFX_LV[level]; Q.frames = 0; Q.ema = 1/60;
  resize(); if(typeof sprCache!=='undefined') sprCache.clear();
  if(state==='land' && LS) LS.scene = buildLand();
  updGfxUI();
}
function setGfxPref(p){
  gfxPref = p; try{ localStorage.setItem('orbita-gfx', p); }catch(e){}
  applyGfx(p==='auto' ? (isPhone ? 'medium' : 'high') : p);
}
const GFX_NAME = {superlow:'Super Low', low:'Low', medium:'Medium', high:'High'};
function updGfxUI(){
  document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.q===gfxPref));
  document.querySelectorAll('.gnote').forEach(n => n.textContent = gfxPref==='auto' ? tr('Auto chose {x}', {x: tr(GFX_NAME[gfxLevel])}) : '');
}

const VS = {on:false, t:0, opp:null, pending:null, decided:null, endIn:0, token:0, split:false, sendT:0};
const vsPane = document.getElementById('vsPane');
// Schermo diviso della Versus Mode: portrait (telefono) = sopra/sotto, landscape (PC) = sinistra/destra
function vsLayoutClasses(){
  const portrait = innerHeight >= innerWidth;
  document.body.classList.toggle('vsTB', VS.split && portrait);
  document.body.classList.toggle('vsLR', VS.split && !portrait);
}
function resize(){
  DPR = Math.min(window.devicePixelRatio || 1, G.dpr);
  vsLayoutClasses();
  W = innerWidth; H = innerHeight;
  if(VS.split){ if(innerHeight >= innerWidth) H = Math.floor(innerHeight/2); else W = Math.floor(innerWidth/2); }
  cv.style.width = VS.split ? W + 'px' : ''; cv.style.height = VS.split ? H + 'px' : '';
  cv.width = W*DPR; cv.height = H*DPR;
  ctx.setTransform(DPR,0,0,DPR,0,0);
  S = BOT && botScale ? botScale : Math.min(innerWidth, innerHeight) / 580; // la scala non cambia con lo schermo diviso: gli anelli restano uguali
  cx = W/2; cy = H/2 + 28*S;
  radii = [100*S, 165*S, 230*S];
  bgStars = Array.from({length: Math.round(W*H/2600*G.starK)}, () => ({x:Math.random()*W, y:Math.random()*H, r:Math.random()*1.3+.2, t:Math.random()*6}));
  buildSky();
  buildMilkyWay();
}

// ---------- galassie lontane ----------
let galaxies = [], nebulaLayer = null;
const rr = (a,b) => a + Math.random()*(b-a);
function makeGalaxy(kind, R){
  const k = document.createElement('canvas'), size = Math.ceil(R*2);
  k.width = k.height = size; const c = k.getContext('2d'), m = R;
  if(kind === 'elliptical'){
    const g = c.createRadialGradient(m,m,0,m,m,R);
    g.addColorStop(0,'rgba(255,236,205,.9)'); g.addColorStop(.25,'rgba(255,205,160,.45)');
    g.addColorStop(.6,'rgba(220,170,140,.12)'); g.addColorStop(1,'rgba(200,150,130,0)');
    c.fillStyle = g; c.fillRect(0,0,size,size);
    return k;
  }
  const arms = kind === 'barred' ? 2 : (Math.random() < .5 ? 2 : 3), hue = rr(195, 275), twist = rr(3.4, 5);
  const halo = c.createRadialGradient(m,m,0,m,m,R);
  halo.addColorStop(0,`hsla(${hue},60%,70%,.18)`); halo.addColorStop(1,`hsla(${hue},60%,60%,0)`);
  c.fillStyle = halo; c.fillRect(0,0,size,size);
  const n = Math.round(R*30);
  for(let i=0;i<n;i++){
    const t = Math.pow(Math.random(), .75), r = (kind==='barred' ? .18 + t*.8 : t*.95) * R;
    const arm = Math.floor(Math.random()*arms);
    const a = arm*Math.PI*2/arms + t*twist + rr(-.4,.4)*(1.1 - t*.6);
    let x = m + Math.cos(a)*r, y = m + Math.sin(a)*r;
    const warm = t < .22;
    c.fillStyle = `hsla(${warm ? rr(30,50) : hue + rr(-25,25)},85%,${warm ? 85 : rr(65,85)}%,${rr(.12,.55)})`;
    const d = rr(.6,1.7); c.fillRect(x, y, d, d);
    if(!warm && Math.random() < .012){ c.fillStyle = 'hsla(330,90%,72%,.7)'; c.beginPath(); c.arc(x,y,rr(1,1.8),0,Math.PI*2); c.fill(); }
  }
  if(kind === 'barred'){
    c.save(); c.translate(m,m);
    const b = c.createLinearGradient(-R*.25,0,R*.25,0);
    b.addColorStop(0,'rgba(255,225,180,0)'); b.addColorStop(.5,'rgba(255,230,190,.55)'); b.addColorStop(1,'rgba(255,225,180,0)');
    c.fillStyle = b; c.fillRect(-R*.25,-R*.05,R*.5,R*.1); c.restore();
  }
  const core = c.createRadialGradient(m,m,0,m,m,R*.3);
  core.addColorStop(0,'rgba(255,248,230,1)'); core.addColorStop(.35,'rgba(255,225,180,.6)'); core.addColorStop(1,'rgba(255,210,170,0)');
  c.fillStyle = core; c.fillRect(0,0,size,size);
  return k;
}
function makeDisk(R, hue){
  // stelle del disco: ognuna orbita da sola, più veloce vicino al centro (rotazione differenziale)
  const disk = [];
  for(let i=0;i<260;i++){
    const t = Math.pow(Math.random(), .8), r = (.08 + t*.9)*R;
    disk.push({r, a:Math.random()*Math.PI*2, s:rr(.7,1.6), g: t < .25 ? 0 : (Math.random()<.85 ? 1 : 2)});
  }
  return {disk, cols:['rgba(255,236,200,.7)', `hsla(${hue},80%,80%,.55)`, 'rgba(255,150,210,.7)']};
}
function newGalaxy(kind, R, x, y){
  const hue = rr(195, 275), dir = Math.random()<.5 ? -1 : 1;
  const sp = rr(1.8, 3.5) * Math.min(W,H)/600, ang = rr(0, Math.PI*2);
  return Object.assign({k:makeGalaxy(kind, R), kind, x, y, R,
    tilt: kind==='elliptical' ? rr(.55,.8) : rr(.3,.8), orient:rr(0,Math.PI), spin:rr(0,6),
    rot: rr(.012,.02)*dir,              // rotazione del disegno dei bracci (lenta e rigida)
    vx: Math.cos(ang)*sp, vy: Math.sin(ang)*sp, alpha: rr(.55,.85)},
    kind==='elliptical' ? {} : makeDisk(R, hue), {dir});
}
function buildSky(){
  // nebulose: grandi nuvole colorate molto tenui
  nebulaLayer = document.createElement('canvas'); nebulaLayer.width = W; nebulaLayer.height = H;
  const nc = nebulaLayer.getContext('2d');
  for(let i=0;i<3;i++){
    const x = rr(0,W), y = rr(0,H), r = rr(.3,.5)*Math.max(W,H), h = [280,200,330][i];
    const g = nc.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,`hsla(${h},70%,55%,.08)`); g.addColorStop(.5,`hsla(${h},70%,45%,.035)`); g.addColorStop(1,`hsla(${h},70%,40%,0)`);
    nc.fillStyle = g; nc.fillRect(0,0,W,H);
  }
  // tre galassie: una media e due piccole, lontane dagli anelli
  galaxies = [];
  const big = Math.min(W,H), plan = [['spiral', .16], [Math.random()<.5?'barred':'spiral', .09], [Math.random()<.5?'elliptical':'spiral', .07]];
  for(const [kind, f] of plan){
    for(let tries=0; tries<80; tries++){
      const x = rr(0,W), y = rr(0,H), R = f*big;
      if(tries < 60 && Math.hypot(x-cx, y-cy) < radii[2] + R*.6) continue;
      if(tries < 60 && galaxies.some(g => Math.hypot(g.x-x, g.y-y) < g.R + R + 30)) continue;
      galaxies.push(newGalaxy(kind, R, x, y)); break;
    }
  }
}
let skyLast = 0;
function drawSky(){
  const dt = Math.min(.05, Math.max(0, time - skyLast)); skyLast = time;
  for(const g of galaxies){
    // deriva lenta nel cielo; quando esce da un lato rientra dall'altro
    g.x += g.vx*dt; g.y += g.vy*dt;
    const m = g.R*1.2;
    if(g.x < -m) g.x = W + m; else if(g.x > W + m) g.x = -m;
    if(g.y < -m) g.y = H + m; else if(g.y > H + m) g.y = -m;
    g.spin += g.rot*dt;
    ctx.save(); ctx.globalAlpha = g.alpha;
    ctx.translate(g.x, g.y); ctx.rotate(g.orient); ctx.scale(1, g.tilt); ctx.rotate(g.spin);
    ctx.drawImage(g.k, -g.R, -g.R, g.R*2, g.R*2);
    if(g.disk){
      for(let c=0;c<3;c++){
        ctx.fillStyle = g.cols[c];
        for(const p of g.disk){
          if(p.g !== c) continue;
          p.a += g.dir * dt * .03 * g.R / (p.r + g.R*.15); // stelle del disco: centro più veloce
          ctx.fillRect(Math.cos(p.a)*p.r, Math.sin(p.a)*p.r, p.s, p.s);
        }
      }
    }
    ctx.restore();
  }
}
// ---------- rumore procedurale (per texture di pianeti, Sole e Via Lattea) ----------
function makeNoise(seed){
  let s = (seed >>> 0) || 1; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const perm = Array.from({length:256}, (_, i) => i);
  for(let i=255;i>0;i--){ const j = Math.floor(rnd()*(i+1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  const P = new Uint16Array(512); for(let i=0;i<512;i++) P[i] = perm[i & 255];
  const G = new Float32Array(256); for(let i=0;i<256;i++) G[i] = rnd();
  return function(x, y, p){ // value noise, periodico in x con periodo p
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const x0 = ((xi % p) + p) % p, x1 = (x0 + 1) % p;
    const y0 = yi & 255, y1 = (yi + 1) & 255;
    const a = G[P[(x0 & 255) + P[y0]]], b = G[P[(x1 & 255) + P[y0]]], c = G[P[(x0 & 255) + P[y1]]], d = G[P[(x1 & 255) + P[y1]]];
    const u = xf*xf*(3-2*xf), v = yf*yf*(3-2*yf);
    return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v;
  };
}
function fbm(n, x, y, p, oct){
  let a = .5, f = 1, s = 0, t = 0;
  for(let o=0;o<oct;o++){ s += a * n(x*f, y*f, p*f); t += a; a *= .5; f *= 2; }
  return s / t;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (a, b, v) => { const t = clamp01((v-a)/(b-a)); return t*t*(3-2*t); };
const mix3 = (c1, c2, t) => [c1[0]+(c2[0]-c1[0])*t, c1[1]+(c2[1]-c1[1])*t, c1[2]+(c2[2]-c1[2])*t];
function pal(stops, t){
  t = clamp01(t);
  for(let i=1;i<stops.length;i++) if(t <= stops[i][0]){ const [t0,c0] = stops[i-1], [t1,c1] = stops[i]; return mix3(c0, c1, (t-t0)/(t1-t0)); }
  return stops[stops.length-1][1];
}
const hashStr = str => { let h = 2166136261; for(const ch of str){ h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------- cielo: Via Lattea, stelle a strati, vignettatura, bloom ----------
let bgLayer = null, mwLayer = null, vignette = null, skyStars = [], starSprites = {}, bloomA = null, bloomB = null, bloomC = null;
function starSprite(rgb){
  const key = rgb.join(','); if(starSprites[key]) return starSprites[key];
  const k = document.createElement('canvas'); k.width = k.height = 48; const c = k.getContext('2d');
  const g = c.createRadialGradient(24,24,0,24,24,24);
  g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(.12,`rgba(${key},.9)`); g.addColorStop(.35,`rgba(${key},.18)`); g.addColorStop(1,`rgba(${key},0)`);
  c.fillStyle = g; c.fillRect(0,0,48,48);
  c.globalCompositeOperation = 'lighter';
  for(const [w,h] of [[48,1.4],[1.4,48]]){
    const lg = w > h ? c.createLinearGradient(0,0,48,0) : c.createLinearGradient(0,0,0,48);
    lg.addColorStop(0,`rgba(${key},0)`); lg.addColorStop(.5,'rgba(255,255,255,.85)'); lg.addColorStop(1,`rgba(${key},0)`);
    c.fillStyle = lg; c.fillRect(24-w/2, 24-h/2, w, h);
  }
  return starSprites[key] = k;
}
function buildMilkyWay(){
  const sc = 3, w = Math.ceil(W/sc), h = Math.ceil(H/sc);
  mwLayer = document.createElement('canvas'); mwLayer.width = w; mwLayer.height = h;
  const c = mwLayer.getContext('2d'), img = c.createImageData(w, h), d = img.data;
  const n = makeNoise(Math.random()*1e9), n2 = makeNoise(Math.random()*1e9);
  const ang = rr(-.75, -.35) + (Math.random() < .5 ? 0 : Math.PI/2.2), nx = Math.cos(ang), ny = Math.sin(ang);
  const x0 = W*rr(.35,.65), y0 = H*rr(.35,.65), M = Math.max(W, H);
  const BIG = 1e6;
  for(let py=0;py<h;py++) for(let px=0;px<w;px++){
    const X = px*sc, Y = py*sc;
    const along = ((X-x0)*nx + (Y-y0)*ny) / M, perp = (-(X-x0)*ny + (Y-y0)*nx) / M;
    const width = .13 + .06*fbm(n2, along*4+50, 3, BIG, 3);
    const dens = Math.exp(-(perp/width)*(perp/width));
    if(dens < .01) continue;
    const cl = fbm(n, X/140, Y/140, BIG, 5);
    let v = dens * (.25 + 1.1*cl*cl);
    const dust = fbm(n2, X/70+30, Y/70, BIG, 4);
    v *= 1 - .8 * smooth(.48, .68, dust) * Math.exp(-Math.pow(perp/(width*.5), 2));
    const core = Math.exp(-Math.pow(along/.35, 2));
    const col = mix3([120,140,255], [255,215,170], core*dens);
    const a = clamp01(v * .36);
    const i = (py*w + px)*4; d[i] = col[0]; d[i+1] = col[1]; d[i+2] = col[2]; d[i+3] = a*255;
  }
  c.putImageData(img, 0, 0);
  // stelle: più dense lungo la banda
  const TEMP = [[155,176,255],[190,205,255],[225,232,255],[255,255,255],[255,244,225],[255,214,170],[255,180,130]];
  skyStars = [];
  const N = Math.round(W*H/1500*G.starK);
  for(let i=0;i<N*1.6 && skyStars.length<N;i++){
    const X = Math.random()*W, Y = Math.random()*H;
    const perp = (-(X-x0)*ny + (Y-y0)*nx) / M;
    const band = Math.exp(-Math.pow(perp/.15, 2));
    if(Math.random() > .35 + band*.65) continue;
    const layer = Math.random() < .6 ? 0 : Math.random() < .7 ? 1 : 2;
    const col = TEMP[Math.floor(Math.random()*TEMP.length)];
    const bright = Math.random() < (layer===2 ? .14 : .012);
    skyStars.push({x:X, y:Y, layer, col, str:`rgb(${col[0]},${col[1]},${col[2]})`, r:(layer+1)*rr(.35,.6), a:rr(.35,.95), t:rr(0,7), tw:rr(.6,2.2),
      sprite: bright ? starSprite(col) : null, ss: rr(10,22)});
  }
  // vignettatura
  vignette = document.createElement('canvas'); vignette.width = W; vignette.height = H;
  const vc = vignette.getContext('2d'), vg = vc.createRadialGradient(W/2,H/2,Math.min(W,H)*.35,W/2,H/2,Math.hypot(W,H)*.6);
  vg.addColorStop(0,'rgba(0,0,8,0)'); vg.addColorStop(1,'rgba(0,0,8,.62)');
  vc.fillStyle = vg; vc.fillRect(0,0,W,H);
  // canvas per il bloom
  const mk = f => { const k = document.createElement('canvas'); k.width = Math.max(1, Math.ceil(W/f)); k.height = Math.max(1, Math.ceil(H/f)); return k; };
  bloomA = mk(6); bloomB = mk(14);
  // sfondo fisso pre-composto: gradiente + Via Lattea + nebulose + alone lontano del Sole + vignettatura
  bgLayer = document.createElement('canvas'); bgLayer.width = Math.ceil(W*Math.min(DPR,1.5)); bgLayer.height = Math.ceil(H*Math.min(DPR,1.5));
  const bc = bgLayer.getContext('2d'), k = bgLayer.width/W; bc.scale(k, k);
  const g = bc.createRadialGradient(cx,cy,0,cx,cy,Math.max(W,H)*.8);
  g.addColorStop(0,'#120e2a'); g.addColorStop(.45,'#070819'); g.addColorStop(1,'#020309');
  bc.fillStyle = g; bc.fillRect(0,0,W,H);
  bc.globalCompositeOperation = 'lighter';
  bc.drawImage(mwLayer, 0, 0, W, H);
  if(nebulaLayer) bc.drawImage(nebulaLayer, 0, 0, W, H);
  const R0 = 40*S, sg = bc.createRadialGradient(cx,cy,R0*.8,cx,cy,R0*7);
  sg.addColorStop(0,'rgba(255,150,60,.30)'); sg.addColorStop(.25,'rgba(255,100,40,.10)'); sg.addColorStop(1,'rgba(255,80,30,0)');
  bc.fillStyle = sg; bc.beginPath(); bc.arc(cx,cy,R0*7,0,Math.PI*2); bc.fill();
  bc.globalCompositeOperation = 'source-over';
  bc.drawImage(vignette, 0, 0, W, H);
}
function drawBackdrop(){
  if(bgLayer) ctx.drawImage(bgLayer, 0, 0, W, H);
  drawSky();
  // stelle con parallasse leggera
  const pa = (P && (state==='play'||state==='pause'||state==='dying')) ? P.a : time*.05;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for(const s of skyStars){
    const off = (s.layer+1)*2.2, x = s.x + Math.cos(pa)*off, y = s.y + Math.sin(pa)*off;
    const tw = .65 + .35*Math.sin(time*s.tw + s.t);
    if(s.sprite){ ctx.globalAlpha = s.a*tw; const z = s.ss*(.85+.15*tw); ctx.drawImage(s.sprite, x-z/2, y-z/2, z, z); }
    else { ctx.globalAlpha = s.a*tw; ctx.fillStyle = s.str; ctx.fillRect(x, y, s.r, s.r); }
  }
  ctx.restore();
}
// qualità automatica: se il dispositivo fatica, il bloom a tutto schermo si spegne da solo
const Q = {bloom:true, ema:1/60, frames:0};
function trackQuality(dt){
  if(dt <= 0) return;
  Q.ema = Q.ema*.96 + dt*.04; Q.frames++;
  // in Auto, se il dispositivo fatica scende da solo di un livello
  if(gfxPref==='auto' && gfxLevel!=='superlow' && state!=='land' && Q.frames > 180 && Q.ema > (G.fps ? 1/24 : 1/40)) applyGfx({high:'medium', medium:'low', low:'superlow'}[gfxLevel]);
}
function bloom(){
  if(!bloomA || !G.bloom) return;
  const a = bloomA.getContext('2d'), b = bloomB.getContext('2d');
  a.globalCompositeOperation = 'copy'; a.drawImage(cv, 0, 0, bloomA.width, bloomA.height);
  a.globalCompositeOperation = 'multiply'; a.drawImage(bloomA, 0, 0); a.drawImage(bloomA, 0, 0); // tiene solo le parti più luminose
  b.globalCompositeOperation = 'copy'; b.imageSmoothingQuality = 'high'; b.drawImage(bloomA, 0, 0, bloomB.width, bloomB.height);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 1; ctx.drawImage(bloomB, 0, 0, W, H);
  ctx.restore();
}

addEventListener('resize', resize); resize();

// ---------- pianeti ----------
const PLANETS = [
  {id:'terra',    name:'Earth',    price:0,    mult:1,   c:['#7cc4ff','#2a6fd6','#0b2a66'], land:'#4caf6a', glow:'#6fc8ff'},
  {id:'mercurio', name:'Mercury', price:40,   mult:1.1, c:['#d9d3cc','#9a938c','#4a4540'], craters:true},
  {id:'venere',   name:'Venus',   price:100,  mult:1.25,c:['#fff1c4','#e3b96a','#8a5d22'], bands:['rgba(255,240,200,.25)','rgba(180,120,50,.2)'], glow:'#ffd98a'},
  {id:'marte',    name:'Mars',    price:200,  mult:1.4, c:['#ffb08a','#d0532a','#5e1d0c'], craters:true, cap:true},
  {id:'giove',    name:'Jupiter',    price:380,  mult:1.6, c:['#f5e1c4','#c99766','#6b4425'], bands:['rgba(150,90,50,.55)','rgba(255,245,225,.5)','rgba(190,120,70,.5)'], spot:true},
  {id:'saturno',  name:'Saturn',  price:650,  mult:1.85,c:['#fff0c8','#e2c27f','#7d6131'], bands:['rgba(200,160,90,.4)','rgba(255,250,225,.35)'], ring:'#e8d39d'},
  {id:'urano',    name:'Uranus',    price:1000, mult:2.1, c:['#e2ffff','#8fe1e6','#2c7f8c'], ring:'rgba(200,250,255,.5)', thinRing:true, glow:'#9ff4ff'},
  {id:'nettuno',  name:'Neptune',  price:1600, mult:2.5, c:['#9fc6ff','#3d63e0','#121f73'], bands:['rgba(120,170,255,.3)'], spot:true, glow:'#6b8dff'},
];
const byId = id => PLANETS.find(p => p.id === id);

// ---------- texture procedurali e sfere 3D ----------
const TW = 256, TH = 128, TAU = Math.PI*2;
const ATM  = {terra:[80,150,255], venere:[255,215,150], marte:[255,140,100], giove:[255,215,170], saturno:[255,225,170], urano:[140,240,255], nettuno:[90,130,255]};
const TILT = {terra:.41, mercurio:0, venere:.05, marte:.44, giove:.05, saturno:.47, urano:1.35, nettuno:.49, sun:.12};
const SPIN = {terra:.06, mercurio:.02, venere:.015, marte:.06, giove:.11, saturno:.1, urano:.07, nettuno:.075};
function genTexture(id){
  const n = makeNoise(hashStr(id)), n2 = makeNoise(hashStr(id) + 977);
  const rgb = new Uint8ClampedArray(TW*TH*3);
  let cloud = null, lights = null, spec = null;
  if(id === 'terra'){ cloud = new Uint8ClampedArray(TW*TH); lights = new Uint8ClampedArray(TW*TH); spec = new Uint8ClampedArray(TW*TH); }
  const craters = id === 'mercurio' ? Array.from({length:70}, () => [rr(0,TW), rr(8,TH-8), rr(2,9)]) : null;
  for(let y=0;y<TH;y++){
    const lat = y/(TH-1), pol = Math.abs(lat-.5)*2;
    for(let x=0;x<TW;x++){
      const u = x/TW*6, v = y/TH*3, i = y*TW + x;
      let c;
      if(id === 'terra'){
        const h = fbm(n, u, v, 6, 6);
        const ice = pol > .93 - (h-.5)*.4;
        if(h < .52){ c = mix3([30,110,190],[6,22,70], clamp01((.52-h)*4)); spec[i] = 255; }
        else {
          const e = (h-.52)/.48, m = fbm(n2, u*2, v*2, 12, 4);
          c = mix3([60,125,55],[140,130,80], clamp01(e*2.2));
          if(pol < .45 && m < .47) c = mix3(c, [205,175,115], smooth(.47,.38,m));
          if(e > .4) c = mix3(c, [115,105,95], smooth(.4,.7,e));
          const city = n2(u*18, v*18, 108);
          if(pol < .8 && city > .7) lights[i] = clamp01((city-.7)/.25)*255;
        }
        if(ice) c = [235,243,252];
        let cl = fbm(n2, u*2+7.3, v*2.6, 12, 5);
        cl += .12*Math.sin(lat*28 + cl*7);
        cloud[i] = smooth(.5, .74, cl) * 235 * (pol > .9 ? .6 : 1);
      } else if(id === 'mercurio'){
        const b = fbm(n, u*1.5, v*1.5, 9, 6); c = [95+b*110, 92+b*105, 88+b*100];
        for(const [cx2, cy2, cr] of craters){
          let dx = Math.abs(x-cx2); dx = Math.min(dx, TW-dx); const dd = Math.hypot(dx, (y-cy2)*1.6)/cr;
          if(dd < 1) c = mix3(c, [60,58,56], .45*(1-dd*dd)); else if(dd < 1.25) c = mix3(c, [200,196,190], .35*(1.25-dd)/.25);
        }
      } else if(id === 'venere'){
        const t = lat*4 + (fbm(n, u, v, 6, 5)-.5)*2.4;
        c = pal([[0,[236,208,150]],[.5,[205,160,95]],[1,[245,228,180]]], t - Math.floor(t));
      } else if(id === 'marte'){
        const b = fbm(n, u, v, 6, 6), d = fbm(n2, u*1.5, v*1.5, 9, 5);
        c = mix3([205,100,55],[150,62,35], b);
        c = mix3(c, [85,42,32], smooth(.52,.65,d));
        if(pol > .86 + (b-.5)*.1) c = [240,236,232];
      } else if(id === 'giove' || id === 'saturno'){
        const J = id === 'giove';
        const t = lat*(J?9:7) + (fbm(n, u*1.5, v*2, 9, 5)-.5)*(J?1.7:.6)*(1-pol*.5);
        c = J ? pal([[0,[238,220,190]],[.3,[205,155,110]],[.55,[150,95,65]],[.8,[244,234,218]],[1,[238,220,190]]], t - Math.floor(t))
              : pal([[0,[232,208,155]],[.5,[208,178,118]],[1,[242,228,188]]], t - Math.floor(t));
        if(J){ let dx = Math.abs(x - TW*.3); dx = Math.min(dx, TW-dx); const dd = Math.hypot(dx/20, (y - TH*.64)/6.5);
               if(dd < 1) c = mix3(c, [196,88,58], (1-dd*dd)*.9); }
      } else if(id === 'urano'){
        const b = fbm(n, u, v*2, 6, 4);
        c = mix3([168,226,232],[140,206,220], clamp01(Math.sin(lat*12)*.25 + .5 + (b-.5)*.3));
      } else if(id === 'nettuno'){
        const t = lat*5 + (fbm(n, u, v, 6, 5)-.5)*1.3;
        c = pal([[0,[62,104,225]],[.5,[36,64,175]],[1,[92,142,240]]], t - Math.floor(t));
        let dx = Math.abs(x - TW*.62); dx = Math.min(dx, TW-dx); const dd = Math.hypot(dx/14, (y - TH*.6)/5);
        if(dd < 1) c = mix3(c, [22,34,110], (1-dd*dd)*.9);
        const wst = fbm(n2, u*3, v*10, 18, 3); if(wst > .66) c = mix3(c, [235,240,255], smooth(.66,.8,wst)*.85);
      } else if(id === 'sun'){
        const g = fbm(n, u*4, v*4, 24, 5), big = fbm(n2, u, v, 6, 4);
        c = pal([[0,[190,55,8]],[.4,[250,125,25]],[.65,[255,195,80]],[1,[255,248,215]]], g*1.15 - .08 + (big-.5)*.3);
        const spot = fbm(n2, u*1.5+3, v*1.5, 9, 4);
        if(pol > .15 && pol < .55 && spot > .7) c = mix3(c, [70,20,5], smooth(.7,.8,spot));
      }
      const k = i*3; rgb[k] = c[0]; rgb[k+1] = c[1]; rgb[k+2] = c[2];
    }
  }
  return {rgb, cloud, lights, spec};
}
const TEX = {}; const tex = id => TEX[id] || (TEX[id] = genTexture(id));
const MAPS = {};
function sphereMap(D, tilt){
  const key = D + '|' + tilt; if(MAPS[key]) return MAPS[key];
  const R = D/2, ct = Math.cos(tilt), st = Math.sin(tilt);
  const idx = [], nx = [], ny = [], nz = [], u0 = [], ty = [], al = [];
  for(let py=0;py<D;py++) for(let px=0;px<D;px++){
    const X = (px+.5-R)/R, Y = (py+.5-R)/R, q = X*X + Y*Y, dist = Math.sqrt(q);
    if(dist > 1 + 1/R) continue;
    const Z = Math.sqrt(Math.max(0, 1 - Math.min(q, 1)));
    const tx = X*ct - Y*st, tyy = X*st + Y*ct;
    const lon = Math.atan2(tx, Z), lat = Math.asin(Math.max(-1, Math.min(1, tyy)));
    idx.push((py*D + px)*4); nx.push(X); ny.push(Y); nz.push(Z); u0.push(lon/TAU);
    ty.push(Math.min(TH-1, Math.max(0, ((lat/Math.PI + .5)*TH) | 0))); al.push(clamp01((1-dist)*R + .5));
  }
  return MAPS[key] = {idx:Int32Array.from(idx), nx:Float32Array.from(nx), ny:Float32Array.from(ny), nz:Float32Array.from(nz),
    u0:Float32Array.from(u0), ty:Int32Array.from(ty), al:Float32Array.from(al)};
}
function renderSphere(canvas, T, D, rot, L, atm, tilt, crot, emissive){
  if(canvas.width !== D){ canvas.width = canvas.height = D; canvas._img = null; }
  const c = canvas.getContext('2d');
  if(!canvas._img) canvas._img = c.createImageData(D, D);
  const d = canvas._img.data, m = sphereMap(D, tilt), N = m.idx.length, rgb = T.rgb;
  let Hx = 0, Hy = 0, Hz = 1;
  if(L){ Hx = L[0]; Hy = L[1]; Hz = L[2] + 1; const hl = Math.hypot(Hx, Hy, Hz); Hx /= hl; Hy /= hl; Hz /= hl; }
  for(let i=0;i<N;i++){
    let uu = m.u0[i] + rot; uu -= Math.floor(uu);
    const row = m.ty[i]*TW, t = row + ((uu*TW) | 0), k = t*3;
    let r = rgb[k], g = rgb[k+1], b = rgb[k+2];
    const X = m.nx[i], Y = m.ny[i], Z = m.nz[i];
    if(emissive){
      let u2 = m.u0[i] + crot; u2 -= Math.floor(u2); const k2 = (row + ((u2*TW) | 0))*3;
      const limb = .42 + .58*Math.pow(Z, .55);
      r = (r + rgb[k2])*.5*limb*1.12; g = (g + rgb[k2+1])*.5*limb*1.05; b = (b + rgb[k2+2])*.5*limb;
    } else {
      const ndl = X*L[0] + Y*L[1] + Z*L[2];
      let lit = ndl > 0 ? Math.min(1, ndl*1.2) : 0;
      let ca = 0;
      if(T.cloud){
        let uc = m.u0[i] + crot; uc -= Math.floor(uc); ca = T.cloud[row + ((uc*TW) | 0)]/255;
        r += (248-r)*ca; g += (250-g)*ca; b += (255-b)*ca;
      }
      const sh = .035 + lit;
      r *= sh; g *= sh; b *= sh;
      if(T.spec && T.spec[t] && ndl > 0){
        const nh = X*Hx + Y*Hy + Z*Hz;
        if(nh > .8){ const s = Math.pow(nh, 70)*(1-ca)*240; r += s; g += s*.95; b += s*.85; }
      }
      if(T.lights && ndl < .12){
        const lv = T.lights[t];
        if(lv){ const f = Math.min(1, (.12-ndl)*5)*(1-ca)*lv/255; r += 255*f; g += 175*f; b += 80*f; }
      }
      if(atm){
        const f = Math.pow(1-Z, 2.4), la = Math.max(0, ndl*1.3 + .3);
        r += atm[0]*f*la; g += atm[1]*f*la; b += atm[2]*f*la;
      }
    }
    const j = m.idx[i]; d[j] = r; d[j+1] = g; d[j+2] = b; d[j+3] = 255*m.al[i];
  }
  c.putImageData(canvas._img, 0, 0);
}
const RINGS = {
  saturno: {tilt:-.38, flat:.3, bands:[[1.3,.12,'rgba(170,150,115,.45)'],[1.5,.22,'rgba(225,205,160,.85)'],[1.68,.12,'rgba(240,222,180,.9)'],
            [1.8,.05,'rgba(60,50,40,.35)'],[1.93,.16,'rgba(215,195,150,.75)'],[2.08,.05,'rgba(190,175,140,.45)']]},
  urano:   {tilt:1.15, flat:.24, bands:[[1.55,.05,'rgba(190,240,255,.55)'],[1.72,.03,'rgba(190,240,255,.35)']]},
};
function drawRings(c, id, x, y, r, half){
  const R = RINGS[id]; if(!R) return;
  c.save(); c.lineCap = 'butt';
  for(const [f, w, col] of R.bands){
    c.strokeStyle = col; c.lineWidth = r*w; c.beginPath();
    c.ellipse(x, y, r*f, r*f*R.flat, R.tilt, half === 'back' ? Math.PI : 0, half === 'back' ? TAU : Math.PI);
    c.stroke();
  }
  c.restore();
}
const scratch = document.createElement('canvas');
function drawPlanet(c, def, x, y, r, light, spin, dpr = 1, lz = .3){
  const D = Math.max(8, Math.ceil(r*2*dpr));
  const lx = Math.cos(light)*.95, ly = Math.sin(light)*.95, ln = Math.hypot(lx, ly, lz), L = [lx/ln, ly/ln, lz/ln];
  const A = ATM[def.id];
  if(A){ // alone dell'atmosfera, più forte dal lato illuminato
    const g = c.createRadialGradient(x + L[0]*r*.25, y + L[1]*r*.25, r*.85, x, y, r*1.55);
    g.addColorStop(0, `rgba(${A[0]},${A[1]},${A[2]},.45)`); g.addColorStop(1, `rgba(${A[0]},${A[1]},${A[2]},0)`);
    c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.beginPath(); c.arc(x, y, r*1.6, 0, TAU); c.fill(); c.restore();
  }
  drawRings(c, def.id, x, y, r, 'back');
  renderSphere(scratch, tex(def.id), D, spin*(SPIN[def.id]||.06), L, A, TILT[def.id]||0, spin*(SPIN[def.id]||.06)*1.35, false);
  c.drawImage(scratch, x - r, y - r, r*2, r*2);
  drawRings(c, def.id, x, y, r, 'front');
}
const icons = {};
PLANETS.forEach(p => {
  const k = document.createElement('canvas'); k.width = k.height = 168;
  drawPlanet(k.getContext('2d'), p, 84, 84, RINGS[p.id] ? 34 : 48, -2.3, 1.2, 1, .75);
  icons[p.id] = k.toDataURL();
});

// ---------- Sole ----------
const sunCanvas = document.createElement('canvas'); let proms = [], promT = 0;
function drawSun(dt){
  const R = 40*S*(1 + Math.sin(time*1.3)*.012);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  let g = ctx.createRadialGradient(cx,cy,R*.9,cx,cy,R*2.2);
  g.addColorStop(0,'rgba(255,215,140,.75)'); g.addColorStop(.35,'rgba(255,160,70,.25)'); g.addColorStop(1,'rgba(255,120,40,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx,cy,R*2.2,0,TAU); ctx.fill();
  // filamenti della corona
  for(let i=0, NC = G.sunCorona;i<NC;i++){
    const a = i/NC*TAU + time*.015 + Math.sin(i*7.3)*.1;
    const len = R*(1.45 + .35*Math.sin(time*.6 + i*2.3) + .25*Math.sin(time*1.1 + i*5.1) + (i%3===0 ? .4 : 0));
    const w = .055 + .03*Math.sin(i*3.7);
    const sg = ctx.createRadialGradient(cx,cy,R*.95,cx,cy,len);
    sg.addColorStop(0,'rgba(255,205,140,.30)'); sg.addColorStop(1,'rgba(255,160,90,0)');
    ctx.fillStyle = sg; ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a-w)*R*.95, cy + Math.sin(a-w)*R*.95);
    ctx.quadraticCurveTo(cx + Math.cos(a)*len*.7, cy + Math.sin(a)*len*.7, cx + Math.cos(a)*len, cy + Math.sin(a)*len);
    ctx.quadraticCurveTo(cx + Math.cos(a)*len*.7, cy + Math.sin(a)*len*.7, cx + Math.cos(a+w)*R*.95, cy + Math.sin(a+w)*R*.95);
    ctx.fill();
  }
  ctx.restore();
  // superficie che ribolle: due strati della texture che ruotano a velocità diverse
  const D = Math.ceil(R*2*Math.min(DPR, G.sunRes));
  renderSphere(sunCanvas, tex('sun'), D, time*.008, null, null, TILT.sun, time*.013 + .37, true);
  ctx.drawImage(sunCanvas, cx-R, cy-R, R*2, R*2);
  // protuberanze sul bordo
  promT -= dt;
  if(promT <= 0 && proms.length < 3){ proms.push({a:rr(0,TAU), w:rr(.12,.28), h:rr(.35,.8), life:0, max:rr(3,6)}); promT = rr(1,2.5); }
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for(const p of proms){
    p.life += dt; const k = Math.sin(Math.min(1, p.life/p.max)*Math.PI), hh = R*(1 + p.h*k);
    const x1 = cx + Math.cos(p.a-p.w)*R*.97, y1 = cy + Math.sin(p.a-p.w)*R*.97, x2 = cx + Math.cos(p.a+p.w)*R*.97, y2 = cy + Math.sin(p.a+p.w)*R*.97;
    const qx = cx + Math.cos(p.a)*hh*1.25, qy = cy + Math.sin(p.a)*hh*1.25;
    for(const [lw, col] of [[6,`rgba(255,90,40,${.25*k})`],[2.6,`rgba(255,150,80,${.6*k})`],[1,`rgba(255,230,180,${.8*k})`]]){
      ctx.strokeStyle = col; ctx.lineWidth = lw*S; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.quadraticCurveTo(qx,qy,x2,y2); ctx.stroke();
    }
  }
  proms = proms.filter(p => p.life < p.max);
  // bagliore anamorfico
  const fl = ctx.createLinearGradient(cx - R*6, 0, cx + R*6, 0);
  fl.addColorStop(0,'rgba(255,190,120,0)'); fl.addColorStop(.5,'rgba(255,220,170,.35)'); fl.addColorStop(1,'rgba(255,190,120,0)');
  ctx.fillStyle = fl; ctx.fillRect(cx - R*6, cy - 1.2*S, R*12, 2.4*S);
  ctx.restore();
}

// ---------- scia del pianeta ----------
let sparks = [], ghosts = [], ripples = [];
function trailUpdate(dt){
  if(state === 'play' && P){
    const h = P.hist, [x, y] = pos(P.a, P.r), last = h[h.length-1];
    if(!last || Math.hypot(x - last.x, y - last.y) > 1.5) h.push({a:P.a, r:P.r, t:time, x, y});
    while(h.length && time - h[0].t > .85) h.shift();
    const jumping = Math.abs(radii[P.ring] - P.r) > 2*S;
    const n = jumping ? Math.round(7*G.sparks) : (Math.random() < .6*G.sparks ? 1 : 0);
    for(let i=0;i<n;i++){
      const life = rand(.5, 1.2);
      sparks.push({a:P.a - P.dir*rand(0,.04), r:P.r + rand(-5,5)*S, vr:rand(-1,1)*(jumping ? 45 : 14)*S,
        va:-P.dir*rand(.04,.3), life, max:life, size:rand(.6,1.9)*S, white:Math.random() < .35, tw:rand(0,6)});
    }
    if(jumping){
      P.ghostT -= dt;
      if(P.ghostT <= 0){ ghosts.push({x, y, life:.5, max:.5}); P.ghostT = .03; }
    }
    if(P.wasJumping && !jumping){
      ripples.push({a:P.a, r:radii[P.ring], t:0, max:1});
      const A = trailAtm();
      wave(x, y, 40*S, `rgb(${A[0]},${A[1]},${A[2]})`, .55, 3);
    }
    P.wasJumping = jumping;
  }
  for(const s of sparks){ s.a += s.va*dt; s.r += s.vr*dt; s.vr *= .95; s.life -= dt; }
  sparks = sparks.filter(s => s.life > 0);
  for(const g of ghosts) g.life -= dt;
  ghosts = ghosts.filter(g => g.life > 0);
  for(const r of ripples) r.t += dt;
  ripples = ripples.filter(r => r.t < r.max);
}
function drawTrail(){
  if(state !== 'play' && state !== 'pause') return;
  const A = trailAtm(), col = a => `rgba(${A[0]},${A[1]},${A[2]},${a})`;
  const lite = [Math.min(255, A[0]+90), Math.min(255, A[1]+90), Math.min(255, A[2]+90)];
  const colL = a => `rgba(${lite[0]},${lite[1]},${lite[2]},${a})`;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';

  // onde di luce che corrono lungo l'anello d'arrivo
  for(const r of ripples){
    const p = r.t/r.max, e = 1 - Math.pow(1-p, 3), d = .05 + e*1.1, f = 1 - p;
    ctx.lineCap = 'round';
    for(const [lw, al] of [[7, .12], [2.6, .45], [1, .9]]){
      ctx.strokeStyle = lw === 1 ? `rgba(255,255,255,${al*f})` : col(al*f); ctx.lineWidth = lw*S*(.4 + f*.6);
      ctx.beginPath(); ctx.arc(cx, cy, r.r, r.a - d, r.a + d); ctx.stroke();
    }
    for(const sg of [-1, 1]){ // punti luminosi alle due estremità
      const [ex, ey] = pos(r.a + sg*d, r.r);
      const gg = ctx.createRadialGradient(ex, ey, 0, ex, ey, 9*S);
      gg.addColorStop(0, `rgba(255,255,255,${.9*f})`); gg.addColorStop(.3, colL(.5*f)); gg.addColorStop(1, col(0));
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(ex, ey, 9*S, 0, TAU); ctx.fill();
    }
  }

  // immagini fantasma durante il salto
  for(const g of ghosts){
    const f = g.life/g.max, rr2 = 13*S*(1 + (1-f)*.5);
    const gg = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, rr2);
    gg.addColorStop(0, colL(.35*f)); gg.addColorStop(.55, col(.18*f)); gg.addColorStop(1, col(0));
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(g.x, g.y, rr2, 0, TAU); ctx.fill();
  }

  // nastro principale
  const h = P.hist;
  if(h.length >= 3){
    const [hx, hy] = pos(P.a, P.r);
    let pts = h.map(p => pos(p.a, p.r)); pts.push([hx, hy]);
    const rs = h.map(p => p.r); rs.push(P.r);
    const n = pts.length;
    // percorso ammorbidito (la testa resta attaccata al pianeta)
    for(let pass=0; pass<2; pass++){
      const sm = pts.map(p => p.slice());
      for(let i=1;i<n-1;i++){ sm[i][0] = (pts[i-1][0] + pts[i][0]*2 + pts[i+1][0])/4; sm[i][1] = (pts[i-1][1] + pts[i][1]*2 + pts[i+1][1])/4; }
      pts = sm;
    }
    const nx = new Float32Array(n), ny = new Float32Array(n), jk = new Float32Array(n);
    let maxD = 1;
    for(let i=0;i<n;i++){
      const p0 = pts[Math.max(0, i-3)], p1 = pts[Math.min(n-1, i+3)];
      let tx = p1[0]-p0[0], ty = p1[1]-p0[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      nx[i] = -ty; ny[i] = tx;
      const dr = Math.abs(rs[Math.min(n-1, i+1)] - rs[Math.max(0, i-1)]);
      jk[i] = clamp01(dr/tl*1.6);
      maxD = Math.max(maxD, Math.hypot(pts[i][0]-hx, pts[i][1]-hy));
    }
    // allarga e ammorbidisce la "spinta" del salto
    const jks = new Float32Array(n);
    for(let i=0;i<n;i++){ let s2 = 0, c = 0; for(let k=-3;k<=3;k++){ const j = i+k; if(j>=0 && j<n){ s2 += jk[j]; c++; } } jks[i] = s2/c; }
    const strip = (wf, style) => {
      ctx.beginPath();
      for(let i=0;i<n;i++){ const w = wf(i/(n-1), jks[i]); const x = pts[i][0] + nx[i]*w, y = pts[i][1] + ny[i]*w; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      for(let i=n-1;i>=0;i--){ const w = wf(i/(n-1), jks[i]); ctx.lineTo(pts[i][0] - nx[i]*w, pts[i][1] - ny[i]*w); }
      ctx.closePath(); ctx.fillStyle = style; ctx.fill();
    };
    const grad = stops => { const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, maxD + 2); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
    // alone esterno: più strati sovrapposti per bordi morbidi
    for(const m of [1, .72, .48, .28].slice(0, G.trailLayers)) strip((f, k) => (1.5 + 12*Math.pow(f, 1.3))*S*(1 + k*.9)*m, grad([[0, col(.1)], [.5, col(.05)], [1, col(0)]]));
    // nastro colorato
    for(const m of [1, .55]) strip((f, k) => (.8 + 5.5*Math.pow(f, 1.15))*S*(1 + k*.7)*m, grad([[0, colL(.42)], [.35, col(.26)], [1, col(0)]]));
    // nucleo bianco
    strip((f, k) => (.3 + 2.2*f)*S*(1 + k*.4), grad([[0, 'rgba(255,255,255,.95)'], [.3, colL(.6)], [1, col(0)]]));
    // due filamenti a spirale attorno al nastro
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for(const ph of [0, Math.PI]){
      ctx.beginPath();
      for(let i=0;i<n;i++){
        const f = i/(n-1), w = (1 + 4.5*Math.pow(f, 1.1))*S*(1 + jks[i]*.5);
        const o = Math.sin(time*8 + (n-i)*.5 + ph)*w;
        const x = pts[i][0] + nx[i]*o, y = pts[i][1] + ny[i]*o;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = grad([[0, 'rgba(255,255,255,.8)'], [.45, colL(.35)], [1, col(0)]]); ctx.lineWidth = .9*S; ctx.stroke();
    }
  }

  // scintille
  for(const s of sparks){
    const [x, y] = pos(s.a, s.r), f = s.life/s.max, tw = .6 + .4*Math.sin(time*18 + s.tw);
    ctx.globalAlpha = f*tw;
    ctx.fillStyle = s.white ? '#ffffff' : colL(1);
    const z = s.size*(.6 + f*.6);
    ctx.fillRect(x - z/2, y - z/2, z, z);
    if(s.size > 1.4*S && f > .5){ ctx.fillRect(x - z*2, y - .25*S, z*4, .5*S); ctx.fillRect(x - .25*S, y - z*2, .5*S, z*4); }
  }
  ctx.restore();
}

// ---------- onde d'urto ----------
let waves = [];
function wave(x, y, max, col, life = .8, w = 5){ waves.push({x, y, max, col, life, t:life, w}); }
function drawWaves(dt){
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for(const wv of waves){
    wv.t -= dt; const p = 1 - Math.max(0, wv.t)/wv.life, e = 1 - Math.pow(1-p, 3);
    ctx.globalAlpha = (1-p)*.9; ctx.strokeStyle = wv.col; ctx.lineWidth = Math.max(.5, wv.w*S*(1-p));
    ctx.beginPath(); ctx.arc(wv.x, wv.y, Math.max(1, wv.max*e), 0, TAU); ctx.stroke();
  }
  ctx.restore();
  waves = waves.filter(wv => wv.t > 0);
}
function rrect(x, y, w, h, r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }

// ---------- salvataggio ----------
let save = {coins:0, owned:['terra'], sel:'terra', best:0, bestLvl:1, upg:{}, trails:['default'], trail:'default'};
try{ const s = JSON.parse(localStorage.getItem('orbita-save') || 'null'); if(s) save = Object.assign(save, s);
     const old = +localStorage.getItem('orbita-best'); if(old > save.best) save.best = old; }catch(e){}
function persist(){ try{ localStorage.setItem('orbita-save', JSON.stringify(save)); }catch(e){} }

function refreshCoins(){ $('coins').textContent = save.coins; }
function nextGoal(){ // l'oggetto piu' economico ancora da comprare (pianeti e scie)
  const all = PLANETS.filter(p => !save.owned.includes(p.id)).concat(TRAILS.filter(t => !(save.trails||[]).includes(t.id)));
  return all.sort((a, b) => a.price - b.price)[0] || null;
}
function refreshGoal(){
  const g = nextGoal();
  ['nextGoal', 'overGoal'].forEach(id => {
    const el = $(id); if(!el) return;
    if(!g){ el.classList.add('gone'); return; }
    el.classList.remove('gone');
    const left = Math.max(0, g.price - save.coins), pct = Math.min(100, Math.round(save.coins / g.price * 100));
    const txt = left ? tr('Next: {name} · {n} to go', {name: tr(g.name), n: left}) : tr('Next: {name} · ready to buy!', {name: tr(g.name)});
    el.innerHTML = `<div class="gt">${txt}</div><div class="gb"><i style="width:${pct}%"></i></div>`;
    el.classList.toggle('ready', !left);
  });
}
function refreshMenu(){
  const p = byId(save.sel) || PLANETS[0];
  $('chosenImg').src = icons[p.id]; $('chosenName').textContent = tr(p.name);
  const bo = Object.keys(save.boost || {});
  $('recordLine').textContent = bo.length ? tr('Boost for your next game: {name}', {name: bo.map(k => tr(BOOSTS[k].name)).join(' + ')}) : save.best ? tr('Best {score} points · level {lvl}', {score: save.best, lvl: save.bestLvl}) : tr('Keyboard: ↑ ↓ change ring · Space reverses · L land · P pause');
  refreshCoins(); refreshGoal();
}
function renderShop(){
  const g = $('grid'); g.innerHTML = '';
  PLANETS.forEach(p => {
    const owned = save.owned.includes(p.id), sel = save.sel === p.id;
    const d = document.createElement('div'); d.className = 'pl' + (sel?' sel':'');
    d.innerHTML = `<img src="${icons[p.id]}" alt=""><div class="n">${tr(p.name)}</div><div class="m">${tr('×{n} coins', {n: p.mult})}</div>`;
    const b = document.createElement('button');
    if(sel){ b.className='using'; b.textContent=tr('IN USE'); }
    else if(owned){ b.textContent=tr('USE'); b.onclick = () => { save.sel = p.id; persist(); beep(520,.08,'triangle',.06); renderShop(); refreshMenu(); }; }
    else { b.className='buy'; b.innerHTML = `<span class="coin"></span>${p.price}`; b.disabled = save.coins < p.price;
      b.onclick = () => { if(save.coins < p.price) return; save.coins -= p.price; save.owned.push(p.id); save.sel = p.id; persist();
        beep(660,.1,'triangle',.07,440); setTimeout(()=>beep(990,.12,'triangle',.06,300),90); renderShop(); refreshMenu(); }; }
    d.appendChild(b); g.appendChild(d);
  });
  renderUpgrades(); renderCoinShop();
}
// ---------- cose da comprare con le monete ----------
const TRAILS = [
  {id:'default', name:'Classic',  price:0},
  {id:'gold',    name:'Gold',     price:400,  col:[255,205,80]},
  {id:'rose',    name:'Rose',     price:600,  col:[255,110,190]},
  {id:'emerald', name:'Emerald',  price:800,  col:[80,255,160]},
  {id:'inferno', name:'Inferno',  price:1200, col:[255,90,40]},
  {id:'rainbow', name:'Rainbow',  price:2500, rainbow:true},
  {id:'nebula',  name:'Nebula',   price:4500, col:[170,110,255]},
  {id:'glacier', name:'Glacier',  price:8000, col:[150,235,255]},
];
function hsl2rgb(h){ const f = n => { const k = (n + h/30) % 12; return Math.round(255*(.62 - .38*Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
function trailCol(id, t){ const T = TRAILS.find(x => x.id===id); if(!T || id==='default') return null; return T.rainbow ? hsl2rgb((t*90) % 360) : T.col; }
const shopIcons = {};
function shopIcon(key){
  if(shopIcons[key]) return shopIcons[key];
  if(key==='startShield' || key==='extraRocks') return shopIcons[key] = upgIcon(key);
  const D = 128, c0 = document.createElement('canvas'); c0.width = c0.height = D; const c = c0.getContext('2d'), m = D/2;
  if(key.startsWith('star:')){ drawStarType(c, key.slice(5), m, m, D*.3, 0);
    const mk = c.createRadialGradient(m, m, D*.3, m, m, D*.5); mk.addColorStop(0, '#000'); mk.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalCompositeOperation = 'destination-in'; c.fillStyle = mk; c.fillRect(0, 0, D, D); c.globalCompositeOperation = 'source-over'; }
  else if(key==='coin'){ coinAt(c, m, m, D*.3); c.fillStyle = '#7a4a00'; c.font = '800 26px "Orbitron",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('+%', m, m + 2); }
  else if(key==='head'){
    c.fillStyle = '#5ef2ff'; c.shadowColor = '#5ef2ff'; c.shadowBlur = 16;
    for(const dx of [-18, 6]){ c.beginPath(); c.moveTo(m + dx - 8, m - 26); c.lineTo(m + dx + 18, m); c.lineTo(m + dx - 8, m + 26); c.lineTo(m + dx - 2, m); c.closePath(); c.fill(); }
    c.shadowBlur = 0; c.fillStyle = '#fff'; c.font = '800 22px "Orbitron",sans-serif'; c.textAlign = 'center'; c.fillText('LV 3', m, m + 50);
  } else if(key.startsWith('trail:')){
    const id = key.slice(6), steps = 40;
    for(let i=0;i<steps;i++){
      const f = i/(steps-1), x = 14 + f*96, y = m + 26 - Math.sin(f*2.6)*40, col = trailCol(id, f*4) || [94,242,255];
      c.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${.15 + f*.8})`; c.beginPath(); c.arc(x, y, 2 + f*9, 0, TAU); c.fill();
    }
    c.fillStyle = '#fff'; c.beginPath(); c.arc(110, m + 26 - Math.sin(2.6)*40, 7, 0, TAU); c.fill();
  }
  return shopIcons[key] = c0.toDataURL();
}
function coinBtn(price, onBuy){
  const b = document.createElement('button'); b.className = 'coinb'; b.innerHTML = `<span class="coin"></span>${price}`; b.disabled = save.coins < price;
  b.onclick = () => { if(save.coins < price) return; save.coins -= price; onBuy(); persist(); refreshCoins(); beep(660,.1,'triangle',.07,440); setTimeout(()=>beep(990,.12,'triangle',.06,300),90); renderShop(); };
  return b;
}
function upCard(icon, name, desc, extra){
  const d = document.createElement('div'); d.className = 'up coinup';
  d.innerHTML = `<img src="${shopIcon(icon)}" alt=""><div class="tx"><div class="n">${name}</div><div class="d">${desc}</div>${extra || ''}</div>`;
  return d;
}
function renderCoinShop(){
  save.trails = save.trails || ['default'];
  const tb = $('trailBox'); tb.innerHTML = '';
  TRAILS.forEach(u => { const owned = save.trails.includes(u.id), on = save.trail === u.id;
    const d = upCard('trail:' + u.id, tr(u.name), tr(({default:'Matches your planet.', gold:'Shines like treasure.', rose:'Soft pink glow.', emerald:'Bright green energy.', inferno:'Burns like a meteor.', rainbow:'Every colour, always moving.', nebula:'Deep violet stardust.', glacier:'Frozen starlight.'})[u.id]), '');
    let b;
    if(on){ b = document.createElement('button'); b.className = 'on'; b.textContent = tr('IN USE'); }
    else if(owned){ b = document.createElement('button'); b.className = 'soon'; b.textContent = tr('USE'); b.onclick = () => { save.trail = u.id; persist(); beep(520,.08,'triangle',.06); renderShop(); }; }
    else b = coinBtn(u.price, () => { save.trails.push(u.id); save.trail = u.id; });
    d.appendChild(b); tb.appendChild(d); });
}
// ---------- potenziamenti a pagamento (i pagamenti veri non sono ancora collegati) ----------
const PAYMENTS_ENABLED = false; // da attivare quando ci sarà un sistema di pagamento
const UPGRADES = [
  {id:'rockRegen',    name:'Rocks Regenerate', desc:'Your floating rocks grow back: a new one every 12 s.', price:1.99},
  {id:'extraRocks',   name:'Rock Belt',        desc:'Start every game with 5 rocks instead of 3.', price:1.49},
  {id:'startShield',  name:'Starting Shield',  desc:'Every game starts with a 10 s shield.', price:2.49},
  {id:'secondChance', name:'Second Chance',    desc:'Survive one hit per game, once.', price:2.99, tag:'POPULAR'},
  {id:'doubleCoins',  name:'Double Coins',     desc:'Every coin you collect counts twice. Forever.', price:3.99},
  {id:'coinPack',     name:'Coin Bag',         desc:'+5,000 coins straight away. Buy as many as you like.', price:1.99, consumable:true},
  {id:'vip',          name:'VIP Pass',         desc:'Every upgrade above (except the Coin Bag), all in one.', price:8.99, tag:'BEST VALUE'},
];
const hasUpg = id => !!(save.upg && save.upg[id]);
function grantUpgrade(id){ // da chiamare quando il pagamento va a buon fine
  save.upg = save.upg || {};
  if(id==='coinPack'){ save.coins += 5000; refreshCoins(); }
  else if(id==='vip'){ UPGRADES.forEach(u => { if(!u.consumable) save.upg[u.id] = true; }); }
  else save.upg[id] = true;
  persist(); renderUpgrades();
} // da chiamare quando il pagamento va a buon fine
function priceLabel(v){
  const lang = navigator.language || 'en-US', reg = (lang.split('-')[1] || '').toUpperCase(), base = lang.split('-')[0];
  const EU = 'IT FR DE ES PT NL BE AT IE FI GR SK SI EE LV LT LU MT CY HR'.split(' ');
  const cur = reg==='GB' ? 'GBP' : reg==='CH' ? 'CHF' : (EU.includes(reg) || (!reg && ['it','fr','de','es','pt','nl','el','fi'].includes(base))) ? 'EUR' : 'USD';
  try{ return new Intl.NumberFormat(lang, {style:'currency', currency:cur}).format(v); }catch(e){ return '€' + v.toFixed(2); }
}
const upgIcons = {};
function coinAt(c, x, y, r){
  const g = c.createRadialGradient(x - r*.3, y - r*.35, r*.1, x, y, r);
  g.addColorStop(0, '#fff3b8'); g.addColorStop(.5, '#ffc93d'); g.addColorStop(1, '#b8740e');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(120,70,0,.55)'; c.lineWidth = r*.12; c.beginPath(); c.arc(x, y, r*.72, 0, TAU); c.stroke();
}
function miniPlanet(c, x, y, r){
  const g = c.createRadialGradient(x - r*.35, y - r*.35, 0, x, y, r*1.05); g.addColorStop(0, '#9fd4ff'); g.addColorStop(.6, '#2f6fd0'); g.addColorStop(1, '#0d2a66');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
}
function upgIcon(id){
  if(upgIcons[id]) return upgIcons[id];
  if(id==='rockRegen') return upgIcons[id] = rocksIcon();
  ensureRocks();
  const D = 128, c0 = document.createElement('canvas'); c0.width = c0.height = D; const c = c0.getContext('2d'), m = D/2;
  if(id==='extraRocks'){
    c.strokeStyle = 'rgba(210,190,170,.25)'; c.lineWidth = 8; c.beginPath(); c.ellipse(m, m, D*.4, D*.26, 0, 0, TAU); c.stroke();
    miniPlanet(c, m, m, D*.16);
    for(let i=0;i<5;i++){ const a = i/5*TAU + .3, z = 15; c.drawImage(rockSprites[i%4], m + Math.cos(a)*D*.4 - z, m + Math.sin(a)*D*.26 - z, z*2, z*2); }
  } else if(id==='radar'){
    c.strokeStyle = 'rgba(255,90,74,.35)'; c.lineWidth = 3;
    for(const r of [.22, .32, .42]){ c.beginPath(); c.arc(m, m, D*r, -2.4, -.7); c.stroke(); c.beginPath(); c.arc(m, m, D*r, .74, 2.4); c.stroke(); }
    c.fillStyle = 'rgba(255,70,60,.3)'; c.beginPath(); c.arc(m, m, D*.17, 0, TAU); c.fill();
    c.strokeStyle = '#ff5a4a'; c.lineWidth = 5; c.beginPath(); c.arc(m, m, D*.17, 0, TAU); c.stroke();
    c.fillStyle = '#fff'; c.font = '800 34px "Orbitron",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', m, m + 2);
  } else if(id==='startShield'){
    miniPlanet(c, m, m, D*.2);
    c.strokeStyle = '#5effa8'; c.lineWidth = 6; c.shadowColor = '#5effa8'; c.shadowBlur = 16; c.beginPath(); c.arc(m, m, D*.36, 0, TAU); c.stroke();
    c.shadowBlur = 0; c.fillStyle = 'rgba(94,255,168,.14)'; c.fill();
  } else if(id==='secondChance'){
    c.save(); c.translate(m, m + 6); c.scale(D/100, D/100);
    const hg = c.createLinearGradient(0, -34, 0, 34); hg.addColorStop(0, '#ff9ee6'); hg.addColorStop(1, '#d1307f');
    c.fillStyle = hg; c.shadowColor = '#ff7ad9'; c.shadowBlur = 18;
    c.beginPath(); c.moveTo(0, 30); c.bezierCurveTo(-46, 2, -30, -40, 0, -16); c.bezierCurveTo(30, -40, 46, 2, 0, 30); c.fill(); c.restore();
    c.fillStyle = '#fff'; c.font = '800 30px "Orbitron",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('+1', m, m + 2);
  } else if(id==='doubleCoins'){
    coinAt(c, m - 16, m + 6, D*.25); coinAt(c, m + 16, m - 8, D*.25);
    c.fillStyle = '#fff'; c.strokeStyle = 'rgba(90,50,0,.8)'; c.lineWidth = 5; c.font = '800 34px "Orbitron",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.strokeText('×2', m + 16, m - 6); c.fillText('×2', m + 16, m - 6);
  } else if(id==='coinPack'){
    const bg = c.createRadialGradient(m - 10, m - 6, 4, m, m + 8, D*.4); bg.addColorStop(0, '#c99a5c'); bg.addColorStop(1, '#6b4420');
    c.fillStyle = bg; c.beginPath(); c.moveTo(m - 16, m - 26); c.quadraticCurveTo(m - 50, m + 4, m - 34, m + 40); c.lineTo(m + 34, m + 40); c.quadraticCurveTo(m + 50, m + 4, m + 16, m - 26); c.closePath(); c.fill();
    c.fillStyle = '#4b2e14'; c.fillRect(m - 18, m - 30, 36, 8);
    coinAt(c, m - 14, m - 36, 13); coinAt(c, m + 8, m - 42, 13); coinAt(c, m + 2, m - 30, 13);
    c.fillStyle = '#ffd25e'; c.font = '800 22px "Orbitron",sans-serif'; c.textAlign = 'center'; c.fillText('5K', m, m + 22);
  } else if(id==='vip'){
    const g = c.createLinearGradient(0, D*.25, 0, D*.75); g.addColorStop(0, '#fff3b8'); g.addColorStop(1, '#e09a18');
    c.fillStyle = g; c.shadowColor = '#ffd25e'; c.shadowBlur = 20;
    c.beginPath(); c.moveTo(D*.18, D*.72); c.lineTo(D*.14, D*.34); c.lineTo(D*.35, D*.52); c.lineTo(m, D*.24); c.lineTo(D*.65, D*.52); c.lineTo(D*.86, D*.34); c.lineTo(D*.82, D*.72); c.closePath(); c.fill();
    c.shadowBlur = 0; c.fillStyle = '#ff5ea8'; for(const x of [.3, .5, .7]){ c.beginPath(); c.arc(D*x, D*.64, 6, 0, TAU); c.fill(); }
  }
  return upgIcons[id] = c0.toDataURL();
}
let rocksIconURL = null;
function rocksIcon(){
  if(rocksIconURL) return rocksIconURL;
  ensureRocks();
  const D = 128, c0 = document.createElement('canvas'); c0.width = c0.height = D; const c = c0.getContext('2d');
  c.strokeStyle = 'rgba(126,247,168,.7)'; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.arc(D/2, D/2, D*.36, -.3, Math.PI*1.45); c.stroke();
  const ax = D/2 + Math.cos(Math.PI*1.45)*D*.36, ay = D/2 + Math.sin(Math.PI*1.45)*D*.36;
  c.fillStyle = 'rgba(126,247,168,.9)'; c.beginPath(); c.moveTo(ax + 10, ay - 2); c.lineTo(ax - 4, ay - 10); c.lineTo(ax - 2, ay + 8); c.closePath(); c.fill();
  [[-.9, 26], [1.2, 30], [2.6, 22]].forEach(([a, z], i) => { const x = D/2 + Math.cos(a)*D*.36, y = D/2 + Math.sin(a)*D*.36; c.drawImage(rockSprites[i], x - z, y - z, z*2, z*2); });
  const g = c.createRadialGradient(D/2, D/2, 0, D/2, D/2, D*.2); g.addColorStop(0, '#9fd4ff'); g.addColorStop(.6, '#2f6fd0'); g.addColorStop(1, '#0d2a66');
  c.fillStyle = g; c.beginPath(); c.arc(D/2, D/2, D*.17, 0, TAU); c.fill();
  return rocksIconURL = c0.toDataURL();
}
function renderUpgrades(){
  const box = $('upg'); if(!box) return; box.innerHTML = '';
  UPGRADES.forEach(u => {
    const d = document.createElement('div'); d.className = 'up';
    d.innerHTML = `<img src="${upgIcon(u.id)}" alt=""><div class="tx">${u.tag ? `<div class="tag">${tr(u.tag)}</div>` : ''}<div class="n">${tr(u.name)}</div><div class="d">${tr(u.desc)}</div><div class="s"></div></div>`;
    const b = document.createElement('button'), note = d.querySelector('.s');
    const allOwned = u.id==='vip' && UPGRADES.every(x => x.consumable || x.id==='vip' || hasUpg(x.id));
    if(!u.consumable && (hasUpg(u.id) || allOwned)){ b.className = 'owned'; b.textContent = tr('OWNED'); }
    else {
      b.textContent = priceLabel(u.price);
      if(!PAYMENTS_ENABLED) b.className = 'soon';
      b.onclick = () => {
        if(!PAYMENTS_ENABLED){ note.textContent = tr('Payments coming soon'); beep(220,.12,'triangle',.05,-60); return; }
        // qui andrà collegato il pagamento vero; quando va a buon fine: grantUpgrade(u.id)
      };
    }
    d.appendChild(b); box.appendChild(d);
  });
}

// ---------- livelli ----------
const LNAMES = ['Dawn','Low Orbit','Traffic','Constellation','Drift','Solar Storm','GPS Network','Orbital Jam','Armada','Total Chaos'];
function level(n){
  return {
    name: LNAMES[n-1] ? tr(LNAMES[n-1]) : tr('Deep Space {n}', {n: n-10}),
    target: 6 + n*3,
    maxSat: Math.min(1 + n, 10),
    satSpeed: .55 + n*.075,
    gap: Math.max(.5, 2.2 - n*.16),
    pSpeed: Math.min(1.05 + n*.11, 2.7),
  };
}

// ---------- tipi di stelle ----------
const STAR_TYPES = [
  {id:'normal', name:'Little star',       desc:'1 point.',                                  w:60, lvl:1, col:'#ffd25e', R:9,  pts:1, life:8},
  {id:'big',    name:'Gold star',         desc:'3 points.',                                  w:12, lvl:1, col:'#fff0b0', R:13, pts:3, life:6},
  {id:'blue',   name:'Blue star',         desc:'Slides along its ring. 2 points.',          w:12, lvl:2, col:'#6fb8ff', R:11, pts:2, life:7},
  {id:'shield', name:'Shield star',       desc:'Protects you from one satellite for 10 s.',     w:5,  lvl:2, col:'#5effa8', R:11, pts:1, life:7},
  {id:'slow',   name:'Time star',         desc:'Slows satellites down for 5 s.',             w:5,  lvl:3, col:'#b48cff', R:11, pts:1, life:7},
  {id:'rainbow',name:'Rainbow star',      desc:'Rare and fades fast: 5 points and coins ×3.', w:3, lvl:3, col:'#ff9de2', R:12, pts:5, life:4, coinX:3},
  {id:'magnet', name:'Magnet star',       desc:'Pulls stars toward you for 6 s.',     w:5,  lvl:4, col:'#ff7ad9', R:11, pts:1, life:7},
  {id:'nova',   name:'Supernova',         desc:'Destroys every satellite on screen.',     w:2,  lvl:5, col:'#ffffff', R:13, pts:1, life:6},
];
const ST = Object.fromEntries(STAR_TYPES.map(t => [t.id, t]));

function starPath(c,x,y,R,r,rot,n=5){
  c.beginPath();
  for(let i=0;i<n*2;i++){ const a = rot + i*Math.PI/n, rr = i%2?r:R; c.lineTo(x+Math.cos(a)*rr, y+Math.sin(a)*rr); }
  c.closePath();
}
// ---------- stelle preziose: gemme sfaccettate, aloni, raggi di diffrazione, scintille ----------
const hex2rgb = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
const rgbs = (c, a=1) => `rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const STAR_PAL = {
  normal: {base:[255,196,60],  hi:[255,248,210], lo:[150,70,10],  glow:[255,190,70]},
  big:    {base:[255,214,90],  hi:[255,255,235], lo:[170,90,15],  glow:[255,220,120]},
  blue:   {base:[90,170,255],  hi:[230,248,255], lo:[20,50,150],  glow:[110,190,255]},
  shield: {base:[70,240,150],  hi:[225,255,235], lo:[10,110,70],  glow:[90,255,170]},
  slow:   {base:[170,130,255], hi:[240,230,255], lo:[60,30,150],  glow:[180,140,255]},
  rainbow:{base:[255,150,220], hi:[255,255,255], lo:[120,40,140], glow:[255,170,230]},
  magnet: {base:[255,110,210], hi:[255,230,248], lo:[140,20,100], glow:[255,120,215]},
  nova:   {base:[220,230,255], hi:[255,255,255], lo:[110,130,220],glow:[200,215,255]},
};
function glowAt(c, x, y, r, col, a){
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgbs(col, a)); g.addColorStop(.25, rgbs(col, a*.45)); g.addColorStop(.6, rgbs(col, a*.12)); g.addColorStop(1, rgbs(col, 0));
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
}
// raggi di diffrazione a forma di fuso sottile
function spikes(c, x, y, n, len, w, rot, col, a){
  for(let i=0;i<n;i++){
    const ang = rot + i*TAU/n, L = len*(i%2 && n>4 ? .55 : 1);
    const ex = Math.cos(ang), ey = Math.sin(ang), px = -ey*w, py = ex*w;
    const g = c.createLinearGradient(x, y, x+ex*L, y+ey*L);
    g.addColorStop(0, rgbs([255,255,255], a)); g.addColorStop(.2, rgbs(col, a*.7)); g.addColorStop(1, rgbs(col, 0));
    c.fillStyle = g; c.beginPath(); c.moveTo(x+px, y+py); c.lineTo(x+ex*L, y+ey*L); c.lineTo(x-px, y-py); c.closePath(); c.fill();
  }
}
// stella in rilievo: ogni faccetta è ombreggiata secondo la luce, come una gemma tagliata
function gemStar(c, x, y, R, r, rot, n, P, hueFn){
  const L = -2.2, V = [];
  for(let i=0;i<n*2;i++){ const a = rot + i*Math.PI/n, rr = i%2 ? r : R; V.push([x+Math.cos(a)*rr, y+Math.sin(a)*rr]); }
  for(let i=0;i<n*2;i++){
    const A = V[i], B = V[(i+1)%(n*2)];
    const nrm = Math.atan2(B[0]-A[0], -(B[1]-A[1])); // normale uscente del bordo
    const s = .5 + .5*Math.cos(nrm - L);
    let base = P.base, hi = P.hi, lo = P.lo;
    if(hueFn){ base = hueFn(i); hi = mix3(base, [255,255,255], .75); lo = mix3(base, [20,0,40], .6); }
    const col = s > .5 ? mix3(base, hi, (s-.5)*2*.85) : mix3(lo, base, s*2);
    const g = c.createLinearGradient(x, y, (A[0]+B[0])/2, (A[1]+B[1])/2);
    g.addColorStop(0, rgbs(mix3(col, [255,255,255], .35))); g.addColorStop(1, rgbs(col));
    c.fillStyle = g; c.beginPath(); c.moveTo(x, y); c.lineTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.closePath(); c.fill();
    c.strokeStyle = rgbs(col, 1); c.lineWidth = .6; c.stroke(); // chiude le fessure tra le faccette
  }
  // creste luminose dal centro alle punte
  c.strokeStyle = rgbs(P.hi, .55); c.lineWidth = Math.max(.6, R*.04);
  c.beginPath(); for(let i=0;i<n*2;i+=2){ c.moveTo(x, y); c.lineTo(V[i][0], V[i][1]); } c.stroke();
  // bordo e riflesso speculare
  starPath(c, x, y, R, r, rot, n);
  c.strokeStyle = rgbs(P.hi, .7); c.lineWidth = Math.max(.6, R*.05); c.lineJoin = 'round'; c.stroke();
  const sp = c.createRadialGradient(x - R*.25, y - R*.3, 0, x - R*.25, y - R*.3, R*.55);
  sp.addColorStop(0, 'rgba(255,255,255,.75)'); sp.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = sp; c.fill();
}
// scintille che orbitano o lampeggiano attorno
function sparkles(c, x, y, R, t, n, col, seed, mode){
  for(let i=0;i<n;i++){
    const h = Math.sin((i+1)*12.9898 + seed*78.233)*43758.5453, f = h - Math.floor(h);
    let a, d, tw;
    if(mode==='orbit'){ a = t*(.8 + f*.8)*(i%2 ? 1 : -1) + i*TAU/n; d = R*(1.25 + .35*Math.sin(t*2 + i)); tw = .5 + .5*Math.sin(t*6 + i*2); }
    else { const k = Math.floor(t*1.3 + f*7); const h2 = Math.sin(k*91.7 + i*17.3)*9137.1; const g = h2 - Math.floor(h2);
      a = g*TAU; d = R*(1 + g*.9); tw = Math.sin(((t*1.3 + f*7) % 1)*Math.PI); }
    const sx = x + Math.cos(a)*d, sy = y + Math.sin(a)*d, s = R*.16*(.5 + tw);
    c.globalAlpha = tw*.95;
    spikes(c, sx, sy, 4, s*2.2, s*.22, Math.PI/4*0, col, 1);
    c.fillStyle = '#fff'; c.beginPath(); c.arc(sx, sy, s*.28, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
}

function drawStarType(c, id, x, y, R, t){
  if(R < .5) return;
  const lowFx = !G.starFx && c === ctx;
  const P = STAR_PAL[id];
  const tw = .5 + .5*Math.sin(t*3.1) * Math.sin(t*1.7 + 1);
  c.save(); c.lineJoin = 'round';
  // 1) alone e raggi (additivi)
  c.globalCompositeOperation = 'lighter';
  glowAt(c, x, y, R*(2.6 + .4*tw), P.glow, .5);
  if(id==='rainbow' && c.createConicGradient){
    const cg = c.createConicGradient(t*2, x, y);
    for(let i=0;i<=6;i++) cg.addColorStop(i/6, `hsla(${i*60},100%,68%,.55)`);
    c.strokeStyle = cg; c.lineWidth = Math.max(1, R*.16); c.beginPath(); c.arc(x, y, R*1.45, 0, TAU); c.stroke();
    c.lineWidth = Math.max(.6, R*.06); c.globalAlpha = .5; c.beginPath(); c.arc(x, y, R*1.75, 0, TAU); c.stroke(); c.globalAlpha = 1;
  }
  if(id==='nova'){
    for(let k=0;k<3;k++){ const p = ((t*.7 + k/3) % 1);
      c.strokeStyle = rgbs([180,205,255], (1-p)*.55); c.lineWidth = R*.12*(1-p) + .5;
      c.beginPath(); c.arc(x, y, R*(.6 + p*2.2), 0, TAU); c.stroke(); }
    spikes(c, x, y, 12, R*(2.6 + .6*tw), R*.07, t*.4, [190,210,255], .8);
    spikes(c, x, y, 4, R*3.6, R*.05, Math.PI/4, [220,230,255], .9);
  } else {
    const nS = id==='big' ? 8 : id==='blue' ? 4 : 4;
    if(!lowFx) spikes(c, x, y, nS, R*(id==='big' ? 2.6 : 2) * (.8 + .4*tw), R*.06, id==='blue' ? t*.5 + Math.PI/4 : Math.PI/4*0 + .02*Math.sin(t), P.glow, .75);
  }
  c.globalCompositeOperation = 'source-over';

  // 2) elementi specifici dietro la gemma
  if(id==='shield'){
    // bolla di energia con nido d'ape esagonale
    c.save(); c.beginPath(); c.arc(x, y, R*1.12, 0, TAU); c.clip();
    const bg = c.createRadialGradient(x - R*.3, y - R*.4, R*.1, x, y, R*1.12);
    bg.addColorStop(0, 'rgba(160,255,200,.25)'); bg.addColorStop(.75, 'rgba(40,200,120,.12)'); bg.addColorStop(1, 'rgba(90,255,170,.55)');
    c.fillStyle = bg; c.fillRect(x - R*1.2, y - R*1.2, R*2.4, R*2.4);
    const hs = R*.3; c.strokeStyle = 'rgba(150,255,200,.3)'; c.lineWidth = Math.max(.5, R*.035);
    c.beginPath();
    for(let row=-4; row<=4; row++) for(let col=-4; col<=4; col++){
      const hx = x + col*hs*1.5, hy = y + row*hs*1.732 + (col%2 ? hs*.866 : 0);
      for(let k=0;k<6;k++){ const a = k*Math.PI/3; const px = hx + Math.cos(a)*hs, py = hy + Math.sin(a)*hs; k ? c.lineTo(px, py) : c.moveTo(px, py); }
      c.closePath();
    }
    c.stroke(); c.restore();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(120,255,180,.85)'; c.lineWidth = Math.max(1, R*.09);
    c.beginPath(); c.arc(x, y, R*1.12, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(230,255,240,.9)'; c.lineWidth = Math.max(1, R*.07);
    for(let k=0;k<2;k++){ const a0 = t*1.6 + k*Math.PI; c.beginPath(); c.arc(x, y, R*1.12, a0, a0 + .7); c.stroke(); }
    c.globalCompositeOperation = 'source-over';
  }
  if(id==='slow'){
    // quadrante dell'orologio con tacche e lancette
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(190,160,255,.35)'; c.lineWidth = Math.max(.8, R*.05);
    c.beginPath(); c.arc(x, y, R*1.25, 0, TAU); c.stroke();
    for(let k=0;k<12;k++){ const a = k*TAU/12, l = k%3 ? .1 : .2;
      c.strokeStyle = `rgba(220,200,255,${k%3 ? .45 : .85})`; c.lineWidth = Math.max(.7, R*(k%3 ? .05 : .09));
      c.beginPath(); c.moveTo(x + Math.cos(a)*R*1.25, y + Math.sin(a)*R*1.25); c.lineTo(x + Math.cos(a)*R*(1.25-l), y + Math.sin(a)*R*(1.25-l)); c.stroke(); }
    // scia a spirale che gira lentamente
    for(let k=0;k<26;k++){ const f = k/26, a = t*1.2 - f*2.6;
      c.fillStyle = `rgba(190,150,255,${(1-f)*.7})`; c.beginPath(); c.arc(x + Math.cos(a)*R*1.42, y + Math.sin(a)*R*1.42, R*.08*(1-f) + .4, 0, TAU); c.fill(); }
    c.globalCompositeOperation = 'source-over';
  }
  if(id==='magnet'){
    // linee di campo di un dipolo e particelle risucchiate
    c.globalCompositeOperation = 'lighter';
    c.lineWidth = Math.max(.6, R*.045);
    for(let k=1;k<=3;k++) for(const sg of [-1,1]){
      c.strokeStyle = `rgba(255,140,220,${.45 - k*.1})`;
      c.beginPath(); c.ellipse(x + sg*R*.55*k, y, R*.55*k, R*.42*k*(.9+.1*Math.sin(t*3)), 0, 0, TAU); c.stroke();
    }
    for(let k=0;k<10;k++){ const p = ((t*.9 + k/10) % 1), a = k*2.4 + p*2.2, d = R*(2.2 - p*1.9);
      c.fillStyle = `rgba(255,200,240,${p*.9})`; c.beginPath(); c.arc(x + Math.cos(a)*d, y + Math.sin(a)*d, R*.07 + .4, 0, TAU); c.fill(); }
    c.globalCompositeOperation = 'source-over';
  }
  if(id==='big'){
    c.globalCompositeOperation = 'lighter';
    const p = (t*.8) % 1;
    c.strokeStyle = rgbs([255,220,130], (1-p)*.6); c.lineWidth = Math.max(.8, R*.06);
    c.beginPath(); c.arc(x, y, R*(1 + p*.9), 0, TAU); c.stroke();
    c.globalCompositeOperation = 'source-over';
  }

  // 3) la gemma
  const pulse = 1 + .04*Math.sin(t*4);
  if(id==='normal') gemStar(c, x, y, R*pulse, R*.46, -Math.PI/2 + Math.sin(t*1.3)*.25, 5, P);
  else if(id==='big') gemStar(c, x, y, R*pulse, R*.48, -Math.PI/2 + t*.6, 5, P);
  else if(id==='blue') gemStar(c, x, y, R*pulse, R*.3, t*1.4, 4, P);
  else if(id==='shield') gemStar(c, x, y, R*.62, R*.29, -Math.PI/2, 5, P);
  else if(id==='slow'){ gemStar(c, x, y, R*.85, R*.44, t*.35, 6, P);
    c.strokeStyle = '#fff'; c.lineCap = 'round'; c.lineWidth = Math.max(.8, R*.08);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(t*2)*R*.55, y + Math.sin(t*2)*R*.55);
    c.moveTo(x, y); c.lineTo(x + Math.cos(t*.25)*R*.35, y + Math.sin(t*.25)*R*.35); c.stroke(); }
  else if(id==='rainbow') gemStar(c, x, y, R*pulse, R*.46, t*1.5, 5, P, i => { const h = ((t*200 + i*36) % 360)/360;
      const f = (n) => { const k = (n + h*12) % 12; return 255*(.62 - .38*Math.max(-1, Math.min(k-3, 9-k, 1))); };
      return [f(0), f(8), f(4)]; });
  else if(id==='magnet') gemStar(c, x, y, R*.82, R*.38, -Math.PI/2, 5, P);
  else if(id==='nova'){
    const g = c.createRadialGradient(x, y, 0, x, y, R*.75);
    g.addColorStop(0, '#ffffff'); g.addColorStop(.45, '#f4f7ff'); g.addColorStop(.8, '#a9bcff'); g.addColorStop(1, 'rgba(120,150,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R*(.72 + .06*Math.sin(t*9)), 0, TAU); c.fill();
    // granulazione turbolenta sul nucleo
    c.globalCompositeOperation = 'lighter';
    for(let k=0;k<7;k++){ const a = t*(1.5 + k*.3) + k, d = R*.28;
      glowAt(c, x + Math.cos(a)*d, y + Math.sin(a*1.3)*d, R*.35, [200,220,255], .35); }
    c.globalCompositeOperation = 'source-over';
  }

  // 4) nucleo brillante e scintille
  c.globalCompositeOperation = 'lighter';
  glowAt(c, x, y, R*.55, [255,255,255], .55 + .3*tw);
  const nSp = {normal:2, big:4, blue:3, shield:0, slow:0, rainbow:5, magnet:0, nova:4}[id];
  if(nSp && !lowFx) sparkles(c, x, y, R, t, nSp, id==='rainbow' ? [255,220,255] : P.glow, id.length, id==='blue' || id==='big' ? 'orbit' : 'blink');
  c.restore();
}
// ---------- tipi di satelliti ----------
const SAT_TYPES = [
  {id:'classic', name:'Satellite',          desc:'Travels along its ring toward you.',              w:50, lvl:1, hit:17, sp:1},
  {id:'fast',    name:'Spy satellite',      desc:'Small and quick. When one leaves, another arrives right away.', w:18, lvl:2, hit:13, sp:1.35},
  {id:'station', name:'Space station',      desc:'Slow but huge: hard to squeeze past.',               w:10, lvl:3, hit:27, sp:.55, life:[11,13]},
  {id:'hopper',  name:'Shuttle',            desc:'Hops between rings. Lights up right before it jumps.', w:14, lvl:4, hit:16, sp:1},
  {id:'mine',    name:'Orbital mine',       desc:'Sits still on its ring: go around it.',               w:10, lvl:5, hit:16, sp:0, life:[6,8]},
  {id:'hunter',  name:'Hunter drone',       desc:'Keeps moving onto your ring.',                    w:8,  lvl:6, hit:15, sp:.9},
  {id:'laser',   name:'Laser satellite',    desc:'Charges up and fires a beam across every ring.', w:7, lvl:7, hit:16, sp:.25, life:[9,11]},
];
const SATT = Object.fromEntries(SAT_TYPES.map(t => [t.id, t]));

// ---------- satelliti realistici: sprite vettoriali dettagliati + luce dinamica dal Sole ----------
function mkRng(seed){ let s = seed >>> 0 || 7; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
const SPR_SIZE = {classic:[50,30], fast:[34,30], station:[74,40], hopper:[34,28], mine:[30,30], hunter:[30,26], laser:[36,30]};
const sprCache = new Map();

function rr2(c, x, y, w, h, r){ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); }

// pannello solare: telaio, celle con riflessi iridescenti, griglia di contatti
function solarPanel(c, rnd, x, y, w, h, nx, ny, kind){
  const pal = kind==='gold' ? [[196,120,42],[232,170,80],[120,66,22]]
            : kind==='dark' ? [[18,22,44],[52,62,110],[8,10,22]]
            : [[22,44,120],[70,110,210],[10,18,60]];
  c.fillStyle = '#2a2d36'; c.fillRect(x-.35, y-.35, w+.7, h+.7);
  const cw = w/nx, ch = h/ny;
  for(let i=0;i<nx;i++) for(let j=0;j<ny;j++){
    const v = .85 + rnd()*.3, X = x+i*cw, Y = y+j*ch;
    const g = c.createLinearGradient(X, Y, X+cw, Y+ch);
    const [a,b,d] = pal;
    g.addColorStop(0, `rgb(${a[0]*v|0},${a[1]*v|0},${a[2]*v|0})`);
    g.addColorStop(.55, `rgb(${b[0]*v|0},${b[1]*v|0},${b[2]*v|0})`);
    g.addColorStop(1, `rgb(${d[0]*v|0},${d[1]*v|0},${d[2]*v|0})`);
    c.fillStyle = g; c.fillRect(X+.08, Y+.08, cw-.16, ch-.16);
    // linee dei contatti (busbar) sottilissime
    c.fillStyle = kind==='gold' ? 'rgba(255,230,170,.25)' : 'rgba(190,210,255,.18)';
    c.fillRect(X+.08, Y+ch*.5-.03, cw-.16, .06);
  }
  // riflesso diagonale del vetro
  const s = c.createLinearGradient(x, y, x+w, y+h);
  s.addColorStop(0,'rgba(255,255,255,0)'); s.addColorStop(.42,'rgba(255,255,255,0)');
  s.addColorStop(.5,'rgba(220,235,255,.22)'); s.addColorStop(.58,'rgba(255,255,255,0)'); s.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle = s; c.fillRect(x, y, w, h);
  c.strokeStyle = 'rgba(200,205,215,.55)'; c.lineWidth = .18; c.strokeRect(x-.2, y-.2, w+.4, h+.4);
}
// isolamento termico (MLI) a foglio d'oro o argento, increspato
function mli(c, rnd, x, y, w, h, kind){
  const base = kind==='silver' ? ['#e9edf4','#9aa1b0','#cfd5df'] : kind==='black' ? ['#3a3e4a','#14161d','#272a33'] : ['#f6d77a','#b07a1f','#e2b54c'];
  const g = c.createLinearGradient(x, y, x+w, y+h);
  g.addColorStop(0, base[0]); g.addColorStop(.6, base[2]); g.addColorStop(1, base[1]);
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  const n = Math.round(w*h*1.6);
  for(let i=0;i<n;i++){
    const px = x + rnd()*w, py = y + rnd()*h, s = .4 + rnd()*1.6, l = rnd();
    c.fillStyle = l > .5 ? `rgba(255,250,225,${(l-.5)*.55})` : `rgba(60,30,0,${(.5-l)*.5})`;
    if(kind==='silver') c.fillStyle = l > .5 ? `rgba(255,255,255,${(l-.5)*.6})` : `rgba(40,45,60,${(.5-l)*.45})`;
    if(kind==='black') c.fillStyle = l > .5 ? `rgba(170,180,210,${(l-.5)*.28})` : `rgba(0,0,0,${(.5-l)*.5})`;
    c.beginPath(); c.moveTo(px, py); c.lineTo(px+s*(rnd()-.3), py+s*(rnd()-.5)); c.lineTo(px+s*(rnd()-.5), py+s*(rnd()+.2)); c.closePath(); c.fill();
  }
  // cuciture del foglio
  c.strokeStyle = kind==='black' ? 'rgba(120,130,160,.35)' : 'rgba(90,55,10,.45)'; c.lineWidth = .12;
  for(let i=1;i<3;i++){ c.beginPath(); c.moveTo(x + w*i/3 + (rnd()-.5), y); c.lineTo(x + w*i/3 + (rnd()-.5), y+h); c.stroke(); }
  c.restore();
  c.strokeStyle = 'rgba(40,30,15,.6)'; c.lineWidth = .2; c.strokeRect(x, y, w, h);
}
// cilindro visto di lato (asse lungo x)
function cylinder(c, x0, x1, y, r, cols, bands){
  const g = c.createLinearGradient(0, y-r, 0, y+r);
  g.addColorStop(0, cols[2] || '#7c8291'); g.addColorStop(.28, cols[0]); g.addColorStop(.6, cols[1]); g.addColorStop(1, '#3b3f4b');
  c.fillStyle = g; rr2(c, x0, y-r, x1-x0, 2*r, r*.35); c.fill();
  c.strokeStyle = 'rgba(30,32,40,.55)'; c.lineWidth = .16;
  for(const b of bands || []){ c.beginPath(); c.moveTo(x0+(x1-x0)*b, y-r); c.lineTo(x0+(x1-x0)*b, y+r); c.stroke(); }
}
// antenna parabolica vista dall'alto, inclinata
function dish(c, x, y, r, tilt){
  c.save(); c.translate(x, y); c.rotate(tilt);
  const g = c.createRadialGradient(-r*.35, -r*.3, r*.1, 0, 0, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(.55, '#dfe3ea'); g.addColorStop(1, '#8e94a3');
  c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, r, r*.62, 0, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = .22; c.stroke();
  c.strokeStyle = 'rgba(120,125,140,.5)'; c.lineWidth = .1;
  for(let i=1;i<3;i++){ c.beginPath(); c.ellipse(0, 0, r*i/3, r*.62*i/3, 0, 0, TAU); c.stroke(); }
  c.strokeStyle = '#c9ccd6'; c.lineWidth = .18;
  for(const a of [-2.1, 0, 2.1]){ c.beginPath(); c.moveTo(Math.cos(a)*r*.9, Math.sin(a)*r*.56); c.lineTo(r*.15, -r*.15); c.stroke(); }
  c.fillStyle = '#5b6070'; c.beginPath(); c.arc(r*.15, -r*.15, r*.13, 0, TAU); c.fill();
  c.restore();
}
function truss(c, x0, x1, y, w){
  c.fillStyle = 'rgba(20,22,28,.55)'; c.fillRect(x0, y-w/2, x1-x0, w);
  c.strokeStyle = '#b9bdc9'; c.lineWidth = .22;
  c.beginPath(); c.moveTo(x0, y-w/2); c.lineTo(x1, y-w/2); c.moveTo(x0, y+w/2); c.lineTo(x1, y+w/2); c.stroke();
  c.strokeStyle = 'rgba(185,190,205,.75)'; c.lineWidth = .12; c.beginPath();
  const n = Math.max(2, Math.round((x1-x0)/w));
  for(let i=0;i<n;i++){ const a = x0 + (x1-x0)*i/n, b = x0 + (x1-x0)*(i+1)/n;
    c.moveTo(a, i%2 ? y-w/2 : y+w/2); c.lineTo(b, i%2 ? y+w/2 : y-w/2); c.moveTo(a, y-w/2); c.lineTo(a, y+w/2); }
  c.stroke();
}
function rivets(c, rnd, pts){ for(const [x,y] of pts){ c.fillStyle = 'rgba(255,255,255,.45)'; c.beginPath(); c.arc(x-.05, y-.05, .16, 0, TAU); c.fill();
  c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(x+.06, y+.06, .14, 0, TAU); c.fill(); } }

const SAT_ART = {
  classic(c, rnd){ // satellite per telecomunicazioni: corpo in MLI dorato, due ali solari, parabole
    for(const sg of [-1,1]){
      c.strokeStyle = '#aeb3c0'; c.lineWidth = .4; c.beginPath(); c.moveTo(sg*4.5, 0); c.lineTo(sg*7, 0); c.stroke();
      c.lineWidth = .2; c.beginPath(); c.moveTo(sg*5.2, -1.4); c.lineTo(sg*7, 0); c.lineTo(sg*5.2, 1.4); c.stroke();
      for(let p=0;p<2;p++) solarPanel(c, rnd, sg>0 ? 7+p*7.6 : -7-(p+1)*7.6, -4.6, 7.2, 9.2, 3, 5, 'blue');
      c.strokeStyle = 'rgba(210,214,225,.7)'; c.lineWidth = .15; c.beginPath(); c.moveTo(sg*7, 0); c.lineTo(sg*22.3, 0); c.stroke();
    }
    mli(c, rnd, -4.6, -5.4, 9.2, 10.8, 'gold');
    c.fillStyle = '#e8ebf1'; c.fillRect(-4.6, -5.4, 9.2, 1.4); c.fillRect(-4.6, 4, 9.2, 1.4); // radiatori a specchio
    c.fillStyle = 'rgba(150,160,180,.6)'; for(let i=0;i<6;i++){ c.fillRect(-4.3+i*1.55, -5.3, .7, 1.2); c.fillRect(-4.3+i*1.55, 4.1, .7, 1.2); }
    dish(c, -1.2, -8.4, 4.4, -.25);
    dish(c, 1.6, 8, 3.3, .3);
    c.strokeStyle = '#d5d8e0'; c.lineWidth = .35; c.beginPath(); c.moveTo(3, -5.4); c.lineTo(3.6, -9.5); c.stroke(); // antenna a stilo
    c.fillStyle = '#6d7383'; c.fillRect(-3.8, -1.2, 1.6, 2.4); c.fillStyle = '#2b2f3a'; c.beginPath(); c.arc(-3, 0, .55, 0, TAU); c.fill(); // sensore stellare
    rivets(c, rnd, [[-4.2,-3.6],[4.2,-3.6],[-4.2,3.6],[4.2,3.6]]);
  },
  fast(c, rnd){ // satellite spia: telescopio cilindrico nero/argento, pannelli stretti
    for(const sg of [-1,1]){
      c.strokeStyle = '#9da2b0'; c.lineWidth = .3; c.beginPath(); c.moveTo(-6, sg*3.2); c.lineTo(-6, sg*4.6); c.stroke();
      solarPanel(c, rnd, -8.6, sg>0 ? 4.6 : -14.6, 5.2, 10, 2, 6, 'dark');
    }
    cylinder(c, -12, 9, 0, 3.6, ['#d9dde6','#6c7282','#454a58'], [.12,.3,.55,.78]);
    mli(c, rnd, -12, -3.6, 6.5, 7.2, 'black');
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(-12, -3.6, 21, 1.2);
    // apertura del telescopio con lente
    const g = c.createLinearGradient(9, -3.6, 9, 3.6); g.addColorStop(0,'#c5cad6'); g.addColorStop(1,'#4a4f5d');
    c.fillStyle = g; rr2(c, 8.6, -3.9, 2.6, 7.8, .6); c.fill();
    c.fillStyle = '#05060c'; c.beginPath(); c.ellipse(11.2, 0, 1.1, 3.2, 0, 0, TAU); c.fill();
    const l = c.createRadialGradient(11.4, -1.2, .1, 11.2, 0, 3); l.addColorStop(0,'rgba(140,200,255,.9)'); l.addColorStop(.4,'rgba(80,60,200,.5)'); l.addColorStop(1,'rgba(0,0,0,0)');
    c.fillStyle = l; c.beginPath(); c.ellipse(11.2, 0, 1, 3, 0, 0, TAU); c.fill();
    dish(c, -3, 4.8, 1.8, .4);
    c.fillStyle = '#7a8090'; c.fillRect(-14.2, -1.3, 2.2, 2.6); // motore
  },
  station(c, rnd){ // stazione spaziale stile ISS
    for(const xs of [-27.5,-15,15,27.5]){
      for(const sg of [-1,1]){
        c.strokeStyle = '#c3c7d2'; c.lineWidth = .3; c.beginPath(); c.moveTo(xs, sg*1.4); c.lineTo(xs, sg*18); c.stroke();
        solarPanel(c, rnd, xs-5.2, sg>0 ? 2.6 : -18.4, 4.6, 15.8, 2, 10, 'gold');
        solarPanel(c, rnd, xs+.6, sg>0 ? 2.6 : -18.4, 4.6, 15.8, 2, 10, 'gold');
      }
    }
    truss(c, -34, 34, 0, 2.6);
    // radiatori
    for(const xs of [-8, 8]) for(const sg of [-1,1]){
      c.fillStyle = '#eef0f5'; c.fillRect(xs-1.8, sg>0 ? 2 : -11, 3.6, 9);
      c.strokeStyle = 'rgba(130,140,160,.6)'; c.lineWidth = .1;
      for(let i=1;i<6;i++){ const yy = (sg>0 ? 2 : -11) + i*1.5; c.beginPath(); c.moveTo(xs-1.8, yy); c.lineTo(xs+1.8, yy); c.stroke(); }
    }
    // moduli abitati (asse verticale)
    c.save(); c.rotate(Math.PI/2);
    cylinder(c, -14, -3, 0, 2.3, ['#f4f5f8','#a9aebb','#c9ccd4'], [.25,.5,.75]);
    cylinder(c, 3, 13, 0, 2.3, ['#f4f5f8','#a9aebb','#c9ccd4'], [.3,.6]);
    cylinder(c, -3.2, 3.2, 0, 2.9, ['#ffffff','#b6bbc7','#d6d9e0'], [.5]);
    c.restore();
    cylinder(c, -6, 6, -10, 1.9, ['#f0f1f5','#9fa4b1','#c4c7d0'], [.33,.66]); // laboratorio laterale
    mli(c, rnd, -2.2, 12.5, 4.4, 3, 'gold'); // Soyuz attraccata
    solarPanel(c, rnd, -6.4, 13.2, 3.6, 1.6, 3, 1, 'blue'); solarPanel(c, rnd, 2.8, 13.2, 3.6, 1.6, 3, 1, 'blue');
    rivets(c, rnd, [[-1.4,-1.4],[1.4,-1.4],[-1.4,1.4],[1.4,1.4]]);
  },
  hopper(c, rnd){ // navetta vista dall'alto, muso verso +x
    // ali a delta
    const w = c.createLinearGradient(0, -11, 0, 11); w.addColorStop(0,'#cfd3dc'); w.addColorStop(.5,'#fbfbfd'); w.addColorStop(1,'#cfd3dc');
    c.fillStyle = w; c.beginPath();
    c.moveTo(6, -2.6); c.lineTo(-3, -5.2); c.lineTo(-9.2, -11); c.lineTo(-11.4, -11); c.lineTo(-10.6, -3.8);
    c.lineTo(-10.6, 3.8); c.lineTo(-11.4, 11); c.lineTo(-9.2, 11); c.lineTo(-3, 5.2); c.lineTo(6, 2.6); c.closePath(); c.fill();
    c.strokeStyle = '#262a35'; c.lineWidth = .7; c.beginPath(); // bordi d'attacco neri (piastrelle termiche)
    c.moveTo(6, -2.6); c.lineTo(-3, -5.2); c.lineTo(-9.2, -11); c.moveTo(6, 2.6); c.lineTo(-3, 5.2); c.lineTo(-9.2, 11); c.stroke();
    c.fillStyle = '#5b6070'; c.fillRect(-11.6, -10.6, 2.2, 3.2); c.fillRect(-11.6, 7.4, 2.2, 3.2); // elevoni
    // fusoliera
    const f = c.createLinearGradient(0, -3.4, 0, 3.4); f.addColorStop(0,'#c4c8d2'); f.addColorStop(.45,'#ffffff'); f.addColorStop(1,'#b5bac6');
    c.fillStyle = f; c.beginPath(); c.moveTo(14, 0); c.bezierCurveTo(13, -2.6, 10, -3.2, 7, -3.2); c.lineTo(-11, -3.2); c.lineTo(-11, 3.2); c.lineTo(7, 3.2); c.bezierCurveTo(10, 3.2, 13, 2.6, 14, 0); c.fill();
    // stiva aperta: portelloni e carico
    c.fillStyle = '#dfe2e9'; c.fillRect(-8, -3.2, 13.5, .9); c.fillRect(-8, 2.3, 13.5, .9);
    c.fillStyle = '#373b47'; c.fillRect(-8, -2.3, 13.5, 4.6);
    mli(c, rnd, -6.8, -1.7, 5.2, 3.4, 'gold');
    cylinder(c, -.8, 4.6, 0, 1.5, ['#f2f3f7','#9ca1ae','#c5c8d0'], [.5]);
    c.strokeStyle = 'rgba(80,85,100,.5)'; c.lineWidth = .1;
    for(let i=0;i<7;i++){ c.beginPath(); c.moveTo(-8+i*2.25, -3.2); c.lineTo(-8+i*2.25, -2.3); c.moveTo(-8+i*2.25, 2.3); c.lineTo(-8+i*2.25, 3.2); c.stroke(); }
    // muso nero e finestrini
    c.fillStyle = '#1d2029'; c.beginPath(); c.moveTo(14, 0); c.bezierCurveTo(13.6, -1.4, 12.6, -1.9, 11.6, -1.9); c.lineTo(11.6, 1.9); c.bezierCurveTo(12.6, 1.9, 13.6, 1.4, 14, 0); c.fill();
    c.fillStyle = '#1f2535'; for(const yy of [-1.2, 0, 1.2]){ c.beginPath(); c.ellipse(9.6, yy, .5, .45, 0, 0, TAU); c.fill(); }
    c.fillStyle = 'rgba(150,200,255,.6)'; for(const yy of [-1.2, 0, 1.2]){ c.beginPath(); c.arc(9.5, yy-.15, .16, 0, TAU); c.fill(); }
    // pod OMS e deriva
    for(const sg of [-1,1]){ c.fillStyle = '#e6e8ee'; rr2(c, -11.2, sg>0 ? 1.4 : -3.6, 4.4, 2.2, .9); c.fill(); c.fillStyle = '#2a2e38'; c.fillRect(-11.2, sg>0 ? 1.4 : -3.6, .9, 2.2); }
    c.fillStyle = '#f5f6f9'; c.fillRect(-12, -.45, 6, .9); c.fillStyle = '#2b2f3a'; c.fillRect(-12, -.45, 1.2, .9);
    // ugelli
    c.fillStyle = '#3c404c';
    for(const yy of [-1.6, 1.6, 0]){ c.beginPath(); c.moveTo(-11, yy-.9); c.lineTo(-12.8, yy-1.2); c.lineTo(-12.8, yy+1.2); c.lineTo(-11, yy+.9); c.fill(); }
  },
  mine(c, rnd){ // mina orbitale: sfera corazzata con spine
    for(let i=0;i<8;i++){
      const a = i*Math.PI/4;
      c.save(); c.rotate(a);
      const g = c.createLinearGradient(0, -1, 0, 1); g.addColorStop(0,'#c9ccd4'); g.addColorStop(.5,'#6d717c'); g.addColorStop(1,'#2b2e36');
      c.fillStyle = g; c.beginPath(); c.moveTo(6, -1.25); c.lineTo(11, -.55); c.lineTo(13.2, 0); c.lineTo(11, .55); c.lineTo(6, 1.25); c.fill();
      c.fillStyle = '#8a2d38'; c.fillRect(10.2, -.6, .7, 1.2);
      c.restore();
    }
    const g = c.createRadialGradient(-2.4, -2.6, .5, 0, 0, 8);
    g.addColorStop(0, '#8b909c'); g.addColorStop(.5, '#40444f'); g.addColorStop(1, '#16181e');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 7.6, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(10,10,14,.7)'; c.lineWidth = .18;
    c.beginPath(); c.ellipse(0, 0, 7.6, 2.4, 0, 0, TAU); c.stroke();
    c.beginPath(); c.ellipse(0, 0, 2.4, 7.6, 0, 0, TAU); c.stroke();
    c.beginPath(); c.arc(0, 0, 5.2, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = .12; c.beginPath(); c.arc(0, 0, 7.3, -2.6, -1); c.stroke();
    // bande di pericolo
    c.save(); c.beginPath(); c.arc(0, 0, 7.6, 0, TAU); c.clip();
    for(let i=-8;i<8;i+=2.2){ c.fillStyle = 'rgba(230,180,40,.35)'; c.beginPath(); c.moveTo(i, 5.6); c.lineTo(i+1.1, 5.6); c.lineTo(i+2.3, 7.8); c.lineTo(i+1.2, 7.8); c.fill(); }
    c.restore();
    const pts = []; for(let i=0;i<8;i++){ const a = i*Math.PI/4 + Math.PI/8; pts.push([Math.cos(a)*6.4, Math.sin(a)*6.4]); }
    rivets(c, rnd, pts);
    c.fillStyle = '#100608'; c.beginPath(); c.arc(0, 0, 3.4, 0, TAU); c.fill();
    c.strokeStyle = '#555a66'; c.lineWidth = .4; c.stroke();
  },
  hunter(c, rnd){ // drone cacciatore: scafo angolare in grafite, gondole motore
    for(const sg of [-1,1]){
      c.fillStyle = '#2d303a'; c.beginPath(); c.moveTo(4, sg*3); c.lineTo(-3, sg*10.5); c.lineTo(-7.5, sg*10.5); c.lineTo(-5, sg*3); c.fill();
      c.strokeStyle = 'rgba(160,110,220,.55)'; c.lineWidth = .2; c.stroke();
      cylinder(c, -9.5, -2, sg*9.6, 1.5, ['#9aa0ae','#3d414d','#5f6471'], [.3,.7]);
      c.fillStyle = '#16181f'; c.beginPath(); c.arc(-9.5, sg*9.6, 1.15, 0, TAU); c.fill();
    }
    const g = c.createLinearGradient(-8, -4, 10, 4); g.addColorStop(0,'#2a2c35'); g.addColorStop(.45,'#5a5f6d'); g.addColorStop(1,'#20222a');
    c.fillStyle = g; c.beginPath(); c.moveTo(11.5, 0); c.lineTo(6, -4.2); c.lineTo(-6, -4.6); c.lineTo(-9, -2); c.lineTo(-9, 2); c.lineTo(-6, 4.6); c.lineTo(6, 4.2); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(200,205,220,.35)'; c.lineWidth = .15; c.stroke();
    c.beginPath(); c.moveTo(11.5, 0); c.lineTo(-9, 0); c.moveTo(6, -4.2); c.lineTo(2, 0); c.lineTo(6, 4.2); c.moveTo(-6, -4.6); c.lineTo(-2, 0); c.lineTo(-6, 4.6); c.stroke();
    mli(c, rnd, -6, -1.6, 4, 3.2, 'black');
    c.fillStyle = '#0b0c10'; c.beginPath(); c.arc(4, 0, 2.6, 0, TAU); c.fill();
    c.strokeStyle = '#7d828f'; c.lineWidth = .35; c.stroke();
    c.fillStyle = '#c9cdd6'; for(const yy of [-3.2, 3.2]){ c.fillRect(8, yy-.2, 4, .4); }
  },
  laser(c, rnd){ // satellite laser: emettitore lungo, bobine, radiatori, pannelli
    for(const sg of [-1,1]){
      c.strokeStyle = '#a7acb9'; c.lineWidth = .35; c.beginPath(); c.moveTo(-2, sg*5); c.lineTo(-2, sg*6.4); c.stroke();
      solarPanel(c, rnd, -6.5, sg>0 ? 6.4 : -15.4, 9, 9, 4, 4, 'blue');
      c.fillStyle = '#eceff4'; c.fillRect(-10.6, sg>0 ? 2.2 : -4.6, 3, 2.4); // radiatore
    }
    mli(c, rnd, -7.6, -5.4, 9.6, 10.8, 'silver');
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(-7.6, -5.4, 9.6, 1);
    cylinder(c, 1.6, 14.6, 0, 2.7, ['#e9ecf2','#7b8190','#a8adba'], []);
    c.fillStyle = '#b07a1f';
    for(let i=0;i<5;i++){ const xx = 3.4 + i*2; const g = c.createLinearGradient(0, -3.2, 0, 3.2); g.addColorStop(0,'#f0c46a'); g.addColorStop(.5,'#b77a24'); g.addColorStop(1,'#5a3608');
      c.fillStyle = g; rr2(c, xx, -3.3, 1, 6.6, .4); c.fill(); }
    c.fillStyle = '#3a3e49'; rr2(c, 13.6, -3.4, 2, 6.8, .7); c.fill();
    c.fillStyle = '#0a0b10'; c.beginPath(); c.ellipse(15.6, 0, .9, 2.4, 0, 0, TAU); c.fill();
    rivets(c, rnd, [[-7,-4.8],[1.4,-4.8],[-7,4.8],[1.4,4.8]]);
  },
};

function satSprite(type, dens){
  const key = type + '@' + dens.toFixed(2);
  let sp = sprCache.get(key);
  if(sp) return sp;
  const [wU, hU] = SPR_SIZE[type];
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(wU*dens); cv.height = Math.ceil(hU*dens);
  const c = cv.getContext('2d');
  c.translate(cv.width/2, cv.height/2); c.scale(dens, dens);
  c.lineJoin = 'round';
  SAT_ART[type](c, mkRng(hashStr(type)));
  sp = {cv, wU, hU};
  if(sprCache.size > 60) sprCache.clear();
  sprCache.set(key, sp);
  return sp;
}

// luci di navigazione, riflessi sui pannelli e altri dettagli animati (unità del disegno)
const SAT_LIGHTS = {
  classic: [[0,-9.6,'#ff3b4e',1.1,0],[22.6,0,'#ff3b4e',1.6,.2],[-22.6,0,'#3bff8a',1.6,.9]],
  fast:    [[-14,0,'#ffffff',.9,0]],
  station: [[34,0,'#ff3b4e',1.4,0],[-34,0,'#3bff8a',1.4,.7],[0,15.6,'#ffffff',2.2,.3]],
  hopper:  [[-9.6,-10.6,'#ff3b4e',1.2,0],[-9.6,10.6,'#3bff8a',1.2,0],[2,0,'#ffffff',1.8,.5]],
  hunter:  [[-3,-10.5,'#ff3b4e',.6,0],[-3,10.5,'#ff3b4e',.6,.3]],
  laser:   [[-10,0,'#ff3b4e',1.3,0]],
  mine:    [],
};
const SAT_GLINT = {
  classic: [[-15,0],[15,0]], fast: [[-6,-9.6],[-6,9.6]], station: [[-27.5,-10],[15,10],[-15,10],[27.5,-10]],
  hopper: [], hunter: [], laser: [[-2,-11],[-2,11]], mine: [],
};
let satScr = null;
function flare(c, x, y, r, col, a){
  c.globalAlpha = a;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(.2, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  c.fillStyle = col; c.fillRect(x - r*1.8, y - r*.05, r*3.6, r*.1); c.fillRect(x - r*.05, y - r*1.8, r*.1, r*3.6);
  c.globalAlpha = 1;
}

function drawSatType(c, s, x, y, k, t, light = -2.3, dpr = 1){
  const id = s.type;
  const sc = id==='fast' ? k*.78 : k;
  const ang = (id==='classic' || id==='station') ? s.a + Math.PI/2 + Math.sin(s.rot*.35)*.12
            : id==='fast' ? s.a + Math.sign(s.v || 1)*Math.PI/2
            : id==='mine' ? t*.8 : (s.face || 0);
  const dens = Math.min(14, Math.max(1, Math.round(sc*dpr*4)/4));
  const sp = satSprite(id, dens);
  if(light === null){ // grafica bassa: niente passaggio di illuminazione
    c.save(); c.translate(x, y); c.rotate(ang);
    c.drawImage(sp.cv, -sp.wU/2*sc, -sp.hU/2*sc, sp.wU*sc, sp.hU*sc); c.rotate(-ang);
  } else {
  // 1) sprite su tela di lavoro, ruotato, poi illuminato dal Sole (lato in ombra scuro, lato illuminato caldo)
    const R = Math.hypot(sp.wU, sp.hU)*.5*sc*dpr, dim = Math.ceil(R*2 + 4);
    if(!satScr){ satScr = document.createElement('canvas'); }
    if(satScr.width < dim || satScr.height < dim){ satScr.width = satScr.height = Math.max(dim, satScr.width, satScr.height); }
    const g = satScr.getContext('2d');
    g.setTransform(1,0,0,1,0,0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, dim+2, dim+2);
    g.translate(dim/2, dim/2); g.rotate(ang);
    g.imageSmoothingQuality = 'high';
    g.drawImage(sp.cv, -sp.wU/2*sc*dpr, -sp.hU/2*sc*dpr, sp.wU*sc*dpr, sp.hU*sc*dpr);
    g.setTransform(1,0,0,1,0,0);
    const lx = Math.cos(light), ly = Math.sin(light), m = dim/2;
    g.globalCompositeOperation = 'source-atop';
    const lg = g.createLinearGradient(m + lx*R, m + ly*R, m - lx*R, m - ly*R);
    lg.addColorStop(0, 'rgba(255,236,200,.28)'); lg.addColorStop(.35, 'rgba(255,240,220,.04)');
    lg.addColorStop(.6, 'rgba(10,14,40,.22)'); lg.addColorStop(1, 'rgba(4,6,22,.62)');
    g.fillStyle = lg; g.fillRect(0, 0, dim, dim);
    g.globalCompositeOperation = 'source-over';
    c.save(); c.translate(x, y);
    c.drawImage(satScr, 0, 0, dim, dim, -dim/2/dpr, -dim/2/dpr, dim/dpr, dim/dpr);
  }
  c.rotate(ang);
  const K = sc;
  // 2) effetti dinamici
  c.globalCompositeOperation = 'lighter';
  if(id==='hopper'){
    const warn = s.hopT !== undefined && s.hopT < .45;
    const fl = 1 + Math.sin(t*60)*.12 + (warn ? .6 : 0);
    for(const yy of [-1.6, 1.6, 0]){
      const e = c.createLinearGradient(-12.8*K, 0, -(19 + 5*fl)*K, 0);
      e.addColorStop(0, 'rgba(255,255,255,.95)'); e.addColorStop(.25, 'rgba(140,190,255,.7)'); e.addColorStop(1, 'rgba(60,90,255,0)');
      c.fillStyle = e; c.beginPath(); c.moveTo(-12.8*K, (yy-1)*K); c.lineTo(-(19+5*fl)*K, yy*K); c.lineTo(-12.8*K, (yy+1)*K); c.fill();
    }
    if(warn){ c.strokeStyle = 'rgba(255,220,90,.8)'; c.lineWidth = 1.4*K; c.setLineDash([3*K,3*K]); c.lineDashOffset = -t*30;
      c.beginPath(); c.arc(0, 0, 17*K, 0, TAU); c.stroke(); c.setLineDash([]); }
  } else if(id==='mine'){
    const p = .5 + .5*Math.sin(t*7);
    const g2 = c.createRadialGradient(0, 0, 0, 0, 0, 5*K); g2.addColorStop(0, `rgba(255,120,130,${.9})`); g2.addColorStop(.35, `rgba(255,40,70,${.5+.4*p})`); g2.addColorStop(1, 'rgba(255,0,40,0)');
    c.fillStyle = g2; c.beginPath(); c.arc(0, 0, (3.2+1.4*p)*K, 0, TAU); c.fill();
    for(let i=0;i<8;i++){ const a = i*Math.PI/4; if(((t*4|0)+i)%3) continue; flare(c, Math.cos(a)*10.5*K, Math.sin(a)*10.5*K, 1.4*K, 'rgba(255,60,80,.8)', .9); }
  } else if(id==='hunter'){
    const eg = c.createRadialGradient(4*K, 0, 0, 4*K, 0, 4.5*K);
    eg.addColorStop(0, '#ffffff'); eg.addColorStop(.2, 'rgba(255,70,90,.95)'); eg.addColorStop(1, 'rgba(255,0,40,0)');
    c.fillStyle = eg; c.beginPath(); c.arc(4*K, 0, 4.5*K, 0, TAU); c.fill();
    for(const sg of [-1,1]){
      const e = c.createLinearGradient(-9.5*K, 0, -16*K, 0); e.addColorStop(0, 'rgba(230,170,255,.9)'); e.addColorStop(1, 'rgba(150,60,255,0)');
      c.fillStyle = e; c.beginPath(); c.moveTo(-9.5*K, (sg*9.6-1.1)*K); c.lineTo(-(15+Math.random()*2)*K, sg*9.6*K); c.lineTo(-9.5*K, (sg*9.6+1.1)*K); c.fill();
    }
  } else if(id==='laser'){
    const on = s.phase==='charge' || s.phase==='fire', ch = s.phase==='fire' ? 1 : s.phase==='charge' ? .5 + .5*Math.sin(t*30) : .25;
    for(let i=0;i<5;i++){ const xx = (3.9 + i*2)*K; c.fillStyle = `rgba(255,90,110,${on ? .35*ch : .06})`; c.fillRect(xx - .5*K, -3.3*K, 1*K, 6.6*K); }
    flare(c, 15.6*K, 0, (on ? 4 + 3*ch : 2)*K, 'rgba(255,70,95,.9)', on ? 1 : .6);
  } else if(id==='fast'){
    flare(c, 11.2*K, 0, 1.6*K, 'rgba(120,180,255,.7)', .35 + .25*Math.sin(t*3));
  }
  // luci di navigazione lampeggianti
  for(const [lx2, ly2, col, per, off] of SAT_LIGHTS[id]){
    const ph = ((t + off) % per) / per;
    if(ph < .12) flare(c, lx2*K, ly2*K, 1.9*K, col, 1 - ph/.12*.5);
    else { c.fillStyle = col; c.globalAlpha = .55; c.beginPath(); c.arc(lx2*K, ly2*K, .35*K, 0, TAU); c.fill(); c.globalAlpha = 1; }
  }
  // riflesso speculare del Sole sui pannelli (lampo quando l'angolo è giusto)
  const gl = SAT_GLINT[id];
  if(gl.length){
    const sh = Math.pow(Math.max(0, Math.cos((s.a || 0)*3 + (s.rot || 0)*.7)), 40);
    if(sh > .02) for(const [gx, gy] of gl) flare(c, gx*K, gy*K, (2 + 4*sh)*K, 'rgba(210,230,255,.85)', sh);
  }
  c.restore();
}

function renderGuide(){
  $('slist').innerHTML = '';
  SAT_TYPES.forEach(T => {
    const k = document.createElement('canvas'); k.width = k.height = 184;
    const fake = {type:T.id, rot:0, a:-Math.PI/2, v:1, face:-.6, phase:'charge'};
    const kc = k.getContext('2d'); kc.scale(2, 2);
    const KS = {classic:1.65, fast:2.1, station:1.1, hopper:2.5, mine:2.6, hunter:2.6, laser:2.2};
    drawSatType(kc, fake, 46, 46, KS[T.id], .05, -2.3, 2);
    const li = document.createElement('li');
    li.innerHTML = `<img src="${k.toDataURL()}" alt=""><div><div class="n">${tr(T.name)}</div><div class="d">${tr(T.desc)}</div><div class="l">${T.lvl>1 ? tr('from level {n}', {n: T.lvl}) : tr('always')}</div></div>`;
    $('slist').appendChild(li);
  });
  $('glist').innerHTML = '';
  STAR_TYPES.forEach(T => {
    const k = document.createElement('canvas'); k.width = k.height = 184;
    const kc = k.getContext('2d'); kc.scale(2, 2);
    drawStarType(kc, T.id, 46, 46, 17, 1.1);
    const li = document.createElement('li');
    li.innerHTML = `<img src="${k.toDataURL()}" alt=""><div><div class="n">${tr(T.name)}</div><div class="d">${tr(T.desc)}</div><div class="l">${T.lvl>1 ? tr('from level {n}', {n: T.lvl}) : tr('always')}</div></div>`;
    $('glist').appendChild(li);
  });
}

// ---------- audio ----------
let actx = null;
function audio(){ if(BOT) return; try{ if(!actx) actx = new (window.AudioContext||window.webkitAudioContext)(); if(actx.state==='suspended') actx.resume(); }catch(e){} }
function beep(f, d=.08, type='sine', vol=.08, slide=0){
  if(!actx) return;
  try{ const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,f+slide), t+d);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t+d);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t+d+.02); }catch(e){}
}

// ---------- stato ----------
let shieldT = 0, slowT = 0, magnetT = 0, invuln = 0, flash = 0, texts = [];
let state = 'menu', P, sats, stars, parts, score, lvl, L, lvlPts, satT, starT, shake, deadT, time = 0, banner, grace, runCoins, planet;
const rand = (a,b) => a + Math.random()*(b-a);
const pos = (a, r) => [cx + Math.cos(a)*r, cy + Math.sin(a)*r];

function reset(){
  planet = byId(save.sel) || PLANETS[0];
  P = {a:-Math.PI/2, ring:1, r:radii[1], dir:1, trail:[], spin:0, hist:[], ghostT:0, wasJumping:false};
  sparks = []; ghosts = []; ripples = [];
  sats = []; stars = []; parts = []; waves = []; meteors = []; meteorT = 9; debris = []; debrisT = 0; usedChance = false; for(let i=0, nR = rocksMax();i<nR;i++) addDebris(i/nR*TAU, false);
  nova = null; score = 0; lvl = 1; L = level(1); lvlPts = 0; runCoins = 0;
  satT = 2; starT = .4; shake = 0; deadT = 0; grace = 0;
  shieldT = slowT = magnetT = invuln = flash = 0; texts = [];
  banner = {t:2.2, title:tr('LEVEL {n}', {n:1}), sub:L.name};
  updHud();
}
function updHud(){
  $('score').textContent = score;
  $('lvl').textContent = tr('Level {n} · {name}', {n: lvl, name: L.name});
  $('bar').style.width = Math.min(100, lvlPts / L.target * 100) + '%';
  refreshCoins();
}
function burst(x, y, color, n, sp=160){
  for(let i=0;i<n;i++){ const a=Math.random()*Math.PI*2, v=rand(.3,1)*sp*S;
    parts.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:rand(.4,.9),max:.9,color,r:rand(1.5,3.2)*S}); }
}
function spawnSat(force){
  const pool = SAT_TYPES.filter(T => T.lvl <= lvl);
  let w = Math.random() * pool.reduce((a,T) => a + T.w, 0), T = pool[0];
  for(const t of pool){ w -= t.w; if(w <= 0){ T = t; break; } }
  if(force) T = SATT[force];
  else if(T.id==='fast' && sats.some(q => q.type==='fast')) T = SATT.classic;
  if(T.id==='station' && sats.some(q => q.type==='station')) T = SATT.classic;
  if(T.id==='laser' && sats.some(q => q.type==='laser')) T = SATT.classic;
  const ring = T.id==='hunter' ? P.ring : Math.floor(Math.random()*3);
  const life = T.life || [7,10];
  const s = {type:T.id, ring, r:radii[ring], a:P.a + Math.PI + rand(-.9,.9), v:-P.dir*rand(.8,1.2)*L.satSpeed*T.sp,
    age:0, life:rand(life[0],life[1]), rot:Math.random()*6, trail:[]};
  if(T.id==='hopper') s.hopT = rand(1.6,2.4);
  if(T.id==='hunter') s.huntT = 2.4;
  if(T.id==='laser'){ s.lz = 1.8; s.phase = 'idle'; }
  sats.push(s);
}
function angDiff(a, b){ let d = (a - b) % (Math.PI*2); if(d > Math.PI) d -= Math.PI*2; if(d < -Math.PI) d += Math.PI*2; return d; }
function spawnStar(){
  const pool = STAR_TYPES.filter(T => T.lvl <= lvl && !(score===0 && T.id!=='normal'));
  let r = Math.random() * pool.reduce((a,T) => a + T.w, 0), T = pool[0];
  for(const t of pool){ r -= t.w; if(r <= 0){ T = t; break; } }
  stars.push({type:T.id, ring:Math.floor(Math.random()*3), a:P.a + P.dir*rand(1.2,4.5), age:0, life:T.life,
    spin:Math.random()*6, v: T.id==='blue' ? (Math.random()<.5?-1:1)*rand(.45,.75) : 0});
}
function starXY(s){ return s.free ? [s.x, s.y] : pos(s.a, radii[s.ring]); }
function say(x, y, txt, col){ texts.push({x, y, txt, col, life:1.1}); }
// ---------- missioni ----------
const MTYPES = {
  stars:    {txt:n => tr('Collect {n} stars', {n}),                    goals:[10,25,50,100,200,350],  rew:[40,80,150,250,400,600]},
  starsRun: {txt:n => tr('Collect {n} stars in one game', {n}),        goals:[5,10,18,28,40,55],      rew:[50,100,170,260,380,550], run:true},
  score:    {txt:n => tr('Score {n} points in one game', {n}),         goals:[10,25,45,75,110,160],   rew:[50,100,170,260,380,550], run:true},
  level:    {txt:n => tr('Reach level {n}', {n}),                      goals:[2,3,4,6,8,10],          rew:[40,90,160,260,400,600], run:true},
  survive:  {txt:n => tr('Survive {n} seconds in one game', {n}),      goals:[30,60,90,140,200,280],  rew:[40,90,160,250,380,550], run:true},
  smash:    {txt:n => plural('Smash {n} meteor with your rocks', 'Smash {n} meteors with your rocks', n), goals:[1,3,6,10,16,25], rew:[50,100,170,260,380,550]},
  rainbow:  {txt:n => plural('Collect {n} rainbow star', 'Collect {n} rainbow stars', n), goals:[1,2,4,6,9,13],         rew:[60,120,200,300,420,600]},
  jumps:    {txt:n => tr('Change ring {n} times', {n}),                goals:[25,60,120,220,350,500], rew:[30,70,130,220,340,500]},
  shield:   {txt:n => plural('Block {n} hit with a shield', 'Block {n} hits with a shield', n), goals:[1,2,4,7,10,15],   rew:[50,100,170,260,380,550]},
  land:     {txt:n => plural('Land on a planet {n} time', 'Land on a planet {n} times', n), goals:[1,2,4,7,10,15],      rew:[30,60,110,180,260,380]},
  games:    {txt:n => plural('Play {n} game', 'Play {n} games', n),                       goals:[3,6,10,15,25,40],       rew:[30,60,110,180,260,380]},
};
const M_ACTIVE = 3;
function mState(){
  save.mis = save.mis || {active:[], tier:{}, done:0};
  const M = save.mis;
  while(M.active.length < M_ACTIVE){
    const used = M.active.map(m => m.t), pool = Object.keys(MTYPES).filter(t => !used.includes(t) && t !== M.last);
    const t = pool[Math.floor(Math.random()*pool.length)], T = MTYPES[t], k = M.tier[t] || 0, i = Math.min(k, T.goals.length - 1);
    const extra = Math.max(0, k - (T.goals.length - 1)); // oltre l'ultimo livello: sempre un po' più difficile
    M.active.push({t, goal:Math.round(T.goals[i]*(1 + extra*.5)), rew:Math.round(T.rew[i]*(1 + extra*.5)), prog:0, done:false, tier:k + 1});
  }
  return M;
}
function mProgress(t, v, isMax){ if(BOT) return;
  if(state!=='play' && state!=='land' && t!=='games') return;
  const M = mState(); let changed = false;
  for(const m of M.active){
    if(m.t !== t || m.done) continue;
    const np = isMax ? Math.max(m.prog, v) : m.prog + v;
    if(np === m.prog) continue;
    m.prog = Math.min(np, m.goal); changed = true;
    if(m.prog >= m.goal){
      m.done = true;
      if(state==='play') { say(cx, cy - radii[2]*.55, tr('MISSION COMPLETE!'), '#5effa8'); beep(784,.12,'triangle',.07,0); setTimeout(()=>beep(1046,.18,'triangle',.07,0),110); }
    }
  }
  if(changed){ persist(); refreshMBadge(); }
}
function mRunStart(){ // le missioni "in una partita" ripartono da zero
  const M = mState(); M.active.forEach(m => { if(MTYPES[m.t].run && !m.done) m.prog = 0; });
  runStars = 0; runTime = 0;
}
let runStars = 0, runTime = 0;
function refreshMBadge(){ const n = mState().active.filter(m => m.done).length, b = $('mBadge'); if(!b) return; b.textContent = n; b.classList.toggle('on', n > 0); }
function claimMission(i){
  const M = mState(), m = M.active[i]; if(!m || !m.done) return;
  save.coins += m.rew; refreshCoins();
  M.tier[m.t] = (M.tier[m.t] || 0) + 1; M.done = (M.done || 0) + 1; M.last = m.t;
  M.active.splice(i, 1); mState(); persist();
  beep(660,.1,'triangle',.07,440); setTimeout(()=>beep(990,.14,'triangle',.06,300),90);
  renderMissions(); refreshMBadge();
}
function renderMissions(){
  const M = mState(), box = $('mlist'); box.innerHTML = '';
  M.active.forEach((m, i) => {
    const T = MTYPES[m.t], d = document.createElement('div'); d.className = 'mi' + (m.done ? ' done' : '');
    d.innerHTML = `<div class="lvl">${m.tier}</div><div class="mx"><div class="mt">${T.txt(m.goal)}</div>
      <div class="mr"><span class="coin"></span>${m.rew}</div>
      <div class="bar"><i style="width:${Math.round(m.prog/m.goal*100)}%"></i></div>
      <div class="pc">${m.done ? tr('Completed!') : `${m.prog} / ${m.goal}` + (T.run ? tr(' · best this game') : '')}</div></div>`;
    if(m.done){ const b = document.createElement('button'); b.innerHTML = tr('CLAIM'); b.onclick = () => claimMission(i); d.appendChild(b); }
    box.appendChild(d);
  });
  $('mstat').textContent = tr('Missions completed: {n}', {n: M.done || 0});
}
function changeRing(d){
  const n = Math.max(0, Math.min(2, P.ring + d));
  if(n !== P.ring){ P.ring = n; beep(d>0?520:380,.07,'triangle',.06, d>0?160:-120); mProgress('jumps', 1); }
  else beep(160,.05,'square',.03);
}
function reverse(){ P.dir *= -1; beep(300,.06,'sine',.05,200); }

// ---------- livello 79: il Sole esplode e regala tutto ----------
const NOVA_LVL = 79, NOVA_BOOM = 3, NOVA_END = 10.5;
let nova = null;
function grantEverything(){
  save.owned = PLANETS.map(p => p.id);
  save.trails = TRAILS.map(t => t.id);
  grantUpgrade('vip');
  save.coins += 25000; save.novaDone = true;
  persist(); refreshCoins();
}
function startNova(){
  nova = {t:0, boomed:false, gifted:false, debris:[]};
  banner = null;
  beep(70, 3, 'sawtooth', .09, -35); beep(110, 3, 'triangle', .05, -60);
}
function novaBoom(){
  nova.boomed = true; flash = 1; shake = 26*S;
  for(const s of sats){ const [x,y] = pos(s.a, s.r); burst(x,y,'#ff4d5e',14,200); }
  sats = []; stars = [];
  for(const m of meteors) burst(m.x, m.y, '#ffb36b', 10, 180);
  meteors = [];
  const cols = ['#ffffff','#fff2b0','#ffd25e','#ff9a3d','#ff5a3a','#ff7ad9','#9ff4ff'];
  for(let i=0;i<220;i++){ const a = Math.random()*TAU, v = rand(.15,1)*Math.max(W,H)*.75;
    nova.debris.push({x:cx, y:cy, vx:Math.cos(a)*v, vy:Math.sin(a)*v, life:rand(1.6,3.6), max:3.6, r:rand(1.2,4.2)*S, col:cols[i%cols.length]}); }
  const big = Math.hypot(W,H);
  wave(cx,cy,big,'#ffffff',1.2,18); wave(cx,cy,big*.8,'#ffd25e',1.7,12); wave(cx,cy,big*.6,'#ff6a3a',2.3,9); wave(cx,cy,big*.45,'#ff7ad9',2.9,7);
  beep(55, 2.6, 'sawtooth', .16, -25); beep(90, 1.6, 'square', .08, -60); beep(1400, .9, 'sine', .05, -1300);
  [523,659,784,1047].forEach((f,i) => setTimeout(() => beep(f,.5,'triangle',.06), 1300 + i*160));
}
function updateNova(dt){
  nova.t += dt;
  if(nova.t < NOVA_BOOM) shake = Math.max(shake, (nova.t/NOVA_BOOM)*7*S);
  if(!nova.boomed && nova.t >= NOVA_BOOM) novaBoom();
  if(!nova.gifted && nova.t >= NOVA_BOOM + 1.6){ nova.gifted = true; grantEverything(); beep(880,.3,'triangle',.07,440); }
  for(const d of nova.debris){ d.x += d.vx*dt; d.y += d.vy*dt; d.vx *= .985; d.vy *= .985; d.life -= dt; }
  nova.debris = nova.debris.filter(d => d.life > 0);
  if(nova.t >= NOVA_END){ nova = null; persist(); reset(); toMenu(); }
}
// disegnato al posto del Sole
function drawNova(dt){
  const t = nova.t;
  if(t < NOVA_BOOM){ // il Sole si gonfia, trema e diventa bianco
    const k = t/NOVA_BOOM, sc = 1 + k*k*1.4, j = k*4*S;
    ctx.save(); ctx.translate(cx + rand(-j,j), cy + rand(-j,j)); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
    drawSun(dt); ctx.restore();
    const R = 40*S*sc;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const pulse = .5 + .5*Math.sin(t*(6 + k*30));
    const g = ctx.createRadialGradient(cx,cy,0,cx,cy,R*(1.2 + k*2.5));
    g.addColorStop(0, `rgba(255,255,255,${k*.95})`); g.addColorStop(.4, `rgba(255,${Math.round(230-k*120)},${Math.round(180-k*140)},${.25 + k*.4*pulse})`); g.addColorStop(1,'rgba(255,80,30,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx,cy,R*(1.2 + k*2.5),0,TAU); ctx.fill();
    // getti di luce che escono
    const nR = 6 + Math.floor(k*14);
    for(let i=0;i<nR;i++){ const a = i/nR*TAU + t*.4 + Math.sin(i*3.1)*.3, L2 = R*(1.5 + k*4)*(0.6 + .4*Math.sin(t*9 + i));
      ctx.strokeStyle = `rgba(255,240,200,${.15 + k*.45})`; ctx.lineWidth = (1 + k*3)*S;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a)*R*.9, cy + Math.sin(a)*R*.9); ctx.lineTo(cx + Math.cos(a)*L2, cy + Math.sin(a)*L2); ctx.stroke(); }
    ctx.restore();
    return;
  }
  const e = t - NOVA_BOOM, big = Math.hypot(W,H);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  // nube della supernova che si espande e sfuma
  const rN = Math.min(big, 60*S + e*big*.32), aN = Math.max(0, 1 - e/(NOVA_END - NOVA_BOOM));
  const ng = ctx.createRadialGradient(cx,cy,rN*.15,cx,cy,rN);
  ng.addColorStop(0, `rgba(255,255,255,${.5*aN*Math.max(0,1-e*.7)})`);
  ng.addColorStop(.35, `rgba(255,140,60,${.35*aN})`);
  ng.addColorStop(.7, `rgba(255,70,170,${.22*aN})`);
  ng.addColorStop(.9, `rgba(110,160,255,${.16*aN})`);
  ng.addColorStop(1, 'rgba(60,80,255,0)');
  ctx.fillStyle = ng; ctx.beginPath(); ctx.arc(cx,cy,rN,0,TAU); ctx.fill();
  // anello d'urto
  const rS = e*big*.55;
  if(rS < big){ ctx.strokeStyle = `rgba(255,245,220,${Math.max(0,.8 - e*.35)})`; ctx.lineWidth = (10 - Math.min(8,e*3))*S;
    ctx.beginPath(); ctx.arc(cx,cy,rS,0,TAU); ctx.stroke(); }
  // frammenti
  for(const d of nova.debris){ const f = Math.max(0, d.life/d.max);
    ctx.globalAlpha = f; ctx.strokeStyle = d.col; ctx.lineWidth = d.r;
    ctx.beginPath(); ctx.moveTo(d.x - d.vx*.04, d.y - d.vy*.04); ctx.lineTo(d.x, d.y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // stella di neutroni pulsante, poi nasce un nuovo Sole
  const reborn = NOVA_END - 2.2;
  if(t < reborn){ const pr = (3 + 2*Math.sin(t*14))*S;
    const cg = ctx.createRadialGradient(cx,cy,0,cx,cy,pr*6); cg.addColorStop(0,'rgba(220,240,255,.95)'); cg.addColorStop(1,'rgba(120,170,255,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx,cy,pr*6,0,TAU); ctx.fill(); }
  ctx.restore();
  if(t >= reborn){ const k = Math.min(1, (t - reborn)/2.2), sc = Math.max(.01, 1 - Math.pow(1-k, 3));
    ctx.save(); ctx.globalAlpha = k; ctx.translate(cx,cy); ctx.scale(sc,sc); ctx.translate(-cx,-cy); drawSun(dt); ctx.restore(); }
}
function drawNovaText(){
  const e = nova.t - NOVA_BOOM - .5; if(e < 0) return;
  const out = NOVA_END - NOVA_BOOM - .5 - e;
  const a = Math.max(0, Math.min(1, e*2, out*1.5));
  ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
  const by = cy - Math.min(radii[2] + 30*S, H*.3);
  const hue = (time*120) % 360;
  ctx.shadowColor = `hsl(${hue},100%,65%)`; ctx.shadowBlur = 28;
  ctx.fillStyle = '#fff'; ctx.font = `900 ${Math.round(Math.min(44*S, W*.11))}px "Orbitron","Space Grotesk",system-ui,sans-serif`;
  const sc = 1 + Math.max(0, .5 - e)*.8;
  ctx.translate(cx, by); ctx.scale(sc, sc); ctx.fillText('SUPERNOVA!', 0, 0);
  ctx.restore();
  if(nova.gifted){ const g = Math.min(1, (nova.t - NOVA_BOOM - 1.6)*2, out*1.5);
    ctx.save(); ctx.globalAlpha = Math.max(0,g); ctx.textAlign = 'center';
    ctx.shadowColor = '#ffd25e'; ctx.shadowBlur = 16; ctx.fillStyle = '#ffd25e';
    ctx.font = `700 ${Math.round(Math.min(20*S, W*.055))}px "Space Grotesk",system-ui,sans-serif`;
    ctx.fillText('The Sun exploded: everything is FREE!', cx, by + 34*S);
    ctx.shadowBlur = 0; ctx.fillStyle = '#e6ecff'; ctx.font = `500 ${Math.round(Math.min(14*S, W*.04))}px "Space Grotesk",system-ui,sans-serif`;
    ctx.fillText('All planets · all trails · all upgrades · +25,000 coins', cx, by + 58*S);
    ctx.restore(); }
}

function levelUp(){
  const bonus = Math.round(lvl * 10 * planet.mult);
  save.coins += bonus; runCoins += bonus; persist();
  lvl++; L = level(lvl); lvlPts = 0; grace = 1.8; mProgress('level', lvl, true);
  for(const s of sats){ const [x,y] = pos(s.a, s.r); burst(x,y,'#ff4d5e',10,120); }
  sats = [];
  wave(cx,cy,radii[2]+60*S,'#ffd98a',1.4,8); wave(cx,cy,radii[1],'#9ff4ff',1.1,5);
  banner = {t:2.4, title:tr('LEVEL {n}', {n: lvl}), sub:tr('{name} · +{n} coins', {name: L.name, n: bonus})};
  beep(523,.12,'triangle',.07); setTimeout(()=>beep(659,.12,'triangle',.07),110); setTimeout(()=>beep(784,.2,'triangle',.07,200),220);
  updHud();
  if(lvl === NOVA_LVL) startNova();
}

// ---------- schermate ----------
function show(id){ ['menu','shop','guide','missions','over','paused','adminLock','admin','versus','vsOver','language','calendar'].forEach(k => $(k).classList.toggle('hidden', k !== id));
  $('hud').style.visibility = $('pauseBtn').style.visibility = $('vsHud').style.visibility = (id && id!=='paused') ? 'hidden' : 'visible';
  $('musicBtn').style.right = (id && id!=='paused') ? '16px' : '64px'; }
// ---------- musica calma (generata) ----------
let musicOn = true; try{ musicOn = localStorage.getItem('orbita-music') !== 'off'; }catch(e){}
const M = {gain:null, delay:null, timer:null, next:0, step:0, playing:false};
const hz = m => 440 * Math.pow(2, (m-69)/12);
const CHORDS = [ // Fmaj7 - Am7 - Cmaj7 - G6sus: morbida e sospesa
  {bass:41, pad:[57,60,64,69]}, {bass:45, pad:[57,60,64,67]},
  {bass:36, pad:[55,59,62,64]}, {bass:43, pad:[55,59,62,67]},
];
const STEP = 60/66/2; // crome a 66 bpm
function musicInit(){
  if(M.gain || !actx) return;
  M.gain = actx.createGain(); M.gain.gain.value = 0; M.gain.connect(actx.destination);
  const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
  M.delay = actx.createDelay(1.5); M.delay.delayTime.value = STEP*3;
  const fb = actx.createGain(); fb.gain.value = .38;
  M.delay.connect(lp); lp.connect(fb); fb.connect(M.delay); lp.connect(M.gain);
}
function voice(f, t, dur, type, vol, attack, toDelay){
  const o = actx.createOscillator(), g = actx.createGain(), f2 = actx.createBiquadFilter();
  o.type = type; o.frequency.value = f; f2.type = 'lowpass'; f2.frequency.value = 1400;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur - 1)); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(f2).connect(g); g.connect(M.gain); if(toDelay) g.connect(M.delay);
  o.start(t); o.stop(t + dur + .05);
}
function musicStep(step, t){
  const bar = Math.floor(step/8) % CHORDS.length, ch = CHORDS[bar], beat = step % 8;
  if(beat === 0){
    ch.pad.forEach((m,i) => { voice(hz(m), t, STEP*8*1.15, 'sine', .028, 1.4, false);
                              voice(hz(m)*1.004, t, STEP*8*1.15, 'triangle', .012, 1.6, false); });
    voice(hz(ch.bass), t, STEP*8, 'sine', .07, .3, false);
  }
  if(beat === 4) voice(hz(ch.bass+12), t, STEP*4, 'sine', .03, .2, false);
  if(Math.random() < (beat%2 ? .35 : .6)){
    const notes = ch.pad.map(m => m + 12), m = notes[Math.floor(Math.random()*notes.length)];
    voice(hz(m), t, STEP*2.2, 'triangle', .03, .02, true);
  }
}
function musicPlay(){
  if(!musicOn || !actx) return;
  musicInit(); if(M.playing) return;
  M.playing = true; M.next = actx.currentTime + .1;
  M.gain.gain.cancelScheduledValues(actx.currentTime);
  M.gain.gain.setValueAtTime(M.gain.gain.value, actx.currentTime);
  M.gain.gain.linearRampToValueAtTime(1, actx.currentTime + 2);
  M.timer = setInterval(() => {
    while(M.next < actx.currentTime + .3){ musicStep(M.step, M.next); M.next += STEP; M.step++; }
  }, 80);
}
function musicStop(fade = .6){
  if(!M.playing || !actx) return;
  M.playing = false; clearInterval(M.timer);
  const t = actx.currentTime;
  M.gain.gain.cancelScheduledValues(t); M.gain.gain.setValueAtTime(M.gain.gain.value, t);
  M.gain.gain.linearRampToValueAtTime(0, t + fade);
}
function refreshMusicBtn(){ $('musicBtn').classList.toggle('off', !musicOn); }
$('musicBtn').onclick = e => {
  e.stopPropagation(); audio(); musicOn = !musicOn;
  try{ localStorage.setItem('orbita-music', musicOn ? 'on' : 'off'); }catch(err){}
  refreshMusicBtn();
  if(musicOn && state!=='pause' && state!=='dying' && state!=='over') musicPlay(); else musicStop(.3);
};
refreshMusicBtn();

let runBoost = {}; // potenziamenti di una sola partita (premi del calendario)
const takeBoost = () => { runBoost = Object.assign({}, save.boost); if(Object.keys(runBoost).length){ save.boost = {}; persist(); } };
function start(){ audio(); takeBoost(); reset();
  if(ADM.startLvl > 1){ lvl = ADM.startLvl; L = level(lvl); banner = {t:2.2, title:tr('LEVEL {n}', {n: lvl}), sub:L.name}; updHud(); }
  if(hasUpg('startShield') || runBoost.shield) shieldT = 10;
  state='play'; show(null); beep(440,.1,'triangle',.07,440); musicPlay();
  mRunStart(); mProgress('games', 1); mProgress('level', lvl, true); }
function toMenu(){ vsSetSplit(false, true); vsDropOpp(); VS.on = false; VS.token++; $('vsHud').classList.add('gone'); state='menu'; refreshMenu(); show('menu'); musicPlay(); }
// il browser lascia partire l'audio solo dopo un primo tocco o tasto
function firstGesture(){ audio(); if(state==='menu' || state==='shop') musicPlay(); }
addEventListener('pointerdown', firstGesture, {once:true});
addEventListener('keydown', firstGesture, {once:true});
function togglePause(){
  if(state==='play'){ state='pause'; $('quitBtn').textContent = VS.on && !VS.decided ? tr('FORFEIT') : tr('MENU'); show('paused'); musicStop(.4); }
  else if(state==='pause'){ state='play'; show(null); last=performance.now(); musicPlay(); }
}
refreshMBadge();
// ---------- Versus Mode ----------
// Sfida da 2 minuti contro un avversario. Oggi l'avversario e' un bot (src/versus/bot.ts);
// un giocatore online dovra' solo esporre la stessa forma (interfaccia Opponent).
const VS_STAKES = [75, 300, 1000], VS_TIME = 120;
let VS_STAKE = 75;
function vsRenderStakes(){
  if(!VS_STAKES.includes(save.vsStake) || save.vsStake > save.coins) save.vsStake = 75;
  VS_STAKE = save.vsStake;
  const box = $('vsStakes'); box.innerHTML = '';
  VS_STAKES.forEach(v => { const b = document.createElement('button'); b.textContent = v; b.className = v === VS_STAKE ? 'on' : ''; b.disabled = v > save.coins && v !== 75;
    b.onclick = () => { save.vsStake = v; persist(); vsRenderStakes(); vsStatusLine(); }; box.appendChild(b); });
}
function vsStatusLine(){
  $('vsStatus').textContent = tr('Win +{n} coins · Lose -{n} coins', {n: VS_STAKE}) + ((save.vsW||save.vsL) ? tr(' · Record {w}W-{l}L', {w: save.vsW||0, l: save.vsL||0}) : '');
}
const BOT_NICKS = ['NovaKid','Kepler_7','LunaRossa','Orbitron','StellaX','Zenith92','Pulsar','AstroGatto','CometDan','VegaPrime','Nebula','MarteSolo','Quasar','Iride','Aurora_K'];
const cleanNick = v => String(v || '').replace(/[<>]/g, '').trim().slice(0, 14);
const mmss = t => { const s = Math.ceil(Math.max(0, t)); return Math.floor(s/60) + ':' + String(s%60).padStart(2, '0'); };
// pianeta casuale dell'avversario, mai uguale a quello che usi tu
function botPlanetId(){ const pool = PLANETS.filter(p => p.id !== save.sel); return pool[Math.floor(rand(0, pool.length))].id; }
function createFrameOpponent(nick){
  const q = new URLSearchParams({gfx: gfxPref, lang: getLang(), planet: botPlanetId()});
  const f = document.createElement('iframe'); f.name = 'orbit-bot?' + q; f.srcdoc = PRISTINE_HTML; f.title = 'Opponent'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
  $('vsFrameBox').appendChild(f);
  return { nick, frame: f, alive: true, ready: false, lvl: 1, progress: 0, dead: false,
    update(dt){ if(this.alive && this.ready) f.contentWindow.postMessage({t:'step', dt, draw: VS.split && state==='play', S}, '*'); },
    destroy(){ this.alive = false; f.remove(); } };
}
function vsDropOpp(){ if(VS.pending){ VS.pending.destroy(); VS.pending = null; } if(VS.opp) VS.opp.destroy(); }
addEventListener('message', e => {
  const m = e.data; if(!m || typeof m !== 'object') return;
  if(BOT){ if(e.source === parent && m.t === 'step') botStep(m.dt, m.draw, m.S); return; }
  for(const o of [VS.pending, VS.opp]){
    if(!o || !o.alive || !o.frame || e.source !== o.frame.contentWindow) continue;
    if(m.t === 'ready') o.ready = true;
    else if(m.t === 'state'){ o.lvl = m.lvl; o.progress = m.progress; o.dead = !!m.dead; }
  }
});
function vsLobby(){
  VS.token++; vsDropOpp();
  $('vsNick').value = save.nick || ''; $('vsErr').innerHTML = '&nbsp;';
  $('vsFace').classList.add('gone'); $('vsPlay').disabled = false;
  vsRenderStakes(); vsStatusLine(); vsInviteUI();
  state = 'shop'; show('versus');
}
function vsFind(){
  const nick = cleanNick($('vsNick').value);
  if(nick.length < 2){ $('vsErr').textContent = tr('Enter a nickname (2-14 characters).'); const i = $('vsNick'); i.classList.remove('shake'); void i.offsetWidth; i.classList.add('shake'); i.focus(); return; }
  audio(); save.nick = nick; persist(); $('vsErr').innerHTML = '&nbsp;';
  if(state === 'over'){ state = 'shop'; show('versus'); }
  vsDropOpp(); VS.on = false; const tk = ++VS.token;
  $('vsPlay').disabled = true; $('vsFace').classList.add('gone'); $('vsStatus').textContent = tr('Searching for an opponent...');
  const fallback = () => { if(tk === VS.token) vsFindBot(nick, tk); };
  if(!vsCanOnline()) return fallback();
  vsSearchOnline(nick, tk, opp => { if(tk !== VS.token) return; if(opp) vsAnnounce(nick, opp, tk, 1500); else fallback(); });
}
// avversario finto (bot) quando non c'e' nessuno online
function vsFindBot(nick, tk){
  const opp = createFrameOpponent(BOT_NICKS[Math.floor(rand(0, BOT_NICKS.length))]); VS.pending = opp;
  setTimeout(() => {
    if(tk !== VS.token) return;
    $('vsMe').textContent = nick; $('vsOpp').textContent = opp.nick; $('vsFace').classList.remove('gone');
    $('vsStatus').textContent = tr('Opponent found!'); beep(660,.1,'triangle',.07,300);
    const begin = tries => {
      if(tk !== VS.token) return;
      if(opp.ready) vsStart(nick, opp);
      else if(tries > 60){ vsDropOpp(); $('vsFace').classList.add('gone'); $('vsStatus').textContent = tr('Could not start the match. Try again.'); $('vsPlay').disabled = false; }
      else setTimeout(() => begin(tries + 1), 150);
    };
    setTimeout(() => begin(0), 1500);
  }, rand(1100, 2300));
}
// ---------- partite online (Worker + Durable Object) ----------
const vsCanOnline = () => !BOT && /^https?:$/.test(location.protocol);
function vsAnnounce(nick, opp, tk, wait){
  $('vsMe').textContent = nick; $('vsOpp').textContent = opp.nick; $('vsFace').classList.remove('gone');
  $('vsStatus').textContent = tr('Opponent found!'); beep(660,.1,'triangle',.07,300);
  setTimeout(() => { if(tk === VS.token && opp.alive) vsStart(nick, opp); }, wait);
}
function makeRemoteOpponent(ws, nick){
  const view = document.createElement('div'); view.className = 'vsLive';
  view.innerHTML = '<small></small><b>Lv 1</b><div class="vsPB"><i></i></div>';
  $('vsFrameBox').appendChild(view);
  const o = { nick, frame:null, view, online:true, alive:true, ready:true, lvl:1, progress:0, dead:false,
    update(){}, send(m){ if(ws.readyState === 1) ws.send(JSON.stringify(m)); },
    destroy(){ this.alive = false; view.remove(); try{ ws.close(); }catch(e){} } };
  ws.onmessage = ev => { let m; try{ m = JSON.parse(ev.data); }catch(e){ return; }
    if(m.t === 'state'){ o.lvl = m.lvl|0; o.progress = +m.progress || 0; o.dead = !!m.dead; } else if(m.t === 'left') o.dead = true; };
  ws.onclose = () => { if(o.alive) o.dead = true; }; // si e' scollegato: perde
  return o;
}
function vsSearchOnline(nick, tk, cb){
  const base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  let q = null, r = null, fin = false, t2 = 0;
  const kill = () => { try{ q && q.close(); }catch(e){} try{ r && r.close(); }catch(e){} };
  const end = v => { if(fin) return; fin = true; clearTimeout(t1); clearTimeout(t2); if(!v) kill(); cb(v); };
  VS.pending = { alive:true, destroy(){ this.alive = false; fin = true; clearTimeout(t1); clearTimeout(t2); kill(); } };
  const t1 = setTimeout(() => end(null), 7000); // nessuno online: si gioca contro un bot
  try{ q = new WebSocket(`${base}/ws/queue?nick=${encodeURIComponent(nick)}&stake=${VS_STAKE}`); }catch(e){ return end(null); }
  q.onerror = () => { if(!r) end(null); };
  q.onmessage = ev => {
    let m; try{ m = JSON.parse(ev.data); }catch(e){ return; }
    if(m.t !== 'match' || r) return;
    clearTimeout(t1); t2 = setTimeout(() => end(null), 8000);
    try{ r = new WebSocket(`${base}/ws/room/${m.room}?nick=${encodeURIComponent(nick)}`); }catch(e){ return end(null); }
    const oppNick = cleanNick(m.nick) || 'Player';
    r.onerror = () => end(null);
    r.onclose = () => end(null);
    r.onmessage = e2 => { let k; try{ k = JSON.parse(e2.data); }catch(e){ return; }
      if(k.t === 'start' && !fin){ const o = makeRemoteOpponent(r, cleanNick(k.nick) || oppNick); VS.pending = o; end(o); }
      else if(k.t === 'timeout') end(null); };
  };
}
// ---------- sfida con un link ----------
let INVITE = null; // {room, stake} se hai aperto il link di un amico
const hex16 = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
function vsInviteUI(){
  $('vsInvite').classList.add('gone'); $('vsPlay').disabled = false; $('vsChal').disabled = false;
  $('vsPlay').classList.toggle('gone', !!INVITE); $('vsChal').classList.toggle('gone', !!INVITE || !vsCanOnline()); $('vsJoin').classList.toggle('gone', !INVITE);
  if(INVITE){ VS_STAKE = INVITE.stake; $('vsStakes').classList.add('gone'); $('vsStatus').textContent = tr('You were challenged! Enter your nickname and press JOIN.') + ' · ' + tr('Win +{n} coins · Lose -{n} coins', {n: VS_STAKE}); }
  else $('vsStakes').classList.remove('gone');
}
function vsOpenRoom(room, nick, ms, cb){ // entra in una stanza privata; cb(opp) oppure cb(null) se fallisce
  const base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  let fin = false, r = null;
  const end = v => { if(fin) return; fin = true; clearTimeout(t); if(!v){ try{ r && r.close(); }catch(e){} } cb(v); };
  VS.pending = { alive:true, destroy(){ this.alive = false; fin = true; clearTimeout(t); try{ r && r.close(); }catch(e){} } };
  const t = setTimeout(() => end(null), ms);
  try{ r = new WebSocket(`${base}/ws/room/${room}?p=1&nick=${encodeURIComponent(nick)}`); }catch(e){ return end(null); }
  r.onerror = () => end(null); r.onclose = () => end(null);
  r.onmessage = ev => { let k; try{ k = JSON.parse(ev.data); }catch(e){ return; }
    if(k.t === 'start' && !fin){ const o = makeRemoteOpponent(r, cleanNick(k.nick) || 'Player'); VS.pending = o; end(o); }
    else if(k.t === 'timeout') end(null); };
}
function vsNickOk(){
  const nick = cleanNick($('vsNick').value);
  if(nick.length < 2){ $('vsErr').textContent = tr('Enter a nickname (2-14 characters).'); const i = $('vsNick'); i.classList.remove('shake'); void i.offsetWidth; i.classList.add('shake'); i.focus(); return null; }
  audio(); save.nick = nick; persist(); $('vsErr').innerHTML = '&nbsp;'; return nick;
}
function vsChallenge(){
  const nick = vsNickOk(); if(!nick) return;
  vsDropOpp(); VS.on = false; const tk = ++VS.token;
  const room = hex16(), link = `${location.origin}/?room=${room}&stake=${VS_STAKE}`;
  $('vsLink').value = link; $('vsInvite').classList.remove('gone');
  $('vsPlay').disabled = true; $('vsChal').disabled = true;
  $('vsStatus').textContent = tr('Waiting for your friend...');
  vsOpenRoom(room, nick, 300000, opp => {
    if(tk !== VS.token) return;
    if(opp) return vsAnnounce(nick, opp, tk, 1200);
    $('vsStatus').textContent = tr('Could not start the match. Try again.'); vsInviteUI();
  });
}
function vsJoin(){
  const nick = vsNickOk(); if(!nick || !INVITE) return;
  vsDropOpp(); VS.on = false; const tk = ++VS.token, inv = INVITE;
  $('vsJoin').disabled = true; $('vsStatus').textContent = tr('Searching for an opponent...');
  vsOpenRoom(inv.room, nick, 10000, opp => {
    if(tk !== VS.token) return;
    $('vsJoin').disabled = false;
    if(opp){ INVITE = null; return vsAnnounce(nick, opp, tk, 1200); }
    INVITE = null; vsInviteUI(); $('vsStatus').textContent = tr('Could not join: the room is full or has expired.');
  });
}
$('vsChal').onclick = vsChallenge;
$('vsJoin').onclick = vsJoin;
$('vsCopy').onclick = async () => { try{ await navigator.clipboard.writeText($('vsLink').value); }catch(e){ $('vsLink').select(); document.execCommand('copy'); } $('vsCopy').textContent = tr('Link copied!'); setTimeout(() => $('vsCopy').textContent = tr('COPY LINK'), 1800); };
$('vsShare').onclick = () => { const u = $('vsLink').value; if(navigator.share) navigator.share({title:'Orbit', text:tr('Challenge me in Orbit!'), url:u}).catch(()=>{}); else $('vsCopy').click(); };
// link ricevuto: apri direttamente la lobby della sfida
(function(){ if(BOT) return;
  const q = new URLSearchParams(location.search), room = q.get('room'), stake = +q.get('stake');
  if(room && /^[a-f0-9]{16}$/.test(room)){ INVITE = {room, stake: VS_STAKES.includes(stake) ? stake : 75}; history.replaceState(null, '', location.pathname); }
})();
function vsStart(nick, opp){
  takeBoost(); reset(); if(hasUpg('startShield') || runBoost.shield) shieldT = 10;
  Object.assign(VS, {on:true, t:VS_TIME, opp, pending:null, decided:null, endIn:0, nick}); vsSetSplit(false, true);
  $('vsPN').textContent = opp.nick;
  banner = {t:2.4, title:tr('VS {nick}', {nick: opp.nick}), sub:tr('2:00 · highest level wins')};
  $('vsHudMe').textContent = nick; $('vsHudOpp').textContent = opp.nick; $('vsHudOppBox').classList.remove('out');
  $('vsSplitBtn').textContent = tr('WATCH'); $('vsHud').classList.remove('gone'); updVsHud();
  state = 'play'; show(null); beep(440,.1,'triangle',.07,440); musicPlay();
  mRunStart(); mProgress('games', 1);
}
function updVsHud(){
  $('vsTimer').textContent = mmss(VS.t); $('vsTimer').classList.toggle('low', VS.t <= 15 && !VS.decided);
  $('vsHudMeLvl').textContent = tr('Lv {n}', {n: lvl});
  const o = VS.opp; $('vsPL').textContent = o.dead ? tr('OUT') : tr('Lv {n}', {n: o.lvl}); $('vsPBar').style.width = Math.min(100, o.progress*100) + '%';
  if(o.view){ o.view.firstChild.textContent = o.nick; o.view.children[1].textContent = o.dead ? tr('OUT') : tr('Lv {n}', {n: o.lvl}); o.view.lastChild.firstChild.style.width = Math.min(100, o.progress*100) + '%'; }
  $('vsHudOppLvl').textContent = o.dead ? tr('OUT') : tr('Lv {n}', {n: o.lvl}); $('vsHudOppBox').classList.toggle('out', o.dead);
}
// chiamata a ogni frame di gioco; ritorna true quando la schermata del risultato e' gia' pronta
function vsTick(dt){
  if(VS.decided){ VS.endIn -= dt; if(VS.endIn <= 0){ vsShowResult(); return true; } return false; }
  VS.t = Math.max(0, VS.t - dt); VS.opp.update(dt);
  if(VS.opp.online && (VS.sendT -= dt) <= 0){ VS.sendT = .2; VS.opp.send({t:'state', lvl, progress: lvlPts / L.target, dead:false}); }
  if(VS.opp.dead){ vsDecide('win','opp'); VS.endIn = 1.8; invuln = 999; say(cx, cy - radii[2]*.55, tr('{nick} ELIMINATED', {nick: VS.opp.nick}), '#5effa8'); beep(784,.12,'triangle',.07,0); }
  else if(VS.t <= 0){
    const mine = lvl + lvlPts / L.target, theirs = VS.opp.lvl + VS.opp.progress;
    vsDecide(mine > theirs ? 'win' : mine < theirs ? 'lose' : 'draw', 'time'); VS.endIn = 1.4; invuln = 999;
    say(cx, cy - radii[2]*.55, tr("TIME'S UP"), '#ffd98a');
  }
  updVsHud(); return false;
}
function vsDecide(res, why){
  if(VS.decided) return;
  const delta = res === 'win' ? VS_STAKE : res === 'lose' ? -Math.min(VS_STAKE, save.coins) : 0;
  save.coins = Math.max(0, save.coins + delta);
  if(res === 'win') save.vsW = (save.vsW||0) + 1; else if(res === 'lose') save.vsL = (save.vsL||0) + 1;
  persist(); refreshCoins();
  if(res === 'lose' && VS.opp.online && (why === 'died' || why === 'forfeit')) VS.opp.send({t:'state', lvl, progress: 0, dead:true});
  VS.decided = {res, why, delta, myLvl: lvl, oppLvl: VS.opp.lvl, oppDead: VS.opp.dead};
}
function vsShowResult(){
  const d = VS.decided; state = 'over'; musicStop(1); vsSetSplit(false, true); if(VS.opp) VS.opp.destroy();
  const t = $('vsTitle'); t.textContent = tr(d.res === 'win' ? 'VICTORY' : d.res === 'lose' ? 'DEFEAT' : 'DRAW'); t.className = d.res;
  $('vsWhy').textContent = d.why === 'died' ? tr('You were eliminated.') : d.why === 'forfeit' ? tr('You forfeited the match.') : d.why === 'opp' ? tr('{nick} was eliminated.', {nick: VS.opp.nick})
    : d.res === 'draw' ? tr('Dead even when time ran out.') : tr('Time ran out: level {a} vs {b}.', {a: d.myLvl, b: d.oppLvl});
  $('vsRMe').textContent = VS.nick; $('vsRMeLvl').textContent = tr('Level {n}', {n: d.myLvl});
  $('vsROpp').textContent = VS.opp.nick; $('vsROppLvl').textContent = d.oppDead ? tr('Level {n} · out', {n: d.oppLvl}) : tr('Level {n}', {n: d.oppLvl});
  const c = $('vsCoins'); c.textContent = (d.delta > 0 ? '+' : d.delta < 0 ? '-' : '') + Math.abs(d.delta); c.className = 'big ' + (d.delta > 0 ? 'win' : d.delta < 0 ? 'lose' : 'draw');
  $('vsRec').textContent = tr('Record {w}W-{l}L · or press Enter for a rematch', {w: save.vsW||0, l: save.vsL||0});
  beep(d.res === 'win' ? 880 : 220, .3, 'triangle', .08, d.res === 'win' ? 200 : -100);
  show('vsOver');
}
function vsSetSplit(on, force){
  if(on === VS.split) return;
  if(on && !(VS.on && !VS.decided && (state==='play' || state==='pause'))) return;
  VS.split = on; $('vsSplitBtn').textContent = tr(on ? 'CLOSE' : 'WATCH');
  vsLayoutClasses(); resize();
  if(!force){ invuln = Math.max(invuln, .8); meteors = []; } // l'arena si sposta: un attimo di protezione
}
$('vsSplitBtn').onclick = e => { e.stopPropagation(); vsSetSplit(!VS.split); };
// ---------- calendario settimanale ----------
// Se l'oggetto e' gia' tuo, al suo posto prendi le monete equivalenti.
const CAL = [
  {k:'coins', n:100},
  {k:'trail', id:'gold'},
  {k:'boost', id:'shield'},
  {k:'planet', id:'marte'},
  {k:'boost', id:'x2'},
  {k:'boost', id:'rocks'},
  {k:'planet', id:'saturno'},
];
const BOOSTS = {shield:{name:'Shield', icon:'startShield'}, x2:{name:'Coins ×2', icon:'doubleCoins'}, rocks:{name:'5 rocks', icon:'extraRocks'}};
const dayNum = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
function calState(){ // giorno da riscuotere (1-7) e se oggi e' gia' stato riscosso
  const c = save.cal || {day:0, last:-1}, today = dayNum(new Date());
  if(c.last === today) return {day:c.day, claimed:true};
  const next = (c.last === today - 1) ? (c.day % 7) + 1 : 1;
  return {day:next, claimed:false};
}
function calReward(i, raw){ // premio effettivo del giorno i (0-6); raw = quello originale (giorni gia' passati)
  const r = CAL[i];
  if(r.k === 'trail'){ const T = TRAILS.find(t => t.id === r.id); return {k:'trail', T, swap:(save.trails||[]).includes(r.id) ? T.price : 0}; }
  if(r.k === 'planet'){ const P = byId(r.id); return {k:'planet', P, swap:save.owned.includes(r.id) ? P.price : 0}; }
  return r;
}
function refreshCalBadge(){ $('calBadge').classList.toggle('on', !calState().claimed); }
function renderCal(){
  const st = calState(), g = $('calGrid'); g.innerHTML = '';
  CAL.forEach((_, i) => {
    const day = i + 1, done = st.claimed ? day <= st.day : day < st.day, cur = !st.claimed && day === st.day;
    const r = calReward(i), d = document.createElement('div');
    d.className = 'calDay' + (done ? ' done' : '') + (cur ? ' cur' : '') + (day === 7 ? ' jack' : '');
    let body;
    if(r.k === 'coins') body = `<span class="coin"></span><b>${r.n}</b>`;
    else if(r.k === 'trail') body = `<span class="sw" style="background:${r.T.rainbow ? 'linear-gradient(90deg,#f55,#fd5,#5f8,#5af,#a5f)' : `rgb(${r.T.col.join(',')})`}"></span><b>${tr(r.T.name)}</b>${r.swap && !done ? `<em class="sw2">+${r.swap}</em>` : ''}`;
    else if(r.k === 'boost') body = `<img src="${upgIcon(BOOSTS[r.id].icon)}" alt=""><b>${tr(BOOSTS[r.id].name)}</b><em>${tr('NEXT GAME')}</em>`;
    else body = `<img src="${icons[r.P.id]}" alt=""><b>${tr(r.P.name)}</b>${r.swap && !done ? `<em class="sw2">+${r.swap}</em>` : ''}`;
    d.innerHTML = `<small>${tr('DAY {n}', {n: day})}</small>${body}${done ? '<i class="ck">✓</i>' : ''}`;
    g.appendChild(d);
  });
  const b = $('calClaim'); b.disabled = st.claimed; b.textContent = st.claimed ? tr('Come back tomorrow!') : tr('CLAIM');
}
function claimCal(){
  const st = calState(); if(st.claimed) return;
  const r = calReward(st.day - 1);
  if(r.swap) save.coins += r.swap; // l'oggetto e' gia' tuo: monete equivalenti
  else if(r.k === 'coins') save.coins += r.n;
  else if(r.k === 'trail'){ save.trails = save.trails || ['default']; save.trails.push(r.T.id); }
  else if(r.k === 'boost'){ save.boost = Object.assign(save.boost || {}, {[r.id]: true}); }
  else save.owned.push(r.P.id);
  save.cal = {day:st.day, last:dayNum(new Date())};
  persist(); refreshCoins(); refreshMenu(); refreshCalBadge(); renderCal();
  beep(660,.1,'triangle',.07,440); setTimeout(()=>beep(990,.14,'triangle',.06,300),90); setTimeout(()=>beep(1320,.16,'triangle',.06,0),190);
}
$('calBtn').onclick = () => { audio(); renderCal(); state='shop'; show('calendar'); };
$('calBack').onclick = toMenu;
$('calClaim').onclick = claimCal;

// ---------- lingua ----------
function renderLang(){
  const box = $('langList'); box.innerHTML = '';
  LANGS.forEach(lg => {
    const b = document.createElement('button'); b.className = lg.code === getLang() ? 'on' : '';
    b.innerHTML = `<span>${lg.name}</span><i>${lg.code.toUpperCase()}</i>`;
    b.onclick = () => chooseLang(lg.code); box.appendChild(b);
  });
}
function applyLang(){
  applyStatic(); $('langCur').textContent = getLang().toUpperCase();
  $('vsSplitBtn').textContent = tr(VS.split ? 'CLOSE' : 'WATCH');
  refreshMenu(); updGfxUI(); renderLang();
}
function chooseLang(code){
  setLang(code); try{ localStorage.setItem('orbita-lang', code); }catch(e){}
  applyLang(); beep(660,.08,'triangle',.06,220);
}
$('langBtn').onclick = () => { audio(); renderLang(); state='shop'; show('language'); };
$('langBack').onclick = toMenu;
$('versusBtn').onclick = () => { audio(); vsLobby(); };
$('vsPlay').onclick = vsFind;
$('vsBack').onclick = () => { VS.token++; toMenu(); };
$('vsAgain').onclick = vsFind;
$('vsMenu').onclick = toMenu;
$('startBtn').onclick = start; $('againBtn').onclick = start;
$('menuBtn').onclick = toMenu; $('quitBtn').onclick = () => { if(VS.on && !VS.decided) vsDecide('lose','forfeit'); if(score > save.best){ save.best = score; persist(); } toMenu(); };
$('shopBtn').onclick = () => { audio(); renderShop(); state='shop'; show('shop'); };
$('shopBack').onclick = toMenu;
$('guideBtn').onclick = () => { audio(); renderGuide(); state='shop'; show('guide'); };
$('guideBack').onclick = toMenu;
let mpTimer = 0;
// probabilita' (pesi, normalizzati) e monete di ogni pianeta: +5 per ogni gradino
const MP_W = {terra:50, mercurio:30, venere:15, marte:10, giove:5, saturno:3, urano:1, nettuno:.5};
const MP_TOT = Object.values(MP_W).reduce((a, b) => a + b, 0);
const mpCoins = id => 10 + 5 * PLANETS.findIndex(q => q.id === id);
function mpSpawn(){
  const box = $('mFloat'), W = box.clientWidth || innerWidth, H = box.clientHeight || innerHeight;
  let roll = Math.random() * MP_TOT, p = PLANETS[0];
  for(const q of PLANETS){ roll -= MP_W[q.id]; if(roll < 0){ p = q; break; } }
  const size = 70 + Math.random() * 90;
  // direzione casuale come un meteorite: entra fuori schermo da un lato qualsiasi e esce dall'altra parte
  const ang = Math.random() * Math.PI * 2, dx = Math.cos(ang), dy = Math.sin(ang);
  const R = Math.hypot(W, H) / 2 + size, off = (Math.random() - .5) * Math.min(W, H) * .7;
  const cxm = W / 2 - dy * off - size / 2, cym = H / 2 + dx * off - size / 2;
  const x0 = cxm - dx * R, y0 = cym - dy * R, x1 = cxm + dx * R, y1 = cym + dy * R;
  const el = document.createElement('canvas'); el.width = el.height = 168; el.className = 'mfp'; el.style.width = el.style.height = size + 'px';
  const ec = el.getContext('2d'), t0 = performance.now(), ph = Math.random() * 6, sgn = Math.random() < .5 ? 1 : -1; let last = 0;
  const draw = now => {
    if(!el.isConnected) return;
    if(now - last > 33){ last = now; ec.clearRect(0, 0, 168, 168); drawPlanet(ec, p, 84, 84, RINGS[p.id] ? 34 : 48, -2.3, ph + sgn * (now - t0) / 1000 * 8, 1, .75); }
    requestAnimationFrame(draw);
  };
  box.appendChild(el); requestAnimationFrame(draw);
  const dur = 4500 + Math.random() * 16000;
  const a = el.animate([{transform:`translate(${x0}px,${y0}px)`},{transform:`translate(${x1}px,${y1}px)`}], {duration: dur, easing:'linear'});
  a.onfinish = () => el.remove();
  el.onpointerdown = e => {
    e.preventDefault(); if(el._boom) return; el._boom = true;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    mpBoom(r.left - b.left + r.width / 2, r.top - b.top + r.height / 2, r.width / 2, p);
    a.cancel(); el.remove();
  };
}
function mpBoom(x, y, rad, p){
  const box = $('mFloat'), col = p.c[0], col2 = p.c[1], gain = mpCoins(p.id);
  const mk = (css, kf, dur) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;pointer-events:none;' + css; box.appendChild(d); d.animate(kf, {duration: dur, easing:'cubic-bezier(.1,.7,.3,1)', fill:'forwards'}).onfinish = () => d.remove(); return d; };
  // onda d'urto e lampo
  mk(`left:${x-rad}px;top:${y-rad}px;width:${rad*2}px;height:${rad*2}px;border-radius:50%;background:radial-gradient(circle,#fff,${col} 45%,transparent 70%)`, [{transform:'scale(.4)',opacity:1},{transform:'scale(2.4)',opacity:0}], 600);
  mk(`left:${x-rad}px;top:${y-rad}px;width:${rad*2}px;height:${rad*2}px;border-radius:50%;border:3px solid ${col2}`, [{transform:'scale(.3)',opacity:.9},{transform:'scale(3)',opacity:0}], 800);
  // frammenti
  for(let i = 0; i < 22; i++){
    const a2 = Math.random() * Math.PI * 2, d = rad * (1 + Math.random() * 2.4), sz = 3 + Math.random() * 7;
    mk(`left:${x-sz/2}px;top:${y-sz/2}px;width:${sz}px;height:${sz}px;border-radius:50%;background:${Math.random()<.5?col:col2};box-shadow:0 0 8px ${col}`,
       [{transform:'translate(0,0) scale(1)',opacity:1},{transform:`translate(${Math.cos(a2)*d}px,${Math.sin(a2)*d}px) scale(.1)`,opacity:0}], 700 + Math.random() * 500);
  }
  // +10 monete
  mk(`left:${x-40}px;top:${y-14}px;width:80px;text-align:center;font:700 22px Orbitron,sans-serif;color:#ffd25e;text-shadow:0 0 12px rgba(255,200,60,.8)`, [{transform:'translateY(0) scale(.6)',opacity:0},{transform:'translateY(-18px) scale(1.15)',opacity:1,offset:.25},{transform:'translateY(-70px) scale(1)',opacity:0}], 1300).textContent = '+' + gain;
  save.coins += gain; refreshCoins(); persist();
  beep(880, .12, 'triangle', .08, -500); beep(1320, .1, 'sine', .06, 400);
}
function mpStart(){
  clearInterval(mpTimer); $('mFloat').innerHTML = ''; mpSpawn();
  mpTimer = setInterval(() => {
    if($('missions').classList.contains('hidden')){ clearInterval(mpTimer); $('mFloat').innerHTML = ''; return; }
    mpSpawn();
  }, 10000);
}
$('missionsBtn').onclick = () => { audio(); renderMissions(); state='shop'; show('missions'); mpStart(); };
$('missionsBack').onclick = toMenu;
$('landBtn').onclick = e => { e.stopPropagation(); audio(); startLanding(); };
$('takeoffBtn').onclick = e => { e.stopPropagation(); takeOff(); };
$('adminBtn').onclick = () => openAdmin('menu');
$('adminBtn2').onclick = () => openAdmin('paused');
$('admEnter').onclick = tryCode; $('admLockBack').onclick = closeAdmin; $('admBack').onclick = closeAdmin;
$('admSetCoins').onclick = () => { setCoins($('admCoins').value); beep(880,.1,'triangle',.06,300); };
document.querySelectorAll('.chips button').forEach(b => b.onclick = () => {
  if(b.dataset.max) setCoins(999999999); else if(b.dataset.zero) setCoins(0); else setCoins(save.coins + +b.dataset.add);
  beep(990,.08,'triangle',.06,400); });
$('admNoclip').onchange = e => { ADM.noclip = e.target.checked; admSave(); beep(e.target.checked ? 700 : 300,.1,'triangle',.06,200); };
$('admLvl').onchange = e => { ADM.startLvl = Math.max(1, Math.min(99, Math.floor(+e.target.value || 1))); e.target.value = ADM.startLvl; admSave(); };
$('admUpg').onclick = () => { grantUpgrade('vip'); $('admUpgNote').textContent = 'All upgrades given'; beep(880,.15,'triangle',.07,440); };
$('admUnlock').onclick = () => { save.owned = PLANETS.map(p => p.id); persist(); $('admUnlockNote').textContent = 'All 8 planets unlocked'; beep(880,.15,'triangle',.07,440); };
document.querySelectorAll('.seg button').forEach(b => b.onclick = e => { e.stopPropagation(); setGfxPref(b.dataset.q); beep(660,.06,'triangle',.05,200); });
updGfxUI();
$('resumeBtn').onclick = togglePause; $('pauseBtn').onclick = e => { e.stopPropagation(); togglePause(); };

cv.addEventListener('pointerdown', e => {
  if(state!=='play') return;
  audio();
  const d = Math.hypot(e.clientX-cx, e.clientY-cy), band = 28*S;
  if(d > radii[P.ring] + band) changeRing(1);
  else if(d < radii[P.ring] - band) changeRing(-1);
  else reverse();
});
addEventListener('keydown', e => {
  const k = e.key;
  if(e.target && e.target.tagName==='INPUT'){ if(k==='Enter'){ e.preventDefault(); if(e.target.id==='admCode') tryCode(); else if(e.target.id==='admCoins') $('admSetCoins').click(); else if(e.target.id==='vsNick') vsFind(); else e.target.blur(); } return; }
  if((state==='menu' && $('menu').classList.contains('hidden')) || (state==='pause' && $('paused').classList.contains('hidden'))) return;
  if(state==='menu'){ if(k==='Enter'||k===' '){ e.preventDefault(); start(); } return; }
  if(state==='over'){ if(k==='Enter'){ e.preventDefault(); if(VS.on) vsFind(); else start(); } return; }
  if(state==='land'){ if(k==='l' || k==='L' || k==='Enter' || k===' '){ e.preventDefault(); takeOff(); } return; }
  if(k==='p' || k==='P' || k==='Escape'){ togglePause(); return; }
  if(VS.on && (k==='v' || k==='V') && (state==='play' || state==='pause')){ vsSetSplit(!VS.split); return; }
  if(state==='play' && !VS.on && (k==='l' || k==='L')){ startLanding(); return; }
  if(state!=='play') return;
  if(k==='ArrowUp' || k==='w' || k==='W'){ e.preventDefault(); changeRing(1); }
  else if(k==='ArrowDown' || k==='s' || k==='S'){ e.preventDefault(); changeRing(-1); }
  else if(k===' '){ e.preventDefault(); reverse(); }
});
if(!BOT) document.addEventListener('visibilitychange', () => { if(document.hidden && state==='play') togglePause(); });

// ---------- logica ----------
let usedChance = false;
function die(){
  if(hasUpg('secondChance') && !usedChance){ // seconda vita: una volta per partita
    usedChance = true; invuln = 2.5; shieldT = Math.max(shieldT, 3);
    const [x,y] = pos(P.a, P.r);
    burst(x,y,'#ff7ad9',40,260); wave(x,y,120*S,'#ff7ad9',.8,6); flash = Math.max(flash,.3); shake = 8*S;
    for(const s of sats){ const [kx,ky] = pos(s.a, s.r); if(Math.hypot(kx-x, ky-y) < 80*S){ burst(kx,ky,'#ff4d5e',10,140); s.age = 99; s.killed = true; } }
    say(x, y, tr('SECOND CHANCE!'), '#ff7ad9'); beep(330,.25,'triangle',.08,500); setTimeout(()=>beep(660,.25,'triangle',.07,300),120);
    return;
  }
  musicStop(1.5);
  state = 'dying'; deadT = 0; shake = 14*S;
  const [x,y] = pos(P.a, P.r);
  burst(x,y,'#9ff4ff',60,320); burst(x,y,'#ff6a5e',36,240); burst(x,y,'#ffffff',20,120);
  wave(x,y,170*S,'#9ff4ff',1,7); wave(x,y,110*S,'#ff6a5e',.7,5); flash = Math.max(flash,.35);
  beep(200,.45,'sawtooth',.09,-170);
  const rec = score > save.best;
  if(rec) save.best = score;
  if(lvl > save.bestLvl) save.bestLvl = lvl;
  persist();
  $('final').textContent = score;
  $('overMsg').textContent = rec && score>0 ? tr('New best!') : tr('Best: {n}', {n: save.best});
  $('overLvl').textContent = lvl; $('overCoins').textContent = runCoins; refreshGoal();
  if(VS.on && !VS.decided) vsDecide('lose','died');
}

// ---------- meteoriti ----------
let meteors = [], meteorT = 9;
const rockSprites = [];
function rockSprite(seed){
  const D = 96, c0 = document.createElement('canvas'); c0.width = c0.height = D; const c = c0.getContext('2d'), rnd = mkRng(seed*977 + 13);
  const n = 13, pts = [];
  for(let i=0;i<n;i++){ const a = i/n*TAU + rnd()*.25, r = D*.4*(.74 + rnd()*.26); pts.push([D/2 + Math.cos(a)*r, D/2 + Math.sin(a)*r]); }
  const shape = () => { c.beginPath(); pts.forEach(([x,y],i) => { const [nx,ny] = pts[(i+1)%n], mx = (x+nx)/2, my = (y+ny)/2; i ? c.quadraticCurveTo(x, y, mx, my) : c.moveTo(mx, my); });
    const [x,y] = pts[0], [nx,ny] = pts[1]; c.quadraticCurveTo(x, y, (x+nx)/2, (y+ny)/2); c.closePath(); };
  shape();
  const g = c.createRadialGradient(D*.36, D*.34, D*.04, D*.5, D*.5, D*.46);
  g.addColorStop(0, '#a3948a'); g.addColorStop(.45, '#6a5c52'); g.addColorStop(1, '#231c18');
  c.fillStyle = g; c.fill();
  c.save(); shape(); c.clip();
  for(let i=0;i<260;i++){ c.fillStyle = rnd() < .5 ? `rgba(0,0,0,${rnd()*.25})` : `rgba(255,240,225,${rnd()*.12})`; const z = rnd()*2.2 + .5; c.fillRect(rnd()*D, rnd()*D, z, z); }
  for(let i=0;i<7;i++){
    const x = D*(.25 + rnd()*.5), y = D*(.25 + rnd()*.5), r = D*(.035 + rnd()*.07);
    const cg = c.createRadialGradient(x - r*.25, y - r*.25, 0, x, y, r);
    cg.addColorStop(0, 'rgba(15,10,8,.55)'); cg.addColorStop(.75, 'rgba(30,22,18,.3)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = cg; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(215,195,180,.28)'; c.lineWidth = D*.008; c.beginPath(); c.arc(x, y, r*.92, Math.PI*.15, Math.PI*.95); c.stroke();
  }
  // lato in ombra
  const sh = c.createLinearGradient(D*.25, D*.2, D*.85, D*.9); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.55)');
  c.fillStyle = sh; c.fillRect(0, 0, D, D);
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 1.2; shape(); c.stroke();
  return c0;
}
// ---------- pezzetti di roccia che fluttuano intorno al pianeta e lo difendono dai meteoriti ----------
let debris = [], debrisT = 0;
const rocksMax = () => (hasUpg('extraRocks') || runBoost.rocks) ? 5 : 3; // di base 3 per partita, senza rigenerazione
function ensureRocks(){ if(!rockSprites.length) for(let i=0;i<4;i++) rockSprites.push(rockSprite(i + 1)); }
function addDebris(a, pop = true){
  ensureRocks();
  debris.push({a: a ?? rand(0, TAU), va: rand(.7, 1.1)*(Math.random() < .5 ? 1 : -1), r: rand(38, 46), wob: rand(0, TAU), tilt: rand(.45, .8),
    sz: rand(3.2, 4.8), rot: rand(0, TAU), vr: rand(-2.5, 2.5), spr: rockSprites[Math.floor(rand(0, rockSprites.length))], fly: false, x: 0, y: 0, born: pop ? 0 : 1});
}
function debrisXY(d, px, py){
  const r = d.r*S*(1 + .08*Math.sin(time*1.7 + d.wob)), a = d.a;
  // orbita un po' inclinata: sembra una piccola fascia di rocce intorno al pianeta
  return [px + Math.cos(a)*r, py + Math.sin(a)*r*d.tilt + Math.sin(time*1.3 + d.wob)*1.5*S];
}
function updateDebris(dt, px, py){
  if(hasUpg('rockRegen') && debris.filter(d => !d.fly).length < rocksMax()){
    debrisT += dt;
    if(debrisT >= 12){ debrisT = 0; addDebris(); beep(520, .08, 'triangle', .03, 120); }
  } else debrisT = 0;
  for(const d of debris){
    d.rot += d.vr*dt; d.born = Math.min(1, d.born + dt*2.5);
    if(!d.fly){ d.a += d.va*dt; continue; }
    const m = d.target;
    if(!m || m.dead){ d.gone = true; burst(d.x, d.y, '#b9a796', 6, 80); continue; }
    const dx = m.x - d.x, dy = m.y - d.y, dist = Math.hypot(dx, dy), sp = 900*S*dt;
    if(dist <= sp + m.R*.7){
      d.gone = true; meteorBlast(m, '#ffcf9a', true); burst(m.x, m.y, '#b9a796', 14, 180);
      mProgress('smash', 1); shake = Math.max(shake, 3*S); say(m.x, m.y, tr('SMASHED!'), '#ffcf9a'); beep(140, .25, 'square', .05, -60);
      continue;
    }
    d.x += dx/dist*sp; d.y += dy/dist*sp;
  }
  debris = debris.filter(d => !d.gone);
  // un meteorite si avvicina: parte il pezzo di roccia più vicino
  for(const m of meteors){
    if(m.dead || m.warn > 0 || m.targeted) continue;
    if(Math.hypot(m.x - px, m.y - py) > 105*S) continue;
    let best = null, bd = 1e9;
    for(const d of debris){ if(d.fly || d.born < 1) continue; const [x, y] = debrisXY(d, px, py), dd = Math.hypot(m.x - x, m.y - y); if(dd < bd){ bd = dd; best = d; } }
    if(!best) continue;
    const [x, y] = debrisXY(best, px, py); best.fly = true; best.x = x; best.y = y; best.target = m; m.targeted = true;
    beep(700, .06, 'triangle', .04, -300);
  }
}
function drawDebris(px, py, back){
  // velo di polvere: l'"atmosfera" di rocce
  if(back && debris.some(d => !d.fly)){
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(210,190,170,.07)'; ctx.lineWidth = 6*S;
    ctx.beginPath(); ctx.ellipse(px, py, 42*S, 42*S*.62, 0, 0, TAU); ctx.stroke(); ctx.restore();
  }
  for(const d of debris){
    if(back !== (!d.fly && Math.sin(d.a) < 0)) continue;
    const [x, y] = d.fly ? [d.x, d.y] : debrisXY(d, px, py), z = d.sz*S*(.4 + .6*d.born);
    if(d.fly){ // scia mentre vola verso il meteorite
      const m = d.target, a = Math.atan2(m.y - y, m.x - x);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(255,225,190,.5)'; ctx.lineWidth = z*.9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.cos(a)*z*5, y - Math.sin(a)*z*5); ctx.stroke(); ctx.restore();
    }
    ctx.save(); ctx.translate(x, y); ctx.rotate(d.rot); ctx.drawImage(d.spr, -z*1.25, -z*1.25, z*2.5, z*2.5); ctx.restore();
    if(back) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(ctx, x, y, z*1.6, [255,220,170], .12); ctx.restore();
  }
}
const WARN = () => 1.3;
function spawnMeteor(delay = 0){
  ensureRocks();
  const sp = rand(230, 330)*S*(1 + Math.min(lvl, 12)*.03);
  let tx, ty;
  if(Math.random() < .4){ // punta dove sarai tra poco
    const [x, y] = pos(P.a + P.dir*L.pSpeed*rand(1, 1.6), radii[P.ring]); tx = x; ty = y;
  } else { const a = rand(0, TAU), d = rand(0, radii[2]*1.05); tx = cx + Math.cos(a)*d; ty = cy + Math.sin(a)*d; }
  const th = rand(0, TAU), ux = Math.cos(th), uy = Math.sin(th), R = rand(9, 15)*S;
  // torna indietro lungo la traiettoria fino a uscire dallo schermo
  let x = tx, y = ty; const m = R*2 + 20*S;
  for(let i=0;i<4000 && x > -m && x < W + m && y > -m && y < H + m; i++){ x -= ux*6; y -= uy*6; }
  meteors.push({x, y, vx:ux*sp, vy:uy*sp, R, rot:rand(0, TAU), vr:rand(-3, 3), spr:rockSprites[Math.floor(rand(0, rockSprites.length))],
    warn:WARN() + delay, w0:WARN(), moved:0, embers:[], emT:0});
  if(!delay) beep(180, .35, 'triangle', .04, 260);
}
function meteorBlast(m, col = '#ffb46a', big = false){
  burst(m.x, m.y, col, big ? 26 : 16, big ? 220 : 160); burst(m.x, m.y, '#8a7a6e', 10, 120);
  wave(m.x, m.y, (big ? 60 : 36)*S, col, .55, 4); m.dead = true;
}
function updateMeteors(dt, px, py){
  updateDebris(dt, px, py);
  if(grace <= 0){ meteorT -= dt; }
  if(meteorT <= 0){
    if(lvl >= 4 && Math.random() < .25){ spawnMeteor(0); spawnMeteor(.45); spawnMeteor(.9); say(cx, cy - radii[2] - 10*S, tr('METEOR SHOWER!'), '#ff9a5e'); }
    else spawnMeteor(0);
    meteorT = rand(.8, 1.3)*Math.max(4.5, 11 - lvl*.7);
  }
  const k = slowT > 0 ? .4 : 1;
  for(const m of meteors){
    for(const e of m.embers){ e.x += e.vx*dt; e.y += e.vy*dt; e.life -= dt; }
    m.embers = m.embers.filter(e => e.life > 0);
    if(m.dead) continue;
    if(m.warn > 0){ const was = m.warn; m.warn -= dt; if(was > m.w0 && m.warn <= m.w0) beep(180, .35, 'triangle', .04, 260); continue; }
    m.x += m.vx*dt*k; m.y += m.vy*dt*k; m.rot += m.vr*dt; m.moved += dt;
    m.emT -= dt*(.3 + .7*G.sparks);
    if(m.emT <= 0 && G.sparks > 0){ m.emT = .02; const sp = Math.hypot(m.vx, m.vy);
      m.embers.push({x:m.x - m.vx/sp*m.R*.6 + rand(-1,1)*m.R*.4, y:m.y - m.vy/sp*m.R*.6 + rand(-1,1)*m.R*.4, vx:-m.vx*.12 + rand(-30,30)*S, vy:-m.vy*.12 + rand(-30,30)*S, life:rand(.25,.6), max:.6, r:rand(.8,2)*S}); }
    // si brucia nel Sole
    if(Math.hypot(m.x - cx, m.y - cy) < 44*S){ meteorBlast(m, '#ffd28a', true); beep(110, .3, 'sawtooth', .05, -50); continue; }
    const out = 60*S + m.R*2;
    if(m.moved > .5 && (m.x < -out || m.x > W + out || m.y < -out || m.y > H + out)){ m.dead = true; continue; }
    if(state==='play' && Math.hypot(m.x - px, m.y - py) < m.R*.85 + 10*S && invuln <= 0 && !(ADM.noclip && !VS.on)){
      if(shieldT > 0){ shieldT = 0; invuln = .8; meteorBlast(m, '#5effa8', true); shake = 6*S; mProgress('shield', 1); say(m.x, m.y, tr('BLOCKED!'), '#5effa8'); beep(300,.2,'triangle',.08,-150); continue; }
      meteorBlast(m, '#ffb46a', true); die(); return;
    }
  }
  meteors = meteors.filter(m => !m.dead || m.embers.length);
}
function drawMeteors(){
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for(const m of meteors) for(const e of m.embers){
    const f = Math.max(0, e.life/e.max); ctx.globalAlpha = f;
    ctx.fillStyle = f > .6 ? '#ffe2a8' : f > .3 ? '#ff9a4a' : '#c2401e'; ctx.fillRect(e.x - e.r/2, e.y - e.r/2, e.r, e.r);
  }
  ctx.restore();
  for(const m of meteors){
    if(m.dead || m.warn > 0) continue;
    const ang = Math.atan2(m.vy, m.vx), R = m.R, fl = 1 + .08*Math.sin(time*40 + m.rot*7);
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';
    // coda di fuoco: alone esterno e nucleo caldo
    for(const [len, wid, stops] of [
      [R*7.5*fl, R*1.15, [[0,'rgba(255,170,90,.45)'],[.25,'rgba(255,110,50,.22)'],[1,'rgba(200,40,20,0)']]],
      [R*4.2*fl, R*.7,  [[0,'rgba(255,245,215,.85)'],[.3,'rgba(255,190,110,.4)'],[1,'rgba(255,120,50,0)']]]]){
      const g = ctx.createLinearGradient(R*.4, 0, -len, 0); stops.forEach(([o, c]) => g.addColorStop(o, c));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(R*.55, -wid*.55);
      ctx.quadraticCurveTo(-R*.4, -wid*1.05, -len, 0); ctx.quadraticCurveTo(-R*.4, wid*1.05, R*.55, wid*.55);
      ctx.arc(R*.55, 0, wid*.55, Math.PI/2, -Math.PI/2, true); ctx.fill();
    }
    glowAt(ctx, R*.35, 0, R*2.4, [255,150,70], .35);
    ctx.globalCompositeOperation = 'source-over';
    ctx.rotate(m.rot - ang); ctx.drawImage(m.spr, -R*1.25, -R*1.25, R*2.5, R*2.5);
    ctx.rotate(ang - m.rot);
    // lato frontale arroventato
    ctx.globalCompositeOperation = 'lighter';
    const hg = ctx.createRadialGradient(R*.75, 0, 0, R*.75, 0, R*1.1);
    hg.addColorStop(0, 'rgba(255,220,150,.75)'); hg.addColorStop(.4, 'rgba(255,120,50,.35)'); hg.addColorStop(1, 'rgba(255,80,30,0)');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 0, R*1.05, -Math.PI/2, Math.PI/2); ctx.fill();
    ctx.restore();
  }
}
function drawMeteorWarnings(){
  for(const m of meteors){
    if(m.dead || m.warn <= 0 || m.warn > m.w0) continue;
    const sp = Math.hypot(m.vx, m.vy), ux = m.vx/sp, uy = m.vy/sp, mg = 30*S;
    // il punto dove entrerà nello schermo
    let x = m.x, y = m.y;
    for(let i=0;i<4000 && (x < mg || x > W - mg || y < mg + 70 || y > H - mg); i++){ x += ux*4; y += uy*4; }
    const pulse = .55 + .45*Math.sin(time*18), a = Math.min(1, (m.w0 - m.warn)*4);
    ctx.save();
    // traiettoria tratteggiata
    ctx.globalAlpha = .18*a; ctx.strokeStyle = '#ff6a4d'; ctx.lineWidth = 2*S; ctx.setLineDash([8*S, 10*S]); ctx.lineDashOffset = -time*60;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ux*Math.hypot(W, H), y + uy*Math.hypot(W, H)); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = a; ctx.translate(x, y);
    ctx.fillStyle = `rgba(255,70,60,${.25*pulse})`; ctx.beginPath(); ctx.arc(0, 0, 20*S, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 2*S; ctx.shadowColor = '#ff4d3a'; ctx.shadowBlur = 12*S*pulse;
    ctx.beginPath(); ctx.arc(0, 0, 15*S, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.shadowBlur = 0; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(17*S)}px "Orbitron","Space Grotesk",system-ui,sans-serif`; ctx.fillText('!', 0, 1*S);
    ctx.rotate(Math.atan2(uy, ux)); ctx.fillStyle = '#ff5a4a';
    ctx.beginPath(); ctx.moveTo(25*S, 0); ctx.lineTo(18*S, -5*S); ctx.lineTo(18*S, 5*S); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function update(dt){
  time += dt;
  trailUpdate(dt);
  for(const p of parts){ p.x+=p.vx*dt; p.y+=p.vy*dt; p.vx*=.96; p.vy*=.96; p.life-=dt; }
  parts = parts.filter(p => p.life>0);
  shake *= .88;
  if(banner) { banner.t -= dt; if(banner.t<=0) banner = null; }
  for(const t of texts){ t.life -= dt; t.y -= 34*S*dt; }
  texts = texts.filter(t => t.life > 0); flash = Math.max(0, flash - dt);

  if(state==='dying'){ deadT += dt; if(deadT > .9){ state='over'; if(VS.on) vsShowResult(); else show('over'); } return; }
  if(state!=='play') return;
  if(VS.on && vsTick(dt)) return;
  if(nova){ updateNova(dt); P.a += P.dir * L.pSpeed * .5 * dt; P.spin += dt; P.r += (radii[P.ring] - P.r) * Math.min(1, dt*10); return; }

  P.a += P.dir * L.pSpeed * dt; P.spin += dt;
  runTime += dt; if(Math.floor(runTime) !== Math.floor(runTime - dt)) mProgress('survive', Math.floor(runTime), true);
  P.r += (radii[P.ring] - P.r) * Math.min(1, dt*10);
  const [px,py] = pos(P.a, P.r);
  P.trail.push([px,py]); if(P.trail.length>22) P.trail.shift();

  grace -= dt; satT -= dt; starT -= dt;
  shieldT = Math.max(0, shieldT-dt); slowT = Math.max(0, slowT-dt); magnetT = Math.max(0, magnetT-dt); invuln -= dt;
  if(satT<=0 && grace<=0){ if(sats.length < L.maxSat) spawnSat(); satT = L.gap * rand(.8,1.2); }
  if(starT<=0){ if(stars.length < (lvl>=3?3:2)) spawnStar(); starT = rand(.6,1.6); }

  for(const s of sats){
    const sdt = dt*(slowT>0?.4:1);
    s.a += s.v*sdt; s.age += sdt; s.rot += sdt*1.5;
    if(s.type==='hopper'){
      s.hopT -= sdt;
      if(s.hopT <= 0){ s.ring = s.ring===1 ? (Math.random()<.5?0:2) : 1; s.hopT = rand(1.6,2.4); }
    }
    if(s.type==='hunter'){
      s.huntT -= sdt;
      if(s.huntT <= 0){ s.ring = P.ring; s.huntT = 2.4; }
    }
    if(s.type==='laser' && s.age > 1){
      s.lz -= sdt;
      if(s.lz <= 0){
        if(s.phase==='idle'){ s.phase='charge'; s.lz = 1.1; beep(220,1.0,'sawtooth',.025,500); }
        else if(s.phase==='charge'){ s.phase='fire'; s.lz = .45; shake = Math.max(shake, 4*S); beep(90,.4,'square',.06,-40); }
        else { s.phase='idle'; s.lz = 2.6; }
      }
    }
    s.r += (radii[s.ring] - s.r) * Math.min(1, dt*(s.type==='hopper'?5:2.2));
    if(s.type==='fast'){ s.trail.push(pos(s.a, s.r)); if(s.trail.length>10) s.trail.shift(); }
  }
  const spiesGone = sats.filter(s => s.type==='fast' && s.age >= s.life && !s.killed).length;
  sats = sats.filter(s => s.age < s.life);
  for(let i=0;i<spiesGone;i++) spawnSat('fast');
  for(const s of stars){
    if(s.age >= s.life) continue;
    s.age += dt; s.a += s.v*dt;
    if(magnetT>0){
      const [sx,sy] = starXY(s);
      if(s.free || Math.hypot(sx-px, sy-py) < 190*S){
        if(!s.free){ s.free = true; s.x = sx; s.y = sy; }
        const d = Math.hypot(px-s.x, py-s.y) || 1, sp = Math.min(d, 320*S*dt);
        s.x += (px-s.x)/d*sp; s.y += (py-s.y)/d*sp; s.age = Math.min(s.age, s.life-1.6);
      }
    }
  }
  stars = stars.filter(s => s.age < s.life);
  updateMeteors(dt, px, py); if(state!=='play') return;

  for(const s of stars){
    if(s.age >= s.life) continue;
    const T = ST[s.type], [sx,sy] = starXY(s);
    if(Math.hypot(sx-px, sy-py) < (T.R + 11)*S){
      s.age = 99;
      score += T.pts; lvlPts += T.pts;
      runStars++; mProgress('stars', 1); mProgress('starsRun', runStars, true); mProgress('score', score, true); if(T.id==='rainbow') mProgress('rainbow', 1);
      const c = Math.max(1, Math.round(T.pts * planet.mult * (T.coinX||1) * ((hasUpg('doubleCoins') || runBoost.x2) ? 2 : 1))); save.coins += c; runCoins += c;
      wave(sx, sy, (T.pts>=3 ? 46 : 26)*S, T.id==='rainbow' ? '#ffffff' : T.col, .5, 3);
      burst(sx,sy, T.id==='rainbow' ? `hsl(${(time*240)%360},95%,65%)` : T.col, T.pts>=3?26:16, 150);
      if(T.id==='shield'){ shieldT = 10; say(sx,sy,tr('SHIELD!'),T.col); beep(440,.18,'sine',.07,440); }
      else if(T.id==='slow'){ slowT = 5; say(sx,sy,tr('SLOW-MO!'),T.col); beep(500,.3,'sine',.07,-300); }
      else if(T.id==='magnet'){ magnetT = 6; say(sx,sy,tr('MAGNET!'),T.col); beep(700,.15,'square',.04,300); }
      else if(T.id==='nova'){
        say(sx,sy,tr('SUPERNOVA!'),'#ffffff'); flash = .6; shake = 8*S; wave(sx,sy,Math.max(W,H),'#ffffff',1.2,10); wave(sx,sy,radii[2],'#b9c8ff',.9,6);
        for(const k of sats){ const [kx,ky] = pos(k.a,k.r); burst(kx,ky,'#ff4d5e',12,160); score++; lvlPts++; }
        sats = []; satT = 1.2; for(const m of meteors) if(!m.dead && m.warn <= 0) meteorBlast(m); beep(120,.6,'sawtooth',.08,600);
      }
      else { say(sx,sy,'+' + T.pts + (T.coinX ? tr('  coins ×{n}', {n: T.coinX}) : ''), T.id==='rainbow' ? '#ffffff' : T.col);
        beep(T.pts>=3?880:660,.09,'triangle',.07,T.pts>=3?440:220); }
      persist(); updHud();
      if(lvlPts >= L.target){ levelUp(); break; }
    }
  }
  for(const s of sats){
    if(s.age < 1 || s.life - s.age < .4) continue;
    const [kx,ky] = pos(s.a, s.r);
    const beam = s.phase==='fire' && Math.abs(angDiff(P.a, s.a)) * P.r < 9*S;
    if(invuln<=0 && !(ADM.noclip && !VS.on) && (beam || Math.hypot(kx-px, ky-py) < SATT[s.type].hit*S)){
      if(beam && shieldT>0){ shieldT = 0; invuln = 1; burst(px,py,'#5effa8',24,200); mProgress('shield', 1); say(px,py,tr('BLOCKED!'),'#5effa8'); beep(300,.2,'triangle',.08,-150); continue; }
      if(shieldT>0){ shieldT = 0; invuln = .8; s.age = 99; s.killed = true; burst(kx,ky,'#5effa8',24,200); shake = 6*S; mProgress('shield', 1); say(kx,ky,tr('BLOCKED!'),'#5effa8'); wave(px,py,60*S,'#5effa8',.6,5); beep(300,.2,'triangle',.08,-150); continue; }
      die(); break;
    }
  }
}

// ---------- disegno ----------
function drawBeam(s){
  if(s.phase!=='charge' && s.phase!=='fire') return;
  const far = Math.hypot(W, H), x2 = cx + Math.cos(s.a)*far, y2 = cy + Math.sin(s.a)*far;
  const x1 = cx + Math.cos(s.a)*44*S, y1 = cy + Math.sin(s.a)*44*S;
  ctx.save();
  if(s.phase==='charge'){
    ctx.globalAlpha = .35 + .35*Math.sin(time*30);
    ctx.strokeStyle = '#ff4d5e'; ctx.lineWidth = 1.5*S; ctx.setLineDash([6*S,6*S]);
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
  } else {
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,77,94,.45)'; ctx.lineWidth = 18*S; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,180,190,.9)'; ctx.lineWidth = 7*S; ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5*S; ctx.stroke();
  }
  ctx.restore();
}
function drawSat(s){
  const warm = s.age < 1, fade = Math.min(1,(s.life-s.age)/.4);
  if(warm && Math.floor(s.age*10)%2===0) return;
  const [x,y] = pos(s.a, s.r), T = SATT[s.type];
  ctx.save(); ctx.globalAlpha = fade*(warm?.45:1);
  if(s.type==='fast') s.trail.forEach(([tx,ty],i) => {
    ctx.fillStyle = `rgba(255,77,94,${i/s.trail.length*.35})`; ctx.beginPath(); ctx.arc(tx,ty,(1+i*.4)*S,0,Math.PI*2); ctx.fill(); });
  const hr = (T.hit + 8)*S;
  const h = ctx.createRadialGradient(x,y,0,x,y,hr);
  h.addColorStop(0,'rgba(255,77,94,.26)'); h.addColorStop(1,'rgba(255,77,94,0)');
  ctx.fillStyle = h; ctx.beginPath(); ctx.arc(x,y,hr,0,Math.PI*2); ctx.fill();
  if(s.type==='hopper') s.face = s.a + Math.sign(s.v||1)*Math.PI/2;
  if(s.type==='hunter'){ const [px,py] = pos(P.a, P.r); s.face = Math.atan2(py-y, px-x); }
  if(s.type==='laser') s.face = s.a + Math.PI;
  drawSatType(ctx, s, x, y, S, time, G.satLight ? s.a + Math.PI : null, DPR);
  ctx.restore();
}
function draw(){
  ctx.save();
  ctx.clearRect(0,0,W,H);
  drawBackdrop();
  ctx.save();
  if(shake>.3) ctx.translate(rand(-shake,shake), rand(-shake,shake));

  const playing = state==='play' || state==='pause';
  const A = trailAtm();
  radii.forEach((r,i) => {
    const on = playing && i===P.ring;
    ctx.beginPath(); ctx.arc(cx,cy,r,0,TAU);
    ctx.strokeStyle = on ? 'rgba(94,242,255,.09)' : 'rgba(140,160,255,.045)'; ctx.lineWidth = (on?12:7)*S; ctx.stroke();
    ctx.strokeStyle = on ? 'rgba(150,248,255,.5)' : 'rgba(165,180,255,.2)'; ctx.lineWidth = on ? 1.5 : 1; ctx.stroke();
    ctx.fillStyle = on ? 'rgba(170,250,255,.55)' : 'rgba(170,185,255,.28)';
    const nT = 96, off = time*.02*(i%2 ? 1 : -1);
    for(let k=0;k<nT;k++){ const a = k/nT*TAU + off, big = k%8===0 ? 1.6 : .9;
      ctx.fillRect(cx + Math.cos(a)*r - big*.5, cy + Math.sin(a)*r - big*.5, big, big); }
  });
  if(nova && playing) drawNova(frameDt); else drawSun(frameDt);

  for(const s of stars){
    const [x,y] = starXY(s);
    const left = s.life - s.age;
    if(left < 1.5 && Math.floor(left*8)%2===0) continue;
    drawStarType(ctx, s.type, x, y, ST[s.type].R*S*Math.min(1, s.age*4), s.spin + time);
  }
  for(const s of sats) drawBeam(s);
  for(const s of sats) drawSat(s);
  drawMeteors();
  drawTrail();

  if(playing){
    const [x,y] = pos(P.a, P.r);
    if(magnetT>0){
      ctx.save(); ctx.strokeStyle = 'rgba(255,122,217,.35)'; ctx.lineWidth = 1.5*S; ctx.setLineDash([5*S,8*S]); ctx.lineDashOffset = -time*40;
      ctx.beginPath(); ctx.arc(x,y,190*S*(.92+.08*Math.sin(time*6)),0,Math.PI*2); ctx.stroke(); ctx.restore();
    }
    drawDebris(x, y, true);
    if(ADM.noclip){ ctx.save(); ctx.globalAlpha = .55 + .2*Math.sin(time*6); }
    if(ADM.skin==='planet') drawPlanet(ctx, planet, x, y, (RINGS[planet.id]?11:13.5)*S, P.a + Math.PI, P.spin, DPR*G.planetRes);
    else drawSkin(ctx, ADM.skin, x, y, 13.5*S, time, P.a, DPR, P.dir);
    if(ADM.noclip) ctx.restore();
    drawDebris(x, y, false);
    if(shieldT>0 && !(shieldT<2 && Math.floor(shieldT*8)%2===0)){
      ctx.save(); ctx.strokeStyle = '#5effa8'; ctx.lineWidth = 2.2*S; ctx.shadowColor = '#5effa8'; ctx.shadowBlur = 14*S;
      ctx.globalAlpha = .85; ctx.beginPath(); ctx.arc(x,y,22*S,0,Math.PI*2); ctx.stroke();
      ctx.globalAlpha = .12; ctx.fillStyle = '#5effa8'; ctx.fill(); ctx.restore();
    }
    const [hx,hy] = pos(P.a + P.dir*.22, P.r);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(150,248,255,.9)';
    ctx.beginPath(); ctx.arc(hx,hy,2*S,0,TAU); ctx.fill(); ctx.restore();
  }

  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for(const p of parts){
    const f = Math.max(0, p.life/p.max);
    ctx.globalAlpha = f; ctx.strokeStyle = p.color; ctx.lineWidth = p.r*(.6 + f*.6);
    ctx.beginPath(); ctx.moveTo(p.x - p.vx*.045, p.y - p.vy*.045); ctx.lineTo(p.x, p.y); ctx.stroke();
  }
  ctx.restore();
  drawWaves(frameDt);
  ctx.restore(); // fine del tremolio
  bloom();
  if(playing) drawMeteorWarnings();
  if(nova && playing) drawNovaText();

  ctx.textAlign = 'center';
  for(const t of texts){
    ctx.globalAlpha = Math.min(1, t.life*2); ctx.fillStyle = t.col;
    ctx.font = `700 ${Math.round(15*S)}px "Space Grotesk",system-ui,sans-serif`;
    ctx.fillText(t.txt, t.x, t.y - 16*S);
  }
  ctx.globalAlpha = 1;
  if(playing){
    if(slowT>0){ ctx.fillStyle = `rgba(150,110,255,${.08*Math.min(1,slowT)})`; ctx.fillRect(-20,-20,W+40,H+40); }
    const fx = [];
    if(ADM.noclip) fx.push(['Noclip', 1, 0, '#5ef2ff']);
    if(shieldT>0) fx.push(['Shield', shieldT, 10, '#5effa8']);
    if(slowT>0)   fx.push(['Time', slowT, 5, '#b48cff']);
    if(magnetT>0) fx.push(['Magnet', magnetT, 6, '#ff7ad9']);
    const cw = 92, gap = 8, x0 = W/2 - (fx.length*cw + (fx.length-1)*gap)/2, y0 = 102;
    fx.forEach(([n,t,m,col],i) => {
      const x = x0 + i*(cw+gap);
      rrect(x, y0, cw, 24, 12); ctx.fillStyle = 'rgba(12,16,40,.6)'; ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = col; ctx.globalAlpha = .28; ctx.fillRect(x, y0, m ? cw*(t/m) : cw, 24); ctx.restore();
      rrect(x+.5, y0+.5, cw-1, 23, 11.5); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.shadowColor = col; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff'; ctx.font = '600 12px "Space Grotesk",system-ui,sans-serif';
      ctx.fillText(m ? `${n} ${Math.ceil(t)}s` : n, x + cw/2, y0 + 16);
    });
  }
  if(flash>0){ ctx.fillStyle = `rgba(255,255,255,${flash*.8})`; ctx.fillRect(-20,-20,W+40,H+40); }
  if(banner && playing){
    const a = Math.min(1, banner.t*2, (2.4 - banner.t)*4);
    ctx.globalAlpha = Math.max(0,a);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.shadowColor = '#5ef2ff'; ctx.shadowBlur = 20;
    ctx.font = `800 ${Math.round(32*S)}px "Orbitron","Space Grotesk",system-ui,sans-serif`;
    const by = Math.min(cy + radii[2] + 54*S, H - 48*S);
    ctx.fillText(banner.title, cx, by);
    ctx.shadowBlur = 0; ctx.fillStyle = '#ffd25e';
    ctx.font = `600 ${Math.round(16*S)}px "Space Grotesk",system-ui,sans-serif`;
    ctx.fillText(banner.sub, cx, by + 24*S);
  }
  ctx.restore();
}

// ---------- atterraggio sul pianeta ----------
const LAND = {
  terra:   {sub:'Touchdown on a green coast', facts:['Gravity 1 g','15 °C','Breathable air'],
    sky:['#1d5cc2','#78b4ee','#dcefff'], sun:{x:.8,y:.18,r:24,col:[255,250,232],glow:[255,240,205]}, haze:[205,228,250], clouds:true, dust:[160,140,100], birds:true,
    layers:[{k:'mount',col:'#6f8fbc',top:.43,amp:.17,f:3,o:5,sp:3,snow:true},{k:'sea',col:'#2a68b0',top:.565},
            {k:'hills',col:'#4b8a45',top:.62,amp:.07,f:4,o:4,sp:9,trees:'#25502a'},{k:'ground',col:'#3d7735',top:.79,amp:.03,f:5,o:4,grass:'#6ab454',rocks:true}]},
  mercurio:{sub:'Airless, scorched and cratered', facts:['Gravity 0.38 g','430 °C by day','−180 °C at night','No air'],
    sky:['#000000','#04050a','#0c0d14'], stars:true, sun:{x:.74,y:.2,r:44,col:[255,255,248],glow:[255,250,230]}, haze:[55,55,60], dust:[150,145,140],
    layers:[{k:'mount',col:'#4b4946',top:.5,amp:.13,f:4,o:5,sp:2,craters:true},{k:'hills',col:'#67645f',top:.63,amp:.06,f:5,o:5,sp:6,craters:true,rocks:true},
            {k:'ground',col:'#86827b',top:.79,amp:.03,f:6,o:5,craters:true,rocks:true}]},
  venere:  {sub:'Crushing heat under acid clouds', facts:['Gravity 0.9 g','465 °C','Air 90× thicker than Earth'],
    sky:['#9a5520','#d4913f','#f1c784'], sun:{x:.68,y:.24,r:0,glow:[255,215,150]}, haze:[232,180,110], dust:[180,120,60], lightning:true, fog:.18,
    layers:[{k:'mount',col:'#94592a',top:.47,amp:.15,f:3,o:5,sp:2},{k:'hills',col:'#77431f',top:.63,amp:.07,f:4,o:5,sp:5,rocks:true},
            {k:'ground',col:'#5b3215',top:.79,amp:.03,f:5,o:5,rocks:true,cracks:true}]},
  marte:   {sub:'Rusty dunes under a butterscotch sky', facts:['Gravity 0.38 g','−60 °C','Thin CO₂ air'],
    sky:['#b2714a','#d8a173','#eccca2'], sun:{x:.77,y:.22,r:14,col:[255,252,245],glow:[175,205,255]}, haze:[228,178,138], dust:[205,115,72], wind:[230,170,130],
    layers:[{k:'mount',col:'#ad6548',top:.45,amp:.19,f:2,o:5,sp:2},{k:'dunes',col:'#c4653b',top:.61,amp:.07,f:3,o:2,sp:6},
            {k:'ground',col:'#9f4a29',top:.79,amp:.03,f:5,o:5,rocks:true,craters:true}]},
  giove:   {gas:true, sub:'No solid ground: hovering in the clouds', facts:['Gravity 2.5 g','Winds 600 km/h','Storms bigger than Earth'],
    sky:['#432a18','#b5845a','#f0d6ae'], sun:{x:.8,y:.15,r:8,col:[255,250,235],glow:[255,228,185]}, haze:[235,205,160], lightning:true,
    layers:[{k:'cloud',col:'#c48653',top:.42,amp:.08,f:4,sp:6},{k:'cloud',col:'#ead0a8',top:.56,amp:.07,f:5,sp:14},{k:'cloud',col:'#a8633a',top:.7,amp:.06,f:6,sp:26},{k:'cloud',col:'#f5e6cc',top:.85,amp:.05,f:7,sp:44}]},
  saturno: {gas:true, sub:'No solid ground: the rings fill the sky', facts:['Gravity 1.07 g','Winds 1800 km/h','Rings across the sky'],
    sky:['#2f291f','#b49b6a','#f3e4c0'], sun:{x:.82,y:.14,r:6,col:[255,252,240],glow:[255,236,200]}, haze:[238,222,185], rings:true,
    layers:[{k:'cloud',col:'#d6b980',top:.46,amp:.07,f:4,sp:8},{k:'cloud',col:'#f1e0b8',top:.6,amp:.06,f:5,sp:18},{k:'cloud',col:'#c09c62',top:.73,amp:.05,f:6,sp:32},{k:'cloud',col:'#fbf1d8',top:.86,amp:.045,f:7,sp:52}]},
  urano:   {gas:true, sub:'No solid ground: icy methane haze', facts:['Gravity 0.9 g','−195 °C','Spins on its side'],
    sky:['#0a3440','#45a4b0','#c2f2f3'], sun:{x:.78,y:.18,r:4,col:[255,255,250],glow:[230,250,255]}, haze:[190,238,240], wind:[220,250,255], rings:'thin',
    layers:[{k:'cloud',col:'#78ccd6',top:.45,amp:.06,f:4,sp:10},{k:'cloud',col:'#b5ecef',top:.59,amp:.055,f:5,sp:22},{k:'cloud',col:'#5aafbb',top:.72,amp:.05,f:6,sp:38},{k:'cloud',col:'#dcfbfb',top:.86,amp:.045,f:7,sp:60}]},
  nettuno: {gas:true, sub:'No solid ground: the windiest place in the Solar System', facts:['Gravity 1.14 g','−200 °C','Winds 2100 km/h'],
    sky:['#040a2e','#1c43b2','#7ca1f2'], sun:{x:.8,y:.16,r:3,col:[255,255,255],glow:[220,230,255]}, haze:[130,160,240], wind:[200,220,255], stars:true,
    layers:[{k:'cloud',col:'#365fd4',top:.45,amp:.07,f:4,sp:14},{k:'cloud',col:'#6c93ee',top:.59,amp:.06,f:5,sp:30},{k:'cloud',col:'#2343ab',top:.72,amp:.05,f:6,sp:50},{k:'cloud',col:'#a7c2ff',top:.86,amp:.045,f:7,sp:80}]},
};
const LDUR = {enter:1.5, descent:3.2, liftoff:1.8, exit:1.1};
let LS = null;
const ease = p => p<.5 ? 4*p*p*p : 1 - Math.pow(-2*p+2, 3)/2;
const hexA = (h, a) => rgbs(hex2rgb(h), a);
const shadeHex = (h, k) => { const c = hex2rgb(h); return k >= 0 ? mix3(c, [255,255,255], k) : mix3(c, [0,0,0], -k); };

function buildLayer(Ld, i, n, sc, seed){
  const LW = Ld.k==='ground' ? W : Math.ceil(Math.max(W, 900)*1.6);
  const d = Math.min(DPR, G.landRes), cvs = document.createElement('canvas');
  cvs.width = Math.ceil(LW*d); cvs.height = Math.ceil(H*d);
  const c = cvs.getContext('2d'); c.scale(d, d);
  const noise = makeNoise(seed + i*97), rnd = mkRng(seed*31 + i), depth = 1 - i/Math.max(1, n-1);
  const base = mix3(hex2rgb(Ld.col), sc.haze, depth*.5*(sc.gas ? .6 : 1));
  const prof = new Float32Array(LW + 2);
  if(Ld.k==='deck') return buildDeck(Ld, i, n, sc, seed, LW, cvs, c, prof);
  for(let x=0;x<=LW+1;x++){
    const u = (x % LW)/LW*Ld.f;
    let v = fbm(noise, u, 3.7, Ld.f, Ld.o || 5);
    if(Ld.k==='dunes'){ const r = fbm(noise, u*2, 9.1, Ld.f*2, 2); v = .55*v + .45*(1 - Math.abs(r*2 - 1)); }
    prof[x] = H*(Ld.top - (Ld.amp || 0)*(v - .5)*2.4);
  }
  if(Ld.k==='ground'){ // spiazzo piatto per l'atterraggio al centro
    const mid = W/2, pad = 90*S, gy = prof[Math.round(mid)];
    for(let x=0;x<=LW;x++){ const dd = Math.abs(x - mid); const k = smooth(pad, pad*2.2, dd); prof[x] = gy + (prof[x] - gy)*k; }
  }
  const pathTop = () => { c.beginPath(); c.moveTo(0, H + 2); for(let x=0;x<=LW;x+=2) c.lineTo(x, prof[x]); c.lineTo(LW, prof[LW]); c.lineTo(LW, H + 2); c.closePath(); };
  let minY = H; for(let x=0;x<=LW;x++) minY = Math.min(minY, prof[x]);
  const lit = sc.sun.x > .5 ? 1 : -1;

  if(Ld.k==='sea'){
    const g = c.createLinearGradient(0, H*Ld.top, 0, H);
    g.addColorStop(0, rgbs(mix3(base, sc.haze, .45))); g.addColorStop(.25, rgbs(base)); g.addColorStop(1, rgbs(mix3(base, [0,10,40], .5)));
    c.fillStyle = g; c.fillRect(0, H*Ld.top, LW, H);
    for(let j=0;j<220;j++){ const y = H*Ld.top + Math.pow(rnd(), 1.6)*H*.2, w = (8 + rnd()*40)*S*(1 + (y - H*Ld.top)/(H*.1));
      c.fillStyle = `rgba(255,255,255,${.05 + rnd()*.12})`; c.fillRect(rnd()*LW, y, w, Math.max(.6, (y - H*Ld.top)/H*6)); }
    return {cvs, LW, sp:0, depth, prof:null, kind:'sea'};
  }
  if(Ld.k==='cloud'){
    // banco di nubi: tanti cumuli sovrapposti, ombreggiati dal basso e illuminati sopra
    const top = H*Ld.top, g = c.createLinearGradient(0, top - H*.05, 0, H);
    g.addColorStop(0, rgbs(mix3(base, [255,255,255], .25))); g.addColorStop(.3, rgbs(base)); g.addColorStop(1, rgbs(mix3(base, [0,0,0], .35)));
    c.fillStyle = g; c.fillRect(0, top + H*.03, LW, H);
    // tre passate di cumuli morbidi: grandi e in ombra dietro, piccoli e luminosi davanti
    const sz = (1.3 - depth*.5)*S;
    for(const [rMin, rMax, dyK, lightK, cnt] of [[26, 46, .055, .05, .9], [14, 28, .03, .3, 1.6], [6, 14, .012, .55, 2.6]]){
      const step = rMin*sz*1.1;
      for(let x=0; x<LW; x += step*(.35 + rnd()*.6)/cnt*1.4){
        const y = prof[Math.round(x)] + H*dyK + (rnd() - .5)*H*.02, r = (rMin + rnd()*(rMax - rMin))*sz;
        const cTop = mix3(base, [255,255,255], lightK + .25), cMid = mix3(base, [255,255,255], lightK*.4), cBot = mix3(base, [0,0,0], .2);
        for(const off of [0, LW, -LW]){
          const px = x + off; if(px < -r*2 || px > LW + r*2) continue;
          const pg = c.createRadialGradient(px - r*.25*lit, y - r*.5, r*.05, px, y, r);
          pg.addColorStop(0, rgbs(cTop)); pg.addColorStop(.55, rgbs(cMid)); pg.addColorStop(.85, rgbs(cBot, .9)); pg.addColorStop(1, rgbs(cBot, 0));
          c.fillStyle = pg; c.beginPath(); c.ellipse(px, y, r*1.25, r, 0, 0, TAU); c.fill();
        }
      }
    }
    // striature del vento
    c.globalAlpha = .18;
    for(let j=0;j<60;j++){ const y = top + rnd()*H*.25, x = rnd()*LW; c.fillStyle = rnd() < .5 ? '#ffffff' : rgbs(mix3(base, [0,0,0], .4));
      c.fillRect(x, y, (30 + rnd()*160)*S, (1 + rnd()*2)*S); }
    c.globalAlpha = 1;
    return {cvs, LW, sp:Ld.sp, depth, prof:null, kind:'cloud'};
  }

  // terreni solidi: riempimento con prospettiva aerea
  pathTop();
  const g = c.createLinearGradient(0, minY, 0, H);
  g.addColorStop(0, rgbs(mix3(base, sc.haze, .25))); g.addColorStop(.35, rgbs(base)); g.addColorStop(1, rgbs(mix3(base, [0,0,0], .45)));
  c.fillStyle = g; c.fill();
  c.save(); pathTop(); c.clip();
  // ombreggiatura dei pendii in base alla posizione del Sole
  // pendii: luce o ombra morbida in base all'inclinazione (pendenza media su una finestra larga)
  const sw = Ld.k==='dunes' ? 4 : 10;
  for(let x=0;x<LW;x+=2){
    const sl = (prof[Math.min(LW, x+sw)] - prof[Math.max(0, x-sw)])/(2*sw)*lit;
    const a = Math.min(.42, Math.abs(sl)*(Ld.k==='dunes' ? 1.8 : 1.1));
    if(a < .02) continue;
    const len = (Ld.k==='ground' ? 14 : Ld.k==='dunes' ? 40 : 70)*S*(1 + Math.abs(sl));
    const gg = c.createLinearGradient(0, prof[x], 0, prof[x] + len);
    const cc = sl < 0 ? '255,245,225' : '0,0,12', aa = sl < 0 ? a*.5 : a;
    gg.addColorStop(0, `rgba(${cc},${aa})`); gg.addColorStop(1, `rgba(${cc},0)`);
    c.fillStyle = gg; c.fillRect(x, prof[x], 2, len);
  }
  // creste e strati interni: profili secondari più in basso, con bordo illuminato
  if(Ld.k==='mount' || Ld.k==='hills' || Ld.k==='dunes'){
    const n2 = makeNoise(seed + i*13 + 5), layersN = Ld.k==='mount' ? 4 : 2;
    for(let k=1;k<=layersN;k++){
      const yy = new Float32Array(LW+1);
      for(let x=0;x<=LW;x++){ const u = x/LW*Ld.f*2; yy[x] = prof[x] + k*(H*Ld.amp*.55) + (fbm(n2, u, k*4.1, Ld.f*2, 4) - .5)*H*Ld.amp*1.1; }
      c.beginPath(); c.moveTo(0, H); for(let x=0;x<=LW;x+=2) c.lineTo(x, Math.max(prof[x], yy[x])); c.lineTo(LW, H); c.closePath();
      c.fillStyle = `rgba(0,0,15,${.07 + k*.02})`; c.fill();
      c.strokeStyle = rgbs(mix3(base, [255,250,235], .35), .35); c.lineWidth = 1;
      c.beginPath(); for(let x=0;x<=LW;x+=2){ const y = Math.max(prof[x], yy[x]); x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
    }
  }
  if(Ld.snow){
    const sl = minY + (H*Ld.top - minY)*.55;
    const sg = c.createLinearGradient(0, minY, 0, sl);
    sg.addColorStop(0, 'rgba(255,255,255,.95)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sg; c.fillRect(0, minY, LW, sl - minY);
  }
  // grana del terreno
  const nGrain = Math.round(LW*(H - minY)/(Ld.k==='ground' ? 60 : 160)/(S*S));
  for(let j=0;j<nGrain;j++){
    const x = rnd()*LW, y = prof[Math.round(x)] + rnd()*(H - prof[Math.round(x)]), s = (.6 + rnd()*1.8)*S*(1 - depth*.6);
    c.fillStyle = rnd() < .5 ? `rgba(255,250,235,${.05 + rnd()*.12})` : `rgba(0,0,0,${.06 + rnd()*.16})`;
    c.fillRect(x, y, s, s*.6);
  }
  if(Ld.craters){
    const nc = Ld.k==='ground' ? 9 : 16;
    for(let j=0;j<nc;j++){
      const x = rnd()*LW, y0 = prof[Math.round(x)], y = y0 + (.08 + rnd()*.8)*(H - y0)*(Ld.k==='ground' ? .9 : .6);
      if(Ld.k==='ground' && Math.abs(x - W/2) < 110*S && y < prof[Math.round(W/2)] + 60*S) continue;
      const persp = (y - y0)/(H - y0 + 1), r = (6 + rnd()*26)*S*(.5 + persp)*(1 - depth*.55), ry = r*(.28 + persp*.25);
      const cg = c.createLinearGradient(x - r*lit, y, x + r*lit, y);
      cg.addColorStop(0, 'rgba(0,0,0,.45)'); cg.addColorStop(.6, 'rgba(0,0,0,.12)'); cg.addColorStop(1, 'rgba(255,245,230,.18)');
      c.fillStyle = cg; c.beginPath(); c.ellipse(x, y, r, ry, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,245,230,.28)'; c.lineWidth = Math.max(.6, r*.08);
      c.beginPath(); c.ellipse(x, y, r, ry, 0, lit > 0 ? -.3 : Math.PI - 1.2, lit > 0 ? 1.5 : Math.PI + .6); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x, y, r, ry, 0, lit > 0 ? Math.PI : -.2, lit > 0 ? Math.PI*1.9 : Math.PI*.8); c.stroke();
    }
  }
  if(Ld.ice){
    for(let j=0;j<40;j++){ const x = rnd()*LW, y0 = prof[Math.round(x)], y = y0 + rnd()*(H - y0)*.9, persp = (y - y0)/(H - y0 + 1), r = (6 + rnd()*30)*S*(.5 + persp);
      const ig = c.createRadialGradient(x - r*.2, y - r*.1, 0, x, y, r); ig.addColorStop(0, 'rgba(240,248,255,.75)'); ig.addColorStop(.7, 'rgba(190,215,240,.35)'); ig.addColorStop(1, 'rgba(190,215,240,0)');
      c.fillStyle = ig; c.beginPath(); c.ellipse(x, y, r, r*(.25 + persp*.2), 0, 0, TAU); c.fill(); }
  }
  if(Ld.cracks){
    c.strokeStyle = 'rgba(30,12,0,.45)'; c.lineWidth = 1*S;
    for(let j=0;j<18;j++){ let x = rnd()*LW, y = prof[Math.round(x)] + rnd()*(H - prof[Math.round(x)]);
      c.beginPath(); c.moveTo(x, y); for(let s=0;s<6;s++){ x += (rnd() - .5)*40*S; y += (rnd() - .3)*10*S; c.lineTo(x, y); } c.stroke(); }
  }
  c.restore();
  if(Ld.trees){
    for(let x=4; x<LW; x += (6 + rnd()*22)*S){
      if(rnd() < .35) continue;
      const y = prof[Math.round(x)] + 2*S, h = (10 + rnd()*14)*S*(1 - depth*.4);
      const tc = mix3(hex2rgb(Ld.trees), sc.haze, depth*.35);
      if(rnd() < .6){ // conifera
        for(let k=0;k<3;k++){ const yy = y - h*(k*.28), w = h*(.42 - k*.1);
          c.fillStyle = rgbs(mix3(tc, [0,0,0], k*.0)); c.beginPath(); c.moveTo(x - w, yy); c.lineTo(x, yy - h*.55); c.lineTo(x + w, yy); c.fill(); }
        c.fillStyle = rgbs(mix3(tc, [255,255,200], .15), .6); c.beginPath(); c.moveTo(x, y - h*1.1); c.lineTo(x + h*.3*lit, y - h*.3); c.lineTo(x, y - h*.35); c.fill();
      } else { // latifoglia
        c.fillStyle = rgbs(mix3(tc, [0,0,0], .2)); c.fillRect(x - h*.04, y - h*.4, h*.08, h*.4);
        const tg = c.createRadialGradient(x + h*.12*lit, y - h*.7, h*.05, x, y - h*.55, h*.42);
        tg.addColorStop(0, rgbs(mix3(tc, [200,255,140], .35))); tg.addColorStop(1, rgbs(tc));
        c.fillStyle = tg; c.beginPath(); c.arc(x, y - h*.55, h*.38, 0, TAU); c.fill();
      }
    }
  }
  if(Ld.rocks){
    const nr = Ld.k==='ground' ? 26 : 14;
    for(let j=0;j<nr;j++){
      const x = rnd()*LW, y0 = prof[Math.round(x)], y = y0 + rnd()*(H - y0)*.9;
      if(Ld.k==='ground' && Math.abs(x - W/2) < 70*S && y < y0 + 30*S) continue;
      const persp = (y - y0)/(H - y0 + 1), r = (2 + rnd()*7)*S*(.6 + persp*1.4)*(1 - depth*.6);
      c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x - r*.4*lit, y + r*.15, r*1.3, r*.35, 0, 0, TAU); c.fill();
      const pts = []; const m = 6 + (rnd()*3|0);
      for(let k=0;k<m;k++){ const a = Math.PI + k/(m-1)*Math.PI, rr = r*(.7 + rnd()*.45); pts.push([x + Math.cos(a)*rr*1.2, y + Math.sin(a)*rr]); }
      const rg = c.createLinearGradient(x + r*lit, y - r, x - r*lit, y);
      rg.addColorStop(0, rgbs(mix3(base, [255,250,235], .35))); rg.addColorStop(1, rgbs(mix3(base, [0,0,0], .45)));
      c.fillStyle = rg; c.beginPath(); pts.forEach(([px, py], k) => k ? c.lineTo(px, py) : c.moveTo(px, py)); c.closePath(); c.fill();
    }
  }
  if(Ld.grass){
    c.lineCap = 'round';
    for(let x=0; x<LW; x += 1.6*S){
      if(Math.abs(x - W/2) < 26*S) continue;
      const y = prof[Math.round(x)] + 1, h = (2 + rnd()*5)*S;
      c.strokeStyle = rgbs(mix3(hex2rgb(Ld.grass), [0,0,0], rnd()*.4)); c.lineWidth = .9*S;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (rnd() - .5)*3*S, y - h*.6, x + (rnd() - .5)*4*S, y - h); c.stroke();
    }
    for(let j=0;j<60;j++){ const x = rnd()*LW, y = prof[Math.round(x)] + rnd()*(H - prof[Math.round(x)])*.8;
      c.fillStyle = ['#fff7b0','#ffffff','#ffb0d0','#c9b7ff'][j%4]; c.beginPath(); c.arc(x, y, (.8 + rnd()*1.2)*S, 0, TAU); c.fill(); }
  }
  // bordo superiore illuminato
  c.strokeStyle = rgbs(mix3(base, [255,250,235], .4), .5); c.lineWidth = 1;
  c.beginPath(); for(let x=0;x<=LW;x+=2) x ? c.lineTo(x, prof[x]) : c.moveTo(x, prof[x]); c.stroke();
  return {cvs, LW, sp:Ld.k==='ground' ? 0 : Ld.sp, depth, prof:Ld.k==='ground' ? prof : null, kind:Ld.k};
}

function cloudSprite(rnd){
  const cw = 260, ch = 110, k = document.createElement('canvas'); k.width = cw; k.height = ch;
  const c = k.getContext('2d');
  for(let i=0;i<14;i++){
    const x = 40 + rnd()*180, y = 60 + (rnd() - .5)*30 - Math.sin((x - 40)/180*Math.PI)*22, r = 18 + rnd()*26;
    const g = c.createRadialGradient(x - r*.2, y - r*.4, r*.1, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.6, 'rgba(240,246,255,.75)'); g.addColorStop(1, 'rgba(200,215,240,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }
  return k;
}

function buildLand(){
  const id = landKey(), sc = LAND[id], seed = hashStr(id) % 100000;
  const layers = sc.layers.map((L, i) => buildLayer(L, i, sc.layers.length, sc, seed));
  const rnd = mkRng(seed + 5);
  const SC = [[255,255,255],[190,210,255],[255,225,190],[255,190,200],[200,190,255]];
  const starsL = sc.stars ? Array.from({length:typeof sc.stars==='number' ? sc.stars : 260}, () => [rnd()*W, rnd()*H*(sc.gas ? 1 : .6), rnd()*1.3 + .3, rnd()*6, sc.starCol ? SC[(rnd()*5)|0] : SC[0]]) : [];
  const clouds = sc.clouds ? Array.from({length:6}, (_, i) => ({x:rnd()*W*1.4, y:H*(.08 + rnd()*.25), s:(.5 + rnd()*.9)*S, v:(4 + rnd()*8)*S, k:cloudSprite(rnd)})) : [];
  const ground = layers.find(l => l.prof);
  const gy = ground ? ground.prof[Math.round(W/2)] : H*.5;
  return {sc, layers, starsL, clouds, gy, w:W, h:H, wind:[], flashT:0, boltT:0, bolt:null, nextBolt:2 + Math.random()*3, birds:[]};
}

function startLanding(){
  if(state!=='play') return;
  const snap = document.createElement('canvas'); snap.width = cv.width; snap.height = cv.height;
  snap.getContext('2d').drawImage(cv, 0, 0);
  const [px, py] = pos(P.a, P.r);
  LS = {ph:'enter', t:0, snap, px, py, scene:buildLand(), dust:[], comp:0, compV:0, ly:-80*S, thrust:0, sndT:0};
  state = 'land'; show(null); mProgress('land', 1);
  $('hud').style.visibility = $('pauseBtn').style.visibility = 'hidden';
  $('landTitle').textContent = tr(LS.scene.sc.name || planet.name);
  $('landSub').textContent = tr(LS.scene.sc.sub);
  $('landFacts').innerHTML = LS.scene.sc.facts.map(f => `<span>${tr(f)}</span>`).join('');
  beep(140, 1.2, 'sawtooth', .025, -90);
}
function takeOff(){
  if(!LS || LS.ph!=='landed') return;
  LS.ph = 'liftoff'; LS.t = 0; beep(90, 1.5, 'sawtooth', .035, 160);
  for(let i=0;i<40;i++) landDust(true);
}
function landDust(big){
  const sc = LS.scene.sc; if(sc.gas) return;
  const sgn = Math.random() < .5 ? -1 : 1;
  LS.dust.push({x:W/2 + sgn*rand(0, 14)*S, y:LS.scene.gy - rand(0, 4)*S, vx:sgn*rand(40, big ? 260 : 150)*S, vy:-rand(5, big ? 60 : 30)*S,
    life:rand(.8, 1.8), max:1.8, r:rand(3, 9)*S, col:sc.dust});
}
function landUpdate(dt){
  const L = LS; L.t += dt; time += dt;
  const sc = L.scene, gas = sc.sc.gas;
  if(sc.w !== W || sc.h !== H){ L.scene = buildLand(); }
  const S2 = L.scene, gy = gas ? H*(S2.sc.hoverY || .5) + Math.sin(time*1.3)*6*S : S2.gy;
  updateJets(S2, dt); updateEmbers(S2, dt);
  if(L.ph==='enter' && L.t >= LDUR.enter){ L.ph = 'descent'; L.t = 0; beep(70, 2.8, 'sawtooth', .03, -20); }
  else if(L.ph==='descent'){
    const p = Math.min(1, L.t/LDUR.descent), e = 1 - Math.pow(1 - p, 3);
    L.ly = -60*S + (gy + 60*S)*e; L.thrust = gas ? .6 + .4*(1 - p) : .5 + .9*(1 - p) + (p > .8 ? .6 : 0);
    if(!gas && p > .7 && Math.random() < dt*40*(p - .6)) landDust(false);
    if(p >= 1){ L.ph = 'landed'; L.t = 0; L.thrust = gas ? .35 : 0; L.compV = 3.2;
      if(!gas){ for(let i=0;i<50;i++) landDust(true); beep(70, .35, 'sine', .14, -40); shake = 0; } else beep(330, .3, 'sine', .05, 80); }
  } else if(L.ph==='landed'){
    if(gas){ L.ly = gy; L.thrust = .35 + .1*Math.sin(time*7); }
  } else if(L.ph==='liftoff'){
    const p = Math.min(1, L.t/LDUR.liftoff);
    L.ly = gy - p*p*(gy + 120*S); L.thrust = 1.6;
    if(!gas && p < .4 && Math.random() < dt*60) landDust(true);
    if(p >= 1){ L.ph = 'exit'; L.t = 0; }
  } else if(L.ph==='exit' && L.t >= LDUR.exit){
    LS = null; state = 'play'; show(null); grace = Math.max(grace, 1.2);
    $('hud').style.visibility = $('pauseBtn').style.visibility = 'visible';
    return;
  }
  // molla delle gambe all'atterraggio
  L.compV += (-L.comp*60 - L.compV*7)*dt; L.comp += L.compV*dt;
  for(const d of L.dust){ d.x += d.vx*dt; d.y += d.vy*dt; d.vx *= .97; d.vy += (planet.id==='mercurio' ? 30 : 8)*S*dt; d.life -= dt; d.r += 9*S*dt; }
  L.dust = L.dust.filter(d => d.life > 0);
  for(const cl of S2.clouds){ cl.x -= cl.v*dt; if(cl.x < -300*cl.s) cl.x = W + 50; }
  const wc = S2.sc.wind;
  if(wc){ if(Math.random() < dt*(gas ? 40 : 18)) S2.wind.push({x:W + 20, y:rand(0, H), l:rand(40, 180)*S, v:rand(500, 1100)*S*(gas ? 1 : .5), a:rand(.08, .3)});
    for(const w of S2.wind) w.x -= w.v*dt; S2.wind = S2.wind.filter(w => w.x + w.l > 0); }
  if(S2.sc.lightning){ S2.nextBolt -= dt; S2.flashT = Math.max(0, S2.flashT - dt*3); S2.boltT = Math.max(0, S2.boltT - dt);
    if(S2.nextBolt <= 0){ S2.nextBolt = rand(1.5, 5); S2.flashT = 1; S2.boltT = .18;
      const pts = []; let x = rand(.1, .9)*W, y = H*rand(.05, .2); const yEnd = gas ? H*rand(.5, .75) : H*rand(.4, .5);
      while(y < yEnd){ pts.push([x, y]); x += rand(-22, 22)*S; y += rand(10, 26)*S; } S2.bolt = pts;
      beep(60, .5, 'sawtooth', .03, -30); } }
  if(S2.sc.birds && Math.random() < dt*.25) S2.birds.push({x:-20, y:H*rand(.15, .35), v:rand(30, 60)*S, ph:Math.random()*6, n:3 + (Math.random()*4|0)});
  for(const b of S2.birds) b.x += b.v*dt; S2.birds = S2.birds.filter(b => b.x < W + 80);
}

function drawLander(c, x, y, u, thrust, comp, t){
  c.save(); c.translate(x, y); c.scale(u, u);
  const by = -14 + comp*2.2;
  if(thrust > 0){
    c.globalCompositeOperation = 'lighter';
    const fl = (10 + 14*thrust)*(1 + .12*Math.sin(t*55) + .08*Math.random());
    const g = c.createLinearGradient(0, by + 2.5, 0, by + 2.5 + fl);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.15, 'rgba(190,220,255,.85)'); g.addColorStop(.5, 'rgba(255,170,90,.45)'); g.addColorStop(1, 'rgba(255,90,40,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(-2.6, by + 2.5); c.quadraticCurveTo(-3.6 - thrust, by + 2.5 + fl*.5, 0, by + 2.5 + fl); c.quadraticCurveTo(3.6 + thrust, by + 2.5 + fl*.5, 2.6, by + 2.5); c.fill();
    glowAt(c, 0, by + 4, 10 + 6*thrust, [255,200,140], .35*Math.min(1, thrust));
    c.globalCompositeOperation = 'source-over';
  }
  // gambe
  c.lineCap = 'round';
  for(const sg of [-1, 1]){
    c.strokeStyle = '#8d929e'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(sg*7.5, by - 3); c.lineTo(sg*14, -1.2); c.stroke();
    c.strokeStyle = '#b9bdc8'; c.lineWidth = .7; c.beginPath(); c.moveTo(sg*8.5, by - 7.5); c.lineTo(sg*13.2, -2.5); c.stroke();
    c.beginPath(); c.moveTo(sg*7.5, by); c.lineTo(sg*12.8, -2.6); c.stroke();
    c.fillStyle = '#c5c9d2'; c.beginPath(); c.ellipse(sg*14.4, -.6, 2.7, .9, 0, 0, TAU); c.fill();
    c.fillStyle = '#6b707c'; c.fillRect(sg*14.4 - 2.7, -.6, 5.4, .6);
  }
  c.strokeStyle = '#7c818d'; c.lineWidth = .9; c.beginPath(); c.moveTo(0, by); c.lineTo(0, -1.4); c.stroke();
  c.fillStyle = '#a9adb8'; c.beginPath(); c.ellipse(0, -.7, 2, .7, 0, 0, TAU); c.fill();
  // ugello
  c.fillStyle = '#3d414c'; c.beginPath(); c.moveTo(-1.6, by); c.lineTo(-2.7, by + 2.6); c.lineTo(2.7, by + 2.6); c.lineTo(1.6, by); c.fill();
  // stadio di discesa in foglio d'oro
  c.save(); c.beginPath(); c.moveTo(-9, by - 9); c.lineTo(9, by - 9); c.lineTo(10, by - 4); c.lineTo(8.5, by); c.lineTo(-8.5, by); c.lineTo(-10, by - 4); c.closePath(); c.clip();
  mli(c, mkRng(4242), -10, by - 9, 20, 9, 'gold');
  const sh = c.createLinearGradient(-10, 0, 10, 0); sh.addColorStop(0, 'rgba(0,0,0,.35)'); sh.addColorStop(.6, 'rgba(255,255,255,.08)'); sh.addColorStop(1, 'rgba(0,0,0,.2)');
  c.fillStyle = sh; c.fillRect(-10, by - 9, 20, 9); c.restore();
  c.fillStyle = '#2b2e38'; c.fillRect(-10, by - 9.6, 20, .8);
  // stadio di risalita
  const ag = c.createLinearGradient(-9, by - 21, 9, by - 10);
  ag.addColorStop(0, '#eef0f4'); ag.addColorStop(.55, '#b8bcc8'); ag.addColorStop(1, '#6f7482');
  c.fillStyle = ag; c.beginPath(); c.moveTo(-8, by - 9.6); c.lineTo(-9.4, by - 15); c.lineTo(-6, by - 20.5); c.lineTo(4.5, by - 20.5); c.lineTo(8.6, by - 16); c.lineTo(8, by - 9.6); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(40,44,55,.45)'; c.lineWidth = .25;
  c.beginPath(); c.moveTo(-9.4, by - 15); c.lineTo(8.6, by - 15); c.moveTo(-1, by - 20.5); c.lineTo(-1, by - 9.6); c.moveTo(4.5, by - 20.5); c.lineTo(4.5, by - 15); c.stroke();
  mli(c, mkRng(77), 1, by - 14.4, 6.4, 4.4, 'black');
  // finestrino
  c.fillStyle = '#10131c'; c.beginPath(); c.moveTo(-6.6, by - 15.6); c.lineTo(-3, by - 19.4); c.lineTo(-2.2, by - 15.6); c.closePath(); c.fill();
  const wg = c.createLinearGradient(-6, by - 19, -2.5, by - 15.6); wg.addColorStop(0, 'rgba(150,200,255,.75)'); wg.addColorStop(.5, 'rgba(60,90,160,.2)'); wg.addColorStop(1, 'rgba(255,255,255,.25)');
  c.fillStyle = wg; c.fill();
  // portello, propulsori RCS, antenne
  c.strokeStyle = 'rgba(30,34,44,.6)'; c.lineWidth = .3; c.strokeRect(-6.6, by - 14, 3.6, 3.8);
  for(const sg of [-1, 1]){ c.fillStyle = '#8f94a0'; c.fillRect(sg > 0 ? 8.4 : -10.6, by - 17.4, 2.2, 2.2);
    c.fillStyle = '#3a3e49'; c.fillRect(sg > 0 ? 10.6 : -11.4, by - 16.8, .8, 1); }
  c.strokeStyle = '#d0d3db'; c.lineWidth = .35; c.beginPath(); c.moveTo(2, by - 20.5); c.lineTo(3.2, by - 25); c.moveTo(-4, by - 20.5); c.lineTo(-4.6, by - 24.5); c.stroke();
  dish(c, 3.4, by - 25.4, 2.2, .35);
  const blink = Math.sin(t*5) > .6;
  if(blink){ c.globalCompositeOperation = 'lighter'; glowAt(c, -4.6, by - 24.6, 3.5, [255,70,90], .9); c.globalCompositeOperation = 'source-over'; }
  c.fillStyle = blink ? '#ffd0d6' : '#ff4d5e'; c.beginPath(); c.arc(-4.6, by - 24.6, .55, 0, TAU); c.fill();
  c.restore();
}

function drawLandScene(c, L, camK){
  const S2 = L.scene, sc = S2.sc;
  // cielo
  const sk = c.createLinearGradient(0, 0, 0, H*.62);
  sk.addColorStop(0, sc.sky[0]); sk.addColorStop(.6, sc.sky[1]); sk.addColorStop(1, sc.sky[2]);
  c.fillStyle = sk; c.fillRect(0, 0, W, H);
  for(const [x, y, r, ph, col] of S2.starsL){ c.globalAlpha = .45 + .45*Math.sin(time*2 + ph); c.fillStyle = rgbs(col); c.fillRect(x, y, r, r); }
  c.globalAlpha = 1;
  const su = sc.sun, sx = su.x*W, sy = su.y*H;
  c.globalCompositeOperation = 'lighter';
  glowAt(c, sx, sy, (su.r + 60)*S*2.6, su.glow, sc.gas ? .5 : .55);
  glowAt(c, sx, sy, (su.r + 10)*S*1.6, su.glow, .6);
  if(su.r){ const g = c.createRadialGradient(sx, sy, 0, sx, sy, su.r*S);
    g.addColorStop(0, '#ffffff'); g.addColorStop(.85, rgbs(su.col)); g.addColorStop(1, rgbs(su.col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(sx, sy, su.r*S, 0, TAU); c.fill();
    spikes(c, sx, sy, 6, (su.r*2.6 + 40)*S, 1.2*S, .3, su.glow, .45); }
  c.globalCompositeOperation = 'source-over';
  if(sc.rings){
    // anelli che attraversano il cielo
    const thin = sc.rings==='thin', rx = W*.95, ry = H*.5, rcx = W*.42, rcy = H*.78;
    const bands = thin ? [[0, 1.2, .35], [.03, .8, .25]] : [[0, 10, .38], [.035, 6, .55], [.07, 3, .25], [.095, 12, .5], [.14, 4, .3]];
    c.save(); c.translate(rcx, rcy); c.rotate(-.12);
    for(const [o, w, a] of bands){
      c.strokeStyle = thin ? `rgba(220,250,255,${a})` : `rgba(250,236,200,${a})`; c.lineWidth = w*S;
      c.beginPath(); c.ellipse(0, 0, rx*(1 - o), ry*(1 - o), 0, Math.PI*1.02, Math.PI*1.98); c.stroke();
    }
    c.restore();
  }
  for(const cl of S2.clouds){ c.globalAlpha = .9; c.drawImage(cl.k, cl.x, cl.y, 260*cl.s, 110*cl.s); }
  c.globalAlpha = 1;
  for(const b of S2.birds) for(let i=0;i<b.n;i++){
    const bx = b.x - i*14*S, by = b.y + Math.abs(i - b.n/2)*6*S, f = Math.sin(time*9 + b.ph + i)*3*S;
    c.strokeStyle = 'rgba(30,40,60,.65)'; c.lineWidth = 1.2*S; c.beginPath(); c.moveTo(bx - 5*S, by - f); c.quadraticCurveTo(bx - 2*S, by - 2*S, bx, by); c.quadraticCurveTo(bx + 2*S, by - 2*S, bx + 5*S, by - f); c.stroke(); }
  if(S2.boltT > 0 && S2.bolt){ c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(255,245,220,.9)'; c.lineWidth = 2*S; c.shadowColor = '#fff6c0'; c.shadowBlur = 16*S;
    c.beginPath(); S2.bolt.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); c.restore(); }
  drawSkinBg(c, S2, camK);
  // strati del paesaggio con parallasse
  S2.layers.forEach(l => {
    const dy = camK*H*.42*(1 - l.depth*.7);
    const off = l.sp ? -((time*l.sp*S) % l.LW) : 0, w = l.LW, d = l.cvs.width/l.LW;
    c.drawImage(l.cvs, 0, 0, l.cvs.width, l.cvs.height, off, dy, w, l.cvs.height/d);
    if(l.sp) c.drawImage(l.cvs, 0, 0, l.cvs.width, l.cvs.height, off + w, dy, w, l.cvs.height/d);
    if(l.kind==='sea'){ c.globalCompositeOperation = 'lighter';
      for(let i=0;i<14;i++){ const gx = sx + Math.sin(time*1.7 + i*2.3)*60*S + (i - 7)*9*S, gy2 = H*LAND.terra.layers[1].top + dy + (2 + (i%5)*3)*S;
        c.fillStyle = `rgba(255,250,220,${.25 + .25*Math.sin(time*5 + i)})`; c.fillRect(gx, gy2, (6 + i%4*4)*S, 1.2*S); }
      c.globalCompositeOperation = 'source-over'; }
  });
  drawJets(c, S2, camK*H*.42); drawEmbers(c, S2);
  if(sc.fog){ const fg = c.createLinearGradient(0, 0, 0, H); fg.addColorStop(0, rgbs(sc.haze, sc.fog*.4)); fg.addColorStop(.6, rgbs(sc.haze, sc.fog)); fg.addColorStop(1, rgbs(sc.haze, sc.fog*.3));
    c.fillStyle = fg; c.fillRect(0, 0, W, H); }
  return camK*H*.42;
}

function drawLand(){
  const L = LS, sc = L.scene.sc;
  ctx.save(); ctx.clearRect(0, 0, W, H);
  const skyTop = hex2rgb(sc.sky[1]);
  if(L.ph==='enter' || L.ph==='exit'){
    const p = Math.min(1, L.t/(L.ph==='enter' ? LDUR.enter : LDUR.exit)), f = ease(L.ph==='enter' ? p : 1 - p);
    const s = Math.pow(22, f), fx = L.px + (W/2 - L.px)*f, fy = L.py + (H/2 - L.py)*f;
    ctx.save(); ctx.translate(fx, fy); ctx.scale(s, s); ctx.translate(-L.px, -L.py);
    ctx.drawImage(L.snap, 0, 0, W, H); ctx.restore();
    // ingresso in atmosfera: bagliore del plasma ai bordi e colore del cielo
    const glowA = Math.sin(f*Math.PI)*.8;
    const vg = ctx.createRadialGradient(W/2, H/2, Math.min(W, H)*.15, W/2, H/2, Math.hypot(W, H)*.6);
    vg.addColorStop(0, 'rgba(255,200,140,0)'); vg.addColorStop(1, `rgba(255,140,70,${glowA*.6})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = rgbs(skyTop, smooth(.3, .85, f)); ctx.fillRect(0, 0, W, H);
    ctx.restore(); return;
  }
  let camK = 0, cover = 0;
  if(L.ph==='descent'){ const p = Math.min(1, L.t/LDUR.descent); camK = Math.pow(1 - p, 2); cover = 1 - smooth(0, .25, p); }
  if(L.ph==='liftoff'){ const p = Math.min(1, L.t/LDUR.liftoff); camK = p*p; cover = smooth(.7, 1, p); }
  const dy = drawLandScene(ctx, L, camK);
  const gas = sc.gas;
  // ombra del modulo sul terreno
  if(!gas){ const h = Math.max(0, (L.scene.gy - L.ly)/(H*.6)); const sgy = L.scene.gy + dy;
    ctx.fillStyle = `rgba(0,0,0,${.35*(1 - Math.min(1, h))})`; ctx.beginPath(); ctx.ellipse(W/2, sgy + 1, (22 + h*30)*S, (3 + h*3)*S, 0, 0, TAU); ctx.fill(); }
  for(const d of L.dust){ ctx.fillStyle = rgbs(d.col, Math.max(0, d.life/d.max)*.35); ctx.beginPath(); ctx.arc(d.x, d.y + dy, d.r, 0, TAU); ctx.fill(); }
  { const ly = L.ly + (L.ph==='landed' || L.ph==='liftoff' ? dy : 0);
    if(sc.stretch){ const st = .12 + .08*Math.sin(time*2.2); ctx.save(); ctx.translate(W/2, ly); ctx.scale(1/(1 + st*.6), 1 + st); drawLander(ctx, 0, 0, 1.7*S, L.thrust, L.comp, time); ctx.restore(); }
    else drawLander(ctx, W/2, ly, 1.7*S, L.thrust, L.comp, time); }
  for(const w of L.scene.wind){ ctx.fillStyle = rgbs(L.scene.sc.wind, w.a); ctx.fillRect(w.x, w.y, w.l, 1.2*S); }
  if(L.scene.flashT > 0){ ctx.fillStyle = `rgba(255,245,225,${L.scene.flashT*.22})`; ctx.fillRect(0, 0, W, H); }
  // vignettatura e passaggio dal colore del cielo
  const vg = ctx.createRadialGradient(W/2, H/2, Math.min(W, H)*.4, W/2, H/2, Math.hypot(W, H)*.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,.35)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if(cover > 0){ ctx.fillStyle = rgbs(skyTop, cover); ctx.fillRect(0, 0, W, H); }
  ctx.restore();
}
function syncLandUI(){
  const on = state==='play' && !VS.on, ui = !!LS && (LS.ph==='descent' || LS.ph==='landed' || LS.ph==='liftoff'), tk = !!LS && LS.ph==='landed';
  const key = `${on}${ui}${tk}`;
  if(key === syncLandUI.k) return; syncLandUI.k = key;
  $('landBtn').classList.toggle('gone', !on);
  $('landUI').classList.toggle('gone', !ui);
  $('takeoffBtn').classList.toggle('gone', !tk);
}

// ---------- pannello admin ----------
const ADMIN_CODE='kuliat';
let ADM = {noclip:false, skin:'planet', startLvl:1}, admOK = false, admFrom = 'menu';
try{ const a = JSON.parse(localStorage.getItem('orbita-admin') || 'null'); if(a) ADM = Object.assign(ADM, a); }catch(e){}
function admSave(){ try{ localStorage.setItem('orbita-admin', JSON.stringify(ADM)); }catch(e){} }
const SKINS = [
  {id:'planet',    name:'Planet'},
  {id:'sun',       name:'The Sun'},
  {id:'galaxy',    name:'Galaxy'},
  {id:'blackhole', name:'Black hole'},
  {id:'star',      name:'Star'},
  {id:'comet',     name:'Comet'},
  {id:'satellite', name:'Satellite'},
];
const SKIN_ATM = {sun:[255,170,60], galaxy:[190,160,255], blackhole:[255,150,70], star:[255,220,120], comet:[150,215,255], satellite:[180,205,255]};
const trailAtm = () => trailCol(save.trail, time) || SKIN_ATM[ADM.skin] || ATM[planet.id] || [94,242,255];

// punti della galassia: due bracci a spirale + disco + nucleo
const GAL_PTS = (() => { const r0 = mkRng(9071), out = [];
  const gauss = () => (r0() + r0() + r0() - 1.5)/1.5;
  for(let i=0;i<700;i++){
    const arm = i%2, r = Math.pow(r0(), .65), th = arm*Math.PI + r*4.6 + gauss()*(.45 + .3*(1 - r)) + (i%7===0 ? r0()*6 : 0);
    const hot = r0() < .12;
    const col = hot ? [150,190,255] : mix3([255,226,170], [170,180,255], Math.min(1, r*1.2));
    out.push({r, th, s:.5 + r0()*1.3, col, a:.35 + r0()*.6, hot});
  }
  return out; })();

function drawSkin(c, id, x, y, R, t, ang, dpr = 1, dir = 1){
  c.save();
  if(id==='sun'){
    c.globalCompositeOperation = 'lighter';
    glowAt(c, x, y, R*4.2, [255,150,50], .55);
    glowAt(c, x, y, R*2.1, [255,215,120], .65);
    spikes(c, x, y, 12, R*2.4, R*.1, t*.35, [255,190,90], .55);
    // protuberanze sul bordo
    for(let k=0;k<3;k++){ const a = t*.25 + k*2.1, a2 = a + .45;
      c.strokeStyle = `rgba(255,${120 + k*30},60,${.55 + .25*Math.sin(t*2 + k)})`; c.lineWidth = R*.12;
      c.beginPath(); c.moveTo(x + Math.cos(a)*R*.95, y + Math.sin(a)*R*.95);
      c.quadraticCurveTo(x + Math.cos((a + a2)/2)*R*(1.55 + .15*Math.sin(t*3 + k)), y + Math.sin((a + a2)/2)*R*(1.55 + .15*Math.sin(t*3 + k)), x + Math.cos(a2)*R*.95, y + Math.sin(a2)*R*.95); c.stroke(); }
    c.globalCompositeOperation = 'source-over';
    const g = c.createRadialGradient(x - R*.2, y - R*.2, 0, x, y, R);
    g.addColorStop(0, '#fffbe8'); g.addColorStop(.35, '#ffe37a'); g.addColorStop(.75, '#ff9d2e'); g.addColorStop(1, '#e0521a');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
    // granulazione che ribolle
    c.save(); c.beginPath(); c.arc(x, y, R, 0, TAU); c.clip();
    for(let k=0;k<14;k++){ const a = k*2.39 + t*(.2 + (k%3)*.08), d = R*(.2 + (k*.37 % .75));
      c.fillStyle = `rgba(${k%2 ? 255 : 190},${k%2 ? 240 : 80},${k%2 ? 170 : 10},${.18 + .1*Math.sin(t*3 + k)})`;
      c.beginPath(); c.arc(x + Math.cos(a)*d, y + Math.sin(a)*d, R*(.14 + (k%4)*.04), 0, TAU); c.fill(); }
    c.restore();
  } else if(id==='galaxy'){
    c.globalCompositeOperation = 'lighter';
    glowAt(c, x, y, R*3.4, [150,130,255], .3);
    const rot = t*.7, tilt = .62, Rg = R*2.4, ct = Math.cos(.5), st = Math.sin(.5);
    // nebulosità lungo i bracci e regioni di formazione stellare rosa
    for(let arm=0; arm<2; arm++) for(let j=1;j<=14;j++){
      const r = j/14, th = arm*Math.PI + r*4.6 + rot*(1 + .35*(1 - r)), px = Math.cos(th)*r*Rg, py = Math.sin(th)*r*Rg*tilt;
      const qx = x + px*ct - py*st, qy = y + px*st + py*ct;
      glowAt(c, qx, qy, R*(.75 - r*.3), j%4===2 ? [255,120,190] : [130,140,255], .2*(1.1 - r*.6));
    }
    for(const p of GAL_PTS){
      const th = p.th + rot*(1 + .35*(1 - p.r)), px = Math.cos(th)*p.r*Rg, py = Math.sin(th)*p.r*Rg*tilt;
      const qx = x + px*ct - py*st, qy = y + px*st + py*ct, sz = p.s*Math.min(2.4, Math.max(.6, R/14));
      c.fillStyle = rgbs(p.col, p.a*(p.hot ? 1 : .8)); c.fillRect(qx - sz/2, qy - sz/2, sz, sz);
    }
    glowAt(c, x, y, R*1.2, [255,225,170], .9);
    glowAt(c, x, y, R*.45, [255,255,240], 1);
  } else if(id==='blackhole'){
    const tilt = .3, rots = [[1.25, '#ffe9c0', 1.1], [1.55, '#ffc070', 1.2], [1.9, '#ff8a3a', 1], [2.3, '#c4471e', .8], [2.7, '#7a2410', .6]];
    c.globalCompositeOperation = 'lighter';
    glowAt(c, x, y, R*3.6, [255,130,50], .35);
    const ring = (from, to) => {
      for(const [k, col, w] of rots){ c.strokeStyle = col; c.globalAlpha = .5; c.lineWidth = R*.32*w;
        c.beginPath(); c.ellipse(x, y, R*k, R*k*tilt, 0, from, to); c.stroke(); }
      // filamenti di gas che girano veloci (più veloci vicino al buco)
      for(const [k, , w] of rots){ c.strokeStyle = 'rgba(255,230,190,.35)'; c.globalAlpha = 1; c.lineWidth = R*.08*w;
        c.setLineDash([R*.12, R*.55]); c.lineDashOffset = -t*R*(9/k);
        c.beginPath(); c.ellipse(x, y, R*(k + .12), R*(k + .12)*tilt, 0, from, to); c.stroke(); }
      c.setLineDash([]); c.globalAlpha = 1; };
    ring(Math.PI, TAU); // metà dietro
    // luce del disco curvata sopra il buco (lente gravitazionale)
    c.strokeStyle = 'rgba(255,210,140,.8)'; c.lineWidth = R*.22;
    c.beginPath(); c.ellipse(x, y, R*1.22, R*1.12, 0, Math.PI*1.04, Math.PI*1.96); c.stroke();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000'; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(255,240,210,.9)'; c.lineWidth = Math.max(1, R*.07); c.beginPath(); c.arc(x, y, R*1.02, 0, TAU); c.stroke();
    ring(0, Math.PI); // metà davanti
  } else if(id==='star'){
    drawStarType(c, 'big', x, y, R*1.15, t);
  } else if(id==='comet'){
    const away = ang, ex = Math.cos(away), ey = Math.sin(away), tx = -ey*dir, ty = ex*dir, Lt = R*9;
    c.globalCompositeOperation = 'lighter';
    // coda di polvere, curva e dorata
    const dg = c.createLinearGradient(x, y, x + ex*Lt*.8 - tx*Lt*.35, y + ey*Lt*.8 - ty*Lt*.35);
    dg.addColorStop(0, 'rgba(255,235,190,.75)'); dg.addColorStop(1, 'rgba(255,200,120,0)');
    c.fillStyle = dg; c.beginPath(); c.moveTo(x + tx*R*.7, y + ty*R*.7);
    c.quadraticCurveTo(x + ex*Lt*.4 - tx*R*.2, y + ey*Lt*.4 - ty*R*.2, x + ex*Lt*.8 - tx*Lt*.35, y + ey*Lt*.8 - ty*Lt*.35);
    c.quadraticCurveTo(x + ex*Lt*.3 - tx*R*1.6, y + ey*Lt*.3 - ty*R*1.6, x - tx*R*.7, y - ty*R*.7); c.fill();
    // coda di ioni, dritta e blu, opposta al Sole
    const ig = c.createLinearGradient(x, y, x + ex*Lt, y + ey*Lt);
    ig.addColorStop(0, 'rgba(170,220,255,.9)'); ig.addColorStop(.4, 'rgba(90,160,255,.4)'); ig.addColorStop(1, 'rgba(60,120,255,0)');
    c.fillStyle = ig; c.beginPath(); c.moveTo(x + tx*R*.45, y + ty*R*.45); c.lineTo(x + ex*Lt + tx*R*.9, y + ey*Lt + ty*R*.9);
    c.lineTo(x + ex*Lt - tx*R*.9, y + ey*Lt - ty*R*.9); c.lineTo(x - tx*R*.45, y - ty*R*.45); c.fill();
    for(let k=0;k<3;k++){ c.strokeStyle = `rgba(200,235,255,${.25 - k*.06})`; c.lineWidth = R*.12;
      const w = Math.sin(t*4 + k*2)*R*.6; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + ex*Lt*.5 + tx*w, y + ey*Lt*.5 + ty*w, x + ex*Lt*(.9 - k*.1) + tx*(k - 1)*R*.6, y + ey*Lt*(.9 - k*.1) + ty*(k - 1)*R*.6); c.stroke(); }
    glowAt(c, x, y, R*2.6, [160,215,255], .7);
    c.globalCompositeOperation = 'source-over';
    // nucleo di ghiaccio e roccia
    const ng = c.createRadialGradient(x - ex*R*.25, y - ey*R*.25, 0, x, y, R*.6);
    ng.addColorStop(0, '#ffffff'); ng.addColorStop(.5, '#b9d6ee'); ng.addColorStop(1, '#5d7186');
    c.fillStyle = ng; c.beginPath();
    for(let k=0;k<9;k++){ const a = k/9*TAU, rr = R*.55*(.85 + .15*Math.sin(k*2.7)); k ? c.lineTo(x + Math.cos(a)*rr, y + Math.sin(a)*rr) : c.moveTo(x + Math.cos(a)*rr, y + Math.sin(a)*rr); }
    c.closePath(); c.fill();
    c.globalCompositeOperation = 'lighter'; glowAt(c, x, y, R*.7, [230,245,255], .8);
  } else if(id==='satellite'){
    drawSatType(c, {type:'classic', a:ang, v:dir, rot:t, phase:'idle'}, x, y, R/16, t, ang + Math.PI, dpr);
  }
  c.restore();
}

function admRender(){
  $('admCoins').value = save.coins;
  $('admNoclip').checked = !!(ADM.noclip && !VS.on);
  $('admLvl').value = ADM.startLvl;
  const g = $('admSkins'); g.innerHTML = '';
  SKINS.forEach(sk => {
    const b = document.createElement('button'); b.className = 'skin' + (ADM.skin===sk.id ? ' on' : '');
    let k;
    if(sk.id==='planet'){ const p = byId(save.sel) || PLANETS[0]; k = document.createElement('img'); k.src = icons[p.id]; k.className = 'pi'; }
    else { const kv = document.createElement('canvas'); kv.width = kv.height = 128; const kc = kv.getContext('2d'); kc.scale(2, 2);
      drawSkin(kc, sk.id, sk.id==='comet' ? 22 : 32, sk.id==='comet' ? 42 : 32, sk.id==='galaxy' ? 10 : sk.id==='sun' ? 11 : sk.id==='blackhole' ? 10 : 13, 1.2, -.6, 2, 1);
      k = document.createElement('img'); k.src = kv.toDataURL(); k.className = 'ci'; }
    b.appendChild(k); b.insertAdjacentHTML('beforeend', `<span>${sk.name}</span>`);
    b.onclick = () => { ADM.skin = sk.id; admSave(); admRender(); beep(660, .08, 'triangle', .06, 220); };
    g.appendChild(b);
  });
}
function openAdmin(from){
  audio(); admFrom = from;
  if(admOK){ admRender(); show('admin'); return; }
  $('admCode').value = ''; $('admErr').innerHTML = '&nbsp;'; show('adminLock');
  setTimeout(() => $('admCode').focus(), 60);
}
function tryCode(){
  if($('admCode').value.trim().toLowerCase() === ADMIN_CODE){
    admOK = true; beep(520, .1, 'triangle', .07, 300); setTimeout(() => beep(880, .14, 'triangle', .07, 300), 90);
    admRender(); show('admin');
  } else {
    $('admErr').textContent = 'Wrong code'; beep(160, .25, 'sawtooth', .06, -60);
    const c = $('admLockCard'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
  }
}
function closeAdmin(){ if(admFrom==='paused') show('paused'); else toMenu(); }
function setCoins(v){ save.coins = Math.max(0, Math.min(999999999, Math.floor(+v || 0))); persist(); refreshCoins(); $('admCoins').value = save.coins; }

// ---------- atterraggio quando sei Sole, galassia, buco nero, stella, cometa o satellite ----------
Object.assign(LAND, {
  skin_sun:  {name:'The Sun', gas:true, hoverY:.42, sub:'Hovering over a sea of boiling plasma', facts:['Surface 5,500 °C','Gravity 28 g','1.3 million Earths fit inside'],
    sky:['#2a0602','#8a2306','#ff8a2a'], sun:{x:.5,y:-2,r:0,glow:[255,140,40]}, haze:[255,150,60], prom:[255,150,50], embers:[255,190,90],
    layers:[{k:'cloud',col:'#b8330a',top:.5,amp:.07,f:4,sp:5},{k:'cloud',col:'#f06a14',top:.62,amp:.06,f:5,sp:11},{k:'cloud',col:'#ffa733',top:.74,amp:.05,f:6,sp:19},{k:'cloud',col:'#ffe58a',top:.87,amp:.045,f:7,sp:30}]},
  skin_star: {name:'Blue Giant', gas:true, hoverY:.42, sub:'Skimming a star ten times hotter than the Sun', facts:['Surface 20,000 °C','Shines like 10,000 Suns','Lives only a few million years'],
    sky:['#020722','#16359a','#8fb6ff'], sun:{x:.5,y:-2,r:0,glow:[150,190,255]}, haze:[170,200,255], prom:[140,190,255], embers:[200,225,255],
    layers:[{k:'cloud',col:'#2a55d0',top:.5,amp:.07,f:4,sp:6},{k:'cloud',col:'#6a98ff',top:.62,amp:.06,f:5,sp:13},{k:'cloud',col:'#b4cdff',top:.74,amp:.05,f:6,sp:22},{k:'cloud',col:'#f2f6ff',top:.87,amp:.045,f:7,sp:34}]},
  skin_galaxy:{name:'The Galaxy', gas:true, hoverY:.42, sub:'Floating among 200 billion stars', facts:['100,000 light-years across','~200 billion stars','A black hole at the centre'],
    sky:['#020108','#07051a','#120a2c'], stars:900, starCol:true, sun:{x:.5,y:-2,r:0,glow:[0,0,0]}, haze:[60,50,120], bg:'galaxy', layers:[]},
  skin_blackhole:{name:'Black Hole', gas:true, hoverY:.4, stretch:true, sub:'Hovering at the edge of the event horizon', facts:['Not even light escapes','Time runs slower here','Mass of 4 million Suns'],
    sky:['#000000','#020105','#07040c'], stars:700, starCol:true, sun:{x:.5,y:-2,r:0,glow:[0,0,0]}, haze:[60,40,30], bg:'bh', layers:[]},
  skin_comet:{name:'Comet', sub:'Touchdown on a dirty snowball', facts:['Gravity 0.0001 g','Ice, dust and rock','−70 °C'],
    sky:['#000000','#02030a','#080b16'], stars:420, sun:{x:.8,y:.16,r:9,col:[255,255,250],glow:[255,245,225]}, haze:[70,78,95], dust:[205,215,230], bg:'tail', jets:true,
    layers:[{k:'mount',col:'#3b3c43',top:.48,amp:.16,f:3,o:5,sp:2,snow:true,craters:true},{k:'hills',col:'#4b4c55',top:.63,amp:.07,f:5,o:5,sp:5,rocks:true,craters:true},
            {k:'ground',col:'#2f3036',top:.79,amp:.03,f:6,o:5,rocks:true,craters:true,ice:true}]},
  skin_satellite:{name:'Satellite', sub:'Docked on deck, 400 km above the Earth', facts:['Speed 28,000 km/h','One orbit every 90 minutes','16 sunrises a day'],
    sky:['#000000','#01030a','#050b1c'], stars:300, sun:{x:.82,y:.14,r:26,col:[255,255,250],glow:[255,250,235]}, haze:[40,60,100], dust:[190,200,215], bg:'earth',
    layers:[{k:'deck',col:'#8d93a1',top:.79}]},
});
const landKey = () => ADM.skin==='planet' ? planet.id : 'skin_' + ADM.skin;

// ponte metallico del satellite (piattaforma piatta in prospettiva)
function buildDeck(Ld, i, n, sc, seed, LW, cvs, c, prof){
  const top = H*Ld.top, rnd = mkRng(seed + 99);
  for(let x=0;x<=LW+1;x++) prof[x] = top;
  const g = c.createLinearGradient(0, top, 0, H);
  g.addColorStop(0, '#c9ced8'); g.addColorStop(.25, '#8a909e'); g.addColorStop(1, '#2a2e38');
  c.fillStyle = g; c.fillRect(0, top, LW, H - top);
  // pannelli in prospettiva con toni alternati
  const vx = W/2, vy = top - H*.5, rows = 7, cols = 14;
  const rowY = k => top + (H - top)*Math.pow(k/rows, 1.7);
  for(let r=0;r<rows;r++) for(let q=-cols;q<cols;q++){
    const y0 = rowY(r), y1 = rowY(r+1), xAt = (qq, y) => vx + (qq*70*S)*((y - vy)/(top - vy));
    c.fillStyle = (r + q) % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)';
    c.beginPath(); c.moveTo(xAt(q, y0), y0); c.lineTo(xAt(q+1, y0), y0); c.lineTo(xAt(q+1, y1), y1); c.lineTo(xAt(q, y1), y1); c.closePath(); c.fill();
  }
  c.strokeStyle = 'rgba(30,34,44,.55)'; c.lineWidth = 1;
  for(let r=1;r<=rows;r++){ const y = rowY(r); c.beginPath(); c.moveTo(0, y); c.lineTo(LW, y); c.stroke(); }
  for(let q=-cols;q<=cols;q++){ c.beginPath(); c.moveTo(vx + q*70*S, top); c.lineTo(vx + q*70*S*((H - vy)/(top - vy)), H); c.stroke(); }
  // rivetti
  for(let j=0;j<160;j++){ const y = top + Math.pow(rnd(), 1.5)*(H - top), x = rnd()*LW, s = (.6 + (y - top)/(H - top)*1.8)*S;
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x, y, s, s); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x + s*.6, y + s*.6, s*.7, s*.7); }
  // bordo in foglio d'oro e luci
  mli(c, rnd, 0, top, LW, 7*S, 'gold');
  c.fillStyle = '#e9ecf2'; c.fillRect(0, top - 1.5*S, LW, 1.5*S);
  // piazzola d'atterraggio con strisce di pericolo
  const pcx = W/2, pcy = top + 10*S, prx = 70*S, pry = 13*S;
  c.save(); c.beginPath(); c.ellipse(pcx, pcy, prx, pry, 0, 0, TAU); c.ellipse(pcx, pcy, prx*.78, pry*.78, 0, 0, TAU); c.clip('evenodd');
  for(let k=-12;k<12;k++){ c.fillStyle = k%2 ? '#f2c230' : '#1a1c22'; c.beginPath(); c.moveTo(pcx + k*12*S, pcy - pry); c.lineTo(pcx + (k+1)*12*S, pcy - pry); c.lineTo(pcx + (k+1)*12*S - 10*S, pcy + pry); c.lineTo(pcx + k*12*S - 10*S, pcy + pry); c.fill(); }
  c.restore();
  c.fillStyle = 'rgba(255,255,255,.55)'; c.font = `800 ${Math.round(11*S)}px Orbitron, sans-serif`; c.textAlign = 'center';
  c.save(); c.translate(pcx, pcy + 1*S); c.scale(1, .35); c.fillText('H', 0, 4*S); c.restore();
  return {cvs, LW, sp:0, depth:0, prof, kind:'deck'};
}

function drawSkinBg(c, S2, camK){
  const sc = S2.sc, cam = camK*H*.15;
  if(sc.prom){
    // protuberanze: archi di plasma che si alzano dall'orizzonte
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for(let k=0;k<5;k++){
      const x0 = W*(.05 + k*.21) + Math.sin(time*.2 + k)*30*S, w = (90 + (k*37)%80)*S, h = H*(.22 + .1*Math.sin(time*.45 + k*1.7)), base = H*.56 + cam;
      for(const [lw, a] of [[22, .12], [11, .3], [4, .8]]){
        c.strokeStyle = rgbs(lw < 6 ? mix3(sc.prom, [255,255,255], .5) : sc.prom, a); c.lineWidth = lw*S;
        c.beginPath(); c.moveTo(x0, base); c.bezierCurveTo(x0 - w*.2, base - h*1.3, x0 + w*1.2, base - h*1.3, x0 + w, base); c.stroke();
      }
    }
    glowAt(c, W/2, H*.75 + cam, Math.max(W, H)*.7, sc.prom, .35);
    c.restore();
  }
  if(sc.bg==='galaxy'){
    c.save(); c.globalCompositeOperation = 'lighter';
    const rnd = mkRng(31);
    for(let k=0;k<7;k++) glowAt(c, rnd()*W, rnd()*H, (120 + rnd()*200)*S, [[255,110,190],[110,140,255],[160,110,255]][k%3], .12);
    c.restore();
    drawSkin(c, 'galaxy', W*.5, H*.72 + cam, Math.min(W, H)*.19, time*.15, 0, 1, 1);
  }
  if(sc.bg==='bh'){
    const R = Math.min(W, H)*.15, bx = W*.5, by = H*.76 + cam;
    // stelle deviate dalla lente gravitazionale: un anello di luce attorno al buco
    c.save(); c.globalCompositeOperation = 'lighter';
    const rnd = mkRng(77);
    for(let k=0;k<220;k++){ const a = rnd()*TAU + time*.03, d = R*(1.25 + Math.pow(rnd(), 3)*1.6);
      c.fillStyle = `rgba(255,240,225,${.25 + rnd()*.6})`; c.fillRect(bx + Math.cos(a)*d*1.7, by + Math.sin(a)*d, 1.2*S, 1.2*S); }
    c.restore();
    drawSkin(c, 'blackhole', bx, by, R, time*.5, 0, 1, 1);
  }
  if(sc.bg==='tail'){
    // la chioma e la coda della cometa che riempiono il cielo
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createLinearGradient(W*.8, H*.15, W*.05, H*.6);
    g.addColorStop(0, 'rgba(150,200,255,.0)'); g.addColorStop(.3, 'rgba(120,180,255,.16)'); g.addColorStop(1, 'rgba(80,140,255,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(W*.85, H*.08); c.lineTo(-W*.1, H*.3); c.lineTo(-W*.1, H*.75); c.lineTo(W*.9, H*.22); c.fill();
    glowAt(c, W*.55, H*.75 + cam, Math.max(W, H)*.5, [150,200,255], .12);
    c.restore();
  }
  if(sc.bg==='earth'){
    // la Terra sotto il satellite, con atmosfera e nuvole
    const er = W*1.3, ecx = W*.42, ecy = H*.5 + er + cam*.4;
    c.save();
    const eg = c.createRadialGradient(ecx - er*.1, ecy - er*.95, er*.05, ecx, ecy, er);
    eg.addColorStop(0, '#5fa8f0'); eg.addColorStop(.55, '#1d5fb8'); eg.addColorStop(1, '#0a2050');
    c.fillStyle = eg; c.beginPath(); c.arc(ecx, ecy, er, 0, TAU); c.fill();
    c.beginPath(); c.arc(ecx, ecy, er, 0, TAU); c.clip();
    const rnd = mkRng(12);
    for(let k=0;k<26;k++){ const a = -Math.PI/2 + (rnd() - .5)*1.3 + time*.004, d = er*(.9 + rnd()*.1), x = ecx + Math.cos(a)*d, y = ecy + Math.sin(a)*d;
      c.fillStyle = `rgba(255,255,255,${.25 + rnd()*.4})`; c.beginPath(); c.ellipse(x, y, (30 + rnd()*90)*S, (4 + rnd()*10)*S, a + Math.PI/2, 0, TAU); c.fill(); }
    for(let k=0;k<6;k++){ const a = -Math.PI/2 + (rnd() - .5)*1.2 + time*.004, x = ecx + Math.cos(a)*er*.96, y = ecy + Math.sin(a)*er*.96;
      c.fillStyle = 'rgba(70,140,60,.55)'; c.beginPath(); c.ellipse(x, y, (40 + rnd()*80)*S, (10 + rnd()*14)*S, a + Math.PI/2, 0, TAU); c.fill(); }
    c.restore();
    c.save(); c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(110,180,255,.55)'; c.lineWidth = 6*S; c.beginPath(); c.arc(ecx, ecy, er + 2*S, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(110,180,255,.18)'; c.lineWidth = 26*S; c.beginPath(); c.arc(ecx, ecy, er + 10*S, 0, TAU); c.stroke();
    c.restore();
    // ali solari e traliccio del satellite
    const rk = mkRng(6), sc2 = S*2.2;
    for(const [ox, flip] of [[W*.02, 1], [W*.98, -1]]){
      c.save(); c.translate(ox, H*.5 + cam*.7); c.scale(sc2*flip, sc2);
      truss(c, 0, 60, 0, 3);
      solarPanel(c, rk, 6, -26, 22, 23, 4, 4, 'blue'); solarPanel(c, rk, 6, 3, 22, 23, 4, 4, 'blue');
      solarPanel(c, rk, 32, -26, 22, 23, 4, 4, 'blue'); solarPanel(c, rk, 32, 3, 22, 23, 4, 4, 'blue');
      c.restore();
    }
    c.save(); c.translate(W*.83, H*.62 + cam); c.scale(sc2*1.4, sc2*1.4); dish(c, 0, 0, 9, -.3); c.restore();
  }
}
function updateJets(S2, dt){
  if(!S2.sc.jets) return;
  if(!S2.jets){ S2.jets = []; S2.vents = [W*.18, W*.32, W*.71, W*.86].map(x => ({x, y:H*(.6 + Math.random()*.06)})); }
  for(const v of S2.vents) if(Math.random() < dt*30){
    S2.jets.push({x:v.x + rand(-3, 3)*S, y:v.y, vx:rand(-10, 10)*S, vy:-rand(40, 110)*S, life:rand(1.5, 3), max:3, r:rand(2, 5)*S}); }
  for(const j of S2.jets){ j.x += j.vx*dt; j.y += j.vy*dt; j.r += 6*S*dt; j.life -= dt; }
  S2.jets = S2.jets.filter(j => j.life > 0);
}
function drawJets(c, S2, dy){
  if(!S2.jets) return;
  c.save(); c.globalCompositeOperation = 'lighter';
  for(const j of S2.jets){ c.fillStyle = `rgba(200,225,255,${j.life/j.max*.25})`; c.beginPath(); c.arc(j.x, j.y + dy*.6, j.r, 0, TAU); c.fill(); }
  c.restore();
}
function updateEmbers(S2, dt){
  const col = S2.sc.embers; if(!col) return;
  S2.emb = S2.emb || [];
  if(Math.random() < dt*40) S2.emb.push({x:rand(0, W), y:H + 10, vx:rand(-20, 20)*S, vy:-rand(60, 180)*S, life:rand(2, 4), max:4, r:rand(1, 3)*S});
  for(const e of S2.emb){ e.x += e.vx*dt; e.y += e.vy*dt; e.life -= dt; }
  S2.emb = S2.emb.filter(e => e.life > 0);
}
function drawEmbers(c, S2){
  if(!S2.emb) return;
  c.save(); c.globalCompositeOperation = 'lighter';
  for(const e of S2.emb){ c.fillStyle = rgbs(S2.sc.embers, e.life/e.max); c.beginPath(); c.arc(e.x, e.y, e.r, 0, TAU); c.fill(); }
  c.restore();
}

// ---------- ciclo ----------
let last = performance.now(), frameDt = 0;
function loop(now){
  if(G.fps && now - last < 1000/G.fps - 3){ requestAnimationFrame(loop); return; } // Super Low: massimo 30 fps
  const dt = Math.min(.033, (now-last)/1000); last = now; frameDt = state==='pause' ? 0 : dt; trackQuality(dt);
  syncLandUI();
  if(state==='land'){ landUpdate(dt); if(LS) drawLand(); else draw(); requestAnimationFrame(loop); return; }
  if(state!=='pause'){ if(state==='menu'||state==='over'||state==='shop') time += dt; update(dt); }
  draw();
  requestAnimationFrame(loop);
}

// ---------- avversario: pilota automatico ----------
// Guida con le stesse azioni del giocatore (cambia anello, inverti), con riflessi umani e momenti di distrazione.
// Prevede il futuro vicino (~1,3 s) di pianeta, satelliti, meteore e raggi laser con le regole del gioco, poi sceglie l'azione piu' sicura.
const BP = {t:0, lag:0, act:null, sk:null, lapse:0};
const botSkill = () => ({react: rand(.17,.32), slip: rand(.02,.045), margin: rand(5,10), greed: rand(.7,1.2), look: rand(.85,1.15)});
const STAR_W = {normal:1, big:3, blue:2, shield:2.5, slow:1.5, rainbow:5, magnet:2, nova:3};
function botEval(plan, sk){
  const T = 1.3*sk.look, dts = .05, k = slowT > 0 ? .4 : 1;
  const ring = Math.max(0, Math.min(2, P.ring + (plan.dr || 0))), dir = plan.rev ? -P.dir : P.dir, marginPx = sk.margin*S;
  let cost = (plan.dr ? .4 : 0) + (plan.rev ? .25 : 0), reward = 0, shielded = shieldT > 0, hitCost = 0;
  const near = new Map(), got = new Set();
  for(let t = dts; t <= T; t += dts){
    const ap = P.a + dir*L.pSpeed*t, rp = radii[ring] + (P.r - radii[ring])*Math.exp(-10*t);
    const px = cx + Math.cos(ap)*rp, py = cy + Math.sin(ap)*rp, safe = t < invuln;
    const risk = (key, clear) => {
      if(safe) return;
      if(clear < 0){ if(shielded){ shielded = false; hitCost += 40; } else hitCost = Math.max(hitCost, 1000 - t*200); }
      else if(clear < marginPx){ const p = 3*(1 - clear/marginPx); if(p > (near.get(key) || 0)) near.set(key, p); }
    };
    for(const s of sats){
      const age = s.age + t*k; if(age < 1 || s.life - age < .4) continue;
      const hit = SATT[s.type].hit*S, sa = s.a + s.v*t*k, rate = s.type==='hopper' ? 5 : 2.2;
      let rs;
      if(s.type==='hopper'){
        const th = s.hopT/k;
        if(t < th) rs = [radii[s.ring] + (s.r - radii[s.ring])*Math.exp(-rate*t)];
        else { const rH = radii[s.ring] + (s.r - radii[s.ring])*Math.exp(-rate*th); rs = (s.ring===1 ? [0,2] : [1]).map(g => radii[g] + (rH - radii[g])*Math.exp(-rate*(t-th))); }
      } else if(s.type==='hunter'){
        const th = s.huntT/k;
        if(t < th) rs = [radii[s.ring] + (s.r - radii[s.ring])*Math.exp(-rate*t)];
        else { const rH = radii[s.ring] + (s.r - radii[s.ring])*Math.exp(-rate*th); rs = [radii[ring] + (rH - radii[ring])*Math.exp(-rate*(t-th))]; }
      } else rs = [radii[s.ring] + (s.r - radii[s.ring])*Math.exp(-rate*t)];
      for(const r of rs) risk(s, Math.hypot(cx + Math.cos(sa)*r - px, cy + Math.sin(sa)*r - py) - hit);
      if(s.type==='laser'){ // raggio: carica 1,1 s, poi spara per 0,45 s lungo l'angolo del satellite
        const gate = Math.max(0, (1 - s.age)/k);
        let t0, t1;
        if(s.phase==='fire'){ t0 = 0; t1 = gate + s.lz/k; }
        else { t0 = gate + s.lz/k + (s.phase==='idle' ? 1.1/k : 0); t1 = t0 + .45/k; }
        if(t >= t0 - .15 && t <= t1 + .1) risk(s.type+s.a, Math.abs(angDiff(ap, sa))*rp - 9*S);
      }
    }
    for(const m of meteors){
      if(m.dead) continue;
      const tm = t - Math.max(0, m.warn); if(tm <= 0) continue;
      risk(m, Math.hypot(m.x + m.vx*k*tm - px, m.y + m.vy*k*tm - py) - (m.R*.85 + 10*S));
    }
    for(const st of stars){
      if(got.has(st) || st.free || st.age + t >= st.life) continue;
      const a = st.a + st.v*t, TT = ST[st.type];
      if(Math.hypot(cx + Math.cos(a)*radii[st.ring] - px, cy + Math.sin(a)*radii[st.ring] - py) < (TT.R + 11)*S){
        got.add(st); reward += (STAR_W[st.type] || TT.pts)*(1 - .3*t/T)*sk.greed;
      }
    }
  }
  let nearCost = 0; for(const v of near.values()) nearCost += v;
  return reward - cost - hitCost - nearCost;
}
function pilot(dt){
  if(state !== 'play' || nova || BP.off) return;
  if(BP.act){ BP.lag -= dt; if(BP.lag <= 0){ const f = BP.act; BP.act = null; f(); } }
  BP.t -= dt; if(BP.t > 0) return;
  const sk = BP.sk; BP.t = sk.react*rand(.8,1.3);
  if(BP.lapse > 0){ BP.lapse -= BP.t; return; }
  if(Math.random() < sk.slip*(1 + .1*lvl)){ BP.lapse = rand(.25,.5); return; } // distrazione: salta qualche decisione
  const plans = [{}, {rev:true}];
  for(const dr of [-1, 1]) if(P.ring + dr >= 0 && P.ring + dr <= 2){ plans.push({dr}); plans.push({dr, rev:true}); }
  let best = plans[0], bs = -1e9;
  for(const p of plans){ const v = botEval(p, sk); if(v > bs + 1e-6){ bs = v; best = p; } }
  if(best.dr || best.rev){ BP.lag = rand(.04,.12); BP.act = () => { if(best.dr) changeRing(best.dr); if(best.rev) reverse(); }; }
}
function botNew(planetId){
  save.sel = planetId || PLANETS[Math.floor(rand(0, PLANETS.length))].id;
  reset(); BP.sk = botSkill(); BP.t = .6; BP.act = null; BP.lapse = 0; state = 'play'; show(null);
}
function botStep(dt, doDraw, sc){
  if(sc && Math.abs(sc - botScale) > .001){ botScale = sc; resize(); }
  dt = Math.min(Math.max(dt || 0, 0), .033);
  pilot(dt); update(dt); if(doDraw) draw();
  parent.postMessage({t:'state', lvl, progress: L ? lvlPts / L.target : 0, dead: state==='dying' || state==='over', score}, '*');
}
if(BOT){
  botNew(BOT_Q.get('planet'));
  window.__bot = { // solo per prove automatiche
    newGame: botNew, setPilot(on){ BP.off = !on; },
    run(sec){ let t = 0; while(t < sec && state === 'play'){ pilot(1/60); update(1/60); t += 1/60; } return {t, lvl, dead: state !== 'play', score}; } };
  if(parent !== window) parent.postMessage({t:'ready'}, '*');
} else {
  applyLang(); reset(); refreshMenu(); refreshCalBadge(); show("menu");
  if(INVITE){ vsLobby(); } // link di sfida: lobby subito
  else if(!BOT && !calState().claimed){ renderCal(); state='shop'; show('calendar'); } // premio del giorno: si apre da solo
  requestAnimationFrame(loop);
}
})();
