// Matrix theme: falling code in the background, the room forming out of that code when you walk in, and a typewriter for new messages.
// Everything is drawn on this page only and ignores the mouse and keyboard (except that a tap or key skips the entrance).
//
//   start()   digital rain behind the whole app (mirrored half-width katakana, digits and symbols, white-green heads, green trails)
//   intro()   a full-brightness rain covers the screen; cells of it turn into the room, some places sooner than others, until all of it is the room
//   type(el)  a new message writes itself out letter by letter with a block cursor
//   stop()    everything removed

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789:.=*+-<>¦|"'.split('');
const FS = 16, FONT = `${FS}px "MS Gothic", "Noto Sans Mono CJK JP", "Osaka-Mono", "Courier New", monospace`;
const rnd = (a, b) => a + Math.random() * (b - a);
const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
const HEAD = '#d4ffe0', BODY = '#00ff41', DIM = '#00b82e';

// One field of falling code. The picture is kept on its own canvas; every step fades it a little (the trails) and moves each column's head down.
class Rain {
  constructor(w, h, dpr) {
    this.w = w; this.h = h; this.cv = document.createElement('canvas'); this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    this.c = this.cv.getContext('2d'); this.c.scale(dpr, dpr); this.c.fillStyle = '#000'; this.c.fillRect(0, 0, w, h); this.c.font = FONT; this.c.textBaseline = 'top';
    this.cols = Math.ceil(w / FS); this.rows = Math.ceil(h / FS);
    // about one and a half streams for every column, so the code is thick like in the films
    this.drops = Array.from({ length: Math.round(this.cols * 1.5) }, (_, i) => ({ col: i % this.cols, y: -rnd(0, this.rows * 1.1), v: rnd(0.3, 0.95) }));
  }
  put(col, row, ch, color) { // one mirrored glyph in its cell, like the code in the films
    const c = this.c, x = col * FS, y = row * FS;
    c.fillStyle = '#000'; c.fillRect(x, y, FS, FS); c.fillStyle = color;
    c.save(); c.translate(x + FS - 1, y + 1); c.scale(-1, 1); c.fillText(ch, 0, 0); c.restore();
  }
  step() {
    const c = this.c; c.fillStyle = 'rgba(0, 0, 0, .06)'; c.fillRect(0, 0, this.w, this.h);
    for (const d of this.drops) {
      const i = d.col, prev = Math.floor(d.y); d.y += d.v; const row = Math.floor(d.y);
      if (row !== prev) {
        if (prev >= 0 && prev < this.rows) this.put(i, prev, glyph(), BODY);
        if (row >= 0 && row < this.rows) this.put(i, row, glyph(), HEAD);
      }
      if (d.y > this.rows + rnd(2, 28)) { d.y = -rnd(0, 14); d.v = rnd(0.3, 0.95); d.col = Math.floor(Math.random() * this.cols); }
    }
  }
}

let frozen = false, running = false, bg = null, raf = 0, last = 0, resizeT = 0, onResize = null, cover = null;
const dpr = () => Math.min(2, window.devicePixelRatio || 1);
const timers = new Set(), cleanup = [];

function scene() {
  let s = document.querySelector('.matrixscene');
  if (!s) { s = document.createElement('div'); s.className = 'matrixscene'; s.setAttribute('aria-hidden', 'true'); document.body.prepend(s); }
  return s;
}
function buildBackground() {
  const s = scene(); s.querySelector('.mxbg')?.remove();
  const w = innerWidth, h = innerHeight; bg = new Rain(w, h, dpr());
  for (let i = 0; i < 160; i++) bg.step(); // the rain is already falling when you arrive
  const cv = document.createElement('canvas'); cv.className = 'mxbg'; cv.width = bg.cv.width; cv.height = bg.cv.height; s.prepend(cv); bg.out = cv.getContext('2d');
}
function loop(t) {
  raf = requestAnimationFrame(loop);
  if (t - last < 33) return; last = t; // about 30 frames a second
  if (bg?.out && !frozen) { bg.step(); bg.out.drawImage(bg.cv, 0, 0); }
}
export function start() {
  if (running) return; running = true; buildBackground(); raf = requestAnimationFrame(loop);
  onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (running) buildBackground(); }, 250); };
  addEventListener('resize', onResize);
  extras();
}

