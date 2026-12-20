import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner, runScript, tableNumber } from '../src/app/script/lang/engine.ts';
import { analyze } from '../src/app/script/lang/analysis.ts';
import type { BarInputs } from '../src/app/script/inputs.ts';
import { MAX_TABLE_ROWS, MAX_TABLE_VALUES, TABLE_PLACES, TABLE_TEXT, type ScriptResult, type ScriptTable, type TablePlace } from '../src/app/script/protocol.ts';
import { SCRIPT_API, exportFile, importText, readScript } from '../src/app/script/records.ts';
import { examples } from '../src/app/script/examples.ts';
import { sourcesWith } from '../src/app/script/lang/analysis.ts';
import { inPane, layoutTable, wholeHeight, type TableAsk, type TableLayout } from '../src/app/script/table.ts';
import { SCALE_MAX, SCALE_MIN, gripOf, movedBox, pinnedAt, pulledScale, readSpot, restBox, settle, shareOut, spotAt, spotNow, tableAt, tableRoom } from '../src/app/script/table-place.ts';

const MIN = 60_000;
function candles(closes: readonly number[], forming = false): BarInputs {
  const n = closes.length, close = Float64Array.from(closes);
  return {
    tf: MIN, time: Float64Array.from({ length: n }, (_, i) => i * MIN), open: close.slice(), high: close.map(c => c + 1), low: close.map(c => c - 1), close, volume: new Float64Array(n).fill(1),
    sources: { '': { vbuy: new Float64Array(n).fill(10), vsell: new Float64Array(n).fill(5), lbuy: new Float64Array(n), lsell: new Float64Array(n), markets: 1 } }, forming,
  };
}
const ok = (r: ScriptResult): Extract<ScriptResult, { ok: true }> => { assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.error)); return r; };
const tableOf = (src: string, inputs = candles([1, 2, 3])): ScriptTable => { const r = ok(runScript('t', src, {}, inputs)); assert.ok(r.table, 'a table'); return r.table; };
const words = (t: ScriptTable): string[] => t.rows.map(r => r.map(c => c.text).join(' | '));

test('a table is what the newest candle writes: one row a call, in the order they run, and nothing from the candles before', () => {
  const t = tableOf('n = n + 1\ntable.columns("Long", "Short")\ntable.row("Candle", n, $price.close)\nfor (var i = 0; i < 2; i++) table.row("Same name", i)\nif (renderer.length == 2) table.row("Only then", 1)');
  assert.deepEqual(t.columns, ['Long', 'Short']);
  assert.deepEqual(words(t), ['Candle | 3 | 3', 'Same name | 0', 'Same name | 1']);
});

test('a cell is a number, a text, nothing, or a value with its colour', () => {
  const t = tableOf('table.row("a", 1234.5, "+4.0 R", NaN, null, {value: 2, color: theme.up}, {value: "x", color: "no such colour"})\ntable.row({value: "b", color: "red"}, true, Infinity, {colour: 3})\ntable.row("Heading")');
  assert.deepEqual(words(t), ['a | 1,234.5 | +4.0 R | – | – | 2 | x', 'b | true | – | –', 'Heading']);
  assert.ok(t.rows[0]![5]!.color); assert.equal(t.rows[0]![6]!.color, undefined, 'a colour that does not read is the page\'s'); assert.equal(t.rows[1]![0]!.color, 'rgb(255, 0, 0)');
});

test('a number is written so it reads: grouped, two decimals at most, millions short, three figures under one', () => {
  const say: [number, string][] = [[0, '0'], [-0, '0'], [6, '6'], [58.4, '58.4'], [58.456, '58.46'], [1250, '1,250'], [105432.5, '105,432.5'], [-42849.3, '−42,849.3'], [999_999.99, '999,999.99'], [1_250_000, '1.25M'], [-9_100_000, '−9.1M'], [2.5e9, '2.5B'], [3e12, '3T'], [0.075, '0.075'], [0.0042345, '0.00423'], [0.9999999, '1'], [NaN, '–'], [-Infinity, '–']];
  for (const [v, s] of say) assert.equal(tableNumber(v), s, String(v));
});

