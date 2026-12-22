// CP437 <-> Unicode, so the same screen renders on classic ANSI-BBS clients.

const HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

const HIGH_CHARS = [...HIGH];
if (HIGH_CHARS.length !== 128) throw new Error(`CP437 table has ${HIGH_CHARS.length} entries`);

const TO_CP437 = new Map(HIGH_CHARS.map((c, i) => [c, 0x80 + i]));

// Modern glyphs with no CP437 equivalent -> closest classic glyph.
const FALLBACK = {
  '╭': '┌', '╮': '┐', '╰': '└', '╯': '┘',
  '┏': '╔', '┓': '╗', '┗': '╚', '┛': '╝', '━': '═', '┃': '║',
  // every fallback must be exactly one cell wide, or the grid drifts
  '…': '»', '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-',
  '•': '∙', '→': '>', '←': '<', '↑': '^', '↓': 'v', '▸': '>', '◂': '<', '·': '∙',
  '●': '■', '○': 'o', '★': '*', '✓': '√', '✉': '■', '↳': '└', '¶': '|','✎': '*',
  '☺': 'o', '☻': 'o', '♥': 'v', '♦': '■', '♣': '*', '♠': '*', '◘': '█', '◙': '■', '♂': 'o', '♀': 'o',
  '♪': 'd', '♫': 'd', '☼': '*', '►': '>', '◄': '<', '↕': '|', '‼': '!', '§': 'S', '▬': '■', '↨': '|',
  '∟': '└', '↔': '-', '⌂': '^', '▮': '■', '▯': '∙', 'Σ': 'Σ',
  '⏎': '<', '⧗': '*', '☎': '*', '›': '>', '«': '«', '▲': '^', '▼': 'v', '⌕': '?', '◆': '■', '▏': '│', '┆': '│',
};

export function encodeCP437(str) {
  const bytes = [];
  for (const ch of str) {
    const code = ch.codePointAt(0);
    if (code < 0x80) { bytes.push(code); continue; }
    const direct = TO_CP437.get(ch);
    if (direct !== undefined) { bytes.push(direct); continue; }
    const fb = FALLBACK[ch];
    if (fb) {
      for (const c of fb) bytes.push(TO_CP437.get(c) ?? (c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : 0x3f));
      continue;
    }
    bytes.push(0x3f); // '?'
  }
  return Buffer.from(bytes);
}

export function decodeCP437(buf) {
  let s = '';
  for (const b of buf) s += b < 0x80 ? String.fromCharCode(b) : HIGH_CHARS[b - 0x80];
  return s;
}