// ---------- the entrance ----------
let introState = null;
export function intro() {
  if (introState) return; if (!running) start();
  const W = innerWidth, H = innerHeight, D = dpr(), cv = document.createElement('canvas'); cv.className = 'mxintro'; cv.width = Math.round(W * D); cv.height = Math.round(H * D);
  const ctx = cv.getContext('2d'); ctx.scale(D, D);
  const buf = new Rain(W, H, D); for (let i = 0; i < 120; i++) buf.step();
  const holes = document.createElement('canvas'); holes.width = cv.width; holes.height = cv.height; const hc = holes.getContext('2d'); hc.scale(D, D); hc.fillStyle = '#000';
  // Sporadic: the room does not assemble in an order. Many patches of the screen wake up at random moments in random places and spread outward
  // at different speeds, so some of the chat, some of the side column and some of the top bar are already real while other pieces are still falling code.
  const seeds = Array.from({ length: 22 }, () => ({ x: rnd(0, W), y: rnd(0, H), s: rnd(0.2, 4.6), v: rnd(120, 520) })); // start (s), speed in px per second (v)
  const cells = [], cols = Math.ceil(W / FS), rows = Math.ceil(H / FS), B = 5, blk = {};
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const px = cx * FS + FS / 2, py = cy * FS + FS / 2, k = ((cx / B) | 0) + ',' + ((cy / B) | 0);
    blk[k] ??= rnd(0, 1.6); // small blocks of cells come in as a unit, which gives the ragged patchwork edge
    let t = Infinity; for (const q of seeds) t = Math.min(t, q.s + Math.hypot(px - q.x, py - q.y) / q.v);
    cells.push({ x: cx * FS, y: cy * FS, t: Math.min(6.2, t * 0.75 + blk[k] + rnd(0, 0.5)) });
  }
  cells.sort((a, b) => a.t - b.t);
  cover = document.querySelector('.mxcover'); introState = { cv, done: false };
  document.body.append(cv);
  const t0 = performance.now(); let ptr = 0, lastStep = 0;
  const finish = () => {
    if (!introState || introState.done) return; introState.done = true; cancelAnimationFrame(introState.raf);
    cv.remove(); cover?.remove(); cover = null; document.querySelector('.mxcover')?.remove();
    for (const ev of ['pointerdown', 'keydown']) document.removeEventListener(ev, finish, true); removeEventListener('resize', finish); introState = null;
  };
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, finish, true); addEventListener('resize', finish);
  const frame = (now) => {
    if (!introState || introState.done) return; introState.raf = requestAnimationFrame(frame);
    if (now - lastStep < 33) return; lastStep = now;
    const t = (now - t0) / 1000; buf.step();
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(buf.cv, 0, 0, W, H);
    while (ptr < cells.length && cells[ptr].t <= t) { hc.fillRect(cells[ptr].x, cells[ptr].y, FS, FS); ptr++; } // this part of the code has become the room
    ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(holes, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over'; ctx.font = FONT; ctx.textBaseline = 'top';
    for (let k = ptr; k < cells.length && cells[k].t - 0.55 <= t; k++) { // just before it turns into the room, a cell flickers through bright characters
      const c = cells[k]; ctx.fillStyle = '#000'; ctx.fillRect(c.x, c.y, FS, FS); ctx.fillStyle = Math.random() < 0.5 ? '#eafff0' : '#7dffa8';
      ctx.save(); ctx.translate(c.x + FS - 1, c.y + 1); ctx.scale(-1, 1); ctx.fillText(glyph(), 0, 0); ctx.restore();
    }
    if (cover) { cover.remove(); cover = null; document.querySelector('.mxcover')?.remove(); } // the plain black cover is no longer needed once this is painting
    if (ptr >= cells.length) finish();
  };
  introState.raf = requestAnimationFrame(frame);
  introState.finish = finish;
}


// ---------- Easter eggs, animations and the operator console ----------
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
const fx = (cls, html, ms) => { const d = document.createElement('div'); d.className = cls; d.setAttribute('aria-hidden', 'true'); d.innerHTML = html || ''; document.body.append(d); if (ms) later(() => d.remove(), ms); return d; };
const gl = () => Array.from({ length: 1 }, glyph).join('');
let ac = null;
function tone(f, at, dur, type = 'sine', vol = 0.12) { // one short beep
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  } catch { /* no audio */ }
}

