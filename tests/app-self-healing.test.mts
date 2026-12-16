import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoverageAnswer, CoverageInstrument } from '../src/shared/coverage.ts';
import type { FlowFrame, FlowMinutesFrame } from '../src/shared/flow.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';
import type { Print } from '../src/shared/prints.ts';
import type { ColumnSet, ColumnsFrame } from '../src/shared/columns.ts';
import { LT_LENGTH } from '../src/shared/lt-sample.ts';
import { decodeColumns, encodeColumns } from '../src/shared/wire.ts';
import { ChartHistory } from '../src/app/archive/chart-history.ts';
import { mergeLiquidations } from '../src/app/archive/gap-plan.ts';
import type { ArchiveWorker } from '../src/app/archive/archive-client.ts';
import { buffersOf, type ArchiveIn, type ArchiveOut } from '../src/app/archive/archive-protocol.ts';
import { ArchiveColumns, type TileFetch } from '../src/app/archive/archive-source.ts';
import { TileGapHealer, updateGapSpans } from '../src/app/archive/tile-healer.ts';
import { packMs, packStartOf } from '../src/app/archive/tiles.ts';
import { RecordedColumns, toStore, withMissing } from '../src/app/worker/column-store.ts';
import { Hub } from '../src/app/hub.ts';
import { Store, initialState } from '../src/app/store.ts';
import type { BootstrapState, DataSource, FootprintResponse } from '../src/app/source.ts';
import { encodeTile } from './archive-encoder.mts';

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const OPEN = Date.UTC(2026, 11, 10, 12, 0);
const NOW = OPEN + 20 * MINUTE;
const PERP = 'binance:BTCUSDT', SPOT_A = 'binancespot:BTCUSDT', SPOT_S = 'binance:BTCUSDT:spot', BYBIT = 'bybit:BTCUSDT', MEXC = 'mexc:BTCUSDT';
const SETS = { cflow: 8 * DAY, cwide: 8 * DAY, cbars: DAY, crowswide: DAY, crows: 4 * HOUR, cbig: DAY, cbigwide: 8 * DAY, cliq: DAY };

type Column = Float32Array | Float64Array | Uint32Array | Int32Array | Uint16Array | Uint8Array | BigUint64Array;
const ALL = (1n << 60n) - 1n;
const f32 = (n: number, v: number): Float32Array => new Float32Array(n).fill(v);

function chartFile(start: number, blocks: { hour: number; names: string[]; columns: Column[] }[]): ArrayBuffer {
  const out: number[] = [], u = (n: number, width: number): void => { for (let i = 0; i < width; i++) out.push(Math.floor(n / 2 ** (8 * i)) % 256); };
  out.push(0x48, 0x4c, 0x4d, 0x58); u(1, 2); u(0, 2); u(start, 8);
  for (const b of blocks) {
    const at = out.length; u(0, 4); u(b.hour, 8); u(b.names.length, 1);
    for (const name of b.names) { u(name.length, 1); for (const c of name) out.push(c.charCodeAt(0)); }
    u(b.columns.length, 1);
    for (const c of b.columns) {
      const w = c.BYTES_PER_ELEMENT, bytes = new Uint8Array(c.buffer, c.byteOffset, c.byteLength);
      u(w, 1); u(c.length, 4);
      for (let k = 0; k < w; k++) for (let j = k; j < bytes.length; j += w) out.push(bytes[j]!);
    }
    const len = out.length - at - 4;
    for (let i = 0; i < 4; i++) out[at + i] = Math.floor(len / 256 ** i) % 256;
  }
  return new Uint8Array(out).buffer;
}

function flowBlock(hour: number, names: string[], buyVal: number, sellVal: number, pxVal = 90_000, mask = ALL): { hour: number; names: string[]; columns: Column[] } {
  const masks = new BigUint64Array(names.length).fill(mask);
  let bits = 0;
  for (let m = 0; m < 60; m++) if ((mask >> BigInt(m)) & 1n) bits++;
  const n = names.length * bits;
  return { hour, names, columns: [masks, f32(n, buyVal), f32(n, sellVal), f32(n, pxVal)] };
}

function totalsBlock(hour: number, unit: number, names: string[], buyVal: number, sellVal: number): { hour: number; names: string[]; columns: Column[] } {
  const n = names.length * (60 / unit);
  return {
    hour, names,
    columns: [
      new BigUint64Array(names.length).fill(ALL),
      new BigUint64Array(names.length).fill(ALL),
      f32(n, buyVal), f32(n, sellVal), f32(n, 90_000), f32(n, 90_000),
      new Uint32Array(n).fill(4), new Uint32Array(n).fill(2),
      ...Array.from({ length: 16 }, (_, k) => f32(n, k === 0 ? buyVal : k === 8 ? sellVal : 0)),
    ],
  };
}

function rowsBlock(hour: number, unit: number, names: string[], height: number, buyVal: number, sellVal: number): { hour: number; names: string[]; columns: Column[] } {
  const slots = 60 / unit, mask = (1n << BigInt(slots)) - 1n, total = names.length * slots;
  return {
    hour, names,
    columns: [
      new Float64Array([height]),
      new BigUint64Array(names.length).fill(mask),
      new Uint16Array(total).fill(1),
      new Int32Array(total).fill(Math.round(90_000 / height)),
      f32(total, buyVal), f32(total, sellVal),
    ],
  };
}

function putChart(files: Map<string, ArrayBuffer | number>, set: keyof typeof SETS, blocks: { hour: number; names: string[]; columns: Column[] }[]): void {
  const span = SETS[set];
  for (const start of new Set(blocks.map(b => Math.floor(b.hour / span) * span))) {
    files.set(`${set}/${start}.bin`, chartFile(start, blocks.filter(b => Math.floor(b.hour / span) * span === start)));
  }
}

type MinuteSpec = 'recorded' | 'empty' | 'partial' | 'unknown' | 'missing';
function makeCoverage(stateAt: (id: string, m: number) => MinuteSpec, clock: { now: number }): NonNullable<DataSource['coverage']> {
  return async (ids, metric, from, to): Promise<CoverageAnswer> => {
    const a = Math.floor(from / MINUTE) * MINUTE, b = Math.ceil(to / MINUTE) * MINUTE;
    const instruments: CoverageInstrument[] = ids.map(id => {
      const seconds: number[] = [], held: boolean[] = [];
      for (let m = a; m < b; m += MINUTE) {
        const s = stateAt(id, m);
        if (s === 'recorded') { seconds.push(60); held.push(true); }
        else if (s === 'empty') { seconds.push(60); held.push(false); }
        else if (s === 'partial') { seconds.push(30); held.push(true); }
        else if (s === 'unknown') { seconds.push(0); held.push(true); }
        else { seconds.push(0); held.push(false); }
      }
      return { id, spans: [], recovered: [], seconds, held };
    });
    return { metric, from: a, to: b, asOf: clock.now, instruments };
  };
}

const tick = (ms = 5): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

