// Tesseract Station (Future theme): a room named exactly "Interstellar" opens a cargo bay, jumps to hyperspace and drops you into a Metroid-style adventure (tesseract-game.js).
// This file keeps the cargo-door flight and the hyperspace arrival, then hands the canvas to the game. start({ soundOn(), leave() }) / stop().
import { createGame } from '/tesseract-game.js';
import { playCut, preloadCut, cutSeen } from '/tess-cut.js';
let on = false, root = null, cv = null, g = null, raf = 0, ac = null, ctx = null, game = null;
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };

// ---------- the cargo doors and the jump to hyperspace ----------
// Three seconds after the room is made: the doors of a cargo bay slide apart (with the sounds), you fly through the opening, jump to hyperspace, and arrive at the game.
const INTRO = 8.4;
let t0 = 0, phase = 'wait', it = 0, stars = [], waitTimer = 0, introSounds = [];
function noiseBurst(secs, peak, lo, hi) {
  if (!ctx?.soundOn()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    const len = Math.floor(ac.sampleRate * secs), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain(); src.buffer = buf; f.type = 'bandpass'; f.frequency.setValueAtTime(lo, ac.currentTime); f.frequency.exponentialRampToValueAtTime(hi, ac.currentTime + secs); f.Q.value = 0.8;
    gn.gain.setValueAtTime(peak, ac.currentTime); gn.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + secs); src.connect(f).connect(gn).connect(ac.destination); src.start();
  } catch { /* no sound */ }
}
function introSound(t, fn) { introSounds.push(setTimeout(() => { if (on) fn(); }, t * 1000)); }
const SFX = {};
function sfx(name, vol = 0.9) {
  if (!ctx?.soundOn()) return;
  try { const a = SFX[name] ||= new Audio('/sfx/' + name + '.mp3'); a.currentTime = 0; a.volume = vol; a.play().catch(() => {}); } catch { /* no sound */ }
}
function scheduleSounds() {
  ['alarm', 'door', 'jump', 'arrive'].forEach((n) => { SFX[n] ||= Object.assign(new Audio('/sfx/' + n + '.mp3'), { preload: 'auto' }); });
  introSound(0, () => sfx('alarm', 0.8));  // the alarm sounds just before the doors move
  introSound(0.9, () => sfx('door'));      // the bay doors unseal and slide open
  introSound(4.7, () => sfx('jump', 1)); // the ship leaps to light speed
  introSound(7.5, () => sfx('arrive'));  // and drops out at the game
}
function makeStars() { stars = []; for (let i = 0; i < 260; i++) stars.push({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() }); }
const sm = (a, b, t) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const doorImg = {}; const loadDoors = () => { for (const k of ['left', 'right']) { const im = new Image(); im.onload = () => { doorImg[k] = im; }; im.src = '/theme/cargo-' + k + '.webp'; } };
function drawDoors(open, t) {
  const W = 960, H = 540, half = W / 2, shift = open * (half - 10);
  if (doorImg.left && doorImg.right) { // the painted doors: the left half slides left, the right half slides right
    g.drawImage(doorImg.left, -shift, 0, half, H); g.drawImage(doorImg.right, half + shift, 0, half, H);
    const blink = Math.sin(t * 9) > 0 ? 1 : 0.25; if (open > 0.01 || t > 0.8) { g.fillStyle = `rgba(255,170,30,${0.35 * blink})`; g.shadowColor = '#ffaa1e'; g.shadowBlur = 40; g.fillRect(24 - shift, 20, 46, 46); g.fillRect(890 + shift, 20, 46, 46); g.shadowBlur = 0; }
    return;
  }
  for (const side of [-1, 1]) {
    g.save(); g.translate(side * shift, 0); const x0 = side < 0 ? 0 : half;
    const mg = g.createLinearGradient(0, 0, 0, H); mg.addColorStop(0, '#5a6372'); mg.addColorStop(0.5, '#3f4754'); mg.addColorStop(1, '#2c333e'); g.fillStyle = mg; g.fillRect(x0, 0, half, H);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x0 + half * k / 4, 0); g.lineTo(x0 + half * k / 4, H); g.stroke(); } // panel seams
    g.beginPath(); g.moveTo(x0, H / 2); g.lineTo(x0 + half, H / 2); g.stroke();
    for (const yy of [0, H - 64]) { g.save(); g.beginPath(); g.rect(x0, yy, half, 64); g.clip(); g.fillStyle = '#16181d'; g.fillRect(x0, yy, half, 64); g.fillStyle = '#f2b705'; for (let sx = -80; sx < half + 80; sx += 56) { g.beginPath(); g.moveTo(x0 + sx, yy + 64); g.lineTo(x0 + sx + 28, yy + 64); g.lineTo(x0 + sx + 28 + 64, yy); g.lineTo(x0 + sx + 64, yy); g.fill(); } g.restore(); } // hazard bands
    g.fillStyle = '#9aa4b3'; for (let ry = 84; ry < H - 70; ry += 46) for (const rx of [x0 + 18, x0 + half - 18]) { g.beginPath(); g.arc(rx, ry, 4, 0, TAU); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x0, 0, half, H / 2);
    g.restore();
  }
  // the markings: a stencilled letter I on the left door, a bay number on the right
  g.save(); g.translate(-open * (half - 10), 0); g.fillStyle = '#f5f1e6'; g.transform(1, 0, -0.14, 1, 0, 0);
  const lx = 230, ly = 130, lw = 120, lh = 280; g.fillRect(lx - lw / 2, ly, lw, 50); g.fillRect(lx - lw / 2, ly + lh - 50, lw, 50); g.fillRect(lx - 25, ly + 64, 50, 70); g.fillRect(lx - 25, ly + 148, 50, 70);
  g.restore();
  g.save(); g.translate(open * (half - 10), 0); g.fillStyle = '#f5f1e6'; g.font = '700 26px ui-monospace, Menlo, Consolas, monospace'; g.textAlign = 'center'; g.fillText('CARGO BAY 01', 720, 150); g.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = 'rgba(245,241,230,0.7)'; g.fillText('KEEP CLEAR', 720, 176); g.restore();
  // the warning beacons
  const blink = Math.sin(t * 9) > 0 ? 1 : 0.25; if (open > 0.01 || t > 0.8) for (const bx of [60, 900]) { g.fillStyle = `rgba(255,170,30,${blink})`; g.shadowColor = '#ffaa1e'; g.shadowBlur = 24; g.beginPath(); g.arc(bx, 86, 12, 0, TAU); g.fill(); g.shadowBlur = 0; }
}
function drawIntro(dt) {
  it += dt; const W = 960, H = 540, cx = W / 2, cy = H / 2;
  const open = sm(0.9, 3.4, it), zoom = 1 + Math.pow(sm(3.6, 5.6, it), 2.4) * 7, hyper = sm(5.2, 5.9, it), flashA = sm(7.5, 8.2, it);
  g.fillStyle = '#02040a'; g.fillRect(0, 0, W, H);
  // beyond the doors: bright bay light and a field of stars
  g.save(); g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
  const lg = g.createRadialGradient(cx, cy, 10, cx, cy, 460); lg.addColorStop(0, '#eaf6ff'); lg.addColorStop(0.35, '#7fb9ff'); lg.addColorStop(1, '#06102a'); g.fillStyle = lg; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; for (let i = 0; i < 90; i++) { const sx = (i * 137.5) % W, sy = (i * 71.3) % H; g.fillRect(sx, sy, 1.5, 1.5); }
  if (zoom < 6 && !fromBtn) drawDoors(open, it);
  g.restore();
  // hyperspace: the stars become lines racing out of the centre
  if (hyper > 0) {
    g.fillStyle = `rgba(3,6,20,${0.85 * hyper})`; g.fillRect(0, 0, W, H);
    const speed = 0.15 + hyper * 1.4 + sm(5.9, 7.4, it) * 1.2;
    for (const s of stars) {
      const z0 = s.z; s.z -= speed * dt * 0.9; if (s.z <= 0.02) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; continue; }
      const x1 = cx + s.x * cx / z0 * 0.35, y1 = cy + s.y * cy / z0 * 0.35, x2 = cx + s.x * cx / s.z * 0.35, y2 = cy + s.y * cy / s.z * 0.35;
      g.strokeStyle = `rgba(${150 + (1 - s.z) * 105},${200 + (1 - s.z) * 55},255,${Math.min(1, (1 - s.z) * 1.3) * hyper})`; g.lineWidth = 0.6 + (1 - s.z) * 2.4; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    const tg = g.createRadialGradient(cx, cy, 0, cx, cy, 220); tg.addColorStop(0, `rgba(200,230,255,${0.5 * hyper})`); tg.addColorStop(1, 'rgba(60,120,255,0)'); g.fillStyle = tg; g.fillRect(0, 0, W, H);
  }
  if (flashA > 0) { g.fillStyle = `rgba(255,255,255,${flashA})`; g.fillRect(0, 0, W, H); }
  if (it < 0.7) { g.fillStyle = `rgba(2,4,10,${1 - it / 0.7})`; g.fillRect(0, 0, W, H); }
  if (it >= INTRO) { phase = 'game'; cv.classList.remove('cover'); introSounds.forEach(clearTimeout); introSounds = []; cancelAnimationFrame(raf); beginGame(); }
}
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - t0) / 1000 || 0); t0 = now;
  if (phase === 'intro') { drawIntro(dt); return; }
}
function beginGame() {
  cv.width = 1920; cv.height = 1080; g = cv.getContext('2d');
  // The opening cutscene plays when a new game begins (see tess-cut.js); #nocine turns it off for testing.
  const cine = !location.hash.includes('nocine');
  game = createGame(cv, g, { soundOn: () => ctx.soundOn(), leave: () => ctx.leave?.(), root,
    ...(cine ? { cutscene: () => playCut({ cv, root, soundOn: () => ctx.soundOn() }), cutSeen } : {}) });
  if (location.hash.includes('tessdebug')) window.__tess = game.dbg;
  if (cine) preloadCut();
  if (on) game.start();
}

