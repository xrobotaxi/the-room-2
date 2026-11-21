// Haunted Hours: a Ouija planchette writes a new message into the chat, one letter at a time.
//
// How it stays safe: the real message is already in the page the moment it arrives (nothing is delayed, screen readers read it,
// layout never moves). While the spirit works, the real text is only made see-through, and a decorative layer on top (hidden from
// screen readers, ignores the mouse) shows each letter being fetched and dragged to the exact spot where the real letter sits.
// When the planchette fades, the layer is removed and the real text is simply there.
//
// Ending early is always safe: tap anywhere, press Escape, resize, leave the room, or hit the safety timer.

let gsapReady = null;
export function preload() {
  if (window.gsap) return Promise.resolve(window.gsap);
  return (gsapReady ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/gsap.min.js'; s.async = true;
    s.onload = () => resolve(window.gsap); s.onerror = () => { gsapReady = null; reject(new Error('gsap')); };
    document.head.append(s);
  }));
}

const MAX_CHARS = 400;   // longer messages just appear: no one wants to wait for an essay
const MAX_WALK = 45;     // the planchette fetches at most this many letters; the rest gather in quickly behind it
const MAX_SECONDS = 5;   // the walk never takes longer than this, however long the message is
const MAX_AT_ONCE = 2;   // a third message arriving mid-spell simply appears

const running = new Set();
let ids = 0;
let listening = false;

function onSkip(e) { if (e.type === 'keydown' && e.key !== 'Escape') return; endAll(); }
function listen(on) {
  if (on === listening) return; listening = on;
  const f = on ? 'addEventListener' : 'removeEventListener';
  document[f]('pointerdown', onSkip, true); document[f]('keydown', onSkip, true); window[f]('resize', endAll);
}
export function endAll() { for (const job of [...running]) job.end(); }

function planchette(id, w) {
  const ns = 'http://www.w3.org/2000/svg';
  const holder = document.createElement('div');
  holder.innerHTML = `<svg class="ouija-pl" xmlns="${ns}" viewBox="0 0 100 124" width="${w}" height="${Math.round(w * 1.24)}" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="w${id}" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#7a4f2c"/><stop offset=".5" stop-color="#422716"/><stop offset="1" stop-color="#1b0f09"/></linearGradient>
    <radialGradient id="g${id}" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#dff3ef" stop-opacity=".16"/><stop offset=".55" stop-color="#7fa5a2" stop-opacity=".05"/><stop offset="1" stop-color="#07100f" stop-opacity=".22"/></radialGradient>
    <linearGradient id="b${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3b765"/><stop offset=".5" stop-color="#8a5f23"/><stop offset="1" stop-color="#d5a24e"/></linearGradient>
    <mask id="m${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="124"><rect width="100" height="124" fill="#fff"/><circle cx="50" cy="70" r="22" fill="#000"/></mask>
  </defs>
  <ellipse cx="52" cy="116" rx="36" ry="6" fill="#000" opacity=".45"/>
  <g mask="url(#m${id})"><path d="M50 121C29 105 5 82 7 47C9 19 35 7 50 25C65 7 91 19 93 47C95 82 71 105 50 121Z" fill="url(#w${id})" stroke="#0c0604" stroke-width="2"/>
  <path d="M50 114C33 100 14 80 15 49C16 27 36 17 50 31" fill="none" stroke="#a87445" stroke-opacity=".28" stroke-width="1.4"/>
  <g fill="none" stroke="#0c0604" stroke-opacity=".45" stroke-width="1"><path d="M22 40C40 46 60 38 80 44"/><path d="M20 55C42 62 62 52 82 60"/><path d="M28 92C44 84 58 90 72 84"/></g>
  <g fill="#c4302f" fill-opacity=".75"><circle cx="20" cy="30" r="2.2"/><circle cx="80" cy="30" r="2.2"/><circle cx="50" cy="104" r="2.2"/></g></g>
  <circle cx="50" cy="70" r="24" fill="none" stroke="url(#b${id})" stroke-width="5"/>
  <circle class="ouija-glow" cx="50" cy="70" r="21.5" fill="#ffb347" opacity=".06"/>
  <circle cx="50" cy="70" r="21.5" fill="url(#g${id})"/>
  <path d="M36 60C40 53 49 50 56 52" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2.4" stroke-linecap="round"/>
  
</svg>`;
  return holder.firstElementChild;
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Every visible character of the message with its exact place on screen.
function measure(text, base) {
  const out = [], fonts = new Map();
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const par = n.parentElement;
    if (!par || par.closest('script,style')) continue;
    let f = fonts.get(par);
    if (!f) { const cs = getComputedStyle(par); f = { font: cs.font, color: cs.color, ls: cs.letterSpacing, tt: cs.textTransform }; fonts.set(par, f); }
    const s = n.nodeValue;
    for (let i = 0; i < s.length; i++) {
      if (/\s/.test(s[i])) continue;
      range.setStart(n, i); range.setEnd(n, i + 1);
      const r = range.getClientRects()[0];
      if (!r || !r.width || !r.height) continue;
      out.push({ ch: f.tt === 'uppercase' ? s[i].toUpperCase() : s[i], x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, f });
      if (out.length > MAX_CHARS) return out;
    }
  }
  return out;
}

