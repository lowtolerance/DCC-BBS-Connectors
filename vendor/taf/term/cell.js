import { charWidth } from './width.js';

// Screen and Canvas use different storage but share the same cell rules.
// Callers check bounds and grow the destination before writing.
export function setCell(grid, x, y, ch, fg, bg, at) {
  const i = y * grid.cols + x;
  // Overwriting either half of a double-width glyph retires the pair.
  // Existing low-level writers may also set the continuation explicitly.
  if (ch === '' && (!x || charWidth(grid.ch[i-1]) !== 2)) ch = ' ';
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
