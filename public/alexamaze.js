// Alexa's maze (Haunted Hours): a room named exactly "Alexa" fades to black and Alexa asks for help escaping, as she did the first time.
// Say yes and you are in a Scary Maze: carry her through three boards without touching the sides (a touch sends you back to the start).
// Where the road narrows to a thread on the last board, the jump scare lands. Say no and she "finds another way": the scare comes anyway.
// Afterwards you are sent to another room. Drawn on this page only. start({ soundOn(), leave() }) / stop().

const W = 1600, H = 900, R = 17; // the board, and the radius of the hit circle (34 px across)
const BOARDS = [
  { img: '/haunt/maze1.webp', start: [244, 696], circle: [244, 696, 115], rects: [[172, 150, 316, 712], [172, 150, 788, 294], [644, 150, 788, 648], [644, 504, 1208, 648], [1073, 217, 1199, 639], [1073, 217, 1663, 343]] },
  { img: '/haunt/maze2.webp', start: [0, 280], rects: [[-63, 217, 1413, 343], [1287, 217, 1413, 507], [249, 381, 1413, 507], [258, 390, 366, 654], [258, 546, 1168, 654], [1060, 546, 1168, 809], [346, 701, 1168, 809], [346, 701, 454, 954]] },
  { img: '/haunt/maze3.webp', start: [400, 0], rects: [[346, -54, 454, 254], [346, 146, 1382, 254], [1274, 146, 1382, 448], [484, 358, 1364, 430], [484, 358, 556, 626], [484, 554, 972, 626], [900, 554, 972, 792], [918, 738, 1322, 774]] },
];
// Lights that flicker on the boards (board pixels: centre x, y, glow size). Board 1: the six candles around the start. Board 3: the lamp over the front door.
const GLOWS = [
  [[148, 573, 96, 'candle'], [341, 574, 96, 'candle'], [90, 678, 96, 'candle'], [401, 673, 96, 'candle'], [144, 790, 96, 'candle'], [351, 786, 96, 'candle']],
  [],
  [[1389, 713, 230, 'bulb']],
];
const THREAD = [960, 738, 1322, 774]; // the thinnest part of the last board: stepping into it is the end

let ctx = null, root = null, stage = null, chr = null, textBox = null, hint = null, flash = null, on = false;
let ac = null, beatIv = 0, beatSec = 0, scream = null;
let board = 0, x = 0, y = 0, mode = 'dark', fails = 0, scale = 1, ox = 0, oy = 0, lastAng = 0;
const timers = new Set(), cleanups = [];
let pad = null, padMode = false, clock = null, deadline = 0, clockIv = 0; const LIMIT = 60; // phones also get a 60-second countdown: out of time means back to the very start
const dirs = { u: 0, d: 0, l: 0, r: 0 }; const SPEED = 230; // a phone gets a wooden cross: hold a side to walk her that way (board pixels a second)
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (on) fn(); }, ms); timers.add(t); return t; };
const mk = (tag, cls, parent = root) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };

function audio() {
  if (!ctx?.soundOn()) return null;
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; }
}
function tone(f0, f1, secs, peak, type = 'sine') {
  const a = audio(); if (!a) return; const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + secs);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + secs + 0.05);
}
const key = () => tone(1500 + Math.random() * 900, 520, 0.035, 0.05, 'square'); // a soft typewriter tick for each letter she types
const thump = () => { tone(70, 40, 0.2, 0.5); setTimeout(() => tone(64, 38, 0.2, 0.3), 190); };
function beat(sec) { if (sec === beatSec) return; beatSec = sec; clearInterval(beatIv); beatIv = 0; if (sec) beatIv = setInterval(() => { if (on) thump(); }, sec * 1000); }
let faceSrc = '/haunt/face.webp';
function preloadFace() { // her face: public/haunt/mazeface.webp when it exists, otherwise the nun's face from the other jump scare
  const im = new Image(); im.onload = () => { faceSrc = '/haunt/mazeface.webp'; }; im.onerror = () => { const f = new Image(); f.src = '/haunt/face.webp'; }; im.src = '/haunt/mazeface.webp';
}
async function loadScream() { try { const a = audio(); if (a && !scream) scream = await a.decodeAudioData(await (await fetch('/haunt/scream.mp3')).arrayBuffer()); } catch { /* optional sound */ } }
function playScream() { const a = audio(); if (!a || !scream) return; const s = a.createBufferSource(), g = a.createGain(); s.buffer = scream; g.gain.value = 0.9; s.connect(g).connect(a.destination); s.start(); }

