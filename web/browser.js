import {decodeFrame,check} from './protocol.js';
import {charWidth} from '../vendor/taf/term/width.js';

const palette='000000 aa0000 00aa00 aa5500 0000aa aa00aa 00aaaa aaaaaa 555555 ff5555 55ff55 ffff55 5555ff ff55ff 55ffff ffffff'.split(' ');
function color(n,fallback) {
  if(n<0) return fallback;
  if(n<16) return '#'+palette[n];
  if(n>=256) return '#'+(n&0xffffff).toString(16).padStart(6,'0');
  if(n>=232) return 'rgb('+Array(3).fill(8+10*(n-232))+')';
  return 'rgb('+[36,6,1].map(d=>[0,95,135,175,215,255][Math.floor((n-16)/d)%6])+')';
}
export function paint(canvas,g) {
  const ctx=canvas.getContext('2d');
  canvas.width=g.cols*10;canvas.height=g.rows*20;
  ctx.textBaseline='middle';
  for(let i=0;i<g.ch.length;i++) {
    if(!g.ch[i]) continue;
    const a=g.at[i],x=i%g.cols*10,y=Math.floor(i/g.cols)*20,w=10*charWidth(g.ch[i]);
    let fg=color(g.fg[i],'#ddd'),bg=color(g.bg[i],'#000');
    if(a&32) [fg,bg]=[bg,fg];
    ctx.fillStyle=bg;ctx.fillRect(x,y,w,20);
    ctx.fillStyle=fg;ctx.globalAlpha=a&2?0.6:1;
    ctx.font=(a&4?'italic ':'')+(a&1?'bold ':'')+'16px monospace';
    ctx.fillText(g.ch[i],x,y+10,w);
    ctx.globalAlpha=1;
    if(a&8) ctx.fillRect(x,y+18,w,1);
  }
  if(g.cursor.visible) {
    ctx.fillStyle='#fff';ctx.fillRect(g.cursor.x*10,g.cursor.y*20+18,10,2);
  }
}
const keys={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Escape:'escape',
  Enter:'enter',Backspace:'backspace',Tab:'tab',Delete:'delete',Insert:'insert',Home:'home',
  End:'end',PageUp:'pageup',PageDown:'pagedown'};
export function mount(canvas,send,{onError=console.error,onExit=()=>{},refresh=false}={}) {
  const events=new AbortController(),queue=[];
  let grid,stopped=false,timer,running=false;
  const listen=(type,fn)=>canvas.addEventListener(type,fn,{signal:events.signal});
  const size=()=>({cols:Math.max(40,Math.min(300,Math.floor(canvas.clientWidth/10))),
    rows:Math.max(14,Math.min(120,Math.floor(canvas.clientHeight/20)))});
  function enqueue(msg) {
    if(stopped || queue.length>=64) return;
    queue.push(msg);
    if(!running) {clearTimeout(timer);timer=setTimeout(pump,0);}
  }
  function stop() {
    stopped=true;observer.disconnect();events.abort();clearTimeout(timer);
  }
  async function pump() {
    running=true;
    try {
      const reply=await send(queue.shift()??{op:'sync'});
      if(stopped) return;
      if(reply.done) {stop();onExit();return;}
      if(reply.frame!==null) {
        grid=decodeFrame(reply.frame,grid,charWidth);
        paint(canvas,grid);
      }
      check(grid);
      running=false;
      timer=setTimeout(pump,queue.length?0:180);
    } catch(error) {stop();onError(error);}
  }
  const key=k=>enqueue({op:'input',key:k});
  canvas.tabIndex=0;canvas.style.touchAction='none';
  listen('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing) return;
    const name=keys[e.key]??(/^F([1-9]|10)$/.test(e.key)?e.key.toLowerCase():null);
    if(!name && [...e.key].length!==1) return;
    e.preventDefault();key(name?{name}:{name:'char',ch:e.key});
  });
  for(const type of ['pointerdown','pointerup','wheel']) listen(type,e=>{
    if(type==='pointerdown') canvas.focus({preventScroll:true});
    const wheel=type==='wheel';
    if(!grid?.pointerRevision || (!wheel && (e.button!==0 || !e.isPrimary))) return;
    const r=canvas.getBoundingClientRect();
    const col=Math.floor((e.clientX-r.left)*grid.cols/r.width),row=Math.floor((e.clientY-r.top)*grid.rows/r.height);
    if(col<0||row<0||col>=grid.cols||row>=grid.rows) return;
    e.preventDefault();
    enqueue({op:'input',pointer:{kind:'pointer',revision:grid.pointerRevision,col,row,
      action:wheel?'wheel':type==='pointerdown'?'press':'release',button:wheel?null:0,
      deltaRows:wheel?(e.deltaY>0?1:-1):0,shift:e.shiftKey,alt:e.altKey,ctrl:e.ctrlKey}});
  });
  const observer=new ResizeObserver(()=>{
    const s=size();
    if(grid && (s.cols!==grid.cols||s.rows!==grid.rows)) enqueue({op:'resize',...s});
  });
  observer.observe(canvas);
  enqueue(refresh?{op:'refresh'}:{op:'join',...size()});
  return {key,leave:()=>enqueue({op:'leave'}),stop};
}