test('server 24h flow() heals missing minutes non-blocking (local-first then background onFlowChange) and preserves covered/local-only markets', async () => {
  const files = new Map<string, ArrayBuffer | number>();
  const clock = { now: NOW };
  const gapFrom = OPEN - 3 * HOUR, gapTo = OPEN - 2 * HOUR;
  const from = OPEN - 4 * HOUR, to = OPEN;
  putChart(files, 'cflow', [flowBlock(gapFrom, [PERP, SPOT_A], 120, 60, 91_000)]);

  const asked: string[] = [];
  let releaseCflow!: () => void;
  const gate = new Promise<void>(resolve => { releaseCflow = resolve; });

  const makeOwnFlow = (): FlowFrame => {
    const n = (to - from) / 1_000;
    const mk = (id: string, bVal: number, sVal: number): FlowFrame['instruments'][number] => {
      const buy = new Float32Array(n), sell = new Float32Array(n), px = new Float32Array(n);
      for (let m = from; m < to; m += MINUTE) {
        if (m >= gapFrom && m < gapTo) continue;
        const base = (m - from) / 1_000;
        for (let k = 0; k < 60; k++) { buy[base + k] = bVal; sell[base + k] = sVal; px[base + k] = 90_000; }
      }
      return { id, t0: from, buy, sell, px };
    };
    return { from, to, instruments: [mk(PERP, 1, 0.5), mk(SPOT_S, 2, 1), mk(MEXC, 3, 1)] };
  };

  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async () => makeOwnFlow(),
    coverage: makeCoverage((id, m) => (m >= gapFrom && m < gapTo ? 'missing' : id === SPOT_A ? 'missing' : 'recorded'), clock),
  } as unknown as DataSource;

  let changes = 0, flowChanges = 0;
  const history = new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => {
      asked.push(url);
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      await gate;
      const key = url.slice(url.indexOf('/btc/') + 5);
      const body = files.get(key);
      return body instanceof ArrayBuffer ? new Response(body) : new Response(null, { status: 404 });
    },
  });
  history.onChange = () => { changes++; };
  history.onFlowChange = () => { flowChanges++; };
  await tick();
  assert.equal(changes, 1);

  // First call: cold cache -> returns local server frame immediately without waiting on remote gate!
  const first = await source.flow([PERP, SPOT_S, MEXC], from, to);
  const gapSec = (gapFrom - from) / 1_000;
  assert.equal(first.instruments.find(s => s.id === PERP)!.buy[gapSec], 0, 'unblocked local frame returned while cflow is still in flight');
  assert.equal(flowChanges, 0);

  // Release remote cflow fetch -> fires narrow onFlowChange (NOT full onChange).
  releaseCflow();
  await tick(15);
  assert.equal(flowChanges, 1, 'narrow flow reload fired when cflow landed');
  assert.equal(changes, 1, 'unrelated panes were not invalidated');

  // Second call: warm cache -> synchronously healed!
  const healed = await source.flow([PERP, SPOT_S, MEXC], from, to);
  const perp = healed.instruments.find(s => s.id === PERP)!;
  const spot = healed.instruments.find(s => s.id === SPOT_S)!;
  const mexc = healed.instruments.find(s => s.id === MEXC)!;
  assert.equal(perp.buy[gapSec], 2, '120 / 60 spread evenly per second');
  assert.equal(perp.sell[gapSec], 1, '60 / 60 spread evenly per second');
  assert.equal(perp.px![gapSec], 91_000, 'minute price preserved across gap');
  assert.equal(perp.buy[0], 1, 'covered minute before gap untouched');
  assert.equal(perp.buy[(gapTo - from) / 1_000], 1, 'covered minute after gap untouched');
  assert.equal(spot.buy[gapSec], 2, 'server Binance spot alias healed');
  assert.equal(mexc.buy[gapSec], 0, 'local-only venue stays untouched during gap');
  assert.equal(mexc.buy[0], 3, 'local-only venue kept before gap');
});

