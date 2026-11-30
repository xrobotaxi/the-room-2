// Heroes (private theme): the supplied black-and-white battle picture fills the room. When someone speaks, one hero's colour power
// (a transparent layer of the same size) fades in over it for a moment and then goes away.
const NAMES = ['cyclops', 'rogue', 'nightcrawler', 'iceman', 'wolverine'];
let scene = null, timers = [], turn = 0, base = null, cy = null, sparks = null, flash = null, parts = [], raf = 0, shakeT = 0;
// word, colour, where it pops (x, y on the 2560 x 1440 picture), tilt
const POP = { cyclops: ['ZZZAP!', '#ff3b30', 1560, 330, -8], rogue: ['SHHHK!', '#ffc928', 400, 140, -10], nightcrawler: ['BAMF!', '#b57bff', 2080, 120, 7], iceman: ['KRRRKK!', '#58d6ff', 1020, 130, -6], wolverine: ['SNIKT!', '#e8e8f0', 1330, 1130, 5] };
const BURST = 'polygon(' + Array.from({ length: 28 }, (_, k) => { const a = (k / 28) * 6.2832, r = k % 2 ? 38 : 50; return `${(50 + r * Math.cos(a)).toFixed(1)}% ${(50 + r * Math.sin(a)).toFixed(1)}%`; }).join(',') + ')';

