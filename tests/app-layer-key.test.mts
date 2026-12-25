import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LAYER_NAMES, liqMapHere } from '../src/app/liq-map.ts';
import { Store, initialState } from '../src/app/store.ts';
import { besideKey, momentCentre, timeAxis } from '../src/app/time-axis.ts';

// Karl, 2026-12-23: "a single button that allows people to switch between the normal heat map and the liquidation heat map", on a phone's map.
const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'), styles = fs.readFileSync('src/app/styles.css', 'utf8'), themes = fs.readFileSync('src/app/chrome/overlays.css', 'utf8');
const PHONE = 'html:is([data-layout^="phone"], [data-bar="compact"]) .pane.heat';

test('the key is there where the page has a liquidation heat map: for BTC, with the levels\' service', () => {
  assert.equal(liqMapHere('BTC', true), true);
  assert.equal(liqMapHere('ETH', true), false, 'no liquidation levels on another coin');
  assert.equal(liqMapHere('BTC', false), false, 'nor on a page without their service');
  assert.match(heat, /class: 'map-heat-keys', role: 'group', ariaLabel: t\('Layer'\), tip: layerTip\(\), hidden: !liqMapHere\(\) \}/);
  // The Heatmap deck and Settings offer the same choice, and none where there is one map.
  assert.match(toolbar, /if \(AVAILABLE_LAYERS\.includes\(id\) && \(id !== 'liquidation' \|\| liqMapHere\(\)\)\) \{/);
  assert.match(toolbar, /this\.#layer\.hidden = this\.#layer\.children\.length <= 1;/);
});

test('it is one key in two halves that names both maps, as the Heatmap deck does; the map drawn is lit, whoever chose it (Karl, 2026-12-23)', () => {
  assert.deepEqual(LAYER_NAMES.map(([id]) => id), ['liquidity', 'liquidation']);
  assert.match(heat, /\.\.\.LAYER_NAMES\.map\(\(\[id, textContent\]\) => \{\n\s*const half = el\('button', \{ type: 'button', class: 'map-heat-phone', textContent, onclick: \(\) => this\.store\.set\(\{ layer: id \}\) \}\);/);
  assert.match(toolbar, /for \(const \[id, label\] of LAYER_NAMES\) \{/);
  assert.match(heat, /half\.dataset\.state = on \? 'on' : 'off'; half\.setAttribute\('aria-pressed', String\(on\)\);/);
  assert.match(heat, /\n    this\.#syncLayerKey\(state\);\n/, 'with every frame, so a choice made in Settings lights it too');
});

test('Liquidations chosen on BTC never opens another coin on a map without heat; the choice waits for BTC (Karl, 2026-12-23)', async () => {
  const kept: Record<string, string> = {}, g = globalThis as Record<string, unknown>, was = Object.getOwnPropertyDescriptor(g, 'window');
  Object.defineProperty(g, 'window', { value: { localStorage: { setItem: (k: string, v: string) => { kept[k] = v; }, getItem: () => null } }, configurable: true, writable: true });
  const settled = async (): Promise<string> => { await Promise.resolve(); await Promise.resolve(); return (JSON.parse(kept['hlm-app-v2'] ?? '{}') as { layer: string }).layer; };
  try {
    const eth = new Store({ ...initialState(), layer: 'liquidation' }, false);
    assert.equal(eth.state.layer, 'liquidity', 'the order book\'s heat map');
    eth.set({ timeframe: '5m' });
    assert.equal(await settled(), 'liquidation', 'what BTC opens with');
    // A layout, a backup or a page of the guide can ask for either: this page's map stays, and the wish is BTC's.
    eth.set({ layer: 'liquidity' }); assert.equal(eth.state.layer, 'liquidity'); assert.equal(await settled(), 'liquidity');
    eth.set({ layer: 'liquidation' }); assert.equal(eth.state.layer, 'liquidity'); assert.equal(await settled(), 'liquidation');
    const btc = new Store({ ...initialState(), layer: 'liquidation' }, true);
    assert.equal(btc.state.layer, 'liquidation');
    btc.set({ layer: 'liquidity' }); assert.equal(btc.state.layer, 'liquidity'); assert.equal(await settled(), 'liquidity');
  } finally { if (was) Object.defineProperty(g, 'window', was); else delete g.window; }
  assert.match(fs.readFileSync('src/app/main.ts', 'utf8'), /new Store\(forCoin\(initialState\(\), choice\.coin, choice\.from\), liqMapHere\(\)\);/);
});

test('it stands wherever a phone\'s Draw key does, gives its place to the drawing strip, and every theme dresses the two alike', () => {
  assert.ok(styles.includes('.pane.heat :is(.map-draw-phone, .map-heat-keys) { display: none; }'), 'away on the computer, whose Heatmap deck has Layer');
  assert.ok(styles.includes(`${PHONE} .map-draw-phone { display: inline-flex;`) && styles.includes(`${PHONE} .map-heat-keys { display: inline-flex;`));
  assert.ok(styles.includes(`${PHONE}:has(> :is(.draw-rail, .draw-editor).phone:not([hidden])) .map-heat-keys,\n${PHONE} .map-heat-keys[hidden] { display: none; }`));
  assert.ok(styles.includes(`${PHONE} .map-heat-phone[data-state="on"] {`), 'the lit half, where a theme has no rule of its own');
  const dressed = themes.split('\n').filter(line => line.includes('.map-draw-phone'));
  assert.ok(dressed.length >= 20, `${dressed.length} rules`);
  for (const line of dressed) assert.ok(line.includes('.map-draw-phone, .map-heat-phone'), line);
});

test('it stands on the time row, not on the chart: no label under it, and where little of the row is left the labels come closer together', () => {
  assert.deepEqual(besideKey(0, 276), {}, 'no key: the row as it was');
  assert.deepEqual(besideKey(115, 276), { from: 123, minPx: 52 }, 'a phone held upright');
  assert.deepEqual(besideKey(115, 464), { from: 123 }, 'held sideways: enough of the row is left');
  const measure = (text: string): number => text.length * 5.5, t1 = Date.UTC(2026, 11, 23, 14), t0 = t1 - 110 * 3_600_000;
  const alone = timeAxis(t0, t1, 276, measure), beside = timeAxis(t0, t1, 276, measure, besideKey(115, 276));
  assert.ok(alone.labels.some(l => l.x - measure(l.text) / 2 < 123), 'without the key a label stands where it would be');
  assert.ok(beside.labels.length >= 2, beside.labels.map(l => l.text).join(' | '));
  for (const l of beside.labels) assert.ok(l.x - measure(l.text) / 2 >= 123, `${l.text} at ${l.x}`);
  assert.ok(alone.ticks.every(at => beside.ticks.includes(at)), 'the lines of the panes under the map still fall on the map\'s');
  // The crosshair's moment, a box 80 px wide: under its line, and beside the key where the finger is over it.
  assert.deepEqual([10, 60, 200, 270].map(x => momentCentre(x, 276, 115)), [159, 159, 200, 236]);
  assert.deepEqual([10, 60, 200, 270].map(x => momentCentre(x, 276)), [40, 60, 200, 236], 'no key: as it was');
  assert.match(heat, /timeAxis\(v\.t0, v\.t1, pw, text => ctx\.measureText\(text\)\.width, besideKey\(this\.#layerKeyEnd, pw\)\)/);
});

test('what else stands at the map\'s foot keeps clear of it: the history\'s lock, the comparison\'s names, the script tables, Replay\'s bar, and Live on the narrowest phones', () => {
  assert.match(heat, /top = `\$\{Math\.round\(ph - size\.h - 10 - this\.#footLift\)\}px`/);
  assert.match(heat, /\(this\.#liqLockAt === null \? 10 : 36\) - this\.#footLift\)\}px`/);
  assert.match(heat, /if \(this\.#layerKeyEnd\) taken\.push\(/);
  assert.ok(styles.includes(`${PHONE}:has(> .map-heat-keys:not([hidden])) .replay-bar { bottom: 44px; }`));
  assert.match(styles, /@media \(max-width: 340px\) \{ html\[data-layout="phone"\] \.pane\.heat:has\(> \.map-heat-keys:not\(\[hidden\]\)\) \.map-live \{ bottom: var\(--draw-foot, 44px\); \} \}/);
});
