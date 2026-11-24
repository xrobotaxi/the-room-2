// Neon Club (Neon Coast theme): a room named "Neon Club" becomes a top-down, one-hit-kill nightclub raid.
// Original game. Every floor is generated from a seed (a daily seed everyone shares, or a random one): rooms, doors, glass walls, cover, lamps you can shoot out, patrolling guards who see by cone and by light.
// Kills chain into a combo that speeds up the music. Everything is drawn in code on this page only; best score is kept in this browser. start({ soundOn(), leave() }) / stop().
const T = 32, TAU = Math.PI * 2, BS = 1.5, FLOORS = 3;
const THEMES = {
  lobby: { f: '#1d1240', a: '#241650', acc: '#37e8ff', lamps: ['#37e8ff', '#ff4fd8'] },
  dance: { f: '#150b3a', a: '#1b0f48', acc: '#ff2fa0', lamps: ['#ff2fa0', '#37e8ff', '#a56bff'] },
  bar: { f: '#0c2b38', a: '#103545', acc: '#2cffc0', lamps: ['#2cffc0', '#37e8ff'] },
  lounge: { f: '#2c1238', a: '#351543', acc: '#c06bff', lamps: ['#ff4fd8', '#c06bff'] },
  vip: { f: '#2b2010', a: '#33261408'.slice(0,7), acc: '#ffc94a', lamps: ['#ffc94a', '#ff8a3d'] },
  plain: { f: '#191236', a: '#20174a', acc: '#4aa8ff', lamps: ['#4aa8ff', '#37e8ff'] },
};
const WEAP = {
  fists: { name: 'FISTS', melee: 1, rng: 26, arc: 1.4, cd: 0.28, kill: 0 },
  bat: { name: 'NEON BAT', melee: 1, rng: 40, arc: 2.0, cd: 0.5, kill: 1, col: '#ff4fd8', len: 22 },
  knife: { name: 'KNIFE', melee: 1, rng: 30, arc: 1.2, cd: 0.22, kill: 1, col: '#d6f6ff', len: 12 },
  pistol: { name: 'PISTOL', gun: 1, ammo: 8, cd: 0.26, spd: 760, n: 1, spread: 0.03, noise: 360, col: '#ffe66b' },
  smg: { name: 'SMG', gun: 1, ammo: 28, cd: 0.075, spd: 780, n: 1, spread: 0.1, noise: 380, auto: 1, col: '#6bffb0' },
  shotgun: { name: 'SAWED-OFF', gun: 1, ammo: 5, cd: 0.7, spd: 700, n: 5, spread: 0.24, noise: 460, life: 0.42, col: '#ff9a4d' },
};
const EN = { thug: { col: '#ff7a3d', spd: 112 }, gun: { col: '#ffd23e', spd: 90 }, shot: { col: '#b46bff', spd: 86 }, smg: { col: '#43ffb0', spd: 96 } };
const WSZ = { bat: 62, knife: 42, pistol: 34, smg: 50, shotgun: 46 }, WIMG = {};
function loadWeaponArt() { for (const k in WSZ) { const im = new Image(); im.onload = () => { WIMG[k] = im; }; im.src = '/sfx/nc-' + k + '.webp'; } }
function weaponSprite(k, ox, oy, sc = 1, cx = false) { const im = WIMG[k]; if (!im) return false; const w = WSZ[k] * sc, h = w * im.naturalHeight / im.naturalWidth; g.drawImage(im, cx ? -w / 2 : ox, (cx ? 0 : oy) - h / 2, w, h); return true; }
const FLOORNAME = ['GROUND FLOOR', 'MAIN FLOOR', 'PENTHOUSE'];
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

let on = false, ctx = null, root = null, cv = null, g = null, lc = null, lg = null, bc = null, bg = null, raf = 0, last = 0;
let CW = 960, CH = 540, Z = 1, DPR = 1, HU = 1, vig = null, scan = null, titleImg = null;
let L = null, S = null, P = null, E = [], PK = [], BL = [], TH = [], PT = [], POP = [], cam = { x: 0, y: 0 };
let keys = {}, mouse = { x: 0, y: 0, down: 0, rdown: 0, moved: 0 }, stick = null, tb = { atk: 0, thr: 0 }, once = {};
let shake = 0, hitstop = 0, tnow = 0;
const cleanups = [];
const listen = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rng = (s) => { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hashStr = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return Math.abs(d); };
const turn = (a, b, m) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + clamp(d, -m, m); };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- floor generation ----------
function genFloor(seed, fn) {
  const R = rng(seed), w = 40 + fn * 6, h = 26 + fn * 3, thr = [260, 230, 190][fn - 1];
  const map = new Uint8Array(w * h).fill(1), rid = new Int16Array(w * h).fill(-1), cth = new Array(w * h);
  const rooms = [], splits = [];
  const split = (x, y, wd, ht, d) => {
    const area = wd * ht, stop = d >= 4 || area <= thr || (area <= thr * 1.3 && R() < 0.5), canV = wd >= 19, canH = ht >= 17;
    if (stop || (!canV && !canH)) { rooms.push({ id: rooms.length, x: x + 1, y: y + 1, w: wd - 2, h: ht - 2, theme: 'plain' }); return; }
    const vert = canV && (!canH || wd >= ht * 1.1 || (wd >= ht * 0.9 && R() < 0.5));
    if (vert) { const c = x + 9 + Math.floor(R() * (wd - 18)); splits.push({ v: 1, c, a: y, b: y + ht - 1 }); split(x, y, c - x + 1, ht, d + 1); split(c, y, x + wd - c, ht, d + 1); }
    else { const c = y + 8 + Math.floor(R() * (ht - 16)); splits.push({ v: 0, c, a: x, b: x + wd - 1 }); split(x, y, wd, c - y + 1, d + 1); split(x, c, wd, y + ht - c, d + 1); }
  };
  split(0, 0, w, h, 0);
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { map[y * w + x] = 0; rid[y * w + x] = r.id; }
  const doors = [];
  for (const s of splits) {
    const cand = [];
    for (let k = s.a + 1; k < s.b; k++) { const x = s.v ? s.c : k, y = s.v ? k : s.c, x1 = s.v ? x - 1 : x, y1 = s.v ? y : y - 1, x2 = s.v ? x + 1 : x, y2 = s.v ? y : y + 1; if (map[y * w + x] === 1 && map[y1 * w + x1] === 0 && map[y2 * w + x2] === 0) cand.push(k); }
    if (!cand.length) continue;
    const place = (k, t) => { const x = s.v ? s.c : k, y = s.v ? k : s.c; map[y * w + x] = t; if (t === 2) doors.push({ x, y, v: s.v, a: 0 }); };
    const used = [], k0 = cand[Math.floor(R() * cand.length)]; place(k0, 2); used.push(k0);
    if (R() < 0.55) { const far = cand.filter((k) => Math.abs(k - k0) >= 5); if (far.length) { const k1 = far[Math.floor(R() * far.length)]; place(k1, 2); used.push(k1); } }
    if (R() < 0.7) for (let tr = 0; tr < 6; tr++) { const k = cand[Math.floor(R() * cand.length)]; if (cand.includes(k + 1) && cand.includes(k + 2) && ![k, k + 1, k + 2].some((q) => used.some((u) => Math.abs(u - q) < 2))) { place(k, 3); place(k + 1, 3); place(k + 2, 3); used.push(k, k + 1, k + 2); break; } }
  }
  const bfs = (sx, sy) => { const dist = new Int16Array(w * h).fill(-1), q = [sx + sy * w]; dist[q[0]] = 0; for (let i = 0; i < q.length; i++) { const c = q[i], cx = c % w, cy = (c / w) | 0; for (const [dx, dy] of D4) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const n = ny * w + nx; if (dist[n] >= 0) continue; const t = map[n]; if (t !== 0 && t !== 2) continue; dist[n] = dist[c] + 1; q.push(n); } } return { dist, n: q.length }; };
  const ctr = (r) => ({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) });
  const sr = rooms.reduce((b, r) => (ctr(r).x - ctr(r).y * 0.9 < ctr(b).x - ctr(b).y * 0.9 ? r : b));
  const sc = ctr(sr), d0 = bfs(sc.x, sc.y).dist;
  let er = null, ed = -1; for (const r of rooms) { if (r === sr) continue; const c = ctr(r), dd = d0[c.y * w + c.x]; if (dd > ed) { ed = dd; er = r; } }
  const ec = ctr(er);
  sr.theme = 'lobby'; er.theme = 'vip';
  const rest = rooms.filter((r) => r !== sr && r !== er).sort((a, b) => b.w * b.h - a.w * a.h);
  if (rest.length) rest[0].theme = 'dance';
  for (let i = 1; i < rest.length; i++) rest[i].theme = pick(['bar', 'lounge', 'plain', 'plain', 'bar', 'lounge']);
  const walkTotal = bfs(sc.x, sc.y).n;
  const nearDoor = (x, y) => doors.some((d) => Math.abs(d.x - x) <= 2 && Math.abs(d.y - y) <= 2);
  const protect = (x, y) => (Math.abs(x - sc.x) <= 1 && Math.abs(y - sc.y) <= 1) || (Math.abs(x - ec.x) <= 1 && Math.abs(y - ec.y) <= 1);
  for (const r of rooms) {
    const placed = [], put = (x, y) => { if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return; const i = y * w + x; if (map[i] === 0 && !nearDoor(x, y) && !protect(x, y)) { map[i] = 4; placed.push(i); cth[i] = r.theme; } };
    if (r.theme === 'bar') { if (r.w >= r.h) for (let x = r.x + 2; x < r.x + r.w - 2; x++) put(x, r.y + 2); else for (let y = r.y + 2; y < r.y + r.h - 2; y++) put(r.x + 2, y); }
    else if (r.theme === 'lounge') { const n = 2 + Math.floor(R() * 3); for (let i = 0; i < n; i++) { const x = r.x + 2 + Math.floor(R() * Math.max(1, r.w - 5)), y = r.y + 2 + Math.floor(R() * Math.max(1, r.h - 4)); put(x, y); put(x + 1, y); } }
    else if (r.theme === 'dance') { put(r.x + 2, r.y + 2); put(r.x + r.w - 3, r.y + 2); put(r.x + 2, r.y + r.h - 3); put(r.x + r.w - 3, r.y + r.h - 3); }
    else { const n = 2 + Math.floor(R() * 3); for (let i = 0; i < n; i++) put(r.x + 2 + Math.floor(R() * Math.max(1, r.w - 4)), r.y + 2 + Math.floor(R() * Math.max(1, r.h - 4))); }
    if (placed.length && bfs(sc.x, sc.y).n !== walkTotal - placed.length) for (const i of placed) { map[i] = 0; cth[i] = undefined; }
  }
  const lamps = [];
  for (const r of rooms) {
    const pal = THEMES[r.theme].lamps, n = 2 + (r.w * r.h > 80 ? 1 : 0) + (r.theme === 'dance' ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const side = Math.floor(R() * 4); let px, py, nx = 0, ny = 0;
      if (side === 0) { px = (r.x + 1 + R() * (r.w - 2)) * T; py = r.y * T; ny = 1; } else if (side === 1) { px = (r.x + 1 + R() * (r.w - 2)) * T; py = (r.y + r.h) * T; ny = -1; }
      else if (side === 2) { px = r.x * T; py = (r.y + 1 + R() * (r.h - 2)) * T; nx = 1; } else { px = (r.x + r.w) * T; py = (r.y + 1 + R() * (r.h - 2)) * T; nx = -1; }
      lamps.push({ px, py, nx, ny, x: px + nx * 14, y: py + ny * 14, col: pal[i % pal.length], alive: true, room: r.id, rad: 120 + R() * 60, ph: R() * 6 });
    }
  }
  const dl = new Map(); for (const d of doors) dl.set(d.y * w + d.x, d);
  const cellOpen = (x, y) => map[y * w + x] === 0 && !nearDoor(x, y) && !protect(x, y);
  const spots = (n, minD, minStart, notRoom) => {
    const out = []; let tries = 0;
    while (out.length < n && tries++ < 900) {
      const r = rooms[Math.floor(R() * rooms.length)]; if (r === notRoom) continue;
      const x = r.x + 1 + Math.floor(R() * (r.w - 2)), y = r.y + 1 + Math.floor(R() * (r.h - 2));
      if (!cellOpen(x, y) || d0[y * w + x] < minStart || out.some((o) => Math.abs(o.x - x) + Math.abs(o.y - y) < minD)) continue;
      out.push({ x, y, room: r.id });
    }
    return out;
  };
  const ne = [7, 11, 15][fn - 1], spawns = spots(ne, 4, 14, sr).map((s) => {
    const q = R(); let type = 'thug';
    if (fn === 1) type = q < 0.7 ? 'thug' : 'gun'; else if (fn === 2) type = q < 0.4 ? 'thug' : q < 0.8 ? 'gun' : 'shot'; else type = q < 0.3 ? 'thug' : q < 0.6 ? 'gun' : q < 0.8 ? 'shot' : 'smg';
    return { ...s, type, a: R() * TAU, patrol: R() < 0.45, melee: R() };
  });
  const pool = fn === 1 ? ['bat', 'knife', 'pistol', 'bat'] : fn === 2 ? ['bat', 'knife', 'pistol', 'smg', 'shotgun'] : ['knife', 'pistol', 'smg', 'shotgun', 'smg'];
  const picks = spots(3 + fn, 4, 3, null).map((s) => ({ ...s, w: pick(pool) }));
  const sp = spots(1, 1, 1, null); void sp;
  return { w, h, map, rid, cth, rooms, doors, dl, lamps, start: { x: (sc.x + 0.5) * T, y: (sc.y + 0.5) * T }, exit: { x: (ec.x + 0.5) * T, y: (ec.y + 0.5) * T, room: er.id }, spawns, picks, q: new Int32Array(w * h), par: new Int32Array(w * h), roomLamps: [], startRoom: sr.id };
}
function bakeLevel() {
  const mk = (cls) => { const c = document.createElement('canvas'); c.width = Math.ceil(L.w * T * BS); c.height = Math.ceil(L.h * T * BS); return c; };
  const c = mk(), b = c.getContext('2d'), dcv = mk(); b.scale(BS, BS);
  const W = L.w, H = L.h, at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 1 : L.map[y * W + x]);
  b.fillStyle = '#04010a'; b.fillRect(0, 0, W * T, H * T);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = L.map[y * W + x]; if (t === 1) continue;
    const r = L.rid[y * W + x], th = r >= 0 ? THEMES[L.rooms[r].theme] : { f: '#0a0614', a: '#0c0718' };
    b.fillStyle = (x + y) & 1 ? th.a : th.f; b.fillRect(x * T, y * T, T, T);
    b.strokeStyle = 'rgba(255,255,255,.03)'; b.lineWidth = 1; b.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
    if (Math.random() < 0.5) { b.fillStyle = 'rgba(255,255,255,.035)'; b.fillRect(x * T + Math.random() * 28, y * T + Math.random() * 28, 2, 2); }
  }
  for (const rm of L.rooms) if (rm.theme === 'lounge') { b.fillStyle = 'rgba(192,107,255,.08)'; b.fillRect((rm.x + 1) * T, (rm.y + 1) * T, (rm.w - 2) * T, (rm.h - 2) * T); b.strokeStyle = 'rgba(192,107,255,.25)'; b.lineWidth = 2; b.strokeRect((rm.x + 1) * T + 4, (rm.y + 1) * T + 4, (rm.w - 2) * T - 8, (rm.h - 2) * T - 8); }
  const segs = {}, addSeg = (col, x0, y0, x1, y1) => (segs[col] ||= []).push([x0, y0, x1, y1]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (L.map[y * W + x] !== 1) continue;
    const nb = D4.map(([dx, dy]) => at(x + dx, y + dy)), open = nb.some((t) => t !== 1);
    if (!open && ![[1, 1], [-1, 1], [1, -1], [-1, -1]].some(([dx, dy]) => at(x + dx, y + dy) !== 1)) { b.fillStyle = '#020006'; b.fillRect(x * T, y * T, T, T); continue; }
    let acc = '#4aa8ff'; for (const [dx, dy] of D4) { const rr = (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H) ? L.rid[(y + dy) * W + x + dx] : -1; if (rr >= 0) { acc = THEMES[L.rooms[rr].theme].acc; break; } }
    const southOpen = at(x, y + 1) !== 1;
    b.fillStyle = '#160c2e'; b.fillRect(x * T, y * T, T, southOpen ? T - 7 : T);
    b.fillStyle = 'rgba(255,255,255,.05)'; b.fillRect(x * T, y * T, T, 2);
    if (southOpen) { b.fillStyle = '#07030f'; b.fillRect(x * T, y * T + T - 7, T, 7); addSeg(acc, x * T, y * T + T - 0.8, x * T + T, y * T + T - 0.8); }
    if (at(x, y - 1) !== 1) addSeg(acc, x * T, y * T + 0.8, x * T + T, y * T + 0.8);
    if (at(x - 1, y) !== 1) addSeg(acc, x * T + 0.8, y * T, x * T + 0.8, y * T + T - (southOpen ? 7 : 0));
    if (at(x + 1, y) !== 1) addSeg(acc, x * T + T - 0.8, y * T, x * T + T - 0.8, y * T + T - (southOpen ? 7 : 0));
  }
  for (const col in segs) { b.save(); b.shadowColor = col; b.shadowBlur = 9; b.strokeStyle = col; b.lineWidth = 1.7; b.beginPath(); for (const s of segs[col]) { b.moveTo(s[0], s[1]); b.lineTo(s[2], s[3]); } b.stroke(); b.restore(); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = L.map[y * W + x], px = x * T, py = y * T;
    if (t === 3) { b.fillStyle = 'rgba(110,230,255,.14)'; b.fillRect(px, py, T, T); b.strokeStyle = 'rgba(170,245,255,.7)'; b.lineWidth = 1.5; b.strokeRect(px + 1, py + 1, T - 2, T - 2); b.strokeStyle = 'rgba(255,255,255,.35)'; b.beginPath(); b.moveTo(px + 6, py + T - 6); b.lineTo(px + T - 12, py + 6); b.moveTo(px + 14, py + T - 4); b.lineTo(px + T - 4, py + 12); b.stroke(); }
    else if (t === 4) {
      const th = L.cth[y * W + x] || 'plain', acc = THEMES[th].acc; b.fillStyle = 'rgba(0,0,0,.45)'; b.fillRect(px + 3, py + 6, T - 3, T - 5);
      b.fillStyle = th === 'bar' ? '#27122f' : th === 'lounge' ? '#431659' : '#1f1838'; b.beginPath(); b.roundRect(px + 2, py + 3, T - 4, T - 8, 5); b.fill();
      b.fillStyle = 'rgba(255,255,255,.08)'; b.fillRect(px + 4, py + 5, T - 8, 3);
      b.save(); b.shadowColor = acc; b.shadowBlur = 8; b.strokeStyle = acc; b.lineWidth = 1.5; b.beginPath(); b.roundRect(px + 2, py + 3, T - 4, T - 8, 5); b.stroke(); b.restore();
      if (th === 'plain' || th === 'vip' || th === 'lobby' || th === 'dance') { b.strokeStyle = 'rgba(255,255,255,.18)'; b.beginPath(); b.moveTo(px + 6, py + 7); b.lineTo(px + T - 6, py + T - 9); b.moveTo(px + T - 6, py + 7); b.lineTo(px + 6, py + T - 9); b.stroke(); }
    }
  }
  const dc = dcv.getContext('2d'); dc.scale(BS, BS);
  return { c, dcv, dc };
}

