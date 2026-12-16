import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodeTile, headUrl, packStartOf, packUrl, parseTilesInfo, TILE_LEVELS } from '../src/app/archive/tiles.ts';
import { historyUrl } from '../src/app/history-url.ts';
import { encodeTile } from '../src/rtb/archive/encode-tile.mts';
import { buildTiles, preferOwn, type DepthSource } from '../src/rtb/archive/build-tiles.mts';
import { flowMinutes } from '../src/rtb/archive/depth-sources.mts';
import { COLUMN_MS as M, MIN_BIN_USD } from '../src/shared/recorder.ts';

test('an imported book does not lower the native recorder floor for another book', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-book-floor-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const from = Date.UTC(2026, 0, 1), to = from + 1440 * M, native = 'bybit:BTCUSDT', imported = 'binance:BTCUSDT';
  const source = (id: string, minBinUsd: number): DepthSource => ({ provenance: [id], minBinUsd,
    read: (book, a, b) => book === id && a <= from && b > from + M ? [0, 1].map(i => ({ inst: id, step: 10, column: {
      t: from + i * M, n: 1, bins: Int32Array.from({ length: 400 }, (_, k) => 5000 + k),
      bid: new Float32Array(400).fill(MIN_BIN_USD * 0.5), ask: new Float32Array(400),
    } })) : [],
  });
  const seen = new Map<string, number>();
  buildTiles({ columns: preferOwn(source(native, MIN_BIN_USD), source(imported, 0)), books: [native, imported], from, to, outDir: root,
    sample: (path, book, c) => { if (/[\\/]t[\\/]2[\\/]/.test(path)) seen.set(book, c.bins.length); },
  });
  assert.deepEqual(seen, new Map([[imported, 400], [native, 300]]));
});

const DAY = 1440 * M, end = Date.UTC(2026, 0, 2), start = end - DAY;
const id = 'binance:BTCUSDT';
const sample = (t: number, n: number, usd: number, step = 10) => ({ inst: id, step, column: {
  t, n, bins: Int32Array.of(10), bid: Float32Array.of(usd), ask: Float32Array.of(0),
}});
const source = (...rows: ReturnType<typeof sample>[]): DepthSource => ({
  provenance: ['synthetic'], read: (book, from, to) => rows.filter(r => r.inst === book && r.column.t >= from && r.column.t < to),
});
const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual / expected - 1) < 0.005, `${actual} should quantize ${expected}`);
const tileAt = (path: string, span: number) => {
  const bytes = Uint8Array.from(readFileSync(path));
  const tile = decodeTile(bytes.buffer, span);
  assert.ok(tile, path);
  return tile;
};

test('HLMT writes all flags, signed delta bins, counts and tracker through the app decoder', () => {
  const lt = Array.from({ length: 32 }, (_, i) => i / 2);
  const tile = decodeTile(encodeTile({ level: 2, windows: 1, packStart: 0, head: true, through: M,
    books: [[id, [{ index: 0, step: 0.5, n: 2, bins: [-4, 3], bid: [0.99, 241], ask: [0, 1000], open: true, cut: true, ltN: 1, lt }]]],
  }));
  assert.ok(tile?.head);
  assert.equal(tile.through, M);
  const c = tile.books.get(id)![0]!;
  assert.deepEqual([c.t, c.step, c.n, c.open, c.cut, c.ltN], [0, 0.5, 2, true, true, 1]);
  assert.deepEqual([...c.bins], [-4, 3]);
  assert.equal(c.bid[0], 0);
  assert.equal(c.ask[0], 0);
  near(c.bid[1]!, 241);
  near(c.ask[1]!, 1000);
  assert.deepEqual([...c.lt!], lt);
});

