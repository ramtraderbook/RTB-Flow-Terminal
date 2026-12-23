import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LANGUAGES } from '../src/app/i18n.ts';
import { DEFAULT_SHOW, LAYOUT_KEYS, readSettings, type AppState } from '../src/app/store.ts';
import { DEFAULT_TAB, DOCK_TABS, fillsArea, tabsFor } from '../src/app/dock.ts';
import { FOOTPRINT_POLICY } from '../src/app/panes/footprint.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import { settingsOf, settingsToApply } from '../src/app/layouts/layouts.ts';
import {
  DEFAULT_MODE_ROWS, FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_TAB, HEAT_FACTORS,
  defaultModeState, enter, footprintTabVisible, heatFactor, leave, modeChangeAction, modeSnapshotOf,
  modeStateToJson, modeTabAction, readModeState, rememberModeRows, restoreAfterBoot, sameSnapshotPlace, targetView,
  updateModeSettings, zoomTarget, type FootprintModeState,
} from '../src/rtb/mode/footprint-mode.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const readText = (file: string): string => fs.readFileSync(file, 'utf8');
const packOf = (file: string): Record<string, unknown> => JSON.parse(readText(file)) as Record<string, unknown>;

const view = (t0 = 1_700_000_000_000, minutes = 60) => ({ t0, t1: t0 + minutes * 60_000, p0: 100, p1: 120 });
const PLACE = { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' } as const;
const stateWith = (patch: Partial<{ footprint: boolean; stats: boolean; barStats: string[]; view: ReturnType<typeof view>; follow: boolean; at: number; coin: string; marketId: string }> = {}): { snapshot: ReturnType<typeof modeSnapshotOf>; state: { show: { footprint: boolean; stats: boolean }; barStats: string[] } } => {
  const s = { show: { footprint: patch.footprint ?? false, stats: patch.stats ?? false }, barStats: [...(patch.barStats ?? ['vol', 'oi'])] };
  return { snapshot: modeSnapshotOf(s, patch.view ?? view(), patch.follow ?? false, patch.at ?? 1_700_000_000_000, { coin: patch.coin ?? PLACE.coin, marketId: patch.marketId ?? PLACE.marketId }), state: s };
};

test('defaults: inside off, rows delta/CVD/volume, faint heat (0.25), Auto candles, statistics on', () => {
  const d = defaultModeState();
  assert.deepEqual(d, { heatBehind: 'faint', candles: 'auto', showStats: true, rows: [...DEFAULT_MODE_ROWS], active: false, snapshot: null });
  assert.deepEqual([...DEFAULT_MODE_ROWS], ['delta', 'cvd', 'vol']);
  assert.equal(HEAT_FACTORS.off, 0);
  assert.equal(HEAT_FACTORS.faint, 0.25);
  assert.equal(HEAT_FACTORS.normal, 1);
  assert.equal(heatFactor(d), 0.25);
  assert.equal(heatFactor({ ...d, heatBehind: 'off' }), 0);
  assert.equal(heatFactor({ ...d, heatBehind: 'normal' }), 1);
  assert.notEqual(FOOTPRINT_MODE_KEY, 'hlm-app-v2');
  assert.notEqual(FOOTPRINT_MODE_KEY, 'hlm-dock-tab-v4');
});

test('the stored mode state is validated field by field and never keeps a broken snapshot active', () => {
  assert.deepEqual(readModeState(undefined), defaultModeState());
  assert.deepEqual(readModeState('nonsense'), defaultModeState());
  assert.deepEqual(readModeState({ heatBehind: 'solid', candles: 7, showStats: 'yes', rows: [1, 'vol', 'vol', 'delta'], active: 'yes', snapshot: { nope: true } }), {
    heatBehind: 'faint', candles: 'auto', showStats: true, rows: ['vol', 'vol', 'delta'], active: false, snapshot: null,
  });
  const snap = stateWith({ footprint: true, stats: false, barStats: ['delta', 'cvd'], follow: true }).snapshot;
  for (const heatBehind of ['off', 'faint', 'normal'] as const) assert.equal(readModeState({ heatBehind }).heatBehind, heatBehind);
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
    let state: FootprintModeState = { ...defaultModeState(), heatBehind: (['off', 'faint', 'normal'] as const)[Math.floor(rand() * 3)]!, candles: (['auto', 2, 3, 5, 8] as const)[Math.floor(rand() * 5)]!, showStats: rand() < 0.8, rows: Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ROW_IDS[Math.floor(rand() * ROW_IDS.length)]!) };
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
    assert.equal(entered.heatFactor, HEAT_FACTORS[state.heatBehind]);
    const now = at + Math.floor(rand() * 10 * 3_600_000);
    const left = leave(entered.state, now);
    assert.ok(left.patch && left.view);
    assert.deepEqual(left.patch.show, { footprint, stats });
    assert.deepEqual(left.patch.barStats, barStats);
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
  assert.equal(updateModeSettings(defaultModeState(), { heatBehind: 'normal', candles: 'auto' }).heatBehind, 'normal');
  const { snapshot } = stateWith({ footprint: true, stats: false, barStats: ['oi'] });
  const entered = enter(s, snapshot, { plotW: 915, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  assert.deepEqual(entered.patch!.show, { footprint: true });
  assert.equal(entered.patch!.barStats, undefined);
  const left = leave(entered.state, snapshot.at + 1000);
  assert.deepEqual(left.patch, { show: { footprint: true, stats: false }, barStats: ['oi'] });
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
  assert.deepEqual(restored.patch, { show: { footprint: true, stats: true }, barStats: ['vol', 'delta'] });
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
  assert.deepEqual(restored.patch, { show: { footprint: false, stats: false }, barStats: ['vol', 'oi'] }, 'its switches and rows still restore');
  assert.equal(restored.state.active, false);
});

test('timeframe stays in mode and refits; coin change leaves; replay and Go to stay; tab changes leave', () => {
  assert.equal(modeChangeAction('timeframe', true), 'refit');
  assert.equal(modeChangeAction('timeframe', false), 'stay');
  assert.equal(modeChangeAction('market', true), 'leave');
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

test('the zoom target reads FOOTPRINT_POLICY, fits at least two candles and is independent of DPR', () => {
  const tf = 3_600_000;
  const readable = FOOTPRINT_POLICY.sellBuyEnterWidth;
  for (const dpr of [1, 1.5, 2, 3]) {
    for (const plotW of [232, 412, 915, 1500]) {
      const z = zoomTarget({ plotW, tfMs: tf, setting: 'auto', phonePortrait: false, dpr });
      assert.equal(z.dpr, dpr);
      assert.ok(z.candles >= 2, `at least two candles at ${plotW}px`);
      assert.ok(z.slotPx <= plotW / 2 + 1e-9, `slot ${z.slotPx} never wider than half a ${plotW}px plot`);
      assert.ok(z.spanMs >= 2 * tf - 1e-9);
      assert.equal(z.spanMs, tf * z.candles);
      assert.ok(Math.abs(z.slotPx - plotW / z.candles) < 1e-9);
      assert.equal(zoomTarget({ plotW, tfMs: tf, setting: 'auto', phonePortrait: true, dpr }).slotPx, z.slotPx, 'phone portrait shares the readable-width rule');
    }
  }
  const auto232 = zoomTarget({ plotW: 232, tfMs: tf, setting: 'auto', phonePortrait: true, dpr: 3 });
  assert.equal(auto232.candles, 2, '232 px: clamped to two candles');
  assert.ok(Math.abs(auto232.slotPx - 116) < 1e-9);
  const auto412 = zoomTarget({ plotW: 412, tfMs: tf, setting: 'auto', phonePortrait: true, dpr: 3 });
  assert.ok(Math.abs(auto412.slotPx - readable) < 1e-9);
  assert.ok(auto412.candles > 3 && auto412.candles < 3.6, 'about three candles on a phone portrait');
  const auto915 = zoomTarget({ plotW: 915, tfMs: tf, setting: 'auto', phonePortrait: false, dpr: 1 });
  assert.ok(Math.abs(auto915.slotPx - readable) < 1e-9);
  assert.ok(Math.abs(auto915.candles - 915 / readable) < 1e-9);
  const auto1500 = zoomTarget({ plotW: 1500, tfMs: tf, setting: 'auto', phonePortrait: false, dpr: 2 });
  assert.ok(Math.abs(auto1500.slotPx - readable) < 1e-9);
  for (const setting of [2, 3, 5, 8] as const) {
    const z = zoomTarget({ plotW: 412, tfMs: 900_000, setting, phonePortrait: true, dpr: 2 });
    assert.equal(z.candles, setting);
    assert.equal(z.spanMs, setting * 900_000);
    assert.ok(Math.abs(z.slotPx - 412 / setting) < 1e-9);
  }
  // The map's own time limits clamp the span.
  const tiny = zoomTarget({ plotW: 100, tfMs: 60_000, setting: 'auto', phonePortrait: false, dpr: 1 });
  assert.ok(tiny.spanMs >= 120_000);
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
    assert.ok(Object.keys(patch).every(key => key === 'show' || key === 'barStats'), `patch keys: ${Object.keys(patch).join(',')}`);
    assert.ok(Object.keys(patch.show).every(key => key === 'footprint' || key === 'stats'));
    if (patch.barStats) assert.ok(Array.isArray(patch.barStats));
  }
  // Our own state's fields are not LAYOUT_KEYS and not fields of the saved page settings.
  for (const key of Object.keys(defaultModeState())) {
    assert.ok(!(LAYOUT_KEYS as readonly string[]).includes(key), `${key} is not a layout key`);
    assert.equal(Object.prototype.hasOwnProperty.call(base, key), false, `${key} is not a page setting`);
  }
  // Applying the patches to a read settings state changes nothing but show/barStats, and a layout carries only its fields.
  const before = { ...base, show: { ...base.show, footprint: false, stats: false }, barStats: ['vol'] } as AppState;
  const patchEnter = { ...before, show: { ...before.show, ...entered.patch!.show }, barStats: [...entered.patch!.barStats!] } as AppState;
  const enteredSettings = settingsOf(patchEnter), beforeSettings = settingsOf(before);
  const enteredKeys = (Object.keys(enteredSettings) as (keyof typeof enteredSettings)[]).filter(key => JSON.stringify(enteredSettings[key]) !== JSON.stringify(beforeSettings[key]));
  assert.deepEqual(enteredKeys.sort(), ['barStats', 'show']);
  const back = settingsToApply(settingsOf(before), patchEnter);
  assert.deepEqual(back.show, before.show);
  assert.deepEqual(back.barStats, before.barStats);
  // The source names no store.set of another key in our module.
  const runtime = readText('src/rtb/mode/footprint-mode-runtime.ts') + readText('src/rtb/mode/footprint-mode.ts');
  const sets = [...runtime.matchAll(/store\.set\(/g)].length;
  assert.ok(sets <= 2, `store.set only through the patch helper (${sets})`);
});

test('the pure packs carry every new mode text in all eleven languages, with placeholders and no asterisk in keys', () => {
  const keys = ['Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Leave', 'Heat behind', 'Candles across', 'Show statistics under the candles', 'The map zoomed for readable footprint candles, with the statistics under the chart.', 'Zoom stays free in the mode. Leaving restores the zoom, the heatmap, the Footprint switch and the Bar stats rows you had.'];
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
  assert.match(main, /attachFootprintMode\(\{ store, dock, heat, refreshPanel: \(\) => toolbar\.refreshOpenPanel\(\) \}\); \/\/ RTB: footprint mode/);
  assert.equal((main.match(/footprint-mode/g) ?? []).length, 1, 'only the import path mentions the module');
  const heat = readText('src/app/panes/heat-pane.ts');
  assert.match(heat, /setModeView\(v: Bounds, follow: boolean, liveMargin: number\): void \{/);
  assert.match(heat, /\/\/ RTB: footprint mode view and follow hook/);
  const help = readText('src/app/help.ts');
  assert.match(help, /\/\/ RTB: footprint mode help sentence/);
  assert.ok(help.includes("t('Footprint mode (in the Footprint panel, or the FP tab on a phone) zooms the map to readable candles, dims the heatmap behind and shows the statistics under the chart; leaving restores the zoom, heatmap, Footprint switch and Bar stats rows you had.')"));
  const dock = readText('src/app/dock.ts');
  assert.ok(!dock.includes('footprint mode') && !dock.includes('footprint-mode'), 'dock.ts is untouched by this task');
  const runtime = readText('src/rtb/mode/footprint-mode-runtime.ts');
  assert.ok(!runtime.includes('localStorage.setItem(\'hlm-app'), 'never writes the page settings storage');
  assert.ok(!runtime.includes('hlm-layout'), 'never writes a layout');
});

test('new Greek text keys appear through t() in a src/app file so the page pack scan sees them', () => {
  const src = readText('src/app/footprint/mode-panel.ts') + readText('src/app/help.ts');
  for (const key of ['Footprint mode', 'Enter footprint mode', 'Leave footprint mode', 'Leave', 'Heat behind', 'Candles across', 'Show statistics under the candles', 'The map zoomed for readable footprint candles, with the statistics under the chart.', 'Zoom stays free in the mode. Leaving restores the zoom, the heatmap, the Footprint switch and the Bar stats rows you had.']) {
    assert.ok(src.includes(`'${key}'`), `keysInPage sees ${key}`);
  }
});
