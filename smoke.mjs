import {createServer} from 'node:https';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {sample} from './drop.js';
const dir=mkdtempSync(join(tmpdir(),'dcc-smoke-')),exe=resolve(process.argv[2]??'door-dist',process.platform==='win32'?'dcc.exe':'dcc');
const root=join(dir,'settings');
const ca=join(dir,'cert.pem'),key=join(dir,'key.pem');
const calls=[];
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',ca,'-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-days','1'],{stdio:'ignore'});
const server=createServer({cert:readFileSync(ca),key:readFileSync(key)},async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const data=JSON.parse(body);
 if(data.op==='join')calls.push(data);
 res.end(JSON.stringify({v:1,result:data.op==='hello'?{version:1,ttl:5000,capabilities:['play'],destinations:true}:{done:true,ack:0}}));
}).listen(0,'127.0.0.1');
await once(server,'listening');
try {
 execFileSync(exe,['init','enigma',root,'north',String(server.address().port)]);
 writeFileSync(join(root,'ca.pem'),readFileSync(ca));
 writeFileSync(join(root,'board.secret'),randomBytes(32).toString('base64url'),{mode:0o600});
 const drop=join(dir,'BBSDEV.DRP');
 writeFileSync(drop,sample('BBSDEV.DRP'));
 for(const args of [['enigma',root,'1'],['ssh',root]]){
  const p=spawn(exe,args,{env:{...process.env,SSH_ORIGINAL_COMMAND:'dcc 42 100',BBSDEV_DRP:drop,DCC_DESTINATION:'/dcc/spectate'},stdio:['pipe','ignore','inherit'],timeout:8000});
  assert.equal((await once(p,'exit'))[0],0);
 }
 assert.equal(calls.length,2);
 assert.equal(calls[0].subject,calls[1].subject);
 assert.equal(calls[0].destination,'/dcc/spectate');
 console.log('BBSDEV and SSH forced command reached synthetic TLS join with matching identities');
}finally{server.close();rmSync(dir,{recursive:true});}
