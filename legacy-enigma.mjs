// Optional integration test. Use two trusted development checkouts. Neither
// board data nor a live listener is needed. Run from the connector directory.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {enroll,init} from './board.js';
import {loadDrop} from './drop.js';

const [bbs,game]=process.argv.slice(2);
assert(bbs && game,'Usage: node legacy-enigma.mjs ENIGMA-CHECKOUT DCC-CHECKOUT');
const require=createRequire(resolve(bbs,'package.json'));
require('./test/setup.js'); // ENiGMA's isolated test configuration
const DropFile=require('./core/dropfile.js');
const Door=require('./core/door.js');
const UserProps=require('./core/user_property.js');
const {log}=require('./core/logger.js');
const {fixture}=await import(pathToFileURL(resolve(game,'test/tls.mjs')));
const {GUIDE_KEYS}=await import(pathToFileURL(resolve(game,'test/guide-route.mjs')));

test('ENiGMA drop generator and PTY handler launch the connector and return from DCC', {timeout:25000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'dcc enigma-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const board=join(root,'private');
  const service=await fixture(t);
  service.host.engine.current().startSeason({seed:2030});
  init(board,'enigma','enigma-test',service.host.port);
  const write=(name,bytes)=>writeFileSync(join(board,name),bytes,{mode:0o600});
  write('ca.pem',service.tls.cert);
  service.host.directory.register('enigma-test',['play']);
  write('setup.code',service.host.directory.issue('enigma-test'));
  await enroll(board);

  // Only the BBS caller and its terminal are synthetic.
  const output=new PassThrough();
  const user={
    username:'Ember', userId:73, properties:{[UserProps.LoginCount]:'3'},
    isRoot:()=>false, isGroupMember:()=>false, isSysOp:()=>false, isAuthenticated:()=>true,
    getPropertyAsNumber:()=>NaN, getLegacySecurityLevel:()=>30, getSanitizedName:type=>type==='real'?'Private Name':'Ember',
  };
  const guide=GUIDE_KEYS.map(name=>({right:'\x1b[C',up:'\x1b[A',enter:'\r'})[name]).join('');
  const route=[['MAIN MENU','e'],['SERVICE ENTRANCE',guide],['Enter Menu','\x1b'],
    ['Log off','y'],['Resume your crawl','q']];
  let screen='',all='';
  const client={log, node:3, user, session:{uniqueId:'lab'},term:{
    output,termWidth:80,termHeight:25,outputEncoding:'utf8',
    writeDoorOutput(text){
      all+=text;
      screen+=text;
      if(route.length && screen.includes(route[0][0])){
        screen='';
        output.write(route.shift()[1]);
      }
    },
  }};

  for(const fileType of ['DOOR','DOOR32','DORINFO','BBSDEV']){
    const drop=new DropFile(client,{baseDir:root,fileType,commType:fileType==='BBSDEV'?'stdio':'local',encoding:'utf8'});
    await promisify(drop.createFile.bind(drop))();
    if(fileType==='DORINFO') writeFileSync(join(root,'node3','DCC.ID'),'73\r\n');
    const record=loadDrop(drop.fullPath,3,{encoding:'utf8'});
    assert.deepEqual([String(record.id),record.rows,record.cols],['73',25,80]);
    if(fileType!=='BBSDEV') continue;

    const door=new Door(client);
    t.after(()=>door.doorPty?.kill());
    await promisify(door.prepare.bind(door))('stdio');
    await promisify(door.run.bind(door))({
      cmd:process.execPath, args:[join(import.meta.dirname,'dcc.mjs'),'enigma',board,'{node}'],
      name:'DCC',cwd:root,node:client.node,encoding:'utf8',
      env:{BBSDEV_DRP:drop.fullPath,PATH:process.env.PATH,TERM:'xterm-256color'},
    });
    assert.equal(door.restored,true);
  }
  assert.doesNotMatch(all,/Private Name|DCC unavailable/);
  assert.equal(route.length,0,'Did not complete the entrance and safe logoff sequence');
  assert.equal(service.host.online.count,0);
  assert.equal(service.host.engine.current().crawler(1).safeLogoff,true);
});