export function start() {
  if (scene) return;
  scene = document.createElement('div'); scene.className = 'heroesscene'; scene.setAttribute('aria-hidden', 'true');
  const frame = document.createElement('div'); frame.className = 'hframe';
  base = document.createElement('img'); base.src = '/theme/heroes/idle.webp'; base.alt = ''; frame.append(base);
  for (const n of NAMES) { const i = document.createElement('img'); i.className = 'pw pw-' + n; i.src = n === 'cyclops' ? '/theme/heroes/cyclops-behind.png' : `/theme/heroes/${n}.png`; i.alt = ''; frame.append(i); }
  { const mz = document.createElement('div'); mz.className = 'hmist m1'; const mz2 = document.createElement('div'); mz2.className = 'hmist m2'; base.after(mz, mz2); } // ground mist drifting across the floor
  { const hz = document.createElement('div'); hz.className = 'fxhaze'; base.after(hz); } // heat haze over the wreckage: sits under the power layers
  { const rc = document.createElement('div'); rc.className = 'hreactor'; rc.style.cssText = pct(1990, 448); frame.append(rc); } // the robot's glowing joint
  // Separate cut-out layers (desktop only: a phone would run out of memory holding fourteen full-size pictures). Each moves by its own amount for depth.
  if (matchMedia('(hover: hover)').matches) {
    const stack = [], ly = (n) => { const i = document.createElement('img'); i.className = 'ly ly-' + n; i.src = `/theme/heroes/layers/${n}.webp`; i.alt = ''; i.decoding = 'async'; stack.push(i); return i; };
    for (const n of ['bg', 'sl', 'sr', 'll', 'lr']) ly(n);
    { const a = document.createElement('div'); a.className = 'ly ly-ash'; for (let k = 0; k < 26; k++) { const d = document.createElement('i'); d.style.cssText = `left:${(rnd() * 100).toFixed(1)}%;top:${(20 + rnd() * 75).toFixed(1)}%;--s:${(.25 + rnd() * .45).toFixed(2)}cqw;--t:${(14 + rnd() * 16).toFixed(1)}s;--dx:${(rnd() * 8 - 2).toFixed(1)}cqw;--dy:${(-6 - rnd() * 8).toFixed(1)}cqw;animation-delay:${(-rnd() * 28).toFixed(1)}s;opacity:0`; a.append(d); } stack.push(a); } // floating ash, behind the heroes
    { const m = document.createElement('div'); m.className = 'ly ly-mist'; stack.push(m); }
    for (const n of ['fl', 'leg', 'foot', 'cyclops', 'nc', 'rogue', 'iceman', 'wolverine']) ly(n);
    { const m2 = document.createElement('div'); m2.className = 'ly ly-mist2'; stack.push(m2); } // a second mist in front of the heroes, along the bottom edge
    base.after(...stack); frame.classList.add('layered'); ncLy = stack.find((e) => e.classList.contains('ly-nc'));
  }
  cy = frame.querySelector('.pw-cyclops');
  // Colour bloom: each power opens outward from where it starts (percent of the picture) instead of simply fading in.
  const ORIGIN = { cyclops: [50.2, 30.8], iceman: [45, 38.3], nightcrawler: [65.6, 27.5], rogue: [3.75, 58.9] };
  for (const [n, [ox, oy]] of Object.entries(ORIGIN)) { const el = frame.querySelector('.pw-' + n); el.style.setProperty('--ox', ox + '%'); el.style.setProperty('--oy', oy + '%'); }
  { const r = frame.querySelector('.pw-rogue'), r2 = r.cloneNode(); r2.style.setProperty('--ox', '29.3%'); r2.style.setProperty('--oy', '33.8%'); r.after(r2); } // Rogue has two fists
  // The sound-effect word that pops next to each hero, and the sparks where Cyclops's beam lands.
  frame.style.containerType = 'inline-size';
  sparks = document.createElement('canvas'); sparks.className = 'sparks'; sparks.width = 1280; sparks.height = 720; frame.append(sparks);
  flash = document.createElement('div'); flash.className = 'muzzle'; frame.append(flash);
  drainC = document.createElement('canvas'); drainC.className = 'sparks'; drainC.width = 1280; drainC.height = 720; frame.append(drainC);
  embers = document.createElement('canvas'); embers.className = 'sparks embers'; embers.width = 1280; embers.height = 720; frame.append(embers);
  // Wolverine's claws come out of each fist: the same layer twice, each revealed outward from its own fist.
  const w = frame.querySelector('.pw-wolverine'); w.classList.add('wl'); const w2 = w.cloneNode(); w2.classList.replace('wl', 'wr'); w.after(w2);
  // Eyes (centre x, centre y, width, height, tilt in degrees, on a 2560 x 1440 picture): glow over the eyes in the art.
  const EYES = { nightcrawler: [[1738, 201, 64, 44, 0], [1783, 200, 50, 40, -25]], wolverine: [[1432, 732, 84, 44, 28], [1496, 740, 70, 36, -22]] };
  for (const [who, list] of Object.entries(EYES)) for (const [x, y, ew, eh, r] of list) {
    const e = document.createElement('div'); e.className = 'eye eye-' + who;
    e.style.cssText = `left:${x / 25.6}%;top:${y / 14.4}%;width:${ew / 25.6}%;height:${eh / 14.4}%;transform:translate(-50%,-50%) rotate(${r}deg)`; frame.append(e);
  }
  for (const f of ['idle-nc-off.webp', 'cyclops.png']) new Image().src = '/theme/heroes/' + f; // ready for when Nightcrawler leaves the frame
  scene.append(frame);
  for (const c of ['hhalf', 'hgrain', 'halarm']) { const d = document.createElement('div'); d.className = c; scene.append(d); } // halftone dots, film grain, alarm glow
  document.body.prepend(scene);
  boilStart(); addEventListener('pointermove', onMove, { passive: true }); if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') addEventListener('deviceorientation', onTilt, { passive: true });
  document.addEventListener('pointerdown', audioUnlock, true); document.addEventListener('keydown', audioUnlock, true);
  loadDrain(); emberKick(); embIv = setInterval(() => { emberKick(); rumbleSync(); }, 1500);
  ring = document.createElement('div'); ring.className = 'hcharge'; ring.setAttribute('aria-hidden', 'true'); document.body.append(ring);
  document.addEventListener('input', onType, true); document.addEventListener('keydown', onSend, true); document.addEventListener('submit', onSend, true);
}
export function stop() {
  timers.forEach(clearTimeout); timers = []; extra.forEach(clearTimeout); extra = [];
  clearInterval(embIv); cancelAnimationFrame(embRaf); embRaf = 0; emb = []; embers = null; cancelAnimationFrame(drainRaf); drainRaf = 0; streams = []; drainC = null;
  document.removeEventListener('pointerdown', audioUnlock, true); document.removeEventListener('keydown', audioUnlock, true); try { rumble?.s.stop(); rumble?.l.stop(); } catch { /* already stopped */ } rumble = null; try { ac?.close(); } catch { /* already closed */ } ac = null; master = null;
  clearInterval(boilIv); boilIv = 0; boilSvg?.remove(); boilSvg = null; document.body.removeAttribute('data-hboil'); document.body.removeAttribute('data-hdesk'); removeEventListener('pointermove', onMove); removeEventListener('deviceorientation', onTilt); cancelAnimationFrame(pRaf); pRaf = 0; if (mus) { mus.pause(); mus = null; }
  document.removeEventListener('input', onType, true); document.removeEventListener('keydown', onSend, true); document.removeEventListener('submit', onSend, true); ring?.remove(); ring = null;
  scene?.remove(); scene = null; base = null; cy = null; sparks = null; flash = null; parts = []; cancelAnimationFrame(raf); turn = 0;
}
let extra = [];
const later = (fn, ms) => { const t = setTimeout(fn, ms); extra.push(t); return t; };
const fx = () => document.body.dataset.hfx || 'full'; // the owner's effects setting: off, lite or full
// Every message sets off the next hero in the loop: Cyclops, Rogue, Nightcrawler, Iceman, Wolverine, then all five together, then Cyclops again.
export function speak() {
  if (!scene) return;
  const step = turn++ % (NAMES.length + 1), all = step === NAMES.length;
  speedLines();
  if (all) { NAMES.forEach((n) => run(n, false)); later(stomp, 250); } else run(NAMES[step], true);
}
function run(name, solo) {
  const i = NAMES.indexOf(name), els = [...scene.querySelectorAll('.pw-' + name)]; if (!els.length) return;
  const eyes = [...scene.querySelectorAll('.eye-' + name)];
  if (fx() !== 'off') { popWord(name); burstRing(name); }
  if (name === 'cyclops') { beamHit(); later(bolts, 160); }
  if (name === 'rogue') drain();
  emberBurst(name);
  if (name !== 'nightcrawler' || !solo) sfx(name, solo ? 1 : .45); else later(() => sfx(name, 1), 600);
  clearTimeout(timers[i]);
  const fire = (ms, after) => { els.forEach((el) => { el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }); timers[i] = setTimeout(() => { els.forEach((el) => el.classList.remove('on')); after?.(); }, ms); };
  if (name === 'nightcrawler') {
    // His eyes flicker yellow, and only then does he vanish in a puff of smoke. (In the group move he stays put so everyone is in the picture.)
    eyes.forEach((e) => { e.classList.remove('flick'); void e.offsetWidth; e.classList.add('flick'); });
    if (!solo) { timers[i] = setTimeout(() => eyes.forEach((e) => e.classList.remove('flick')), 600); fire(1500); return; }
    timers[i] = setTimeout(() => {
      eyes.forEach((e) => e.classList.remove('flick'));
      if (ncLy) ncLy.style.visibility = 'hidden';
      base.src = '/theme/heroes/idle-nc-off.webp'; cy.src = '/theme/heroes/cyclops.png'; puff(1680, 320);
      fire(1200, () => { if (ncLy) ncLy.style.visibility = ''; base.src = '/theme/heroes/idle.webp'; cy.src = '/theme/heroes/cyclops-behind.png'; puff(1680, 320); sfx('nightcrawler', 1); }); // the same bamf when he comes back
    }, 600);
  } else if (name === 'wolverine') {
    // Eyes burn white, claws slide out slowly and then snap the rest of the way.
    eyes.forEach((e) => { e.classList.remove('glow'); void e.offsetWidth; e.classList.add('glow'); });
    fire(2400, () => eyes.forEach((e) => e.classList.remove('glow')));
  } else { fire(solo ? 1200 : 1500); if (name === 'iceman') { frost(); later(shatter, 650); } }
}


