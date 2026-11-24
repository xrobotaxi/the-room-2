// Sunset Drive: Neon Coast Grand Prix (Neon Coast theme): a room named "GTA" becomes a three-lap coast race against four rival cars.
// Pseudo-3D road at golden hour, drifting for boosts, glowing item boxes (nitro, rocket, oil slick, shield) and a three-station synth radio. Everything is original art drawn in code.
// Drawn on this page only; best time is kept in this browser. start({ soundOn(), leave() }) / stop().
const W = 960, H = 540, SEG = 200, ROAD = 2000, LANES = 3, DRAW = 220, CAMH = 1000, FOV = 100, LAPS = 3, TAU = Math.PI * 2;
const DEPTH = 1 / Math.tan((FOV / 2) * Math.PI / 180);
const MAXV = SEG * 60, ACC = MAXV / 5, BRAKE = -MAXV, DECEL = -MAXV / 5, OFFDEC = -MAXV / 2, OFFMAX = MAXV / 4, CENT = 0.3;
const RIVALS = [['#ffd23f', 'Zip', 0.93], ['#38d6ff', 'Volt', 0.9], ['#7cff6b', 'Mint', 0.87], ['#ffffff', 'Ghost', 0.84]];
let on = false, ctx = null, root = null, cv = null, g = null, raf = 0, last = 0;
let segs = [], total = 0, st = null, keys = {}, touch = { l: 0, r: 0, drift: 0, item: 0 };
let ac = null, eng = null, engG = null, radioIv = 0, station = 0, step = 0, master = null;
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (a, b, p) => a + (b - a) * ((-Math.cos(p * Math.PI) / 2) + 0.5);

// ---------- audio ----------
const audio = () => { if (!ctx?.soundOn()) return null; try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); if (!master) { master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); } return ac; } catch { return null; } };
function tone(f0, f1, secs, peak, type = 'sine', when = 0) {
  const a = audio(); if (!a) return; const t = a.currentTime + when, o = a.createOscillator(), gn = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + secs);
  gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(peak, t + 0.012); gn.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  o.connect(gn).connect(master); o.start(t); o.stop(t + secs + 0.05);
}
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const STATIONS = [
  { name: 'NEON FM 98.1', bpm: 118, bass: [33, 33, 40, 36], arp: [57, 60, 64, 67, 64, 60] },
  { name: 'PALM DRIVE 104.5', bpm: 92, bass: [29, 36, 31, 34], arp: [60, 64, 67, 71, 67, 64] },
  { name: 'GRID RADIO 88.3', bpm: 138, bass: [31, 31, 38, 34], arp: [55, 58, 62, 65, 62, 58] },
  { name: 'NEON CLUB FM 101.7', file: '/sfx/nc-play.mp3' },
];
let trackEl = null;
function trackStop() { try { trackEl?.pause(); } catch { /* gone */ } }
function radio() {
  clearInterval(radioIv); radioIv = 0; trackStop(); if (!audio()) return;
  const s = STATIONS[station];
  if (s.file) { try { if (!trackEl) { trackEl = new Audio(s.file); trackEl.loop = true; trackEl.volume = 0.6; } trackEl.currentTime = 0; trackEl.play().catch(() => {}); } catch { /* no sound */ } radioIv = setInterval(() => { if (!on || !ctx?.soundOn()) trackStop(); else if (trackEl?.paused) trackEl.play().catch(() => {}); }, 600); return; }
  const ms = 60000 / s.bpm / 2; step = 0;
  radioIv = setInterval(() => {
    if (!on || !audio()) return; const bar = Math.floor(step / 8) % 4;
    if (step % 2 === 0) tone(NOTE(s.bass[bar]), NOTE(s.bass[bar]) * 0.99, ms / 1000 * 1.8, 0.11, 'sawtooth');
    tone(NOTE(s.arp[step % 6] + (bar === 2 ? 5 : 0)), NOTE(s.arp[step % 6] + (bar === 2 ? 5 : 0)), ms / 1000 * 0.9, 0.035, 'square');
    if (step % 4 === 0) tone(120, 40, 0.12, 0.12, 'sine'); else if (step % 4 === 2) tone(900, 300, 0.05, 0.03, 'square');
    step++;
  }, ms);
}
function engine(v) {
  const a = audio(); if (!a) return;
  if (!eng) { eng = a.createOscillator(); engG = a.createGain(); eng.type = 'sawtooth'; engG.gain.value = 0.03; eng.connect(engG).connect(master); eng.start(); }
  eng.frequency.setTargetAtTime(55 + v / MAXV * 120, a.currentTime, 0.08); engG.gain.setTargetAtTime(ctx.soundOn() ? 0.025 : 0, a.currentTime, 0.1);
}

