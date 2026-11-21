// Cyber Tokyo Rain extras: five animations, three hidden surprises and two small touches, all original artwork and wording,
// with winks to the cyberpunk films of the 80s to 2000s. Pure decoration over the page: nothing here takes clicks or moves anything you use.
//
//   animations  spinner cars crossing the sky, a giant ad-eye that scans the city, a burst of data rain, a screen glitch,
//               a patrol drone sweeping a searchlight over the rooms
//   hidden      (1) a paper unicorn folds itself and trots by   (2) a wake-up call in the rain   (3) the Konami code opens cyberspace
//   touches     distant thunder with lightning over the rain (sound off by default), and a flickering neon room title (CSS)

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === 'on'; } catch { return d; } };
// On by default, except on devices set to reduce motion; ticking the box in Themes is an explicit opt-in that works there too.
export const fxOn = () => pref('tkfx', !matchMedia('(prefers-reduced-motion: reduce)').matches);
export const rainOn = () => pref('tkrain', false);

let ctx = null, layer = null, running = false, ac = null, rainNodes = null, timers = new Set(), stops = [], konami = 0;
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];

function later(fn, ms) { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; }
function every(minS, maxS, firstS, fn) {
  const go = (s) => later(() => { if (!running) return; if (document.visibilityState === 'visible' && document.body.classList.contains('tokyo') && !document.querySelector('dialog[open]')) { try { fn(); } catch { /* decoration must never break the page */ } } go(rand(minS, maxS)); }, s * 1000);
  go(firstS);
}
function on(t, ev, fn, o) { t.addEventListener(ev, fn, o); stops.push(() => t.removeEventListener(ev, fn, o)); }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
function drop(node, ms) { layer.append(node); later(() => node.remove(), ms); return node; }

// ---------- animations ----------
const SPINNER = '<svg viewBox="0 0 70 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M3 14L16 7H44L66 12V16H6Z" fill="#06070d" stroke="#00e5ff" stroke-opacity=".7"/><path d="M20 7L26 3H38L42 7Z" fill="#0b1020" stroke="#00e5ff" stroke-opacity=".5"/><circle cx="64" cy="13" r="2.4" fill="#fff"/><circle cx="5" cy="14" r="1.8" fill="#ff2e63"/><rect x="14" y="17" width="34" height="1.6" fill="#ff2e63" opacity=".6"/></svg>';
function spinner() {
  const e = el('div', 'tkx-car', SPINNER), far = Math.random() < 0.5, dir = Math.random() < 0.5 ? 1 : -1, dur = far ? rand(16, 24) : rand(8, 12);
  e.style.top = rand(6, 42) + 'vh'; e.style.width = (far ? rand(34, 52) : rand(70, 110)) + 'px'; e.style.opacity = far ? '.55' : '.9';
  e.style.setProperty('--dur', dur + 's'); e.style.setProperty('--from', dir > 0 ? '-14vw' : '114vw'); e.style.setProperty('--to', dir > 0 ? '114vw' : '-14vw'); e.style.setProperty('--flip', dir > 0 ? '1' : '-1');
  drop(e, dur * 1000 + 500);
}
const EYE = '<svg viewBox="0 0 320 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><radialGradient id="tkiris" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#05060a"/><stop offset=".3" stop-color="#00e5ff"/><stop offset=".7" stop-color="#7b2cff"/><stop offset="1" stop-color="#ff2e63"/></radialGradient></defs><path d="M10 85C70 15 250 15 310 85C250 155 70 155 10 85Z" fill="none" stroke="#ff2e63" stroke-width="3"/><circle class="tkx-iris" cx="160" cy="85" r="52" fill="url(#tkiris)"/><circle class="tkx-pupil" cx="160" cy="85" r="22" fill="#020205"/><circle cx="146" cy="70" r="7" fill="#fff" opacity=".8"/><g stroke="#00e5ff" stroke-opacity=".5"><path d="M30 60h60M230 110h60M40 120h40M240 50h50"/></g></svg>';
function eye() {
  const e = el('div', 'tkx-eye', EYE); e.style.left = rand(18, 52) + 'vw'; e.style.top = rand(6, 22) + 'vh'; e.style.width = rand(34, 52) + 'vw';
  drop(e, 10000);
}
const KANA = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789';
function dataRain() {
  const cv = el('canvas', 'tkx-canvas'); cv.width = innerWidth; cv.height = innerHeight; layer.append(cv);
  const g = cv.getContext('2d'), size = 18, cols = Math.ceil(cv.width / size), y = Array.from({ length: cols }, () => rand(-40, 0));
  let frames = 0, raf = 0;
  const step = () => {
    if (!running || !cv.isConnected) return;
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'source-over'; g.font = size + 'px monospace';
    for (let i = 0; i < cols; i++) {
      if (Math.random() < 0.5 && y[i] < 0) { y[i] += 1; continue; }
      g.fillStyle = Math.random() < 0.1 ? '#fff' : '#00e5ff'; g.fillText(KANA[Math.floor(Math.random() * KANA.length)], i * size, y[i] * size);
      if (y[i] * size > cv.height && Math.random() > 0.96) y[i] = rand(-12, 0); else y[i] += 1;
    }
    frames++; if (frames > 330) { cv.classList.add('out'); later(() => cv.remove(), 1200); return; }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step); stops.push(() => cancelAnimationFrame(raf));
}
function glitch(ms = 280) { document.body.classList.add('tkglitch'); later(() => document.body.classList.remove('tkglitch'), ms); }
const DRONE = '<svg viewBox="0 0 60 30" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M6 14L30 6L54 14L46 22H14Z" fill="#07080e" stroke="#9ef" stroke-opacity=".7"/><circle cx="30" cy="14" r="3" fill="#ff2e63"/><path d="M0 8h14M46 8h14" stroke="#9ef" stroke-opacity=".6"/></svg>';
function drone() {
  const e = el('div', 'tkx-drone', DRONE + '<i class="tkx-beam"></i>'); e.style.top = rand(2, 14) + 'vh'; drop(e, 14500);
}

