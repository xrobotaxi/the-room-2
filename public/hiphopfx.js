// Old School Hip Hop (80s and 90s): a night-time brick wall with graffiti, a spinning record, a boombox on the beat, a light equalizer along the bottom,
// and (when sound is on) a quiet boom-bap loop. Drawn on this page only. start({ soundOn }) / stop().

const NS = 'http://www.w3.org/2000/svg';
const BPM = 92, STEP = 60 / BPM / 4; // sixteenth notes
let running = false, scene = null, ac = null, iv = 0, nextAt = 0, step = 0, ctx = null, unlock = null;
const cleanups = [];

function svgEl(tag, attrs = {}, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent?.append(e); return e; }

function wall() { // brick wall, graffiti and a spotlight
  const svg = svgEl('svg', { class: 'hhwall', viewBox: '0 0 1600 900', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
  const defs = svgEl('defs', {}, svg);
  const pat = svgEl('pattern', { id: 'hhbrick', width: 120, height: 60, patternUnits: 'userSpaceOnUse' }, defs);
  svgEl('rect', { width: 120, height: 60, fill: '#1c0f14' }, pat);
  for (const [x, y, w, c] of [[2, 2, 56, '#3d1f27'], [62, 2, 56, '#351b22'], [-28, 32, 56, '#3a1d25'], [32, 32, 56, '#43232c'], [92, 32, 56, '#371c23']]) svgEl('rect', { x, y, width: w, height: 26, rx: 2, fill: c }, pat);
  svgEl('rect', { width: 1600, height: 900, fill: 'url(#hhbrick)' }, svg);
  const g = svgEl('radialGradient', { id: 'hhlight', cx: '50%', cy: '35%', r: '75%' }, defs);
  svgEl('stop', { offset: 0, 'stop-color': '#ff2e93', 'stop-opacity': '.28' }, g); svgEl('stop', { offset: .55, 'stop-color': '#7a1fa0', 'stop-opacity': '.12' }, g); svgEl('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': '.75' }, g);
  svgEl('rect', { width: 1600, height: 900, fill: 'url(#hhlight)' }, svg);
  const tag = (txt, x, y, size, rot, fill, stroke) => { // a spray-painted tag with drips
    const t = svgEl('text', { x, y, 'font-size': size, transform: `rotate(${rot} ${x} ${y})`, fill, stroke, 'stroke-width': size / 14, 'paint-order': 'stroke', 'font-family': 'Impact, "Arial Black", Haettenschweiler, sans-serif', 'letter-spacing': size / 14, opacity: .85 }, svg); t.textContent = txt;
    for (let i = 0; i < 4; i++) svgEl('rect', { x: x + i * size * 0.62 + 8, y: y + 4, width: 4, height: 18 + ((i * 37) % 46), rx: 2, fill, opacity: .75, transform: `rotate(${rot} ${x} ${y})` }, svg);
  };
  tag('2BOT2', 120, 300, 180, -6, '#ff2e93', '#0a0710'); tag('CREW', 980, 470, 120, 4, '#00e5ff', '#0a0710'); tag('FRESH', 220, 760, 110, -3, '#ffd400', '#0a0710'); tag('1989', 1180, 220, 80, 7, '#39ff14', '#0a0710');
  return svg;
}
function record() { // a vinyl record turning in the corner
  const d = document.createElement('div'); d.className = 'hhrecord';
  d.innerHTML = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#0b0a0e" stroke="#333" stroke-width="1"/>' + [40, 33, 26, 20].map((r) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="#1d1b22" stroke-width="1.2"/>`).join('') + '<circle cx="50" cy="50" r="14" fill="#ff2e93"/><circle cx="50" cy="50" r="3" fill="#0b0a0e"/><path d="M50 36 A14 14 0 0 1 64 50" stroke="#ffd400" stroke-width="2" fill="none"/></svg>';
  return d;
}
function boombox() { // a boombox whose speakers thump on the beat
  const d = document.createElement('div'); d.className = 'hhbox';
  d.innerHTML = '<svg viewBox="0 0 220 110"><path d="M40 22 Q110 -6 180 22" fill="none" stroke="#9a8f7a" stroke-width="6" stroke-linecap="round"/><rect x="4" y="22" width="212" height="84" rx="10" fill="#26232d" stroke="#000" stroke-width="3"/>'
    + '<rect x="78" y="32" width="64" height="28" rx="3" fill="#111" stroke="#555"/><rect x="84" y="38" width="52" height="16" rx="2" fill="#2a2a31"/><circle cx="96" cy="46" r="5" fill="#ffd400"/><circle cx="124" cy="46" r="5" fill="#ffd400"/>'
    + '<g class="hhspk"><circle cx="40" cy="64" r="30" fill="#111" stroke="#555" stroke-width="3"/><circle cx="40" cy="64" r="20" fill="#1a1a1f" stroke="#444"/><circle cx="40" cy="64" r="8" fill="#ff2e93"/></g>'
    + '<g class="hhspk"><circle cx="180" cy="64" r="30" fill="#111" stroke="#555" stroke-width="3"/><circle cx="180" cy="64" r="20" fill="#1a1a1f" stroke="#444"/><circle cx="180" cy="64" r="8" fill="#00e5ff"/></g>'
    + '<rect x="88" y="70" width="44" height="6" rx="2" fill="#39ff14"/><rect x="88" y="82" width="10" height="10" rx="2" fill="#ccc"/><rect x="102" y="82" width="10" height="10" rx="2" fill="#ccc"/><rect x="116" y="82" width="10" height="10" rx="2" fill="#ccc"/></svg>';
  return d;
}
function bars() { // a small equalizer along the bottom edge
  const d = document.createElement('div'); d.className = 'hhbars';
  const cols = ['#ff2e93', '#ffd400', '#00e5ff', '#39ff14', '#ff7a00'];
  for (let i = 0; i < 48; i++) { const b = document.createElement('i'); b.style.setProperty('--c', cols[i % cols.length]); b.style.setProperty('--d', (0.35 + ((i * 53) % 70) / 100).toFixed(2) + 's'); b.style.setProperty('animation-delay', (-((i * 29) % 100) / 100).toFixed(2) + 's'); d.append(b); }
  return d;
}

// ---------- a quiet boom-bap loop (follows the speaker button) ----------
function audio() { if (!ctx?.soundOn()) return null; try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function kick(a, t) { const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.32); }
function noise(a, t, len, hp, peak) { const n = Math.floor(a.sampleRate * len), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(a.destination); s.start(t); }
function bass(a, t, f) { const o = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.36); }
const KICK = new Set([0, 7, 10]), SNARE = new Set([4, 12]), BASS = { 0: 55, 7: 55, 10: 65.4, 14: 49 };
function tick() {
  const a = audio(); if (!a) { nextAt = 0; return; }
  if (!nextAt || nextAt < a.currentTime) nextAt = a.currentTime + 0.05;
  while (nextAt < a.currentTime + 0.25) {
    const s = step % 16, swing = s % 2 ? STEP * 0.18 : 0, t = nextAt + swing;
    if (KICK.has(s)) kick(a, t); if (SNARE.has(s)) { noise(a, t, 0.18, 1500, 0.32); } if (s % 2 === 0) noise(a, t, 0.04, 7000, 0.1); if (BASS[s]) bass(a, t, BASS[s]);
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
  scene.append(wall(), record(), boombox()); document.body.prepend(scene);
  const eq = bars(); document.body.append(eq); cleanups.push(() => eq.remove());
  iv = setInterval(tick, 80);
  unlock = () => { audio(); }; addEventListener('pointerdown', unlock, { once: true }); cleanups.push(() => removeEventListener('pointerdown', unlock));
  setTimeout(() => { if (running) scratch(); }, 150);
}
export function stop() {
  if (!running) return; running = false; clearInterval(iv); iv = 0; nextAt = 0; step = 0;
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  scene?.remove(); scene = null;
}
