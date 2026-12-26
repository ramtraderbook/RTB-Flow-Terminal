// RTB: unit tests for the phone details (S1-S5): live tag room, Bar stats pane height, name plates clear of figures, row names in our packs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES, setLanguage, tc } from '../src/app/i18n.ts';
import type { Pack } from '../src/app/i18n.ts';
import { applyOverlay, mergePacks } from '../src/rtb/i18n/overlay.ts';
import { keysInSource } from '../scripts/i18n-keys.mts';
import { modeTagRoomTime, targetView, zoomTarget } from '../src/rtb/mode/footprint-mode.ts';
import { footprintModeLiveFollow, resetFootprintModeLiveFollow, setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { PHONE_STATS_ROW_PX, PHONE_STATS_SHARE, PHONE_STATS_TOP_PX, phoneStatsPaneHeight } from '../src/rtb/mode/footprint-mode-stats.ts';
import { BAR_STATS_TOP_PX, barStatsScrollStops, snapBarStatsScroll } from '../src/rtb/mode/bar-stats-scroll.ts';
import { numberAutoRowLevel } from '../src/app/footprint/number-size.ts';
import { footprintRowStep } from '../src/app/footprint/grouping-status.ts';
import { barFigureClear, barFigureLeft, barNameRight } from '../src/rtb/mode/bar-stats-names.ts';
import { BAR_STATS, HEAD_H, tableBands, tableHeight, type StatOptions } from '../src/app/panes/bar-stats.ts';

const TF15 = 900_000, TF1D = 86_400_000;
const NOW = 1_700_000_000_000;
const ROW_KEYS = ['stacked [statistics row]', 'orders [statistics row]', 'buys [statistics row]', 'sells [statistics row]', 'range [statistics row]'] as const;
const ENGLISH_ROW = { 'stacked [statistics row]': 'stacked', 'orders [statistics row]': 'orders', 'buys [statistics row]': 'buys', 'sells [statistics row]': 'sells', 'range [statistics row]': 'range' } as const;
const readPack = (file: string): Pack => JSON.parse(fs.readFileSync(file, 'utf8')) as Pack;
const overlayOf = (code: string): Pack => readPack(path.resolve('src/rtb/i18n', `${code}.json`));
const upstreamOf = (code: string): Pack => readPack(path.resolve('src/app/i18n', `${code}.json`));

// ---- S5: the row names upstream leaves in English get our own packs -------------------------------

test('S5: stacked, orders, buys, sells and range are asked through context keys of our own and translated in all eleven packs', () => {
  const keys = keysInSource();
  for (const key of ROW_KEYS) assert.ok(keys.has(key), `the source asks for "${key}"`);
  for (const { code } of LANGUAGES) {
    if (code === 'en') continue;
    const overlay = overlayOf(code), upstream = upstreamOf(code);
    for (const key of ROW_KEYS) {
      const value = overlay[key];
      assert.equal(typeof value, 'string', `${code}: "${key}" is in our overlay pack`);
      assert.notEqual(value, ENGLISH_ROW[key], `${code}: "${key}" is translated, not left English`);
      assert.notEqual(value, upstream[key], `${code}: "${key}" does not clash with upstream's pack`);
    }
  }
});

test('S5: "stacked" reads "apilados" in Spanish and each pack says the word it holds (the merged pack keeps upstream first)', () => {
  for (const { code } of LANGUAGES) {
    if (code === 'en') continue;
    const merged = mergePacks(upstreamOf(code), overlayOf(code));
    try {
      setLanguage(code, merged);
      for (const key of ROW_KEYS) assert.equal(tc(ENGLISH_ROW[key], 'statistics row'), merged[key], `${code}: ${key}`);
      if (code === 'es') assert.equal(tc('stacked', 'statistics row'), 'apilados');
    } finally { setLanguage('en'); }
  }
  // An overlay pack cannot override an upstream key; a context key of ours fills only what upstream left in English.
  const upstream = upstreamOf('es'), overlay: Pack = { ...overlayOf('es') };
  try {
    setLanguage('es', upstream); applyOverlay(overlay);
    assert.equal(tc('stacked', 'statistics row'), 'apilados');
    assert.equal(tc('vol', 'statistics row'), 'vol', 'a usual word stays as written');
  } finally { setLanguage('en'); }
});

// ---- S4: a row's name never covers a figure of the first candle -----------------------------------

test('S4: the name plate ends 10 px after its label, and a figure under it is left out whole', () => {
  assert.equal(barNameRight(18), 30);
  assert.equal(barNameRight(0), 12);
  assert.equal(barFigureLeft(100, 40, 10), 115);
  assert.equal(barFigureLeft(100, 40, 0), 120);
  assert.equal(barFigureClear(18, 32), true, '2 px past the plate is clear');
  assert.equal(barFigureClear(18, 31.9), false, 'touching the pad is not clear');
  assert.equal(barFigureClear(18, 30, 0), true, 'no pad: the plate edge itself is clear');
  assert.equal(barFigureClear(18, NaN), false);
  // The owner's example: a "poc" plate over a centred "50,144.0" whose left edge begins inside the plate is not printed.
  const pocLabel = 18, cellX = -80, cellW = 140, figW = 55, figLeft = barFigureLeft(cellX, cellW, figW);
  assert.ok(figLeft < barNameRight(pocLabel) + 2, 'the figure starts under the plate');
  assert.equal(barFigureClear(pocLabel, figLeft), false);
  assert.equal(barFigureClear(pocLabel, barFigureLeft(40, 140, figW)), true, 'a figure clear of the plate is printed');
});

// ---- S3: a phone's Bar stats pane is as tall as its rows need ------------------------------------

test('S3: phoneStatsPaneHeight gives the measured head plus 6 px, 20 px a row and 14 px a kind header', () => {
  assert.equal(PHONE_STATS_ROW_PX, 20);
  assert.equal(PHONE_STATS_TOP_PX, 6);
  const seven = ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'];
  assert.equal(phoneStatsPaneHeight(44, seven, { grouped: false, folded: [] }), 44 + 6 + 7 * 20);
  assert.equal(tableBands(seven.map(id => BAR_STATS.find(d => d.id === id)!), { grouped: false, folded: [] }).length, 7);
  assert.ok(phoneStatsPaneHeight(44, seven, { grouped: false, folded: [] }) >= 44 + 6 + 7 * 20);
  // Grouped: the kind headers add HEAD_H each; a folded kind's rows are not counted.
  const defs = seven.map(id => BAR_STATS.find(d => d.id === id)!);
  const bands = tableBands(defs, { grouped: true, folded: [] }), heads = bands.filter(b => b.kind === 'head').length;
  const rows = bands.filter(b => b.kind === 'row').length;
  assert.equal(phoneStatsPaneHeight(44, seven, { grouped: true, folded: [] }), 44 + 6 + rows * 20 + heads * HEAD_H);
  assert.ok(heads >= 1);
  const folded = tableBands(defs, { grouped: true, folded: ['volume'] });
  assert.equal(phoneStatsPaneHeight(44, seven, { grouped: true, folded: ['volume'] }), 44 + 6 + folded.filter(b => b.kind === 'row').length * 20 + folded.filter(b => b.kind === 'head').length * HEAD_H);
  // Every statistic: taller than any phone's room, so the pane scrolls there.
  const all = BAR_STATS.map(d => d.id);
  assert.ok(phoneStatsPaneHeight(44, all, { grouped: false, folded: [] }) > 44 + 6 + 20 * 20);
  assert.ok(phoneStatsPaneHeight(44, all, { grouped: false, folded: [] }) < tableHeight(all, { grouped: false, folded: [] }) + 50, 'phone rows at 20 px need less than the desktop 24 px rows');
  // No head measured: still the rows' own height.
  assert.equal(phoneStatsPaneHeight(0, seven, { grouped: false, folded: [] }), 6 + 7 * 20);
  assert.equal(phoneStatsPaneHeight(NaN, seven, { grouped: false, folded: [] }), 6 + 7 * 20);
});

test('follow-up S3: the phone pane is capped to its side share (sideways 38 %, upright 30 %) rounded down to whole rows', () => {
  const seven = ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'];
  const twelve = [...seven, 'cvd', 'buyVol', 'sellVol', 'takerDelta', 'cover'];
  const opts: Pick<StatOptions, 'grouped' | 'folded'> = { grouped: false, folded: [] };
  assert.equal(PHONE_STATS_SHARE.sideways, 0.38);
  assert.equal(PHONE_STATS_SHARE.upright, 0.30);
  assert.equal(BAR_STATS_TOP_PX, 3);
  // Sideways 844x390: main 343 px, 38 % = 130.3 px -> head 44 + 3 + 4 rows * 20 = 127 px (rounds DOWN, next row starts at the foot).
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 343, share: PHONE_STATS_SHARE.sideways }), 127);
  assert.equal(phoneStatsPaneHeight(44, twelve, opts, { areaPx: 343, share: PHONE_STATS_SHARE.sideways }), 127);
  assert.equal(phoneStatsPaneHeight(44, ['delta', 'cvd', 'vol'], opts, { areaPx: 343, share: PHONE_STATS_SHARE.sideways }), 110, 'three rows all fit');
  // Sideways 780x360: main 313 px, 38 % = 118.9 px -> 44 + 3 + 3*20 = 107 px.
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 313, share: PHONE_STATS_SHARE.sideways }), 107);
  // Upright 360x640: main 496 px, 30 % = 148.8 px -> 44 + 3 + 5*20 = 147 px.
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 496, share: PHONE_STATS_SHARE.upright }), 147);
  assert.equal(phoneStatsPaneHeight(44, twelve, opts, { areaPx: 496, share: PHONE_STATS_SHARE.upright }), 147);
  assert.equal(phoneStatsPaneHeight(44, ['delta', 'cvd', 'vol'], opts, { areaPx: 496, share: PHONE_STATS_SHARE.upright }), 110);
  // Upright 390x844 / 411x890: 30 % = 210 / 223.8 px -> seven rows (190) all fit; twelve rows 8 whole (44 + 3 + 8*20 = 207).
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 700, share: PHONE_STATS_SHARE.upright }), 190);
  assert.equal(phoneStatsPaneHeight(44, twelve, opts, { areaPx: 700, share: PHONE_STATS_SHARE.upright }), 207);
  assert.equal(phoneStatsPaneHeight(44, twelve, opts, { areaPx: 746, share: PHONE_STATS_SHARE.upright }), 207);
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 746, share: PHONE_STATS_SHARE.upright }), 190);
  // Grouped: kind headers of 14 px count as whole bands inside the cap.
  const defs = seven.map(id => BAR_STATS.find(d => d.id === id)!);
  const bands = tableBands(defs, { grouped: true, folded: [] });
  let used = BAR_STATS_TOP_PX, taken = 0;
  for (const b of bands) { const h = b.kind === 'row' ? 20 : HEAD_H; if (44 + used + h > 130.3 + 1e-6 && taken > 0) break; used += h; taken++; if (used > 130.3 - 44 + 1e-6) break; }
  assert.equal(phoneStatsPaneHeight(44, seven, { grouped: true, folded: [] }, { areaPx: 343, share: 0.38 }), Math.round(44 + used));
  // No area measured: full height, as before.
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 0, share: 0.38 }), 190);
  assert.equal(phoneStatsPaneHeight(44, seven, opts, { areaPx: 343, share: 0 }), 190);
});

