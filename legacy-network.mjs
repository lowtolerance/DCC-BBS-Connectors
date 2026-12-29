// Optional integration against a disposable real DCC TLS service. An optional
// second argument is only for isolated, synthetic WWIV launch records.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {enroll,init} from './board.js';
import {loadDrop,readLocal,sample} from './drop.js';

const [game,wwiv,instance='2']=process.argv.slice(2);
assert(game,'Usage: node legacy-network.mjs DCC-CHECKOUT [SYNTHETIC-WWIV-FIXTURES NODE]');
const {fixture}=await import(pathToFileURL(resolve(game,'test/tls.mjs')));
const {GUIDE_KEYS}=await import(pathToFileURL(resolve(game,'test/guide-route.mjs')));
const guide=GUIDE_KEYS.map(name=>({right:'\x1b[C',up:'\x1b[A',enter:'\r'})[name]).join('');

test('multiple external drop formats return to the same saved crawler via DCC TLS', {timeout:30000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'dcc legacy-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const board=join(root,'private');
  const service=await fixture(t);
  service.host.engine.current().startSeason({seed:2030});
  const node=wwiv?Number(instance):1;
  const names=['CHAIN.TXT','CALLINFO.BBS','DOOR.SYS','DOOR32.SYS'];
  if(!wwiv) names.push('SFDOORS.DAT','DORINFO1.DEF');
  init(board,'wwiv','legacy-test',service.host.port);
  const write=(name,bytes)=>writeFileSync(join(board,name),bytes,{mode:0o600});
  write('ca.pem',service.tls.cert);
  service.host.directory.register('legacy-test',['play']);
  write('setup.code',service.host.directory.issue('legacy-test'));
  await enroll(board);
  if(!wwiv) writeFileSync(join(root,'DCC.ID'),'42\r\n',{mode:0o600});

  let account;
  for(const name of names){
    const file=join(root,name);
    const data=wwiv?readLocal(join(wwiv,name.toLowerCase()),65536):sample(name);
    writeFileSync(file,data,{mode:0o600});
    const record=loadDrop(file,node,{});
    account??=record.id;
    assert.ok(record.id===account,'All files must come from the same synthetic caller');
    const route=name==='CHAIN.TXT'?[['MAIN MENU','e'],['SERVICE ENTRANCE',guide],
      ['Enter Menu','\x1b'],['Log off','y'],['Resume your crawl','q']]:[['Resume your crawl','q']];
    const child=spawn(process.execPath,[join(import.meta.dirname,'dcc.mjs'),'play',board,file,String(node),'stdio'],{
      timeout:8000,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}
    });
    t.after(()=>{if (child.exitCode===null) child.kill();});
    let screen='',errors=0,leak=false;
    child.stdout.on('data',bytes=>{
      screen+=bytes.toString('latin1');
      if(/Private Name|PrivatePass/i.test(screen)) leak=true;
      if(route.length && screen.includes(route[0][0])){
        screen='';
        child.stdin.write(route.shift()[1]);
      }
    });
    child.stderr.on('data',bytes=>errors+=bytes.length);
    assert.equal((await once(child,'exit'))[0],0,name+' launch failed');
    assert.equal(errors,0);
    assert.equal(leak,false);
    assert.equal(route.length,0,name+' did not finish its route');
    assert.equal(service.host.online.count,0);
    assert.equal(service.host.engine.current().crawlers.size,1);
    assert.equal(service.host.engine.current().crawler(1).safeLogoff,true);
  }
});
