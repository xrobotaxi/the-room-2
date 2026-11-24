// Tesseract Station pictures: wall tiles, backgrounds, the pilot, the machines and the guardian. Everything is drawn with canvas paths; nothing to download.
export const SS = 2; // sprite super-sampling
const TAU = Math.PI * 2;
const mkc = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0); };
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

export const THEMES = [
  { name: 'DOCKING RING', base: ['#454f63', '#2c3445'], hi: '#a9bfdc', accent: '#ffb347', back: ['#0b1019', '#141b28'], ambient: [86, 98, 128], key: '#ffb347', crack: '#ffb060' },
  { name: 'TIDAL WING', base: ['#2c4f5b', '#193540'], hi: '#8fe0f2', accent: '#4de2ff', back: ['#061418', '#0b222b'], ambient: [70, 104, 124], key: '#4de2ff', crack: '#7ff0ff' },
  { name: 'THE TESSERACT', base: ['#3b2f58', '#251c3d'], hi: '#c3adff', accent: '#ffd36e', back: ['#09061a', '#140e28'], ambient: [92, 74, 130], key: '#c08cff', crack: '#ffd36e' },
];

const cache = {};
// ---------- tiles ----------
export function tileSprite(th, mask, v) {
  const key = th + '/' + mask + '/' + v; if (cache[key]) return cache[key];
  const T = THEMES[th], cv = mkc(32 * SS, 32 * SS), c = cv.getContext('2d'); c.scale(SS, SS);
  const gr = c.createLinearGradient(0, 0, 0, 32); gr.addColorStop(0, T.base[0]); gr.addColorStop(1, T.base[1]); c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
  c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(2, 2, 28, 12); c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(2, 18, 28, 12);
  c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 1; c.strokeRect(.5, .5, 31, 31);
  c.strokeStyle = 'rgba(255,255,255,.06)'; c.strokeRect(1.5, 1.5, 29, 29);
  if (v === 1) { c.fillStyle = 'rgba(0,0,0,.45)'; for (const [x, y] of [[5, 5], [27, 5], [5, 27], [27, 27]]) { c.beginPath(); c.arc(x, y, 1.6, 0, TAU); c.fill(); c.fillStyle = 'rgba(255,255,255,.22)'; c.beginPath(); c.arc(x - .5, y - .5, .8, 0, TAU); c.fill(); c.fillStyle = 'rgba(0,0,0,.45)'; } }
  if (v === 2) { c.save(); c.beginPath(); c.rect(2, 22, 28, 7); c.clip(); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(2, 22, 28, 7); c.fillStyle = T.accent; c.globalAlpha = .28; for (let x = -8; x < 36; x += 8) { c.beginPath(); c.moveTo(x, 29); c.lineTo(x + 4, 29); c.lineTo(x + 10, 22); c.lineTo(x + 6, 22); c.fill(); } c.restore(); }
  if (v === 3) { c.fillStyle = 'rgba(0,0,0,.5)'; for (let y = 8; y < 26; y += 4) c.fillRect(7, y, 18, 2); c.fillStyle = 'rgba(255,255,255,.06)'; for (let y = 10; y < 26; y += 4) c.fillRect(7, y, 18, 1); }
  if (v === 4) { c.strokeStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.moveTo(16, 2); c.lineTo(16, 30); c.moveTo(2, 16); c.lineTo(30, 16); c.stroke(); }
  if (mask & 1) { const g2 = c.createLinearGradient(0, 0, 0, 7); g2.addColorStop(0, 'rgba(255,255,255,.28)'); g2.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g2; c.fillRect(0, 0, 32, 7); c.fillStyle = T.hi; c.globalAlpha = .75; c.fillRect(0, 0, 32, 1.6); c.globalAlpha = 1; if (v === 0) { c.fillStyle = T.accent; c.globalAlpha = .5; c.fillRect(7, 2.4, 9, 1); c.globalAlpha = 1; } }
  if (mask & 8) { c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(0, 0, 2, 32); }
  if (mask & 2) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(30, 0, 2, 32); }
  if (mask & 4) { const g3 = c.createLinearGradient(0, 24, 0, 32); g3.addColorStop(0, 'rgba(0,0,0,0)'); g3.addColorStop(1, 'rgba(0,0,0,.55)'); c.fillStyle = g3; c.fillRect(0, 24, 32, 8); }
  return (cache[key] = cv);
}
export function blockSprite(th, kind) { // 'B' cracked, 'S' looks like wall with a hair line
  const key = 'blk' + th + kind; if (cache[key]) return cache[key];
  const T = THEMES[th], base = tileSprite(th, 0, 4), cv = mkc(32 * SS, 32 * SS), c = cv.getContext('2d'); c.drawImage(base, 0, 0); c.scale(SS, SS);
  if (kind === 'B') {
    c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(1, 1, 30, 30);
    c.strokeStyle = 'rgba(0,0,0,.8)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(4, 6); c.lineTo(12, 13); c.lineTo(9, 20); c.lineTo(18, 27); c.moveTo(12, 13); c.lineTo(22, 10); c.lineTo(28, 17); c.moveTo(18, 27); c.lineTo(26, 24); c.stroke();
    c.strokeStyle = T.crack; c.globalAlpha = .7; c.lineWidth = .8; c.stroke(); c.globalAlpha = 1;
    c.fillStyle = T.crack; c.globalAlpha = .18; c.fillRect(0, 0, 32, 32); c.globalAlpha = 1;
  } else {
    c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(19, 4); c.lineTo(17, 11); c.lineTo(21, 16); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.moveTo(20, 4); c.lineTo(18, 11); c.lineTo(22, 16); c.stroke();
  }
  return (cache[key] = cv);
}
export function backSprite(th, v) {
  const key = 'bk' + th + '/' + v; if (cache[key]) return cache[key];
  const T = THEMES[th], cv = mkc(32 * SS, 32 * SS), c = cv.getContext('2d'); c.scale(SS, SS);
  const gr = c.createLinearGradient(0, 0, 0, 32); gr.addColorStop(0, T.back[1]); gr.addColorStop(1, T.back[0]); c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
  c.strokeStyle = 'rgba(255,255,255,.045)'; c.lineWidth = 1; c.strokeRect(.5, .5, 31, 31); c.strokeStyle = 'rgba(0,0,0,.35)'; c.strokeRect(2.5, 2.5, 27, 27);
  if (v === 1) { const pg = c.createLinearGradient(8, 0, 14, 0); pg.addColorStop(0, 'rgba(255,255,255,.02)'); pg.addColorStop(.35, 'rgba(255,255,255,.18)'); pg.addColorStop(1, 'rgba(0,0,0,.4)'); c.fillStyle = pg; c.fillRect(8, 0, 6, 32); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(7, 8, 8, 2); c.fillRect(7, 22, 8, 2); }
  if (v === 2) { c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(0, 20); c.quadraticCurveTo(16, 28, 32, 18); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1; c.stroke(); }
  if (v === 3) { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(6, 7, 20, 14); c.strokeStyle = 'rgba(255,255,255,.07)'; c.strokeRect(6.5, 7.5, 19, 13); c.fillStyle = T.accent; c.globalAlpha = .35; c.fillRect(9, 10, 2, 2); c.globalAlpha = .18; c.fillRect(13, 10, 2, 2); c.fillRect(17, 10, 2, 2); c.globalAlpha = 1; }
  return (cache[key] = cv);
}