test('follow-up S3: table scroll rests on whole rows from the real bands and snaps to the nearest rest position', () => {
  const rows = (n: number): { h: number; row: boolean }[] => Array.from({ length: n }, () => ({ h: 20, row: true }));
  const seven = rows(7);
  assert.deepEqual(barStatsScrollStops([], 0), [0]);
  assert.deepEqual(barStatsScrollStops(seven, 63), [0, 3, 23, 43, 63]);
  assert.deepEqual(barStatsScrollStops(seven, 60), [0, 3, 23, 43, 60]);
  assert.equal(snapBarStatsScroll(0, seven, 63), 0);
  assert.equal(snapBarStatsScroll(1, seven, 63), 0, 'a very short drag rests at the top');
  assert.equal(snapBarStatsScroll(2, seven, 63), 3, 'past the midpoint of the first stop it snaps to it');
  assert.equal(snapBarStatsScroll(18, seven, 63), 23, 'past the midpoint it snaps to the next whole-row rest');
  assert.equal(snapBarStatsScroll(30, seven, 63), 23);
  assert.equal(snapBarStatsScroll(63, seven, 63), 63, 'under is a rest position: the last rows align at the top');
  assert.equal(snapBarStatsScroll(999, seven, 63), 63, 'never past under');
  assert.equal(snapBarStatsScroll(-50, seven, 63), 0);
  assert.equal(snapBarStatsScroll(NaN, seven, 63), 0);
  assert.equal(snapBarStatsScroll(5, [], 63), 0);
});

