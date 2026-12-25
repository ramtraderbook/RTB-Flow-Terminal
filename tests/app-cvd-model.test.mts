import test from 'node:test';
import assert from 'node:assert/strict';
import { FlowBook } from '../src/app/flow-book.ts';
import { Ranker } from '../src/app/cvd/rank.ts';
import { buildModel, type CvdModel } from '../src/app/cvd/model.ts';
import { CVD_DEFAULTS, rankWindowMs, readCvd } from '../src/app/cvd/settings.ts';
import { laneNet } from '../src/app/cvd/hero.ts';
import { aggregateHover, aggregateLabel, divergence, flowWindows, labelHeight, lengthText, rowHover, rowLabel, signedUsd, windowName, type FlowWindows } from '../src/app/cvd/text.ts';
import { hueGap, hueOf, laneColors, nearDirection } from '../src/app/cvd/colors.ts';
import { clock } from '../src/app/format.ts';
import { PALETTES, contrastRatio } from '../src/app/theme.ts';

const NOW = Date.UTC(2026, 9, 6, 12, 30, 0);
const SEC = NOW / 1000;
const kinds: Record<string, 'spot' | 'perp'> = { 'binance:BTCUSDT': 'perp', 'binancespot:BTCUSDT': 'spot', 'coinbase:BTC-USD': 'spot', 'bybit:BTCUSDT': 'perp', 'okx:BTC-USDT-SWAP': 'perp', 'hyperliquid:BTC-PERP': 'perp' };
const kindOf = (id: string) => kinds[id] ?? null;

/** Per second: `buy` and `sell` USD for `seconds` seconds ending at NOW (an instrument that stopped trading `quietFor` seconds ago stops there). */
function feed(book: FlowBook, id: string, buy: number, sell: number, seconds = 7_200, quietFor = 0): void {
  const items: [string, number, number, number][] = [];
  for (let i = seconds - 1; i >= quietFor; i--) items.push([id, (SEC - i) * 1000, buy, sell]);
  book.apply(items);
}
const model = (book: FlowBook, ids: string[], over: Partial<Parameters<typeof buildModel>[0]> = {}): CvdModel => buildModel({
  flow: book, ids, kindOf, t0: NOW - 3_600_000, t1: NOW, columns: 60, now: NOW, settings: { ...CVD_DEFAULTS, span: '1h', rank: '1h' }, ranker: new Ranker(), ...over,
});

/** The windows the labels name: an hour drawn as the map's span (no chip) ending now, ranked over the hour, unless told otherwise. */
const W = (over: Partial<Parameters<typeof flowWindows>[0]> = {}): FlowWindows => flowWindows({ t0: NOW - 3_600_000, t1: NOW, live: true, chip: null, rankSec: 3_600, rankEnd: NOW, rankLive: true, rebase: true, bare: false, now: NOW, merge: true, ...over });

function market(): { book: FlowBook; ids: string[] } {
  const book = new FlowBook();
  feed(book, 'binance:BTCUSDT', 60_000, 40_000);          // perp: +20k/s net, 100k/s gross
  feed(book, 'binancespot:BTCUSDT', 12_000, 18_000);      // spot: -6k/s, 30k/s
  feed(book, 'coinbase:BTC-USD', 5_000, 4_000);           // 9k/s
  feed(book, 'bybit:BTCUSDT', 20_000, 30_000);            // 50k/s
  feed(book, 'hyperliquid:BTC-PERP', 1_000, 1_000);       // 2k/s
  return { book, ids: ['binance:BTCUSDT', 'binancespot:BTCUSDT', 'coinbase:BTC-USD', 'bybit:BTCUSDT', 'hyperliquid:BTC-PERP', 'nodata:BTC'] };
}

