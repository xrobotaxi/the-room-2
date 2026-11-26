// Tesseract Station: the world and the physics (no drawing, no sound, no page code, so it can be tested in Node).
// Three sectors built from rectangles. Letters in a sector: # wall, . air, o window, B bomb block, S shot block, C crumbling floor,
// D blue door, L locked door, ^ spikes, a hazard pool, and markers that become things: P start, s save, < > lifts, m b j e k d items, c f t w enemies.
export const TS = 32;
export const PH = { RUN: 205, GACC: 2300, AACC: 1500, FRIC: 2700, GRAV: 1750, JUMP: -615, CUT: 0.42, MAXFALL: 820, COY: 0.09, BUF: 0.13, DJ: -480, BALL: 185, BOOST: -740, BJUMP: -600 };
export const BOMB = { FUSE: 2.1, AIR: 0.3, R: 56, BOOST_R: 66 };
export const BODY = { sw: 20, sh: 40, bw: 24, bh: 24 };
const SOLIDS = new Set(['#', 'B', 'S', 'C', 'D', 'L']);

export function makeLevel(def) {
  const g = def.grid.map((r) => r.slice());
  const lv = { ...def, grid: g, w: g[0].length, h: g.length };
  lv.at = (tx, ty) => (tx < 0 || ty < 0 || tx >= lv.w || ty >= lv.h ? '#' : g[ty][tx]);
  lv.solid = (tx, ty) => SOLIDS.has(lv.at(tx, ty));
  lv.set = (tx, ty, ch) => { if (tx >= 0 && ty >= 0 && tx < lv.w && ty < lv.h) g[ty][tx] = ch; };
  return lv;
}

// ---------- boxes against tiles ----------
export function hitsSolid(lv, b) {
  const x0 = Math.floor(b.x / TS), x1 = Math.floor((b.x + b.w - 0.01) / TS), y0 = Math.floor(b.y / TS), y1 = Math.floor((b.y + b.h - 0.01) / TS);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (lv.solid(tx, ty)) return true;
  return false;
}
export function moveX(lv, b, dx) {
  let hit = false; const n = Math.max(1, Math.ceil(Math.abs(dx) / 8)), s = dx / n;
  for (let i = 0; i < n; i++) {
    b.x += s;
    const x0 = Math.floor(b.x / TS), x1 = Math.floor((b.x + b.w - 0.01) / TS), y0 = Math.floor(b.y / TS), y1 = Math.floor((b.y + b.h - 0.01) / TS);
    for (let ty = y0; ty <= y1 && !hit; ty++) for (let tx = x0; tx <= x1; tx++) if (lv.solid(tx, ty)) { b.x = s > 0 ? tx * TS - b.w : (tx + 1) * TS; hit = true; break; }
    if (hit) break;
  }
  return hit;
}
export function moveY(lv, b, dy) {
  let hit = 0; const n = Math.max(1, Math.ceil(Math.abs(dy) / 8)), s = dy / n;
  for (let i = 0; i < n; i++) {
    b.y += s;
    const x0 = Math.floor(b.x / TS), x1 = Math.floor((b.x + b.w - 0.01) / TS), y0 = Math.floor(b.y / TS), y1 = Math.floor((b.y + b.h - 0.01) / TS);
    for (let ty = y0; ty <= y1 && !hit; ty++) for (let tx = x0; tx <= x1; tx++) if (lv.solid(tx, ty)) { b.y = s > 0 ? ty * TS - b.h : (ty + 1) * TS; hit = s > 0 ? 1 : -1; break; }
    if (hit) break;
  }
  return hit;
}
const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));

