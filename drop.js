// Only the four fields needed to play may cross the door boundary. Caller
// details from the original drop file must never be printed or persisted.
import { createHmac } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { handle } from './wire/protocol.js';

export const profiles = {
  renegade: ['Renegade', 'DOOR.SYS', 'dos'],
  mystic: ['Mystic', 'DOOR32.SYS', 'socket'],
  tag: ['T.A.G.', 'DOOR.SYS', 'dos'],
  iniquity: ['Iniquity', 'DOOR.SYS', 'dos'],
  synchronet: ['Synchronet', 'DOOR32.SYS', 'stdio'],
  wwiv: ['WWIV', 'CHAIN.TXT', 'stdio'],
  ra: ['RemoteAccess', 'DORINFO1.DEF', 'dos'],
  enigma: ['ENiGMA½','BBSDEV.DRP','stdio'],
  worldgroup: ['MajorBBS/Worldgroup','DOOR.SYS','stdio'],
  generic: ['Other ANSI hosts', 'DOOR.SYS', 'stdio'],
};

export function requireDoor(ok, reason) {
  if (!ok) throw Object.assign(new Error(reason), {door:true});
}

// Require a configured path. Never search the BBS tree or follow a drop-file link.
export function readLocal(path, limit, {secret=false, fresh=false}={}) {
  const info=lstatSync(path);
  requireDoor(info.isFile(), 'Expected a regular file.');
  const fd=openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st=fstatSync(fd);
    requireDoor(st.isFile() && st.ino===info.ino && st.dev===info.dev && st.size>0 && st.size<=limit,
      'File is empty, changed or too large.');
    if (secret && process.platform!=='win32') {
      requireDoor(!(st.mode & 0o077) && st.uid===process.getuid(), 'Make private files owner-only (0600).');
    }
    if (fresh) requireDoor(Math.abs(Date.now()-st.mtimeMs)<=120000,'Have the BBS create a fresh per-node drop file.');
    const data=Buffer.alloc(st.size);
    requireDoor(readSync(fd,data)===st.size, 'Incomplete file.');
    return data;
  } finally { closeSync(fd); }
}

export function number(value,max,min=1) {
  const n=Number(value);
  requireDoor(typeof value==='string' && /^\d{1,16}$/.test(value) && Number.isSafeInteger(n) && n>=min && n<=max,
    'Missing or invalid numeric door field.');
  return n;
}

export function formatOf(path) {
  const name=basename(path).toUpperCase();
  if (['DOOR.SYS','DOOR32.SYS','CHAIN.TXT','BBSDEV.DRP'].includes(name)) return name;
  if (/^DORINFO[0-9A-Z]\.DEF$/.test(name)) return 'DORINFO';
  throw Object.assign(new Error('Unsupported drop file. Use BBSDEV.DRP, DOOR.SYS, DOOR32.SYS, CHAIN.TXT or DORINFOx.DEF.'),{door:true});
}

