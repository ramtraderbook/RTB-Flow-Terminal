// RTB: regression guard: source wrappers attached after the Hub (ChartHistory local archive) must stay in the map's fine
// exhaustion load and in the alert's prints path; only the alert's recent footprint loads use the direct cancellable route.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ChartHistory } from '../src/app/archive/chart-history.ts';
import { initialState, Store } from '../src/app/store.ts';
import { Hub, TIMEFRAMES } from '../src/app/hub.ts';
import { FootprintData, type Bar, type FootprintLoad } from '../src/app/panes/footprint.ts';
import type { DataSource, FootprintResponse } from '../src/app/source.ts';
import type { Print } from '../src/app/prints.ts';
import { SignalHost } from '../src/app/footprint/signal-host.ts';
import { SignalsView } from '../src/app/footprint/signal-view.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { ensureOwnPrints, ownPrintsFor, rememberPrintsHub } from '../src/app/footprint/signals/print-windows.ts';

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const NOW = 1_796_600_000_000, OPEN = Math.floor(NOW / HOUR) * HOUR;
const PERP = 'binance:BTCUSDT:perp';
const ALL = (1n << 60n) - 1n;
const flush = async (n = 20): Promise<void> => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
type Column = Float32Array | Float64Array | Uint32Array | Int32Array | Uint16Array | Uint8Array | BigUint64Array;

function file(start: number, blocks: { hour: number; names: string[]; columns: Column[] }[]): ArrayBuffer {
  const out: number[] = [], u = (n: number, width: number): void => { for (let i = 0; i < width; i++) out.push(Math.floor(n / 2 ** (8 * i)) % 256); };
  out.push(0x48, 0x4c, 0x4d, 0x58); u(1, 2); u(0, 2); u(start, 8);
  for (const b of blocks) {
    const at = out.length; u(0, 4); u(b.hour, 8); u(b.names.length, 1);
    for (const name of b.names) { u(name.length, 1); for (const c of name) out.push(c.charCodeAt(0)); }
    u(b.columns.length, 1);
    for (const c of b.columns) { const w = c.BYTES_PER_ELEMENT, bytes = new Uint8Array(c.buffer, c.byteOffset, c.byteLength); u(w, 1); u(c.length, 4); for (let k = 0; k < w; k++) for (let j = k; j < bytes.length; j += w) out.push(bytes[j]!); }
    const len = out.length - at - 4; for (let i = 0; i < 4; i++) out[at + i] = Math.floor(len / 256 ** i) % 256;
  }
  return new Uint8Array(out).buffer;
}
/** 20 price rows 100..119, buys increasing toward the top rows (high exhaustion), sells at the bottom rows (low exhaustion). */
function profileRows(): { low: number; buy: number; sell: number }[] {
  return Array.from({ length: 20 }, (_, i) => ({
    low: 100 + i,
    buy: i === 17 ? 300 : i === 18 ? 100 : i === 19 ? 20 : 1,
    sell: i === 2 ? 300 : i === 1 ? 100 : i === 0 ? 20 : 1,
  }));
}
function cbarsBlock(hour: number): { hour: number; names: string[]; columns: Column[] } {
  const n = 60, f32 = (v: number): Float32Array => new Float32Array(n).fill(v);
  return { hour, names: [PERP], columns: [new BigUint64Array([ALL]), new BigUint64Array([ALL]), f32(10), f32(5), f32(100), f32(100), new Uint32Array(n).fill(3), new Uint32Array(n).fill(2), ...Array.from({ length: 16 }, (_, k) => f32(k === 0 ? 10 : k === 8 ? 5 : 0))] };
}
function crowsBlock(hour: number): { hour: number; names: string[]; columns: Column[] } {
  const rows = profileRows(), n = rows.length, bins: number[] = [], buy: number[] = [], sell: number[] = [];
  for (let m = 0; m < 60; m++) { bins.push(rows[0]!.low); for (let i = 1; i < n; i++) bins.push(rows[i]!.low - rows[i - 1]!.low); for (const r of rows) { buy.push(r.buy); sell.push(r.sell); } }
  return { hour, names: [PERP], columns: [new Float64Array([1]), new BigUint64Array([ALL]), new Uint16Array(60).fill(n), new Int32Array(bins), new Float32Array(buy), new Float32Array(sell)] };
}
function printsBlock(hour: number, usd: number): { hour: number; names: string[]; columns: Column[] } {
  return { hour, names: [PERP], columns: [new Float32Array([0]), new Uint32Array([1_000]), new Uint8Array([1]), new Float64Array([100]), new Float64Array([usd]), new Uint32Array([0]), new Float32Array([100]), new Float32Array([100])] };
}
const SETS = { cflow: 8 * DAY, cwide: 8 * DAY, cbars: DAY, crowswide: DAY, crows: 4 * HOUR, cbig: DAY, cbigwide: 8 * DAY, cliq: DAY };