test('a live update writes the table again without running the closed candles again', () => {
  const run = createRunner('t', 'if ($price.close > 2) won = won + 1\ntable.row("Won", won)\nif ($price.close > 5) table.row("High")', {});
  assert.deepEqual(words(ok(run.run(candles([1, 3, 4, 6], true))).table!), ['Won | 3', 'High']);
  const again = ok(run.run(candles([1, 3, 4, 1], true)));
  assert.equal(run.startedAt, 3, 'only the candle under way ran');
  assert.deepEqual(words(again.table!), ['Won | 2'], 'a row it does not reach any more is gone');
});

test('the table is cut at its limits and says so; a text is cut in its cell', () => {
  const r = ok(runScript('t', `for (var i = 0; i < ${MAX_TABLE_ROWS + 5}; i++) table.row("r" + i, 1)`, {}, candles([1])));
  assert.equal(r.table!.rows.length, MAX_TABLE_ROWS); assert.deepEqual(r.warnings.map(w => w.code), ['table-cut']);
  const wide = ok(runScript('t', `table.row("r", ${Array.from({ length: MAX_TABLE_VALUES + 1 }, (_, k) => k).join(', ')})`, {}, candles([1])));
  assert.equal(wide.table!.rows[0]!.length, MAX_TABLE_VALUES + 1); assert.deepEqual(wide.warnings.map(w => w.code), ['table-cut']);
  assert.equal(tableOf('table.row("x".padStart(200), "two\\nlines")').rows[0]![0]!.text.length, 1, 'spaces are trimmed');
  assert.equal(tableOf('table.row("x".padStart(200, "y"), "two\\nlines")').rows[0]![0]!.text.length, TABLE_TEXT);
  assert.equal(tableOf('table.row("x", "two\\nlines")').rows[0]![1]!.text, 'two lines');
});

test('a colour or a corner asked of the table by name is said and does not stop the script', () => {
  const r = ok(runScript('t', 'table.row("a", 1, corner="top-right", color=red)', {}, candles([1])));
  assert.deepEqual(r.warnings, [{ code: 'table-argument', detail: 'corner' }, { code: 'table-argument', detail: 'color' }]);
  assert.deepEqual(words(r.table!), ['a | 1']);
  assert.deepEqual(analyze('table.width = 3').warnings, [{ code: 'unsupported-member', detail: 'table.width' }]);
});

test('table.place: where the table starts and how large, however it is written, from an option too; what names no place is said', () => {
  const asked = (line: string, options = {}): (string | undefined)[] => { const x = ok(runScript('t', `${line}\ntable.row("a", 1)`, options, candles([1, 2]))); return [x.table!.place, x.table!.size, ...x.warnings.map(w => `${w.code}:${w.detail ?? ''}`)]; };
  assert.deepEqual(asked(''), [undefined, undefined]);
  assert.deepEqual(asked('table.place("top right", size="large")'), ['top right', 'large']);
  for (const said of ['top_right', 'Top-Right', 'right top', ' TOP  RIGHT ']) assert.deepEqual(asked(`table.place("${said}")`), ['top right', undefined], said);
  for (const said of ['bottom_center', 'bottom centre', 'bottom middle']) assert.deepEqual(asked(`table.place("${said}")`), ['bottom middle', undefined], said);
  assert.deepEqual(asked('table.place(size="huge")'), [undefined, 'huge']);
  assert.deepEqual(asked('where = option(default="bottom left", type=text)\ntable.place(where)', { where: 'top middle' }), ['top middle', undefined]);
  assert.deepEqual(asked('table.place("nowhere", size="large")'), [undefined, 'large', 'table-place:nowhere']);
  assert.deepEqual(asked('table.place("top right", size="vast")'), ['top right', undefined, 'table-place:vast']);
  assert.deepEqual(asked('table.place("top right", corner=1)'), ['top right', undefined, 'table-argument:corner']);
  assert.deepEqual(asked('if (!renderer.last) table.place("top right")'), [undefined, undefined], 'the newest candle says it, as it writes the rows');
});

test('a script with a table alone draws something, and is known to need no row of its own', () => {
  const a = analyze('table.row("a", 1)'); assert.deepEqual([a.table, a.draws], [true, false]);
  assert.deepEqual(ok(runScript('t', 'table.row("a", 1)', {}, candles([1]))).warnings, []);
  assert.deepEqual(ok(runScript('t', 'if (false) table.row("a", 1)', {}, candles([1]))).table, undefined);
  for (const src of ['line(1)\ntable.row("a")', '$price.color = "red"\ntable.row("a")']) assert.deepEqual([analyze(src).table, analyze(src).draws], [true, true]);
  assert.equal(analyze('line(1)').table, false);
});