// Parse one-based lines, including empty fields. Avoid decoding the full file
// as Unicode on DOS. An alias is optional, never reconstructed from real names.
export function parseDrop(format,data,{node,account,alias=false,maxMinutes=60,cols=80,rows=25}={}) {
  const lines=data.toString('latin1').replace(/\x1a[\r\n]*$/,'').split(/\r\n?|\n/);
  const field=i=>(lines[i-1]??'').trim();
  const num=(i,max=9999999999,min=1)=>number(field(i),max,min);
  let id,display,seconds,port,fd,declaredNode,mode;
  const ansi=flag=>requireDoor(flag,'Enable ANSI graphics for this door.');
  const limitRows=i=>{ rows=Math.min(rows,num(i,999,24)); };
  const com=i=>{
    const match=/^COM(\d{1,2}):?$/i.exec(field(i));
    if (match) port=number(match[1],99,0);
  };
  switch (format) {
    case 'BBSDEV.DRP': {
      const fields=new TextDecoder('utf-8',{fatal:true}).decode(data).split(/\r?\n/);
      requireDoor(fields.length>=19 && field(1)==='1.0' && field(2)==='stdio' && !field(3) && field(8)==='Y','Expected ANSI BBSDEV 1.0 stdio.');
      id=num(5); display=fields[3]; declaredNode=num(18,65535);
      cols=Math.min(cols,num(6,999,80)); limitRows(7);
      const until=field(11);
      requireDoor(!until || /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(until),'Invalid UTC deadline.');
      seconds=until?Math.floor((Date.parse(until)-Date.now())/1000):maxMinutes*60;
      break;
    }
    case 'DOOR.SYS': {
      com(1);
      declaredNode=num(4,65535);
      // Some hosts round the minutes down to zero in the final minute.
      seconds=num(18,9999999,0);
      const minutes=num(19,999999,0);
      if (minutes && seconds>=60) seconds=Math.min(seconds,minutes*60+59);
      ansi(/^(GR|ANSI)$/i.test(field(20)));
      limitRows(21);
      id=num(26);
      display=field(36);
      break;
    }
    case 'DOOR32.SYS':
      mode=num(1,2,0);
      requireDoor(mode!==1,'Use an inherited TCP socket or redirected stdio, not a serial handle.');
      if (mode===2) fd=num(2,0xffffffff,3);
      id=num(5);
      display=field(7);
      seconds=num(9,999999)*60;
      ansi(field(10)==='1');
      declaredNode=num(11,65535);
      break;
    case 'CHAIN.TXT':
      id=num(1);
      display=field(2);
      cols=Math.min(cols,num(9,999,80));
      limitRows(10);
      ansi(field(14)==='1');
      seconds=num(16,9999999);
      port=num(21,99,0);
      break;
    case 'DORINFO':
      com(4);
      ansi(field(10)==='1');
      seconds=num(12,999999)*60;
      // DORINFO has no reliable account ID. The board supplies a sidecar.
      id=number(account,9999999999);
      break;
    default: requireDoor(false,'Unknown drop-file format.');
  }
  requireDoor(node && (!declaredNode || declaredNode===node),'Wrong BBS node.');
  requireDoor(seconds>0,'No door time remains.');
  return {id,alias:alias && handle(display) ? display : null,seconds:Math.min(seconds,maxMinutes*60),
    port,fd,mode,cols,rows,node};
}

export function loadDrop(path,node,config, fresh=true) {
  const format=formatOf(path);
  let account;
  if (format==='DORINFO') account=readLocal(join(dirname(path),'DCC.ID'),32,{fresh}).toString('latin1').trim();
  return parseDrop(format,readLocal(path,65536,{fresh}),{...config,node,account});
}

export function playerFor(drop,config,secret) {
  const derive=purpose=>createHmac('sha256',secret).update(purpose+'/'+config.board+'/'+drop.id).digest('base64url');
  // Keep even a partial account binding off public screens.
  return {subject:derive('dcc-v1'),handle:drop.alias ?? 'Caller'+derive('dcc-handle-v1').slice(0,10),
    cols:drop.cols,rows:drop.rows};
}

// Disposable examples contain no real names, access rights or passwords.
export function sample(name,node=1) {
  const format=formatOf(name);
  const fields={
    'BBSDEV.DRP':{1:'1.0',2:'stdio',4:'Nova',5:42,6:80,7:25,8:'Y',9:'N',12:'UTF-8',13:'en-US',14:'DCC lab',15:'Test',16:'Sysop',17:1,18:node,19:'N'},
    'DOOR.SYS':{1:'COM1:',2:38400,3:8,4:node,5:38400,18:1800,19:30,20:'GR',21:25,26:42,36:'Nova',52:0},
    'DOOR32.SYS':{1:0,2:-1,3:38400,4:'DCC lab',5:42,7:'Nova',9:30,10:1,11:node},
    'CHAIN.TXT':{1:42,2:'Nova',9:80,10:25,14:1,15:1,16:1800,21:1,30:'8N1'},
    DORINFO:{1:'DCC lab',4:'COM1',5:'38400 BAUD,N,8,1',6:0,10:1,12:30,13:0},
  }[format];
  return Array.from({length:Math.max(...Object.keys(fields))},(_,i)=>fields[i+1]??'').join('\r\n')+'\r\n';
}

