// Signal Lock (Future theme): a room named exactly "Interstellar" turns into a timing game. A scan line sweeps a ring of nodes; tap (or press Space) as it crosses the lit one.
// Five locks in a row, each faster and with a smaller window, and the room "syncs". A miss only costs the streak. Drawn on this page only; nothing is sent to anyone.
// start({ soundOn(), leave() }) / stop().
const N = 12, NEED = 5;
let on = false, root = null, cv = null, g = null, raf = 0, ac = null, ctx = null;
let ang = 0, target = 0, streak = 0, best = 0, speed = 1.7, tol = 0.34, msg = '', msgT = 0, burst = [], rings = [], shake = 0, won = false, t0 = 0, winT = 0;
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };
const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;
const nodeAng = (i) => i * TAU / N - Math.PI / 2;
function tone(f0, f1, secs, peak, type = 'sine') {
  if (!ctx?.soundOn()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime, o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + secs);
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(peak, t + 0.01); gn.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    o.connect(gn).connect(ac.destination); o.start(t); o.stop(t + secs + 0.05);
  } catch { /* no sound */ }
}
function pick() { let n; do { n = Math.floor(Math.random() * N); } while (n === target); target = n; }
function say(t) { msg = t; msgT = 1.4; }
function hitTest() {
  if (won) return;
  const d = Math.abs(((norm(ang) - norm(nodeAng(target)) + Math.PI) % TAU + TAU) % TAU - Math.PI);
  const cx = 480, cy = 270, r = 190, a = nodeAng(target);
  if (d <= tol) {
    streak++; best = Math.max(best, streak);
    const q = d < tol * 0.35 ? 'PERFECT' : 'LOCKED';
    say(q + ' ' + streak + '/' + NEED); tone(520 + streak * 120, 1100 + streak * 160, 0.18, 0.14, 'triangle'); tone(260, 260, 0.1, 0.05, 'square');
    for (let k = 0; k < 26; k++) { const s = Math.random() * TAU, v = 80 + Math.random() * 220; burst.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: Math.cos(s) * v, vy: Math.sin(s) * v, life: 1 }); }
    rings.push({ r: 20, a: 1 });
    speed += 0.28; tol = Math.max(0.1, tol - 0.045);
    if (streak >= NEED) { won = true; winT = 0; say('SYNCED'); tone(220, 1760, 1.2, 0.18, 'sawtooth'); for (let k = 0; k < 4; k++) setTimeout(() => on && tone(660 + k * 220, 1320 + k * 220, 0.3, 0.1, 'triangle'), k * 180); setTimeout(() => on && ctx.leave?.(), 5200); }
    else pick();
  } else {
    streak = 0; speed = 1.7; tol = 0.34; shake = 0.35; say('OFF TARGET'); tone(180, 60, 0.3, 0.16, 'sawtooth'); pick();
  }
}
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - t0) / 1000 || 0); t0 = now;
  ang += speed * dt * (won ? 0.3 : 1); msgT = Math.max(0, msgT - dt); shake = Math.max(0, shake - dt); if (won) winT += dt;
  const W = 960, H = 540, cx = W / 2, cy = H / 2, r = 190;
  g.save(); g.clearRect(0, 0, W, H);
  g.fillStyle = '#050a16'; g.fillRect(0, 0, W, H);
  if (shake) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);
  // faint grid
  g.strokeStyle = 'rgba(56,214,255,0.07)'; g.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // ring
  g.strokeStyle = 'rgba(120,180,255,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
  g.strokeStyle = 'rgba(120,180,255,0.15)'; g.beginPath(); g.arc(cx, cy, r - 38, 0, TAU); g.stroke();
  // sweep wedge
  const wedge = g.createConicGradient ? g.createConicGradient(ang - 0.9, cx, cy) : null;
  if (wedge) { wedge.addColorStop(0, 'rgba(56,214,255,0)'); wedge.addColorStop(0.14, 'rgba(56,214,255,0.28)'); wedge.addColorStop(0.1451, 'rgba(56,214,255,0)'); wedge.addColorStop(1, 'rgba(56,214,255,0)'); g.fillStyle = wedge; g.beginPath(); g.arc(cx, cy, r + 14, 0, TAU); g.fill(); }
  g.strokeStyle = '#38d6ff'; g.lineWidth = 3; g.shadowColor = '#38d6ff'; g.shadowBlur = 16; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * (r + 14), cy + Math.sin(ang) * (r + 14)); g.stroke(); g.shadowBlur = 0;
  // the window around the target
  const ta = nodeAng(target);
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, r, ta - tol, ta + tol); g.stroke();
  // nodes
  for (let i = 0; i < N; i++) {
    const a = nodeAng(i), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, t = i === target;
    g.fillStyle = t ? '#ffffff' : '#22406e'; g.shadowColor = t ? '#38d6ff' : 'transparent'; g.shadowBlur = t ? 26 + Math.sin(now / 90) * 8 : 0;
    g.beginPath(); g.arc(x, y, t ? 13 : 7, 0, TAU); g.fill();
  }
  g.shadowBlur = 0;
  // progress pips in the middle
  for (let i = 0; i < NEED; i++) { g.fillStyle = i < streak ? '#38d6ff' : 'rgba(56,214,255,0.18)'; g.shadowColor = '#38d6ff'; g.shadowBlur = i < streak ? 14 : 0; g.beginPath(); g.arc(cx - (NEED - 1) * 15 + i * 30, cy, 7, 0, TAU); g.fill(); }
  g.shadowBlur = 0;
  // effects
  for (const p of burst) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 1.6; g.fillStyle = `rgba(160,235,255,${Math.max(0, p.life)})`; g.fillRect(p.x, p.y, 3, 3); }
  burst = burst.filter((p) => p.life > 0);
  for (const k of rings) { k.r += 320 * dt; k.a -= dt * 1.2; g.strokeStyle = `rgba(56,214,255,${Math.max(0, k.a)})`; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, k.r, 0, TAU); g.stroke(); }
  rings = rings.filter((k) => k.a > 0);
  if (won) { const k = Math.min(1, winT / 1.2); g.fillStyle = `rgba(56,214,255,${0.22 * (1 - Math.min(1, winT / 3))})`; g.fillRect(0, 0, W, H); g.strokeStyle = `rgba(255,255,255,${0.9 - k * 0.6})`; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, k * 520, 0, TAU); g.stroke(); }
  // text
  g.textAlign = 'center'; g.font = '600 14px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = 'rgba(160,200,255,0.7)';
  g.fillText(won ? 'ROOM SYNCED. WELCOME BACK.' : 'TAP OR PRESS SPACE WHEN THE SCAN CROSSES THE LIT NODE', cx, H - 26);
  if (msgT > 0) { g.font = '700 40px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = msg.startsWith('OFF') ? '#ff6b8b' : '#e8f1ff'; g.globalAlpha = Math.min(1, msgT * 2); g.fillText(msg, cx, 64); g.globalAlpha = 1; }
  g.font = '12px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = 'rgba(160,200,255,0.5)'; g.textAlign = 'left'; g.fillText('BEST STREAK ' + best, 18, 26);
  g.restore();
}
export function start(c) {
  if (on) return; ctx = c; on = true; streak = 0; best = 0; speed = 1.7; tol = 0.34; won = false; burst = []; rings = []; ang = 0; msg = ''; msgT = 0;
  root = document.createElement('div'); root.className = 'sgl';
  cv = document.createElement('canvas'); cv.width = 960; cv.height = 540; cv.className = 'sglcv'; g = cv.getContext('2d');
  const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sglleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.());
  root.append(cv, bye); document.body.append(root);
  pick();
  listen(window, 'keydown', (e) => { if (e.key === 'Escape') ctx.leave?.(); else if (e.code === 'Space') { e.preventDefault(); hitTest(); } });
  listen(cv, 'pointerdown', (e) => { e.preventDefault(); hitTest(); });
  raf = requestAnimationFrame(frame);
}
export function stop() {
  on = false; cancelAnimationFrame(raf); while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  root?.remove(); root = cv = g = null;
}
