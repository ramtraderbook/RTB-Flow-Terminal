import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LANGUAGES } from '../src/app/i18n.ts';
import { DEFAULT_SHOW, LAYOUT_KEYS, readSettings, type AppState } from '../src/app/store.ts';
import { DEFAULT_TAB, DOCK_TABS, fillsArea, tabsFor } from '../src/app/dock.ts';
import { FOOTPRINT_POLICY } from '../src/app/panes/footprint.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import { FootprintRuns } from '../src/app/footprint/runs.ts';
import { liveShare } from '../src/app/liq-split.ts';
import type { BarMarks } from '../src/app/footprint/marks.ts';
import { settingsOf, settingsToApply } from '../src/app/layouts/layouts.ts';
import {
  DEFAULT_MODE_ROWS, FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_TAB, HEAT_FACTORS,
  defaultModeState, enter, fitPriceRange, footprintTabVisible, heatFactor, leave, modeChangeAction, modeSnapshotOf, PRICE_FIT_MIN_GRID_STEPS, PRICE_FIT_MIN_ROW_PX, PRICE_FIT_PAD,
  modeLaneShare, modeStateToJson, modeTabAction, readModeState, rememberModeRows, restoreAfterBoot, sameSnapshotPlace, targetView,
  updateModeSettings, zoomTarget, type FootprintModeState,
} from '../src/rtb/mode/footprint-mode.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const readText = (file: string): string => fs.readFileSync(file, 'utf8');
const packOf = (file: string): Record<string, unknown> => JSON.parse(readText(file)) as Record<string, unknown>;

const view = (t0 = 1_700_000_000_000, minutes = 60) => ({ t0, t1: t0 + minutes * 60_000, p0: 100, p1: 120 });
const PLACE = { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' } as const;
const AT_PLUS = 1_700_000_001_000;
const stateWith = (patch: Partial<{ footprint: boolean; stats: boolean; barStats: string[]; view: ReturnType<typeof view>; follow: boolean; at: number; coin: string; marketId: string }> = {}): { snapshot: ReturnType<typeof modeSnapshotOf>; state: { show: { footprint: boolean; stats: boolean }; barStats: string[] } } => {
  const s = { show: { footprint: patch.footprint ?? false, stats: patch.stats ?? false }, barStats: [...(patch.barStats ?? ['vol', 'oi'])], layer: 'liquidity' as const };
  return { snapshot: modeSnapshotOf(s, patch.view ?? view(), patch.follow ?? false, patch.at ?? 1_700_000_000_000, { coin: patch.coin ?? PLACE.coin, marketId: patch.marketId ?? PLACE.marketId }), state: s };
};

test('defaults: inside off, rows delta/CVD/volume, soft heat, Auto candles, statistics on', () => {
  const d = defaultModeState();
  assert.deepEqual(d, { heatBehind: 'soft', candles: 'auto', candleLevels: true, zonesPoc: true, signals: true, numberSize: 'medium', showStats: true, rows: [...DEFAULT_MODE_ROWS], active: false, snapshot: null });
  assert.deepEqual([...DEFAULT_MODE_ROWS], ['delta', 'cvd', 'vol']);
  assert.equal(HEAT_FACTORS.off, 0);
  assert.ok(HEAT_FACTORS.faint < HEAT_FACTORS.soft && HEAT_FACTORS.soft < HEAT_FACTORS.medium && HEAT_FACTORS.medium < 1);
  assert.equal(heatFactor(d), HEAT_FACTORS.soft);
  assert.equal(heatFactor({ ...d, heatBehind: 'off' }), 0);
  assert.equal(heatFactor({ ...d, heatBehind: 'medium' }), HEAT_FACTORS.medium);
  assert.notEqual(FOOTPRINT_MODE_KEY, 'hlm-app-v2');
  assert.notEqual(FOOTPRINT_MODE_KEY, 'hlm-dock-tab-v4');
});

test('U: entering saves and switches off Trades and chart liquidation marks; leaving restores; old snapshots omit them cleanly', () => {
  for (const bubbles of [true, false]) for (const liquidations of [true, false]) {
    const s = { show: { footprint: false, stats: false, bubbles }, liquidations: { on: liquidations }, barStats: ['vol'], layer: 'liquidity' as const };
    const snapshot = modeSnapshotOf(s, view(), false, 1_700_000_000_000, PLACE);
    assert.equal(snapshot.bubbles, bubbles);
    assert.equal(snapshot.liquidations, liquidations);
    const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
    assert.equal(entered.patch!.show.footprint, true);
    assert.equal(entered.patch!.show.bubbles, false, 'Trades off on entering');
    assert.deepEqual(entered.patch!.liquidations, { on: false }, 'chart liquidation marks off on entering');
    const left = leave(entered.state, snapshot.at + 1000);
    assert.deepEqual(left.patch!.show, { footprint: false, stats: false, bubbles });
    assert.deepEqual(left.patch!.liquidations, { on: liquidations });
  }
  // Older snapshot saved without these keys still reads and leaves them untouched.
  const s = { show: { footprint: false, stats: false, bubbles: true }, liquidations: { on: true }, barStats: ['vol'], layer: 'liquidity' as const };
  const oldSnap = { ...modeSnapshotOf(s, view(), false, 1_700_000_000_000, PLACE) } as Record<string, unknown>;
  delete oldSnap.bubbles; delete oldSnap.liquidations;
  const loaded = readModeState({ snapshot: oldSnap }).snapshot!;
  assert.ok(loaded);
  assert.equal(loaded.bubbles, undefined);
  assert.equal(loaded.liquidations, undefined);
  const junk = readModeState({ snapshot: { ...oldSnap, bubbles: 'yes', liquidations: 1 } }).snapshot!;
  assert.equal(junk.bubbles, undefined, 'non-boolean Trades snapshot value ignored');
  assert.equal(junk.liquidations, undefined, 'non-boolean Liquidations snapshot value ignored');
  const entered = enter(defaultModeState(), loaded, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
  assert.equal(entered.patch!.show.bubbles, false);
  assert.deepEqual(entered.patch!.liquidations, { on: false });
  const left = leave(entered.state, oldSnap.at as number + 1000);
  assert.deepEqual(left.patch!.show, { footprint: false, stats: false }, 'older snapshots do not invent switch values to restore');
  assert.equal(left.patch!.liquidations, undefined);
});
test('the stored mode state is validated field by field and never keeps a broken snapshot active', () => {
  assert.deepEqual(readModeState(undefined), defaultModeState());
  assert.deepEqual(readModeState('nonsense'), defaultModeState());
  assert.deepEqual(readModeState({ heatBehind: 'solid', candles: 7, showStats: 'yes', rows: [1, 'vol', 'vol', 'delta'], active: 'yes', snapshot: { nope: true } }), {
    heatBehind: 'soft', candles: 'auto', candleLevels: true, zonesPoc: true, signals: true, numberSize: 'medium', showStats: true, rows: ['vol', 'vol', 'delta'], active: false, snapshot: null,
  });
  const snap = stateWith({ footprint: true, stats: false, barStats: ['delta', 'cvd'], follow: true }).snapshot;
  for (const heatBehind of ['off', 'faint', 'soft', 'medium'] as const) assert.equal(readModeState({ heatBehind }).heatBehind, heatBehind);
  assert.equal(readModeState({ heatBehind: 'normal' }).heatBehind, 'medium', 'old normal reads as medium');
  for (const candles of ['auto', 2, 3, 5, 8] as const) assert.equal(readModeState({ candles }).candles, candles);
  const kept = readModeState({ heatBehind: 'off', candles: 5, showStats: false, rows: ['vol'], active: true, snapshot: snap });
  assert.equal(kept.active, true);
  assert.deepEqual(kept.snapshot, snap);
  // A snapshot with one unreadable number is no snapshot, so the mode is not restored active.
  const broken = readModeState({ active: true, snapshot: { ...snap, view: { ...snap.view, t1: null } } });
  assert.equal(broken.active, false);
  assert.equal(broken.snapshot, null);
  assert.deepEqual(readModeState(JSON.parse(JSON.stringify(modeStateToJson({ ...defaultModeState(), active: true, snapshot: snap })))), { ...defaultModeState(), active: true, snapshot: snap });
});

// Deterministic pseudo-random states: footprint on/off, stats on/off, arbitrary rows, timeframes, views, follow.
const rng = (seed: number): (() => number) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 0x1_0000_0000; }; };
const ROW_IDS = ['vol', 'delta', 'cvd', 'oi', 'liq', 'poc', 'buyVol', 'unknown-old-id'];

