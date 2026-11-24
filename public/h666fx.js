// Room 666 (Haunted Hours): the room is taken over, gets worse for ten minutes, and ends in ruin. Everything is drawn on this page only.
//
//   1:30 blood begins to run down the chat window      2:30 every time reads 6:66 for a few seconds
//   3:00 the message box talks back                    3:30 a heartbeat starts (it gets faster and louder all the way to the end)
//   4:30 the other rooms in the list rot for a moment  6:00 your whisper recording, 6:15 a scratched warning, 6:30 three knocks
//   7:00 every name reads HE, 7:30 the room goes cold, 8:00 "Alexa is typing..." (nothing comes), 8:25 the edges close in, 8:45 knocks and a shudder
//   9:00 the walls lean in; "It's coming down."
//   9:30 cracks cross the screen, the words blur       9:45 the room trembles and flickers, more cracks
//  10:00 Alexa says her line (app.js)                 10:10 "THERE IS NO ROOM."
//  10:20 the lights die and the room crashes down into ruin: the same pieces that rose at the start fall and stay down.
//        The rooms list and the top bar still work (so you can leave); the chat and the side column do nothing.
// start(ctx) / stop(). ctx: { say(text), soundOn(), ruin() }

const rnd = (a, b) => a + Math.random() * (b - a);
const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ0123456789'.split('');
let ctx = null, on = false, ac = null, beatIv = 0, period = 1.3, vol = 0.12, ended = false;
const timers = new Set(), nodes = new Set(), undo = [];
function later(sec, fn) { const t = setTimeout(() => { timers.delete(t); if (on) { try { fn(); } catch (e) { console.warn('h666fx', e); } } }, sec * 1000); timers.add(t); return t; }
function mk(tag, cls, html, parent = document.body) { const e = document.createElement(tag); if (cls) e.className = cls; e.setAttribute('aria-hidden', 'true'); if (html) e.innerHTML = html; parent.append(e); nodes.add(e); return e; }
function cls(name, add = true) { document.body.classList.toggle(name, add); }

// ---------- sound ----------
function audio() { if (!ctx?.soundOn()) return null; if (document.body.classList.contains('hj-silent')) return null; try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function thump(v) { // one heartbeat: two soft low knocks
  const a = audio(); if (!a) return;
  for (const [at, g] of [[0, 1], [0.2, 0.7]]) {
    const o = a.createOscillator(), gn = a.createGain(), t = a.currentTime + at; o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.14);
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v * g * 5, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(gn).connect(a.destination); o.start(t); o.stop(t + 0.25);
  }
}
function boom() { // the crash: a heavy impact, a rush of noise, and falling debris
  const a = audio(); if (!a) return; const t = a.currentTime;
  const o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(24, t + 0.9); og.gain.setValueAtTime(1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.4); o.connect(og).connect(a.destination); o.start(t); o.stop(t + 1.5);
  const len = a.sampleRate * 2, nb = a.createBuffer(1, len, a.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
  const n = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); n.buffer = nb; f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(140, t + 1.8); g.gain.value = 0.9; n.connect(f).connect(g).connect(a.destination); n.start(t);
  for (let k = 0; k < 9; k++) { const at = t + 0.25 + rnd(0, 1.6), c = a.createOscillator(), cg = a.createGain(); c.type = 'square'; c.frequency.value = rnd(180, 700); cg.gain.setValueAtTime(0.0001, at); cg.gain.exponentialRampToValueAtTime(0.12, at + 0.005); cg.gain.exponentialRampToValueAtTime(0.0001, at + 0.05); c.connect(cg).connect(a.destination); c.start(at); c.stop(at + 0.08); }
}
function crackTick() { const a = audio(); if (!a) return; const t = a.currentTime, o = a.createOscillator(), g = a.createGain(); o.type = 'square'; o.frequency.value = rnd(900, 2600); g.gain.setValueAtTime(0.1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.04); }

let whisperBuf = null;
async function whisper(g = 0.6) {
  const a = audio(); if (!a) return;
  try { if (!whisperBuf) whisperBuf = await a.decodeAudioData(await (await fetch('/haunt/whisper.mp3')).arrayBuffer()); } catch { return; }
  const src = a.createBufferSource(), gn = a.createGain(); src.buffer = whisperBuf; gn.gain.value = g; src.connect(gn).connect(a.destination); src.start();
}
let spooky = null, spookySrc = null, spookyGain = null, spookyBusy = false;
async function spookyLoad() { // fetched ahead of time; decoding does not depend on the sound gate, so it is ready when needed
  if (spooky || spookyBusy) return; spookyBusy = true;
  try { const a = ac ||= new (window.AudioContext || window.webkitAudioContext)(); spooky = await a.decodeAudioData(await (await fetch('/haunt/spooky6.mp3')).arrayBuffer()); } catch { /* optional sound */ }
  spookyBusy = false;
}
async function spookyPlay() { // the long spooky track, from 1:01 before the crash to the crash
  if (!spooky) await spookyLoad();
  const a = audio(); if (!a || !spooky || !on || ended) return; const src = a.createBufferSource(), g = a.createGain(); src.buffer = spooky; g.gain.value = 0.8; src.connect(g).connect(a.destination); src.start(); spookySrc = src; spookyGain = g;
}
function bell(n = 1, gap = 2.6) { // a loud, deep church bell, and the spooky track ducks so it can be heard over it
  const a = audio(); if (!a) return; const t = a.currentTime;
  if (spookyGain) { spookyGain.gain.cancelScheduledValues(t); spookyGain.gain.setValueAtTime(spookyGain.gain.value, t); spookyGain.gain.linearRampToValueAtTime(0.18, t + 0.15); spookyGain.gain.setValueAtTime(0.18, t + (n - 1) * gap + 4.2); spookyGain.gain.linearRampToValueAtTime(0.8, t + (n - 1) * gap + 5.5); }
  for (let k = 0; k < n; k++) { const at = t + k * gap; for (const [m, v] of [[1, 1], [2.0, 0.6], [2.76, 0.5], [5.4, 0.3], [0.5, 0.8]]) { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = 130 * m; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.5 * v, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 5 / (0.6 + m * 0.35)); o.connect(g).connect(a.destination); o.start(at); o.stop(at + 6); } }
}
function knocks(n, v = 0.5) { // heavy knocks on wood
  const a = audio(); if (!a) return;
  for (let i = 0; i < n; i++) { const t = a.currentTime + i * 0.42, o = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.09); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.2); }
}
function typeBox(text) { // the ghost types into your message box
  const box = document.querySelector('.composer textarea'); if (!box) return; let i = 0; box.value = '';
  const step = () => { if (!box.isConnected) return; box.value = text.slice(0, ++i); box.dispatchEvent(new Event('input', { bubbles: true })); if (i < text.length) later(0.09, step); };
  step();
}
function scratch() { // a word scratched in red on the chat window
  const chat = document.querySelector('.panel.chat'); if (!chat) return;
  const w = mk('div', 'h666scratch', 'BEHIND YOU', chat); later(7, () => { w.remove(); nodes.delete(w); });
}
function nameHe() { // only the name text node, so the AI tag and the time stay
  const ns = [...document.querySelectorAll('.msg .who')].map((w) => w.firstChild).filter((n) => n && n.nodeType === 3); if (!ns.length) return; const old = ns.map((n) => n.textContent);
  ns.forEach((n) => { n.textContent = 'HE'; }); const fix = () => ns.forEach((n, i) => { if (n.textContent === 'HE') n.textContent = old[i]; }); later(5, fix); undo.push(fix);
}
function typing() { // "Alexa is typing..." and nothing ever arrives
  const box = document.querySelector('.composer'); if (!box) return; const t = mk('div', 'h666typing', 'Alexa is typing…', box.parentElement); box.before(t); later(7, () => { t.remove(); nodes.delete(t); });
}

