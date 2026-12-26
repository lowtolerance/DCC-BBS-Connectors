import { charWidth } from './width.js';
import { measure } from './measure.js';

const utf8 = {width:'grapheme',encoding:'utf8'};

// Legacy single code points retain their existing widths. A measured lead
// can request a continuation for a symbol, keycap or regional indicator
// whose first code point alone is narrow. Reject multiple unrelated glyphs.
export function glyphWidth(ch,hasTail) {
  if (typeof ch!=='string' || !ch || (ch.length===1 && /[\ud800-\udfff]/.test(ch))) return 0;
  const width = charWidth(ch);
  const single = ch.length===1 || (ch.length===2 && ch.codePointAt(0)>0xffff);
  if (single && (!hasTail || width===2)) return width;
  const runs = measure(ch,utf8);
  return runs.length===1 && runs[0].display===ch ? runs[0].cells : 0;
}

// Screen and Canvas use different storage but share the same cell rules.
// Callers check bounds and grow the destination before writing.
export function setCell(grid, x, y, ch, fg, bg, at) {
  const i = y * grid.cols + x;
  // Overwriting either half of a double-width glyph retires the pair.
  // Existing low-level writers may also set the continuation explicitly.
  if (ch === '' && (!x || glyphWidth(grid.ch[i-1],true) !== 2)) ch = ' ';
  if (ch !== '' && x && grid.ch[i] === '') grid.ch[i-1] = ' ';
  if (x+1 < grid.cols && grid.ch[i+1] === '') grid.ch[i+1] = ' ';
  if (ch !== ' ' && ch !== '' && charWidth(ch) === 2) {
    if (x+1 === grid.cols) ch = ' ';
    else {
      if (x+2 < grid.cols && grid.ch[i+2] === '') grid.ch[i+2] = ' ';
      grid.ch[i+1] = '';
      grid.fg[i+1] = fg; grid.bg[i+1] = bg; grid.at[i+1] = at;
    }
  }
  grid.ch[i] = ch;
  grid.fg[i] = fg;
  grid.bg[i] = bg;
  grid.at[i] = at;
}
