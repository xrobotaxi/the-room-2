// Haunted Hours extras: small scares that come and go on their own. Everything here is decoration on top of the page:
// it never moves or changes anything you use, ignores the mouse and keyboard, and stops the moment the theme or the effects are turned off.
//
//   watcher   the eyes at the edge of the screen grow nearer the longer you stay; look straight at them and they are gone
//   hands     wet red handprints appear on the glass and fade
//   lights    the screen goes dark for a moment, only the circle stays lit, and a figure stands there when it returns
//   scratch   claw marks rake across a panel
//   whisper   faint words from your own chat surface in the fog
//   hidden    rare things: a name on a gravestone, a message from the spirit, a door in the cemetery
//   midnight  at midnight and 3 a.m. a bell tolls, the circle flares and the lights die
//   cursor    a pale ghost of your pointer follows, and now and then wanders off
//   sounds    scare sounds, a different sound when an AI replies, and (off by default) quiet breathing and whispers

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const pref = (k, dflt) => { try { const v = localStorage.getItem(k); return v === null ? dflt : v === 'on'; } catch { return dflt; } };
export const scaresOn = () => pref('scares', true);
export const soundsOn = () => pref('hsound', true);
export const ambientOn = () => pref('hambient', false);

let ctx = null, layer = null, ac = null, timers = new Set(), running = false, near = 0, nearTimer = 0, eyesGone = 0, lastKey = 0, lastMove = 0;
const listeners = [];

function later(fn, ms) { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; }
function every(minS, maxS, first, fn) {
  const go = (s) => later(() => { if (!running) return; if (document.visibilityState === 'visible' && document.body.classList.contains('horror') && !document.querySelector('dialog[open]')) { try { fn(); } catch { /* a scare must never break the page */ } } go(rand(minS, maxS)); }, s * 1000);
  go(first);
}
function on(target, ev, fn, opt) { target.addEventListener(ev, fn, opt); listeners.push(() => target.removeEventListener(ev, fn, opt)); }

function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
function drop(node, ms) { layer.append(node); later(() => node.remove(), ms); return node; }
function rects() { return [...document.querySelectorAll('.shell .panel, .topbar')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 80 && r.height > 60); }

// ---------- sound ----------
function audio() {
  if (!ctx.soundOn()) return null;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; }
}
function noise(a, secs) {
  const b = a.createBuffer(1, Math.floor(a.sampleRate * secs), a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(); s.buffer = b; return s;
}
function swell(a, { at = a.currentTime, secs, type = 'bandpass', f0, f1, q = 1, peak, rise = 0.4 }) {
  const n = noise(a, secs + 0.1), f = a.createBiquadFilter(), g = a.createGain();
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + secs);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + secs * rise); g.gain.exponentialRampToValueAtTime(0.0001, at + secs);
  n.connect(f).connect(g).connect(a.destination); n.start(at); n.stop(at + secs + 0.1);
}
function tone(a, { at = a.currentTime, f0, f1, secs, peak, type = 'sine', lp }) {
  const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, at); if (f1) o.frequency.exponentialRampToValueAtTime(f1, at + secs);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.05, secs / 4)); g.gain.exponentialRampToValueAtTime(0.0001, at + secs);
  let out = o; if (lp) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); out = f; }
  out.connect(g).connect(a.destination); o.start(at); o.stop(at + secs + 0.05);
}
const SOUND = {
  exhale(a) { swell(a, { secs: 1.5, f0: 1100, f1: 260, q: 0.7, peak: 0.13 }); },
  snuff(a) { swell(a, { secs: 0.22, type: 'highpass', f0: 2500, f1: 4000, peak: 0.18, rise: 0.1 }); tone(a, { f0: 90, f1: 50, secs: 0.3, peak: 0.12 }); },
  scratch(a) { const t = a.currentTime; for (let i = 0; i < 4; i++) swell(a, { at: t + 0.12 + i * 0.07, secs: 0.4, f0: 2600 + i * 300, f1: 1700, q: 2.2, peak: 0.1, rise: 0.15 }); },
  bell(a) { const t = a.currentTime; for (const [m, v] of [[1, 1], [2.76, 0.5], [5.4, 0.3], [0.5, 0.6]]) tone(a, { at: t, f0: 196 * m, secs: 4.5 / (0.6 + m * 0.4), peak: 0.1 * v }); },
  breath(a) { const t = a.currentTime; swell(a, { at: t, secs: 1.8, f0: 600, f1: 900, q: 0.8, peak: 0.05, rise: 0.6 }); swell(a, { at: t + 2.1, secs: 2.2, f0: 900, f1: 380, q: 0.8, peak: 0.055, rise: 0.3 }); },
  whisper(a) { const t = a.currentTime; for (let i = 0; i < 5; i++) swell(a, { at: t + i * rand(0.18, 0.3), secs: rand(0.18, 0.4), f0: rand(2200, 3600), f1: rand(1800, 3000), q: 3, peak: 0.035, rise: 0.4 }); },
  creak(a) { const t = a.currentTime; tone(a, { at: t, f0: 62, f1: rand(85, 110), secs: 1.1, peak: 0.05, type: 'sawtooth', lp: 380 }); tone(a, { at: t + 0.5, f0: 98, f1: 70, secs: 0.6, peak: 0.03, type: 'sawtooth', lp: 300 }); },
  crow(a) { const t = a.currentTime; for (let i = 0; i < 3; i++) tone(a, { at: t + i * 0.32, f0: 480, f1: 300, secs: 0.24, peak: 0.045, type: 'sawtooth', lp: 1300 }); },
};
function play(name) { const a = audio(); if (a) SOUND[name]?.(a); }
export function replySound() { if (!running || !soundsOn()) return; play(Math.random() < 0.6 ? 'exhale' : 'snuff'); }