test('enter and leave are exact inverses over 500 random states, mutating neither input', () => {
  const rand = rng(0x5eed1234);
  for (let i = 0; i < 500; i++) {
    const barStats = Array.from({ length: 1 + Math.floor(rand() * 5) }, () => ROW_IDS[Math.floor(rand() * ROW_IDS.length)]!);
    const footprint = rand() < 0.5, stats = rand() < 0.5, follow = rand() < 0.5;
    const at = Math.floor(rand() * 1_000_000) + 1_700_000_000_000;
    const v = view(at - Math.floor(rand() * 3_600_000), 15 + Math.floor(rand() * 180));
    const { snapshot } = stateWith({ footprint, stats, barStats, view: v, follow, at });
    const snapCopy = JSON.parse(JSON.stringify(snapshot)) as typeof snapshot;
    let state: FootprintModeState = { ...defaultModeState(), heatBehind: (['off', 'faint', 'soft', 'medium'] as const)[Math.floor(rand() * 4)]!, candles: (['auto', 2, 3, 5, 8] as const)[Math.floor(rand() * 5)]!, showStats: rand() < 0.8, rows: Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ROW_IDS[Math.floor(rand() * ROW_IDS.length)]!) };
    const stateCopy = JSON.parse(JSON.stringify(state)) as FootprintModeState;
    const tfMs = TIMEFRAMES[Object.keys(TIMEFRAMES)[Math.floor(rand() * Object.keys(TIMEFRAMES).length)]!] ?? 3_600_000;
    const plotW = 232 + Math.floor(rand() * 1300), dpr = [1, 1.5, 2, 3][Math.floor(rand() * 4)]!;
    const entered = enter(state, snapshot, { plotW, tfMs, phonePortrait: rand() < 0.5, dpr });
    assert.ok(entered.patch && entered.zoom, 'entering produces a patch and a zoom target');
    assert.equal(entered.state.active, true);
    assert.deepEqual(entered.state.snapshot, snapCopy);
    assert.equal(entered.patch.show.footprint, true);
    if (state.showStats) { assert.equal(entered.patch.show.stats, true); assert.deepEqual(entered.patch.barStats, state.rows); }
    else { assert.equal(entered.patch.show.stats, undefined); assert.equal(entered.patch.barStats, undefined); }
    assert.equal(entered.patch.layer, 'liquidity');
    assert.equal(entered.heatFactor, HEAT_FACTORS[state.heatBehind]);
    const now = at + Math.floor(rand() * 10 * 3_600_000);
    const left = leave(entered.state, now);
    assert.ok(left.patch && left.view);
    assert.deepEqual(left.patch.show, { footprint, stats });
    assert.deepEqual(left.patch.barStats, barStats);
    assert.equal(left.patch.layer, snapshot.layer);
    assert.equal(left.state.active, false);
    assert.equal(left.state.snapshot, null);
    assert.deepEqual(left.state.rows, state.rows, 'the mode remembers its rows after leaving');
    assert.equal(left.follow, follow);
    if (follow) {
      const shift = now - at;
      assert.deepEqual(left.view, { t0: v.t0 + shift, t1: v.t1 + shift, p0: v.p0, p1: v.p1 }, 'a following map is restored shifted to the live edge');
      assert.equal(left.liveMargin, v.t1 - at, 'its live edge keeps the same margin');
    } else {
      assert.deepEqual(left.view, v, 'a static map is restored exactly');
    }
    assert.deepEqual(state, stateCopy, 'enter did not mutate its state argument');
    assert.deepEqual(snapshot, snapCopy, 'enter did not mutate its snapshot argument');
  }
});

