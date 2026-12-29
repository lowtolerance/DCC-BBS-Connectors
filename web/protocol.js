// Wire version 1. No server, storage or terminal dependencies.
export const version = 1;
export const requestLimit = 4096;
export const responseLimit = 2 * 1024 * 1024;
export class Invalid extends Error {}
export function check(ok) { if (!ok) throw new Invalid('invalid'); }
export const integer = (value,lo=0,hi=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value>=lo && value<=hi;
const glyph = c => typeof c==='string' && /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]$/u.test(c);
const bounded = (s,n) => typeof s==='string' && s.length<=n && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s);
const opaque = s => typeof s==='string' && /^[A-Za-z0-9_-]{16,96}$/.test(s);
export const validLease = s => opaque(s) && s.length===43;
export const handle = s => typeof s==='string' && /^[a-z0-9][a-z0-9_-]{1,15}$/i.test(s);
// Compact labels and the native Nightline display name followed by #season.
export function validLeagueLabel(label) {
  if (!bounded(label,64)) return false;
  if (/^[\w.-]{1,64}$/.test(label)) return true;
  const match=/^(.+)#([1-9][0-9]{0,15})$/u.exec(label);
  return !!match && match[1].trim()===match[1] && match[1].length<=24 && integer(Number(match[2]),1);
}
export function shape(obj, fields) {
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===fields.length && fields.every(k=>Object.hasOwn(obj,k)));
}
export const minCols=40, minRows=14;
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
// Normalized virtual cells only. Terminal reporting and byte decoding belong
// to the board. The current lease's viewport is checked again on delivery.
function pointer(p) {
  shape(p,['kind','revision','col','row','action','button','deltaRows','shift','alt','ctrl']);
  check(p.kind==='pointer' && integer(p.revision,1) && integer(p.col,0,299) && integer(p.row,0,119));
  check(typeof p.shift==='boolean' && typeof p.alt==='boolean' && typeof p.ctrl==='boolean');
  if (p.action==='wheel') check(p.button===null && (p.deltaRows===-1 || p.deltaRows===1));
  else check((p.action==='press' || p.action==='release') && p.button===0 && p.deltaRows===0);
}
const schema = new Map(Object.entries({
  hello:[], enroll:['code'], join:['subject','handle','cols','rows'],
  input:['lease','seq','base'], resize:['lease','seq','base','cols','rows'],
  sync:['lease','base'], resume:['lease','subject'], leave:['lease'], spectator:['lease'],
  events:['after','limit'], summary:[], report:['kind'], unlink:['lease'], linkStart:['lease'], linkAccept:['lease','code'], history:[], standings:[], usage:[],
  broadcast:['id','season','line'], league:['id','season','label'],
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
  const attempt=msg.op==='resume' && Object.hasOwn(msg,'attempt');
  const mouse=msg.op==='join' && Object.hasOwn(msg,'mouse');
  const fields=['v','op',...schema.get(msg.op)];
  if (msg.op==='join' && Object.hasOwn(msg,'destination')) {
    const route=typeof msg.destination==='string' &&
      /^\/dcc\/(?:ratings|spectate(?:\/([1-9]\d{0,15}))?)$/.exec(msg.destination);
    check(route && (!route[1] || integer(Number(route[1]),1)));
    fields.push('destination');
  }
  if (attempt) fields.push('attempt');
  if (mouse) fields.push('mouse');
  if (display) fields.push('display');
  if (msg.op==='input') fields.push(Object.hasOwn(msg,'pointer') ? 'pointer' : 'key');
  shape(msg,fields);
  if (msg.op==='events') {
    shape(msg.after,['at','id']);
    check(integer(msg.after.at) && integer(msg.after.id) && integer(msg.limit,1,100));
  }
  if (attempt) check(validLease(msg.attempt));
  if (mouse) check(msg.mouse===true);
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
  if ('id' in msg) check(opaque(msg.id) && integer(msg.season,1));
  if ('line' in msg) check(bounded(msg.line,60) && msg.line.trim()===msg.line &&
    !/(https?|www\.|\w\.\w|\d{5}|password|log in|login|click|download|sysop|admin|type |press |send |call me)/i.test(msg.line) && /^[A-Za-z0-9 .,!?'"()\-:]{8,60}$/.test(msg.line));
  if ('label' in msg) check(validLeagueLabel(msg.label));
  return msg;
}

// Build a detached update. Only one prior transmitted grid is needed per lease.
export function encodeFrame(image,revision,prior,base) {
  const {cols,rows,ch,fg,bg,at,cursor}=image;
  const delta = !!(base && prior && prior.revision===base && prior.image.cols===cols && prior.image.rows===rows);
  const cells=[];
  const prev=prior?.image;
  for (let i=0;i<cols*rows;i++) {
    if (delta && prev.ch[i]===ch[i] && prev.fg[i]===fg[i] && prev.bg[i]===bg[i] && prev.at[i]===at[i]) continue;
    cells.push([i,ch[i],fg[i],bg[i],at[i]]);
  }
  const frame={cols,rows,revision,base:delta?base:0,cursor:{...cursor},cells};
  if (Object.hasOwn(image,'pointerRevision')) {
    check(integer(image.pointerRevision,1));
    frame.pointerRevision=image.pointerRevision;
  }
  return frame;
}
const color = n=>integer(n,-1,255) || integer(n,0x1000000,0x1ffffff);
export function decodeFrame(frame,previous,width) {
  const hasPointer=Object.hasOwn(frame??{},'pointerRevision');
  shape(frame,['cols','rows','revision','base','cursor','cells',...(hasPointer?['pointerRevision']:[])]);
  if (hasPointer) check(integer(frame.pointerRevision,1));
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
  // A delta can retire a hit map without changing a single cell.
  const image={revision,cols,rows,cursor:{...cursor},ch,fg,bg,at};
  if (hasPointer) image.pointerRevision=frame.pointerRevision;
  return image;
}
