// Every browser script must at least parse (a stray comment once swallowed a closing brace and the whole game stopped loading).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
test('public scripts parse', () => {
  for (const f of readdirSync(new URL('../public/', import.meta.url)).filter((n) => n.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', new URL('../public/' + f, import.meta.url).pathname]);
    assert.equal(r.status, 0, f + ': ' + r.stderr);
  }
});
