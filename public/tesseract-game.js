// Tesseract Station: the game itself (Future theme, a room named "Interstellar"). A Metroid-style adventure in three connected sectors:
// find new forms and tools, open the places they unlock, find the hidden rooms, and reach the guardian of the tesseract. Drawn on one canvas; nothing is sent to anyone.
import { TS, PH, BOMB, loadSector, newPilot, stepPilot, bombBoost, moveX, moveY, ITEM_INFO } from '/tesseract-world.js';
import { createSpaceView } from '/tess-space.js';
import { THEMES, tileSprite, blockSprite, backSprite, ventSprite, makeBackdrop, drawPilot, morseLight, morseLen, muzzle, drawCrawler, drawFlyer, drawTurret, drawBoss, drawDoorTile, glowDot, setEmitCtx, hash } from '/tess-art.js';
import { createAudio } from '/tess-audio.js';

const W = 960, H = 540, TAU = Math.PI * 2, SAVE_KEY = 'tesseract-save-v1';
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const KEY_NAMES = ['AMBER', 'TEAL', 'VIOLET'];
const ITEM_COL = { m: '120,220,255', b: '255,160,80', j: '120,255,200', e: '255,230,90', k: '255,200,120', d: '120,200,255', sig: '255,240,200' };

export function createGame(cv, g, opts) {
  const audio = createAudio(opts.soundOn || (() => true));
  setEmitCtx(g);
  const lmC = document.createElement('canvas'); lmC.width = 480; lmC.height = 270; const lm = lmC.getContext('2d');
  const blA = document.createElement('canvas'); blA.width = 480; blA.height = 270; const blAc = blA.getContext('2d');
  const blB = document.createElement('canvas'); blB.width = 240; blB.height = 135; const blBc = blB.getContext('2d');
  const backdrops = {};
  // The big windows of the Docking Ring look out on a painted black hole (made with Higgsfield), far away behind the glass.
  const holeImg = new Image(); let holeOk = false, space = null; holeImg.onload = () => { holeOk = true; space = createSpaceView(holeImg); }; holeImg.src = '/tess/hole.webp'; // the shader brings it to life (tess-space.js); the plain picture is the fallback
  const windowsOf = (l) => { // the rectangles of window tiles, found once per sector
    if (l._wins) return l._wins; const out = [];
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.grid[y][x] === 'o' && l.grid[y][x - 1] !== 'o' && l.grid[y - 1]?.[x] !== 'o') { let w = 1, h = 1; while (l.grid[y][x + w] === 'o') w++; while (l.grid[y + h]?.[x] === 'o') h++; out.push({ x: x * TS, y: y * TS, w: w * TS, h: h * TS }); }
    return (l._wins = out);
  };
  function drawWindowView(r, emit, mirror, small, alt) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, ccx = cam.x + W / 2, ccy = cam.y + H / 2;
    if (r.x + r.w < cam.x - 20 || r.x > cam.x + W + 20 || r.y + r.h < cam.y - 20 || r.y > cam.y + H + 20) return;
    const src = !small && space && space.ok ? space.render(t) : holeImg, iw0 = src.naturalWidth || src.width, ih0 = src.naturalHeight || src.height, crop = small ? (r.w < 12 * TS ? [.03 * iw0, .02 * ih0, .36 * iw0, .46 * ih0] : alt ? [.5 * iw0, .52 * ih0, .5 * iw0, .46 * ih0] : [0, .02 * ih0, .5 * iw0, .45 * ih0]) : [0, 0, iw0, ih0]; // windows without the black hole look at the quiet star fields in the corners of the picture
    const sc = Math.max(r.w * 1.12 / crop[2], r.h * 1.15 / crop[3]), iw = crop[2] * sc, ih = crop[3] * sc, sx = (iw - r.w) / 2, sy = (ih - r.h) / 2;
    // the picture is far away: it hardly moves while you walk past, so the black hole slides slowly across the glass
    const dx = Math.max(-sx, Math.min(sx, -(ccx - cx) * 0.16 + (mirror ? sx * 0.5 : -sx * 0.6))), dy = Math.max(-sy, Math.min(sy, -(ccy - cy) * 0.12));
    g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
    g.fillStyle = '#000'; g.fillRect(r.x, r.y, r.w, r.h);
    g.save(); g.translate(cx + dx, cy + dy); if (mirror) g.scale(-1, 1); g.drawImage(src, crop[0], crop[1], crop[2], crop[3], -iw / 2, -ih / 2, iw, ih); g.restore();
    // glass: a slow warm pulse from the disk, soft diagonal reflections, and a dark rim so the view sits behind the frame
    g.globalCompositeOperation = 'lighter'; const pu = .05 + Math.sin(t * .7) * .015; const gl = g.createRadialGradient(cx + dx * .5, cy, 10, cx + dx * .5, cy, r.w * .45); gl.addColorStop(0, `rgba(255,170,80,${pu})`); gl.addColorStop(1, 'rgba(255,120,40,0)'); g.fillStyle = gl; g.fillRect(r.x, r.y, r.w, r.h);
    for (const [fx, wd, a] of [[.18, 34, .05], [.24, 10, .07], [.7, 52, .035], [.78, 8, .05]]) { const gx = r.x + r.w * fx - (ccx - cx) * 0.08; g.fillStyle = `rgba(200,225,255,${a})`; g.beginPath(); g.moveTo(gx, r.y); g.lineTo(gx + wd, r.y); g.lineTo(gx + wd - r.h * .45, r.y + r.h); g.lineTo(gx - r.h * .45, r.y + r.h); g.closePath(); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    const vg = g.createRadialGradient(cx, cy, r.h * .35, cx, cy, r.w * .62); vg.addColorStop(0, 'rgba(0,0,6,0)'); vg.addColorStop(1, 'rgba(0,0,6,.5)'); g.fillStyle = vg; g.fillRect(r.x, r.y, r.w, r.h);
    const tg = g.createLinearGradient(0, r.y, 0, r.y + r.h); tg.addColorStop(0, 'rgba(0,0,8,.35)'); tg.addColorStop(.18, 'rgba(0,0,8,0)'); tg.addColorStop(.85, 'rgba(0,0,8,0)'); tg.addColorStop(1, 'rgba(0,0,8,.4)'); g.fillStyle = tg; g.fillRect(r.x, r.y, r.w, r.h);
    g.restore();
    // a thick metal frame with a lit inner edge and bolts
    const fm = 8; g.fillStyle = '#0b1019'; g.fillRect(r.x - 2, r.y - 2, r.w + 4, fm); g.fillRect(r.x - 2, r.y + r.h - fm + 2, r.w + 4, fm); g.fillRect(r.x - 2, r.y - 2, fm, r.h + 4); g.fillRect(r.x + r.w - fm + 2, r.y - 2, fm, r.h + 4);
    g.strokeStyle = 'rgba(150,185,230,.55)'; g.lineWidth = 1.2; g.strokeRect(r.x + fm - 2.5, r.y + fm - 2.5, r.w - 2 * fm + 5, r.h - 2 * fm + 5); g.strokeStyle = 'rgba(255,255,255,.12)'; g.strokeRect(r.x - 1.5, r.y - 1.5, r.w + 3, r.h + 3);
    g.fillStyle = 'rgba(150,175,210,.6)'; for (let bx = r.x + 16; bx < r.x + r.w - 8; bx += 48) for (const by of [r.y + 2, r.y + r.h - 4]) g.fillRect(bx, by, 2.2, 2.2);
    if (emit) emit(() => { glowDot(g, cx + dx * .5, cy, r.w * .5, '255,150,70', .07 + Math.sin(t * .7) * .02); });
  }
  const keys = {}, press = {};
  let R = null, lv = null, p = null, items = [], foes = [], shots = [], bombs = [], parts = [], drops = [], emitQ = [], lights = [], lampList = [];
  let legendGlow = 0; // seconds the controls legend stays lit after the player first gets control
  const morseWord = () => (lv && lv.id === 2 ? 'STAY' : lv && lv.id === 0 ? 'EUREKA' : ''); // EUREKA in the Docking Ring, STAY on the last board, nothing at the start of the Tidal Wing
  // Under the Tidal Wing's air hatch, once he has the sphere and the bombs but not yet the thrusters, the lamp teaches him the bomb climb.
  const HATCH_MSG = 'BALL. BOMB IN THE SHAFT. IT BLOWS IN TWO SECONDS AND THROWS YOU UP. DROP A SECOND BOMB WHILE YOU RISE. STEER ONTO THE LEDGE.', HATCH_SP = 0.3;
  let hatchT = 99, hatchCool = 0;
  const underHatch = () => lv && lv.id === 1 && R.ab.sphere && R.ab.bomb && !R.ab.thrust && p.y > 26 * TS && p.x + p.w / 2 > 56 * TS && p.x + p.w / 2 < 61 * TS;
  let morseT = 99, mode = 'title', menuSel = 0, t = 0, acc = 0, last = 0, inv = 0, shake = 0, fade = 1, fadeTo = 0, fadeCb = null, hurtFlash = 0, fireCd = 0, fireFlash = 0, morphT = 1, deadT = 0, endT = 0, itemBanner = null, card = null, toastQ = null, boss = null, bossSeal = false, saveFlash = 0, noteT = 0;
  const cam = { x: 0, y: 0 }; let raf = 0, stopped = false, hasSave = false, saveInfo = null;
  const cleanups = []; const listen = (tg, ev, fn, o) => { tg.addEventListener(ev, fn, o); cleanups.push(() => tg.removeEventListener(ev, fn, o)); };

  // ---------- the saved game ----------
  function newRun() { return { sec: 0, ab: { sphere: false, bomb: false, thrust: false }, keys: [false, false, false], maxHp: 100, hp: 100, cells: 0, taken: {}, broken: [[], [], [], []], opened: [[], [], [], []], seen: ['', '', '', ''], visited: [false, false, false, false], save: { sec: 0, tx: 5, ty: 29 }, time: 0, deaths: 0, bossDead: false, done: false }; }
  function readSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && s.v === 1 && s.run) return s.run; } catch { /* none */ } return null; }
  function writeSave() { if (!R) return; try { const r = { ...R, seen: R.seen.map((x, i) => (i === R.sec && seen ? Array.from(seen).join('') : x)) }; localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, run: r })); } catch { /* storage not available */ } }
  let seen = null;
  function refreshSaveInfo() { const r = readSave(); hasSave = !!r; saveInfo = r; }


  // ---------- the bookshelf dimension (sector 3): no up and no down, drawn like the film's tesseract ----------
  const latA = new Image(), latB = new Image(); latA.src = '/tess/lattice-a.webp'; latB.src = '/tess/lattice-b.webp';
  const LIB = { notes: [[24, 18, 'S', .15], [46, 44, 'T', .8], [70, 14, 'A', .45], [84, 40, 'Y', .95]].map(([tx, ty, ch, z]) => ({ x: tx * TS + 16, y: ty * TS + 16, z, ch, hit: undefined })), watch: { x: 48 * TS + 16, y: 29 * TS + 16, z: .5 }, n: 0, t: 0, doneT: -1, z: .5, vz: 0 } // z is depth: 0 is nearest the glass, 1 is deepest in, ptsCache = {};
  const letterPts = (ch) => ptsCache[ch] ||= (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 72; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.font = '700 64px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 32, 38); const d = x.getImageData(0, 0, 64, 72).data, o = []; for (let j = 0; j < 72; j += 2) for (let i = 0; i < 64; i += 2) if (d[(j * 64 + i) * 4 + 3] > 128) o.push([i - 32, j - 36, hash(i, j) % 100 / 100]); return o; })();
  const libBackdrop = {
    draw(gc, cx, cy, tt) {
      gc.fillStyle = '#04060a'; gc.fillRect(0, 0, W, H);
      const fx = clamp(cx / Math.max(1, lv.w * TS - W), 0, 1), fy = clamp(cy / Math.max(1, lv.h * TS - H), 0, 1);
      // two lattices of bookshelf backs, one turned a quarter turn and slowly spinning, so every direction is a corridor
      const layer = (im, sc, par, rot, alpha, mode, quarter) => { if (!im.naturalWidth) return; gc.save(); gc.globalAlpha = alpha; gc.globalCompositeOperation = mode; gc.translate(W / 2 - (fx - .5) * par * W, H / 2 - (fy - .5) * par * H); gc.rotate(rot + (quarter ? Math.PI / 2 : 0)); const iw = W * sc * (1 + .45 * (LIB.z - .5)), ih = iw * 752 / 1344; gc.drawImage(im, -iw / 2, -ih / 2, iw, ih); gc.restore(); }; // flying deeper makes the lattice rush up around him
      layer(latA, 1.55 + Math.sin(tt * .13) * .05, .35, Math.sin(tt * .05) * .035, 1, 'source-over', false);
      layer(latB, 1.95 + Math.sin(tt * .11 + 1) * .06, .75, tt * .012, .5, 'screen', true);
      gc.save(); gc.globalCompositeOperation = 'lighter';
      // long smeared bundles of shelf-lines slide past at three depths
      for (let k = 0; k < 54; k++) {
        const dep = k % 3, par = [.5, 1, 1.7][dep], horiz = hash(k, 2) % 2 === 0, len = 140 + hash(k, 4) % 520, ww = W * 1.6, hh = H * 1.6;
        const x = ((hash(k, 7) % 1000 / 1000) * ww - fx * (lv.w * TS - W) * par * .22 + tt * (3 + dep * 3) * (hash(k, 3) % 2 ? 1 : -1)) % ww, y = ((hash(k, 9) % 1000 / 1000) * hh - fy * (lv.h * TS - H) * par * .22) % hh, bx = (x + ww) % ww - W * .3, by = (y + hh) % hh - H * .3;
        const cols = ['255,205,140', '150,190,230', '230,170,110']; const col = cols[hash(k, 5) % 3], n = 5 + hash(k, 6) % 7;
        for (let i = 0; i < n; i++) { const o = i * (2.2 + dep), a = (.05 + .05 * (hash(k, i + 20) % 10) / 10) * (dep + 1) * .8; gc.fillStyle = `rgba(${col},${a})`; if (horiz) gc.fillRect(bx, by + o, len * (.6 + hash(k, i) % 5 / 10), 1.2 + dep * .6); else gc.fillRect(bx + o, by, 1.2 + dep * .6, len * (.6 + hash(k, i) % 5 / 10)); }
      }
      // threads of light drifting through, and dust
      for (let k = 0; k < 5; k++) { const y0 = 70 + k * 85 - fy * 40, ph = tt * (.3 + k * .05) + k * 1.7; gc.strokeStyle = `rgba(255,214,140,${.2 + .1 * Math.sin(ph * 2)})`; gc.lineWidth = 1.1; gc.beginPath(); for (let x = -10; x <= W + 10; x += 24) { const y = y0 + Math.sin(x * .011 + ph) * 30 + Math.sin(x * .027 - ph * 1.3) * 9; x === -10 ? gc.moveTo(x, y) : gc.lineTo(x, y); } gc.stroke(); }
      for (let k = 0; k < 80; k++) { const sp = .5 + hash(k, 3) % 10 / 10, x = (hash(k, 7) % 1000 / 1000 * W * 1.3 + tt * 6 * sp - fx * 90 * sp) % (W * 1.3) - 60, y = (hash(k, 9) % 1000 / 1000 * H * 1.2 + Math.sin(tt * .5 * sp + k) * 16 - tt * 4 * sp - fy * 70 * sp + H * 4) % (H * 1.2), a = .12 + .35 * Math.abs(Math.sin(tt * sp + k)); gc.fillStyle = `rgba(255,236,200,${a})`; gc.fillRect(x, y, 1.6 + sp, 1.6 + sp); }
      gc.restore();
    },
  };
  // weightless flight: he drifts where he pushes, glides on, and turns slowly as he goes
  function floatStep(dt) {
    const ax = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), ay = (keys.down ? 1 : 0) - (keys.up ? 1 : 0), MAX = 175;
    if (ax || ay) { const l = Math.hypot(ax, ay); p.vx += ax / l * 430 * dt; p.vy += ay / l * 430 * dt; }
    const az = (keys.jump ? 1 : 0) - (keys.fire ? 1 : 0); LIB.vz += az * 1.5 * dt; LIB.vz *= Math.max(0, 1 - (az ? .5 : 1.3) * dt); LIB.vz = clamp(LIB.vz, -.6, .6); LIB.z += LIB.vz * dt; if (LIB.z < 0 || LIB.z > 1) { LIB.z = clamp(LIB.z, 0, 1); LIB.vz *= -.3; }
    const k = Math.max(0, 1 - (ax || ay ? .35 : 1.1) * dt); p.vx *= k; p.vy *= k; const sp = Math.hypot(p.vx, p.vy); if (sp > MAX) { p.vx *= MAX / sp; p.vy *= MAX / sp; }
    const hit = () => { for (let ty = Math.floor(p.y / TS); ty <= Math.floor((p.y + p.h - 1) / TS); ty++) for (let tx = Math.floor(p.x / TS); tx <= Math.floor((p.x + p.w - 1) / TS); tx++) if (lv.solid(tx, ty)) return true; return false; };
    p.x += p.vx * dt; if (hit()) { p.x -= p.vx * dt; p.vx *= -.35; } p.y += p.vy * dt; if (hit()) { p.y -= p.vy * dt; p.vy *= -.35; }
    if (Math.abs(p.vx) > 12) p.face = p.vx > 0 ? 1 : -1;
    p.onGround = false; p.ball = false; p.ev = [];
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    LIB.notes.forEach((n, i) => { if (n.hit === undefined && Math.hypot(n.x - cx, n.y - cy) < 42 && Math.abs(n.z - LIB.z) < .5) { n.hit = LIB.t; LIB.n++; audio.sfx('heal'); burst(n.x, n.y, 26, '255,220,160', 120, 1.2, 2, 0); if (LIB.n === 4) { LIB.doneT = LIB.t; toast('Something new has appeared in the lattice.', 5, true); } } });
    if (LIB.n >= 4 && !R.watch && LIB.t - LIB.doneT > 1.5 && Math.hypot(LIB.watch.x - cx, LIB.watch.y - cy) < 44 && Math.abs(LIB.watch.z - LIB.z) < .5) { R.watch = true; audio.sfx('save'); burst(LIB.watch.x, LIB.watch.y, 22, '255,225,170', 160, 1, 2, 0); toast('A wristwatch. Its second hand ticks one word, over and over: STAY.', 6, true); writeSave(); }
    { const f = lv.feats.find((q) => q.kind === '<'); if (f && mode === 'play') { const d = Math.hypot(f.tx * TS + 16 - cx, f.ty * TS + 16 - cy); if (d > 150) LIB.armed = true; else if (LIB.armed && d < 44) useLift(f); } } // touching the portal takes him straight back (not until he has floated away from it once, since he arrives on it)
  }
  function drawLibProps(emit) {
    LIB.notes.forEach((n, i) => {
      const bob = Math.sin(LIB.t * 1.3 + i * 2) * 6, y = n.y + bob, df = n.z - LIB.z, sc = clamp(1 - df * .85, .35, 1.6), al = clamp(1 - Math.abs(df) * .55, .35, 1); // farther in is smaller and dimmer
      if (n.hit === undefined) {
        g.save(); g.globalAlpha = al; g.translate(n.x, y); g.scale(sc, sc); g.rotate(Math.sin(LIB.t * .8 + i) * .5); g.fillStyle = '#3a2a1a'; g.fillRect(-10, -7, 20, 14); g.fillStyle = '#e9d2a2'; g.fillRect(-9, -6, 18, 12); g.fillStyle = '#8a5a2a'; g.fillRect(-1, -7, 2, 14); g.restore();
        emit(() => glowDot(g, n.x, y, 70 * sc, '255,205,130', (.6 + Math.sin(LIB.t * 3 + i) * .18) * al));
        { const dx = n.x - (p.x + p.w / 2), dy = n.y - (p.y + p.h / 2); if (Math.hypot(dx, dy) < 140 && Math.abs(df) >= .45) { g.fillStyle = 'rgba(255,235,200,.85)'; g.font = '700 10px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText(df > 0 ? 'DEEPER  (Space)' : 'CLOSER  (X)', n.x, y - 22); g.textAlign = 'left'; } } // out of reach in depth: say which way
      } else { // the letter it leaves hanging in the dust
        const pts = letterPts(n.ch), pr = clamp((LIB.t - n.hit - .2) / 1.8, 0, 1);
        emit(() => { for (let q = 0; q < pts.length; q++) { const o = pts[q]; if (o[2] > pr) continue; const tw = .5 + .5 * Math.sin(LIB.t * 2.2 + q); g.fillStyle = `rgba(255,226,170,${.35 + tw * .5})`; g.fillRect(n.x + o[0] * 1.5 * sc + Math.sin(LIB.t + q) * 1.4, n.y + o[1] * 1.5 * sc + Math.cos(LIB.t * .8 + q) * 1.4, 2 * sc, 2 * sc); } glowDot(g, n.x, n.y, 70, '255,210,140', .12 * pr); });
      }
    });
    { const f = lv.feats.find((q) => q.kind === '<'); if (f) { // the way back: a ring of light, touch it to leave
      const x = f.tx * TS + 16, y = f.ty * TS + 16; g.save(); g.translate(x, y); g.fillStyle = 'rgba(8,10,20,.85)'; g.beginPath(); g.ellipse(0, 0, 26, 40, 0, 0, TAU); g.fill(); g.restore();
      emit(() => { g.save(); g.translate(x, y); for (let k = 0; k < 4; k++) { const a = LIB.t * (.8 + k * .3) * (k % 2 ? -1 : 1); g.strokeStyle = `rgba(150,215,255,${.75 - k * .14})`; g.lineWidth = 2.6 - k * .4; g.beginPath(); g.ellipse(0, 0, 26 - k * 5, 40 - k * 7, 0, a, a + TAU * .72); g.stroke(); } glowDot(g, 0, 0, 120, '120,200,255', .5 + Math.sin(LIB.t * 2.4) * .1); g.fillStyle = 'rgba(215,240,255,.9)'; g.font = '700 11px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText('BACK', 0, -52); g.restore(); }); } }
    if (LIB.n >= 4 && !R.watch && LIB.t - LIB.doneT > 1.5) { // a wristwatch drifts into view; its glow ticks the same word
      const w = LIB.watch, fade = clamp((LIB.t - LIB.doneT - 1.5) / 1.2, 0, 1), x = w.x, y = w.y + Math.sin(LIB.t * 1.1) * 7, ml = morseLen('STAY') + 2.5, on = morseLight((LIB.t - LIB.doneT - 1.5) % ml, 'STAY') === 2;
      const wsc = clamp(1 - (w.z - LIB.z) * .85, .35, 1.6); g.save(); g.globalAlpha = fade; g.translate(x, y); g.scale(wsc, wsc); g.rotate(Math.sin(LIB.t * .6) * .6);
      g.fillStyle = '#2a2018'; g.fillRect(-4, -22, 8, 13); g.fillRect(-4, 9, 8, 13); g.fillStyle = '#c9ced6'; g.beginPath(); g.arc(0, 0, 10, 0, TAU); g.fill(); g.fillStyle = '#10151d'; g.beginPath(); g.arc(0, 0, 8.2, 0, TAU); g.fill();
      g.strokeStyle = '#e8edf5'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(LIB.t * 6.28) * 7, Math.sin(LIB.t * 6.28) * 7); g.stroke(); g.restore();
      emit(() => glowDot(g, x, y, on ? 100 : 52, '255,225,170', fade * (on ? .9 : .38)));
    }
  }
  // the pilot floats: lit warmer, tilting with his drift, with a halo instead of a shadow
  function drawLibPilot(po, emit) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, tilt = clamp(p.vx * .0035, -.5, .5) + Math.sin(LIB.t * .7) * .08, SC = 1.5, bob = Math.sin(LIB.t * 1.2) * 2;
    g.save(); g.translate(cx, cy + bob); g.rotate(tilt); g.scale(SC, SC); g.translate(-cx, -cy); g.filter = 'contrast(1.14) saturate(1.12) brightness(1.08)'; drawPilot(g, p, po, emit); g.restore();
    emit(() => glowDot(g, cx, cy, 90, '255,210,150', .1));
  }
  // film look over the whole picture, plus the little progress slots and pointers to what he has not found yet
  function libFilm() {
    g.save(); g.globalCompositeOperation = 'soft-light'; const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(60,110,140,.45)'); gr.addColorStop(.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,170,90,.45)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.restore();
    g.save(); for (let n = 0; n < 160; n++) { g.fillStyle = `rgba(255,255,255,${Math.random() * .07})`; g.fillRect(Math.random() * W, Math.random() * H, 1.4, 1.4); } g.restore();
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 38); g.fillRect(0, H - 38, W, 38);
    LIB.notes.forEach((n, i) => { const sx = W / 2 + (i - 1.5) * 30; g.fillStyle = 'rgba(255,230,180,.16)'; g.fillRect(sx - 11, 44, 22, 26); if (n.hit !== undefined) { g.fillStyle = '#ffe2aa'; g.font = '700 18px Georgia, serif'; g.textAlign = 'center'; g.fillText(n.ch, sx, 64); g.textAlign = 'left'; } });
    g.fillStyle = 'rgba(255,230,180,.16)'; g.fillRect(24, 100, 6, 120); g.fillStyle = '#ffd9a0'; g.fillRect(22, 100 + LIB.z * 112, 10, 8); g.fillStyle = 'rgba(255,240,210,.7)'; g.font = '600 9px ui-monospace, Menlo, monospace'; g.fillText('NEAR', 36, 108); g.fillText('DEEP', 36, 220);
    const targets = LIB.notes.filter((n) => n.hit === undefined).map((n) => [n.x, n.y]); if (LIB.n >= 4 && !R.watch) targets.push([LIB.watch.x, LIB.watch.y]);
    for (const [wx, wy] of targets) { const sx = wx - cam.x, sy = wy - cam.y; if (sx > 20 && sx < W - 20 && sy > 50 && sy < H - 50) continue; const ex = clamp(sx, 26, W - 26), ey = clamp(sy, 56, H - 52), an = Math.atan2(sy - H / 2, sx - W / 2); g.save(); g.translate(ex, ey); g.rotate(an); g.globalAlpha = .35 + .2 * Math.sin(LIB.t * 3); g.fillStyle = '#ffd9a0'; g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, -6); g.lineTo(-6, 6); g.fill(); g.restore(); }
  }

  // ---------- sectors ----------
  function enterSector(i, at, keepBall) {
    if (seen) R.seen[R.sec] = Array.from(seen).join('');
    R.broken[i] ||= []; R.opened[i] ||= []; R.seen[i] ||= ''; R.visited[i] ||= false; // saves made before the library existed
    R.sec = i; lv = loadSector(i); morseT = -1.2; hatchT = 99; hatchCool = 0; // the chest light sends EUREKA at the start of every board
    for (const k of R.broken[i]) { const [x, y] = k.split(',').map(Number); lv.set(x, y, '.'); }
    for (const k of R.opened[i]) { const [x, y] = k.split(',').map(Number); lv.set(x, y, '.'); }
    items = lv.items.filter((it) => !R.taken[it.id]).map((it) => ({ ...it, x: it.tx * TS + 16, y: it.ty * TS + 16 }));
    foes = []; for (const e of lv.enemies) { if (e.kind === 'w' && R.bossDead) continue; foes.push(spawnFoe(e)); }
    boss = foes.find((f) => f.kind === 'w') || null; bossSeal = false;
    shots = []; bombs = []; parts = []; drops = [];
    lampList = lv.lamps.map((l) => { let ty = Math.floor(l.y / TS); const tx = Math.floor(l.x / TS); let n = 0; while (ty > 0 && !lv.solid(tx, ty - 1) && n++ < 10) ty--; return { x: tx * TS + 16, y: ty * TS + 6, c: rgb(l.c), r: l.r, ph: hash(tx, ty) % 100 / 10 }; });
    const sv = R.seen[i]; seen = new Uint8Array(lv.w * lv.h); if (sv && sv.length === seen.length) for (let k = 0; k < sv.length; k++) seen[k] = sv.charCodeAt(k) - 48;
    p = newPilot(at.tx, at.ty); if (keepBall) { /* no */ }
    inv = 0; fireCd = 0; morphT = 1; backdrops[lv.theme] ||= lv.theme === 3 ? libBackdrop : makeBackdrop(lv.theme);
    if (i === 3) { LIB.armed = false; LIB.z = .5; LIB.vz = 0; LIB.n = R.watch ? 4 : 0; LIB.notes.forEach((n) => { n.hit = R.watch ? -99 : undefined; }); LIB.t = 0; LIB.doneT = R.watch ? -99 : -1; }
    snapCam(); audio.setSector(i);
    if (!R.visited[i]) { R.visited[i] = true; card = { t: 0, title: lv.mission, sub: lv.name, goal: lv.goal }; }
    revealMap(true);
  }
  function spawnFoe(e) {
    const base = { kind: e.kind, t: Math.random() * 6, flash: 0, face: Math.random() < .5 ? -1 : 1, vy: 0 };
    if (e.kind === 'c') return { ...base, x: e.tx * TS + 2, y: (e.ty + 1) * TS - 20, w: 28, h: 20, vx: 48 * base.face, hp: 3 };
    if (e.kind === 'f') return { ...base, x: e.tx * TS + 4, y: e.ty * TS + 4, w: 24, h: 24, hx: e.tx * TS + 4, hy: e.ty * TS + 4, vx: 0, hp: 2, state: 'idle', cd: rand(.5, 2) };
    if (e.kind === 't') return { ...base, x: e.tx * TS + 2, y: (e.ty + 1) * TS - 24, w: 28, h: 24, hp: 4, cd: 1.4, charge: 0, vx: 0 };
    return { ...base, x: e.tx * TS - 48, y: (e.ty + 1) * TS - 150, w: 96, h: 96, hp: 46, max: 46, vx: 0, active: false, phase: 1, st: 'idle', stT: 2.2, charge: 0, spin: 0, tx: 0, ty: 0, dead: false };
  }
  const snapCam = () => { cam.x = clamp(p.x + p.w / 2 - W / 2, 0, lv.w * TS - W); cam.y = clamp(p.y + p.h / 2 - H / 2 - 20, 0, lv.h * TS - H); };

  // ---------- helpers ----------
  const toast = (text, secs = 4.5, type = false) => { toastQ = { text, t: 0, secs, type }; };
  const burst = (x, y, n, col, sp = 160, life = .5, size = 2, grav = 300, add = true) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = rand(.2, 1) * sp; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(.5, 1) * life, max: life, size: rand(.6, 1.2) * size, col, grav, add }); } };
  const los = (x0, y0, x1, y1) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 10); for (let i = 1; i < n; i++) { const k = i / n; if (lv.solid(Math.floor((x0 + (x1 - x0) * k) / TS), Math.floor((y0 + (y1 - y0) * k) / TS))) return false; } return true; };
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const pc = () => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
  function revealMap(all) {
    const tx0 = Math.floor((p.x + p.w / 2) / TS), ty0 = Math.floor((p.y + p.h / 2) / TS), rx = all ? 16 : 14, ry = all ? 10 : 9;
    for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
      const x = tx0 + dx, y = ty0 + dy; if (x < 0 || y < 0 || x >= lv.w || y >= lv.h || (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;
      const n = Math.max(Math.abs(dx), Math.abs(dy)); let ok = true; for (let i = 1; i < n; i++) { if (lv.solid(Math.round(tx0 + dx * i / n), Math.round(ty0 + dy * i / n))) { ok = false; break; } }
      if (ok) seen[y * lv.w + x] = 1;
    }
  }
  function openDoorStack(tx, ty) {
    const ch = lv.at(tx, ty); let y0 = ty; while (lv.at(tx, y0 - 1) === ch) y0--; let y1 = ty; while (lv.at(tx, y1 + 1) === ch) y1++;
    for (let y = y0; y <= y1; y++) { lv.set(tx, y, '.'); R.opened[R.sec].push(tx + ',' + y); burst(tx * TS + 16, y * TS + 16, 6, '120,220,255', 120, .5, 2, 0); }
    audio.sfx('door');
  }
  function breakBlock(tx, ty) { lv.set(tx, ty, '.'); R.broken[R.sec].push(tx + ',' + ty); burst(tx * TS + 16, ty * TS + 16, 14, '190,200,220', 200, .8, 3, 520, false); burst(tx * TS + 16, ty * TS + 16, 8, '255,180,100', 160, .5, 2, 100); audio.sfx('hit'); shake = Math.max(shake, .12); }

  // ---------- the pilot's actions ----------
  function hurt(d, fromX, kind) {
    if (inv > 0 || R.hp <= 0 || mode !== 'play') return;
    R.hp -= d; inv = kind === 'acid' ? .5 : 1.2; hurtFlash = .5; shake = Math.max(shake, kind === 'acid' ? .1 : .3); audio.sfx('hurt');
    if (kind !== 'acid') { p.vy = -250; p.vx = (p.x + p.w / 2 < fromX ? -1 : 1) * 180; p.onGround = false; }
    burst(p.x + p.w / 2, p.y + p.h / 2, 10, '255,120,90', 180, .5, 2);
    if (R.hp <= 0) { R.hp = 0; die(); }
  }
  function die() {
    mode = 'dead'; deadT = 0; R.deaths++; audio.sfx('boom'); burst(p.x + p.w / 2, p.y + p.h / 2, 40, '255,200,160', 320, 1.1, 3); burst(p.x + p.w / 2, p.y + p.h / 2, 30, '255,120,60', 240, 1, 3);
    if (boss) { audio.boss(false); }
  }
  function respawn() {
    R.hp = R.maxHp; const s = R.save; enterSector(s.sec, { tx: s.tx, ty: s.ty }); mode = 'play'; fade = 1; fadeTo = 0; toast('Back at the last save. Everything you found is still yours.', 3.5);
  }
  let crouch = false;
  // Accessibility: "Tap jumps". For input that can only send quick single taps (no holding, no two keys at once). Off by default; saved in localStorage.
  const TAP_KEY = 'tess_tapjump'; let tapJ = false; try { tapJ = localStorage.getItem(TAP_KEY) === '1'; } catch { /* none */ }
  const latch = { dir: 0, t: 0 };
  const setTapJ = (v) => { tapJ = v; latch.dir = 0; latch.t = 0; try { localStorage.setItem(TAP_KEY, v ? '1' : '0'); } catch { /* none */ } audio.sfx('tick'); };
  function fireShot() {
    const f = p.face, up = keys.up; const cx = p.x + p.w / 2;
    const mz = muzzle(p, up, crouch); shots.push({ x: mz.x, y: mz.y, vx: up ? 0 : f * 650, vy: up ? -650 : 0, life: .8, own: 'p', dmg: 1 }); fireCd = .17; fireFlash = 1; audio.sfx('shot');
  }
  // bombs: on the ground you get a two-second fuse to step away; a bomb dropped in mid-air is quick, so you can still chain bomb-jumps up a shaft
  function placeBomb() { if (bombs.length >= 3) return; const f = p.onGround ? BOMB.FUSE : BOMB.AIR; bombs.push({ x: p.x + p.w / 2, y: p.y + p.h / 2 + 2, t: f, f }); audio.sfx('bombset'); }
  function explode(b) {
    burst(b.x, b.y, 30, '255,190,100', 300, .7, 3); burst(b.x, b.y, 16, '255,255,255', 200, .35, 2.4, 0); burst(b.x, b.y, 12, '90,70,60', 120, 1, 5, -40, false);
    parts.push({ x: b.x, y: b.y, vx: 0, vy: 0, life: .35, max: .35, size: 70, col: '255,200,120', grav: 0, add: true, ring: true });
    audio.sfx('boom'); shake = Math.max(shake, .35);
    const r = BOMB.R + 10, x0 = Math.floor((b.x - r) / TS), x1 = Math.floor((b.x + r) / TS), y0 = Math.floor((b.y - r) / TS), y1 = Math.floor((b.y + r) / TS);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const c = lv.at(x, y); if ((c === 'B' || c === 'S') && Math.hypot(x * TS + 16 - b.x, y * TS + 16 - b.y) < BOMB.R + 12) breakBlock(x, y); }
    for (const e of foes) { if (e.dead) continue; const d = Math.hypot(e.x + e.w / 2 - b.x, e.y + e.h / 2 - b.y); if (d < BOMB.R + e.w / 2 + 10) hitFoe(e, e.kind === 'w' ? 3 : 4, b.x); }
    if (bombBoost(p, b.x, b.y)) { audio.sfx('heal'); burst(p.x + p.w / 2, p.y + p.h, 8, '255,220,150', 120, .4, 2); }
  }
  function hitFoe(e, d, fromX) {
    if (e.dead) return; e.hp -= d; e.flash = .1; audio.sfx('hit'); burst(e.x + e.w / 2, e.y + e.h / 2, 6, '255,200,140', 150, .35, 2);
    if (e.kind === 'c') e.vx = Math.abs(e.vx) * (fromX < e.x ? 1 : -1);
    if (e.kind === 'w') { const ph = e.hp > 30 ? 1 : e.hp > 14 ? 2 : 3; if (ph > e.phase) { e.phase = ph; e.st = 'roar'; e.stT = 1.2; audio.sfx('bossroar'); shake = .6; for (let i = 0; i < 3; i++) drops.push({ x: e.x + e.w / 2 + rand(-80, 80), y: e.y + 40, vy: -120, hp: 12, life: 12 }); } }
    if (e.hp <= 0) killFoe(e);
  }
  function killFoe(e) {
    e.dead = true; audio.sfx(e.kind === 'w' ? 'bossdie' : 'kill'); const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    burst(cx, cy, e.kind === 'w' ? 60 : 22, '255,190,120', e.kind === 'w' ? 420 : 240, e.kind === 'w' ? 1.4 : .7, 3); burst(cx, cy, 10, '255,255,255', 160, .3, 3);
    if (e.kind === 'w') { bossDefeated(); return; }
    if (Math.random() < .55) drops.push({ x: cx, y: cy, vy: -150, hp: e.kind === 't' ? 12 : 8, life: 10 });
  }
  function bossDefeated() {
    audio.boss(false); R.bossDead = true; shake = 1.2; if (bossSeal) { for (let y = 36; y <= 38; y++) lv.set(79, y, '.'); bossSeal = false; }
    for (const f of foes) if (f.kind !== 'w' && !f.dead) killFoe(f);
    for (let i = 0; i < 14; i++) setTimeout(() => { if (stopped || !boss) return; const x = boss.x + rand(0, boss.w), y = boss.y + rand(0, boss.h); burst(x, y, 16, '255,200,130', 260, .8, 3); audio.sfx('boom'); shake = .5; }, i * 170);
    setTimeout(() => { if (stopped || mode === 'dead') return; items.push({ kind: 'sig', id: 'sig', x: 93 * TS + 16, y: 36 * TS, tx: 93, ty: 36 }); toast('Something is left in the middle of the arena.', 5); audio.sfx('signal'); }, 2900);
    writeSave();
  }

  // ---------- picking things up ----------
  function takeItem(it) {
    items = items.filter((x) => x !== it);
    if (it.kind === 'sig') { mode = 'end'; endT = 0; R.done = true; writeSave(); audio.sfx('signal'); return; }
    R.taken[it.id] = true; burst(it.x, it.y, 24, ITEM_COL[it.kind], 220, .8, 2.4, 0);
    if (it.kind === 'd') { toast(it.text, 8, true); audio.sfx('pick'); return; }
    if (it.kind === 'e') { R.maxHp += 25; R.hp = R.maxHp; R.cells++; audio.sfx('item'); itemBanner = { t: 0, name: ITEM_INFO.e.name, how: ITEM_INFO.e.how + ' (' + R.cells + ' of 5)', kind: 'e' }; mode = 'item'; writeSave(); return; }
    if (it.kind === 'k') { R.keys[R.sec] = true; audio.sfx('item'); itemBanner = { t: 0, name: KEY_NAMES[R.sec] + ' KEYCARD', how: ITEM_INFO.k.how, kind: 'k' }; mode = 'item'; writeSave(); return; }
    R.ab[{ m: 'sphere', b: 'bomb', j: 'thrust' }[it.kind]] = true; audio.sfx('item');
    itemBanner = { t: 0, name: ITEM_INFO[it.kind].name, how: ITEM_INFO[it.kind].how, kind: it.kind }; mode = 'item';
    if (it.ambush) for (let i = 0; i < it.ambush.length; i++) { const f = spawnFoe({ kind: it.ambush[i], tx: it.tx + (i ? 4 : -4), ty: it.ty - 4 }); foes.push(f); }
    writeSave();
  }
  function saveHere() {
    R.save = { sec: R.sec, tx: Math.floor((p.x + p.w / 2) / TS), ty: Math.floor((p.y + p.h - 1) / TS) }; R.hp = R.maxHp; saveFlash = 1; audio.sfx('save'); writeSave(); toast('Saved. Energy restored.', 2.5);
    burst(p.x + p.w / 2, p.y + p.h / 2, 18, '120,255,200', 140, .8, 2, -60);
  }
  function dropIn() { // falling out of the secret passage lands him in the bookshelf board
    mode = 'lift'; fadeTo = 1; audio.sfx('lift');
    fadeCb = () => { const pad = loadSector(3).feats.find((q) => q.kind === '<'); enterSector(3, { tx: pad.tx, ty: pad.ty }); R.save = { sec: 3, tx: pad.tx, ty: pad.ty }; writeSave(); mode = 'play'; fadeTo = 0; };
  }
  function useLift(f) {
    mode = 'lift'; fadeTo = 1; audio.sfx('lift');
    if (lv.id === 3) { fadeCb = () => { const sp = loadSector(2).feats.find((q) => q.kind === '<'); enterSector(2, { tx: sp.tx, ty: sp.ty }); R.save = { sec: 2, tx: sp.tx, ty: sp.ty }; writeSave(); mode = 'play'; fadeTo = 0; }; return; } // back from the bookshelf: the start of the last board
    fadeCb = () => {
      const to = f.kind === '>' ? R.sec + 1 : R.sec - 1; const next = loadSector(to), pad = next.feats.find((q) => q.kind === (f.kind === '>' ? '<' : '>'));
      enterSector(to, { tx: pad.tx, ty: pad.ty }); R.save = { sec: to, tx: pad.tx, ty: pad.ty }; writeSave(); mode = 'play'; fadeTo = 0;
    };
  }

  // ---------- the machines ----------
  function updateFoes(dt) {
    const c = pc();
    for (const e of foes) {
      if (e.dead) continue; e.t += dt; e.flash = Math.max(0, e.flash - dt);
      if (e.kind === 'c') {
        e.vy += 1500 * dt; if (moveY(lv, e, e.vy * dt)) e.vy = 0; const dir = e.vx > 0 ? 1 : -1; e.face = dir;
        const ax = Math.floor((dir > 0 ? e.x + e.w + 2 : e.x - 2) / TS), row = Math.floor((e.y + e.h - 1) / TS);
        if (lv.solid(ax, row) || !lv.solid(ax, row + 1) || lv.at(ax, row + 1) === 'a' || lv.at(ax, row) === 'a') e.vx = -e.vx; if (moveX(lv, e, e.vx * dt)) e.vx = -e.vx;
      } else if (e.kind === 'f') {
        e.cd -= dt; const d = Math.hypot(c.x - (e.x + 12), c.y - (e.y + 12));
        if (e.state === 'idle') { const tx = e.hx + Math.sin(e.t * 1.3) * 34, ty = e.hy + Math.sin(e.t * 2.1) * 12; e.x += (tx - e.x) * Math.min(1, dt * 3); e.y += (ty - e.y) * Math.min(1, dt * 3); if (d < 240 && e.cd <= 0 && los(e.x + 12, e.y + 12, c.x, c.y)) { e.state = 'dive'; e.st = 0; const a = Math.atan2(c.y - e.y - 12, c.x - e.x - 12); e.dvx = Math.cos(a) * 330; e.dvy = Math.sin(a) * 330; audio.sfx('enemyshot'); } }
        else if (e.state === 'dive') { e.st += dt; const hx = moveX(lv, e, e.dvx * dt), hy = moveY(lv, e, e.dvy * dt); if (hx || hy || e.st > .8) { e.state = 'back'; e.cd = rand(1.4, 2.6); } }
        else { const dx = e.hx - e.x, dy = e.hy - e.y, dd = Math.hypot(dx, dy) || 1; moveX(lv, e, dx / dd * 170 * dt); moveY(lv, e, dy / dd * 170 * dt); if (dd < 8) e.state = 'idle'; }
        e.face = c.x > e.x ? 1 : -1;
      } else if (e.kind === 't') {
        e.cd -= dt; const ex = e.x + 14, ey = e.y + 10, d = Math.hypot(c.x - ex, c.y - ey);
        if (e.charge > 0) { e.charge -= dt; if (e.charge <= 0) { const a = Math.atan2(c.y - ey, c.x - ex); shots.push({ x: ex + Math.cos(a) * 16, y: ey + Math.sin(a) * 16, vx: Math.cos(a) * 240, vy: Math.sin(a) * 240, life: 3, own: 'e', dmg: 10 }); audio.sfx('enemyshot'); e.cd = 1.8; } }
        else if (e.cd <= 0 && d < 400 && los(ex, ey, c.x, c.y)) e.charge = .7;
      } else updateBoss(e, dt, c);
      if (!e.dead && overlap(e, p) && mode === 'play') hurt(e.kind === 'w' ? 25 : e.kind === 'f' ? 12 : 15, e.x + e.w / 2, 'foe');
    }
    foes = foes.filter((e) => !e.dead || e.kind === 'w');
  }
  function updateBoss(e, dt, c) {
    e.spin += dt * (e.phase >= 3 ? 1.6 : .5);
    if (!e.active) {
      if (c.x > 82 * TS && c.y > 24 * TS) { e.active = true; e.st = 'roar'; e.stT = 1.6; audio.boss(true); audio.sfx('bossroar'); shake = .8; for (let y = 36; y <= 38; y++) lv.set(79, y, '#'); bossSeal = true; toast('THE WARDEN', 3); }
      e.y += Math.sin(t * 1.5) * .3; return;
    }
    const ax0 = 81 * TS, ax1 = 107 * TS, ay0 = 25 * TS, ay1 = 36 * TS, rate = e.phase >= 3 ? 1.35 : 1;
    e.stT -= dt; const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    const goto_ = (tx, ty, k) => { e.x += (tx - cx) * Math.min(1, dt * k); e.y += (ty - cy) * Math.min(1, dt * k); };
    if (e.st === 'roar') { goto_(94 * TS, 29 * TS, 1.2); if (e.stT <= 0) { e.st = 'hover'; e.stT = 1.6 / rate; } }
    else if (e.st === 'hover') { goto_(94 * TS + Math.sin(t * .7 * rate) * 280, 29 * TS + Math.sin(t * 1.3) * 60, 1.6); if (e.stT <= 0) { const pool = e.phase === 1 ? ['ring', 'dash'] : e.phase === 2 ? ['ring', 'dash', 'aimed', 'summon'] : ['ring', 'dash', 'aimed', 'ring'], pick = pool[Math.floor(Math.random() * pool.length)]; e.st = pick; e.stT = pick === 'dash' ? .85 : pick === 'summon' ? 1 : .7; e.charge = 1; e.fired = false; } }
    else if (e.st === 'ring') { goto_(cx, cy, 1); e.charge = Math.max(0, e.stT / .7); if (e.stT <= 0) { const n = e.phase >= 3 ? 16 : 11, off = Math.random() * TAU; for (let i = 0; i < n; i++) { const a = off + i / n * TAU; shots.push({ x: cx, y: cy, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, life: 4, own: 'e', dmg: 12, big: true }); } audio.sfx('enemyshot'); burst(cx, cy, 20, '200,170,255', 200, .5, 3); e.st = 'hover'; e.stT = 1.5 / rate; e.charge = 0; } }
    else if (e.st === 'aimed') { e.charge = Math.max(0, e.stT / .7); if (e.stT <= 0) { const a0 = Math.atan2(c.y - cy, c.x - cx); for (const d of [-.22, 0, .22]) shots.push({ x: cx, y: cy, vx: Math.cos(a0 + d) * 300, vy: Math.sin(a0 + d) * 300, life: 3, own: 'e', dmg: 10 }); audio.sfx('enemyshot'); e.st = 'hover'; e.stT = 1.3 / rate; e.charge = 0; } }
    else if (e.st === 'summon') { e.charge = Math.max(0, e.stT / 1); if (e.stT <= 0) { if (foes.filter((f) => f.kind === 'f' && !f.dead).length < 3) for (const dx of [-120, 120]) { const f = spawnFoe({ kind: 'f', tx: Math.floor((cx + dx) / TS), ty: Math.floor(cy / TS) }); f.hx = f.x; f.hy = f.y; foes.push(f); burst(f.x + 12, f.y + 12, 12, '200,170,255', 140, .5, 2); } audio.sfx('bossroar'); e.st = 'hover'; e.stT = 1.8; e.charge = 0; } }
    else if (e.st === 'dash') { e.charge = Math.max(0, e.stT / .85); if (e.stT <= 0) { const a = Math.atan2(c.y - cy, c.x - cx); e.dvx = Math.cos(a) * 560 * rate; e.dvy = Math.sin(a) * 560 * rate; e.st = 'dashing'; e.stT = .65; e.charge = 0; audio.sfx('bossroar'); } }
    else if (e.st === 'dashing') { e.x += e.dvx * dt; e.y += e.dvy * dt; burst(e.x + e.w / 2, e.y + e.h / 2, 2, '190,150,255', 60, .4, 3, 0); if (e.stT <= 0 || e.x < ax0 - 20 || e.x + e.w > ax1 + 20 || e.y < ay0 - 40 || e.y + e.h > ay1 + 60) { e.st = 'hover'; e.stT = 1.2 / rate; shake = .3; } }
    e.x = clamp(e.x, ax0 - 30, ax1 - e.w + 30); e.y = clamp(e.y, ay0 - 40, ay1 - e.h + 60);
  }

  // ---------- one step of the world ----------
  function step(dt) {
    t += dt;
    if (mode === 'play') R.time += dt;
    fade += (fadeTo - fade) * Math.min(1, dt * 5); if (Math.abs(fadeTo - fade) < .02) { fade = fadeTo; if (fadeCb && fadeTo === 1) { const cb = fadeCb; fadeCb = null; cb(); } }
    shake = Math.max(0, shake - dt * 1.4); hurtFlash = Math.max(0, hurtFlash - dt); saveFlash = Math.max(0, saveFlash - dt * 1.6); fireFlash = Math.max(0, fireFlash - dt * 9); noteT += dt;
    if (card) { card.t += dt; if (card.t > 6) card = null; }
    if (toastQ) { toastQ.t += dt; if (toastQ.t > toastQ.secs) toastQ = null; }
    for (const q of parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += q.grav * dt; q.life -= dt; if (q.grav > 100 && !q.ring) { const tx = Math.floor(q.x / TS), ty = Math.floor((q.y + 1) / TS); if (lv && lv.solid(tx, ty) && q.vy > 0) { q.vy *= -.35; q.vx *= .6; } } }
    parts = parts.filter((q) => q.life > 0); if (parts.length > 700) parts.splice(0, parts.length - 700);
    if (mode === 'title' || mode === 'cine') { updateAmbient(dt); return; }
    if (legendGlow > 0 && mode === 'play') legendGlow = Math.max(0, legendGlow - dt);
    if (lv.id === 3 && mode === 'play') LIB.t += dt;
    if (mode === 'play' && morseWord() && morseT < morseLen(morseWord()) + 1) morseT += dt;
    if (mode === 'play') {
      hatchCool = Math.max(0, hatchCool - dt);
      if (hatchT < morseLen(HATCH_MSG, HATCH_SP) + 25) hatchT += dt;
      if (hatchT > morseLen(HATCH_MSG, HATCH_SP) + 25 && hatchCool <= 0 && underHatch()) { hatchT = -1; hatchCool = 40; } // it starts when he gets under the hatch and repeats if he comes back later
    }
    if (mode === 'pause') return;
    if (mode === 'item') { itemBanner.t += dt; if (itemBanner.t > .7 && (press.jump || press.fire || press.enter)) { mode = 'play'; itemBanner = null; } return; }
    if (mode === 'dead') { deadT += dt; if (deadT > 1.6 && fadeTo === 0) { fadeTo = 1; fadeCb = respawn; } return; }
    if (mode === 'end') { endT += dt; if (endT > 11 && !stopped) { opts.leave?.(); stopped = true; } return; }
    if (mode === 'lift') return;
    // the pilot
    inv = Math.max(0, inv - dt); fireCd = Math.max(0, fireCd - dt); morphT = Math.min(1, morphT + dt * 6);
    const inp = { x: (keys.right ? 1 : 0) - (keys.left ? 1 : 0), jump: !!keys.jump, jumpEdge: !!press.jump, downEdge: !!press.down, upEdge: !!press.up };
    if (tapJ) { // a tap of Left or Right keeps him moving for a moment (and steers him in the air); a jump is always full height
      if (!inp.x && latch.t > 0) inp.x = latch.dir;
      if (p.onGround || p.ball) latch.t = Math.max(0, latch.t - dt);
      inp.jump = true;
      if (inp.x && !p.onGround) { const tg = inp.x * (p.ball ? PH.BALL : PH.RUN), a = 2600 * dt; p.vx = p.vx < tg ? Math.min(tg, p.vx + a) : Math.max(tg, p.vx - a); } // quick air steering: one tap is enough
    }
    // Down once kneels; Down again folds into the sphere. Moving, jumping or Up stands him back up.
    if (!p.onGround || p.ball || inp.x || inp.jumpEdge) crouch = false;
    else if (press.down && !(tapJ && R.ab.sphere)) { if (!crouch) { crouch = true; inp.downEdge = false; } else if (R.ab.sphere) crouch = false; else { crouch = false; if (noteT > 2) { noteT = 0; toast('You cannot fold down yet. Look for the sphere in the Docking Ring.', 3.5); } } }
    if (lv.id === 3) { crouch = false; floatStep(dt); } else stepPilot(lv, p, inp, dt, R.ab);
    if (tapJ && !p.ball && inp.x && p.vx === 0) { // tap mode step assist: pushing into a one-tile step (or brushing its lip in the air) lifts him onto it
      const hit = (x, y) => { for (let ty = Math.floor(y / TS); ty <= Math.floor((y + p.h - 1) / TS); ty++) for (let tx = Math.floor(x / TS); tx <= Math.floor((x + p.w - 1) / TS); tx++) if (lv.solid(tx, ty)) return true; return false; };
      for (let d = 2; d <= (p.onGround ? 34 : 16); d += 2) if (!hit(p.x + inp.x * 3, p.y - d)) { p.y -= d; p.x += inp.x * 3; p.vy = Math.min(p.vy, 0); p.onGround = false; break; }
    }
    for (const ev of p.ev) {
      if (ev === 'jump') audio.sfx('jump'); else if (ev === 'dj') { audio.sfx('dj'); burst(p.x + p.w / 2, p.y + p.h, 14, '120,220,255', 140, .4, 2.4, 300); } else if (ev === 'morph') { audio.sfx('morph'); morphT = 0; burst(p.x + p.w / 2, p.y + p.h - 12, 14, '120,220,255', 120, .4, 2, 0); } else if (ev === 'unmorph') { audio.sfx('unmorph'); morphT = 0; } else if (ev.startsWith('land')) { latch.t = Math.min(latch.t, .15); audio.sfx('land'); burst(p.x + p.w / 2, p.y + p.h, 6, '200,210,225', 80, .4, 2, 200, false); }
    }
    if (!p.onGround && !p.ball && p.airJumps && p.vy < 0 && Math.random() < .6) burst(p.x + p.w / 2, p.y + p.h, 1, '255,200,120', 60, .3, 2.6, 200);
    if (keys.fire && !p.ball && fireCd <= 0) fireShot(); else if (press.fire && p.ball && R.ab.bomb) placeBomb();
    if (press.fire && p.ball && !R.ab.bomb && Math.random() < .01) { /* nothing */ }
    // interact: save stations and lifts
    const cx = p.x + p.w / 2, cyy = p.y + p.h - 4;
    if ((press.up || press.use) && p.onGround) for (const f of lv.feats) { if (Math.abs(f.tx * TS + 16 - cx) < 22 && Math.abs((f.ty + 1) * TS - 6 - cyy) < 30) { if (f.kind === 's') { saveHere(); break; } if (!p.ball) { useLift(f); break; } } }
    // hazards
    { const x0 = Math.floor(p.x / TS), x1 = Math.floor((p.x + p.w - 1) / TS), y0 = Math.floor(p.y / TS), y1 = Math.floor((p.y + p.h - 1) / TS); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const ch = lv.at(x, y); if (ch === 'a') hurt(10, p.x, 'acid'); else if (ch === '^' && p.y + p.h > y * TS + 14) { hurt(20, p.x + p.w / 2 + (Math.random() - .5) * 40, 'spike'); p.vy = -420; } } }
    // items
    for (const it of items) { const bob = Math.sin(t * 2 + it.tx) * 3; if (Math.hypot(it.x - cx, it.y + bob - (p.y + p.h / 2)) < 24) { takeItem(it); break; } }
    for (const d of drops) { d.vy += 500 * dt; d.y += d.vy * dt; if (lv.solid(Math.floor(d.x / TS), Math.floor((d.y + 5) / TS))) { d.y = Math.floor((d.y + 5) / TS) * TS - 5; d.vy = 0; } d.life -= dt; if (Math.hypot(d.x - cx, d.y - (p.y + p.h / 2)) < 20) { R.hp = Math.min(R.maxHp, R.hp + d.hp); d.life = 0; audio.sfx('heal'); burst(d.x, d.y, 6, '120,255,160', 100, .4, 2, -50); } }
    drops = drops.filter((d) => d.life > 0);
    // bombs
    for (const b of bombs) { b.t -= dt; if (b.t <= 0) { b.dead = true; explode(b); } } bombs = bombs.filter((b) => !b.dead);
    // shots
    for (const s of shots) {
      const n = Math.ceil(Math.hypot(s.vx, s.vy) * dt / 10);
      for (let i = 0; i < n && !s.dead; i++) {
        s.x += s.vx * dt / n; s.y += s.vy * dt / n; const tx = Math.floor(s.x / TS), ty = Math.floor(s.y / TS), ch = lv.at(tx, ty);
        if (lv.solid(tx, ty)) {
          s.dead = true; burst(s.x, s.y, 5, s.own === 'p' ? '150,235,255' : '255,160,100', 120, .3, 1.8, 0);
          if (s.own === 'p') { if (ch === 'D') openDoorStack(tx, ty); else if (ch === 'L') { if (R.keys[R.sec]) { openDoorStack(tx, ty); toast(KEY_NAMES[R.sec] + ' KEYCARD ACCEPTED', 2.5); } else { toast('LOCKED. ' + KEY_NAMES[R.sec] + ' KEYCARD REQUIRED.', 2.5); audio.sfx('deny'); } } else if (ch === 'S') breakBlock(tx, ty); }
        } else if (s.own === 'p') { for (const e of foes) if (!e.dead && s.x > e.x - 4 && s.x < e.x + e.w + 4 && s.y > e.y - 14 && s.y < e.y + e.h + 14) { hitFoe(e, s.dmg, s.x - s.vx); s.dead = true; break; } }
        else if (mode === 'play' && s.x > p.x && s.x < p.x + p.w && s.y > p.y && s.y < p.y + p.h) { hurt(s.dmg, s.x - s.vx, 'shot'); s.dead = true; burst(s.x, s.y, 8, '255,160,100', 120, .3, 2); }
      }
      s.life -= dt; if (s.life <= 0) s.dead = true;
    }
    shots = shots.filter((s) => !s.dead);
    updateFoes(dt);
    if (lv.id === 2 && mode === 'play' && p.x > 27 * TS && p.y > 46 * TS) dropIn(); // out of the bottom of the secret passage
    if (R.hp > 0 && p.y > lv.h * TS + 100) { R.hp = 0; die(); }
    // camera
    const look = p.face * 70, ty = p.y + p.h / 2 - H / 2 - 20 + (p.vy > 380 ? 60 : 0);
    cam.x += (clamp(p.x + p.w / 2 + look - W / 2, 0, lv.w * TS - W) - cam.x) * Math.min(1, dt * 5); cam.y += (clamp(ty, 0, lv.h * TS - H) - cam.y) * Math.min(1, dt * 4.5);
    if (((t * 60) | 0) % 5 === 0) revealMap(false);
    for (const k in press) press[k] = false;
  }
  function updateAmbient() { for (const k in press) press[k] = false; }

  // ---------- drawing ----------
  const isCover = (c) => c === 'W' || c === 'V', solidAt = (x, y) => lv.solid(x, y) || isCover(lv.at(x, y));
  function drawWorld(emit) {
    const th = lv.theme, x0 = Math.floor(cam.x / TS), y0 = Math.floor(cam.y / TS), x1 = th === 3 ? -1 : Math.min(lv.w - 1, x0 + 31), y1 = Math.min(lv.h - 1, y0 + 18); // the library has no tiles: the picture is the room
    if (th !== 3 && holeOk) { const ws = windowsOf(lv), main = ws.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), ws[0]); ws.forEach((r, i) => drawWindowView(r, emit, false, r !== main || r.w < 12 * TS, i % 2)); } // only the biggest window of a board looks out at the black hole; the others see plain space
    for (let ty = y0; ty <= y1; ty++) for (let tx = Math.max(0, x0); tx <= x1; tx++) {
      const ch = lv.grid[ty][tx], px = tx * TS, py = ty * TS;
      if (ch === 'o') {
        g.fillStyle = 'rgba(160,210,255,.035)'; g.fillRect(px, py, TS, TS);
        const fr = (a, b, c, d) => { g.fillStyle = 'rgba(10,14,22,.95)'; g.fillRect(a, b, c, d); g.fillStyle = 'rgba(190,220,255,.35)'; };
        if (lv.at(tx, ty - 1) !== 'o') { fr(px, py, TS, 5); g.fillRect(px, py + 5, TS, 1); } if (lv.at(tx, ty + 1) !== 'o') { fr(px, py + TS - 5, TS, 5); g.fillRect(px, py + TS - 6, TS, 1); }
        if (lv.at(tx - 1, ty) !== 'o') { fr(px, py, 5, TS); g.fillRect(px + 5, py, 1, TS); } if (lv.at(tx + 1, ty) !== 'o') { fr(px + TS - 5, py, 5, TS); g.fillRect(px + TS - 6, py, 1, TS); }
        if (th !== 0 && (tx % 5 === 0 && lv.at(tx, ty - 1) === 'o' || tx % 5 === 0 && lv.at(tx, ty + 1) === 'o')) { g.fillStyle = 'rgba(10,14,22,.9)'; g.fillRect(px + 13, py, 6, TS); g.fillStyle = 'rgba(190,220,255,.25)'; g.fillRect(px + 14, py, 1, TS); }
        continue;
      }
      if (ch === '#') { const m = (solidAt(tx, ty - 1) ? 0 : 1) | (solidAt(tx + 1, ty) ? 0 : 2) | (solidAt(tx, ty + 1) ? 0 : 4) | (solidAt(tx - 1, ty) ? 0 : 8), hh = hash(tx, ty) % 9; g.drawImage(tileSprite(th, m, [0, 0, 0, 1, 2, 3, 4, 0, 0][hh]), px, py, TS, TS); continue; }
      if (ch === 'B' || ch === 'S') { g.drawImage(blockSprite(th, ch), px, py, TS, TS); continue; }
      if (isCover(ch)) { g.drawImage(backSprite(th, 0), px, py, TS, TS); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(px, py, TS, TS); continue; } // the secret passage: dark inside, the wall is drawn over the pilot later
      const hb = hash(tx, ty) % 12; g.drawImage(backSprite(th, hb < 7 ? 0 : hb - 6), px, py, TS, TS);
      if (ch === 'D' || ch === 'L') continue;
      if (ch === 'a') { const col = th === 0 ? '150,255,70' : th === 1 ? '50,200,255' : '255,80,220'; const gr = g.createLinearGradient(0, py, 0, py + TS); gr.addColorStop(0, `rgba(${col},.25)`); gr.addColorStop(1, `rgba(${col},.7)`); g.fillStyle = gr; g.fillRect(px, py + 9, TS, TS - 9); g.strokeStyle = `rgba(${col},1)`; g.lineWidth = 2; g.beginPath(); for (let k = 0; k <= 8; k++) { const yy = py + 9 + Math.sin(t * 3 + (px + k * 4) * .08) * 1.8; g[k ? 'lineTo' : 'moveTo'](px + k * 4, yy); } g.stroke(); emit(() => { glowDot(g, px + 16, py + 12, 34, col, .45); if (th === 1 && ((t * 8 + tx) | 0) % 7 === 0) { g.strokeStyle = 'rgba(200,250,255,.9)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(px + 6, py + 10); g.lineTo(px + 14, py + 3); g.lineTo(px + 18, py + 8); g.lineTo(px + 26, py); g.stroke(); } }); }
      else if (ch === '^') { const col = th === 2 ? '#b98cff' : '#8d98ab'; g.fillStyle = col; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(px + k * 8, py + TS); g.lineTo(px + k * 8 + 4, py + 14); g.lineTo(px + k * 8 + 8, py + TS); g.fill(); } g.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 0; k < 4; k++) g.fillRect(px + k * 8 + 4, py + 14, 1, 14); emit(() => { glowDot(g, px + 16, py + 20, 20, th === 2 ? '190,140,255' : '255,120,100', .22); }); }
    }
    // doors drawn on top of the back wall
    for (let ty = y0; ty <= y1; ty++) for (let tx = Math.max(0, x0); tx <= x1; tx++) { const ch = lv.grid[ty][tx]; if (ch === 'D' || ch === 'L') drawDoorTile(g, ch, tx * TS, ty * TS, th, R.keys[R.sec], t, emit, lv.at(tx, ty - 1) === ch, lv.at(tx, ty + 1) === ch); }
    // consoles, lifts
    if (th !== 3) for (const f of lv.feats) {
      const px = f.tx * TS, py = (f.ty + 1) * TS; if (px < cam.x - 60 || px > cam.x + W + 60 || py < cam.y - 40 || py > cam.y + H + 160) continue;
      if (f.kind === 's') {
        g.fillStyle = '#2b3342'; g.fillRect(px + 7, py - 36, 18, 36); g.fillStyle = '#566177'; g.fillRect(px + 7, py - 36, 18, 3); g.fillStyle = '#0b1018'; g.fillRect(px + 10, py - 30, 12, 14);
        emit(() => { const a = .55 + Math.sin(t * 3) * .15 + saveFlash * .3; g.fillStyle = `rgba(110,255,200,${a})`; g.fillRect(px + 11, py - 29, 10, 12); glowDot(g, px + 16, py - 20, 56, '110,255,200', .35 + saveFlash * .5); g.strokeStyle = `rgba(110,255,200,${.5 + Math.sin(t * 2) * .2})`; g.lineWidth = 1.4; g.beginPath(); g.ellipse(px + 16, py - 44 + Math.sin(t * 2) * 2, 9, 3, 0, 0, TAU); g.stroke(); });
      } else {
        g.fillStyle = '#313a49'; g.fillRect(px - 2, py - 5, 36, 5); g.fillStyle = '#6b7a93'; g.fillRect(px - 2, py - 5, 36, 1.5);
        emit(() => { const a = .5 + Math.sin(t * 3) * .12; const lg = g.createLinearGradient(0, py - 100, 0, py); lg.addColorStop(0, 'rgba(120,200,255,0)'); lg.addColorStop(1, `rgba(120,200,255,${a * .5})`); g.fillStyle = lg; g.fillRect(px + 2, py - 100, 28, 98); g.fillStyle = `rgba(160,225,255,${a})`; g.fillRect(px, py - 6, 32, 2); glowDot(g, px + 16, py - 8, 44, '120,200,255', .4); g.fillStyle = 'rgba(210,240,255,.9)'; g.font = '700 11px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText(f.kind === '>' ? 'DOWN' : 'UP', px + 16, py - 62 + Math.sin(t * 3) * 2); g.textAlign = 'left'; });
      }
    }
    // things to find
    for (const it of items) {
      if (it.x < cam.x - 50 || it.x > cam.x + W + 50 || it.y < cam.y - 50 || it.y > cam.y + H + 50) continue;
      const bob = Math.sin(t * 2 + it.tx) * 3, x = it.x, y = it.y + bob, col = ITEM_COL[it.kind];
      if (it.kind !== 'd' && it.kind !== 'sig') { g.fillStyle = '#313a49'; g.fillRect(x - 11, it.y + 12, 22, 4); g.fillStyle = '#6b7a93'; g.fillRect(x - 11, it.y + 12, 22, 1.2); }
      emit(() => {
        glowDot(g, x, y, it.kind === 'sig' ? 120 : 62, col, .55 + Math.sin(t * 4) * .1);
        g.save(); g.translate(x, y);
        if (it.kind === 'm') { g.strokeStyle = `rgba(${col},1)`; g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.stroke(); g.beginPath(); g.ellipse(0, 0, 8, 3, t, 0, TAU); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 3, 0, TAU); g.fill(); }
        else if (it.kind === 'b') { g.fillStyle = `rgba(${col},1)`; g.beginPath(); g.arc(0, 2, 7, 0, TAU); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(3, -4); g.quadraticCurveTo(6, -9, 9, -7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(9, -8, 2 + Math.sin(t * 12), 0, TAU); g.fill(); }
        else if (it.kind === 'j') { g.fillStyle = `rgba(${col},1)`; for (let k = 0; k < 2; k++) { g.beginPath(); g.moveTo(-7, 6 - k * 7); g.lineTo(0, -3 - k * 7); g.lineTo(7, 6 - k * 7); g.lineTo(0, 2 - k * 7); g.closePath(); g.fill(); } }
        else if (it.kind === 'e') { g.fillStyle = `rgba(${col},1)`; g.fillRect(-5, -8, 10, 16); g.fillRect(-2, -10, 4, 2); g.fillStyle = '#fff'; g.fillRect(-1, -4, 2, 8); }
        else if (it.kind === 'k') { g.rotate(Math.sin(t * 2) * .2); g.fillStyle = THEMES[R.sec].key; g.fillRect(-9, -6, 18, 12); g.fillStyle = '#fff'; g.fillRect(-6, -3, 6, 2); g.fillRect(-6, 1, 12, 1.5); }
        else if (it.kind === 'd') { g.fillStyle = `rgba(${col},${.6 + Math.sin(t * 6) * .3})`; g.fillRect(-5, -7, 10, 14); g.fillStyle = '#fff'; g.fillRect(-3, -4, 6, 1); g.fillRect(-3, -1, 6, 1); }
        else { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 13 + Math.sin(t * 5) * 2, 0, TAU); g.fill(); g.strokeStyle = 'rgba(255,240,200,.8)'; g.lineWidth = 2; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(0, 0, 26, 8, t * .8 + k * 1.05, 0, TAU); g.stroke(); } }
        g.restore();
        for (let k = 0; k < 3; k++) { const a = t * 1.7 + k * 2.09; g.fillStyle = `rgba(${col},.8)`; g.fillRect(x + Math.cos(a) * 15, y + Math.sin(a) * 9, 1.6, 1.6); }
      });
    }
    // drops, bombs
    for (const d of drops) emit(() => { glowDot(g, d.x, d.y, 16, '120,255,170', .8); g.fillStyle = '#d8ffe6'; g.beginPath(); g.arc(d.x, d.y, 3.4, 0, TAU); g.fill(); });
    for (const b of bombs) { g.fillStyle = '#222a35'; g.beginPath(); g.arc(b.x, b.y, 6, 0, TAU); g.fill(); emit(() => { const bl = Math.sin(((b.f - b.t) * (9 + (b.f - b.t) * 9))) > 0; glowDot(g, b.x, b.y, 24, bl ? '255,90,60' : '255,170,90', bl ? .9 : .4); g.fillStyle = bl ? '#fff' : '#ff8a4d'; g.beginPath(); g.arc(b.x, b.y - 1, 2.4, 0, TAU); g.fill(); }); }
    // machines
    for (const e of foes) {
      if (e.dead || e.x < cam.x - 150 || e.x > cam.x + W + 150) continue; const c = pc();
      if (e.kind === 'c') drawCrawler(g, e, t, emit); else if (e.kind === 'f') drawFlyer(g, e, t, emit, c.x, c.y); else if (e.kind === 't') drawTurret(g, e, t, emit, c.x, c.y); else drawBoss(g, e, t, emit, c.x, c.y);
    }
    // the pilot
    const x0c = Math.max(0, Math.floor(cam.x / TS)), x1c = Math.min(lv.w - 1, x0c + 31), y0c = Math.max(0, Math.floor(cam.y / TS)), y1c = Math.min(lv.h - 1, y0c + 18), hc = lv.at(Math.floor((p.x + p.w / 2) / TS), Math.floor((p.y + p.h / 2) / TS)), hiding = hc === 'W' || hc === 'V';
    if (mode !== 'dead') { const po = { t, aim: keys.up && !p.ball ? 'up' : 'side', crouch, fire: fireFlash, blink: inv > 0 && inv < 1.2 ? inv : 0, morphT, refl: reflLights(), light: hatchT >= 0 && hatchT <= morseLen(HATCH_MSG, HATCH_SP) ? morseLight(hatchT, HATCH_MSG, HATCH_SP) : morseWord() ? morseLight(morseT, morseWord()) : 0 }; if (lv.theme === 3) drawLibPilot(po, emit); else drawPilot(g, p, po, hiding ? () => {} : emit); }
    if (lv.theme !== 3) for (let ty = y0c; ty <= y1c; ty++) for (let tx = x0c; tx <= x1c; tx++) { const ch = lv.grid[ty][tx]; if (ch === 'W') g.drawImage(tileSprite(lv.theme, 0, 0), tx * TS, ty * TS, TS, TS); else if (ch === 'V') g.drawImage(ventSprite(lv.theme), tx * TS, ty * TS, TS, TS); } // wall over the secret passage, with vents you can see him through
    if (lv.theme === 3) drawLibProps(emit);
    // shots
    for (const s of shots) emit(() => {
      if (s.own === 'p') { g.strokeStyle = 'rgba(160,240,255,.9)'; g.lineWidth = 3.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(s.x - s.vx * .03, s.y - s.vy * .03); g.lineTo(s.x, s.y); g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1.4; g.stroke(); glowDot(g, s.x, s.y, 22, '120,225,255', .8); }
      else { glowDot(g, s.x, s.y, s.big ? 26 : 18, s.big ? '190,140,255' : '255,140,70', .9); g.fillStyle = '#fff'; g.beginPath(); g.arc(s.x, s.y, s.big ? 4.4 : 3, 0, TAU); g.fill(); }
    });
    // particles
    for (const q of parts) { const a = clamp(q.life / q.max, 0, 1); if (q.ring) { emit(() => { g.strokeStyle = `rgba(${q.col},${a})`; g.lineWidth = 4 * a; g.beginPath(); g.arc(q.x, q.y, q.size * (1 - a), 0, TAU); g.stroke(); }); continue; } if (q.add) emit(() => { g.fillStyle = `rgba(${q.col},${a})`; g.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); }); else { g.fillStyle = `rgba(${q.col},${a})`; g.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); } }
  }
  // the lights the pilot's gold visor can mirror: lamps, shots, bombs, glowing items and pads, foes, blasts
  function reflLights() {
    const out = [], hx = p.x + p.w / 2, hy = p.y + p.h - 38, near = (x, y, r) => Math.abs(x - hx) < r * 1.3 && Math.abs(y - hy) < r * 1.3;
    for (const l of lampList) if (near(l.x, l.y, l.r)) out.push({ x: l.x, y: l.y, r: l.r, c: l.c, a: 1 });
    for (const s of shots) if (near(s.x, s.y, 90)) out.push({ x: s.x, y: s.y, r: 90, c: s.own === 'p' ? [110, 210, 255] : [255, 140, 80], a: 1 });
    for (const b of bombs) out.push({ x: b.x, y: b.y, r: 110, c: [255, 150, 80], a: .8 });
    for (const it of items) if (near(it.x, it.y, 110)) out.push({ x: it.x, y: it.y, r: 110, c: ITEM_COL[it.kind].split(',').map(Number), a: .8 });
    for (const f of lv.feats) { const x = f.tx * TS + 16, y = (f.ty + 1) * TS - 20; if (near(x, y, 150)) out.push({ x, y, r: 150, c: f.kind === 's' ? [110, 255, 200] : [120, 200, 255], a: .9 }); }
    for (const e of foes) if (!e.dead) { const x = e.x + e.w / 2, y = e.y + e.h / 2; if (near(x, y, e.kind === 'w' ? 340 : 80)) out.push({ x, y, r: e.kind === 'w' ? 340 : 80, c: e.kind === 'w' ? [190, 130, 255] : [255, 120, 70], a: .8 }); }
    for (const q of parts) if (q.ring && near(q.x, q.y, 160)) out.push({ x: q.x, y: q.y, r: 160, c: [255, 200, 130], a: q.life / q.max });
    out.sort((u, v) => Math.hypot(u.x - hx, u.y - hy) / u.r - Math.hypot(v.x - hx, v.y - hy) / v.r);
    return out.slice(0, 5);
  }
  function lightPass() {
    const T = THEMES[lv.theme], am = T.ambient; lm.setTransform(1, 0, 0, 1, 0, 0); lm.globalCompositeOperation = 'source-over'; lm.fillStyle = `rgb(${am[0]},${am[1]},${am[2]})`; lm.fillRect(0, 0, 480, 270); lm.globalCompositeOperation = 'lighter';
    const L = (x, y, r, c, a = 1) => { const sx = (x - cam.x) / 2, sy = (y - cam.y) / 2, sr = r / 2; if (sx < -sr || sx > 480 + sr || sy < -sr || sy > 270 + sr) return; const gr = lm.createRadialGradient(sx, sy, 0, sx, sy, sr); gr.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a})`); gr.addColorStop(.55, `rgba(${c[0]},${c[1]},${c[2]},${a * .35})`); gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`); lm.fillStyle = gr; lm.fillRect(sx - sr, sy - sr, sr * 2, sr * 2); };
    for (const l of lampList) L(l.x, l.y, l.r * (1 + Math.sin(t * 7 + l.ph) * .015), l.c, .95);
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2; if (mode !== 'dead') { if (p.ball) L(cx, cy, 120, [255, 190, 120], .85); else L(cx + p.face * 14, cy - 8, 230, [205, 230, 255], .9); }
    for (const s of shots) L(s.x, s.y, s.big ? 90 : 70, s.own === 'p' ? [100, 200, 255] : [255, 130, 70], .9);
    for (const b of bombs) L(b.x, b.y, 80, [255, 140, 70], .5 + Math.sin(((b.f - b.t) * (9 + (b.f - b.t) * 9))) * .3);
    for (const it of items) L(it.x, it.y, 100, ITEM_COL[it.kind].split(',').map(Number), .7);
    for (const f of lv.feats) { const px = f.tx * TS + 16, py = (f.ty + 1) * TS - 20; L(px, py, f.kind === 's' ? 130 : 150, f.kind === 's' ? [110, 255, 200] : [120, 200, 255], .75 + saveFlash * .5); }
    for (const e of foes) { if (e.dead) continue; const ex = e.x + e.w / 2, ey = e.y + e.h / 2; if (e.kind === 'w') L(ex, ey, 340, e.phase >= 3 ? [255, 90, 120] : [170, 120, 255], .95); else L(ex, ey, 70, e.kind === 't' ? [255, 90, 70] : [255, 120, 70], .55); }
    for (const q of parts) { if (q.ring) L(q.x, q.y, q.size * 3, [255, 200, 130], q.life / q.max); else if (q.size > 2.4 && q.add && q.life > .2) L(q.x, q.y, 30, q.col.split(',').map(Number), .35); }
    for (const d of drops) L(d.x, d.y, 40, [120, 255, 170], .6);
    // acid and doors glow into the room
    const x0 = Math.floor(cam.x / TS), y0 = Math.floor(cam.y / TS);
    for (let ty = y0; ty <= Math.min(lv.h - 1, y0 + 17); ty++) for (let tx = Math.max(0, x0); tx <= Math.min(lv.w - 1, x0 + 30); tx++) { const ch = lv.grid[ty][tx]; if (ch === 'a') L(tx * TS + 16, ty * TS + 14, 70, lv.theme === 0 ? [140, 255, 70] : lv.theme === 1 ? [50, 190, 255] : [255, 80, 220], .5); else if ((ch === 'D' || ch === 'L') && lv.at(tx, ty - 1) !== ch) L(tx * TS + 16, ty * TS + 48, 80, ch === 'L' ? rgb(THEMES[lv.theme].key) : [90, 210, 255], .5); }
    if (hurtFlash > 0) { lm.globalCompositeOperation = 'lighter'; lm.fillStyle = `rgba(120,10,10,${hurtFlash * .5})`; lm.fillRect(0, 0, 480, 270); }
    g.save(); g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); g.globalCompositeOperation = 'multiply'; g.drawImage(lmC, 0, 0, W, H); g.restore();
  }
  function hudText(s, x, y, size = 13, col = '#dff3ff', align = 'left', bold = 600) { g.font = `${bold} ${size}px ui-monospace, Menlo, Consolas, monospace`; g.textAlign = align; g.fillStyle = col; g.fillText(s, x, y); g.textAlign = 'left'; }
  function drawHud() {
    const T = THEMES[R.sec], k = cv.width / W;
    // energy
    g.fillStyle = 'rgba(4,10,22,.62)'; g.fillRect(16, 14, 230, 46); g.strokeStyle = 'rgba(140,200,255,.35)'; g.strokeRect(16.5, 14.5, 230, 46);
    hudText('ENERGY', 26, 31, 11, 'rgba(160,210,255,.8)'); hudText(String(Math.ceil(R.hp)).padStart(3, '0'), 232, 31, 15, R.hp / R.maxHp < .3 ? '#ff7a7a' : '#fff', 'right', 700);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(26, 38, 210, 8); const w = 210 * R.hp / R.maxHp, gr = g.createLinearGradient(26, 0, 236, 0); gr.addColorStop(0, '#46d6ff'); gr.addColorStop(1, R.hp / R.maxHp < .3 ? '#ff5c5c' : '#9bffd2'); g.fillStyle = gr; g.fillRect(26, 38, w, 8);
    for (let i = 0; i < 5; i++) { g.fillStyle = i < R.cells ? '#ffe45c' : 'rgba(255,255,255,.14)'; g.beginPath(); g.arc(32 + i * 12, 54, 3.2, 0, TAU); g.fill(); }
    // forms and tools
    const ico = [['sphere', 'SPH'], ['bomb', 'BMB'], ['thrust', 'THR']]; ico.forEach(([a, l], i) => { const x = 140 + i * 34; g.fillStyle = R.ab[a] ? 'rgba(80,200,255,.25)' : 'rgba(255,255,255,.05)'; g.fillRect(x, 48, 30, 11); hudText(l, x + 15, 57, 9, R.ab[a] ? '#bff0ff' : 'rgba(255,255,255,.2)', 'center'); });
    if (R.keys[R.sec]) hudText(KEY_NAMES[R.sec] + ' KEY', 26, 74, 10, T.key);
    // minimap
    const mw = 60, mh = 32, ms = 3, mx = W - mw * ms - 16, my = 14, tx0 = Math.floor((p.x + p.w / 2) / TS) - mw / 2, ty0 = Math.floor((p.y + p.h / 2) / TS) - mh / 2;
    g.fillStyle = 'rgba(4,10,22,.62)'; g.fillRect(mx - 2, my - 2, mw * ms + 4, mh * ms + 4); g.strokeStyle = 'rgba(140,200,255,.35)'; g.strokeRect(mx - 1.5, my - 1.5, mw * ms + 3, mh * ms + 3);
    g.save(); g.beginPath(); g.rect(mx, my, mw * ms, mh * ms); g.clip();
    for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) { const x = tx0 + i, y = ty0 + j; if (x < 0 || y < 0 || x >= lv.w || y >= lv.h || !seen[y * lv.w + x]) continue; const ch = lv.at(x, y); let c;
      if (ch === 'D') c = '#52d8ff'; else if (ch === 'L') c = T.key; else if (ch === 'a' || ch === '^') c = '#7fe36a'; else if (lv.solid(x, y) || ch === 'W' || ch === 'V') { const sl = (a, b) => lv.solid(a, b) || lv.at(a, b) === 'W' || lv.at(a, b) === 'V'; c = (sl(x, y - 1) && sl(x, y + 1) && sl(x - 1, y) && sl(x + 1, y)) ? '#16294a' : '#6f93c0'; } else c = '#274a7a'; g.fillStyle = c; g.fillRect(mx + i * ms, my + j * ms, ms, ms); }
    for (const f of lv.feats) { const x = f.tx - tx0, y = f.ty - ty0; if (seen[f.ty * lv.w + f.tx] && x >= 0 && x < mw && y >= 0 && y < mh) { g.fillStyle = f.kind === 's' ? '#6fffc8' : '#ffffff'; g.fillRect(mx + x * ms - 1, my + y * ms - 1, ms + 2, ms + 2); } }
    for (const it of items) { if (it.kind === 'sig' || !seen[it.ty * lv.w + it.tx]) continue; const x = it.tx - tx0, y = it.ty - ty0; if (x >= 0 && x < mw && y >= 0 && y < mh) { g.fillStyle = it.kind === 'd' ? '#79c8ff' : '#ffe45c'; g.fillRect(mx + x * ms, my + y * ms, ms, ms); } }
    if (Math.floor(t * 3) % 2 === 0) { g.fillStyle = '#fff'; g.fillRect(mx + (mw / 2) * ms - 1, my + (mh / 2) * ms - 1, ms + 2, ms + 2); }
    g.restore(); hudText(lv.name, mx, my + mh * ms + 14, 10, 'rgba(160,210,255,.7)');
    // mission card
    if (card) { const a = Math.min(1, card.t / .8) * Math.min(1, (6 - card.t) / .8); g.save(); g.globalAlpha = a; hudText(card.title, W / 2, 140, 13, T.key, 'center', 700); hudText(card.sub, W / 2, 182, 38, '#ffffff', 'center', 700); g.fillStyle = T.key; g.fillRect(W / 2 - 60, 196, 120, 2); hudText(card.goal, W / 2, 224, 13, 'rgba(210,235,255,.9)', 'center'); g.restore(); }
    // toast / log text
    if (toastQ) { const a = Math.min(1, toastQ.t / .3) * Math.min(1, (toastQ.secs - toastQ.t) / .5); const txt = toastQ.type ? toastQ.text.slice(0, Math.floor(toastQ.t * 46)) : toastQ.text; g.save(); g.globalAlpha = a; g.font = '600 13px ui-monospace, Menlo, Consolas, monospace'; const lines = wrap(toastQ.text, 62), sub = wrap(txt, 62); const bw = Math.min(W - 80, Math.max(...lines.map((l) => g.measureText(l).width)) + 36), bh = lines.length * 19 + 18; g.fillStyle = 'rgba(4,10,22,.78)'; g.fillRect(W / 2 - bw / 2, H - 40 - bh, bw, bh); g.fillStyle = toastQ.type ? '#79c8ff' : T.key; g.fillRect(W / 2 - bw / 2, H - 40 - bh, 3, bh); sub.forEach((l, i) => hudText(l, W / 2 - bw / 2 + 18, H - 40 - bh + 24 + i * 19, 13, '#e8f4ff')); g.restore(); }
    // controls legend (always on screen)
    { const L = lv.id === 3 ? [['\u2190 \u2192 \u2191 \u2193 / WASD', 'Float'], ['Space / Z', 'Deeper'], ['X / J / Left click', 'Back toward you'], ['Touch the glowing notes', 'Collect'], ['Touch the portal', 'Leave'], ['Esc', 'Pause']] : [['\u2190 \u2192 / A D', 'Move'], ['Space / Z / Right click', 'Jump'], ['X / J / Left click', p.ball ? (R.ab.bomb ? 'Bomb' : 'Fire') : 'Fire'], [p.ball ? '\u2191' : '\u2193', p.ball ? 'Stand up' : R.ab.sphere ? 'Sphere' : 'Sphere (not found yet)'], ['\u2191 / E', 'Aim up / Use'], ['Esc', 'Pause']]; g.font = '600 11px ui-monospace, Menlo, Consolas, monospace';
      let tw = 0; for (const [a, b] of L) tw += g.measureText(a).width + g.measureText(b).width + 26; tw -= 14; let x = W / 2 - tw / 2; g.fillStyle = 'rgba(4,10,22,.6)'; g.fillRect(x - 12, H - 24, tw + 24, 20);
      if (legendGlow > 0) { const a = Math.min(1, legendGlow / 1.2) * (.55 + .45 * Math.sin(t * 7)); g.save(); g.shadowColor = 'rgba(120,210,255,.95)'; g.shadowBlur = 16; g.strokeStyle = `rgba(150,220,255,${a})`; g.lineWidth = 1.5; g.strokeRect(x - 12.5, H - 24.5, tw + 25, 21); g.restore(); }
      for (const [a, b] of L) { g.fillStyle = '#ffe9a8'; g.textAlign = 'left'; g.fillText(a, x, H - 10); x += g.measureText(a).width + 6; g.fillStyle = 'rgba(205,230,255,.85)'; g.fillText(b, x, H - 10); x += g.measureText(b).width + 20; } }
    // boss bar
    if (boss && boss.active && !boss.dead) { const bw = 420, bx = W / 2 - bw / 2, by = 0; g.fillStyle = 'rgba(4,10,22,.7)'; g.fillRect(bx - 4, 464, bw + 8, 22); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(bx, 470, bw, 10); const gg = g.createLinearGradient(bx, 0, bx + bw, 0); gg.addColorStop(0, '#8b3dff'); gg.addColorStop(1, '#ff6a8a'); g.fillStyle = gg; g.fillRect(bx, 470, bw * Math.max(0, boss.hp) / boss.max, 10); hudText('THE WARDEN', W / 2, 462, 11, '#d8c8ff', 'center', 700); }
  }
  function wrap(s, n) { const out = []; let line = ''; for (const w of s.split(' ')) { if ((line + ' ' + w).trim().length > n) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); } if (line) out.push(line); return out; }
  function overlayBox(title, lines, sub) {
    g.fillStyle = 'rgba(2,6,16,.72)'; g.fillRect(0, 0, W, H); hudText(title, W / 2, 230, 34, '#fff', 'center', 700); lines.forEach((l, i) => hudText(l, W / 2, 272 + i * 22, 14, 'rgba(210,235,255,.9)', 'center')); if (sub) hudText(sub, W / 2, 400, 12, 'rgba(160,210,255,.6)', 'center');
  }
  // clean === true draws the world only (no HUD, title or overlays): the opening cutscene hands over to this exact picture.
  function draw(clean) {
    const k = cv.width / W; g.setTransform(k, 0, 0, k, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; emitQ.length = 0;
    const emit = (fn) => emitQ.push(fn);
    backdrops[lv.theme].draw(g, cam.x, cam.y, t);
    const sx = shake > 0 ? (Math.random() - .5) * 12 * shake : 0, sy = shake > 0 ? (Math.random() - .5) * 12 * shake : 0, ox = Math.round(-cam.x + sx), oy = Math.round(-cam.y + sy);
    const setCam = () => { g.setTransform(k, 0, 0, k, ox * k, oy * k); }; setCam();
    // the lamp fixtures
    drawWorld(emit);
    for (const l of lampList) if (l.x > cam.x - 40 && l.x < cam.x + W + 40) { g.fillStyle = '#10151d'; g.fillRect(l.x - 9, l.y - 6, 18, 6); emit(() => { g.fillStyle = `rgba(${l.c[0]},${l.c[1]},${l.c[2]},.95)`; g.fillRect(l.x - 7, l.y - 1, 14, 3); glowDot(g, l.x, l.y + 3, 26, l.c.join(','), .55); }); }
    g.setTransform(k, 0, 0, k, 0, 0); lightPass(); setCam();
    g.globalCompositeOperation = 'lighter'; for (const fn of emitQ) fn(); g.globalCompositeOperation = 'source-over';
    g.setTransform(k, 0, 0, k, 0, 0);
    // bloom and vignette
    blAc.globalCompositeOperation = 'copy'; blAc.drawImage(cv, 0, 0, 480, 270); blBc.globalCompositeOperation = 'copy'; blBc.drawImage(blA, 0, 0, 240, 135);
    g.globalCompositeOperation = 'screen'; g.globalAlpha = .42; g.drawImage(blB, 0, 0, W, H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const vg = g.createRadialGradient(W / 2, H / 2, H * .38, W / 2, H / 2, H * .95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,12,.62)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
    if (lv.theme === 3) libFilm();
    if (hurtFlash > 0) { g.fillStyle = `rgba(255,40,40,${hurtFlash * .22})`; g.fillRect(0, 0, W, H); }
    if (clean === true) return;
    if (mode === 'cine') return; // the opening cutscene plays over the bare world, so the hand-over picture matches it
    if (mode !== 'title') drawHud();
    if (mode === 'item' && itemBanner) {
      const a = Math.min(1, itemBanner.t * 3); g.save(); g.globalAlpha = a; g.fillStyle = 'rgba(2,6,16,.8)'; g.fillRect(0, 170, W, 190); const col = ITEM_COL[itemBanner.kind] || '255,255,255'; g.fillStyle = `rgba(${col},.9)`; g.fillRect(0, 170, W, 2); g.fillRect(0, 358, W, 2);
      hudText(itemBanner.kind === 'k' || itemBanner.kind === 'e' ? 'ACQUIRED' : 'NEW ABILITY', W / 2, 206, 12, `rgb(${col})`, 'center', 700); hudText(itemBanner.name, W / 2, 252, 36, '#fff', 'center', 700);
      wrap(itemBanner.how, 70).forEach((l, i) => hudText(l, W / 2, 292 + i * 20, 14, 'rgba(215,236,255,.92)', 'center')); if (itemBanner.t > .7) hudText('PRESS SPACE', W / 2, 342, 11, 'rgba(160,210,255,.7)', 'center'); g.restore();
    }
    if (mode === 'pause') overlayBox('PAUSED', ['Space  resume', 'T  tap jumps (accessibility): ' + (tapJ ? 'ON' : 'OFF'), 'Q  leave the game'], 'Arrows or A D move · Space jump · X, J or left click fire · right click jumps · Down folds · Up unfolds · Up at a console or lift uses it');
    if (mode === 'title') drawTitle();
    if (mode === 'end') drawEnd();
    if (fade > .01) { g.fillStyle = `rgba(0,0,6,${fade})`; g.fillRect(0, 0, W, H); }
    if (mode === 'dead' && deadT > .3) { g.fillStyle = `rgba(0,0,0,${Math.min(.6, (deadT - .3) * .6)})`; g.fillRect(0, 0, W, H); hudText('SIGNAL LOST', W / 2, 270, 26, '#ff9a9a', 'center', 700); }
  }
  function drawTitle() {
    g.fillStyle = 'rgba(1,3,10,.62)'; g.fillRect(0, 0, W, H); const pulse = .6 + Math.sin(t * 2) * .2;
    g.save(); g.shadowColor = 'rgba(120,200,255,.8)'; g.shadowBlur = 24; hudText('TESSERACT', W / 2, 188, 64, '#ffffff', 'center', 800); g.restore(); hudText('S T A T I O N', W / 2, 224, 22, 'rgba(180,220,255,.9)', 'center', 600);
    g.fillStyle = 'rgba(255,190,110,.8)'; g.fillRect(W / 2 - 90, 240, 180, 2);
    const opts2 = hasSave ? ['CONTINUE', 'NEW GAME'] : ['BEGIN']; opts2.forEach((o, i) => { const sel = i === menuSel; hudText((sel ? '> ' : '  ') + o + (sel ? ' <' : '  '), W / 2, 300 + i * 34, 20, sel ? '#ffffff' : 'rgba(180,210,240,.55)', 'center', 700); });
    if (hasSave && saveInfo) hudText('Energy ' + saveInfo.maxHp + ' · cells ' + saveInfo.cells + '/5 · ' + Math.floor(saveInfo.time / 60) + ' min' + (saveInfo.done ? ' · COMPLETE' : ''), W / 2, 380, 11, 'rgba(160,210,255,.55)', 'center');
    if (opts.cutscene && opts.cutSeen?.()) hudText('I  watch the intro again', W / 2, 428, 12, 'rgba(190,225,255,.8)', 'center');
    hudText('T  tap jumps (accessibility): ' + (tapJ ? 'ON' : 'OFF'), W / 2, 448, 12, 'rgba(255,233,168,.85)', 'center');
    hudText('Arrows or A D move · Space jump · X, J or left click fire · right click jumps · Down folds into the sphere once you find it', W / 2, 470, 12, `rgba(180,215,245,${pulse})`, 'center'); hudText('Esc pauses', W / 2, 490, 11, 'rgba(150,190,230,.5)', 'center');
  }
  function drawEnd() {
    const a = Math.min(1, endT / 3); g.fillStyle = `rgba(255,252,240,${a * .96})`; g.fillRect(0, 0, W, H); const b = Math.min(1, Math.max(0, (endT - 3) / 2));
    g.save(); g.globalAlpha = b; hudText('SIGNAL RECOVERED', W / 2, 238, 36, '#1b2438', 'center', 800); g.globalAlpha = Math.min(1, Math.max(0, (endT - 5) / 2)); hudText('ROOM SYNCED. WELCOME BACK.', W / 2, 282, 16, '#3a4966', 'center', 700);
    hudText('Time ' + Math.floor(R.time / 60) + ' min · cells ' + R.cells + ' of 5 · lost ' + R.deaths + (R.deaths === 1 ? ' time' : ' times'), W / 2, 320, 12, '#6b7a99', 'center'); g.restore();
  }

  // ---------- input ----------
  const MAP = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ' ': 'jump', z: 'jump', Z: 'jump', x: 'fire', X: 'fire', j: 'fire', J: 'fire', f: 'fire', F: 'fire', e: 'use', E: 'use', Enter: 'enter' };
  function setKey(name, down, repeat) {
    if (down && !repeat) press[name] = true; keys[name] = down;
    if (!down) return;
    if (tapJ && !repeat && mode === 'play') { if (name === 'left' || name === 'right') { latch.dir = name === 'left' ? -1 : 1; latch.t = p.ball ? .35 : .7; } else if (name === 'fire' || name === 'down') { latch.dir = 0; latch.t = 0; } }
    if (mode === 'title' && !repeat) {
      const n = hasSave ? 2 : 1;
      if (name === 'up') { menuSel = (menuSel + n - 1) % n; audio.sfx('tick'); } else if (name === 'down') { menuSel = (menuSel + 1) % n; audio.sfx('tick'); }
      else if (name === 'jump' || name === 'enter' || name === 'fire') startFromTitle();
    } else if (mode === 'cine') { /* the cutscene owns the keys */
    } else if (mode === 'pause' && !repeat) { if (name === 'jump' || name === 'enter') { mode = 'play'; } }
  }
  // The opening film over the first room, ending on the title screen (the film brings the title in itself during the orbit).
  function playIntro(o) {
    if (!opts.cutscene) return; const first = loadSector(0); enterSector(0, { tx: first.spawn.x, ty: first.spawn.y }); mode = 'cine'; fade = 0; fadeTo = 0; menuSel = 0; for (const k in keys) keys[k] = false;
    refreshSaveInfo(); const back = () => { if (!stopped) mode = 'title'; }; opts.cutscene({ ...(o || {}), title: hasSave ? ['CONTINUE', 'NEW GAME'] : ['BEGIN'] }).then(back, back);
  }
  function startFromTitle() {
    audio.sfx('ui'); const cont = hasSave && menuSel === 0;
    if (cont) { R = readSave(); enterSector(R.sec, { tx: R.save.tx, ty: R.save.ty }); R.sec = R.save.sec; if (R.save.sec !== R.sec) enterSector(R.save.sec, { tx: R.save.tx, ty: R.save.ty }); R.hp = R.maxHp; card = { t: 0, title: 'WELCOME BACK', sub: lv.name, goal: lv.goal }; }
    else { R = newRun(); try { localStorage.removeItem(SAVE_KEY); } catch { /* none */ } const first = loadSector(0); enterSector(0, { tx: first.spawn.x, ty: first.spawn.y }); }
    const go = (viaCut) => {
      if (stopped) return;
      mode = 'play'; audio.musicOn(R.sec); fade = viaCut ? 0 : 1; fadeTo = 0; legendGlow = cont ? 0 : 5;
      if (!cont) card = { t: 0, title: lv.mission, sub: lv.name, goal: lv.goal }; // the mission card starts when the player gets control, not during the film
      if (!cont) setTimeout(() => { if (!stopped && mode === 'play') toast('Arrows move · Space jumps · X or left click fires. Look for something that lets you fold down.', 7); }, 3500);
    };
    // A new game opens with the cutscene the first time. After that it goes straight in, and the title screen offers it again.
    if (!cont && opts.cutscene && !opts.cutSeen?.()) { mode = 'cine'; fade = 0; fadeTo = 0; for (const k in keys) keys[k] = false; opts.cutscene().then(() => go(true), () => go(false)); return; }
    go(false);
  }
  listen(window, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && !e.repeat) { if (mode === 'play') mode = 'pause'; else if (mode === 'pause') mode = 'play'; else if (mode === 'title') opts.leave?.(); e.preventDefault(); return; }
    if (mode === 'pause' && (e.key === 'q' || e.key === 'Q')) { opts.leave?.(); return; }
    if ((mode === 'pause' || mode === 'title') && (e.key === 't' || e.key === 'T') && !e.repeat) { setTapJ(!tapJ); e.preventDefault(); return; }
    // The title screen can replay the opening cutscene once it has been seen.
    if (mode === 'title' && (e.key === 'i' || e.key === 'I') && !e.repeat && opts.cutscene && opts.cutSeen?.()) { e.preventDefault(); playIntro(); return; }
    if (mode === 'cine') return;
    const n = MAP[e.key]; if (!n) return; e.preventDefault(); setKey(n, true, e.repeat);
  });
  listen(window, 'keyup', (e) => { const n = MAP[e.key]; if (n) { keys[n] = false; } });
  listen(window, 'blur', () => { for (const k in keys) keys[k] = false; if (mode === 'play') mode = 'pause'; });

  // left mouse button fires (hold to keep firing; in the sphere it lays a bomb)
  listen(cv, 'mousedown', (e) => { if (e.button === 0) { e.preventDefault(); setKey('fire', true, false); } else if (e.button === 2) { e.preventDefault(); setKey('jump', true, false); } });
  listen(window, 'mouseup', (e) => { if (e.button === 0) keys.fire = false; else if (e.button === 2) keys.jump = false; });
  listen(cv, 'contextmenu', (e) => e.preventDefault());
  // touch buttons (phones and tablets)
  let touchEl = null;
  if (opts.root && window.matchMedia?.('(pointer: coarse)').matches) {
    touchEl = document.createElement('div'); touchEl.className = 'tessTouch'; touchEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:5;touch-action:none';
    const mkBtn = (label, name, css) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'position:absolute;pointer-events:auto;touch-action:none;width:64px;height:64px;border-radius:50%;border:2px solid rgba(160,220,255,.5);background:rgba(10,24,48,.45);color:#d8f0ff;font:700 13px ui-monospace,monospace;' + css; const on = (v) => (ev) => { ev.preventDefault(); setKey(name, v, false); }; b.addEventListener('pointerdown', on(true)); b.addEventListener('pointerup', on(false)); b.addEventListener('pointercancel', on(false)); b.addEventListener('pointerleave', on(false)); touchEl.append(b); };
    mkBtn('<', 'left', 'left:14px;bottom:28px'); mkBtn('>', 'right', 'left:92px;bottom:28px'); mkBtn('UP', 'up', 'left:53px;bottom:96px;width:52px;height:52px'); mkBtn('FOLD', 'down', 'left:53px;bottom:-10px;width:52px;height:30px;border-radius:14px;display:none');
    mkBtn('JUMP', 'jump', 'right:14px;bottom:104px'); mkBtn('FIRE', 'fire', 'right:92px;bottom:56px'); mkBtn('FOLD', 'down', 'right:14px;bottom:28px');
    opts.root.append(touchEl);
  }

  // ---------- the loop ----------
  function frame(now) {
    if (stopped) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; acc += dt; let n = 0;
    while (acc >= 1 / 60 && n++ < 5) { step(1 / 60); acc -= 1 / 60; } if (n >= 5) acc = 0;
    draw();
  }
  refreshSaveInfo(); R = newRun(); { const first = loadSector(0); enterSector(0, { tx: first.spawn.x, ty: first.spawn.y }); fade = 0; }
  const api = {
    start() { last = performance.now(); raf = requestAnimationFrame(frame); },
    get hasSave() { refreshSaveInfo(); return hasSave; }, playIntro,
    stop() { stopped = true; cancelAnimationFrame(raf); audio.stop(); while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } } touchEl?.remove(); },
    // for tests and debugging (reachable only with #tessdebug in the address)
    dbg: { LIB, get morseT() { return morseT; }, set morseT(v) { morseT = v; }, get hatchT() { return hatchT; }, set hatchT(v) { hatchT = v; }, setTapJ, get tapJ() { return tapJ; }, get R() { return R; }, get p() { return p; }, get lv() { return lv; }, get mode() { return mode; }, get foes() { return foes; }, keys, press, cam, step, draw, setMode: (m) => { mode = m; }, enter: enterSector, begin: () => { menuSel = 0; hasSave = false; startFromTitle(); }, toast, hurt, killFoe },
  };
  return api;
}