// ---------- the heartbeat ----------
function setBeat(p, v) {
  period = p; vol = v; document.body.style.setProperty('--bp', p + 's'); cls('h666beat', true); if (!document.querySelector('.h666pulse')) mk('div', 'h666pulse');
  clearInterval(beatIv); beatIv = setInterval(() => { if (on && !ended) thump(vol); }, p * 1000); thump(vol);
}

// ---------- the escalation ----------
function drips(speed = 1) { // blood runs down the chat window from a ragged pool along the top edge: drips of every width that creep, stall, swell and slide, each trailing a thin wet line
  const chat = document.querySelector('.panel.chat'); if (!chat) return;
  const cv = mk('canvas', 'h666blood', '', chat), c = cv.getContext('2d'); let W = 0, H = 0, D = 1;
  const size = () => { D = Math.min(2, window.devicePixelRatio || 1); W = chat.clientWidth; H = chat.clientHeight; cv.width = Math.round(W * D); cv.height = Math.round(H * D); c.setTransform(D, 0, 0, D, 0, 0); };
  size(); const ro = new ResizeObserver(size); ro.observe(chat); undo.push(() => ro.disconnect());
  const ds = [], t0 = performance.now(), ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
  const add = () => { const w = Math.random() < 0.25 ? rnd(6, 10) : Math.random() < 0.6 ? rnd(3, 5.5) : rnd(1.6, 2.8), maxLen = Math.min(H * 0.7, w > 5 ? rnd(120, 300) : rnd(50, 220));
    ds.push({ x: rnd(14, Math.max(30, W - 14)), w, maxLen, pts: [[0, 0]], len: 0, dx: 0, dur: rnd(90, 420), mv: false, tt: rnd(0, 12), v: 0, stall: 0 }); };
  for (let i = 0; i < 4; i++) add();
  let next = 20, last = 0;
  const pool = (k) => { const hx = (x) => { let h = 3 + 2.5 * Math.sin(x / 37 + ph[0]) + 2 * Math.sin(x / 13 + ph[1]) + 1.5 * Math.sin(x / 71 + ph[2]); for (const d of ds) { const u = (x - d.x) / (d.w * 1.7 + 4); h += d.w * 1.4 * Math.exp(-u * u); } return Math.max(1.5, h) * k; };
    c.beginPath(); c.moveTo(0, 0); for (let x = 0; x <= W; x += 4) c.lineTo(x, hx(x)); c.lineTo(W, 0); c.closePath();
    const g = c.createLinearGradient(0, 0, 0, 16 * k); g.addColorStop(0, '#5c070b'); g.addColorStop(0.6, '#8f0c12'); g.addColorStop(1, '#6a090e'); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255, 120, 110, .22)'; c.lineWidth = 1; c.beginPath(); for (let x = 0; x <= W; x += 4) { const y = hx(x) - 1.2; x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); };
  const drip = (d) => {
    const n = d.pts.length, hw = (i) => d.w * (0.26 + 0.14 * (i / Math.max(1, n - 1))), r = d.w * (0.6 + 0.2 * Math.min(1, d.stall / 8));
    c.beginPath(); c.moveTo(d.x + d.pts[0][0] - hw(0), 0); for (let i = 1; i < n; i++) c.lineTo(d.x + d.pts[i][0] - hw(i), d.pts[i][1]);
    const [hx, hy] = d.pts[n - 1]; c.arc(d.x + hx, hy + r * 0.3, r, Math.PI, 0, true); for (let i = n - 1; i >= 0; i--) c.lineTo(d.x + d.pts[i][0] + hw(i), d.pts[i][1]); c.closePath();
    c.shadowColor = 'rgba(40, 0, 0, .7)'; c.shadowBlur = 3; c.fillStyle = '#930d13'; c.fill(); c.shadowBlur = 0; c.strokeStyle = 'rgba(60, 3, 6, .8)'; c.lineWidth = 0.8; c.stroke();
    c.strokeStyle = 'rgba(255, 150, 140, .32)'; c.lineWidth = Math.max(0.7, d.w * 0.12); c.beginPath(); for (let i = 0; i < n; i++) { const x = d.x + d.pts[i][0] - hw(i) * 0.45; i ? c.lineTo(x, d.pts[i][1]) : c.moveTo(x, 0); } c.stroke();
    c.fillStyle = 'rgba(255, 190, 180, .38)'; c.beginPath(); c.ellipse(d.x + hx - r * 0.3, hy - r * 0.1, Math.max(0.6, r * 0.22), Math.max(0.9, r * 0.38), 0, 0, 6.3); c.fill();
  };
  const frame = (now) => {
    if (!on || ended || !cv.isConnected) return; requestAnimationFrame(frame); if (now - last < 33) return; const dt = Math.min(0.2, (now - last) / 1000) * speed; last = now; const t = (now - t0) / 1000 * speed;
    if (t > next && ds.length < 16) { add(); next = t + rnd(18, 45); }
    for (const d of ds) { d.tt -= dt;
      if (d.tt <= 0) { d.mv = !d.mv; d.tt = d.mv ? rnd(1.5, 7) : rnd(3, 16); d.v = d.mv ? (d.maxLen / d.dur) * 2.6 * rnd(0.5, 1.8) : 0; if (d.mv && Math.random() < 0.12) d.v *= 6; } // now and then one lets go and runs
      if (d.mv && d.len < d.maxLen) { d.len += d.v * dt; d.stall = 0; if (d.len - d.pts[d.pts.length - 1][1] >= 3) { d.dx = Math.max(-2.2, Math.min(2.2, d.dx + rnd(-0.35, 0.35))); d.pts.push([d.dx, d.len]); } } else d.stall += dt; }
    c.clearRect(0, 0, W, H); pool(Math.min(1, 0.45 + t / 240)); for (const d of ds) if (d.pts.length > 1) drip(d);
  };
  requestAnimationFrame(frame);
}
function stamps() { // every time of day turns to 6:66 for a few seconds
  const ws = [...document.querySelectorAll('.msg .when')].filter((w) => /\d:\d\d/.test(w.textContent)); if (!ws.length) return;
  const old = ws.map((w) => w.textContent); ws.forEach((w) => { w.textContent = '6:66 PM'; });
  later(7, () => ws.forEach((w, i) => { if (w.textContent === '6:66 PM') w.textContent = old[i]; }));
  undo.push(() => ws.forEach((w, i) => { if (w.textContent === '6:66 PM') w.textContent = old[i]; }));
}
function talkBack() { // the message box answers back
  const box = document.querySelector('.composer textarea'); if (!box) return; const old = box.placeholder; let i = 0;
  const words = ["Don't.", 'Leave.', 'We can see you.', 'Not yet.'];
  const step = () => { if (!box.isConnected) return; box.placeholder = words[i++]; if (i < words.length) later(3.2, step); else later(3.2, () => { box.placeholder = old; }); };
  step(); undo.push(() => { box.placeholder = old; });
}
function rot() { // the other rooms in the list lose their names for a moment
  const names = [...document.querySelectorAll('.roomlink:not(.on) .rname')]; if (!names.length) return;
  const old = names.map((n) => n.textContent), words = ['HELP', 'LEAVE', '666', 'NO', 'RUN', 'ALEXA'];
  const iv = setInterval(() => names.forEach((n) => { n.textContent = words[Math.floor(Math.random() * words.length)]; }), 140);
  const fix = () => { clearInterval(iv); names.forEach((n, i) => { n.textContent = old[i]; }); };
  later(3.5, fix); undo.push(fix);
}
function crackSvg(count, big) { // glass cracks from an impact point near the middle of the chat window
  let svg = document.querySelector('.h666crack');
  if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'h666crack'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); document.body.append(svg); nodes.add(svg); svg.dataset.cx = String(rnd(38, 58)); svg.dataset.cy = String(rnd(34, 56)); }
  const cx = +svg.dataset.cx, cy = +svg.dataset.cy;
  for (let k = 0; k < count; k++) {
    let x = cx, y = cy, a = rnd(0, Math.PI * 2), d = `M${x.toFixed(1)} ${y.toFixed(1)}`; const steps = Math.round(rnd(5, big ? 14 : 9));
    for (let s = 0; s < steps; s++) { a += rnd(-0.6, 0.6); const l = rnd(2, big ? 9 : 6); x += Math.cos(a) * l; y += Math.sin(a) * l; d += ` L${x.toFixed(1)} ${y.toFixed(1)}`; }
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('pathLength', '1'); p.style.animationDelay = (k * 0.12).toFixed(2) + 's'; svg.append(p);
    later(k * 0.12 + 0.1, crackTick);
  }
}
const NS = 'http://www.w3.org/2000/svg';
function nunOnStar(on) { // she stands on the star in the cemetery picture: only seen while the room flickers away, never in the chat itself
  const svg = document.querySelector('.hcpic'); svg?.querySelector('.h666nun')?.remove(); if (!on || !svg) return;
  const vb = svg.viewBox.baseVal, g = vb.width < vb.height ? { x: 470, y: 1290, h: 470 } : { x: 836, y: 735, h: 330 };
  const grp = document.createElementNS(NS, 'g'); grp.setAttribute('class', 'h666nun'); grp.setAttribute('transform', `translate(${g.x} ${g.y}) scale(${(g.h / 560).toFixed(4)})`);
  const im = document.createElementNS(NS, 'image'); im.setAttribute('href', '/haunt/nun_01.webp'); im.setAttribute('x', -116); im.setAttribute('y', -560); im.setAttribute('width', 232); im.setAttribute('height', 560);
  grp.append(im); svg.append(grp);
}
function flicker() { let n = 0; nunOnStar(true); const go = () => { cls('h666flick', n % 2 === 0); if (++n < 12) later(rnd(0.05, 0.2), go); else { cls('h666flick', false); nunOnStar(false); } }; go(); undo.push(() => nunOnStar(false)); }