// ---------- the track ----------
function addSeg(curve, y) {
  const n = segs.length, py = n ? segs[n - 1].p2.y : 0;
  segs.push({ i: n, p1: { w: { y: py, z: n * SEG }, c: {}, s: {} }, p2: { y, w: { y, z: (n + 1) * SEG }, c: {}, s: {} }, curve, sprites: [], cars: [], boxes: [], hazards: [], light: Math.floor(n / 3) % 2 });
  segs[n].p2 = { y, w: { y, z: (n + 1) * SEG }, c: {}, s: {} }; segs[n].p1 = { y: py, w: { y: py, z: n * SEG }, c: {}, s: {} };
}
function road(enter, hold, leave, curve, hill) {
  const start = segs.length ? segs[segs.length - 1].p2.y : 0, endY = start + hill * SEG, t = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSeg(ease(0, curve, n / enter), ease(start, endY, n / t));
  for (let n = 0; n < hold; n++) addSeg(curve, ease(start, endY, (enter + n) / t));
  for (let n = 0; n < leave; n++) addSeg(ease(curve, 0, n / leave), ease(start, endY, (enter + hold + n) / t));
}
function build() {
  segs = [];
  road(40, 0, 0, 0, 0); road(30, 40, 30, 3, 0); road(25, 25, 25, 0, 20); road(30, 30, 30, -4, 0); road(20, 40, 20, 0, -20);
  road(30, 20, 30, 5, 30); road(25, 30, 25, -2, -30); road(40, 40, 40, 0, 0); road(25, 20, 25, -5, 15); road(30, 40, 30, 4, -15);
  road(30, 30, 30, -3, 0); road(40, 20, 40, 0, 0);
  // close the loop: the last segment meets the first at height 0
  const last = segs[segs.length - 1]; const gap = last.p2.y; for (let n = 0; n < 40; n++) { const s = segs[segs.length - 1 - n]; const k = 1 - n / 40; s.p2.y -= gap * k; s.p2.w.y = s.p2.y; s.p1.y = n === 39 ? s.p1.y : s.p1.y - gap * (1 - (n + 1) / 40); s.p1.w.y = s.p1.y; }
  for (let n = 1; n < segs.length; n++) { segs[n].p1.y = segs[n - 1].p2.y; segs[n].p1.w.y = segs[n].p1.y; }
  total = segs.length * SEG;
  // roadside art: palms, neon signs, lights; and item boxes
  const NEONS = ['#ff4fd8', '#38d6ff', '#ffd23f', '#7cff6b'];
  for (let n = 10; n < segs.length; n++) {
    if (n % 7 === 0) segs[n].sprites.push({ k: 'palm', off: -1.5 - Math.random() * 1.2, s: 1 + Math.random() * 0.5 });
    if (n % 9 === 0) segs[n].sprites.push({ k: 'palm', off: 1.5 + Math.random() * 1.2, s: 1 + Math.random() * 0.5 });
    if (n % 41 === 0) segs[n].sprites.push({ k: 'sign', off: (n % 82 ? 1 : -1) * 1.7, c: NEONS[(n / 41) % 4 | 0] });
    if (n % 60 === 30) segs[n].boxes.push(...[-0.5, 0, 0.5].map((o) => ({ off: o, on: true })));
  }
}
const segAt = (z) => segs[Math.floor((((z % total) + total) % total) / SEG)];

