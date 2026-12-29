import { setTimeout as pause } from 'node:timers/promises';
import { encodeCP437 } from './vendor/taf/term/cp437.js';
import { check, integer, handle, shape } from './wire/protocol.js';
import { boardName } from './wire/network.js';
import { hello } from './board.js';

export const kinds=['bulletin','scores','local','news','online','season','deaths','ticker','boards'];
const formats=['ascii','ansi','utf8','cp437','json','html'];
function validate(kind,data) {
  check(kinds.includes(kind));
  if(data===null) return null;
  const extra=kind==='season'?[]:kind==='boards'?['standings']:
    ['news','bulletin','ticker'].includes(kind)?['leaders','fallen','standings']:['players'];
  const daily=kind==='bulletin' && Object.hasOwn(data,'daily');
  shape(data,['season','alive','playing','boards',...extra,...(daily?['daily']:[])]);
  if(daily) {
    shape(data.daily,['day','deaths','betrayals','bosses','descents']);
    check(integer(data.daily.day,1) && Object.values(data.daily).every(value=>integer(value)));
  }
  check(integer(data.season,1) && integer(data.alive) && integer(data.playing,0,data.alive) && integer(data.boards));
  for(const key of extra) {
    const rows=data[key];
    check(Array.isArray(rows) && rows.length<=25);
    for(const row of rows) {
      if(key==='standings') {
        shape(row,['board','floor','players','alive','kills']);
        check(integer(row.players,1) && integer(row.alive,0,row.players));
      } else {
        shape(row,['board','player','floor','level','kills','alive']);
        check(handle(row.player) && integer(row.level) && typeof row.alive==='boolean');
      }
      check(boardName(row.board) && integer(row.floor,1) && integer(row.kills));
    }
  }
  return data;
}

export async function getReport(client,kind) {
  check(kinds.includes(kind));
  await hello(client,'report');
  return validate(kind,await client.call('report',{kind}));
}

// Only fixed labels, bounded aliases, callsigns and unsigned counters reach
// output. Reject unexpected fields even in JSON (including account bindings).
export function renderReport(kind,data,format='ascii') {
  validate(kind,data);
  check(formats.includes(format));
  if(format==='json') return JSON.stringify({kind,data})+'\n';
  const lines=['DCC  /  '+kind.toUpperCase()];
  if(!data) lines.push('Waiting for a delayed broadcast.');
  else {
    const {season,alive,playing,boards}=data;
    lines.push('Season '+season+' | '+alive+' alive | '+playing+' playing | '+boards+' ranked boards');
    const player=r=>r.player+' @ '+r.board;
    if(data.daily) {
      const {day,deaths,betrayals,bosses,descents}=data.daily;
      lines.push('Day '+day+' recap | '+deaths+' deaths | '+betrayals+' betrayals',
        '  '+bosses+' bosses defeated | '+descents+' descents');
    }
    if(kind==='ticker') {
      lines.shift();
      if(data.leaders.length) lines.push(player(data.leaders[0])+' leads on floor '+data.leaders[0].floor);
      if(data.fallen.length) lines.push(player(data.fallen[0])+' fell');
    } else {
      for(const [key,title] of [['leaders','Leaders'],['fallen','Recent losses'],['players','Crawlers'],['standings','Board standings']]){
        if(!data[key]) continue;
        lines.push(title);
        if(!data[key].length) lines.push('  No entries');
        for(const [i,r] of data[key].entries()){
          const subject=key==='standings'?r.board+' ('+r.alive+'/'+r.players+' alive)':player(r)+' L'+r.level+(r.alive?'':' OUT');
          lines.push((i+1)+'. '+subject+' | Floor '+r.floor+' | '+r.kills+' kills');
        }
      }
    }
  }
  const separator=kind==='ticker'?' | ':'\r\n';
  if(format==='html') return '<pre class="dcc">'+lines.join(separator)+'</pre>\n';
  if(format==='ansi') lines[0]='\x1b[1;36m'+lines[0]+'\x1b[0m';
  if(format==='utf8'||format==='cp437') lines[0]='► '+lines[0];
  const text=lines.join(separator)+'\r\n';
  return format==='cp437'?Buffer.from(encodeCP437(text)):text;
}

// A slow subscriber never accumulates a backlog. Each event carries a whole
// released snapshot so reconnecting does not need an event log.
export async function* subscribe(client,kind='news',{signal,interval=5000}={}) {
  check(integer(interval,1000,3600000));
  let last;
  while(!signal?.aborted){
    const data=await getReport(client,kind);
    if(signal?.aborted) return;
    const next=JSON.stringify(data);
    if(next!==last) {
      yield {kind,event:last===undefined?'initial':JSON.parse(last)?.season!==data?.season?'season':'activity',data};
      last=next;
    }
    if(!signal?.aborted) try { await pause(interval,null,{signal}); }
    catch(error){ if(!signal?.aborted) throw error; }
  }
}