test('enter twice is a no-op and leave without enter changes nothing', () => {
  const { snapshot } = stateWith();
  const state = defaultModeState();
  const left = leave(state, 1_700_000_000_000);
  assert.equal(left.patch, null);
  assert.equal(left.view, null);
  assert.deepEqual(left.state, state);
  const first = enter(state, snapshot, { plotW: 412, tfMs: 3_600_000, phonePortrait: true, dpr: 3 });
  const second = enter(first.state, snapshot, { plotW: 412, tfMs: 3_600_000, phonePortrait: true, dpr: 3 });
  assert.equal(second.patch, null);
  assert.equal(second.zoom, null);
  assert.equal(second.state, first.state, 'the active state is returned as it is');
  assert.deepEqual(second.state.snapshot, snapshot);
});

test('rows picked inside the mode are remembered for the mode only, never the outside rows', () => {
  const { snapshot } = stateWith({ barStats: ['vol'] });
  const entered = enter(defaultModeState(), snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.deepEqual(entered.patch!.barStats, ['delta', 'cvd', 'vol']);
  const picked = rememberModeRows(entered.state, ['buyVol', 'delta', 'vol', 'poc']);
  assert.deepEqual(picked.rows, ['buyVol', 'delta', 'vol', 'poc']);
  assert.deepEqual(picked.snapshot!.barStats, ['vol'], 'the outside rows stay in the snapshot');
  assert.equal(rememberModeRows(picked, ['buyVol', 'delta', 'vol', 'poc']), picked, 'same rows: same state');
  // Picks outside the mode do not change the mode rows.
  const outside = rememberModeRows({ ...defaultModeState(), rows: ['delta'] }, ['oi', 'vol']);
  assert.deepEqual(outside.rows, ['delta']);
  // Leaving restores the outside rows; entering again uses the rows kept for the mode.
  const left = leave(picked, 1_700_000_000_000 + 60_000);
  assert.deepEqual(left.patch!.barStats, ['vol']);
  const again = enter(left.state, snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.deepEqual(again.patch!.barStats, ['buyVol', 'delta', 'vol', 'poc']);
});

test('mode settings are validated; statistics can be left out of the entered patch', () => {
  const s = updateModeSettings(defaultModeState(), { heatBehind: 'off', candles: 3, showStats: false });
  assert.equal(s.heatBehind, 'off'); assert.equal(s.candles, 3); assert.equal(s.showStats, false);
  assert.equal(updateModeSettings(defaultModeState(), { heatBehind: 'medium', candles: 'auto' }).heatBehind, 'medium');
  const { snapshot } = stateWith({ footprint: true, stats: false, barStats: ['oi'] });
  const entered = enter(s, snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.deepEqual(entered.patch!.show, { footprint: true, bubbles: false });
  assert.deepEqual(entered.patch!.liquidations, { on: false });
  assert.equal(entered.patch!.barStats, undefined);
  const left = leave(entered.state, snapshot.at + 1000);
  assert.deepEqual(left.patch, { show: { footprint: true, stats: false }, barStats: ['oi'], footprint: { candlePoc: false, candleValue: false, numberSize: null }, runs: { zones: false, nakedPoc: false }, signals: { signalExhaustion: false, signalUnusual: false, signalOrders: false, signalPocPath: false }, layer: 'liquidity' });
});

test('a reload inside the mode restores the snapshot first and stays outside', () => {
  const { snapshot } = stateWith({ footprint: true, stats: true, barStats: ['vol', 'delta'], follow: true, at: 1_700_000_000_000 });
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: true, dpr: 2 });
  const stored = JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as unknown;
  const loaded = readModeState(stored);
  assert.equal(loaded.active, true);
  const now = snapshot.at + 3_600_000;
  const restored = restoreAfterBoot(loaded, now);
  assert.ok(restored.patch && restored.view);
  assert.equal(restored.state.active, false);
  assert.equal(restored.state.snapshot, null);
  assert.deepEqual(restored.patch, { show: { footprint: true, stats: true }, barStats: ['vol', 'delta'], footprint: { candlePoc: false, candleValue: false, numberSize: null }, runs: { zones: false, nakedPoc: false }, signals: { signalExhaustion: false, signalUnusual: false, signalOrders: false, signalPocPath: false }, layer: 'liquidity' });
  assert.deepEqual(restored.view, { t0: snapshot.view.t0 + 3_600_000, t1: snapshot.view.t1 + 3_600_000, p0: snapshot.view.p0, p1: snapshot.view.p1 });
  assert.equal(restored.follow, true);
  // Nothing active: returning the state as it is, no patch.
  const idle = restoreAfterBoot(defaultModeState(), now);
  assert.equal(idle.patch, null);
  assert.equal(idle.view, null);
});

test('the snapshot carries its coin and market; old snapshots still restore switches but match no coin', () => {
  const { snapshot } = stateWith({ coin: 'ETH', marketId: 'binance:ETHUSDT:perp' });
  assert.equal(snapshot.coin, 'ETH');
  assert.equal(snapshot.marketId, 'binance:ETHUSDT:perp');
  assert.equal(sameSnapshotPlace(snapshot, { coin: 'ETH', marketId: 'binance:ETHUSDT:perp' }), true);
  assert.equal(sameSnapshotPlace(snapshot, { coin: 'BTC', marketId: 'binance:ETHUSDT:perp' }), false);
  assert.equal(sameSnapshotPlace(snapshot, { coin: 'ETH', marketId: 'binance:BTCUSDT:perp' }), false);
  const stored = JSON.parse(JSON.stringify(modeStateToJson({ ...defaultModeState(), active: true, snapshot }))) as Record<string, unknown>;
  const snapRaw = stored.snapshot as Record<string, unknown>;
  delete snapRaw.coin; delete snapRaw.marketId;
  const old = readModeState(stored);
  assert.equal(old.active, true);
  assert.ok(old.snapshot);
  assert.equal(old.snapshot.coin, '');
  assert.equal(old.snapshot.marketId, '');
  assert.equal(sameSnapshotPlace(old.snapshot, PLACE), false, 'a snapshot from before the fields never applies its view');
  const restored = restoreAfterBoot(old, snapshot.at + 1000);
  assert.deepEqual(restored.patch, { show: { footprint: false, stats: false }, barStats: ['vol', 'oi'], footprint: { candlePoc: false, candleValue: false, numberSize: null }, runs: { zones: false, nakedPoc: false }, signals: { signalExhaustion: false, signalUnusual: false, signalOrders: false, signalPocPath: false }, layer: 'liquidity' }, 'its switches and rows still restore');
  assert.equal(restored.state.active, false);
});

test('S19 zones and untouched POC: snapshot records them, entering switches both to the mode value, leaving restores each, old snapshots leave them untouched', () => {
  const modeSnapshotWith = (footprint: Record<string, unknown>, follow = false): ReturnType<typeof modeSnapshotOf> => modeSnapshotOf({
    show: { footprint: false, stats: false }, barStats: ['vol'], layer: 'liquidity', footprint,
  } as unknown as Parameters<typeof modeSnapshotOf>[0], view(), follow, 1_700_000_000_000, PLACE);

  for (const zones of [true, false]) for (const nakedPoc of [true, false]) {
    const snapshot = modeSnapshotWith({ zones, nakedPoc });
    assert.equal((snapshot as unknown as Record<string, unknown>).zones, zones, 'snapshot keeps the person\'s zones switch');
    assert.equal((snapshot as unknown as Record<string, unknown>).nakedPoc, nakedPoc, 'snapshot keeps the person\'s untouched POC switch');
    const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
    const patch = entered.patch!.runs as unknown as Record<string, unknown>;
    assert.equal(patch.zones, true, 'entering switches stacked imbalance zones on');
    assert.equal(patch.nakedPoc, true, 'entering switches untouched points of control on');
    const left = leave(entered.state, snapshot.at + 1000);
    const back = left.patch!.runs as unknown as Record<string, unknown>;
    assert.equal(back.zones, zones, 'leaving gives zones back as the person had them');
    assert.equal(back.nakedPoc, nakedPoc, 'leaving gives untouched POC back as the person had them');
  }

  // The mode setting off switches both off on entering and back to the snapshot on leaving.
  const modeOff = updateModeSettings(defaultModeState(), { zonesPoc: false } as unknown as Parameters<typeof updateModeSettings>[1]);
  assert.equal((modeOff as unknown as Record<string, unknown>).zonesPoc, false);
  const snapshot = modeSnapshotWith({ zones: true, nakedPoc: true });
  const entered = enter(modeOff, snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
  assert.equal((entered.patch!.runs as unknown as Record<string, unknown>).zones, false);
  assert.equal((entered.patch!.runs as unknown as Record<string, unknown>).nakedPoc, false);
  const left = leave(entered.state, snapshot.at + 1000);
  assert.equal((left.patch!.runs as unknown as Record<string, unknown>).zones, true);
  assert.equal((left.patch!.runs as unknown as Record<string, unknown>).nakedPoc, true);

  // Older stored snapshots without these keys restore the other switches and never invent values for them.
  const raw = JSON.parse(JSON.stringify(modeStateToJson(enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 }).state))) as Record<string, unknown>;
  const snapRaw = raw.snapshot as Record<string, unknown>;
  delete snapRaw.zones; delete snapRaw.nakedPoc;
  for (const bad of ['yes', 1]) {
    snapRaw.zones = bad; snapRaw.nakedPoc = bad;
  }
  const old = readModeState(raw);
  assert.equal((old.snapshot as unknown as Record<string, unknown>).zones, undefined, 'invalid stored zones switch ignored');
  assert.equal((old.snapshot as unknown as Record<string, unknown>).nakedPoc, undefined, 'invalid stored untouched POC switch ignored');
  const oldLeft = restoreAfterBoot(old, AT_PLUS);
  assert.equal(oldLeft.patch!.runs, undefined, 'old snapshot leaves zones and untouched POC untouched');
  // Mode state validation keeps zonesPoc boolean, default on, and persists it through JSON.
  assert.equal((readModeState({ zonesPoc: 'no' }) as unknown as Record<string, unknown>).zonesPoc, true, 'invalid zonesPoc reads on');
  assert.equal((readModeState({ zonesPoc: false }) as unknown as Record<string, unknown>).zonesPoc, false);
  const stateWithOff = updateModeSettings(defaultModeState(), { zonesPoc: false } as unknown as Parameters<typeof updateModeSettings>[1]);
  const round = readModeState(JSON.parse(JSON.stringify(modeStateToJson(stateWithOff))) as unknown);
  assert.equal((round as unknown as Record<string, unknown>).zonesPoc, false, 'zonesPoc setting round-trips through storage');
});