// ---------- the pilot ----------
export function newPilot(tx, ty) { // tx, ty: the tile the feet stand in
  return { x: tx * TS + (TS - BODY.sw) / 2, y: (ty + 1) * TS - BODY.sh, w: BODY.sw, h: BODY.sh, vx: 0, vy: 0, face: 1, ball: false, onGround: false, coy: 0, buf: 0, airJumps: 0, jumping: false, ev: [], roll: 0, run: 0 };
}
export function morph(lv, p, toBall) { // fold into / out of the sphere (keeps the feet where they are); false if there is no room
  const bottom = p.y + p.h, cx = p.x + p.w / 2, nw = toBall ? BODY.bw : BODY.sw, nh = toBall ? BODY.bh : BODY.sh;
  const nb = { x: cx - nw / 2, y: bottom - nh, w: nw, h: nh };
  if (hitsSolid(lv, nb)) { // try nudging sideways a little (the sphere is wider than the suit)
    for (const d of [-3, 3, -6, 6]) { const t = { ...nb, x: nb.x + d }; if (!hitsSolid(lv, t)) { Object.assign(p, { x: t.x, y: t.y, w: nw, h: nh, ball: toBall }); return true; } }
    return false;
  }
  Object.assign(p, { x: nb.x, y: nb.y, w: nw, h: nh, ball: toBall }); return true;
}
// inp: { x:-1|0|1, jump (held), jumpEdge, downEdge, upEdge }, ab: { sphere, bomb, thrust }. Events go to p.ev.
export function stepPilot(lv, p, inp, dt, ab) {
  p.ev.length = 0;
  const top = p.ball ? PH.BALL : PH.RUN, acc = p.onGround ? PH.GACC : PH.AACC;
  if (inp.x) { p.vx = approach(p.vx, inp.x * top, acc * dt); p.face = inp.x; } else p.vx = approach(p.vx, 0, (p.onGround ? PH.FRIC : PH.AACC * 0.45) * dt);
  if (p.vx > top) p.vx = approach(p.vx, top, 900 * dt); else if (p.vx < -top) p.vx = approach(p.vx, -top, 900 * dt);
  p.coy = p.onGround ? PH.COY : Math.max(0, p.coy - dt);
  p.buf = inp.jumpEdge ? PH.BUF : Math.max(0, p.buf - dt);
  if (ab.sphere) {
    if (!p.ball && inp.downEdge && p.onGround && morph(lv, p, true)) p.ev.push('morph');
    else if (p.ball && inp.upEdge && morph(lv, p, false)) p.ev.push('unmorph');
  }
  if (!p.ball) {
    if (p.buf > 0 && p.coy > 0) { p.vy = PH.JUMP; p.buf = 0; p.coy = 0; p.jumping = true; p.onGround = false; p.ev.push('jump'); }
    else if (p.buf > 0 && !p.onGround && ab.thrust && p.airJumps < 1) { p.vy = PH.DJ; p.buf = 0; p.airJumps = 1; p.jumping = false; p.ev.push('dj'); }
    if (!inp.jump && p.jumping && p.vy < -140) { p.vy *= PH.CUT; p.jumping = false; }
    if (p.vy >= 0) p.jumping = false;
  } else if (p.buf > 0 && p.coy > 0) { p.vy = PH.BJUMP; p.buf = 0; p.coy = 0; p.onGround = false; p.ev.push('jump'); }
  p.vy = Math.min(PH.MAXFALL, p.vy + PH.GRAV * dt);
  if (moveX(lv, p, p.vx * dt)) p.vx = 0;
  const hy = moveY(lv, p, p.vy * dt);
  if (hy > 0) { if (!p.onGround && p.vy > 330) p.ev.push('land:' + Math.round(p.vy)); p.onGround = true; p.vy = 0; p.airJumps = 0; }
  else { if (hy < 0) p.vy = 0; p.onGround = false; }
  if (p.onGround) { // walked off an edge? the probe below tells us
    const probe = { x: p.x, y: p.y + 1.5, w: p.w, h: p.h };
    if (!hitsSolid(lv, probe)) p.onGround = false;
  }
  p.roll += p.vx * dt / 12; p.run += Math.abs(p.vx) * dt / 26;
}
// a pulse bomb went off at (bx, by): the sphere is thrown upwards if it is close
export function bombBoost(p, bx, by) {
  if (!p.ball) return false;
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2, dx = cx - bx, dy = cy - by;
  if (dx * dx + dy * dy > BOMB.BOOST_R * BOMB.BOOST_R) return false;
  p.vy = PH.BOOST; p.vx += Math.max(-90, Math.min(90, dx * 2.6)); p.onGround = false; return true;
}

