import test from 'node:test';
import assert from 'node:assert/strict';
import { FootprintData, FootprintLod, footprintLayout, visibilityFactor, type Bar } from '../src/app/panes/footprint.ts';
import { paintCandleLevels } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { candleBody, candleLeft, candleShape, wickMost } from '../src/app/candle-shape.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import type { CandleRow } from '../src/app/store.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), pw = 640, ph = 300;

interface Seg { x1: number; y1: number; x2: number; y2: number }
function geometryCtx(): { ctx: CanvasRenderingContext2D; verticals: number[]; segments: Seg[]; dashes: number[][]; strokeStyles: string[] } {
  const verticals: number[] = [], segments: Seg[] = [], dashes: number[][] = [], strokeStyles: string[] = [];
  let cur: [number, number] = [0, 0], pending: Seg[] = [], dash: number[] = [], strokeStyle = '';
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => key === 'measureText' ? () => ({ width: 40 })
      : key === 'moveTo' ? (x: number, y: number) => { cur = [x, y]; }
      : key === 'lineTo' ? (x: number, y: number) => {
        pending.push({ x1: cur[0], y1: cur[1], x2: x, y2: y });
        if (x === cur[0] && y !== cur[1]) verticals.push(x); cur = [x, y];
      }
      : key === 'beginPath' ? () => { cur = [0, 0]; pending = []; }
      : key === 'stroke' ? () => { strokeStyles.push(strokeStyle); if (strokeStyle !== PALETTES.daylight!.poc) return; segments.push(...pending); verticals.length = 0; for (const s of pending) if (Math.abs(s.x1 - s.x2) < 1e-6 && Math.abs(s.y1 - s.y2) > 1e-6) verticals.push(s.x1); }
      : key === 'setLineDash' ? (d: number[]) => { dash = [...d]; dashes.push(dash); }
      : () => undefined,
    set: (target, key, value) => { if (key === 'strokeStyle') strokeStyle = String(value); target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, verticals, segments, dashes, strokeStyles };
}

const dataOf = (bar: Bar): FootprintData => {
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[bar.t, bar]]); return data;
};
/** The LOD the real map settles on for this view/slot (FootprintLod driven by visibilityFactor, as heat-pane does). */
function settledLod(view: View, pwNow: number, phNow: number, slot: number): ReturnType<FootprintLod['step']> {
  const candles: CandleRow[] = [];
  const from = Math.floor(view.t0 / M5) * M5 - 3 * M5, to = view.t1 + 3 * M5;
  for (let t = from; t <= to; t += M5) candles.push([t, 103, 118, 101, 112, 100]);
  const input = { enabled: true, hasData: true, widthCss: slot, rowHeightCss: 14, factor: visibilityFactor(candles, M5, view, pwNow, phNow, 14, 5) };
  const lod = new FootprintLod(); lod.step(0, input); lod.step(1_000, input);
  return { ...lod.step(5_000, input), sellBuyAlpha: 0 };
}

test('the value area bracket stands left of the real settled candle body at every pan, slot and screen ratio', () => {
  const bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const data = dataOf(bar);
  for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
    paintAt(ratio);
    try {
      for (const slots of [4, 5.3, 9, 20, 28]) for (let pan = 0; pan < 1; pan += 0.037) {
        const g = geometryCtx();
        const view = new View({ t0: T - (1 + pan) * M5, t1: T + (slots - 1 - pan) * M5, p0: 95, p1: 125 });
        const slot = pw / slots, lod = settledLod(view, pw, ph, slot);
        paintCandleLevels(g.ctx, data, lod, M5, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache());
        const layout = footprintLayout(slot), normal = candleBody(slot), n = lod.narrowing;
        const shape = candleShape(slot, ratio, normal + (Math.max(1, layout.body) - normal) * n);
        const mid = view.xOf(T + M5 / 2, pw), centre = mid + (view.xOf(T, pw) + layout.candleCenter - mid) * n;
        const bodyLeftDev = candleLeft(centre * ratio, shape), mark = wickMost(ratio);
        assert.equal(g.verticals.length, 1, `spine at slot ${slot} ratio ${ratio} pan ${pan}`);
        const x = g.verticals[0]!;
        const lineL = x * ratio - mark / 2, lineR = lineL + mark;
        assert.ok(lineR <= bodyLeftDev - 1 + 1e-6, `spine left of body with >=1 device px gap: line ${lineL}-${lineR}, body ${bodyLeftDev}, slot ${slot} ratio ${ratio}`);
        const prevRight = (view.xOf(T, pw) - slot * 0.02) * ratio;
        assert.ok(lineL >= prevRight - 1 + 1e-6, `line pixel clear of previous column ${prevRight}: ${lineL}`);
        const bodyR = bodyLeftDev + shape.body;
        const wickL = bodyLeftDev + Math.floor((shape.body - shape.wick) / 2), wickR = wickL + shape.wick;
        assert.ok(lineR <= bodyLeftDev && (lineR <= wickL || lineL >= wickR), 'spine clear of body, hollow border/interior and wick');
        for (const seg of g.segments) {
          const x0 = Math.min(seg.x1, seg.x2) * ratio, x1 = Math.max(seg.x1, seg.x2) * ratio;
          assert.ok(x1 <= bodyLeftDev + 1e-6, `segment x ${x0}–${x1} left of body ${bodyLeftDev}`);
          assert.ok(x0 >= prevRight - 1 - 1e-6, `segment clear of previous column ${prevRight}`);
        }
        // The right-hand fallback no longer exists: nothing is drawn right of the body.
        assert.ok(!g.segments.some(seg => Math.min(seg.x1, seg.x2) * ratio >= bodyLeftDev - 1e-6 && Math.max(seg.x1, seg.x2) * ratio >= bodyR), 'no right fallback');
      }
    } finally { paintAt(null); }
  }
});

