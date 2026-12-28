import test from 'node:test';
import assert from 'node:assert/strict';
import {connect} from 'node:net';
import {once} from 'node:events';
import {listener,tickets} from './gateway.js';
import {parseDrop} from './drop.js';
test('BBSDEV stdio validates time, node and account',()=>{
  const parse=(date='',node=2)=>parseDrop('BBSDEV.DRP',Buffer.from(['1.0','stdio','','alias','73','80','25','Y','N','',date,'UTF-8','en-US','test','test','sysop','1','2','N'].join('\r\n')),{node});
  assert.equal(parse().id,'73');
  assert.throws(()=>parse('2000-01-01T00:00:00Z'));
  assert.throws(()=>parse('',1));
});
test('tickets expire and cannot be reused',()=>{
  let now=0;
  const q=tickets(()=>now),key=q.issue(17,100);
  assert.equal(q.take(key).id,17);
  assert.throws(()=>q.take(key));
  const other=q.issue(18,100);
  now=30000;
  assert.throws(()=>q.take(other));
});
for(const mode of ['telnet','rlogin'])test(mode+' binds only to issued identity',async t=>{
  const queue=tickets(),calls=[];
  const server=listener(mode,queue,async(socket,grant,telnet)=>{
    calls.push([grant.id,telnet]);
    socket.resume();
    await once(socket,'data');
  }).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const key=queue.issue(18,100);
  for(let i=0;i<2;i++){
    const socket=connect(server.address().port,'127.0.0.1');
    socket.resume();
    const closed=once(socket,'close');
    socket.write(mode==='telnet'?key+'\r\nX':'\0fake\0'+key+'\0ansi/9600\0X');
    await closed;
  }
  assert.deepEqual(calls,[[18,mode==='telnet']]);
});
import {refresh} from './feed.js';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
test('season feed suppresses repeats and publishes season change',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dcc-feed-'));
  t.after(()=>rmSync(dir,{recursive:true}));
  let season=1;
  const client={call:async op=>op==='hello'?{version:1,ttl:1000,capabilities:['summary']}:{season,alive:8,playing:2}};
  assert.equal(await refresh(client,dir),true);
  assert.equal(await refresh(client,dir),false);
  season++;
  await refresh(client,dir);
  assert.equal(JSON.parse(readFileSync(join(dir,'dcc-event.json'))).event,'season');
});
