// Wire version 1. No server, storage or terminal dependencies.
export const version = 1;
export const requestLimit = 4096;
export const responseLimit = 2 * 1024 * 1024;
export class Invalid extends Error {}
export function check(ok) { if (!ok) throw new Invalid('invalid'); }
export const integer = (value,lo=0,hi=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value>=lo && value<=hi;
const glyph = c => typeof c==='string' && /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]$/u.test(c);
const opaque = s => typeof s==='string' && /^[A-Za-z0-9_-]{16,96}$/.test(s);
export const validLease = s => opaque(s) && s.length===43;
export const handle = s => typeof s==='string' && /^[a-z0-9][a-z0-9_-]{1,15}$/i.test(s);
export function shape(obj, fields) {
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===fields.length && fields.every(k=>Object.hasOwn(obj,k)));
}
export const minCols=40,minRows=14;
export function size({cols,rows}) {
  check(integer(cols,minCols,300) && integer(rows,minRows,120));
}
export function key(k) {
  check(k && typeof k.name==='string');
  if (k.name==='char') {
    shape(k,['name','ch']);
    check(glyph(k.ch));
  } else {
    shape(k,['name']);
    check(/^(up|down|left|right|home|end|enter|escape|backspace|tab|pageup|pagedown|delete|insert|f[1-9]|f10)$/.test(k.name));
  }
  return k;
}
export function pointer(event) {
  shape(event,['kind','revision','action','button','row','col','ctrl','alt','shift','deltaRows']);
  check(event.kind==='pointer' && integer(event.revision,1));
  check(integer(event.row,0,119) && integer(event.col,0,299));
  for (const modifier of ['shift','ctrl','alt']) check(typeof event[modifier]==='boolean');
  if (event.action==='wheel') check(event.button===null && [-1,1].includes(event.deltaRows));
  else check(['press','release'].includes(event.action) && event.button===0 && event.deltaRows===0);
  return event;
}
// Board shortcuts select a released audience view. They never carry a URL,
// player command, credentials or a directory query.
export function validDestination(value) {
  if (value==='/dcc/spectate' || value==='/dcc/ratings') return true;
  if (typeof value!=='string' || !value.startsWith('/dcc/spectate/')) return false;
  const id=value.slice('/dcc/spectate/'.length);
  return integer(Number(id),1) && String(Number(id))===id;
}
// Only the operations used by the BBS door are permitted.
const schema = new Map(Object.entries({
  hello:[], enroll:['code'], join:['subject','handle','cols','rows'],
  input:['lease','seq','base'], resize:['lease','seq','base','cols','rows'],
  sync:['lease','base'], resume:['lease','subject'], leave:['lease'],
  summary:[], report:['kind'], unlink:['lease'], linkStart:['lease'], linkAccept:['lease','code'],
}));
export function validate(msg) {
  check(msg?.v===version && schema.has(msg.op));
  const display=msg.op==='join' && Object.hasOwn(msg,'display');
  if (display) {
    const d=msg.display;
    const reduced=Object.hasOwn(d??{},'reducedMotion');
    shape(d,['encoding','color','maxFPS',...(reduced?['reducedMotion']:[])]);
    check(['cp437','utf8'].includes(d.encoding) && [16,256,'truecolor'].includes(d.color) &&
      integer(d.maxFPS,1,60) && (!reduced || d.reducedMotion===true));
  }
  const linked=msg.op==='join' && Object.hasOwn(msg,'destination');
  if (linked) check(validDestination(msg.destination));
  const attempt=msg.op==='resume' && Object.hasOwn(msg,'attempt');
  const mouse=msg.op==='join' && Object.hasOwn(msg,'mouse');
  if (mouse) check(msg.mouse===true);
  const event=msg.op==='input' ? [Object.hasOwn(msg,'key')?'key':'pointer'] : [];
  shape(msg,['v','op',...schema.get(msg.op),...event,...(mouse?['mouse']:[]),...(attempt?['attempt']:[]),...(display?['display']:[]),...(linked?['destination']:[])]);
  if (attempt) check(validLease(msg.attempt));
  if ('cols' in msg) size(msg);
  if ('subject' in msg) check(opaque(msg.subject));
  if ('handle' in msg) check(handle(msg.handle));
  if ('lease' in msg) check(validLease(msg.lease));
  if (msg.op==='report') check(['bulletin','scores','local','news','online','season','deaths','ticker','boards'].includes(msg.kind));
  if ('code' in msg) check(msg.op==='linkAccept' ? opaque(msg.code) && msg.code.length===24 : validLease(msg.code));
  if ('base' in msg) check(integer(msg.base));
  if ('seq' in msg) check(integer(msg.seq,1));
  if ('key' in msg) key(msg.key);
  if ('pointer' in msg) pointer(msg.pointer);
  return msg;
}

const color = n=>integer(n,-1,255) || integer(n,0x1000000,0x1ffffff);
export function decodeFrame(frame,previous,width) {
  const clickable=Object.hasOwn(frame??{},'pointerRevision');
  shape(frame,['cols','rows','revision','base','cursor','cells',...(clickable?['pointerRevision']:[])]);
  if (clickable) check(integer(frame.pointerRevision,1));
  size(frame);
  const {cols,rows,revision,base,cursor,cells}=frame, n=cols*rows;
  check(integer(revision,1) && integer(base) && (!base ||
    (base===previous?.revision && previous.cols===cols && previous.rows===rows && revision>=base)));
  shape(cursor,['x','y','visible']);
  check(integer(cursor.x,0,cols-1) && integer(cursor.y,0,rows-1) && typeof cursor.visible==='boolean');
  check(Array.isArray(cells) && cells.length<=n && (base || cells.length===n));
  const ch=base?previous.ch.slice():new Array(n), fg=base?previous.fg.slice():new Int32Array(n);
  const bg=base?previous.bg.slice():new Int32Array(n), at=base?previous.at.slice():new Uint8Array(n);
  let last=-1;
  for (const cell of cells) {
    check(Array.isArray(cell) && cell.length===5);
    const [i,c,f,b,a]=cell;
    check(integer(i,last+1,n-1) && (c==='' || (glyph(c)&&width(c)>0)) && color(f) && color(b) && integer(a,0,63));
    ch[i]=c; fg[i]=f; bg[i]=b; at[i]=a; last=i;
  }
  // Consume the continuation with its glyph. TAF 1.0.0 reports width('') as 2.
  for (let i=0;i<n;i++) {
    check(ch[i]!=='');
    if (width(ch[i])===2) {
      check(i%cols<cols-1 && ch[i+1]==='');
      i++;
    }
  }
  return {revision,cols,rows,cursor:{...cursor},ch,fg,bg,at,
    ...(clickable?{pointerRevision:frame.pointerRevision}:{})};
}
