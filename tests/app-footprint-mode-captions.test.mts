// RTB: Footprint mode overlay text/plates keep clear of figures, marks, venue badges and value brackets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modeBoxClear, modeKeepOut } from '../src/app/footprint/mode-captions.ts';
import { candleLevelBoxes } from '../src/app/footprint/candle-draw.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { FootprintData, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { View } from '../src/app/view.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { laneNames, pinnedCaptions, placeCaptions, type LaneName } from '../src/app/liq-split.ts';
import { paintKeyLevels } from '../src/app/keylevels/paint.ts';
import { KEY_LEVEL_DEFAULTS } from '../src/app/keylevels/settings.ts';
import { paintVwap } from '../src/app/vwap/paint.ts';
import { VWAP_DEFAULTS } from '../src/app/vwap/settings.ts';
import { LabelBoard } from '../src/app/labels.ts';
import { paletteOf } from '../src/app/theme.ts';

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, pad = 0): boolean =>
  a.x < b.x + b.w + pad && a.x + a.w > b.x - pad && a.y < b.y + b.h + pad && a.y + a.h > b.y - pad;
const overlapsRect = (a: { x: number; y: number; w: number; h: number }, r: { x0: number; y0: number; x1: number; y1: number }): boolean => a.x < r.x1 && a.x + a.w > r.x0 && a.y < r.y1 && a.y + a.h > r.y0;

test('modeBoxClear and modeKeepOut: boxes overlap with padding, invalid boxes are ignored, avoid rects are added to existing keep-out', () => {
  const col = { x: 100, y: 50, w: 80, h: 200 };
  assert.equal(modeBoxClear({ x: 0, y: 0, w: 40, h: 40 }, [col]), true, 'clear');
  assert.equal(modeBoxClear({ x: 150, y: 100, w: 20, h: 20 }, [col]), false, 'overlap');
  assert.equal(modeBoxClear({ x: 180, y: 100, w: 10, h: 20 }, [col]), true, 'clear of the column');
  assert.equal(modeBoxClear({ x: 180, y: 100, w: 10, h: 20 }, [col], 6), false, 'padding counts as overlap');
  assert.equal(modeBoxClear({ x: 150, y: 100, w: 20, h: 20 }, [{ x: NaN, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 0, h: 10 }]), true, 'malformed boxes ignored');
  const base = [{ x0: -Infinity, y0: -Infinity, x1: 40, y1: 30 }];
  assert.deepEqual(modeKeepOut(base, [col], 2), [base[0], { x0: 98, y0: 48, x1: 182, y1: 252 }]);
  assert.deepEqual(modeKeepOut(base, [], 2), base);
});

test('lane captions in the mode move below a footprint column when free ground exists, and are left out when no whole place is clear', () => {
  const item = (): LaneName => ({ lane: { x0: 300, x1: 330 }, group: '', dashed: true, old: false, need: 80, tall: 100, groupW: 0, kindW: 0 });
  const where = { top: 8, right: 400, bottom: 300, h: 20, oldW: 40 };
  const free = laneNames('upright', [item()], { ...where, keepOut: [] });
  assert.equal(free.plates.length, 1);
  assert.deepEqual([free.plates[0]!.y, free.plates[0]!.h], [8, 100], 'outside the mode the caption stands at the top');
  // A footprint column across the lane from above the top to 150 px down: the whole caption fits below it.
  const half = { x: 290, y: 0, w: 50, h: 150 };
  const moved = laneNames('upright', [item()], { ...where, keepOut: modeKeepOut([], [half]) });
  assert.equal(moved.plates.length, 1);
  assert.ok(moved.plates[0]!.y >= 150, 'pushed under the footprint column');
  assert.ok(![{ x: moved.plates[0]!.x, y: moved.plates[0]!.y, w: moved.plates[0]!.w, h: moved.plates[0]!.h }].some(p => overlaps(p, half)), 'clear of the column');
  // A footprint column covering the lane down to 280 px: no room for the whole caption above the plot's foot, so it is left out.
  const full = { x: 290, y: 0, w: 50, h: 280 };
  const omitted = laneNames('upright', [item()], { ...where, keepOut: modeKeepOut([], [full]) });
  assert.equal(omitted.plates.length, 0, 'no caption cut short or over the figures');
});

test('pinned and freely placed caption plates keep clear of footprint boxes or are left out', () => {
  const full = { x: 200, y: 0, w: 80, h: 300 };
  // Pinned plates (phone held sideways): no room above the plot's foot under a full-height footprint column.
  assert.deepEqual(pinnedCaptions([{ w: 80 }], modeKeepOut([], [full]), 6, 20, 278, 260), [null]);
  // Free plates (desktop): moved under a column that ends above the foot; omitted under one that fills the plot.
  const base = [{ x0: 0, y0: 0, x1: 150, y1: 40 }];
  const half = { x: 180, y: 0, w: 100, h: 100 };
  const ys = placeCaptions([{ x: 200, w: 60 }], modeKeepOut(base, [half]), 6, 20, 250);
  assert.ok(ys[0] !== null && ys[0]! >= 100, 'plate moved below the footprint box');
  assert.equal(placeCaptions([{ x: 200, w: 60 }], modeKeepOut(base, [full]), 6, 20, 250)[0], null, 'plate left out when no room');
});