test('a script written before tables keeps its own name of table', () => {
  for (const src of ['table = table + 1\nline(table)', 'var table = 3\nline(table)', 'function table(x) { return x }\nline(table(2))', 'Table = 1\nline(Table)']) {
    assert.equal(analyze(src).table, false, src);
    assert.equal(ok(runScript('t', src, {}, candles([1, 2]))).table, undefined);
  }
});

test('whether a table is folded is kept with its script; the language is at version 4', () => {
  assert.ok(SCRIPT_API >= 4);
  const r = readScript({ id: 'a', name: 'A', source: 'table.row("a")', folded: true })!;
  assert.equal(r.folded, true);
  const back = importText(exportFile([r]), 'x'); assert.ok('scripts' in back); assert.equal(back.scripts[0]!.folded, true);
  assert.equal('folded' in readScript({ name: 'A', source: 'x', folded: 'yes' })!, false);
});

test('the Recent moves example: windows the chart holds whole, the delta only where every candle of it is known', () => {
  const src = examples().find(e => e.key === 'recent-moves')!.source, closes = Array.from({ length: 300 }, (_, i) => 100 + i);
  const read = analyze(src), inputs = candles(closes), key = [...sourcesWith(read, {}).keys()].find(k => k)!;
  // Binance alone: what the other markets did is not in it, however little of it the page recorded.
  assert.equal(key, 'venue=binance/perp+binance/spot');
  inputs.sources[key] = candles(closes).sources['']!; inputs.sources['']!.vbuy.fill(1e9);
  const t = tableOf(src, inputs);
  // One-minute candles: an hour is 60 of them, four hours 240, a day more than there are.
  assert.deepEqual(words(t), ['1h | +17.70% | +$0K', '4h | +150.94% | +$1K']); assert.deepEqual(t.columns, ['Price', 'Binance delta']);
  inputs.sources[key]!.vbuy[200] = NaN;
  assert.deepEqual(words(tableOf(src, inputs)), ['1h | +17.70% | +$0K', '4h | +150.94% | –']);
  assert.deepEqual([read.table, read.draws], [true, false]);
});

const px = (text: string): number => text.length * 6;
const ask = (table: ScriptTable, id = 'a'): TableAsk => ({ id, name: `Script ${id}`, color: 'red', table });
const cells = (...rows: (string | [string, string])[][]): ScriptTable['rows'] => rows.map(r => r.map(c => typeof c === 'string' ? { text: c } : { text: c[0], color: c[1] }));

const lay = (a: TableAsk, width: number, height: number, headed = false, held?: Map<string, number[]>): TableLayout => { const at = layoutTable(px, a, { width, height }, headed, false, held); assert.ok(at); return at; };

test('a table is laid out with the names left, the values right under their titles, and coloured as the script says', () => {
  const a = ask({ columns: ['Long', 'Short'], rows: cells(['Won', ['4', 'green'], '2'], ['All of them']) }), at = lay(a, 380, 400);
  const find = (text: string): (typeof at.texts)[number] => at.texts.find(x => x.text === text)!;
  assert.equal(find('Long').x, find('4').x); assert.equal(find('Short').x, find('2').x); assert.equal(find('2').x, at.width);
  assert.deepEqual([find('Won').x, find('Won').ink, find('4').ink, find('2').ink, find('All of them').ink], [0, 'muted', 'green', 'text', 'text']);
  assert.equal(find('Script a'), undefined, 'one script in the legend: its name is on the line above');
  const headed = lay(a, 380, 400, true); assert.equal(headed.texts[0]!.text, 'Script a'); assert.ok(headed.swatch !== null);
  assert.deepEqual([at.cut, at.height, headed.height], [false, wholeHeight(a.table, false, false), wholeHeight(a.table, true, false)]);
});

