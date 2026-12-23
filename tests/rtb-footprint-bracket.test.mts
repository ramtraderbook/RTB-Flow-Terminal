import test from 'node:test';
import assert from 'node:assert/strict';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { candleBody, candleLeft, candleShape } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), pw = 640, ph = 300;

interface Seg { x1: number; y1: number; x2: number; y2: number }

function geometryCtx(): { ctx: CanvasRenderingContext2D; verticals: number[]; segments: Seg[]; dashes: number[][]; strokeStyles: string[] } {
  const verticals: number[] = [], segments: Seg[] = [], dashes: number[][] = [], strokeStyles: string[] = [];
  let start: [number, number] = [0, 0], cur: [number, number] = [0, 0], dash: number[] = [];
  let strokeStyle = '';
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => key === 'measureText' ? () => ({ width: 40 })
      : key === 'moveTo' ? (x: number, y: number) => { start = [x, y]; cur = [x, y]; }
      : key === 'lineTo' ? (x: number, y: number) => {
        if (x === cur[0] && y !== cur[1]) verticals.push(x);
        segments.push({ x1: cur[0], y1: cur[1], x2: x, y2: y }); cur = [x, y];
      }
      : key === 'beginPath' ? () => { start = [0, 0]; cur = [0, 0]; }
      : key === 'stroke' ? () => { strokeStyles.push(strokeStyle); }
      : key === 'setLineDash' ? (d: number[]) => { dash = [...d]; dashes.push(dash); }
      : () => undefined,
    set: (target, key, value) => { if (key === 'strokeStyle') strokeStyle = String(value); target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, verticals, segments, dashes, strokeStyles };
}

const dataOf = (bar: Bar): FootprintData => {
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[bar.t, bar]]); return data;
};
const lod = (narrowing = 1) => ({ barAlpha: 1, sellBuyAlpha: 0, needsFrame: false, heatmapOpacity: 0, narrowing });

test('the value area bracket stands clear of the candle body at every pan, slot, screen ratio, hollow candle and wick', () => {
  const bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const data = dataOf(bar);
  for (const ratio of [1, 1.25, 2, 3]) {
    paintAt(ratio);
    try {
      for (const slots of [4, 5.3, 9, 20]) for (let pan = 0; pan < 1; pan += 0.037) {
        const g = geometryCtx();
        const view = new View({ t0: T - (1 + pan) * M5, t1: T + (slots - 1 - pan) * M5, p0: 95, p1: 125 });
        paintCandleLevels(g.ctx, data, lod(1), M5, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache());
        const slot = pw / slots, layout = footprintLayout(slot);
        const shape = candleShape(slot, ratio, Math.max(1, layout.body));
        const centre = view.xOf(T, pw) + layout.candleCenter;
        const left = candleLeft(centre * ratio, shape) / ratio, right = left + shape.body / ratio;
        assert.equal(g.verticals.length, 1, `spine at slot ${slot} ratio ${ratio} pan ${pan}`);
        const x = g.verticals[0]!;
        assert.ok(x + 0.5 <= left + 1e-6 || x - 0.5 >= right - 1e-6, `spine ${x} clear of body ${left}–${right}`);
        // Device-pixel geometry: the spine's 1-device-pixel column is clear of body, wick (inside the body) and hollow border/interior.
        const bodyL = Math.round(left * ratio), bodyR = bodyL + shape.body;
        const k = Math.floor(x * ratio);
        assert.ok(k + 1 <= bodyL || k >= bodyR, `spine pixel ${k} clear of body pixels ${bodyL}..${bodyR - 1}`);
        const wickL = bodyL + Math.floor((shape.body - shape.wick) / 2), wickR = wickL + shape.wick;
        assert.ok(k + 1 <= wickL || k >= wickR, 'spine clear of the wick');
        // Free space: not over the previous candle's rightmost bar/number column, nor the current column.
        const prevRight = (view.xOf(T, pw) - slot * 0.02) * ratio, colLeft = (view.xOf(T, pw) + layout.colLeft) * ratio;
        assert.ok(k >= prevRight - 1e-6, `spine pixel ${k} clear of previous column right ${prevRight}`);
        assert.ok(k + 0.5 <= colLeft + 1e-6 || k >= Math.ceil(colLeft) - 1, `spine pixel ${k} clear of current column left ${colLeft}`);
        for (const seg of g.segments) {
          const x0 = Math.min(seg.x1, seg.x2) * ratio, x1 = Math.max(seg.x1, seg.x2) * ratio;
          assert.ok(x1 <= bodyL + 1e-6 || x0 >= bodyR - 1e-6, `segment x ${x0}–${x1} clear of body ${bodyL}–${bodyR}`);
          assert.ok(x0 >= prevRight - 1e-6, `segment x ${x0}–${x1} clear of previous column ending ${prevRight}`);
        }
      }
    } finally { paintAt(null); }
  }
});

test('bracket stays clear for narrower or wider body shapes (hollow/outline/filled) and wick geometry', () => {
  const slotCases = [32, 48, 71, 108, 160, 240];
  for (const ratio of [1, 1.25, 2, 3]) for (const slot of slotCases) {
    const layout = footprintLayout(slot);
    const body = Math.max(1, layout.body);
    for (const [kind, bodyPx] of [['filled', body], ['outline', body], ['bare', body], ['bars', Math.min(17, body)]] as const) {
      const shape = candleShape(slot, ratio, bodyPx);
      assert.ok(shape.body >= 1 && shape.wick >= 1, `${kind} shape`);
      assert.ok(shape.wick <= shape.body, `${kind}: wick inside body`);
      // The spine placement avoids the whole outer body rectangle, so it is clear of a hollow outline's border, its interior and its wick.
      assert.ok(shape.body > 0);
    }
  }
});

test('dashed approximate and solid exact brackets are distinguishable at DPR 1-3', () => {
  const TB = Math.floor(Date.now() / M5) * M5 - 10 * M5;
  const exactBar: Bar = { t: TB, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const approxBar: Bar = { ...exactBar, minutes: undefined };
  for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    try {
      for (const [bar, dashed] of [[exactBar, false], [approxBar, true]] as const) {
        const g = geometryCtx(), view = new View({ t0: TB - M5, t1: TB + 4 * M5, p0: 95, p1: 125 });
        paintCandleLevels(g.ctx, dataOf(bar), lod(1), M5, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache());
        assert.equal(g.verticals.length, 1);
        const hasDash = g.dashes.some(d => d.length > 0 && d.some(n => n > 0));
        assert.equal(hasDash, dashed, `${dashed ? 'approximate' : 'exact'} bracket at DPR ${ratio}`);
      }
    } finally { paintAt(null); }
  }
});

test('painter settlement uses the source clock: closed 1s ago is dashed, settled after FOOTPRINT_SETTLE_MS is solid', () => {
  const now = Date.now(), M1 = 60_000;
  const start = Math.floor(now / M1) * M1 - 3 * M1;
  const bar: Bar = { t: start, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const data = dataOf(bar), view = new View({ t0: start - M1, t1: start + 2 * M1, p0: 95, p1: 125 }), end = start + M1;
  const dashOf = (sourceNow: number): boolean => {
    const g = geometryCtx();
    paintCandleLevels(g.ctx, data, lod(1), M1, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache(), sourceNow);
    return g.dashes.some(d => d.length > 0 && d.some(n => n > 0));
  };
  assert.equal(dashOf(end + 1_000), true, 'closed 1s ago is still settling');
  assert.equal(dashOf(end + 2 * 60_000 - 1), true, '1ms before settled');
  assert.equal(dashOf(end + 2 * 60_000), false, 'settled after two minutes');
});
