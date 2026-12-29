import { controlStrings } from './vendor/taf/term/apc.js';
import { createKeyDecoder } from './vendor/taf/term/decoder.js';
import { makeCaps } from './vendor/taf/term/caps.js';
import { Screen } from './vendor/taf/term/screen.js';
import { key } from './wire/protocol.js';

// The board already negotiated Telnet. Ignore further option traffic, handle
// split IAC/subnegotiations, and pass an escaped FF through exactly once.
export function telnetReader(read,resize) {
  let state='data', sub=[];
  return bytes=>{
    const out=[];
    for (const b of bytes) {
      switch (state) {
        case 'data':
          if (b===255) state='iac'; else out.push(b);
          break;
        case 'iac':
          state='data';
          if (b===255) out.push(b);
          else if (b===250) {state='sub';sub=[];}
          else if (b>=251 && b<=254) state='option';
          break;
        case 'option': state='data'; break;
        case 'sub':
          if (b===255) state='end';
          else if (sub.length<6) sub.push(b);
          break;
        case 'end':
          if (b===240) {
            if (sub.length===5 && sub[0]===31) resize(sub[1]*256+sub[2],sub[3]*256+sub[4]);
            state='data';
          } else {
            if (sub.length<6) sub.push(b);
            state='sub';
          }
      }
    }
    if (out.length) read(Buffer.from(out));
  };
}

export function escapeIAC(bytes) {
  if (!bytes.includes(255)) return bytes;
  const encoded=[];
  for (const b of bytes) {encoded.push(b); if (b===255) encoded.push(b);}
  return Buffer.from(encoded);
}

export const reset=Buffer.from('\x1b[0m\x1b[?25h\x1b[2J\x1b[H');

export function terminal(input,output,drop,config,{telnet=false,signal,deadline=Date.now()+drop.seconds*1000}={}) {
  // Drop-file and inherited pipe hosts already own terminal negotiation.
  // Never infer a remote caller's features from the board process environment.
  const modern=config.encoding==='utf8';
  const caps=makeCaps(modern?'modern':'ansi',{color:config.color ?? (modern?'truecolor':16)});
  const display=Object.freeze({encoding:caps.encoding,color:caps.color,
    maxFPS:config.maxFPS ?? (modern?60:5),...(config.reducedMotion?{reducedMotion:true}:{})});
  const screen=new Screen(drop.cols,drop.rows);
  const keys=[];
  let wait,closed=false,cols=drop.cols,rows=drop.rows;
  // The classic drop file may be 80x25 even when the live caller can rotate.
  // Hold the last valid grid through a temporary, undersized NAWS report.
  let colRange=[40,300],rowRange=[14,120];
  const wake=()=>wait?.();
  const stop=()=>{closed=true; wake();};
  const resize=(w,h)=>{
    if (!w || !h) return;
    const width=Math.min(config.cols??300,colRange[1],w);
    const height=Math.min(config.rows??120,rowRange[1],h);
    if (width<colRange[0] || height<rowRange[0]) return;
    cols=width;
    rows=height;
    wake();
  };
  const escapeMs=95;
  const decoder=createKeyDecoder(k=>{
    if (k.ctrl && k.name==='c') return stop();
    if (k.ctrl || closed) return;
    try {
      const normalized=key(k.name==='char'?{name:k.name,ch:k.ch}:{name:k.name});
      // Retain a full chat line while a single ordered network action is in flight.
      // Still disconnect an overflowing caller instead of silently dropping keys.
      if (keys.length>=256) return stop();
      keys.push(normalized);
      wake();
    } catch { /* Unsupported keys never cross the wire. */ }
  },{encoding:config.encoding,escapeMs});
  // Telnet options can interrupt a reply. Strip them first, then pass only
  // keyboard bytes through. No terminal probes or client-specific grants.
  const strings=controlStrings({
    consume:()=>false,
    // Keep the existing delay for split keys on slow links. An expired ESC
    // must not start a second timeout in the decoder.
    clock:{setTimeout:(fn,ms)=>setTimeout(fn,Math.max(ms,escapeMs)),clearTimeout},
    output(data,expired) {
      if (closed) return;
      decoder.write(data);
      if (expired) decoder.expireEscape();
    },
  });
  const receive=telnet ? telnetReader(strings.input,resize) : strings.input;
  const ttySize=()=>resize(output.columns,output.rows);
  const wasRaw=input.isRaw;
  if (input.isTTY) input.setRawMode(true);
  if (output.isTTY) {output.on('resize',ttySize);ttySize();}
  input.on('error',stop).on('end',stop).on('close',stop).on('data',receive);
  input.resume();
  output.on('error',stop).on('close',stop);
  signal?.addEventListener('abort',stop);
  const active=()=>!signal?.aborted && !closed && Date.now()<deadline;
  async function send(data) {
    if (!data.length || output.destroyed || output.writableEnded) return;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{stop();reject(Error('slow terminal'));},5000);
      output.write(telnet?escapeIAC(data):data,err=>{
        clearTimeout(timer);
        if (err) reject(err); else resolve();
      });
    });
  }
  return {
    notice:lines=>send(Buffer.from('\x1b[0m\x1b[2J\x1b[H'+lines.join('\r\n')+'\r\n','ascii')),
    negotiated(info) {
      colRange=info.cols;
      rowRange=info.rows;
      // Early NAWS reports can arrive before hello. Older hosts have no compact mode.
      if (cols<colRange[0] || rows<rowRange[0]) resize(drop.cols,drop.rows);
      else resize(cols,rows);
    },
    display, active, get cols(){return cols;}, get rows(){return rows;},
    async next(ms) {
      if (!keys.length && active()) await new Promise(resolve=>{
        const timer=setTimeout(done,Math.min(ms,Math.max(0,deadline-Date.now())));
        function done() {clearTimeout(timer);wait=null;resolve();}
        wait=done;
      });
      return keys.shift();
    },
    async paint(grid,full) {
      if (screen.cols!==grid.cols || screen.rows!==grid.rows) screen.resize(grid.cols,grid.rows);
      if (full) screen.invalidate();
      screen.restore(grid);
      screen.cursor={...grid.cursor};
      await send(caps.encode(screen.render(caps)));
    },
    async close() {
      stop();
      strings.reset();
      decoder.reset();
      input.pause();
      input.off('data',receive).off('end',stop).off('close',stop);
      output.off('resize',ttySize);
      signal?.removeEventListener('abort',stop);
      if (input.isTTY && !input.destroyed) input.setRawMode(!!wasRaw);
      try { await send(reset); } catch { /* Caller already gone. */ }
      input.off('error',stop);
      output.off('close',stop).off('error',stop);
    },
  };
}

