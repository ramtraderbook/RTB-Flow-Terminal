import test from 'node:test';
import assert from 'node:assert/strict';
import { addItems, besides, changedSince, countsOf, marksOf, readAny, readLastCopy, saysCounts, type Items } from '../src/app/my-data.ts';
import { backedKey, backupFile, collectItems, queueRestore, restoreSaid, takeRestore } from '../src/app/backup.ts';
import { MAX_RUNNING, MAX_SCRIPTS, addScripts, exportFile, readScripts, scriptFileName, withinRunning, type ScriptRecord } from '../src/app/script/records.ts';
import { newDrawing, exportText, type Drawing } from '../src/app/draw/model.ts';

const script = (id: string, more: Partial<ScriptRecord> = {}): ScriptRecord => ({ id, name: id, source: `line(1) // ${id}`, options: {}, on: true, api: 1, height: 110, place: 'pane', ...more }), scripts = (...list: ScriptRecord[]): Items => ({ 'hlm-scripts-v1': JSON.stringify(list) }), of = (items: Items): ScriptRecord[] => readScripts(JSON.parse(items['hlm-scripts-v1'] ?? '[]'));
const line = (id: string, p: number, more: Partial<Drawing> = {}): Drawing => ({ ...newDrawing('level', [{ t: 1.7e12, p }], 1.7e12), id, ...more }), drawings = (coins: Record<string, Drawing[]>): Items => ({ 'hlm-drawings-v1': JSON.stringify({ version: 1, coins }) });
class Box { m = new Map<string, string>(); get length(): number { return this.m.size; } key(i: number): string | null { return [...this.m.keys()][i] ?? null; } getItem(k: string): string | null { return this.m.get(k) ?? null; } setItem(k: string, v: string): void { this.m.set(k, v); } removeItem(k: string): void { this.m.delete(k); } }

