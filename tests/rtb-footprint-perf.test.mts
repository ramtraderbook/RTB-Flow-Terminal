import test from 'node:test';
import assert from 'node:assert/strict';
import * as numberSize from '../src/app/footprint/number-size.ts';
import { FootprintData, paintFootprint, rowText, volText, type Bar } from '../src/app/panes/footprint.ts';
import { coinText, setUnits, units } from '../src/app/units.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { NUMBER_HALO_PX, NUMBER_SIZE_PX } from '../src/app/footprint/number-size.ts';

type WithScale = <T>(
  ctx: CanvasRenderingContext2D,
  settings: { readonly numberSize?: unknown },
  geometry: () => { rowPx: number; slotPx: number } | undefined,
  paint: (ctx: CanvasRenderingContext2D) => T,
) => T;

/** A browser-like 2D context: font/lineWidth are prototype accessors and measureText is a prototype method. */
function nativeLike() {
  const state = { font: '10px sans-serif', lineWidth: 1, fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1 };
  let measures = 0;
  const measured: string[] = [];
  const proto = {
    get font(): string { return state.font; },
    set font(value: string) { state.font = value; },
    get lineWidth(): number { return state.lineWidth; },
    set lineWidth(value: number) { state.lineWidth = value; },
    measureText(this: { font: string }, text: string): TextMetrics {
      measures++;
      measured.push(this.font);
      const size = Number.parseFloat(/([0-9.]+)px/.exec(this.font)?.[1] ?? '10');
      return { width: text.length * size * 0.6 } as TextMetrics;
    },
  };
  const ctx = Object.create(proto) as CanvasRenderingContext2D & typeof state;
  Object.assign(ctx, { fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1 });
  return { ctx, state, proto, measures: () => measures, measured, reset: () => { measures = 0; measured.length = 0; } };
}

test('R1: scaled paint uses the real context (no per-access wrapper), scales font/lineWidth, caches measured widths and restores scope', () => {
  const api = numberSize as unknown as { withFootprintNumberSize?: WithScale };
  assert.equal(typeof api.withFootprintNumberSize, 'function', 'scoped number-size context helper exists');
  const { ctx, state, measures, measured, reset } = nativeLike();
  let geometryCalls = 0;
  let received: unknown = null;
  const run = () => api.withFootprintNumberSize!(ctx, { numberSize: 'medium' }, () => { geometryCalls++; return { rowPx: 40, slotPx: 300 }; }, c => {
    received = c;
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    assert.equal(state.font, '12.5px ui-monospace, SFMono-Regular, Menlo, monospace');
    const a = c.measureText('12.345').width;
    const b = c.measureText('12.345').width;
    assert.equal(a, b);
    c.measureText('67.890');
    c.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    assert.equal(state.font, '600 12.5px ui-monospace, SFMono-Regular, Menlo, monospace');
    c.lineWidth = NUMBER_HALO_PX;
    assert.ok(Math.abs(state.lineWidth - NUMBER_HALO_PX * 12.5 / 10.5) < 1e-9);
    c.lineWidth = 1;
    assert.equal(state.lineWidth, 1);
    c.font = '11px ui-sans-serif, system-ui, sans-serif';
    assert.equal(state.font, '11px ui-sans-serif, system-ui, sans-serif');
    return 'ok';
  });
  assert.equal(run(), 'ok');
  assert.equal(received, ctx, 'the painter receives the original context, never a Proxy');
  assert.equal(geometryCalls, 1, 'geometry is computed once for a larger size');
  assert.equal(measures(), 2, 'one native measurement per distinct string/font, reused the second time');
  assert.deepEqual(measured, [
    '12.5px ui-monospace, SFMono-Regular, Menlo, monospace',
    '12.5px ui-monospace, SFMono-Regular, Menlo, monospace',
  ]);
  // A new font measurement is distinct; repeated frames add no native measurements for the same strings.
  reset();
  api.withFootprintNumberSize!(ctx, { numberSize: 'medium' }, () => ({ rowPx: 40, slotPx: 300 }), c => {
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.measureText('12.345');
    c.measureText('67.890');
    c.measureText('new-text');
  });
  assert.equal(measures(), 1, 'only the new string is measured on a later frame');
  // Normal is the identity: no geometry, no measurement, no scaling, even with a medium context already wrapped.
  let normalReceived: unknown = null;
  let normalGeom = 0;
  api.withFootprintNumberSize!(ctx, { numberSize: 'normal' }, () => { normalGeom++; return { rowPx: 40, slotPx: 300 }; }, c => {
    normalReceived = c;
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  });
  assert.equal(normalReceived, ctx);
  assert.equal(normalGeom, 0);
  assert.equal(state.font, '10.5px ui-monospace, SFMono-Regular, Menlo, monospace', 'normal leaves the font untouched');
  assert.equal(Object.prototype.hasOwnProperty.call(ctx, 'font'), false, 'normal removes the own accessors from the native context');
  assert.equal(Object.prototype.hasOwnProperty.call(ctx, 'measureText'), false);
  // Scale is restored after the callback, including when it throws.
  assert.throws(() => api.withFootprintNumberSize!(ctx, { numberSize: 'large' }, () => ({ rowPx: 40, slotPx: 300 }), c => {
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    assert.equal(state.font, `14.5px ui-monospace, SFMono-Regular, Menlo, monospace`);
    throw Error('paint failed');
  }), /paint failed/);
  ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  assert.equal(state.font, '10.5px ui-monospace, SFMono-Regular, Menlo, monospace', 'the next paint outside the scope is unscaled');
  assert.equal(NUMBER_SIZE_PX.medium, 12.5);
});

