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

let running = false, bg = null, raf = 0, last = 0, resizeT = 0, onResize = null, cover = null;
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
  if (bg?.out) { bg.step(); bg.out.drawImage(bg.cv, 0, 0); }
}
export function start() {
  if (running) return; running = true; buildBackground(); raf = requestAnimationFrame(loop);
  onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (running) buildBackground(); }, 250); };
  addEventListener('resize', onResize);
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
