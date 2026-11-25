// Tesseract Station opening shot. After the jump to hyperspace the "stars" turn out to be the reflection in the astronaut's visor.
// The camera pulls back from that visor, shows him whole, swings round to his right, and keeps pulling back until it lands exactly on the first frame of the game.
// Everything is drawn live in code (the pilot is the game's own sprite, magnified), so the last frame of the shot is the first frame of the game, with no cut.
import { drawPilot } from '/tess-art.js';

const TAU = Math.PI * 2, W = 960, H = 540;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const io = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const eo = (t) => 1 - Math.pow(1 - t, 3);
const T_HOLD = 0.8, T_DROP = 3.7, T1 = 5.4, T2 = 9.6, Z0 = 200, Z1 = 12;
// The astronaut in the shot is real art (front view turning to side profile, keyed to a sprite strip); 30 frames, each anchored by its visor.
const ORB = {"n": 30, "fw": 209, "fh": 328, "X0": 378, "Y0": 32, "vis": [[646.3, 81.9, 1845], [631.1, 92.4, 1740], [630.1, 99.9, 1457], [628.0, 103.5, 1398], [624.2, 106.6, 1352], [620.1, 107.4, 1319], [616.4, 110.1, 1325], [612.7, 111.2, 1326], [607.2, 113.4, 1309], [602.3, 112.3, 1238], [596.0, 113.9, 1127], [585.4, 120.2, 1059], [594.6, 113.6, 1055], [590.7, 113.3, 954], [586.1, 113.2, 926], [582.3, 113.6, 862], [578.2, 114.4, 763], [573.3, 110.5, 674], [569.7, 109.2, 651], [562.5, 106.2, 653], [561.2, 108.3, 625], [557.5, 105.6, 657], [547.3, 101.2, 691], [549.3, 101.9, 654], [542.3, 99.1, 570], [518.2, 89.3, 260], [516.3, 85.9, 284], [513.8, 83.3, 191], [516.4, 82.0, 183], [517.2, 81.2, 213]]};
const OS = 46 / 640; // logical units per source pixel: he is 46 tall, the same as in the game
const orbImg = typeof Image !== 'undefined' ? new Image() : null; let orbOk = false;
const frontImg = typeof Image !== 'undefined' ? new Image() : null; if (frontImg) frontImg.src = '/tess/front.webp';
const orbLoad = orbImg ? new Promise((res) => { orbImg.onload = () => { orbOk = true; (frontImg.complete ? res() : (frontImg.onload = res)); }; orbImg.onerror = () => res(); orbImg.src = '/tess/orbit.webp'; setTimeout(res, 3000); }) : Promise.resolve();

