import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUR_MS, decodeHour, flowRowsOnly, heldOf, importHistory, noRows,
  type HistoryColumn, type HistoryLatest, type HistoryRows,
} from '../src/app/browser/history-import.ts';
import { FLOW_EXTEND_SLACK_MS, flowExtendHours } from '../src/app/cvd/hero.ts';

const enc = new TextEncoder();
const MIN_MS = 60_000;
const BASE_HOUR = Date.UTC(2026, 11, 19, 10, 0, 0);
const INST = 'binance:BTCUSDT';
const STEP = 10;

/** Prefix a record payload with its 4-byte little-endian byte length (`HLMC` v1 format). */
function frameRecord(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.byteLength);
  new DataView(out.buffer).setUint32(0, payload.byteLength, true);
  out.set(payload, 4);
  return out;
}

/** Build an `HLMC` v1 hour file matching `decodeHour` in `src/shared/history-hour.ts`. */
function encodeHourFile(hour: number, records: readonly Uint8Array[]): ArrayBuffer {
  const total = 16 + records.reduce((sum, r) => sum + r.byteLength, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x484c4d43, false); // 'HLMC'
  view.setUint16(4, 1, true);
  view.setBigInt64(8, BigInt(hour), true);
  let at = 16;
  for (const r of records) { out.set(r, at); at += r.byteLength; }
  return out.buffer;
}

function encodeColumn(inst: string, t: number, step: number, n = 12): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 24 + 12 + 4);
  const v = new DataView(payload.buffer);
  payload[0] = 1; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setUint32(p, n, true); p += 4;
  v.setFloat64(p, step, true); p += 8;
  v.setUint32(p, 1, true); p += 4;
  v.setInt32(p, 1000, true); p += 4;
  v.setFloat32(p, 50_000, true); p += 4;
  v.setFloat32(p, 40_000, true); p += 4;
  v.setUint32(p, 0, true);
  return frameRecord(payload);
}

function encodeFlow(inst: string, t: number, buy0 = 12_500, sell0 = 7_500, px0 = 80_000): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 8 + 720);
  const v = new DataView(payload.buffer);
  payload[0] = 2; payload[1] = id.length; payload.set(id, 2);
  const p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true);
  v.setFloat32(p + 8, buy0, true);
  v.setFloat32(p + 8 + 240, sell0, true);
  v.setFloat32(p + 8 + 480, px0, true);
  return frameRecord(payload);
}

function encodeLiquidation(inst: string, t: number): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 34);
  const v = new DataView(payload.buffer);
  payload[0] = 3; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setUint8(p, 1); p += 1;
  v.setFloat64(p, 80_000, true); p += 8;
  v.setFloat64(p, 25_000, true); p += 8;
  v.setFloat64(p, 25_000, true); p += 8;
  v.setUint8(p, 0);
  return frameRecord(payload);
}

function encodePrint(inst: string, t: number): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 46);
  const v = new DataView(payload.buffer);
  payload[0] = 5; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setUint8(p, 1); p += 1;
  v.setFloat64(p, 80_000, true); p += 8;
  v.setFloat64(p, 100_000, true); p += 8;
  v.setUint8(p, 0); p += 1;
  v.setFloat64(p, 0, true); p += 8;
  v.setFloat64(p, 0, true); p += 8;
  v.setUint32(p, 0, true);
  return frameRecord(payload);
}

function encodeCoverage(inst: string, fromT: number, toT: number): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 17 + 20);
  const v = new DataView(payload.buffer);
  payload[0] = 6; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(fromT), true); p += 8;
  v.setBigInt64(p, BigInt(toT), true); p += 8;
  v.setUint8(p, 0);
  return frameRecord(payload);
}

function encodeFootprint(inst: string, t: number, step: number): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 20 + 28 + 1);
  const v = new DataView(payload.buffer);
  payload[0] = 7; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setFloat64(p, step, true); p += 8;
  v.setUint32(p, 1, true); p += 4;
  v.setInt32(p, 1000, true); p += 4;
  v.setFloat64(p, 5_000, true); p += 8;
  v.setFloat64(p, 3_000, true); p += 8;
  v.setUint32(p, 2, true); p += 4;
  v.setUint32(p, 1, true); p += 4;
  v.setUint8(p, 0);
  return frameRecord(payload);
}