// Layer 3 effects. Each is a short-lived element inside the picture, sized in the picture's own units, and gone when it ends. Off skips them all.
const rnd = Math.random, pct = (x, y) => `left:${(x / 25.6).toFixed(2)}%;top:${(y / 14.4).toFixed(2)}%`;
function mk(cls, css) { const d = document.createElement('div'); d.className = 'fxb ' + cls; if (css) d.style.cssText = css; return d; }
let ncLy = null; // Nightcrawler's cut-out, hidden while his power has him gone
function put(el, ms) { const f = scene?.querySelector('.hframe'); if (!f) return; f.append(el); later(() => el.remove(), ms); }
// Nightcrawler: a cloud of dark smoke with purple sparks, where he leaves and where he comes back.
function puff(x, y) {
  if (fx() === 'off') return;
  for (let k = 0; k < 9; k++) put(mk('smoke', `${pct(x + (rnd() - .5) * 160, y + (rnd() - .5) * 220)};--dx:${((rnd() - .5) * 6).toFixed(1)}cqw;--dy:${(-1 - rnd() * 4).toFixed(1)}cqw;--s:${(.7 + rnd() * .9).toFixed(2)};animation-delay:${Math.round(rnd() * 90)}ms`), 1300);
  for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, d = 3 + rnd() * 7; put(mk('spark', `${pct(x, y)};--dx:${(Math.cos(a) * d).toFixed(1)}cqw;--dy:${(Math.sin(a) * d).toFixed(1)}cqw`), 900); }
}
// Iceman: frost swells out from his hands, then the ice bursts into flying shards.
function frost() {
  if (fx() === 'off') return;
  put(mk('frostglow', pct(1160, 580)), 1200);
}
// Screen shake with a brief freeze of everything moving, for the big hits (Full only).
function slam() {
  if (fx() !== 'full' || !scene) return;
  const f = scene.querySelector('.hframe'); f.classList.remove('hshake', 'hshake2'); void f.offsetWidth; f.classList.add('hshake2');
  later(() => f.classList.remove('hshake2'), 360); later(() => { scene.classList.add('hstop'); later(() => scene?.classList.remove('hstop'), 90); }, 110);
}
// The robot's stomp: two rings ripple out along the ground with dust, and the screen jolts. Part of the group move.
function stomp() {
  if (fx() === 'off' || !scene) return;
  for (let k = 0; k < 2; k++) put(mk('ring', `${pct(1930, 1090)};animation-delay:${k * 160}ms`), 1300);
  for (let k = 0; k < 8; k++) put(mk('smoke dust', `${pct(1930 + (rnd() - .5) * 520, 1090 + (rnd() - .5) * 60)};--dx:${((rnd() - .5) * 4).toFixed(1)}cqw;--dy:${(-2 - rnd() * 3).toFixed(1)}cqw;--s:${(.6 + rnd() * .7).toFixed(2)};animation-delay:${Math.round(rnd() * 150)}ms`), 1400);
  const rc = scene.querySelector('.hreactor'); if (rc) { rc.classList.add('hot'); later(() => rc.classList.remove('hot'), 700); }
  scene.querySelectorAll('.ly-mist, .ly-mist2').forEach((m) => { m.classList.remove('surge'); void m.offsetWidth; m.classList.add('surge'); later(() => m.classList.remove('surge'), 1700); }); // the mist surges up
  scene.querySelectorAll('.ly-ll, .ly-lr').forEach((m) => { m.classList.remove('flare'); void m.offsetWidth; m.classList.add('flare'); later(() => m.classList.remove('flare'), 1700); }); // and the far robots' lights flare
  slam(); thump();
}