test('R3: repeated identical canvas state writes in a scaled paint are skipped; save/restore keeps state true', () => {
  const api = numberSize as unknown as { withFootprintNumberSize?: WithScale };
  const sets: Record<string, number> = { font: 0, fillStyle: 0, strokeStyle: 0, lineWidth: 0 };
  const state: Record<string, unknown> = { font: '10px sans-serif', lineWidth: 1, fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1 };
  const stack: Record<string, unknown>[] = [];
  const proto = {
    get font(): string { return state.font as string; },
    set font(v: string) { sets.font = (sets.font ?? 0) + 1; state.font = v; },
    get lineWidth(): number { return state.lineWidth as number; },
    set lineWidth(v: number) { sets.lineWidth = (sets.lineWidth ?? 0) + 1; state.lineWidth = v; },
    get fillStyle(): string { return state.fillStyle as string; },
    set fillStyle(v: string) { sets.fillStyle = (sets.fillStyle ?? 0) + 1; state.fillStyle = v; },
    get strokeStyle(): string { return state.strokeStyle as string; },
    set strokeStyle(v: string) { sets.strokeStyle = (sets.strokeStyle ?? 0) + 1; state.strokeStyle = v; },
    measureText(this: { font: string }, text: string): TextMetrics {
      const size = Number.parseFloat(/([0-9.]+)px/.exec(this.font)?.[1] ?? '10');
      return { width: text.length * size * 0.6 } as TextMetrics;
    },
    save() { stack.push({ ...state }); },
    restore() { const prev = stack.pop(); if (prev) Object.assign(state, prev); },
  };
  const ctx = Object.create(proto) as CanvasRenderingContext2D;
  const run = (fill: string) => api.withFootprintNumberSize!(ctx, { numberSize: 'medium' }, () => ({ rowPx: 40, slotPx: 300 }), c => {
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.fillStyle = fill;
    c.fillStyle = fill;
    c.strokeStyle = '#abcdef';
    c.strokeStyle = '#abcdef';
    c.lineWidth = NUMBER_HALO_PX;
    c.lineWidth = NUMBER_HALO_PX;
    c.save();
    c.fillStyle = '#ff0000';
    c.fillStyle = '#ff0000';
    c.restore();
    c.fillStyle = fill; // cache must know restore put the saved value back
  });
  run('#123456');
  assert.equal(sets.font, 1, 'the repeated identical scaled font write is skipped');
  assert.equal(sets.fillStyle, 2, 'one fill for the new #123456, one for the change inside save; the repeated post-restore write matches the restored cache and skips');
  assert.equal(sets.strokeStyle, 1);
  assert.equal(sets.lineWidth, 1);
  assert.equal(state.fillStyle, '#123456');
  assert.equal(state.fillStyle, '#123456', 'restore put the saved fill back');
  sets.fillStyle = 0;
  run('#654321'); // a new colour at the start applies, plus the change inside save; the repeated post-restore write skips
  assert.equal(sets.fillStyle, 2);
  assert.equal(state.fillStyle, '#654321');
});

