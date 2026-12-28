import { existsSync, mkdirSync, writeFileSync, copyFileSync, constants } from 'node:fs';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profiles, requireDoor, formatOf } from './drop.js';
import { settingsFor } from './board.js';

import { isSea } from 'node:sea';
const here=isSea()?dirname(process.execPath):dirname(fileURLToPath(import.meta.url ?? new URL("file:///dcc.mjs")));
const windows=process.platform==='win32';
const quote=s=>{
  requireDoor(!/[\r\n\0]/.test(s),'Invalid launcher path.');
  if (!windows) return "'"+s.replaceAll("'","'\\''")+"'";
  requireDoor(!/[%!"^]/.test(s),'Avoid CMD expansion characters in launcher paths.');
  return '"'+s+'"';
};

export function checkLauncher(file,transport,port) {
  const format=formatOf(file);
  requireDoor(['stdio','socket','dos'].includes(transport),'Use stdio, socket or dos.');
  requireDoor(transport!=='socket' || format==='DOOR32.SYS','Socket handoff requires DOOR32.SYS.');
  requireDoor(transport!=='dos' || !['DOOR32.SYS','BBSDEV.DRP'].includes(format),'DOS mode requires a serial drop file.');
  requireDoor(transport!=='dos' || (Number.isInteger(port) && port>=1 && port<=9),'Use FOSSIL COM1 to COM9.');
  return format;
}

// Build scripts in a NEW directory only. No BBS menus, caller files or
// live settings are edited. Generate on the host that will run the door.
export function setup(root,file,node,out,transport,port=1) {
  const config=settingsFor(root);
  const [name,preferred,normal]=profiles[config.profile];
  transport??=normal;
  const format=checkLauncher(file,transport,port);
  const win=windows && transport==='socket';
  const args=win?[join(here,'DCCWIN.EXE'),process.execPath,root,file,String(node)]:
    [process.execPath,...(isSea()?[]:[join(here,'dcc.mjs')]),transport==='dos'?'watch':'play',root,file,String(node)];
  if (!win && transport!=='dos') args.push(transport);
  const command=args.map(quote).join(' ');
  mkdirSync(out,{mode:0o700});
  const save=(name,text,mode=0o600)=>writeFileSync(join(out,name),text,{flag:'wx',mode});
  const script=(transport==='dos'?'WATCH':'PLAY')+(windows?'.CMD':'.sh');
  save(script,windows?'@echo off\r\nsetlocal DisableDelayedExpansion\r\n'+command+'\r\n':
    '#!/bin/sh\nexec '+command+'\n',0o700);
  const notes=[name+'   |   node '+node+'   |   '+format+'   |   '+transport,'',
    'Use the authenticated door menu. Write a fresh '+basename(file)+' for this node.',
    'The selected host path is '+resolve(file)+'.',
    'Run the launcher as the account that owns the private settings directory.'];
  if (format!==preferred) notes.push('You selected an alternative to the '+preferred+' preset.');
  if (format==='DORINFO') notes.push('The board must also write DCC.ID with the stable account number on every launch.');
  if (format==='CALLINFO.BBS') notes.push('Use Wildcat! format with the permanent numeric user ID on line 8.',
    'Short variants omit the node. Reserve a separate directory for every node.');
  if (format==='SFDOORS.DAT') notes.push('Use SpitFire format with the account number on line 1 and node on line 24.');
  if (format==='BBSDEV.DRP') notes.push('Select ANSI, stdio and '+(config.encoding==='utf8'?'UTF-8':'IBM437')+' in the BBS door configuration.');
  if (['CALLINFO.BBS','SFDOORS.DAT'].includes(format)) notes.push(
    'Keep this drop private and disable password export. DCC ignores the name and password fields.',
    'Only use permanent account numbers that cannot be reassigned.');
  if (transport==='dos') {
    const com=join(here,'DCC.COM');
    if (existsSync(com)) copyFileSync(com,join(out,'DCC.COM'),constants.COPYFILE_EXCL);
    save('PLAY.BAT','@echo off\r\nif not exist '+basename(file)+' goto end\r\nDCC.COM '+port+'\r\n:end\r\n');
    notes.push('Run '+script+' once on the modern host and leave it running.',
      'Copy only PLAY.BAT and DCC.COM to the DOS node directory.',
      'Run PLAY.BAT in that directory as the door. COM'+port+' must match the active FOSSIL port.');
  } else if (transport==='socket') {
    notes.push('Enable DOOR32 mode 2 and pass the connected socket to the external process.',
      'Use this direct external command, preserving the socket at launch.',command);
  } else notes.push('Run '+script+' as a redirected binary stdio door. The BBS must handle Telnet itself.');
  save('SETUP.TXT',notes.join('\r\n')+'\r\n');
}

