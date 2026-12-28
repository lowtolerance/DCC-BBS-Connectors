import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {once} from 'node:events';
import {issueTicket} from './ticket.js';
import {listener,serve} from './gateway.js';
import {getReport,renderReport,subscribe} from './reports.js';
import {validate} from './wire/protocol.js';

const counts={season:4,alive:4,playing:2,boards:1};
const player={board:'north',player:'Nova2',floor:2,level:3,kills:4,alive:true};
const data={...counts,players:[player]};
test('reports require the opt-in grant and reject private fields or terminal control',async()=>{
  const client={call:async op=>op==='hello'?{version:1,ttl:15000,capabilities:['summary']}:data};
  await assert.rejects(getReport(client,'scores'));
  for(const row of [{...player,subject:'secret'},{...player,player:'\x1b[2J'},{...player,board:'<script>'}])
    assert.throws(()=>renderReport('scores',{...counts,players:[row]},'json'));
  assert.throws(()=>validate({v:1,op:'report',kind:'private'}));
  for(const format of ['ascii','ansi','html','utf8','cp437','json']){
    const out=renderReport('scores',data,format);
    assert.equal(Buffer.isBuffer(out),format==='cp437');
    assert.match(String(out),/Nova2/);
    assert.equal(String(out).includes('\x1b'),format==='ansi');
  }
  const ticker=renderReport('ticker',{...counts,leaders:[player],fallen:[],standings:[]});
  assert.equal(ticker.trim().split('\n').length,1);
});
test('a listener receives released events, recognizes season changes and stops',async()=>{
  const controller=new AbortController();
  let season=3;
  const stream=subscribe({call:async op=>op==='hello'?{version:1,ttl:15000,capabilities:['report']}:{...counts,season:season++}},'season',{interval:1000,signal:controller.signal});
  assert.equal((await stream.next()).value.event,'initial');
  assert.equal((await stream.next()).value.event,'season');
  controller.abort();
  assert.ok((await stream.next()).done);
});
test('a BBS can mint an RLogin or Telnet ticket without exposing the issuer key',async t=>{
  const root=mkdtempSync(join(tmpdir(),'dcc-ticket-'));
  const {queue}=serve({},()=>{});
  const server=listener('issue',queue,()=>{}).listen(0,'127.0.0.1');
  t.after(()=>{server.close();rmSync(root,{recursive:true});});
  await once(server,'listening');
  const request=()=>issueTicket(root,String(server.address().port),'123','60');
  writeFileSync(join(root,'issuer.key'),'0'.repeat(43));
  await assert.rejects(request());
  writeFileSync(join(root,'issuer.key'),queue.auth);
  const ticket=await request();
  assert.equal(queue.take(ticket).id,123);
  assert.throws(()=>queue.take(ticket));
});
import {remoteTicket} from './ticket.js';
test('forced ticket command fixes the gateway and restricts caller fields',()=>{
  for(const command of ['ticket 2 30 && test','ticket 2','ticket 2 30 7100','ticket 2 4\nother'])
    assert.throws(()=>remoteTicket('.','7100',command));
});
test('the bulletin displays released daily totals without arbitrary episode content',()=>{
  const daily={day:7,deaths:3,betrayals:0,bosses:2,descents:4};
  const payload={...counts,leaders:[player],fallen:[],standings:[],daily};
  assert.match(renderReport('bulletin',payload),/Day 7 recap.*3 deaths/);
  assert.throws(()=>renderReport('news',payload));
  daily.raw='hidden';
  assert.throws(()=>renderReport('bulletin',payload,'json'));
});
