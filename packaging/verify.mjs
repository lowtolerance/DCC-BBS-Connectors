import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sample } from '../drop.js';

// Offline test on the build host. No network, npm, real accounts or BBS files.
export function verify(out) {
  const win=process.platform==='win32';
  const exe=join(out,win?'dcc.exe':'dcc');
  const entries=[win?'dcc.exe':'dcc','DCC.COM','NODE-LICENSE','TAF-LICENSE','PACKAGING.md'];
  if (win) entries.splice(2,0,'DCCWIN.EXE');
  assert.deepEqual(readdirSync(out).sort(),[...entries, 'SHA256SUMS'].sort());
  const hashes=entries.map(name=>createHash('sha256').update(readFileSync(join(out,name))).digest('hex')+'  '+name);
  assert.equal(readFileSync(join(out,'SHA256SUMS'),'ascii'),hashes.join('\n')+'\n');
  const temp=mkdtempSync(join(tmpdir(),'dcc setup-'));
  const run=(...args)=>execFileSync(exe,args,{
    cwd:temp,encoding:'utf8',timeout:15000,
    env:{...process.env,PATH:'',NODE_OPTIONS:'',NODE_PATH:''},
  });
  try {
    assert.match(run('profiles'),/renegade/);
    const board=join(temp,'private');
    run('request','generic',board,'dcc-lab',join(temp,'request.json'));
    for (const mode of ['dos','stdio','socket']) {
      const dir=join(temp,mode);
      const file=join(temp,mode==='socket'?'DOOR32.SYS':'DOOR.SYS');
      writeFileSync(file,sample(file));
      assert.match(run('inspect',file,'1'),/OK\s+80x25/);
      run('setup',board,file,'1',dir,mode);
      const launcher=(mode==='dos'?'WATCH':'PLAY')+(win?'.CMD':'.sh');
      const text=readFileSync(join(dir,launcher),'utf8');
      assert.ok(text.includes(exe));
      assert.doesNotMatch(text,/dcc\.mjs/i);
      if (mode==='dos') assert.deepEqual(readFileSync(join(dir,'DCC.COM')),readFileSync(join(out,'DCC.COM')));
      if (win && mode==='socket') assert.ok(text.includes(join(out,'DCCWIN.EXE')));
    }
    if (win) assert.match(run(join(out,'dcc.mjs'),'profiles'),/renegade/);
  } finally {
    rmSync(temp,{recursive:true,force:true});
  }
}

if (import.meta.main) verify(resolve(process.argv[2]));