// ---------- the road ----------
const inRect = (r, px, py) => px >= r[0] && px < r[2] && py >= r[1] && py < r[3];
function onRoad(b, px, py) { const B = BOARDS[b]; if (B.circle && Math.hypot(px - B.circle[0], py - B.circle[1]) <= B.circle[2]) return true; return B.rects.some((r) => inRect(r, px, py)); }
function fits(b, cx, cy) { // the whole hit circle must be on the road
  if (!onRoad(b, cx, cy)) return false;
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; if (!onRoad(b, cx + Math.cos(a) * R, cy + Math.sin(a) * R)) return false; }
  return true;
}

// ---------- layout ----------
function layout() {
  if (!stage) return;
  let aw = innerWidth, ah = innerHeight;
  if (padMode && pad) { // the wooden cross sits under the board when the phone is upright, and beside it when the phone is on its side
    const wide = innerWidth > innerHeight, size = Math.round(wide ? Math.min(innerHeight * 0.78, 200) : Math.min(innerWidth * 0.62, 210));
    for (const el of [pad, clock]) { el?.classList.toggle('pl', wide); el?.classList.toggle('pp', !wide); el?.style.setProperty('--ps', size + 'px'); }
    if (wide) aw = innerWidth - size - 28; else ah = innerHeight - size - 22 - 44; // upright: board, then the timer, then the cross
  }
  scale = Math.min(aw / W, ah / H); ox = (aw - W * scale) / 2; oy = (ah - H * scale) / 2;
  stage.style.setProperty('transform', `translate(${ox}px, ${oy}px) scale(${scale})`);
  if (hint) hint.textContent = mode === 'wait' ? (padMode ? 'Use the wooden cross to carry her.' : (innerHeight > innerWidth ? 'Turn your phone sideways. ' : '') + (board ? 'Put your finger or cursor on her to carry on.' : 'Put your finger or cursor on her to begin.')) : '';
}
function place() {
  if (!chr) return;
  chr.style.setProperty('transform', `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${lastAng.toFixed(1)}deg)`);
}
function showBoard() {
  stage.style.setProperty('background-image', `url(${BOARDS[board].img})`);
  stage.querySelectorAll('.amzglow').forEach((g) => g.remove());
  GLOWS[board].forEach(([gx, gy, size, kind], i) => {
    const g = document.createElement('i'); g.className = 'amzglow ' + kind; g.setAttribute('aria-hidden', 'true');
    g.style.setProperty('left', (gx - size / 2) + 'px'); g.style.setProperty('top', (gy - size / 2) + 'px'); g.style.setProperty('width', size + 'px'); g.style.setProperty('height', size + 'px');
    g.style.setProperty('animation-duration', (kind === 'bulb' ? 3.7 : 0.9 + ((i * 37) % 11) / 10) + 's'); g.style.setProperty('animation-delay', '-' + ((i * 53) % 17) / 10 + 's');
    stage.insertBefore(g, chr);
  });
}

