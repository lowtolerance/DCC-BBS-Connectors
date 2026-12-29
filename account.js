import {hello} from './board.js';
import {check,integer,validLease} from './wire/protocol.js';

// Separate keyboard door. Open the lease only after confirmation.
export async function accountMenu(client,io,player) {
  const show=lines=>io.notice(['DCC / Cross-board access','',...lines]);
  async function read(){
    while(io.active()){
      const key=await io.next(1000);
      if(key) return key;
    }
    return {name:'escape'};
  }
  async function pause(lines){
    await show([...lines,'','Press a key to return.']);
    await read();
  }
  if((await hello(client)).linking!==true) return pause(['Linking is disabled on this board.']);
  await show(['1  Make a code on my home board','2  Use my code on this board','3  Revoke all visits from home','','Esc  Cancel']);
  const choice=(await read()).ch;
  if(!['1','2','3'].includes(choice)) return;
  let code='';
  if(choice==='2'){
    await show(['Enter your 24-character home code.','Input is hidden. Enter to confirm.','Esc cancels.']);
    while(io.active()){
      const key=await read();
      if(key.name==='escape') return;
      if(key.name==='enter') break;
      if(key.name==='backspace') code=code.slice(0,-1);
      if(key.name==='char' && /^[A-Za-z0-9_-]$/.test(key.ch) && code.length<24) code+=key.ch;
    }
    if(code.length!==24) return pause(['Incomplete code. No change.']);
  }
  await show(choice==='3'?['Remove all linked boards?','Your original saves will remain.','Y confirms. Other keys cancel.']:
    ['Only link boards you trust.','A linked board can play as you.','Never share a code with others.','Y confirms. Other keys cancel.']);
  if((await read()).ch?.toLowerCase()!=='y' || !io.active()) return;
  let lease,lines;
  try {
    ({lease}=await client.call('join',player));
    check(validLease(lease));
    if(!io.active()) return;
    if(choice==='1'){
      const result=await client.call('linkStart',{lease});
      check(typeof result.code==='string' && /^[A-Za-z0-9_-]{24}$/.test(result.code) && integer(result.expiresIn,1,120));
      lines=['One use within '+result.expiresIn+' seconds',result.code,'Use on your other board.'];
    } else if(choice==='2'){
      const result=await client.call('linkAccept',{lease,code});
      check(result.linked===true && result.reconnect===true);
      lease=null;
      lines=['Linked. Reopen DCC to play.'];
    } else {
      const result=await client.call('unlink',{lease});
      check(integer(result.removed));
      lease=null;
      lines=['Removed visits: '+result.removed];
    }
  } catch {
    lines=['Could not confirm. Check access','and close other DCC sessions.'];
  } finally {
    if(lease) await client.call('leave',{lease}).catch(()=>{});
  }
  if(io.active()) await pause(lines);
}