// 1. Red pill / blue pill: typing either words in the room brings out both pills
export function egg(text) {
  const m = /\b(red|blue) pill\b/i.exec(String(text || '')); if (!m || !running || document.querySelector('.mxpills')) return;
  const red = m[1].toLowerCase() === 'red';
  const d = fx('mxpills', '<p>This is your last chance.</p><div class="mxpillrow"><span class="mxpill red' + (red ? ' pick' : '') + '"></span><span class="mxpill blue' + (red ? '' : ' pick') + '"></span></div>', 3200);
  later(() => { // after a moment the one you named is taken
    if (red) { document.body.classList.add('mxglitch'); later(() => document.body.classList.remove('mxglitch'), 1800); later(raw, 900); }
    else { document.body.classList.add('mxcalm'); fx('mxwake', 'Wake up in your bed.', 7000); later(() => document.body.classList.remove('mxcalm'), 8000); }
    d.classList.add('gone');
  }, 1700);
}
function raw() { // the red pill: for a few seconds every message shows the code behind it
  const nodes = []; for (const t of document.querySelectorAll('.panel.chat .msg .text:not(.mxhide)')) { const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.trim()) nodes.push([n, n.nodeValue]); }
  const iv = setInterval(() => { for (const [n, v] of nodes) n.nodeValue = v.replace(/\S/g, () => gl()); }, 70);
  later(() => { clearInterval(iv); for (const [n, v] of nodes) n.nodeValue = v; }, 5000);
}

// 2. The white rabbit slips through the code now and then; follow it (click) and it writes a line into the message box
function rabbit() {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'mxrabbit'; b.setAttribute('aria-label', 'Follow the white rabbit');
  b.innerHTML = '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M13 20C9 8 10 1 14 1s4 9 3 19zM24 20C23 9 25 1 29 1s3 8-1 19z"/><ellipse cx="20" cy="29" rx="11" ry="9"/><ellipse cx="22" cy="41" rx="13" ry="7"/><circle cx="29" cy="26" r="1.6" class="eye"/></svg>';
  b.style.left = rnd(8, 90) + 'vw'; document.body.append(b);
  b.onclick = () => {
    b.remove(); const box = document.querySelector('.composer textarea, textarea'); if (!box) return;
    const line = 'Knock, knock, Neo.'; let i = 0; box.focus();
    const go = () => { if (!running) return; box.value = line.slice(0, ++i); box.dispatchEvent(new Event('input', { bubbles: true })); if (i < line.length) later(go, 90); };
    box.value = ''; go();
  };
  later(() => b.remove(), 9500);
}

// 3. Déjà vu: the screen tears and the last message happens again
function deja() {
  const msgs = [...document.querySelectorAll('.panel.chat .msg:not(.system)')]; const last = msgs[msgs.length - 1]; if (!last) return;
  document.body.classList.add('mxglitch'); later(() => document.body.classList.remove('mxglitch'), 900);
  const copy = last.cloneNode(true); copy.classList.add('mxdeja'); copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id')); last.after(copy);
  const line = fx('mxline', '', 6500), msg = 'A déjà vu is usually a glitch in the Matrix.'; let i = 0;
  const go = () => { line.textContent = msg.slice(0, ++i); if (i < msg.length && line.isConnected) later(go, 45); }; later(go, 700);
  later(() => copy.remove(), 6500);
}

// 4. Konami: ten seconds of the real thing
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']; let kAt = 0;
function konami() {
  if (document.querySelector('.mxkon')) return;
  const W = innerWidth, H = innerHeight, D = dpr(), cv = document.createElement('canvas'); cv.className = 'mxkon'; cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.setAttribute('aria-hidden', 'true');
  const r = new Rain(W, H, D); for (let i = 0; i < 80; i++) r.step(); for (const d of r.drops) d.v *= 1.6; document.body.append(cv); document.body.classList.add('mxkonami');
  const c = cv.getContext('2d'); c.scale(D, D); let alive = true;
  const f = () => { if (!alive) return; r.step(); c.drawImage(r.cv, 0, 0, W, H); requestAnimationFrame(f); }; requestAnimationFrame(f);
  later(() => { alive = false; cv.classList.add('gone'); document.body.classList.remove('mxkonami'); later(() => cv.remove(), 900); }, 10000);
}

