import test from 'node:test';
import assert from 'node:assert/strict';
import {accountMenu} from './account.js';
const code='AbC0123456_-'.repeat(2);
async function run(keys){
  const output=[],calls=[];
  const client={async call(op,args){
    calls.push(op);
    if(op==='linkAccept') assert.equal(args.code,code);
    return {hello:{capabilities:['play'],version:1,ttl:15000,linking:true},
      join:{lease:'x'.repeat(43)},linkStart:{code,expiresIn:120},
      linkAccept:{linked:true,reconnect:true},unlink:{removed:2}}[op];
  }};
  await accountMenu(client,{active:()=>true,notice:lines=>output.push(...lines),next(){
    const ch=keys[0];
    keys=keys.slice(1);
    if(!ch) return {name:'escape'};
    return ch==='\r'?{name:'enter'}:{name:'char',ch};
  }},{});
  return {output:output.join(' '),calls};
}
test('classic keyboard links confirm before joining, hide typed codes and leave cleanly',async()=>{
  assert.deepEqual((await run('1n')).calls,['hello']);
  const start=await run('1y');
  assert.ok(start.output.includes(code));
  assert.equal(start.calls.at(-1),'leave');
  const accept=await run('2'+code+'\ry');
  assert.equal(accept.calls.at(-1),'linkAccept');
  assert.ok(!accept.output.includes(code));
  assert.equal((await run('3y')).calls.at(-1),'unlink');
});