test('exchanges are ranked by volume, a spot twin shares its exchange, and an instrument with no flow is left out', () => {
  const { book, ids } = market();
  const m = model(book, ids);
  assert.deepEqual(m.rows.map(r => r.key), ['binance', 'bybit', 'coinbase', 'hyperliquid']);
  assert.deepEqual(m.rows.map(r => r.rank), [1, 2, 3, 4]);
  assert.deepEqual(m.rows[0]!.lanes.map(l => l.kind), ['spot', 'perp'], 'spot first, then perp');
  assert.equal(m.instruments, 5);
  assert.ok(Math.abs(m.rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9, 'all four are shown, so the shares make a whole');
  const perp = m.rows[0]!.lanes[1]!, spot = m.rows[0]!.lanes[0]!;
  assert.equal(perp.delta, 20_000 * 3_600); assert.equal(perp.gross, 100_000 * 3_600); assert.equal(perp.buy, 60_000 * 3_600); assert.equal(perp.sell, 40_000 * 3_600);
  assert.equal(spot.delta, -6_000 * 3_600);
});

test('the top N is strict, the rest are counted as hidden, and a pinned exchange takes the last place', () => {
  const { book, ids } = market();
  const two = model(book, ids, { settings: { ...CVD_DEFAULTS, top: 3 } });
  assert.deepEqual(two.rows.map(r => r.key), ['binance', 'bybit', 'coinbase']); assert.equal(two.hidden, 1);
  const pinned = model(book, ids, { settings: { ...CVD_DEFAULTS, top: 3, pinned: ['hyperliquid'] }, ranker: new Ranker() });
  assert.deepEqual(pinned.rows.map(r => r.key), ['binance', 'bybit', 'hyperliquid']);
  const other = model(book, ids, { settings: { ...CVD_DEFAULTS, top: 3, pinned: ['coinbase', 'hyperliquid'] }, ranker: new Ranker() });
  assert.deepEqual(other.rows.map(r => r.key), ['binance', 'coinbase', 'hyperliquid'], 'any exchange can be the pin, and several at once');
  assert.equal(model(book, ids, { settings: { ...CVD_DEFAULTS, top: 0 } }).rows.length, 4, 'top 0 shows every exchange that traded');
});

test('the ranking window decides the order: a venue big only in the last quarter hour leads the 15 minute ranking', () => {
  const book = new FlowBook();
  feed(book, 'binance:BTCUSDT', 10_000, 10_000, 7_200);                  // steady 20k/s for two hours
  feed(book, 'bybit:BTCUSDT', 1_000, 1_000, 7_200);                      // 2k/s
  const burst: [string, number, number, number][] = []; for (let i = 599; i >= 0; i--) burst.push(['bybit:BTCUSDT', (SEC - i) * 1000, 140_000, 10_000]);   // 150k/s for 10 minutes
  book.apply(burst);
  const ids = ['binance:BTCUSDT', 'bybit:BTCUSDT'];
  assert.equal(model(book, ids, { settings: { ...CVD_DEFAULTS, rank: '1h' } }).rows[0]!.key, 'bybit', 'ten heavy minutes (90M) outweigh 20k/s for the hour (72M)');
  assert.equal(model(book, ids, { settings: { ...CVD_DEFAULTS, rank: '15m' }, ranker: new Ranker() }).rows[0]!.key, 'bybit');
  const wide = new FlowBook(); feed(wide, 'binance:BTCUSDT', 10_000, 10_000, 90_000); feed(wide, 'bybit:BTCUSDT', 1_000, 1_000, 90_000);
  assert.equal(model(wide, ids, { settings: { ...CVD_DEFAULTS, rank: '24h' } }).rows[0]!.key, 'binance');
});

test('the aggregate lines are the sums of the lanes, column for column, and the lanes start at zero when rebased', () => {
  const { book, ids } = market();
  const m = model(book, ids);
  const spotLanes = m.rows.flatMap(r => r.lanes.filter(l => l.kind === 'spot')), perpLanes = m.rows.flatMap(r => r.lanes.filter(l => l.kind === 'perp'));
  for (let c = 0; c < m.columns; c++) {
    const spotSum = spotLanes.reduce((s, l) => s + l.last[c]!, 0), perpSum = perpLanes.reduce((s, l) => s + l.last[c]!, 0);
    assert.ok(Math.abs(m.spot!.last[c]! - spotSum) < 1e-3, `spot column ${c}: ${m.spot!.last[c]} vs ${spotSum}`);
    assert.ok(Math.abs(m.perp!.last[c]! - perpSum) < 1e-3, `perp column ${c}`);
  }
  const lane = m.rows[0]!.lanes[1]!;
  assert.ok(Math.abs(lane.last[0]!) <= 20_000 * 61, 'the first column is within a column of the rebased zero');
  assert.ok(lane.last[59]! > 20_000 * 3_500, 'the last column holds about an hour of net buying');
  const raw = model(book, ids, { settings: { ...CVD_DEFAULTS, rebase: false } }).rows[0]!.lanes[1]!;
  assert.ok(raw.last[0]! > lane.last[0]! + 20_000 * 3_000, 'unrebased, the running total since the history began is higher by what came before the window');
  assert.equal(m.spot!.delta, -6_000 * 3_600 + 1_000 * 3_600 + 0 * 0, 'aggregate window delta over every spot lane (binance spot and coinbase)');
  // Unrebased, a line's net over the window is its end less the total before the window, so the first column's trades are in it.
  const unrebased = model(book, ids, { settings: { ...CVD_DEFAULTS, rebase: false } });
  assert.ok(Math.abs(laneNet(raw, false)! - 20_000 * 3_600) <= 20_000 * 2, 'a lane: an hour at +20k/s, not an hour less a column');
  assert.ok(Math.abs(laneNet(unrebased.spot, false)! - (-5_000 * 3_600)) <= 5_000 * 2, 'the aggregate the same');
  assert.equal(laneNet(m.spot, true), m.spot!.last[59]!, 'rebased, the end is the net');
});

test('an exchange with no trade in the last five completed minutes is flagged quiet, only when asked', () => {
  const book = new FlowBook();
  feed(book, 'binance:BTCUSDT', 10_000, 10_000);
  feed(book, 'bybit:BTCUSDT', 10_000, 10_000, 7_200, 700);               // stopped 700 s ago
  const ids = ['binance:BTCUSDT', 'bybit:BTCUSDT'];
  const m = model(book, ids);
  assert.deepEqual(m.rows.map(r => [r.key, r.quiet]), [['binance', false], ['bybit', true]]);
  assert.equal(model(book, ids, { settings: { ...CVD_DEFAULTS, quietFlag: false }, ranker: new Ranker() }).rows.every(r => !r.quiet), true);
});

test('an empty book makes an empty model that still has its geometry', () => {
  const m = model(new FlowBook(), ['binance:BTCUSDT']);
  assert.deepEqual([m.rows.length, m.spot, m.perp, m.hidden, m.columns], [0, null, null, 0, 60]);
});

// ---- Words ------------------------------------------------------------------------------------------------------------------------

test('figures are signed, with a real minus, and a window has a short name', () => {
  assert.equal(signedUsd(12_300_000), '+$12.3M'); assert.equal(signedUsd(-4_100_000), '−$4.1M'); assert.equal(signedUsd(0), '$0'); assert.equal(signedUsd(NaN), '–');
  assert.deepEqual([900, 3_600, 86_400].map(windowName), ['15M', '1H', '1D']);
});

test('a row label fits its height: the lanes\' nets over the window drawn, then the ranking window\'s share, named; a short row drops the share, then folds', () => {
  const { book, ids } = market();
  const m = model(book, ids), row = m.rows[0]!;
  const tall = rowLabel(row, W(), 90, true);
  assert.equal(tall.length, 4);
  assert.equal(tall[0]!.text, '#1 BINANCE'); assert.equal(tall[0]!.bold, true);
  assert.deepEqual(tall.slice(1, 3).map(l => [l.dot, l.text]), [['spot', 'S −$21.6M'], ['perp', 'P +$72M']]);
  assert.match(tall[3]!.text, /^1h share \d+%$/); assert.match(tall[3]!.alt!, /^1h \d+%$/);
  assert.deepEqual(rowLabel(row, W(), 44, true).map(l => l.text), ['#1 BINANCE', 'S −$21.6M', 'P +$72M'], 'three lines: the figures before the share');
  const short = rowLabel(row, W(), 30, true);
  assert.ok(short.length === 2 && short[1]!.text.includes('S −$21.6M') && short[1]!.text.includes('P +$72M'), JSON.stringify(short));
  const single = rowLabel(m.rows[2]!, W(), 90, true);
  assert.equal(single.filter(l => l.dot).length, 1, 'coinbase has one lane');
});

test('the figure beside a line is its net over the window drawn, not the ranking window\'s (Karl, 2026-12-04)', () => {
  const { book, ids } = market();
  // Ten minutes drawn, ranked over the hour: the label says the ten minutes, where the line ends.
  const m = model(book, ids, { t0: NOW - 600_000 }), w = W({ t0: NOW - 600_000 });
  assert.deepEqual(rowLabel(m.rows[0]!, w, 90, false).slice(1, 3).map(l => l.text), ['S −$3.6M', 'P +$12M']);
  assert.equal(laneNet(m.rows[0]!.lanes[1]!, true), 12_000_000);
  // Drawn as running totals (the baseline off), the figure is still the window's: the end less where the window began.
  const off = model(book, ids, { t0: NOW - 600_000, settings: { ...CVD_DEFAULTS, span: '1h', rank: '1h', rebase: false } });
  assert.deepEqual(rowLabel(off.rows[0]!, W({ t0: NOW - 600_000, rebase: false }), 90, false).slice(1, 3).map(l => l.text), ['S −$3.6M', 'P +$12M']);
});

test('the windows are named: the drawn one by its length and end, the ranking one by its chip; one block where they are one', () => {
  assert.deepEqual(['under 1 min', '45 min', '90 min', '5.5 h', '7 days', '6.9 days'], [30_000, 2_700_000, 5_400_000, 19_800_000, 7 * 86_400_000, 6.94 * 86_400_000].map(lengthText));
  assert.deepEqual(W({ t0: NOW - 6.94 * 86_400_000 }).caption, ['Last 6.9 days']);
  const past = W({ t0: NOW - 3 * 86_400_000, t1: NOW - 86_400_000, live: false });
  assert.deepEqual(past.caption, ['2 days', `to ${clock(NOW - 86_400_000, true)}`], 'a window that ends before now says where, with the date of another day');
  assert.match(past.caption[1]!, /^to [A-Z][a-z]{2} \d+ \d\d:\d\d$/);
  assert.equal(past.rankHead, `Last 1h to ${clock(NOW)}`, 'beside it, the box names where the last hour ends (today: no date)');
  assert.equal(W().rankHead, 'Last 1h');
  assert.equal(W({ t1: NOW - 600_000, live: false, rankEnd: NOW - 600_000, rankLive: false }).rankCaption, `1h to ${clock(NOW - 600_000)}`, 'a replay: the hour to its moment');
  assert.equal(W().same, false, 'the map\'s span is no chip'); assert.equal(W({ chip: '1h' }).same, true);
  assert.equal(W({ chip: '1h', merge: false }).same, false, 'the By size view never says them as one');
  assert.equal(W({ chip: '4h', t0: NOW - 4 * 3_600_000 }).same, false);
});

test('a ranking window the page holds only part of is named by what it holds: a browser that opened 4 minutes ago has no "last hour" (2026-12-04)', () => {
  const young = W({ chip: '1h', rankFrom: NOW - 4 * 60_000 });
  assert.equal(young.rank, '4 min'); assert.equal(young.rankCaption, 'Last 4 min'); assert.equal(young.rankHead, 'Last 4 min');
  assert.equal(young.same, false, 'the 1h chip draws the recorded hour; the ranking figures are of 4 minutes: two blocks, each named');
  assert.equal(W({ rankFrom: NOW - 20_000 }).rank, '1 min', 'under a minute says a minute');
  assert.equal(W({ t1: NOW - 600_000, live: false, rankEnd: NOW - 600_000, rankLive: false, rankFrom: NOW - 1_800_000 }).rankCaption, `20 min to ${clock(NOW - 600_000)}`);
  for (const rankFrom of [NOW - 3_600_000, NOW - 7_200_000, NOW, NOW + 60_000, null, undefined]) assert.equal(W({ rankFrom }).rank, '1h', `held whole, or nothing held in it: ${rankFrom}`);
  const { book, ids } = market();
  const m = model(book, ids), lines = rowLabel(m.rows[0]!, W({ rankFrom: NOW - 4 * 60_000 }), 200, false);
  assert.match(lines.at(-1)!.text, /^4 min share \d+%$/); assert.match(lines.at(-1)!.alt!, /^4 min \d+%$/);
  assert.deepEqual(aggregateLabel(m, W({ rankFrom: NOW - 4 * 60_000 }), 200).map(l => l.text).slice(4, 5), ['Last 4 min']);
  // The window drawn fitted to the same 32 recorded minutes as the ranking window: one block, never the same figures twice under one name.
  const both = W({ t0: NOW - 32 * 60_000, rankFrom: NOW - 32 * 60_000 });
  assert.equal(both.same, true); assert.equal(W({ t0: NOW - 32 * 60_000, rankFrom: NOW - 32 * 60_000, merge: false }).same, false);
  assert.deepEqual(aggregateLabel(m, both, 200).map(l => l.text), ['ALL VENUES', 'Last 32 min', 'S −$18M', 'P +$36M']);
});

test('the top row: the window\'s caption and nets, then the ranking window\'s apart and fainter; that block is left out whole, never in part', () => {
  const { book, ids } = market();
  const m = model(book, ids);
  const full = aggregateLabel(m, W(), 200);
  assert.deepEqual(full.map(l => l.text), ['ALL VENUES', 'Last 60 min', 'S −$18M', 'P +$36M', 'Last 1h', 'S −$18M', 'P +$36M']);
  assert.deepEqual(full.map(l => !!l.dim), [false, false, false, false, false, true, true]); assert.equal(full[4]!.gap, 4);
  assert.deepEqual(aggregateLabel(m, W({ chip: '1h' }), 200).map(l => l.text), ['ALL VENUES', 'Last 1h', 'S −$18M', 'P +$36M'], 'one window, one block');
  for (let h = 20; h <= 200; h++) {
    const lines = aggregateLabel(m, W(), h), texts = lines.map(l => l.text), at = texts.indexOf('Last 1h');
    assert.ok(labelHeight(lines) <= Math.max(h - 6, 24), `h ${h}: ${labelHeight(lines)}`);
    if (at >= 0) assert.deepEqual(texts.slice(at), ['Last 1h', 'S −$18M', 'P +$36M'], `h ${h}`);
    if (h >= 42) assert.equal(lines.filter(l => l.dot && !l.dim).length, 2, `h ${h}: both of the window's lanes before anything else gives way`);
  }
});

test('the quiet flag shows in the label of a quiet exchange only', () => {
  const book = new FlowBook(); feed(book, 'bybit:BTCUSDT', 1, 1, 7_200, 700); feed(book, 'binance:BTCUSDT', 9, 9);
  const m = model(book, ['bybit:BTCUSDT', 'binance:BTCUSDT']);
  assert.equal(rowLabel(m.rows[1]!, W(), 90, true)[0]!.text, '#2 BYBIT !5m');
  assert.equal(rowLabel(m.rows[1]!, W(), 90, false)[0]!.text, '#2 BYBIT');
  assert.equal(rowLabel(m.rows[0]!, W(), 90, true)[0]!.text, '#1 BINANCE');
});

test('the aggregate label gives each kind over the window, no total (spot and perpetual can cancel), and says so when they diverge', () => {
  const { book, ids } = market();
  const m = model(book, ids);
  const label = aggregateLabel(m, W(), 100);
  assert.equal(label[0]!.text, 'ALL VENUES');
  assert.deepEqual(label.filter(l => l.dot).map(l => l.dot), ['spot', 'perp', 'spot', 'perp']);
  assert.ok(!label.some(l => /^Δ/.test(l.text)));
  assert.match(divergence(m)!, /Spot is being sold/, 'perps are being bought and spot is being sold in this market');
  const calm = new FlowBook(); feed(calm, 'binance:BTCUSDT', 10_000, 9_000); feed(calm, 'binancespot:BTCUSDT', 10_000, 9_500);
  assert.equal(divergence(model(calm, ['binance:BTCUSDT', 'binancespot:BTCUSDT'])), null, 'both buying: no divergence');
});

test('hover text names the exchange, the window\'s nets, the nets to the cursor, the ranking window\'s figures, and a divergence is stated', () => {
  const { book, ids } = market();
  const m = model(book, ids), cursor = { column: 29, time: NOW - 1_800_000 };
  const lines = rowHover(m.rows[0]!, W(), cursor);
  assert.equal(lines[0]!.text, 'Binance · #1');
  assert.deepEqual(lines.filter(l => l.label).map(l => l.label), ['Spot window net', 'Perp window net', 'Spot net to cursor', 'Perp net to cursor', 'Spot net', 'Spot buys / sells', 'Perp net', 'Perp buys / sells', 'Share / traded']);
  assert.ok(lines.some(l => l.label === 'Perp window net' && l.text === '+$72M'));
  assert.ok(lines.some(l => l.label === 'Perp net to cursor' && l.text === '+$36M'), 'half the hour to the cursor');
  assert.ok(lines.some(l => l.text === 'Last 1h' && l.rule));
  assert.match(lines.find(l => l.label === 'Share / traded')!.text, /^\d+% · \$/);
  // Over the labels: the windows alone. One window: its net once, the buys and sells after it.
  assert.ok(!rowHover(m.rows[0]!, W(), null).some(l => /to cursor/.test(l.label ?? '')));
  assert.ok(!rowHover(m.rows[0]!, W({ chip: '1h' }), cursor).some(l => l.label === 'Perp net'));
  // Drawn as running totals: the net to the cursor still from the left edge, and where the line stands there.
  const off = model(book, ids, { settings: { ...CVD_DEFAULTS, span: '1h', rank: '1h', rebase: false } });
  const box = rowHover(off.rows[0]!, W({ rebase: false }), cursor);
  assert.ok(box.some(l => l.label === 'Perp net to cursor' && l.text === '+$36M'));
  assert.ok(box.some(l => l.label === 'Perp running CVD'));
  const agg = aggregateHover(m, W(), cursor);
  assert.equal(agg[0]!.text, 'All venues');
  // perps net +72M+(-)… bybit is net -30k/s: perp delta = (20k - 10k)*3600 = +36M; spot = (-6k+1k)*3600 = -18M: opposite signs
  assert.match(divergence(m)!, /being sold while perpetuals are being bought/);
  assert.ok(agg.some(l => l.wrap && /perpetuals are being bought/.test(l.text)));
  const quietHalf = model(book, ids, { settings: { ...CVD_DEFAULTS, top: 2 }, ranker: new Ranker() });
  assert.ok(aggregateHover(quietHalf, W(), null).some(l => /more venues have traded/.test(l.text)));
});

test('settings read from storage field by field and never come out invalid', () => {
  assert.deepEqual(readCvd(undefined), CVD_DEFAULTS); assert.deepEqual(readCvd('nonsense'), CVD_DEFAULTS);
  const s = readCvd({ span: '4h', rank: '24h', top: 2, heights: 'equal', auto: false, refreshMin: 500, pinned: ['kraken', 'kraken', 7, '', 'okx'], quietFlag: 'yes', rebase: false, extra: 1 });
  assert.deepEqual(s, { span: '4h', rank: '24h', top: 3, v: 2, heights: 'equal', auto: false, refreshMin: 60, pinned: ['kraken', 'okx'], quietFlag: true, rebase: false, bursts: false,
    strip: CVD_DEFAULTS.strip, stripRetailUsd: CVD_DEFAULTS.stripRetailUsd, stripWhaleUsd: CVD_DEFAULTS.stripWhaleUsd, stripSmall: CVD_DEFAULTS.stripSmall, stripBlink: CVD_DEFAULTS.stripBlink, scale: 'shared', traders: 'sides' });
  assert.equal(readCvd({ scale: 'own' }).scale, 'own'); assert.equal(readCvd({ scale: 'wide' }).scale, 'shared', 'an unknown scale is the default');
  assert.equal(readCvd({ bursts: true }).bursts, true); assert.equal(readCvd({ bursts: 1 }).bursts, false, 'the burst marks are off unless switched on');
  assert.deepEqual(readCvd({ pinHyperliquid: true }).pinned, ['hyperliquid'], 'a save from before the list kept Hyperliquid pinned');
  assert.deepEqual(readCvd({ pinHyperliquid: true, pinned: ['okx'] }).pinned, ['okx'], 'the list wins over the old switch');
  assert.deepEqual(readCvd({ pinned: 'okx' }).pinned, [], 'not a list');
  assert.equal(readCvd({ pinned: Array.from({ length: 80 }, (_, i) => `v${i}`) }).pinned.length, 32, 'bounded');
  assert.equal(readCvd({ top: 0 }).top, 0, 'zero means every exchange');
  // Every exchange is the default now: an 8 saved before that is the old default and reads as 0, once; any other number was a choice.
  assert.equal(CVD_DEFAULTS.top, 0);
  assert.equal(readCvd({ top: 8 }).top, 0, 'the old default');
  assert.equal(readCvd({ top: 5 }).top, 5, 'a number chosen before stays');
  assert.equal(readCvd({ top: 8, v: 2 }).top, 8, 'an 8 chosen since stays 8');
  assert.equal(readCvd(readCvd({ top: 8 })).top, 0, 'and the migrated save does not move again');
  assert.equal(readCvd({ span: '7d', rank: '5m', heights: 'tall', top: NaN }).span, 'map');
});

test('lane colours stand 3:1 clear of the panel on every theme and are distinct', () => {
  for (const [id, palette] of Object.entries(PALETTES)) {
    const c = laneColors(palette);
    assert.ok(contrastRatio(c.spot, palette.panel) >= 3 - 1e-9, `${id} spot ${contrastRatio(c.spot, palette.panel)}`);
    assert.ok(contrastRatio(c.perp, palette.panel) >= 3 - 1e-9, `${id} perp ${contrastRatio(c.perp, palette.panel)}`);
    assert.notEqual(c.spot, c.perp);
  }
});

test('lane colours are the same blue and amber on every theme, except where a theme\'s buy and sell colours are near them', () => {
  const spots = new Map<string, string>();
  for (const [id, palette] of Object.entries(PALETTES)) {
    const c = laneColors(palette);
    spots.set(id, c.spot);
    for (const line of [c.spot, c.perp]) for (const direction of [palette.bid, palette.ask, palette.candleUp, palette.candleDown]) {
      const a = hueOf(line), b = hueOf(direction);
      if (a !== null && b !== null) assert.ok(hueGap(a, b) >= 25, `${id}: a lane line (${line}) must not look like the theme's buy or sell (${direction}), ${hueGap(a, b).toFixed(0)} degrees apart`);
    }
    const spotHue = hueOf(c.spot)!, perpHue = hueOf(c.perp)!;
    assert.ok(hueGap(spotHue, perpHue) >= 60, `${id}: spot and perpetual are two different hues`);
  }
  // Blue, except for a theme whose own buy or sell is near the blue or the amber (the colour-blind themes, a teal buy).
  const exempt = (id: string): boolean => nearDirection('#3d8bfd', PALETTES[id]!) || nearDirection('#ffb648', PALETTES[id]!);
  const blues = [...spots].filter(([id]) => !exempt(id)).map(([, color]) => hueOf(color)!);
  assert.ok(blues.every(h => hueGap(h, hueOf('#3d8bfd')!) < 12), 'blue, give or take the nudge toward the text colour that contrast asks for');
  assert.ok(hueGap(hueOf(spots.get('colorblind')!)!, hueOf('#3d8bfd')!) > 60, 'the colour-blind theme has a hue that is not its buy colour');
});

test('the aggregate label says which kind it is and how many exchanges the filter leaves out', () => {
  const { book, ids } = market();
  const m = model(book, ids);
  assert.equal(aggregateLabel(m, W(), 100)[0]!.text, 'ALL VENUES');
  const spot = aggregateLabel(m, W(), 120, { kind: 'spot', hidden: 6 });
  assert.equal(spot[0]!.text, 'ALL SPOT VENUES'); assert.equal(spot[4]!.text, '6 filtered out'); assert.equal(spot[4]!.tone, 'muted');
  assert.equal(aggregateLabel(m, W(), 120, { kind: 'perp', hidden: 0 })[0]!.text, 'ALL PERP VENUES');
  assert.ok(!aggregateLabel(m, W(), 120, { kind: 'perp', hidden: 0 }).some(l => /filtered/.test(l.text)), 'nothing hidden, nothing said');
  assert.ok(aggregateLabel(m, W(), 60, { kind: 'spot', hidden: 6 }).length <= 4, 'a short row keeps to its height');
});

test('a phone has one choice of time: the rows\' order and shares are over the time pressed (Karl, 2026-12-23: on "5m" they were the last hour\'s)', () => {
  assert.deepEqual((['map', '5m', '15m', '1h', '4h', '24h'] as const).map(span => rankWindowMs({ span, rank: '15m' }, true) / 60_000), [60, 5, 15, 60, 240, 1_440], 'before a key is pressed the chart is up to an hour');
  assert.equal(rankWindowMs({ span: '5m', rank: '24h' }, false), 86_400_000, 'a computer has a setting of its own beside the span');
  // Binance traded most of the hour and nothing in the last ten minutes, Bybit less all through.
  const book = new FlowBook(), ids = ['binance:BTCUSDT', 'bybit:BTCUSDT'];
  feed(book, 'binance:BTCUSDT', 50_000, 50_000, 3_600, 600); feed(book, 'bybit:BTCUSDT', 20_000, 5_000, 3_600);
  const over = (ms: number): CvdModel => model(book, ids, { t0: NOW - ms, drawnMs: ms });
  const rows = (m: CvdModel): [string, number][] => m.rows.map(r => [r.key, Math.round(r.share * 100)]);
  assert.deepEqual(rows(over(3_600_000)), [['binance', 77], ['bybit', 23]]);
  assert.deepEqual(rows(over(300_000)), [['bybit', 100]], 'five minutes: only who traded in them');
  assert.equal(over(300_000).rows[0]!.lanes[0]!.delta, 15_000 * 300, 'the box\'s buys and sells are of those minutes too');
  // The window's name is the key's, for the lines and the shares alike.
  const w = W({ t0: NOW - 300_000, chip: '5m', rankSec: 300, drawn: true });
  assert.equal(w.rank, '5m'); assert.equal(w.same, true, 'one block of figures');
  assert.equal(W({ chip: null, t0: NOW - 26 * 60_000, rankSec: 3_600, rankFrom: NOW - 26 * 60_000, drawn: true }).rank, '26 min', 'a page just opened names the minutes it holds');
});

test('a phone\'s shares count the minutes from before the page was opened, as its lines do', () => {
  // Seconds of the last hour only; the three hours before them held as minutes (a little past where the seconds begin, as they are asked for), in which
  // Bybit traded far more.
  const book = new FlowBook(), ids = ['binance:BTCUSDT', 'bybit:BTCUSDT'], n = 182, t0 = NOW - 240 * 60_000, t1 = t0 + n * 60_000;
  feed(book, 'binance:BTCUSDT', 10_000, 10_000, 3_600); feed(book, 'bybit:BTCUSDT', 1_000, 1_000, 3_600);
  const minutes = (id: string, buy: number, sell: number) => ({ id, t0, buy: new Float32Array(n).fill(buy), sell: new Float32Array(n).fill(sell), px: new Float32Array(n).fill(60_000), lo: new Float32Array(n), hi: new Float32Array(n).fill(buy - sell) });
  book.loadMinutes({ from: t0, to: t1, instruments: [minutes('binance:BTCUSDT', 60_000, 60_000), minutes('bybit:BTCUSDT', 6_000_000, 3_000_000)] }, ids, t0, t1);
  const four = 4 * 3_600_000, drawn = model(book, ids, { t0: NOW - four, drawnMs: four }), own = model(book, ids, { t0: NOW - four });
  assert.deepEqual(drawn.rows.map(r => r.key), ['bybit', 'binance']);
  assert.deepEqual(own.rows.map(r => r.key), ['binance', 'bybit'], 'a ranking window of its own counts the seconds, as before');
  // The minutes from the end of the one the window begins in to the first whole minute of the seconds, then the seconds.
  const lane = drawn.rows[0]!.lanes[0]!;
  assert.equal(lane.delta, 180 * 3_000_000); assert.equal(lane.gross, 180 * 9_000_000 + 3_541 * 2_000);
  assert.equal(drawn.perp!.gross, drawn.rows.reduce((sum, r) => sum + r.gross, 0), 'the top row adds the same trades');
  const coins = model(book, ids, { t0: NOW - four, drawnMs: four, coins: true });
  assert.ok(coins.rows[0]!.lanes[0]!.coins!.gross > 0 && Math.abs(coins.perp!.coins!.gross - coins.rows.reduce((sum, r) => sum + r.coins!.gross, 0)) < 1e-6);
});
