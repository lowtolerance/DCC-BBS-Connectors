const ST = '\x1b\\';

// Application Program Command. The body is printable ASCII only, so a value
// can never close the string early and continue as terminal output.
export function apc(body) {
  if (typeof body !== 'string' || !body || !/^[ -~]+$/.test(body)) throw TypeError('Invalid APC body');
  return '\x1b_' + body + ST;
}

export const syncterm = body => apc('SyncTERM:' + body);

const LIMIT = 4096;
// Replies we can name after an introducer. Anything else that starts like Alt+_
// or Alt+P has a short deadline to distinguish typing from a reply.
const KNOWN = ['\x1b_G', '\x1b_SyncTERM:', '\x1bP>|', '\x1bP1$r', '\x1bP0$r'];
const STRING = /^\x1b(?:[_P][^\x1b]*\x1b\\|\][^\x07\x1b]*(?:\x07|\x1b\\))/;
const CSI = /^\x1b\[[0-?]*[ -/]*[@-~]/;
// SyncTERM state reports share no form with a key, even when they arrive late.
const REPORT = /^\x1b\[=[\d;]*n$/;
const PARTIAL_CSI = /^\x1b\[[0-?]*[ -/]*$/;
const OPEN = '\x1b[200~', CLOSE = '\x1b[201~';

// One framing pass for every terminal protocol on a session. Complete CSI and
// string replies are offered to `consume`. Unclaimed strings are dropped, since
// a keyboard cannot produce them. Unclaimed CSI continues to the key decoder.
//
// Latin-1 is a reversible byte mapping. 8-bit C1 introducers are ignored on
// purpose: those bytes are letters in CP437 and continuation bytes in UTF-8.
export function controlStrings({consume, output, waiting = () => false, clock = globalThis}) {
  let pending = '', paste = false, discard = false, timer, binary = true;

  function cancel() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  }
  function emit(text, expired=false) {
    // A held prefix can make an otherwise legal transport packet exceed the
    // event decoder's input limit.
    while (text.length>65536) {
      const part=text.slice(0,65536);
      output(binary ? Buffer.from(part,'latin1') : part);
      text=text.slice(65536);
    }
    if (text) output(binary ? Buffer.from(text, 'latin1') : text, expired);
  }
  function flush() {
    cancel();
    const text = discard ? '' : pending;
    pending = '';
    discard = false;
    // Never type the start of a reply we recognized.
    if (!KNOWN.some(prefix => text.startsWith(prefix))) emit(text,true);
  }
  function hold(text, ms) {
    pending = text;
    timer = clock.setTimeout(flush, ms);
  }

  function input(data) {
    const bytes = typeof data !== 'string';
    if (pending && bytes !== binary) flush();
    // Ordinary typing takes this path without a copy.
    if (!pending && !discard && !paste &&
        (bytes ? !data.includes(0x1b) : !data.includes('\x1b'))) return output(data);
    binary = bytes;
    cancel();
    let text = pending + (bytes ? Buffer.from(data).toString('latin1') : data);
    pending = '';
    if (discard) {
      const end = text.indexOf(ST);
      if (end < 0) {
        discard = true;
        // Keep a split terminator without retaining the oversized body.
        return hold(text.endsWith('\x1b') ? '\x1b' : '', 1000);
      }
      text = text.slice(end + ST.length);
      discard = false;
    }
    let from = 0, at = 0, out = '';
    while ((at = text.indexOf('\x1b', at)) >= 0) {
      const rest = text.slice(at, at + LIMIT);
      if (paste) {
        if (rest.startsWith(CLOSE)) { paste = false; at += CLOSE.length; }
        else if (CLOSE.startsWith(rest)) {
          emit(out + text.slice(from, at));
          return hold(rest, 60);
        } else at++;
        continue;
      }
      if (rest.startsWith(OPEN)) { paste = true; at += OPEN.length; continue; }
      const string = STRING.exec(rest)?.[0];
      const seq = string ?? CSI.exec(rest)?.[0];
      if (seq) {
        if (consume(seq) || string || REPORT.test(seq)) {
          out += text.slice(from, at);
          from = at + seq.length;
        }
        at += seq.length;
        continue;
      }
      const known = KNOWN.some(prefix => rest.startsWith(prefix));
      const apcPrefix=/^\x1b_[^\x1b]*\x1b?$/.test(rest);
      if ((known || apcPrefix) && rest.length === LIMIT) {
        emit(out + text.slice(from, at));
        const end = text.indexOf(ST, at);
        if (end >= 0) return input(binary ? Buffer.from(text.slice(end + ST.length), 'latin1') : text.slice(end + ST.length));
        discard = true;
        return hold(text.endsWith('\x1b') ? '\x1b' : '', 1000);
      }
      // A known reply may span packets. Hold short fragments even while idle and
      // bound ambiguous Escape and Alt prefixes separately.
      const partial = known || apcPrefix || OPEN.startsWith(rest) || /^\x1b\[=[0-9;]*$/.test(rest) ||
        (waiting() && PARTIAL_CSI.test(rest)) ||
        KNOWN.some(prefix => prefix.startsWith(rest));
      if (partial && rest.length < LIMIT) {
        emit(out + text.slice(from, at));
        return hold(text.slice(at), known ? 1000 : waiting() ? 60 : 50);
      }
      at++;
    }
    emit(out + text.slice(from));
  }

  return {
    input, flush,
    reset() { cancel(); pending = ''; paste = discard = false; },
  };
}
