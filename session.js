import { randomBytes } from 'node:crypto';
import { charWidth } from './vendor/taf/term/width.js';
import { check, decodeFrame, integer, minCols, minRows, shape, validDestination, validLease } from './wire/protocol.js';
import { hello } from './board.js';

const uncertain=err=>['ECONNRESET','EPIPE','ETIMEDOUT','ABORT_ERR','ERR_STREAM_PREMATURE_CLOSE'].includes(err.code);

// Legacy v1 services omit the ranges and expect a classic terminal. A custom
// client can request a compact grid only after explicit support from the host.
function range(value,minimum,legacy,maximum) {
  if (value===undefined) return Object.freeze([legacy,maximum]);
  check(Array.isArray(value) && value.length===2 && integer(value[0],1,maximum)
    && integer(value[1],Math.max(value[0],minimum)));
  return Object.freeze([Math.max(minimum,value[0]),Math.min(maximum,value[1])]);
}

export function supportsSize(caps,cols,rows) {
  return integer(cols,...caps.cols) && integer(rows,...caps.rows);
}

// Only the server owns gameplay. One outstanding key, one previous grid,
// no speculative input and no new join after ambiguous delivery.
export async function play(client,io,player,destination) {
  check(destination===undefined || validDestination(destination));
  let lease,grid,ack=0,pending,ttl,caps;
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
      check(supportsSize(caps,image.cols,image.rows) && (!grid || image.revision>=grid.revision));
      check(caps.mouse || image.pointerRevision===undefined);
      grid=image;
      if (io.active() && image.cols===io.cols && image.rows===io.rows) await io.paint(image,!reply.frame.base);
    }
    return io.active();
  }
  try {
    if (!io.active()) return;
    const info=await hello(client);
    if (!io.active()) return;
    caps=Object.freeze({
      version:1,
      cols:range(info.cols,minCols,80,300),
      rows:range(info.rows,minRows,24,120),
      display:info.display===true && !!io.display,
      mouse:info.mouse===true && io.mouse===true,
      linking:info.linking===true,
      destination:info.destinations===true && destination ? destination : null,
    });
    io.negotiated?.(caps);
    if (!io.active()) return;
    check(supportsSize(caps,io.cols,io.rows));
    const limits=caps.display && io.display;
    const join={subject:player.subject,handle:player.handle,cols:io.cols,rows:io.rows};
    if (limits) join.display=limits;
    if (caps.mouse) join.mouse=true;
    if (caps.destination) join.destination=caps.destination;
    const first=await client.call('join',join);
    if (!await display(first,0,true)) return;
    const resized=()=>grid.cols!==io.cols || grid.rows!==io.rows;
    while (io.active()) {
      if (!pending && !resized()) pending=await io.next(Math.min(limits ? Math.max(160,Math.ceil(1000/limits.maxFPS)) : 160,ttl/3));
      if (!io.active()) break;
      check(supportsSize(caps,io.cols,io.rows));
      // Account operations use the current lease, never an identity supplied
      // by the caller. They run in sequence with input and are never retried.
      if (pending?.kind==='account') {
        const {op,code,resolve}=pending;
        check(caps.linking && ['linkStart','linkAccept','unlink'].includes(op));
        const result=await client.call(op,op==='linkAccept'?{lease,code}:{lease});
        if (op==='linkStart') {
          shape(result,['code','expiresIn']);
          check(typeof result.code==='string' && /^[A-Za-z0-9_-]{24}$/.test(result.code) && integer(result.expiresIn,1,120));
        } else if (op==='linkAccept') {
          shape(result,['linked','reconnect']);
          check(result.linked===true && result.reconnect===true);
        } else {
          shape(result,['removed']);
          check(integer(result.removed));
        }
        if (op!=='linkStart') lease=null; // successful link changes retire the session
        if (io.active()) resolve(result);
        if (!lease) break;
        pending=undefined;
        continue;
      }
      const pointer=pending?.kind==='pointer';
      if (pointer && (!caps.mouse || resized() || !grid.pointerRevision ||
          pending.revision!==grid.pointerRevision || pending.col>=grid.cols || pending.row>=grid.rows)) {
        pending=undefined;
        continue;
      }
      const op=resized()?'resize':pending?'input':'sync';
      const seq=ack+Number(op!=='sync');
      const action=op==='resize'?{seq,cols:io.cols,rows:io.rows}:
        op==='input'?{seq,[pointer?'pointer':'key']:pending}:{};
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
        if (ack===seq || (pointer && (resized() || action.pointer.revision!==grid.pointerRevision))) continue;
        reply=await client.call(op,{...action,lease,base:0});
      }
      if (!await display(reply,seq)) break;
    }
  } finally {
    if (lease) await client.call('leave',{lease}).catch(()=>{});
  }
}
