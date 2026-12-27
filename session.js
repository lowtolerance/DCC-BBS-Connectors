import { randomBytes } from 'node:crypto';
import { charWidth } from './vendor/taf/term/width.js';
import { check, decodeFrame, integer, shape, validDestination, validLease } from './wire/protocol.js';
import { hello } from './board.js';

const uncertain=err=>['ECONNRESET','EPIPE','ETIMEDOUT','ABORT_ERR','ERR_STREAM_PREMATURE_CLOSE'].includes(err.code);

// Only the server owns gameplay. One outstanding key, one previous grid,
// no speculative input and no new join after ambiguous delivery.
export async function play(client,io,player,destination) {
  check(destination===undefined || validDestination(destination));
  let lease,grid,ack=0,pending,ttl;
  async function display(reply,expected,full=false) {
    check(integer(reply?.ack) && reply.ack===expected);
    if (reply.done===true) {
      shape(reply,['done','ack']);
      lease=null;
      return false;
    }
    shape(reply,['lease','ttl','ack','frame']);
    check(validLease(reply.lease) && integer(reply.ttl,500));
    check(full ? reply.lease!==lease && reply.frame?.base===0 : reply.lease===lease);
    lease=reply.lease;
    ttl=reply.ttl;
    ack=expected;
    if (reply.frame!==null) {
      const image=decodeFrame(reply.frame,full?null:grid,charWidth);
      check(!grid || image.revision>=grid.revision);
      grid=image;
      if (io.active() && image.cols===io.cols && image.rows===io.rows) await io.paint(image,!reply.frame.base);
    }
    return io.active();
  }
  try {
    if (!io.active()) return;
    const info=await hello(client);
    if (!io.active()) return;
    const limits=info.display===true && io.display;
    const join={subject:player.subject,handle:player.handle,cols:io.cols,rows:io.rows};
    if (limits) join.display=limits;
    if (info.destinations===true && destination) join.destination=destination;
    const first=await client.call('join',join);
    if (!await display(first,0,true)) return;
    const resized=()=>grid.cols!==io.cols || grid.rows!==io.rows;
    while (io.active()) {
      if (!pending && !resized()) pending=await io.next(Math.min(limits ? Math.max(160,Math.ceil(1000/limits.maxFPS)) : 160,ttl/3));
      if (!io.active()) break;
      const op=resized()?'resize':pending?'input':'sync';
      const seq=ack+Number(op!=='sync');
      const action=op==='resize'?{seq,cols:io.cols,rows:io.rows}:op==='input'?{seq,key:pending}:{};
      if (op==='input') pending=undefined;
      let reply;
      try {
        reply=await client.call(op,{...action,lease,base:grid.revision});
      } catch (err) {
        if (!uncertain(err) || !io.active()) throw err;
        const resume={lease,subject:player.subject,attempt:randomBytes(32).toString('base64url')};
        let receipt;
        try { receipt=await client.call('resume',resume); }
        catch (lost) {
          if (!uncertain(lost) || !io.active()) throw lost;
          receipt=await client.call('resume',resume);
        }
        check(receipt?.ack===ack || receipt?.ack===seq);
        if (!await display(receipt,receipt.ack,true)) break;
        if (ack===seq) continue;
        reply=await client.call(op,{...action,lease,base:0});
      }
      if (!await display(reply,seq)) break;
    }
  } finally {
    if (lease) await client.call('leave',{lease}).catch(()=>{});
  }
}