async function world() {
  const files = new Map<string, ArrayBuffer>(), own: string[] = [];
  let hold: Promise<void> | null = null;
  const oldHour = OPEN - 10 * DAY + 2 * HOUR; // older than the server's week
  const t = oldHour + 30 * MINUTE;
  files.set(`cbars/${Math.floor(oldHour / SETS.cbars) * SETS.cbars}.bin`, file(Math.floor(oldHour / SETS.cbars) * SETS.cbars, [cbarsBlock(oldHour)]));
  files.set(`crows/${Math.floor(oldHour / SETS.crows) * SETS.crows}.bin`, file(Math.floor(oldHour / SETS.crows) * SETS.crows, [crowsBlock(oldHour)]));
  const printHour = OPEN - 9 * DAY + 2 * HOUR;
  files.set(`cbig/${Math.floor(printHour / SETS.cbig) * SETS.cbig}.bin`, file(Math.floor(printHour / SETS.cbig) * SETS.cbig, [printsBlock(printHour, 1_000_000)]));
  class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; postMessage(): void {} }
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  const source = {
    kind: 'server', bootstrap: async () => ({}),
    footprint: async (inst: string, tf: string, from: number, to: number, rowStep: number, _cuts: unknown, budget?: number, _venues?: boolean, _sums?: boolean, _priority?: string, signal?: AbortSignal): Promise<FootprintResponse> => {
      own.push(`footprint|${from}|${to}|${budget ?? ''}|${signal ? 'signal' : ''}`);
      if (hold) await hold;
      return { step: rowStep > 0 ? rowStep : 1, fine: 0.25, bars: [], from };
    },
    printsOf: async (from: number, to: number, min: number): Promise<{ prints: Print[]; floor: number; final: boolean }> => {
      own.push(`some|${from}|${to}`);
      return { prints: [], floor: min, final: true };
    },
    prints: async (from: number, to: number): Promise<Print[]> => { own.push(`prints|${from}|${to}`); return []; },
    printsAt: async () => [],
  } as unknown as DataSource;
  const state = initialState();
  state.mark.price = 48_000; state.timeframe = '1m'; state.marketId = PERP;
  state.markets = [{ instrumentId: PERP, venue: 'binance', marketType: 'perpetual' }];
  state.footprint = { ...state.footprint, signalExhaustion: true };
  const store = new Store(state);
  const hub = new Hub(store, source as never);
  const history = new ChartHistory(source, {
    local: true, base: 'http://127.0.0.1:9/rtb-archive/orderflow/btc', now: () => NOW,
    fetch: async url => {
      if (url.endsWith('/latest.json')) return Response.json({ first: OPEN - 30 * DAY, through: OPEN, sets: SETS });
      const key = url.slice(url.indexOf('/btc/') + 5);
      const held = files.get(key);
      return held ? new Response(held) : new Response(null, { status: 404 });
    },
  });
  hub.older = history;
  await flush();
  return { hub, store, state, source, own, oldHour, t, printHour, history, setHold: (p: Promise<void> | null) => { hold = p; } };
}