// ---------- the race ----------
function reset() {
  build(); const p = { z: 0, x: 0, v: 0, lap: 1, laps: 0, drift: 0, charge: 0, boost: 0, item: null, shield: 0, spin: 0, shake: 0, flash: 0, time: 0, finished: false, rank: 5, name: 'You' };
  st = { p, cars: RIVALS.map((r, i) => ({ c: r[0], name: r[1], z: SEG * (6 + i * -1.6) * 3 + 20, x: (i % 3 - 1) * 0.55, v: 0, top: MAXV * r[2], lap: 1, spin: 0, boost: 0, lane: (i % 3 - 1) * 0.55, ai: Math.random() * 4, dz: 0 })), shots: [], slicks: [], t: -3.2, go: false, msg: '', msgT: 0, done: false, doneT: 0, finish: null };
  st.cars.forEach((c, i) => { c.z = SEG * 4 + i * 0 + (i + 1) * -0; c.z = -(i % 2 ? 1 : 0) * 120 - i * 80 + total; c.laps = 0; });
  p.z = total - 40; p.laps = 0; // everyone starts just behind the line
  st.cars.forEach((c) => { c.laps = 0; c.pos = c.z - total; });
  st.cars.forEach((c) => { c.z -= total; });
  p.z -= total;
  engine(0); radio();
}
const prog = (o) => (o.laps || 0) * total + o.z;
const say = (t, s = 1.6) => { st.msg = t; st.msgT = s; };
function giveItem() { st.p.item = ['nitro', 'rocket', 'slick', 'shield'][Math.floor(Math.random() * 4)]; tone(600, 1500, 0.25, 0.1, 'triangle'); }
function useItem() {
  const p = st.p; if (!p.item || p.finished) return; const it = p.item; p.item = null;
  if (it === 'nitro') { p.boost = 2.2; tone(200, 1100, 0.6, 0.12, 'sawtooth'); }
  else if (it === 'shield') { p.shield = 6; tone(500, 900, 0.3, 0.1, 'triangle'); }
  else if (it === 'slick') { st.slicks.push({ z: p.z - 400, x: p.x, laps: p.laps }); tone(160, 70, 0.3, 0.12, 'square'); }
  else if (it === 'rocket') {
    let tgt = null, bd = 1e9; for (const c of st.cars) { const d = prog(c) - prog(p); if (d > 0 && d < bd) { bd = d; tgt = c; } }
    st.shots.push({ z: p.z + 300, x: p.x, laps: p.laps, tgt, own: 1 }); tone(900, 300, 0.4, 0.12, 'sawtooth');
  }
}
function spinOut(o, t = 1.2) { if (o === st.p) { if (o.shield > 0) { o.shield = 0; say('SHIELD BROKE'); tone(900, 200, 0.3, 0.1, 'square'); return; } o.spin = t; o.v *= 0.35; o.shake = 0.5; tone(300, 60, 0.5, 0.16, 'sawtooth'); } else { o.spin = t; o.v *= 0.3; } }
function update(dt) {
  const p = st.p;
  st.t += dt; if (!st.go && st.t >= 0) { st.go = true; say('GO!', 1.2); tone(880, 880, 0.4, 0.12, 'square'); }
  if (!st.go) { const n = Math.ceil(-st.t); if (n !== st.n) { st.n = n; tone(440, 440, 0.2, 0.1, 'square'); } }
  const sp = segAt(p.z), pct = p.v / MAXV;
  const L = keys.ArrowLeft || keys.a || touch.l, R = keys.ArrowRight || keys.d || touch.r, dr = keys[' '] || keys.Shift || touch.drift;
  const steer = (R ? 1 : 0) - (L ? 1 : 0);
  if (st.go && !p.finished) {
    p.time += dt;
    const gas = !(keys.ArrowDown || keys.s); p.v += (p.spin > 0 ? DECEL : gas ? ACC : BRAKE) * dt;
    if (p.boost > 0) { p.boost -= dt; p.v = Math.min(p.v + ACC * 2 * dt, MAXV * 1.35); }
    // drifting: hold the button while turning to charge a boost; let go to spend it
    if (dr && steer && p.v > MAXV * 0.45 && p.spin <= 0) { p.drift = steer; p.charge = Math.min(1.6, p.charge + dt); } else { if (p.charge > 0.7) { p.boost = Math.max(p.boost, p.charge * 1.1); say(p.charge > 1.3 ? 'MEGA BOOST' : 'BOOST', 0.9); tone(300, 1000, 0.4, 0.1, 'sawtooth'); } p.charge = 0; p.drift = 0; }
  } else if (p.finished) { p.v += (p.v > MAXV * 0.5 ? DECEL : 0) * dt; }
  const turn = (p.drift ? 2.6 : 2) * dt * clamp(p.v / MAXV, 0, 1);
  if (p.spin > 0) { p.spin -= dt; p.x += 0; } else if (!p.finished) p.x += steer * turn - pct * sp.curve * dt * CENT * (p.drift ? 0.6 : 1);
  else p.x -= pct * sp.curve * dt * CENT;
  if ((p.x < -1 || p.x > 1) && p.v > OFFMAX) { p.v += OFFDEC * dt; p.shake = Math.max(p.shake, 0.12); }
  p.x = clamp(p.x, -2.2, 2.2); p.v = clamp(p.v, 0, MAXV * 1.35); p.shield = Math.max(0, p.shield - dt); p.shake = Math.max(0, p.shake - dt); p.flash = Math.max(0, p.flash - dt);
  const z0 = p.z; p.z += p.v * dt;
  if (p.z >= total) { p.z -= total; p.laps++; p.lap = p.laps + 1; if (p.laps === LAPS) finishRace(); else if (p.laps > 0) say('LAP ' + (p.laps + 1) + '/' + LAPS, 1.6); }
  // item boxes, slicks
  const s0 = segAt(p.z); for (const b of s0.boxes) if (b.on && Math.abs(b.off - p.x) < 0.3 && !p.item) { b.on = false; b.t = 7; giveItem(); }
  for (const sg of [s0]) for (const b of sg.boxes) if (!b.on && (b.t -= dt) < 0) b.on = true;
  for (const sl of st.slicks) if (Math.abs(sl.z - p.z) < 160 && sl.laps === p.laps && Math.abs(sl.x - p.x) < 0.3 && p.spin <= 0 && !sl.dead) { sl.dead = true; spinOut(p); }
  // rivals
  for (const c of st.cars) {
    c.ai -= dt; const cs = segAt(c.z + SEG * 8);
    if (st.go) {
      const want = c.top * (c.spin > 0 ? 0.2 : 1) * (c.boost > 0 ? 1.25 : 1); c.v += (want - c.v) * dt * 0.8; c.boost -= dt; if (Math.random() < dt * 0.04) c.boost = 1.2;
      if (c.ai < 0) { c.ai = 1 + Math.random() * 3; c.lane = clamp(c.lane + (Math.random() - 0.5) * 0.9, -0.7, 0.7); }
      for (const o of [p, ...st.cars]) if (o !== c && !o.hit) { const dz = (o.z + (o.laps || 0) * total) - (c.z + (c.laps || 0) * total); if (dz > 0 && dz < SEG * 12 && Math.abs(o.x - c.x) < 0.35) c.lane = clamp(c.x + (c.x > o.x ? 0.4 : -0.4), -0.8, 0.8); }
      c.x += clamp(c.lane - c.x, -dt * 0.8, dt * 0.8);
    }
    c.spin = Math.max(0, c.spin - dt); c.z += c.v * dt; if (c.z >= total) { c.z -= total; c.laps = (c.laps || 0) + 1; }
    // keep the pack honest: rivals far behind speed up a little, far ahead ease off
    const gap = prog(c) - prog(p); if (gap < -total * 0.12) c.v *= 1 + dt * 0.4; if (gap > total * 0.15) c.v *= 1 - dt * 0.3;
    // bump
    const dzz = (c.z + c.laps * total) - (p.z + p.laps * total);
    if (Math.abs(dzz) < 220 && Math.abs(c.x - p.x) < 0.28 && !p.finished) { if (dzz > 0) { c.v = Math.max(c.v, p.v * 1.02); p.v *= 0.95; } else p.v = Math.min(p.v, c.v * 0.98) + 0; p.x += (p.x - c.x) * 0.06; p.shake = 0.15; }
  }
  // rockets fly forward and punish whatever they reach
  for (const s of st.shots) {
    s.z += MAXV * 1.5 * dt; if (s.tgt) s.x += clamp(s.tgt.x - s.x, -dt * 1.2, dt * 1.2); if (s.z >= total) { s.z -= total; s.laps++; }
    for (const c of st.cars) if (!s.dead && Math.abs((c.z + c.laps * total) - (s.z + s.laps * total)) < 260 && Math.abs(c.x - s.x) < 0.3) { s.dead = true; spinOut(c, 1.6); tone(140, 40, 0.5, 0.18, 'sawtooth'); say('DIRECT HIT'); }
    if (s.laps - p.laps > 1) s.dead = true;
  }
  st.shots = st.shots.filter((s) => !s.dead); st.slicks = st.slicks.filter((s) => !s.dead && s.laps >= p.laps - 1);
  // rank
  p.rank = 1 + st.cars.filter((c) => prog(c) > prog(p)).length;
  if (st.msgT > 0) st.msgT -= dt;
  engine(p.v);
  if (p.finished) { st.doneT += dt; if (st.doneT > 7) ctx.leave?.(); }
}
function finishRace() {
  const p = st.p; p.finished = true; st.done = true; st.doneT = 0; let best = 0; const k = 'sunsetdrive_best';
  try { best = Number(localStorage.getItem(k)) || 0; if (!best || p.time < best) { localStorage.setItem(k, String(p.time)); st.newBest = true; best = p.time; } } catch { /* no storage */ }
  st.best = best; st.finish = p.rank; say(p.rank === 1 ? 'YOU WIN' : 'FINISH', 3);
  [0, 0.15, 0.3, 0.5].forEach((d, i) => tone(520 * (1 + i * 0.25), 1040 * (1 + i * 0.25), 0.3, 0.1, 'triangle', d));
}

