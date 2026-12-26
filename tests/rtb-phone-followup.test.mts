// RTB: follow-up tests for the phone details fixes (verifier round): real-band scroll stops, mode-only scrolling/painting, hover/click only on painted rows, price tag room key.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAR_STATS_TOP_PX, barStatsBandIndex, barStatsBandLayout, barStatsScrollMore, barStatsScrollStops, snapBarStatsScroll,
  type BarStatsScrollBand,
} from '../src/rtb/mode/bar-stats-scroll.ts';
import { modeTagRoomBaseKey, modeTagRoomKey, nextModeTagRoom, type ModeTagRoomState } from '../src/rtb/mode/footprint-mode-lod.ts';
import { footprintModeLiveFollow, resetFootprintModeLiveFollow, setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { targetView, zoomTarget } from '../src/rtb/mode/footprint-mode.ts';
import { price as fmtPrice } from '../src/app/format.ts';
import { HEAD_H, BAR_STATS, tableBands } from '../src/app/panes/bar-stats.ts';
import type { StatOptions } from '../src/app/stat-options.ts';

const ROW_H = 20;
const band = (row: boolean, h = row ? ROW_H : HEAD_H): BarStatsScrollBand => ({ row, h });
const heightsOf = (bands: readonly BarStatsScrollBand[]): number[] => bands.map(b => b.h);

test('follow-up 1: seven rows in two groups (3 and 4) at 77 px body height — last row whole at the last real-band stop', () => {
  const bands: BarStatsScrollBand[] = [band(false), band(true), band(true), band(true), band(false), band(true), band(true), band(true), band(true)];
  const sum = heightsOf(bands).reduce((a, b) => a + b, 0);
  assert.equal(sum, 168);
  const ph = 77, under = Math.ceil(6 + sum - ph);
  assert.equal(under, 97);
  const stops = barStatsScrollStops(bands, under);
  assert.deepEqual(stops, [0, 3, 17, 37, 57, 77, 91, 97]);
  assert.ok(stops.every((s, i) => i === 0 || s > stops[i - 1]!), 'stops rise');
  const last = stops[stops.length - 1]!;
  const layout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, last, ph, true);
  const lastRow = layout[layout.length - 1]!;
  assert.ok(lastRow.painted, 'last row is painted at the last stop');
  assert.ok(lastRow.y >= -1e-6, `last row top ${lastRow.y} >= 0`);
  assert.ok(lastRow.y + lastRow.h <= ph + 1e-6, `last row bottom ${lastRow.y + lastRow.h} <= ${ph}`);
  // Every painted band at any stop is whole, and the last row is not silently dropped.
  for (const stop of stops) {
    for (const b of barStatsBandLayout(bands, BAR_STATS_TOP_PX, stop, ph, true)) {
      if (!b.painted) continue;
      assert.ok(b.y >= -1e-6 && b.y + b.h <= ph + 1e-6, `whole at stop ${stop}: ${b.y}..${b.y + b.h}`);
    }
  }
});

