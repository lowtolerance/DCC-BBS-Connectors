// Rebuild only from native/ in a fresh directory. The checked-in binaries
// stay untouched. Use --verify to compare both files byte for byte.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const verify = process.argv[2] === '--verify';
if (process.argv.length > (verify ? 3 : 2)) throw Error('Use npm run build:native or npm run verify:native.');
const scratch = mkdtempSync(join(tmpdir(), 'dcc-build-'));
const out = verify ? scratch : join(root, 'build');
const run = (program, args) => execFileSync(program, args, {cwd:root, stdio:'inherit'});
try {
  if (!verify) mkdirSync(out);
  const object = join(scratch, 'dcc.o');
  run('as', ['--32', '-o', object, 'native/dcc.S']);
  run('ld', ['-m', 'elf_i386', '-Ttext', '0x100', '-e', '_start',
    '--oformat', 'binary', '-o', join(out, 'DCC.COM'), object]);
  run(process.env.ZIG || 'zig', ['cc', '-target', 'x86-windows-gnu', '-Os', '-s',
    '-municode', '-Wall', '-Werror', 'native/dccwin.c', '-lws2_32', '-o', join(out, 'DCCWIN.EXE')]);
  for (const name of ['DCC.COM', 'DCCWIN.EXE']) {
    const data = readFileSync(join(out, name));
    console.log(createHash('sha256').update(data).digest('hex'), name);
    if (verify && !data.equals(readFileSync(join(root, name)))) throw Error('Build differs for '+name);
  }
} finally {
  rmSync(scratch, {recursive:true, force:true});
}
