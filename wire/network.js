import { createHash, X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { check, integer, shape } from './protocol.js';

export const hash = data => createHash('sha256').update(data).digest('hex');
export const boardName = id => typeof id==='string' && /^[a-z0-9][a-z0-9-]{1,15}$/.test(id) && id!=='local';
const validAddress = ip => typeof ip==='string' && isIP(ip)===4 && ip!=='0.0.0.0';
export function endpoint(host,port) {
  check(integer(port,1,65535) && typeof host==='string' && host.length<=253 &&
    (validAddress(host) || (/[a-z]/i.test(host) && host.split('.').every(label=>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))));
}

export function verifyInvite(reply,board,key) {
  shape(reply,['v','board','host','port','ca','cert']);
  check(reply.v===1 && reply.board===board && boardName(board));
  endpoint(reply.host,reply.port);
  const [ca,cert]=[reply.ca,reply.cert].map(pem=>{
    check(typeof pem==='string');
    const x=new X509Certificate(pem), now=Date.now();
    check(x.toString().trim()===pem.replaceAll('\r\n','\n').trim() && x.validFromDate<=now && now<x.validToDate);
    return x;
  });
  check(ca.ca && ca.verify(ca.publicKey) && !cert.ca && cert.checkIssued(ca) &&
    cert.verify(ca.publicKey) && cert.subject==='CN='+board && cert.checkPrivateKey(key) &&
    cert.keyUsage?.includes('1.3.6.1.5.5.7.3.2'));
}
