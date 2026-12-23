import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { profiles, sample } from '../drop.js';

test('offline TAF modules and license match the reviewed snapshot', () => {
  const root = new URL('../vendor/taf/', import.meta.url);
  const {version, commit, sha256} = JSON.parse(readFileSync(new URL('taf-manifest.json', root)));
  const guide = readFileSync(new URL('README.md', root), 'utf8');
  assert.match(commit, /^[0-9a-f]{40}$/);
  assert.ok(guide.includes(version) && guide.includes('/tree/' + commit + '/src/term'));
  const paths = ['LICENSE', ...readdirSync(new URL('term/', root)).sort().map(name => 'term/' + name)];
  assert.deepEqual(Object.keys(sha256).sort(), paths);
  for (const path of paths) {
    const bytes = readFileSync(new URL(path, root));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256[path], path);
  }
});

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