function encodeAbsorptionMinute(inst: string, t: number): Uint8Array {
  const id = enc.encode(inst);
  const payload = new Uint8Array(2 + id.length + 36);
  const v = new DataView(payload.buffer);
  payload[0] = 9; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setUint32(p, 3, true); p += 4;
  v.setFloat64(p, 1000, true); p += 8;
  v.setFloat64(p, 100, true); p += 8;
  v.setFloat64(p, 500, true);
  return frameRecord(payload);
}

function encodeOi(venue: string, t: number): Uint8Array {
  const id = enc.encode(venue);
  const payload = new Uint8Array(2 + id.length + 33);
  const v = new DataView(payload.buffer);
  payload[0] = 10; payload[1] = id.length; payload.set(id, 2);
  let p = 2 + id.length;
  v.setBigInt64(p, BigInt(t), true); p += 8;
  v.setBigInt64(p, BigInt(t + 50_000), true); p += 8;
  v.setFloat64(p, 1234.5, true); p += 8;
  v.setUint8(p, 0); p += 1;
  v.setFloat64(p, 0, true);
  return frameRecord(payload);
}

/** One complete hour file containing every record kind, with two flow minutes (at +0m and +30m). */
function fullHourBuffer(hour: number): ArrayBuffer {
  return encodeHourFile(hour, [
    encodeColumn(INST, hour, STEP),
    encodeFlow(INST, hour, 10_000, 4_000, 80_000),
    encodeFlow(INST, hour + 30 * MIN_MS, 20_000, 5_000, 80_500),
    encodeLiquidation(INST, hour + 1_000),
    encodeOi('binance', hour),
    encodePrint(INST, hour + 2_000),
    encodeCoverage(INST, hour, hour + HOUR_MS),
    encodeFootprint(INST, hour, STEP),
    encodeAbsorptionMinute(INST, hour),
  ]);
}

type Fetcher = NonNullable<Parameters<typeof importHistory>[0]['fetcher']>;

function makeFetcher(latest: HistoryLatest, files: ReadonlyMap<number, ArrayBuffer>, opts: { delayMs?: number } = {}) {
  const fetched: { url: string; priority?: 'low' }[] = [];
  let inFlight = 0, maxInFlight = 0;
  const fetcher: Fetcher = async (url, init) => {
    fetched.push({ url, priority: init.priority });
    if (url.endsWith('/latest.json')) {
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => latest,
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    }
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (opts.delayMs) await new Promise<void>(resolve => setTimeout(resolve, opts.delayMs));
      const match = /\/m1\/(\d+)\.bin$/.exec(url);
      const hour = match ? Number(match[1]) : NaN;
      const buf = files.get(hour);
      if (!buf) {
        return {
          ok: false, status: 404,
          headers: { get: () => null },
          json: async () => null,
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        ok: true, status: 200,
        headers: { get: name => name.toLowerCase() === 'cache-control' ? 'public, max-age=31536000, immutable' : null },
        json: async () => null,
        arrayBuffer: async () => buf.slice(0),
      };
    } finally {
      inFlight--;
    }
  };
  return { fetcher, fetched, maxInFlight: () => maxInFlight };
}

describe('flowRowsOnly', () => {
  it('keeps only flow minutes and hour, clearing all other recording arrays without mutating the input', () => {
    const decoded = decodeHour(fullHourBuffer(BASE_HOUR));
    assert.ok(decoded);
    assert.equal(decoded.columns.length, 1);
    assert.equal(decoded.rows.flow.length, 2);
    assert.equal(decoded.rows.liquidations.length, 1);
    assert.equal(decoded.rows.oi.length, 1);
    assert.equal(decoded.rows.prints.length, 1);
    assert.equal(decoded.rows.coverage.length, 1);
    assert.equal(decoded.rows.footprint.length, 1);
    assert.equal(decoded.rows.absorptionMinutes.length, 1);

    const stripped = flowRowsOnly(decoded.rows);
    assert.equal(stripped.hour, BASE_HOUR);
    assert.equal(stripped.flow.length, 2);
    assert.deepEqual(stripped.liquidations, []);
    assert.deepEqual(stripped.oi, []);
    assert.deepEqual(stripped.prints, []);
    assert.deepEqual(stripped.coverage, []);
    assert.deepEqual(stripped.footprint, []);
    assert.deepEqual(stripped.absorption, []);
    assert.deepEqual(stripped.absorptionMinutes, []);
    // Input was not mutated.
    assert.equal(decoded.rows.prints.length, 1);
    assert.equal(decoded.rows.footprint.length, 1);
  });
});