// ---------- the builder ----------
function mk(w, h) {
  const g = Array.from({ length: h }, () => Array(w).fill('#'));
  const b = {
    w, h, g,
    fill(x, y, ww, hh, ch = '.') { for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) if (i >= 0 && j >= 0 && i < w && j < h) g[j][i] = ch; return b; },
    hide(x, y, w, h, vents = []) { b.cv ||= []; for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) b.cv.push([i, j, vents.some(([a, c]) => a === i && c === j) ? 'V' : 'W']); return b; }, // a secret room: walled over like plain wall, with a few air vents to see into it
    put(x, y, ch) { if (x >= 0 && y >= 0 && x < w && y < h) g[y][x] = ch; return b; },
    door(x, floorRow, ch = 'D') { for (let k = 1; k <= 3; k++) b.put(x, floorRow - k, ch); return b; }, // three tall, standing on the floor row below it
    lamp(x, y, c, r) { (b.lamps ||= []).push({ x: x * TS + 16, y: y * TS + 16, c, r }); return b; },
  };
  return b;
}
export const ITEM_INFO = {
  m: { name: 'SPHERE FORM', how: 'Press DOWN on the ground to fold into a sphere. UP unfolds when there is room. Tunnels were made for it.' },
  b: { name: 'PULSE BOMBS', how: 'In sphere form press FIRE to drop a pulse bomb. It breaks cracked blocks and throws you up if you are on top of it. On the ground it waits two seconds, so step away. In the air it goes off fast.' },
  j: { name: 'THRUSTERS', how: 'Press JUMP again in the air for a second burst. Gaps that were too wide are not.' },
  e: { name: 'ENERGY CELL', how: 'Maximum energy +25. Fully restored.' },
  k: { name: 'KEYCARD', how: 'It opens the locked door that leads to the lift.' },
};

function parse(b, meta) {
  const items = [], enemies = [], feats = [], logs = (meta.logs || []).slice();
  let spawn = { x: 3, y: 3 }; const grid = b.g.map((r) => r.slice());
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const ch = grid[y][x];
    if ('mbjekd'.includes(ch)) { items.push({ kind: ch, tx: x, ty: y, id: meta.id + ':' + x + ',' + y, text: ch === 'd' ? logs.shift() : null, ambush: meta.ambush?.[x + ',' + y] || null }); grid[y][x] = '.'; }
    else if ('cftw'.includes(ch)) { enemies.push({ kind: ch, tx: x, ty: y }); grid[y][x] = '.'; }
    else if ('s<>'.includes(ch)) { feats.push({ kind: ch, tx: x, ty: y }); grid[y][x] = '.'; }
    else if (ch === 'P') { spawn = { x, y }; grid[y][x] = '.'; }
  }
  for (const [x, y, c] of b.cv || []) grid[y][x] = c;
  return { id: meta.id, name: meta.name, mission: meta.mission, goal: meta.goal, theme: meta.theme, grid, items, enemies, feats, spawn, lamps: b.lamps || [], w: b.w, h: b.h, key: meta.key };
}

