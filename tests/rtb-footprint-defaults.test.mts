import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FootprintData, paintFootprint, footprintLayout, type Bar } from '../src/app/panes/footprint.ts';
import { marksOf } from '../src/app/footprint/marks.ts';
import { runsOf, paintRuns } from '../src/app/footprint/runs.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { DEFAULT_STAT_OPTIONS } from '../src/app/stat-options.ts';
import { PALETTES } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import type { CandleRow } from '../src/app/store.ts';

// Step A (S3): with every footprint option at its default the painter's canvas calls and style assignments are exactly the golden ones
// recorded from the code before the RTB per-candle value-area work. The fixture is never rewritten by the test; regenerate only on purpose:
// RTB_WRITE_FOOTPRINT_FIXTURE=1 node --test build/tools/tests/rtb-footprint-defaults.test.mjs

const fixturePath = path.resolve('tests/fixtures/rtb-footprint-defaults.json');
const T = Date.UTC(2026, 9, 9, 12), M5 = 5 * 60_000;

const bars: Bar[] = [
  { t: T, buyUsd: 335, sellUsd: 113, minutes: 5, rows: [[100, 5, 90], [105, 20, 10], [110, 90, 5], [115, 100, 4], [120, 120, 4]] },
  { t: T + M5, buyUsd: 220, sellUsd: 170, minutes: 5, rows: [[105, 40, 10], [110, 60, 30], [115, 30, 80], [120, 10, 40]] },
  { t: T + 2 * M5, buyUsd: 90, sellUsd: 40, minutes: 5, rows: [[110, 50, 20], [115, 20, 10], [120, 10, 5]] },
];

function makeData(): FootprintData {
  const data = new FootprintData();
  data.step = 5; data.fine = 5; data.version = 3;
  data.bars = new Map(bars.map(bar => [bar.t, bar]));
  return data;
}

type Logged = (string | number | boolean | null | number[] | string[])[][];

