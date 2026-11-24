// Haunted Hours jump-scare sequence. Loaded only when the person has ticked the jump-scare box (off by default), the effects are on
// ("Raise the dead", not the calm version) and the extra scares are on. Everything is drawn on this page only.
//
//   10:00  the second blackout (public/haunt.js); while it is dark a small, dark figure appears far back in the cemetery
//   11:00  Alexa writes "YOU SHOULD GET OUT!", a second later "NOW!!!!!", and a whisper is heard
//   12:00  third blackout: the figure walks forward (footsteps) and is standing on the star when the lights come back
//   13:00  fourth blackout: 2 seconds of black, then her face with a scream for 2 seconds, then the room comes back and she is gone
// The same sequence also starts at midnight and at 3 a.m. (the figure appears after the bells and the long blackout, then a minute apart).
// Each step waits for the tab to be visible and no dialog to be open. If the tab stays hidden for a minute the sequence is dropped.

const NS = 'http://www.w3.org/2000/svg';
const FRAMES = 10, FW = 232, FH = 560; // nun_01 stands, nun_02..09 walk, nun_10 stands (a different pose); each image is 232 x 560
// Where she stands in the picture, in the picture's own units (the same ones the pentagram uses): far back, and on the star.
const GEO = { wide: { x: 836, y0: 520, h0: 40, y1: 735, h1: 330 }, tall: { x: 470, y0: 905, h0: 70, y1: 1290, h1: 470 } };

const PULL = true; // room 666 only: she pulls the chat toward her and lets it snap back. false = the plain standing wait
let ctx = null, running = false, busy = false, pv = new Set(), ac = null, bufs = {}, loaded = false, raf = 0, poll = 0;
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
  const g = geo(); fig.on = show; // she is "there" even if the picture is being redrawn right now (a new room, a turned phone); place() draws her as soon as it exists
  if (!g) { clearInterval(poll); if (show) { fig.y = 0; fig.frame = 1; fig.op = 0.55; fig.pending = true; poll = setInterval(() => { if (geo()) { clearInterval(poll); figure(true); } }, 500); } return; }
  fig.pending = false;
  if (show) { fig.y = g.y0; fig.frame = 1; fig.op = 0.55; }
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
function stage0() { busy = true; ctx.lights?.(); later(() => figure(true), 1800); after(60, stage1); } // 10:00, in the dark of the second blackout
function midnightStart(tight = false) { // 12:00 a.m. and 3:00 a.m.: the bells and the long blackout come from haunt.js, so she appears after them
  if (busy || !ready()) return; busy = true; later(() => figure(true), 17000); after(tight ? 33.75 : 77, () => stage1(true, tight));
}
function stage1(chain = true, tight = false) { // 11:00
  play('whisper', 0.55);
  ctx.say?.('YOU SHOULD GET OUT!');
  later(() => ctx.say?.('NOW!!!!!'), 1300);
  if (chain) after(tight ? 23.8 : 60, () => stage2(true, tight));
}
function stage2(chain = true, tight = false) { // 12:00
  if (!fig.on || fig.pending) figure(true); // however she got missed before, she is in the cemetery now
  // The screen is black. Each time her foot lands (the footsteps recording has steps at about 0.05, 0.7, 1.43 and 2.23 seconds) the dark
  // lets go for an instant and shows her one step closer; after the fourth she is standing on the star and the dark fades away.
  const g = geo(), d = add(el('div', 'hj-dark walk')), y0 = g ? g.y0 : 0, y1 = g ? g.y1 : 0;
  later(() => { d.remove(); nodes.delete(d); }, 5200);
  const START = 350, STEPS = [50, 700, 1430, 2230], FRAMES_AT = [1, 3, 6, 10], P = [0, 0.34, 0.67, 1]; // four looks: far back, a little closer, closer still, then standing on the star
  later(() => play('footsteps', 0.5), START);
  STEPS.forEach((t, k) => later(() => {
    fig.y = y0 + (y1 - y0) * P[k]; fig.frame = FRAMES_AT[k]; fig.op = 0.55 + 0.4 * P[k]; place();
    d.style.opacity = '0.04'; later(() => { d.style.opacity = k === STEPS.length - 1 ? '0.04' : '1'; }, 230);
  }, START + t - 40));
  later(() => { d.style.transition = 'opacity 1s linear'; d.style.opacity = '0'; }, START + 2230 + 500);
  if (tight && PULL) later(pullChat, START + 2230 + 2600);
  if (chain) after(tight ? 12.5 : 60, stage3); // room 666: the scare comes about 12 s after she reaches the star
}

