import { loadSector, makeLevel, stepPilot, newPilot, morph, bombBoost, hitsSolid, TS, PH, BOMB } from '../public/tesseract-world.js';
const DT = 1 / 60;
const NO = { x: 0, jump: false, jumpEdge: false, downEdge: false, upEdge: false };
export function passable(lv0, ab) { // what the level looks like to a player with these abilities
  const lv = makeLevel(lv0); for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) { const c = lv.grid[y][x]; if (c === 'D' || c === 'S' || (c === 'L' && ab.key) || (c === 'B' && ab.bomb)) lv.grid[y][x] = '.'; }
  return lv;
}
const hazard = (lv, p) => { const x0 = Math.floor(p.x / TS), x1 = Math.floor((p.x + p.w - 1) / TS), y0 = Math.floor(p.y / TS), y1 = Math.floor((p.y + p.h - 1) / TS); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const c = lv.at(x, y); if (c === 'a' || c === '^') return true; } return false; };
const nodeKey = (p) => (p.ball ? 'b' : 's') + ':' + Math.floor((p.x + p.w / 2) / TS) + ':' + Math.floor((p.y + p.h - 1) / TS);
function clone(p) { return { ...p, ev: [] }; }
function placeAt(proto, node) { // a pilot resting at a node
  const [m, tx, ty] = node.split(':'); const p = newPilot(+tx, +ty); p.onGround = true;
  if (m === 'b') { p.x += 2 - 2; morph({ solid: () => false, at: () => '.' }, p, true); p.x = +tx * TS + (TS - p.w) / 2; p.y = (+ty + 1) * TS - p.h; }
  return p;
}
export function reach(lv0, ab, start) {
  const lv = passable(lv0, ab), seen = new Set(), q = [];
  const add = (p) => { if (!p.onGround || hitsSolid(lv, p)) return; const k = nodeKey(p); if (!seen.has(k)) { seen.add(k); q.push(k); } };
  const p0 = newPilot(start.x, start.y); for (let i = 0; i < 90 && !p0.onGround; i++) stepPilot(lv, p0, NO, DT, ab); add(p0);
  const sim = (p, fn, maxT = 3.2, land = true) => { // fn(t, p) -> input; returns when landed
    let left = false;
    for (let t = 0, i = 0; t < maxT; t += DT, i++) { const inp = fn(t, p, i); stepPilot(lv, p, inp, DT, ab); if (hazard(lv, p)) return; if (p.onGround) { add(p); if (left || t > maxT - 0.1) { if (land) return; } } else left = true; if (p.y > lv.h * TS + 200) return; }
  };
  while (q.length) {
    const k = q.pop(); const mode = k[0];
    if (mode === 's') {
      for (const dir of [-1, 1]) { const p = placeAt(null, k); sim(p, () => ({ ...NO, x: dir }), 2.6, false); }
      for (const dir of [-1, 0, 1]) for (const hold of [0.05, 0.1, 0.16, 0.24, 0.34, 1]) for (const off of [-11, 0, 11]) {
        const p = placeAt(null, k); p.x += off * (dir || 1); if (hitsSolid(lv, p)) continue; p.vx = dir * PH.RUN * 0.9;
        sim(p, (t, pp, i) => ({ x: dir, jump: t < hold, jumpEdge: i === 0, downEdge: false, upEdge: false }));
        if (ab.thrust) for (const t2 of [0.12, 0.22, 0.34, 0.5]) { const q2 = placeAt(null, k); q2.x += off * (dir || 1); if (hitsSolid(lv, q2)) continue; q2.vx = dir * PH.RUN * 0.9; sim(q2, (t, pp, i) => ({ x: dir, jump: t < hold || (t >= t2 && t < t2 + 0.3), jumpEdge: i === 0 || (t >= t2 && t < t2 + DT), downEdge: false, upEdge: false })); }
      }
      if (ab.sphere) { const p = placeAt(null, k); if (morph(lv, p, true)) { p.onGround = true; add(p); } }
    } else {
      for (const dir of [-1, 1]) { const p = placeAt(null, k); p.ball = true; sim(p, () => ({ ...NO, x: dir }), 2.6, false); }
      { const p = placeAt(null, k); if (morph(lv, p, false)) { p.onGround = true; add(p); } }
      if (ab.bomb) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) for (const dir of [-1, 0, 1]) for (const gap of [0.14, 0.2, 0.26]) {
        const p = placeAt(null, k); let boomAt = BOMB.FUSE, booms = 0, placedAt = [0], nextPlace = null, bombs = [{ x: p.x + p.w / 2, y: p.y + p.h / 2, at: BOMB.FUSE }];
        let t = 0, left = false;
        for (; t < 4 + n * BOMB.FUSE; t += DT) {
          const inp = { ...NO, x: booms >= n ? dir : 0 };
          for (const b of bombs) if (!b.done && t >= b.at) { b.done = true; if (bombBoost(p, b.x, b.y)) { booms++; if (booms < n) nextPlace = t + gap; } }
          if (nextPlace !== null && t >= nextPlace) { bombs.push({ x: p.x + p.w / 2, y: p.y + p.h / 2, at: t + (p.onGround ? BOMB.FUSE : BOMB.AIR) }); nextPlace = null; }
          stepPilot(lv, p, inp, DT, ab);
          if (hazard(lv, p)) break;
          if (p.onGround) { add(p); if (left && booms >= n) break; } else left = true;
          if (p.y > lv.h * TS + 200) break;
        }
      }
    }
  }
  return seen;
}
export function canReach(seen, tx, ty, near = 1) { // any node whose body touches that tile
  for (const k of seen) { const [m, x, y] = k.split(':'); const dx = Math.abs(+x - tx), dy = (+y) - ty; if (dx <= near && dy >= 0 && dy <= (m === 's' ? 2 : 1) + 0) return true; if (dx <= near && Math.abs(dy) <= 1) return true; }
  return false;
}
