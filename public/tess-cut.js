// Tesseract Station: the opening cutscene. One continuous shot (hyperspace jump, the reveal that it was a reflection in the
// gold visor, the pull-back and orbit, and the settle into the gameplay view), made as a film clip and played over the game canvas.
// Its last frame is the game's own starting picture, so it fades straight into the live game with nothing jumping.
// Plays when a new game begins. Space, Enter, Escape or a tap skips it. The sound follows the room's sound switch.
// Full HD on big screens; a lighter 720p file on phones, small windows and data-saver connections.
const small = () => { try { return navigator.connection?.saveData || window.matchMedia('(pointer: coarse)').matches || Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1) < 1500; } catch { return false; } };
const src = () => (small() ? '/tess/intro-720.mp4' : '/tess/intro.mp4');
const END_AT = 15.95;     // by here the film has settled onto the game's exact start frame; the rest of the file is the music ringing out
const FADE_MS = 1100;
const SHORT_END = 2.3;   // the hyperspace part only: what a returning player sees on the way to the title screen
// Suit telemetry and the radio line, shown as text so the story reads with the sound off too. [from, to, text]
const SUIT = [[4.5, 9.2, 'SUIT ONLINE'], [5.1, 9.2, 'SEAL OK  ·  O2 100%'], [5.8, 9.2, 'STATION SIGNAL: NONE']];
const RADIO = [[5.6, 6.8, 'CONTROL: Jump complete.'], [6.9, 10.2, 'CONTROL: Tesseract Station has been dark for nine days.'], [10.3, 13.4, 'CONTROL: Find out why, and bring the signal home.']];
const SEEN_KEY = 'tess_cut_seen';

export const cutSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
let warm = null;
// Start fetching the film while the title screen is up, so it is ready when BEGIN is pressed.
export function preloadCut() {
  if (warm || typeof document === 'undefined') return;
  warm = document.createElement('video'); warm.preload = 'auto'; warm.muted = true; warm.playsInline = true; warm.src = src();
  try { warm.load(); } catch { /* the browser will fetch it on play */ }
}