// ---------- the last minute ----------
function puff() { // candles blown out: a rush of breath
  const a = audio(); if (!a) return; const t = a.currentTime, len = a.sampleRate * 1.4, nb = a.createBuffer(1, len, a.sampleRate), d = nb.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
  const n = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); n.buffer = nb; f.type = 'bandpass'; f.frequency.value = 900; g.gain.value = 0.35; n.connect(f).connect(g).connect(a.destination); n.start(t);
}
function drain() { cls('h666gray', true); } // all the colour leaves the tiles (the lettering stays)
function ghostSpin() { // the ghost pointer lets go of yours and spins out of control
  const orig = document.querySelector('.haunt-cursor'); if (!orig) return;
  cls('h666spin', true);
  const g = mk('div', 'h666cursor', orig.innerHTML); let t0 = performance.now(), raf = 0;
  const frame = (t) => {
    if (!on || ended) return; const k = (t - t0) / 1000, sp = 1 + k * 0.5;
    const x = innerWidth / 2 + Math.sin(k * 2.1 * sp) * innerWidth * 0.4 + Math.sin(k * 7.3) * 60, y = innerHeight / 2 + Math.cos(k * 1.7 * sp) * innerHeight * 0.38 + Math.cos(k * 9.1) * 50;
    g.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) rotate(${(k * 540 * sp).toFixed(0)}deg) scale(${(1 + Math.min(k, 30) * 0.08).toFixed(2)})`; raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame); undo.push(() => cancelAnimationFrame(raf));
}
function eyeSpin() { // 30 s left: the eyeball at the top spins faster and faster, its veined back coming round; at 10 s left it flies off the screen for good
  const ball = document.querySelector('.hbe-ball'); if (!ball) return;
  const eye = ball._eye; let raf = 0;
  if (eye) { const t0 = performance.now(); eye.look(0, 0); const ramp = () => { if (!on) return; eye.setSpin(150 + (performance.now() - t0) / 1000 * 70); if (!ball.dataset.gone) raf = requestAnimationFrame(ramp); }; raf = requestAnimationFrame(ramp); }
  later(20, () => { ball.dataset.gone = '1'; cancelAnimationFrame(raf); ball.classList.add('h666eyefly'); later(1.6, () => { ball.style.display = 'none'; eye?.setSpin(0); }); });
  undo.push(() => { cancelAnimationFrame(raf); ball.classList.remove('h666eyefly'); ball.style.removeProperty('display'); delete ball.dataset.gone; eye?.setSpin(0); eye?.look(0, 0); });
}
function scene() { // the moon goes black, the candles go out, and all that is left lit is the star on the ground
  const svg = document.querySelector('.hcpic'), pent = svg?.querySelector('.hpent'); if (!svg || !pent) return;
  const NS = 'http://www.w3.org/2000/svg', vb = svg.viewBox.baseVal, bb = pent.getBBox(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2, rx = bb.width * 0.62, ry = bb.height * 0.9;
  const add = (tag, attrs, parent = svg) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.insertBefore(e, parent === svg ? pent : null); nodes.add(e); return e; };
  const defs = add('defs', {}); const rg = document.createElementNS(NS, 'radialGradient'); rg.setAttribute('id', 'h666g'); rg.innerHTML = '<stop offset="0" stop-color="#000"/><stop offset=".55" stop-color="#222"/><stop offset="1" stop-color="#fff"/>'; defs.append(rg);
  const mask = document.createElementNS(NS, 'mask'); mask.setAttribute('id', 'h666m'); mask.setAttribute('maskUnits', 'userSpaceOnUse'); mask.setAttribute('x', '0'); mask.setAttribute('y', '0'); mask.setAttribute('width', vb.width); mask.setAttribute('height', vb.height);
  mask.innerHTML = `<rect width="${vb.width}" height="${vb.height}" fill="#fff"/><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#h666g)"/>`; defs.append(mask);
  add('rect', { class: 'h666dim', x: '0', y: '0', width: vb.width, height: vb.height, fill: '#000', mask: 'url(#h666m)' });
  eclipse(svg, pent, vb.width > vb.height ? SKY.wide.moon : SKY.tall.moon); // above the dimming, so the ring stays lit
  puff();
}