// ---------- hidden surprises ----------
const UNICORN = '<svg viewBox="0 0 110 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g stroke="#8ff" stroke-width=".8" stroke-linejoin="round"><polygon points="10,40 40,28 70,30 82,42 70,52 50,50 30,56 14,52" fill="#f4f6ff"/><polygon points="40,28 70,30 50,50" fill="#c9d4ff"/><polygon points="10,40 40,28 30,56" fill="#ffe9f6"/><polygon points="70,30 86,14 98,22 92,34 82,42" fill="#fff"/><polygon points="86,14 98,22 92,34" fill="#d6e4ff"/><polygon points="88,14 96,0 94,18" fill="#ffd1ec"/><polygon points="30,56 28,76 34,76 40,56" fill="#e6ecff"/><polygon points="62,52 62,74 68,74 72,52" fill="#d9e2ff"/><polygon points="10,40 0,54 8,60 14,52" fill="#ffcde8"/></g><circle cx="90" cy="24" r="1.6" fill="#ff2e63"/></svg>';
function unicorn() {
  const e = el('div', 'tkx-unicorn', UNICORN); e.style.bottom = rand(6, 22) + 'vh'; drop(e, 9500);
  for (let i = 0; i < 10; i++) later(() => { if (!layer) return; const s = el('i', 'tkx-spark'); s.style.left = (e.getBoundingClientRect().left + 40 + rand(-10, 30)) + 'px'; s.style.top = (e.getBoundingClientRect().top + 30 + rand(-6, 30)) + 'px'; drop(s, 1300); }, 500 + i * 650);
}
function wake() {
  glitch(700);
  const w = el('div', 'tkx-wake'); const lines = ['ARE YOU SURE WHICH SIDE OF THE GLASS?', 'THE RAIN IS COUNTING', 'THE ROOM IS DREAMING YOU', 'SOMEONE IS LISTENING IN THE STATIC'];
  w.innerHTML = lines.map((l, i) => `<p class="tkx-wl" data-i="${i}">${l}</p>`).join(''); w.querySelectorAll('.tkx-wl').forEach((p, i) => p.style.setProperty('--d', i * 1.1 + 's'));
  drop(w, 7800); dataRain();
}
function cyberspace() {
  const g = el('div', 'tkx-cyber', '<div class="tkx-floor"></div><div class="tkx-sun"></div><p>CYBERSPACE</p>'); drop(g, 13000); glitch(400);
}

