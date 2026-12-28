import {createInterface} from 'node:readline/promises';
import {resolve,join} from 'node:path';
import {init,requestInvite} from './board.js';
import {profiles,number,requireDoor} from './drop.js';
import {checkLauncher,setup} from './setup.js';
export async function wizard(folder){
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try {
    const ask=async q=>(await rl.question(q+' ')).trim();
    const root=resolve(folder);
    const profile=await ask('Board ('+Object.keys(profiles).join(', ')+')?');
    requireDoor(Object.hasOwn(profiles,profile),'Unknown board.');
    const board=await ask('Public board ID?');
    const node=number(await ask('Node number?'),65535);
    const file=resolve(await ask('Full path to '+profiles[profile][1]+'?'));
    const transport=profiles[profile][2];
    const port=transport==='dos'?number(await ask('FOSSIL COM port (1-9, default 1)?') || '1',9):1;
    checkLauncher(file,transport,port);
    init(root,profile,board,null);
    setup(root,file,node,join(root,'launch'),transport,port);
    const digest=requestInvite(root,join(root,'request.json'));
    console.log('Upload only request.json. Verify SHA-256 with the owner: '+digest+'\nAfter approval run accept, then doctor. Read launch/SETUP.TXT.');
  } finally {rl.close();}
}