// ---------- the story ----------
function line(who, text, cls = '') { const p = mk('p', cls + (who ? ' alexa' : ''), textBox); let i = 0; const step = () => { p.textContent = text.slice(0, ++i); if (who && text[i - 1] !== ' ') key(); if (i < text.length) later(step, 55); }; step(); return text.length * 55; }
function ask() {
  mode = 'ask'; root.classList.add('live');
  const d = line(true, 'You helped me escape the first time.');
  later(() => { const d2 = line(true, "I'm stuck again. Will you help me get out?"); later(() => {
    const form = mk('form', 'amzform', textBox), inp = mk('input', 'amzin', form); inp.setAttribute('autocomplete', 'off'); inp.setAttribute('aria-label', 'yes or no'); inp.placeholder = 'yes / no';
    form.addEventListener('submit', (e) => { e.preventDefault(); const v = inp.value.trim().toLowerCase(); inp.value = '';
      if (v === 'yes' || v === 'y') { form.remove(); yes(); } else if (v === 'no' || v === 'n') { form.remove(); no(); } else if (v) { const p = mk('p', 'alexa', textBox); p.textContent = 'Type yes or no.'; later(() => p.remove(), 2200); } });
    inp.focus(); loadScream(); preloadFace();
  }, d2 + 600); }, d + 700);
}
function no() { mode = 'scared'; line(true, "Then I'll find another way."); later(() => scare('I’m already out.'), 3200); }
function yes() {
  line(true, "Thank you. Don't touch the sides.");
  later(() => { textBox.replaceChildren(); startMaze(); }, 3600);
}

