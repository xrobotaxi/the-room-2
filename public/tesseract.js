// Tesseract Station (Future theme): a room named exactly "Interstellar" opens a cargo bay, jumps to hyperspace and drops you into a Metroid-style adventure (tesseract-game.js).
// This file keeps the cargo-door flight and the hyperspace arrival, then hands the canvas to the game. start({ soundOn(), leave() }) / stop().
import { createGame } from '/tesseract-game.js';
import { playCut, preloadCut, cutSeen } from '/tess-cut.js';
const TAU = Math.PI * 2;
let on = false, root = null, cv = null, g = null, raf = 0, ac = null, ctx = null, game = null;
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };

// ---------- the cargo doors and the jump to hyperspace ----------
// Three seconds after the room is made: the doors of a cargo bay slide apart (with the sounds), you fly through the opening, jump to hyperspace, and arrive at the game.
const INTRO = 5.75;
// The stars seen through the open doors: still, in the film's blues, and drawn fresh at every size so they stay sharp however close you fly.
// Hyperspace only starts once you are through (the film), apart from a first stretch of the stars in the last instant.
const STARS = (() => { let n = 20251125; const rnd = () => ((n = (n * 1664525 + 1013904223) >>> 0) / 4294967296); const cols = ['255,255,255', '255,255,255', '200,225,255', '170,210,255', '130,175,255', '195,165,255', '255,205,160']; const a = []; for (let i = 0; i < 1100; i++) a.push({ x: rnd() * 2 - 1, y: rnd() * 2 - 1, b: Math.pow(rnd(), 3), c: cols[Math.floor(rnd() * cols.length)] }); return a; })();
// cx, cy: where the far centre is. R: half the width of the star field. glow: radius of the blue haze. k: star size. streak: 0 still, 1 stretched.
function drawStarfield(c, x0, y0, w, h, cx, cy, R, glow, k, streak) {
  c.fillStyle = '#02040c'; c.fillRect(x0, y0, w, h);
  const hz = c.createRadialGradient(cx, cy, 0, cx, cy, glow); hz.addColorStop(0, 'rgba(110,165,245,.55)'); hz.addColorStop(0.12, 'rgba(40,90,180,.42)'); hz.addColorStop(0.45, 'rgba(12,34,92,.3)'); hz.addColorStop(1, 'rgba(2,4,12,0)'); c.fillStyle = hz; c.fillRect(x0, y0, w, h);
  // The one bright star in the middle, the same as the one in the astronaut's visor (blue-white core, soft halo, long thin horizontal flare).
  { const m = Math.sqrt(R / 300), L = 30 * m, hg = c.createRadialGradient(cx, cy, 0, cx, cy, 11 * m); hg.addColorStop(0, 'rgba(200,225,255,.75)'); hg.addColorStop(1, 'rgba(90,140,255,0)'); c.fillStyle = hg; c.fillRect(cx - 12 * m, cy - 12 * m, 24 * m, 24 * m);
    const fl = c.createLinearGradient(cx - L, 0, cx + L, 0); fl.addColorStop(0, 'rgba(150,190,255,0)'); fl.addColorStop(0.5, 'rgba(210,230,255,.85)'); fl.addColorStop(1, 'rgba(150,190,255,0)'); c.fillStyle = fl; c.fillRect(cx - L, cy - 0.7 * m, 2 * L, 1.4 * m);
    const vf = c.createLinearGradient(0, cy - L * 0.3, 0, cy + L * 0.3); vf.addColorStop(0, 'rgba(150,190,255,0)'); vf.addColorStop(0.5, 'rgba(210,230,255,.45)'); vf.addColorStop(1, 'rgba(150,190,255,0)'); c.fillStyle = vf; c.fillRect(cx - 0.5 * m, cy - L * 0.3, 1 * m, L * 0.6);
    c.fillStyle = 'rgba(245,250,255,1)'; c.beginPath(); c.arc(cx, cy, 2.2 * m, 0, TAU); c.fill(); }
  c.lineCap = 'round';
  for (const st of STARS) {
    const x = cx + st.x * R, y = cy + st.y * R; if (x < x0 - 40 || x > x0 + w + 40 || y < y0 - 40 || y > y0 + h + 40) continue;
    const r = (0.45 + st.b * 1.5) * k, al = 0.35 + st.b * 0.65;
    if (streak > 0.01) { const f = 1 + streak * (0.12 + st.b * 0.3); c.strokeStyle = `rgba(${st.c},${al})`; c.lineWidth = r * 1.6; c.beginPath(); c.moveTo(x, y); c.lineTo(cx + (x - cx) * f, cy + (y - cy) * f); c.stroke(); continue; }
    if (st.b > 0.5) { c.fillStyle = `rgba(${st.c},${0.16 * al})`; c.beginPath(); c.arc(x, y, r * 3.2, 0, TAU); c.fill(); }
    c.fillStyle = `rgba(${st.c},${al})`; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }
}
let t0 = 0, phase = 'wait', it = 0, waitTimer = 0, introSounds = [];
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
  ['alarm', 'door'].forEach((n) => { SFX[n] ||= Object.assign(new Audio('/sfx/' + n + '.mp3'), { preload: 'auto' }); });
  introSound(0, () => sfx('alarm', 0.8));  // the alarm sounds just before the doors move
  introSound(0.9, () => sfx('door'));      // the bay doors unseal and slide open
}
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
  const open = sm(0.9, 3.4, it), zoom = 1 + Math.pow(sm(3.6, 5.6, it), 2.4) * 7, flashA = sm(5.0, 5.6, it);
  g.fillStyle = '#02040a'; g.fillRect(0, 0, W, H);
  // beyond the doors: still stars. The jump to hyperspace is the film, which starts the moment you are through
  drawStarfield(g, 0, 0, W, H, cx, cy, 620 * Math.pow(zoom, 0.6), 300 * Math.pow(zoom, 0.6), 1 + (zoom - 1) * 0.06, sm(5.0, 5.5, it));
  g.save(); g.translate(cx, cy); g.scale(zoom, zoom); g.translate(-cx, -cy);
  if (zoom < 6) drawDoors(open, it);
  g.restore();
  if (flashA > 0) { g.fillStyle = `rgba(220,239,255,${flashA})`; g.fillRect(0, 0, W, H); }
  if (it < 0.7) { g.fillStyle = `rgba(2,4,10,${1 - it / 0.7})`; g.fillRect(0, 0, W, H); }
  if (it >= INTRO) { phase = 'game'; cv.classList.remove('cover'); introSounds.forEach(clearTimeout); introSounds = []; cancelAnimationFrame(raf); beginGame(); }
}
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - t0) / 1000 || 0); t0 = now;
  if (phase === 'intro') { drawIntro(dt); return; }
}
function beginGame() {
  cv.classList.remove('cover'); cv.width = 1920; cv.height = 1080; g = cv.getContext('2d');
  // The film starts the moment you are through the doors (see tess-cut.js); #nocine turns it off for testing.
  const cine = !location.hash.includes('nocine');
  const cut = (o) => playCut({ cv, root, soundOn: () => ctx.soundOn(), ...(o || {}) });
  game = createGame(cv, g, { soundOn: () => ctx.soundOn(), leave: () => ctx.leave?.(), root, ...(cine ? { cutscene: cut, cutSeen } : {}) });
  if (location.hash.includes('tessdebug')) window.__tess = game.dbg;
  if (!on) return;
  game.start();
  if (!cine) return;
  // Every visit: the whole film, with the title flying in during the orbit, ending on the title screen (BEGIN, or CONTINUE with a saved game).
  game.playIntro({ flash: true });
}

