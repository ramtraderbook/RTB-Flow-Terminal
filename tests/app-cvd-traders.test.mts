import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTraderModel, everyoneNet, traderHeroLabel, traderHover, traderLanes, traderRanges, traderRowLabel, traderStep, traderTopLabel, TRADER_MINUTES_MS, type TraderInput } from '../src/app/cvd/traders.ts';
import { LABEL_LINE, flowWindows } from '../src/app/cvd/text.ts';
import { signedAmount } from '../src/app/units.ts';
import { CVD_DEFAULTS, readCvd } from '../src/app/cvd/settings.ts';
import { readFlowView, linesView } from '../src/app/tns/model.ts';
import { sumSlot, type FlowSlot } from '../src/app/live-lanes.ts';
import { ZERO_CELL, cellBought, cellSold, type LiveCell, type LiveFlowRow } from '../src/app/live-flows.ts';

const M = 60_000, H = 60 * M, D = 24 * H;
const T0 = Date.UTC(2026, 11, 20);
/** Bought and sold at market, as longs opened and closed. */
const cell = (buy: number, sell: number): LiveCell => [buy, sell, 0, 0, 0, 0] as unknown as LiveCell;
const add = (list: readonly LiveCell[]): LiveCell => { const a = [0, 0, 0, 0, 0, 0]; for (const c of list) for (let i = 0; i < 6; i++) a[i]! += c[i]!; return a as unknown as LiveCell; };
/** A minute in which PnL band `band` (and account-size band `size`) took `net`, with `other` from a taker in no group. */
function row(t: number, trades: readonly { band: number; size: number; buy: number; sell: number }[], price = 100_000, coverMs = M): LiveFlowRow {
  const pnl = new Array<LiveCell>(8).fill(ZERO_CELL), size = new Array<LiveCell>(8).fill(ZERO_CELL); let pnlOther = ZERO_CELL, sizeOther = ZERO_CELL;
  for (const x of trades) {
    const c = cell(x.buy, x.sell);
    if (x.band < 0) pnlOther = add([pnlOther, c]); else pnl[x.band] = add([pnl[x.band]!, c]);
    if (x.size < 0) sizeOther = add([sizeOther, c]); else size[x.size] = add([size[x.size]!, c]);
  }
  return { t, coverMs, price, all: add([...pnl, pnlOther]), pnl, pnlOther, size, sizeOther, makers: null };
}
const slot = (r: LiveFlowRow): FlowSlot => sumSlot(r.t, M, [r]);
const input = (slots: FlowSlot[], over: Partial<TraderInput> = {}): TraderInput => ({ slots, step: M, t0: T0, t1: T0 + 10 * M, columns: 10, split: 'sides', since: T0 - D, edge: T0 + 10 * M, knows: () => true, makers: false, coins: false, ...over });
const net = (m: ReturnType<typeof buildTraderModel>, key: string): number => m.rows.find(r => r.key === key)!.lane.delta;

test('the cells used here read back as bought and sold', () => { assert.equal(cellBought(cell(7, 3)), 7); assert.equal(cellSold(cell(7, 3)), 3); });

test('three choices of rows, those in no group last, and Everyone never among them', () => {
  assert.equal(traderLanes('sides', false).length, 3);
  for (const split of ['pnl', 'size'] as const) {
    const lanes = traderLanes(split, false);
    assert.equal(lanes.length, 9, 'eight groups and the rest');
    assert.ok(lanes[8]!.muted, 'the unlabelled stand last');
    assert.ok(lanes.every(l => l.id !== 'all'));
  }
});

test('the rows add up to Everyone in every choice, at the end and in every column', () => {
  let s = 7; const r = (): number => { s = (s * 16_807) % 2_147_483_647; return s / 2_147_483_647; };
  const slots = Array.from({ length: 10 }, (_, i) => slot(row(T0 + i * M, Array.from({ length: 12 }, () => ({ band: Math.floor(r() * 9) - 1, size: Math.floor(r() * 9) - 1, buy: Math.round(r() * 1e6), sell: Math.round(r() * 1e6) })))));
  for (const split of ['sides', 'pnl', 'size'] as const) {
    const m = buildTraderModel(input(slots, { split }));
    assert.equal(m.rows.reduce((a, x) => a + x.lane.delta, 0), m.everyone.lane.delta, split);
    assert.equal(m.rows.reduce((a, x) => a + x.lane.gross, 0), m.everyone.lane.gross, split);
    assert.ok(Math.abs(m.rows.reduce((a, x) => a + x.share, 0) - 1) < 1e-9, split);
    for (let c = 0; c < 10; c++) assert.ok(Math.abs(m.rows.reduce((a, x) => a + x.lane.last[c]!, 0) - m.everyone.lane.last[c]!) < 1, `${split}, column ${c}`);
    assert.equal(m.everyone.lane.last[9], m.everyone.lane.delta, 'the figure is where the line ends');
  }
});