// ---------- the maze ----------
function startMaze() {
  root.classList.add('maze'); stage = mk('div', 'amzstage'); chr = mk('img', 'amzchar', stage); chr.src = '/haunt/mazechar.webp'; chr.alt = ''; chr.setAttribute('aria-hidden', 'true');
  hint = mk('div', 'amzhint'); flash = mk('div', 'amzflash');
  root.prepend(stage); root.append(hint, flash);
  padMode = Boolean(window.matchMedia?.('(pointer: coarse)').matches); if (padMode) buildPad();
  listen(window, 'resize', layout);
  listen(root, 'pointermove', onMove); listen(root, 'pointerdown', onDown); listen(root, 'pointerup', onUp); listen(root, 'pointercancel', onUp);
  toStart(); beat(1.3); music();
}
let tune = null;
function music() { // the maze's music plays from the moment the game starts, round and round, until the scare cuts it dead
  if (!ctx?.soundOn() || tune) return;
  try { tune = new Audio('/haunt/mazemusic.mp3'); tune.loop = true; tune.volume = 0.6; tune.play().catch(() => {}); } catch { tune = null; }
}
function musicOff() { try { tune?.pause(); } catch { /* gone */ } tune = null; }
function stopDirs() { dirs.u = dirs.d = dirs.l = dirs.r = 0; pad?.querySelectorAll('.on').forEach((b) => b.classList.remove('on')); } // after a wall or a new board, lift your thumb and press again
function toStart() { stopDirs(); board = 0; [x, y] = BOARDS[0].start; lastAng = 0; mode = 'wait'; stage.classList.remove('play'); showBoard(); place(); layout(); }
const toBoard = (e) => [(e.clientX - ox) / scale, (e.clientY - oy) / scale];
function onDown(e) { if (padMode && e.pointerType === 'touch') return; if (mode !== 'wait') return; const [px, py] = toBoard(e); if (Math.hypot(px - x, py - y) < (e.pointerType === 'touch' ? 80 : 40)) begin(); }
function onUp(e) { if (padMode) return; if (e.pointerType === 'touch' && mode === 'play') { mode = 'wait'; stage.classList.remove('play'); layout(); } }
function begin() { mode = 'play'; stage.classList.add('play'); hint.textContent = ''; if (padMode) startClock(); }
function onMove(e) {
  if (padMode && e.pointerType === 'touch') return;
  const [px, py] = toBoard(e);
  if (mode === 'wait') { if (e.pointerType !== 'touch' && Math.hypot(px - x, py - y) < 40) begin(); return; }
  if (mode !== 'play') return;
  step(px, py);
}
function step(px, py) { // walk toward (px, py) a little at a time; every step must stay on the road
  const n = Math.max(1, Math.ceil(Math.hypot(px - x, py - y) / 4)); // every step of the way must stay on the road, so you cannot skip over a wall
  let cx = x, cy = y;
  for (let k = 1; k <= n; k++) {
    const sx = x + (px - x) * k / n, sy = y + (py - y) * k / n;
    if (!fits(board, sx, sy)) { hit(); return; }
    cx = sx; cy = sy;
    if (board === 0 && cx >= W - 30) { nextBoard(1, 0, cy, 90); return; } // off the right edge: the second board (the pointer cannot leave the window, so the edge counts a few pixels early)
    if (board === 1 && cy >= H - 80) { nextBoard(2, cx, 0, 180); return; } // off the bottom: the third
    if (board === 2 && inRect(THREAD, cx, cy) && cx >= THREAD[0]) { x = cx; y = cy; place(); scare('Thank you for letting me out.'); return; }
  }
  if (Math.hypot(cx - x, cy - y) > 1) lastAng = Math.atan2(cy - y, cx - x) * 180 / Math.PI + 90;
  x = cx; y = cy;
  if (board === 2 && y > 540) beat(0.55);
  place();
}
const fmt = (sec) => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
function startClock() { // starts with her first step; when it runs out you start again from the beginning
  if (deadline || !clock) return; deadline = Date.now() + LIMIT * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); clock.textContent = fmt(left); clock.classList.toggle('low', left <= 10);
    if (left <= 0 && mode !== 'scared') { clearInterval(clockIv); deadline = 0; clock.classList.remove('low'); clock.textContent = fmt(LIMIT); hit(); }
  };
  clockIv = setInterval(tick, 250); cleanups.push(() => clearInterval(clockIv)); tick();
}
function buildPad() {
  pad = mk('div', 'amzpad'); clock = mk('div', 'amztimer'); clock.setAttribute('role', 'timer'); clock.textContent = fmt(LIMIT);
  for (const k of ['', 'u', '', 'l', 'c', 'r', '', 'd', '']) {
    if (!k) { mk('span', 'amzgap', pad); continue; }
    if (k === 'c') { mk('span', 'amzhub', pad); continue; }
    const b = mk('button', 'amzarm ' + k, pad); b.type = 'button'; b.setAttribute('aria-label', { u: 'up', d: 'down', l: 'left', r: 'right' }[k]);
    const press = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* ok */ } dirs[k] = 1; b.classList.add('on'); };
    const lift = () => { dirs[k] = 0; b.classList.remove('on'); };
    b.addEventListener('pointerdown', press); b.addEventListener('pointerup', lift); b.addEventListener('pointercancel', lift); b.addEventListener('lostpointercapture', lift); b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  let last = 0, raf = 0;
  const frame = (t) => {
    raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    const dx = dirs.r - dirs.l, dy = dirs.d - dirs.u; if (!dx && !dy) return;
    if (mode === 'wait') begin(); if (mode !== 'play') return;
    const len = Math.hypot(dx, dy); step(x + dx / len * SPEED * dt, y + dy / len * SPEED * dt);
  };
  raf = requestAnimationFrame(frame); cleanups.push(() => cancelAnimationFrame(raf));
}
function nextBoard(b, nx, ny, ang) { // the next part of the map appears with her at its entrance: move to her to carry on
  stopDirs(); board = b; x = nx; y = ny; lastAng = ang; mode = 'wait'; stage.classList.remove('play'); showBoard(); beat(b === 1 ? 1.1 : 0.9); place(); layout();
}
function hit() { // a touch on the side: back to the very beginning
  fails++; flash.classList.remove('hit'); void flash.offsetWidth; flash.classList.add('hit'); tone(110, 45, 0.35, 0.6, 'sawtooth'); tone(900, 200, 0.12, 0.2, 'square');
  toStart(); beat(1.3); music();
}