test('follow-up 1 property: 1..14 rows, any grouping, any body height from one row up — each row whole at a stop, stops rise, drags reach every stop', () => {
  const ids = ['vol', 'delta', 'cvd', 'deltaPct', 'buyVol', 'sellVol', 'takerDelta', 'cover', 'venueAgree', 'maxBuy', 'maxSell', 'poc', 'pocMove', 'pocPos'];
  for (let count = 1; count <= 14; count++) {
    const defs = ids.slice(0, count).map(id => BAR_STATS.find(d => d.id === id)!);
    for (const grouped of [false, true]) for (const folded of [[], ['volume'], ['footprint'], ['volume', 'footprint']] as string[][]) {
      const options: Pick<StatOptions, 'grouped' | 'folded'> = { grouped, folded: folded as StatOptions['folded'] };
      const bands: BarStatsScrollBand[] = tableBands(defs, options).map(b => band(b.kind === 'row'));
      if (!bands.some(b => b.row)) continue;
      const heights = heightsOf(bands);
      const sum = heights.reduce((a, b) => a + b, 0);
      for (const ph of [20, 21, 24, 30, 40, 57, 77, 100, 150, sum + 3, sum + 20]) {
        const under = Math.max(0, Math.ceil(6 + sum - ph));
        const stops = barStatsScrollStops(bands, under);
        assert.equal(stops[0], 0, `${count} rows grouped=${grouped} ph=${ph}: starts at 0`);
        for (let i = 1; i < stops.length; i++) assert.ok(stops[i]! > stops[i - 1]!, `${count} rows ph=${ph}: stops rise (${stops.join(',')})`);
        assert.ok(stops[stops.length - 1]! <= under + 1e-6, `${count} rows grouped=${grouped} ph=${ph}: last stop ${stops[stops.length - 1]} <= under ${under}`);
        const paintedRows = new Map<number, boolean>();
        let lastStopLastRowOk = false;
        for (const stop of stops) {
          const layout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, stop, ph, true);
          for (const b of layout) {
            if (!b.painted) continue;
            assert.ok(b.y >= -1e-6 && b.y + b.h <= ph + 1e-6, `${count} rows grouped=${grouped} ph=${ph} stop=${stop}: painted band whole (${b.y}..${b.y + b.h})`);
          }
          let rowIdx = 0;
          for (let i = 0; i < bands.length; i++) {
            if (!bands[i]!.row) continue;
            if (layout[i]!.painted) paintedRows.set(rowIdx, true);
            rowIdx++;
          }
          // last stop: the last band (row or heading) must be painted whole
          if (stop === stops[stops.length - 1]) {
            const lastBandLayout = layout[layout.length - 1]!;
            lastStopLastRowOk = lastBandLayout.painted && lastBandLayout.y >= -1e-6 && lastBandLayout.y + lastBandLayout.h <= ph + 1e-6;
          }
        }
        assert.equal(paintedRows.size, [...bands].filter(b => b.row).length, `${count} rows grouped=${grouped} ph=${ph}: every row painted whole at some stop (${paintedRows.size}/${[...bands].filter(b => b.row).length}, stops ${stops.join(',')})`);
        assert.ok(lastStopLastRowOk, `${count} rows grouped=${grouped} ph=${ph}: last row whole at last stop ${stops[stops.length - 1]} (under ${under}, sum ${sum})`);
        // snaps land on stops; exact stops stay; a drag from either end visits every stop
        for (const stop of stops) assert.equal(snapBarStatsScroll(stop, bands, under), stop);
        const seenForward = new Set<number>(), seenBackward = new Set<number>();
        for (let raw = 0; raw <= under + 1e-9; raw += 0.25) seenForward.add(snapBarStatsScroll(raw, bands, under));
        for (let raw = under; raw >= -1e-9; raw -= 0.25) seenBackward.add(snapBarStatsScroll(raw, bands, under));
        for (const stop of stops) {
          assert.ok(seenForward.has(stop), `${count} rows grouped=${grouped} ph=${ph}: forward drag reaches stop ${stop} (${[...seenForward].join(',')})`);
          assert.ok(seenBackward.has(stop), `${count} rows grouped=${grouped} ph=${ph}: backward drag reaches stop ${stop}`);
        }
      }
    }
  }
});

test('follow-up 2: outside the mode the layout and hit test are the former ones over random drags (raw offset, partial bands painted and answerable)', () => {
  let seed = 123456789;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const bands = [band(false), band(true), band(true), band(true), band(false), band(true), band(true), band(true), band(true)];
  const heights = heightsOf(bands);
  const ph = 77, top = BAR_STATS_TOP_PX;
  for (let k = 0; k < 500; k++) {
    const scroll = k === 0 ? 0 : k === 1 ? 97 : Math.round(rnd() * 120 * 100) / 100;
    const former: { y: number; h: number }[] = [];
    let y = top - scroll;
    for (const h of heights) { former.push({ y, h }); y += h; }
    const now = barStatsBandLayout(bands, top, scroll, ph, false);
    assert.equal(now.length, former.length);
    for (let i = 0; i < former.length; i++) {
      assert.ok(Math.abs(now[i]!.y - former[i]!.y) < 1e-12, `former offset at scroll ${scroll} band ${i}`);
      assert.equal(now[i]!.h, former[i]!.h);
      assert.equal(now[i]!.painted, true, 'outside the mode every band is painted (clipped by the canvas as before)');
    }
    // Hit testing outside the mode answers every band the former layout answered (partial ones included).
    for (let probe = top - scroll; probe < top - scroll + heights.reduce((a, b) => a + b, 0); probe += 3.7) {
      const oldHit = former.findIndex(b => probe >= b.y && probe < b.y + b.h);
      const newHit = barStatsBandIndex(now, probe);
      if (probe >= 0 && probe <= ph) assert.equal(newHit, oldHit, `outside hit at scroll ${scroll}, y ${probe}`);
    }
  }
});