test('what does not fit goes from the right and from the foot, and the table says how much', () => {
  const rows = cells(...Array.from({ length: 20 }, (_, k) => [`row ${k}`, 'aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc']));
  const at = lay(ask({ columns: [], rows }), 200, 14 * 8);
  assert.ok(at.cut && at.width <= 200 && at.height <= 14 * 8);
  assert.ok(at.texts.some(x => x.text === 'bbbbbbbbbb') && !at.texts.some(x => x.text === 'cccccccccc'));
  assert.equal(at.texts.at(-1)!.text, '+13 more rows · +1 more column');
  const long = lay(ask({ columns: [], rows: cells(['n'.repeat(48), 'v'.repeat(48)]) }), 200, 200);
  assert.ok(long.cut && long.width <= 200 && long.texts.every(x => px(x.text) <= 200));
  const t3 = ask({ columns: [], rows: cells(['a', '1'], ['b', '2'], ['c', '3']) });
  assert.equal(layoutTable(px, t3, { width: 40, height: 400 }, false, false), null); assert.equal(layoutTable(px, t3, { width: 300, height: 20 }, false, false), null);
});

test('a figure a digit shorter does not move the columns; another table does', () => {
  const held = new Map<string, number[]>(), width = (v: string): number => lay(ask({ columns: [], rows: cells(['name', v]) }), 380, 200, false, held).width;
  const wide = width('1,000'); assert.equal(width('999'), wide); assert.ok(width('10,000,000') > wide); assert.ok(width('1') < wide, 'much shorter: laid out again');
});

const plot = { w: 900, h: 600 };
test('tables share the height: a short one whole, the long ones the rest in equal parts, never more than there is', () => {
  assert.deepEqual(shareOut([50, 400, 300], 350), [50, 150, 150]); assert.deepEqual(shareOut([50, 60], 350), [50, 60]); assert.deepEqual(shareOut([], 100), []);
  assert.deepEqual(tableRoom(plot, 1), { width: 378, height: 270 }); assert.deepEqual(tableRoom(plot, 2), { width: 756, height: 540 }); assert.deepEqual(tableRoom({ w: 300, h: 200 }, 3), { width: 284, height: 184 });
});

test('the six places: at the edge they name, past what is there, down from the top and up from the foot, inside the plot', () => {
  const at = (place: TablePlace, taken: { x: number; y: number; w: number; h: number }[] = []): number[] => { const b = restBox(place, 100, 50, plot, taken); return [b.x, b.y]; };
  assert.deepEqual(TABLE_PLACES.map(p => at(p)), [[8, 8], [400, 8], [792, 8], [8, 542], [400, 542], [792, 542]]);
  const tools = { x: 600, y: 0, w: 290, h: 40 };
  assert.deepEqual(at('top right', [tools]), [792, 46]); assert.deepEqual(at('top middle', [tools]), [400, 8]);
  assert.deepEqual(at('top right', [tools, { x: 792, y: 46, w: 100, h: 50 }]), [792, 102]); assert.deepEqual(at('bottom right', [{ x: 792, y: 542, w: 100, h: 50 }]), [792, 486]);
  const full = restBox('top left', 100, 50, plot, [{ x: 0, y: 0, w: 900, h: 600 }]); assert.ok(full.y + full.h <= 600);
});

test('a table with no room where it was asked to rest takes the nearest place that has room, and never goes under the page\'s own buttons', () => {
  const tools = { x: 600, y: 0, w: 290, h: 40 }, tall = { x: 700, y: 46, w: 192, h: 400 }, foot = { x: 700, y: 480, w: 192, h: 112 };
  assert.deepEqual(settle('top right', 100, 50, plot, [tools], []), { place: 'top right', box: { x: 792, y: 46, w: 100, h: 50 } });
  const beside = settle('bottom right', 180, 100, plot, [tools], [tall, foot])!; assert.deepEqual([beside.place, beside.box.x, beside.box.y], ['bottom middle', 360, 492]);
  assert.equal(settle('top right', 100, 50, plot, [tools], [{ x: 0, y: 41, w: 900, h: 559 }]), null, 'no room but over another table: left out, and counted');
  const mine = { x: 0, y: 0, w: 160, h: 480 }; assert.equal(settle('bottom left', 130, 560, plot, [mine], [mine, { x: 160, y: 0, w: 740, h: 600 }]), null, 'the legend and its tables are never covered: left out, and counted');
  const legend = { x: 0, y: 0, w: 900, h: 560 }; assert.equal(settle('bottom left', 100, 50, plot, [legend], [])!.box.y, 542, 'a legend that fills the plot does not send a lone table to the top');
});