test('covered quiet (empty), partial boundary, and legacy (unknown) minutes trigger zero remote fetches and stay untouched; mutual outage stays 0', async () => {
  const files = new Map<string, ArrayBuffer | number>();
  const clock = { now: NOW };
  const from = OPEN - 2 * HOUR, to = OPEN;
  // cflow only has bit 0 set (minute 0 of OPEN - 2h); minute 1 is a mutual remote outage (bit 1 unset).
  putChart(files, 'cflow', [flowBlock(from, [PERP], 600, 300, 92_000, 1n)]);

  const asked: string[] = [];
  const stateMap = new Map<number, MinuteSpec>([
    [from, 'empty'],
    [from + MINUTE, 'partial'],
    [from + 2 * MINUTE, 'unknown'],
  ]);
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async (): Promise<FlowFrame> => ({ from, to, instruments: [{ id: PERP, t0: from, buy: new Float32Array((to - from) / 1000), sell: new Float32Array((to - from) / 1000), px: new Float32Array((to - from) / 1000) }] }),
    coverage: makeCoverage((_id, m) => stateMap.get(m) ?? 'recorded', clock),
  } as unknown as DataSource;

  new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => {
      asked.push(url);
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      const body = files.get(url.slice(url.indexOf('/btc/') + 5));
      return body instanceof ArrayBuffer ? new Response(body) : new Response(null, { status: 404 });
    },
  });
  await tick();
  await source.flow([PERP], from, to);
  assert.equal(asked.filter(u => u.includes('/cflow/')).length, 0, 'zero cflow fetches when no minute is missing');

  // Now test mutual outage: minute 0 and minute 1 are missing locally, but cflow only has bit 0 set.
  stateMap.set(from, 'missing');
  stateMap.set(from + MINUTE, 'missing');
  const source2 = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async (): Promise<FlowFrame> => ({ from, to, instruments: [{ id: PERP, t0: from, buy: new Float32Array((to - from) / 1000), sell: new Float32Array((to - from) / 1000), px: new Float32Array((to - from) / 1000) }] }),
    coverage: makeCoverage((_id, m) => stateMap.get(m) ?? 'recorded', clock),
  } as unknown as DataSource;
  new ChartHistory(source2, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => url.endsWith('/latest.json')
      ? Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` })
      : new Response(files.get(url.slice(url.indexOf('/btc/') + 5)) as ArrayBuffer),
  });
  await tick();
  await source2.flow([PERP], from, to); // kicks off bg fetch
  await tick(15);
  const res = await source2.flow([PERP], from, to);
  const s = res.instruments[0]!;
  assert.equal(s.buy[0], 10, 'minute 0 healed from cflow (600/60)');
  assert.equal(s.buy[60], 0, 'minute 1 mutual remote outage stays 0');
});

test('server flowMinutes() heals interior downtime gaps and preserves local covered minutes without double-counting dual Binance spot aliases', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  const from = OPEN - 5 * HOUR, to = OPEN, gapFrom = OPEN - 3 * HOUR, gapTo = OPEN - 2 * HOUR;
  putChart(files, 'cflow', [OPEN - 5 * HOUR, OPEN - 4 * HOUR, OPEN - 3 * HOUR, OPEN - 2 * HOUR, OPEN - HOUR].map(h => flowBlock(h, [PERP, SPOT_A], 90, 30, 91_000)));
  const ownT0 = OPEN - 4 * HOUR, n = (to - ownT0) / MINUTE;
  const makeLocal = (id: string): FlowMinutesFrame['instruments'][number] => {
    const buy = f32(n, 10), sell = f32(n, 5), px = f32(n, 90_000), lo = f32(n, -2), hi = f32(n, 8);
    for (let i = (gapFrom - ownT0) / MINUTE; i < (gapTo - ownT0) / MINUTE; i++) { buy[i] = 0; sell[i] = 0; px[i] = 0; lo[i] = 0; hi[i] = 0; }
    return { id, t0: ownT0, buy, sell, px, lo, hi };
  };
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async () => ({ from, to, instruments: [] }),
    flowMinutes: async (): Promise<FlowMinutesFrame> => ({ from, to, instruments: [makeLocal(PERP), makeLocal(SPOT_A)] }),
    coverage: makeCoverage((id, m) => (m < ownT0 || (m >= gapFrom && m < gapTo) ? 'missing' : id === SPOT_S ? 'missing' : 'recorded'), clock),
  } as unknown as DataSource;
  new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => url.endsWith('/latest.json')
      ? Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` })
      : new Response(files.get(url.slice(url.indexOf('/btc/') + 5)) as ArrayBuffer),
  });
  await tick();
  const res = await source.flowMinutes!([PERP, SPOT_A, SPOT_S], from, to);
  const perp = res.instruments.find(s => s.id === PERP)!;
  const spotA = res.instruments.find(s => s.id === SPOT_A)!;
  assert.equal(res.instruments.find(s => s.id === SPOT_S), undefined, 'inactive Binance spot alias is not duplicated');
  assert.equal(perp.t0, from);
  assert.equal(perp.buy[0], 90, 'pre-server hour filled from cflow');
  assert.equal(perp.buy[60], 10, 'covered hour kept local');
  assert.equal(perp.lo[60], -2, 'covered hour keeps exact intra-minute lo');
  assert.equal(perp.buy[120], 90, 'interior gap hour healed from cflow');
  assert.equal(perp.lo[120], 0, 'healed minute lo = min(0, delta)');
  assert.equal(perp.hi[120], 60, 'healed minute hi = max(0, delta)');
  assert.equal(perp.buy[180], 10, 'post-gap hour kept local');
  assert.equal(spotA.buy[120], 90, 'active binancespot alias healed');
  assert.equal(spotA.buy[60], 10, 'active binancespot alias kept local on covered minutes');

  // Recorded quiet (`empty`) hour before ownT0 inside server retention MUST NOT be overwritten from cflow (Sol P2 #5).
  const quietSrc = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async () => ({ from, to, instruments: [] }),
    flowMinutes: async (): Promise<FlowMinutesFrame> => ({ from, to, instruments: [makeLocal(PERP)] }),
    coverage: makeCoverage((_id, m) => (m < ownT0 ? 'empty' : 'recorded'), clock),
  } as unknown as DataSource;
  new ChartHistory(quietSrc, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => url.endsWith('/latest.json')
      ? Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` })
      : new Response(files.get(url.slice(url.indexOf('/btc/') + 5)) as ArrayBuffer),
  });
  await tick();
  const quietRes = await quietSrc.flowMinutes!([PERP], from, to);
  assert.equal(quietRes.instruments[0]!.t0, ownT0, 'recorded quiet hour before first trade is not overwritten by archive');
});

test('server footprint() heals mixed boundary slots with cbars/crows and whole 15m middle slots with cwide/crowswide without fetching middle fine files', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  // Shutdown spans 10 hours: from OPEN - 11h + 7m (boundary hour 1) through OPEN - 1h + 23m (boundary hour 2).
  // Middle 9 hours are whole 15m missing slots -> cwide/crowswide only; crows must NOT be fetched for the middle!
  const gapStart = OPEN - 11 * HOUR + 7 * MINUTE, gapEnd = OPEN - 1 * HOUR + 23 * MINUTE;
  const from = OPEN - 12 * HOUR, to = OPEN;
  const hours: number[] = [];
  for (let h = from; h < to; h += HOUR) hours.push(h);
  putChart(files, 'cwide', hours.map(h => totalsBlock(h, 15, [PERP, BYBIT], 150, 75)));
  putChart(files, 'crowswide', hours.map(h => rowsBlock(h, 15, [PERP, BYBIT], 8, 150, 75)));
  putChart(files, 'cbars', [OPEN - 11 * HOUR, OPEN - 1 * HOUR].map(h => totalsBlock(h, 1, [PERP, BYBIT], 10, 5)));
  putChart(files, 'crows', [OPEN - 11 * HOUR, OPEN - 1 * HOUR].map(h => rowsBlock(h, 1, [PERP, BYBIT], 4, 10, 5)));

  const asked: string[] = [];
  const source = {
    kind: 'server' as const,
    prints: async () => [],
    flow: async () => ({ from, to, instruments: [] }),
    coverage: makeCoverage((_id, m) => (m >= gapStart && m < gapEnd ? 'missing' : 'recorded'), clock),
    footprint: async (_inst: string, _tf: string, qFrom: number, qTo: number, _step: number, _cuts: unknown, _budget?: number, venues?: boolean, sums?: boolean): Promise<FootprintResponse> => {
      const bars: FootprintResponse['bars'] = [];
      for (let h = Math.floor(qFrom / HOUR) * HOUR; h < qTo; h += HOUR) {
        let localMins = 0;
        for (let m = h; m < h + HOUR; m += MINUTE) if (m < gapStart || m >= gapEnd) localMins++;
        if (localMins > 0) {
          bars.push({
            t: h,
            rows: sums ? [] : [[90_000, localMins * 20, localMins * 10]],
            buyUsd: localMins * 20, sellUsd: localMins * 10, minutes: localMins,
            stats: { buyN: localMins, sellN: localMins, buy: [localMins * 20, 0, 0, 0, 0, 0, 0, 0], sell: [localMins * 10, 0, 0, 0, 0, 0, 0, 0] },
            over: [1, 2],
            ...(sums ? { buyCoin: 0, sellCoin: 0 } : {}),
            ...(venues ? { venueRows: [[0, localMins * 20, localMins * 10]] } : {}),
          });
        }
      }
      return { step: 4, fine: 1, bars, from: qFrom, ...(venues ? { venues: [MEXC] } : {}), ...(sums ? { totals: true, coins: true } : {}) };
    },
  } as unknown as DataSource;

  new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => {
      asked.push(url);
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      const body = files.get(url.slice(url.indexOf('/btc/') + 5));
      return body instanceof ArrayBuffer ? new Response(body) : new Response(null, { status: 404 });
    },
  });
  await tick();

  const ans = await source.footprint(`${PERP},${BYBIT},${MEXC}`, '1h', from, to, 4, [50_000], 60_000, true, false);
  // Check untouched first hour keeps its exact `over` and local stats.
  const untouched = ans.bars.find(b => b.t === OPEN - 12 * HOUR)!;
  assert.deepEqual(untouched.over, [1, 2], 'untouched bar keeps exact local over cuts');
  assert.equal(untouched.older, undefined);
  // Check boundary hour 1 (OPEN - 11h): 7 local mins + 8 fine mins (07..14) + 3 wide slots (15..59) = 60 mins!
  const b1 = ans.bars.find(b => b.t === OPEN - 11 * HOUR)!;
  assert.equal(b1.minutes, 60, 'boundary hour reaches 60 minutes without double-counting');
  assert.equal(b1.older, true, 'healed bar marked older so FootprintData does not trigger redo loop');
  assert.equal(b1.over, undefined, 'healed bar omits incomplete local over cuts');
  // Local: 7*20 = 140; fine: 8 mins * 2 markets * 10 = 160; wide: 3 slots * 2 markets * 150 = 900 => 1200!
  assert.equal(b1.buyUsd, 140 + 160 + 900);
  // Check completely missing middle hour (OPEN - 6h): 4 wide slots * 2 markets * 150 = 1200!
  const mid = ans.bars.find(b => b.t === OPEN - 6 * HOUR)!;
  assert.equal(mid.minutes, 60);
  assert.equal(mid.buyUsd, 1200);
  assert.ok(mid.rows.length > 0, 'middle gap bar has healed price rows');
  // Verify middle 4h `crows` block (OPEN - 8h) was NEVER fetched!
  const crowsUrls = asked.filter(u => u.includes('/crows/'));
  const midCrowsStart = Math.floor((OPEN - 6 * HOUR) / SETS.crows) * SETS.crows;
  assert.ok(!crowsUrls.some(u => u.includes(`/${midCrowsStart}.bin`)), `middle crows file should not be fetched: ${crowsUrls.join(', ')}`);
});

test('prints() and liquidations() heal corroborated gaps, ignore permanently disabled venues, and dedupe late boundary liquidations', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  const from = OPEN - 4 * HOUR, to = OPEN, gapFrom = OPEN - 2 * HOUR, gapTo = OPEN - 1 * HOUR;

  // Put archived prints & liquidations both inside the gap and outside the gap (and for a disabled venue OKX outside the gap).
  const OKX = 'okx:BTC-USDT-SWAP', HL = 'hyperliquid:BTC-PERP';
  putChart(files, 'cbig', [
    {
      hour: gapFrom, names: [PERP, SPOT_A, OKX],
      columns: [new Float32Array([300_000]), new Uint32Array([10_000, 20_000]), new Uint8Array([1, 2]), new Float64Array([90_000, 90_010]), new Float64Array([500_000, 600_000]), new Uint32Array([2, 1]), new Float32Array([89_990, 90_010]), new Float32Array([90_010, 90_010])],
    },
    {
      hour: OPEN - 3 * HOUR, names: [PERP, OKX],
      columns: [new Float32Array([0]), new Uint32Array([15_000, 25_000]), new Uint8Array([1, 3]), new Float64Array([89_000, 89_000]), new Float64Array([400_000, 450_000]), new Uint32Array([1, 1]), new Float32Array([89_000, 89_000]), new Float32Array([89_000, 89_000])],
    },
  ]);
  putChart(files, 'cliq', [
    {
      hour: gapFrom, names: [PERP, OKX],
      columns: [
        // 3 liquidations inside gap: (1) exact dup of late local liq, (2) fuzzy dup (±400ms, 0.2% USD), (3) genuinely missed liq!
        new Uint32Array([5_000, 15_400, 90_000]),
        new Uint8Array([2, 0, 2]), // PERP long fill, PERP short fill, PERP long fill
        new Float64Array([90_000, 90_050, 89_900]),
        new Float64Array([100_000, 200_400, 350_000]),
        new Float64Array([90_000, 90_050, 89_900]),
      ],
    },
    {
      hour: OPEN - 3 * HOUR, names: [OKX],
      columns: [new Uint32Array([5_000]), new Uint8Array([2]), new Float64Array([89_500]), new Float64Array([80_000]), new Float64Array([89_500])],
    },
  ]);

  const ownPrints: Print[] = [{ t: OPEN - 3 * HOUR + 15_000, id: PERP, side: 'buy', price: 89_000, usd: 400_000 }];
  const ownLiqs: Liquidation[] = [
    { t: gapFrom + 5_000, id: PERP, side: 'long', price: 90_000, usd: 100_000, reported: 90_000, kind: 'fill' },
    { t: gapFrom + 15_000, id: PERP, side: 'short', price: 90_050, usd: 200_000, reported: 90_050, kind: 'fill' },
  ];

  // OKX is permanently disabled (missing everywhere), while PERP & SPOT_A are active except during [gapFrom, gapTo).
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [{ t: OPEN - 4 * HOUR, rows: [], buyUsd: 1, sellUsd: 1, minutes: 60 }, { t: OPEN - 3 * HOUR, rows: [], buyUsd: 1, sellUsd: 1, minutes: 60 }, { t: OPEN - 1 * HOUR, rows: [], buyUsd: 1, sellUsd: 1, minutes: 60 }] }),
    prints: async () => [...ownPrints],
    printsOf: async (_from: number, _to: number, min: number, only: { ids: readonly string[] }) => ({ prints: ownPrints.filter(p => only.ids.includes(p.id)), floor: min, final: true, everyone: ownPrints }),
    liquidations: async () => [...ownLiqs],
    flow: async () => ({ from, to, instruments: [] }),
    coverage: makeCoverage((id, m) => id === HL ? 'recorded' : (id === PERP || id === SPOT_A) ? (m >= gapFrom && m < gapTo ? 'missing' : 'recorded') : 'missing', clock),
  } as unknown as DataSource;

  const asked: string[] = [];
  new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => {
      asked.push(url);
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      const body = files.get(url.slice(url.indexOf('/btc/') + 5));
      return body instanceof ArrayBuffer ? new Response(body) : new Response(null, { status: 404 });
    },
  });
  await tick();

  const prints = await source.prints(from, to, 10_000);
  assert.equal(prints.length, 3, '1 local print + 2 healed gap prints (disabled OKX outside gap NOT injected)');
  assert.ok(prints.some(p => p.id === SPOT_A && p.t === gapFrom + 20_000), 'Binance spot print emitted under active binancespot alias');
  assert.ok(!prints.some(p => p.id === OKX && p.t < gapFrom), 'disabled OKX print outside gap excluded');
  // Of some markets: the hole of one of them is filled, from the size its hours' files hold them all; another's hole is nothing to a row without it.
  // (Hyperliquid's recording went on through it here.)
  const some = async (ids: string[]) => { const got = await source.printsOf!(OPEN - 3 * HOUR, to, 10_000, { max: Infinity, ids }); return [got.prints.map(p => p.usd), got.floor, got.everyone !== undefined]; };
  assert.deepEqual(await some([PERP]), [[400_000, 500_000], 300_000, false]); assert.deepEqual(await some([HL]), [[], 10_000, false], 'what the hole lacks of the other is not handed on to its row');
  assert.equal((await source.printsOf!(gapTo, to, 10_000, { max: Infinity, ids: [HL] })).everyone, ownPrints, 'after the hole it is');

  const liqs = await source.liquidations!(from, to, 10_000);
  assert.equal(liqs.length, 3, '2 local liqs + 1 genuinely missed gap liq (exact & fuzzy dups dropped, disabled OKX outside gap excluded)');
  assert.ok(liqs.some(l => l.t === gapFrom + 90_000 && l.usd === 350_000));

  // Verify healthy 24/7 window (only OPEN - 3h..OPEN - 2h, where active venues are covered and OKX is disabled) makes ZERO remote fetches!
  asked.length = 0;
  await source.prints(OPEN - 3 * HOUR, OPEN - 2 * HOUR, 10_000);
  await source.liquidations!(OPEN - 3 * HOUR, OPEN - 2 * HOUR, 10_000);
  assert.equal(asked.filter(u => u.includes('/cbig/') || u.includes('/cliq/')).length, 0, 'disabled venue on healthy PC triggers zero remote fetches');
});

test('stale edge copy missing expected final hour is not pinned as final and retries after 5m; through advancement fires narrow onFlowChange only when pending', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  const dayStart = Math.floor((OPEN - 2 * DAY) / DAY) * DAY;
  // Stale edge copy: only contains hour 0 of dayStart, missing expectedLast (dayStart + 23h)!
  files.set(`cbars/${dayStart}.bin`, chartFile(dayStart, [totalsBlock(dayStart, 1, [PERP], 10, 5)]));
  let through = OPEN;
  let cbarsFetches = 0;
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async () => ({ from: OPEN - HOUR, to: OPEN + HOUR, instruments: [] }),
    coverage: makeCoverage((_id, m) => (m >= OPEN && m < OPEN + 15 * MINUTE ? 'missing' : 'recorded'), clock),
  } as unknown as DataSource;

  let changes = 0, flowChanges = 0;
  const history = new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => {
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      if (url.includes('/cbars/')) cbarsFetches++;
      const body = files.get(url.slice(url.indexOf('/btc/') + 5));
      return body instanceof ArrayBuffer ? new Response(body) : new Response(null, { status: 404 });
    },
  });
  history.onChange = () => { changes++; };
  history.onFlowChange = () => { flowChanges++; };
  await tick();
  assert.equal(changes, 1);

  // Ask for a 5m bar in dayStart (forces `cbars` fetch) -> receives stale edge copy missing hour 23.
  await source.footprint(PERP, '5m', dayStart, dayStart + HOUR, 1_000_000, [], 60_000, false, true);
  assert.equal(cbarsFetches, 1);
  // Immediately asking again reuses cached stale copy (bounded, no hammer).
  await source.footprint(PERP, '5m', dayStart, dayStart + HOUR, 1_000_000, [], 60_000, false, true);
  assert.equal(cbarsFetches, 1);
  // After 5m (Cloudflare edge TTL), stale copy is re-fetched and now includes hour 23 -> pinned as final!
  files.set(`cbars/${dayStart}.bin`, chartFile(dayStart, [totalsBlock(dayStart, 1, [PERP], 10, 5), totalsBlock(dayStart + 23 * HOUR, 1, [PERP], 10, 5)]));
  clock.now += 6 * MINUTE;
  await source.footprint(PERP, '5m', dayStart, dayStart + HOUR, 1_000_000, [], 60_000, false, true);
  assert.equal(cbarsFetches, 2, 'stale edge copy was retried after 5m TTL');
  clock.now += 10 * MINUTE;
  await source.footprint(PERP, '5m', dayStart, dayStart + HOUR, 1_000_000, [], 60_000, false, true);
  assert.equal(cbarsFetches, 2, 'complete settled file is now pinned as final');

  // Pending flow gap past `through`: ask flow() covering [OPEN, OPEN + 15m) where coverage is missing.
  await source.flow([PERP], OPEN - HOUR, OPEN + HOUR);
  // Advance clock 25m and advance `through` by 1h -> fires narrow onFlowChange!
  through = OPEN + HOUR;
  clock.now += 25 * MINUTE;
  void history.first; // triggers background latest.json refresh
  await tick(10);
  assert.equal(flowChanges, 1, 'advancing through past pending flow gap fires narrow onFlowChange');
  assert.equal(changes, 1, 'did not trigger full onChange');
});

test('Hub ensureFlow and ensureFlowMinutes generation guards drop stale in-flight responses after flowChanged()', async () => {
  class FakeWorker { onmessage: ((e: { data: unknown }) => void) | null = null; postMessage(): void {} }
  const prevWorker = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  try {
    let resolveFlow!: (f: FlowFrame) => void;
    let resolveMinutes!: (f: FlowMinutesFrame) => void;
    const from = OPEN - 2 * HOUR, to = OPEN;
    const source = {
      kind: 'server' as const,
      venues: { catalog: async () => ({ venues: [], limit: null, recommendedKnown: true }), apply: async () => {} },
      bootstrap: async (): Promise<BootstrapState> => ({ asOf: 0, now: NOW, dataMode: 'server', markPrice: 90_000, markInstrumentId: PERP, markets: [{ instrumentId: PERP }], layers: {}, steps: {}, recorded: {}, columnMs: MINUTE, timeframes: [], oiReferences: [] }),
      connect: () => ({ close() {}, tape() {} }),
      candles: async () => [],
      oi: async () => [],
      longShort: async () => ({ status: 'empty', rows: [], periodMs: 300_000 }),
      prints: async () => [],
      columns: async () => ({ from: 0, to: 0, stepMs: MINUTE, instruments: [] }),
      footprint: async () => ({ step: 4, fine: 1, bars: [] }),
      flow: () => new Promise<FlowFrame>(resolve => { resolveFlow = resolve; }),
      flowMinutes: () => new Promise<FlowMinutesFrame>(resolve => { resolveMinutes = resolve; }),
    } as unknown as DataSource;

    const hub = new Hub(new Store(initialState()), source);
    const p1 = hub.ensureFlow([PERP], from);
    const p2 = hub.ensureFlowMinutes([PERP], from, to);
    // Invalidate while both requests are in flight (e.g. Plus revoked or new file landed).
    hub.flowChanged();
    resolveFlow({ from, to, instruments: [{ id: PERP, t0: from, buy: f32(60, 999), sell: f32(60, 0), px: f32(60, 90_000) }] });
    resolveMinutes({ from, to, instruments: [{ id: PERP, t0: from, buy: f32(60, 999), sell: f32(60, 0), px: f32(60, 90_000), lo: f32(60, 0), hi: f32(60, 999) }] });
    await Promise.all([p1, p2]);
    assert.equal(hub.flow.get(PERP), undefined, 'stale flow response was dropped');
    assert.deepEqual(hub.flow.minutesMissing([PERP], from, to), [PERP], 'stale flowMinutes response did not mark range answered');
  } finally {
    (globalThis as { Worker?: unknown }).Worker = prevWorker;
  }
});

test('withMissing() and ArchiveColumns gapsOnly preserve all local columns, synthesize 1m from 2m tiles, and TileGapHealer stays lazy when no gaps exist', async () => {
  // 1. Unit test withMissing() + RecordedColumns.range(..., fillOnly = true)
  const localSet: ColumnSet = { id: PERP, step: 10, times: [OPEN, OPEN + 4 * MINUTE], counts: [1, 1], samples: [12, 12], bins: Int32Array.of(9000, 9001), bid: Float32Array.of(100, 200), ask: Float32Array.of(50, 60) };
  const tileSet: ColumnSet = { id: PERP, step: 10, times: [OPEN, OPEN + 2 * MINUTE, OPEN + 4 * MINUTE], counts: [1, 1, 1], samples: [12, 12, 12], bins: Int32Array.of(9000, 9002, 9001), bid: Float32Array.of(9999, 555, 8888), ask: Float32Array.of(9999, 444, 8888) };
  const merged = withMissing(toStore(localSet), tileSet, OPEN, OPEN + 6 * MINUTE);
  assert.deepEqual([...merged.times], [OPEN, OPEN + 2 * MINUTE, OPEN + 4 * MINUTE]);
  assert.deepEqual([...merged.bid], [100, 555, 200], 'existing local columns untouched; only absent gap timestamp inserted');

  const rec = new RecordedColumns(2 * MINUTE);
  rec.range(2 * MINUTE, OPEN, OPEN + 6 * MINUTE, [tileSet], true);
  assert.equal(rec.current.get(PERP)?.times.length, 3, 'fillOnly inserts book even when server had 0 local columns in the window');

  // 2. ArchiveColumns gapsOnly: 2m native + 1m synthesized from 2m tiles + 0 fetches when no gaps!
  const packSpan = 256, level = 2, pStart = packStartOf(OPEN - 4 * HOUR, level, packSpan), pLen = packMs(level, packSpan);
  const w0 = Math.round((OPEN - 4 * HOUR - pStart) / (2 * MINUTE));
  const tileLt = new Array<number>(LT_LENGTH).fill(12);
  const tileBuf = encodeTile({
    level, packStart: pStart, windows: Math.round(pLen / (2 * MINUTE)), through: OPEN,
    books: [[PERP, [
      { index: w0, n: 24, step: 10, bins: [9000], bid: [1000], ask: [1100], ltN: 24, lt: tileLt },
      { index: w0 + 1, n: 24, step: 10, bins: [9001], bid: [2000], ask: [2100], ltN: 24, lt: tileLt },
    ]]],
  });

  const fetchedTiles: string[] = [];
  const arch = new ArchiveColumns('https://h/v1/btc', async url => {
    fetchedTiles.push(url);
    return { ok: true, status: 200, arrayBuffer: async () => tileBuf };
  }, () => NOW);
  arch.setInfo({ v: 1, levels: [2, 4], packSpan, through: OPEN, first: OPEN - 7 * DAY });

  // Healthy frame with no missing 2m columns -> 0 tile fetches!
  const t0 = OPEN - 4 * HOUR;
  const fullFrame: ColumnsFrame = {
    from: t0, to: t0 + 4 * MINUTE, stepMs: 2 * MINUTE,
    instruments: [{ id: PERP, step: 10, times: [t0, t0 + 2 * MINUTE], counts: [1, 1], samples: [24, 24], bins: Int32Array.of(9000, 9001), bid: Float32Array.of(50, 60), ask: Float32Array.of(50, 60) }],
  };
  const untouched = arch.extend(fullFrame, t0, t0 + 4 * MINUTE, 2 * MINUTE, undefined, true);
  assert.equal(untouched, fullFrame);
  assert.equal(fetchedTiles.length, 0, 'zero tile fetches when no timestamps are missing');

  // Frame with a gap at t0 + 2m -> fetches pack, does NOT set partial: true, then fills ONLY t0 + 2m!
  const gappedFrame: ColumnsFrame = {
    from: t0, to: t0 + 4 * MINUTE, stepMs: 2 * MINUTE,
    instruments: [{ id: PERP, step: 10, times: [t0], counts: [1], samples: [24], bins: Int32Array.of(9000), bid: Float32Array.of(50), ask: Float32Array.of(50) }],
  };
  const firstPass = arch.extend(gappedFrame, t0, t0 + 4 * MINUTE, 2 * MINUTE, undefined, true);
  assert.equal(firstPass.partial, undefined, 'gapsOnly never blocks drawing with partial: true');
  assert.equal(fetchedTiles.length, 1);
  await tick(20);
  const healed2m = arch.extend(gappedFrame, t0, t0 + 4 * MINUTE, 2 * MINUTE, undefined, true);
  assert.deepEqual(healed2m.instruments[0]!.times, [t0, t0 + 2 * MINUTE]);
  assert.equal(healed2m.instruments[0]!.bid[0], 50, 'local column at t0 never overwritten');
  assert.ok(healed2m.instruments[0]!.bid[1]! > 1900, 'missing column at t0 + 2m filled from tile');

  // 1m zoom on a gap synthesizes missing 1m slots from cached 2m tile (preserving local 1m columns & LT)!
  const gapped1m: ColumnsFrame = {
    from: t0, to: t0 + 4 * MINUTE, stepMs: MINUTE,
    instruments: [{ id: PERP, step: 10, times: [t0, t0 + MINUTE], counts: [1, 1], samples: [12, 12], bins: Int32Array.of(9000, 9000), bid: Float32Array.of(77, 88), ask: Float32Array.of(77, 88) }],
  };
  const healed1m = arch.extend(gapped1m, t0, t0 + 4 * MINUTE, MINUTE, undefined, true);
  assert.deepEqual(healed1m.instruments[0]!.times, [t0, t0 + MINUTE, t0 + 2 * MINUTE, t0 + 3 * MINUTE]);
  assert.deepEqual([healed1m.instruments[0]!.bid[0], healed1m.instruments[0]!.bid[1]], [77, 88], 'local 1m columns kept');
  assert.ok(healed1m.instruments[0]!.bid[2]! > 1900 && healed1m.instruments[0]!.bid[3]! > 1900, 'missing 1m gap filled from 2m tile');
  assert.ok(healed1m.instruments[0]!.lt !== undefined, 'synthesized 1m columns preserve LT from 2m tile');

  // 3. TileGapHealer end-to-end: lazy (0 fetches when no gap), archiveRange makes 0 server calls and returns fillOnly: true!
  let serverCalls = 0, remoteCalls = 0;
  let hasGap = false;
  const srv = {
    kind: 'server' as const,
    columns: async (_ids: string[], qFrom: number, qTo: number, stepMs: number): Promise<ColumnsFrame> => {
      serverCalls++;
      return hasGap
        ? { from: qFrom, to: qTo, stepMs, instruments: [{ id: PERP, step: 10, times: [qFrom], counts: [1], samples: [24], bins: Int32Array.of(9000), bid: Float32Array.of(50), ask: Float32Array.of(50) }] }
        : { from: qFrom, to: qTo, stepMs, instruments: [{ id: PERP, step: 10, times: [qFrom, qFrom + stepMs], counts: [1, 1], samples: [24, 24], bins: Int32Array.of(9000, 9001), bid: Float32Array.of(50, 60), ask: Float32Array.of(50, 60) }] };
    },
  } as unknown as DataSource;

  new TileGapHealer(srv, {
    base: 'https://h/v1/btc', now: () => NOW, spawn: () => null,
    fetch: async url => {
      remoteCalls++;
      if (url.endsWith('/latest.json')) return Response.json({ tiles: { v: 1, levels: [2, 4], packSpan, through: OPEN, first: OPEN - 7 * DAY } });
      return new Response(tileBuf);
    },
  });
  assert.equal(srv.archiveFirst, undefined, 'ServerSource archiveFirst stays unset so framing/step rules stay untouched');

  // Healthy server: zero remote calls (not even latest.json!).
  await srv.columns([PERP], t0, t0 + 4 * MINUTE, 2 * MINUTE);
  assert.equal(remoteCalls, 0, 'lazy TileGapHealer makes zero remote calls on a gap-free server');

  // Gap appears: triggers lazy latest.json (silent: NO onChange(null)!), warms gap packs, then archiveRange answers cache-only with 0 server calls and fillOnly: true!
  hasGap = true;
  const changes: unknown[] = [];
  srv.setArchiveListener!(c => changes.push(c));
  await srv.columns([PERP, MEXC], t0, t0 + 4 * MINUTE, 2 * MINUTE);
  await tick(300); // wait for lazy latest.json + warm + tile pack + debounce
  assert.ok(remoteCalls >= 2, 'lazy latest.json + tile pack fetched on first real gap');
  assert.ok(!changes.includes(null), 'TileGapHealer never emits null (expireWhole)');
  assert.ok(changes.length >= 1, 'narrow range change emitted when gap tile arrived');
  const callsBeforeRange = serverCalls;
  const rangeRes = await srv.archiveRange!([PERP, MEXC], t0, t0 + 4 * MINUTE, 2 * MINUTE, { [PERP]: 10 });
  assert.equal(serverCalls, callsBeforeRange, 'archiveRange never re-queries /api/v2/columns');
  assert.equal(rangeRes.fillOnly, true, 'archiveRange marks result fillOnly so local columns are never overwritten');
  assert.deepEqual(rangeRes.instruments.map(i => i.id), [PERP], 'local-only MEXC excluded from archiveRange');
  assert.deepEqual(rangeRes.instruments[0]!.times, [t0 + 2 * MINUTE], 'only the missing gap timestamp returned');
});

test('review regressions: hung coverage never stalls flow(), logout cancels pending bg fetch & purges books, late local trade vetoes archive fill', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  const from = OPEN - 3 * HOUR, to = OPEN, gapFrom = OPEN - 2 * HOUR, gapTo = OPEN - HOUR;
  putChart(files, 'cflow', [flowBlock(gapFrom, [PERP], 120, 60, 91_000)]);

  // 1. Hung coverage request MUST NOT stall source.flow()!
  let releaseCov!: () => void;
  const covGate = new Promise<void>(resolve => { releaseCov = resolve; });
  let passVal: string | null = 'pass', goneVal = false;
  const askedUrls: string[] = [];
  const ownBuy = new Float32Array((to - from) / 1000);
  // Put a late local trade inside gapFrom to verify local-data veto too!
  ownBuy[(gapFrom - from) / 1000] = 42;
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async (): Promise<FlowFrame> => ({ from, to, instruments: [{ id: PERP, t0: from, buy: ownBuy.slice(), sell: new Float32Array((to - from) / 1000), px: f32((to - from) / 1000, 90_000) }] }),
    coverage: async (ids: string[], metric: 'trades' | 'depth', qFrom: number, qTo: number) => {
      await covGate;
      return makeCoverage((_id, m) => (m >= gapFrom && m < gapTo ? 'missing' : 'recorded'), clock)(ids, metric, qFrom, qTo);
    },
  } as unknown as DataSource;

  const history = new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => passVal, gone: () => goneVal, now: () => clock.now,
    fetch: async url => {
      askedUrls.push(url);
      if (url.endsWith('/latest.json')) return Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` });
      return new Response(files.get(url.slice(url.indexOf('/btc/') + 5)) as ArrayBuffer);
    },
  });
  await tick();

  // source.flow() resolves immediately even though coverage is hung behind covGate!
  const frame = await source.flow([PERP], from, to);
  assert.equal(frame.instruments[0]!.buy[(gapFrom - from) / 1000], 42, 'flow() returned immediately while coverage was hung');

  // 2. Logout while coverage is still held -> releasing coverage MUST NOT fetch cflow with the revoked link!
  let revokedFlag: boolean | undefined;
  history.onChange = rev => { revokedFlag = rev; };
  passVal = null; goneVal = true;
  history.memberChanged();
  assert.equal(revokedFlag, true, 'logout passes revoked=true to onChange');
  releaseCov();
  await tick(15);
  assert.equal(askedUrls.filter(u => u.includes('/cflow/')).length, 0, 'revoked membership never started a paid cflow fetch');

  // 3. Log back in -> coverage + cflow heal gapFrom + 1m, while gapFrom (which has late local trade 42) is VETOED!
  passVal = 'pass2'; goneVal = false;
  history.memberChanged();
  await tick(25);
  const healed = await source.flow([PERP], from, to);
  assert.equal(healed.instruments[0]!.buy[(gapFrom - from) / 1000], 42, 'late local trade vetoed archive overwrite');
  assert.equal(healed.instruments[0]!.buy[(gapFrom + MINUTE - from) / 1000], 2, 'truly empty missing minute still healed (120/60)');

  // 4. Hub.olderChanged(true) purges FlowBook, PrintBook, and LiquidationBook completely!
  class FakeWorker { onmessage: ((e: { data: unknown }) => void) | null = null; postMessage(): void {} }
  const prevWorker = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  try {
    const hub = new Hub(new Store(initialState()), {
      kind: 'server',
      venues: { catalog: async () => ({ venues: [], limit: null, recommendedKnown: true }), apply: async () => {} },
      bootstrap: async () => ({ asOf: 0, now: NOW, dataMode: 'server', markPrice: 90_000, markInstrumentId: PERP, markets: [], layers: {}, steps: {}, recorded: {}, columnMs: MINUTE, timeframes: [], oiReferences: [] }),
      connect: () => ({ close() {}, tape() {} }),
      candles: async () => [], oi: async () => [], prints: async () => [], columns: async () => ({ from: 0, to: 0, stepMs: MINUTE, instruments: [] }),
      footprint: async () => ({ step: 4, fine: 1, bars: [] }), flow: async () => ({ from: 0, to: 0, instruments: [] }),
    } as unknown as DataSource);
    hub.flow.load({ from, to, instruments: [{ id: PERP, t0: from, buy: f32(60, 10), sell: f32(60, 5), px: f32(60, 90_000) }] }, [PERP], from);
    hub.prints.add([{ t: gapFrom, id: PERP, side: 'buy', price: 90_000, usd: 500_000 }]);
    hub.liquidations.add([{ t: gapFrom, id: PERP, side: 'long', price: 90_000, usd: 500_000, reported: 90_000, kind: 'fill' }]);
    assert.ok(hub.flow.get(PERP) && hub.prints.items.length === 1 && hub.liquidations.items.length === 1);
    hub.olderChanged(true);
    assert.equal(hub.flow.get(PERP), undefined, 'FlowBook purged on revocation');
    assert.equal(hub.prints.items.length, 0, 'PrintBook purged on revocation');
    assert.equal(hub.liquidations.items.length, 0, 'LiquidationBook purged on revocation');
  } finally {
    (globalThis as { Worker?: unknown }).Worker = prevWorker;
  }
});

