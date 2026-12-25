import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { addItems, countsOf, fileOf, readAny, KINDS, type Items } from '../src/app/my-data.ts';
import { readDoc } from '../src/app/draw/model.ts';
import { readLayouts, settingsToApply } from '../src/app/layouts/layouts.ts';
import { readScripts } from '../src/app/script/records.ts';
import { readCustomThemes } from '../src/app/custom-themes.ts';
import { initialState } from '../src/app/store.ts';

/**
 * Files people saved, each written by the code of its own time (the drawings of October and November 2026 by the page of October and November
 * 2026). What a person saved must open for as long as there is a page, so a file here is never changed and never deleted: a form that changes
 * gets one more file beside them, written by the page as it is on that day.
 */
const text = (name: string): string => readFileSync(`tests/fixtures/files/${name}`, 'utf8'), items = (name: string): Items => { const r = readAny(text(name)); assert.ok('items' in r, name); return r.items; };
const doc = (name: string) => readDoc(JSON.parse(items(name)['hlm-drawings-v1']!))!;

test('every file ever kept is here, and each is read', () => {
  const all = readdirSync('tests/fixtures/files').sort(); assert.deepEqual(all, ['backup-v1.json', 'drawings-v1.json', 'drawings-v2.json', 'drawings-v3.json', 'drawings-v4.json', 'layouts-v1.json', 'scripts-v1.json', 'themes-v1.json', 'traders.txt']);
  const none = { scripts: 0, drawings: 0, layouts: 0, themes: 0, traders: 0 }, want: Record<string, Partial<typeof none>> = { 'backup-v1.json': { scripts: 2, drawings: 9, layouts: 2, themes: 2 }, 'drawings-v1.json': { drawings: 8 }, 'drawings-v2.json': { drawings: 9 }, 'drawings-v3.json': { drawings: 10 }, 'drawings-v4.json': { drawings: 5 }, 'layouts-v1.json': { layouts: 2 }, 'scripts-v1.json': { scripts: 2 }, 'themes-v1.json': { themes: 2 }, 'traders.txt': { traders: 2 } };
  for (const f of all) assert.deepEqual(countsOf(items(f)), { ...none, ...want[f] }, f);
});

test('drawings of October 2026 come back whole: their kinds, points, words and looks', () => {
  const d = doc('drawings-v1.json').coins.BTC!; assert.deepEqual(d.map(x => x.kind), ['level', 'trend', 'zone', 'vline', 'note', 'fib', 'channel']);
  assert.deepEqual([d[0]!.points[0]!.p, d[0]!.text, d[4]!.text, d[5]!.style, d[1]!.extendRight, d[6]!.points.length], [101250.5, 'last week’s low', 'Fed at 18:00', { color: 'amber', width: 2, dashed: true }, true, 3]);
  assert.ok(d.every(x => !x.ruler), 'a line drawn in dollars stays straight in dollars'); assert.equal(doc('drawings-v2.json').coins.BTC!.at(-1)!.kind, 'position'); assert.ok(doc('drawings-v3.json').coins.BTC!.at(-1)!.alertOnce);
  const own = doc('drawings-v4.json').coins; assert.deepEqual(own.BTC!.map(x => x.tool ?? x.kind), ['trend', 'fibo', 'shoulders', 'brush']); assert.deepEqual([own.BTC![0]!.ruler, own.BTC![2]!.text, own.BTC![3]!.points.length, own.SOL!.length], ['growth', 'head and shoulders?', 12, 1]);
});

test('scripts, layouts and themes of their time come back whole', () => {
  const s = readScripts(JSON.parse(items('scripts-v1.json')['hlm-scripts-v1']!)); assert.deepEqual(s.map(x => [x.name, x.place, x.height]), [['Taker flow', 'pane', 140], ['Averages “weekly”', 'map', 110]]); assert.deepEqual(s[0]!.options, { len: 21, color: '#26a69a', scaleMargins: { top: 0.1, bottom: 0 } }); assert.match(s[0]!.source, /^\/\/ dollars bought less sold\nlen = option/);
  const l = readLayouts(JSON.parse(items('layouts-v1.json')['hlm-layouts-v1']!)); assert.deepEqual(l.map(x => x.name), ['Morning', 'Footprint 4h']); const now = settingsToApply(l[1]!.settings, initialState()); assert.deepEqual([now.timeframe, now.show.footprint, now.show.oi, l[1]!.panes.sideW], ['4h', true, false, 420]);
  const c = readCustomThemes(JSON.parse(items('themes-v1.json')['hlm-themes-v1']!)); assert.equal(c.length, 2); assert.equal(c[1]!.colors.accent, '#ff8800');
});

test('each file read into an empty browser and read again adds nothing the second time; what the page writes today it reads', () => {
  for (const f of readdirSync('tests/fixtures/files')) {
    const from = items(f), first = addItems({}, from), again = addItems(first.items, from), n = countsOf(from); assert.deepEqual(first.added, n, f); assert.deepEqual([first.left, KINDS.reduce((s, k) => s + again.added[k], 0)], [0, 0], `${f} twice`); assert.equal(again.same, KINDS.reduce((s, k) => s + n[k], 0));
    for (const k of KINDS) if (n[k]) { const out = readAny(fileOf(k, first.items).text); assert.ok('items' in out, `${f}: ${k}`); assert.equal(countsOf(out.items)[k], n[k]); assert.equal(KINDS.reduce((s, q) => s + addItems(first.items, out.items).added[q], 0), 0, `${k} of ${f} written and read is what it was`); }
  }
});