test('follow-up 3: in the mode only painted (whole) bands answer a hover or click; outside, all answer', () => {
  const bands: BarStatsScrollBand[] = [band(false), band(true), band(true), band(true), band(false), band(true), band(true), band(true), band(true)];
  const ph = 77, scroll = 91;
  const layout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, scroll, ph, true);
  // At scroll 91 the last row (top 60, bottom 80) is partial and is not painted.
  const partialPainted = layout.filter(b => !b.painted);
  assert.ok(partialPainted.length >= 1);
  const partial = layout.find(b => !b.painted && b.y < ph && b.y + b.h > ph)!;
  assert.ok(partial, 'a band crosses the foot');
  assert.ok(partial.y < ph && partial.y + partial.h > ph, 'a band crosses the foot');
  const mid = partial.y + 2;
  assert.ok(mid >= 0 && mid < ph, 'the pointer is inside the canvas over the unpainted band');
  assert.notEqual(barStatsBandIndex(layout, mid), layout.indexOf(partial), 'the unpainted band does not answer');
  // The row drawn at that y is the painted row above it (or none); never the skipped one.
  const paintedHit = barStatsBandIndex(layout, mid);
  if (paintedHit >= 0) assert.ok(layout[paintedHit]!.painted);
  const topMid = 2;
  const topHit = barStatsBandIndex(layout, topMid);
  assert.ok(topHit < 0 || layout[topHit]!.painted);
  // Outside the mode all bands answer (former behaviour).
  const outside = barStatsBandLayout(bands, BAR_STATS_TOP_PX, scroll, ph, false);
  assert.equal(barStatsBandIndex(outside, mid), layout.indexOf(partial));
});

test('follow-up 4: the price tag room cache key re-measures on instrument/coin and tag-text shape, never on digits changing within a candle', () => {
  const base = { candle: 42, paneW: 411, plotW: 393, timeframe: '15m', slim: true, instrument: 'binance:BTCUSDT', coin: 'BTC', text: '50,082' };
  const key = modeTagRoomKey(base);
  assert.equal(modeTagRoomKey({ ...base, text: '49,917' }), key, 'only digits change: same key, no sliding within the candle');
  assert.equal(modeTagRoomKey({ ...base, text: '12,345' }), key, 'same length digits: same key');
  assert.notEqual(modeTagRoomKey({ ...base, instrument: 'binance:ETHUSDT', coin: 'BTC' }), key, 'another instrument re-measures');
  assert.notEqual(modeTagRoomKey({ ...base, coin: 'ETH', instrument: 'binance:ETHUSDT' }), key, 'another coin re-measures');
  assert.notEqual(modeTagRoomKey({ ...base, text: '3,001' }), key, 'the text length (and shape) part of the key: 50,082 vs 3,001');
  assert.notEqual(modeTagRoomKey({ ...base, text: '0.35000' }), key, 'a coin with decimals re-measures');
  assert.notEqual(modeTagRoomKey({ ...base, text: '100,000' }), key, 'a longer price text re-measures');
  assert.notEqual(modeTagRoomKey({ ...base, candle: 43 }), key, 'the next candle measures again');
  assert.notEqual(modeTagRoomKey({ ...base, plotW: 340 }), key, 'another plot width measures again');
  assert.notEqual(modeTagRoomKey({ ...base, slim: false }), key);
});