// 5. Bullet time: for a long message the falling code freezes, a ripple crosses the screen, then the code goes on slowly
export function bullet() {
  if (!running || frozen) return; frozen = true; fx('mxripple', '', 1800); later(() => { frozen = false; }, 1500);
}

// 6. Agent Smith: sometimes a message turns into him for three seconds
export function smith(el) {
  const who = el?.querySelector('.who'), tx = el?.querySelector('.text'); if (!who || !tx || el.dataset.smith) return; el.dataset.smith = '1';
  const w = who.innerHTML, t = tx.innerHTML, plain = tx.textContent.trim().slice(0, 28) || '...';
  el.classList.add('mxsmith'); who.textContent = plain; tx.textContent = 'Mr. Anderson...';
  later(() => { who.innerHTML = w; tx.innerHTML = t; el.classList.remove('mxsmith'); }, 3000);
}

// 7. Trace program: shows when someone joins the room
export function trace() {
  if (!running || document.querySelector('.mxtrace')) return;
  const d = fx('mxtrace', '<b>TRACE PROGRAM</b><i class="bar"><u></u></i><span class="num"></span><em></em>', 4200); let n = 0;
  const bar = d.querySelector('u'), num = d.querySelector('.num'), em = d.querySelector('em');
  const iv = setInterval(() => { n = Math.min(100, n + rnd(3, 11)); bar.style.width = n + '%'; num.textContent = Array.from({ length: 4 }, () => Math.floor(rnd(10, 999))).join('.'); if (n >= 100) { clearInterval(iv); em.textContent = 'CONNECTION ESTABLISHED'; } }, 90); later(() => clearInterval(iv), 4300);
}

// 8. The mic is the phone: it rings when someone @mentions you, and picking it up gets a "hello?" and a hang-up
let ringIv = 0, ringTo = 0;
export function unring() { clearInterval(ringIv); clearTimeout(ringTo); document.querySelectorAll('button.mic.mxring').forEach((m) => m.classList.remove('mxring')); }
export function ring(sound) {
  const m = document.querySelector('button.mic'); if (!m || !running) return; unring(); m.classList.add('mxring');
  const burst = () => { if (!sound()) return; for (const a of [0, 0.22, 0.6, 0.82]) { tone(1040, a, 0.1, 'square', 0.05); tone(1240, a + 0.1, 0.1, 'square', 0.05); } };
  burst(); ringIv = setInterval(burst, 2600); ringTo = setTimeout(unring, 25000);
}
export function pickup(sound) { // resolves when the call is over
  unring();
  return new Promise((done) => {
    if (!sound()) return done();
    const hang = () => { tone(420, 0.05, 0.18, 'sine', 0.08); tone(420, 0.3, 0.18, 'sine', 0.08); tone(300, 0.6, 0.05, 'square', 0.05); setTimeout(done, 900); };
    try { const u = new SpeechSynthesisUtterance('Hello?'); u.pitch = 0.75; u.rate = 0.9; u.onend = hang; u.onerror = hang; speechSynthesis.cancel(); speechSynthesis.speak(u); setTimeout(hang, 3500); } catch { hang(); }
  });
}

// 9. Going into another room: a quick tear and a loading readout
export function glitch() {
  if (!running) return; document.body.classList.add('mxglitch'); later(() => document.body.classList.remove('mxglitch'), 500);
  fx('mxtear', '<span>LOADING...</span>', 650);
}

