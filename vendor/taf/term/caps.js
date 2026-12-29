// Terminal capability profiles: encoding, color depth, quirks.
// The screen renderer asks this module how to express a style for a given client.

import { identities, identifyClient } from './registry.js';
import { indexedRGB } from './palette.js';
import { encodeCP437, decodeCP437 } from './cp437.js';

export const PROFILES = {
  // UTF-8 and truecolor. The host grants mouse reporting separately.
  web: { name: 'web', encoding: 'utf8', color: 'truecolor', boldBright: false, avoidLastCell: false },
  // Modern SSH clients (iTerm, Windows Terminal, kitty...).
  modern: { name: 'modern', encoding: 'utf8', color: 'truecolor', boldBright: false, avoidLastCell: false },
  // SyncTERM / NetRunner / classic ANSI-BBS clients.
  ansi: { name: 'ansi', encoding: 'cp437', color: 16, boldBright: true, avoidLastCell: true },
};

export function makeCaps(base = 'ansi', overrides = {}) {
  if (typeof base !== 'string' || !Object.hasOwn(PROFILES, base))
    throw new RangeError(`Unknown terminal profile "${String(base)}". Expected ${Object.keys(PROFILES).join(', ')}.`);
  const caps = { ...PROFILES[base], ...overrides };
  caps.encode = caps.encoding === 'cp437' ? encodeCP437 : (s) => Buffer.from(s, 'utf8');
  caps.decode = caps.encoding === 'cp437' ? decodeCP437 : (b) => Buffer.from(b).toString('utf8');
  return caps;
}

/**
 * Pick a profile from what SSH/Telnet tell us about the client.
 * term: TERM / TTYPE string; env: {COLORTERM, LANG, LC_ALL} where available.
 */
export function capsForTerm(term = '', env = {}) {
  const t = String(term).toLowerCase();
  const client = identifyClient(t,env);
  function profile(base, options) {
    const caps = makeCaps(base,options);
    identities.set(caps,client);
    return caps;
  }
  if (!t || client.family === 'classic') return profile('ansi', { term: t || 'unknown' });
  const colorterm = String(env.COLORTERM || '').toLowerCase();
  const color = client.family === 'modern' || colorterm.includes('truecolor') || colorterm.includes('24bit') || /direct|truecolor/.test(t)
    ? 'truecolor'
    : t.includes('256') ? 256 : 16;
  const locale = String(env.LC_ALL || env.LANG || '');
  // Explicitly non-UTF-8 locale -> play it safe with CP437.
  const utf8 = !locale || /utf-?8/i.test(locale);
  return profile(utf8 ? 'modern' : 'ansi', { term: t, color, boldBright: !utf8 });
}

// Standard VGA-ish 16-color palette, used to downgrade RGB colors.
export const PALETTE16 = [
  [0, 0, 0], [170, 0, 0], [0, 170, 0], [170, 85, 0], [0, 0, 170], [170, 0, 170], [0, 170, 170], [170, 170, 170],
  [85, 85, 85], [255, 85, 85], [85, 255, 85], [255, 255, 85], [85, 85, 255], [255, 85, 255], [85, 255, 255], [255, 255, 255],
];

const nearest16Cache = new Map();
export function nearest16(c) {
  let hit = nearest16Cache.get(c);
  if (hit !== undefined) return hit;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const sat = max ? (max - min) / max : 0;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < 16; i++) {
    const [pr, pg, pb] = PALETTE16[i];
    // weighted distance, roughly perceptual
    let d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
    // keep colorful colors colorful: a purple should become magenta, not gray
    const gray = pr === pg && pg === pb;
    if (gray && sat > 0.3 && max > 60) d += 40000 * sat;
    if (d < bestD) { bestD = d; best = i; }
  }
  // Dynamic blends can generate a new color on every frame. Bound retention.
  if (nearest16Cache.size>=4096) nearest16Cache.clear();
  nearest16Cache.set(c, best);
  return best;
}

export function classicColor(c) {
  return c<16 ? c : nearest16(indexedRGB(c,PALETTE16));
}

function nearest256(c) {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const q = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
  const ri=q(r), gi=q(g), bi=q(b), cube=16+36*ri+6*gi+bi;
  // The 24-step gray ramp is part of the xterm 256-color palette, too.
  // Compare actual palette RGB values rather than forcing neutral and
  // low-saturation colors onto the sparser 6x6x6 cube.
  const levels=[0,95,135,175,215,255];
  const distance=(pr,pg,pb)=>2*(r-pr)**2+4*(g-pg)**2+3*(b-pb)**2;
  const gray=Math.max(0,Math.min(23,Math.round(((2*r+4*g+3*b)/9-8)/10)));
  const v=8+10*gray;
  return distance(v,v,v)<distance(levels[ri],levels[gi],levels[bi]) ? 232+gray : cube;
}

/**
 * True when a and b would look the same on this caller's terminal: equal after the downgrade to
 * 256 or 16 colors, or (truecolor) within `tol` levels per channel. The diff renderer uses it so
 * a glow that drifts by a shade or two doesn't resend the cell every frame.
 */
export function sameColor(a, b, caps, tol = 0) {
  if (a === b) return true;
  if (a < 0x1000000 || b < 0x1000000) {
    // a palette index against an RGB color: compare on a 16-color terminal only
    if (caps.color !== 16 || a < 0 || b < 0) return false;
    return classicColor(a) === classicColor(b);
  }
  if (caps.color === 'truecolor') {
    return Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) <= tol &&
      Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= tol &&
      Math.abs((a & 255) - (b & 255)) <= tol;
  }
  if (caps.color === 256) return nearest256(a) === nearest256(b);
  return nearest16(a) === nearest16(b);
}

function colorCode(c, isBg, caps) {
  if (c < 0) return isBg ? '49' : '39';
  const rgbColor = c >= 0x1000000;
  if (rgbColor && caps.color === 'truecolor')
    return `${isBg ? 48 : 38};2;${(c >> 16) & 255};${(c >> 8) & 255};${c & 255}`;
  if (rgbColor && caps.color === 256) return `${isBg ? 48 : 38};5;${nearest256(c)}`;
  const idx = caps.color===16 ? classicColor(c) : rgbColor ? nearest16(c) : c;
  if (idx > 15) return `${isBg ? 48 : 38};5;${idx}`; // 256-color index passed directly
  if (idx < 8) return String((isBg ? 40 : 30) + idx);
  if (isBg) return caps.boldBright ? String(40 + idx - 8) : String(100 + idx - 8);
  return caps.boldBright ? `1;${30 + idx - 8}` : String(90 + idx - 8);
}

/** Just the color part, for changing one color without a full reset. */
export function colorSgr(c, isBg, caps) {
  return c < 0 ? (isBg ? '49' : '39') : colorCode(c, isBg, caps);
}

export function sgr(fg, bg, at, caps) {
  const parts = ['0'];
  // On classic clients bold *is* bright, so only bright colors get it (via colorCode).
  if (at & 1 && !caps.boldBright) parts.push('1');
  if (at & 2) parts.push('2');
  if (at & 4) parts.push('3');
  if (at & 8) parts.push('4');
  if (at & 16) parts.push('5');
  if (at & 32) parts.push('7');
  if (fg >= 0) parts.push(colorCode(fg, false, caps));
  if (bg >= 0) parts.push(colorCode(bg, true, caps));
  return `\x1b[${parts.join(';')}m`;
}