test('follow-up 2b: folded heading is the last band — the last stop paints it whole, every heading is paintable, sign off there', () => {
  const bands: BarStatsScrollBand[] = [band(false), band(true), band(true), band(true), band(true), band(false), band(false), band(false)];
  const sum = heightsOf(bands).reduce((a, b) => a + b, 0);
  assert.equal(sum, 136);
  const ph = 57, under = Math.ceil(6 + sum - ph);
  assert.equal(under, 85);
  const stops = barStatsScrollStops(bands, under);
  const last = stops[stops.length - 1]!;
  const layout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, last, ph, true);
  const lastBand = layout[layout.length - 1]!;
  assert.ok(lastBand.painted && lastBand.y >= -1e-6 && lastBand.y + lastBand.h <= ph + 1e-6, `last band (Market heading) whole at last stop ${last}: ${lastBand.y}..${lastBand.y + lastBand.h} ph ${ph}`);
  for (let i = 0; i < bands.length; i++) {
    const has = stops.some(s => barStatsBandLayout(bands, BAR_STATS_TOP_PX, s, ph, true)[i]!.painted);
    assert.ok(has, `band ${i} (${bands[i]!.row ? 'row' : 'heading'}) paintable at some stop`);
  }
  assert.equal(barStatsScrollMore(last, bands, under), false, 'chevron off at the last stop');
  if (stops.length > 1) assert.equal(barStatsScrollMore(stops[stops.length - 2]!, bands, under), true, 'chevron on before the last stop');
});

test('follow-up 2c: property over rows, headings and folded groups — every band whole at some stop, last band whole at last stop, headings pressable; a body below one row draws clipped, never empty', () => {
  const ids = ['vol', 'delta', 'cvd', 'deltaPct', 'buyVol', 'sellVol', 'takerDelta', 'cover', 'venueAgree', 'maxBuy', 'maxSell', 'poc', 'pocMove', 'pocPos'];
  const foldedSets = [[], ['volume'], ['footprint'], ['volume', 'footprint'], ['volume', 'footprint', 'trades'], ['volume', 'trades', 'market']] as string[][];
  for (let count = 1; count <= 12; count++) {
    const defs = ids.slice(0, count).map(id => BAR_STATS.find(d => d.id === id)!);
    for (const grouped of [false, true]) for (const folded of foldedSets) {
      const options: Pick<StatOptions, 'grouped' | 'folded'> = { grouped, folded: folded as StatOptions['folded'] };
      const table = tableBands(defs, options);
      if (!table.length) continue;
      const bands: BarStatsScrollBand[] = table.map(b => band(b.kind === 'row'));
      const heights = heightsOf(bands), sum = heights.reduce((a, b) => a + b, 0), maxBand = Math.max(...heights);
      for (const ph of [maxBand, maxBand + 1, 24, 30, 40, 57, 77, 100, 150, sum + 3, sum + 20]) {
        const under = Math.max(0, Math.ceil(6 + sum - ph));
        const stops = barStatsScrollStops(bands, under);
        assert.equal(stops[0], 0);
        for (let i = 1; i < stops.length; i++) assert.ok(stops[i]! > stops[i - 1]!, `${count} grouped=${grouped} folded=${folded} ph=${ph}: stops rise ${stops.join(',')}`);
        const paintCount = new Array(bands.length).fill(0);
        let lastBandOk = false;
        for (const stop of stops) {
          const layout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, stop, ph, true);
          for (let i = 0; i < bands.length; i++) {
            const b = layout[i]!;
            if (!b.painted) continue;
            assert.ok(b.y >= -1e-6 && b.y + b.h <= ph + 1e-6, `${count} grouped=${grouped} folded=${folded} ph=${ph} stop=${stop}: painted band ${i} whole (${b.y}..${b.y + b.h})`);
            paintCount[i]++;
          }
          if (stop === stops[stops.length - 1]) {
            const lb = layout[layout.length - 1]!;
            lastBandOk = lb.painted && lb.y >= -1e-6 && lb.y + lb.h <= ph + 1e-6;
          }
        }
        assert.ok(lastBandOk, `${count} grouped=${grouped} folded=${folded} ph=${ph}: last band whole at last stop ${stops[stops.length - 1]} (under ${under}, sum ${sum})`);
        assert.equal(barStatsScrollMore(stops[stops.length - 1]!, bands, under), false, `${count} grouped=${grouped} folded=${folded} ph=${ph}: sign off at the last stop`);
        if (stops.length > 1) assert.equal(barStatsScrollMore(stops[stops.length - 2]!, bands, under), true, `${count} grouped=${grouped} folded=${folded} ph=${ph}: sign on just before the last stop`);
        for (let i = 0; i < bands.length; i++) assert.ok(paintCount[i] > 0, `${count} grouped=${grouped} folded=${folded} ph=${ph}: band ${i} (${bands[i]!.row ? 'row' : 'heading'}) painted whole at some stop`);
        // A body lower than one row draws clipped (as outside the mode), never empty.
        const tinyPh = Math.min(19, maxBand - 1);
        if (tinyPh > 0) {
          const tinyLayout = barStatsBandLayout(bands, BAR_STATS_TOP_PX, 0, tinyPh, true);
          assert.ok(tinyLayout.every(b => b.painted), `ph ${tinyPh} below one band: clipped like outside, never skipped`);
          assert.ok(tinyLayout.some(b => b.y < tinyPh && b.y + b.h > 0), `ph ${tinyPh}: at least one band visibly clipped, never an empty table`);
        }
      }
    }
  }
});


