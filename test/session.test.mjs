import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { bulletin } from '../board.js';
import { play } from '../session.js';
import { escapeIAC, telnetReader, terminal } from '../terminal.js';
import { charWidth } from '../vendor/taf/term/width.js';
import { decodeFrame, validate } from '../wire/protocol.js';

const size = {cols: 80, rows: 24};
const cursor = {x: 0, y: 0, visible: false};
const ttl = 5000;
const player = {subject: 'p'.repeat(43), handle: 'Nova', ...size};
const hello = {version: 1, ttl, capabilities: ['play', 'summary']};

function grid(revision) {
  const cells = Array.from({length: size.cols * size.rows}, (_, i) => [i, ' ', 7, 0, 0]);
  return {...size, revision, base: 0, cursor, cells};
}

test('Telnet preserves escaped bytes and decodes a fragmented window size', () => {
  const data = [], sizes = [];
  const receive = telnetReader(bytes => data.push(...bytes), (w, h) => sizes.push([w, h]));
  const message = Buffer.from([65, 255, 66]);
  const stream = [255, 251, 1, ...escapeIAC(message), 255, 250, 31, 0, 132, 0, 43, 255, 240];
  for (const byte of stream) receive([byte]);
  assert.deepEqual(data, [...message]);
  assert.deepEqual(sizes, [[132, 43]]);
});

test('split arrows, CR pairs and CP437 pass through the terminal while rotation preserves the call', async t => {
  const input = new PassThrough(), output = new PassThrough();
  const io = terminal(input, output, {...size, seconds: 60}, {cols: 100, rows: 40, encoding: 'cp437'}, {telnet: true});
  t.after(() => io.close());
  input.write(Buffer.from('\x1b['));
  input.write(Buffer.from('D\r'));
  input.write(Buffer.from([10, 130, 255, 250, 31, 0, 132, 0, 43, 255, 240]));
  assert.deepEqual(await io.next(1), {name: 'left'});
  assert.deepEqual(await io.next(1), {name: 'enter'});
  assert.deepEqual(await io.next(1), {name: 'char', ch: 'é'});
  assert.deepEqual([io.cols, io.rows], [100, 40]);
  input.write(Buffer.from([255, 250, 31, 0, 79, 0, 24, 255, 240]));
  assert.deepEqual([io.cols, io.rows], [79, 24]);
  for (const [w,h] of [[40,14],[39,13],[80,25]]) {
    input.write(Buffer.from([255,250,31,0,w,0,h,255,240]));
    assert.equal(io.active(), true);
    assert.deepEqual([io.cols,io.rows], w===39 ? [40,14] : [w,h]);
  }
});

test('only keys survive fragmented terminal replies, interleaved Telnet and CP437', async t => {
  const input = new PassThrough(), output = new PassThrough();
  const io = terminal(input, output, {cols:80, rows:25, seconds:60},
    {encoding:'cp437', cols:132, rows:43}, {telnet:true});
  t.after(() => io.close());
  const bytes = [
    0x9f, ...Buffer.from('\x1b_SyncTERM:'),
    255, 251, 1, 255, 250, 31, 0, 132, 0, 43, 255, 240,
    ...Buffer.from('f;test\x1b\\\x1b[=1;2n\x1b_Gi=1;OK\x1b\\\x1b[V'),
    255, 255, 13, 0, 130,
  ];
  for (const b of bytes) input.write(Buffer.from([b]));
  assert.deepEqual([io.cols, io.rows], [132,43]);
  for (const key of [{name:'char', ch:'ƒ'}, {name:'pageup'}, {name:'char', ch:'\u00a0'},
    {name:'enter'}, {name:'char', ch:'é'}]) assert.deepEqual(await io.next(10), key);
  assert.equal(await io.next(1), undefined);
  assert.equal(output.readableLength, 0);
});

test('slow split keys and lone Escape retain the original deadline on a plain pipe', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const input = new PassThrough(), output = new PassThrough();
  const io = terminal(input, output, {cols:80, rows:25, seconds:60}, {encoding:'utf8'});
  t.after(() => io.close());
  input.write('\x1b');
  t.mock.timers.tick(90);
  input.write('[D\x1b');
  t.mock.timers.tick(95);
  input.write('[x');
  for (const key of [{name:'left'}, {name:'escape'}, {name:'char', ch:'['}, {name:'char', ch:'x'}])
    assert.deepEqual(await io.next(1), key);
  input.write('\x1b_SyncTERM:delayed');
  t.mock.timers.tick(500);
  input.write(' reply\x1b\\\x1b_G'+'a'.repeat(5000)+'\x1b');
  input.write(Buffer.from([0x5c, 0xc3]));
  input.write(Buffer.from([0xa9]));
  assert.deepEqual(await io.next(1), {name:'char', ch:'é'});
  assert.ok(io.active());
  assert.equal(output.readableLength, 0);
});

