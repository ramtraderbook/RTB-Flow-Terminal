// The QR code of a link (src/app/away/qr.ts), read back as a phone's camera does once it has found the squares.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrCode } from '../src/app/away/qr.ts';

const MASKS: ((y: number, x: number) => boolean)[] = [(y, x) => (y + x) % 2 === 0, y => y % 2 === 0, (_, x) => x % 3 === 0, (y, x) => (y + x) % 3 === 0, (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0, (y, x) => y * x % 2 + y * x % 3 === 0, (y, x) => (y * x % 2 + y * x % 3) % 2 === 0, (y, x) => ((y + x) % 2 + y * x % 3) % 2 === 0];
/** The table of the standard for correction L: the format's bits by mask. */
const FORMATS = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976];
const EXP: number[] = []; for (let i = 0, x = 1; i < 255; i++) { EXP.push(x); x = x << 1 ^ (x & 128 ? 0x11d : 0); }
const times = (a: number, b: number): number => a && b ? EXP[(EXP.indexOf(a) + EXP.indexOf(b)) % 255]! : 0;
/** Correction words in a block, and blocks, by version: the standard's table for L. */
const OF: Record<number, [number, number]> = { 1: [7, 1], 2: [10, 1], 3: [15, 1], 4: [20, 1], 5: [26, 1], 6: [18, 2], 7: [20, 2], 8: [24, 2], 9: [30, 2] };

function read(m: boolean[][]): { text: string; version: number } {
  const n = m.length, version = (n - 17) / 4, at = (y: number, x: number): number => Number(m[y]![x]); let one = 0, two = 0;
  for (let i = 0; i < 15; i++) { one |= at(...(i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i]) as [number, number]) << i; two |= at(...(i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8]) as [number, number]) << i; }
  assert.equal(one, two, 'the format stands there twice'); const mask = FORMATS.indexOf(one); assert.ok(mask >= 0, 'a format of the standard'); assert.equal(m[n - 8]![8], true, 'the one that is always dark');
  const middles = version === 1 ? [] : version < 7 ? [6, n - 7] : [6, 2 * version + 8, n - 7], own = (y: number, x: number): boolean => y === 6 || x === 6 || y < 9 && (x < 9 || x > n - 9) || y > n - 9 && x < 9 || version > 6 && (y < 6 && x > n - 12 || x < 6 && y > n - 12)
    || middles.some(b => middles.some(a => !(b === 6 && (a === 6 || a === n - 7) || b === n - 7 && a === 6) && Math.abs(y - b) < 3 && Math.abs(x - a) < 3));
  const bits: number[] = []; for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) { if (right === 6) right = 5; for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (!own(y, x)) bits.push(at(y, x) ^ Number(MASKS[mask]!(y, x))); } }
  const words = Array.from({ length: bits.length >> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2)), [ecc, blocks] = OF[version]!, total = words.length - ecc * blocks, sizes = Array.from({ length: blocks }, (_, i) => Math.floor(total / blocks) + (i >= blocks - total % blocks ? 1 : 0));
  const parts: number[][] = sizes.map(() => []); let k = 0; for (let i = 0; i < Math.max(...sizes); i++) for (let b = 0; b < blocks; b++) if (i < sizes[b]!) parts[b]!.push(words[k++]!); for (let i = 0; i < ecc; i++) for (let b = 0; b < blocks; b++) parts[b]!.push(words[k++]!);
  // Every block is a multiple of the correction's polynomial: put its roots in, and nothing is left.
  for (const part of parts) for (let i = 0; i < ecc; i++) assert.equal(part.reduce((sum, w) => times(sum, EXP[i]!) ^ w, 0), 0, 'the correction fits the data');
  const data = parts.flatMap((p, b) => p.slice(0, sizes[b])).map(w => w.toString(2).padStart(8, '0')).join(''); assert.equal(data.slice(0, 4), '0100', 'bytes'); const length = parseInt(data.slice(4, 12), 2);
  return { version, text: new TextDecoder().decode(Uint8Array.from({ length }, (_, i) => parseInt(data.slice(12 + i * 8, 20 + i * 8), 2))) };
}

test('texts of every length up to 230 bytes come back as they were', () => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-', of = (n: number): string => Array.from({ length: n }, (_, i) => A[(i * 37 + n * 11) % 64]).join('');
  const seen = new Set<number>(); for (let n = 1; n <= 230; n += n < 20 ? 1 : 7) { const text = of(n), got = read(qrCode(text)); assert.equal(got.text, text); seen.add(got.version); } for (const n of [17, 32, 53, 78, 106, 134, 154, 192, 230]) { assert.equal(read(qrCode(of(n))).text, of(n)); seen.add(read(qrCode(of(n))).version); }
  assert.deepEqual([...seen].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]); assert.equal(read(qrCode('zażółć ☎')).text, 'zażółć ☎'); assert.throws(() => qrCode(of(231)), RangeError);
});

test('the code of a link as an established library draws it too', () => {
  // Compared module by module with segno 1.6.6 on 2026-12-24, as were 231 others.
  const m = qrCode('https://t.me/LiquidityMapperBot?start=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE'); assert.equal(m.length, 37);
  assert.equal(createHash('sha256').update(m.map(row => row.map(Number).join('')).join('\n')).digest('hex'), 'b500ac0ecb3498229087573f42da9090cc177246be5a05b2a7f782e1d159d304');
});
