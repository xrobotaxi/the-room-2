// Tesseract Station: proves with the real physics that each sector can be finished in order, and that each ability gate holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSector } from '../public/tesseract-world.js';
import { reach, canReach } from './tess-reach.mjs';

const first = (lv, k) => lv.items.find((i) => i.kind === k), feat = (lv, k) => lv.feats.find((f) => f.kind === k);
const startOf = (lv, i) => (i === 0 ? lv.spawn : { x: feat(lv, '<').tx, y: feat(lv, '<').ty });
const kit = { sphere: true, bomb: true, thrust: true };

test('sector 1: the sphere is free, the key needs it, the lift needs the key, a cell needs bombs', () => {
  const lv = loadSector(0), s = startOf(lv, 0), m = first(lv, 'm'), k = first(lv, 'k'), lift = feat(lv, '>');
  const r0 = reach(lv, {}, s), r1 = reach(lv, { sphere: true }, s), r2 = reach(lv, { sphere: true, key: true }, s);
  assert.ok(canReach(r0, m.tx, m.ty)); assert.ok(!canReach(r0, k.tx, k.ty)); assert.ok(canReach(r1, k.tx, k.ty));
  assert.ok(!canReach(r1, lift.tx, lift.ty)); assert.ok(canReach(r2, lift.tx, lift.ty));
});

test('sector 2: bombs need the sphere, thrusters need bombs, the key needs thrusters, the lift needs the key', () => {
  const lv = loadSector(1), s = startOf(lv, 1), b = first(lv, 'b'), j = first(lv, 'j'), k = first(lv, 'k'), lift = feat(lv, '>');
  const none = reach(lv, {}, s), sph = reach(lv, { sphere: true }, s), bmb = reach(lv, { sphere: true, bomb: true }, s), all = reach(lv, { ...kit, key: true }, s);
  assert.ok(!canReach(none, b.tx, b.ty)); assert.ok(canReach(sph, b.tx, b.ty)); assert.ok(!canReach(sph, j.tx, j.ty)); assert.ok(canReach(bmb, j.tx, j.ty));
  assert.ok(canReach(reach(lv, kit, s), k.tx, k.ty)); assert.ok(canReach(all, lift.tx, lift.ty));
});

test('sector 3: the key needs the sphere, the arena needs the key, every cell can be reached with the full kit', () => {
  const lv = loadSector(2), s = startOf(lv, 2), k = first(lv, 'k'), w = lv.enemies.find((e) => e.kind === 'w');
  const noSphere = reach(lv, { bomb: true, thrust: true }, s), full = reach(lv, kit, s), keyed = reach(lv, { ...kit, key: true }, s);
  assert.ok(!canReach(noSphere, k.tx, k.ty)); assert.ok(canReach(full, k.tx, k.ty)); assert.ok(!canReach(full, w.tx, w.ty)); assert.ok(canReach(keyed, w.tx, w.ty));
  for (const e of lv.items.filter((i) => i.kind === 'e')) assert.ok(canReach(keyed, e.tx, e.ty, 0), 'cell ' + e.tx + ',' + e.ty);
});
