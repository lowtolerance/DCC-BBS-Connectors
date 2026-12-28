// Release tooling only. Run on the system and architecture being packaged.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verify } from './verify.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const major = Number(process.versions.node.split('.')[0]);
const win = process.platform === 'win32', mac = process.platform === 'darwin';
if (process.argv.length !== 4 || ![24,26].includes(major))
  throw Error('Use Node 24 or 26: node packaging/build.mjs NEW-OUTPUT-DIR NODE-LICENSE');
const out = resolve(process.argv[2]);
const license = resolve(process.argv[3]);
if (!readFileSync(license,'utf8').trimStart().startsWith('Node.js is licensed for use as follows'))
  throw Error('Supply the full LICENSE file for the Node.js runtime used to build this kit.');
const exe = join(out, win ? 'dcc.exe' : 'dcc');
const copy = (src, file) => copyFileSync(src, file, constants.COPYFILE_EXCL);
const run = (bin,...args) => execFileSync(bin,args,{stdio:'inherit'});
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');

async function build(work) {
  const main = join(work,'main.cjs');
  const config = join(work,'sea.json');
  const blob = join(work,'sea.blob');
  const {metafile} = await require('esbuild').build({
    absWorkingDir:root, entryPoints:['dcc.mjs'], bundle:true, platform:'node',
    target:'node24', format:'cjs', outfile:main, define:{'import.meta.url':'undefined'},
    metafile:true, legalComments:'inline',
  });
  // Do not allow local settings, test fixtures or data files into the executable.
  for (const path of Object.keys(metafile.inputs)) {
    if (!/^(?:wire\/|vendor\/taf\/(?:[\w-]+\/)*)?[\w-]+\.m?js$/.test(path))
      throw Error('Unexpected runtime input: '+path);
  }
  writeFileSync(config, JSON.stringify({
    main, output:major===26 ? exe : blob, disableExperimentalSEAWarning:true,
  }));
  if (major===26) {
    run(process.execPath,'--build-sea',config);
  } else {
    run(process.execPath,'--experimental-sea-config',config);
    copy(process.execPath,exe);
    chmodSync(exe,0o755);
    if (win) run('signtool','remove','/s',exe);
    if (mac) run('codesign','--remove-signature',exe);
    await require('postject').inject(exe,'NODE_SEA_BLOB',readFileSync(blob),{
      sentinelFuse:'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
      machoSegmentName:'NODE_SEA',
    });
  }
  if (mac) run('codesign','--force','--sign','-',exe);
  const files = [exe];
  const include = (file,name) => {
    const dest=join(out,name);
    copy(file,dest);
    files.push(dest);
  };
  const sums=readFileSync(join(root,'native/SHA256SUMS'),'ascii').trim().split(/\r?\n/);
  for (const helper of win ? ['DCC.COM','DCCWIN.EXE'] : ['DCC.COM']) {
    include(join(root,helper),helper);
    if (!sums.includes(sha(files.at(-1))+'  '+helper)) throw Error('Unexpected '+helper+' build');
  }
  include(license,'NODE-LICENSE');
  include(join(root,'vendor/taf/LICENSE'),'TAF-LICENSE');
  include(join(root,'PACKAGING.md'),'PACKAGING.md');
  const checks=files.map(file=>sha(file)+'  '+file.slice(out.length+1)).join('\n');
  writeFileSync(join(out,'SHA256SUMS'),checks+'\n',{flag:'wx'});
  verify(out);
}

mkdirSync(out,{mode:0o700});
const work = mkdtempSync(join(tmpdir(),'dcc-package-'));
try {
  await build(work);
  console.log('Verified standalone kit for '+process.platform+'-'+process.arch+' ('+process.version+')');
} catch (error) {
  rmSync(out,{recursive:true,force:true});
  throw error;
} finally {
  rmSync(work,{recursive:true,force:true});
}