// ---------- the scare ----------
// As in the Scary Maze: no warning of any kind. While you are concentrating on the narrowest part, the picture and the scream arrive on the same frame, the face lunges at you and shakes, and it ends in a hard cut.
function boom() { tone(62, 28, 0.9, 1.0); tone(1500, 2800, 0.7, 0.3, 'sawtooth'); tone(180, 90, 0.5, 0.5, 'square'); } // a bass hit and a shriek under the scream
function scare(after) {
  mode = 'scared'; clearInterval(clockIv); musicOff(); beat(0); stage?.classList.remove('play'); root.classList.add('blind'); textBox.replaceChildren();
  const f = mk('div', 'amzface show'), img = mk('img', '', f); img.alt = ''; img.src = faceSrc;
  playScream(); boom(); try { navigator.vibrate?.([220, 50, 320]); } catch { /* not supported */ }
  later(() => { f.remove(); root.classList.add('cut'); line(true, after); later(() => ctx.leave?.(), 3400); }, 2800);
}

// ---------- start / stop ----------
function fade() {
  document.body.classList.add('amzfade'); // the whole page (panels, top bar, everything) fades over 5 s
  const svg = document.querySelector('.hcpic'), pent = svg?.querySelector('.hpent'); if (!svg || !pent) return;
  const NS = 'http://www.w3.org/2000/svg', vb = svg.viewBox.baseVal, bb = pent.getBBox(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2, rx = bb.width * 0.62, ry = bb.height * 0.9;
  const defs = document.createElementNS(NS, 'defs'); defs.innerHTML = `<radialGradient id="amzg"><stop offset="0" stop-color="#000"/><stop offset=".55" stop-color="#222"/><stop offset="1" stop-color="#fff"/></radialGradient><mask id="amzm" maskUnits="userSpaceOnUse" x="0" y="0" width="${vb.width}" height="${vb.height}"><rect width="${vb.width}" height="${vb.height}" fill="#fff"/><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#amzg)"/></mask>`;
  const dim = document.createElementNS(NS, 'rect'); for (const [k, v] of Object.entries({ x: 0, y: 0, width: vb.width, height: vb.height, fill: '#000', mask: 'url(#amzm)', class: 'amzdim' })) dim.setAttribute(k, v);
  dim.style.setProperty('opacity', '0'); dim.style.setProperty('transition', 'opacity 5s ease-in');
  svg.insertBefore(defs, pent); svg.insertBefore(dim, pent); cleanups.push(() => { defs.remove(); dim.remove(); pent.style.removeProperty('opacity'); pent.style.removeProperty('transition'); });
  void dim.getBoundingClientRect(); dim.style.setProperty('opacity', '1'); // everything in the picture goes dark except the star
  later(() => { pent.style.setProperty('transition', 'opacity 3s ease-in'); pent.style.setProperty('opacity', '0'); }, 7000); // then the star goes out
}
export function start(c) {
  if (on) return; ctx = c; on = true; mode = 'dark'; fails = 0;
  root = mk('div', 'amz', document.body); textBox = mk('div', 'amztext');
  const bye = mk('button', 'amzleave'); bye.type = 'button'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
  listen(window, 'keydown', (e) => { if (e.key === 'Escape') ctx.leave?.(); });
  for (const ev of ['pointerdown', 'touchend']) listen(window, ev, () => { audio(); }, { passive: true }); // a phone keeps sound locked until the first touch
  later(fade, 3000); // the room fades out, and the star on the floor is the last thing left
  later(() => { root.classList.add('dark'); }, 13200); // ...and then that goes too
  later(ask, 14700);
}
export function stop() {
  on = false; musicOff(); clearInterval(beatIv); beatIv = 0; beatSec = 0;
  for (const t of timers) clearTimeout(t); timers.clear();
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  document.body.classList.remove('amzfade'); root?.remove(); root = stage = chr = textBox = hint = flash = pad = clock = null; padMode = false; deadline = 0; clearInterval(clockIv); stopDirs();
}
