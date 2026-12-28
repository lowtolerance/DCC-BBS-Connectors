// Server only. One session per authenticated caller, e.g. inside a Durable Object.
import {validate,check,validLease,integer,responseLimit} from './protocol.js';
const bytes=s=>new TextEncoder().encode(s);
const token=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
class Lost extends Error {}
export function board({origin,mtls,credential,boardId,identityKey}) {
  const url=new URL(origin);
  check(url.protocol==='https:' && url.origin===origin && typeof mtls?.fetch==='function');
  check(validLease(credential) && /^[a-z0-9][a-z0-9-]{1,39}$/.test(boardId));
  check(typeof identityKey==='string' && bytes(identityKey).length>=32);
  async function subject(id) {
    check(typeof id==='string' && id.length>0 && id.length<=256);
    const key=await crypto.subtle.importKey('raw',bytes(identityKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    return token(await crypto.subtle.sign('HMAC',key,bytes('dcc-v1/'+boardId+'/'+id)));
  }
  async function call(op,args={}) {
    const body=JSON.stringify(validate({v:1,op,...args}));
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),3000);
    let res,data;
    try {
      res=await mtls.fetch(origin+'/v1',{method:'POST',body,redirect:'manual',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+credential}});
      if(res.status>=300 && res.status<400) throw new Error();
      const reader=res.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
      let raw='',size=0;
      for(;;) {
        const {done,value}=await reader.read();
        if(done) break;
        if((size+=value.length)>responseLimit) {await reader.cancel();throw new Error();}
        raw+=decoder.decode(value,{stream:true});
      }
      data=JSON.parse(raw+decoder.decode());
    } catch { throw new Lost('DCC transport failure'); }
    finally { clearTimeout(timeout); }
    check(data?.v===1);
    if(!res.ok || data.error) throw new Error(['busy','denied','conflict','invalid'].includes(data.error)?data.error:'unavailable');
    return data.result;
  }
  return {
    hello:()=>call('hello'),
    events:(after={at:0,id:0},limit=50)=>call('events',{after,limit}),
    async session(accountId,handle) {
      const who=await subject(accountId);
      let lease,ack=0,base=0,busy=false;
      function receive(r,seq,full=false) {
        check(r.ack===seq);
        if(r.done===true) {lease=null;return {done:true};}
        check(validLease(r.lease) && (full?r.frame?.base===0:r.lease===lease));
        if(r.frame!==null) {
          check(integer(r.frame.revision,1) && (!r.frame.base || r.frame.base===base));
          base=r.frame.revision;
        }
        lease=r.lease;ack=seq;
        return {frame:r.frame};
      }
      // Never forward a browser-supplied envelope, identity, lease or sequence.
      return async function step({op,cols,rows,key,pointer}) {
        check(!busy);busy=true;
        try {
          if(!lease) {
            check(op==='join');
            const info=await call('hello');
            check(info.capabilities.includes('play') && cols>=info.cols[0] && rows>=info.rows[0]);
            return receive(await call('join',{subject:who,handle,cols,rows,...(info.mouse?{mouse:true}:{})}),0,true);
          }
          if(op==='leave') {await call('leave',{lease});lease=null;return {done:true};}
          check(['input','resize','sync','refresh'].includes(op));
          if(op==='refresh') {op='sync';base=0;}
          const seq=ack+Number(op!=='sync');
          const action=op==='resize'?{seq,cols,rows}:op==='input'?{seq,...(pointer?{pointer}:{key})}:{};
          const send=()=>call(op,{...action,lease,base});
          try {return receive(await send(),seq);}
          catch(e) {
            if(!(e instanceof Lost)) throw e;
            const args={lease,subject:who,attempt:token(crypto.getRandomValues(new Uint8Array(32)))};
            let r;
            try {r=await call('resume',args);}
            catch(err) {if(!(err instanceof Lost)) throw err;r=await call('resume',args);}
            check(r.ack===ack || r.ack===seq);
            const recovered=receive(r,r.ack,true);
            if(ack===seq || recovered.done) return recovered;
            base=0; // Browser missed the resume image. Request another full frame.
            return receive(await send(),seq);
          }
        } finally {busy=false;}
      };
    }
  };
}