test('S19 runs are computed once per load and the mode only toggles the switches, never computes runs per frame', () => {
  const runs = new FootprintRuns();
  const step = 5, tfMs = 60_000, t = 1_700_000_000_000, now = t + 5 * tfMs, until = now + 10 * tfMs;
  const marks = new Map<number, BarMarks>([[t, { flags: new Map(), zones: [{ side: 'buy', low: 100, high: 105 }], poc: 100 }]]);
  const candles: [number, number, number, number, number, number][] = [[t, 100, 110, 95, 105, 1]];
  const want = { zones: true, pocs: true };
  const first = runs.get('marks-1', marks, candles, tfMs, step, now, want, until);
  assert.ok(first.length >= 2, 'zones and naked POC runs are produced');
  for (let i = 0; i < 200; i++) assert.equal(runs.get('marks-1', marks, candles, tfMs, step, now, want, until), first, 'same load returns the cached array, not a new computation');
  const disabled = runs.get('marks-1', marks, candles, tfMs, step, now, { zones: false, pocs: false }, until);
  assert.notEqual(disabled, first, 'toggling the switches changes the cache key once');
  assert.equal(disabled.length, 0);
  const modeSrc = readText('src/rtb/mode/footprint-mode.ts') + readText('src/rtb/mode/footprint-mode-runtime.ts');
  assert.ok(!modeSrc.includes('runsOf(') && !modeSrc.includes('new FootprintRuns'), 'the mode never computes runs itself');
  assert.match(readText('src/app/panes/heat-pane.ts'), /#footprintRuns\.get\(/, 'the map reads runs from its cached FootprintRuns');
});

test('timeframe stays in mode and refits; a same-coin market change, replay and Go to stay; tab changes leave', () => {
  assert.equal(modeChangeAction('timeframe', true), 'refit');
  assert.equal(modeChangeAction('timeframe', false), 'stay');
  assert.equal(modeChangeAction('market', true), 'stay', 'another market on the same coin stays in the mode');
  assert.equal(modeChangeAction('market', false), 'stay');
  assert.equal(modeChangeAction('replay', true), 'stay');
  assert.equal(modeChangeAction('goTo', true), 'stay');
  assert.equal(modeChangeAction('bars', true), 'stay');
  assert.deepEqual(modeTabAction('fp', false), { enter: true, leave: false, showMap: true });
  assert.deepEqual(modeTabAction('fp', true), { enter: false, leave: true, showMap: true });
  assert.deepEqual(modeTabAction('map', true), { enter: false, leave: true, showMap: false });
  assert.deepEqual(modeTabAction('map', false), { enter: false, leave: false, showMap: false });
  for (const tab of ['liq', 'flow', 'book', 'candle', 'stats']) {
    assert.deepEqual(modeTabAction(tab, true), { enter: false, leave: true, showMap: false }, `${tab} leaves the mode`);
    assert.deepEqual(modeTabAction(tab, false), { enter: false, leave: false, showMap: false });
  }
  // Refitting keeps the live edge's relative place while following and the centre while static.
  const base = view(1_700_000_000_000, 120), now = 1_700_003_600_000;
  const share = (base.t1 - now) / (base.t1 - base.t0);
  const live = targetView(base, true, now, 4 * 3_600_000);
  assert.equal(live.view.t1 - live.view.t0, 4 * 3_600_000);
  assert.ok(Math.abs((live.view.t1 - now) / (live.view.t1 - live.view.t0) - share) < 1e-9, 'the live edge keeps its share of the span');
  assert.ok(Math.abs(live.liveMargin - 4 * 3_600_000 * share) < 1e-6);
  const staticView = targetView(view(1_700_000_000_000, 120), false, 1_700_004_000_000, 300_000);
  assert.equal((staticView.view.t0 + staticView.view.t1) / 2, 1_700_000_000_000 + 60 * 60_000);
  assert.equal(staticView.view.p0, 100); assert.equal(staticView.view.p1, 120);
  assert.equal(staticView.liveMargin, staticView.view.t1 - 1_700_004_000_000);
});

test('Auto zoom slots stay safely above the readable width for every integer plot width 232..2000 and every DPR', () => {
  const readable = FOOTPRINT_POLICY.sellBuyEnterWidth, tf = 3_600_000;
  for (const dpr of [1, 1.5, 2, 3]) {
    for (let plotW = 232; plotW <= 2000; plotW++) {
      const z = zoomTarget({ plotW, tfMs: tf, setting: 'auto', phonePortrait: true, dpr });
      assert.equal(z.dpr, dpr);
      assert.ok(z.candles >= 1, `at least one candle at ${plotW}px`);
      assert.ok(Math.abs(z.slotPx - plotW / z.candles) < 1e-9);
      assert.ok(Math.abs(z.spanMs - z.candles * tf) < 1e-6, `span matches candles at ${plotW}px`);
      assert.ok(z.slotPx >= readable, `Auto slot ${z.slotPx} shows numbers at ${plotW}px`);
      // DPR never changes the layout in CSS pixels.
      const other = zoomTarget({ plotW, tfMs: tf, setting: 'auto', phonePortrait: false, dpr: dpr === 3 ? 1 : 3 });
      assert.equal(other.candles, z.candles, `DPR independence at ${plotW}px`);
      assert.equal(other.slotPx, z.slotPx);
      assert.equal(other.spanMs, z.spanMs);
    }
  }
  const auto412 = zoomTarget({ plotW: 412, tfMs: tf, setting: 'auto', phonePortrait: true, dpr: 3 });
  assert.ok(auto412.candles > 3 && auto412.candles < 3.5, 'about three candles on a phone portrait');
  assert.ok(auto412.slotPx > readable && auto412.slotPx < readable + 2);
  for (const setting of [2, 3, 5, 8] as const) {
    const z = zoomTarget({ plotW: 412, tfMs: 900_000, setting, phonePortrait: true, dpr: 2 });
    assert.equal(z.candles, setting);
    assert.equal(z.spanMs, setting * 900_000);
    assert.ok(Math.abs(z.slotPx - 412 / setting) < 1e-9);
  }
  const tiny = zoomTarget({ plotW: 100, tfMs: 60_000, setting: 'auto', phonePortrait: false, dpr: 1 });
  assert.equal(tiny.candles, 1, 'narrow Auto keeps one candle');
  assert.ok(tiny.spanMs >= 60_000);
  assert.ok(tiny.slotPx > 0);
});

test('the phone FP tab is always on phone layouts and never on desktop, without changing upstream defaults', () => {
  assert.equal(FOOTPRINT_MODE_TAB, 'fp');
  assert.equal(footprintTabVisible('phone'), true);
  assert.equal(footprintTabVisible('phone-landscape'), true);
  assert.equal(footprintTabVisible('desktop'), false);
  assert.equal(DEFAULT_TAB, 'map');
  // Our tab is not in upstream's tab list or storage: the Map stays first, the lists and shares are untouched.
  assert.ok(!DOCK_TABS.some(tab => (tab.id as string) === FOOTPRINT_MODE_TAB));
  assert.deepEqual(tabsFor({ ...DEFAULT_SHOW, liq: true, script: true, tape: true }), ['map', 'liq', 'flow', 'book', 'script', 'candle']);
  assert.equal(fillsArea('map', 'portrait'), false);
  assert.equal(fillsArea('map', 'landscape'), false);
});

test('nothing the mode does writes any saved store key or layout key; its key lives apart in localStorage', () => {
  const base = readSettings({});
  const snapshot = modeSnapshotOf(base, view(), true, 1_700_000_000_000, PLACE);
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 3_600_000, phonePortrait: true, dpr: 3 });
  const left = leave(entered.state, snapshot.at + 5000);
  for (const patch of [entered.patch!, left.patch!]) {
    assert.ok(Object.keys(patch).every(key => key === 'show' || key === 'barStats' || key === 'footprint' || key === 'runs' || key === 'signals' || key === 'layer' || key === 'liquidations'), `patch keys: ${Object.keys(patch).join(',')}`);
    assert.ok(Object.keys(patch.show).every(key => key === 'footprint' || key === 'stats' || key === 'bubbles'));
    if (patch.barStats) assert.ok(Array.isArray(patch.barStats));
    if (patch.footprint) assert.ok(Object.keys(patch.footprint).every(key => key === 'candlePoc' || key === 'candleValue' || key === 'numberSize'));
    if (patch.runs) assert.ok(Object.keys(patch.runs).every(key => key === 'zones' || key === 'nakedPoc'));
    if (patch.signals) assert.ok(Object.keys(patch.signals).every(key => ['signalExhaustion','signalUnusual','signalOrders','signalPocPath'].includes(key)));
  }
  // Our own state's fields are not LAYOUT_KEYS and not fields of the saved page settings.
  for (const key of Object.keys(defaultModeState())) {
    assert.ok(!(LAYOUT_KEYS as readonly string[]).includes(key), `${key} is not a layout key`);
    assert.equal(Object.prototype.hasOwnProperty.call(base, key), false, `${key} is not a page setting`);
  }
  // Applying the patches to a read settings state changes nothing but show/barStats, and a layout carries only its fields.
  const before = { ...base, show: { ...base.show, footprint: false, stats: false }, barStats: ['vol'] } as AppState;
  const sig = (entered.patch as unknown as Record<string, Record<string, unknown>>).signals!;
  const patchEnter = { ...before, show: { ...before.show, ...entered.patch!.show }, barStats: [...entered.patch!.barStats!], footprint: { ...before.footprint, candlePoc: entered.patch!.footprint!.candlePoc, candleValue: entered.patch!.footprint!.candleValue, zones: (entered.patch as unknown as Record<string, Record<string, unknown>>).runs!.zones as boolean, nakedPoc: (entered.patch as unknown as Record<string, Record<string, unknown>>).runs!.nakedPoc as boolean, numberSize: entered.patch!.footprint!.numberSize === null ? undefined : entered.patch!.footprint!.numberSize, signalExhaustion: sig.signalExhaustion as boolean, signalUnusual: sig.signalUnusual as boolean, signalOrders: sig.signalOrders as boolean, signalPocPath: sig.signalPocPath as boolean } } as AppState;
  const enteredSettings = settingsOf(patchEnter), beforeSettings = settingsOf(before);
  const enteredKeys = (Object.keys(enteredSettings) as (keyof typeof enteredSettings)[]).filter(key => JSON.stringify(enteredSettings[key]) !== JSON.stringify(beforeSettings[key]));
  assert.deepEqual(enteredKeys.sort(), ['barStats', 'footprint', 'show']);
  const back = settingsToApply(settingsOf(before), patchEnter);
  assert.deepEqual(back.show, before.show);
  assert.deepEqual(back.barStats, before.barStats);
  assert.deepEqual([back.footprint.candlePoc, back.footprint.candleValue, back.footprint.zones, back.footprint.nakedPoc], [before.footprint.candlePoc, before.footprint.candleValue, before.footprint.zones, before.footprint.nakedPoc]);
});

