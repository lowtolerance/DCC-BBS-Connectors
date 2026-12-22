import { Agent, request } from 'node:https';
import { isIP } from 'node:net';
import { endpoint } from './network.js';
import { check, validate, version, requestLimit, responseLimit, validLease } from './protocol.js';

// Never follow redirects, downgrade TLS, or log request bodies.
export function connectBoard({port,ca,credential,servername='localhost',timeout,network=null}) {
  check(Number.isInteger(port) && port>=1 && port<=65535 && ca && typeof servername==='string');
  check(credential===undefined || validLease(credential));
  const destination={host:'127.0.0.1',servername};
  if (network!==null) {
    const {host,cert,key}=network;
    endpoint(host,port);
    check(cert && key && credential);
    Object.assign(destination,{host,cert,key,servername:isIP(host)?'':host});
  }
  const agent=new Agent({keepAlive:true,maxSockets:32,maxFreeSockets:4,maxCachedSessions:network?0:8});
  let closed=false, active=0;
  return {
    close() { closed=true; agent.destroy(); },
    async call(op,fields={}) {
      check(!closed && active<64 && !Object.hasOwn(fields,'op') && !Object.hasOwn(fields,'v'));
      // One-time setup codes are accepted on the loopback service only.
      if (op==='enroll') check(network===null && credential===undefined);
      const body=Buffer.from(JSON.stringify(validate({v:version,op,...fields})));
      check(body.length<=requestLimit);
      active++;
      try {
        return await new Promise((resolve,reject)=>{
          const headers={'content-type':'application/json','content-length':body.length};
          if (credential) headers.authorization='Bearer '+credential;
          // First contact can include a full mTLS handshake and a durable
          // identity write. Keep the shorter deadline for live key delivery.
          const deadline=timeout??(network && (op==='join'||op==='hello')?7500:3000);
          const req=request({...destination,port,path:'/v1',method:'POST',headers,agent,
            signal:AbortSignal.timeout(deadline),minVersion:'TLSv1.3',ca,rejectUnauthorized:true},res=>{
            let bytes=0;
            const chunks=[];
            res.on('error',reject);
            res.on('data',chunk=>{
              bytes+=chunk.length;
              if (bytes>responseLimit) return res.destroy(new Error('oversize'));
              chunks.push(chunk);
            });
            res.on('end',()=>{
              try {
                const reply=JSON.parse(Buffer.concat(chunks).toString());
                check(reply.v===version);
                if (res.statusCode!==200) {
                  const code=['denied','invalid','busy','sequence','expired','conflict','unavailable'].includes(reply.error)?reply.error:'unavailable';
                  throw Object.assign(new Error(code),{code});
                }
                check(Object.hasOwn(reply,'result'));
                resolve(reply.result);
              } catch (err) { reject(err); }
            });
          });
          req.on('error',reject);
          req.end(body);
        });
      } finally { active--; }
    },
  };
}
