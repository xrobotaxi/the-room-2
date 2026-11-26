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
  { name: 'THE LIBRARY', base: ['#2a2218', '#1a150e'], hi: '#ffd9a0', accent: '#ffcf7a', back: ['#05070a', '#0b1014'], ambient: [215, 205, 190], key: '#ffcf7a', crack: '#ffd9a0' },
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
export function ventSprite(th) { // a wall tile with open slits: whatever is behind it shows through
  const key = 'vent' + th; if (cache[key]) return cache[key];
  const cv = mkc(32 * SS, 32 * SS), c = cv.getContext('2d'); c.drawImage(tileSprite(th, 0, 0), 0, 0); c.scale(SS, SS);
  c.globalCompositeOperation = 'destination-out'; for (let y = 4; y < 28; y += 6) c.fillRect(6, y, 20, 4);
  c.globalCompositeOperation = 'source-over'; c.fillStyle = 'rgba(0,0,0,.55)'; for (let y = 8; y < 28; y += 6) c.fillRect(6, y, 20, 1.5); c.fillStyle = 'rgba(255,255,255,.12)'; for (let y = 3; y < 28; y += 6) c.fillRect(6, y, 20, 1);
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
    return { draw(g2, cx, cy, t) { g2.drawImage(sky, -cx * .02 - 20, -cy * .02 - 10); g2.globalAlpha = .9; g2.drawImage(far, -cx * .05 - 10, -cy * .05 - 10); g2.drawImage(near, -cx * .09 - 10, -cy * .09 - 10); g2.globalAlpha = 1; g2.globalAlpha = .55; g2.drawImage(girders, -((cx * .16) % 190) - 60, -cy * .06, girders.width, girders.height); g2.globalAlpha = 1; const tw = Math.sin(t * 2.3) * .5 + .5; g2.fillStyle = `rgba(255,170,90,${.04 + tw * .03})`; g2.fillRect(0, 0, W, H); } };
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
// p: pilot body; opts: { t, aim: 'side'|'up', fire (0..1 flash), blink (0..1 hurt flicker), morphT (0..1), refl: [{ x, y, r, c:[r,g,b], a }] lights near him }
// A smooth, shaded suit (gradients, armour plates, glowing trims) and a mirrored gold visor that reflects whatever lights he passes.
const SUIT = { hi: '#ffffff', a: '#eef2f8', b: '#c5cfdd', c: '#8e9bb1', d: '#566176', ink: '#1d2430', or: '#ff8a3d', cy: '#5fe3ff' };
const hgrad = (g, x0, x1, c0, c1, c2) => { const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, c0); gr.addColorStop(.55, c1); gr.addColorStop(1, c2); return gr; };
const plate = (g, x, y, w, h, r, fill, line = 'rgba(25,35,55,.55)') => { rr(g, x, y, w, h, r); g.fillStyle = fill; g.fill(); g.lineWidth = .5; g.strokeStyle = line; g.stroke(); };
// the visor ellipse (also used by the opening shot): centre (hx + 2.6, hy + .2), radii 5.6 and 5.2
export const VISOR = { dx: 2.6, dy: .2, rx: 5.6, ry: 5.2 };
function goldVisor(g, vx, vy, o, p, wx, wy, f, emit, gl) {
  const rx = gl ? gl.rx : VISOR.rx, ry = gl ? gl.ry : VISOR.ry;
  g.save(); g.beginPath(); g.ellipse(vx, vy, rx, ry, 0, 0, TAU); g.clip();
  if (!gl) {
  // polished gold: bright top, deep copper bottom
  const base = g.createLinearGradient(vx - rx, vy - ry, vx + rx * .8, vy + ry);
  base.addColorStop(0, '#ffeaa0'); base.addColorStop(.25, '#f5bd3c'); base.addColorStop(.55, '#c2780f'); base.addColorStop(.85, '#76400a'); base.addColorStop(1, '#3a1d04');
  g.fillStyle = base; g.fillRect(vx - rx, vy - ry, rx * 2, ry * 2);
  // the world mirrored in it: a pale sky above a dark horizon, a cold teal floor below, bent by the curve of the glass
  const hz = vy + ry * .15 + Math.sin((p.x || 0) * .02) * .5;
  const sky = g.createLinearGradient(0, vy - ry, 0, hz); sky.addColorStop(0, 'rgba(255,244,200,.34)'); sky.addColorStop(1, 'rgba(255,205,110,.05)'); g.fillStyle = sky; g.fillRect(vx - rx, vy - ry, rx * 2, hz - (vy - ry));
  const flo = g.createLinearGradient(0, hz, 0, vy + ry); flo.addColorStop(0, 'rgba(60,40,10,.55)'); flo.addColorStop(1, 'rgba(20,12,4,.75)'); g.fillStyle = flo; g.beginPath(); g.ellipse(vx, hz + ry * 1.15, rx * 1.3, ry * 1.15, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(190,240,255,.55)'; g.lineWidth = .35; g.beginPath(); g.ellipse(vx, hz + ry * 2.4, rx * 2.4, ry * 2.4, 0, Math.PI * 1.18, Math.PI * 1.82); g.stroke();
  }
  g.globalCompositeOperation = 'lighter'; if (gl) g.globalAlpha = .5;
  // every light nearby leaves a bright spot where its direction meets the curved glass, and the whole visor warms with it
  let lit = 0;
  for (const l of (o.refl || [])) {
    const dx = (l.x - wx) * f, dy = l.y - wy, d = Math.hypot(dx, dy) || 1, a = Math.max(0, Math.min(1, 1.15 - d / (l.r * 1.25))) * (l.a ?? 1); if (a < .03) continue; lit = Math.max(lit, a);
    const sx = vx + (dx / d) * rx * .62, sy = vy + (dy / d) * ry * .62, c = l.c, rad = gl ? .5 + .9 * a : 1 + 2.1 * a;
    const gr = g.createRadialGradient(sx, sy, 0, sx, sy, rad * 2.4); gr.addColorStop(0, `rgba(255,255,255,${.95 * a})`); gr.addColorStop(.3, `rgba(${Math.min(255, c[0] + 90)},${Math.min(255, c[1] + 90)},${Math.min(255, c[2] + 80)},${.7 * a})`); gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
    g.fillStyle = gr; g.fillRect(sx - rad * 2.4, sy - rad * 2.4, rad * 4.8, rad * 4.8);
    if (!gl) { g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${.1 * a})`; g.fillRect(vx - rx, vy - ry, rx * 2, ry * 2); }
    if (!gl && a > .35) emit?.(() => glowDot(emitCtx, wx + ((sx - vx + 2.6) * f), wy + (sy - vy), 5 + 8 * a, '255,225,150', .45 * a));
  }
  // a band of light that slides across the glass as he runs, stronger inside a light
  const ph = (((p.x || 0) * .012) % 1 + 1) % 1, bx = vx - rx * 1.6 + ph * rx * 3.6;
  const st = g.createLinearGradient(bx - 2.6, vy - ry, bx + 1.4, vy + ry * .6); st.addColorStop(0, 'rgba(255,255,255,0)'); st.addColorStop(.5, `rgba(255,244,205,${.2 + .32 * lit})`); st.addColorStop(1, 'rgba(255,255,255,0)'); if (!gl) { g.fillStyle = st; g.fillRect(vx - rx, vy - ry, rx * 2, ry * 2); }
  g.globalCompositeOperation = 'source-over';
  if (!gl) {
  // glass edge: dark fresnel ring, then a crisp specular arc
  const fr = g.createRadialGradient(vx, vy, ry * .55, vx, vy, ry * 1.05); fr.addColorStop(0, 'rgba(40,20,0,0)'); fr.addColorStop(.8, 'rgba(40,20,0,.28)'); fr.addColorStop(1, 'rgba(20,8,0,.7)'); g.fillStyle = fr; g.fillRect(vx - rx, vy - ry, rx * 2, ry * 2);
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = .55; g.beginPath(); g.ellipse(vx, vy, rx * .84, ry * .84, 0, Math.PI * 1.1, Math.PI * 1.48); g.stroke();
  }
  g.restore();
  // bezel
  if (gl) return;
  g.lineWidth = .9; g.strokeStyle = '#1b222d'; g.beginPath(); g.ellipse(vx, vy, rx + .35, ry + .35, 0, 0, TAU); g.stroke();
  g.lineWidth = .3; g.strokeStyle = 'rgba(255,230,160,.7)'; g.beginPath(); g.ellipse(vx, vy, rx + .05, ry + .05, 0, Math.PI * .1, Math.PI * .9); g.stroke();
}
// ---------- the real-art astronaut (Astra art, animated, keyed to sprite sheets) ----------
// per sheet: [frames, W, H, visorY]; the visor sits at x 43.5 in every frame, which lands 5.25 logical px in front of his centre
const SPR = { run: [15, 96, 127, 17.5], idle: [14, 96, 127, 17.5], air: [3, 96, 127, 17.5], aimup: [1, 96, 150, 36.3], crouch: [1, 128, 96, 14.2], crouchup: [1, 128, 126, 40.3] }, KL = 40 / 118 * 1.15, VXS = 43.5;
// where the gun's muzzle is in each pose, in sprite px: [x, y from the frame's bottom edge]
export const MUZ = { stand: [78, 82.5], aimup: [61.3, 141.5], crouch: [92.4, 61], crouchup: [66.9, 123.3] };
export const muzzle = (p, up, crouch) => { const m = crouch ? (up ? MUZ.crouchup : MUZ.crouch) : up ? MUZ.aimup : MUZ.stand, cx = p.x + p.w / 2, f = p.face || 1; return { x: cx + f * (5.25 + (m[0] - VXS) * KL), y: p.y + p.h + 2 * KL - m[1] * KL }; };
const IMG = {}; let sprReady = false;
if (typeof Image !== 'undefined') { let n = 0; const names = ['run', 'idle', 'air', 'ball', 'aimup', 'crouch', 'crouchup']; for (const k of names) { const im = new Image(); im.onload = () => { if (++n === names.length) sprReady = true; }; im.src = `/tess/${k}.png`; IMG[k] = im; } }
function drawPilotSprite(g, p, o, emit) {
  const cx = p.x + p.w / 2, fy = p.y + p.h, f = p.face || 1, air = !p.onGround;
  g.save(); g.translate(cx, fy); g.scale(f, 1);
  if (!p.ball && p.onGround) { const sg = g.createRadialGradient(0, 0, 1, 0, 0, 13); sg.addColorStop(0, 'rgba(0,0,0,.32)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.beginPath(); g.ellipse(0, .5, 13, 2.6, 0, 0, TAU); g.fill(); }
  if (p.ball) {
    const D = 25, mt = o.morphT < 1 ? 0.5 + 0.5 * o.morphT : 1, im = IMG.ball;
    g.translate(0, -D / 2); g.scale(mt, mt); g.rotate(p.roll * f); g.drawImage(im, -D / 2, -D / 2 * im.height / im.width, D, D * im.height / im.width);
    g.restore();
    if (o.light) { const on = o.light > 1, ly = fy - 21; g.fillStyle = '#10151d'; g.beginPath(); g.arc(cx, ly, 2.1, 0, TAU); g.fill(); g.fillStyle = on ? '#fff6d8' : 'rgba(95,227,255,.55)'; g.beginPath(); g.arc(cx, ly, 1.4, 0, TAU); g.fill(); if (on) emit?.(() => { glowDot(emitCtx, cx, ly, 11, '255,236,170', .8); glowDot(emitCtx, cx, ly, 4, '255,255,255', 1); }); } // the lamp stays visible when he is folded into a ball
    emit?.(() => { glowDot(emitCtx, cx, fy - 12, 26, '255,190,90', .32 + Math.sin(o.t * 6) * .08); });
    return;
  }
  const up = o.aim === 'up', cr = !!o.crouch && !air;
  let sheet, idx = 0;
  if (cr) sheet = up ? 'crouchup' : 'crouch'; else if (up) sheet = 'aimup';
  else if (air) { sheet = 'air'; idx = p.vy < 0 ? 1 : 2; }
  else if (Math.abs(p.vx) > 8) { sheet = 'run'; idx = Math.floor(o.t * 15) % 15; }
  else { sheet = 'idle'; idx = Math.floor(o.t * 9) % 14; }
  const [, W, H, visY] = SPR[sheet], dw = W * KL, dh = H * KL;
  g.drawImage(IMG[sheet], idx * W, 0, W, H, -(VXS - 15.5) * KL, -(H - 2) * KL, dw, dh);
  // the gold visor catches the lights he passes
  const vx = 5.25, vy = (visY - (H - 2)) * KL;
  goldVisor(g, vx, vy, o, p, cx + vx * f, fy + vy, f, emit, { rx: 1.6 * 1.15, ry: 2.3 * 1.15 });
  if (!cr && !air && o.light) chestLight(g, o, emit, cx, fy, f);
  g.restore();
  if (o.fire > 0) { const m = muzzle(p, up, cr); emit?.(() => { glowDot(emitCtx, m.x, m.y, 14, '140,235,255', .8 * o.fire); }); }
  emit?.(() => { glowDot(emitCtx, cx + f * 4, fy - 40, 12, '210,235,255', .1); });
}
// The status light on his chest blinks Morse code at the start of every board: dot 0.16s, dash 3 dots, 1 dot between marks, 3 between letters.
// The Docking Ring sends EUREKA, the last board STAY; under the Tidal Wing hatch he gets a longer message (the bomb-climb lesson).
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', '.': '.-.-.-', ',': '--..--', ' ': '' };
const morseCache = {};
// marks as [start, end] seconds; sp scales the whole speed (1 = slow and readable, smaller = faster); ends[i] is when character i has finished
function morseOf(word, sp = 1) { return morseCache[word + '|' + sp] ||= (() => { const out = [], ends = []; let t = 0; word.split('').forEach((ch, li) => { if (li) t += 0.48 * sp; if (ch === ' ') t += 0.48 * sp; (MORSE[ch] || '').split('').forEach((m, i) => { if (i) t += 0.16 * sp; const d = (m === '.' ? 0.16 : 0.48) * sp; out.push([t, t + d]); t += d; }); ends.push(t); }); out.total = t; out.ends = ends; return out; })(); }
export const morseLen = (word, sp = 1) => morseOf(word, sp).total;
export function morseLight(t, word = 'EUREKA', sp = 1) { const on = morseOf(word, sp); if (t < 0 || t > on.total) return 0; for (const [a, b] of on) if (t >= a && t < b) return 2; return 1; } // 0 off, 1 lamp dim between marks, 2 lit

function chestLight(g, o, emit, cx, fy, f) {
  const x = 4.4, y = -31.4, on = o.light > 1 ? 1 : 0;
  g.fillStyle = '#10151d'; g.beginPath(); g.arc(x, y, 1.9, 0, TAU); g.fill();
  g.fillStyle = on ? '#fff6d8' : 'rgba(95,227,255,.55)'; g.beginPath(); g.arc(x, y, 1.3, 0, TAU); g.fill();
  if (on) emit?.(() => { glowDot(emitCtx, cx + f * x, fy + y, 9, '255,236,170', .75); glowDot(emitCtx, cx + f * x, fy + y, 3.5, '255,255,255', 1); });
}
export function drawPilot(g, p, o, emit) {
  if (sprReady && !o.code) return drawPilotSprite(g, p, o, emit);
  const cx = p.x + p.w / 2, fy = p.y + p.h, f = p.face || 1;
  if (o.blink > 0 && Math.floor(o.t * 22) % 2) return;
  g.save(); g.translate(cx, fy); g.scale(f, 1);
  // a soft shadow where he stands
  if (!p.ball && p.onGround) { const sg = g.createRadialGradient(0, 0, 1, 0, 0, 13); sg.addColorStop(0, 'rgba(0,0,0,.32)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.beginPath(); g.ellipse(0, .5, 13, 2.6, 0, 0, TAU); g.fill(); }
  if (p.ball) {
    const R = 12, rot = p.roll * f;
    g.translate(0, -R);
    const mt = o.morphT < 1 ? 0.5 + 0.5 * o.morphT : 1; g.scale(mt, mt);
    const gr = g.createRadialGradient(-4.5, -5, 1, 0, 0, R + 1); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.3, '#dfe6f0'); gr.addColorStop(.7, '#8d9bb2'); gr.addColorStop(1, '#2c3647'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.strokeStyle = 'rgba(25,35,55,.55)'; g.lineWidth = 1;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(0, 0, Math.abs(Math.cos(rot + i * 1.047)) * R, R, 0, 0, TAU); g.stroke(); }
    const gb = g.createLinearGradient(-R, 0, R, 0); gb.addColorStop(0, '#9a5f12'); gb.addColorStop(.35, '#ffe08a'); gb.addColorStop(.7, '#d9961f'); gb.addColorStop(1, '#6b3d0a');
    g.strokeStyle = gb; g.lineWidth = 2.6; g.beginPath(); g.ellipse(0, 0, R, 3.5 + Math.abs(Math.sin(rot)) * 2.5, rot * .5, 0, TAU); g.stroke();
    const sh = g.createRadialGradient(R * .5, R * .6, 1, R * .5, R * .6, R * 1.2); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,10,.45)'); g.fillStyle = sh; g.fillRect(-R, -R, R * 2, R * 2); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = .9; g.beginPath(); g.arc(0, 0, R - .6, Math.PI * 1.06, Math.PI * 1.5); g.stroke();
    g.restore();
    emit?.(() => { glowDot(emitCtx, cx, fy - 12, 26, '255,190,90', .32 + Math.sin(o.t * 6) * .08); });
    return;
  }
  const S = SUIT, air = !p.onGround, ph = p.run * 1.0, sw = air ? 0 : Math.sin(ph) * (Math.abs(p.vx) > 8 ? 1 : 0);
  // a leg is a thigh, a knee pad, a shin and a boot with a glowing sole
  const leg = (a, front) => {
    g.save(); g.translate(front ? 1.6 : -1.6, -15); const ang = air ? (front ? -.55 : .35) : a * .75; g.rotate(ang);
    const sh = front ? 0 : 1; g.fillStyle = hgrad(g, -3.4, 3.6, sh ? S.c : S.hi, sh ? S.d : S.b, sh ? '#3d4658' : S.c); rr(g, -3.4, 0, 7, 9.6, 3.2); g.fill();
    g.translate(0, 8.6); g.rotate(air ? (front ? .9 : .3) : Math.max(0, -a) * .8);
    plate(g, -3.5, -1.4, 7, 3.4, 1.5, sh ? '#3a4455' : '#2a3342', 'rgba(0,0,0,.4)');
    g.fillStyle = hgrad(g, -3.2, 3.4, sh ? S.c : S.hi, sh ? S.d : S.b, sh ? '#3d4658' : S.c); rr(g, -3.2, 1.4, 6.4, 7, 2.6); g.fill();
    g.fillStyle = sh ? '#222a37' : '#2b3442'; rr(g, -3.6, 6.3, 10.2, 4.4, 2.2); g.fill();
    g.fillStyle = sh ? 'rgba(95,227,255,.5)' : S.cy; g.fillRect(-2.6, 9.7, 8.4, .9);
    g.restore();
  };
  leg(-sw, false);
  // backpack with two glowing vents
  plate(g, -13.4, -34, 8.4, 18.5, 3.2, hgrad(g, -13.4, -5, S.d, S.c, S.b));
  g.fillStyle = S.or; g.fillRect(-12.6, -30.2, 6.8, 2); g.fillStyle = '#10151d'; rr(g, -12.4, -25.6, 6.2, 2.1, 1); g.fill(); rr(g, -12.4, -22.4, 6.2, 2.1, 1); g.fill();
  g.fillStyle = 'rgba(95,227,255,.9)'; g.fillRect(-11.8, -25.1, 4.6 + Math.sin(o.t * 4) * .6, .8); g.fillRect(-11.8, -21.9, 3.8 + Math.sin(o.t * 5 + 1) * .6, .8);
  g.fillStyle = '#2b3442'; rr(g, -11.4, -16.6, 5, 2.6, 1); g.fill();
  // torso: a shaded shell with a chest plate, belt, status light and shoulder armour
  const tg = g.createLinearGradient(-8.5, -34.5, 8.5, -14); tg.addColorStop(0, S.hi); tg.addColorStop(.45, S.a); tg.addColorStop(1, S.c); plate(g, -8.6, -34.6, 17.2, 21, 6, tg);
  plate(g, -5.6, -31.4, 11.6, 10.6, 3.4, hgrad(g, -5.6, 6, '#f6f8fc', S.b, S.c), 'rgba(25,35,55,.35)');
  g.fillStyle = 'rgba(20,30,50,.3)'; g.fillRect(-8.6, -17.2, 17.2, .8);
  g.fillStyle = S.or; rr(g, -8.6, -22.6, 17.2, 2.6, 1); g.fill(); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-8, -22.4, 16, .6);
  g.fillStyle = '#10151d'; g.beginPath(); g.arc(3.5, -27.6, 2.1, 0, TAU); g.fill(); g.fillStyle = S.cy; g.beginPath(); g.arc(3.5, -27.6, 1.45, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = .7; g.beginPath(); g.moveTo(-6.4, -30.4); g.quadraticCurveTo(-7.8, -26, -7.2, -21); g.stroke();
  // helmet: a bright shell, a collar ring, a comm piece, an antenna and a gold mirror visor
  const hx = 2.5 + (o.aim === 'up' ? -1 : 0), hy = -38;
  plate(g, hx - 6.2, hy + 5.6, 11.4, 3.2, 1.6, '#2a3342', 'rgba(0,0,0,.4)');
  g.strokeStyle = '#2b3442'; g.lineWidth = .7; g.beginPath(); g.moveTo(hx - 5, hy - 5.6); g.lineTo(hx - 7.6, hy - 11); g.stroke(); g.fillStyle = S.or; g.beginPath(); g.arc(hx - 7.7, hy - 11.1, 1, 0, TAU); g.fill();
  const hg = g.createRadialGradient(hx - 3, hy - 4, 1, hx, hy, 9.4); hg.addColorStop(0, '#fff'); hg.addColorStop(.6, '#dfe6f0'); hg.addColorStop(1, '#8794ab'); g.fillStyle = hg; g.beginPath(); g.arc(hx, hy, 8.4, 0, TAU); g.fill();
  g.lineWidth = .5; g.strokeStyle = 'rgba(25,35,55,.5)'; g.stroke();
  plate(g, hx - 7.8, hy - 1.6, 3.8, 5.2, 1.6, '#2d3646', 'rgba(0,0,0,.4)');
  g.fillStyle = S.cy; g.fillRect(hx - 6.9, hy + 2, 2, .8);
  goldVisor(g, hx + VISOR.dx, hy + VISOR.dy, o, p, cx + (hx + VISOR.dx) * f, fy + hy + VISOR.dy, f, emit);
  // front leg
  leg(sw, true);
  // gun arm: shoulder pad, sleeve, a sleek rifle with a glowing core
  g.save(); g.translate(2, -29); const aimAng = o.aim === 'up' ? -Math.PI / 2 : (air ? -.08 : 0); g.rotate(aimAng);
  g.fillStyle = hgrad(g, -2.5, 8.5, S.hi, S.b, S.c); rr(g, -2.8, -3, 11.4, 6, 3); g.fill(); g.lineWidth = .4; g.strokeStyle = 'rgba(25,35,55,.5)'; g.stroke();
  plate(g, -3.6, -4.2, 5.4, 4.4, 2.2, hgrad(g, -3.6, 2, S.hi, S.b, S.c));
  const gg = g.createLinearGradient(0, -3.6, 0, 3.4); gg.addColorStop(0, '#6a778c'); gg.addColorStop(1, '#2b323d'); g.fillStyle = gg; rr(g, 6, -3.6, 12.6, 7.2, 2.4); g.fill(); g.fillStyle = '#1d232d'; g.fillRect(14, -2.2, 6.4, 4.4);
  g.fillStyle = S.or; g.fillRect(8, -3.6, 2, 7.2); g.fillStyle = 'rgba(127,240,255,.95)'; g.fillRect(10.8, -.7, 4, 1.4); g.fillStyle = '#7ff0ff'; g.fillRect(19.6, -1.4, 1.6, 2.8);
  if (o.fire > 0) { emit?.(() => { emitCtx.save(); emitCtx.translate(cx, fy); emitCtx.scale(f, 1); emitCtx.translate(2, -29); emitCtx.rotate(aimAng); glowDot(emitCtx, 24, 0, 22 * o.fire + 8, '150,240,255', .95 * o.fire); emitCtx.restore(); }); }
  g.restore();
  g.restore();
  // a soft cool rim light on the helmet and shoulder
  emit?.(() => { glowDot(emitCtx, cx + f * 4, fy - 36, 12, '210,235,255', .1); });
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
