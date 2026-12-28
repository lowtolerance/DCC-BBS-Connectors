import {connect} from 'node:net';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {number,requireDoor} from './drop.js';

// Only a trusted BBS process can issue a launch. Works through an SSH
// forward too. The caller receives neither the reusable key nor the drop.
export async function issueTicket(dir,port,account,seconds) {
  const key=readFileSync(join(dir,'issuer.key'),'ascii');
  requireDoor(/^[A-Za-z0-9_-]{43}$/.test(key),'Check the gateway issuer key.');
  const line=key+' '+number(account,9999999999)+' '+number(seconds,86400)+'\n';
  const socket=connect(number(port,65533,1024),'127.0.0.1');
  try {
    let reply='';
    socket.setTimeout(5000,()=>socket.destroy(Error('timeout')));
    socket.write(line);
    for await(const chunk of socket) {
      reply+=chunk.toString('latin1');
      requireDoor(reply.length<=25,'Bad gateway response.');
    }
    requireDoor(/^[A-Za-z0-9_-]{24}\n$/.test(reply),'Ticket refused.');
    return reply.trim();
  } finally { socket.destroy(); }
}

// Use only as an SSH forced command with the base port and directory fixed
// by the host. No caller-selected destination or shell arguments.
export function remoteTicket(dir,port,command) {
  const match=/^ticket ([0-9]{1,10}) ([0-9]{1,5})$/.exec(command??'');
  requireDoor(match,'Expected an authenticated board ticket request.');
  return issueTicket(dir,port,match[1],match[2]);
}
