import test from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix } from '../public/qr.js';

test('QR codes have the right size for their length, with the three finder squares in the corners', () => {
  for (const [text, size] of [['hi', 21], ['https://2bot2.com/join/AbCdEfGhIjKlMnOp', 29], ['y'.repeat(200), 57]]) {
    const m = qrMatrix(text);
    assert.equal(m.length, size, text.slice(0, 20));
    assert.ok(m.every((row) => row.length === size));
    // Each finder square: a dark 7x7 ring with a dark 3x3 centre.
    for (const [x0, y0] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let i = 0; i < 7; i++) {
        assert.ok(m[y0][x0 + i] && m[y0 + 6][x0 + i] && m[y0 + i][x0] && m[y0 + i][x0 + 6]);
      }
      assert.ok(m[y0 + 3][x0 + 3] && !m[y0 + 1][x0 + 1]);
    }
  }
  assert.throws(() => qrMatrix('z'.repeat(400)), /too long/);
});
