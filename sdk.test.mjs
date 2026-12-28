import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configuration, init } from './board.js';
import { playerFor } from './drop.js';
import { connect, getReport, renderReport, subscribe } from './sdk.js';
import { play } from './session.js';
import { validate } from './wire/protocol.js';

const hello={version:1,ttl:2000,capabilities:['play']};
const player={subject:'A'.repeat(43),handle:'Falcon'};
const lease='B'.repeat(43);
const press={kind:'pointer',revision:7,col:2,row:3,button:0,action:'press',deltaRows:0,
  shift:false,alt:false,ctrl:false};
const cursor={x:0,y:0,visible:false};
function frame(revision,cols,rows,pointerRevision) {
  return {cols,rows,cursor,revision,base:0,cells:Array.from({length:cols*rows},(_,i)=>[i,' ',7,0,0]),
    ...(pointerRevision?{pointerRevision}:{})};
}
const receipt=(ack,image)=>({ttl:2000,lease,ack,frame:image});

test('legacy services never get small grids or an unadvertised pointer',async()=>{
  for (const hints of [{},{cols:[80,300],rows:[24,120]},{cols:[40,39]},{rows:[14,'25']}]) {
    const calls=[];
    const client={async call(op) {calls.push(op); return {...hello,...hints};}};
    await assert.rejects(play(client,{active:()=>true,cols:40,rows:14,mouse:true},player));
    assert.deepEqual(calls,['hello']);
  }
  const seen=[];
  const client={async call(op,fields) {
    if (op==='hello') return {...hello,mouse:'true',linking:1};
    assert.equal(op,'join');
    assert.deepEqual(fields,{...player,cols:80,rows:24});
    return {done:true,ack:0};
  }};
  await play(client,{active:()=>true,cols:80,rows:24,mouse:true,negotiated:caps=>seen.push(caps)},player);
  assert.deepEqual(seen,[{version:1,cols:[80,300],rows:[24,120],display:false,mouse:false,linking:false,destination:null}]);
});

test('mouse events share input sequence and a changed hit map discards stale presses after recovery',async()=>{
  const operations=[];
  const replacement='C'.repeat(43);
  const client={async call(op,fields) {
    operations.push(op);
    validate({op,v:1,...fields});
    if (op==='hello') return {...hello,mouse:true,cols:[40,300],rows:[14,120]};
    if (op==='join') {
      assert.equal(fields.mouse,true);
      return receipt(0,frame(1,40,14,7));
    }
    if (op==='resume') return {...receipt(0,frame(2,40,14,8)),lease:replacement};
    assert.equal(op,'input');
    assert.equal(fields.seq,1);
    if (fields.lease===lease) {
      assert.deepEqual(fields.pointer,press);
      throw Object.assign(Error('lost'),{code:'ECONNRESET'});
    }
    assert.deepEqual(fields.key,{name:'up'});
    return {done:true,ack:1};
  }};
  const input=[press,{...press,action:'release'},{name:'up'}];
  await play(client,{active:()=>true,cols:40,rows:14,mouse:true,paint(){},next:()=>input.shift()},player);
  assert.deepEqual(operations,['hello','join','input','resume','input']);
});

test('pointer validation rejects mixed events, spoofed keys, bogus tokens and unsupported buttons',()=>{
  const msg={v:1,op:'input',seq:1,lease,base:0,pointer:press};
  validate(msg);
  assert.throws(()=>validate({...msg,key:{name:'enter'}}));
  for (const patch of [{button:1},{revision:0},{action:'move'},{name:'enter'},{ctrl:'false'},{row:120}])
    assert.throws(()=>validate({...msg,pointer:{...press,...patch}}));
});

test('SDK rejects invalid account fields and expired time before opening settings',()=>{
  for (const userId of [-1,0,1.1,'23',1e10]) assert.throws(()=>connect({userId,timeRemaining:300}),/invalid/);
  for (const timeRemaining of [0,1.5,86401]) assert.throws(()=>connect({userId:23,timeRemaining}),/invalid/);
});

