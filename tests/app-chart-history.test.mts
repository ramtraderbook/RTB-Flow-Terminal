import test from 'node:test';
import assert from 'node:assert/strict';
import { addRows, addTotals, fileStarts, readChartFile, type ChartBlock, type OlderBars } from '../src/app/archive/chart-files.ts';
import { ChartHistory } from '../src/app/archive/chart-history.ts';
import { FootprintData } from '../src/app/panes/footprint.ts';
import { liquidationCover } from '../src/app/liq-days.ts';
import { printsOfOnly, wholeFrom } from '../src/app/prints.ts';
import type { DataSource, FootprintResponse } from '../src/app/source.ts';
import { PRINTS_PER_ANSWER } from '../src/shared/prints.ts';

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR, NOW = 1_796_600_000_000, OPEN = Math.floor(NOW / HOUR) * HOUR;
const PERP = 'binance:BTCUSDT', SPOT = 'binancespot:BTCUSDT';
type Column = Float32Array | Float64Array | Uint32Array | Int32Array | Uint16Array | Uint8Array | BigUint64Array;

/** A file as the recorder writes it (hlm-history's src/chart.rs): every column's bytes by their place in the number. */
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
const ALL = (1n << 60n) - 1n, f32 = (n: number, v: number): Float32Array => new Float32Array(n).fill(v);
/** An hour of two markets: every minute held, with statistics. */
const totals = (hour: number, unit: number, buy: number, sell: number): { hour: number; names: string[]; columns: Column[] } => {
  const n = 2 * 60 / unit;
  return { hour, names: [PERP, SPOT], columns: [new BigUint64Array([ALL, ALL]), new BigUint64Array([ALL, ALL]), f32(n, buy), f32(n, sell), f32(n, 50_000), f32(n, 50_000), new Uint32Array(n).fill(3), new Uint32Array(n).fill(2), ...Array.from({ length: 16 }, (_, k) => f32(n, k === 0 ? buy : k === 8 ? sell : 0))] };
};
const flow = (hour: number, buy: number, sell: number): { hour: number; names: string[]; columns: Column[] } => ({ hour, names: [PERP, SPOT], columns: [new BigUint64Array([ALL, ALL]), f32(120, buy), f32(120, sell), f32(120, 50_000)] });