test('follow-up: in the mode even Normal rows coarsen until they print figures; outside the mode Normal stays identity', () => {
  assert.equal(numberAutoRowLevel(12, 'normal', 0), 0, 'outside the mode Normal is identity');
  assert.equal(numberAutoRowLevel(12, 'normal', 0, true), 1, 'in the mode 12 px coarsens to 24 px (>= 15 px normal minimum)');
  assert.equal(numberAutoRowLevel(14.9, 'normal', 0, true), 1);
  assert.equal(numberAutoRowLevel(15, 'normal', 0, true), 0);
  const state = { show: { footprint: true }, marketId: 'binance:BTCUSDT', timeframe: '15m', footprint: { markets: 'chart', grouping: 'auto' }, customMarkets: { footprint: [] }, scope: 'all', disabledVenues: [] };
  const ctx = { fine: 0.25, rowPxAtFine: 0.046875, setting: 'auto', view: { t0: 1_000_000, t1: 1_000_000 + 4_500_000, p0: 49_700, p1: 50_300 }, tfMs: 900_000, plotW: 640, state, coin: 'BTC', visible: true, canSay: false, report: false };
  setFootprintModeHeat(0.34);
  try {
    const owner = {};
    // autoStep = fine * 2^8 = 64 from the LOD level; autoRowPx = 0.046875 * 64/0.25 = 12 px < 15 -> one doubling (128); outside the mode Normal stays 64.
    assert.equal(footprintRowStep(owner, 64, ctx), 128, 'mode Normal rows coarsen so figures print');
  } finally { setFootprintModeHeat(null); }
  const outside = {};
  // Outside the mode Normal keeps autoStep (grouping auto step untouched).
  assert.equal(footprintRowStep(outside, 64, ctx), 64, 'outside the mode Normal rows stay as the automatic step');
});