test('review regressions: disabled alias does not trigger hourly reload, one-to-one cascade liq dedupe, and open head tiles / misaligned first handled cleanly', async () => {
  const files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW };
  const from = OPEN - 2 * HOUR, to = OPEN;
  let through = OPEN;
  let changes = 0, flowChanges = 0;

  // 1. Healthy server with inactive Binance spot alias SPOT_A (only SPOT_S recorded): advancing through MUST NOT trigger any reload!
  const source = {
    kind: 'server' as const,
    footprint: async () => ({ step: 4, fine: 1, bars: [] }),
    prints: async () => [],
    flow: async (): Promise<FlowFrame> => ({ from, to, instruments: [{ id: PERP, t0: from, buy: f32((to - from) / 1000, 1), sell: f32((to - from) / 1000, 1), px: f32((to - from) / 1000, 90_000) }] }),
    coverage: makeCoverage((id, _m) => (id === SPOT_A ? 'missing' : 'recorded'), clock),
  } as unknown as DataSource;
  const history = new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => 'pass', now: () => clock.now,
    fetch: async url => Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` }),
  });
  history.onChange = () => { changes++; };
  history.onFlowChange = () => { flowChanges++; };
  await tick();
  assert.equal(changes, 1);
  await source.flow([PERP, SPOT_S, SPOT_A], from, OPEN + 15 * MINUTE);
  await tick(15);
  through = OPEN + HOUR;
  clock.now += 25 * MINUTE;
  void history.first;
  await tick(15);
  assert.equal(changes, 1, 'inactive alias did not set pendingGap or cause hourly reload');
  assert.equal(flowChanges, 0, 'inactive alias did not set pendingFlowGap or cause hourly flow reload');

  // 2. Liquidation cascade: 1 local liq must suppress at most 1 matching archived liq (and never suppress one at a different reported price).
  const localCascade: Liquidation[] = [
    { t: OPEN - HOUR + 1_000, id: PERP, side: 'long', price: 90_000, usd: 100_000, reported: 90_000, kind: 'fill' },
  ];
  const archCascade: Liquidation[] = [
    { t: OPEN - HOUR + 1_200, id: PERP, side: 'long', price: 90_000, usd: 100_100, reported: 90_000, kind: 'fill' }, // matches local
    { t: OPEN - HOUR + 1_300, id: PERP, side: 'long', price: 90_000, usd: 100_200, reported: 90_000, kind: 'fill' }, // 2nd cascade event (must survive!)
    { t: OPEN - HOUR + 1_100, id: PERP, side: 'long', price: 90_000, usd: 100_000, reported: 89_500, kind: 'fill' }, // different reported price (must survive!)
  ];
  const mergedLiqs = mergeLiquidations(localCascade, archCascade);
  assert.equal(mergedLiqs.length, 3, '1 local event matched strictly 1-to-1; distinct cascade events preserved');

  // 3. ArchiveColumns gapsOnly: misaligned info.first + open head tile never pinned!
  const packSpan = 256, level = 2, t0 = OPEN - 2 * MINUTE, pStart = packStartOf(t0, level, packSpan), pLen = packMs(level, packSpan);
  const wOpen = Math.round((OPEN - pStart) / (2 * MINUTE));
  const headBuf = encodeTile({
    level, packStart: pStart, windows: Math.round(pLen / (2 * MINUTE)), head: true, through: OPEN + MINUTE,
    books: [[PERP, [{ index: wOpen, n: 10, step: 10, bins: [9000], bid: [1000], ask: [1000], open: true }]]],
  });
  let fetches = 0;
  const arch = new ArchiveColumns('https://h/v1/btc', async () => { fetches++; return { ok: true, status: 200, arrayBuffer: async () => headBuf }; }, () => NOW);
  // Misaligned info.first (not a multiple of 2*MINUTE!)
  arch.setInfo({ v: 1, levels: [2], packSpan, through: OPEN + MINUTE, first: t0 + 30_000 }, true);
  const alignedFull: ColumnsFrame = {
    from: t0, to: OPEN, stepMs: 2 * MINUTE,
    instruments: [{ id: PERP, step: 10, times: [t0], counts: [1], samples: [24], bins: Int32Array.of(9000), bid: Float32Array.of(50), ask: Float32Array.of(50) }],
  };
  arch.extend(alignedFull, t0, OPEN, 2 * MINUTE, undefined, true);
  assert.equal(fetches, 0, 'misaligned info.first does not cause false-missing pack fetches');

  // Open window at OPEN (contains through = OPEN + 1m) is NOT pinned by gapsOnly!
  const missingOpen: ColumnsFrame = {
    from: OPEN, to: OPEN + 2 * MINUTE, stepMs: 2 * MINUTE,
    instruments: [{ id: PERP, step: 10, times: [], counts: [], samples: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) }],
  };
  const openRes = arch.extend(missingOpen, OPEN, OPEN + 2 * MINUTE, 2 * MINUTE, undefined, true);
  assert.equal(openRes.instruments[0]!.times.length, 0, 'provisional open head window is never pinned');

  // 4. TileGapHealer backs off when latest.json omits `tiles` and survives archive worker failure without dropping local frame!
  let latestHits = 0;
  const srvNoTiles = {
    kind: 'server' as const,
    columns: async (_ids: string[], qFrom: number, qTo: number, stepMs: number): Promise<ColumnsFrame> => ({
      from: qFrom, to: qTo, stepMs, instruments: [{ id: PERP, step: 10, times: [], counts: [], samples: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) }],
    }),
  } as unknown as DataSource;
  new TileGapHealer(srvNoTiles, {
    base: 'https://h/v1/btc', now: () => clock.now, spawn: () => null,
    fetch: async () => { latestHits++; return Response.json({}); },
  });
  await srvNoTiles.columns([PERP], t0, OPEN, 2 * MINUTE);
  await tick(20);
  await srvNoTiles.columns([PERP], t0, OPEN, 2 * MINUTE);
  await tick(20);
  assert.equal(latestHits, 1, 'latest.json without tiles backs off instead of hammering every call');
});

test('TileGapHealer regressions: zero-copy shared ArrayBuffer never detaches localOnly books, tail refresh preserves open gaps, and multi-pack partial arrival keeps slow middle pack', async () => {
  const packSpan = 256, level = 2, pLen = packMs(level, packSpan);
  const p2Start = packStartOf(OPEN - 4 * HOUR, level, packSpan);
  const p1Start = p2Start - pLen;
  const p3Start = p2Start + pLen;
  const through = p3Start + 6 * MINUTE;
  const now = through + 20 * MINUTE;

  const makePack = (packStart: number, cols: number[], head = false): ArrayBuffer => encodeTile({
    level, packStart, windows: Math.round(pLen / (2 * MINUTE)), head, through,
    books: [[PERP, cols.map(t => ({ index: Math.round((t - packStart) / (2 * MINUTE)), n: 24, step: 10, bins: [9000], bid: [2000], ask: [2000] }))]],
  });
  const p1Col = p1Start + 2 * MINUTE;
  const p2Col = p2Start + 2 * MINUTE;
  const p3Col = p3Start + 2 * MINUTE;
  const packs = new Map<string, ArrayBuffer>([
    [`https://h/v1/btc/t/2/${String(p1Start).padStart(13, '0')}.bin`, makePack(p1Start, [p1Col])],
    [`https://h/v1/btc/t/2/${String(p2Start).padStart(13, '0')}.bin`, makePack(p2Start, [p2Col])],
    [`https://h/v1/btc/t/2/head.bin`, makePack(p3Start, [p3Col], true)],
  ]);

  // 1. Real structuredClone({ transfer }) mock ArchiveWorker: verifies mixed archived + localOnly wire chunks NEVER detach localOnly buffers!
  let releasePack2!: () => void;
  const pack2Gate = new Promise<void>(resolve => { releasePack2 = resolve; });
  const fetchedTiles: string[] = [];
  const workerFetch: TileFetch = async url => {
    fetchedTiles.push(url);
    if (url.includes(String(p2Start).padStart(13, '0'))) await pack2Gate;
    const buf = packs.get(url);
    return buf ? { ok: true, status: 200, arrayBuffer: async () => buf.slice(0) } : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const spawnTransferringWorker = (): ArchiveWorker => {
    let arch: ArchiveColumns | null = null;
    const worker: ArchiveWorker = {
      onmessage: null,
      onerror: null,
      postMessage(rawMsg: ArchiveIn, transfer?: Transferable[]) {
        // Detaches every transferred ArrayBuffer on the caller side, matching Chrome's real Worker.postMessage!
        const msg = structuredClone(rawMsg, { transfer: (transfer ?? []) as ArrayBuffer[] });
        queueMicrotask(() => {
          if (msg.type === 'init') {
            arch = new ArchiveColumns(msg.base, workerFetch, () => now);
            arch.onChange = change => worker.onmessage?.({ data: { type: 'change', change } } as MessageEvent<ArchiveOut>);
            arch.setInfo(msg.info, msg.silent === true);
          } else if (msg.type === 'info') {
            arch?.setInfo(msg.info, msg.silent === true);
          } else if (msg.type === 'view') {
            arch?.view(msg.stepMs, msg.windows);
          } else {
            try {
              const frame = arch ? arch.extend(msg.frame, msg.from, msg.to, msg.stepMs, msg.grids, msg.gapsOnly === true, msg.cacheOnly === true, msg.onlyIds) : msg.frame;
              const out = structuredClone({ type: 'extended', id: msg.id, frame } as ArchiveOut, { transfer: buffersOf(frame) });
              worker.onmessage?.({ data: out } as MessageEvent<ArchiveOut>);
            } catch (error) {
              worker.onmessage?.({ data: { type: 'failed', id: msg.id, error: error instanceof Error ? error.message : String(error) } } as MessageEvent<ArchiveOut>);
            }
          }
        });
      },
    };
    return worker;
  };

  // Encode a real zero-copy wire frame mixing archived PERP (with gap at p1Col/p2Col/p3Col) and local-only MEXC on ONE shared ArrayBuffer!
  const makeWireFrame = (qFrom: number, qTo: number, stepMs: number, perpTimes: number[], mexcTimes: number[]): ColumnsFrame => {
    const wire = encodeColumns([
      { instrumentId: PERP, step: 10, columns: perpTimes.map(t => ({ t, n: 24, bins: Int32Array.of(9000), bid: Float32Array.of(50), ask: Float32Array.of(50) })) },
      { instrumentId: MEXC, step: 10, columns: mexcTimes.map(t => ({ t, n: 24, bins: Int32Array.of(9000), bid: Float32Array.of(77), ask: Float32Array.of(88) })) },
    ], qFrom, qTo, stepMs);
    return decodeColumns(wire.buffer.slice(wire.byteOffset, wire.byteOffset + wire.byteLength));
  };

  const viewFrom = p1Col, viewTo = p3Col + 4 * MINUTE;
  const tailFrom = p3Col + 2 * MINUTE, tailTo = p3Col + 6 * MINUTE;
  const srv = {
    kind: 'server' as const,
    columns: async (_ids: string[], qFrom: number, qTo: number, stepMs: number): Promise<ColumnsFrame> => {
      if (qFrom >= tailFrom) {
        // Healthy 30s live tail refresh: no gaps inside [tailFrom, tailTo)!
        const times: number[] = [];
        for (let t = qFrom; t < qTo; t += stepMs) times.push(t);
        return makeWireFrame(qFrom, qTo, stepMs, times, times);
      }
      // Whole-window frame missing p1Col, p2Col, p3Col (and MEXC empty to verify local-only never fans out fetches!)
      return makeWireFrame(qFrom, qTo, stepMs, [p3Col + 2 * MINUTE], [p3Col + 2 * MINUTE]);
    },
  } as unknown as DataSource;

  new TileGapHealer(srv, {
    base: 'https://h/v1/btc', now: () => now, spawn: spawnTransferringWorker,
    fetch: async () => Response.json({ tiles: { v: 1, levels: [2], packSpan, through, first: p1Start - DAY } }),
  });

  const arrivals: { level: number; from: number; to: number }[] = [];
  srv.setArchiveListener!(c => { if (c) arrivals.push(c); });

  // First whole-window load triggers lazy latest.json -> warms packs (p1 & head arrive quickly; p2 is held behind pack2Gate).
  await srv.columns([PERP, MEXC], viewFrom, viewTo, 2 * MINUTE);
  await tick(300);

  // 2. Narrow live tail refresh arrives while p2 is still downloading -> MUST NOT wipe open gaps or detach MEXC!
  const tailRes = await srv.columns([PERP, MEXC], tailFrom, tailTo, 2 * MINUTE);
  assert.doesNotThrow(() => structuredClone(tailRes, { transfer: buffersOf(tailRes) }), 'tail frame buffers stay attached');

  // 3. Coalesced arrival of Pack 1 + head.bin (before Pack 2 finishes!) heals p1Col & p3Col AND keeps p2Col tracked!
  assert.ok(arrivals.length >= 1, 'Pack 1 + head.bin triggered arrival');
  const firstBatch = await srv.archiveRange!([PERP, MEXC], viewFrom, viewTo, 2 * MINUTE, { [PERP]: 10 });
  const firstPerp = firstBatch.instruments.find(s => s.id === PERP)!;
  assert.ok(firstPerp.times.includes(p1Col) && firstPerp.times.includes(p3Col), 'Pack 1 and head.bin healed');
  assert.ok(!firstPerp.times.includes(p2Col), 'Pack 2 still downloading');

  // 4. Second whole-window load WITH info already set (mixed archived + localOnly on one shared wire ArrayBuffer!):
  // MUST NOT detach MEXC's shared ArrayBuffer when transferring to archive.worker!
  const secondWhole = await srv.columns([PERP, MEXC], viewFrom, viewTo, 2 * MINUTE);
  const mexcSet = secondWhole.instruments.find(s => s.id === MEXC)!;
  assert.equal(mexcSet.bid.byteLength, 4, 'localOnly MEXC buffer was NOT detached');
  assert.equal(mexcSet.bid[0], 77, 'localOnly MEXC data preserved intact');
  // Simulate Hub.#postColumns transferring the combined frame to raster.worker!
  assert.doesNotThrow(() => structuredClone(secondWhole, { transfer: buffersOf(secondWhole) }), 'Hub.#postColumns transfer succeeds with zero DataCloneError');

  // 5. Release slow middle Pack 2 -> MUST still emit arrival and heal p2Col (was NOT trimmed away by Pack 1 + head bounding box)!
  const beforeP2 = arrivals.length;
  releasePack2();
  await tick(300);
  assert.ok(arrivals.length > beforeP2, 'slow middle Pack 2 still emitted arrival after Pack 1 + head trimmed only delivered timestamps');
  const secondBatch = await srv.archiveRange!([PERP, MEXC], p2Start, p2Start + pLen, 2 * MINUTE, { [PERP]: 10 });
  const secondPerp = secondBatch.instruments.find(s => s.id === PERP)!;
  assert.ok(secondPerp.times.includes(p2Col), 'slow middle Pack 2 healed on arrival');

  // Pure unit check on updateGapSpans: narrow clean query inside [100, 120) preserves gap [20, 60).
  const kept = updateGapSpans([{ from: 20, to: 60, ids: [PERP] }], [PERP], 100, 120, []);
  assert.deepEqual(kept, [{ from: 20, to: 60, ids: [PERP] }]);
});