// 10. Operator console: a small readout of who is in the room and what is moving
let opEl = null, opIv = 0;
function operator() {
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mxopbtn'; btn.textContent = 'OPERATOR'; btn.setAttribute('aria-pressed', 'false'); document.body.append(btn);
  const lines = []; let lastCount = -1, tick = 0;
  const write = (t) => { lines.push(t); if (lines.length > 40) lines.shift(); if (opEl) { opEl.textContent = lines.join('\n'); opEl.scrollTop = opEl.scrollHeight; } };
  const hex = () => Math.floor(Math.random() * 0xfffff).toString(16).toUpperCase().padStart(5, '0');
  const clock = () => new Date().toTimeString().slice(0, 8);
  const poll = () => {
    tick++; const n = document.querySelectorAll('.panel.chat .msg:not(.system)').length;
    if (n !== lastCount) { write(`[${clock()}] MESSAGES ${String(n).padStart(4, '0')}`); lastCount = n; }
    const ty = document.querySelector('.typingrow:not([hidden])'); if (ty) write(`[${clock()}] ${ty.textContent.trim().toUpperCase().slice(0, 34)}`);
    if (tick % 5 === 1) for (const r of document.querySelectorAll('.whorow')) write(`[${clock()}] ${(r.querySelector('.namerow span')?.textContent || '?').toUpperCase().slice(0, 14).padEnd(14, '.')} ${(r.querySelector('.st')?.textContent || '').toUpperCase().slice(0, 12)}`);
    else write(`[${clock()}] SIGNAL ${hex()}`);
  };
  btn.onclick = () => {
    const open = !opEl; btn.setAttribute('aria-pressed', String(open)); try { localStorage.setItem('mxop', open ? 'on' : 'off'); } catch { /* storage unavailable */ }
    if (!open) { opEl.remove(); opEl = null; clearInterval(opIv); return; }
    opEl = document.createElement('pre'); opEl.className = 'mxop'; opEl.setAttribute('aria-hidden', 'true'); document.body.append(opEl); write(`[${clock()}] OPERATOR ONLINE`); poll(); opIv = setInterval(poll, 1200);
  };
  try { if (localStorage.getItem('mxop') === 'on') btn.click(); } catch { /* storage unavailable */ }
  cleanup.push(() => { btn.remove(); opEl?.remove(); opEl = null; clearInterval(opIv); });
}

function extras() {
  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select')) { kAt = 0; return; }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === KONAMI[kAt]) { if (++kAt === KONAMI.length) { kAt = 0; konami(); } } else kAt = k === KONAMI[0] ? 1 : 0;
  };
  document.addEventListener('keydown', onKey); cleanup.push(() => document.removeEventListener('keydown', onKey));
  const loopRabbit = () => later(() => { rabbit(); loopRabbit(); }, rnd(100, 220) * 1000);
  later(() => { rabbit(); loopRabbit(); }, rnd(40, 90) * 1000);
  const loopDeja = () => later(() => { deja(); loopDeja(); }, rnd(6, 14) * 60000);
  later(() => { deja(); loopDeja(); }, rnd(5, 10) * 60000);
  operator();
  cleanup.push(() => { unring(); frozen = false; document.querySelectorAll('.mxwhite, .mxrabbit, .mxpills, .mxwake, .mxline, .mxripple, .mxtrace, .mxtear, .mxkon').forEach((n) => n.remove()); document.body.classList.remove('mxglitch', 'mxcalm', 'mxkonami'); });
}


