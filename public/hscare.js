// Haunted Hours jump-scare sequence. Loaded only when the person has ticked the jump-scare box (off by default), the effects are on
// ("Raise the dead", not the calm version) and the extra scares are on. Everything is drawn on this page only.
//
//   10:00  the second blackout (public/haunt.js); while it is dark a small, dark figure appears far back in the cemetery
//   11:00  Alexa writes "YOU SHOULD GET OUT!", a second later "NOW!!!!!", and a whisper is heard
//   12:00  third blackout: the figure walks forward (footsteps) and is standing on the star when the lights come back
//   13:00  fourth blackout: 2 seconds of black, then her face with a scream for 2 seconds, then the room comes back and she is gone
// Each step waits for the tab to be visible and no dialog to be open. If the tab stays hidden for a minute the sequence is dropped.

const NS = 'http://www.w3.org/2000/svg';
const FRAMES = 10, FW = 232, FH = 560; // nun_01 stands, nun_02..09 walk, nun_10 stands (a different pose); each image is 232 x 560
// Where she stands in the picture, in the picture's own units (the same ones the pentagram uses): far back, and on the star.
const GEO = { wide: { x: 836, y0: 520, h0: 40, y1: 735, h1: 330 }, tall: { x: 470, y0: 905, h0: 70, y1: 1290, h1: 470 } };

let ctx = null, running = false, ac = null, bufs = {}, loaded = false, raf = 0, poll = 0;
const timers = new Set(), nodes = new Set(), sources = new Set(), listeners = [];
const fig = { on: false, y: 0, frame: 1, op: 0.55 };

function later(fn, ms) { const t = setTimeout(() => { timers.delete(t); if (running) { try { fn(); } catch { /* a scare must never break the page */ } } }, ms); timers.add(t); return t; }
const ready = () => document.visibilityState === 'visible' && document.body.classList.contains('horror') && !document.body.classList.contains('horrorcalm') && !document.querySelector('dialog[open]');
function after(sec, fn, tries = 12) { later(() => { if (ready()) fn(); else if (tries > 0) after(5, fn, tries - 1); else stop(); }, sec * 1000); }
function add(node) { document.body.append(node); nodes.add(node); return node; }
function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }

// ---------- sound ----------
function audio() {
  if (!ctx?.soundOn()) return null;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; }
}
async function preload() {
  if (loaded) return; loaded = true;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  for (const n of ['scream', 'footsteps', 'whisper']) {
    try { const r = await fetch(`/haunt/${n}.mp3`); bufs[n] = await ac.decodeAudioData(await r.arrayBuffer()); } catch { /* that sound is optional */ }
  }
  const f = new Image(); f.src = '/haunt/face.webp'; try { await f.decode(); } catch { /* shown anyway */ }
}
function play(name, gain, at = 0) {
  const a = audio(), b = bufs[name]; if (!a || !b) return;
  const s = a.createBufferSource(), g = a.createGain(); s.buffer = b; g.gain.value = gain; s.connect(g).connect(a.destination);
  sources.add(s); s.onended = () => sources.delete(s); s.start(a.currentTime + at);
}

// ---------- the figure, drawn inside the cemetery picture so it sits on the ground and scales with it ----------
function geo() { const svg = document.querySelector('.hcpic'); if (!svg) return null; const vb = svg.viewBox.baseVal; return { svg, ...(vb.width < vb.height ? GEO.tall : GEO.wide) }; }
function place() {
  const g = geo(); if (!g) return;
  let grp = g.svg.querySelector('.hnun');
  if (!grp) { // the picture is redrawn when a phone is turned, so the figure is rebuilt on demand
    grp = document.createElementNS(NS, 'g'); grp.setAttribute('class', 'hnun');
    for (let i = 1; i <= FRAMES; i++) { const im = document.createElementNS(NS, 'image'); im.setAttribute('href', `/haunt/nun_${String(i).padStart(2, '0')}.webp`); im.setAttribute('x', -FW / 2); im.setAttribute('y', -FH); im.setAttribute('width', FW); im.setAttribute('height', FH); grp.append(im); }
    g.svg.append(grp);
  }
  const h = g.h0 + (fig.y - g.y0) * (g.h1 - g.h0) / (g.y1 - g.y0);
  grp.setAttribute('transform', `translate(${g.x} ${fig.y.toFixed(1)}) scale(${(h / FH).toFixed(4)})`);
  grp.setAttribute('opacity', fig.on ? fig.op.toFixed(2) : '0');
  [...grp.children].forEach((im, i) => im.setAttribute('visibility', i + 1 === fig.frame ? 'visible' : 'hidden'));
}
function figure(show) {
  const g = geo(); if (!g) return;
  fig.on = show; if (show) { fig.y = g.y0; fig.frame = 1; fig.op = 0.55; }
  place(); clearInterval(poll); if (show) poll = setInterval(place, 1000);
}
function walk(ms) {
  const g = geo(); if (!g) return; const t0 = performance.now(), y0 = fig.y;
  cancelAnimationFrame(raf);
  const tick = (now) => {
    if (!running) return; const e = now - t0, p = Math.min(1, e / ms);
    fig.y = y0 + (g.y1 - y0) * p; fig.op = 0.55 + 0.4 * p;
    fig.frame = p >= 1 ? 10 : 2 + Math.floor(e / 175) % 8; // one stride (two steps) every 1.4 seconds
    place(); if (p < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

// ---------- the steps ----------
function stage0() { ctx.lights?.(); later(() => figure(true), 1800); after(60, stage1); } // 10:00, in the dark of the second blackout
function stage1() { // 11:00
  play('whisper', 0.55);
  ctx.say?.('YOU SHOULD GET OUT!');
  later(() => ctx.say?.('NOW!!!!!'), 1300);
  after(60, stage2);
}
function stage2() { // 12:00
  const d = add(el('div', 'hj-dark walk')); later(() => { d.remove(); nodes.delete(d); }, 4800);
  later(() => { play('footsteps', 0.5); walk(2800); }, 350);
  after(60, stage3);
}
function stage3() { // 13:00
  const d = add(el('div', 'hj-dark scare')), img = el('img', 'hj-face'); img.alt = ''; img.src = '/haunt/face.webp'; d.append(img);
  play('scream', 0.8, 2); // the first 2 seconds are black; the scream and the face land together on the third second
  later(() => d.classList.add('show'), 2000);
  later(() => figure(false), 800); // she is gone when the lights return
  later(() => { d.remove(); nodes.delete(d); }, 4600);
}
export function trigger(name) { // used by tests and by the "Preview" button
  if (!running) return;
  ({ figure: () => figure(true), stage1, stage2, stage3 })[name]?.();
}
export function preview() { // the whole thing in about 15 seconds
  if (!running) return;
  figure(true); later(stage2, 2500); later(stage3, 9500);
}
export function start(c) {
  ctx = c; if (running) return; running = true;
  preload();
  const wake = () => { if (ac?.state === 'suspended') ac.resume(); };
  for (const ev of ['pointerdown', 'keydown']) { document.addEventListener(ev, wake, true); listeners.push(() => document.removeEventListener(ev, wake, true)); }
  after(600, stage0);
}
export function stop() {
  if (!running) return; running = false;
  for (const t of timers) clearTimeout(t); timers.clear(); cancelAnimationFrame(raf); clearInterval(poll);
  for (const n of nodes) n.remove(); nodes.clear();
  for (const s of sources) { try { s.stop(); } catch { /* already ended */ } } sources.clear();
  while (listeners.length) listeners.pop()();
  fig.on = false; document.querySelector('.hcpic .hnun')?.remove();
}
