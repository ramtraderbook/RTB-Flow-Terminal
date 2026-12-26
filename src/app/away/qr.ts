import { drawn } from './drawn.ts';

/**
 * A QR code (ISO/IEC 18004) of a short text, so that a phone's camera opens the link a computer shows: bytes, error correction L, versions 1 to 9, which is
 * up to 230 bytes. The mask is the one the standard's own scoring prefers. Pure; tests/away-qr.test.mts reads codes back.
 */
/** Error correction L, by version: codewords of it in a block, and blocks. */
const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30], BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2];
const sizeOf = (version: number): number => 17 + 4 * version;
/** The middles of the small squares, along one side. */
const squaresOf = (version: number): number[] => version === 1 ? [] : version < 7 ? [6, sizeOf(version) - 7] : [6, 2 * version + 8, 4 * version + 10];

/** The field the error correction counts in: 256 elements over x^8 + x^4 + x^3 + x^2 + 1. */
const EXP = new Uint8Array(510), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); }
const times = (a: number, b: number): number => a && b ? EXP[LOG[a]! + LOG[b]!]! : 0;
/** What is left of the data after division by the polynomial whose roots are the first `n` powers of 2. */
function correction(data: readonly number[], n: number): number[] {
  let by = [1]; for (let i = 0; i < n; i++) { const next = [...by, 0]; for (let j = 0; j < by.length; j++) next[j + 1]! ^= times(by[j]!, EXP[i]!); by = next; }
  const rest = [...data, ...new Array<number>(n).fill(0)]; for (let i = 0; i < data.length; i++) { const lead = rest[i]!; for (let j = 0; j < by.length; j++) rest[i + j]! ^= times(by[j]!, lead); }
  return rest.slice(data.length);
}
/** `value`, then what is left of it after division by `by`: the check bits of the format and of the version. */
function checked(value: number, bits: number, by: number): number { let rest = value << bits; for (let i = 31; i >= bits; i--) if (rest >>> i & 1) rest ^= by << i - bits; return value << bits | rest; }

