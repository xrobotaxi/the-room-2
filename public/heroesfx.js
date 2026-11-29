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
  cy = frame.querySelector('.pw-cyclops');
  // Colour bloom: each power opens outward from where it starts (percent of the picture) instead of simply fading in.
  const ORIGIN = { cyclops: [50.2, 30.8], iceman: [45, 38.3], nightcrawler: [65.6, 27.5], rogue: [3.75, 58.9] };
  for (const [n, [ox, oy]] of Object.entries(ORIGIN)) { const el = frame.querySelector('.pw-' + n); el.style.setProperty('--ox', ox + '%'); el.style.setProperty('--oy', oy + '%'); }
  { const r = frame.querySelector('.pw-rogue'), r2 = r.cloneNode(); r2.style.setProperty('--ox', '29.3%'); r2.style.setProperty('--oy', '33.8%'); r.after(r2); } // Rogue has two fists
  // The sound-effect word that pops next to each hero, and the sparks where Cyclops's beam lands.
  frame.style.containerType = 'inline-size';
  sparks = document.createElement('canvas'); sparks.className = 'sparks'; sparks.width = 1280; sparks.height = 720; frame.append(sparks);
  flash = document.createElement('div'); flash.className = 'muzzle'; frame.append(flash);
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
}
export function stop() {
  timers.forEach(clearTimeout); timers = []; extra.forEach(clearTimeout); extra = [];
  scene?.remove(); scene = null; base = null; cy = null; sparks = null; flash = null; parts = []; cancelAnimationFrame(raf); turn = 0;
}
let extra = [];
const later = (fn, ms) => { const t = setTimeout(fn, ms); extra.push(t); return t; };
const fx = () => document.body.dataset.hfx || 'full'; // the owner's effects setting: off, lite or full
// Every message sets off the next hero in the loop: Cyclops, Rogue, Nightcrawler, Iceman, Wolverine, then all five together, then Cyclops again.
export function speak() {
  if (!scene) return;
  const step = turn++ % (NAMES.length + 1), all = step === NAMES.length;
  if (all) { NAMES.forEach((n) => run(n, false)); later(stomp, 250); } else run(NAMES[step], true);
}
function run(name, solo) {
  const i = NAMES.indexOf(name), els = [...scene.querySelectorAll('.pw-' + name)]; if (!els.length) return;
  const eyes = [...scene.querySelectorAll('.eye-' + name)];
  if (fx() !== 'off') popWord(name);
  if (name === 'cyclops') beamHit();
  clearTimeout(timers[i]);
  const fire = (ms, after) => { els.forEach((el) => { el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }); timers[i] = setTimeout(() => { els.forEach((el) => el.classList.remove('on')); after?.(); }, ms); };
  if (name === 'nightcrawler') {
    // His eyes flicker yellow, and only then does he vanish in a puff of smoke. (In the group move he stays put so everyone is in the picture.)
    eyes.forEach((e) => { e.classList.remove('flick'); void e.offsetWidth; e.classList.add('flick'); });
    if (!solo) { timers[i] = setTimeout(() => eyes.forEach((e) => e.classList.remove('flick')), 600); fire(1500); return; }
    timers[i] = setTimeout(() => {
      eyes.forEach((e) => e.classList.remove('flick'));
      base.src = '/theme/heroes/idle-nc-off.webp'; cy.src = '/theme/heroes/cyclops.png'; puff(1680, 320);
      fire(1200, () => { base.src = '/theme/heroes/idle.webp'; cy.src = '/theme/heroes/cyclops-behind.png'; puff(1680, 320); });
    }, 600);
  } else if (name === 'wolverine') {
    // Eyes burn white, claws slide out slowly and then snap the rest of the way.
    eyes.forEach((e) => { e.classList.remove('glow'); void e.offsetWidth; e.classList.add('glow'); });
    fire(2400, () => eyes.forEach((e) => e.classList.remove('glow')));
    later(slash, 1300);
  } else { fire(solo ? 1200 : 1500); if (name === 'iceman') frost(); }
}


// Layer 3 effects. Each is a short-lived element inside the picture, sized in the picture's own units, and gone when it ends. Off skips them all.
const rnd = Math.random, pct = (x, y) => `left:${(x / 25.6).toFixed(2)}%;top:${(y / 14.4).toFixed(2)}%`;
function mk(cls, css) { const d = document.createElement('div'); d.className = 'fxb ' + cls; if (css) d.style.cssText = css; return d; }
function put(el, ms) { const f = scene?.querySelector('.hframe'); if (!f) return; f.append(el); later(() => el.remove(), ms); }
// Nightcrawler: a cloud of dark smoke with purple sparks, where he leaves and where he comes back.
function puff(x, y) {
  if (fx() === 'off') return;
  for (let k = 0; k < 9; k++) put(mk('smoke', `${pct(x + (rnd() - .5) * 160, y + (rnd() - .5) * 220)};--dx:${((rnd() - .5) * 6).toFixed(1)}cqw;--dy:${(-1 - rnd() * 4).toFixed(1)}cqw;--s:${(.7 + rnd() * .9).toFixed(2)};animation-delay:${Math.round(rnd() * 90)}ms`), 1300);
  for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, d = 3 + rnd() * 7; put(mk('spark', `${pct(x, y)};--dx:${(Math.cos(a) * d).toFixed(1)}cqw;--dy:${(Math.sin(a) * d).toFixed(1)}cqw`), 900); }
}
// Iceman: frost swells out from his hands and little ice stars twinkle across the area his power covers.
function frost() {
  if (fx() === 'off') return;
  put(mk('frostglow', pct(1160, 580)), 1200);
  for (let k = 0; k < 16; k++) put(mk('star', `${pct(1160 + rnd() * 900, 560 + rnd() * 330)};--sz:${(.8 + rnd() * 1.2).toFixed(1)}cqw;animation-delay:${Math.round(rnd() * 600)}ms`), 1500);
}
// Wolverine: three fast cuts with a steel glint; the scratches fade over about 8 seconds.
function slash() {
  if (fx() === 'off' || !scene) return;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 2560 1440'); svg.setAttribute('class', 'fxb slash');
  [[1700, 1010, 2330, 620], [1740, 1060, 2370, 670], [1780, 1110, 2410, 720]].forEach(([a, b, c, d], k) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${a},${b} L${c},${d}`); p.setAttribute('pathLength', '1'); p.style.animationDelay = k * 45 + 'ms'; svg.append(p); });
  scene.querySelectorAll('.fxb.slash').forEach((o) => o.remove()); put(svg, 8700); later(() => put(mk('glint', pct(2330, 620)), 600), 120);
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
  slam();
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