// ---- follow-up 1b: the tag room holds the widest measured within a candle and layout --------------------------------

const P = 411, PLOT_W = 393, GUTTER = 18, TF15 = 900_000, NOW = 1_700_000_000_000;
const tagTextOf = (v: number): string => fmtPrice(v, v >= 1000 ? 1 : 0); // SLIM on a phone (tag price for >= 1000 has 1 step -> 0 decimals)
const normOf = (v: number): string => tagTextOf(v).replace(/\d/g, '8');
const widthOf = (norm: string): number => [...norm].reduce((w, ch) => w + (ch === ',' || ch === '.' ? 3 : 6), 0);
const roomOf = (v: number): number => Math.max(0, Math.max(18, widthOf(normOf(v)) + 8) - GUTTER);
const fieldsOf = (o: { candle: number; coin?: string; instrument?: string }) => ({ candle: o.candle, paneW: P, plotW: PLOT_W, timeframe: '15m', slim: true, instrument: o.instrument ?? 'binance:BTCUSDT', coin: o.coin ?? 'BTC' });
const stepRoom = (held: ModeTagRoomState | null, o: { value: number; candle: number; coin?: string; instrument?: string }): ModeTagRoomState => {
  const f = fieldsOf(o);
  return nextModeTagRoom(held, { baseKey: modeTagRoomBaseKey(f), measureKey: modeTagRoomKey({ ...f, text: tagTextOf(o.value) }), measure: () => roomOf(o.value) });
};

test('follow-up 1b: nextModeTagRoom measures only for a new shape/candle/layout, holds the widest within a candle, and starts afresh on a new candle or coin', () => {
  let calls = 0;
  const measure = (px: number) => () => { calls++; return px; };
  const a = nextModeTagRoom(null, { baseKey: 'k|c1', measureKey: 'm1', measure: measure(12) });
  assert.equal(a.px, 12); assert.equal(calls, 1);
  const same = nextModeTagRoom(a, { baseKey: 'k|c1', measureKey: 'm1', measure: measure(99) });
  assert.strictEqual(same, a, 'same shape/base: not measured again');
  assert.equal(calls, 1);
  const wider = nextModeTagRoom(same, { baseKey: 'k|c1', measureKey: 'm2', measure: measure(20) });
  assert.equal(wider.px, 20); assert.equal(calls, 2);
  const narrower = nextModeTagRoom(wider, { baseKey: 'k|c1', measureKey: 'm1', measure: measure(12) });
  assert.equal(narrower.px, 20, 'within the candle and layout the room only grows (widest held)');
  assert.equal(calls, 3);
  const nextCandle = nextModeTagRoom(narrower, { baseKey: 'k|c2', measureKey: 'm1', measure: measure(5) });
  assert.equal(nextCandle.px, 5, 'a new candle starts afresh');
  assert.equal(calls, 4);
  const otherCoin = nextModeTagRoom(nextCandle, { baseKey: 'k|other', measureKey: 'm3', measure: measure(8) });
  assert.equal(otherCoin.px, 8, 'another coin/layout starts afresh even if narrower');
  assert.equal(calls, 5);
});

