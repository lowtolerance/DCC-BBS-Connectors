#!/usr/bin/env node
import {accountMenu} from './account.js';
import {issueTicket,remoteTicket} from './ticket.js';
import {getReport,renderReport,subscribe,kinds} from './reports.js';
import {once} from 'node:events';
import {listener,serve} from './gateway.js';
import {wizard} from './wizard.js';
import {refresh} from './feed.js';
import {writeFileSync} from 'node:fs';
import { Socket } from 'node:net';
import { resolve } from 'node:path';
import { configuration, clientFor, launchDestination, init, enroll, hello, bulletin, requestInvite, acceptInvite } from './board.js';
import { profiles, formatOf, loadDrop, number, playerFor, requireDoor } from './drop.js';
import { terminal } from './terminal.js';
import { play } from './session.js';
import { watchDOS } from './dos.js';
import { setup } from './setup.js';

const help='DCC external door  |  Node 24\n'+
  '  wizard NEW-PRIVATE-DIR | enigma PRIVATE-DIR NODE | feed PRIVATE-DIR OUTPUT-DIR\n'+
  '  ssh-ticket PRIVATE-DIR BASE-PORT (forced command only)\n'+
  '  ticket PRIVATE-DIR BASE-PORT ACCOUNT SECONDS\n'+
  '  report PRIVATE-DIR '+kinds.join('|')+' [ascii|ansi|cp437|utf8|html|json]\n'+
  '  subscribe PRIVATE-DIR KIND (newline JSON)\n'+
  '  gateway PRIVATE-DIR BASE-PORT | ssh PRIVATE-DIR (forced command only)\n'+
  '  node dcc.mjs profiles\n'+
  '  node dcc.mjs request PROFILE PRIVATE-DIR BOARD-ID NEW-REQUEST.json\n'+
  '  node dcc.mjs renew PRIVATE-DIR NEW-REQUEST.json\n'+
  '  node dcc.mjs accept PRIVATE-DIR REPLY.json\n'+
  '  node dcc.mjs init PROFILE PRIVATE-DIR BOARD-ID PORT\n'+
  '  node dcc.mjs setup PRIVATE-DIR DROP-FILE NODE NEW-FOLDER [dos|socket|stdio] [COM]\n'+
  '  node dcc.mjs enroll|rotate|doctor|bulletin PRIVATE-DIR\n'+
  '  node dcc.mjs inspect DROP-FILE NODE\n'+
  '  node dcc.mjs play PRIVATE-DIR DROP-FILE NODE [stdio|socket]\n'+
  '  node dcc.mjs watch PRIVATE-DIR DROP-FILE NODE\n'+
  'See README.md for the Windows DOOR32 launcher and DOS FOSSIL setup.';

async function connect(settings,input,output,drop,signal,telnet=false) {
  const io=terminal(input,output,drop,settings.config,{telnet,signal});
  let client;
  try {
    client=clientFor(settings);
    const run=process.env.DCC_ACCOUNT_MENU==='1'?accountMenu:play;
    await run(client,io,playerFor(drop,settings.config,settings.secret),settings.destination);
  } finally {
    client?.close();
    await io.close();
  }
}