// ---------- the knock, and the white room ----------
export function knock(sound) { // two knocks on wood: a short burst of low-passed noise with a low thump under it
  if (!sound()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    for (const a of [0, 0.38, 1.5, 1.88]) {
      const t = ac.currentTime + a, len = Math.floor(ac.sampleRate * 0.12), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 900; g.gain.value = 1.4;
      n.connect(lp).connect(g).connect(ac.destination); n.start(t);
      const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.1); og.gain.setValueAtTime(0.7, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(og).connect(ac.destination); o.start(t); o.stop(t + 0.16);
    }
  } catch { /* no audio */ }
}
function whoosh(sound) {
  if (!sound()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    const len = Math.floor(ac.sampleRate * 0.9), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime; src.buffer = buf; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(180, t); f.frequency.exponentialRampToValueAtTime(5200, t + 0.7); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(f).connect(g).connect(ac.destination); src.start(t);
  } catch { /* no audio */ }
}
// The white room is the Construct, the empty white "loading program" of the film. Type what to load; "exit" (or Esc) leaves.
const LOAD = {
  armchair: 'chair', chair: 'chair', armchairs: 'chair', tv: 'tv', television: 'tv', spoon: 'spoon', rabbit: 'rabbit', 'white rabbit': 'rabbit', 'kung fu': 'kungfu', kungfu: 'kungfu', phone: 'phone',
};
export function construct(sound) {
  if (document.querySelector('.mxwhite')) return; whoosh(sound);
  const d = document.createElement('div'); d.className = 'mxwhite'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'The white room');
  d.innerHTML = '<div class="mxw-stage"></div><p class="mxw-say"></p><form class="mxw-form"><span>&gt;</span><input type="text" maxlength="40" autocomplete="off" aria-label="What to load" placeholder="load..."></form><p class="mxw-hint"></p>';
  document.body.append(d); const say = d.querySelector('.mxw-say'), stage = d.querySelector('.mxw-stage'), inp = d.querySelector('input'), hint = d.querySelector('.mxw-hint');
  // First the code falls again and turns everything white; the screen then stays completely white for five seconds before anything else shows.
  const W = innerWidth, H = innerHeight, D = dpr(), cv = document.createElement('canvas'); cv.className = 'mxwcode'; cv.width = Math.round(W * D); cv.height = Math.round(H * D);
  const c2 = cv.getContext('2d'); c2.scale(D, D); const buf = new Rain(W, H, D); for (let i = 0; i < 120; i++) buf.step();
  const holes = document.createElement('canvas'); holes.width = cv.width; holes.height = cv.height; const hc = holes.getContext('2d'); hc.scale(D, D); hc.fillStyle = '#000';
  const sd = Array.from({ length: 24 }, () => ({ x: rnd(0, W), y: rnd(0, H), s: rnd(0.8, 3.2), v: rnd(140, 500) })), cells = [], B = 5, blk = {};
  for (let cy = 0; cy < Math.ceil(H / FS); cy++) for (let cx = 0; cx < Math.ceil(W / FS); cx++) {
    const px = cx * FS + FS / 2, py = cy * FS + FS / 2, k = ((cx / B) | 0) + ',' + ((cy / B) | 0); blk[k] ??= rnd(0, 1.2);
    let t = Infinity; for (const q of sd) t = Math.min(t, q.s + Math.hypot(px - q.x, py - q.y) / q.v);
    cells.push({ x: cx * FS, y: cy * FS, t: Math.min(5.2, t * 0.8 + blk[k] + rnd(0, 0.4)) });
  }
  cells.sort((x, y) => x.t - y.t); d.prepend(cv); const t0 = performance.now(); let ptr = 0, last = 0, raf2 = 0;
  const begin = () => { // five seconds of white are over
    if (!alive) return; d.classList.add('show'); speak('This is the construct. Our loading program.', () => speak('We can load anything here. What do you want?', () => { quiet = 1; })); inp.focus();
    setTimeout(() => { if (alive) hint.textContent = 'Type "exit", or press Esc, to wake up.'; }, 30000); setTimeout(() => { if (alive) hint.textContent = 'Free your mind. Type "exit".'; }, 70000);
  };
  const frame = (now) => {
    if (!alive) return; raf2 = requestAnimationFrame(frame); if (now - last < 33) return; last = now; const t = (now - t0) / 1000; buf.step();
    c2.globalCompositeOperation = 'source-over'; c2.drawImage(buf.cv, 0, 0, W, H);
    while (ptr < cells.length && cells[ptr].t <= t) { hc.fillRect(cells[ptr].x, cells[ptr].y, FS, FS); ptr++; }
    c2.globalCompositeOperation = 'destination-out'; c2.drawImage(holes, 0, 0, W, H); c2.globalCompositeOperation = 'source-over';
    if (ptr >= cells.length) { cancelAnimationFrame(raf2); cv.remove(); setTimeout(begin, 5000); }
  };
  raf2 = requestAnimationFrame(frame);
  let n = 0, alive = true, typing = 0, quiet = 0; const mine = [];
  const speak = (t, then) => { clearTimeout(typing); say.textContent = ''; let i = 0; const go = () => { if (!alive) return; say.textContent = t.slice(0, ++i); if (i < t.length) typing = setTimeout(go, 38); else if (then) typing = setTimeout(then, 1400); }; go(); };
  // Leaving: a line is typed ("Some people are not ready for the truth."), then the code comes down again, covers the white, and takes you back to the room.
  let exiting = false;
  const fall = () => {
    cancelAnimationFrame(raf2); cv.remove(); const cv2 = document.createElement('canvas'); cv2.className = 'mxwcode'; cv2.width = cv.width; cv2.height = cv.height; d.append(cv2);
    const x2 = cv2.getContext('2d'); x2.scale(D, D); const b2 = new Rain(W, H, D); for (let i = 0; i < 120; i++) b2.step();
    const mk = document.createElement('canvas'); mk.width = cv.width; mk.height = cv.height; const mc = mk.getContext('2d'); mc.scale(D, D); mc.fillStyle = '#000';
    const cs = cells.map((q) => ({ x: q.x, y: q.y, t: Math.min(1.5, q.t * 0.3) })).sort((u, v) => u.t - v.t); let k = 0, l2 = 0, coming = false; const s0 = performance.now(); alive = true;
    // One glowing character comes at you while the camera stays still: only the character moves (it grows, because it is getting closer).
    // Its thick green stroke ends up filling the whole screen; the screen then clears through that green and the room is there.
    const comeAt = () => {
      const G = 256, gc = document.createElement('canvas'); gc.width = gc.height = G; const g = gc.getContext('2d'); let at = null;
      for (let tries = 0; tries < 30 && !at; tries++) {
        g.clearRect(0, 0, G, G); g.save(); g.translate(G / 2, G / 2); g.scale(-1, 1); g.font = `700 200px ${FONT.slice(FONT.indexOf('"'))}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#00ff41'; g.strokeStyle = '#00ff41'; g.lineWidth = 16; g.lineJoin = 'round'; g.shadowColor = '#7dffa8'; g.shadowBlur = 0; const ch = glyph(); g.strokeText(ch, 0, 0); g.fillText(ch, 0, 0); g.restore();
        const px = g.getImageData(0, 0, G, G).data, solid = (x, y) => { for (let dy = -6; dy <= 6; dy += 3) for (let dx = -6; dx <= 6; dx += 3) if (px[((y + dy) * G + x + dx) * 4 + 3] < 250) return false; return true; };
        let best = 1e9; for (let y = 8; y < G - 8; y += 2) for (let x = 8; x < G - 8; x += 2) if (solid(x, y)) { const dd = Math.hypot(x - G / 2, y - G / 2); if (dd < best) { best = dd; at = [x, y]; } }
      }
      at ||= [G / 2, G / 2]; gc.className = 'mxcome'; gc.style.transformOrigin = `${at[0]}px ${at[1]}px`; d.append(gc);
      const S = Math.ceil(Math.hypot(W, H) / 5); // the solid spot is at least about 12 px wide in the character, so by this scale it is wider than the screen
      const place = `translate(${W / 2 - at[0]}px, ${H / 2 - at[1]}px)`; // the solid spot sits at the centre of the screen
      whoosh(sound);
      const an = gc.animate([{ transform: `${place} scale(0.12)`, opacity: 0.9 }, { transform: `${place} scale(0.5)`, opacity: 1, offset: 0.35 }, { transform: `${place} scale(${S})`, opacity: 1 }], { duration: 2600, easing: 'cubic-bezier(.6,0,.9,.5)', fill: 'forwards' });
      an.onfinish = () => { alive = false; document.removeEventListener('keydown', onKey, true); d.classList.add('gone'); setTimeout(() => d.remove(), 1000); };
    };
    const fr = (now) => {
      if (!d.isConnected) return; raf2 = requestAnimationFrame(fr); if (now - l2 < 33) return; l2 = now; const t = (now - s0) / 1000; b2.step();
      while (k < cs.length && cs[k].t <= t) { mc.fillRect(cs[k].x, cs[k].y, FS, FS); k++; }
      x2.globalCompositeOperation = 'source-over'; x2.clearRect(0, 0, W, H); x2.drawImage(mk, 0, 0, W, H); x2.globalCompositeOperation = 'source-in'; x2.drawImage(b2.cv, 0, 0, W, H); x2.globalCompositeOperation = 'source-over';
      if (k >= cs.length && !coming) { coming = true; setTimeout(comeAt, 900); } // the rain keeps falling for a moment, then the character comes
    };
    raf2 = requestAnimationFrame(fr);
  };
  const leave = () => {
    if (exiting) return; exiting = true; hint.textContent = ''; inp.disabled = true; clearTimeout(typing);
    if (!d.classList.contains('show')) return fall(); // still in the first five seconds of white: just go
    speak('Some people are not ready for the truth.', () => setTimeout(fall, 1800));
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); leave(); } };
  document.addEventListener('keydown', onKey, true);
  const place = (cls, html) => { const e = document.createElement('div'); e.className = 'mxw-obj ' + cls; e.innerHTML = html; e.style.left = rnd(12, 78) + '%'; e.style.top = rnd(60, 84) + '%'; stage.append(e); return e; };
  const OBJ = {
    chair: () => { place('chair', '<i></i>'); place('chair', '<i></i>'); return 'Two armchairs. Sit down.'; },
    tv: () => { place('tv', '<b>' + Array.from({ length: 5 }, () => Array.from({ length: 6 }, glyph).join('')).join('<br>') + '</b>'); return 'It only shows what you load into it.'; },
    spoon: () => { place('spoon', '<i></i>'); return 'There is no spoon.'; },
    rabbit: () => { place('rabbit', '<svg viewBox="0 0 40 48"><path d="M13 20C9 8 10 1 14 1s4 9 3 19zM24 20C23 9 25 1 29 1s3 8-1 19z"/><ellipse cx="20" cy="29" rx="11" ry="9"/><ellipse cx="22" cy="41" rx="13" ry="7"/></svg>'); return 'You followed it. It follows you now.'; },
    kungfu: () => 'I know kung fu.',
    phone: () => { place('phone', '<i></i>'); return 'It rings once. Nobody is there.'; },
  };
  d.querySelector('form').onsubmit = (e) => {
    e.preventDefault(); const v = inp.value.trim().toLowerCase(); inp.value = ''; if (!v) return;
    if (/^(exit|leave|out|quit|wake up|wake|go back|back|free my mind|free your mind)$/.test(v)) { leave(); return; }
    n++; const kind = LOAD[v]; let reply;
    if (kind) reply = OBJ[kind](); else { place('word', '<span>' + v.replace(/[<>&]/g, '') + '</span>'); reply = 'Loaded: ' + v.replace(/[<>&]/g, '') + '.'; }
    if (n === 3) reply += ' You are getting the hang of this.'; if (n === 6) reply += ' Everything here is only a thought.';
    mine.push(v); speak(reply);
  };
}
// ---------- new messages write themselves out ----------
export function type(el) {
  const t = el.querySelector('.text'); if (!t) return;
  const nodes = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) nodes.push([c, c.nodeValue]); else if (c.nodeType === 1 && !/^(SVG|IMG|CANVAS|VIDEO|PRE)$/i.test(c.tagName)) walk(c); } };
  walk(t); const total = nodes.reduce((n, [, s]) => n + s.length, 0);
  if (!total || total > 1500) { t.classList.remove('mxhide'); return; }
  for (const [n] of nodes) n.nodeValue = '';
  const cur = document.createElement('span'); cur.className = 'mxcur'; t.append(cur); t.classList.remove('mxhide');
  const per = Math.max(8, Math.min(34, 2600 / total)); let i = 0, ni = 0, ci = 0;
  const tick = () => {
    if (!running || !el.isConnected) { for (const [n, s] of nodes) n.nodeValue = s; cur.remove(); return; }
    const [n, s] = nodes[ni]; ci++; n.nodeValue = s.slice(0, ci); i++;
    if (ci >= s.length) { ni++; ci = 0; }
    if (i >= total) { setTimeout(() => cur.remove(), 1500); return; }
    const to = setTimeout(tick, per * (/[.,!?]/.test(s[ci - 1] || '') ? 5 : 1)); timers.add(to);
  };
  tick();
}

export function stop() {
  running = false; cancelAnimationFrame(raf); introState?.finish?.(); introState = null; clearTimeout(resizeT);
  if (onResize) removeEventListener('resize', onResize); onResize = null;
  for (const t of timers) clearTimeout(t); timers.clear(); while (cleanup.length) cleanup.pop()();
  document.querySelector('.mxbg')?.remove(); bg = null; document.querySelector('.mxcover')?.remove();
}
