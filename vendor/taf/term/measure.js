import { encodeCP437, decodeCP437 } from './cp437.js';
import { charWidth } from './width.js';

const graphemes = new Intl.Segmenter('und', {granularity: 'grapheme'});

function displayText(cluster, encoding) {
  // Single-line cells. Never attach a leading mark to a preceding control.
  if (/^[\p{Mark}\p{Cf}\p{Emoji_Modifier}]|[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(cluster)) return '?';
  if (encoding === 'utf8') return cluster;
  // Compose before encoding so decomposed é uses one CP437 byte. Never
  // expand an unsupported joined cluster into one fallback per code point.
  const canonical = cluster.normalize('NFC');
  return canonical.length === 1 ? decodeCP437(encodeCP437(canonical)) : '?';
}

function utf8Width(cluster) {
  // Honor TAF's base width (ambiguous symbols narrow) and count emoji once.
  if (/\p{Emoji_Presentation}|\p{Emoji}\uFE0F|[#*0-9]\u20E3/u.test(cluster)) return 2;
  return charWidth(cluster) || 1;
}

/** Each run owns a half-open UTF-16 source span. */
export function measure(text, profile) {
  if (typeof text !== 'string') throw new TypeError('Expected a string');
  if (profile?.width !== 'grapheme' || !['utf8', 'cp437'].includes(profile.encoding)) {
    throw new TypeError('Expected a UTF-8 or CP437 grapheme profile');
  }
  const runs = [];
  // Printable ASCII and isolated line feeds have identical one-cell runs
  // under both encodings. CRLF and mixed text still use the segmenter.
  if (!/[^\x20-\x7e\n]/.test(text)) {
    for (let start=0; start<text.length; start++)
      runs.push({start,end:start+1,display:text[start]==='\n'?'?':text[start],cells:1});
    return runs;
  }
  for (const {index: start, segment} of graphemes.segment(text)) {
    if (segment.length===1 && segment>=' ' && segment<='~') {
      runs.push({start,end:start+1,display:segment,cells:1});
      continue;
    }
    const display = displayText(segment, profile.encoding);
    const cells = profile.encoding === 'cp437' ? 1 : utf8Width(display);
    runs.push({start, end: start + segment.length, display, cells});
  }
  return runs;
}

/** Longest whole-run prefix within the budget. No ellipsis or padding. */
export function clip(runs, maxCells) {
  if (!Number.isSafeInteger(maxCells) || maxCells < 0) throw new RangeError('Invalid cell budget');
  let result = '';
  for (const {display, cells} of runs) {
    if (cells > maxCells) break;
    result += display;
    maxCells -= cells;
  }
  return result;
}