// ---- S1/S2: the mode keeps the live candle's column clear of the price tag ------------------------

test('S1/S2: modeTagRoomTime turns the tag overhang in px into time; nothing for a desktop tag inside its axis', () => {
  const span = 2.3 * TF15;
  assert.equal(modeTagRoomTime(26, 393, span), 26 / 393 * span);
  assert.equal(modeTagRoomTime(0, 393, span), 0);
  assert.equal(modeTagRoomTime(26, 0, span), 0);
  assert.equal(modeTagRoomTime(26, 393, 0), 0);
  assert.equal(modeTagRoomTime(NaN, 393, span), 0);
  assert.equal(modeTagRoomTime(26, NaN, span), 0);
});

test('S1/S2: targetView reserves the tag overhang right of the live candle slot on a phone; a desktop view with nothing colliding is unchanged', () => {
  const plotW = 393, gutter = 18, tagWide = 44, roomPx = tagWide - gutter; // the owner's phone, book profile off
  const z = zoomTarget({ plotW, tfMs: TF15, setting: 'auto', phonePortrait: true, numberSize: 'normal', signals: true });
  const now = NOW + 2 * 60_000;
  const base = targetView({ t0: now - z.spanMs, t1: now, p0: 100, p1: 120 }, true, now, z.spanMs, TF15);
  const clear = targetView({ t0: now - z.spanMs, t1: now, p0: 100, p1: 120 }, true, now, z.spanMs, TF15, 0, roomPx, plotW);
  const padPx = Math.min(TF15 * 0.04, Math.max(0, z.spanMs - TF15)) / z.spanMs * plotW;
  const end = (Math.floor(now / TF15) + 1) * TF15;
  const slotRightPx = (view: { t0: number; t1: number }): number => (end - view.t0) / z.spanMs * plotW;
  assert.ok(slotRightPx(base.view) > plotW - roomPx - padPx + 0.5, 'without the room the live slot reaches the tag');
  assert.ok(slotRightPx(clear.view) <= plotW - roomPx - padPx + 1e-6, 'with the room the live slot, column and marks end left of the tag');
  assert.ok(clear.liveMargin > base.liveMargin);
  assert.equal(clear.view.p0, base.view.p0);
  assert.equal(clear.view.p1, base.view.p1);
  // Desktop: the tag lies within the 64 px axis (room 0) and 9116d6a3's 4 % pad stays as it was.
  const deskW = 640, zDesk = zoomTarget({ plotW: deskW, tfMs: TF15, setting: 'auto', phonePortrait: false, numberSize: 'medium', signals: true });
  const deskA = targetView({ t0: now - zDesk.spanMs, t1: now, p0: 100, p1: 120 }, true, now, zDesk.spanMs, TF15);
  const deskB = targetView({ t0: now - zDesk.spanMs, t1: now, p0: 100, p1: 120 }, true, now, zDesk.spanMs, TF15, 0, 0, deskW);
  assert.deepEqual(deskB, deskA, 'no room, no change');
  assert.ok(Math.abs((deskA.view.t1 - end) / zDesk.spanMs * deskW - Math.min(TF15 * 0.04, zDesk.spanMs - TF15) / zDesk.spanMs * deskW) < 1e-6);
});

