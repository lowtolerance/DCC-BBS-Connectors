import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { profiles, sample } from '../drop.js';

test('example folders contain only the generated, synthetic node 1 files', () => {
  const root = new URL('../examples/', import.meta.url);
  assert.deepEqual(readdirSync(root).sort(), Object.keys(profiles).sort());
  for (const [profile, [, name]] of Object.entries(profiles)) {
    const dir = new URL(profile + '/', root);
    const files = new Map([[name, sample(name)]]);
    if (name.startsWith('DORINFO')) files.set('DCC.ID', '42\r\n');
    assert.deepEqual(readdirSync(dir).sort(), [...files.keys()].sort());
    for (const [file, text] of files) {
      // Avoid reflecting any replaced example content in CI logs.
      assert.ok(readFileSync(new URL(file, dir)).equals(Buffer.from(text)), profile + ' fixture changed');
    }
  }
});
