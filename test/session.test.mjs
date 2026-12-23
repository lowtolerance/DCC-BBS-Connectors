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

test('split arrows, CR pairs and CP437 pass through the terminal while undersized windows end the call', async t => {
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
  assert.equal(io.active(), false);
});

test('fragmented SyncTERM navigation matches xterm while unsupported escape sequences stay local', async t => {
  const input = new PassThrough();
  const io = terminal(input, new PassThrough(), {...size, seconds: 60}, {...size, encoding: 'cp437'}, {telnet: true});
  t.after(() => io.close());
  for (const sequence of ['\x1b[V\x1b[U\x1b[K\x1b[@', '\x1b[5~\x1b[6~\x1b[F\x1b[2~']) {
    for (const byte of Buffer.from('\x1bOV\x1b[1;2K' + sequence)) input.write(Buffer.from([byte]));
    for (const name of ['pageup', 'pagedown', 'end', 'insert']) assert.deepEqual(await io.next(1), {name});
  }
  assert.equal(await io.next(1), undefined);
});

test('queued typeahead stays ordered through a full chat line and disconnects on overflow', async t => {
  const input = new PassThrough();
  const io = terminal(input, new PassThrough(), {...size, seconds: 60}, {...size, encoding: 'utf8'});
  t.after(() => io.close());
  const text = 't' + '0123456789'.repeat(10);
  input.write(text + '\r');
  assert.ok(io.active());
  for (const ch of text) assert.deepEqual(await io.next(1), {name: 'char', ch});
  assert.deepEqual(await io.next(1), {name: 'enter'});
  input.write('a'.repeat(256));
  assert.ok(io.active());
  input.write('b');
  assert.ok(!io.active());
});

test('a valid screen delta preserves the original, and invalid updates are rejected', () => {
  const prior = decodeFrame(grid(1), null, charWidth);
  const delta = {...size, revision: 2, base: 1, cursor, cells: [[0, 'X', 15, 0, 0]]};
  const next = decodeFrame(delta, prior, charWidth);
  assert.equal(next.ch[0], 'X');
  assert.equal(prior.ch[0], ' ');
  assert.equal(charWidth(''), 0);
  const wide = decodeFrame({...delta, cells: [[0, '界', 7, 0, 0], [1, '', 7, 0, 0]]}, prior, charWidth);
  assert.deepEqual(wide.ch.slice(0, 2), ['界', '']);
  assert.throws(() => decodeFrame({...delta, revision: 3, base: 2}, wide, charWidth));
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