// The button flight: the Interstellar room button in the rooms list is the cargo door. Its two halves slide apart, the whole page drifts toward the opening, then shoots through into hyperspace.
let flyRaf = 0, appEl = null, fromBtn = false;
function flyFromButton(link) {
  appEl = document.getElementById('app'); if (!appEl) return false;
  const r = link.getBoundingClientRect(), ar = appEl.getBoundingClientRect(); if (!r.width) return false;
  appEl.style.setProperty('transform-origin', `${r.left + r.width / 2 - ar.left}px ${r.top + r.height / 2 - ar.top}px`); appEl.style.setProperty('will-change', 'transform');
  const t0f = performance.now(); let handed = false;
  scheduleSounds();
  const tick = (now) => {
    if (!on) return; const t = (now - t0f) / 1000;
    const lk = document.querySelector('a.roomlink.cargo'); if (lk && !lk.classList.contains('opening')) lk.classList.add('opening'); // the list can redraw while we fly: put the class back
    let sc = 1; if (t > 2.2) sc = 1 + 0.5 * Math.pow(Math.min(1, (t - 2.2) / 1.7), 1.6); // the doors are nearly open: start to drift forward, slowly
    if (t > 3.9) sc = 1.5 * Math.exp(3.7 * (t - 3.9)); // a moment after they are fully open: shoot through
    appEl.style.setProperty('transform', `scale(${sc.toFixed(3)})`);
    if (t > 4.7 && !handed) { // the bright opening fills the screen: hand over to the hyperspace screen
      handed = true; root = document.createElement('div'); root.className = 'sgl'; cv = document.createElement('canvas'); cv.width = 960; cv.height = 540; cv.className = 'sglcv cover'; g = cv.getContext('2d');
      const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sglleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
      root.append(cv, bye); document.body.append(root); 
      fromBtn = true; it = 4.95; phase = 'intro'; t0 = performance.now(); raf = requestAnimationFrame(frame);
      setTimeout(() => { appEl?.style.removeProperty('transform'); appEl?.style.removeProperty('transform-origin'); appEl?.style.removeProperty('will-change'); document.querySelector('a.roomlink.cargo')?.classList.remove('opening'); }, 250);
      return;
    }
    flyRaf = requestAnimationFrame(tick);
  };
  flyRaf = requestAnimationFrame(tick); return true;
}
export function start(c) {
  if (on) return; ctx = c; on = true; phase = 'wait'; it = 0; fromBtn = false; makeStars(); loadDoors();
  // Three seconds after the room opens the doors begin to open.
  waitTimer = setTimeout(() => {
    if (!on) return;
    const link = document.querySelector('a.roomlink.cargo'); if (link && flyFromButton(link)) { link.classList.add('opening'); return; }
    root = document.createElement('div'); root.className = 'sgl';
    cv = document.createElement('canvas'); cv.width = 960; cv.height = 540; cv.className = 'sglcv cover'; g = cv.getContext('2d');
    const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sglleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
    root.append(cv, bye); document.body.append(root);
    
    phase = 'intro'; t0 = performance.now(); scheduleSounds(); raf = requestAnimationFrame(frame);
  }, 3000);
  listen(window, 'keydown', (e) => { if (e.key === 'Escape' && phase !== 'game') ctx.leave?.(); });
}
export function stop() {
  on = false; clearTimeout(waitTimer); cancelAnimationFrame(flyRaf); if (appEl) { appEl.style.removeProperty('transform'); appEl.style.removeProperty('transform-origin'); appEl.style.removeProperty('will-change'); } document.querySelector('a.roomlink.cargo')?.classList.remove('opening'); introSounds.forEach(clearTimeout); introSounds = []; phase = 'wait'; cancelAnimationFrame(raf); game?.stop(); game = null; while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  root?.remove(); root = cv = g = null;
}
