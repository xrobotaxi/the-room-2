// Old School Hip Hop, Brooklyn: a photographed brownstone block at night in animated layers (flickering lamp, windows that switch on and off, steam, a gold crown), film grain, and (when sound is on) vinyl crackle under a slow, dark boom-bap loop. Drawn on this page only. start({ soundOn }) / stop().

const BPM = 88, STEP = 60 / BPM / 4; // sixteenth notes
let running = false, scene = null, ac = null, iv = 0, nextAt = 0, step = 0, ctx = null, unlock = null, crackleAt = 0;
const cleanups = [];

// The picture is a stack of registered layers (back to front): the street, four lit windows, steam, the lamp glow, and a crown in the sky.
const WIN_CLIPS = ['inset(35.83% 76.89% 44.38% 19.33%)', 'inset(11.32% 54.91% 73.47% 41.83%)', 'inset(38.61% 48.60% 54.17% 46.98%)', 'inset(18.47% 49.27% 65.83% 47.59%)', 'inset(41.60% 43.05% 40.00% 53.11%)', 'inset(18.54% 43.60% 65.69% 53.17%)', 'inset(18.54% 37.73% 65.69% 59.01%)', 'inset(41.74% 37.09% 40.14% 59.13%)', 'inset(65.00% 37.09% 24.03% 59.71%)', 'inset(39.51% 22.38% 42.22% 74.22%)', 'inset(12.22% 17.99% 72.22% 79.07%)'];
function city() {
  const box = document.createElement('div'); box.className = 'hhstack';
  const img = (name, cls) => { const i = document.createElement('img'); i.src = `/haunt/hiphop_${name}.webp`; i.alt = ''; i.decoding = 'async'; i.draggable = false; i.className = cls; box.append(i); return i; };
  img('clean', 'hhl hhbase');
  WIN_CLIPS.forEach((c, k) => { const w = img('windows', 'hhl hhwin'); w.style.setProperty('animation-duration', (19 + ((k * 7) % 23)) + 's'); w.style.setProperty('animation-delay', '-' + ((k * 11) % 29) + 's'); w.style.setProperty('clip-path', c); w.style.setProperty('-webkit-clip-path', c); });
  img('steam', 'hhl hhsteam');
  img('lamp', 'hhl hhlamp');
  img('crown', 'hhcrown');
  return box;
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