// ---------- backgrounds ----------
function holeLayer(w, h, cx, cy, R, tilt = -0.16) { // a black hole with a glowing disk and lensed arcs, drawn once
  const cv = mkc(w, h), c = cv.getContext('2d');
  let g = c.createRadialGradient(cx, cy, R * .5, cx, cy, R * 4.2); g.addColorStop(0, 'rgba(255,170,90,.38)'); g.addColorStop(.35, 'rgba(255,120,60,.12)'); g.addColorStop(1, 'rgba(255,100,40,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.save(); c.translate(cx, cy); c.rotate(tilt);
  const disk = (front) => { // the disk plane, seen almost edge-on
    c.save(); c.beginPath(); if (front) c.rect(-R * 4, 0, R * 8, R * 2); else c.rect(-R * 4, -R * 2, R * 8, R * 2); c.clip();
    for (let i = 0; i < 28; i++) { const k = i / 27, rx = R * (1.15 + k * 2.6), ry = R * (.1 + k * .2), a = (1 - k) * .55 + .06; const col = k < .25 ? '255,247,225' : k < .55 ? '255,200,120' : '255,130,60'; c.strokeStyle = `rgba(${col},${a})`; c.lineWidth = R * .07 + 1; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.stroke(); }
    c.restore();
  };
  disk(false);
  c.restore(); c.save(); c.translate(cx, cy);
  // the lensed image of the far side of the disk, bent over the top and under the bottom
  for (let i = 0; i < 12; i++) { const k = i / 11, rr = R * (1.02 + k * .32); c.strokeStyle = `rgba(255,${210 - k * 80},${150 - k * 90},${.5 * (1 - k) + .05})`; c.lineWidth = R * .05 + .6; c.beginPath(); c.arc(0, 0, rr, Math.PI * 1.02, Math.PI * 1.98); c.stroke(); c.beginPath(); c.arc(0, 0, rr * .98, Math.PI * .1, Math.PI * .9); c.stroke(); }
  c.fillStyle = '#000'; c.shadowColor = '#fff6d8'; c.shadowBlur = R * .25; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill(); c.shadowBlur = 0;
  c.strokeStyle = 'rgba(255,240,210,.85)'; c.lineWidth = Math.max(1.5, R * .03); c.beginPath(); c.arc(0, 0, R * 1.005, 0, TAU); c.stroke();
  c.restore(); c.save(); c.translate(cx, cy); c.rotate(tilt); disk(true); c.restore();
  return cv;
}
function starLayer(w, h, n, seed, tint) {
  const cv = mkc(w, h), c = cv.getContext('2d'), r = rnd(seed);
  for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, s = r(), a = .25 + r() * .75; const col = tint[Math.floor(r() * tint.length)]; c.fillStyle = col; c.globalAlpha = a; c.beginPath(); c.arc(x, y, .4 + s * s * 1.4, 0, TAU); c.fill(); if (s > .93) { c.globalAlpha = a * .35; c.fillRect(x - 5, y - .4, 10, .8); c.fillRect(x - .4, y - 5, .8, 10); } }
  c.globalAlpha = 1; return cv;
}
export function makeBackdrop(th) {
  const W = 960, H = 540;
  if (th === 0) {
    const sky = mkc(W + 220, H + 160), c = sky.getContext('2d'); const g = c.createLinearGradient(0, 0, 0, sky.height); g.addColorStop(0, '#02030a'); g.addColorStop(1, '#0a1226'); c.fillStyle = g; c.fillRect(0, 0, sky.width, sky.height);
    for (const [x, y, r, col] of [[200, 300, 280, '60,40,120'], [800, 120, 220, '30,70,130'], [500, 520, 300, '90,40,90']]) { const n = c.createRadialGradient(x, y, 0, x, y, r); n.addColorStop(0, `rgba(${col},.22)`); n.addColorStop(1, `rgba(${col},0)`); c.fillStyle = n; c.fillRect(0, 0, sky.width, sky.height); }
    const hole = holeLayer(sky.width, sky.height, 760, 230, 74), far = starLayer(sky.width, sky.height, 260, 11, ['#fff', '#cfe0ff', '#ffe6c8']), near = starLayer(sky.width, sky.height, 80, 12, ['#fff', '#bcd4ff']);
    const girders = mkc(sky.width + 400, sky.height), gc = girders.getContext('2d'); gc.fillStyle = '#05070d'; gc.strokeStyle = '#05070d';
    for (let i = 0; i < 7; i++) { const x = i * 190 + 30, w = 26 + (i * 37) % 30; gc.fillRect(x, 0, w, girders.height); gc.fillRect(x - 40, 120 + (i * 53) % 260, w + 140, 14); gc.fillStyle = 'rgba(255,190,110,.5)'; for (let k = 0; k < 6; k++) if ((i + k) % 3) gc.fillRect(x + 6, 40 + k * 90, 3, 5); gc.fillStyle = '#05070d'; }
    return { draw(g2, cx, cy, t) { g2.drawImage(sky, -cx * .02 - 20, -cy * .02 - 10); g2.globalAlpha = .9; g2.drawImage(far, -cx * .05 - 10, -cy * .05 - 10); g2.drawImage(hole, -cx * .035 - 20, -cy * .035 - 10); g2.drawImage(near, -cx * .09 - 10, -cy * .09 - 10); g2.globalAlpha = 1; g2.globalAlpha = .55; g2.drawImage(girders, -((cx * .16) % 190) - 60, -cy * .06, girders.width, girders.height); g2.globalAlpha = 1; const tw = Math.sin(t * 2.3) * .5 + .5; g2.fillStyle = `rgba(255,170,90,${.04 + tw * .03})`; g2.fillRect(0, 0, W, H); } };
  }
  if (th === 1) {
    const sky = mkc(W + 220, H + 160), c = sky.getContext('2d'); const g = c.createLinearGradient(0, 0, 0, sky.height); g.addColorStop(0, '#050c1c'); g.addColorStop(.45, '#16324c'); g.addColorStop(.7, '#4b86a0'); g.addColorStop(1, '#9fd0d8'); c.fillStyle = g; c.fillRect(0, 0, sky.width, sky.height);
    const hole = holeLayer(sky.width, sky.height, 250, 150, 52, -0.1), stars = starLayer(sky.width, 330, 160, 21, ['#fff', '#cfe9ff']);
    return { draw(g2, cx, cy, t) {
      g2.drawImage(sky, -cx * .02 - 20, -cy * .02 - 10); g2.globalAlpha = .8; g2.drawImage(stars, -cx * .04, -cy * .03); g2.globalAlpha = 1; g2.drawImage(hole, -cx * .03 - 20, -cy * .03 - 10);
      const layers = [[330, '#1d4d62', 70, .0016, .12, .22], [392, '#133a4d', 90, .0011, .22, .3], [455, '#0a2634', 110, .0008, .34, .42]];
      for (const [base, col, amp, f, par, sp] of layers) {
        g2.fillStyle = col; g2.beginPath(); g2.moveTo(0, H + 40); const off = cx * par;
        for (let x = 0; x <= W + 12; x += 12) { const wx = x + off; const y = base - cy * par * .4 + Math.sin(wx * f * 6.28 + t * sp) * amp * .5 + Math.sin(wx * f * 14 + t * sp * 1.7) * amp * .18 + Math.max(0, Math.sin(wx * f * 3.1 - t * sp * .6)) * amp * .7; g2.lineTo(x, y); }
        g2.lineTo(W + 12, H + 40); g2.closePath(); g2.fill();
        g2.strokeStyle = 'rgba(220,245,255,.2)'; g2.lineWidth = 1.5; g2.beginPath(); for (let x = 0; x <= W + 12; x += 12) { const wx = x + off; const y = base - cy * par * .4 + Math.sin(wx * f * 6.28 + t * sp) * amp * .5 + Math.sin(wx * f * 14 + t * sp * 1.7) * amp * .18 + Math.max(0, Math.sin(wx * f * 3.1 - t * sp * .6)) * amp * .7; if (x) g2.lineTo(x, y); else g2.moveTo(x, y); } g2.stroke();
      }
      const mist = g2.createLinearGradient(0, 300, 0, 470); mist.addColorStop(0, 'rgba(160,215,225,0)'); mist.addColorStop(1, 'rgba(120,190,205,.22)'); g2.fillStyle = mist; g2.fillRect(0, 300, W, 240);
    } };
  }
  const dust = starLayer(W + 200, H + 120, 140, 31, ['#fff', '#d8c8ff', '#ffe6a0']);
  const r = rnd(77), threads = Array.from({ length: 46 }, () => ({ x: r() * 1400, w: .6 + r() * 1.6, a: .08 + r() * .25, par: .1 + r() * .35, col: r() > .6 ? '255,214,120' : '170,140,255', ph: r() * 6 }));
  return { draw(g2, cx, cy, t) {
    const g = g2.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 640); g.addColorStop(0, '#1d1240'); g.addColorStop(.5, '#0d0824'); g.addColorStop(1, '#03020a'); g2.fillStyle = g; g2.fillRect(0, 0, W, H);
    const vx = W / 2 - (cx * .04) % 60 + 0, vy = H / 2 - cy * .03; g2.lineWidth = 1;
    for (let i = 0; i < 14; i++) { const z = ((i + t * .22) % 14) / 14, s = 22 + Math.pow(z, 2.6) * 760, a = Math.sin(z * Math.PI) * .5; g2.strokeStyle = `rgba(190,160,255,${a * .55})`; g2.strokeRect(vx - s, vy - s * .62, s * 2, s * 1.24); g2.strokeStyle = `rgba(255,214,120,${a * .25})`; g2.strokeRect(vx - s * .72, vy - s * .45, s * 1.44, s * .9); }
    g2.strokeStyle = 'rgba(190,160,255,.12)'; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, ex = vx + Math.cos(a) * 900, ey = vy + Math.sin(a) * 700; g2.beginPath(); g2.moveTo(vx + Math.cos(a) * 30, vy + Math.sin(a) * 20); g2.lineTo(ex, ey); g2.stroke(); }
    for (const th2 of threads) { const x = ((th2.x - cx * th2.par) % 1400 + 1400) % 1400 - 220; if (x > W + 40) continue; const a = th2.a * (.6 + .4 * Math.sin(t * .8 + th2.ph)); const lg = g2.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, `rgba(${th2.col},0)`); lg.addColorStop(.5, `rgba(${th2.col},${a})`); lg.addColorStop(1, `rgba(${th2.col},0)`); g2.fillStyle = lg; g2.fillRect(x, 0, th2.w, H); }
    g2.globalAlpha = .8; g2.drawImage(dust, -(cx * .08) % 100 - 20, -cy * .05 - 10); g2.globalAlpha = 1;
  } };
}