// ---------- sector 1: the Docking Ring ----------
function sectorA() {
  const b = mk(112, 36);
  // the airlock where you come in
  b.fill(2, 24, 14, 6).fill(4, 25, 8, 3, 'o').put(5, 29, 'P').put(13, 29, 's').put(9, 29, 'd');
  b.door(16, 30);
  // the first corridor, with a low step, a hidden closet under the floor (bombs) and a crawler
  b.fill(17, 26, 15, 4).fill(22, 29, 2, 1, '#').put(28, 29, 'c');
  b.fill(22, 31, 6, 1).put(24, 30, 'B').put(25, 30, 'B').put(23, 31, 'e').hide(22, 31, 6, 1, [[23, 31], [26, 31]]);
  b.door(32, 30);
  // the hangar: stairs of platforms up to the north-east
  b.fill(33, 18, 26, 12).fill(36, 28, 5, 1, '#').fill(42, 26, 5, 1, '#').fill(48, 24, 5, 1, '#').fill(54, 22, 5, 1, '#');
  b.put(46, 21, 'f').put(57, 29, 't').put(38, 29, 'c').put(45, 29, 'c');
  b.fill(35, 18, 18, 6, 'o'); // a big panoramic window onto the black hole
  b.door(59, 30);
  // upper route to the shrine
  b.fill(59, 19, 12, 3);
  b.fill(71, 13, 10, 9).put(77, 21, 'm').put(74, 21, 'd').put(78, 21, 'c');
  // the tunnel only the sphere fits through, and the cistern beyond it
  b.fill(60, 26, 6, 4).fill(66, 29, 7, 1);
  b.fill(73, 24, 16, 6).fill(77, 29, 2, 1, 'a');
  b.door(59, 30); // (already placed; the hangar's east door)
  // the shaft of platforms up to the control room
  b.fill(82, 11, 7, 13);
  b.fill(82, 28, 3, 1, '#').fill(86, 26, 3, 1, '#').fill(82, 24, 3, 1, '#').fill(86, 22, 3, 1, '#').fill(82, 20, 3, 1, '#').fill(86, 18, 3, 1, '#').fill(82, 16, 3, 1, '#').fill(86, 14, 3, 1, '#');
  b.put(85, 17, 'f').put(85, 12, 'f');
  b.fill(89, 9, 13, 5).put(98, 13, 'k').put(93, 13, 'c').put(100, 13, 't').put(91, 13, 'd');
  b.fill(103, 11, 3, 3).put(104, 13, 'e').put(102, 13, 'S'); // behind a block you can shoot
  // east: door, corridor, locked door, lift
  b.door(89, 30);
  b.fill(90, 26, 14, 4).put(96, 29, 'c').put(101, 29, 's');
  b.door(104, 30, 'L');
  b.fill(105, 24, 6, 6).put(108, 29, '>');
  for (const [x, y, c, r] of [[8, 25, '#ffd9a0', 170], [22, 26, '#ffcf90', 150], [40, 18, '#9fd0ff', 220], [50, 18, '#9fd0ff', 220], [63, 19, '#ffcf90', 150], [76, 13, '#ffe3b0', 200], [80, 24, '#d6ff9a', 150], [95, 9, '#ffcf90', 190], [96, 26, '#ffcf90', 150], [108, 24, '#ffb070', 180]]) b.lamp(x, y, c, r);
  return parse(b, {
    id: 0, name: 'DOCKING RING', mission: 'MISSION 1', goal: 'Find the amber keycard and take the lift down to the Tidal Wing.', theme: 0, key: 'AMBER',
    logs: ['DOCKING LOG 7714: The ring went dark the day the signal came through. Nobody has answered the room since.', 'SUIT NOTE: The suit remembers being small. Press DOWN to fold into the sphere. The maintenance tunnels were built for it.', 'CONTROL: Amber keycard in the console. The lift to the Tidal Wing is behind the amber door, east end.'],
    ambush: { '77,21': 'ff' },
  });
}