test('a script edited since it was saved stays, and the saved one comes in beside it', () => {
  const here = scripts(script('a-000001', { name: 'Flow', source: 'line(2) // edited since' }), script('b-000001')), r = addItems(here, scripts(script('a-000001', { name: 'Flow', source: 'line(1) // as saved' }), script('b-000001'), script('c-000001')));
  assert.deepEqual([r.added.scripts, r.same], [2, 1]); const out = of(r.items); assert.deepEqual(out.map(s => s.name), ['Flow', 'b-000001', 'Flow from the file', 'c-000001']); assert.equal(out[0]!.source, 'line(2) // edited since'); assert.equal(new Set(out.map(s => s.id)).size, 4); assert.notEqual(out[2]!.id, 'a-000001');
  assert.equal(besides('Flow', n => n === 'Flow from the file'), 'Flow from the file 2');
});
test('a page that never kept a script keeps the ones it starts with', () => { const r = addItems({}, scripts(script('x-000001')), () => [script('start-000001')]); assert.deepEqual(of(r.items).map(s => s.id), ['start-000001', 'x-000001']); });
test('two hundred scripts are kept and twenty of them run', () => {
  const many = Array.from({ length: MAX_SCRIPTS + 5 }, (_, i) => script(`s-${String(i).padStart(6, '0')}`)), r = addItems({}, scripts(...many)); assert.deepEqual([MAX_SCRIPTS, MAX_RUNNING], [200, 20]); assert.equal(of(r.items).length, MAX_SCRIPTS); assert.equal(of(r.items).filter(s => s.on).length, MAX_RUNNING);
  const full = many.slice(0, MAX_SCRIPTS), more = addScripts(full, [script('extra-000001'), full[3]!], besides); assert.deepEqual([more.added, more.same, more.skipped], [0, 1, 1]); assert.deepEqual(withinRunning(full.map((s, i) => ({ ...s, on: i % 2 === 0 }))).filter(s => s.on).length, 20);
});
test('a drawing that is here already is not drawn twice; one of another shape with its id comes beside it; a file brings no bell', () => {
  const here = drawings({ BTC: [line('daaaa1', 100, { alert: true }), line('daaaa2', 200)] }), r = addItems(here, drawings({ BTC: [line('daaaa1', 100), line('daaaa2', 250, { alert: true })], ETH: [line('daaaa3', 3000)] })), coins = JSON.parse(r.items['hlm-drawings-v1']!).coins as Record<string, Drawing[]>;
  assert.deepEqual([r.added.drawings, r.same], [2, 1]); assert.deepEqual(coins.BTC!.map(d => [d.points[0]!.p, d.alert]), [[100, true], [200, false], [250, false]]); assert.equal(new Set(coins.BTC!.map(d => d.id)).size, 3); assert.equal(coins.ETH!.length, 1);
});
test('settings stay the ones in use, and a whole backup is told from a part', () => {
  const whole = readAny(backupFile({ 'hlm-app-v2': '{"theme":"dark"}', ...scripts(script('n-000001')) }, 1.8e12)); assert.ok('items' in whole && whole.whole && whole.savedAt === 1.8e12); const r = addItems({ 'hlm-app-v2': '{"theme":"light"}' }, whole.items); assert.equal(r.items['hlm-app-v2'], '{"theme":"light"}'); assert.equal(r.added.scripts, 1);
  const part = readAny(exportFile([script('n-000001')])); assert.ok('items' in part && !part.whole && !of(part.items)[0]!.on, 'a script from a file is off until it is switched on');
});
test('what is no file of this page is refused, and a newer one is not half read', () => {
  assert.deepEqual([readAny(''), readAny('hello'), readAny('{"a":1}'), readAny('[1,2]'), readAny('{broken')], [{ error: 'empty' }, { error: 'unknown' }, { error: 'unknown' }, { error: 'unknown' }, { error: 'unknown' }]);
  assert.deepEqual([readAny(JSON.stringify({ format: 'liquiditymapperfast-backup', version: 9, items: {} })), readAny(JSON.stringify({ format: 'liquiditymapperfast-drawings', version: 99, coins: {} })), readAny(JSON.stringify({ format: 'liquiditymapperfast-scripts', version: 9, scripts: [] }))], [{ error: 'newer' }, { error: 'newer' }, { error: 'newer' }]);
  assert.deepEqual(readAny(exportText({ version: 1, coins: {} })), { error: 'empty' }); const two = readAny('0xABCDEFabcdef0000000000000000000000000001 and 0xabcdefabcdef0000000000000000000000000001'); assert.ok('items' in two && countsOf(two.items).traders === 1, 'one address written two ways is one trader');
});
test('the last copy knows what has changed since, and is this browser’s own', () => {
  const a = { ...scripts(script('a-000001')), ...drawings({ BTC: [line('daaaa1', 100)] }) }, last = readLastCopy(JSON.stringify({ at: 1.8e12, marks: marksOf(a) }))!; assert.deepEqual(changedSince(last, a), []); assert.deepEqual(changedSince(last, { ...a, ...drawings({ BTC: [] }) }), ['drawings']); assert.deepEqual(changedSince(last, { ...a, 'hlm-layouts-v1': '[]' }), ['layouts']);
  assert.equal(backedKey('hlm-last-copy'), false); assert.equal(readLastCopy('{"at":"x"}'), null); assert.equal(readLastCopy(null), null);
});
test('what is added is said once after the page has started again', () => {
  const local = new Box(), session = new Box(); local.setItem('hlm-app-v2', '{}'); const next = addItems(collectItems(local), scripts(script('n-000001'))); assert.ok(queueRestore(session, backupFile(next.items, 1.8e12), 'Added: 1 script.')); assert.ok(takeRestore(local, session)); assert.equal(of({ 'hlm-scripts-v1': local.getItem('hlm-scripts-v1')! }).length, 1); assert.equal(local.getItem('hlm-app-v2'), '{}');
  assert.equal(restoreSaid(session), 'Added: 1 script.'); assert.equal(restoreSaid(session), '');
});
test('counts are said in words and a file of one script is named after it', () => { assert.deepEqual(saysCounts({ scripts: 1, drawings: 12, traders: 2 }), ['1 script', '12 drawings', '2 favourite traders']); assert.equal(scriptFileName({ name: 'Ünïcode flow!' }), 'liquiditymapperfast-script-unicode-flow.json'); });
