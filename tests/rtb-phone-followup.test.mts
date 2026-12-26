// RTB: follow-up tests for the phone details fixes (verifier round): real-band scroll stops, mode-only scrolling/painting, hover/click only on painted rows, price tag room key.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAR_STATS_TOP_PX, barStatsBandIndex, barStatsBandLayout, barStatsScrollStops, snapBarStatsScroll,
  type BarStatsScrollBand,
} from '../src/rtb/mode/bar-stats-scroll.ts';
import { modeTagRoomKey } from '../src/rtb/mode/footprint-mode-lod.ts';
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
          // last stop: the last row band must be painted whole
          if (stop === stops[stops.length - 1]) {
            let lastRowBand = -1;
            for (let i = bands.length - 1; i >= 0; i--) if (bands[i]!.row) { lastRowBand = i; break; }
            const lastRowLayout = layout[lastRowBand]!;
            lastStopLastRowOk = lastRowLayout.painted && lastRowLayout.y >= -1e-6 && lastRowLayout.y + lastRowLayout.h <= ph + 1e-6;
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