async function main([cmd,...args]) {
  if (!cmd || cmd==='help' || cmd==='--help') return console.log(help);
  if(cmd==='wizard' && args.length===1) return wizard(args[0]);
  if(cmd==='ssh-ticket' && args.length===2) return console.log(await remoteTicket(...args,process.env.SSH_ORIGINAL_COMMAND));
  if(cmd==='ticket' && args.length===4) return console.log(await issueTicket(...args));
  if(kinds.includes(cmd) && (cmd!=='bulletin' || args.length>1))
    return main(['report',args[0],cmd,...args.slice(1)]);
  const count={report:[2,3],subscribe:[2],feed:[2],gateway:[2],ssh:[1],enigma:[2],profiles:[0],request:[4],renew:[2],accept:[2],init:[4],setup:[4,5,6],enroll:[1],rotate:[1],inspect:[2],doctor:[1],bulletin:[1],watch:[3],play:[3,4],winpipe:[4]};
  requireDoor(Object.hasOwn(count,cmd) && count[cmd].includes(args.length),
    'Use node dcc.mjs help for syntax.');
  if (cmd==='profiles') {
    for (const [id,[name,drop,transport]] of Object.entries(profiles))
      console.log(id.padEnd(12)+name.padEnd(20)+drop.padEnd(16)+transport);
    return;
  }
  if (cmd==='request' || cmd==='renew') {
    if (cmd==='request') init(resolve(args[1]),args[0],args[2],null);
    const digest=requestInvite(resolve(args[cmd==='request'?1:0]),resolve(args.at(-1)));
    return console.log('Share only the request file. Confirm its SHA-256 with the host owner.\n'+digest);
  }
  if (cmd==='accept') {
    const digest=acceptInvite(resolve(args[0]),resolve(args[1]));
    return console.log('Paired. Confirm the reply SHA-256 before running doctor.\n'+digest);
  }
  if (cmd==='init') {
    init(resolve(args[1]),args[0],args[2],number(args[3],65535));
    return console.log('Created private board settings. Protect this folder and back up subject.key.');
  }
  if (cmd==='inspect') {
    const drop=loadDrop(args[0],number(args[1],65535),{},false);
    return console.log(formatOf(args[0])+' OK   '+drop.cols+'x'+drop.rows+'   account and time fields present');
  }
  if(cmd==='enigma') return main(['play',args[0],process.env.BBSDEV_DRP,args[1],'stdio']);
  const root=resolve(args[0]);
  if (cmd==='setup') {
    setup(root,resolve(args[1]),number(args[2],65535),resolve(args[3]),args[4],args[5]?number(args[5],9):1);
    return console.log('Launchers written. Read SETUP.TXT in the new folder.');
  }
  if (cmd==='enroll' || cmd==='rotate') {
    await enroll(root,cmd==='rotate');
    return console.log('Credential stored. Run doctor to verify the play grant.');
  }
  const settings=configuration(root);
  if(cmd==='report'||cmd==='subscribe'){
    const client=clientFor(settings);
    const kind=args[1];
    try {
      if(cmd==='report') {
        const data=await getReport(client,kind);
        return process.stdout.write(renderReport(kind,data,args[2]?.replace(/^--/,'')));
      }
      for await(const event of subscribe(client,kind))
        if(!process.stdout.write(JSON.stringify(event)+'\n')) await once(process.stdout,'drain');
    } finally { client.close(); }
    return;
  }
  if (cmd==='doctor' || cmd==='bulletin' || cmd==='feed') {
    const client=clientFor(settings);
    try {
      if(cmd==='feed') return await refresh(client,resolve(args[1]));
      if (cmd==='bulletin') return process.stdout.write(await bulletin(client));
      const requested=launchDestination(settings.config,process.env);
      const info=await hello(client);
      const support=info.destinations===true?'Watch and ratings available':requested?'shortcut unavailable, using lobby':'lobby only';
      return console.log('DCC v1 OK   TLS 1.3   play enabled   '+support);
    } finally {client.close();}
  }
  settings.destination=launchDestination(settings.config,process.env);
  if(cmd==='gateway'){
    const port=number(args[1],65533,1024);
    const {queue,run}=serve(settings,connect);
    writeFileSync(resolve(root,'issuer.key'),queue.auth,{flag:'wx',mode:0o600});
    for(const [offset,protocol] of ['issue','rlogin','telnet'].entries())
      listener(protocol,queue,run).listen(port+offset,'127.0.0.1');
    return;
  }
  if(cmd==='ssh'){
    const m=/^dcc (\d+) (\d+)$/.exec(process.env.SSH_ORIGINAL_COMMAND||'');
    requireDoor(m,'Expected a board-issued SSH command.');
    const {cols,rows,maxMinutes}=settings.config;
    return connect(settings,process.stdin,process.stdout,{cols,rows,id:number(m[1],9999999999),seconds:Math.min(number(m[2],86400),maxMinutes*60)},new AbortController().signal);
  }
  const path=resolve(args[1]), node=number(args[2],65535);
  const controller=new AbortController();
  for (const name of ['SIGINT','SIGTERM','SIGHUP']) process.on(name,()=>controller.abort());
  const {signal}=controller;
  if (cmd==='watch') {
    formatOf(path);
    return watchDOS(path,node,settings.config,signal,
      (input,output,drop)=>connect(settings,input,output,drop,signal),
      ()=>console.log('DCC FOSSIL bridge ready for node '+node+'.'));
  }
  const drop=loadDrop(path,node,settings.config);
  const transport=cmd==='winpipe'?'winpipe':args[3]??(drop.mode===2?'socket':'stdio');
  if (transport==='stdio') {
    requireDoor(drop.mode!==2,'Use a local DOOR32 drop for stdio.');
    return connect(settings,process.stdin,process.stdout,drop,signal);
  }
  requireDoor(drop.mode===2 && drop.fd!==undefined,'Expected a connected DOOR32 TCP socket.');
  if (transport==='winpipe') {
    requireDoor(process.platform==='win32' && drop.fd===number(args[3],0xffffffff,3),'Invalid WinSock handoff.');
    return connect(settings,process.stdin,process.stdout,drop,signal,settings.config.telnet);
  }
  requireDoor(transport==='socket' && process.platform!=='win32','Use DCCWIN.EXE for a Windows TCP handoff.');
  // This descriptor is inherited from the board. Never connect to a caller
  // address or take ownership of a serial port parsed from a drop file.
  const socket=new Socket({fd:drop.fd,readable:true,writable:true,allowHalfOpen:true});
  try {
    requireDoor(socket.remoteAddress && socket.remotePort,'Expected an inherited TCP socket.');
    await connect(settings,socket,socket,drop,signal,settings.config.telnet);
  } finally {socket.destroy();}
}

import {isSea} from 'node:sea';
const argv=process.argv.slice(2);
if(isSea() && /dcc\.mjs$/i.test(argv[0])) argv.shift();
main(argv).catch(error=>{
  // No raw exceptions, caller fields, terminal traffic, paths or credentials.
  const reason={
    denied:'Board access denied. Ask the owner to check status and the latest pairing.',
    ENOTFOUND:'DCC host name could not be resolved. Check DNS and VPN access.',
    ECONNREFUSED:'Connection refused. Check the host service, port and firewall.',
    ABORT_ERR:'DCC connection timed out. Check the network and service load.',
    ERR_TLS_CERT_ALTNAME_INVALID:'Host certificate address mismatch. Verify the pairing with the owner.',
    CERT_HAS_EXPIRED:'Certificate expired. Check system clocks and arrange renewal.',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE:'Untrusted service certificate. Check the pairing with the owner.',
  }[error.code];
  console.error(error.door ? error.message : reason || 'DCC unavailable. Check the private settings, pairing files and service.');
  process.exitCode=1;
});