test('the pure packs carry every new mode text in all eleven languages, with placeholders and no asterisk in keys', () => {
  const keys = ["Entering switches Trades and Liquidations (the chart marks, not the liquidation levels column) off so they do not cover the numbers. Inside the mode their usual buttons and keys can switch either on; leaving restores what you had, or keeps a switch you left different from the mode's setting, and entering again switches both off.", 'Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Heat behind', 'Candles across', 'Show statistics under the candles', 'Zones and untouched POC in the mode', 'Turn Stacked imbalance zones and Untouched points of control on while in the mode; off turns them off. Leaving restores the zone and point-of-control switches you had.', 'The map fitted to readable footprint candles on both axes, with the statistics under the chart.', 'Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.', "Applying a layout leaves the mode so the layout stands; saving a layout while in the mode records the mode's panels and rows, not those you had outside."];
  const first = packOf(`src/rtb/i18n/${codes[0]!}.json`);
  for (const code of codes) {
    const pack = packOf(`src/rtb/i18n/${code}.json`);
    for (const key of keys) {
      assert.equal(typeof pack[key], 'string', `${code}: ${key}`);
      assert.ok((pack[key] as string).trim().length > 0, `${code}: ${key} empty`);
      assert.notEqual(pack[key], key, `${code}: ${key} left in English`);
    }
    for (const key of Object.keys(pack)) assert.ok(!key.endsWith('*'), `${code}: key ${key} ends with asterisk`);
  }
  const base = Object.keys(first).sort();
  for (const code of codes) assert.deepEqual(Object.keys(packOf(`src/rtb/i18n/${code}.json`)).sort(), base, `${code}: same overlay keys`);
});