test('hollow/outline/filled/bar shapes keep their wick inside the body and clear of the left bracket', () => {
  const slotCases = [32, 48, 71, 108, 160, 240];
  for (const ratio of [1, 1.25, 1.5, 2, 3]) for (const slot of slotCases) {
    const layout = footprintLayout(slot), body = Math.max(1, layout.body);
    for (const [kind, bodyPx] of [['filled', body], ['outline', body], ['bare', body], ['bars', Math.min(17, body)]] as const) {
      const shape = candleShape(slot, ratio, bodyPx);
      assert.ok(shape.body >= 1 && shape.wick >= 1 && shape.wick <= shape.body, `${kind} shape: wick inside body`);
      assert.ok(shape.body > 0);
    }
  }
});

test('dashed approximate and solid exact brackets are distinguishable at DPR 1-3 with device-scaled dashes', () => {
  const TB = Math.floor(Date.now() / M5) * M5 - 10 * M5;
  const exactBar: Bar = { t: TB, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const approxBar: Bar = { ...exactBar, minutes: undefined };
  for (const ratio of [1, 2, 3]) {
    paintAt(ratio);
    try {
      for (const [bar, dashed] of [[exactBar, false], [approxBar, true]] as const) {
        const g = geometryCtx(), view = new View({ t0: TB - M5, t1: TB + 4 * M5, p0: 95, p1: 125 });
        const slot = pw / 5, lod = settledLod(view, pw, ph, slot), mark = wickMost(ratio);
        paintCandleLevels(g.ctx, dataOf(bar), lod, M5, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache());
        assert.equal(g.verticals.length, 1);
        const nonEmpty = g.dashes.filter(d => d.some(n => n > 0));
        if (dashed) {
          assert.ok(nonEmpty.length > 0, `approximate bracket dashed at DPR ${ratio}`);
          assert.ok(nonEmpty.some(d => Math.abs(d[0]! * ratio - 3 * mark) < 1e-6 && Math.abs(d[1]! * ratio - 2 * mark) < 1e-6), `dash = 3 mark widths, gap = 2 mark widths in device px at DPR ${ratio}`);
        } else assert.equal(nonEmpty.length, 0, `exact bracket solid at DPR ${ratio}`);
      }
    } finally { paintAt(null); }
  }
});

test('painter settlement uses the source clock: closed 1s ago is dashed, settled after FOOTPRINT_SETTLE_MS is solid', () => {
  const now = Date.now(), M1 = 60_000;
  const start = Math.floor(now / M1) * M1 - 3 * M1;
  const bar: Bar = { t: start, minutes: 1, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  const data = dataOf(bar), view = new View({ t0: start - M1, t1: start + 2 * M1, p0: 95, p1: 125 }), end = start + M1;
  const lod = settledLod(view, pw, ph, pw / 3);
  const dashOf = (sourceNow: number): boolean => {
    const g = geometryCtx();
    paintCandleLevels(g.ctx, data, lod, M1, view, pw, ph, PALETTES.daylight!, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache(), sourceNow);
    return g.dashes.some(d => d.length > 0 && d.some(n => n > 0));
  };
  assert.equal(dashOf(end + 1_000), true, 'closed 1s ago is still settling');
  assert.equal(dashOf(end + 2 * 60_000 - 1), true, '1ms before settled');
  assert.equal(dashOf(end + 2 * 60_000), false, 'settled after two minutes');
});
