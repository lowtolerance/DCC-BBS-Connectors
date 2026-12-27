import { StringDecoder } from 'node:string_decoder';
import { decodeCP437 } from './cp437.js';
import { parseKeys } from './input.js';

const ESC = '\x1b';
const MAX_SEQUENCE = 32;

// Keep framing state per connection. parseKeys remains the single mapping for
// complete sequences, including the legacy control and function key bindings.
export function createKeyDecoder(emit, { encoding = 'utf8', escapeMs = 50, clock = globalThis } = {}) {
  if (!['utf8','cp437'].includes(encoding)) throw new TypeError('Unsupported terminal encoding');
  if (!Number.isInteger(escapeMs) || escapeMs < 1 || escapeMs > 1000) throw new RangeError('Invalid Escape delay');
  let decoder, high, afterCR, sequence, overflow, timer;

  function reset() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    decoder = new StringDecoder('utf8');
    high = sequence = '';
    afterCR = overflow = false;
  }
  reset();

  function complete() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    const key = overflow ? { name:'unknown', seq:sequence } : parseKeys(sequence)[0];
    sequence = '';
    overflow = false;
    emit(key);
  }

  function write(data) {
    let text = typeof data === 'string' ? data :
      encoding === 'cp437' ? decodeCP437(data) : decoder.write(data);
    if (!text) return;
    text = high + text;
    high = '';
    // A text transport may split a UTF-16 pair. Byte transports use StringDecoder.
    if (/[\uD800-\uDBFF]$/.test(text)) {
      high = text.slice(-1);
      text = text.slice(0,-1);
    }

    let plain = '';
    const flush = () => {
      if (!plain) return;
      for (const key of parseKeys(plain)) emit(key);
      plain = '';
    };
    for (const ch of text) {
      if (afterCR) {
        afterCR = false;
        if (ch === '\n' || ch === '\0') continue;
      }
      if (sequence === ESC && ch !== '[' && ch !== 'O') complete();
      if (sequence) {
        const prefix = sequence === ESC;
        if (sequence.length + ch.length <= MAX_SEQUENCE) sequence += ch;
        else overflow = true;
        // Even after overflow, consume the parameter tail through its final byte.
        if (!prefix && !/[0-9;]/.test(ch)) complete();
      } else if (ch === ESC) {
        flush();
        sequence = ESC;
        // Never extend the deadline as more parameter bytes trickle in.
        timer = clock.setTimeout(complete, escapeMs);
      } else {
        plain += ch;
        afterCR = ch === '\r';
      }
    }
    flush();
  }

  // Drop partial text on disconnect or a switch to raw/binary mode.
  return { write, reset, expireEscape() { if (sequence===ESC) complete(); } };
}
