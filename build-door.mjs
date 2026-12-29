// Build on the target OS with Node 24, esbuild and postject on PATH.
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,copyFileSync,chmodSync} from 'node:fs';
import {resolve} from 'node:path';
const windows=process.platform==='win32';
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit',shell:windows});
const exe=windows?'dcc.exe':'dcc';
mkdirSync('door-dist');
run('esbuild',['dcc.mjs','--bundle','--platform=node','--format=cjs','--target=node24','--outfile=door-dist/main.cjs','--define:import.meta.url=undefined']);
process.chdir('door-dist');
writeFileSync('sea.json',JSON.stringify({main:'main.cjs',output:'sea.blob',disableExperimentalSEAWarning:true}));
run(process.execPath,['--experimental-sea-config','sea.json']);
if(process.argv.includes('--blob-only')) process.exit(0);
copyFileSync(process.execPath,exe);
chmodSync(exe,0o755);
if(windows) run('signtool',['remove','/s',exe]);
run('postject',[exe,'NODE_SEA_BLOB','sea.blob','--sentinel-fuse','NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);
execFileSync(resolve(exe),['profiles'],{stdio:'inherit'});