// ---------- sector 2: the Tidal Wing ----------
function sectorB() {
  const b = mk(108, 46);
  // arrival, then a corridor with a flooded stretch
  b.fill(2, 36, 8, 6).put(4, 41, '<').put(7, 41, 's').put(6, 41, 'd');
  b.door(10, 42);
  b.fill(11, 37, 17, 5).fill(16, 41, 2, 1, 'a').put(22, 41, 'c').put(25, 41, 'c');
  b.door(28, 42);
  // the atrium: a tall hall, platforms zig-zag up to the pump-room ledge on the left (and to the east door at the right)
  b.fill(29, 14, 24, 28).fill(32, 20, 16, 10, 'o');
  for (const [x, y, w] of [[30, 40, 3], [34, 38, 3], [38, 36, 3], [42, 34, 3], [46, 32, 3], [49, 30, 4], [45, 28, 3], [41, 26, 3], [37, 24, 3], [33, 22, 3], [29, 20, 4]]) b.fill(x, y, w, 1, '#');
  b.put(40, 28, 'f').put(46, 23, 'f').put(51, 29, 't').put(31, 41, 'c').put(48, 41, 'c');
  // west: a tunnel only the sphere fits through, into the pump room (bombs), with a closet under its floor
  b.fill(20, 19, 9, 1);
  b.fill(10, 14, 10, 6).put(14, 19, 'b').put(17, 19, 'd').put(12, 19, 'c');
  b.fill(14, 21, 6, 1).put(16, 20, 'B').put(17, 20, 'B').put(15, 21, 'e').hide(14, 21, 6, 1, [[15, 21], [18, 21]]);
  // east door, the gallery with the bomb wall, and the sphere shaft up to the thruster vault
  b.door(53, 30);
  b.fill(54, 26, 8, 4).put(57, 29, 'c');
  b.put(62, 27, 'B').put(62, 28, 'B').put(62, 29, 'B');
  b.fill(58, 22, 1, 4);
  b.fill(54, 18, 9, 4).put(61, 21, 'j').put(56, 21, 'd');
  // the reservoir: a flooded floor with two islands, then stairs up on the right to the observation deck
  b.fill(63, 22, 30, 20).fill(63, 30, 4, 1, '#');
  b.fill(70, 41, 14, 1, 'a').fill(76, 41, 2, 1, '#');
  b.fill(66, 26, 18, 8, 'o');
  for (const [x, y] of [[63, 40], [66, 38], [63, 36], [66, 34], [63, 32]]) b.fill(x, y, 2, 1, '#');
  for (const [x, y] of [[86, 40], [90, 37], [86, 34], [90, 31], [86, 28], [90, 25]]) b.fill(x, y, 3, 1, '#'); // 3 tiles up per step with a one-tile gap: the suit is 40px tall, so 2-tile steps bumped your head. The sphere (jump 3 tiles) climbs them too
  b.put(73, 36, 'f').put(79, 34, 'f').put(84, 41, 't').put(68, 41, 'c');
  b.fill(71, 14, 22, 8).fill(71, 22, 18, 1, '#').put(84, 21, 'k').put(76, 21, 'c').put(80, 21, 'd');
  b.fill(63, 22, 8, 1, '#').fill(67, 20, 3, 2).put(70, 21, 'S').put(68, 21, 'e');
  b.door(93, 42, 'L');
  b.fill(94, 36, 8, 6).put(98, 41, '>').put(96, 41, 's');
  for (const [x, y, c, r] of [[5, 37, '#9fe6ff', 160], [20, 39, '#9fe6ff', 150], [40, 15, '#bfe9ff', 250], [34, 33, '#9fe6ff', 170], [46, 38, '#9fe6ff', 170], [57, 27, '#9fe6ff', 150], [58, 18, '#c8b0ff', 200], [14, 15, '#ffdca0', 190], [75, 24, '#9fe6ff', 230], [80, 15, '#bfe9ff', 210], [97, 37, '#ffb070', 180], [17, 20, '#9fe6ff', 110]]) b.lamp(x, y, c, r);
  return parse(b, {
    id: 1, name: 'TIDAL WING', mission: 'MISSION 2', goal: 'Find the thrusters, cross the reservoir and bring the teal keycard to the lift.', theme: 1, key: 'TEAL',
    logs: ['LIFT LOG: The Tidal Wing hangs over a world of waves. Every wave there is taller than a mountain, and slow.', 'PUMP ROOM: The bombs are on the plinth. Whoever left them wanted them found by something small.', 'VAULT: An hour on the wing is seven years back home. Keep moving.', 'DECK: Teal keycard. The lift is below the reservoir, east wall.'],
    ambush: { '14,19': 'f' },
  });
}

