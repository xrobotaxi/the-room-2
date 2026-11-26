// Tesseract Station sound: every effect and the music are made live with WebAudio (no sound files).
// createAudio(soundOn) -> { sfx(name, vol), musicOn(sector), musicOff(), boss(on), stop() }
export function createAudio(soundOn) {
  let ac = null, master = null, mbus = null, timer = 0, sector = 0, bossOn = false, step = 0, nextT = 0, bar = 0, padNodes = [], stopped = false;
  const ok = () => { if (stopped || !soundOn()) return false; try { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination); mbus = ac.createGain(); mbus.gain.value = 0.55; mbus.connect(master); } if (ac.state === 'suspended') ac.resume(); return true; } catch { return false; } };
  const tone = (f0, f1, secs, peak, type = 'sine', when = 0, dest = null) => {
    if (!ok()) return; try {
      const t = ac.currentTime + when, o = ac.createOscillator(), gn = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + secs);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.012, secs / 3)); gn.gain.exponentialRampToValueAtTime(0.0001, t + secs);
      o.connect(gn).connect(dest || master); o.start(t); o.stop(t + secs + 0.05);
    } catch { /* no sound */ }
  };
  const noise = (secs, peak, lo, hi, when = 0, q = 0.8, type = 'bandpass') => {
    if (!ok()) return; try {
      const t = ac.currentTime + when, len = Math.floor(ac.sampleRate * secs), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain(); src.buffer = buf; f.type = type; f.frequency.setValueAtTime(lo, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, hi), t + secs); f.Q.value = q;
      gn.gain.setValueAtTime(peak, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + secs); src.connect(f).connect(gn).connect(master); src.start(t);
    } catch { /* no sound */ }
  };
  const SFX = {
    shot: () => { tone(980, 260, 0.11, 0.07, 'square'); tone(1500, 600, 0.06, 0.03, 'sawtooth'); },
    jump: () => { tone(260, 520, 0.12, 0.06, 'triangle'); },
    dj: () => { tone(380, 900, 0.18, 0.07, 'sawtooth'); noise(0.22, 0.05, 2400, 500); },
    land: () => { noise(0.1, 0.07, 400, 120); },
    morph: () => { tone(700, 180, 0.22, 0.07, 'triangle'); tone(180, 700, 0.22, 0.05, 'sine', 0.2); },
    unmorph: () => { tone(180, 700, 0.2, 0.07, 'triangle'); },
    bombset: () => { tone(520, 440, 0.06, 0.05, 'square'); },
    boom: () => { noise(0.5, 0.2, 900, 60); tone(110, 38, 0.45, 0.16, 'sine'); },
    hit: () => { noise(0.08, 0.1, 3000, 900); tone(300, 120, 0.08, 0.05, 'square'); },
    kill: () => { noise(0.28, 0.14, 1800, 150); tone(220, 60, 0.25, 0.08, 'sawtooth'); },
    hurt: () => { tone(220, 60, 0.3, 0.14, 'sawtooth'); noise(0.2, 0.1, 1200, 200); },
    pick: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.2, 0.07, 'triangle', i * 0.07)); },
    item: () => { [262, 330, 392, 523, 659, 784, 1047].forEach((f, i) => { tone(f, f * 1.01, 0.7, 0.06, 'triangle', i * 0.11); tone(f / 2, f / 2, 0.8, 0.04, 'sine', i * 0.11); }); },
    heal: () => { tone(600, 1200, 0.1, 0.05, 'sine'); },
    door: () => { noise(0.35, 0.09, 600, 2400); tone(90, 60, 0.3, 0.1, 'square', 0.18); },
    deny: () => { tone(160, 120, 0.2, 0.09, 'square'); tone(150, 110, 0.2, 0.09, 'square', 0.2); },
    save: () => { [392, 523, 659].forEach((f, i) => tone(f, f, 0.5, 0.06, 'sine', i * 0.12)); },
    lift: () => { tone(60, 90, 1.6, 0.12, 'sawtooth'); noise(1.4, 0.07, 300, 900); },
    enemyshot: () => { tone(420, 200, 0.14, 0.05, 'sawtooth'); },
    bossroar: () => { tone(70, 40, 1.2, 0.18, 'sawtooth'); tone(75, 45, 1.2, 0.12, 'square'); noise(1, 0.1, 400, 80); },
    bossdie: () => { for (let i = 0; i < 9; i++) { noise(0.5, 0.18, 1400, 80, i * 0.22); tone(120 - i * 8, 30, 0.5, 0.12, 'sawtooth', i * 0.22); } },
    signal: () => { [262, 392, 523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, f, 1.4, 0.06, 'sine', i * 0.2); tone(f * 2, f * 2, 1, 0.025, 'triangle', i * 0.2); }); },
    ui: () => { tone(880, 880, 0.05, 0.04, 'square'); },
    tick: () => { tone(1500, 1500, 0.018, 0.02, 'square'); },
  };
  // ---- music: a slow organ pad that changes chord every two bars, with a patient arpeggio over it ----
  const KEYS = [{ root: 45, chords: [[0, 3, 7], [-4, 0, 3], [-9, -2, 3], [-2, 2, 7]] }, { root: 43, chords: [[0, 3, 7], [-5, -2, 2], [-4, 0, 3], [-7, -4, 0]] }, { root: 40, chords: [[0, 4, 7], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0]] }, { root: 38, chords: [[0, 7, 12], [-5, 2, 7], [-3, 4, 9], [-7, 0, 5]] }];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function pad(chord, root, when, dur) {
    if (!ok()) return; try {
      const t = ac.currentTime + when, lp = ac.createBiquadFilter(), gn = ac.createGain(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(260, t); lp.frequency.linearRampToValueAtTime(900, t + dur * 0.6); lp.frequency.linearRampToValueAtTime(300, t + dur);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.linearRampToValueAtTime(0.1, t + dur * 0.4); gn.gain.linearRampToValueAtTime(0.0001, t + dur); lp.connect(gn).connect(mbus);
      for (const iv of chord) for (const dt of [-6, 6]) for (const oct of [0, 12]) { const o = ac.createOscillator(); o.type = oct ? 'triangle' : 'sawtooth'; o.frequency.value = mtof(root + iv + oct); o.detune.value = dt; const og = ac.createGain(); og.gain.value = oct ? 0.5 : 0.7; o.connect(og).connect(lp); o.start(t); o.stop(t + dur + 0.1); }
      const sub = ac.createOscillator(), sg = ac.createGain(); sub.type = 'sine'; sub.frequency.value = mtof(root + chord[0] - 12); sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(0.16, t + dur * 0.3); sg.gain.linearRampToValueAtTime(0.0001, t + dur); sub.connect(sg).connect(mbus); sub.start(t); sub.stop(t + dur + 0.1);
    } catch { /* no sound */ }
  }
  function pluck(m, when, peak) { tone(mtof(m), mtof(m), 0.55, peak, 'triangle', when, mbus); tone(mtof(m + 12), mtof(m + 12), 0.3, peak * 0.4, 'sine', when, mbus); }
  function schedule() {
    if (!ok()) return;
    const k = KEYS[sector] || KEYS[0], bpm = bossOn ? 118 : 84, sp = 60 / bpm / 4; // one sixteenth
    if (nextT < ac.currentTime) nextT = ac.currentTime + 0.05;
    while (nextT < ac.currentTime + 0.4) {
      const chord = k.chords[Math.floor(bar / 2) % k.chords.length], when = nextT - ac.currentTime;
      if (step % 32 === 0) pad(chord, k.root, when, sp * 32 * 1.02);
      const pat = [0, 1, 2, 1, 2, 1, 0, 2];
      if (step % 2 === 0 && (!(step % 32 < 4) || bossOn || bar % 2)) pluck(k.root + 12 + chord[pat[(step / 2) % pat.length]] + (step % 16 >= 8 ? 12 : 0), when, bossOn ? 0.05 : 0.032);
      if (bossOn && step % 4 === 0) { tone(mtof(k.root - 12 + chord[0]), mtof(k.root - 12 + chord[0]) * 0.6, 0.18, 0.1, 'sawtooth', when, mbus); }
      if (bossOn && step % 8 === 4) noise(0.12, 0.05, 6000, 2000, when);
      if (step % 16 === 0 && !bossOn) tone(mtof(k.root - 24 + chord[0]), mtof(k.root - 24 + chord[0]), 1.4, 0.07, 'sine', when, mbus);
      nextT += sp; step++; if (step % 16 === 0) bar++;
    }
  }
  return {
    sfx(name, vol = 1) { try { if (!ok()) return; const f = SFX[name]; if (f) f(vol); } catch { /* no sound */ } },
    musicOn(sec) { sector = sec; if (timer) return; step = 0; bar = 0; nextT = 0; timer = setInterval(schedule, 120); schedule(); },
    musicOff() { clearInterval(timer); timer = 0; },
    boss(on) { bossOn = !!on; },
    setSector(s) { sector = s; },
    stop() { stopped = true; clearInterval(timer); timer = 0; try { ac?.close(); } catch { /* gone */ } ac = null; },
  };
}
