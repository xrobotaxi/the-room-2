// Cyberpunk 2.0 extras, loaded only while that theme is on: rain you can see (a canvas of falling streaks with little splashes
// along the bottom) and rain you can hear (soft noise, with sound on). Decoration only: it never takes a click.
let poll = 0, ctx = null, cv = null, raf = 0, running = false, ac = null, nodes = null, drops = [], splash = [], W = 0, H = 0, dpr = 1, onResize = null, onDown = null;
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === 'on'; } catch { return d; } };
export const seeOn = () => pref('rainsee', true);
export const hearOn = () => pref('rainhear', true);

function fit() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const n = Math.round(Math.min(380, Math.max(140, W * H / 3800)));
  drops = Array.from({ length: n }, () => mk(true));
}
function mk(anywhere) {
  const z = 0.4 + Math.random() * 0.9; // near drops are longer, faster and brighter
  return { x: Math.random() * (W + 200) - 100, y: anywhere ? Math.random() * H : -40 - Math.random() * 200, z, len: 10 + z * 18, v: 640 + z * 760, a: 0.1 + z * 0.24 };
}
let last = 0;
function frame(t) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const wind = 0.16; g.lineCap = 'round';
  for (const d of drops) {
    d.y += d.v * dt; d.x -= d.v * wind * dt;
    if (d.y > H) {
      if (Math.random() < 0.35 && H - 0 > 0) splash.push({ x: d.x, y: H - 2 - Math.random() * H * 0.22, r: 1, a: d.a * 0.9 });
      Object.assign(d, mk(false));
    }
    g.strokeStyle = `rgba(190, 235, 255, ${d.a})`; g.lineWidth = 0.7 + d.z * 0.9;
    g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x + d.len * wind, d.y - d.len); g.stroke();
  }
  for (let i = splash.length - 1; i >= 0; i--) {
    const s = splash[i]; s.r += 38 * dt; s.a -= 0.9 * dt;
    if (s.a <= 0) { splash.splice(i, 1); continue; }
    g.strokeStyle = `rgba(150, 225, 255, ${s.a * 0.6})`; g.lineWidth = 0.8;
    g.beginPath(); g.ellipse(s.x, s.y, s.r, s.r * 0.28, 0, 0, Math.PI * 2); g.stroke();
  }
  if (splash.length > 120) splash.splice(0, splash.length - 120);
}
function startSee() {
  if (cv || !seeOn()) return;
  cv = document.createElement('canvas'); cv.className = 'rainfx-canvas'; cv.setAttribute('aria-hidden', 'true');
  document.body.append(cv); fit(); onResize = () => fit(); addEventListener('resize', onResize);
  last = performance.now(); raf = requestAnimationFrame(frame);
}
function stopSee() { cancelAnimationFrame(raf); raf = 0; if (onResize) removeEventListener('resize', onResize); onResize = null; cv?.remove(); cv = null; drops = []; splash = []; }

function audio() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function startHear() {
  if (nodes || !hearOn() || !ctx.soundOn()) return;
  const a = audio(); if (!a || a.state === 'suspended') return;
  const b = a.createBuffer(1, a.sampleRate * 4, a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const mkSrc = () => { const s = a.createBufferSource(); s.buffer = b; s.loop = true; return s; };
  const hiss = mkSrc(), patter = mkSrc(), hp = a.createBiquadFilter(), lp = a.createBiquadFilter(), lp2 = a.createBiquadFilter(), g = a.createGain(), g1 = a.createGain(), g2 = a.createGain();
  hp.type = 'highpass'; hp.frequency.value = 1400; lp.type = 'lowpass'; lp.frequency.value = 9000; lp2.type = 'lowpass'; lp2.frequency.value = 700;
  g1.gain.value = 0.55; g2.gain.value = 0.9;
  g.gain.setValueAtTime(0.0001, a.currentTime); g.gain.exponentialRampToValueAtTime(0.11, a.currentTime + 2.5);
  hiss.connect(hp).connect(lp).connect(g1).connect(g); patter.connect(lp2).connect(g2).connect(g); g.connect(a.destination);
  hiss.start(); patter.start(0, 1.3); nodes = { hiss, patter, g };
}
function stopHear() {
  if (!nodes) return; const n = nodes; nodes = null;
  try { n.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.4); } catch { /* ignore */ }
  setTimeout(() => { for (const s of [n.hiss, n.patter]) { try { s.stop(); } catch { /* already stopped */ } } }, 1800);
}
export function sync() {
  if (!running) return;
  const inApp = document.body.classList.contains('appview'); // the picture and the rain only belong inside the app, not on the sign-in or landing pages
  if (inApp && seeOn()) startSee(); else stopSee();
  if (inApp && hearOn() && ctx.soundOn()) startHear(); else stopHear();
}
export function start(c) {
  ctx = c; if (running) { sync(); return; } running = true;
  // Browsers only allow sound after a click or key press, so the rain fades in on the first one.
  onDown = () => { if (running && document.body.classList.contains('appview') && hearOn() && ctx.soundOn()) { audio(); startHear(); } };
  addEventListener('pointerdown', onDown, { once: true }); addEventListener('keydown', onDown, { once: true });
  sync(); poll = setInterval(sync, 1500);
}
export function stop() {
  if (!running) return; running = false; clearInterval(poll);
  removeEventListener('pointerdown', onDown); removeEventListener('keydown', onDown);
  stopSee(); stopHear();
}
