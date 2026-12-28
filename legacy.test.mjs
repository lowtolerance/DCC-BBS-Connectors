import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {promisify} from 'node:util';
import {watchDOS} from './dos.js';
import {formatOf,parseDrop,playerFor,sample} from './drop.js';
import {checkLauncher} from './setup.js';

function parse(name, edits={}, options={}) {
  const fields=sample(name).split('\r\n');
  for (const [i,value] of Object.entries(edits)) fields[i-1]=value;
  return parseDrop(formatOf(name),Buffer.from(fields.join('\r\n')+(name==='BBSDEV.DRP'?'':'\x1a')),{node:1,alias:true,...options});
}

test('WWIV uses fixed-point seconds in CHAIN.TXT and seconds in its DOOR32 variant',()=>{
  assert.equal(parse('chain.txt',{16:'    2225.78'}).seconds,2225);
  assert.equal(parse('chain.txt',{16:'     123.00'}).seconds,123);
  for (const value of ['0.99','123.45.00','-4','123foo','1e4']) {
    assert.throws(()=>parse('chain.txt',{16:value}));
  }
  assert.equal(parse('door32.sys',{4:'WWIV 5.10',9:29}).seconds,29);
  assert.equal(parse('door32.sys',{4:'Mystic',9:29}).seconds,1740);
});

test('BBSDEV honors dimensions and refuses mismatched door encodings',()=>{
  const drop=parse('BBSDEV.DRP',{6:40,7:14},{encoding:'utf8'});
  assert.deepEqual([drop.cols,drop.rows],[40,14]);
  assert.throws(()=>parse('BBSDEV.DRP',{6:39}));
  assert.throws(()=>parse('BBSDEV.DRP',{12:'IBM437'},{encoding:'utf8'}));
  assert.equal(parse('BBSDEV.DRP',{12:'IBM437'},{encoding:'cp437'}).id,'42');
  assert.equal(parse('DORINFO3.DEF',{10:2},{account:'42'}).id,42);
});

test('Synchronet BBSDEV keys remain opaque, case-sensitive and scoped to a single account lifetime',()=>{
  const subject=key=>playerFor(parse('BBSDEV.DRP',{5:key}),{board:'north'},Buffer.alloc(32,8)).subject;
  const keys=['042','42','42:1700000000','42:1700000001','abc','ABC','ü','u\u0308'];
  assert.equal(new Set(keys.map(subject)).size,keys.length);
  assert.equal(subject('42'),playerFor(parse('DOOR32.SYS'),{board:'north'},Buffer.alloc(32,8)).subject);
  for(const key of ['',' 42','42 ','4\x002','4\r2']) assert.throws(()=>subject(key));
  assert.throws(()=>parse('BBSDEV.DRP',{11:'2099-02-31T01:00:00Z'}));
  assert.throws(()=>parse('CALLINFO.BBS',{35:'2'}),/node/);
});

test('serial launch supports COM1 to COM9 and keeps its classic screen requirements',()=>{
  assert.equal(checkLauncher('callinfo.bbs','dos',9),'CALLINFO.BBS');
  for(const port of [0,10,'1']) assert.throws(()=>checkLauncher('sfdoors.dat','dos',port));
  assert.throws(()=>checkLauncher('BBSDEV.DRP','dos',1));
  assert.throws(()=>checkLauncher('CHAIN.TXT','socket',1));
  const small={9:40,10:14};
  assert.throws(()=>parse('CHAIN.TXT',small,{encoding:'cp437'}));
  assert.equal(parse('CHAIN.TXT',small,{encoding:'utf8'}).cols,40);
});

test('Wildcat and SpitFire share only the board account, never name or password',()=>{
  const identify=drop=>playerFor(drop,{board:'north'},Buffer.alloc(32,8));
  const expected=identify(parse('DOOR.SYS',{},{alias:false}));
  for(const drop of [
    parse('callinfo.bbs',{1:'PrivateName',7:'PrivatePass',29:'2'}),
    parse('sfdoors.dat',{2:'PrivateName',3:'PrivatePass',6:2,10:'T'}),
  ]) {
    assert.equal(drop.port,2);
    assert.equal(drop.seconds,1800);
    assert.equal(drop.alias,null);
    assert.deepEqual(identify(drop),expected);
    assert.doesNotMatch(JSON.stringify(drop),/PrivateName|PrivatePass/);
  }
  assert.equal(parse('callinfo.bbs',{6:'G',23:24,29:'COM8:'}).rows,24);
  assert.equal(parse('callinfo.bbs',{28:'LOCAL'}).port,0);
  assert.equal(parse('sfdoors.dat',{},{maxMinutes:2}).seconds,120);
  for(const edits of [{5:0},{6:'MONO'},{8:''},{8:'-1'},{23:23},{28:''},{29:'2x'}]) {
    assert.throws(()=>parse('CALLINFO.BBS',edits));
  }
  for(const edits of [{1:0},{6:'COM1'},{7:0},{10:'FALSE'},{24:2}]) {
    assert.throws(()=>parse('SFDOORS.DAT',edits));
  }
});

for (const name of ['CALLINFO.BBS','SFDOORS.DAT','CHAIN.TXT']) {
  test(name+' launches the bundled DOS executable against a simulated FOSSIL driver',
    {skip:process.env.DCC_DOS_TEST!=='1'},async t=>{
      const dir=mkdtempSync(join(tmpdir(),'legacy-'));
      t.after(()=>rmSync(dir,{recursive:true,force:true}));
      const file=join(dir,name);
      writeFileSync(file,sample(name));
      const stop=new AbortController();
      let account,got;
      const watching=watchDOS(file,1,{cols:80,rows:25,encoding:'cp437'},stop.signal,async(input,output,drop)=>{
        account=drop.id;
        output.write('READY');
        for await(const bytes of input) {
          got=bytes;
          output.write('ACK');
          break;
        }
      });
      try {
        await promisify(execFile)('python3',['test/dos.py','DCC.COM',dir],{cwd:import.meta.dirname,timeout:14000});
        assert.equal(account,42);
        assert.deepEqual([...got],[0xdb]);
      } finally {stop.abort(); await watching;}
    });
}