// ---------- collision / vision / paths ----------
const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= L.w || ty >= L.h ? 1 : L.map[ty * L.w + tx]);
const solidT = (t) => t === 1 || t === 3 || t === 4;
function blockedCircle(x, y, r) {
  const x0 = Math.floor((x - r) / T), x1 = Math.floor((x + r) / T), y0 = Math.floor((y - r) / T), y1 = Math.floor((y + r) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (solidT(tileAt(tx, ty))) { const cx = clamp(x, tx * T, tx * T + T), cy = clamp(y, ty * T, ty * T + T); if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true; }
  return false;
}
function moveE(o, dx, dy, r) { if (!blockedCircle(o.x + dx, o.y, r)) o.x += dx; if (!blockedCircle(o.x, o.y + dy, r)) o.y += dy; }
function los(x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 6);
  for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n, tx = Math.floor(x / T), ty = Math.floor(y / T), t = tileAt(tx, ty); if (t === 1) return false; if (t === 2) { const dr = L.dl.get(ty * L.w + tx); if (dr && dr.a < 0.45) return false; } }
  return true;
}
function walkLine(x0, y0, x1, y1) { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 8); for (let i = 1; i < n; i++) if (blockedCircle(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, 8)) return false; return true; }
function pathNext(e, tx, ty) {
  const w = L.w, q = L.q, par = L.par, sx = Math.floor(e.x / T), sy = Math.floor(e.y / T), gx = Math.floor(tx / T), gy = Math.floor(ty / T);
  if (sx === gx && sy === gy) return { x: tx, y: ty };
  const s = sy * w + sx, goal = gy * w + gx; par.fill(-1); par[s] = s; let h = 0, t = 0; q[t++] = s; let found = false;
  while (h < t) { const c = q[h++]; if (c === goal) { found = true; break; } const cx = c % w, cy = (c / w) | 0; for (const [dx, dy] of D4) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= L.h) continue; const n = ny * w + nx; if (par[n] !== -1 || solidT(L.map[n])) continue; par[n] = c; q[t++] = n; } }
  if (!found) return null; let c = goal; while (par[c] !== s) c = par[c];
  return { x: ((c % w) + 0.5) * T, y: (((c / w) | 0) + 0.5) * T };
}