// ---------- sound: rain and distant thunder ----------
function audio() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function startRain() {
  if (rainNodes || !rainOn() || !ctx.soundOn()) return;
  const a = audio(); if (!a) return;
  const b = a.createBuffer(1, a.sampleRate * 3, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(), hp = a.createBiquadFilter(), lp = a.createBiquadFilter(), g = a.createGain();
  s.buffer = b; s.loop = true; hp.type = 'highpass'; hp.frequency.value = 900; lp.type = 'lowpass'; lp.frequency.value = 7000; g.gain.setValueAtTime(0.0001, a.currentTime); g.gain.exponentialRampToValueAtTime(0.028, a.currentTime + 3);
  s.connect(hp).connect(lp).connect(g).connect(a.destination); s.start(); rainNodes = { s, g };
}
function stopRain() { if (!rainNodes) return; try { rainNodes.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.4); const s = rainNodes.s; setTimeout(() => { try { s.stop(); } catch { /* already stopped */ } }, 1800); } catch { /* ignore */ } rainNodes = null; }
function thunder() {
  const f = el('div', 'tkx-flash'); drop(f, 1200);
  if (!rainOn() || !ctx.soundOn()) return;
  const a = audio(); if (!a) return; const t = a.currentTime + rand(0.9, 2.4), secs = rand(2.6, 4);
  const b = a.createBuffer(1, Math.floor(a.sampleRate * secs), a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; lp.type = 'lowpass'; lp.frequency.setValueAtTime(220, t); lp.frequency.exponentialRampToValueAtTime(55, t + secs);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + secs); s.connect(lp).connect(g).connect(a.destination); s.start(t);
}

// ---------- start, stop ----------
export function trigger(name) {
  ({ car: spinner, eye, rain: dataRain, glitch: () => glitch(), drone, unicorn, wake, cyber: cyberspace, thunder })[name]?.();
}
export function showMe() { trigger(pick(['car', 'car', 'eye', 'rain', 'glitch', 'drone'])); }
export function egg(text) {
  if (!running || !fxOn()) return;
  if (/\b(unicorn|origami)\b/i.test(text || '')) unicorn();
  else if (/wake\s*up/i.test(text || '')) wake();
}
export function sync() { if (!running) return; if (rainOn() && ctx.soundOn()) startRain(); else stopRain(); }
export function start(c) {
  ctx = c; if (running) return; running = true;
  layer = el('div', 'tkx-layer'); layer.setAttribute('aria-hidden', 'true'); document.body.append(layer);
  on(document, 'keydown', (e) => {
    if (!fxOn() || /^(input|textarea|select)$/i.test(e.target?.tagName || '') || e.target?.isContentEditable) { konami = 0; return; }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    konami = k === KONAMI[konami] ? konami + 1 : (k === KONAMI[0] ? 1 : 0);
    if (konami === KONAMI.length) { konami = 0; cyberspace(); }
  });
  on(document, 'pointerdown', () => { if (rainNodes === null) sync(); if (ac?.state === 'suspended') ac.resume(); }, { once: true });
  if (fxOn()) {
    every(22, 55, 14, spinner); every(150, 280, 90, eye); every(220, 380, 150, dataRain); every(40, 110, 35, () => glitch()); every(160, 300, 120, drone);
  }
  every(45, 95, 30, () => { if (rainOn() && fxOn()) thunder(); });
  sync();
}
export function stop() {
  if (!running) return; running = false;
  for (const t of timers) clearTimeout(t); timers.clear(); while (stops.length) stops.pop()();
  stopRain(); layer?.remove(); layer = null; document.body.classList.remove('tkglitch');
}
