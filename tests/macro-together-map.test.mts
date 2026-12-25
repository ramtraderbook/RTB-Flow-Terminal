import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from '../src/app/macro/candles.ts';
import { sinceDay } from '../src/app/macro/catalog.ts';
import { HIGH, LOW } from '../src/app/macro/meter.ts';
import { FAMILIES, VOTERS, votersOf } from '../src/app/macro/together.ts';
import { FOOT, HEAD, columnDays, fillRow, heatInks, heatLut, inkOf, mapHeight, mapRoom, mapRows, placeOver, strengthOf } from '../src/app/macro/together-map.ts';
import { PALETTES } from '../src/app/theme.ts';
import { rgb } from '../src/app/colour.ts';

const from = Date.UTC(2010, 6, 17), counts = FAMILIES.map(f => votersOf(f).length), rows = mapRows(from);

test('a row for each signal that votes, its family together, the oldest rule first and those without a date last', () => {
  assert.equal(rows.length, VOTERS.length); assert.deepEqual(new Set(rows.map(r => r.i.id)), new Set(VOTERS.map(i => i.id))); assert.deepEqual(FAMILIES.map((_, k) => rows.filter(r => r.family === k).length), counts);
  for (let k = 1; k < rows.length; k++) { const a = rows[k - 1]!, b = rows[k]!; assert.ok(b.family > a.family || (b.family === a.family && b.since >= a.since), `${a.i.id} before ${b.i.id}`); }
  for (const r of rows) { const { at, sure } = r.i.since; if (sure === 'old') assert.ok(r.since < 0); else if (at === null) assert.equal(r.since, Infinity, r.i.id); else assert.equal(r.since, sinceDay(r.i, { from } as Parameters<typeof sinceDay>[1]), r.i.id); }
});

test('hardly a colour in the middle, more toward the ends, all of it where the lamp lights', () => {
  assert.ok(strengthOf(0.5) < 0.1); for (const p of [HIGH, 0.99, 1, LOW, 0.01, 0]) assert.equal(strengthOf(p), 1);
  let was = strengthOf(0.5); for (let p = 0.51; p < HIGH; p += 0.01) { const now = strengthOf(p); assert.ok(now > was && now < 0.8, `${p}`); assert.ok(Math.abs(now - strengthOf(1 - p)) < 1e-12); was = now; }
});

test('cold for low, warm for high: the bytes of a picture, and the colour of a line, in every theme', () => {
  for (const [theme, p] of Object.entries(PALETTES)) {
    const k = heatInks(p), lut = heatLut(k), px = new Uint8Array(lut.buffer), at = (i: number): number[] => [...px.subarray(i * 4, i * 4 + 4)], byte = (c: string): number[] => rgb(c).map(x => Math.round(x * 255));
    assert.notEqual(k.low.toLowerCase(), k.high.toLowerCase(), theme); assert.deepEqual(at(0), [...byte(k.low), 255], theme); assert.deepEqual(at(255), [...byte(k.high), 255], theme); assert.deepEqual(at(100).slice(0, 3), byte(k.low)); assert.deepEqual(at(150).slice(0, 3), byte(k.high)); assert.ok(at(127)[3]! < 25 && at(128)[3]! < 25, theme);
    assert.deepEqual(byte(inkOf(0, k)), byte(k.low)); assert.deepEqual(byte(inkOf(1, k)), byte(k.high)); assert.deepEqual(byte(inkOf(0.5, k)), byte(k.mid));
  }
});

test('a column is the average of its days, turned round where high means low, and empty where a signal had no place yet', () => {
  const place = Float64Array.from([NaN, NaN, 0.2, 0.4, 0.6, 1]); assert.ok(Number.isNaN(placeOver(place, false, 0, 2))); assert.equal(placeOver(place, false, 1, 3), 0.2); assert.ok(Math.abs(placeOver(place, false, 2, 5) - 0.4) < 1e-12); assert.ok(Math.abs(placeOver(place, true, 2, 5) - 0.6) < 1e-12);
  assert.ok(Number.isNaN(placeOver(place, false, 6, 20))); assert.equal(placeOver(place, false, 5, 20), 1); assert.equal(placeOver(place, false, -5, 3), 0.2);
  const lut = Uint32Array.from({ length: 256 }, (_, i) => i + 1), read = (t0: number, t1: number, cols: number, turned = false): number[] => { const out = new Uint32Array(cols + 2).fill(9999); fillRow(out, 1, columnDays(from + t0 * DAY, from + t1 * DAY, from, cols), place, turned, lut); assert.equal(out[0], 9999); assert.equal(out[cols + 1], 9999); return [...out.subarray(1, cols + 1)].map(v => v ? Math.round((v - 1) / 2.55) : -1); };
  assert.deepEqual(read(0, 6, 6), [-1, -1, 20, 40, 60, 100]); assert.deepEqual(read(0, 6, 3), [-1, 30, 80]); assert.deepEqual(read(0, 6, 6, true), [-1, -1, 80, 60, 40, 0]);
  assert.deepEqual(read(2, 4, 8), [20, 20, 20, 20, 40, 40, 40, 40], 'closer than a day to a pixel: the day again'); assert.deepEqual(read(-2, 8, 5), [-1, -1, 30, 80, -1], 'nothing before its first day and after its last');
});

test('the strip is shared out whole: no row over another, every edge on a pixel, and none at all where they could not be seen', () => {
  for (const ratio of [1, 1.25, 1.5, 2, 3]) for (let h = 60; h <= 900; h += 7) {
    const snap = (y: number): number => Math.round((311.4 + y) * ratio) / ratio - 311.4, { line, rows: lanes, named } = mapRoom(h, counts, snap); assert.equal(line.y, HEAD); assert.ok(line.h > 0);
    if (!lanes.length) { assert.ok(!named && h < 160, `${h}`); assert.equal(line.h, h - HEAD - FOOT); continue; }
    assert.equal(lanes.length, VOTERS.length); let end = HEAD + line.h; for (const l of lanes) { assert.ok(l.y >= end - 1 / ratio && l.h > 0, `${h} at ${ratio}`); assert.ok(Math.abs((311.4 + l.y) * ratio - Math.round((311.4 + l.y) * ratio)) < 1e-6); end = l.y + l.h; }
    assert.ok(Math.abs(end - (h - FOOT)) <= 1, `${h}: ends at ${end}`); if (named) assert.ok(Math.min(...lanes.map(l => l.h)) >= 7);
  }
});

test('by itself it leaves the price its half, and names every row on a screen of 900 lines', () => {
  for (const chart of [420, 600, 776, 873, 1200]) { const h = mapHeight(chart, false); assert.ok(h <= chart / 2 + 0.5); if (chart >= 770) assert.ok(mapRoom(h, counts).named, `${chart}: ${h}`); } assert.equal(mapHeight(2000, false), mapHeight(1200, false)); assert.ok(mapHeight(700, true) < 300);
});