// ---------- the sky over the cemetery (room 666 only): bats fly past the moon, clouds cover it and the picture darkens, now and then the moon goes blood red,
// a shadow hangs from a tree, and at the end the moon is a black disc with a ring of fire (an eclipse). Everything is drawn inside the cemetery picture. ----------
const SKY = {
  wide: { moon: [838.6, 310.9, 58.4], fix: ['/haunt/batfix_wide.webp', 653.12, 278.67, 522.5, 130.62], band: [235, 400], tree: { b: 'M446 459 C462 452 488 454 514 448 M486 452 C494 446 500 444 508 440 M444 506 C447 488 444 472 447 459 C446 450 442 444 436 438 M446 466 C440 462 434 462 428 458', rx: 512, ry: 449, fy: 463, fh: 40 } },
  tall: { moon: [471, 571, 50.3], fix: ['/haunt/batfix_tall.webp', 248.32, 457.43, 444.36, 248.32], band: [470, 700], tree: { b: 'M344 757 C360 750 380 752 390 746 M372 751 C378 745 383 743 388 739 M342 806 C345 788 342 772 345 757 C344 748 340 742 334 736 M344 766 C338 762 332 762 326 758', rx: 388, ry: 747, fy: 761, fh: 40 } },
};
let skyOn = false, skyRaf = 0, skyUndo = null, skyApi = null;
function hanging(x, y, h) { // a long dark shape with a head, a bent neck and arms hanging; too dark to say what it is
  const u = h / 40; const P = (a, b) => `${(x + a * u).toFixed(1)} ${(y + b * u).toFixed(1)}`;
  return `<ellipse cx="${(x + 0.6 * u).toFixed(1)}" cy="${(y + 3 * u).toFixed(1)}" rx="${(2.7 * u).toFixed(1)}" ry="${(3.2 * u).toFixed(1)}"/>` +
    `<path d="M${P(-3, 6)} L${P(4, 6)} L${P(5, 24)} L${P(3, 38)} L${P(-1, 40)} L${P(-3, 24)} Z"/>` +
    `<path d="M${P(-3, 8)} L${P(-6.5, 24)} L${P(-5, 25)} L${P(-2, 12)} Z M${P(4, 8)} L${P(7, 23)} L${P(5.6, 24.4)} L${P(2.6, 12)} Z"/>`;
}
function skyFx(ambient = false) { // ambient: the same sky in every haunted room (bats, clouds, the red moon), without the tree figure and the 666 story
  if (skyOn) { if (ambient) return; skyUndo?.(); }
  const svgNow = () => document.querySelector('.hcpic'); let g = null, bats = [], clouds = [], bloodT = 0, redT = 0, nextBat = 0, nextCloud = 0, nextBlood = 0, t0 = performance.now(), cfg = null, lastBuild = 0, dark = null, bloodDisc = null, bloodGlow = null;
  const build = () => {
    const svg = svgNow(); if (!svg) return false; const vb = svg.viewBox.baseVal, pent = svg.querySelector('.hpent'); cfg = vb.width > vb.height ? SKY.wide : SKY.tall;
    svg.querySelector('.h666sky')?.remove(); g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'h666sky'); g.setAttribute('aria-hidden', 'true');
    const [mx, my, mr] = cfg.moon, [fu, fx, fy, fw, fh] = cfg.fix, tr = cfg.tree;
    g.innerHTML = `<defs><filter id="h666cb" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="${(mr * 0.12).toFixed(1)}"/></filter><filter id="h666tb"><feGaussianBlur stdDeviation=".5"/></filter>` +
      `<radialGradient id="h666rg"><stop offset="0" stop-color="#ff2a18" stop-opacity=".6"/><stop offset=".45" stop-color="#d01008" stop-opacity=".3"/><stop offset="1" stop-color="#900" stop-opacity="0"/></radialGradient></defs>` +
      `<image href="${fu}" x="${fx}" y="${fy}" width="${fw}" height="${fh}" preserveAspectRatio="none"/>` + // the bats painted into the picture are covered with plain sky; real ones fly instead
      `<circle class="h666bg" cx="${mx}" cy="${my}" r="${(mr * 2.6).toFixed(1)}" fill="url(#h666rg)" opacity="0"/>` +
      `<circle class="h666bd" cx="${mx}" cy="${my}" r="${(mr * 1.01).toFixed(1)}" fill="#d4140d" opacity="0"/>` +
      `<g class="h666cl"></g><g class="h666bt"></g>` +
      (ambient ? '' : `<g filter="url(#h666tb)" opacity=".8"><path d="${tr.b}" fill="none" stroke="#050304" stroke-width="3" stroke-linecap="round"/><g><animateTransform attributeName="transform" type="rotate" values="-2.6 ${tr.rx} ${tr.ry};2.6 ${tr.rx} ${tr.ry};-2.6 ${tr.rx} ${tr.ry}" dur="6.5s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"/>` +
      `<path d="M${tr.rx} ${tr.ry} L${tr.rx} ${tr.fy}" stroke="#0a0506" stroke-width=".7"/><g fill="#050304">${hanging(tr.rx, tr.fy, tr.fh)}</g></g></g>`) +
      `<rect class="h666dk" x="0" y="0" width="${vb.width}" height="${vb.height}" fill="#000" opacity="0"/>`;
    svg.insertBefore(g, pent || null); dark = g.querySelector('.h666dk'); bloodDisc = g.querySelector('.h666bd'); bloodGlow = g.querySelector('.h666bg'); bats = []; clouds = []; return true;
  };
  const bat = () => { // a bat crosses the sky near the moon, flapping, bobbing
    const [mx, my, mr] = cfg.moon, dir = Math.random() < 0.5 ? 1 : -1, W = svgNow().viewBox.baseVal.width, sz = rnd(0.8, 1.5) * (mr / 58), y0 = rnd(cfg.band[0], cfg.band[1]), el = document.createElementNS(NS, 'g'), wing = 'M0 0 C-4 -7 -11 -8 -17 -3 C-14 -3 -12 -1 -11 2 C-9 0 -7 0 -5 2 C-3 1 -2 2 0 3 Z';
    el.setAttribute('fill', '#060304'); el.innerHTML = `<g class="L"><path d="${wing}"/></g><g class="R"><path d="${wing}" transform="scale(-1 1)"/></g><ellipse cx="0" cy="1.2" rx="2.2" ry="3.4"/><path d="M-1.6 -1.6 L-1.2 -4.6 L0 -2.6 L1.2 -4.6 L1.6 -1.6 Z"/>`;
    g.querySelector('.h666bt').append(el);
    bats.push({ el, L: el.querySelector('.L'), R: el.querySelector('.R'), x: dir > 0 ? -30 : W + 30, y: y0, vx: dir * rnd(55, 95), ph: rnd(0, 6), f: rnd(9, 14), bob: rnd(6, 16), sz, W, born: performance.now() });
  };
  const cloud = () => {
    const [mx, my, mr] = cfg.moon, W = svgNow().viewBox.baseVal.width, cw = mr * rnd(5, 7.5), el = document.createElementNS(NS, 'g'); el.setAttribute('filter', 'url(#h666cb)'); el.setAttribute('fill', '#0a0405');
    let h = ''; for (let i = 0; i < 7; i++) h += `<ellipse cx="${(rnd(-0.5, 0.5) * cw).toFixed(1)}" cy="${(rnd(-0.28, 0.28) * mr).toFixed(1)}" rx="${(cw * rnd(0.16, 0.3)).toFixed(1)}" ry="${(mr * rnd(0.38, 0.62)).toFixed(1)}"/>`;
    el.innerHTML = h; el.setAttribute('opacity', '0.93'); g.querySelector('.h666cl').append(el);
    const from = Math.random() < 0.5 ? 1 : -1; clouds.push({ el, cw, x: from > 0 ? mx - W * 0.3 : mx + W * 0.3, y: my + rnd(-0.25, 0.35) * mr, vx: from * rnd(22, 32) });
  };
  let last = performance.now(), cover = 0;
  const frame = (now) => {
    if (!skyOn || (!on && !ambient)) return; skyRaf = requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; const t = (now - t0) / 1000;
    if (!g || !g.isConnected) { if (ambient && now - lastBuild > 20000 && !svgNow()) { skyUndo?.(); return; } if (now - lastBuild > 700) { lastBuild = now; build(); } if (!g?.isConnected) return; }
    const [mx, my, mr] = cfg.moon;
    if (t > nextBat) { const n = 1 + (Math.random() < 0.4) + (Math.random() < 0.15); for (let i = 0; i < n; i++) (ambient ? ((f, d) => setTimeout(f, d * 1000)) : later)(i * 0.7, () => { if (skyOn && g?.isConnected) bat(); }); nextBat = t + rnd(9, 24); }
    if (t > nextCloud) { cloud(); nextCloud = t + rnd(40, 70); }
    for (const b of bats) { b.x += b.vx * dt; const k = (now - b.born) / 1000, fl = Math.sin(k * b.f + b.ph); b.L.setAttribute('transform', `scale(1 ${(0.25 + 0.75 * fl).toFixed(2)})`); b.R.setAttribute('transform', `scale(1 ${(0.25 + 0.75 * fl).toFixed(2)})`);
      b.el.setAttribute('transform', `translate(${b.x.toFixed(1)} ${(b.y + Math.sin(k * 1.7 + b.ph) * b.bob).toFixed(1)}) scale(${b.sz.toFixed(2)} ${b.sz.toFixed(2)}) rotate(${(Math.sin(k * 1.7 + b.ph) * 8).toFixed(1)})`); }
    bats = bats.filter((b) => { const gone = b.vx > 0 ? b.x > b.W + 40 : b.x < -40; if (gone) b.el.remove(); return !gone; });
    let cov = 0;
    for (const c of clouds) { c.x += c.vx * dt; c.el.setAttribute('transform', `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`); const dx = Math.abs(c.x - mx); cov = Math.max(cov, Math.min(1, Math.max(0, (c.cw * 0.42 + mr * 0.5 - dx) / (mr * 1.1)))); }
    clouds = clouds.filter((c) => { const gone = Math.abs(c.x - mx) > svgNow().viewBox.baseVal.width * 0.55; if (gone) c.el.remove(); return !gone; });
    cover += (cov - cover) * Math.min(1, dt * 2); dark.setAttribute('opacity', (cover * 0.42).toFixed(3));
    // the blood moon: rises over a few seconds, stays, and fades
    if (!ambient && t > 178) { if (!redT) redT = now; const a = Math.min(1, (now - redT) / 6000); bloodDisc.setAttribute('opacity', (a * 0.92).toFixed(3)); bloodGlow.setAttribute('opacity', (a * 0.85).toFixed(3)); return; } // room 666: about three minutes in, the moon turns blood red and stays red until the eclipse
    if (!bloodT && t > nextBlood && t > 40 && cover < 0.2) { bloodT = now; nextBlood = t + rnd(75, 120); }
    if (bloodT) { const k = (now - bloodT) / 1000, a = k < 4 ? k / 4 : k < 11 ? 1 : k < 17 ? 1 - (k - 11) / 6 : 0; bloodDisc.setAttribute('opacity', (a * 0.9).toFixed(3)); bloodGlow.setAttribute('opacity', (a * 0.8).toFixed(3)); if (k >= 17) bloodT = 0; }
  };
  skyApi = { cloud: () => g?.isConnected && cloud(), blood: () => { bloodT = performance.now(); }, bat: () => g?.isConnected && bat() };
  nextBat = 3; nextCloud = 22; nextBlood = 50; skyOn = true; build(); lastBuild = performance.now(); skyRaf = requestAnimationFrame(frame);
  skyUndo = () => { skyOn = false; cancelAnimationFrame(skyRaf); document.querySelector('.hcpic .h666sky')?.remove(); }; if (!ambient) undo.push(skyUndo);
}
function skyStop() { if (!skyOn) return; skyUndo?.(); } // the lights have died: no more bats, clouds or red moon