test('the queue is bounded and Ctrl+C takes priority over a full buffer', async t => {
  for (const [queued, last] of [[100, '\x03'], [256, '\x03'], [256, 'x']]) {
    const input = new PassThrough();
    const io = terminal(input, new PassThrough(), {cols:80, rows:25, seconds:60}, {encoding:'cp437'});
    t.after(() => io.close());
    input.write('x'.repeat(queued));
    assert.ok(io.active());
    input.write(last);
    assert.equal(io.active(), false);
  }
});

test('rapid door input survives a slow network reader without dropping keys',async()=>{
  const input=new PassThrough(),output=new PassThrough();
  const io=terminal(input,output,{cols:80,rows:25,seconds:5},{encoding:'utf8',cols:132,rows:43});
  try {
    const message='0123456789'.repeat(10);
    input.write(Buffer.from('t'+message+'\r'));
    assert.ok(io.active());
    const keys=[];
    for (let i=0;i<message.length+2;i++) keys.push(await io.next(10));
    assert.deepEqual(keys,[...('t'+message)].map(ch=>({name:'char',ch})).concat({name:'enter'}));
  } finally {await io.close();}
});

test('a valid screen delta preserves the original, and invalid updates are rejected', () => {
  const prior = decodeFrame(grid(1), null, charWidth);
  const delta = {...size, revision: 2, base: 1, cursor, cells: [[0, 'X', 15, 0, 0]]};
  const next = decodeFrame(delta, prior, charWidth);
  assert.equal(next.ch[0], 'X');
  assert.equal(prior.ch[0], ' ');
  for (const invalid of [
    {base: 2}, {cursor: {...cursor, x: 80}}, {cells: [[0, '\x1b', 7, 0, 0]]},
    {cells: [[0, '界', 7, 0, 0]]}, {cells: [...delta.cells, ...delta.cells]},
  ]) assert.throws(() => decodeFrame({...delta, ...invalid}, prior, charWidth));
});

test('a lost input reply resumes the same session and sends only unacknowledged keys', async () => {
  for (const acknowledged of [true, false]) {
    const original = 'a'.repeat(43), replacement = 'b'.repeat(43);
    const operations = [], painted = [];
    let attempt, released, keys = 0;
    const client = {
      async call(op, args) {
        operations.push(op);
        validate({v: 1, op, ...args});
        if (op === 'hello') return hello;
        if (op === 'join') return {lease: original, ttl, ack: 0, frame: grid(1)};
        if (op === 'input') {
          assert.deepEqual(args.key, {name: 'right'});
          assert.equal(args.seq, 1);
          if (args.lease === original) throw Object.assign(Error(), {code: 'ECONNRESET'});
          assert.equal(args.lease, replacement);
          assert.equal(args.base, 0);
          return {lease: replacement, ttl, ack: 1, frame: null};
        }
        if (op === 'resume') {
          assert.equal(args.lease, original);
          if (!attempt) {
            attempt = args.attempt;
            throw Object.assign(Error(), {code: 'ETIMEDOUT'});
          }
          assert.equal(args.attempt, attempt);
          return {lease: replacement, ttl, ack: Number(acknowledged), frame: grid(2)};
        }
        assert.equal(op, 'leave');
        released = args.lease;
      },
    };
    await play(client, {
      ...size, active: () => keys < 2,
      next() { keys++; return {name: 'right'}; },
      paint(image) { painted.push(image.revision); },
    }, player);
    const expected = ['hello', 'join', 'input', 'resume', 'resume'];
    if (!acknowledged) expected.push('input');
    assert.deepEqual(operations, [...expected, 'leave']);
    assert.equal(released, replacement);
    assert.deepEqual(painted, [1, 2]);
  }
});

test('a missing play grant or expired session keeps callers out of the game', async () => {
  const calls = [];
  const client = {async call(op) { calls.push(op); return {...hello, capabilities: ['summary']}; }};
  await play(client, {active: () => false}, player);
  assert.deepEqual(calls, []);
  await assert.rejects(play(client, {active: () => true}, player), /grant/);
  assert.deepEqual(calls, ['hello']);
});

