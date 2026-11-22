// Old School Hip Hop, Brooklyn: a brownstone block at night with stoops, a flickering streetlamp, a gold crown in the sky, film grain, and (when sound is on) vinyl crackle under a slow, dark boom-bap loop. Drawn on this page only. start({ soundOn }) / stop().

const NS = 'http://www.w3.org/2000/svg';
const BPM = 88, STEP = 60 / BPM / 4; // sixteenth notes
let running = false, scene = null, ac = null, iv = 0, nextAt = 0, step = 0, ctx = null, unlock = null, crackleAt = 0;
const cleanups = [];

function svgEl(tag, attrs = {}, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent?.append(e); return e; }
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function city() { // a Brooklyn brownstone block at night: stoops, a streetlamp, a crown in the sky
  seed = 11;
  const svg = svgEl('svg', { class: 'hhwall', viewBox: '0 0 1600 900', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true' });
  const defs = svgEl('defs', {}, svg);
  const sky = svgEl('linearGradient', { id: 'hhsky', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  for (const [o, c] of [[0, '#030408'], [.6, '#120d16'], [1, '#2a1a18']]) svgEl('stop', { offset: o, 'stop-color': c }, sky);
  svgEl('rect', { width: 1600, height: 900, fill: 'url(#hhsky)' }, svg);
  // a gold crown hanging in the sky
  const cr = svgEl('g', { transform: 'translate(1180 70) scale(2.6)', opacity: .55 }, svg);
  svgEl('path', { d: 'M0 44 L6 8 L24 28 L40 0 L56 28 L74 8 L80 44 Z', fill: '#c9a227', stroke: '#000', 'stroke-width': 1.5 }, cr);
  svgEl('rect', { x: 0, y: 44, width: 80, height: 9, fill: '#e6c14a', stroke: '#000', 'stroke-width': 1.5 }, cr);
  for (const x of [6, 40, 74]) svgEl('circle', { cx: x, cy: x === 40 ? 4 : 8, r: 3.5, fill: '#b3261e' }, cr);
  // brownstones
  const row = svgEl('g', {}, svg), lit = svgEl('g', { fill: '#ffc861' }, svg);
  const cols = ['#3a1f1a', '#4a2a20', '#2f1a18', '#3d2519', '#35201c'];
  const W = 230;
  for (let i = 0, x = -30; x < 1640; i++, x += W) {
    const top = 250 + Math.floor(rnd() * 3) * 30, col = cols[i % cols.length];
    svgEl('rect', { x, y: top, width: W - 4, height: 790 - top, fill: col }, row);
    svgEl('rect', { x: x - 6, y: top - 14, width: W + 8, height: 18, fill: '#1a0e0b' }, row); // cornice
    for (let k = 0; k < 4; k++) svgEl('rect', { x: x + 14 + k * 54, y: top - 8, width: 30, height: 6, fill: '#2a1612' }, row);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) { // tall arched windows
      const wx = x + 36 + c * 110, wy = top + 40 + r * 120;
      svgEl('path', { d: `M${wx} ${wy + 84} V${wy + 22} a22 22 0 0 1 44 0 V${wy + 84} Z`, fill: '#0b0709', stroke: '#1d100c', 'stroke-width': 4 }, row);
      if (rnd() > .6) svgEl('path', { d: `M${wx + 3} ${wy + 81} V${wy + 22} a19 19 0 0 1 38 0 V${wy + 81} Z`, opacity: .25 + rnd() * .5 }, lit);
    }
    if (i % 3 === 1) { const g = svgEl('g', { stroke: '#050405', 'stroke-width': 3, fill: 'none' }, row); // fire escape
      for (const y of [top + 150, top + 270]) { svgEl('path', { d: `M${x + 20} ${y} H${x + W - 30}` }, g); svgEl('path', { d: `M${x + 20} ${y - 22} H${x + W - 30} M${x + 20} ${y} V${y - 22} M${x + W - 30} ${y} V${y - 22}`, 'stroke-width': 1.5 }, g); }
      svgEl('path', { d: `M${x + W - 30} ${top + 150} L${x + 60} ${top + 270}`, 'stroke-width': 2 }, g); }
    // stoop and door
    const dx = x + 76;
    svgEl('path', { d: `M${dx - 20} 790 V690 a40 40 0 0 1 80 0 V790 Z`, fill: '#070405', stroke: '#1d100c', 'stroke-width': 4 }, row);
    svgEl('path', { d: `M${dx - 16} 690 a36 36 0 0 1 72 0 Z`, opacity: .5 }, lit);
    for (let st = 0; st < 5; st++) svgEl('rect', { x: dx - 50 - st * 4, y: 790 - st * 20, width: 150 + st * 8, height: 20, fill: st % 2 ? '#1c1613' : '#241c18' }, row);
    svgEl('path', { d: `M${dx - 54} 790 L${dx - 24} 690 M${dx - 24} 690 H${dx + 100}`, stroke: '#050405', 'stroke-width': 3, fill: 'none' }, row);
  }
  // sidewalk, curb, wet street
  svgEl('rect', { x: 0, y: 810, width: 1600, height: 40, fill: '#1c1b20' }, svg);
  svgEl('rect', { x: 0, y: 846, width: 1600, height: 6, fill: '#34323a' }, svg);
  svgEl('rect', { x: 0, y: 852, width: 1600, height: 48, fill: '#0a0a0e' }, svg);
  // a streetlamp with a pool of orange light that flickers
  const lx = 840, lamp = svgEl('g', {}, svg);
  svgEl('rect', { x: lx - 4, y: 330, width: 8, height: 490, fill: '#050406' }, lamp);
  svgEl('path', { d: `M${lx} 336 q-4 -30 40 -34 h28 v10 h-24 q-30 4 -34 24 Z`, fill: '#050406' }, lamp);
  svgEl('rect', { x: lx + 40, y: 312, width: 30, height: 8, fill: '#ffb347' }, lamp);
  const gl = svgEl('radialGradient', { id: 'hhglow', cx: '50%', cy: '50%', r: '50%' }, defs);
  svgEl('stop', { offset: 0, 'stop-color': '#ffb347', 'stop-opacity': '.55' }, gl); svgEl('stop', { offset: 1, 'stop-color': '#ffb347', 'stop-opacity': 0 }, gl);
  svgEl('ellipse', { class: 'hhlamp', cx: lx + 56, cy: 330, rx: 360, ry: 330, fill: 'url(#hhglow)' }, svg);
  svgEl('ellipse', { class: 'hhlamp', cx: lx + 56, cy: 872, rx: 300, ry: 30, fill: 'url(#hhglow)' }, svg);
  const vg = svgEl('radialGradient', { id: 'hhvig', cx: '50%', cy: '55%', r: '75%' }, defs);
  svgEl('stop', { offset: .5, 'stop-color': '#000', 'stop-opacity': 0 }, vg); svgEl('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': .7 }, vg);
  svgEl('rect', { width: 1600, height: 900, fill: 'url(#hhvig)' }, svg);
  return svg;
}

// ---------- a quiet boom-bap loop (follows the speaker button) ----------
function audio() { if (!ctx?.soundOn()) return null; try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function kick(a, t) { const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.32); }
function noise(a, t, len, hp, peak) { const n = Math.floor(a.sampleRate * len), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(a.destination); s.start(t); }
function bass(a, t, f) { const o = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.36); }
const KICK = new Set([0, 7, 10]), SNARE = new Set([4, 12]), BASS = { 0: 55, 7: 55, 10: 65.4, 14: 49 };
const STAB = { 0: [220, 261.6, 329.6], 8: [196, 233.1, 293.7] }; // a dark minor piano stab, sparse
function stab(a, t, freqs) { for (const f of freqs) { const o = a.createOscillator(), g = a.createGain(), lp = a.createBiquadFilter(); o.type = 'triangle'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1400; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9); o.connect(lp).connect(g).connect(a.destination); o.start(t); o.stop(t + 0.95); } }
function crackle(a, t) { for (let i = 0; i < 3; i++) noise(a, t + Math.random() * 0.2, 0.008, 3000, 0.04 + Math.random() * 0.06); }
function tick() {
  const a = audio(); if (!a) { nextAt = 0; return; }
  if (!nextAt || nextAt < a.currentTime) nextAt = a.currentTime + 0.05;
  while (nextAt < a.currentTime + 0.25) {
    const s = step % 16, swing = s % 2 ? STEP * 0.18 : 0, t = nextAt + swing;
    if (KICK.has(s)) kick(a, t); if (SNARE.has(s)) { noise(a, t, 0.16, 1800, 0.28); } if (s % 2 === 0) noise(a, t, 0.03, 7000, 0.07); if (BASS[s]) bass(a, t, BASS[s]); if (STAB[s] && (step >> 4) % 2 === 0) stab(a, t, STAB[s]); if (Math.random() < 0.35) crackle(a, t);
    step++; nextAt += STEP;
  }
}
export function scratch() { // a record scratch
  const a = audio(); if (!a) return; const t = a.currentTime, n = Math.floor(a.sampleRate * 0.5), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = 'bandpass'; f.Q.value = 4; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(3200, t + 0.12); f.frequency.linearRampToValueAtTime(500, t + 0.24); f.frequency.linearRampToValueAtTime(2600, t + 0.36);
  g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.48); s.connect(f).connect(g).connect(a.destination); s.start(t);
}

export function start(c) {
  if (running) return; running = true; ctx = c;
  scene = document.createElement('div'); scene.className = 'hiphopscene'; scene.setAttribute('aria-hidden', 'true');
  const grain = document.createElement('div'); grain.className = 'hhgrain';
  scene.append(city(), grain); document.body.prepend(scene);
  iv = setInterval(tick, 80);
  unlock = () => { audio(); }; addEventListener('pointerdown', unlock, { once: true }); cleanups.push(() => removeEventListener('pointerdown', unlock));
  setTimeout(() => { if (running) scratch(); }, 150);
}
export function stop() {
  if (!running) return; running = false; clearInterval(iv); iv = 0; nextAt = 0; step = 0;
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  scene?.remove(); scene = null;
}
