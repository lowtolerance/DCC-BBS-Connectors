// Convert indexed color once, before blending or downgrading to ANSI16.
// Do not guess the user's terminal default (-1).
const levels = [0,95,135,175,215,255];
export function indexedRGB(index,palette16) {
  if (index<0 || index>=0x1000000) return index;
  if (index<16) {
    const [r,g,b] = palette16[index];
    return 0x1000000 | r<<16 | g<<8 | b;
  }
  if (index>=232) return 0x1000000 | (8+(index-232)*10)*0x10101;
  const i = index-16;
  return 0x1000000 | levels[Math.floor(i/36)]<<16 | levels[Math.floor(i/6)%6]<<8 | levels[i%6];
}