test('bulletins print counts only and reject inconsistent totals', async () => {
  const summary = {season: 4, alive: 8, playing: 3, announcement: 'untrusted'};
  const client = {async call(op) { return op === 'hello' ? hello : summary; }};
  assert.equal(await bulletin(client), 'Dungeon Caller Crawl   |   Season 4   |   8 alive   |   3 playing\r\n');
  summary.playing = 9;
  await assert.rejects(bulletin(client), /summary/);
});

test('only an advertising server receives the board display, old peers see v1',async t=>{
  for (const advertised of [undefined,false,'true',true]) {
    const output=new PassThrough();
    const io=terminal(new PassThrough(),output,{...size,seconds:60},{...size,encoding:'cp437'});
    t.after(()=>io.close());
    assert.deepEqual(io.display,{encoding:'cp437',color:16,maxFPS:5});
    assert.ok(Object.isFrozen(io.display));
    let joined=false;
    await play({async call(op,args) {
      if(op==='hello') return {...hello,display:advertised};
      assert.equal(op,'join');
      validate({v:1,op,...args});
      assert.deepEqual(args,advertised===true ? {...player,display:io.display} : player);
      joined=true;
      return {ack:0,done:true};
    }},io,player);
    assert.ok(joined);
    assert.equal(output.readableLength,0);
  }
});

test('UTF-8 with explicit low color, reduced motion and FPS never grants other features',async t=>{
  const display={encoding:'utf8',color:16,maxFPS:2,reducedMotion:true};
  const io=terminal(new PassThrough(),new PassThrough(),{...size,seconds:60},{...size,...display});
  t.after(()=>io.close());
  assert.deepEqual(io.display,display);
  const msg={v:1,op:'join',...player,display};
  validate(msg);
  for (const bad of [{color:0},{encoding:'raw'},{maxFPS:0},{maxFPS:61},{maxFPS:1.5},
    {reducedMotion:'true'},{probe:'raw'},{audio:true},{mouse:true},{level:255}])
    assert.throws(()=>validate({...msg,display:{...display,...bad}}));
});

test('a shortcut is sent once, independently of display support and only after a play grant',async()=>{
  const display={encoding:'cp437',color:16,maxFPS:5};
  for (const destination of ['/dcc/ratings','/dcc/spectate','/dcc/spectate/9007199254740991'])
    for (const destinations of [undefined,false,'true',true]) for (const advertised of [true,false]) {
      const calls=[];
      await play({async call(op,args) {
        calls.push(op);
        if(op==='hello') return {...hello,display:advertised,destinations};
        validate({v:1,op,...args});
        assert.deepEqual(args,{...player,...(advertised?{display}:{}),...(destinations===true?{destination}:{})});
        return {ack:0,done:true};
      }},{...size,display,active:()=>true},{...player,destination:'/dcc/spectate/7'},destination);
      assert.deepEqual(calls,['hello','join']);
    }
  const noPlay={call:async()=>({...hello,destinations:true,capabilities:['summary']})};
  await assert.rejects(play(noPlay,{active:()=>true},player,'/dcc/ratings'),/grant/);
});

test('only canonical audience links are allowed, never on input, sync or reconnect',()=>{
  for (const destination of [null,{},[],42,'','/dcc','/dcc/ratings/','/dcc/spectate/0',
    ...['-1','+1','01','1.0','1e2','3\n','1?admin','1/2','9007199254740992'].map(s=>'/dcc/spectate/'+s)])
    assert.throws(()=>validate({v:1,op:'join',...player,destination}));
  const lease='a'.repeat(43), destination='/dcc/ratings';
  for (const args of [{op:'input',base:0,seq:1,key:{name:'enter'}},{op:'sync',base:0},{op:'resume',subject:player.subject}]) {
    validate({v:1,lease,...args});
    assert.throws(()=>validate({v:1,lease,...args,destination}));
  }
});

test('classic hosts keep the last usable size through rotation and cap the recovered grid', async t => {
  const input=new PassThrough(), output=new PassThrough();
  const io=terminal(input,output,{...size,seconds:60},{cols:132,rows:43,encoding:'utf8'},{telnet:true});
  t.after(()=>io.close());
  const naws=(w,h)=>input.write(Buffer.from([255,250,31,0,w,0,h,255,240]));
  naws(40,14);
  io.negotiated({cols:[80,100],rows:[24,36]});
  assert.deepEqual([io.cols,io.rows],[80,24]);
  naws(69,18);
  assert(io.active());
  assert.deepEqual([io.cols,io.rows],[80,24]);
  naws(132,43);
  assert.deepEqual([io.cols,io.rows],[100,36]);
});