// ---------- audio ----------
let ac = null, comp = null, master = null, sfxBus = null, musicBus = null, musicLP = null, dly = null, noiseBuf = null, schedIv = 0, nextT = 0, stepN = 0, musicEl = null, musicSrc = null, musicOk = 0, musicTrack = '';
const audio = () => {
  if (!ctx?.soundOn()) return null;
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)(); comp = ac.createDynamicsCompressor(); master = ac.createGain(); master.gain.value = 0.7; comp.connect(master); master.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(comp); musicBus = ac.createGain(); musicBus.gain.value = 0.55; musicLP = ac.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 2400; musicBus.connect(musicLP); musicLP.connect(comp);
      dly = ac.createDelay(1); dly.delayTime.value = 0.33; const fb = ac.createGain(); fb.gain.value = 0.34, lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; dly.connect(lp); lp.connect(fb); fb.connect(dly); const wet = ac.createGain(); wet.gain.value = 0.3; lp.connect(wet); wet.connect(musicLP);
      const len = ac.sampleRate; noiseBuf = ac.createBuffer(1, len, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume(); return ac;
  } catch { return null; }
};
var lp;
function voice(type, f0, f1, t, dur, peak, dest, att = 0.005) { const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(peak, t + att); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(gn).connect(dest || sfxBus); o.start(t); o.stop(t + dur + 0.05); return gn; }
function noise(t, dur, peak, f0, f1, type = 'bandpass', q = 1, dest) { const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(), gn = ac.createGain(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); gn.gain.setValueAtTime(peak, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(gn); gn.connect(dest || sfxBus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); }
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const sfx = {
  shot(kind) { const a = audio(); if (!a) return; const t = a.currentTime; if (kind === 'shotgun') { noise(t, 0.34, 0.9, 2600, 160, 'lowpass'); noise(t, 0.12, 0.6, 3500, 800, 'highpass'); voice('sine', 130, 38, t, 0.3, 0.9); } else if (kind === 'smg') { noise(t, 0.1, 0.55, 3000, 400, 'bandpass', 0.8); voice('square', 340, 70, t, 0.07, 0.25); } else { noise(t, 0.2, 0.7, 3200, 300, 'bandpass', 0.7); voice('sine', 200, 50, t, 0.14, 0.7); voice('square', 900, 150, t, 0.04, 0.2); } },
  eshot() { const a = audio(); if (!a) return; const t = a.currentTime; noise(t, 0.16, 0.45, 2600, 300); voice('sine', 170, 50, t, 0.12, 0.5); },
  swing() { const a = audio(); if (!a) return; const t = a.currentTime; noise(t, 0.14, 0.32, 700, 2600, 'bandpass', 1.2); },
  kill(c) { const a = audio(); if (!a) return; const t = a.currentTime; voice('sine', 190, 45, t, 0.2, 0.9); noise(t, 0.09, 0.5, 2200, 500, 'highpass'); voice('triangle', 420 * (1 + Math.min(c, 10) * 0.07), 420 * (1 + Math.min(c, 10) * 0.07) * 1.5, t + 0.02, 0.18, 0.16); },
  hit() { const a = audio(); if (!a) return; const t = a.currentTime; voice('sine', 150, 55, t, 0.12, 0.6); noise(t, 0.06, 0.4, 1800, 400); },
  door() { const a = audio(); if (!a) return; const t = a.currentTime; voice('sine', 110, 45, t, 0.18, 0.7); noise(t, 0.12, 0.3, 500, 120, 'lowpass'); },
  pick() { const a = audio(); if (!a) return; const t = a.currentTime; voice('square', 660, 660, t, 0.07, 0.12); voice('square', 990, 990, t + 0.07, 0.1, 0.12); },
  throw() { const a = audio(); if (!a) return; const t = a.currentTime; noise(t, 0.16, 0.3, 500, 1800, 'bandpass', 1.4); },
  glass() { const a = audio(); if (!a) return; const t = a.currentTime; noise(t, 0.45, 0.5, 7500, 2500, 'highpass'); for (let i = 0; i < 5; i++) voice('sine', 2400 + Math.random() * 3000, 1800, t + i * 0.04, 0.12, 0.08); },
  lamp() { const a = audio(); if (!a) return; const t = a.currentTime; voice('square', 1300, 90, t, 0.14, 0.25); noise(t, 0.2, 0.4, 5000, 900, 'bandpass', 2); },
  alert() { const a = audio(); if (!a) return; const t = a.currentTime; voice('square', 520, 780, t, 0.12, 0.1); },
  empty() { const a = audio(); if (!a) return; const t = a.currentTime; voice('square', 180, 120, t, 0.04, 0.12); },
  die() { const a = audio(); if (!a) return; const t = a.currentTime; voice('sawtooth', 420, 36, t, 0.9, 0.35); noise(t, 0.6, 0.55, 4000, 100, 'lowpass'); voice('sine', 120, 30, t, 0.5, 0.9); },
  open() { const a = audio(); if (!a) return; const t = a.currentTime; [0, 4, 7, 12].forEach((s, i) => voice('triangle', NOTE(72 + s), NOTE(72 + s), t + i * 0.09, 0.3, 0.16)); },
  clear() { const a = audio(); if (!a) return; const t = a.currentTime; [0, 3, 7, 10, 12, 15, 19].forEach((s, i) => voice('square', NOTE(60 + s), NOTE(60 + s), t + i * 0.07, 0.3, 0.1)); },
};
const MUSIC = ['/sfx/nc-play.mp3', '/sfx/nc-chase.mp3', '/sfx/nc-title.mp3'];
function musicStart() {
  if (musicEl) return; const a = audio(); if (!a) return;
  try {
    musicEl = new Audio(); musicEl.loop = true; musicEl.preload = 'auto'; musicEl.src = MUSIC[2]; musicEl.addEventListener('canplay', () => { musicOk = 1; }, { once: true }); musicEl.addEventListener('error', () => { musicOk = 0; }, { once: true });
    musicSrc = a.createMediaElementSource(musicEl); musicSrc.connect(musicBus); musicTrack = MUSIC[2]; musicEl.play().catch(() => {});
  } catch { musicEl = null; }
}
function musicSet(track) { if (!musicEl || musicTrack === track) return; musicTrack = track; try { musicEl.src = track; musicEl.play().catch(() => {}); } catch { /* none */ } }
function musicTick() {
  if (!ac || !musicLP) return;
  const dead = S && (S.mode === 'dead');
  if (S) { if (S.mode === 'title') musicSet(MUSIC[2]); else if (S.mode === 'intro' && S.t < 0.1) { S.chase = 0; musicSet(MUSIC[0]); } else if (S.combo >= 5 && !S.chase) { S.chase = 1; musicSet(MUSIC[1]); } }
  musicLP.frequency.setTargetAtTime(dead ? 260 : 3200 + (S ? Math.min(S.combo, 8) * 500 : 0), ac.currentTime, 0.12);
  musicBus.gain.setTargetAtTime(dead ? 0.25 : 0.62, ac.currentTime, 0.2);
  if (musicEl) { try { musicEl.playbackRate = dead ? 0.7 : 1; } catch { /* old browser */ } }
}
// a built-in synth loop plays only if the recorded tracks cannot load
function synthStep(step, t, bpm) {
  const s16 = step % 16, bar = Math.floor(step / 16) % 4, root = [33, 29, 36, 31][bar], chord = [[69, 72, 76, 81], [65, 69, 72, 77], [72, 76, 79, 84], [67, 71, 74, 79]][bar], ci = S ? Math.min(S.combo, 8) : 0;
  if (s16 % 4 === 0) { const o = ac.createOscillator(), gn = ac.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); gn.gain.setValueAtTime(0.8, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(gn).connect(musicBus); o.start(t); o.stop(t + 0.32); }
  if (s16 === 4 || s16 === 12) noise(t, 0.2, 0.4, 1800, 900, 'bandpass', 0.8, musicBus);
  if (s16 % 2 === 0) noise(t, s16 === 14 ? 0.18 : 0.04, 0.12, 8000, 8000, 'highpass', 1, musicBus);
  if ([0, 2, 3, 6, 8, 10, 11, 14].includes(s16)) { const n = root + (s16 === 6 || s16 === 14 ? 12 : 0); voice('sawtooth', NOTE(n), NOTE(n), t, 0.2, 0.28, musicBus); }
  if (ci > 0 || S?.mode === 'play') voice('square', NOTE(chord[[0, 1, 2, 3, 2, 1, 0, 1][s16 % 8]]), NOTE(chord[[0, 1, 2, 3, 2, 1, 0, 1][s16 % 8]]), t, 0.16, 0.05 + ci * 0.008, musicBus);
}
function sched() {
  if (!ac || musicOk) return;
  const bpm = 112 + (S ? S.floor * 6 + (S.combo >= 4 ? 8 : 0) : 0), sd = 60 / bpm / 4;
  if (nextT < ac.currentTime) nextT = ac.currentTime + 0.05;
  while (nextT < ac.currentTime + 0.14) { synthStep(stepN++, nextT, bpm); nextT += sd; }
}

// ---------- run / floor setup ----------
function newRun(daily) {
  const d = new Date(), key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  S = { mode: 'intro', t: 0, floor: 1, seed: daily ? hashStr('neonclub' + key) : (Math.random() * 4294967296) >>> 0, daily, score: 0, floorScore: 0, kills: 0, combo: 0, comboT: 0, ts: 1, runTime: 0, floorTime: 0, deaths: 0, hint: 14, stats: [], best: 0 };
  try { S.best = Number(localStorage.getItem('neonclub:best')) || 0; } catch { /* none */ }
  loadFloor(1);
}
function loadFloor(n) {
  S.floor = n; S.mode = 'intro'; S.t = 0; S.floorTime = 0; S.floorScore = 0; S.combo = 0; S.comboT = 0; S.ts = 1;
  L = genFloor((S.seed ^ Math.imul(n, 7919)) >>> 0, n); const bk = bakeLevel(); L.bake = bk.c; L.decal = bk.dcv; L.dc = bk.dc;
  P = { x: L.start.x, y: L.start.y, a: 0, w: 'fists', ammo: 0, cd: 0, swing: 0, swingA: 0, alive: true, flash: 0, door: null, step: 0, atkHeld: 0, bob: 0 };
  E = L.spawns.map((s, i) => {
    const wk = s.type === 'thug' ? (s.melee < 0.45 ? 'bat' : s.melee < 0.8 ? 'knife' : null) : s.type === 'gun' ? 'pistol' : s.type === 'shot' ? 'shotgun' : 'smg';
    return { id: i, x: (s.x + 0.5) * T, y: (s.y + 0.5) * T, a: s.a, a0: s.a, type: s.type, w: wk, ammo: wk && WEAP[wk].gun ? WEAP[wk].ammo : 0, state: 'idle', st: 0, stun: 0, dead: false, cd: 0.5 + Math.random(), wind: 0, aim: 0, burst: 0, lost: 0, rt: 0, patrol: s.patrol, home: s.room, pt: null, pw: Math.random() * 3, wp: null, pth: 0, lx: 0, ly: 0, pop: 0 };
  });
  PK = L.picks.map((p) => ({ x: (p.x + 0.5) * T, y: (p.y + 0.5) * T, w: p.w, ammo: WEAP[p.w].gun ? WEAP[p.w].ammo : 0, bob: Math.random() * 6 }));
  const sr = L.rooms[L.startRoom]; PK.push({ x: (sr.x + 1.5) * T, y: (sr.y + sr.h - 1.5) * T, w: pick(['bat', 'knife']), ammo: 0, bob: 0 });
  BL = []; TH = []; PT = []; POP = []; shake = 0; hitstop = 0; L.open = false; L.clearT = 0; L.shots = 0; L.hits = 0;
  countLamps(); cam.x = P.x - CW / Z / 2; cam.y = P.y - CH / Z / 2;
}
function retryFloor() { S.deaths++; S.score -= S.floorScore; const sc = S.score, dt = S.deaths, rt = S.runTime, st = S.stats; loadFloor(S.floor); S.score = sc; S.deaths = dt; S.runTime = rt; S.stats = st; S.mode = 'play'; S.hint = 0; sfx.pick(); }
function countLamps() { L.roomLamps = L.rooms.map((r) => L.lamps.filter((l) => l.room === r.id && l.alive).length + (r.theme === 'dance' ? 1 : 0)); }
function startRound() { S.mode = 'play'; }

// ---------- gameplay ----------
function pop(x, y, txt, col, sz = 1) { POP.push({ x, y, txt, col: col || '#fff', life: 1.1, max: 1.1, sz }); }
function spark(x, y, col, n = 8, sp = 160, life = 0.4) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = sp * (0.3 + Math.random()); PT.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.5 + Math.random()), max: life, col, sz: 1 + Math.random() * 1.6 }); } }
function noiseAt(x, y, r, byEnemy) { for (const e of E) if (!e.dead && !e.stun && (e.state === 'idle' || e.state === 'search') && Math.hypot(e.x - x, e.y - y) < r) { e.state = 'investigate'; e.st = 6; e.lx = x; e.ly = y; e.wp = null; e.pth = 0; } void byEnemy; }
function dropPickup(x, y, w, ammo, vx = 0, vy = 0) { let nx = x + vx, ny = y + vy; if (blockedCircle(nx, ny, 6)) { nx = x; ny = y; } PK.push({ x: nx, y: ny, w, ammo, bob: Math.random() * 6 }); }
function addScore(base, label, col, x, y) {
  S.combo++; S.comboT = 3.2; const mult = Math.min(6, 1 + (S.combo - 1) * 0.5), pts = Math.round(base * mult / 10) * 10; S.score += pts; S.floorScore += pts;
  pop(x, y - 10, '+' + pts + ' ' + label, col, 1 + Math.min(S.combo, 8) * 0.05); if (S.combo > 1) pop(x, y - 26, 'x' + mult.toFixed(1), '#ffe66b', 0.8);
}
function killEnemy(e, how, dir) {
  if (e.dead) return; e.dead = true; hitstop = 0.06; shake = Math.max(shake, how === 'exec' ? 9 : 6); S.kills++;
  const col = EN[e.type].col, a = dir == null ? Math.random() * TAU : dir;
  if (e.w) dropPickup(e.x, e.y, e.w, e.ammo, Math.cos(a) * 12, Math.sin(a) * 12);
  const dc = L.dc; dc.save(); dc.translate(e.x, e.y);
  dc.globalAlpha = 0.55; dc.fillStyle = col; for (let i = 0; i < 9; i++) { const r = 3 + Math.random() * 9, ox = Math.cos(a) * (6 + Math.random() * 22) + (Math.random() - 0.5) * 16, oy = Math.sin(a) * (6 + Math.random() * 22) + (Math.random() - 0.5) * 16; dc.beginPath(); dc.arc(ox, oy, r, 0, TAU); dc.fill(); }
  dc.globalAlpha = 0.8; dc.rotate(a + 0.5); dc.fillStyle = '#0a0414'; dc.beginPath(); dc.ellipse(0, 0, 11, 7, 0, 0, TAU); dc.fill(); dc.strokeStyle = col; dc.lineWidth = 1.4; dc.stroke(); dc.restore();
  spark(e.x, e.y, col, 18, 240, 0.55); spark(e.x, e.y, '#ffffff', 5, 120, 0.25);
  const base = how === 'exec' ? 300 : how === 'thrown' ? 200 : how === 'melee' ? 150 : how === 'slam' ? 150 : 100, label = how === 'exec' ? 'EXECUTION' : how === 'thrown' ? 'THROWN' : how === 'melee' ? 'CLOSE' : how === 'friendly' ? 'FRIENDLY' : how === 'slam' ? 'SLAM' : 'SHOT';
  if (how !== 'friendly') addScore(base, label, col, e.x, e.y); sfx.kill(S.combo);
  for (const o of E) if (!o.dead && o !== e && Math.hypot(o.x - e.x, o.y - e.y) < 90 && (o.state === 'idle')) { o.state = 'investigate'; o.st = 5; o.lx = e.x; o.ly = e.y; }
  checkClear();
}
function stunEnemy(e, t, a) { if (e.dead) return; e.stun = t; if (e.w) { dropPickup(e.x, e.y, e.w, e.ammo, Math.cos(a) * 16, Math.sin(a) * 16); e.w = null; e.ammo = 0; } moveE(e, Math.cos(a) * 10, Math.sin(a) * 10, 8); e.state = 'hunt'; e.wind = 0; e.aim = 0; spark(e.x, e.y, '#bff', 6, 120, 0.3); sfx.hit(); shake = Math.max(shake, 4); hitstop = Math.max(hitstop, 0.04); }
function checkClear() { if (L.open) return; if (E.every((e) => e.dead)) { L.open = true; sfx.open(); pop(P.x, P.y - 30, 'EXIT OPEN', '#7bffb0', 1.3); } }
function killPlayer(by) { if (!P.alive) return; P.alive = false; S.mode = 'dead'; S.t = 0; S.ts = 0.35; shake = 14; sfx.die(); spark(P.x, P.y, '#ff4fb8', 26, 280, 0.7); spark(P.x, P.y, '#fff', 8, 160, 0.3); const dc = L.dc; dc.save(); dc.globalAlpha = 0.6; dc.fillStyle = '#ff4fb8'; for (let i = 0; i < 8; i++) { dc.beginPath(); dc.arc(P.x + (Math.random() - 0.5) * 34, P.y + (Math.random() - 0.5) * 34, 3 + Math.random() * 8, 0, TAU); dc.fill(); } dc.restore(); void by; }
function fireBullets(x, y, a, w, owner, spd, spread, n, life) { for (let i = 0; i < n; i++) { const aa = a + (Math.random() - 0.5) * 2 * spread; BL.push({ x, y, vx: Math.cos(aa) * spd * (0.92 + Math.random() * 0.16), vy: Math.sin(aa) * spd * (0.92 + Math.random() * 0.16), owner, life: life || 0.9, col: owner === 'p' ? '#ffe9a0' : '#ff6b8a' }); } void w; }
function throwWeapon() { if (P.w === 'fists' || P.cd > 0) return; const w = P.w; TH.push({ x: P.x + Math.cos(P.a) * 12, y: P.y + Math.sin(P.a) * 12, vx: Math.cos(P.a) * 560, vy: Math.sin(P.a) * 560, w, ammo: P.ammo, life: 0.6, spin: 0 }); P.w = 'fists'; P.ammo = 0; P.cd = 0.25; sfx.throw(); }
function playerAttack() {
  const w = WEAP[P.w]; if (P.cd > 0) return;
  if (w.gun) {
    if (P.ammo <= 0) { throwWeapon(); return; }
    P.cd = w.cd; P.ammo--; L.shots++; const mx = P.x + Math.cos(P.a) * 16, my = P.y + Math.sin(P.a) * 16;
    fireBullets(mx, my, P.a, P.w, 'p', w.spd, w.spread, w.n, w.life); P.flash = 0.09; shake = Math.max(shake, P.w === 'shotgun' ? 7 : 3); sfx.shot(P.w); noiseAt(P.x, P.y, w.noise); spark(mx, my, '#ffd27a', 4, 140, 0.15);
    moveE(P, -Math.cos(P.a) * (P.w === 'shotgun' ? 3 : 1), -Math.sin(P.a) * (P.w === 'shotgun' ? 3 : 1), 8);
  } else {
    P.cd = w.cd; P.swing = 0.2; P.ps = -(P.ps || 1); P.swingA = P.a; sfx.swing(); let hit = false;
    for (const e of E) { if (e.dead) continue; const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy); if (d < w.rng + 10 && (angDiff(P.a, Math.atan2(dy, dx)) < w.arc / 2 || d < 14) && los(P.x, P.y, e.x, e.y)) { hit = true; L.hits++; if (w.kill || e.stun > 0) killEnemy(e, e.stun > 0 ? 'exec' : 'melee', P.a); else stunEnemy(e, 2.4, P.a); } }
    if (hit) { moveE(P, Math.cos(P.a) * 4, Math.sin(P.a) * 4, 8); }
  }
}
function usePickup() {
  let best = null, bd = 34; for (const p of PK) { const d = Math.hypot(p.x - P.x, p.y - P.y); if (d < bd) { bd = d; best = p; } }
  if (!best) return; const old = { w: P.w, ammo: P.ammo }; PK.splice(PK.indexOf(best), 1); P.w = best.w; P.ammo = best.ammo; if (old.w !== 'fists') dropPickup(P.x, P.y, old.w, old.ammo, Math.cos(P.a) * 10, Math.sin(P.a) * 10); sfx.pick(); pop(P.x, P.y - 18, WEAP[P.w].name, '#fff', 0.8);
}
function updDoors(dt) {
  for (const d of L.doors) {
    const cx = (d.x + 0.5) * T, cy = (d.y + 0.5) * T; let near = Math.hypot(P.x - cx, P.y - cy) < 24 && P.alive; if (!near) for (const e of E) if (!e.dead && Math.hypot(e.x - cx, e.y - cy) < 22) { near = true; break; }
    const was = d.a > 0.5; d.a = clamp(d.a + (near ? 7 : -3.2) * dt, 0, 1); if (!was && d.a > 0.5) sfx.door();
  }
}
function updPlayer(dt) {
  let mx = (keys.d || keys.ArrowRight ? 1 : 0) - (keys.a || keys.ArrowLeft ? 1 : 0), my = (keys.s || keys.ArrowDown ? 1 : 0) - (keys.w || keys.ArrowUp ? 1 : 0);
  if (stick) { mx += stick.x; my += stick.y; }
  if (!stick && mouse.moved && !mx && !my) { const wx = cam.x + mouse.x / Z - P.x, wy = cam.y + mouse.y / Z - P.y, wd = Math.hypot(wx, wy); if (wd > 26) { mx = wx / wd; my = wy / wd; } } const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const spd = 150, mv = Math.hypot(mx, my); if (mv > 0.05) { moveE(P, mx * spd * dt, my * spd * dt, 8); P.step += dt * 9; if (P.step > 1 && !P.fs) { P.fs = 1; } }
  const coarse = !!stick || tb.atk;
  if (mouse.moved && !coarse) P.a = Math.atan2(cam.y + mouse.y / Z - P.y, cam.x + mouse.x / Z - P.x);
  else { let bd = 320, ba = null; if (coarse || !mouse.moved) for (const e of E) { if (e.dead) continue; const d = Math.hypot(e.x - P.x, e.y - P.y); if (d < bd && los(P.x, P.y, e.x, e.y)) { bd = d; ba = Math.atan2(e.y - P.y, e.x - P.x); } } if (ba != null) P.a = turn(P.a, ba, dt * 14); else if (mv > 0.2) P.a = turn(P.a, Math.atan2(my, mx), dt * 10); }
  P.cd = Math.max(0, P.cd - dt); P.swing = Math.max(0, P.swing - dt); P.flash = Math.max(0, P.flash - dt);
  const tx = Math.floor(P.x / T), ty = Math.floor(P.y / T), idx = ty * L.w + tx, dr = L.dl.get(idx) || null;
  if (dr && P.door !== dr) { const ax = P.x + Math.cos(P.a) * 28, ay = P.y + Math.sin(P.a) * 28; let slam = false; for (const e of E) if (!e.dead && !e.stun && Math.hypot(e.x - ax, e.y - ay) < 34) { stunEnemy(e, 2.2, P.a); addScore(60, 'DOOR SLAM', '#9bf', e.x, e.y); slam = true; } if (slam) sfx.door(); }
  P.door = dr;
  const w = WEAP[P.w], want = mouse.down || keys[' '] || keys.j || tb.atk;
  if (want && (w.auto || !P.atkHeld)) playerAttack(); P.atkHeld = want ? 1 : 0;
  if (once.throw || (mouse.rdown && !P.rHeld)) throwWeapon(); P.rHeld = mouse.rdown;
  if (once.use) usePickup();
  if (L.open && Math.hypot(P.x - L.exit.x, P.y - L.exit.y) < 22) { floorClear(); }
}
function floorClear() {
  S.mode = 'clear'; S.t = 0; const tb2 = Math.max(0, Math.round((90 + S.floor * 20 - S.floorTime) * 20 / 10) * 10), acc = L.shots ? Math.round(100 * L.hits / L.shots) : 0;
  S.score += tb2; S.floorScore += tb2; S.stats.push({ floor: S.floor, score: S.floorScore, time: S.floorTime, bonus: tb2, kills: E.length }); sfx.clear(); void acc;
  if (S.floor >= FLOORS) { S.mode = 'final'; S.t = 0; try { if (S.score > S.best) { localStorage.setItem('neonclub:best', String(S.score)); S.newBest = true; S.best = S.score; } } catch { /* none */ } }
}
function updEnemy(e, dt) {
  if (e.dead) return; e.pw += dt;
  if (e.stun > 0) { e.stun -= dt; if (e.stun <= 0) { e.state = 'hunt'; e.lx = P.x; e.ly = P.y; } return; }
  e.cd = Math.max(0, e.cd - dt); e.pop = Math.max(0, e.pop - dt);
  const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), rl = L.rid[Math.floor(e.y / T) * L.w + Math.floor(e.x / T)];
  const lit = !P.alive || P.flash > 0 || P.swing > 0 || (() => { const r = L.rid[Math.floor(P.y / T) * L.w + Math.floor(P.x / T)]; return r < 0 || L.roomLamps[r] > 0; })();
  const range = lit ? 300 : 130, seen = P.alive && d < range && (angDiff(e.a, ang) < 0.95 || d < 46) && los(e.x, e.y, P.x, P.y);
  const wp = e.w ? WEAP[e.w] : WEAP.fists, base = EN[e.type].spd;
  if (seen && (e.state === 'idle' || e.state === 'search' || e.state === 'investigate')) { e.state = 'react'; e.rt = S.floor === 1 ? 0.38 : S.floor === 2 ? 0.3 : 0.24; e.pop = 0.7; e.lost = 0; pop(e.x, e.y - 16, '!', '#ff5577', 1.2); sfx.alert(); for (const o of E) if (!o.dead && o !== e && !o.stun && o.state === 'idle' && Math.hypot(o.x - e.x, o.y - e.y) < 190) { o.state = 'investigate'; o.st = 6; o.lx = P.x; o.ly = P.y; } }
  if (e.state === 'idle') {
    if (e.patrol) { if (!e.pt || Math.hypot(e.pt.x - e.x, e.pt.y - e.y) < 10) { e.pth -= dt; if (e.pth <= 0) { const r = L.rooms[e.home]; e.pt = { x: (r.x + 1 + Math.random() * (r.w - 2)) * T, y: (r.y + 1 + Math.random() * (r.h - 2)) * T }; if (blockedCircle(e.pt.x, e.pt.y, 8)) e.pt = null; e.pth = 1 + Math.random() * 2.5; } } else { const a = Math.atan2(e.pt.y - e.y, e.pt.x - e.x); e.a = turn(e.a, a, dt * 5); moveE(e, Math.cos(a) * 50 * dt, Math.sin(a) * 50 * dt, 8); } }
    else e.a = e.a0 + Math.sin(e.pw * 0.6) * 0.7;
  } else if (e.state === 'react') { e.a = turn(e.a, ang, dt * 12); e.rt -= dt; if (e.rt <= 0) { e.state = 'hunt'; e.lx = P.x; e.ly = P.y; } }
  else if (e.state === 'hunt') {
    if (seen || (P.alive && d < 90 && los(e.x, e.y, P.x, P.y))) { e.lost = 0; e.lx = P.x; e.ly = P.y; } else e.lost += dt;
    const sees = e.lost < 0.5 && P.alive;
    if (wp.gun && e.ammo > 0) {
      const rng2 = e.w === 'shotgun' ? 190 : 300;
      if (sees && d < rng2 && los(e.x, e.y, P.x, P.y)) {
        e.a = turn(e.a, ang, dt * 8); if (d > rng2 * 0.7) moveE(e, Math.cos(ang) * base * 0.6 * dt, Math.sin(ang) * base * 0.6 * dt, 8);
        e.aim += dt; const need = e.w === 'smg' ? 0.34 : 0.3;
        if (e.aim >= need && e.cd <= 0) { fireBullets(e.x + Math.cos(e.a) * 14, e.y + Math.sin(e.a) * 14, e.a, e.w, 'e', e.w === 'shotgun' ? 420 : 470, e.w === 'shotgun' ? 0.24 : e.w === 'smg' ? 0.1 : 0.05, e.w === 'shotgun' ? 5 : 1, e.w === 'shotgun' ? 0.5 : 0.9); e.ammo--; sfx.eshot(); noiseAt(e.x, e.y, 300, true); spark(e.x + Math.cos(e.a) * 14, e.y + Math.sin(e.a) * 14, '#ff9aa8', 3, 100, 0.12); if (e.w === 'smg') { e.burst++; if (e.burst >= 3) { e.burst = 0; e.cd = 1.0; e.aim = 0; } else e.cd = 0.1; } else { e.cd = e.w === 'shotgun' ? 1.5 : 0.85; e.aim = 0; } if (e.ammo <= 0) { e.w = null; } }
      } else { e.aim = 0; walkTo(e, e.lx, e.ly, base, dt); }
    } else {
      if (sees && d < 34 && e.cd <= 0 && e.wind <= 0) { e.wind = 0.28; e.a = ang; }
      if (e.wind > 0) { e.wind -= dt; e.a = turn(e.a, ang, dt * 6); if (e.wind <= 0) { e.cd = 0.8; if (P.alive && Math.hypot(P.x - e.x, P.y - e.y) < 42 && angDiff(e.a, Math.atan2(P.y - e.y, P.x - e.x)) < 1.1) { killPlayer(e); } } }
      else walkTo(e, sees ? P.x : e.lx, sees ? P.y : e.ly, base * (e.w ? 1.05 : 1.15), dt);
    }
    if (e.lost > 1.4) { e.state = 'search'; e.st = 3.2; e.aim = 0; pop(e.x, e.y - 16, '?', '#ffd27a', 1); }
  } else if (e.state === 'search' || e.state === 'investigate') {
    const dd = Math.hypot(e.lx - e.x, e.ly - e.y); e.st -= dt;
    if (dd > 22 && e.st > 0 && e.state === 'investigate') walkTo(e, e.lx, e.ly, base * 0.85, dt);
    else if (dd > 22 && e.state === 'search') { walkTo(e, e.lx, e.ly, base * 0.8, dt); e.st = Math.max(e.st, 0.5) - 0 * dt; if (dd < 90) e.st -= dt; } else { e.a += dt * 2.2; e.st -= dt * 0.5; }
    if (e.st <= 0 || (dd <= 22 && e.st < 1.2)) { e.state = 'idle'; e.a0 = e.a; e.pt = null; }
  }
  void rl;
}
function walkTo(e, tx, ty, spd, dt) {
  let wx = tx, wy = ty; const dd = Math.hypot(tx - e.x, ty - e.y);
  if (dd > 30 && !walkLine(e.x, e.y, tx, ty)) { e.pth -= dt; if (e.pth <= 0 || !e.wp) { e.wp = pathNext(e, tx, ty); e.pth = 0.25; } if (e.wp) { wx = e.wp.x; wy = e.wp.y; } }
  const a = Math.atan2(wy - e.y, wx - e.x); e.a = turn(e.a, a, dt * 9); const s = spd * dt; moveE(e, Math.cos(a) * s, Math.sin(a) * s, 8);
}
function updBullets(dt) {
  for (let i = BL.length - 1; i >= 0; i--) {
    const b = BL[i]; b.life -= dt; if (b.life <= 0) { BL.splice(i, 1); continue; }
    const steps = Math.ceil(Math.hypot(b.vx, b.vy) * dt / 6); let dead = false;
    for (let s = 0; s < steps && !dead; s++) {
      b.x += b.vx * dt / steps; b.y += b.vy * dt / steps; const tx = Math.floor(b.x / T), ty = Math.floor(b.y / T), t = tileAt(tx, ty);
      if (t === 1 || t === 4) { dead = true; spark(b.x, b.y, '#ffd0a0', 4, 90, 0.18); }
      else if (t === 3) { L.map[ty * L.w + tx] = 0; sfx.glass(); shake = Math.max(shake, 3); spark((tx + 0.5) * T, (ty + 0.5) * T, '#aef6ff', 16, 220, 0.5); const dc = L.dc; dc.fillStyle = 'rgba(0,0,0,0)'; L.bake.getContext('2d').clearRect(tx * T * BS, ty * T * BS, T * BS, T * BS); const bb = L.bake.getContext('2d'); bb.save(); bb.scale(BS, BS); bb.fillStyle = '#100a22'; bb.fillRect(tx * T, ty * T, T, T); bb.restore(); noiseAt(b.x, b.y, 220); dead = true; }
      else if (t === 2) { const dr = L.dl.get(ty * L.w + tx); if (dr && dr.a < 0.45) { dead = true; spark(b.x, b.y, '#ffd0a0', 3, 80, 0.15); } }
      if (dead) break;
      for (const l of L.lamps) if (l.alive && Math.hypot(l.x - b.x, l.y - b.y) < 12 && Math.hypot(l.px - b.x, l.py - b.y) < 20) { l.alive = false; countLamps(); sfx.lamp(); spark(l.x, l.y, l.col, 14, 200, 0.5); spark(l.x, l.y, '#fff', 4, 100, 0.2); shake = Math.max(shake, 3); }
      if (b.owner === 'p') { for (const e of E) if (!e.dead && Math.hypot(e.x - b.x, e.y - b.y) < 10) { L.hits++; if (e.stun > 0) { killEnemy(e, 'exec', Math.atan2(b.vy, b.vx)); } else killEnemy(e, 'shot', Math.atan2(b.vy, b.vx)); dead = true; break; } }
      else { if (P.alive && Math.hypot(P.x - b.x, P.y - b.y) < 8) { killPlayer(); dead = true; } else for (const e of E) if (!e.dead && Math.hypot(e.x - b.x, e.y - b.y) < 9 && Math.hypot(e.x - b.x, e.y - b.y) < Math.hypot(P.x - b.x, P.y - b.y) - 10 && b.life < 0.85) { killEnemy(e, 'friendly', Math.atan2(b.vy, b.vx)); dead = true; break; } }
    }
    if (dead) BL.splice(i, 1);
  }
  for (let i = TH.length - 1; i >= 0; i--) {
    const th = TH[i]; th.life -= dt; th.spin += dt * 24; const nx = th.x + th.vx * dt, ny = th.y + th.vy * dt; let land = false;
    if (blockedCircle(nx, ny, 4)) land = true; else { th.x = nx; th.y = ny; }
    for (const e of E) if (!e.dead && Math.hypot(e.x - th.x, e.y - th.y) < 13) { if (th.w === 'knife') killEnemy(e, 'thrown', Math.atan2(th.vy, th.vx)); else { stunEnemy(e, 2.2, Math.atan2(th.vy, th.vx)); addScore(60, 'HIT', '#9ff', e.x, e.y); } land = true; break; }
    if (th.life <= 0) land = true; if (land) { dropPickup(th.x, th.y, th.w, th.ammo); TH.splice(i, 1); }
  }
}
function tick(dt) {
  tnow += dt; if (!S) return; S.t += dt;
  if (S.mode === 'title') return;
  if (hitstop > 0) { hitstop -= dt; dt = 0; }
  const sdt = dt * S.ts;
  if (S.mode === 'intro') { if (S.t > 1.7) startRound(); updDoors(dt); }
  else if (S.mode === 'play' || S.mode === 'dead') {
    if (S.mode === 'dead') { S.ts = Math.min(1, S.ts + dt * 0.4); }
    S.runTime += sdt; S.floorTime += sdt; S.hint = Math.max(0, S.hint - sdt);
    if (S.mode === 'play') updPlayer(sdt); updDoors(sdt); for (const e of E) updEnemy(e, sdt); updBullets(sdt);
    S.comboT = Math.max(0, S.comboT - sdt); if (S.comboT <= 0) S.combo = 0;
  }
  for (let i = PT.length - 1; i >= 0; i--) { const p = PT[i]; p.life -= dt; if (p.life <= 0) { PT.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
  for (let i = POP.length - 1; i >= 0; i--) { const p = POP[i]; p.life -= dt; p.y -= 24 * dt; if (p.life <= 0) POP.splice(i, 1); }
  shake = Math.max(0, shake - dt * 30);
  if (S.mode === 'dead' && S.t > 0.6 && (once.retry || mouse.click)) retryFloor();
  else if ((S.mode === 'clear') && S.t > 0.7 && (once.next || mouse.click)) { loadFloor(S.floor + 1); S.mode = 'intro'; }
  else if (S.mode === 'final' && S.t > 1 && (once.next || mouse.click)) { S.mode = 'title'; S.t = 0; }
  musicTick();
}

// ---------- drawing ----------
const glowCache = {};
function glow(col) { if (glowCache[col]) return glowCache[col]; const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, col); gr.addColorStop(0.25, col + '99'); gr.addColorStop(1, col + '00'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return (glowCache[col] = c); }
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 1.5); CW = Math.max(320, Math.round(window.innerWidth * DPR)); CH = Math.max(240, Math.round(window.innerHeight * DPR)); cv.width = CW; cv.height = CH; lc.width = CW; lc.height = CH;
  bc.width = Math.ceil(CW / 4); bc.height = Math.ceil(CH / 4); Z = clamp(Math.min(CH / 460, CW / 600), 0.5, 2.6); HU = clamp(Math.min(window.innerWidth, window.innerHeight * 1.7) / 900, 0.75, 1.4) * DPR;
  vig = document.createElement('canvas'); vig.width = 256; vig.height = 144; const v = vig.getContext('2d'), gr = v.createRadialGradient(128, 72, 40, 128, 72, 150); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(2,0,8,.78)'); v.fillStyle = gr; v.fillRect(0, 0, 256, 144);
  scan = document.createElement('canvas'); scan.width = 4; scan.height = 4; const s = scan.getContext('2d'); s.fillStyle = 'rgba(0,0,0,.1)'; s.fillRect(0, 0, 4, 1.4);
}
function lightOf(t, e) { return e; }
function drawChar(x, y, a, col, o = {}) {
  const hero = !!o.hero, hair = hero ? '#1b0b26' : (['#2a1530', '#4a2a18', '#d9b56a', '#101018'][(o.id | 0) % 4]), skin = hero ? '#f2b896' : (['#e8b08a', '#c68863', '#f0c8a8', '#a8694a'][(o.id | 0) % 4]), sw = Math.sin(o.ph || 0) * 4.5;
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = 'rgba(0,0,0,.42)'; g.beginPath(); g.ellipse(2, 4, 12, 10, 0, 0, TAU); g.fill();
  if (o.down) { g.rotate(1.2); g.scale(1.2, 0.85); }
  // legs / shoes
  g.fillStyle = hero ? '#f4f0ff' : '#2a2038'; g.beginPath(); g.ellipse(-4 + sw, -4.5, 6, 3.6, 0, 0, TAU); g.ellipse(-4 - sw, 4.5, 6, 3.6, 0, 0, TAU); g.fill();
  g.fillStyle = hero ? '#d9d2ee' : '#17101f'; g.beginPath(); g.ellipse(-8 + sw, -4.5, 2.6, 3, 0, 0, TAU); g.ellipse(-8 - sw, 4.5, 2.6, 3, 0, 0, TAU); g.fill();
  // arms reaching forward
  const pun = o.pk > 0 && (!o.w || o.w === 'fists') ? Math.sin(Math.PI * (1 - o.pk)) : 0, ps = o.ps || 1, hx = [8, 8], hy = [-5.5, 5.5];
  if (pun) { const i = ps < 0 ? 0 : 1; hx[i] = 8 + pun * 15; hy[i] = ps * (5.5 - pun * 3.2); hx[1 - i] = 6 - pun * 2; hy[1 - i] = -ps * 6.5; }
  g.strokeStyle = col; g.lineWidth = 4.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -8.5); g.lineTo(hx[0], hy[0]); g.moveTo(0, 8.5); g.lineTo(hx[1], hy[1]); g.stroke();
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1; g.beginPath(); g.moveTo(1, -10.3); g.lineTo(hx[0], hy[0] - 2); g.moveTo(1, 10.3); g.lineTo(hx[1], hy[1] + 2); g.stroke();
  g.fillStyle = skin; g.beginPath(); g.arc(hx[0] + 1.6, hy[0] + 0.3, 2.5 + (pun && ps < 0 ? pun * 1.3 : 0), 0, TAU); g.arc(hx[1] + 1.6, hy[1] - 0.3, 2.5 + (pun && ps > 0 ? pun * 1.3 : 0), 0, TAU); g.fill();
  if (pun > 0.55) { g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.4; const i = ps < 0 ? 0 : 1; g.beginPath(); g.arc(hx[i] + 4, hy[i], 5 + pun * 3, -0.9, 0.9); g.stroke(); g.restore(); }
  // jacket / shoulders
  g.fillStyle = '#10061a'; g.beginPath(); g.ellipse(-1, 0, 6.6, 11.8, 0, 0, TAU); g.fill();
  g.fillStyle = col; g.beginPath(); g.ellipse(-1, 0, 5.6, 10.6, 0, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.ellipse(-1.5, -3.2, 3.2, 5.2, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.32)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-6, 0); g.lineTo(3.4, 0); g.stroke();
  if (hero) { g.fillStyle = '#f4f0ff'; g.beginPath(); g.moveTo(3.2, -4); g.lineTo(0.2, 0); g.lineTo(3.2, 4); g.lineTo(1.8, 0); g.closePath(); g.fill(); }
  // head: curly hair seen from above, a hint of face at the front
  g.fillStyle = skin; g.beginPath(); g.ellipse(3.4, 0, 3.3, 4.2, 0, 0, TAU); g.fill();
  g.fillStyle = hair; g.beginPath(); g.arc(0.2, 0, 5.8, 0, TAU); g.fill();
  for (let k = 0; k < 8; k++) { const t = k / 8 * TAU; g.beginPath(); g.arc(Math.cos(t) * 4.6 - 0.2, Math.sin(t) * 4.6, 2.1, 0, TAU); g.fill(); }
  g.fillStyle = hero ? 'rgba(80,220,255,.55)' : 'rgba(255,255,255,.14)'; g.beginPath(); g.arc(-1, -1.6, 2.2, 0, TAU); g.fill();
  if (hero) { g.fillStyle = '#0b0614'; g.fillRect(5.2, -3.6, 1.6, 7.2); g.fillStyle = 'rgba(55,232,255,.85)'; g.fillRect(5.6, -3.2, 0.9, 6.4); }
  g.strokeStyle = col; g.lineWidth = 1; g.globalAlpha = 0.55; g.beginPath(); g.ellipse(-1, 0, 6.6, 11.8, 0, 0, TAU); g.stroke(); g.globalAlpha = 1;
  if (o.w && o.w !== 'fists') { const w = WEAP[o.w]; if (WIMG[o.w]) { g.save(); g.translate(8, 5.5); if (!w.gun) g.rotate(o.wind ? -0.9 : o.pk > 0 && o.w === 'bat' ? -1.3 + 2.6 * (1 - o.pk) : 0); if (o.pk > 0 && o.w === 'knife') g.translate(Math.sin(Math.PI * (1 - o.pk)) * 10, 0); weaponSprite(o.w, w.gun ? -1 : -2, 0, 0.58); g.restore(); } else if (w.gun) { g.fillStyle = '#16101f'; g.fillRect(10, 3, 14, 4.4); g.fillStyle = w.col; g.fillRect(20, 3, 4, 4.4); } else { g.strokeStyle = w.col; g.lineWidth = o.w === 'knife' ? 2 : 4; g.lineCap = 'round'; g.beginPath(); const sw2 = o.wind ? -0.9 : 0; g.moveTo(10, 6); g.lineTo(10 + Math.cos(sw2) * w.len, 6 + Math.sin(sw2) * w.len); g.stroke(); } }
  g.restore();
}
function draw(time) {
  if (!S) return; const hs = S.mode === 'title';
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#06020d'; g.fillRect(0, 0, CW, CH);
  if (hs) { drawTitle(time); return; }
  const vw = CW / Z, vh = CH / Z, mw = L.w * T, mh = L.h * T; let tx = P.x - vw / 2, ty = P.y - vh / 2;
  if (P.alive && mouse.moved && !stick) { tx += clamp((mouse.x / Z + cam.x - P.x) * 0.3, -90, 90); ty += clamp((mouse.y / Z + cam.y - P.y) * 0.3, -70, 70); }
  tx = mw <= vw ? (mw - vw) / 2 : clamp(tx, 0, mw - vw); ty = mh <= vh ? (mh - vh) / 2 : clamp(ty, 0, mh - vh);
  cam.x = lerp(cam.x, tx, 0.14); cam.y = lerp(cam.y, ty, 0.14);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0, cx = cam.x + sx / Z, cy = cam.y + sy / Z;
  g.setTransform(Z, 0, 0, Z, -cx * Z, -cy * Z);
  const bpm = 118 + Math.min(S.combo, 8) * 3, beat = (time * bpm / 60) % 1, pulse = Math.pow(1 - beat, 3);
  g.drawImage(L.bake, 0, 0, L.bake.width, L.bake.height, 0, 0, mw, mh);
  // dance floor lights
  const bi = Math.floor(time * bpm / 60);
  for (const r of L.rooms) if (r.theme === 'dance' && r.x * T < cx + vw && (r.x + r.w) * T > cx && r.y * T < cy + vh && (r.y + r.h) * T > cy) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { if (L.map[y * L.w + x] === 4) continue; const k = (x * 3 + y * 5 + bi) % 7; if (k > 2) continue; g.fillStyle = ['rgba(255,47,160,', 'rgba(55,232,255,', 'rgba(165,107,255,'][k] + (0.1 + 0.18 * pulse) + ')'; g.fillRect(x * T + 1, y * T + 1, T - 2, T - 2); }
  g.drawImage(L.decal, 0, 0, L.decal.width, L.decal.height, 0, 0, mw, mh);
  // exit pad
  { const ex = L.exit.x, ey = L.exit.y, c = L.open ? '#7bffb0' : '#ff4f6a', pu = 0.6 + 0.4 * Math.sin(time * 5); g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = L.open ? 0.55 * pu + 0.2 : 0.25; g.drawImage(glow(c), ex - 46, ey - 46, 92, 92); g.restore(); g.strokeStyle = c; g.lineWidth = 2; g.globalAlpha = 0.9; g.strokeRect(ex - 18, ey - 18, 36, 36); g.beginPath(); g.moveTo(ex - 9, ey - 6); g.lineTo(ex, ey + 6); g.lineTo(ex + 9, ey - 6); g.stroke(); g.globalAlpha = 1; g.fillStyle = c; g.font = '700 8px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(L.open ? 'EXIT' : 'LOCKED', ex, ey + 30); }
  // pickups
  const vis = (o) => P.alive ? los(P.x, P.y, o.x, o.y) && Math.hypot(o.x - P.x, o.y - P.y) < 700 : true;
  for (const p of PK) { if (!vis(p)) continue; const w = WEAP[p.w], c = w.col || '#fff', bob = Math.sin(time * 3 + p.bob) * 1.5; g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5; g.drawImage(glow(c), p.x - 17, p.y - 17 + bob, 34, 34); g.restore(); g.save(); g.translate(p.x, p.y + bob); g.rotate(0.5); if (!weaponSprite(p.w, 0, 0, 0.72, true)) { g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); g.moveTo(-9, 0); g.lineTo(9, 0); g.stroke(); } g.restore(); if (Math.hypot(p.x - P.x, p.y - P.y) < 34 && P.alive) { g.fillStyle = '#fff'; g.font = '700 7px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('E  ' + w.name, p.x, p.y - 12); } }
  // doors
  for (const d of L.doors) { const px = d.x * T, py = d.y * T, ang = d.a * 1.45; g.save(); g.translate(d.v ? px + T / 2 : px + 2, d.v ? py + 2 : py + T / 2); g.rotate((d.v ? Math.PI / 2 : 0) + ang * (d.v ? 1 : 1)); const len = T - 4; g.fillStyle = '#2a1647'; g.fillRect(0, -2.5, len, 5); g.strokeStyle = '#ff4fd8'; g.lineWidth = 1.2; g.strokeRect(0, -2.5, len, 5); g.restore(); }
  // enemies
  for (const e of E) { if (e.dead || !vis(e)) continue; const c = EN[e.type].col; if (e.state !== 'idle' || true) { if (!e.stun && P.alive) { g.save(); g.globalCompositeOperation = 'lighter'; const cn = e.state === 'hunt' || e.state === 'react' ? 'rgba(255,60,90,' : 'rgba(255,230,140,'; const rr = 150, gr2 = g.createRadialGradient(e.x, e.y, 6, e.x, e.y, rr); gr2.addColorStop(0, cn + (e.state === 'react' || e.state === 'hunt' ? '.2)' : '.12)')); gr2.addColorStop(1, cn + '0)'); g.fillStyle = gr2; g.beginPath(); g.moveTo(e.x, e.y); g.arc(e.x, e.y, rr, e.a - 0.95, e.a + 0.95); g.closePath(); g.fill(); g.restore(); } }
    if (e.aim > 0.05 && e.w && WEAP[e.w].gun && !e.stun) { g.save(); g.strokeStyle = 'rgba(255,60,90,' + Math.min(0.9, e.aim * 2.2) + ')'; g.lineWidth = 1; g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(e.x + Math.cos(e.a) * 260, e.y + Math.sin(e.a) * 260); g.stroke(); g.restore(); }
    drawChar(e.x, e.y, e.a, e.stun ? '#6a5a88' : c, { w: e.w, wind: e.wind > 0, down: e.stun > 0, id: e.id, ph: e.pw * 6 });
    if (e.wind > 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.7; g.drawImage(glow('#ff3355'), e.x - 20, e.y - 20, 40, 40); g.restore(); }
    if (e.stun > 0) { g.fillStyle = '#fff'; g.font = '700 9px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('✦ ✦', e.x, e.y - 14 + Math.sin(time * 8) * 2); } }
  // player
  if (P.alive) {
    drawChar(P.x, P.y, P.a, '#ff4fb8', { w: P.w, hero: 1, ph: P.step * 1.6, pk: P.swing > 0 ? P.swing / 0.2 : 0, ps: P.ps });
    if (P.swing > 0) { const w = WEAP[P.w], k = P.swing / 0.2, c = w.col || '#cfffff'; g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = c; g.globalAlpha = k; g.lineWidth = 7 * k + 1; g.lineCap = 'round'; g.beginPath(); g.arc(P.x, P.y, w.rng - 4, P.swingA - w.arc / 2 + (1 - k) * w.arc * 0.6, P.swingA + w.arc / 2 - k * 0.2); g.stroke(); g.restore(); }
    if (P.flash > 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = P.flash * 9; g.drawImage(glow('#ffd27a'), P.x + Math.cos(P.a) * 20 - 30, P.y + Math.sin(P.a) * 20 - 30, 60, 60); g.restore(); }
  }
  // bullets, thrown
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  for (const b of BL) { const sp = Math.hypot(b.vx, b.vy), k = 22 / sp; g.strokeStyle = b.col; g.lineWidth = 2.4; g.beginPath(); g.moveTo(b.x - b.vx * k, b.y - b.vy * k); g.lineTo(b.x, b.y); g.stroke(); g.globalAlpha = 0.8; g.drawImage(glow(b.owner === 'p' ? '#ffd27a' : '#ff4f6a'), b.x - 10, b.y - 10, 20, 20); g.globalAlpha = 1; }
  for (const p of PT) { const k = p.life / p.max; g.strokeStyle = p.col; g.globalAlpha = clamp(k * 1.4, 0, 1); g.lineWidth = p.sz; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); g.stroke(); }
  g.restore(); g.globalAlpha = 1;
  for (const th of TH) { g.save(); g.translate(th.x, th.y); g.rotate(th.spin); const w = WEAP[th.w], c = w.col || '#fff'; if (!weaponSprite(th.w, 0, 0, 0.62, true)) { g.strokeStyle = c; g.lineWidth = 3; g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.stroke(); } g.restore(); }
  // lamps (fixtures)
  for (const l of L.lamps) { if (!l.alive) { g.fillStyle = '#1a1226'; g.beginPath(); g.arc(l.px, l.py, 2, 0, TAU); g.fill(); continue; } g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = l.col; g.globalAlpha = 0.9; g.beginPath(); g.arc(l.px + l.nx * 3, l.py + l.ny * 3, 3, 0, TAU); g.fill(); g.globalAlpha = 0.5; g.drawImage(glow(l.col), l.px - 14 + l.nx * 5, l.py - 14 + l.ny * 5, 28, 28); g.restore(); }
  // lighting
  lg.setTransform(1, 0, 0, 1, 0, 0); lg.globalCompositeOperation = 'source-over'; lg.fillStyle = 'rgba(5,1,12,0.62)'; lg.fillRect(0, 0, CW, CH); lg.globalCompositeOperation = 'destination-out'; lg.setTransform(Z, 0, 0, Z, -cx * Z, -cy * Z);
  const cut = (x, y, r, a, room) => { lg.save(); if (room != null) { const rm = L.rooms[room]; lg.beginPath(); lg.rect((rm.x - 1) * T, (rm.y - 1) * T, (rm.w + 2) * T, (rm.h + 2) * T); lg.clip(); } const gr = lg.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,' + a + ')'); gr.addColorStop(0.6, 'rgba(0,0,0,' + a * 0.45 + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)'); lg.fillStyle = gr; lg.fillRect(x - r, y - r, r * 2, r * 2); lg.restore(); };
  for (const l of L.lamps) if (l.alive && l.x > cx - 220 && l.x < cx + vw + 220 && l.y > cy - 220 && l.y < cy + vh + 220) cut(l.x, l.y, l.rad * (1 + 0.04 * pulse), 0.92, l.room);
  for (const r of L.rooms) if (r.theme === 'dance') { const c = { x: (r.x + r.w / 2) * T, y: (r.y + r.h / 2) * T }; cut(c.x, c.y, Math.max(r.w, r.h) * T * 0.62, 0.85, r.id); }
  cut(P.x, P.y, 95, 0.75); if (P.flash > 0) cut(P.x + Math.cos(P.a) * 30, P.y + Math.sin(P.a) * 30, 190, 0.95);
  for (const b of BL) cut(b.x, b.y, 40, 0.5);
  { const ex = L.exit; cut(ex.x, ex.y, 80, L.open ? 0.9 : 0.5); }
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(lc, 0, 0);
  g.setTransform(Z, 0, 0, Z, -cx * Z, -cy * Z); g.save(); g.globalCompositeOperation = 'lighter';
  for (const l of L.lamps) { if (!l.alive || l.x < cx - 220 || l.x > cx + vw + 220 || l.y < cy - 220 || l.y > cy + vh + 220) continue; const rm = L.rooms[l.room]; g.save(); g.beginPath(); g.rect((rm.x - 1) * T, (rm.y - 1) * T, (rm.w + 2) * T, (rm.h + 2) * T); g.clip(); g.globalAlpha = 0.14 + 0.06 * pulse; g.drawImage(glow(l.col), l.x - l.rad * 1.15, l.y - l.rad * 1.15, l.rad * 2.3, l.rad * 2.3); g.restore(); }
  for (const r of L.rooms) if (r.theme === 'dance') { const cxr = (r.x + r.w / 2) * T, cyr = (r.y + r.h / 2) * T, cols = ['#ff2fa0', '#37e8ff', '#a56bff']; g.save(); g.beginPath(); g.rect((r.x - 1) * T, (r.y - 1) * T, (r.w + 2) * T, (r.h + 2) * T); g.clip(); for (let i = 0; i < 3; i++) { const a = time * (0.5 + i * 0.23) + i * 2.1; g.globalAlpha = 0.2 + 0.1 * pulse; g.drawImage(glow(cols[i]), cxr + Math.cos(a) * r.w * T * 0.28 - 90, cyr + Math.sin(a * 1.3) * r.h * T * 0.28 - 90, 180, 180); } g.restore(); }
  g.restore();
  g.setTransform(Z, 0, 0, Z, -cx * Z, -cy * Z);
  for (const p of POP) { const k = p.life / p.max; g.globalAlpha = clamp(k * 2, 0, 1); g.font = '800 ' + Math.round(11 * p.sz) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = 'rgba(5,0,15,.9)'; g.strokeText(p.txt, p.x, p.y); g.fillStyle = p.col; g.fillText(p.txt, p.x, p.y); } g.globalAlpha = 1;
  // bloom
  bg.drawImage(cv, 0, 0, bc.width, bc.height); g.setTransform(1, 0, 0, 1, 0, 0); g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.22; g.drawImage(bc, 0, 0, CW, CH); g.restore();
  g.globalAlpha = 1; g.drawImage(vig, 0, 0, CW, CH); g.fillStyle = g.createPattern(scan, 'repeat'); g.fillRect(0, 0, CW, CH);
  if (S.mode === 'dead') { g.fillStyle = 'rgba(255,40,100,' + clamp(0.4 - S.t * 0.4, 0, 0.4) + ')'; g.fillRect(0, 0, CW, CH); }
  drawHud(time, pulse);
}
const F = (px, w = 700) => w + ' ' + Math.round(px * HU) + 'px system-ui,"Segoe UI",Roboto,sans-serif';
function neonText(txt, x, y, px, col, align = 'center', wt = 800, blur = 14) { g.save(); g.font = F(px, wt); g.textAlign = align; g.textBaseline = 'middle'; g.shadowColor = col; g.shadowBlur = blur * HU; g.fillStyle = col; g.fillText(txt, x, y); g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = 0.85; g.fillText(txt, x, y); g.restore(); }
function drawHud(time, pulse) {
  const m = 16 * HU; g.setTransform(1, 0, 0, 1, 0, 0);
  neonText(String(Math.round(S.score)).padStart(6, '0'), m, m + 12 * HU, 26, '#37e8ff', 'left');
  g.font = F(11, 700); g.fillStyle = 'rgba(255,255,255,.7)'; g.textAlign = 'left'; g.textBaseline = 'middle'; const left = E.filter((e) => !e.dead).length;
  g.fillText('FLOOR ' + S.floor + '/' + FLOORS + '   ·   ' + (L.open ? 'GET TO THE EXIT' : left + ' LEFT') + (S.daily ? '   ·   DAILY' : ''), m, m + 38 * HU);
  if (!coarseMode() && S.mode !== 'title') { const LG = [['WASD', 'move'], ['MOUSE', 'aim + walk toward'], ['CLICK', 'attack'], ['E', 'pick up weapon'], ['RIGHT-CLICK', 'throw weapon'], ['R', 'retry'], ['ENTER', 'next floor'], ['ESC', 'leave']]; const ly = m + 62 * HU, lh = 15 * HU, kw = 96 * HU; g.font = F(11, 800); g.textBaseline = 'middle'; g.textAlign = 'left'; const bw = 92 * HU, bh = 20 * HU; legendBtn = { x: m - 4 * HU, y: ly - bh / 2, w: bw, h: bh }; g.fillStyle = 'rgba(5,0,14,.7)'; g.fillRect(legendBtn.x, legendBtn.y, bw, bh); g.save(); g.shadowColor = '#37e8ff'; g.shadowBlur = 6 * HU; g.strokeStyle = '#37e8ff'; g.lineWidth = 1.5; g.strokeRect(legendBtn.x, legendBtn.y, bw, bh); g.restore(); g.fillStyle = '#37e8ff'; g.fillText((legendOpen ? '▾' : '▸') + ' LEGEND', m + 4 * HU, ly + 1);
    if (legendOpen) { g.font = F(10, 700); const y0 = ly + bh / 2 + 12 * HU; g.fillStyle = 'rgba(5,0,14,.78)'; g.fillRect(m - 8 * HU, y0 - 10 * HU, 215 * HU, LG.length * lh + 8 * HU); LG.forEach((r, k) => { g.fillStyle = '#37e8ff'; g.fillText(r[0], m, y0 + k * lh); g.fillStyle = 'rgba(255,255,255,.55)'; g.fillText('=', m + kw - 14 * HU, y0 + k * lh); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillText(r[1], m + kw, y0 + k * lh); }); } }
  if (S.combo > 1) { const mult = Math.min(6, 1 + (S.combo - 1) * 0.5), x = CW - m; neonText('x' + mult.toFixed(1), x, m + 14 * HU, 30 + Math.min(S.combo, 8) * 1.2, '#ffe66b', 'right'); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x - 120 * HU, m + 36 * HU, 120 * HU, 5 * HU); g.fillStyle = '#ffe66b'; g.fillRect(x - 120 * HU * (S.comboT / 3.2), m + 36 * HU, 120 * HU * (S.comboT / 3.2), 5 * HU); }
  const w = WEAP[P.w]; neonText(w.name, m, CH - m - 24 * HU, 15, w.col || '#cfe', 'left', 800, 8); if (WIMG[P.w]) { const im = WIMG[P.w], iw = 86 * HU, ih = iw * im.naturalHeight / im.naturalWidth; g.drawImage(im, m + 100 * HU, CH - m - 24 * HU - ih / 2, iw, ih); }
  if (w.gun) { for (let i = 0; i < (P.w === 'smg' ? Math.ceil(P.ammo / 4) : P.ammo); i++) { g.fillStyle = w.col; g.fillRect(m + i * 9 * HU, CH - m - 8 * HU, 6 * HU, 12 * HU); } if (P.ammo <= 0) { g.font = F(11, 700); g.fillStyle = '#ff6b8a'; g.textAlign = 'left'; g.fillText('EMPTY — ATTACK TO THROW', m, CH - m - 2 * HU); } }
  if (S.hint > 0 && S.mode === 'play') { g.globalAlpha = clamp(S.hint, 0, 1) * 0.85; g.font = F(11, 600); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(coarseMode() ? 'LEFT: MOVE   ·   ATTACK / THROW / USE' : 'WASD OR MOUSE MOVE  ·  MOUSE AIM  ·  CLICK ATTACK  ·  RIGHT-CLICK THROW  ·  E PICK UP  ·  SHOOT LAMPS FOR DARKNESS', CW / 2, CH - m - 6 * HU); g.globalAlpha = 1; }
  if (stick) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(stick.ox * DPR, stick.oy * DPR, 46 * DPR, 0, TAU); g.stroke(); g.fillStyle = 'rgba(55,232,255,.4)'; g.beginPath(); g.arc((stick.ox + stick.x * 30) * DPR, (stick.oy + stick.y * 30) * DPR, 20 * DPR, 0, TAU); g.fill(); }
  if (S.mode === 'intro') { const k = S.t / 1.7, a = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1; g.globalAlpha = clamp(a, 0, 1); g.fillStyle = 'rgba(5,0,12,' + (0.55 * a) + ')'; g.fillRect(0, CH * 0.38, CW, CH * 0.24); neonText('FLOOR ' + S.floor, CW / 2, CH / 2 - 14 * HU, 40, '#ff2fa0'); neonText(FLOORNAME[S.floor - 1], CW / 2, CH / 2 + 20 * HU, 18, '#37e8ff', 'center', 700, 8); g.globalAlpha = 1; }
  if (S.mode === 'dead') { const a = clamp(S.t * 2, 0, 1); g.globalAlpha = a; neonText('SIGNAL LOST', CW / 2, CH / 2 - 10 * HU, 46, '#ff2f6a'); if (S.t > 0.6) neonText(coarseMode() ? 'TAP TO RETRY' : 'PRESS R  ·  OR CLICK', CW / 2, CH / 2 + 30 * HU, 16, '#fff', 'center', 700, 6); g.globalAlpha = 1; }
  if (S.mode === 'clear' || S.mode === 'final') drawSummary();
}
const coarseMode = () => window.matchMedia?.('(pointer: coarse)').matches;
function gradeOf(score, kills) { const v = score / Math.max(1, kills); return v >= 520 ? 'S' : v >= 380 ? 'A' : v >= 270 ? 'B' : v >= 180 ? 'C' : 'D'; }
function drawSummary() {
  const a = clamp(S.t * 2.5, 0, 1); g.globalAlpha = a; g.fillStyle = 'rgba(4,0,12,.82)'; g.fillRect(0, 0, CW, CH);
  const fin = S.mode === 'final', st = S.stats[S.stats.length - 1], cx = CW / 2, y0 = CH * 0.18;
  neonText(fin ? 'CLUB CLEARED' : 'FLOOR ' + S.floor + ' CLEAR', cx, y0, 38, fin ? '#7bffb0' : '#37e8ff');
  const sc = fin ? S.score : st.score, kl = fin ? S.stats.reduce((n, s) => n + s.kills, 0) : st.kills, gr = gradeOf(sc, kl), gc = { S: '#ffe66b', A: '#7bffb0', B: '#37e8ff', C: '#c06bff', D: '#ff6b8a' }[gr];
  neonText(gr, cx, CH * 0.43, 120, gc, 'center', 900, 30);
  neonText('SCORE ' + String(sc).padStart(6, '0'), cx, CH * 0.65, 22, '#fff', 'center', 800, 8);
  g.font = F(12, 600); g.fillStyle = 'rgba(255,255,255,.75)'; g.textAlign = 'center';
  g.fillText(fin ? 'TIME ' + S.runTime.toFixed(1) + 's   ·   RETRIES ' + S.deaths + (S.newBest ? '   ·   NEW BEST!' : '   ·   BEST ' + S.best) : 'TIME ' + st.time.toFixed(1) + 's   ·   TIME BONUS +' + st.bonus + '   ·   KILLS ' + st.kills, cx, CH * 0.72);
  if (S.t > 0.7) { g.globalAlpha = 0.6 + 0.4 * Math.sin(tnow * 5); g.font = F(14, 700); g.fillStyle = '#fff'; g.fillText(coarseMode() ? 'TAP TO CONTINUE' : 'PRESS ENTER  ·  OR CLICK', cx, CH * 0.82); }
  g.globalAlpha = 1;
}
function drawTitle(time) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (titleImg) { const iw = titleImg.naturalWidth, ih = titleImg.naturalHeight, s = Math.max(CW / iw, CH / ih) * 1.04, dw = iw * s, dh = ih * s; g.globalAlpha = 0.9; g.drawImage(titleImg, (CW - dw) / 2 + Math.sin(time * 0.3) * 6, (CH - dh) / 2, dw, dh); g.globalAlpha = 1; }
  else { const gr = g.createLinearGradient(0, 0, 0, CH); gr.addColorStop(0, '#1a0733'); gr.addColorStop(1, '#05010d'); g.fillStyle = gr; g.fillRect(0, 0, CW, CH); }
  g.fillStyle = 'rgba(4,0,12,.5)'; g.fillRect(0, 0, CW, CH); g.drawImage(vig, 0, 0, CW, CH);
  const cx = CW / 2, ty = CH * 0.3; neonText('NEON CLUB', cx, ty, 78, '#ff2fa0', 'center', 900, 34); neonText('ONE HIT.  EVERYBODY DIES.', cx, ty + 56 * HU, 15, '#37e8ff', 'center', 700, 8);
  titleBtns = []; const bw = Math.min(CW * 0.8, 300 * HU), bh = 46 * HU, y1 = CH * 0.56;
  [['1', 'DAILY RUN', 'SAME CLUB FOR EVERYONE TODAY', '#37e8ff', true], ['2', 'RANDOM RUN', 'A BRAND NEW CLUB', '#ff2fa0', false]].forEach((b, i) => { const y = y1 + i * (bh + 14 * HU), x = cx - bw / 2; titleBtns.push({ x, y, w: bw, h: bh, daily: b[4] }); g.fillStyle = 'rgba(8,2,20,.7)'; g.fillRect(x, y, bw, bh); g.save(); g.shadowColor = b[3]; g.shadowBlur = 14 * HU; g.strokeStyle = b[3]; g.lineWidth = 2; g.strokeRect(x, y, bw, bh); g.restore(); neonText(b[1], cx, y + bh * 0.38, 18, b[3], 'center', 800, 6); g.font = F(9, 600); g.fillStyle = 'rgba(255,255,255,.6)'; g.textAlign = 'center'; g.fillText((coarseMode() ? '' : '[' + b[0] + ']  ') + b[2], cx, y + bh * 0.76); });
  g.font = F(10, 600); g.fillStyle = 'rgba(255,255,255,.55)'; g.textAlign = 'center'; g.fillText(S.best ? 'BEST ' + S.best : '3 FLOORS  ·  SHOOT THE LAMPS  ·  WATCH THE DOORS', cx, CH - 24 * HU);
  g.fillStyle = g.createPattern(scan, 'repeat'); g.fillRect(0, 0, CW, CH);
}
let titleBtns = [], legendBtn = null, legendOpen = false;