const SETS = { cflow: 8 * DAY, cwide: 8 * DAY, cbars: DAY, crowswide: DAY, crows: 4 * HOUR, cbig: DAY, cbigwide: 8 * DAY, cliq: DAY };
interface World { source: DataSource; history: ChartHistory; asked: string[]; own: string[]; files: Map<string, ArrayBuffer | number>; clock: { now: number }; changes: () => number; pass: { value: string | null }; gone: { value: boolean }; list: { status: number } }
/** A source that recorded the last `hours` whole hours (10 bought and 5 sold a minute), and a membership's files. */
async function world(hours: number, { kind = 'browser' as 'browser' | 'server', pass = 'pass' as string | null, through = OPEN, gap = 0 } = {}): Promise<World> {
  const asked: string[] = [], own: string[] = [], files = new Map<string, ArrayBuffer | number>(), clock = { now: NOW }, held = { value: pass }, gone = { value: false }, list = { status: 200 };
  const tfs: Record<string, number> = { '15m': 15 * MINUTE, '1h': HOUR, '4h': 4 * HOUR };
  const source = {
    kind,
    footprint: async (inst: string, tf: string, from: number, to: number, _rowStep: number, _cuts: unknown, _budget?: number, venues?: boolean, sums?: boolean): Promise<FootprintResponse> => {
      own.push(`${inst}|${tf}|${from}|${to}`);
      const bars: FootprintResponse['bars'] = [];
      for (let t = Math.floor(from / tfs[tf]!) * tfs[tf]!; t < to; t += tfs[tf]!) {
        let minutes = 0;
        for (let m = Math.max(t, from); m < Math.min(t + tfs[tf]!, to, NOW); m += MINUTE) if (m >= OPEN - hours * HOUR && !(gap && m >= OPEN - gap * HOUR && m < OPEN - (gap - 1) * HOUR)) minutes++;
        if (minutes) bars.push({ t, rows: sums ? [] : [[50_000, 10 * minutes, 5 * minutes]], buyUsd: 10 * minutes, sellUsd: 5 * minutes, minutes, stats: { buyN: minutes, sellN: minutes, buy: new Array<number>(8).fill(0), sell: new Array<number>(8).fill(0) }, ...(sums ? { buyCoin: 0, sellCoin: 0 } : {}), ...(venues ? { venueRows: [[0, 10 * minutes, 5 * minutes]] } : {}) });
      }
      return { step: 4, fine: 1, bars, from, ...(venues ? { venues: ['okx:BTC-USDT-SWAP'] } : {}), ...(sums ? { totals: true, coins: true } : {}) };
    },
    prints: async (from: number, to: number) => { own.push(`prints|${from}|${to}`); return [{ t: to - 1, id: PERP, side: 'buy', price: 1, usd: 30_000 }]; },
    printsOf: async (from: number, to: number, min: number, only: { max: number; ids: readonly string[] }) => { own.push(`some|${from}|${to}`); if (only.max === 7e5) return printsOfOnly(Array.from({ length: PRINTS_PER_ANSWER }, (_, i) => ({ t: from + i, id: PERP, side: 'buy' as const, price: 1, usd: i ? 120_000 : min })), min); return { prints: [{ t: to - 1, id: PERP, side: 'buy', price: 1, usd: 130_000 }].filter(p => p.usd >= min && p.usd < only.max && only.ids.includes(p.id)), floor: min, final: true, everyone: [] }; },
    printsAt: async (starts: readonly number[], ms: number, min: number) => { own.push(`at|${starts.join()}`); return starts.map(t => ({ prints: [{ t: t + ms - 1, id: PERP, side: 'buy', price: 1, usd: 30_000 }], floor: min })); },
    liquidations: async (from: number, to: number) => { own.push(`liq|${from}|${to}`); return []; },
  } as unknown as DataSource;
  let changes = 0;
  const history = new ChartHistory(source, {
    base: 'https://h/v1/data/btc', pass: () => held.value, gone: () => gone.value, now: () => clock.now,
    fetch: async (url, init) => {
      asked.push(url.replace('https://h', ''));
      if (url.endsWith('/latest.json')) {
        assert.equal((init?.headers as Record<string, string>)['authorization'], `Bearer ${held.value}`);
        return list.status === 200 ? Response.json({ v: 1, coin: 'BTC', first: OPEN - 30 * DAY, through, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` }) : new Response(null, { status: list.status });
      }
      // The secret link alone opens a file: the pass goes to the list.
      assert.equal(init?.headers, undefined);
      const held_ = files.get(url.slice(url.indexOf('/btc/') + 5));
      return held_ === undefined ? new Response(null, { status: 404 }) : typeof held_ === 'number' ? new Response(null, { status: held_ }) : new Response(held_);
    },
  });
  history.onChange = () => { changes++; };
  await new Promise(resolve => setTimeout(resolve, 0)); await new Promise(resolve => setTimeout(resolve, 0));
  own.length = 0;
  return { source, history, asked, own, files, clock, changes: () => changes, pass: held, gone, list };
}
const put = (w: World, set: keyof typeof SETS, blocks: { hour: number; names: string[]; columns: Column[] }[]): void => {
  for (const start of new Set(blocks.map(b => Math.floor(b.hour / SETS[set]) * SETS[set]))) w.files.set(`${set}/${start}.bin`, file(start, blocks.filter(b => Math.floor(b.hour / SETS[set]) * SETS[set] === start)));
};
const hoursOf = (from: number, to: number): number[] => { const out: number[] = []; for (let t = from; t < to; t += HOUR) out.push(t); return out; };
const ask = (w: World, tf: string, from: number, to: number, sums = true, inst = `${PERP},${SPOT}`): Promise<FootprintResponse> => w.source.footprint(inst, tf, from, to, sums ? 1_000_000 : 4, [], 60_000, !sums, sums);

test('a file is read as it was written, and bytes that are not one are refused', () => {
  const buffer = file(OPEN, [totals(OPEN, 15, 1, 2), flow(OPEN + HOUR, 3, 4)]), blocks = readChartFile(buffer, OPEN);
  assert.deepEqual([...blocks.keys()], [OPEN, OPEN + HOUR]);
  assert.deepEqual(blocks.get(OPEN)!.names, [PERP, SPOT]);
  assert.deepEqual([...new Float32Array(blocks.get(OPEN + HOUR)!.columns[1]!).subarray(0, 2)], [3, 3]);
  assert.throws(() => readChartFile(buffer, OPEN + 1));
  assert.throws(() => readChartFile(buffer.slice(0, buffer.byteLength - 1), OPEN));
  assert.throws(() => readChartFile(new Uint8Array(40).buffer, 0));
  assert.deepEqual(fileStarts(DAY, 10 * DAY + 1, 12 * DAY), [10 * DAY, 11 * DAY]);
});

test('bars add up the markets asked, and a minute several markets hold is one minute', () => {
  const block = readChartFile(file(OPEN, [totals(OPEN, 1, 7, 3)]), OPEN).get(OPEN)!, bars: OlderBars = new Map();
  addTotals(bars, block, 1, id => id, OPEN, OPEN + HOUR, 15 * MINUTE);
  assert.equal(bars.size, 4);
  assert.deepEqual((({ buy, sell, minutes, buyN, sellN, complete }) => ({ buy, sell, minutes, buyN, sellN, complete }))(bars.get(OPEN)!), { buy: 210, sell: 90, minutes: 15, buyN: 90, sellN: 60, complete: true });
  const one: OlderBars = new Map();
  addTotals(one, block, 1, id => id === SPOT ? 'x' : undefined, OPEN + 30 * MINUTE, OPEN + HOUR, HOUR);
  assert.deepEqual([one.get(OPEN)!.buy, one.get(OPEN)!.minutes], [210, 30]);
});

test('price rows are shared out over the rows drawn, and none is lost', () => {
  // Rows of $8 at 6,250 ($50,000) and 6,251, drawn on rows of $4 and of $20.
  const block: ChartBlock = readChartFile(file(OPEN, [{ hour: OPEN, names: [PERP], columns: [new Float64Array([8]), new BigUint64Array([1n]), new Uint16Array([2]), new Int32Array([6_250, 1]), new Float32Array([80, 40]), new Float32Array([8, 4])] }]), OPEN).get(OPEN)!;
  const rows = (step: number): [number, number][] => { const bars: OlderBars = new Map(); addRows(bars, block, 15, id => id, OPEN, OPEN + HOUR, HOUR, step); return [...bars.get(OPEN)!.rows].map(([row, c]): [number, number] => [row * step, Math.round(c.buy * 1e6) / 1e6]); };
  assert.deepEqual(rows(4), [[50_000, 40], [50_004, 40], [50_008, 20], [50_012, 20]]);
  assert.deepEqual(rows(20), [[50_000, 120]]);
  assert.deepEqual(rows(12), [[49_992, 80 / 2], [50_004, 80 / 2 + 40]]);
});

test('older bars come from the files and newer ones from the source, each minute once', async () => {
  const w = await world(6), from = OPEN - 40 * HOUR;
  put(w, 'cwide', hoursOf(from, OPEN).map(h => totals(h, 15, 100, 50)));
  const answer = await ask(w, '1h', from, OPEN + HOUR), t = (n: number): number => OPEN - n * HOUR;
  assert.equal(answer.from, from);
  assert.deepEqual(answer.bars.map(b => b.t), hoursOf(from, OPEN + HOUR));
  // The source recorded six whole hours; from the second of them it answers.
  const buy = new Map(answer.bars.map(b => [b.t, b.buyUsd]));
  assert.equal(buy.get(t(40)), 800); assert.equal(buy.get(t(6)), 800); assert.equal(buy.get(t(5)), 600);
  const older = answer.bars[0]!;
  assert.deepEqual([older.older, older.minutes, older.stats!.buyN, older.stats!.buy[0], Math.round(older.buyCoin! * 1e6)], [true, 60, 24, 800, 16_000]);
  assert.equal(answer.bars.at(-1)!.older, undefined);
  assert.equal(answer.totals, true); assert.equal(answer.coins, true);
});

test('a window the source holds is its own answer', async () => {
  const w = await world(6);
  await ask(w, '1h', OPEN - 5 * HOUR, OPEN + HOUR);
  assert.deepEqual(w.own.at(-1), `${PERP},${SPOT}|1h|${OPEN - 5 * HOUR}|${OPEN + HOUR}`);
  assert.equal(w.asked.filter(u => u.includes('/v1/d/')).length, 0);
});

test('a gap in a page\'s recordings is filled; a server, which counts more markets, answers all it has', async () => {
  for (const [kind, filled] of [['browser', 800], ['server', undefined]] as const) {
    const w = await world(20, { kind, gap: 5 });
    put(w, 'cwide', hoursOf(OPEN - 30 * HOUR, OPEN).map(h => totals(h, 15, 100, 50)));
    const answer = await ask(w, '1h', OPEN - 30 * HOUR, OPEN + HOUR);
    assert.equal(answer.bars.find(b => b.t === OPEN - 5 * HOUR)?.buyUsd, filled, kind);
    assert.equal(answer.bars.find(b => b.t === OPEN - 30 * HOUR)?.buyUsd, 800, kind);
  }
});

test('the bar the two meet in is added up from both', async () => {
  // The files end an hour before the hour under way, in the middle of a four-hour bar, where the source takes over.
  const bar = OPEN - 3 * HOUR, through = OPEN - HOUR, w = await world(1, { through }), open = Math.ceil((NOW - OPEN) / MINUTE);
  assert.equal(bar % (4 * HOUR), 0);
  put(w, 'cwide', hoursOf(bar, through).map(h => totals(h, 15, 100, 50)));
  const { bars } = await ask(w, '4h', bar, bar + 4 * HOUR);
  assert.deepEqual(bars.map(b => [b.t, b.minutes, b.buyUsd, b.sellUsd]), [[bar, 180 + open, 1_600 + 10 * (60 + open), 800 + 5 * (60 + open)]]);
});

test('rows come with each market\'s part, and a long window in parts', async () => {
  const w = await world(6), from = OPEN - 10 * DAY;
  put(w, 'cwide', hoursOf(from, OPEN).map(h => totals(h, 15, 100, 50)));
  put(w, 'crowswide', hoursOf(from, OPEN).map(h => ({ hour: h, names: [PERP, SPOT], columns: [new Float64Array([8]), new BigUint64Array([1n, 1n]), new Uint16Array([1, 1]), new Int32Array([6_250, 6_250]), new Float32Array([60, 20]), new Float32Array([6, 2])] })));
  const first = await ask(w, '1h', from, OPEN + HOUR, false);
  assert.ok(first.from! > from && first.from! < OPEN - 5 * DAY + 6 * HOUR, 'five days before the source at most');
  const older = first.bars.find(b => b.t === OPEN - 2 * DAY)!;
  assert.deepEqual(older.rows, [[50_000, 40, 4], [50_004, 40, 4]]);
  assert.deepEqual(first.venues, ['okx:BTC-USDT-SWAP', PERP, SPOT]);
  assert.deepEqual(older.venueRows, [[1, 30, 3, 2, 10, 1], [1, 30, 3, 2, 10, 1]]);
  const second = await ask(w, '1h', from, first.from!, false);
  assert.ok(second.from! < first.from! && second.bars.every(b => b.t < first.from!) && second.bars.length > 0);
  assert.ok(w.own.at(-1)!.endsWith('|0|1'), 'the source is asked only its row height');
  // Rows with no budget are the source's own: the traps read them on its finest.
  w.own.length = 0;
  await w.source.footprint(PERP, '1h', from, OPEN, 1);
  assert.deepEqual(w.own, [`${PERP}|1h|${from}|${OPEN}`]);
});

test('files that cannot be had leave the source\'s own answer, and the older part is asked for again', async () => {
  const w = await world(6), from = OPEN - 40 * HOUR;
  w.files.set(`cwide/${Math.floor(from / SETS.cwide) * SETS.cwide}.bin`, 503);
  w.files.set(`cwide/${Math.floor(OPEN / SETS.cwide) * SETS.cwide}.bin`, 503);
  const answer = await ask(w, '1h', from, OPEN + HOUR);
  assert.equal(answer.from, OPEN - 5 * HOUR);
  assert.ok(answer.bars.length > 0 && answer.bars.every(b => b.t >= OPEN - 5 * HOUR));
  await assert.rejects(ask(w, '1h', from, OPEN - 10 * HOUR));
  const before = w.asked.length;
  await ask(w, '1h', from, OPEN + HOUR);
  assert.equal(w.asked.length, before, 'it rests before it asks again');
});

test('without a membership nothing is asked and nothing changes; with one the older history comes', async () => {
  const w = await world(6, { pass: null });
  assert.equal(w.history.first, null);
  await ask(w, '1h', OPEN - 40 * HOUR, OPEN + HOUR);
  assert.deepEqual(w.asked, []); assert.equal(w.own.length, 1); assert.equal(w.source.flowMinutes, undefined);
  w.pass.value = 'pass'; w.history.memberChanged();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual([w.changes(), w.history.first, typeof w.source.flowMinutes], [1, OPEN - 30 * DAY, 'function']);
});

test('a membership that is gone closes what it opened at once, also while its list is being read; one being renewed does not', async () => {
  const w = await world(6);
  w.pass.value = null; w.history.memberChanged();
  assert.equal(w.history.first, OPEN - 30 * DAY, 'its pass is being renewed');
  w.gone.value = true; w.history.memberChanged();
  assert.deepEqual([w.history.first, w.source.flowMinutes, w.changes()], [null, undefined, 2]);
  w.pass.value = 'pass'; w.gone.value = false; w.history.memberChanged(); w.pass.value = null; w.gone.value = true; w.history.memberChanged();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(w.history.first, null, 'an answer to a membership gone meanwhile');
  // Gone and back while its list was being read: the next one's own is used.
  w.pass.value = 'next'; w.gone.value = false; w.history.memberChanged();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(w.history.first, OPEN - 30 * DAY);
  // A file on its way when the membership goes is not used, and one being renewed keeps an older list.
  put(w, 'cliq', []);
  const day = Math.floor((OPEN - 30 * HOUR) / DAY) * DAY;
  w.files.set(`cliq/${day}.bin`, file(day, []));
  w.own.length = 0;
  const asking = w.source.liquidations!(OPEN - 30 * HOUR, OPEN + HOUR, 0);
  w.pass.value = null; w.gone.value = true; w.history.memberChanged();
  await asking;
  assert.ok(w.own.includes(`liq|${OPEN - 30 * HOUR}|${OPEN + HOUR}`), w.own.join());
  assert.ok(!w.asked.some(u => u.includes('/cliq/')));
  w.pass.value = 'again'; w.gone.value = false; w.history.memberChanged();
  await new Promise(resolve => setTimeout(resolve, 5));
  w.clock.now += 25 * MINUTE; w.pass.value = null; w.history.memberChanged();
  assert.equal(w.history.first, OPEN - 30 * DAY, 'its pass is being renewed, its link still good');
});

test('files that cannot be read hide nothing the source recorded, and none is asked for outside what is built', async () => {
  const w = await world(6);
  await w.source.prints(OPEN - 400 * DAY, OPEN + HOUR, 25_000);
  const asked = w.asked.filter(u => u.includes('/cbigwide/')).map(u => Number(/(\d+)\.bin/.exec(u)![1]));
  assert.ok(asked.length > 0 && asked.length <= 5 && Math.min(...asked) >= OPEN - 38 * DAY, asked.join());
  for (const start of fileStarts(DAY, OPEN - 2 * DAY, OPEN)) for (const set of ['cbig', 'cliq']) w.files.set(`${set}/${start}.bin`, 500);
  w.own.length = 0;
  const from = OPEN - 30 * HOUR;
  await w.source.prints(from, OPEN + HOUR, 25_000);
  assert.ok(w.own.includes(`prints|${from}|${OPEN + HOUR}`));
  w.clock.now += 21_000;
  await w.source.liquidations!(from, OPEN + HOUR, 25_000);
  assert.ok(w.own.includes(`liq|${from}|${OPEN + HOUR}`));
});

test('a refused pass is not shown again; another one is', async () => {
  const w = await world(6, { pass: null });
  w.list.status = 403; w.pass.value = 'old'; w.history.memberChanged();
  await new Promise(resolve => setTimeout(resolve, 5));
  w.history.memberChanged(); await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(w.asked.length, 1); assert.equal(w.history.first, null);
  w.list.status = 200; w.pass.value = 'new'; w.history.memberChanged(); await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(w.history.first, OPEN - 30 * DAY);
});

test('the list is read again as hours are added, and a link that ran out is not used', async () => {
  const w = await world(6);
  assert.equal(w.asked.length, 1);
  w.clock.now += 25 * MINUTE; assert.notEqual(w.history.first, null);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual([w.asked.length, w.changes()], [2, 1]);
  w.clock.now += 13 * HOUR; assert.equal(w.history.first, null);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(w.history.first, OPEN - 30 * DAY); assert.equal(w.changes(), 2, 'what was answered without it is asked again');
});

test('older flow goes up to where the source\'s own begins, a minute at a time', async () => {
  const w = await world(6), from = OPEN - 3 * HOUR;
  put(w, 'cflow', hoursOf(from, OPEN).map(h => flow(h, 9, 4)));
  const frame = await w.source.flowMinutes!([PERP], from, OPEN + HOUR), s = frame.instruments[0]!;
  assert.equal(frame.from, from); assert.equal(frame.instruments.length, 1);
  assert.deepEqual([s.id, s.t0, s.buy.length, s.buy[0], s.sell[0], s.px[0], s.lo[0], s.hi[0]], [PERP, from, 240, 9, 4, 50_000, 0, 5]);
  // Up to the end asked, so that the line meets the seconds the page holds; nothing traded past the files.
  assert.deepEqual([s.buy[179], s.buy[180], s.px[180]], [9, 0, 0]);
});

test('a server\'s own minutes lie over the files\', and its name for Binance spot is used', async () => {
  const files = new Map<string, ArrayBuffer>(), from = OPEN - 3 * HOUR, id = 'binance:BTCUSDT:spot', n = 120, start = Math.floor(from / SETS.cflow) * SETS.cflow;
  files.set(`cflow/${start}.bin`, file(start, hoursOf(from, OPEN).filter(h => h < start + SETS.cflow).map(h => flow(h, 9, 4))));
  const second = start + SETS.cflow;
  if (second < OPEN) files.set(`cflow/${second}.bin`, file(second, hoursOf(second, OPEN).map(h => flow(h, 9, 4))));
  const mine = { id, t0: OPEN - 2 * HOUR, buy: f32(n, 1), sell: f32(n, 1), px: f32(n, 2), lo: f32(n, -1), hi: f32(n, 1) };
  const source = { kind: 'server', footprint: async () => ({ step: 0, fine: 0, bars: [] }), prints: async () => [], flowMinutes: async () => ({ from, to: OPEN, instruments: [mine] }) } as unknown as DataSource;
  const history = new ChartHistory(source, { base: 'https://h/v1/data/btc', pass: () => 'p', now: () => NOW, fetch: async url => url.endsWith('latest.json') ? Response.json({ first: OPEN - 30 * DAY, through: OPEN, sets: SETS, link: `/v1/d/${'k'.repeat(43)}/` }) : new Response(files.get(url.slice(url.indexOf('/btc/') + 5)) ?? null, { status: files.has(url.slice(url.indexOf('/btc/') + 5)) ? 200 : 404 }) });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(history.first);
  const s = (await source.flowMinutes!([id], from, OPEN)).instruments[0]!;
  assert.deepEqual([s.id, s.t0, s.buy.length, s.buy[59], s.buy[60], s.lo[60], s.buy[179]], [id, from, 180, 9, 1, -1, 1]);
});

test('large trades and liquidations: the files before the source, the source after, the largest first', async () => {
  const w = await world(6), hour = OPEN - 30 * HOUR;
  put(w, 'cbig', [{ hour, names: [PERP, SPOT], columns: [new Float32Array([0]), new Uint32Array([1_000, 2_000, 3_000]), new Uint8Array([1, 2, 0]), new Float64Array([50_000.5, 50_001, 50_002]), new Float64Array([1e6, 2e6, 9_000]), new Uint32Array([4, 0, 1]), new Float32Array([50_000, 0, 50_002]), new Float32Array([50_010, 0, 50_002])] }]);
  put(w, 'cliq', [{ hour, names: [PERP], columns: [new Uint32Array([500, 600]), new Uint8Array([3, 0]), new Float64Array([1, 2]), new Float64Array([7_000, 8_000]), new Float64Array([1.5, 2])] }]);
  const prints = await w.source.prints(hour, OPEN + HOUR, 25_000);
  assert.deepEqual(prints.slice(0, 2), [{ t: hour + 1_000, id: PERP, side: 'buy', price: 50_000.5, usd: 1e6, lo: 50_000, hi: 50_010, n: 4 }, { t: hour + 2_000, id: SPOT, side: 'sell', price: 50_001, usd: 2e6 }]);
  assert.equal(prints.length, 3); assert.deepEqual(w.own.filter(x => x.startsWith('prints')), [`prints|${OPEN - 5 * HOUR}|${OPEN + HOUR}`]);
  assert.deepEqual(await w.source.liquidations!(hour, hour + HOUR), [{ t: hour + 500, id: PERP, side: 'long', price: 1, usd: 7_000, reported: 1.5, kind: 'bankruptcy' }, { t: hour + 600, id: PERP, side: 'short', price: 2, usd: 8_000, reported: 2, kind: 'fill' }]);
  assert.equal(w.own.filter(x => x.startsWith('liq')).length, 0, 'the source is not asked about before it');
});

test('the orders of some minutes: those from before the source out of the files, each in its place', async () => {
  const w = await world(6), hour = OPEN - 30 * HOUR;
  put(w, 'cbig', [{ hour, names: [PERP, SPOT], columns: [new Float32Array([40_000]), new Uint32Array([1_000, 2_000, 70_000]), new Uint8Array([1, 2, 0]), new Float64Array([1, 2, 3]), new Float64Array([1e6, 50_000, 90_000]), new Uint32Array(3), new Float32Array(3), new Float32Array(3)] }]);
  const got = await w.source.printsAt!([OPEN, hour, OPEN + 60_000, hour + 60_000], 60_000, 25_000);
  assert.deepEqual(got.map(s => [s.prints.map(p => p.usd), s.floor]), [[[30_000], 25_000], [[1e6, 50_000], 40_000], [[30_000], 25_000], [[90_000], 40_000]]);
  assert.deepEqual(w.own.filter(q => /^(at|prints)/.test(q)), [`at|${OPEN},${OPEN + 60_000}`], 'the source in one question, for its own alone');
});

test('some of the large trades: the files\' own and the source\'s, from the size the hours\' files hold them all', async () => {
  const w = await world(6), hour = OPEN - 30 * HOUR, only = { max: 1e6, ids: [PERP] };
  put(w, 'cbig', [{ hour, names: [PERP, SPOT], columns: [new Float32Array([120_000]), new Uint32Array([1_000, 2_000, 3_000, 4_000]), new Uint8Array([1, 2, 0, 1]), new Float64Array([1, 2, 3, 4]), new Float64Array([1e6, 400_000, 300_000, 120_000]), new Uint32Array(4), new Float32Array(4), new Float32Array(4)] }]);
  const got = await w.source.printsOf!(hour, OPEN + HOUR, 100_000, only);
  assert.deepEqual([got.prints.map(p => [p.id, p.usd]), got.floor, got.final], [[[PERP, 300_000], [PERP, 120_000], [PERP, 130_000]], 120_000, true]);
  assert.deepEqual(w.own.filter(q => /^(some|prints)\|/.test(q)), [`some|${OPEN - 5 * HOUR}|${OPEN + HOUR}`], 'the source is asked for its own hours alone');
  assert.deepEqual([got.everyone, (await w.source.printsOf!(OPEN, OPEN + HOUR, 100_000, only)).everyone], [undefined, []], 'what an answer was picked out of serves the next row where the files have no part in it');
  // A full answer of the source's own that ends among orders of the smallest size asked for may lack some of those: a shorter stretch has them.
  const tied = await w.source.printsOf!(OPEN, OPEN + HOUR, 100_000, { ...only, max: 7e5 }); assert.deepEqual([tied.prints.length, tied.floor, tied.wide], [PRINTS_PER_ANSWER - 1, 100_000.01, true]);
  // Over more than four days the files read hold fewer of each hour: a shorter stretch would bring more.
  const far = OPEN - 120 * HOUR; put(w, 'cbigwide', [{ hour, names: [PERP], columns: [new Float32Array([600_000]), new Uint32Array([1_000]), new Uint8Array([1]), new Float64Array([1]), new Float64Array([700_000]), new Uint32Array(1), new Float32Array(1), new Float32Array(1)] }]);
  const wide = await w.source.printsOf!(far, OPEN + HOUR, 100_000, only); assert.deepEqual([wide.floor, wide.final, wide.wide, got.wide], [600_000, true, true, undefined]);
  // Everyone's, put together with a file that holds its hour's largest alone, says so too: a map zoomed to it is not told there are none smaller.
  const all = await w.source.prints(hour, OPEN + HOUR, 25_000); assert.equal(wholeFrom(all, 25_000), 120_000);
  assert.equal(wholeFrom(await w.source.prints(OPEN, OPEN + HOUR, 25_000), 25_000), 25_000);
});

test('a footprint asks again for everything once there is more, and not for size lines the files lack', async () => {
  const data = new FootprintData(true), calls: number[] = [], view = { t0: NOW - 4 * HOUR, t1: NOW, p0: 1, p1: 2 };
  const load = async (_i: string, _t: string, from: number): Promise<FootprintResponse> => { calls.push(from); return { step: 1, fine: 1, totals: true, coins: true, bars: [{ t: OPEN - 3 * HOUR, rows: [], buyUsd: 1, sellUsd: 1, older: true, stats: { buyN: 1, sellN: 1, buy: new Array<number>(8).fill(0), sell: new Array<number>(8).fill(0) } }] }; };
  const go = (): boolean => data.ensure(PERP, '1h', view, 0, load, () => undefined, [300_000], NOW);
  assert.equal(go(), true); await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(go(), false);
  data.forget(); assert.equal(data.bars.size, 1, 'what is held stays drawn');
  assert.equal(go(), true); assert.equal(calls.length, 2);
  // The bar survives as one of the files': `readBar` keeps the flag.
  await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(data.bars.get(OPEN - 3 * HOUR)!.older, true);
});

test('liquidations are known from where the older history begins', () => {
  assert.equal(liquidationCover('browser', NOW - HOUR, NOW), NOW - HOUR);
  assert.equal(liquidationCover('browser', NOW - HOUR, NOW, NOW - 30 * DAY), NOW - 30 * DAY);
});
