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
test('gateway waiting time consumes the caller budget',()=>{
  let now=0;
  const q=tickets(()=>now),short=q.issue(12,1),key=q.issue(13,10);
  now=3500;
  assert.throws(()=>q.take(short));
  assert.equal(q.take(key).seconds,6.5);
});
test('Telnet negotiation and NAWS with embedded LF survive a split ticket',async t=>{
  const q=tickets(),ticket=q.issue(12,50);
  const options=Buffer.from([255,251,31,255,250,31,0,80,0,10,255,240]);
  let received;
  const server=listener('telnet',q,async socket=>{
    socket.resume();
    [received]=await once(socket,'data');
  }).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const socket=connect(server.address().port,'127.0.0.1');
  socket.resume();
  const closed=once(socket,'close');
  socket.write(options.subarray(0,4));
  socket.write(options.subarray(4));
  socket.write(ticket+'\r\nX');
  await closed;
  assert.deepEqual(received,Buffer.concat([options,Buffer.from('X')]));
});