test('source hooks are only our marked added lines: panel, main, heat-pane, help, dock untouched', () => {
  const panel = readText('src/app/footprint/panel.ts');
  assert.match(panel, /import \{ footprintModeRows \} from '\.\/mode-panel\.ts'; \/\/ RTB: footprint mode section/);
  assert.match(panel, /\.\.\.footprintModeRows\(\), \/\/ RTB: footprint mode section/);
  const main = readText('src/app/main.ts');
  assert.match(main, /import \{ attachFootprintMode \} from '\.\.\/rtb\/mode\/footprint-mode-ui\.ts'; \/\/ RTB: footprint mode entry and phone tab/);
  assert.match(main, /import \{ resizeBarStatsPaneOnRows, sizeBarStatsPaneAtBoot \} from '\.\.\/rtb\/mode\/footprint-mode-stats\.ts'; \/\/ RTB: footprint mode keeps its Bar stats height/);
  assert.match(main, /attachFootprintMode\(\{ store, dock, heat, layout: arrange, refreshPanel: \(\) => toolbar\.refreshOpenPanel\(\) \}\); \/\/ RTB: footprint mode/);
  assert.equal((main.match(/footprint-mode/g) ?? []).length, 2, 'only the two marked import paths mention the mode modules');
  const heat = readText('src/app/panes/heat-pane.ts');
  assert.match(heat, /setModeView\(v: Bounds, follow: boolean, liveMargin: number\): void \{/);
  assert.match(heat, /\/\/ RTB: footprint mode view and follow hook/);
  const help = readText('src/app/help.ts');
  assert.match(help, /\/\/ RTB: footprint mode help sentence/);
  assert.ok(help.includes("t('Footprint mode (in the Footprint panel, or the FP tab on a phone) zooms the map to readable candles, dims the heatmap behind and shows the statistics under the chart; leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had.')"));
  const dock = readText('src/app/dock.ts');
  assert.ok(!dock.includes('footprint mode') && !dock.includes('footprint-mode'), 'dock.ts is untouched by this task');
});

test('new Greek text keys appear through t() in a src/app file so the page pack scan sees them', () => {
  const src = readText('src/app/footprint/mode-panel.ts') + readText('src/app/help.ts');
  for (const key of ["Entering switches Trades and Liquidations (the chart marks, not the liquidation levels column) off so they do not cover the numbers. Inside the mode their usual buttons and keys can switch either on; leaving restores what you had, or keeps a switch you left different from the mode's setting, and entering again switches both off.", 'Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Leave', 'Heat behind', 'Candles across', 'Show statistics under the candles', 'Zones and untouched POC in the mode', 'Turn Stacked imbalance zones and Untouched points of control on while in the mode; off turns them off. Leaving restores the zone and point-of-control switches you had.', 'The map fitted to readable footprint candles on both axes, with the statistics under the chart.', 'Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.', "Applying a layout leaves the mode so the layout stands; saving a layout while in the mode records the mode's panels and rows, not those you had outside."]) {
    const literal = key.replace(/'/g, "\\'");
    assert.ok(src.includes(`'${literal}'`), `keysInPage sees ${key}`);
  }
});

// ---- price fit (T5/T14): the mode frames the price axis to the candles of the new time window --------------------------------

const PAD_CANDLES = (t0: number, tf: number, rows: [number, number, number, number, number?][]): [number, number, number, number, number, number][] =>
  rows.map(([o, h, l, c], i) => [t0 + i * tf, o, h, l, c, 1]);

test('price fit frames the candles in the target window, padded 15 % each side and ignoring candles outside it', () => {
  const tf = 300_000, at = 1_700_000_000_000;
  const view = { t0: at, t1: at + 4 * tf };
  const candles: [number, number, number, number, number, number][] = [
    [at - 4 * tf, 1, 2, 1, 1, 1],          // before the window: ignored
    [at, 100, 110, 99, 105, 1],            // inside
    [at + tf, 105, 120, 104, 118, 1],      // inside
    [at + 4 * tf, 200, 300, 200, 250, 1],  // after the window: ignored
  ];
  const fit = fitPriceRange({ candles, tfMs: tf, view, plotH: 540, grouping: 'auto' });
  assert.ok(fit);
  const lo = 99, hi = 120, pad = (hi - lo) * PRICE_FIT_PAD;
  assert.ok(Math.abs(fit.p0 - (lo - pad)) < 1e-9, 'lowest low less 15 % of the range');
  assert.ok(Math.abs(fit.p1 - (hi + pad)) < 1e-9, 'highest high plus 15 % of the range');
  assert.equal(PRICE_FIT_PAD, 0.15);
  assert.equal(PRICE_FIT_MIN_GRID_STEPS, 4);
  assert.equal(PRICE_FIT_MIN_ROW_PX, 12);
  // No candle falls in the window: no fit (time only).
  assert.equal(fitPriceRange({ candles, tfMs: tf, view: { t0: at + 20 * tf, t1: at + 24 * tf }, plotH: 540 }), null);
  // Invalid rows never widen the fit.
  assert.equal(fitPriceRange({ candles: [[at, 0, NaN, -1, 0, 0]], tfMs: tf, view, plotH: 540 }), null);
});

test('price fit covers one candle, a gap in the series and a flat candle with a minimum span', () => {
  const tf = 300_000, at = 1_700_000_000_000, view = { t0: at, t1: at + 4 * tf };
  // One candle.
  const one = fitPriceRange({ candles: PAD_CANDLES(at, tf, [[100, 120, 100, 110]]), tfMs: tf, view, plotH: 540 });
  assert.ok(one);
  assert.ok(Math.abs(one.p0 - 97) < 1e-9 && Math.abs(one.p1 - 123) < 1e-9);
  // A gap in the middle: the candles inside the window still set the range (and the gap itself asks nothing).
  const gap = fitPriceRange({ candles: [
    [at - tf, 1, 2, 1, 1, 1],
    [at, 102, 105, 102, 104, 1],
    [at + 3 * tf, 110, 118, 110, 116, 1],
  ], tfMs: tf, view, plotH: 540 });
  assert.ok(gap);
  const gpad = (118 - 102) * 0.15;
  assert.ok(Math.abs(gap.p0 - (102 - gpad)) < 1e-9 && Math.abs(gap.p1 - (118 + gpad)) < 1e-9);
  // A flat candle gets the minimum: Auto uses the fine step and keeps 12 px rows across a 540 px plot (45 rows).
  const fine = 0.02 / 40; // gridStepFor(110) = 0.02, fine = grid / 40
  const flat = fitPriceRange({ candles: PAD_CANDLES(at, tf, [[110, 110, 110, 110]]), tfMs: tf, view, plotH: 540, grouping: 'auto' });
  assert.ok(flat);
  const span = flat.p1 - flat.p0;
  assert.ok(Math.abs(span - 45 * fine) < 1e-9, `flat span ${span} is 45 fine rows ${45 * fine}`);
  assert.ok(Math.abs((flat.p0 + flat.p1) / 2 - 110) < 1e-9, 'centred on the flat price');
  // With a fixed grouping the minimum is capped so rows keep at least 12 px where the range allows:
  // 8 × fine step rows: 4 grid steps (0.08) gives 20 rows of 27 px, not the 12 px cap of 0.18, so the 4 grid steps stand.
  const fixed = fitPriceRange({ candles: PAD_CANDLES(at, tf, [[110, 110, 110, 110]]), tfMs: tf, view, plotH: 540, grouping: 8 });
  assert.ok(fixed);
  assert.ok(Math.abs((fixed.p1 - fixed.p0) - 4 * 0.02) < 1e-9, '4 grid steps ($0.08 at $110)');
  // A fixed grouping whose 12 px cap is smaller than 4 grid steps (1 × fine at $110: cap 540 * 0.0005 / 12 = 0.0225) uses the cap.
  const fineFixed = fitPriceRange({ candles: PAD_CANDLES(at, tf, [[110, 110, 110, 110]]), tfMs: tf, view, plotH: 540, grouping: 1 });
  assert.ok(fineFixed);
  assert.ok(Math.abs((fineFixed.p1 - fineFixed.p0) - 540 * fine / 12) < 1e-9);
});


test('targetView keeps the map liveShare floor under the live candle slot when asked (new phone lanes and margins)', () => {
  const tf = 300_000, at = 1_700_000_000_000 + tf * 0.98, span = tf * 3, share = 1 / 3;
  const current = { t0: at - span, t1: at, p0: 100, p1: 120 };
  const plain = targetView(current, true, at, span, tf, 0);
  const withLanes = targetView(current, true, at, span, tf, share);
  assert.ok(plain.liveMargin < span * share, 'the candle slot alone leaves less than the phone lanes need');
  assert.ok(Math.abs(withLanes.liveMargin - span * share) < 1e-6, 'the lane share floors the margin');
  assert.equal(withLanes.view.t1 - withLanes.view.t0, span, 'the span is unchanged');
  assert.ok(withLanes.view.t0 <= at - tf + 1e-6 || withLanes.view.t1 >= Math.floor(at / tf) * tf + tf - 1e-6);
  assert.deepEqual(targetView(current, true, at, span, tf, 0), plain);
});

test('a saved liquidation layer snapshot is read, taken and restored; the retired Skiron layer is dropped', () => {
  const s = { show: { footprint: false, stats: false }, barStats: ['vol'], layer: 'liquidation' as const };
  const snapshot = modeSnapshotOf(s, view(), false, 1_700_000_000_000, PLACE);
  assert.equal(snapshot.layer, 'liquidation');
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
  assert.equal(entered.patch!.layer, 'liquidity');
  const loaded = readModeState(JSON.parse(JSON.stringify(modeStateToJson(entered.state))));
  assert.equal(loaded.snapshot!.layer, 'liquidation');
  const left = leave(loaded, 1_700_000_001_000);
  assert.equal(left.patch!.layer, 'liquidation');
  // Upstream retired the Skiron heat layer, and older/bad layer strings are dropped.
  const retired = { ...snapshot, layer: 'skiron' };
  assert.equal(readModeState({ active: false, snapshot: retired }).snapshot!.layer, undefined);
  const junk = readModeState({ active: false, snapshot: { ...snapshot, layer: 'nope' } });
  assert.equal(junk.snapshot!.layer, undefined);
});


test('1: one lane or none gives no liveShare floor: targetView equals the plain call on desktop and phone', () => {
  const tf = 300_000, now = 1_700_000_000_000 + tf * 0.57, span = tf * 6;
  const v = { t0: now - span, t1: now, p0: 100, p1: 120 };
  for (const [plotW, compact] of [[800, false], [322, true]] as const) {
    for (const lanes of [0, 1]) {
      const share = modeLaneShare(lanes, liveShare(lanes, plotW, compact));
      assert.equal(share, 0, `${compact ? 'phone' : 'desktop'} ${lanes} lanes: no floor`);
      assert.deepEqual(targetView(v, true, now, span, tf, share), targetView(v, true, now, span, tf), `${compact ? 'phone' : 'desktop'} ${lanes} lanes`);
    }
    assert.ok(modeLaneShare(2, liveShare(2, plotW, compact)) > 0, 'two lanes keep their share');
    assert.ok(modeLaneShare(3, liveShare(3, plotW, compact)) > 0, 'three lanes keep their share');
  }
});


test('C: the page uses the one tested modeLaneShare rule', () => {
  const heat = readText('src/app/panes/heat-pane.ts');
  assert.match(heat, /import \{[^}]*modeLaneShare[^}]*\} from '\.\.\/\.\.\/rtb\/mode\/footprint-mode\.ts';/);
  assert.match(heat, /modeLiveShare\(\): number \{ return modeLaneShare\(this\.#lanesAsked\(this\.store\.state\), this\.#liveShare\(\)\); \}/);
});
