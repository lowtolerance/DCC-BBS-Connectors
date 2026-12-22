import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { watchDOS } from '../dos.js';
import { sample } from '../drop.js';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dcc native '));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('bundled DOS and Windows helpers match the native checksums', () => {
  const manifest = readFileSync(join(root, 'native/SHA256SUMS'), 'utf8');
  const expected = ['DCC.COM', 'DCCWIN.EXE'].map(name => {
    const bytes = readFileSync(join(root, name));
    return createHash('sha256').update(bytes).digest('hex') + '  ' + name;
  });
  assert.deepEqual(manifest.trim().split(/\r?\n/), expected);
});

test('DOS helper exchanges bytes through a simulated FOSSIL driver and the Node watcher',
  {skip:process.env.DCC_DOS_TEST !== '1'}, async t => {
    const dir = scratch(t), file = join(dir, 'DOOR.SYS');
    writeFileSync(file, sample('DOOR.SYS'));
    const config = {cols:80, rows:25, encoding:'cp437'};
    const stop = new AbortController(), seen = [];
    const watcher = watchDOS(file, 1, config, stop.signal, async (input, output) => {
      output.write('READY');
      for await (const bytes of input) {
        seen.push(...bytes);
        output.write('ACK');
        break;
      }
    });
    try {
      await run('python3', [join(root, 'test/dos.py'), join(root, 'DCC.COM'), dir], {timeout:12000});
      assert.deepEqual(seen, [0xDB]);
    } finally {
      stop.abort();
      await watcher;
    }
  });

test('Windows helper relays an inherited socket and returns it connected to the board',
  {skip:process.platform !== 'win32' || process.env.DCC_WIN_TEST !== '1'}, async t => {
    const dir = scratch(t), helper = join(dir, 'DCCWIN.EXE');
    copyFileSync(join(root, 'DCCWIN.EXE'), helper);
    // The helper locates dcc.mjs beside its own executable.
    writeFileSync(join(dir, 'dcc.mjs'), `
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      const [cmd, board, drop, node, fd] = process.argv.slice(2);
      assert.deepEqual([cmd, board, node], ['winpipe', 'synthetic', '1']);
      assert.equal(fd, readFileSync(drop, 'ascii').split('\\r\\n')[1]);
      process.stdin.once('data', bytes => {
        assert.deepEqual([...bytes], [0xDB]);
        process.stdin.destroy();
        process.stdout.write('ACK');
      });
      process.stdout.write('READY');
    `);
    await run('python', [join(root, 'test/win.py'), helper, process.execPath, join(dir, 'DOOR32.SYS')],
      {timeout:18000});
  });