/** A canvas context that records every ordered call and style assignment it receives. */
function recordingContext(log: Logged): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    font: '10px sans-serif', textBaseline: 'alphabetic', globalAlpha: 1, fillStyle: '#000000', strokeStyle: '#000000',
    lineWidth: 1, lineJoin: 'miter', textAlign: 'start', lineCap: 'butt', lineDashOffset: 0,
  };
  const width = (text: string): number => text.length * 6.2;
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    measureText: (text: unknown) => { const w = width(String(text)); log.push(['measureText', String(text), w]); return { width: w }; },
    setLineDash: (dash: unknown) => { log.push(['setLineDash', [...(dash as number[])]]); },
    save: () => { log.push(['save']); },
    restore: () => { log.push(['restore']); },
    beginPath: () => { log.push(['beginPath']); },
    closePath: () => { log.push(['closePath']); },
    moveTo: (...a: unknown[]) => { log.push(['moveTo', ...(a as number[])]); },
    lineTo: (...a: unknown[]) => { log.push(['lineTo', ...(a as number[])]); },
    rect: (...a: unknown[]) => { log.push(['rect', ...(a as number[])]); },
    clip: () => { log.push(['clip']); },
    fill: () => { log.push(['fill']); },
    stroke: () => { log.push(['stroke']); },
    fillRect: (...a: unknown[]) => { log.push(['fillRect', ...(a as number[])]); },
    strokeRect: (...a: unknown[]) => { log.push(['strokeRect', ...(a as number[])]); },
    clearRect: (...a: unknown[]) => { log.push(['clearRect', ...(a as number[])]); },
    fillText: (...a: unknown[]) => { log.push(['fillText', String(a[0]), ...(a.slice(1) as number[])]); },
    strokeText: (...a: unknown[]) => { log.push(['strokeText', String(a[0]), ...(a.slice(1) as number[])]); },
    drawImage: () => { log.push(['drawImage']); },
    translate: (...a: unknown[]) => { log.push(['translate', ...(a as number[])]); },
    scale: (...a: unknown[]) => { log.push(['scale', ...(a as number[])]); },
    rotate: (...a: unknown[]) => { log.push(['rotate', ...(a as number[])]); },
  };
  return new Proxy(state, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in methods) return methods[key];
      return target[key];
    },
    set(target, key, value) {
      if (typeof key === 'string') log.push(['set', key, value]);
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const round = (value: unknown): unknown => typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : Array.isArray(value) ? value.map(round) : value;
const clean = (log: Logged): unknown[] => log.map(entry => entry.map(round));

function scenario(log: Logged): void {
  const palette = PALETTES.daylight!, data = makeData();
  const marks = new Map(bars.map(bar => [bar.t, marksOf(bar, 5, DEFAULT_STAT_OPTIONS)] as const));
  const look = { marks, settings: { ...FOOTPRINT_DEFAULTS } };

  // 1. Wide slots, numbers visible.
  const wide = new View({ t0: T - M5 / 2, t1: T + 2.5 * M5, p0: 95, p1: 130 });
  paintFootprint(recordingContext(log), data, { barAlpha: 0.85, sellBuyAlpha: 0.9, needsFrame: false, heatmapOpacity: 0.05, narrowing: 0.85 }, '5m', wide, 900, 420, palette, undefined, look);

  // 2. Narrower slots, numbers off (bars and overlaps only).
  const narrow = new View({ t0: T - M5, t1: T + 4 * M5, p0: 100, p1: 125 });
  paintFootprint(recordingContext(log), data, { barAlpha: 0.55, sellBuyAlpha: 0.15, needsFrame: false, heatmapOpacity: 0.45, narrowing: 0.55 }, '5m', narrow, 520, 280, palette, undefined, { marks, settings: { ...FOOTPRINT_DEFAULTS, text: 'none' } });

  // 3. Runs: a stacked zone (setting on in this call) and a naked point of control.
  const c = (t: number, high: number, low: number): CandleRow => [t, low, high, low, high, 1];
  const candles = [c(T, 125, 100), c(T + M5, 140, 130), c(T + 2 * M5, 135, 124), c(T + 3 * M5, 130, 112)];
  const runs = runsOf(marks, candles, M5, 5, T + 10 * M5, { zones: true, pocs: true });
  paintRuns(recordingContext(log), runs, new View({ t0: T, t1: T + 6 * M5, p0: 100, p1: 140 }), 640, 320, palette, 0.85);
}

test('default footprint drawing keeps its exact canvas calls and style assignments (S3)', () => {
  const log: Logged = [];
  scenario(log);
  const actual = clean(log);
  if (process.env.RTB_WRITE_FOOTPRINT_FIXTURE === '1') {
    fs.mkdirSync(path.dirname(fixturePath), { recursive: true });
    fs.writeFileSync(fixturePath, `${JSON.stringify(actual, null, 1)}\n`);
  }
  assert.ok(fs.existsSync(fixturePath), `missing golden fixture ${fixturePath}`);
  const expected = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as unknown[];
  assert.deepEqual(actual, expected);
  // The scenario actually exercised printed numbers, bars, imbalances and runs (not an empty paint).
  const kinds = new Set(actual.map(entry => String((entry as unknown[])[0])));
  for (const kind of ['fillRect', 'strokeRect', 'fillText', 'strokeText', 'set', 'lineTo']) assert.ok(kinds.has(kind), `scenario missed ${kind}`);
  assert.ok(actual.length > 100, `only ${actual.length} recorded operations`);
  assert.equal('candlePoc' in FOOTPRINT_DEFAULTS, false, 'FOOTPRINT_DEFAULTS literal untouched (optional RTB fields)');
  assert.equal('candleValue' in FOOTPRINT_DEFAULTS, false);
  assert.equal(Boolean(FOOTPRINT_DEFAULTS.candlePoc), false);
  assert.equal(Boolean(FOOTPRINT_DEFAULTS.candleValue), false);
  assert.ok(footprintLayout(120).colWidth > 0);
  // Keep TypeScript honest about the fixture's shape.
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(fixturePath, 'utf8'))));
});