// ---------- drawing ----------
function project(p, camX, camY, camZ, w) {
  const cz = p.w.z - camZ, sc = DEPTH / Math.max(0.01, cz); p.c = { x: (p.x || 0) - camX, y: p.w.y - camY, z: cz };
  p.s = { sc, x: Math.round(W / 2 + sc * p.c.x * W / 2), y: Math.round(H / 2 - sc * p.c.y * H / 2), w: Math.round(sc * ROAD * W / 2) };
}
function sky(t, horizon) {
  const gr = g.createLinearGradient(0, 0, 0, horizon + 40); gr.addColorStop(0, '#2a0b4d'); gr.addColorStop(0.45, '#b1237f'); gr.addColorStop(0.75, '#ff6a3d'); gr.addColorStop(1, '#ffc86b');
  g.fillStyle = gr; g.fillRect(0, 0, W, horizon + 40);
  // the sun, with the retro cut-out stripes
  const sx = W / 2 - st.p.x * 30 - segAt(st.p.z).curve * 14, sy = horizon - 70, R = 120;
  const sg = g.createLinearGradient(0, sy - R, 0, sy + R); sg.addColorStop(0, '#fff3a0'); sg.addColorStop(1, '#ff4f9a');
  g.save(); g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.clip(); g.fillStyle = sg; g.fillRect(sx - R, sy - R, R * 2, R * 2);
  g.fillStyle = '#b1237f'; for (let i = 0; i < 7; i++) { const yy = sy + 10 + i * 14; g.fillRect(sx - R, yy, R * 2, 2 + i * 1.6); } g.restore();
  // city silhouettes, two parallax layers
  for (const [col, hmul, par, seed] of [['#3a1058', 0.6, 0.1, 3], ['#1b0733', 1, 0.2, 7]]) {
    g.fillStyle = col; const off = -(st.p.z * 0.00004 * par * 100 + st.p.x * par * 40); let x = ((off % 520) + 520) % 520 - 520;
    for (; x < W + 80; x += 60) { const hh = (20 + ((Math.floor((x - off) / 60) * seed * 37) % 60 + 60) % 60) * hmul; g.fillRect(x, horizon - hh, 54, hh + 2); }
  }
}
function palm(x, y, s) {
  g.strokeStyle = '#2b0f3a'; g.lineWidth = Math.max(1, s * 0.07); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + s * 0.08, y - s * 0.5, x - s * 0.02, y - s); g.stroke();
  g.strokeStyle = '#ff4fd8'; g.shadowColor = '#ff4fd8'; g.shadowBlur = 6; g.lineWidth = Math.max(1, s * 0.035);
  for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i - 2.5) * 0.55; g.beginPath(); g.moveTo(x, y - s); g.quadraticCurveTo(x + Math.cos(a) * s * 0.3, y - s + Math.sin(a) * s * 0.25 - s * 0.05, x + Math.cos(a) * s * 0.55, y - s + Math.sin(a) * s * 0.3 + s * 0.2); g.stroke(); }
  g.shadowBlur = 0;
}
function carSprite(x, y, w, col, spin, shield, t) {
  // a rear view: wedge body, glass, tail lights and an underglow
  const h = w * 0.55; g.save(); g.translate(x, y); if (spin > 0) g.rotate(Math.sin(spin * 14) * 0.6);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0, 2, w * 0.58, h * 0.14, 0, 0, TAU); g.fill();
  g.shadowColor = col; g.shadowBlur = 14; g.fillStyle = col; g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(-w * 0.46, -h * 0.55); g.lineTo(-w * 0.28, -h * 0.9); g.lineTo(w * 0.28, -h * 0.9); g.lineTo(w * 0.46, -h * 0.55); g.lineTo(w / 2, 0); g.closePath(); g.fill(); g.shadowBlur = 0;
  g.fillStyle = 'rgba(10,6,30,0.85)'; g.beginPath(); g.moveTo(-w * 0.26, -h * 0.62); g.lineTo(-w * 0.2, -h * 0.86); g.lineTo(w * 0.2, -h * 0.86); g.lineTo(w * 0.26, -h * 0.62); g.closePath(); g.fill();
  g.fillStyle = '#ff2a4a'; g.shadowColor = '#ff2a4a'; g.shadowBlur = 10; g.fillRect(-w * 0.44, -h * 0.5, w * 0.24, h * 0.1); g.fillRect(w * 0.2, -h * 0.5, w * 0.24, h * 0.1); g.shadowBlur = 0;
  g.fillStyle = '#12082a'; g.fillRect(-w * 0.52, -h * 0.12, w * 0.16, h * 0.2); g.fillRect(w * 0.36, -h * 0.12, w * 0.16, h * 0.2);
  if (shield) { g.strokeStyle = `rgba(120,255,255,${0.5 + Math.sin(t * 12) * 0.2})`; g.lineWidth = 3; g.beginPath(); g.ellipse(0, -h * 0.4, w * 0.7, h * 0.85, 0, 0, TAU); g.stroke(); }
  g.restore();
}
function render(now) {
  const p = st.p, t = now / 1000, pz = ((p.z % total) + total) % total, base = segAt(pz), bp = (pz % SEG) / SEG;
  const shx = p.shake ? (Math.random() - 0.5) * 10 * p.shake * 2 : 0, shy = p.shake ? (Math.random() - 0.5) * 10 * p.shake * 2 : 0;
  g.save(); g.translate(shx, shy);
  const camY = CAMH + base.p1.y + (base.p2.y - base.p1.y) * bp; const horizon = H * 0.42 - (base.p2.y - base.p1.y) * 0.002;
  sky(t, horizon);
  g.fillStyle = '#1a0830'; g.fillRect(0, horizon, W, H - horizon); // the sea / ground behind the road
  const sea = g.createLinearGradient(0, horizon, 0, H); sea.addColorStop(0, '#ff7a59'); sea.addColorStop(0.08, '#4a1a6e'); sea.addColorStop(1, '#120625'); g.fillStyle = sea; g.fillRect(0, horizon, W, H - horizon);
  let dx = -(base.curve * bp), x = 0, maxy = H; const list = [];
  const cx = p.x * ROAD;
  for (let n = 0; n < DRAW; n++) {
    const sg = segs[(base.i + n) % segs.length], looped = base.i + n >= segs.length, off = looped ? total : 0;
    sg.p1.x = 0; sg.p2.x = 0;
    sg.p1.w.z = sg.i * SEG + off; sg.p2.w.z = (sg.i + 1) * SEG + off;
    const cy = camY; project({ ...sg.p1, x: x }, 0, 0, 0, 0);
    const a = sg.p1, b = sg.p2; a.x = x; b.x = x + dx; project(a, cx, cy, pz, 0); project(b, cx, cy, pz, 0); x += dx; dx += sg.curve;
    sg.clip = maxy; if (a.c.z <= DEPTH || b.s.y >= a.s.y || b.s.y >= maxy) continue;
    const rr = sg.light ? '#ff4fd8' : '#38d6ff';
    g.fillStyle = sg.light ? '#2b1250' : '#241046'; g.beginPath(); g.moveTo(a.s.x - a.s.w, a.s.y); g.lineTo(a.s.x + a.s.w, a.s.y); g.lineTo(b.s.x + b.s.w, b.s.y); g.lineTo(b.s.x - b.s.w, b.s.y); g.fill();
    g.fillStyle = rr; const ra = a.s.w * 0.07, rb = b.s.w * 0.07;
    g.beginPath(); g.moveTo(a.s.x - a.s.w - ra, a.s.y); g.lineTo(a.s.x - a.s.w, a.s.y); g.lineTo(b.s.x - b.s.w, b.s.y); g.lineTo(b.s.x - b.s.w - rb, b.s.y); g.fill();
    g.beginPath(); g.moveTo(a.s.x + a.s.w + ra, a.s.y); g.lineTo(a.s.x + a.s.w, a.s.y); g.lineTo(b.s.x + b.s.w, b.s.y); g.lineTo(b.s.x + b.s.w + rb, b.s.y); g.fill();
    if (sg.light) { g.fillStyle = 'rgba(255,255,255,0.55)'; for (const ln of [-1 / 3, 1 / 3]) { const w1 = a.s.w * 0.012, w2 = b.s.w * 0.012; g.beginPath(); g.moveTo(a.s.x + a.s.w * ln - w1, a.s.y); g.lineTo(a.s.x + a.s.w * ln + w1, a.s.y); g.lineTo(b.s.x + b.s.w * ln + w2, b.s.y); g.lineTo(b.s.x + b.s.w * ln - w2, b.s.y); g.fill(); } }
    if (sg.i % 40 === 0) { g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(a.s.x - a.s.w, a.s.y - 1, a.s.w * 2, Math.max(2, a.s.w * 0.03)); } // the start / finish line sits on segment 0
    maxy = a.s.y; list.push([sg, a, looped]);
  }
  // sprites, far to near
  for (let k = list.length - 1; k >= 0; k--) {
    const [sg, a, looped] = list[k], zoff = looped ? total : 0;
    const sc = a.s.sc, clipY = sg.clip, rx = a.s.x, ry = a.s.y, rw = a.s.w;
    for (const sp of sg.sprites) { const x2 = rx + sp.off * rw, sz = (sp.k === 'sign' ? 520 : 760 * sp.s) * sc * W / 2; if (ry - sz > clipY + 40 || sz < 2) continue;
      if (sp.k === 'palm') palm(x2, ry, sz); else { g.fillStyle = '#12082a'; g.fillRect(x2 - sz * 0.03, ry - sz * 0.9, sz * 0.06, sz * 0.9); g.shadowColor = sp.c; g.shadowBlur = 14; g.fillStyle = sp.c; g.fillRect(x2 - sz * 0.35, ry - sz * 1.1, sz * 0.7, sz * 0.32); g.shadowBlur = 0; g.fillStyle = '#12082a'; g.fillRect(x2 - sz * 0.3, ry - sz * 1.06, sz * 0.6, sz * 0.24); } }
    for (const b of sg.boxes) if (b.on) { const x2 = rx + b.off * rw, sz = 150 * sc * W / 2, bob = Math.sin(now / 250 + b.off * 5) * sz * 0.1; g.save(); g.translate(x2, ry - sz * 0.9 + bob); g.rotate(now / 600); g.shadowColor = '#ffd23f'; g.shadowBlur = 14; g.strokeStyle = '#ffd23f'; g.lineWidth = Math.max(1.5, sz * 0.07); g.strokeRect(-sz / 2, -sz / 2, sz, sz); g.fillStyle = 'rgba(255,210,63,0.25)'; g.fillRect(-sz / 2, -sz / 2, sz, sz); g.restore(); g.shadowBlur = 0; }
    for (const sl of st.slicks) if (Math.floor(((sl.z % total) + total) % total / SEG) === sg.i && ((looped ? 1 : 0) || 1)) { const x2 = rx + sl.x * rw, sz = 420 * sc * W / 2; g.fillStyle = 'rgba(5,0,15,0.9)'; g.beginPath(); g.ellipse(x2, ry, sz * 0.5, sz * 0.12, 0, 0, TAU); g.fill(); g.strokeStyle = 'rgba(255,79,216,0.7)'; g.lineWidth = 2; g.stroke(); }
    for (const s of st.shots) if (Math.floor(((s.z % total) + total) % total / SEG) === sg.i) { const x2 = rx + s.x * rw, sz = 260 * sc * W / 2; g.shadowColor = '#ff4fd8'; g.shadowBlur = 18; g.fillStyle = '#ffb0f0'; g.beginPath(); g.ellipse(x2, ry - sz * 0.3, sz * 0.22, sz * 0.12, 0, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,79,216,0.5)'; g.fillRect(x2 - sz * 0.05, ry - sz * 0.3, sz * 0.1, sz * 0.5); g.shadowBlur = 0; }
    for (const c of st.cars) if (Math.floor(((c.z % total) + total) % total / SEG) === sg.i && (c.z >= 0 || true)) { const x2 = rx + c.x * rw, sz = 600 * sc * W / 2; carSprite(x2, ry, sz, c.c, c.spin, false, now / 1000); }
  }
  // your car
  const bounce = (Math.random() - 0.5) * (p.v / MAXV) * 3, px = W / 2, py = H - 58 + bounce, ang = p.spin > 0 ? 0 : 0;
  if (p.drift) { g.fillStyle = p.charge > 1.3 ? '#ff4fd8' : p.charge > 0.7 ? '#38d6ff' : '#ffd23f'; for (let i = 0; i < 6; i++) { g.fillRect(px - p.drift * (60 + Math.random() * 30) + (Math.random() - 0.5) * 20, py - Math.random() * 14, 3, 3); } }
  if (p.boost > 0) { g.fillStyle = 'rgba(255,200,80,0.85)'; g.shadowColor = '#ff9a3d'; g.shadowBlur = 18; g.beginPath(); g.moveTo(px - 22, py - 8); g.lineTo(px, py + 50 + Math.random() * 20); g.lineTo(px + 22, py - 8); g.fill(); g.shadowBlur = 0; }
  carSprite(px + (p.drift ? p.drift * 14 : 0), py, 150, '#ff4fd8', p.spin, p.shield > 0, now / 1000);
  g.restore();
  // speed lines at boost
  if (p.boost > 0) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, r1 = 160 + Math.random() * 80, r2 = r1 + 120; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * r1 * 1.5, H / 2 + Math.sin(a) * r1); g.lineTo(W / 2 + Math.cos(a) * r2 * 1.5, H / 2 + Math.sin(a) * r2); g.stroke(); } }
  hud(now);
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th'], ICON = { nitro: 'NITRO', rocket: 'ROCKET', slick: 'OIL', shield: 'SHIELD' };
const ft = (s) => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0');
function hud(now) {
  const p = st.p; g.textAlign = 'left'; g.font = '700 15px ui-monospace, Menlo, Consolas, monospace';
  g.fillStyle = 'rgba(10,4,24,0.55)'; g.fillRect(14, 14, 230, 66); g.fillStyle = '#fff'; g.fillText('LAP ' + Math.min(LAPS, p.laps + 1) + '/' + LAPS + '   ' + ORD[p.rank - 1] + ' / 5', 24, 38); g.fillStyle = '#ffd23f'; g.fillText(ft(Math.max(0, p.time)), 24, 62);
  g.fillStyle = 'rgba(10,4,24,0.55)'; g.fillRect(W - 138, 14, 124, 52); g.fillStyle = '#38d6ff'; g.textAlign = 'center'; g.fillText('ITEM', W - 76, 34); g.fillStyle = p.item ? '#ffd23f' : 'rgba(255,255,255,0.3)'; g.fillText(p.item ? ICON[p.item] : '—', W - 76, 56);
  g.textAlign = 'right'; g.font = '700 30px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = '#fff'; g.fillText(Math.round(p.v / MAXV * 220) + '', W - 62, H - 30); g.font = '700 12px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = '#ff4fd8'; g.fillText('MPH', W - 18, H - 30);
  if (p.charge > 0) { g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(W / 2 - 80, H - 18, 160, 6); g.fillStyle = p.charge > 1.3 ? '#ff4fd8' : p.charge > 0.7 ? '#38d6ff' : '#ffd23f'; g.fillRect(W / 2 - 80, H - 18, 160 * p.charge / 1.6, 6); }
  g.textAlign = 'left'; g.font = '11px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillText('♪ ' + STATIONS[station].name + '  (R)', 18, H - 14);
  g.textAlign = 'center';
  if (!st.go) { g.font = '700 110px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = '#fff'; g.shadowColor = '#ff4fd8'; g.shadowBlur = 24; g.fillText(String(Math.max(1, Math.ceil(-st.t))), W / 2, H / 2 - 20); g.shadowBlur = 0; }
  if (st.msgT > 0) { g.font = '700 44px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = '#fff'; g.shadowColor = '#38d6ff'; g.shadowBlur = 18; g.globalAlpha = Math.min(1, st.msgT * 2); g.fillText(st.msg, W / 2, H / 2 - 70); g.globalAlpha = 1; g.shadowBlur = 0; }
  if (st.done) { g.fillStyle = 'rgba(10,4,24,0.72)'; g.fillRect(W / 2 - 220, H / 2 - 90, 440, 180); g.fillStyle = '#fff'; g.font = '700 34px ui-monospace, Menlo, Consolas, monospace'; g.fillText(st.finish === 1 ? 'YOU WON THE GRAND PRIX' : 'YOU FINISHED ' + ORD[st.finish - 1].toUpperCase(), W / 2, H / 2 - 34); g.font = '18px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = '#ffd23f'; g.fillText('TIME ' + ft(p.time) + (st.newBest ? '  NEW BEST' : '   BEST ' + ft(st.best)), W / 2, H / 2 + 6); g.fillStyle = 'rgba(255,255,255,0.65)'; g.font = '14px ui-monospace, Menlo, Consolas, monospace'; g.fillText('leaving in a moment…', W / 2, H / 2 + 52); }
}
function frame(now) {
  raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  update(dt); render(now);
}
// ---------- start / stop ----------
export function start(c) {
  if (on) return; ctx = c; on = true; keys = {}; touch = { l: 0, r: 0, drift: 0, item: 0 }; reset();
  root = document.createElement('div'); root.className = 'sdg';
  cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.className = 'sdgcv'; g = cv.getContext('2d');
  const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sdgleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
  root.append(cv, bye);
  // touch controls: steer with the left and right arrows, drift and item on the right
  const mkBtn = (cls, label, down, up) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sdgbtn ' + cls; b.textContent = label; b.setAttribute('aria-label', label); const on1 = (e) => { e.preventDefault(); down(); b.classList.add('on'); }, off = () => { up(); b.classList.remove('on'); }; b.addEventListener('pointerdown', on1); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off); b.addEventListener('contextmenu', (e) => e.preventDefault()); root.append(b); };
  mkBtn('l', '◀', () => { touch.l = 1; }, () => { touch.l = 0; }); mkBtn('r', '▶', () => { touch.r = 1; }, () => { touch.r = 0; });
  mkBtn('d', 'DRIFT', () => { touch.drift = 1; }, () => { touch.drift = 0; }); mkBtn('i', 'ITEM', () => useItem(), () => {});
  document.body.append(root);
  listen(window, 'keydown', (e) => { if (e.key === 'Escape') { ctx.leave?.(); return; } if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault(); keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = 1; if (e.key === 'e' || e.key === 'E' || e.key === 'Enter') useItem(); if (e.key === 'r' || e.key === 'R') { station = (station + 1) % STATIONS.length; radio(); } });
  listen(window, 'keyup', (e) => { keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = 0; });
  listen(window, 'pointerdown', () => audio(), { passive: true });
  last = performance.now(); raf = requestAnimationFrame(frame);
}
export function stop() {
  on = false; cancelAnimationFrame(raf); clearInterval(radioIv); radioIv = 0; trackStop(); trackEl = null; while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  try { eng?.stop(); } catch { /* gone */ } eng = engG = null; master = null; try { ac?.close(); } catch { /* gone */ } ac = null;
  root?.remove(); root = cv = g = null;
}