describe('importHistory with only: "flow"', () => {
  const h0 = BASE_HOUR;
  const h1 = BASE_HOUR + HOUR_MS;
  const h2 = BASE_HOUR + 2 * HOUR_MS;
  const h3 = BASE_HOUR + 3 * HOUR_MS;
  const now = h3 + HOUR_MS + 5 * MIN_MS;
  const latest: HistoryLatest = { v: 1, coin: 'BTC', first: h0, last: h3, open: null, steps: { [INST]: STEP } };
  const files = new Map<number, ArrayBuffer>([
    [h0, fullHourBuffer(h0)],
    [h1, fullHourBuffer(h1)],
    [h2, fullHourBuffer(h2)],
    [h3, fullHourBuffer(h3)],
  ]);

  it('adds only flow rows, never calls add, leaves read and held.imported empty, skips held hours, and reads one low-priority file at a time newest first', async () => {
    const held = heldOf([], [], [h3]);
    const mock = makeFetcher(latest, files, { delayMs: 2 });
    const addedColumns: HistoryColumn[] = [];
    let addCalls = 0;
    const receivedRows: HistoryRows[] = [];
    const landedCalls: [number, boolean][] = [];

    const done = await importHistory({
      url: 'https://history.example/btc',
      held,
      since: h1 + 15 * MIN_MS, // clips h1's +0m flow row, keeps h1's +30m and both of h2's
      now,
      only: 'flow',
      budgetMs: 2_000,
      retryMs: [],
      fetcher: mock.fetcher,
      add: cols => { addCalls++; addedColumns.push(...cols); return cols.length; },
      addRows: rows => { receivedRows.push(rows); return rows.flow.length; },
      landed: (hour, sealed) => landedCalls.push([hour, sealed]),
    });

    assert.equal(done.hours, 2);
    assert.equal(done.columns, 0);
    assert.equal(done.rows, 3); // 2 from h2 + 1 from h1 (+30m)
    assert.equal(done.failed, 0);
    assert.equal(done.over, 0);
    // Sealed immutable files must NOT be reported in `read` or added to `held.imported`.
    assert.deepEqual(done.read, []);
    assert.deepEqual([...held.imported], [h3]);
    // `add` was never called and received no columns.
    assert.equal(addCalls, 0);
    assert.equal(addedColumns.length, 0);
    // Hours already held (h3) and outside `since` (h0) were not fetched; h2 fetched before h1, one at a time, at low priority.
    const binFetches = mock.fetched.filter(f => f.url.endsWith('.bin'));
    assert.deepEqual(binFetches.map(f => f.url), [
      `https://history.example/btc/m1/${String(h2).padStart(13, '0')}.bin`,
      `https://history.example/btc/m1/${String(h1).padStart(13, '0')}.bin`,
    ]);
    assert.ok(binFetches.every(f => f.priority === 'low'));
    assert.equal(mock.maxInFlight(), 1);
    assert.deepEqual(landedCalls, [[h2, false], [h1, false]]);
    // Every `addRows` call carries only flow minutes.
    for (const rows of receivedRows) {
      assert.ok(rows.flow.length > 0);
      assert.deepEqual(rows.liquidations, []);
      assert.deepEqual(rows.oi, []);
      assert.deepEqual(rows.prints, []);
      assert.deepEqual(rows.coverage, []);
      assert.deepEqual(rows.footprint, []);
      assert.deepEqual(rows.absorption, []);
      assert.deepEqual(rows.absorptionMinutes, []);
    }
    assert.deepEqual(receivedRows.flatMap(r => r.flow.map(f => f.t)), [h2, h2 + 30 * MIN_MS, h1 + 30 * MIN_MS]);
  });

  it('a second extend pass skips hours read by the first extend when passed in held.imported', async () => {
    const readInVisit = new Set<number>([h3]);
    const mock1 = makeFetcher(latest, files);
    await importHistory({
      url: 'https://history.example/btc',
      held: heldOf([], [], readInVisit),
      since: h2,
      now,
      only: 'flow',
      budgetMs: 2_000,
      retryMs: [],
      fetcher: mock1.fetcher,
      add: () => 0,
      addRows: rows => rows.flow.length,
      landed: hour => { readInVisit.add(hour); },
    });
    assert.deepEqual(mock1.fetched.filter(f => f.url.endsWith('.bin')).map(f => f.url), [
      `https://history.example/btc/m1/${String(h2).padStart(13, '0')}.bin`,
    ]);

    const mock2 = makeFetcher(latest, files);
    const done2 = await importHistory({
      url: 'https://history.example/btc',
      held: heldOf([], [], readInVisit),
      since: h0,
      now,
      only: 'flow',
      budgetMs: 2_000,
      retryMs: [],
      fetcher: mock2.fetcher,
      add: () => 0,
      addRows: rows => rows.flow.length,
      landed: hour => { readInVisit.add(hour); },
    });
    assert.equal(done2.hours, 2);
    assert.deepEqual(done2.read, []);
    assert.deepEqual(mock2.fetched.filter(f => f.url.endsWith('.bin')).map(f => f.url), [
      `https://history.example/btc/m1/${String(h1).padStart(13, '0')}.bin`,
      `https://history.example/btc/m1/${String(h0).padStart(13, '0')}.bin`,
    ]);
  });

  it('preserves full import behaviour when only is absent', async () => {
    const held = heldOf([], [], [h3, h1, h0]);
    const mock = makeFetcher(latest, files);
    const receivedCols: HistoryColumn[] = [];
    const receivedRows: HistoryRows[] = [];

    const done = await importHistory({
      url: 'https://history.example/btc',
      held,
      since: h2,
      now,
      budgetMs: 2_000,
      retryMs: [],
      fetcher: mock.fetcher,
      add: cols => { receivedCols.push(...cols); return cols.length; },
      addRows: rows => { receivedRows.push(rows); return rows.flow.length; },
    });

    assert.equal(done.hours, 1);
    assert.equal(receivedCols.length, 1);
    assert.deepEqual(done.read, [h2]);
    assert.ok(held.imported.has(h2));
    assert.equal(receivedRows.length, 1);
    assert.equal(receivedRows[0]!.flow.length, 2);
    assert.equal(receivedRows[0]!.footprint.length, 1);
    assert.equal(receivedRows[0]!.prints.length, 1);
    assert.equal(receivedRows[0]!.liquidations.length, 1);
    assert.equal(receivedRows[0]!.oi.length, 1);
    assert.equal(receivedRows[0]!.coverage.length, 1);
    assert.equal(receivedRows[0]!.absorptionMinutes.length, 1);
  });
});

