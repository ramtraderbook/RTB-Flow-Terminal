import test from 'node:test';
import assert from 'node:assert/strict';
import { MACRO_COINS, MACRO_DEFAULTS, MACRO_KEY, MOST_ON, MOST_PINS, MacroStore, isMacroCoin, readMacroSettings } from '../src/app/macro/state.ts';
import { INDICATORS, NEUTRAL_IDS, indicator, leansOf } from '../src/app/macro/catalog.ts';
import { lampOf } from '../src/app/macro/bar.ts';
import { MACRO_KEYS } from '../src/app/macro/keys.ts';
import { QUICK } from '../src/app/macro/draw.ts';
import { asksForMacro } from '../src/app/macro/switch.ts';
import { TOGETHER } from '../src/app/macro/together.ts';
import { ALIASES } from '../src/app/draw/kit/aliases.ts';
import { ENTRIES, entryOf } from '../src/app/draw/kit/all.ts';
import { SHORTCUTS } from '../src/app/shortcuts.ts';
import { ROWS_ORDER } from '../src/app/bar-fit.ts';

test('nothing saved, or nothing readable, is the defaults; each field stands by itself', () => {
  for (const bad of [null, undefined, 7, 'x', [], {}]) assert.deepEqual(readMacroSettings(bad), MACRO_DEFAULTS);
  const s = readMacroSettings({ grain: 'hour', scale: 'linear', on: ['puell', 7, 'puell', 'NOT AN ID', 'x'.repeat(60)], pins: 'all', by: { thermo: 16, sma200w: -1, realized: 'x', puell: 1e9 }, holders: 'some', tint: 4, stay: true, woke: 'yes', fold: 'top', measure: 'realized', ruler: 'dollars', tray: false, tools: { fib: 'fibext', gann: 5 }, unknown: 1 });
  assert.deepEqual([s.grain, s.scale, s.on, s.pins, s.by, s.holders, s.tint, s.stay, s.woke, s.fold, s.measure, s.ruler, s.tray, s.tools], ['auto', 'linear', ['puell'], MACRO_DEFAULTS.pins, { thermo: 16 }, 'all', 0.75, true, false, 'top', 'realized', 'dollars', false, { fib: 'fibext' }]); assert.ok(!('unknown' in s));
  assert.equal(readMacroSettings({ tint: 0.15 }).tint, 0.15); assert.equal(readMacroSettings({ on: Array.from({ length: 40 }, (_, i) => `id${i}`), pins: Array.from({ length: 40 }, (_, i) => `id${i}`) }).on.length, MOST_ON); assert.equal(readMacroSettings({ pins: Array.from({ length: 40 }, (_, i) => `id${i}`) }).pins.length, MOST_PINS);
  assert.deepEqual(readMacroSettings(JSON.parse(JSON.stringify(s))), s, 'what is written is read as it was');
});
test('a first visit finds the heat map of all signals under the price and the Compass closed; on a phone the price alone; what was saved stands as it was', () => {
  const saved = (raw: string | null): Storage => ({ getItem: () => raw, setItem: () => {} } as unknown as Storage), on = (raw: string | null, small: boolean): string[] => new MacroStore(saved(raw), small).state.on;
  assert.deepEqual(on(null, false), ['sma200w', 'realized', 'together']); assert.deepEqual(on(null, true), ['sma200w', 'realized']); assert.equal(MACRO_DEFAULTS.compass.on, false);
  const own = JSON.stringify({ on: ['puell'], compass: { on: true } }); for (const small of [false, true]) { assert.deepEqual(on(own, small), ['puell']); assert.equal(new MacroStore(saved(own), small).state.compass.on, true); }
  // All that is said about a phone is what is drawn: the rest of its first visit is the same.
  const { on: _, ...rest } = new MacroStore(null, true).state, { on: __, ...all } = MACRO_DEFAULTS; assert.deepEqual(rest, all);
});
test('how tall a strip was pulled is kept by its id, and only where it can be', () => {
  assert.deepEqual(readMacroSettings({ tall: { compass: 0.4, rsiw: 0.02, puell: 2, mvrv: 'x', 'NOT AN ID': 0.3 } }).tall, { compass: 0.4 }); assert.deepEqual(readMacroSettings({ tall: 'x' }).tall, {});
});
test('a change is kept and told once, after all of it is made; a storage that refuses loses nothing on the page', () => {
  const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } as unknown as Storage, s = new MacroStore(storage), heard: string[][] = []; const off = s.subscribe((_, changed) => heard.push([...changed]));
  s.set({ scale: 'linear', tint: 0.5 }); assert.deepEqual(heard, [['scale', 'tint']]); assert.equal(JSON.parse(kept.get(MACRO_KEY)!).tint, 0.5); assert.equal(new MacroStore(storage).state.scale, 'linear'); off(); s.set({ fold: 'low' }); assert.equal(heard.length, 1);
  const full = new MacroStore({ getItem: () => '{broken', setItem: () => { throw new Error('full'); } } as unknown as Storage); assert.deepEqual(full.state, MACRO_DEFAULTS); full.set({ stay: true }); assert.equal(full.state.stay, true); assert.deepEqual(new MacroStore(null).state, MACRO_DEFAULTS);
});
test('the first view names indicators that exist, and every coin of the bar is one with a history', () => {
  for (const id of [...MACRO_DEFAULTS.on, ...MACRO_DEFAULTS.pins, ...NEUTRAL_IDS]) assert.ok(id === TOGETHER || indicator(id), id); assert.equal(new Set(MACRO_COINS).size, 10); assert.ok(isMacroCoin('ZEC') && !isMacroCoin('btc') && !isMacroCoin('HYPE'));
});
test('a lamp lights at the end that says high or low of the price, in the middle where it says neither', () => {
  const at = (place: number, ready = true) => ({ place, early: false, ready }), mvrv = indicator('mvrvz')!, loss = indicator('lossshare')!, calm = INDICATORS.find(i => leansOf(i.id) === 0)!;
  assert.deepEqual([lampOf(mvrv, at(0.97)), lampOf(mvrv, at(0.03)), lampOf(mvrv, at(0.5)), lampOf(mvrv, at(NaN)), lampOf(mvrv, null), lampOf(mvrv, at(0.97, false))], ['high', 'low', 'calm', 'none', 'none', 'none']);
  assert.deepEqual([lampOf(loss, at(0.97)), lampOf(loss, at(0.03))], ['low', 'high'], 'many coins at a loss is a low price'); assert.deepEqual([lampOf(calm, at(0.97)), lampOf(calm, at(0.02))], ['rare', 'rare']);
});
test('a key does one thing: the view’s own letters are none of those both views have', () => {
  const own = MACRO_KEYS.map(k => k.key); assert.equal(new Set(own).size, own.length); const both = SHORTCUTS.filter(s => ['recenter', 'now', 'zoom', 'draw', 'screenshot', 'view'].includes(s.action.kind)).map(s => s.key); assert.ok(both.length >= 5); assert.deepEqual(own.filter(k => both.includes(k)), []);
  for (const id of Object.values(QUICK)) assert.ok(entryOf(id), id); for (const id of Object.keys(ALIASES)) assert.ok(entryOf(id), `${id} is a tool`); assert.deepEqual(ENTRIES.filter(e => !ALIASES[e.id]).map(e => e.id), [], 'every tool has another name to be found by');
});
test('the address says which view, and the switch is the first box of the bar', () => { assert.deepEqual([asksForMacro('?coin=ETH&view=macro'), asksForMacro('?view=live'), asksForMacro('')], [true, false, false]); assert.equal(ROWS_ORDER[0], 'view'); assert.equal(new Set(ROWS_ORDER).size, ROWS_ORDER.length); });