test('follow-up 1b: verifier trace 99,990 / 100,010 / 99,995 / 100,010 (and downwards, and 0.0999/0.1001) moves the live right edge at most once within a candle', () => {
  setFootprintModeHeat(0.34);
  try {
    const candle = Math.floor(NOW / TF15), start = candle * TF15;
    const trace = (prices: number[], o: { coin?: string; instrument?: string } = {}) => {
      resetFootprintModeLiveFollow();
      const z = zoomTarget({ plotW: PLOT_W, tfMs: TF15, setting: 'auto', phonePortrait: true, numberSize: 'normal', signals: true });
      const now0 = start + 1_000;
      let held = stepRoom(null, { value: prices[0]!, candle, ...o });
      const tv = targetView({ t0: now0 - z.spanMs, t1: now0, p0: 100, p1: 120 }, true, now0, z.spanMs, TF15, 0, held.px, PLOT_W);
      const v = { ...tv.view }, liveMargin = tv.liveMargin, right: number[] = [], rooms: number[] = [];
      for (let k = 0, t = now0; t < start + TF15 - 100; k++, t += 250) {
        const upstream = t + liveMargin - v.t1;
        if (Math.abs(upstream) > 1e-9) { v.t0 += upstream; v.t1 += upstream; }
        held = stepRoom(held, { value: prices[k % prices.length]!, candle, ...o });
        footprintModeLiveFollow(v, t, TF15, false, liveMargin, PLOT_W, 1, 0, held.px);
        right.push(v.t1); rooms.push(held.px);
      }
      let moves = 0, decreases = 0;
      for (let i = 1; i < right.length; i++) { if (Math.abs(right[i]! - right[i - 1]!) > 1e-6) moves++; if (right[i]! < right[i - 1]! - 1e-6) decreases++; }
      return { moves, decreases, first: right[0]!, last: right[right.length - 1]!, rooms, held: held! };
    };
    const up = trace([99990, 100010, 99995, 100010]);
    assert.equal(roomOf(99990) < roomOf(100010), true, 'trace crosses a tag-width boundary');
    assert.ok(up.moves <= 1, `upwards trace: live right edge moved ${up.moves} times within one candle`);
    assert.equal(up.decreases, 0, 'never moves back within the candle');
    assert.ok(up.last > up.first, 'it grows when the wider tag appears, once');
    assert.equal(Math.max(...up.rooms), roomOf(100010));
    assert.equal(Math.min(...up.rooms.slice(1)), roomOf(100010), 'the held room never shrinks back after the crossing');
    const down = trace([100010, 99990, 99995, 100010]);
    assert.equal(down.moves, 0, 'starting wide then going narrow moves the edge 0 times');
    assert.equal(down.decreases, 0);
    const small = trace([0.0999, 0.1001], { coin: 'DOGE', instrument: 'binance:DOGEUSDT' });
    assert.ok(small.moves <= 1, `small coin trace moved ${small.moves} times`);
    assert.equal(small.decreases, 0);
    // Next candle and another coin start afresh: same candle next index measures the narrow text again; another coin does too.
    const nextCandle = stepRoom(up.held, { value: 99990, candle: candle + 1 });
    assert.equal(nextCandle.px, roomOf(99990));
    assert.ok(nextCandle.px < up.held.px, 'new candle measures afresh (narrower room allowed at the boundary)');
    const otherCoin = stepRoom(up.held, { value: 99990, candle, coin: 'DOGE', instrument: 'binance:DOGEUSDT' });
    assert.equal(otherCoin.px, roomOf(99990), 'another coin measures afresh, not held at BTC\'s widest');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});