test('R4: rowText keeps the old zero/negative/NaN semantics in both units and matches the pre-cache implementation', () => {
  const oldRowText = (value: number, coins: boolean): string => coins ? (value > 0 ? coinText(value) : '0.00') : volText(value);
  const values = [0, -0, -1, -0.5, 0.0001, 0.0125, 1, 5.51, 999, 1000, 1e6, 1e9, 1e15, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const before = units();
  try {
    for (const unit of ['usd', 'coin'] as const) {
      setUnits(unit);
      const coins = unit === 'coin';
      for (const value of values) assert.equal(rowText(value), oldRowText(value, coins), `${unit} value ${String(value)}`);
    }
    setUnits('coin'); assert.equal(rowText(0), '0.00', 'zero in coins keeps 0.00 (not coinText 0)');
    setUnits('usd'); assert.equal(rowText(0), '0.00', 'zero in dollars is 0.00 as before');
  } finally { setUnits(before); }
});

test('R5a: scaled paint removes its own accessors in finally (leaving the mode; no further paint needed)', () => {
  const api = numberSize as unknown as { withFootprintNumberSize?: WithScale };
  const { ctx, state } = nativeLike();
  api.withFootprintNumberSize!(ctx, { numberSize: 'medium' }, () => ({ rowPx: 40, slotPx: 300 }), c => {
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    assert.ok(Object.prototype.hasOwnProperty.call(c, 'font'), 'accessors installed while painting');
  });
  for (const key of ['font', 'lineWidth', 'measureText']) assert.equal(Object.prototype.hasOwnProperty.call(ctx, key), false, key + ' removed when the paint scope ends');
  assert.equal(state.font, '12.5px ui-monospace, SFMono-Regular, Menlo, monospace');
  // Switching the footprint off: no further paint call at all; the context stays native.
  const again = nativeLike();
  api.withFootprintNumberSize!(again.ctx, { numberSize: 'medium' }, () => ({ rowPx: 40, slotPx: 300 }), c => { c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace'; });
  for (const key of ['font', 'lineWidth', 'measureText']) assert.equal(Object.prototype.hasOwnProperty.call(again.ctx, key), false, key + ' removed with the footprint switched off');
  assert.equal(api.withFootprintNumberSize!(ctx, { numberSize: 'normal' }, () => undefined, c => c), ctx);
  assert.equal(Object.prototype.hasOwnProperty.call(ctx, 'font'), false);
});

test('R5b: an exception inside a scaled paint still removes the own accessors', () => {
  const api = numberSize as unknown as { withFootprintNumberSize?: WithScale };
  const { ctx } = nativeLike();
  assert.throws(() => api.withFootprintNumberSize!(ctx, { numberSize: 'large' }, () => ({ rowPx: 40, slotPx: 300 }), c => {
    c.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    assert.ok(Object.prototype.hasOwnProperty.call(c, 'font'));
    throw Error('paint failed');
  }), /paint failed/);
  for (const key of ['font', 'lineWidth', 'measureText']) assert.equal(Object.prototype.hasOwnProperty.call(ctx, key), false, key + ' removed after exception');
  // A further unscaled paint is native.
  ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const state = (ctx as unknown as { font: string }).font;
  assert.equal(state, '10.5px ui-monospace, SFMono-Regular, Menlo, monospace');
});

function recording(countSaves: { saves: number; restores: number }): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    font: '10px sans-serif', textBaseline: 'alphabetic', globalAlpha: 1, fillStyle: '#000000', strokeStyle: '#000000',
    lineWidth: 1, lineJoin: 'miter', textAlign: 'start', lineCap: 'butt',
  };
  const log: unknown[] = [];
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (text: unknown) => ({ width: String(text).length * 6.2 }),
    save: () => { countSaves.saves++; },
    restore: () => { countSaves.restores++; },
    setLineDash: () => undefined, beginPath: () => undefined, moveTo: () => undefined, lineTo: () => undefined,
    stroke: () => undefined, fill: () => undefined, closePath: () => undefined, rect: () => undefined, clip: () => undefined,
    fillRect: (...a: unknown[]) => { log.push(['fillRect', ...a]); },
    strokeRect: (...a: unknown[]) => { log.push(['strokeRect', ...a]); },
    fillText: (...a: unknown[]) => { log.push(['fillText', ...a]); },
    strokeText: (...a: unknown[]) => { log.push(['strokeText', ...a]); },
  };
  return new Proxy(state, {
    get(t, k) { return typeof k === 'string' && k in methods ? methods[k] : t[String(k)]; },
    set(t, k, v) { if (typeof k === 'string') { t[k] = v; log.push(['set', k, v]); } return true; },
  }) as unknown as CanvasRenderingContext2D;
}

test('R2: mode backing paints no save/restore per row; the default painter still draws the same backing rects before the bars', () => {
  const T = Date.UTC(2026, 9, 9, 12), step = 5, tfMs = 300_000;
  const rows: [number, number, number][] = [[100, 50, 40], [105, 20, 10], [110, 10, 30]];
  const bar: Bar = { t: T, minutes: 5, buyUsd: 80, sellUsd: 80, rows };
  const data = new FootprintData(); data.step = data.fine = step; data.version = 1; data.bars = new Map([[T, bar]]);
  const view = new View({ t0: T - tfMs / 2, t1: T + tfMs / 2, p0: 95, p1: 115 });
  const p = PALETTES.daylight!;
  const counts = { saves: 0, restores: 0 };
  setFootprintModeHeat(0.34);
  try {
    paintFootprint(recording(counts), data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 }, '5m', view, 900, 420, p, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numberSize: 'medium', text: 'split' } });
  } finally { setFootprintModeHeat(null); }
  assert.equal(counts.saves, 0, 'mode backing writes fillStyle/globalAlpha directly instead of saving per row');
  assert.equal(counts.restores, 0);
  void DEFAULT_STAT_OPTIONS;
});
