// One private shared directory per BBS node. DCC.COM alternates atomic
// requests and responses. The guest can never select paths or board secrets.
import { PassThrough, Writable } from 'node:stream';
import { join, dirname } from 'node:path';
import { openSync, closeSync, writeFileSync, renameSync, unlinkSync, lstatSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadDrop, readLocal, requireDoor } from './drop.js';
import { reset } from './terminal.js';

function remove(file) {
  try { unlinkSync(file); } catch (err) { if (err.code!=='ENOENT') throw err; }
}

function bridge(request,drop,run) {
  const input=new PassThrough();
  let waiting,finished=false,ended=false;
  const output=new Writable({
    write(bytes,encoding,done) { waiting={bytes,done}; },
    destroy(error,done) {
      if (waiting) {const current=waiting;waiting=null;current.done();}
      done(error);
    },
  });
  const task=run(input,output,drop).catch(()=>{}).finally(()=>{finished=true;});
  return {
    tag:request.readUInt32LE(),port:request[6],seq:0,at:Date.now(),
    poll(keys) {
      this.at=Date.now();
      this.seq=this.seq===65535 ? 1 : this.seq+1;
      if (keys.length && !finished && !input.write(keys)) input.end();
      const data=waiting?.bytes.subarray(0,4096) ?? Buffer.alloc(0);
      if (waiting) {
        waiting.bytes=waiting.bytes.subarray(data.length);
        if (!waiting.bytes.length) {const current=waiting;waiting=null;current.done();}
      }
      return {data,last:finished && !waiting};
    },
    async close() {
      if (!ended) {
        ended=true;
        input.end();
        output.destroy();
      }
      await task;
    },
  };
}

export async function watchDOS(file,node,config,signal,run,onReady=()=>{}) {
  requireDoor(config.encoding==='cp437' && config.cols===80 && config.rows<=25,
    'Use 80 columns, 24 or 25 rows and cp437 for the FOSSIL bridge.');
  const folder=dirname(file);
  const path=name=>join(folder,'DCC.'+name);
  const lock=openSync(path('LCK'),'wx',0o600);
  let active;
  try {
    // Never consume a start request left over from an earlier host process.
    for (const name of ['REQ','NEW','RSP']) remove(path(name));
    onReady();
    while (!signal.aborted) {
      await sleep(active?12:50);
      if (active && Date.now()-active.at>12000) {
        await active.close();active=null;
        remove(path('RSP'));
      }
      let request;
      try {
        const stat=lstatSync(path('REQ'));
        if (stat.size>=7 && stat.size<=71 && stat.isFile() && Math.abs(Date.now()-stat.mtimeMs)<10000)
          request=readLocal(path('REQ'),71);
        remove(path('REQ'));
      } catch (err) { if (err.code==='ENOENT') continue; throw err; }
      if (!request) continue;
      const tag=request.readUInt32LE(),seq=request.readUInt16LE(4),port=request[6];
      if (!port) {
        if (active?.tag===tag) {await active.close(); active=null;remove(path('RSP'));}
        continue;
      }
      if (!seq) {
        if (active) {await active.close();active=null;}
        remove(path('RSP'));
        try {
          const drop=loadDrop(file,node,config);
          if (port===drop.port && port<=9) active=bridge(request,drop,run);
        } catch { /* Invalid or stale drop. Return to the board. */ }
      }
      let response={data:reset,last:true};
      if (active?.tag===tag && seq===active.seq && active.port===port)
        response=active.poll(request.subarray(7));
      else if (active) {await active.close();active=null;}
      const header=Buffer.from(request.subarray(0,7));
      header[6]=Number(response.last);
      writeFileSync(path('NEW'),Buffer.concat([header,response.data]),{flag:'wx',mode:0o600});
      renameSync(path('NEW'),path('RSP'));
      if (response.last && active) {await active.close();active=null;}
    }
  } finally {
    if (active) await active.close();
    closeSync(lock);
    for (const name of ['LCK','NEW','REQ','RSP']) remove(path(name));
  }
}
