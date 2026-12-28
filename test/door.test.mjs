import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { init, launchDestination, requestInvite, settingsFor } from '../board.js';
import { formatOf, loadDrop, parseDrop, playerFor, profiles, sample } from '../drop.js';
import { setup } from '../setup.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(file, 'utf8');
const digest = data => createHash('sha256').update(data).digest('hex');

function scratch(t) {
  const path = mkdtempSync(join(tmpdir(), 'door test '));
  t.after(() => rmSync(path, {recursive: true, force: true}));
  return path;
}

function cli(...args) {
  const result = spawnSync(process.execPath, [join(root, 'dcc.mjs'), ...args], {encoding: 'utf8'});
  if (result.error) throw result.error;
  return result;
}

function drop(name, edits = {}) {
  const rows = sample(name).split('\r\n');
  for (const [line, value] of Object.entries(edits)) rows[Number(line) - 1] = String(value);
  return Buffer.from(rows.join('\r\n'), 'latin1');
}

test('CLI lists all board profiles and inspects each bundled example offline', () => {
  const list = cli('profiles');
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.stdout.trim().split(/\r?\n/).map(row => row.split(' ')[0]).sort(),
    ['enigma','generic','iniquity','mystic','pcboard','ra','renegade','spitfire',
      'synchronet','tag','wildcat','worldgroup','wwiv']);
  for (const [profile, [, name]] of Object.entries(profiles)) {
    const file = join(root, 'examples', profile, name);
    const result = cli('inspect', file, '1');
    assert.equal(result.status, 0, profile + ' ' + result.stderr);
    assert.ok(result.stdout.startsWith(formatOf(file) + ' OK   80x25'));
    assert.doesNotMatch(result.stdout, /Nova|42|DCC lab/);
  }
});

test('each preset generates its own launcher, with no live drop required and no overwrite', t => {
  const temp = scratch(t);
  for (const [profile, [label, name, mode]] of Object.entries(profiles)) {
    const settings = join(temp, profile), output = join(temp, profile + ' node 2');
    const file = join(temp, 'node 2', name);
    init(settings, profile, 'test-board', null);
    setup(settings, file, 2, output, undefined, 4);
    const guide = read(join(output, 'SETUP.TXT'));
    assert.ok(guide.includes(label) && guide.includes('node 2') && guide.includes(mode));
    const hostScript = (mode === 'dos' ? 'WATCH' : 'PLAY') + (process.platform === 'win32' ? '.CMD' : '.sh');
    assert.ok(read(join(output, hostScript)).includes(file));
    const batch = join(output, 'PLAY.BAT');
    assert.equal(existsSync(batch), mode === 'dos');
    if (mode === 'dos') {
      const commands = read(batch);
      assert.ok(commands.includes('DCC.COM 4'));
      assert.ok(!commands.includes(settings));
    }
    assert.throws(() => setup(settings, file, 2, output), {code: 'EEXIST'});
    assert.equal(read(join(output, 'SETUP.TXT')), guide);
    assert.equal(existsSync(file), false);
  }
});

test('a board can request pairing without exposing its credentials or replacing a pending request', t => {
  const temp = scratch(t), settings = join(temp, 'board'), file = join(temp, 'request.json');
  const result = cli('request', 'mystic', settings, 'demo-board', file);
  assert.equal(result.status, 0, result.stderr);
  const raw = read(file), request = JSON.parse(raw);
  assert.equal(result.stdout.trim().split('\n').at(-1), digest(raw));
  assert.deepEqual(Object.keys(request).sort(), ['board', 'publicKey', 'v', 'verifier']);
  assert.equal(request.board, 'demo-board');
  assert.equal(request.v, 1);
  assert.equal(createPublicKey(request.publicKey).asymmetricKeyType, 'ec');
  const pending = read(join(settings, 'pending.json'));
  const {key, credential} = JSON.parse(pending);
  assert.equal(request.verifier, digest(credential));
  assert.ok(!raw.includes(credential) && !raw.includes(JSON.stringify(key)));
  assert.equal(settingsFor(settings).port, null);
  assert.throws(() => requestInvite(settings, join(temp, 'retry.json')), {code: 'EEXIST'});
  assert.ok(read(join(settings, 'pending.json')) === pending);
});

