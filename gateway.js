import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {number,requireDoor} from './drop.js';

// A process serves exactly one paired board. Only the trusted board
// backend can mint tickets. No remote peer can pick a board or account.
export function tickets(now=Date.now) {
  const pending=new Map();
  return {
    issue(id,seconds) {
      for(const [key,v] of pending) if(v.until<=now()) pending.delete(key);
      requireDoor(pending.size<1024,'Ticket queue full.');
      const key=randomBytes(18).toString('base64url');
      const issued=now();
      const deadline=issued+number(String(seconds),86400)*1000;
      pending.set(key,{id:number(String(id),9999999999),deadline,issued,until:Math.min(issued+30000,deadline)});
      return key;
    },
    take(key) {
      const v=pending.get(key);
      pending.delete(key);
      const at=now();
      requireDoor(v && v.issued<=at && v.until>at,'Invalid or expired ticket.');
      return {id:v.id,seconds:(v.deadline-at)/1000};
    }
  };
}

// Keep Telnet options for the terminal decoder, even if they arrive
// interleaved with the ticket. Never parse a newline inside subnegotiation.
function telnetLogin(data) {
  let ticket='',options='';
  for(let i=0;i<data.length;i++){
    if(data.charCodeAt(i)===255) {
      const start=i, command=data.charCodeAt(++i);
      if(command===250) {
        for(;;) {
          i=data.indexOf('\xff',i+1);
          if(i===-1 || i+1===data.length) return;
          if(data.charCodeAt(++i)===240) break;
          requireDoor(data.charCodeAt(i)===255,'Malformed Telnet option.');
        }
      } else if(command>=251 && command<=254) i++;
      else if(i>=data.length) return;
      else requireDoor(command>=241 && command<=249,'Malformed Telnet option.');
      options+=data.slice(start,i+1);
    } else if(data[i]==='\n') {
      requireDoor(/^[A-Za-z0-9_-]{24}\r?$/.test(ticket),'Invalid ticket.');
      return {ticket:ticket.trim(),tail:options+data.slice(i+1)};
    } else ticket+=data[i];
  }
}

export function listener(protocol,queue,launch) {
  requireDoor(['rlogin','telnet','issue'].includes(protocol),'Unknown gateway.');
  const server=createServer(socket=>{
    socket.on('error',()=>socket.destroy());
    socket.setTimeout(8000,()=>socket.destroy());
    let data='';
    socket.on('data',function receive(chunk){
      try {
        data+=chunk.toString('latin1');
        if(data.length>512) return socket.destroy();
        const login=protocol==='rlogin';
        const telnet=protocol==='telnet'?telnetLogin(data):null;
        if(protocol==='telnet' && !telnet) return;
        const end=login?data.match(/^\0[^\0]*\0[^\0]*\0[^\0]*\0/)?.[0]:data.match(/^[^\n]*\n/)?.[0];
        if(!end) return;
        socket.pause();
        socket.removeListener('data',receive);
        if(protocol==='issue'){
          const m=/^([A-Za-z0-9_-]{43}) (\d+) (\d+)\r?\n$/.exec(end);
          if(!m || m[1]!==queue.auth) return socket.destroy();
          return socket.end(queue.issue(m[2],m[3])+'\n');
        }
        const key=login?end.split('\0')[2]:telnet.ticket;
        const grant=queue.take(key);
        if(login) socket.write(Buffer.from([0]));
        socket.setTimeout(0);
        const tail=login?data.slice(end.length):telnet.tail;
        if(tail) socket.unshift(Buffer.from(tail,'latin1'));
        Promise.resolve(launch(socket,grant,!login)).catch(()=>{}).finally(()=>socket.destroy());
      } catch { socket.destroy(); }
    });
  });
  server.maxConnections=256;
  return server;
}

export function serve(settings,connect) {
  const queue=tickets();
  queue.auth=randomBytes(32).toString('base64url');
  const run=(socket,grant,telnet)=>{
    const control=new AbortController();
    socket.once('close',()=>control.abort());
    const {maxMinutes,cols,rows}=settings.config;
    return connect(settings,socket,socket,{id:grant.id,seconds:Math.min(maxMinutes*60,grant.seconds),cols,rows},control.signal,telnet);
  };
  // Write only to a private, fresh runtime file. Never log the issuer key.
  return {queue,run};
}