function eclipse(svg, pent, [mx, my, mr]) { // the moon is a black disc with the light behind it: a thin hot ring and a red glow that breathes
  const R = mr * 1.03, g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'h666moon'); g.setAttribute('aria-hidden', 'true'); nodes.add(g);
  g.innerHTML = `<defs><radialGradient id="h666ec"><stop offset=".5" stop-color="#fff2d6" stop-opacity="1"/><stop offset=".53" stop-color="#ffb060" stop-opacity=".85"/><stop offset=".62" stop-color="#d4381c" stop-opacity=".42"/><stop offset=".8" stop-color="#7a0a08" stop-opacity=".14"/><stop offset="1" stop-color="#400" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="${mx}" cy="${my}" r="${(R * 2).toFixed(1)}" fill="url(#h666ec)" opacity="0"><animate attributeName="opacity" values="0;.95;.8;.95;.7;.95" dur="4s" keyTimes="0;.2;.4;.6;.8;1" fill="freeze"/></circle>` +
    `<circle cx="${mx}" cy="${my}" r="${R.toFixed(1)}" fill="#020102"/>`;
  svg.insertBefore(g, pent);
}
function digits() { // everything with writing on it spins through letters and numbers, then settles on 666
  const roots = document.querySelectorAll('.topbar, .shell'), items = [];
  for (const r of roots) { const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(p.tagName) || !n.nodeValue.trim() || p.closest('.h666end')) continue; items.push([n, n.nodeValue]); if (items.length > 700) break; } }
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', t0 = performance.now(); let iv = 0;
  const restore = () => { clearInterval(iv); for (const [n, o] of items) if (n.isConnected) n.nodeValue = o; };
  undo.push(restore);
  iv = setInterval(() => {
    if (!on) return; const p = Math.min(1, (performance.now() - t0) / 18000);
    for (const [n, o] of items) { if (!n.isConnected) continue; if (p >= 1) { n.nodeValue = o.replace(/\S+/g, '666'); continue; } n.nodeValue = o.replace(/\S/g, () => (Math.random() < p * p ? '6' : A[Math.floor(Math.random() * A.length)])); }
    if (p >= 1) clearInterval(iv);
  }, 80);
}

