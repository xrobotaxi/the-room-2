// Run with: node --test lib/rich.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocks, spans } from './rich.js';

test('bold and code words are marked, the rest is left alone', () => {
  assert.deepEqual(spans('a **b** `c` 2 * 3'), [{ t: 'a ' }, { t: 'b', b: true }, { t: ' ' }, { t: 'c', c: true }, { t: ' 2 * 3' }]);
});
test('headings, bullets, numbers, code and plain lines', () => {
  const b = blocks('# Plan\n- one\n* two\n2) three\n**Bold** start\n```\nx = 1\n```\nend');
  assert.deepEqual(b.map((x) => x.type), ['h', 'li', 'li', 'li', 'p', 'code', 'p']);
  assert.equal(b[3].mark, '2.'); assert.equal(b[5].t, 'x = 1'); assert.equal(b[4].spans[0].b, true);
});
test('an unclosed code block and empty text do not break', () => {
  assert.equal(blocks('```\nabc').at(-1).t, 'abc'); assert.deepEqual(blocks(null), [{ type: 'p', spans: [] }]);
});