test('winners buying while losers sell: opposite lines where Everyone is flat', () => {
  const slots = Array.from({ length: 10 }, (_, i) => slot(row(T0 + i * M, [{ band: 0, size: 7, buy: 100, sell: 0 }, { band: 7, size: 0, buy: 0, sell: 100 }])));
  const m = buildTraderModel(input(slots));
  assert.deepEqual(m.rows.map(r => r.lane.delta), [1000, -1000, 0]);
  assert.equal(m.everyone.lane.delta, 0);
});

test('a minute not recorded breaks the lines, which go on from where they stood, and the figures say they are short', () => {
  const slots = [0, 1, 2, 6, 7, 8, 9].map(i => slot(row(T0 + i * M, [{ band: 0, size: 0, buy: 10, sell: 0 }])));
  const m = buildTraderModel(input(slots)), last = m.rows[0]!.lane.last;
  assert.ok(m.short && !m.pending);
  assert.ok(Number.isNaN(last[4]!), 'nothing drawn in the gap');
  assert.equal(last[6], 40, 'it goes on from 30');
  assert.equal(m.rows[0]!.lane.delta, 70);
  assert.ok(traderRowLabel(m.rows[0]!, m, { bare: false }, 60)[1]!.text.startsWith('≈'));
});

test('a file not read yet is pending, never said to be a hole', () => {
  const slots = [6, 7, 8, 9].map(i => slot(row(T0 + i * M, [{ band: 0, size: 0, buy: 10, sell: 0 }])));
  const m = buildTraderModel(input(slots, { knows: t => t >= T0 + 6 * M }));
  assert.ok(m.pending && !m.short);
  assert.ok(traderRowLabel(m.rows[0]!, m, { bare: false }, 60)[1]!.text.startsWith('≈'), 'a figure of part of the window never passes for the whole');
});

test('before the recording began nothing is drawn, nothing is short, and nothing is loading', () => {
  const m = buildTraderModel(input([], { since: T0 + D }));
  assert.ok(!m.drawn && !m.short && !m.pending);
  assert.deepEqual(traderRowLabel(m.rows[0]!, m, { bare: false }, 60).length, 1, 'its name alone: a zero would say nothing traded');
});

test('the line ends at the moment the files speak to, not at the end of the bar under way', () => {
  const slots = [0, 1, 2, 3, 4].map(i => slot(row(T0 + i * M, [{ band: 0, size: 0, buy: 10, sell: 0 }], 100_000, i === 4 ? 30_000 : M)));
  const m = buildTraderModel(input(slots, { edge: T0 + 4.5 * M, columns: 20 })), last = m.rows[0]!.lane.last;
  assert.equal(last[8], 50);
  assert.ok(Number.isNaN(last[10]!), 'nothing ahead of the edge');
  assert.ok(!m.short, 'the bar under way is whole so far');
});

test('in coins each minute is converted at its own price', () => {
  const slots = [slot(row(T0, [{ band: 0, size: 0, buy: 100_000, sell: 0 }], 100_000)), slot(row(T0 + M, [{ band: 0, size: 0, buy: 100_000, sell: 0 }], 50_000))];
  const m = buildTraderModel(input(slots, { t1: T0 + 2 * M, edge: T0 + 2 * M, coins: true }));
  assert.ok(Math.abs(net(m, m.rows[0]!.key) - 3) < 1e-9);
});

test('one scale for the rows: a dollar is as tall in each, and zero is inside every one', () => {
  const slots = Array.from({ length: 10 }, (_, i) => slot(row(T0 + i * M, [{ band: 0, size: 0, buy: 1000, sell: 0 }, { band: 7, size: 0, buy: 0, sell: 10 }])));
  const m = buildTraderModel(input(slots)), ranges = traderRanges(m.rows, 1);
  const spans = ranges.map(r => r!.hi - r!.lo);
  assert.ok(spans.every(v => Math.abs(v - spans[0]!) < 1e-6));
  assert.ok(ranges.every(r => r!.lo <= 0 && r!.hi >= 0));
});