test('a moved table keeps its distance from the nearest place as the plot changes, and stays whole inside it', () => {
  for (const box of [{ x: 30, y: 200, w: 100, h: 50 }, { x: 700, y: 40, w: 100, h: 50 }, { x: 380, y: 500, w: 120, h: 60 }]) {
    const spot = spotAt(box, plot, []); assert.ok(spot.dx !== undefined && spot.dy !== undefined);
    assert.deepEqual(movedBox({ place: spot.place, dx: spot.dx, dy: spot.dy }, box.w, box.h, plot), box);
  }
  const right = spotAt({ x: 700, y: 40, w: 100, h: 50 }, plot, []); assert.deepEqual(right, { place: 'top right', dx: 100, dy: 40 });
  assert.deepEqual(movedBox({ place: 'top right', dx: 100, dy: 40 }, 140, 80, { w: 600, h: 300 }), { x: 360, y: 40, w: 140, h: 80 }, 'it grows away from its corner');
  assert.deepEqual(movedBox({ place: 'top right', dx: 800, dy: 500 }, 140, 80, { w: 300, h: 200 }), { x: 2, y: 118, w: 140, h: 80 });
  assert.deepEqual(spotAt({ x: 785, y: 50, w: 100, h: 50 }, plot, [{ place: 'top right', x: 792, y: 46 }]), { place: 'top right' }, 'let go on a rest place it rests there');
});

test('the person\'s place and size count until the script asks for another than it did then', () => {
  const spot = { at: { place: 'bottom left', dx: 10, dy: 20, was: 'top right' }, scale: { by: 1.5, was: '' } };
  assert.deepEqual(tableAt({}, undefined), { place: 'top left', scale: 1 }); assert.deepEqual(tableAt({ place: 'top right', size: 'large' }, undefined), { place: 'top right', scale: 14 / 11 });
  assert.deepEqual(tableAt({ place: 'top right' }, spot), { place: 'bottom left', dx: 10, dy: 20, scale: 1.5 });
  assert.deepEqual(tableAt({ place: 'top middle' }, spot), { place: 'top middle', scale: 1.5 }); assert.deepEqual(tableAt({ place: 'top right', size: 'huge' }, spot), { place: 'bottom left', dx: 10, dy: 20, scale: 18 / 11 });
  assert.equal(spotNow({ place: 'top middle', size: 'huge' }, spot), null);
});

test('a spot is read again field by field, and goes with its script into a file', () => {
  assert.equal(readSpot(null), null); assert.equal(readSpot({ at: { place: 'moon' }, scale: { by: 'x' } }), null);
  assert.deepEqual(readSpot({ at: { place: 'top right', dx: 5, dy: NaN, was: 3 }, scale: { by: 99, was: 'large' } }), { at: { place: 'top right', was: '' }, scale: { by: SCALE_MAX, was: 'large' } });
  const spot = { at: { place: 'top right', dx: 5, dy: 6, was: '' } }, back = importText(exportFile([readScript({ id: 'a', name: 'A', source: 'table.row("a")', spot })!]), 'x');
  assert.ok('scripts' in back); assert.deepEqual(back.scripts[0]!.spot, spot);
});

test('pulling the corner away from a table\'s place makes it larger, whichever corner that is; within its limits', () => {
  const from = { box: { x: 0, y: 0, w: 200, h: 100 }, scale: 1 };
  const twice = { 'top left': [200, 100], 'top right': [-200, 100], 'bottom left': [200, -100], 'bottom right': [-200, -100], 'top middle': [100, 100], 'bottom middle': [100, -100] } as const;
  for (const place of TABLE_PLACES) { assert.ok(Math.abs(pulledScale(place, from, twice[place][0], twice[place][1]) - 2) < 1e-9, place); assert.ok(pulledScale(place, from, -twice[place][0] / 4, -twice[place][1] / 4) < 1); }
  assert.deepEqual(gripOf(pinnedAt({ place: 'bottom right' })), { right: false, bottom: false }); assert.deepEqual(gripOf(pinnedAt({ place: 'bottom right', dx: 0 })), { right: true, bottom: true }, 'a moved one by its right foot, as a window');
  assert.equal(pulledScale('top left', from, 5000, 5000), SCALE_MAX); assert.equal(pulledScale('top left', from, -5000, -5000), SCALE_MIN);
});

test('a script that draws a table alone has no row under the map', () => {
  assert.equal(inPane('pane', analyze('table.row("a", 1)')), false); assert.equal(inPane('pane', analyze('line(1)\ntable.row("a", 1)')), true);
  assert.equal(inPane('pane', null), true); assert.equal(inPane('map', analyze('line(1)')), false);
});
