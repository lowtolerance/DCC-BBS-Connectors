// Public Node.js entry point. Credentials and the lease stay inside the paired
// BBS process. Use the same identity and ordered session as a drop-file launch.
import { getReport as fetchReleased, subscribe as changes } from './reports.js';
import { EventEmitter } from 'node:events';
import { clientFor, configuration } from './board.js';
import { playerFor } from './drop.js';
import { play, supportsSize } from './session.js';
import { check, handle, integer, key, pointer, size, validate } from './wire/protocol.js';

export function connect({root,userId,alias,timeRemaining,columns,rows,display,mouse=false,destination,signal}) {
  check(integer(userId,1,9999999999) && integer(timeRemaining,1,86400));
  check(typeof mouse==='boolean' && (signal===undefined || signal instanceof AbortSignal));
  const settings=configuration(root);
  const {config,secret}=settings;
  columns??=config.cols;
  rows??=config.rows;
  size({cols:columns,rows});
  const id={id:userId,alias:config.alias && handle(alias)?alias:null,cols:columns,rows};
  const player=playerFor(id,config,secret);
  const utf8=config.encoding==='utf8';
  const profile=display===undefined ? {
    encoding:config.encoding,color:config.color??(utf8?'truecolor':16),maxFPS:config.maxFPS??(utf8?60:5),
    ...(config.reducedMotion?{reducedMotion:true}:{}),
  } : structuredClone(display);
  destination??=config.destination;
  validate({v:1,op:'join',...player,display:profile,...(destination===undefined?{}:{destination})});

  const deadline=performance.now()+1000*Math.min(config.maxMinutes*60,timeRemaining);
  const events=new EventEmitter();
  let queue=[], closed=false, caps, wake, token, ready=false, command;
  const active=()=>!closed && !signal?.aborted && performance.now()<deadline;
  function close() {
    closed=true;
    queue.length=0;
    command?.reject(new Error('Account operation interrupted'));
    command=undefined;
    wake?.();
  }
  function enqueue(event) {
    if (!active()) return false;
    if (queue.length>=256) {
      close();
      return false;
    }
    queue.push(event);
    wake?.();
    return true;
  }
  const io={
    mouse,display:profile,active,
    get cols() {return columns;},
    get rows() {return rows;},
    negotiated(value) {
      caps=value;
      events.emit('capabilities',caps);
    },
    paint(image,full) {
      ready=true;
      token=image.pointerRevision;
      // A renderer can mutate its copy without corrupting subsequent deltas.
      events.emit('frame',structuredClone(image),full);
    },
    async next(ms) {
      if (!queue.length && active()) await new Promise(resolve=>{
        const timer=setTimeout(done,Math.min(ms,Math.max(0,deadline-performance.now())));
        function done() {clearTimeout(timer);wake=undefined;resolve();}
        wake=done;
      });
      return queue.shift();
    },
  };
  function input(event) {
    if (!active()) return false;
    const copy={...event};
    if (copy.kind==='pointer') {
      pointer(copy);
      if (!caps?.mouse || copy.revision!==token || copy.col>=columns || copy.row>=rows) return false;
    } else key(copy);
    return enqueue(copy);
  }
  function resize(width,height) {
    if (!active()) return false;
    size({cols:width,rows:height});
    if (caps && !supportsSize(caps,width,height)) return false;
    if (columns!==width || rows!==height) {
      columns=width;
      rows=height;
      token=undefined;
      queue=queue.filter(event=>event.kind!=='pointer');
      wake?.();
    }
    return true;
  }
  async function account(op,code) {
    check(ready && caps.linking && active() && !command);
    if (op==='linkAccept') check(typeof code==='string' && /^[A-Za-z0-9_-]{24}$/.test(code));
    const pending=Promise.withResolvers();
    command=pending;
    const resolve=result=>{
      command=undefined;
      if (op!=='linkStart') close();
      pending.resolve(result);
    };
    if (!enqueue({kind:'account',op,code,resolve})) close();
    return pending.promise;
  }

  const client=clientFor(settings);
  signal?.addEventListener('abort',close,{once:true});
  const done=play(client,io,player,destination).finally(()=>{
    close();
    signal?.removeEventListener('abort',close);
    events.removeAllListeners();
    client.close();
  });
  const session=Object.freeze({
    get capabilities(){return caps;},
    on(type,listener){ events.on(type,listener); return session; },
    off(type,listener){ events.off(type,listener); return session; },
    done,input,resize,close,
    linkStart:()=>account('linkStart'),
    linkAccept:code=>account('linkAccept',code),
    unlink:()=>account('unlink'),
  });
  return session;
}

export { renderReport } from './reports.js';

export async function getReport(root,kind) {
  const client=clientFor(configuration(root));
  try { return await fetchReleased(client,kind); }
  finally { client.close(); }
}

export async function* subscribe(root,kind='news',options={}) {
  const client=clientFor(configuration(root));
  try { yield* changes(client,kind,options); }
  finally { client.close(); }
}