// ---------- room 666: she stretches both hands out, drags the chat toward her, holds it a moment, then lets it go ----------
// The pose is a picture made for this (public/haunt/nun_pull.webp, same woman, arms out); here it is swapped in over her standing picture.
function pullChat() { // she stays where she stands, on the star, and drags the chat board back toward her with her power; she never comes in front of it
  const chat = document.querySelector('.panel.chat'), grp = document.querySelector('.hcpic .hnun'), m = grp?.getScreenCTM();
  if (!chat || !grp || !m || !fig.on) return;
  const a = new DOMPoint(-FW / 2, -FH).matrixTransform(m), b = new DOMPoint(FW / 2, 0).matrixTransform(m), cr = chat.getBoundingClientRect();
  const H = b.y - a.y; if (!(H > 40)) return; const ox = (a.x + b.x) / 2 - cr.left, oy = a.y + H * 0.45 - cr.top; // the board is drawn toward her chest
  const anims = [], go = (node, kf, opt) => { const an = node.animate(kf, { fill: 'both', ...opt }); anims.push(an); return an; };
  const PW = FH * 480 / 1048, pim = document.createElementNS('http://www.w3.org/2000/svg', 'image'); // her pose with the arms held out, laid over the standing picture
  pim.setAttribute('href', '/haunt/nun_pull.webp'); pim.setAttribute('x', -PW / 2); pim.setAttribute('y', -FH); pim.setAttribute('width', PW); pim.setAttribute('height', FH); pim.style.setProperty('opacity', '0'); pim.style.setProperty('visibility', 'hidden'); grp.append(pim);
  const standing = [...grp.children].filter((n) => n !== pim), arms = (on) => { standing.forEach((n) => on ? n.style.setProperty('visibility', 'hidden') : n.style.removeProperty('visibility')); pim.style.setProperty('opacity', on ? '1' : '0'); pim.style.setProperty('visibility', on ? 'visible' : 'hidden'); };
  const cleanup = () => { anims.forEach((an) => an.cancel()); chat.style.removeProperty('transform-origin'); arms(false); pim.remove(); };
  nodes.add({ remove: cleanup }); chat.style.setProperty('transform-origin', `${ox.toFixed(0)}px ${oy.toFixed(0)}px`);
  const pulled = 'perspective(900px) translateZ(-250px) rotateX(5deg)', glow = (k) => `brightness(${1 + 0.5 * k}) drop-shadow(0 0 ${(8 + 22 * k).toFixed(0)}px rgba(255,40,30,${(0.25 + 0.55 * k).toFixed(2)}))`;
  go(grp, [{ filter: glow(0) }, { filter: glow(0.5) }, { filter: glow(0.2) }], { duration: 1300, easing: 'ease-in-out' }); // her eyes and hands brighten as she gathers her power
  synth((ac, t) => tone(ac, t, 38, 60, 1.6, 0.3, 'sine', 160));
  later(() => { arms(true); go(pim, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); }, 900); // she lifts her arms as the power gathers
  [[1400, 2, 6], [1900, 4, 7], [2400, 7, 8]].forEach(([at, px, n]) => later(() => { // the board begins to vibrate, harder each time
    go(chat, [{ transform: 'translate(0,0)' }, { transform: `translate(${-px}px, ${px / 2}px)` }, { transform: `translate(${px}px, ${-px / 2}px)` }, { transform: 'translate(0,0)' }], { duration: 90, iterations: n * 2 + 3, composite: 'replace' });
    go(grp, [{ filter: glow(0.2) }, { filter: glow(0.8) }, { filter: glow(0.3) }], { duration: 250, iterations: 2 });
  }, at));
  later(() => { // the pull: the whole board slides back into the picture toward her, darker, and is held there
    go(chat, [{ transform: 'none', filter: 'none' }, { transform: pulled, filter: 'brightness(.4) saturate(.5)' }], { duration: 1000, easing: 'cubic-bezier(.5,0,.8,.4)' });
    go(grp, [{ filter: glow(0.3) }, { filter: glow(1) }], { duration: 1000, easing: 'ease-in' });
    synth((ac, t) => tone(ac, t, 60, 36, 1.0, 0.34, 'sine', 200));
  }, 3100);
  later(() => go(chat, [{ transform: pulled }, { transform: `${pulled} translateX(-5px)` }, { transform: `${pulled} translateX(5px)` }, { transform: pulled }], { duration: 140, iterations: 10, composite: 'replace' }), 4100);
  later(() => { // she lets go: it snaps back with a bounce and a thud
    go(chat, [{ transform: pulled, filter: 'brightness(.4) saturate(.5)' }, { transform: 'scale(1.03)', filter: 'none', offset: .55 }, { transform: 'none', filter: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1)' });
    go(grp, [{ filter: glow(1) }, { filter: glow(0) }], { duration: 700 });
    arms(false); // her arms drop
    thud();
  }, 5600);
  later(cleanup, 6300);
}
// ---------- the scare itself: silence, a fake-out, then the real one at the very instant it goes dark, and an aftershock ----------
function synth(fn) { const a = audio(); if (a) try { fn(a, a.currentTime); } catch { /* optional sound */ } }
function tone(a, t, f0, f1, secs, peak, type = 'sine', lp) {
  const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + secs);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  let out = o; if (lp) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); out = f; }
  out.connect(g).connect(a.destination); o.start(t); o.stop(t + secs + 0.05);
}
const thud = () => synth((a, t) => { tone(a, t, 80, 38, 0.5, 0.55); tone(a, t + 0.02, 1400, 300, 0.08, 0.12, 'square'); });
function flashBranch() { // a black branch lashes across the screen for a blink: a false alarm
  const d = add(el('div', 'hj-branch')); d.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M104 8 C70 14 48 30 30 62 M70 18 C62 34 58 46 40 56 M92 22 C84 40 80 52 64 66 M100 40 C80 44 70 60 52 78" stroke="#000" stroke-width="3.4" fill="none" stroke-linecap="round"/></svg>';
  later(() => { d.remove(); nodes.delete(d); }, 300);
}
function hand() { // a pale hand slides in from the edge of the screen and is gone
  const d = add(el('div', 'hj-hand')); d.innerHTML = '<svg viewBox="0 0 120 80"><g fill="#b8b0a2" stroke="#4a443c" stroke-width="1"><path d="M120 6 L52 12 Q44 13 45 18 Q46 22 54 22 L120 24Z"/><path d="M120 24 L40 30 Q31 31 32 36 Q33 41 42 41 L120 42Z"/><path d="M120 42 L44 49 Q35 50 36 55 Q37 59 46 59 L120 60Z"/><path d="M120 60 L56 66 Q48 67 49 72 Q50 76 58 76 L120 76Z"/></g></svg>';
  later(() => { d.remove(); nodes.delete(d); }, 900);
}
function stage3() { // 13:00
  const body = document.body; body.classList.add('hj-silent'); // every other sound stops: she is standing on the star in the quiet
  later(() => { // the real one: the dark and her face arrive on the same frame, with the scream
    const d = add(el('div', 'hj-dark scare')), img = el('img', 'hj-face'); img.alt = ''; img.src = '/haunt/face.webp'; d.append(img);
    const a = audio(), when = a && bufs.scream ? a.currentTime + 0.12 : 0;
    if (when) play('scream', 0.85, 0.12);
    const lag = when ? (a.outputLatency || a.baseLatency || 0) : 0;
    const show = () => {
      if (!d.isConnected) return; d.classList.add('show'); figure(false);
      { const au = audio(); if (au) { const t = au.currentTime; tone(au, t, 62, 28, 0.9, 1.0); tone(au, t, 1500, 2800, 0.7, 0.3, 'sawtooth'); tone(au, t, 180, 90, 0.5, 0.5, 'square'); } try { navigator.vibrate?.([220, 50, 320]); } catch { /* not supported */ } } // a bass hit and a shriek under the scream, like the maze
      later(() => { d.remove(); nodes.delete(d); body.classList.remove('hj-silent'); }, 2600);
      later(() => { busy = false; }, 2600 + 1200);
    };
    if (when) { const wait = () => { if (!d.isConnected) return; if (a.currentTime >= when + lag) show(); else raf = requestAnimationFrame(wait); }; raf = requestAnimationFrame(wait); later(show, 600); } else show();
  }, 2500);
  later(() => body.classList.remove('hj-silent'), 12000); // safety
}
export function trigger(name) { // used by tests and by the "Preview" button
  if (!running) return;
  ({ pull: pullChat, figure: () => figure(true), stage1: () => stage1(false), stage2: () => stage2(false), stage3, midnight: () => midnightStart(), midnight666: () => midnightStart(true) })[name]?.();
}
export function preview() { // the whole thing in about 15 seconds, and it can be run again and again without leaving anything behind
  if (!running) return;
  clearScene(); figure(true);
  for (const [fn, ms] of [[() => stage2(false), 2500], [stage3, 9500]]) { const t = later(fn, ms); pv.add(t); }
}
function clearScene() { // wipe anything a previous run left: pending preview steps, overlays, the walk, sounds
  for (const t of pv) clearTimeout(t); pv.clear();
  cancelAnimationFrame(raf); for (const n of nodes) n.remove(); nodes.clear();
  for (const s of sources) { try { s.stop(); } catch { /* already ended */ } } sources.clear();
  figure(false);
}
export function start(c) {
  ctx = c; if (running) return; running = true;
  preload();
  const wake = () => { if (ac?.state === 'suspended') ac.resume(); };
  for (const ev of ['pointerdown', 'keydown']) { document.addEventListener(ev, wake, true); listeners.push(() => document.removeEventListener(ev, wake, true)); }
  // The jump scare now belongs to the room named 666 alone (it has its own times, driven from the page). Other rooms no longer get the 10-minute build-up.
  const tick = () => { // at 12:00 a.m. and 3:00 a.m. the sequence starts again, once per hour
    later(() => {
      const d = new Date();
      const e = ctx.f13?.() ? 59 : 0, hh = (d.getHours() + (e ? 1 : 0)) % 24;
      if (d.getMinutes() === e && (hh === 0 || hh === 3)) {
        const key = 'jumpmid:' + d.toDateString() + d.getHours();
        try { if (!sessionStorage.getItem(key) && ready() && !busy && ctx.is666?.()) { sessionStorage.setItem(key, '1'); midnightStart(); } } catch { /* storage unavailable */ }
      }
      tick();
    }, 20000 + Math.random() * 15000);
  };
  tick();
}
export function stop() {
  document.body.classList.remove('hj-silent');
  if (!running) return; running = false; busy = false; pv.clear();
  for (const t of timers) clearTimeout(t); timers.clear(); cancelAnimationFrame(raf); clearInterval(poll);
  for (const n of nodes) n.remove(); nodes.clear();
  for (const s of sources) { try { s.stop(); } catch { /* already ended */ } } sources.clear();
  while (listeners.length) listeners.pop()();
  fig.on = false; document.querySelector('.hcpic .hnun')?.remove();
}