// Resolves when the cutscene has handed over to the game (finished, skipped, or could not play).
// flash: the film opens out of a burst of light at the end of the cargo-door flight instead of fading in from the game.
// title: the game's title flies in during the orbit, so the film ends on the title screen.
// short: only the hyperspace jump, for a player who already has a saved game.
export function playCut({ cv, root, soundOn, flash, short, title }) {
  return new Promise((resolve) => {
    if (!root || !cv) return resolve('none');
    const v = warm || document.createElement('video'); warm = null;
    if (!v.src) v.src = src();
    v.playsInline = true; v.preload = 'auto'; v.controls = false; v.disablePictureInPicture = true; v.setAttribute('aria-label', 'Opening cutscene');
    v.muted = !(soundOn?.() ?? true);
    const wrap = document.createElement('div'); wrap.className = 'tessCut';
    wrap.style.cssText = 'position:absolute;z-index:6;overflow:hidden;background:#000;opacity:0;transition:opacity .35s ease;pointer-events:auto;cursor:pointer';
    // The burst of light covers the whole screen; the film itself sits exactly on the game picture, so the two are the same size.
    let burst = null; if (flash) { burst = document.createElement('div'); burst.style.cssText = 'position:absolute;inset:0;z-index:7;background:#dcefff;opacity:1;transition:opacity .7s ease;pointer-events:none'; wrap.style.transition = 'none'; wrap.style.opacity = '1'; }
    const noBurst = () => { if (burst) { const b = burst; burst = null; b.style.opacity = '0'; setTimeout(() => b.remove(), 750); } };
    v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block';
    const text = (css) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;pointer-events:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;' + css; wrap.append(d); return d; };
    const suit = text('left:4.5%;top:7%;color:#9fe8ff;font-size:1.3em;letter-spacing:.14em;line-height:1.9;text-shadow:0 0 8px rgba(80,200,255,.8);white-space:pre');
    const radio = text('left:8%;right:8%;bottom:9%;text-align:center;color:#fff;font-size:1.7em;letter-spacing:.03em;text-shadow:0 2px 6px #000,0 0 14px rgba(0,0,0,.9)');
    const skip = text('right:3%;bottom:4%;color:rgba(220,235,255,.75);font-size:1.1em;letter-spacing:.12em;text-shadow:0 1px 4px #000');
    skip.textContent = 'SPACE OR TAP TO SKIP';
    // The title, laid out where the title screen draws it (960x540 picture; 1em is 1% of the width), so the film dissolves onto it.
    let dim = null, tName = null, tSub = null, tLine = null, tGo = null;
    if (title) {
      dim = text('inset:0;background:rgb(1,3,10);opacity:0');
      tName = text('left:0;right:0;top:25.2%;text-align:center;color:#fff;font-weight:800;font-size:6.667em;line-height:1;text-shadow:0 0 .38em rgba(120,200,255,.8);opacity:0;transform-origin:50% 50%');
      tName.textContent = 'TESSERACT';
      tSub = text('left:0;right:0;top:38.1%;text-align:center;color:rgba(180,220,255,.9);font-weight:600;font-size:2.292em;line-height:1;opacity:0'); tSub.textContent = 'S T A T I O N';
      tLine = text('left:40.625%;width:18.75%;top:44.4%;height:.4%;background:rgba(255,190,110,.8);opacity:0;transform-origin:50% 50%');
      tGo = text('left:0;right:0;top:52.5%;text-align:center;color:#fff;font-weight:700;font-size:2.083em;line-height:1.632;margin-top:-.316em;opacity:0;white-space:pre'); // the menu rows, 34 picture pixels apart like the title screen
      (Array.isArray(title) ? title : ['BEGIN']).forEach((o, i) => { const r = document.createElement('div'); r.textContent = i ? o : '> ' + o + ' <'; if (i) r.style.color = 'rgba(180,210,240,.55)'; tGo.append(r); });
    }
    wrap.prepend(v);
    // Sit exactly over the game picture, whatever size the canvas is shown at.
    // The canvas letterboxes its 16:9 picture, so the film takes that same 16:9 area, not the whole window.
    const place = () => { const a = cv.getBoundingClientRect(), b = root.getBoundingClientRect(); const w = Math.min(a.width, a.height * 16 / 9), h = w * 9 / 16; wrap.style.left = (a.left - b.left + (a.width - w) / 2) + 'px'; wrap.style.top = (a.top - b.top + (a.height - h) / 2) + 'px'; wrap.style.width = w + 'px'; wrap.style.height = h + 'px'; wrap.style.fontSize = (w / 100) + 'px'; };
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    place(); root.append(wrap); if (burst) root.append(burst);
    let done = false, leaving = false, raf = 0, guard = 0;
    const finish = (why) => {
      if (done) return; done = true; noBurst();
      cancelAnimationFrame(raf); clearTimeout(guard); window.removeEventListener('resize', place); window.removeEventListener('keydown', onKey, true); wrap.removeEventListener('pointerdown', onTap);
      if (!short) { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage unavailable */ } }
      resolve(why);
    };
    // Fade the film away over the live game (the same picture), hand control back, and let the music ring out before the element goes.
    const leave = (why, fast) => {
      if (leaving) return; leaving = true;
      const ms = fast ? (why === 'short' ? 800 : 450) : FADE_MS;
      wrap.style.transition = `opacity ${ms}ms ease`; wrap.style.opacity = '0'; wrap.style.pointerEvents = 'none';
      if (fast) { const v0 = v.volume, t0 = performance.now(); const down = () => { const k = Math.min(1, (performance.now() - t0) / ms); try { v.volume = v0 * (1 - k); } catch { /* ignore */ } if (k < 1) requestAnimationFrame(down); }; down(); }
      setTimeout(() => finish(why), ms);
      setTimeout(() => { try { v.pause(); } catch { /* ignore */ } wrap.remove(); }, fast ? ms + 50 : Math.max(ms + 50, (17.6 - (v.currentTime || END_AT)) * 1000));
    };
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) leave('skipped', true); }
      else if (!['Tab', 'F5', 'F11', 'F12'].includes(e.key)) { e.stopImmediatePropagation(); } // the game must not act on keys pressed during the film
    };
    const onTap = (e) => { e.preventDefault(); leave('skipped', true); };
    const ease = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    const lines = (set, now) => set.filter(([a, b]) => now >= a && now < b);
    const typed = (a, s, now) => s.slice(0, Math.max(0, Math.floor((now - a) * 34)));
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const now = v.currentTime || 0;
      suit.textContent = lines(SUIT, now).map(([a, , s]) => typed(a, s, now)).join('\n'); suit.style.opacity = String(Math.min(1, Math.max(0, (9.2 - now) / 0.6)));
      const r = lines(RADIO, now)[0]; radio.textContent = r ? r[2] : '';
      skip.style.opacity = now > 12.5 ? '0' : '1';
      if (title) { // the title flies in from close up as the camera orbits, then the picture dims to the title screen and BEGIN appears
        const k = ease(now, 10.6, 12.3); tName.style.opacity = String(k); tName.style.transform = `scale(${(1 + (1 - k) * 1.9).toFixed(3)})`; tName.style.letterSpacing = ((1 - k) * 0.5).toFixed(3) + 'em';
        const k2 = ease(now, 12.1, 13.0); tSub.style.opacity = String(k2); tLine.style.opacity = String(k2); tLine.style.transform = `scaleX(${k2.toFixed(3)})`;
        dim.style.opacity = String(0.62 * ease(now, 13.3, 15.4)); tGo.style.opacity = String(ease(now, 14.6, 15.5));
      }
      if (short && now >= SHORT_END) leave('short', true);
      if (now >= END_AT) leave('ended');
    };
    window.addEventListener('resize', place); window.addEventListener('keydown', onKey, true); wrap.addEventListener('pointerdown', onTap);
    v.addEventListener('error', () => { wrap.remove(); finish('error'); });
    v.addEventListener('ended', () => leave('ended'));
    const begin = () => { wrap.style.opacity = '1'; noBurst(); raf = requestAnimationFrame(tick); };
    // If it cannot start within a few seconds (slow line, blocked playback), go straight to the game instead of a black screen.
    guard = setTimeout(() => { if (!done && (v.currentTime || 0) < 0.05) { wrap.remove(); try { v.pause(); } catch { /* ignore */ } finish('timeout'); } }, 6000);
    try { v.currentTime = 0; } catch { /* not seekable yet */ }
    const p = v.play();
    if (p && p.then) p.then(begin, () => { v.muted = true; v.play().then(begin, () => { wrap.remove(); finish('blocked'); }); }); else begin();
  });
}