/** The modules the standard itself fills (true or false), and undefined where the text goes. */
function frame(version: number): (boolean | undefined)[][] {
  const size = sizeOf(version), m = Array.from({ length: size }, () => new Array<boolean | undefined>(size).fill(undefined)), put = (y: number, x: number, dark: boolean): void => { if (y >= 0 && x >= 0 && y < size && x < size) m[y]![x] = dark; };
  for (let i = 0; i < size; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  // The small squares, none of them where a corner's stands.
  const at = squaresOf(version), last = size - 7; for (const y of at) for (const x of at) { if (y === 6 && (x === 6 || x === last) || y === last && x === 6) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) put(y + dy, x + dx, Math.max(Math.abs(dy), Math.abs(dx)) !== 1); }
  for (const [y, x] of [[3, 3], [3, size - 4], [size - 4, 3]] as const) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const far = Math.max(Math.abs(dy), Math.abs(dx)); put(y + dy, x + dx, far !== 2 && far !== 4); }
  // The places of the format, written once the mask is chosen; the one module that is always dark.
  for (let i = 0; i < 9; i++) { if (i !== 6) { put(8, i, false); put(i, 8, false); } if (i < 8) { put(8, size - 1 - i, false); put(size - 1 - i, 8, false); } } put(size - 8, 8, true);
  if (version > 6) { const bits = checked(version, 12, 0x1f25); for (let i = 0; i < 18; i++) { const dark = (bits >>> i & 1) === 1, a = size - 11 + i % 3, b = Math.floor(i / 3); put(a, b, dark); put(b, a, dark); } }
  return m;
}
const MASKS: readonly ((y: number, x: number) => boolean)[] = [
  (y, x) => (y + x) % 2 === 0, y => y % 2 === 0, (_, x) => x % 3 === 0, (y, x) => (y + x) % 3 === 0, (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => y * x % 2 + y * x % 3 === 0, (y, x) => (y * x % 2 + y * x % 3) % 2 === 0, (y, x) => ((y + x) % 2 + y * x % 3) % 2 === 0,
];
/** How hard a code is to read: long runs, blocks of four, what looks like a corner's square, and more dark than light or the other way round. */
function score(m: readonly (readonly boolean[])[]): number {
  const size = m.length; let sum = 0, dark = 0;
  for (const line of [...m, ...m.map((_, x) => m.map(row => row[x]!))]) {
    for (let i = 0, run = 1; i < size; i++, run++) if (i === size - 1 || line[i + 1] !== line[i]) { if (run >= 5) sum += run - 2; run = 0; }
    const text = line.map(Number).join(''); for (const like of ['10111010000', '00001011101']) for (let i = text.indexOf(like); i >= 0; i = text.indexOf(like, i + 1)) sum += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (m[y]![x]) dark++; if (y && x && m[y]![x] === m[y - 1]![x] && m[y]![x] === m[y]![x - 1] && m[y]![x] === m[y - 1]![x - 1]) sum += 3; }
  return sum + 10 * Math.floor(Math.abs(dark * 20 / size / size - 10));
}

/** The code, row by row, true where it is dark; without the four modules of quiet around it. */
export function qrCode(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)], filled = (version: number): number => frame(version).flat().filter(v => v === undefined).length >> 3, room = (version: number): number => filled(version) - ECC[version]! * BLOCKS[version]!;
  const version = ECC.findIndex((_, v) => v > 0 && room(v) >= bytes.length + 2); if (version < 0) throw new RangeError('QR');
  // The text as codewords: that these are bytes, how many, they themselves, and what fills the rest.
  const bits = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap(b => [b >> 4, b & 15]), 0], data: number[] = []; for (let i = 0; i < bits.length; i += 2) data.push(bits[i]! << 4 | bits[i + 1]!);
  for (let i = 0; data.length < room(version); i++) data.push(i % 2 ? 0x11 : 0xec);
  // In blocks, each with its correction, taken in turns.
  const blocks = BLOCKS[version]!, short = Math.floor(data.length / blocks), longer = data.length % blocks, parts: number[][] = []; for (let i = 0, at = 0; i < blocks; i++) { const n = short + (i >= blocks - longer ? 1 : 0); parts.push(data.slice(at, at += n)); }
  const turns = (of: readonly (readonly number[])[]): number[] => Array.from({ length: Math.max(...of.map(p => p.length)) }, (_, i) => of.flatMap(p => i < p.length ? [p[i]!] : [])).flat(), all = [...turns(parts), ...turns(parts.map(p => correction(p, ECC[version]!)))];

  const own = frame(version), size = own.length, path: [number, number][] = [];
  // From the lower right corner up and down in pairs of columns, past the one the timing stands in.
  for (let right = size - 1, up = true; right > 0; right -= right === 8 ? 3 : 2, up = !up) for (let i = 0; i < size; i++) for (const x of [right, right - 1]) { const y = up ? size - 1 - i : i; if (own[y]![x] === undefined) path.push([y, x]); }
  let best: boolean[][] = [], least = Infinity;
  MASKS.forEach((mask, which) => {
    const m = own.map(row => row.map(v => v === true)); path.forEach(([y, x], i) => { m[y]![x] = ((all[i >> 3] ?? 0) >>> 7 - i % 8 & 1) === 1 !== mask(y, x); });
    const format = checked(8 | which, 10, 0x537) ^ 0x5412, bit = (i: number): boolean => (format >>> i & 1) === 1;
    for (let i = 0; i < 15; i++) { if (i < 6) m[i]![8] = bit(i); else if (i < 8) m[i + 1]![8] = bit(i); else if (i === 8) m[8]![7] = bit(i); else m[8]![14 - i] = bit(i); if (i < 8) m[8]![size - 1 - i] = bit(i); else m[size - 15 + i]![8] = bit(i); }
    const how = score(m); if (how < least) { least = how; best = m; }
  });
  return best;
}

/** The code as a picture: dark on white in every look, with its quiet edge, sharp at any size. */
export function qrPicture(text: string): SVGSVGElement {
  const m = qrCode(text), side = m.length + 8;
  return drawn('svg', { viewBox: `0 0 ${side} ${side}`, 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' }, drawn('rect', { width: '100%', height: '100%', fill: '#fff' }), drawn('path', { fill: '#000', d: m.flatMap((row, y) => row.flatMap((v, x) => v && !row[x - 1] ? [`M${x + 4} ${y + 4}h${(row.indexOf(false, x) < 0 ? row.length : row.indexOf(false, x)) - x}v1H${x + 4}z`] : [])).join('') }));
}