test('bars are at most two a column, and hours at least past seven days', () => {
  assert.equal(traderStep(4 * H, 300), M);
  assert.equal(traderStep(D, 300), 5 * M);
  assert.equal(traderStep(TRADER_MINUTES_MS, 300), H);
  assert.equal(traderStep(TRADER_MINUTES_MS + M, 5000), H);
  for (const span of [H, D, 3 * D, 30 * D]) for (const cols of [60, 200, 900]) { const step = traderStep(span, cols); assert.ok(span / step <= 2 * cols || step === D); }
});

test('the labels fit their height, and the top row names the venue so nobody reads it as every exchange', () => {
  const m = buildTraderModel(input([slot(row(T0, [{ band: 0, size: 0, buy: 10, sell: 4 }]))]));
  const w = flowWindows({ t0: T0, t1: T0 + 10 * M, live: true, chip: null, rankSec: 3600, rankEnd: T0 + 10 * M, rankLive: true, rebase: true, bare: false, now: T0 + 10 * M, merge: true });
  assert.equal(traderRowLabel(m.rows[0]!, m, w, 60).length, 3);
  assert.equal(traderRowLabel(m.rows[0]!, m, w, 32).length, 2, 'the share gives way first');
  for (const h of [44, 60, 92, 140]) { const top = traderTopLabel(m, w, h); assert.equal(top[0]!.text, 'HYPERLIQUID'); assert.ok(top.length * 12 <= Math.max(36, h - 6)); }
  assert.ok(traderHover(m.rows[0]!, m, w, { column: 0, time: T0 + M }, false)[0]!.text.includes('Hyperliquid BTC'));
});

test('the phone\'s chart is named for Everyone with the price under it, and for the price alone where there is no line', () => {
  const m = buildTraderModel(input([slot(row(T0, [{ band: 0, size: 0, buy: 9, sell: 4 }]))]));
  const w = flowWindows({ t0: T0, t1: T0 + 10 * M, live: true, chip: null, rankSec: 3600, rankEnd: T0 + 10 * M, rankLive: true, rebase: true, bare: false, now: T0 + 10 * M, merge: true });
  const label = traderHeroLabel(m, w, 46_533.7, 160), top = traderTopLabel(m, w, 160 - LABEL_LINE);
  assert.deepEqual(label.slice(0, -1), top, 'the top row\'s label, less the price\'s line');
  assert.deepEqual(label.at(-1), { text: '46,533.7', tone: 'text', swatch: 'price' });
  assert.deepEqual(traderHeroLabel(null, w, 46_533.7, 160), [label.at(-1)], 'without Plus, or on another coin');
  assert.deepEqual(traderHeroLabel(null, w, NaN, 160), [], 'no price yet: no words');
});

test('the phone\'s line under the header says Everyone\'s net, and ≈ where a minute of it is missing or not read yet', () => {
  assert.equal(everyoneNet({ short: false, pending: false }, 5), signedAmount(5));
  assert.equal(everyoneNet({ short: true, pending: false }, -5), `≈${signedAmount(-5)}`);
  assert.equal(everyoneNet({ short: false, pending: true }, 5), `≈${signedAmount(5)}`);
});

test('an account size has a short name for a narrow label', () => {
  const m = buildTraderModel(input([slot(row(T0, [{ band: 0, size: 0, buy: 10, sell: 4 }]))], { split: 'size' }));
  for (const r of m.rows.slice(0, 8)) { assert.ok(r.short.length < r.name.length, r.name); assert.equal(traderRowLabel(r, m, { bare: false }, 60)[0]!.alt, r.short); }
});

test('the view and its choice are kept, and a damaged save falls back', () => {
  assert.equal(readFlowView('traders'), 'traders'); assert.ok(linesView('traders'));
  assert.equal(readCvd({ traders: 'size' }).traders, 'size');
  assert.equal(readCvd({ traders: 'nonsense' }).traders, CVD_DEFAULTS.traders);
  assert.equal(readCvd(undefined).traders, 'sides');
});