// ---------- start / stop ----------
export function start(c) {
  if (on) return; ctx = c; on = true; keys = {}; once = {}; mouse = { x: 0, y: 0, down: 0, rdown: 0, moved: 0 }; stick = null; tb = { atk: 0, thr: 0 };
  root = document.createElement('div'); root.className = 'sdg ncg'; cv = document.createElement('canvas'); cv.className = 'ncv'; g = cv.getContext('2d');
  lc = document.createElement('canvas'); lg = lc.getContext('2d'); bc = document.createElement('canvas'); bg = bc.getContext('2d');
  const bye = document.createElement('button'); bye.type = 'button'; bye.className = 'sdgleave'; bye.textContent = 'leave'; bye.addEventListener('click', () => ctx.leave?.()); root.append(cv, bye); document.body.append(root);
  resize(); S = { mode: 'title', t: 0, combo: 0, best: 0, floor: 1, ts: 1, stats: [], score: 0, hint: 0 }; try { S.best = Number(localStorage.getItem('neonclub:best')) || 0; } catch { /* none */ }
  L = genFloor(12345, 1); L.bake = document.createElement('canvas'); P = { x: 0, y: 0, a: 0, w: 'fists', ammo: 0, alive: true, flash: 0, swing: 0 };
  loadWeaponArt(); const im = new Image(); im.onload = () => { titleImg = im; }; im.src = '/sfx/nc-title.webp';
  const begin = (daily) => { audio(); musicStart(); musicSet(MUSIC[0]); newRun(daily); };
  const toWorldBtn = (e) => { const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * (CW / r.width), y = (e.clientY - r.top) * (CH / r.height); return { x, y }; };
  listen(window, 'resize', resize);
  try { if (localStorage.getItem('ncdebug')) window.__nc = { get S() { return S; }, get L() { return L; }, get P() { return P; }, get E() { return E; }, get PK() { return PK; } }; } catch { /* none */ }
  listen(window, 'keydown', (e) => {
    if (e.key === 'Escape') { ctx.leave?.(); return; } if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault(); if (e.repeat) return; keys[k] = 1; audio();
    if (S.mode === 'title') { if (k === '1' || k === 'Enter') begin(true); else if (k === '2') begin(false); return; }
    if (k === 'e' || k === 'f' || k === 'l') once.use = 1; if (k === 'shift' || k === 'k' || k === 'x') once.throw = 1; if (k === 'r') once.retry = 1; if (k === 'Enter' || k === ' ') { once.next = 1; once.retry = once.retry || (S.mode === 'dead'); }
  });
  listen(window, 'keyup', (e) => { keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = 0; });
  listen(window, 'blur', () => { keys = {}; mouse.down = 0; });
  listen(cv, 'contextmenu', (e) => e.preventDefault());
  listen(cv, 'pointermove', (e) => { const p = toWorldBtn(e); mouse.x = p.x; mouse.y = p.y; if (e.pointerType === 'mouse') mouse.moved = 1; if (stick && e.pointerId === stick.id) { const dx = e.clientX - stick.ox, dy = e.clientY - stick.oy, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 46); stick.x = dx / d * k; stick.y = dy / d * k; } });
  listen(cv, 'pointerdown', (e) => {
    const p = toWorldBtn(e); mouse.x = p.x; mouse.y = p.y; audio(); musicStart();
    if (S.mode === 'title') { for (const b of titleBtns) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) begin(b.daily); return; }
    if (legendBtn && e.button !== 2 && p.x >= legendBtn.x && p.x <= legendBtn.x + legendBtn.w && p.y >= legendBtn.y && p.y <= legendBtn.y + legendBtn.h) { legendOpen = !legendOpen; return; }
    if (e.pointerType === 'mouse') { mouse.moved = 1; if (e.button === 2) mouse.rdown = 1; else mouse.down = 1; mouse.click = 1; }
    else { if (e.clientX < window.innerWidth * 0.45 && !stick) { stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 }; cv.setPointerCapture?.(e.pointerId); } else if (e.clientX > window.innerWidth * 0.75 && e.clientY < window.innerHeight * 0.5) once.throw = 1; else if (e.clientX > window.innerWidth * 0.75) once.use = 1; else tb.atk = 1; mouse.click = 1; }
  });
  const up = (e) => { if (e.pointerType === 'mouse') { if (e.button === 2) mouse.rdown = 0; else mouse.down = 0; } else { if (stick && e.pointerId === stick.id) stick = null; else tb.atk = 0; } };
  listen(window, 'pointerup', up); listen(window, 'pointercancel', up);
  last = performance.now(); raf = requestAnimationFrame(frame);
}
function frame(now) {
  if (!on) return; raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  try { tick(dt); sched(); draw(now / 1000); } catch (err) { console.error('neonclub', err); }
  once = {}; mouse.click = 0;
}
export function stop() {
  on = false; cancelAnimationFrame(raf); clearInterval(schedIv); while (cleanups.length) { try { cleanups.pop()(); } catch { /* gone */ } }
  try { musicEl?.pause(); musicEl && (musicEl.src = ''); } catch { /* gone */ } musicEl = null; musicSrc = null; musicOk = 0; musicTrack = ''; try { ac?.close(); } catch { /* gone */ } ac = null; master = comp = sfxBus = musicBus = musicLP = dly = noiseBuf = null; nextT = 0; stepN = 0;
  root?.remove(); root = cv = g = lc = lg = bc = bg = null; S = null; L = null; titleImg = null;
}