// ---------- small helpers ----------
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
export const glowDot = (g, x, y, r, col, a = 1) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(.35, `rgba(${col},${a * .4})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); };

// ---------- the pilot ----------
// p: pilot body; opts: { t, aim: 'side'|'up', fire (0..1 flash), blink (0..1 hurt flicker), morphT (0..1) }
export function drawPilot(g, p, o, emit) {
  const cx = p.x + p.w / 2, fy = p.y + p.h, f = p.face || 1;
  if (o.blink > 0 && Math.floor(o.t * 22) % 2) return;
  g.save(); g.translate(cx, fy); g.scale(f, 1);
  if (p.ball) {
    const R = 12, rot = p.roll * f;
    g.translate(0, -R);
    const mt = o.morphT < 1 ? 0.5 + 0.5 * o.morphT : 1; g.scale(mt, mt);
    const gr = g.createRadialGradient(-4, -5, 1, 0, 0, R + 1); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.35, '#cdd8e6'); gr.addColorStop(1, '#4f6178'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.strokeStyle = 'rgba(30,40,60,.65)'; g.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(0, 0, Math.abs(Math.cos(rot + i * 1.047)) * R, R, 0, 0, TAU); g.stroke(); }
    g.strokeStyle = 'rgba(255,150,60,.95)'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(0, 0, R, 3.5 + Math.abs(Math.sin(rot)) * 2.5, rot * .5, 0, TAU); g.stroke(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, R - .5, Math.PI * 1.05, Math.PI * 1.55); g.stroke();
    g.restore();
    emit?.(() => { glowDot(emitCtx, cx, fy - 12, 26, '255,170,80', .35 + Math.sin(o.t * 6) * .08); });
    return;
  }
  const air = !p.onGround, ph = p.run * 1.0, sw = air ? 0 : Math.sin(ph) * (Math.abs(p.vx) > 8 ? 1 : 0);
  const suit = '#e7ebf1', suit2 = '#aab4c3', dark = '#39424f', orange = '#ff8a3d';
  // back leg, then front leg
  const leg = (a, front) => { g.save(); g.translate(front ? 1 : -1, -15); const ang = air ? (front ? -.55 : .35) : a * .75; g.rotate(ang); g.fillStyle = front ? suit : suit2; rr(g, -3, 0, 6.5, 9, 3); g.fill(); g.translate(0, 8); g.rotate(air ? (front ? .9 : .3) : Math.max(0, -a) * .8); g.fillStyle = front ? suit : suit2; rr(g, -3, 0, 6, 8, 2.5); g.fill(); g.fillStyle = dark; rr(g, -3, 6, 9, 4, 2); g.fill(); g.restore(); };
  leg(-sw, false);
  // backpack
  g.fillStyle = '#58626f'; rr(g, -12, -33, 7, 17, 2.5); g.fill(); g.fillStyle = orange; g.fillRect(-11, -29, 5, 2); g.fillStyle = dark; g.fillRect(-11, -24, 5, 1.2);
  // torso
  const tg = g.createLinearGradient(-8, -34, 8, -14); tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, suit2); g.fillStyle = tg; rr(g, -8, -34, 16, 20, 5); g.fill();
  g.fillStyle = orange; g.fillRect(-8, -22, 16, 2.4); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-8, -19.6, 16, 1);
  g.fillStyle = '#3ad7ff'; g.beginPath(); g.arc(3.5, -28, 1.7, 0, TAU); g.fill();
  // helmet
  const hx = 2.5 + (o.aim === 'up' ? -1 : 0), hy = -38;
  const hg = g.createRadialGradient(hx - 2, hy - 3, 1, hx, hy, 9); hg.addColorStop(0, '#fff'); hg.addColorStop(1, '#b9c3d1'); g.fillStyle = hg; g.beginPath(); g.arc(hx, hy, 8, 0, TAU); g.fill();
  const vg = g.createLinearGradient(hx - 2, hy - 5, hx + 8, hy + 5); vg.addColorStop(0, '#1b2b45'); vg.addColorStop(.5, '#3a77a8'); vg.addColorStop(1, '#ffcf80'); g.fillStyle = vg; g.beginPath(); g.ellipse(hx + 2.6, hy + .2, 5.6, 5.2, 0, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(hx + 1, hy - 2.2, 2.4, 1.1, -.4, 0, TAU); g.fill();
  // front leg
  leg(sw, true);
  // gun arm
  g.save(); g.translate(2, -29); const aimAng = o.aim === 'up' ? -Math.PI / 2 : (air ? -.08 : 0); g.rotate(aimAng);
  g.fillStyle = suit; rr(g, -2.5, -2.8, 11, 5.6, 2.8); g.fill(); g.fillStyle = '#4a5463'; rr(g, 6, -3.4, 12, 6.8, 2.2); g.fill(); g.fillStyle = '#2b323d'; g.fillRect(14, -2, 6, 4); g.fillStyle = orange; g.fillRect(8, -3.4, 2, 6.8);
  g.fillStyle = '#7ff0ff'; g.fillRect(19.5, -1.4, 1.6, 2.8);
  if (o.fire > 0) { emit?.(() => { emitCtx.save(); emitCtx.translate(cx, fy); emitCtx.scale(f, 1); emitCtx.translate(2, -29); emitCtx.rotate(aimAng); glowDot(emitCtx, 24, 0, 22 * o.fire + 8, '150,240,255', .95 * o.fire); emitCtx.restore(); }); }
  g.restore();
  g.restore();
  // a soft rim light from the headlamp's side
  emit?.(() => { glowDot(emitCtx, cx + f * 4, fy - 36, 11, '255,255,255', .09); });
}
let emitCtx = null; export const setEmitCtx = (c) => { emitCtx = c; };

// ---------- machines ----------
export function drawCrawler(g, e, t, emit) {
  const cx = e.x + e.w / 2, by = e.y + e.h, f = e.face || 1, ph = t * 9 + e.t * 3, hurt = e.flash > 0;
  g.save(); g.translate(cx, by); g.scale(f, 1);
  g.strokeStyle = '#1b2029'; g.lineWidth = 2; for (let i = 0; i < 3; i++) { const lx = -9 + i * 9, a = Math.sin(ph + i * 2.1) * 3.4; g.beginPath(); g.moveTo(lx, -7); g.lineTo(lx + a - 3, -1); g.lineTo(lx + a - 6, 0); g.stroke(); }
  const gr = g.createLinearGradient(0, -20, 0, 0); gr.addColorStop(0, hurt ? '#ffffff' : '#7a8698'); gr.addColorStop(1, hurt ? '#ffd0d0' : '#2d3541'); g.fillStyle = gr;
  g.beginPath(); g.moveTo(-15, -3); g.quadraticCurveTo(-16, -19, -2, -20); g.quadraticCurveTo(12, -20, 15, -9); g.lineTo(15, -3); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 1.2; for (const x of [-9, -3, 3, 9]) { g.beginPath(); g.moveTo(x, -18); g.lineTo(x + 1, -4); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(-12, -15); g.quadraticCurveTo(-4, -20, 6, -18); g.stroke();
  g.fillStyle = '#12161d'; g.beginPath(); g.ellipse(11, -9, 5, 5.6, 0, 0, TAU); g.fill();
  g.restore();
  emit?.(() => { glowDot(emitCtx, cx + f * 11, by - 9, 14, '255,60,60', .9); emitCtx.fillStyle = '#ff7a7a'; emitCtx.beginPath(); emitCtx.arc(cx + f * 11, by - 9, 2.2, 0, TAU); emitCtx.fill(); });
}
export function drawFlyer(g, e, t, emit, px, py) {
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, hurt = e.flash > 0, ang = Math.atan2(py - cy, px - cx);
  g.save(); g.translate(cx, cy);
  g.strokeStyle = '#222a36'; g.lineWidth = 3; g.beginPath(); g.moveTo(-15, -3); g.lineTo(-7, 0); g.moveTo(15, -3); g.lineTo(7, 0); g.stroke();
  g.save(); g.rotate(Math.sin(t * 14 + e.t) * .08); g.fillStyle = hurt ? '#ffffff' : '#3d4756'; g.beginPath(); g.moveTo(-15, -6); g.lineTo(-8, -9); g.lineTo(-8, 3); g.lineTo(-15, 6); g.closePath(); g.moveTo(15, -6); g.lineTo(8, -9); g.lineTo(8, 3); g.lineTo(15, 6); g.closePath(); g.fill(); g.restore();
  const gr = g.createRadialGradient(-3, -4, 1, 0, 0, 12); gr.addColorStop(0, hurt ? '#fff' : '#9aa6b8'); gr.addColorStop(1, hurt ? '#ffd0d0' : '#2c3441'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 11, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(0, 0, 11, 4, 0, 0, TAU); g.stroke();
  g.fillStyle = '#14181f'; g.beginPath(); g.arc(Math.cos(ang) * 4, Math.sin(ang) * 4, 5, 0, TAU); g.fill();
  g.restore();
  emit?.(() => { const ex = cx + Math.cos(ang) * 4, ey = cy + Math.sin(ang) * 4; glowDot(emitCtx, ex, ey, 13, '255,150,50', .95); emitCtx.fillStyle = '#ffd6a0'; emitCtx.beginPath(); emitCtx.arc(ex, ey, 1.8, 0, TAU); emitCtx.fill(); glowDot(emitCtx, cx, cy + 12, 10 + Math.sin(t * 30 + e.t) * 2, '120,200,255', .5); });
}
export function drawTurret(g, e, t, emit, px, py) {
  const cx = e.x + e.w / 2, by = e.y + e.h, hurt = e.flash > 0, ang = Math.atan2(py - (by - 16), px - cx);
  g.save(); g.translate(cx, by);
  g.fillStyle = hurt ? '#fff' : '#4b5666'; rr(g, -14, -10, 28, 10, 3); g.fill(); g.fillStyle = '#272e39'; g.fillRect(-14, -3, 28, 3);
  g.translate(0, -14); const gr = g.createRadialGradient(-3, -3, 1, 0, 0, 11); gr.addColorStop(0, hurt ? '#fff' : '#a1adbf'); gr.addColorStop(1, '#313a48'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 10, 0, TAU); g.fill();
  g.rotate(Math.max(-3, Math.min(3, ang))); g.fillStyle = '#1d232c'; rr(g, 2, -3.5, 17, 7, 2); g.fill(); g.fillStyle = '#ff5c4d'; g.fillRect(16, -2, 3, 4);
  g.restore();
  const charge = e.charge > 0 ? 1 - e.charge / 0.7 : 0;
  emit?.(() => { glowDot(emitCtx, cx + Math.cos(ang) * 17, by - 14 + Math.sin(ang) * 17, 8 + charge * 12, '255,80,60', .4 + charge * .6); });
}
export function drawBoss(g, b, t, emit, px, py) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, S = 40, hurt = b.flash > 0, ra = t * .5 + b.spin, rb = t * .37;
  const rot = (v) => { let [x, y, z] = v; let c = Math.cos(ra), s = Math.sin(ra); [x, z] = [x * c + z * s, -x * s + z * c]; c = Math.cos(rb); s = Math.sin(rb); [y, z] = [y * c - z * s, y * s + z * c]; const k = 1 / (1 + z * .18); return [cx + x * S * k, cy + y * S * k, z]; };
  const V = []; for (let i = 0; i < 8; i++) V.push([(i & 1 ? 1 : -1), (i & 2 ? 1 : -1), (i & 4 ? 1 : -1)]);
  const outer = V.map(rot), inner = V.map((v) => rot(v.map((q) => q * .5)));
  const E = []; for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) E.push([i, i | bit]);
  g.save(); g.lineCap = 'round';
  g.fillStyle = 'rgba(12,8,30,.9)'; g.beginPath(); for (const i of [0, 1, 3, 2]) g[i === 0 ? 'moveTo' : 'lineTo'](outer[i][0], outer[i][1]); g.closePath(); g.fill();
  const edge = (a, c, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.stroke(); };
  const col = hurt ? '#ffffff' : b.phase >= 3 ? '#ff7a8a' : '#c3adff';
  for (const [a, c] of E) edge(inner[a], inner[c], 2, hurt ? '#fff' : '#ffd36e');
  for (let i = 0; i < 8; i++) edge(outer[i], inner[i], 1.4, 'rgba(255,255,255,.35)');
  for (const [a, c] of E) edge(outer[a], outer[c], 3.4, col);
  const pg = g.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 15); pg.addColorStop(0, '#fff'); pg.addColorStop(.4, '#ffd36e'); pg.addColorStop(1, '#8b3dff'); g.fillStyle = pg; g.beginPath(); g.arc(cx, cy, 13, 0, TAU); g.fill();
  const ang = Math.atan2(py - cy, px - cx); g.fillStyle = '#10071f'; g.beginPath(); g.arc(cx + Math.cos(ang) * 4.5, cy + Math.sin(ang) * 4.5, 5.2, 0, TAU); g.fill();
  g.restore();
  emit?.(() => { glowDot(emitCtx, cx, cy, 90 + Math.sin(t * 5) * 10, hurt ? '255,255,255' : b.phase >= 3 ? '255,90,110' : '170,120,255', .5); for (const [a, c] of E) { emitCtx.strokeStyle = hurt ? 'rgba(255,255,255,.9)' : 'rgba(210,190,255,.55)'; emitCtx.lineWidth = 1.4; emitCtx.beginPath(); emitCtx.moveTo(outer[a][0], outer[a][1]); emitCtx.lineTo(outer[c][0], outer[c][1]); emitCtx.stroke(); } if (b.charge > 0) glowDot(emitCtx, cx, cy, 120, '255,80,80', .5 * (1 - b.charge)); });
}
export function drawDoorTile(g, ch, x, y, th, keyed, t, emit, top, bottom) {
  const T = THEMES[th], col = ch === 'L' ? T.key : '#52d8ff';
  const gr = g.createLinearGradient(x, 0, x + 32, 0); gr.addColorStop(0, '#2b3342'); gr.addColorStop(.5, '#566177'); gr.addColorStop(1, '#2b3342'); g.fillStyle = gr; g.fillRect(x, y, 32, 32);
  g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, 31, 31); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 3, y + 3, 4, 26); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x + 25, y + 3, 4, 26);
  g.fillStyle = '#12161d'; g.fillRect(x + 12, y + 2, 8, 28);
  emit?.(() => { emitCtx.fillStyle = col; emitCtx.globalAlpha = .85; emitCtx.fillRect(x + 13, y + 3, 6, 26); emitCtx.globalAlpha = 1; glowDot(emitCtx, x + 16, y + 16, 26, col === '#52d8ff' ? '80,210,255' : '255,200,120', .35 + Math.sin(t * 4) * .06); if (ch === 'L' && !top) { emitCtx.fillStyle = col; emitCtx.fillRect(x + 8, y + 6, 16, 3); } });
}