test('writes reader-addressable packs at every zoom, preserves gaps and rebuilds byte identically', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'rtb-tiles-'));
  try {
    const t = start + 16 * M;
    const opts = { from: start, to: end, outDir, books: [id], columns: source(sample(t, 3, 100), sample(t + M, 1, 500), sample(t + 6 * M, 2, 400), sample(end - M, 1, 500)) };
    buildTiles(opts);
    const base = historyUrl('BTC', '?history=http://127.0.0.1:8791/v1');
    const disk = (url: string) => join(outDir, new URL(url).pathname.slice('/v1/'.length));
    const latest = JSON.parse(readFileSync(disk(`${base}/latest.json`), 'utf8'));
    const info = parseTilesInfo(latest.tiles);
    assert.deepEqual(info?.levels, TILE_LEVELS);
    assert.equal(info?.through, end);
    assert.deepEqual(latest.steps, { [id]: 10 });
    assert.deepEqual([latest.first, latest.last, latest.open], [null, null, null]);
    const span = info!.packSpan;
    const tile = (level: number, at: number) => tileAt(disk(packUrl(base, level, packStartOf(at, level, span))), span);
    const c2 = tile(2, t).books.get(id)!;
    assert.deepEqual(c2.map(c => [c.t, c.n, c.step]), [[t, 4, 10], [t + 6 * M, 2, 10]]);
    near(c2[0]!.bid[0]!, 200);
    near(c2[1]!.bid[0]!, 400);
    const c8 = tile(8, t).books.get(id)![0]!;
    assert.equal(c8.n, 6);
    near(c8.bid[0]!, 1600 / 6);
    for (const level of TILE_LEVELS) {
      const head = tileAt(disk(headUrl(base, level)), span);
      assert.deepEqual([head.level, head.head, head.packStart], [level, true, packStartOf(end, level, span)]);
      for (const windows of head.books.values()) for (const c of windows) assert.equal(c.open, c.t + level * M > end);
    }
    const files = () => readdirSync(outDir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
      .map(f => join(f.parentPath, f.name)).sort().map(path => [path, readFileSync(path)]);
    const previous = files();
    buildTiles(opts);
    assert.deepEqual(files(), previous);
    assert.throws(() => buildTiles({ ...opts, to: end - M }), /completed UTC days/);
    assert.deepEqual(files(), previous);
  } finally { rmSync(outDir, { recursive: true, force: true }); }
});

test('prefers Terminal minute on overlap, never mixes grids and cuts the window at a grid change', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'rtb-grid-'));
  try {
    const t = start + 16 * M;
    const columns = preferOwn(source(sample(t, 1, 100), sample(t + 3 * M, 1, 900)),
      source(sample(t, 1, 9000, 100), sample(t + M, 1, 8000, 100), sample(t + 2 * M, 1, 7000, 100)));
    buildTiles({ outDir, books: [id], columns, from: start, to: end });
    const info = parseTilesInfo(JSON.parse(readFileSync(join(outDir, 'btc/latest.json'), 'utf8')).tiles)!;
    const file = tileAt(packUrl(`${outDir}/btc`, 2, packStartOf(t, 2, info.packSpan)), info.packSpan);
    const c = file.books.get(id)!;
    assert.deepEqual(c.map(x => [x.t, x.n, x.step, x.cut]), [[t, 1, 10, true], [t + 2 * M, 1, 10, true]]);
    near(c[0]!.bid[0]!, 100);
    near(c[1]!.bid[0]!, 900);
  } finally { rmSync(outDir, { recursive: true, force: true }); }
});

test('RTB Flow Data uses actual samples and qty × source price on the $100 grid', () => {
  const ts = start / 1000;
  const rows = flowMinutes([
    { id: 1, timestamp: ts, priceLevel: 90_000, bidQty: 2, askQty: 0 },
    { id: 1, timestamp: ts, priceLevel: 90_100, bidQty: 0, askQty: 3 },
    { id: 2, timestamp: ts + 30, priceLevel: 90_050, bidQty: 4, askQty: 0 },
    { id: 3, timestamp: ts + 120, priceLevel: 90_000, bidQty: 1, askQty: 2 },
    { id: 4, timestamp: ts + 150, priceLevel: null, bidQty: null, askQty: null },
  ]);
  assert.deepEqual(rows.map(({ inst, step, column: c }) => [inst, step, c.t, c.n, [...c.bins], [...c.bid], [...c.ask]]), [
    [id, 100, start, 2, [900, 901], [270100, 0], [0, 135150]],
    [id, 100, start + 2 * M, 1, [900], [90000], [180000]],
  ]);
});