const skip=spawnSync('openssl',['version'],{stdio:'ignore'}).status===0 ? false : 'needs OpenSSL for a disposable TLS server';
test('paired SDK session on loopback TLS',{skip},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dcc-sdk-'));
  const root=join(dir,'settings');
  const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
    '-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-days','1'],{stdio:'ignore',timeout:15000});
  let handle;
  const calls=[];
  const server=createServer({key:readFileSync(key),cert:readFileSync(cert),minVersion:'TLSv1.3'},async(req,res)=>{
    let bytes='';
    for await(const part of req) bytes+=part;
    const msg=JSON.parse(bytes);
    calls.push(msg);
    res.end(JSON.stringify({v:1,result:handle(msg)}));
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  init(root,'generic','demo',server.address().port);
  writeFileSync(join(root,'ca.pem'),readFileSync(cert));
  writeFileSync(join(root,'board.secret'),'D'.repeat(43),{mode:0o600});
  const options={root,userId:47,alias:'Falcon',timeRemaining:3};
  const {config,secret}=configuration(root);

  await t.test('small view, independent frames, token retirement, keyboard and resize use the same identity',async()=>{
    const display={encoding:'utf8',color:256,maxFPS:10,reducedMotion:true};
    const destination='/dcc/spectate';
    handle=msg=>{
      if (msg.op==='hello') return {...hello,display:true,mouse:true,destinations:true,cols:[40,300],rows:[14,120]};
      if (msg.op==='join') return receipt(0,frame(1,40,14,7));
      if (msg.op==='resize') return receipt(msg.seq,frame(3,msg.cols,msg.rows));
      if (msg.op==='input' && msg.pointer)
        return receipt(msg.seq,{cols:40,rows:14,cursor,revision:2,base:1,cells:[]});
      return {done:true,ack:msg.seq};
    };
    const session=connect({...options,columns:40,rows:14,display,destination,mouse:true});
    const frames=[];
    session.on('frame',(image,full)=>{
      frames.push([image.cols,image.rows,full]);
      if (image.revision===1) {
        image.ch[0]='X';
        assert.throws(()=>session.input({kind:'account',op:'unlink'}));
        assert.equal(session.input({...press,revision:1}),false);
        assert.equal(session.input(press),true);
        assert.equal(session.input({...press,action:'release'}),true);
      } else if (image.revision===2) {
        assert.equal(image.ch[0],' ');
        assert.equal(image.pointerRevision,undefined);
        assert.equal(session.input(press),false);
        assert(session.resize(80,25));
      } else {
        const key={name:'enter'};
        assert(session.input(key));
        key.name='escape';
      }
    });
    await session.done;
    assert.deepEqual(calls.map(c=>c.op),['hello','join','input','resize','input']);
    const identity=playerFor({id:47,cols:40,rows:14},config,secret);
    assert.deepEqual(calls[1],{v:1,op:'join',...identity,display,destination,mouse:true});
    assert.deepEqual(calls.at(-1).key,{name:'enter'});
    assert.equal(calls.at(-1).seq,3);
    assert.deepEqual(frames,[[40,14,true],[40,14,false],[80,25,true]]);
    assert.equal(session.input({name:'up'}),false);
    calls.length=0;
  });

  await t.test('each explicit link action is lease-bound and never part of ordinary gameplay',async()=>{
    const code='E'.repeat(24);
    const replies={linkStart:{code,expiresIn:120},linkAccept:{linked:true,reconnect:true},unlink:{removed:2}};
    handle=msg=>{
      if (msg.op==='hello') return {...hello,linking:true};
      if (msg.op==='join') return receipt(0,frame(1,80,25));
      return replies[msg.op]??{done:true};
    };
    for (const op of Object.keys(replies)) {
      const session=connect(options);
      let result;
      session.on('frame',()=>{
        result=session[op](code).then(reply=>{session.close();return reply;});
      });
      await session.done;
      assert.deepEqual(await result,replies[op]);
      assert.deepEqual(calls[2],{v:1,op,lease,...(op==='linkAccept'?{code}:{})});
      assert.equal(calls.length,op==='linkStart'?4:3);
      calls.length=0;
    }
  });

  await t.test('cancel releases a live lease once, and an aborted join never contacts the host',async()=>{
    const controller=new AbortController();
    const session=connect({...options,signal:controller.signal});
    session.on('frame',()=>controller.abort());
    await session.done;
    session.close();
    await connect({...options,signal:controller.signal}).done;
    assert.deepEqual(calls.map(c=>c.op),['hello','join','leave']);
  });

  await t.test('report helpers check the grant and release only validated snapshots',async()=>{
    calls.length=0;
    handle=()=>hello;
    await assert.rejects(getReport(root,'season'),/grant/);
    assert.deepEqual(calls.map(c=>c.op),['hello']);
    const data={season:1,alive:2,playing:1,boards:2};
    handle=msg=>msg.op==='hello'?{...hello,capabilities:['report']}:data;
    assert.deepEqual(await getReport(root,'season'),data);
    const events=[];
    for await(const row of subscribe(root,'season')) {
      events.push(row);
      break;
    }
    assert.deepEqual(events,[{event:'initial',kind:'season',data}]);
    assert.match(renderReport('season',data,'ansi'),/Season 1/);
    assert.ok(Buffer.isBuffer(renderReport('season',data,'cp437')));
    data.subject=player.subject;
    await assert.rejects(getReport(root,'season'),/invalid/);
    assert.throws(()=>renderReport('season',data,'json'));
  });
});
