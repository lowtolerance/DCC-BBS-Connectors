import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {bulletin} from './board.js';

// The host grants aggregate summary separately. Never export caller records.
export async function refresh(client,dir){
  const line=await bulletin(client);
  const current=join(dir,'dcc.txt');
  let previous='';
  try { previous=readFileSync(current,'utf8'); }
  catch(error){ if(error.code!=='ENOENT') throw error; }
  if(previous===line) return false;
  const put=(path,data)=>{
    const tmp=join(dir,randomUUID()+'.tmp');
    writeFileSync(tmp,data,{flag:'wx',mode:0o600});
    renameSync(tmp,path);
  };
  const season=s=>s.match(/Season (\d+)/)?.[1]??null;
  const event=!previous?'initial':season(previous)!==season(line)?'season':'activity';
  put(join(dir,'dcc-event.json'),JSON.stringify({event,season:season(line),summary:line.trim(),
    watch:'/dcc/spectate',ratings:'/dcc/ratings'})+'\n');
  put(current,line);
  return true;
}
