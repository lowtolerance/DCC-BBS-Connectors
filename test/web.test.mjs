import test from 'node:test';
import assert from 'node:assert/strict';
import {board} from '../web/worker.js';
import {decodeFrame,validate} from '../web/protocol.js';
import {charWidth} from '../vendor/taf/term/width.js';
const credential='c'.repeat(43);
const frame={base:0,revision:1,cols:40,rows:14,cursor:{x:0,y:0,visible:false},
  cells:Array.from({length:560},(_,i)=>[i,'A',7,0,0])};
test('Workers binding, opaque identity, lost reply, refresh and feed',async()=>{
  const log=[];
  const client=board({origin:'https://dcc.example',boardId:'mars',identityKey:'a'.repeat(32),credential,
    mtls:{async fetch(url,init){
      assert.equal(url,'https://dcc.example/v1');
      assert.equal(init.redirect,'manual');
      assert.equal(init.headers.Authorization,'Bearer '+credential);
      const msg=validate(JSON.parse(init.body));
      log.push(msg);
      let result;
      switch(msg.op){
        case 'hello':result={capabilities:['play','events'],cols:[40,300],rows:[14,120],mouse:true};break;
        case 'join':result={ack:0,lease:'a'.repeat(43),frame};break;
        case 'input':throw new TypeError('lost');
        case 'resume':if(log.filter(m=>m.op==='resume').length===1) throw new TypeError('lost');
        case 'sync':result={ack:1,lease:'b'.repeat(43),frame};break;
        case 'events':result={events:[],more:false,next:msg.after};break;
        case 'leave':result={done:true};break;
      }
      return Response.json({v:1,result});
    }}});
  const step=await client.session('123','Nova');
  const join={op:'join',cols:40,rows:14,subject:'spoofed',handle:'spoofed'};
  const first=await step(join);
  assert.equal(log[1].handle,'Nova');
  assert.equal(log[1].subject.length,43);
  assert.deepEqual(Object.keys(first),['frame']);
  assert.equal(decodeFrame(first.frame,null,charWidth).ch[1],'A');
  assert.throws(()=>decodeFrame({...frame,cells:[]},null,charWidth));
  await step({op:'input',key:{name:'enter'}});
  assert.equal(log.filter(m=>m.op==='input').length,1);
  assert.deepEqual(log[3],log[4]);
  await step({op:'refresh'});
  assert.equal(log.at(-1).base,0);
  await step({op:'leave'});
  await (await client.session('123','Renamed'))(join);
  assert.equal(log.at(-1).subject,log[1].subject);
  assert.deepEqual((await client.events()).next,{at:0,id:0});
  await assert.rejects(client.events({at:0,id:0},101));
});