export function playOpening({ cv, g, game, soundOn, root }) {
  return orbLoad.then(() => new Promise((resolve) => {
    const dbg = game.dbg, k = cv.width / W, CW = cv.width, CH = cv.height, p = dbg.p, cam = dbg.cam;
    const gc = document.createElement('canvas'); gc.width = CW; gc.height = CH; const gx = gc.getContext('2d');
    const bc = document.createElement('canvas'); bc.width = Math.ceil(CW / 6); bc.height = Math.ceil(CH / 6); const bx = bc.getContext('2d');
    const gr = document.createElement('canvas'); gr.width = gr.height = 200; { const x = gr.getContext('2d'), im = x.createImageData(200, 200); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } x.putImageData(im, 0, 0); }
    const vg = document.createElement('canvas'); vg.width = 256; vg.height = 144; { const x = vg.getContext('2d'), r = x.createRadialGradient(128, 72, 30, 128, 72, 150); r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(0,0,6,.85)'); x.fillStyle = r; x.fillRect(0, 0, 256, 144); }
    const warp = []; for (let i = 0; i < 340; i++) warp.push({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() * 0.98 + 0.02 });
    const deep = []; for (let i = 0; i < 260; i++) deep.push({ x: Math.random(), y: Math.random(), d: 0.15 + Math.random() * 0.85, b: 0.3 + Math.random() * 0.7 });
    const f = p.face || 1, pcx = p.x + p.w / 2, pfy = p.y + p.h;
    const V = { x: pcx + f * (5.25 + (641.7 - ORB.vis[0][0]) * OS), y: pfy + (94 - 679) * OS }, M = { x: pcx, y: pfy - 24 }, G = { x: cam.x + W / 2, y: cam.y + H / 2 };
    const sfxs = []; let timers = [], done = false, c = 0, last = 0, raf = 0, skipT = -1;
    const play = (url, vol, at) => timers.push(setTimeout(() => { if (done || !soundOn()) return; try { const a = new Audio(url); a.volume = vol; a.play().catch(() => {}); sfxs.push(a); } catch { /* no sound */ } }, at * 1000));
    play('/sfx/tc-hum.mp3', 0.55, 0); play('/sfx/tc-drop.mp3', 0.9, T_DROP - 0.15); play('/sfx/tc-whoosh.mp3', 0.85, T1 - 0.6);
    const zoomAt = (t) => {
      if (t <= T_HOLD) return Z0;
      if (t <= T1) return Math.exp(lerp(Math.log(Z0), Math.log(Z1), eo((t - T_HOLD) / (T1 - T_HOLD))));
      return Math.exp(lerp(Math.log(Z1), Math.log(k), io(clamp((t - T1) / (T2 - T1)))));
    };
    const finish = () => {
      if (done) return; done = true; cancelAnimationFrame(raf); timers.forEach(clearTimeout); sfxs.forEach((a) => { try { a.pause(); } catch { /* gone */ } });
      root?.removeEventListener('pointerdown', onTap); window.removeEventListener('keydown', onKey, true); dbg.draw(); resolve();
    };
    const skip = () => { if (c > 1.3 && skipT < 0) skipT = c; };
    const onTap = (e) => { if (e.target?.closest?.('.sglleave')) return; skip(); };
    const onKey = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); skip(); } };
    root?.addEventListener('pointerdown', onTap); window.addEventListener('keydown', onKey, true);

    // The reflection inside the visor: the same racing stars as the full-screen jump, bent by the curved glass.
    function visorScene(sx, sy, rxp, ryp, alpha) {
      const spd = c < T_DROP ? 1.9 : 1.9 * Math.exp(-(c - T_DROP) * 4.2), dt = 1 / 60, wid = clamp(rxp / 900, 0.2, 1.2);
      const bg = g.createRadialGradient(sx, sy, 0, sx, sy, rxp * 1.05); bg.addColorStop(0, '#0a1c3a'); bg.addColorStop(0.6, '#050c22'); bg.addColorStop(1, '#010310'); g.fillStyle = bg; g.fillRect(sx - rxp * 1.1, sy - ryp * 1.1, rxp * 2.2, ryp * 2.2);
      const core = g.createRadialGradient(sx, sy, 0, sx, sy, rxp * 0.55); core.addColorStop(0, `rgba(190,225,255,${0.55 * clamp(spd / 1.9, 0, 1) + 0.08})`); core.addColorStop(1, 'rgba(60,120,255,0)'); g.fillStyle = core; g.fillRect(sx - rxp, sy - ryp, rxp * 2, ryp * 2);
      g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      const ch = [[255, 90, 90, -0.006], [90, 255, 150, 0], [120, 150, 255, 0.006]];
      for (const s of warp) {
        s.z -= spd * dt * 0.9; if (s.z <= 0.02) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; }
        const trail = 0.02 + spd * 0.09, z2 = Math.min(1.4, s.z + trail), a1 = clamp((1 - s.z) * 1.4, 0, 1);
        const px = (z) => sx + s.x * rxp / z * 0.33, py = (z) => sy + s.y * ryp / z * 0.33;
        for (const [r, gg, b, off] of ch) { g.strokeStyle = `rgba(${r},${gg},${b},${a1 * 0.5 * alpha})`; g.lineWidth = (0.7 + (1 - s.z) * 3) * wid * 1.4; g.beginPath(); g.moveTo(px(z2) + off * rxp, py(z2)); g.lineTo(px(s.z) + off * rxp, py(s.z)); g.stroke(); }
      }
      // after the drop out: distant stars and the glow of the station ahead
      const after = clamp((c - T_DROP) / 1.4);
      if (after > 0) {
        g.fillStyle = `rgba(255,255,255,${0.7 * after})`; for (let i = 0; i < 70; i++) { const a = i * 2.399, rr = Math.sqrt((i + 1) / 70) * 0.95; g.fillRect(sx + Math.cos(a) * rr * rxp, sy + Math.sin(a) * rr * ryp, 1.5 * wid + 0.5, 1.5 * wid + 0.5); }
        const st = g.createRadialGradient(sx + rxp * 0.32, sy + ryp * 0.08, 0, sx + rxp * 0.32, sy + ryp * 0.08, rxp * (0.18 + after * 0.12)); st.addColorStop(0, `rgba(255,190,120,${0.55 * after})`); st.addColorStop(0.4, `rgba(80,190,255,${0.25 * after})`); st.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = st; g.fillRect(sx - rxp, sy - ryp, rxp * 2, ryp * 2);
        g.strokeStyle = `rgba(150,220,255,${0.5 * after})`; g.lineWidth = 2 * wid + 0.5; for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(sx + rxp * 0.32, sy + ryp * 0.08, rxp * (0.05 + i * 0.045) * (0.6 + after * 0.4), rxp * (0.02 + i * 0.016) * (0.6 + after * 0.4), -0.25, 0, TAU); g.stroke(); }
      }
      g.globalCompositeOperation = 'source-over';
      // the glass is gold: tint everything in it like a mirrored gold visor
      g.globalCompositeOperation = 'multiply'; const gold = g.createLinearGradient(sx - rxp, sy - ryp, sx + rxp * 0.8, sy + ryp); gold.addColorStop(0, '#fff1b8'); gold.addColorStop(0.4, '#ffcf62'); gold.addColorStop(0.8, '#c98a1d'); gold.addColorStop(1, '#8a5410'); g.fillStyle = gold; g.fillRect(sx - rxp * 1.1, sy - ryp * 1.1, rxp * 2.2, ryp * 2.2);
      g.globalCompositeOperation = 'lighter'; const gl2 = g.createRadialGradient(sx - rxp * 0.25, sy - ryp * 0.3, 0, sx, sy, rxp); gl2.addColorStop(0, 'rgba(255,214,110,.22)'); gl2.addColorStop(1, 'rgba(255,170,40,0)'); g.fillStyle = gl2; g.fillRect(sx - rxp, sy - ryp, rxp * 2, ryp * 2); g.globalCompositeOperation = 'source-over';
      // curved glass: a dark fresnel edge, a soft window reflection and a thin hot specular line
      const fr = g.createRadialGradient(sx, sy, rxp * 0.55, sx, sy, rxp * 1.02); fr.addColorStop(0, 'rgba(0,0,10,0)'); fr.addColorStop(0.8, 'rgba(0,4,16,.35)'); fr.addColorStop(1, 'rgba(0,0,0,.85)'); g.fillStyle = fr; g.fillRect(sx - rxp * 1.1, sy - ryp * 1.1, rxp * 2.2, ryp * 2.2);
      g.globalCompositeOperation = 'lighter';
      const sp = g.createLinearGradient(sx - rxp * 0.7, sy - ryp * 0.9, sx - rxp * 0.1, sy - ryp * 0.1); sp.addColorStop(0, 'rgba(255,255,255,0)'); sp.addColorStop(0.5, 'rgba(210,235,255,.22)'); sp.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sp; g.beginPath(); g.ellipse(sx - rxp * 0.38, sy - ryp * 0.42, rxp * 0.36, ryp * 0.11, -0.7, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = Math.max(1, rxp * 0.012); g.beginPath(); g.ellipse(sx, sy, rxp * 0.9, ryp * 0.9, 0, Math.PI * 1.08, Math.PI * 1.42); g.stroke();
      g.globalCompositeOperation = 'source-over';
    }

    // one frame of the turn-around, placed so its visor sits where the visor of the game's own sprite will be
    function orbitFrame(i, alpha) {
      const [vx, vy] = ORB.vis[i], x0 = pcx + f * 5.25 + (ORB.X0 - vx) * OS * f, w = (ORB.fw / 0.5) * OS, h = (ORB.fh / 0.5) * OS, y0 = pfy + (ORB.Y0 - 679) * OS;
      g.save(); g.globalAlpha *= alpha; if (f < 0) { g.translate(pcx * 2, 0); g.scale(-1, 1); } g.drawImage(orbImg, i * ORB.fw, 0, ORB.fw, ORB.fh, f < 0 ? pcx * 2 - x0 - w : x0, y0, w, h); g.restore();
    }
    function drawOrbit(ce) {
      const ob = sm(T1 - 0.1, T2 - 2.3, ce) * (ORB.n - 1), i = Math.floor(ob), fr = ob - i;
      const sg = g.createRadialGradient(pcx, pfy, 1, pcx, pfy, 14); sg.addColorStop(0, 'rgba(0,0,0,.35)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.beginPath(); g.ellipse(pcx, pfy + .5, 14, 2.8, 0, 0, TAU); g.fill();
      orbitFrame(i, 1); if (fr > 0.02 && i < ORB.n - 1) orbitFrame(i + 1, fr);
      if (ob < 1.2 && frontImg.complete && frontImg.naturalWidth) { // the sharp front picture carries the close-ups, then hands over to the strip
        const k0 = 0.545 * OS, x0 = pcx + f * (5.25 + (499.5 - 368 * 0.545 + 368 * 0.545 - ORB.vis[0][0]) * OS), a0 = 1 - clamp(ob / 1.2);
        g.save(); g.globalAlpha *= a0; if (f < 0) { g.translate(pcx * 2, 0); g.scale(-1, 1); } const w0 = 517 * k0, h0 = 1175 * k0, lx = f < 0 ? pcx * 2 - (pcx + 5.25 + (499.5 - ORB.vis[0][0]) * OS) - w0 : pcx + 5.25 + (499.5 - ORB.vis[0][0]) * OS;
        g.drawImage(frontImg, lx, pfy + (40 - 679) * OS, w0, h0); g.restore();
      }
    }

    function frame(now) {
      if (done) return; raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; c += dt;
      let ce = c; if (skipT >= 0) { ce = skipT + (c - skipT) * 5; } if (ce >= T2) { c = T2; ce = T2; }
      const Z = zoomAt(ce), u2 = io(clamp((ce - T1) / (T2 - T1))), orb = sm(T1 - 0.9, T2, ce);
      const u1 = eo(clamp((ce - T_HOLD) / (T1 - T_HOLD)));
      const C = ce < T1 ? { x: lerp(V.x, M.x, u1), y: lerp(V.y, M.y, u1) } : { x: lerp(M.x, G.x, u2), y: lerp(M.y, G.y, u2) };
      const sway = Math.sin(ce * 1.1) * 0.004 * (1 - u2), side = Math.sin(Math.PI * clamp(orb)) * 16 * (1 - u2 * 0.35);
      C.x -= side; C.y += Math.sin(ce * 0.8) * 0.6 * (1 - u2);
      const roll = (1 - u2) * (1 - u2) * 0.12 * sm(T1 - 1.4, T1 + 1.2, ce) + sway, yaw = 0.55 * (1 - u2) * orb;
      const a = sm(7.2, 3.4, Z) * (Z < 7.2 ? 1 : 0), needGame = a > 0 || ce > T1 - 0.2;
      if (needGame) { dbg.draw(); gx.setTransform(1, 0, 0, 1, 0, 0); gx.clearRect(0, 0, CW, CH); gx.drawImage(cv, 0, 0); }
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clip && 0;
      const bgr = g.createLinearGradient(0, 0, 0, CH); bgr.addColorStop(0, '#02040c'); bgr.addColorStop(1, '#0a1226'); g.fillStyle = bgr; g.fillRect(0, 0, CW, CH);
      // the deep background drifts at three depths while the camera swings round
      g.fillStyle = '#fff'; for (const s of deep) { const x = ((s.x * CW - C.x * Z * s.d * 0.06) % CW + CW) % CW, y = ((s.y * CH - C.y * Z * s.d * 0.06) % CH + CH) % CH; g.globalAlpha = s.b * 0.8 * (1 - a); g.fillRect(x, y, 1 + s.d * 1.6, 1 + s.d * 1.6); } g.globalAlpha = 1;
      g.translate(CW / 2, CH / 2); g.rotate(roll); g.scale(Z, Z); g.translate(-C.x, -C.y);
      const hyp = 1 - sm(T_DROP, T_DROP + 1.6, ce);
      if (a < 1) { // a glow on the suit from the hyperspace outside, then the cold light of the station
        g.save(); g.globalCompositeOperation = 'lighter'; const gl = g.createRadialGradient(M.x + 10, M.y, 4, M.x + 10, M.y, 60); gl.addColorStop(0, `rgba(110,170,255,${(0.1 + 0.2 * hyp) * (1 - a)})`); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.fillRect(M.x - 70, M.y - 70, 160, 140); g.restore();
        g.save(); g.globalAlpha = 1 - a; if (orbOk) drawOrbit(ce); else { g.translate(pcx, 0); g.scale(Math.cos(yaw), 1); g.translate(-pcx, 0); drawPilot(g, { ...p, onGround: true, vx: 0, ball: false }, { t: ce, blink: 0, aim: '', morphT: 1, fire: 0, run: 0 }, null); } g.restore();
      }
      if (a > 0) { g.globalAlpha = a; g.drawImage(gc, 0, 0, CW, CH, cam.x, cam.y, W, H); g.globalAlpha = 1; }
      if (a < 1 && Z > 5) { // the visor
        const cs = Math.cos(roll), sn = Math.sin(roll), dx = (V.x - C.x) * Z, dy = (V.y - C.y) * Z, sx = CW / 2 + dx * cs - dy * sn, sy = CH / 2 + dx * sn + dy * cs, rxp = 3.05 * Z, ryp = 3.3 * Z;
        const rim = Math.max(0.6, 0.55 * Z / 40);
        g.save(); g.beginPath(); g.ellipse(V.x, V.y, 3.05, 3.3, 0, 0, TAU); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1 - a; visorScene(sx, sy, rxp, ryp, 1 - a); g.restore();
        g.save(); g.globalAlpha = 1 - a; g.strokeStyle = '#161f2e'; g.lineWidth = 0.7 * rim; g.beginPath(); g.ellipse(V.x, V.y, 3.2, 3.45, 0, 0, TAU); g.stroke(); g.strokeStyle = 'rgba(200,225,255,.55)'; g.lineWidth = 0.14 * rim; g.beginPath(); g.ellipse(V.x, V.y, 3.05, 3.3, 0, 0, TAU); g.stroke(); g.restore();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      // opening flash: the hyperspace flash of the arrival fades into the shot
      const fx = 1 - sm(0, 0.55, ce), end = 1 - sm(T2 - 1.1, T2, ce);
      if (end > 0.01) { // bloom and the soft lens
        bx.clearRect(0, 0, bc.width, bc.height); bx.drawImage(cv, 0, 0, bc.width, bc.height); g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.32 * end; g.drawImage(bc, 0, 0, CW, CH); g.restore();
        const fl = sm(T_DROP - 0.05, T_DROP + 0.12, ce) * (1 - sm(T_DROP + 0.12, T_DROP + 0.9, ce)); if (fl > 0) { // the anamorphic flash as the ship drops out of light speed
          const cs = Math.cos(roll), sn = Math.sin(roll), dx = (V.x - C.x) * Z, dy = (V.y - C.y) * Z, sx = CW / 2 + dx * cs - dy * sn, sy = CH / 2 + dx * sn + dy * cs;
          g.save(); g.globalCompositeOperation = 'lighter'; const lg = g.createLinearGradient(0, 0, CW, 0); lg.addColorStop(0, 'rgba(80,170,255,0)'); lg.addColorStop(0.5, `rgba(190,230,255,${0.9 * fl})`); lg.addColorStop(1, 'rgba(80,170,255,0)'); g.fillStyle = lg; g.fillRect(0, sy - 5, CW, 10); const rg = g.createRadialGradient(sx, sy, 0, sx, sy, CW * 0.5); rg.addColorStop(0, `rgba(255,255,255,${0.55 * fl})`); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, CW, CH); g.restore();
        }
        g.save(); g.globalAlpha = end; g.drawImage(vg, 0, 0, CW, CH); g.globalAlpha = 0.07 * end; g.globalCompositeOperation = 'overlay'; g.drawImage(gr, Math.random() * -120, Math.random() * -120, CW + 240, CH + 240); g.restore();
      }
      if (fx > 0) { g.fillStyle = `rgba(255,255,255,${fx})`; g.fillRect(0, 0, CW, CH); }
      // cinema bars slide away as we land on the game
      const bar = Math.max(0, (CH - CW / 2.39) / 2) * (1 - sm(T2 - 1.3, T2 - 0.1, ce)); if (bar > 0.5) { g.fillStyle = '#000'; g.fillRect(0, 0, CW, bar); g.fillRect(0, CH - bar, CW, bar); }
      if (ce > 1.3 && ce < T2 - 1 && skipT < 0) { g.font = `600 ${Math.round(CH / 60)}px ui-monospace, Menlo, Consolas, monospace`; g.textAlign = 'right'; g.fillStyle = 'rgba(200,225,255,.45)'; g.fillText('tap to skip', CW - CW * 0.03, CH - bar - CH * 0.03); }
      if (ce >= T2) finish();
    }
    raf = requestAnimationFrame((n) => { last = n; frame(n); });
  }));
}