describe('flowExtendHours', () => {
  const now = Date.UTC(2026, 11, 19, 15, 30, 0);

  it('returns null for the map span (fresh phone default)', () => {
    assert.equal(flowExtendHours('map', now, now - 3 * HOUR_MS), null);
    assert.equal(flowExtendHours('map', now, Infinity), null);
  });

  it('maps fixed spans to ceil(span / 1h) + 1 when the window reaches before earliest', () => {
    assert.equal(flowExtendHours('4h', now, now - 3 * HOUR_MS), 5);
    assert.equal(flowExtendHours('24h', now, now - 3 * HOUR_MS), 25);
    assert.equal(flowExtendHours('24h', now, now - 5 * HOUR_MS), 25);
    assert.equal(flowExtendHours('1h', now, now - 30 * MIN_MS), 2);
  });

  it('returns null when earliest already covers the span within the slack margin', () => {
    assert.equal(flowExtendHours('5m', now, now - 3 * HOUR_MS), null);
    assert.equal(flowExtendHours('15m', now, now - 3 * HOUR_MS), null);
    assert.equal(flowExtendHours('1h', now, now - 3 * HOUR_MS), null);
    assert.equal(flowExtendHours('4h', now, now - 4 * HOUR_MS), null);
    assert.equal(flowExtendHours('4h', now, now - 4 * HOUR_MS + FLOW_EXTEND_SLACK_MS), null);
    assert.equal(flowExtendHours('4h', now, now - 4 * HOUR_MS + FLOW_EXTEND_SLACK_MS + 1), 5);
    assert.equal(flowExtendHours('24h', now, now - 24 * HOUR_MS), null);
    assert.equal(flowExtendHours('24h', now, now - 24 * HOUR_MS + FLOW_EXTEND_SLACK_MS), null);
    assert.equal(flowExtendHours('24h', now, now - 24 * HOUR_MS + FLOW_EXTEND_SLACK_MS + 1), 25);
  });

  it('asks for the span hours when no flow is held yet (earliest is non-finite)', () => {
    assert.equal(flowExtendHours('4h', now, Infinity), 5);
    assert.equal(flowExtendHours('24h', now, Infinity), 25);
    assert.equal(flowExtendHours('4h', now, Number.NaN), 5);
  });
});
