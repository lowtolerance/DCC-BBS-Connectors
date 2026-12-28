// Import from your existing Worker. Do not expose this class directly to the internet.
import {DurableObject} from 'cloudflare:workers';
import {board} from './worker.js';

export function connect(env) {
  return board({origin:env.DCC_ORIGIN,mtls:env.DCC_TLS,credential:env.DCC_TOKEN,
    boardId:env.DCC_BOARD,identityKey:env.DCC_IDENTITY});
}

// Route only authenticated calls here. One object per permanent account.
// Keep the lease in memory. After eviction the old lease expires on the host.
export class Dungeon extends DurableObject {
  async step(id,handle,message) {
    if(this.busy) throw new Error('Concurrent request');
    this.busy=true;
    try {
      if(!this.play || (!this.active && message.op==="join")) {
        if(message.op!=='join') throw new Error('Rejoin required');
        this.play=await connect(this.env).session(id,handle);
        this.owner=id;
      } else if(this.owner!==id) throw new Error('Wrong session');
      const result=await this.play(message.op==='join' && this.active?{op:'refresh'}:message);
      this.active=!result.done;
      if(result.done) this.play=null;
      return result;
    } finally {this.busy=false;}
  }
}

// Call inside your authenticated route after checking origin, CSRF and time limits.
export function play(env,account,message) {
  const id=String(account.id);
  if(account.id==null || !id) throw new Error('Account required');
  return env.DUNGEON.get(env.DUNGEON.idFromName(id)).step(id,account.handle,message);
}

// D1 refresh is at-least-once. The unique key also handles overlapping cron runs.
// Only the fixed public fields are cached. Each caller keeps a separate read cursor.
export async function refreshEvents(env) {
  const db=env.DCC_NEWS, api=connect(env);
  let cursor=(await db.prepare('SELECT at,id FROM dcc_news ORDER BY at DESC,id DESC LIMIT 1').first())??undefined;
  for(let i=0;i<4;i++) {
    const page=await api.events(cursor,20);
    if(!page.events.length) break;
    await db.batch(page.events.map(e=>db.prepare(
      'INSERT OR IGNORE INTO dcc_news(at,id,season,kind,handle,board) VALUES(?,?,?,?,?,?)'
    ).bind(e.at,e.id,e.season,e.kind,e.handle??null,e.board??null)));
    if(!page.more) break;
    cursor=page.next;
  }
}