test('RED/GREEN: map fine load goes through the Hub source (ChartHistory archive) and judges exhaustion on old archive rows', async () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.doesNotMatch(heat, /footprintLoadForSignals/, 'heat-pane must not bypass source wrappers with the direct alert loader');
  assert.match(heat, /readonly #footprintLoad: FootprintLoad = \(inst, tf, from, to, rows, lines, budget, venues, sums, priority, signal\) => this\.hub\.footprint\(inst, tf, from, to, rows, lines, budget, venues, sums, priority, signal\);/, 'the map fine load carries the signal through hub.footprint');

  const w = await world();
  const host = new SignalHost();
  const data = new FootprintData(); data.step = 1; data.fine = 0.25;
  const load: FootprintLoad = (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal) => w.hub.footprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal);
  let loads = 0;
  host.ensureFine({
    data, state: w.state, view: { t0: w.t, t1: w.t + MINUTE, p0: 99, p1: 121 }, drawn: true, markets: [PERP], tf: '1m', tfMs: MINUTE,
    load: (...args) => { loads++; return load(...args); }, onLoad: () => {}, sourceNow: NOW, lod: { barAlpha: 1, sellBuyAlpha: 1 }, rowPx: 20,
  });
  await flush(40);
  assert.ok(loads >= 1, 'fine load asked');
  assert.ok(w.hub.older instanceof ChartHistory, 'ChartHistory attached after the Hub');
  const bar = host.fine.bars.get(w.t);
  assert.ok(bar && bar.rows.length >= 20, `fine load holds archive rows (${bar?.rows.length ?? 0})`);
  assert.equal(bar!.rows[0]![0], 100, 'rows are the archive rows');
  data.bars = new Map([[w.t, bar!]]);
  const frame = new SignalsView().frame({
    data, fineData: host.fine, settings: { ...FOOTPRINT_DEFAULTS, signalExhaustion: true },
    view: { t0: w.t, t1: w.t + MINUTE }, tfMs: MINUTE, now: NOW, sourceNow: NOW, replaying: false, markets: [PERP], prints: null,
  })!;
  const ex = frame.exhaustion.get(w.t);
  assert.ok(ex, 'exhaustion result on the archive candle');
  assert.equal(ex!.exact, true, 'archive candle exact');
  assert.equal(ex!.judged, true, 'exhaustion judged');
  assert.ok(ex!.high, 'high exhaustion found from archive rows');
  assert.ok(!(frame.unjudged.get(w.t) ?? []).includes('fine-missing'), 'not reported unavailable');
});

test('prints for large orders still go through ChartHistory attached after the Hub (archive prints)', async () => {
  const w = await world();
  rememberPrintsHub(w.hub as never);
  const from = w.printHour;
  const to = from + MINUTE;
  ensureOwnPrints(w.hub.prints, from, to, 100_000, [PERP], 5_000_000);
  await flush(40);
  const own = ownPrintsFor(w.hub.prints, from, to, 100_000, [PERP]);
  assert.ok(own, 'private print window answered');
  assert.ok(own!.rows.some(p => p.id === PERP && p.usd === 1_000_000), `archive print held: ${JSON.stringify(own!.rows)}`);
});

test('map fine load carries the AbortSignal through Hub and ChartHistory; aborting one shared-grid caller does not reject another', async () => {
  const w = await world();
  const recentFrom = OPEN - 5 * MINUTE, recentTo = OPEN - 4 * MINUTE;
  const one = new AbortController();
  await w.hub.footprint(PERP, '1m', recentFrom, recentTo, 1, [], 5000, false, false, undefined, one.signal);
  assert.ok(w.own.some(x => x.includes('signal')), 'the signal reaches the source for a direct footprint call');

  const hour = Math.min(OPEN, Math.floor((NOW - 7 * DAY) / MINUTE) * MINUTE);
  const from = hour - 2 * MINUTE, to = hour - MINUTE;
  let release!: () => void;
  w.setHold(new Promise<void>(ok => { release = ok; }));
  const before = w.own.length;
  const a = new AbortController();
  let rejected: unknown = null, doneB = false;
  const pa = w.hub.footprint(PERP, '1m', from, to, 1, [], 5000, false, false, undefined, a.signal).catch(e => { rejected = e; });
  const pb = w.hub.footprint(PERP, '1m', from, to, 1, [], 5000, false, false, undefined, new AbortController().signal).then(() => { doneB = true; });
  await flush(10);
  assert.equal(w.own.length, before + 1, 'both callers share one grid answer');
  a.abort();
  await flush(10);
  assert.ok(rejected, 'the aborted caller rejects while the shared grid request is still pending');
  assert.equal(doneB, false, 'the other caller is still waiting on the shared answer');
  w.setHold(null);
  release();
  await pb;
  await pa;
  assert.equal(doneB, true, 'the other caller resolves with the shared grid answer');
});
