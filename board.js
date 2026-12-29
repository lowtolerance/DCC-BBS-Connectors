import { lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { connectBoard } from './wire/client.js';
import { integer, shape, validDestination, validLease } from './wire/protocol.js';
import { boardName, hash, verifyInvite } from './wire/network.js';
import { profiles, readLocal, requireDoor } from './drop.js';

function validate(config) {
  const optional=['color','maxFPS','reducedMotion','destination'].filter(k=>Object.hasOwn(config??{},k));
  shape(config,['board','profile','port','alias','maxMinutes','cols','rows','encoding','telnet',...optional]);
  if (optional.includes('destination')) requireDoor(validDestination(config.destination),'Check board.json destination.');
  requireDoor((!optional.includes('color') || [16,256,'truecolor'].includes(config.color)) &&
    (!optional.includes('maxFPS') || integer(config.maxFPS,1,60)) &&
    (!optional.includes('reducedMotion') || typeof config.reducedMotion==='boolean'),
    'Check board.json display settings.');
  requireDoor(Object.hasOwn(profiles,config.profile) && /^[a-z0-9][a-z0-9-]{1,39}$/.test(config.board) &&
    (config.port===null ? boardName(config.board) : integer(config.port,1,65535)) && integer(config.maxMinutes,1,1440) &&
    integer(config.cols,config.encoding==='utf8'?40:80,300) && integer(config.rows,config.encoding==='utf8'?14:24,120) && typeof config.alias==='boolean' &&
    typeof config.telnet==='boolean' && ['cp437','utf8'].includes(config.encoding), 'Check board.json settings.');
  return config;
}

export function init(root,profile,board,port) {
  const settings=validate({profile,board,port,alias:false,maxMinutes:60,cols:80,rows:25,encoding:profile==='enigma'?'utf8':'cp437',telnet:true});
  mkdirSync(root,{mode:0o700});
  const options={flag:'wx',mode:0o600};
  writeFileSync(join(root,'board.json'),JSON.stringify(settings,null,2)+'\n',options);
  writeFileSync(join(root,'subject.key'),randomBytes(32),options);
}

export function settingsFor(root) {
  const base=lstatSync(root);
  requireDoor(base.isDirectory() && (process.platform==='win32' || (base.uid===process.getuid() && !(base.mode&0o077))),
    'Keep the board folder private (0700 on Unix).');
  return validate(JSON.parse(readLocal(join(root,'board.json'),2048,{secret:true})));
}

export function configuration(root) {
  const config=settingsFor(root);
  const secret=readLocal(join(root,'subject.key'),32,{secret:true});
  requireDoor(secret.length===32,'Invalid subject key.');
  if (config.port===null) {
    const data=JSON.parse(readLocal(join(root,'remote.json'),16384,{secret:true}));
    shape(data,['reply','key','credential']);
    verifyInvite(data.reply,config.board,createPrivateKey(data.key));
    requireDoor(validLease(data.credential),'Invalid board credential.');
    const {ca,port,host,cert}=data.reply;
    return {config,secret,root,remote:{ca,port,network:{host,cert,key:data.key},credential:data.credential}};
  }
  const ca=readLocal(join(root,'ca.pem'),65536);
  return {config,secret,ca,root};
}

export function clientFor({config,ca,root,remote}) {
  if (config.port===null) {
    requireDoor(remote?.network,'Complete remote pairing first.');
    return connectBoard(remote);
  }
  const credential=readLocal(join(root,'board.secret'),64,{secret:true}).toString('latin1').trim();
  requireDoor(validLease(credential),'Invalid board credential.');
  return connectBoard({port:config.port,ca,credential});
}

const fresh={flag:'wx',mode:0o600,flush:true};
export function requestInvite(root,output) {
  const {port,board}=settingsFor(root);
  requireDoor(port===null,'Use request to create a new remote board.');
  const {privateKey:key,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1',
    privateKeyEncoding:{format:'pem',type:'pkcs8'},publicKeyEncoding:{format:'pem',type:'spki'}});
  const credential=randomBytes(32).toString('base64url');
  const data=JSON.stringify({v:1,board,publicKey,verifier:hash(credential)})+'\n';
  const pending=join(root,'pending.json');
  writeFileSync(pending,JSON.stringify({key,credential}),fresh);
  try { writeFileSync(output,data,fresh); }
  catch (err) { unlinkSync(pending); throw err; }
  return hash(data);
}

export function acceptInvite(root,path) {
  const {port,board}=settingsFor(root);
  requireDoor(port===null,'Expected a remote board.');
  const pending=join(root,'pending.json'), target=join(root,'remote.json');
  const {key,credential}=JSON.parse(readLocal(pending,2048,{secret:true}));
  const raw=readLocal(path,12288), reply=JSON.parse(raw);
  verifyInvite(reply,board,createPrivateKey(key));
  requireDoor(validLease(credential),'Invalid pending credential.');
  writeFileSync(target+'.new',JSON.stringify({reply,key,credential}),fresh);
  renameSync(target+'.new',target);
  unlinkSync(pending);
  return hash(raw);
}

export async function enroll(root,rotate=false) {
  requireDoor(settingsFor(root).port!==null,'Use renew and accept to replace remote credentials.');
  const {config,ca}=configuration(root);
  const codePath=join(root,'setup.code'), path=join(root,'board.secret'), tmp=path+'.new';
  const code=readLocal(codePath,64,{secret:true}).toString('latin1').trim();
  requireDoor(validLease(code),'Invalid one-time setup code.');
  if (rotate) readLocal(path,64,{secret:true});
  else {
    let exists=true;
    try { lstatSync(path); } catch (err) { if (err.code!=='ENOENT') throw err; exists=false; }
    requireDoor(!exists,'Board already enrolled. Use rotate to replace the credential.');
  }
  // Reserve the destination before consuming the one-shot code. Never put
  // credentials in a command, on the display, or in the BBS working folder.
  writeFileSync(tmp,'',{flag:'wx',mode:0o600});
  const client=connectBoard({port:config.port,ca});
  let stored=false;
  try {
    const result=await client.call('enroll',{code});
    shape(result,['board','credential']);
    requireDoor(result.board===config.board && validLease(result.credential),'Setup code did not match this board.');
    writeFileSync(tmp,result.credential,{flush:true});
    stored=true;
    renameSync(tmp,path);
    unlinkSync(codePath);
  } finally {
    client.close();
    if (!stored) unlinkSync(tmp);
  }
}

// Read only the operator's launch settings, never values from the drop.
export function launchDestination(config,env) {
  const route=env.DCC_DESTINATION ?? config.destination;
  requireDoor(route===undefined || validDestination(route),'Check the DCC launch destination.');
  return route;
}

export async function hello(client,grant='play') {
  const info=await client.call('hello');
  requireDoor(info?.version===1 && integer(info.ttl,500) && Array.isArray(info.capabilities) &&
    info.capabilities.includes(grant),'Incompatible service or missing board grant.');
  return info;
}

// Only publish aggregate integers. Never interpolate free text from a service
// reply, disclose account bindings, or fall back to a local game.
export async function bulletin(client) {
  await hello(client,'summary');
  const stats=await client.call('summary');
  if (stats===null) return 'Dungeon Caller Crawl   |   Between seasons\r\n';
  const {season,alive,playing}=stats;
  requireDoor(integer(season,1) && integer(alive) && integer(playing,0,alive),'Invalid game summary.');
  return 'Dungeon Caller Crawl   |   Season '+season+'   |   '+alive+' alive   |   '+playing+' playing\r\n';
}