// Returns when the message is on its way; the promise resolves once the real text is back in charge.
export async function ouija(el) {
  const text = el.querySelector('.text');
  const release = () => { text?.classList.remove('ouija-hide'); };
  if (!text) return;
  let gsap;
  try { gsap = await Promise.race([preload(), new Promise((_, no) => setTimeout(no, 4000))]); } catch { return release(); }
  if (!el.isConnected || running.size >= MAX_AT_ONCE || document.hidden || text.querySelector('svg,img,canvas,pre,video')) return release();
  await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 400); }); // let the fonts and layout settle so the letters land exactly
  if (!el.isConnected) return release();

  const base = el.getBoundingClientRect();
  const chars = measure(text, base);
  if (!chars.length || chars.length > MAX_CHARS) return release();

  const id = ++ids, small = window.innerWidth < 640;
  const layer = document.createElement('div'); layer.className = 'ouija-layer'; layer.setAttribute('aria-hidden', 'true');
  const pl = planchette(id, small ? 34 : 46);
  // The window of the planchette is the reading point: its centre sits at (50%, 56.5%) of the drawing.
  gsap.set(pl, { xPercent: -50, yPercent: -56.5, opacity: 0, scale: 0.7, transformOrigin: '50% 56%' });
  const letters = chars.map((c) => {
    const s = document.createElement('span'); s.className = 'ouija-ch'; s.textContent = c.ch;
    s.style.font = c.f.font; if (c.f.ls && c.f.ls !== 'normal') s.style.letterSpacing = c.f.ls;
    s.style.lineHeight = c.h + 'px'; s.style.left = c.x + 'px'; s.style.top = c.y + 'px'; s.style.color = c.f.color;
    gsap.set(s, { opacity: 0 }); layer.append(s); return s;
  });
  layer.append(pl); el.append(layer);

  // Where the spirit may roam: this message, a little above and below, and never outside the chat list.
  const list = el.closest('.list') || el.parentElement, lr = list.getBoundingClientRect();
  const reg = {
    x0: Math.max(base.width * 0.02, lr.left - base.left + 24), x1: Math.min(base.width * 0.98, lr.right - base.left - 24),
    y0: Math.max(-26, lr.top - base.top + 20), y1: Math.min(base.height + 10, lr.bottom - base.top - 20),
  };
  if (reg.y1 < reg.y0 + 20) { reg.y0 = 0; reg.y1 = Math.max(base.height, 20); }
  const roam = () => ({ x: rand(reg.x0, reg.x1), y: rand(reg.y0, reg.y1) });

  const n = chars.length, walk = Math.min(n, MAX_WALK);
  const per = Math.min(0.4, Math.max(0.05, (MAX_SECONDS / walk - 0.1) / 1.17)); // seconds per walked letter (a trip, a drag and a landing add up to about 1.2 x this + 0.1)
  const cur = { x: base.width * 0.1, y: Math.max(0, reg.y0) };
  const sync = () => gsap.set(pl, { x: cur.x, y: cur.y });
  sync();

  const shake = gsap.to(pl, { keyframes: { '25%': { skewX: 1.4 }, '50%': { skewX: -1.2 }, '75%': { skewX: 0.9 }, '100%': { skewX: 0 } }, duration: 0.18, repeat: -1, ease: 'none' });
  const glow = pl.querySelector('.ouija-glow');
  const flick = gsap.to(glow, { opacity: 0.4, duration: 0.5, repeat: -1, yoyo: true, ease: 'sine.inOut' });

  let ghosts = 0, tl = null, safety = 0, over = false;
  const job = { end };
  running.add(job); listen(true);
  function end() {
    if (over) return; over = true;
    clearTimeout(safety); tl?.kill(); shake.kill(); flick.kill();
    gsap.killTweensOf([pl, cur, ...letters]);
    layer.remove(); release();
    running.delete(job); if (!running.size) listen(false);
  }

  const trail = (x, y, c) => {
    if (ghosts > 90) return;
    ghosts++;
    const g = document.createElement('span'); g.className = 'ouija-ch ouija-ghost'; g.textContent = c.ch;
    g.style.font = c.f.font; g.style.lineHeight = c.h + 'px'; g.style.left = (c.x + x) + 'px'; g.style.top = (c.y + y) + 'px';
    layer.insertBefore(g, pl);
    gsap.fromTo(g, { opacity: 0.5, scale: 1 }, { opacity: 0, scale: 1.5, duration: rand(0.3, 0.55), ease: 'power1.out', onComplete: () => { g.remove(); ghosts--; } });
  };

  tl = gsap.timeline({ onComplete: end, defaults: { overwrite: false } });
  tl.to(pl, { opacity: 1, scale: 1, duration: 0.55, ease: 'power2.out' }, 0.05);
  tl.to(pl, { rotation: rand(-70, 70), duration: 0.5, ease: 'sine.inOut' }, 0.05);

  // A bent route between two points: the spirit never goes in a straight line.
  const route = (to, dur, wild) => {
    const dx = to.x - cur.x, dy = to.y - cur.y, len = Math.hypot(dx, dy) || 1, bend = rand(-0.35, 0.35) * len * wild;
    const mid = { x: cur.x + dx * rand(0.35, 0.65) - (dy / len) * bend, y: cur.y + dy * rand(0.35, 0.65) + (dx / len) * bend };
    return [{ x: mid.x, y: mid.y, duration: dur * rand(0.4, 0.6), ease: pick(['power1.in', 'sine.in', 'power2.in']) },
      { x: to.x, y: to.y, duration: dur * rand(0.4, 0.6), ease: pick(['power3.out', 'power2.out', 'back.out(1.6)']) }];
  };

  for (let i = 0; i < walk; i++) {
    const c = chars[i], el_ = letters[i], T = { x: c.x + c.w / 2, y: c.y + c.h / 2 };
    let P = roam(); for (let k = 0; k < 3 && Math.hypot(P.x - T.x, P.y - T.y) < 50; k++) P = roam(); // fetch from somewhere else
    // 1. wander to where the letter hides
    const go = per * rand(0.35, 0.7);
    tl.to(cur, { keyframes: route(P, go, 1), onUpdate: sync }, '>');
    tl.to(pl, { rotation: '+=' + (Math.random() < 0.15 ? pick([-1, 1]) * rand(300, 420) : pick([-1, 1]) * rand(50, 170)), duration: go, ease: 'sine.inOut' }, '<'); // it turns to any angle, now and then a full spin
    if (Math.random() < 0.2) tl.to(pl, { x: '+=' + rand(-3, 3), y: '+=' + rand(-3, 3), duration: rand(0.1, 0.32), ease: 'rough({strength:2,points:8,randomize:true})' }, '>'); // a hesitation, trembling
    // 2. the letter wakes up under the glass
    tl.set(el_, { x: P.x - T.x, y: P.y - T.y, opacity: 0, scale: 1.8, filter: 'blur(5px)', color: '#ff5a4a', textShadow: '0 0 12px #c4302f' }, '>');
    tl.to(el_, { opacity: 1, scale: 1, filter: 'blur(0px)', duration: Math.min(0.14, per * 0.4), ease: 'power2.out' }, '<');
    // 3. dragged home, glued to the glass, leaving ghosts behind
    const carry = per * rand(0.45, 0.8);
    let last = { x: P.x, y: P.y };
    tl.to(cur, {
      keyframes: route(T, carry, 1.3),
      onUpdate: () => {
        if (!el.isConnected) return end();
        sync(); gsap.set(el_, { x: cur.x - T.x, y: cur.y - T.y });
        if (Math.hypot(cur.x - last.x, cur.y - last.y) > 16) { trail(cur.x - T.x, cur.y - T.y, c); last = { x: cur.x, y: cur.y }; }
      },
    }, '>');
    tl.to(pl, { rotation: '+=' + pick([-1, 1]) * rand(25, 130), duration: carry, ease: 'power1.inOut' }, '<');
    // 4. it lands (placed exactly, whatever the frame rate did to the drag): a flash, then it is just ink
    tl.set(el_, { x: 0, y: 0 }, '>');
    tl.to(el_, { scale: 1, color: c.f.color, textShadow: '0 0 0 rgba(0,0,0,0)', duration: 0.1, ease: 'power1.out' }, '>');
    tl.add(() => gsap.fromTo(pl, { scale: 1.06 }, { scale: 1, duration: 0.2, ease: 'power2.out', overwrite: 'auto' }), '<');
    if (Math.random() < 0.12) tl.to({}, { duration: rand(0.12, 0.4) }, '>'); // it stops, as if listening
  }
  // The rest of a long message: the planchette stops fetching and streaks along the text in reading order,
  // and each letter appears as it passes under the glass. It ends at the last letter.
  if (n > walk) {
    const rest = n - walk, sweep = { i: walk };
    let shown = walk;
    tl.to(sweep, {
      i: n - 1, duration: Math.min(1.6, 0.35 + rest * 0.012), ease: 'power1.inOut',
      onUpdate: () => {
        if (!el.isConnected) return end();
        const k = Math.min(n - 1, Math.round(sweep.i)), c = chars[k];
        for (; shown <= k; shown++) gsap.set(letters[shown], { opacity: 1, scale: 1, x: 0, y: 0, color: chars[shown].f.color });
        // glide toward the letter under the glass instead of jumping, so a line break reads as a swoop
        cur.x += (c.x + c.w / 2 - cur.x) * 0.4; cur.y += (c.y + c.h / 2 - cur.y) * 0.4;
        sync(); gsap.set(pl, { rotation: Math.sin(k * 0.9) * 7 });
      },
    }, '>');
    tl.to(cur, { x: chars[n - 1].x + chars[n - 1].w / 2, y: chars[n - 1].y + chars[n - 1].h / 2, duration: 0.18, ease: 'power2.out', onUpdate: sync }, '>');
  }
  // The spell ends: it rests on the last letter for a moment, barely trembling, then dissolves like smoke.
  const hold = 0.75, fade = 1.4, fx = { n: 0 };
  tl.to(pl, { x: '+=1.5', y: '-=1', duration: 0.06, repeat: Math.round(hold / 0.06), yoyo: true, ease: 'none' }, '>');
  tl.add(() => {
    if (over) return;
    const px = Number(gsap.getProperty(pl, 'x')), py = Number(gsap.getProperty(pl, 'y'));
    for (let k = 0; k < 13; k++) {
      const w = document.createElement('span'); w.className = 'ouija-smoke'; w.style.left = (px + rand(-22, 22)) + 'px'; w.style.top = (py + rand(-18, 18)) + 'px';
      const sz = rand(30, 58); w.style.width = w.style.height = sz + 'px'; w.style.marginLeft = w.style.marginTop = -sz / 2 + 'px';
      layer.append(w); // above the planchette: the black mist swallows it
      gsap.fromTo(w, { opacity: 0, scale: 0.5 }, { opacity: rand(0.75, 0.95), scale: rand(0.9, 1.15), duration: 0.45, ease: 'power1.out', delay: rand(0, 0.45),
        onComplete: () => gsap.to(w, { opacity: 0, x: rand(-34, 34), y: rand(-90, -40), scale: '+=0.35', duration: rand(1, 1.5), ease: 'power1.in', onComplete: () => w.remove() }) });
    }
  }, '>');
  tl.to(pl, { opacity: 0, duration: fade, ease: 'power2.in' }, '<0.15'); // it does not grow or spin: it just dissolves into the mist
  tl.to(fx, { n: 1, duration: 0.9 }, '>-0.2'); // lets the last wisps finish before the layer is removed

  safety = setTimeout(end, (MAX_SECONDS + 8) * 1000);
  return job;
}
