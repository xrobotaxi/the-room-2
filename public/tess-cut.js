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
// flash: the film opens out of the bright light at the end of the cargo-door flight instead of fading in from the game.
// short: only the hyperspace jump, for a player who already has a saved game.
export function playCut({ cv, root, soundOn, flash, short }) {
  return new Promise((resolve) => {
    if (!root || !cv) return resolve('none');
    const v = warm || document.createElement('video'); warm = null;
    if (!v.src) v.src = src();
    v.playsInline = true; v.preload = 'auto'; v.controls = false; v.disablePictureInPicture = true; v.setAttribute('aria-label', 'Opening cutscene');
    v.muted = !(soundOn?.() ?? true);
    const wrap = document.createElement('div'); wrap.className = 'tessCut';
    wrap.style.cssText = 'position:absolute;z-index:6;overflow:hidden;background:#000;opacity:0;transition:opacity .35s ease;pointer-events:auto;cursor:pointer';
    if (flash) { wrap.style.background = '#dcefff'; wrap.style.transition = 'none'; wrap.style.opacity = '1'; }
    v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block' + (flash ? ';opacity:0;transition:opacity .55s ease' : '');
    const text = (css) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;pointer-events:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;' + css; wrap.append(d); return d; };
    const suit = text('left:4.5%;top:7%;color:#9fe8ff;font-size:clamp(9px,1.25vw,15px);letter-spacing:.14em;line-height:1.9;text-shadow:0 0 8px rgba(80,200,255,.8);white-space:pre');
    const radio = text('left:8%;right:8%;bottom:9%;text-align:center;color:#fff;font-size:clamp(11px,1.6vw,20px);letter-spacing:.03em;text-shadow:0 2px 6px #000,0 0 14px rgba(0,0,0,.9)');
    const skip = text('right:3%;bottom:4%;color:rgba(220,235,255,.75);font-size:clamp(9px,1.05vw,13px);letter-spacing:.12em;text-shadow:0 1px 4px #000');
    skip.textContent = 'SPACE OR TAP TO SKIP';
    wrap.prepend(v);
    // Sit exactly over the game picture, whatever size the canvas is shown at.
    const place = () => { const a = cv.getBoundingClientRect(), b = root.getBoundingClientRect(); wrap.style.left = (a.left - b.left) + 'px'; wrap.style.top = (a.top - b.top) + 'px'; wrap.style.width = a.width + 'px'; wrap.style.height = a.height + 'px'; };
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    place(); root.append(wrap);
    let done = false, leaving = false, raf = 0, guard = 0;
    const finish = (why) => {
      if (done) return; done = true;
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
    const lines = (set, now) => set.filter(([a, b]) => now >= a && now < b);
    const typed = (a, s, now) => s.slice(0, Math.max(0, Math.floor((now - a) * 34)));
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const now = v.currentTime || 0;
      suit.textContent = lines(SUIT, now).map(([a, , s]) => typed(a, s, now)).join('\n'); suit.style.opacity = String(Math.min(1, Math.max(0, (9.2 - now) / 0.6)));
      const r = lines(RADIO, now)[0]; radio.textContent = r ? r[2] : '';
      skip.style.opacity = now > 12.5 ? '0' : '1';
      if (short && now >= SHORT_END) leave('short', true);
      if (now >= END_AT) leave('ended');
    };
    window.addEventListener('resize', place); window.addEventListener('keydown', onKey, true); wrap.addEventListener('pointerdown', onTap);
    v.addEventListener('error', () => { wrap.remove(); finish('error'); });
    v.addEventListener('ended', () => leave('ended'));
    const begin = () => { wrap.style.opacity = '1'; v.style.opacity = '1'; raf = requestAnimationFrame(tick); };
    // If it cannot start within a few seconds (slow line, blocked playback), go straight to the game instead of a black screen.
    guard = setTimeout(() => { if (!done && (v.currentTime || 0) < 0.05) { wrap.remove(); try { v.pause(); } catch { /* ignore */ } finish('timeout'); } }, 6000);
    try { v.currentTime = 0; } catch { /* not seekable yet */ }
    const p = v.play();
    if (p && p.then) p.then(begin, () => { v.muted = true; v.play().then(begin, () => { wrap.remove(); finish('blocked'); }); }); else begin();
  });
}
