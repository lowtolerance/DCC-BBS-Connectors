// Turn raw terminal input into key events: {name, ch?, ctrl?, shift?}

// SyncTERM's ANSI key map uses single CSI finals for these navigation keys.
// Do not apply these aliases to SS3 or parameterized sequences.
const SYNCTERM = { V:'pageup', U:'pagedown', K:'end', '@':'insert' };
const CSI = {
  Z: 'backtab', A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end',
  '1~': 'home', '2~': 'insert', '3~': 'delete', '4~': 'end', '5~': 'pageup', '6~': 'pagedown',
  '7~': 'home', '8~': 'end',
  // function keys: ESC O P..S (xterm, VT100) and ESC [ 11~..24~ (linux console, PuTTY, SyncTERM)
  P: 'f1', Q: 'f2', R: 'f3', S: 'f4',
  '11~': 'f1', '12~': 'f2', '13~': 'f3', '14~': 'f4', '15~': 'f5', '17~': 'f6', '18~': 'f7', '19~': 'f8', '20~': 'f9', '21~': 'f10',
  '23~': 'f11', '24~': 'f12',
};

// Keys that extend a selection. Report only Shift, so a control that ignores
// modifiers keeps moving on Ctrl+Right and similar combinations.
export const shiftable = new Set(['up','down','left','right','home','end']);

export function parseKeys(str) {
  const keys = [];
  let i = 0;
  while (i < str.length) {
    const c = str[i];
    const code = c.charCodeAt(0);

    if (c === '\x1b') {
      const next = str[i + 1];
      if (next === '[' || next === 'O') {
        // read params + final byte
        let j = i + 2;
        while (j < str.length && /[0-9;]/.test(str[j])) j++;
        if (j < str.length && str[j] === '~') j++;
        else if (j < str.length) j++;
        const body = str.slice(i + 2, j);
        const name = (next === '[' && SYNCTERM[body]) || CSI[body] || CSI[body.replace(/^1;\d+/, '')];
        const modifier = /^1;(\d+)[A-Z]$/.exec(body);
        const shift = modifier && shiftable.has(name) && (Number(modifier[1])-1) & 1;
        keys.push(name ? (shift ? { name, shift:true } : { name }) : { name: 'unknown', seq: str.slice(i, j) });
        i = j;
        continue;
      }
      keys.push({ name: 'escape' });
      i++;
      continue;
    }
    if (c === '\r') {
      keys.push({ name: 'enter' });
      i++;
      if (str[i] === '\n' || str[i] === '\0') i++; // CR LF / CR NUL (telnet)
      continue;
    }
    if (c === '\n') { keys.push({ name: 'enter' }); i++; continue; }
    if (c === '\x7f' || c === '\b') { keys.push({ name: 'backspace' }); i++; continue; }
    if (c === '\t') { keys.push({ name: 'tab' }); i++; continue; }
    if (code > 0 && code < 27) {
      keys.push({ name: String.fromCharCode(code + 96), ctrl: true });
      i++;
      continue;
    }
    if (code < 32) { i++; continue; }
    const cp = str.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    keys.push({ name: 'char', ch });
    i += ch.length;
  }
  return keys;
}