// ---------- sector 3: the Tesseract ----------
function sectorC() {
  const b = mk(112, 52);
  b.fill(2, 33, 8, 6).put(4, 38, '<').put(7, 38, 's').put(6, 38, 'd');
  b.door(10, 39);
  b.fill(11, 35, 14, 4).put(18, 38, 'c');
  b.door(25, 39);
  // the archive: spikes on the floor, a stair of platforms up the right side, a ceiling shaft for the sphere on the left
  b.fill(26, 24, 32, 15).fill(30, 27, 24, 8, 'o');
  b.fill(31, 38, 4, 1, '^').fill(42, 38, 5, 1, '^');
  for (const [x, y, w] of [[51, 37, 3], [54, 35, 3], [51, 33, 3], [54, 31, 3], [51, 29, 3], [54, 27, 4]]) b.fill(x, y, w, 1, '#');
  for (const [x, y, w] of [[28, 37, 3], [32, 35, 3], [36, 33, 3], [40, 31, 3], [44, 29, 3], [36, 27, 4]]) b.fill(x, y, w, 1, '#');
  b.fill(37, 14, 1, 10).fill(34, 12, 7, 2).put(36, 13, 'e');
  b.put(30, 38, 'c').put(48, 38, 'c').put(44, 30, 'f').put(35, 29, 'f').put(52, 38, 't');
  b.door(58, 27);
  // the junction: stairs down to the lobby, stairs up to the sphere tunnel
  b.fill(59, 12, 10, 27).fill(59, 27, 4, 1, '#');
  for (const [x, y, w] of [[64, 29, 3], [60, 31, 3], [64, 33, 3], [60, 35, 3], [64, 37, 3]]) b.fill(x, y, w, 1, '#');
  for (const [x, y, w] of [[63, 25, 3], [59, 21, 3], [63, 19, 6]]) b.fill(x, y, w, 1, '#');
  b.put(66, 28, 'f').put(62, 15, 'f');
  // the vault behind the tunnel: the violet keycard, and a block to bomb
  b.fill(69, 18, 10, 1).fill(79, 13, 12, 6).put(88, 18, 'k').put(83, 18, 'c').put(86, 18, 'c').put(80, 18, 'd');
  b.fill(92, 17, 3, 2).put(91, 18, 'B').put(93, 18, 'e').hide(92, 17, 3, 2, [[93, 18], [94, 17]]);
  // the lobby, the lock and the arena
  b.door(69, 39);
  b.fill(70, 35, 9, 4).put(74, 38, 's');
  b.door(79, 39, 'L');
  b.fill(80, 24, 28, 15).put(100, 38, 'w');
  for (const [x, y, w] of [[84, 34, 4], [97, 34, 4], [90, 30, 5]]) b.fill(x, y, w, 1, '#');
  for (const [x, y, c, r] of [[5, 34, '#c8b0ff', 170], [17, 36, '#c8b0ff', 150], [42, 25, '#ffe0a0', 260], [32, 33, '#c8b0ff', 170], [54, 25, '#c8b0ff', 170], [64, 14, '#ffe0a0', 230], [60, 30, '#c8b0ff', 170], [84, 14, '#c8b0ff', 200], [74, 36, '#ffe0a0', 190], [94, 26, '#ffe0a0', 260], [104, 28, '#c8b0ff', 220], [86, 36, '#c8b0ff', 170], [36, 12, '#ffe0a0', 130]]) b.lamp(x, y, c, r);
  // a secret way down under the corridor floor: bomb the two cracked blocks, drop into a walled-in passage, roll right, bomb one more cracked block and fall out of the board.
  // W and V are cover tiles (not solid): W looks like plain wall, V like a wall with air vents, so the player is only seen through the vents.
  b.put(17, 39, 'B').put(18, 39, 'B').fill(17, 40, 2, 3).fill(19, 42, 11, 1).fill(28, 43, 2, 5);
  for (const [x, y] of [[17, 40], [18, 40], [17, 41], [18, 41], [17, 42], [18, 42], [19, 42], [20, 42], [21, 42], [22, 42], [23, 42], [24, 42], [25, 42], [26, 42], [27, 42], [28, 42], [29, 42], [28, 43], [29, 43], [28, 44], [29, 44], [28, 45], [29, 45], [28, 46], [29, 46], [28, 47], [29, 47]]) b.put(x, y, [[17, 40], [18, 40], [20, 42], [23, 42], [26, 42], [29, 44], [28, 46]].some(([a, c]) => a === x && c === y) ? 'V' : 'W');
  b.put(24, 42, 'B'); // one more cracked block inside the passage: roll up to it and bomb it
  return parse(b, { id: 2, name: 'THE TESSERACT', mission: 'MISSION 3', goal: 'Take the violet keycard, open the core and bring the signal home.', theme: 2, key: 'VIOLET', logs: ['LIFT LOG: No stairs inside. Only the shelves of every minute.', 'VAULT SHELF: Love is the one thing that crosses time.'] });
}
// ---------- sector 4: the library, another dimension behind the last board (secret) ----------
function sectorD() {
  const b = mk(96, 60);
  b.fill(2, 2, 92, 56).put(6, 30, '<');
  return parse(b, { id: 3, name: 'THE BOOKSHELF', mission: 'ANOTHER DIMENSION', goal: 'No up and no down. Float, and reach for the glowing notes.', theme: 3, logs: [] });
}
export const SECTORS = [sectorA, sectorB, sectorC, sectorD];
export const loadSector = (i) => makeLevel(SECTORS[i]());