// The button flight: the Interstellar room button in the rooms list is the cargo door. Its two halves slide apart, the whole page drifts toward the opening, then shoots through into hyperspace.
let flyRaf = 0, appEl = null, fromBtn = false, fx = null;
function flyFromButton(link) {
  appEl = document.getElementById('app'); if (!appEl) return false;
  const r = link.getBoundingClientRect(), ar = appEl.getBoundingClientRect(); if (!r.width) return false;
  appEl.style.setProperty('transform-origin', `${r.left + r.width / 2 - ar.left}px ${r.top + r.height / 2 - ar.top}px`); appEl.style.setProperty('will-change', 'transform');
  const t0f = performance.now(); let handed = false;
  // The page is blown up many times as you fly in, which would smear a picture inside the button. So the stars are drawn on a
  // full-screen layer at full sharpness, and only shown through the gap between the two door halves.
  fx = document.createElement('canvas'); fx.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:8990;pointer-events:none';
  const dpr = Math.min(2, window.devicePixelRatio || 1), fc = fx.getContext('2d'); let fw = 0, fh = 0; document.body.append(fx);
  const bx0 = r.left + r.width / 2, by0 = r.top + r.height / 2;
  const stars = (sc, t) => {
    const vw = window.innerWidth, vh = window.innerHeight; if (fw !== vw || fh !== vh) { fw = vw; fh = vh; fx.width = Math.round(vw * dpr); fx.height = Math.round(vh * dpr); }
    fc.setTransform(dpr, 0, 0, dpr, 0, 0); fc.clearRect(0, 0, vw, vh);
    const lk = document.querySelector('a.roomlink.cargo'), dl = lk?.querySelector('.cdoor.l'), dr = lk?.querySelector('.cdoor.r'); if (!lk || !dl || !dr) return;
    const b = lk.getBoundingClientRect(), l = dl.getBoundingClientRect(), rr = dr.getBoundingClientRect(), bw = 2 * sc;
    const x0 = Math.max(b.left + bw, l.right - 0.5, 0), x1 = Math.min(b.right - bw, rr.left + 0.5, vw), y0 = Math.max(b.top + bw, 0), y1 = Math.min(b.bottom - bw, vh); if (x1 - x0 < 0.5 || y1 <= y0) return;
    fc.save(); fc.beginPath(); fc.roundRect(b.left + bw, b.top + bw, b.width - 2 * bw, b.height - 2 * bw, 6 * sc); fc.clip(); fc.beginPath(); fc.rect(x0, y0, x1 - x0, y1 - y0); fc.clip();
    const grow = Math.pow(sc, 0.6), base = Math.max(300, Math.hypot(vw, vh) / 11);
    drawStarfield(fc, x0, y0, x1 - x0, y1 - y0, b.left + b.width / 2, b.top + b.height / 2, base * grow, 120 * grow, 0.8 + 0.2 * Math.pow(sc, 0.3), sm(4.35, 4.7, t));
    fc.restore();
  };
  scheduleSounds();
  const tick = (now) => {
    if (!on) return; const t = (now - t0f) / 1000;
    const lk = document.querySelector('a.roomlink.cargo'); if (lk && !lk.classList.contains('opening')) lk.classList.add('opening'); // the list can redraw while we fly: put the class back
    let sc = 1; if (t > 2.2) sc = 1 + 0.5 * Math.pow(Math.min(1, (t - 2.2) / 1.7), 1.6); // the doors are nearly open: start to drift forward, slowly
    if (t > 3.9) sc = 1.5 * Math.exp(3.7 * (t - 3.9)); // a moment after they are fully open: shoot through
    const mid = sm(3.4, 4.6, t), dx = (window.innerWidth / 2 - bx0) * mid, dy = (window.innerHeight / 2 - by0) * mid; // the opening drifts to the middle of the screen, where the film's hyperspace is centred
    appEl.style.setProperty('transform', `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sc.toFixed(3)})`); stars(sc, t);
    if (t > 4.7 && !handed) { // the bright opening fills the screen: hand over to the hyperspace screen
      handed = true; root = document.createElement('div'); root.className = 'sgl'; cv = document.createElement('canvas'); cv.width = 960; cv.height = 540; cv.className = 'sglcv cover'; g = cv.getContext('2d');
      const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sglleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
      root.append(cv, bye); document.body.append(root);
      fromBtn = true; phase = 'game'; introSounds.forEach(clearTimeout); introSounds = []; beginGame(); // straight into the film: no second flight
      const old = fx; fx = null; setTimeout(() => { old?.remove(); appEl?.style.removeProperty('transform'); appEl?.style.removeProperty('transform-origin'); appEl?.style.removeProperty('will-change'); document.querySelector('a.roomlink.cargo')?.classList.remove('opening'); }, 250);
      return;
    }
    flyRaf = requestAnimationFrame(tick);
  };
  flyRaf = requestAnimationFrame(tick); return true;
}
export function start(c) {
  if (on) return; ctx = c; on = true; phase = 'wait'; it = 0; fromBtn = false; loadDoors();
  if (!location.hash.includes('nocine')) preloadCut(); // fetch the film while the doors open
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
  on = false; clearTimeout(waitTimer); cancelAnimationFrame(flyRaf); fx?.remove(); fx = null; if (appEl) { appEl.style.removeProperty('transform'); appEl.style.removeProperty('transform-origin'); appEl.style.removeProperty('will-change'); } document.querySelector('a.roomlink.cargo')?.classList.remove('opening'); introSounds.forEach(clearTimeout); introSounds = []; phase = 'wait'; cancelAnimationFrame(raf); game?.stop(); game = null; while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  root?.remove(); root = cv = g = null;
}