// ---------- the end ----------
function blackout(sec) { const b = mk('div', 'h666black'); b.style.animationDuration = sec + 's'; later(sec, () => { b.remove(); nodes.delete(b); }); }
function cursorOff() { // the spinning ghost pointer is flung off the screen when the room crashes, and is gone
  const c = document.querySelector('.h666cursor'); if (!c) return;
  c.style.transition = 'transform 1s cubic-bezier(.5, 0, 1, .6), opacity 1s ease-in'; c.style.transform = `translate(${innerWidth + 500}px, -400px) rotate(1800deg) scale(7)`; c.style.opacity = '0';
  later(1.2, () => c.remove());
}
function glassBreak() { // four layers, as sound designers build glass: a tick as it cracks, a low thump, the body of the break, and a long tail of high glassy pings
  const a = audio(); if (!a) return; const t = a.currentTime, out = a.createGain(); out.gain.value = 0.9; out.connect(a.destination);
  const burst = (at, dur, type, f, q, g) => { const len = Math.ceil(a.sampleRate * dur), nb = a.createBuffer(1, len, a.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const n = a.createBufferSource(), fl = a.createBiquadFilter(), gn = a.createGain(); n.buffer = nb; fl.type = type; fl.frequency.value = f; fl.Q.value = q; gn.gain.value = g; n.connect(fl).connect(gn).connect(out); n.start(at); };
  burst(t, 0.05, 'highpass', 3200, 0.7, 0.8); // the crack
  for (let k = 0; k < 6; k++) burst(t + 0.02 + k * rnd(0.03, 0.09), 0.04, 'bandpass', rnd(2500, 7000), 3, 0.5); // the cracks running
  const o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.45); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.7, t + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); o.connect(og).connect(out); o.start(t); o.stop(t + 0.55); // the thump
  burst(t + 0.05, 0.9, 'bandpass', 4200, 0.6, 0.55); burst(t + 0.05, 0.7, 'lowpass', 1800, 0.5, 0.3); // the body of the break
  for (let k = 0; k < 26; k++) { const at = t + 0.25 + Math.pow(k / 26, 1.6) * 2.4 + rnd(0, 0.05), f = rnd(2800, 9000), c = a.createOscillator(), cg = a.createGain(); c.type = 'sine'; c.frequency.value = f; // the tail: pieces landing and ringing
    cg.gain.setValueAtTime(0.0001, at); cg.gain.exponentialRampToValueAtTime(rnd(0.05, 0.16) * (1 - k / 40), at + 0.004); cg.gain.exponentialRampToValueAtTime(0.0001, at + rnd(0.12, 0.35)); c.connect(cg).connect(out); c.start(at); c.stop(at + 0.4); }
}
function shards(r) { // small loose pieces of glass break away from the chat board only and fall, turning as they go; a few are left lying at the bottom
  const g = []; const n = 22;
  for (let i = 0; i < n; i++) {
    const w = rnd(22, 90), h = rnd(20, 80), x = rnd(r.left, r.right - w), y = rnd(r.top, r.bottom - h), e = mk('div', 'h666shard');
    const pts = Array.from({ length: 3 + (Math.random() < 0.5 ? 1 : 0) }, (_, k, A) => { const a = (k / A.length) * Math.PI * 2 + rnd(-0.5, 0.5), rr = rnd(0.55, 1); return `${(50 + Math.cos(a) * 50 * rr).toFixed(0)}% ${(50 + Math.sin(a) * 50 * rr).toFixed(0)}%`; });
    e.style.setProperty('left', x + 'px'); e.style.setProperty('top', y + 'px'); e.style.setProperty('width', w + 'px'); e.style.setProperty('height', h + 'px'); e.style.setProperty('clip-path', `polygon(${pts.join(',')})`);
    const rest = innerHeight - y - h * 0.5 - rnd(0, 26), keep = i % 5 === 0, dur = rnd(0.9, 1.9) * 1000, dx = rnd(-60, 60), rot = rnd(-200, 200);
    g.push(e.animate([{ transform: 'translate(0,0) rotate(0deg)', opacity: 0.95 }, { transform: `translate(${dx * 0.4}px, ${rest * 0.12}px) rotate(${rot * 0.2}deg)`, opacity: 0.95, offset: 0.35 }, { transform: `translate(${dx}px, ${rest}px) rotate(${rot}deg)`, opacity: keep ? 0.7 : 0 }], { duration: dur, delay: rnd(0, 500), easing: 'cubic-bezier(.5,0,.9,.5)', fill: 'forwards' }));
  }
  undo.push(() => g.forEach((an) => an.cancel()));
}
function breakBoard(chat, fall) { // the chat board cracks and falls apart in jagged pieces, each with a bright broken edge, each falling its own way until it lies on the floor
  const r0 = chat.getBoundingClientRect(), C = 4, R = 3, j = (v, m) => v + rnd(-m, m), P = [];
  for (let i = 0; i <= C; i++) { P[i] = []; for (let k = 0; k <= R; k++) P[i][k] = [i === 0 ? 0 : i === C ? 100 : j(i * 100 / C, 8), k === 0 ? 0 : k === R ? 100 : j(k * 100 / R, 9)]; }
  const edge = new Map(), mid = (a, b) => { const key = a.join() + '|' + b.join(), key2 = b.join() + '|' + a.join(); if (edge.has(key)) return edge.get(key); if (edge.has(key2)) return edge.get(key2); const m = [(a[0] + b[0]) / 2 + rnd(-3, 3), (a[1] + b[1]) / 2 + rnd(-3, 3)]; edge.set(key, m); return m; };
  const cells = []; for (let i = 0; i < C; i++) for (let k = 0; k < R; k++) { const q = [P[i][k], P[i + 1][k], P[i + 1][k + 1], P[i][k + 1]], poly = []; for (let n = 0; n < 4; n++) { poly.push(q[n]); const a = q[n], b = q[(n + 1) % 4]; if (!((a[0] === 0 && b[0] === 0) || (a[0] === 100 && b[0] === 100) || (a[1] === 0 && b[1] === 0) || (a[1] === 100 && b[1] === 100))) poly.push(mid(a, b)); } cells.push(poly); }
  const rim = (poly) => `<svg class="hpiece" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="${poly.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="rgba(10,14,20,.8)" stroke-width="7" vector-effect="non-scaling-stroke"/><polygon points="${poly.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="rgba(225,242,250,.75)" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg>`;
  cells.forEach((poly, n) => {
    const el = n === 0 ? chat : chat.cloneNode(true), xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, bot = Math.max(...ys);
    if (n) { el.classList.add('hclone', 'hsplit-b'); el.setAttribute('aria-hidden', 'true'); el.setAttribute('inert', '');
      for (const [k, v] of [['top', r0.top], ['left', r0.left], ['width', r0.width], ['height', r0.height]]) el.style.setProperty(k, v + 'px');
      const sc = chat.querySelector('canvas.h666blood'), dc = el.querySelector('canvas.h666blood'); try { dc?.getContext('2d').drawImage(sc, 0, 0); } catch { /* no blood to copy */ }
      chat.parentElement.append(el); nodes.add(el); }
    el.insertAdjacentHTML('beforeend', rim(poly)); el.style.setProperty('clip-path', `polygon(${poly.map((p) => `${p[0].toFixed(1)}% ${p[1].toFixed(1)}%`).join(',')})`); el.style.setProperty('transform-origin', `${cx.toFixed(0)}% ${cy.toFixed(0)}%`);
    const dir = cx < 50 ? -1 : 1; fall(el, dir, vh0 => Math.max(0, innerHeight - (r0.top + r0.height * bot / 100) - rnd(0, 18)));
  });
  undo.push(() => { chat.style.removeProperty('clip-path'); chat.style.removeProperty('transform-origin'); chat.querySelector(':scope > .hpiece')?.remove(); });
}
function crash() {
  ended = true; cursorOff(); clearInterval(beatIv); cls('h666beat', false); cls('h666tremble', false); cls('h666flick', false);
  boom(); cls('h666quake', true); later(0.9, () => cls('h666quake', false)); mk('div', 'h666flash'); later(0.4, () => document.querySelector('.h666flash')?.remove());
  const vh = innerHeight, els = [...document.querySelectorAll('.shell > .panel, .shell > .side > *, .topbar > *')].filter((e) => e.getBoundingClientRect().height > 0);
  const fall = (el, dir, fyOf) => {
    const r = el.getBoundingClientRect(), tall = r.height > 300;
    el.style.setProperty('--fy', (fyOf ? fyOf() : Math.max(0, vh - r.bottom - rnd(0, 26))).toFixed(0) + 'px'); el.style.setProperty('--fx', ((dir || (Math.random() < 0.5 ? -1 : 1)) * rnd(10, 90)).toFixed(0) + 'px');
    el.style.setProperty('--fr', ((dir || (Math.random() < 0.5 ? -1 : 1)) * (tall ? rnd(8, 26) : rnd(14, 60))).toFixed(0) + 'deg'); el.style.setProperty('--fd', rnd(0, 0.3).toFixed(2) + 's');
    el.classList.add('h666fall'); undo.push(() => { el.classList.remove('h666fall', 'hsplit-a'); for (const k of ['--fx', '--fy', '--fr', '--fd']) el.style.removeProperty(k); });
  };
  const chat = els.find((e) => e.matches('.panel.chat'));
  if (chat && !chat.querySelector('.hglass')) { const gl = document.createElement('div'); gl.className = 'hglass hglass-end'; gl.setAttribute('aria-hidden', 'true'); chat.append(gl); } // the glass of the chat is cracked as it breaks, and both halves carry the cracks down
  import('/glassfx.js').then((g) => { if (chat) g.ensure('b', chat.offsetWidth, chat.offsetHeight); }).catch(() => {});
  glassBreak(); // only the chat board is glass: it cracks, then falls apart in pieces (the rest of the page just falls)
  if (chat) { const rr = chat.getBoundingClientRect(); later(0.5, () => { breakBoard(chat, fall); shards(rr); }); }
  const left = els.find((e) => e.matches('.shell > .panel.rooms'));
  if (left) { left.classList.add('h666collapse'); undo.push(() => left.classList.remove('h666collapse')); } // the left column tips over and slides out of the frame; only its bottom corner is left
  els.filter((e) => e !== chat && e !== left && !e.matches('.topbar, .topbar > *')).forEach((e) => fall(e)); // the top bar stays standing (scorched) so you can still leave
  els.filter((e) => e.matches('.topbar, .topbar > *')).forEach((e) => { e.classList.add('h666scorch'); undo.push(() => e.classList.remove('h666scorch')); });
  cls('h666ruin', true); ctx.ruin?.();
  for (let i = 0; i < 46; i++) { const a = mk('i', 'h666ash'); a.style.left = rnd(0, 100) + '%'; a.style.setProperty('--d', rnd(7, 16).toFixed(1) + 's'); a.style.animationDelay = rnd(-12, 0).toFixed(1) + 's'; a.style.setProperty('--s', rnd(2, 6).toFixed(1) + 'px'); }
  later(2.5, () => { mk('p', 'h666end', 'THIS ROOM IS DEAD.'); later(2, () => { const b = mk('button', 'h666end small h666leave', 'Choose another room.'); b.type = 'button'; b.removeAttribute('aria-hidden'); b.addEventListener('click', () => ctx?.leave?.()); }); });
}
// Every stretch of 20 s or more with nothing happening, from the start to 7:00, is cut by 10 s, and so is the lull after the scare (11 cuts: the whole room is 110 s shorter).
const CUTS = [60, 90, 120, 150, 180, 240, 270, 300, 360, 420, 505]; // 505: the lull after the scare is cut by 10 s too
const OLD = (t) => t - 10 * CUTS.filter((c) => t >= c).length;
// Every quiet stretch over 10 seconds before 7:00 is cut in half: each event keeps its place in the order, and these are where the old times land now.
const MAP = [[0, 0], [12, 12], [50, 31], [70, 41], [90, 51], [110, 61], [130, 71], [160, 86], [180, 96], [200, 108.5], [220, 118.5], [237, 135.5], [270, 152], [287, 160.5], [300, 167.8], [320, 177.8], [337, 186.3], [350, 199.3], [367, 207.8], [380, 220.8], [395, 228.3], [415, 238.3]];
const T0 = (t) => { const a = OLD(t); if (a >= 415) return a - 176.7; for (let i = 1; i < MAP.length; i++) if (a <= MAP[i][0]) { const [x0, y0] = MAP[i - 1], [x1, y1] = MAP[i]; return y0 + (y1 - y0) * (a - x0) / (x1 - x0); } return a; };
// Then the long empty stretches are halved and the 10-second gaps cut to 8 (the room now runs 4:13.5 to the crash): where each moment above lands now.
const GAPS = [[0, 0], [12, 6], [31, 15.5], [41, 23.5], [51, 31.5], [61, 39.5], [71, 47.5], [86, 55], [96, 63], [108.5, 75.5], [118.5, 83.5], [135.5, 100.5], [152, 108.75], [160.5, 117.25], [167.8, 124.55], [177.8, 132.55], [186.3, 141.05], [199.3, 147.55], [201.3, 156.05], [220.8, 165.8], [228.3, 173.3], [238.3, 181.3], [253.3, 188.8], [271.7, 198], [272.3, 198.6], [283.3, 204.1], [292.3, 213.1], [298.3, 219.1], [302.3, 223.1], [308.3, 229.1], [313.3, 234.1], [320.7, 241.5], [323.3, 244.1], [326.7, 247.5], [331.3, 252.1], [332.7, 253.5]];
const T = (t) => { const a = T0(t); for (let i = 1; i < GAPS.length; i++) if (a <= GAPS[i][0]) { const [x0, y0] = GAPS[i - 1], [x1, y1] = GAPS[i]; return y0 + (y1 - y0) * (a - x0) / (x1 - x0); } return a - 332.7 + 253.5; };
function begin() {
  later(3, () => { for (const f of ['glass_b_edge.webp', 'glass_c_edge.webp', 'glass_b_map.webp', 'glass_c_map.webp']) { const im = new Image(); im.src = '/haunt/' + f; } }); // ready before the collapse
  later(2, () => skyFx(false));
  later(T(90), drips);
  later(T(150), stamps);
  later(T(180), talkBack);
  later(T(210), () => { setBeat(1.3, 0.1); ctx.say?.('Listen.'); });
  later(T(270), rot);
  later(T(300), () => setBeat(1.0, 0.14)); // the first midnight
  later(T(360), () => whisper(0.65)); // the whisper recording
  later(T(390), () => { knocks(3, 0.5); ctx.caps?.(); ctx.say?.('YOU LEFT ME IN THE DARK. I CAN SEE JUST FINE NOW.'); }); // from here on she writes in capitals
  later(T(558.4), () => typeBox('THAT LAST NOTE ISN\u2019T MINE. IT\u2019S YOURS.')); // 1:01 left, typed into your message box
  later(T(607.4), () => bell(1)); // 12 s left: the bell rings again
  later(T(613.4), () => bell(3, 2.3)); // 6 s left: the midnight bells, three slow tolls, right up to the crash
  later(T(420), nameHe);
  later(T(450), () => { cls('h666cold', true); whisper(0.3); }); // it stays cold and gray until the end
  later(T(480), typing);
  later(T(505), () => cls('h666vig', true));
  later(T(525), () => { knocks(5, 0.8); cls('h666quake', true); later(0.7, () => cls('h666quake', false)); });
  later(T(420), () => setBeat(0.9, 0.16));
  later(T(540), () => { setBeat(0.75, 0.2); cls('h666tilt', true); ctx.say?.("It's coming down."); stamps(); });
  later(T(570), () => { setBeat(0.62, 0.25); cls('h666blind', true); later(20, () => cls('h666blind', false)); });
  later(T(585), () => { setBeat(0.5, 0.3); cls('h666tremble', true); flicker(); });
  later(T(595), flicker);
  later(T(610), () => ctx.say?.('THERE IS NO ROOM.'));
  later(T(618), () => { blackout(2.2); });
  later(T(300), spookyLoad);
  later(T(619.4) - 60.5, spookyPlay); // the 60-second track ends right at the crash
  later(T(559), drain); // the last minute
  later(T(579), ghostSpin); // 40 seconds left
  later(T(589), () => { skyStop(); scene(); digits(); eyeSpin(); }); // 30 seconds left
  later(T(619.4), crash);
}

export function ambient() { skyFx(true); } // the sky for every haunted room
export function start(c) { if (on) return; ctx = c; on = true; ended = false; begin(); }
export function stop() {
  on = false; ended = false; clearInterval(beatIv); try { spookySrc?.stop(); } catch { /* not playing */ } spookySrc = null; for (const t of timers) clearTimeout(t); timers.clear();
  while (undo.length) { try { undo.pop()(); } catch { /* gone */ } }
  for (const n of nodes) n.remove(); nodes.clear(); document.querySelectorAll('.hclone.hsplit-b').forEach((n) => n.remove());
  for (const k of ['h666beat', 'h666tilt', 'h666tremble', 'h666flick', 'h666quake', 'h666ruin', 'h666blind', 'h666cold', 'h666vig', 'h666gray', 'h666spin']) document.body.classList.remove(k);
  document.body.style.removeProperty('--bp');
}
export function trigger(name) { ({ drips: () => drips(25), crash, cloud: () => skyApi?.cloud(), blood: () => skyApi?.blood(), bat: () => skyApi?.bat(), eye: eyeSpin, scene, digits, spin: ghostSpin, drain, spookyLoad, spooky: spookyPlay, flicker })[name]?.(); } // used by tests