// A ring of comic halftone dots swells out from the hero's power (Lite and Full).
const RING = { cyclops: [1560, 330, '#ff3b30'], rogue: [400, 140, '#ffc928'], nightcrawler: [1680, 320, '#b57bff'], iceman: [1160, 580, '#58d6ff'], wolverine: [1330, 1130, '#e8e8f0'] };
function burstRing(name) { const r = RING[name]; if (!r || !scene) return; put(mk('hring', `${pct(r[0], r[1])};--c:${r[2]}`), 900); }
// Iceman: shards fly off the end of the ice.
function shatter() {
  if (fx() === 'off' || !scene) return;
  for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, d = 4 + rnd() * 8; put(mk('shard', `${pct(1500 + rnd() * 500, 640 + rnd() * 150)};--dx:${(Math.cos(a) * d).toFixed(1)}cqw;--dy:${(Math.sin(a) * d + 2).toFixed(1)}cqw;--r:${Math.round(rnd() * 540 - 270)}deg;--sz:${(1.6 + rnd() * 2.2).toFixed(1)}cqw`), 1000); }
}
// Cyclops's beam lands on the robot and its wiring arcs and crackles: one bright pulse, then softer flickers (Full only).
function bolts() {
  if (fx() !== 'full' || !scene) return;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 2560 1440'); svg.setAttribute('class', 'fxb bolts');
  const jag = (x1, y1, x2, y2, amp, depth) => { if (!depth) return [[x2, y2]]; const mx = (x1 + x2) / 2 + (rnd() - .5) * amp, my = (y1 + y2) / 2 + (rnd() - .5) * amp; return [...jag(x1, y1, mx, my, amp / 2, depth - 1), ...jag(mx, my, x2, y2, amp / 2, depth - 1)]; };
  for (const [x1, y1, x2, y2] of [[1960, 300, 2330, 700], [2100, 120, 2330, 620], [1920, 620, 2330, 1000]]) {
    const d = 'M' + x1 + ',' + y1 + jag(x1, y1, x2, y2, 90, 5).map(([x, y]) => ' L' + Math.round(x) + ',' + Math.round(y)).join('');
    for (const cls of ['w', 't']) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.append(p); }
  }
  scene.querySelectorAll('.fxb.bolts').forEach((o) => o.remove()); put(svg, 800);
}
// Rogue: golden light streams out of the ice into her fist. Start points are sampled once from the ice picture.
let drainPts = null, drainC = null, drainRaf = 0, streams = [];
function loadDrain() {
  if (drainPts) return; drainPts = [];
  const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 640, 360); const d = g.getImageData(0, 0, 640, 360).data, pts = [];
    for (let y = 0; y < 360; y += 3) for (let x = 0; x < 640; x += 3) if (d[(y * 640 + x) * 4 + 3] > 128) pts.push([x * 2, y * 2]); drainPts = pts; };
  im.src = '/theme/heroes/iceman.png';
}
function drain() {
  if (fx() === 'off' || !drainC || !drainPts?.length) return;
  const tx = 370, ty = 245;
  for (let k = 0; k < 45; k++) { const [x, y] = drainPts[(rnd() * drainPts.length) | 0], mx = (x + tx) / 2, my = (y + ty) / 2, off = (rnd() - .5) * 240; streams.push({ x, y, cx: mx + off * .5, cy: my - Math.abs(off), tx, ty, delay: rnd() * .35, dur: .6 + rnd() * .4, age: 0 }); }
  if (drainRaf) return; let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(.05, (now - last) / 1000); last = now; const c = drainC?.getContext('2d'); if (!c) { drainRaf = 0; return; }
    c.clearRect(0, 0, 1280, 720); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    streams = streams.filter((q) => (q.age += dt) < q.delay + q.dur);
    const at = (q, t) => { const u = 1 - t; return [u * u * q.x + 2 * u * t * q.cx + t * t * q.tx, u * u * q.y + 2 * u * t * q.cy + t * t * q.ty]; };
    for (const q of streams) { const t = (q.age - q.delay) / q.dur; if (t < 0) continue; const [x, y] = at(q, t), [x0, y0] = at(q, Math.max(0, t - .12)), a = Math.sin(Math.min(1, t) * Math.PI);
      c.strokeStyle = `rgba(255,${Math.round(190 + 40 * t)},${Math.round(40 + 120 * t)},${(.9 * a).toFixed(2)})`; c.lineWidth = 3; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x, y); c.stroke(); }
    if (streams.length) { const g = c.createRadialGradient(tx, ty, 0, tx, ty, 46); g.addColorStop(0, 'rgba(255,230,140,.8)'); g.addColorStop(1, 'rgba(255,200,40,0)'); c.fillStyle = g; c.fillRect(tx - 46, ty - 46, 92, 92); }
    drainRaf = streams.length ? requestAnimationFrame(tick) : 0; if (!streams.length) c.clearRect(0, 0, 1280, 720);
  }; drainRaf = requestAnimationFrame(tick);
}
// Embers drift up from the rubble all the time (fewer on a phone, none in Off, paused while the tab is hidden); the hero whose turn it is also throws a few sparks.
let embers = null, emb = [], embRaf = 0, embIv = 0;
const HAND = { rogue: [370, 245], iceman: [580, 285], nightcrawler: [840, 150], wolverine: [860, 485] };
const embTarget = () => { const m = fx(); return m === 'off' ? 0 : Math.round((m === 'full' ? 60 : 22) / (innerWidth < 700 ? 2 : 1)); };
function embTick(now) {
  embRaf = 0; const c = embers?.getContext('2d'); if (!c || document.hidden) return;
  const dt = Math.min(.05, (now - (embTick.last || now)) / 1000); embTick.last = now;
  const want = embTarget(), amb = emb.filter((q) => q.amb).length;
  if (amb < want && rnd() < .4) emb.push({ amb: 1, x: rnd() * 1280, y: 600 + rnd() * 140, vx: (rnd() - .5) * 18, vy: -(18 + rnd() * 40), r: .8 + rnd() * 1.6, life: 4 + rnd() * 4, age: 0, ph: rnd() * 6.28 });
  c.clearRect(0, 0, 1280, 720); c.globalCompositeOperation = 'lighter';
  emb = emb.filter((q) => (q.age += dt) < q.life && !(q.amb && amb > want + 2 && rnd() < .05));
  for (const q of emb) { q.x += (q.vx + (q.amb ? Math.sin(q.age * 1.6 + q.ph) * 12 : 0)) * dt; q.y += q.vy * dt; if (!q.amb) q.vy += 260 * dt; const f = 1 - q.age / q.life, a = q.amb ? f * (.55 + .35 * Math.sin(q.age * 7 + q.ph)) : f;
    c.fillStyle = `rgba(255,${Math.round(120 + 90 * f)},${Math.round(40 + 40 * f)},${Math.max(0, a).toFixed(2)})`; c.beginPath(); c.arc(q.x, q.y, q.r * (q.amb ? 1 : f + .4), 0, 6.283); c.fill(); }
  if (emb.length || want) embRaf = requestAnimationFrame(embTick);
}
function emberKick() { if (!embRaf && embers && !document.hidden && (embTarget() || emb.length)) { embTick.last = 0; embRaf = requestAnimationFrame(embTick); } }
function emberBurst(name) {
  const h = HAND[name]; if (fx() !== 'full' || !h || !embers) return;
  for (let k = 0; k < 12; k++) { const a = rnd() * 6.283, v = 60 + rnd() * 160; emb.push({ x: h[0], y: h[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, r: 1.2 + rnd() * 1.4, life: .5 + rnd() * .5, age: 0 }); }
  emberKick();
}
// Typing as a power charge-up: a ring around the send button fills as you type, in the colour of the hero who goes next, and bursts when you send.
let ring = null;
const nextColor = () => { const st = turn % (NAMES.length + 1); return st === NAMES.length ? '#ffffff' : POP[NAMES[st]][1]; };
function ringPlace() {
  const b = document.querySelector('.composer .send'); if (!ring || !b) return false;
  const r = b.getBoundingClientRect(), z = Math.max(r.width, r.height) + 16, st = ring.style;
  st.left = r.left + r.width / 2 + 'px'; st.top = r.top + r.height / 2 + 'px'; st.width = st.height = z + 'px'; return true;
}
const onType = (e) => {
  if (!ring || fx() === 'off' || !e.target.closest?.('form.composer')) return;
  const len = (e.target.value || '').length; if (!len || !ringPlace()) { ring.classList.remove('on'); return; }
  ring.style.setProperty('--charge', Math.min(100, len * 2)); ring.style.setProperty('--c', nextColor()); ring.classList.add('on');
};
const onSend = (e) => {
  if (!ring || !ring.classList.contains('on')) return;
  if (e.type === 'keydown' ? !(e.key === 'Enter' && !e.shiftKey && e.target.closest?.('form.composer')) : !e.target.matches?.('form.composer')) return;
  ring.classList.remove('on'); ring.classList.add('go'); const c = ring.style.getPropertyValue('--c'), r = ring.getBoundingClientRect();
  if (fx() === 'full') for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283 + rnd() * .4, d = 34 + rnd() * 30, i = document.createElement('i'); i.className = 'hcdot'; i.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;--c:${c};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`; document.body.append(i); setTimeout(() => i.remove(), 650); }
  setTimeout(() => { ring?.classList.remove('go'); ring?.style.setProperty('--charge', 0); }, 480);
};

// Layer 5. Speed lines radiate from the middle of the picture when a message lands (Full only).
function speedLines() {
  if (fx() !== 'full' || !scene) return;
  const d = document.createElement('div'); d.className = 'hspeed'; d.style.setProperty('--rot', Math.round(rnd() * 60) + 'deg'); scene.append(d); later(() => d.remove(), 500);
}
// Ink wobble: headings and the newest caption boxes shimmer like hand-inked lines. One shared SVG filter whose noise pattern changes ~8 times a second.
// Desktop only (hover-capable screens): Safari on phones is unreliable with animated SVG filters, and it pauses while the tab is hidden.
let boilSvg = null, boilIv = 0, boilSeed = 1;
function boilStart() {
  if (boilSvg || !matchMedia('(hover: hover)').matches) return;
  boilSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); boilSvg.setAttribute('width', '0'); boilSvg.setAttribute('height', '0'); boilSvg.setAttribute('aria-hidden', 'true'); boilSvg.style.position = 'absolute';
  boilSvg.innerHTML = '<filter id="hhaze"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves="1" seed="3" result="t"><animate attributeName="baseFrequency" dur="7s" values="0.012 0.03;0.012 0.05;0.012 0.03" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" in2="t" scale="7"/></filter><filter id="hboil" x="-2%" y="-5%" width="104%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="1"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>';
  document.body.append(boilSvg); document.body.dataset.hdesk = '1'; const t = boilSvg.querySelector('feTurbulence');
  boilIv = setInterval(() => { if (document.hidden || fx() !== 'full') { document.body.removeAttribute('data-hboil'); return; } document.body.dataset.hboil = '1'; boilSeed = boilSeed % 6 + 1; t.setAttribute('seed', boilSeed); }, 125);
}
// Parallax: the blurred backdrop, the picture and the embers shift by different amounts as the mouse moves (or a phone tilts, where it needs no permission). Full only.
let pTX = 0, pTY = 0, pX = 0, pY = 0, pRaf = 0;
function pTick() {
  pRaf = 0; if (!scene) return; const on = fx() === 'full', tx = on ? pTX : 0, ty = on ? pTY : 0;
  pX += (tx - pX) * .08; pY += (ty - pY) * .08; scene.style.setProperty('--px', pX.toFixed(3)); scene.style.setProperty('--py', pY.toFixed(3));
  if (Math.abs(tx - pX) > .002 || Math.abs(ty - pY) > .002) pRaf = requestAnimationFrame(pTick);
}
const pKick = () => { if (!pRaf) pRaf = requestAnimationFrame(pTick); };
const onMove = (e) => { pTX = (e.clientX / innerWidth - .5) * 2; pTY = (e.clientY / innerHeight - .5) * 2; pKick(); };
const onTilt = (e) => { if (e.gamma == null) return; pTX = Math.max(-1, Math.min(1, e.gamma / 25)); pTY = Math.max(-1, Math.min(1, (e.beta - 45) / 25)); pKick(); };
// Danger Room scan: switching rooms sweeps a band of glowing grid lines across the screen (Full only).
export function scan() {
  if (fx() !== 'full') return;
  const d = document.createElement('div'); d.className = 'hscan'; d.setAttribute('aria-hidden', 'true'); document.body.append(d); setTimeout(() => d.remove(), 900);
}

// Layer 6: sound, all made on the spot with the browser's audio (no files). Browsers keep audio locked until you click or press a key, so the first one unlocks it.
let ac = null, master = null, rumble = null;
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const sndOk = () => fx() !== 'off' && lsGet('muted', '0') !== '1' && lsGet('hsfx', 'on') !== 'off'; // the speaker button, the Off setting and the Heroes sound box all silence it
const PAN = { cyclops: .6, rogue: -.7, iceman: -.15, nightcrawler: .3, wolverine: .35 }; // each hero's sound comes from the side of the picture they stand on
function audioUnlock() {
  try {
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); master = ac.createGain(); master.gain.value = .5; master.connect(ac.destination); }
    loadSamples();
    if (ac.state !== 'running') ac.resume().then(rumbleSync).catch(() => {}); else rumbleSync();
  } catch { /* no audio here */ }
}
function nbuf() { if (!ac._nb) { const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; ac._nb = b; } return ac._nb; }
function voice(pan, vol) { const g = ac.createGain(); g.gain.value = vol; if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); } else g.connect(master); return g; }
function env(g, t, dur, vol) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + dur); }
function osc(out, type, f0, f1, t, dur, vol) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur); env(g, t, dur, vol); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .03); }
function nz(out, type, f0, f1, t, dur, vol, q = 1) { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nbuf(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, dur, vol); s.connect(f); f.connect(g); g.connect(out); s.start(t, rnd() * .5); s.stop(t + dur + .03); }
// Only Nightcrawler's bamf is made in the browser (it is the one that was kept). The other heroes play recorded clips from /sfx/h-<name>.mp3
// (cyclops, rogue, iceman, wolverine, stomp); a clip that is not there yet is simply silent.
const SAMPLES = ['cyclops', 'rogue', 'iceman', 'wolverine', 'stomp'], bufs = {};
function loadSamples() { if (!ac) return; for (const n of SAMPLES) if (!(n in bufs)) { bufs[n] = null; fetch(`/sfx/h-${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then((d) => ac.decodeAudioData(d)).then((b) => { bufs[n] = b; }).catch(() => {}); } }
function sample(n, vol, pan) { const b = bufs[n]; if (!b) return; const src = ac.createBufferSource(); src.buffer = b; const o = voice(pan, vol); src.connect(o); src.start(ac.currentTime + .01); }
function sfx(name, vol = 1) {
  if (!ac || ac.state !== 'running' || !sndOk()) return;
  if (name !== 'nightcrawler') { sample(name, vol, PAN[name] ?? 0); return; }
  const t = ac.currentTime + .01, o = voice(PAN.nightcrawler, vol);
  osc(o, 'sine', 95, 40, t, .28, .85); nz(o, 'bandpass', 2200, 300, t + .02, .35, .35, 1.2);
}
const thump = () => { if (ac && ac.state === 'running' && sndOk()) sample('stomp', 1, .6); };
// An optional, very quiet low rumble under the scene (off unless switched on in the Themes window).
// Background music: one quiet looping track. It starts once the browser has allowed audio (after your first click or key) and stops with the speaker button, the Off setting or its own box.
let mus = null;
function musicSync() {
  const want = !!ac && ac.state === 'running' && sndOk() && lsGet('hmusic', 'on') !== 'off';
  if (want) { if (!mus) { mus = new Audio('/sfx/h-music.mp3'); mus.loop = true; mus.volume = 0; } if (mus.paused) mus.play().catch(() => {}); const g = () => { if (!mus || mus.paused) return; mus.volume = Math.min(.07, mus.volume + .01); if (mus.volume < .07) setTimeout(g, 150); }; g(); }
  else if (mus && !mus.paused) { mus.pause(); mus.volume = 0; }
}
function rumbleSync() {
  musicSync();
  if (!ac) return; const want = ac.state === 'running' && sndOk() && lsGet('hrumble', 'off') === 'on';
  if (want && !rumble) { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain(); s.buffer = nbuf(); s.loop = true; f.type = 'lowpass'; f.frequency.value = 140; g.gain.value = .0001; l.frequency.value = .15; lg.gain.value = 60; l.connect(lg); lg.connect(f.frequency); s.connect(f); f.connect(g); g.connect(master); g.gain.setTargetAtTime(.22, ac.currentTime, 1.5); s.start(); l.start(); rumble = { s, l, g }; }
  else if (!want && rumble) { const r = rumble; rumble = null; r.g.gain.setTargetAtTime(.0001, ac.currentTime, .4); setTimeout(() => { try { r.s.stop(); r.l.stop(); } catch { /* already stopped */ } }, 1500); }
}

// Sound-effect word on a starburst, near the hero whose turn it is. It floats above the page (not behind the panels) and is sized from the picture.
function popWord(name) {
  const [word, col, x, y, tilt] = POP[name], r = scene.querySelector('.hframe').getBoundingClientRect();
  const el = document.createElement('div'); el.className = 'hpop'; el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `left:${r.left + r.width * x / 2560}px;top:${r.top + r.height * y / 1440}px;--c:${col};--t:${tilt}deg;--w:${r.width}px`;
  const b = document.createElement('i'); b.style.clipPath = BURST; const t = document.createElement('span'); t.textContent = word; el.append(b, t); document.body.append(el);
  setTimeout(() => el.remove(), 1100);
}
// Cyclops: a muzzle flash at the visor, a small jolt, and sparks where the beam lands.
function beamHit() {
  const m = fx(); if (m === 'off') return;
  const frame = scene.querySelector('.hframe');
  if (m === 'full') { flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
  if (m === 'full') { clearTimeout(shakeT); frame.classList.remove('hshake'); void frame.offsetWidth; frame.classList.add('hshake'); shakeT = setTimeout(() => frame.classList.remove('hshake'), 200); }
  setTimeout(() => {
    if (!sparks) return;
    for (let k = 0, n = m === 'full' ? 44 : 14; k < n; k++) { const a = Math.PI + (Math.random() - 0.5) * 2.6, v = 140 + Math.random() * 380; parts.push({ x: 1095, y: 280, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0.35 + Math.random() * 0.4, age: 0 }); }
    if (!raf) { let last = performance.now(); const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; const c = sparks?.getContext('2d'); if (!c) { raf = 0; return; }
      c.clearRect(0, 0, 1280, 720); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      parts = parts.filter((q) => (q.age += dt) < q.life);
      for (const q of parts) { q.vy += 700 * dt; const x0 = q.x, y0 = q.y; q.x += q.vx * dt; q.y += q.vy * dt; const f = 1 - q.age / q.life;
        c.strokeStyle = `rgba(255,${Math.round(90 + 150 * f)},${Math.round(60 * f)},${f})`; c.lineWidth = 2 + 2 * f; c.beginPath(); c.moveTo(x0, y0); c.lineTo(q.x, q.y); c.stroke(); }
      raf = parts.length ? requestAnimationFrame(tick) : 0; if (!parts.length) c.clearRect(0, 0, 1280, 720);
    }; raf = requestAnimationFrame(tick); }
  }, 140);
}