test('a failed request write leaves an existing file intact and allows a retry', t => {
  const temp = scratch(t), settings = join(temp, 'board'), file = join(temp, 'occupied.json');
  init(settings, 'tag', 'radio', null);
  writeFileSync(file, 'unchanged');
  assert.throws(() => requestInvite(settings, file), {code: 'EEXIST'});
  assert.equal(read(file), 'unchanged');
  assert.equal(existsSync(join(settings, 'pending.json')), false);
  assert.match(requestInvite(settings, join(temp, 'retry.json')), /^[a-f0-9]{64}$/);
});

test('only a stable board-scoped identity and screen size cross the door', () => {
  const data = drop('DOOR.SYS', {10: 'Synthetic Name', 14: 'example-only', 15: 255, 36: 'Ember'});
  const guest = parseDrop('DOOR.SYS', data, {node: 1});
  const named = parseDrop('DOOR.SYS', data, {node: 1, alias: true});
  const identify = (caller, board) => playerFor(caller, {board}, Buffer.alloc(32, 7));
  const north = identify(guest, 'north');
  assert.deepEqual(Object.keys(north).sort(), ['cols', 'handle', 'rows', 'subject']);
  assert.match(north.handle, /^Caller/);
  assert.doesNotMatch(JSON.stringify(north), /Ember|Synthetic Name|example-only/);
  assert.equal(identify(named, 'north').handle, 'Ember');
  assert.equal(identify(named, 'north').subject, north.subject);
  assert.notEqual(identify(guest, 'south').subject, north.subject);
  assert.notEqual(identify({...guest, id: guest.id + 1}, 'north').subject, north.subject);
});

test('inspection skips the freshness check but still enforces the node and omits caller details', t => {
  const file = join(scratch(t), 'DOOR.SYS');
  writeFileSync(file, drop('DOOR.SYS', {10: 'Synthetic Name', 26: 54321, 36: 'Ember'}));
  utimesSync(file, 1, 1);
  assert.throws(() => loadDrop(file, 1, {}), /fresh/);
  const ok = cli('inspect', file, '1'), wrong = cli('inspect', file, '2');
  assert.equal(ok.status, 0);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /node/i);
  assert.doesNotMatch(ok.stdout + ok.stderr + wrong.stdout + wrong.stderr, /54321|Synthetic Name|Ember/);
});

test('DORINFO requires its own fresh account number alongside the drop', t => {
  const temp = scratch(t), file = join(temp, 'DORINFO2.DEF'), sidecar = join(temp, 'DCC.ID');
  writeFileSync(file, sample('DORINFO2.DEF', 2));
  assert.throws(() => loadDrop(file, 2, {}));
  writeFileSync(sidecar, '27\r\n');
  assert.equal(loadDrop(file, 2, {}).id, 27);
  utimesSync(sidecar, 1, 1);
  assert.throws(() => loadDrop(file, 2, {}), /fresh/);
});

test('drop limits preserve short sessions and reject unsupported transport or invalid fields', () => {
  const parse = (name, edits) => parseDrop(name, drop(name, edits), {node: 1, maxMinutes: 5});
  assert.equal(parse('DOOR.SYS').seconds, 300);
  assert.equal(parse('DOOR.SYS', {18: 19, 19: 0}).seconds, 19);
  assert.equal(parse('DOOR32.SYS', {1: 2, 2: 51}).fd, 51);
  assert.throws(() => parse('DOOR32.SYS', {1: 1}), /serial/);
  assert.throws(() => parse('DOOR32.SYS', {1: 2, 2: -1}));
  assert.throws(() => parse('CHAIN.TXT', {14: 0}), /ANSI/);
  assert.throws(() => parse('DOOR.SYS', {18: 0}), /time/);
  assert.throws(() => parse('DOOR.SYS', {26: 'missing'}));
});

test('operator shortcuts work per menu entry with one private board identity', t => {
  const dir=join(scratch(t),'board'), file=join(dir,'board.json');
  init(dir,'generic','lab-board',null);
  const config=settingsFor(dir);
  assert.equal(launchDestination(config,{}),undefined);
  writeFileSync(file,JSON.stringify({...config,destination:'/dcc/ratings'}));
  const settings=settingsFor(dir);
  assert.equal(launchDestination(settings,{}),'/dcc/ratings');
  assert.equal(launchDestination(settings,{DCC_DESTINATION:'/dcc/spectate/42'}),'/dcc/spectate/42');
  assert.throws(()=>launchDestination(settings,{DCC_DESTINATION:'bad'}),/destination/);
  for(const destination of ['/dcc/spectate/0',true,null,'']) {
    writeFileSync(file,JSON.stringify({...config,destination}));
    assert.throws(()=>settingsFor(dir),/destination/);
  }
});