test('candleLevelBoxes returns the value-area bracket geometry in plot px, clear of the footprint column', () => {
  const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), pw = 640, ph = 300;
  const data = new FootprintData();
  data.step = data.fine = 5; data.version = 1;
  const bar: Bar = { t: T, minutes: 5, buyUsd: 0, sellUsd: 0, rows: [[100, 5, 0], [105, 50, 0], [110, 40, 0], [115, 5, 0]] };
  data.bars = new Map([[T, bar]]);
  const view = new View({ t0: T, t1: T + 5 * M5, p0: 95, p1: 125 });
  const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  paintAt(2);
  try {
    const boxes = candleLevelBoxes(data, lod, M5, view, pw, ph, { ...FOOTPRINT_DEFAULTS, candleValue: true }, new CandleValueCache(), T + 6 * M5);
    assert.ok(boxes.length >= 1, 'a bracket box');
    const slot = pw / 5, layout = footprintLayout(slot), colLeft = view.xOf(T, pw) + layout.colLeft;
    for (const b of boxes) {
      assert.ok(b.w > 0 && b.h > 0 && Number.isFinite(b.x) && Number.isFinite(b.y));
      assert.ok(b.x + b.w <= colLeft + 1e-6, 'bracket stays in the left gutter, left of the footprint column');
      assert.equal(modeBoxClear({ x: b.x, y: b.y, w: b.w, h: b.h }, [{ x: colLeft, y: 0, w: 100, h: ph }]), true, 'clear of the column box');
    }
  } finally { paintAt(null); }
});


test('mode avoid hides key-level and VWAP label plates over footprint boxes while leaving them visible outside the mode', () => {
  const T = Date.UTC(2026, 9, 9, 12), v = new View({ t0: T, t1: T + 3_600_000, p0: 100, p1: 120 }), pw = 400, ph = 200, p = paletteOf('daylight');
  const ctxWith = (): { ctx: CanvasRenderingContext2D; texts: string[] } => {
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, k) => k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : k === 'fillText' ? (s: string) => { texts.push(String(s)); }
        : typeof k === 'string' && ['font', 'fillStyle', 'strokeStyle', 'globalAlpha', 'lineWidth', 'textAlign', 'textBaseline'].includes(k) ? '' : () => undefined,
      set: (o, k, val) => { o[String(k)] = val; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, texts };
  };
  const line = { period: 'day' as const, what: 'high' as const, prev: true, price: 110, from: T, to: T + 3_600_000, of: T, window: 'd' };
  const settings = { ...KEY_LEVEL_DEFAULTS, on: true, labels: true, tags: false, day: { prev: true, mid: false, open: false, sofar: false }, week: { prev: false, mid: false, open: false, sofar: false }, month: { prev: false, mid: false, open: false, sofar: false } };
  const free = ctxWith(), blocked = ctxWith(), whole = { x0: 0, y0: 0, x1: pw, y1: ph };
  const freeBoard = new LabelBoard(), blockedBoard = new LabelBoard(); blockedBoard.avoid = [whole];
  paintKeyLevels(free.ctx, [line], v, pw, ph, p, settings, T, 'UTC', freeBoard, pw);
  assert.ok(free.texts.some(s => s.startsWith('PDH ')), 'key-level label shown without avoid');
  paintKeyLevels(blocked.ctx, [line], v, pw, ph, p, settings, T, 'UTC', blockedBoard, pw);
  assert.ok(!blocked.texts.some(s => s.startsWith('PDH ')), 'key-level label hidden over footprint');
  const vline = { kind: 'session' as const, n: 0, key: 'session', live: true, points: [{ t: T, vwap: 110, sd: 0 }, { t: T + 3_600_000, vwap: 111, sd: 0 }] };
  const vfree = ctxWith(), vblocked = ctxWith(), vfreeBoard = new LabelBoard(), vblockedBoard = new LabelBoard(); vblockedBoard.avoid = [whole];
  paintVwap(vfree.ctx, [vline], v, pw, ph, p, { ...VWAP_DEFAULTS, on: true, labels: true, tags: false }, vfreeBoard, [], pw);
  assert.ok(vfree.texts.some(s => s.startsWith('VWAP ')), 'VWAP label shown without avoid');
  paintVwap(vblocked.ctx, [vline], v, pw, ph, p, { ...VWAP_DEFAULTS, on: true, labels: true, tags: false }, vblockedBoard, [], pw);
  assert.ok(!vblocked.texts.some(s => s.startsWith('VWAP ')), 'VWAP label hidden over footprint');
});