test('S1/S2: live follow keeps the live candle slot clear of the tag on 1m, 15m, 1h and 1d and never slides within a candle', () => {
  setFootprintModeHeat(0.34);
  try {
    for (const [tfMs, label] of [[60_000, '1m'], [TF15, '15m'], [3_600_000, '1h'], [TF1D, '1d']] as const) {
      for (const plotW of [342, 372, 393]) {
        const roomPx = 26; // tag overhanging the plot with the book profile off (owner's phone)
        const width = plotW + 18;
        const z = zoomTarget({ plotW, tfMs, setting: 'auto', phonePortrait: true, numberSize: 'normal', signals: true });
        const entry = targetView({ t0: NOW - z.spanMs, t1: NOW, p0: 100, p1: 120 }, true, NOW, z.spanMs, tfMs, 0, roomPx, plotW);
        resetFootprintModeLiveFollow();
        const v = { ...entry.view }, liveMargin = entry.liveMargin;
        const start = Math.floor(NOW / tfMs) * tfMs, end = start + tfMs;
        let right: number | null = null;
        for (let t = NOW; t < end - 250; t += 500) {
          const upstream = t + liveMargin - v.t1;
          if (Math.abs(upstream) > 1e-9) { v.t0 += upstream; v.t1 += upstream; }
          footprintModeLiveFollow(v, t, tfMs, false, liveMargin, plotW, 1, 0, roomPx);
          if (right === null) right = v.t1;
          assert.ok(Math.abs(v.t1 - right) < 1e-6, `${label} ${plotW}: still within a candle (${v.t1} vs ${right})`);
          const pad = Math.min(tfMs * 0.04, Math.max(0, z.spanMs - tfMs));
          const roomTime = modeTagRoomTime(roomPx, plotW, z.spanMs);
          assert.ok(Math.abs(v.t1 - (end + pad + roomTime)) < 1e-6, `${label} ${plotW}: right edge keeps pad and tag room (${v.t1})`);
          const slotRightPx = (end - v.t0) / z.spanMs * plotW;
          assert.ok(slotRightPx <= plotW - roomPx - pad / z.spanMs * plotW + 1e-6, `${label} ${plotW}: live slot clears the tag (${slotRightPx})`);
          assert.ok(width > 0);
        }
        // The next candle: the right edge moves once, to the new slot's end with the same pad and room.
        resetFootprintModeLiveFollow();
        footprintModeLiveFollow(v, end + 500, tfMs, false, liveMargin, plotW, 1, 0, roomPx);
        const end2 = end + tfMs, pad = Math.min(tfMs * 0.04, Math.max(0, z.spanMs - tfMs));
        assert.ok(Math.abs(v.t1 - (end2 + pad + modeTagRoomTime(roomPx, plotW, z.spanMs))) < 1e-6, `${label} ${plotW}: the next candle sits the same way`);
      }
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});