// ---------- the scares ----------
const HAND = '<svg viewBox="0 0 100 130" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g fill="#7a0f14"><ellipse cx="50" cy="88" rx="26" ry="31"/><rect x="18" y="38" width="12" height="44" rx="6" transform="rotate(-18 24 82)"/><rect x="33" y="14" width="12" height="62" rx="6" transform="rotate(-5 39 76)"/><rect x="50" y="10" width="12" height="64" rx="6" transform="rotate(4 56 74)"/><rect x="66" y="22" width="12" height="56" rx="6" transform="rotate(14 72 76)"/><rect x="76" y="62" width="12" height="34" rx="6" transform="rotate(62 82 80)"/></g><g fill="#7a0f14"><rect x="38" y="110" width="4" height="20" rx="2"/><rect x="58" y="112" width="3" height="16" rx="1.5"/></g></svg>';
function hands() {
  const r = pick(rects()); if (!r) return;
  const e = el('div', 'haunt-hand', HAND), w = rand(60, 100), flip = Math.random() < 0.5 ? -1 : 1;
  e.style.width = w + 'px'; e.style.left = rand(r.left + 10, Math.max(r.left + 11, r.right - w - 10)) + 'px'; e.style.top = rand(r.top + 10, Math.max(r.top + 11, r.bottom - w * 1.3 - 10)) + 'px';
  e.style.transform = `rotate(${rand(-20, 20)}deg) scaleX(${flip})`;
  drop(e, 14000);
  if (Math.random() < 0.5) later(() => { if (!running) return; const e2 = el('div', 'haunt-hand', HAND); e2.style.width = w * 0.9 + 'px'; e2.style.left = parseFloat(e.style.left) + w * 0.6 + 'px'; e2.style.top = parseFloat(e.style.top) + w * 0.25 + 'px'; e2.style.transform = `rotate(${rand(-25, 25)}deg) scaleX(${-flip})`; drop(e2, 12000); }, 1500);
}
function scratches() {
  const r = pick(rects()); if (!r) return;
  const w = Math.min(r.width * 0.7, 260), x = rand(r.left + 10, Math.max(r.left + 11, r.right - w - 10)), y = rand(r.top + 10, Math.max(r.top + 11, r.bottom - w - 10));
  let paths = '';
  for (let i = 0; i < 4; i++) paths += `<path pathLength="1" d="M${20 + i * 22} 8 C ${30 + i * 22} 60 ${10 + i * 22} 120 ${36 + i * 22} 190" class="hs" fill="none" stroke="#4a0b0e" stroke-width="${3.4 - i * 0.2}" stroke-linecap="round"/><path pathLength="1" d="M${23 + i * 22} 8 C ${33 + i * 22} 60 ${13 + i * 22} 120 ${39 + i * 22} 190" class="hs hs2" fill="none" stroke="#c4302f" stroke-opacity=".55" stroke-width="1" stroke-linecap="round"/>`;
  const e = el('div', 'haunt-scratch', `<svg viewBox="0 0 130 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${paths}</svg>`);
  e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.width = w + 'px'; e.style.transform = `rotate(${rand(-30, 30)}deg)`;
  e.querySelectorAll('.hs').forEach((p, i) => p.style.setProperty('--d', (Math.floor(i / 2) * 0.12) + 's'));
  drop(e, 11000); if (soundsOn()) play('scratch');
}
const FIGURE = '<svg viewBox="0 0 80 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M40 20c-9 0-14 7-14 15 0 7 3 12 7 15-12 6-20 20-22 60l-8 62h74l-8-62c-2-40-10-54-22-60 4-3 7-8 7-15 0-8-5-15-14-15z" fill="#010001"/><circle cx="35" cy="34" r="1.8" fill="#ff3b30"/><circle cx="45" cy="34" r="1.8" fill="#ff3b30"/></svg>';
function figure(delay = 0) {
  later(() => {
    if (!running) return;
    const f = el('div', 'haunt-figure', FIGURE), left = Math.random() < 0.5;
    f.style.left = left ? rand(3, 16) + '%' : rand(82, 94) + '%'; f.style.height = rand(26, 36) + 'vh';
    drop(f, 900); if (soundsOn()) play('creak');
  }, delay);
}
function lights(long = false, withFigure = true) {
  const b = el('div', 'haunt-black' + (long ? ' long' : '')); drop(b, (long ? 7 : 3.4) * 1000);
  if (soundsOn() && !long) play('snuff');
  if (withFigure) figure((long ? 6.2 : 2.7) * 1000);
}
function whisperWord() {
  if (Date.now() - lastKey < 8000) return; // not while someone is typing
  const words = [...document.querySelectorAll('.msg:not(.system) .text')].slice(-25).flatMap((t) => (t.textContent || '').match(/[A-Za-z']{4,}/g) || []);
  if (!words.length) return;
  const w = el('div', 'haunt-word'), t = pick(words).toLowerCase();
  w.textContent = t; w.style.left = rand(6, 80) + '%'; w.style.top = rand(12, 82) + '%'; w.style.fontSize = rand(2.2, 4.2) + 'rem'; w.style.transform = `rotate(${rand(-8, 8)}deg)`;
  drop(w, 8500); if (ambientOn() && soundsOn()) play('whisper');
}
function hidden(force) {
  const kind = force || pick(['name', 'message', 'door']);
  if (kind === 'message') {
    const n = ctx.name || 'you', t = pick([`I SEE YOU, ${n.toUpperCase()}`, 'HE IS BEHIND YOU', 'WHO WROTE THIS', 'WE WERE HERE FIRST', 'DO NOT LOOK AWAY', 'SHE IS STILL HERE', `${n.toUpperCase()}... ${n.toUpperCase()}...`]);
    const m = el('div', 'haunt-message'); m.textContent = t; drop(m, 6500); if (soundsOn()) play('whisper');
  } else {
    const g = document.querySelector('.hext .h' + kind); if (!g) return;
    if (kind === 'name') { const tx = g.querySelector('text'); if (tx) tx.textContent = (ctx.name || 'YOU').toUpperCase(); }
    g.classList.add('on'); later(() => g.classList.remove('on'), kind === 'door' ? 9000 : 7000); if (soundsOn() && kind === 'door') play('creak');
  }
}
function midnight() {
  const key = 'midnight:' + new Date().toDateString() + new Date().getHours();
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* storage unavailable */ }
  const scene = document.querySelector('.horrorscene'), tolls = new Date().getHours() === 0 ? 12 : 3, n = Math.min(tolls, 6);
  scene?.classList.add('ritual'); later(() => scene?.classList.remove('ritual'), n * 2300 + 2000);
  for (let i = 0; i < n; i++) later(() => { if (soundsOn()) play('bell'); }, i * 2300);
  later(() => lights(true, true), n * 2300 + 500);
}
function ambient() {
  if (!ambientOn() || !soundsOn()) return;
  play(pick(['breath', 'whisper', 'creak', 'crow']));
}

// ---------- the watcher, the cursor ----------
function watcher() {
  const eyes = () => document.querySelector('.hwatch');
  nearTimer = setInterval(() => { if (!running) return; near = Math.min(1, near + 0.14); eyes()?.style.setProperty('--near', near.toFixed(2)); }, 60_000);
  on(document, 'pointermove', (e) => {
    const w = eyes(); if (!w || !w.classList.contains('open') || w.dataset.gone) return;
    const r = w.getBoundingClientRect(); if (!r.width) return;
    if (Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < 130) {
      w.dataset.gone = '1'; near = 0; w.style.setProperty('--near', '0'); eyesGone = later(() => { delete w.dataset.gone; }, 9000);
    }
  });
}
function cursor() {
  const g = el('div', 'haunt-cursor', '<svg viewBox="0 0 20 28" width="20" height="28" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M2 2v21l5-5 4 9 4-2-4-9h7z" fill="#d9d2c4" fill-opacity=".55" stroke="#000" stroke-opacity=".4"/></svg>');
  layer.append(g); let wander = 0;
  on(document, 'pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const now = performance.now(); lastMove = now;
    g.style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`; g.style.opacity = '1';
    if (now - wander > 40 && Math.random() < 0.5) { const d = el('i', 'haunt-dot'); d.style.left = e.clientX + 'px'; d.style.top = e.clientY + 'px'; layer.append(d); later(() => d.remove(), 1000); wander = now; }
  }, { passive: true });
  on(document, 'pointerleave', () => { g.style.opacity = '0'; });
  every(80, 170, 70, () => { // it drifts off by itself for a few seconds
    g.classList.add('roam'); g.style.transform = `translate(${rand(40, innerWidth - 60)}px, ${rand(60, innerHeight - 60)}px)`; g.style.opacity = '1';
    later(() => g.classList.remove('roam'), 3500);
  });
}

// ---------- start, stop ----------
export function trigger(name) { // used by tests and by "Scare me now"
  lastKey = 0;
  ({ hands, scratch: scratches, lights: () => lights(false, false), figure: () => figure(0), word: whisperWord, msg: () => hidden('message'), name: () => hidden('name'), door: () => hidden('door'), midnight })[name]?.();
}
export function scareNow() {
  const act = pick([hands, scratches, () => lights(false, true), whisperWord, hidden, hidden]);
  lastKey = 0; act();
}
export function start(c) {
  ctx = c; if (running) return;
  running = true; layer = el('div', 'haunt-layer'); layer.setAttribute('aria-hidden', 'true'); document.body.append(layer);
  on(document, 'keydown', () => { lastKey = Date.now(); }, true);
  if (!scaresOn()) { watcherOnly(); return; }
  watcher(); cursor();
  every(45, 100, 30, hands);
  every(70, 150, 55, scratches);
  every(150, 260, 140, () => lights(false, true));
  every(35, 75, 22, whisperWord);
  every(160, 320, 120, hidden);
  every(20, 40, 10, () => { const h = new Date(); if (h.getMinutes() === 0 && (h.getHours() === 0 || h.getHours() === 3)) midnight(); });
  every(35, 80, 40, ambient);
}
function watcherOnly() { /* scares are switched off: only the layer exists, and it is empty */ }
export function stop() {
  if (!running) return; running = false;
  for (const t of timers) clearTimeout(t); timers.clear(); clearInterval(nearTimer);
  while (listeners.length) listeners.pop()();
  layer?.remove(); layer = null; near = 0; document.querySelector('.hwatch')?.style.setProperty('--near', '0');
  for (const e of document.querySelectorAll('.hext .on')) e.classList.remove('on');
}
