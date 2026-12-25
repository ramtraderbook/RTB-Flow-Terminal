import test from 'node:test';
import assert from 'node:assert/strict';
import { ANCHORS, exportText, newDrawing, readDoc, versionOf, type Anchor, type Drawing } from '../src/app/draw/model.ts';
import { ENTRIES, TOOLS, entryFor, toolOf } from '../src/app/draw/kit/all.ts';
import { placeFor } from '../src/app/draw/kit/auto.ts';
import { book, figuresOf, shapesOf } from '../src/app/draw/kit/book.ts';
import { NO_ENV, kit } from '../src/app/draw/kit/hook.ts';
import { FAMILIES, familyName, familySays, least, levelsOf, most, stepsOf } from '../src/app/draw/kit/tool.ts';
import { handlesOf, strokesOf } from '../src/app/draw/geometry.ts';
import { daysOf, envOf, plotOf, walk, when } from './kit-help.mts';

const days = daysOf(walk(1600, 11)), env = envOf(days), log = plotOf(days, true, 0, 1750), lin = plotOf(days, false, 0, 1750), BAD = /NaN|undefined|Infinity|null|\[object/;
/** Points for a tool: a high, a low, a high … over the middle of the history. */
const points = (n: number): Anchor[] => Array.from({ length: n }, (_, i) => { const d = 500 + i * 110; return { t: when(d), p: i % 2 ? days.l[d]! * 0.9 : days.h[d]! * 1.1 }; });
const make = (id: string, pts: readonly Anchor[], growth = true): Drawing => { const own = book.fresh(id); return { ...newDrawing('kit', pts, 1), ...own, ...(growth && book.ruled(id) ? { ruler: 'growth' as const } : {}) }; };

test('every tool has an id of its own that a saved drawing can hold, a name, a sentence, a picture and its steps', () => {
  assert.equal(new Set(TOOLS.map(x => x.id)).size, TOOLS.length); assert.equal(new Set(ENTRIES.map(x => x.id)).size, ENTRIES.length); assert.ok(ENTRIES.length >= 90);
  assert.equal(new Set(ENTRIES.map(x => x.name())).size, ENTRIES.length, 'no two of one name');
  for (const x of TOOLS) {
    assert.match(x.id, /^[a-z][a-z0-9-]{0,23}$/); assert.ok(x.name().length > 1 && x.says().length > 10, x.id); assert.match(x.glyph, /^(<(path|circle|rect|ellipse)[^<>]*\/>)+$/, x.id);
    const steps = stepsOf(x); assert.ok(steps.length >= 1 && steps.length <= most(x), `${x.id}: ${steps.length} steps for ${most(x)} points`); assert.ok(typeof x.points !== 'number' || x.points === 1 || steps.length === x.points || x.pen, `${x.id} says each of its points`); assert.ok(Object.values(x.opts ?? {}).every(o => o.label().length > 0));
  }
  assert.ok(FAMILIES.every(f => familyName(f) && familySays(f) && ENTRIES.some(x => x.family === f)));
  for (const e of ENTRIES) if (e.kind !== 'kit') assert.ok(ANCHORS[e.kind] > 0); else assert.ok(toolOf(e.preset.tool));
});

for (const [name, pr] of [['growth', log], ['dollars', lin]] as const) test(`every tool draws itself from its first points on, says figures that are figures and never fails, on a scale of ${name}`, () => {
  for (const x of TOOLS) for (const growth of [true, false]) {
    const all = points(Math.max(least(x), Math.min(most(x), 5)));
    for (let n = 1; n <= all.length; n++) for (const e of [env, NO_ENV]) {
      const d = book.settle(make(x.id, all.slice(0, n), growth), pr), shapes = shapesOf(d, pr, n < least(x), e);
      if (n >= least(x) && e === env && !x.btc) assert.ok(shapes.length > 0, `${x.id} draws something`);
      for (const s of shapes) { if (s.k === 'text') assert.doesNotMatch(s.text, BAD, x.id); if (s.k === 'dot') assert.ok(Number.isFinite(s.x + s.y), x.id); }
      for (const f of figuresOf(d, pr, e)) { assert.ok(f.label && f.text, x.id); assert.doesNotMatch(f.text, BAD, `${x.id}: ${f.label}`); }
    }
  }
});

test('points at one place, in the wrong order, past the end or before the first day are drawn or left, never a failure', () => {
  const q = points(6), odd: Anchor[][] = [q.map(() => q[0]!), [...q].reverse(), q.map((a, i) => ({ t: when(1700 + i * 40), p: a.p })), q.map((a, i) => ({ t: when(-400 + i * 30), p: a.p })), q.map(a => ({ t: q[0]!.t, p: a.p })), q.map(a => ({ t: a.t, p: q[0]!.p }))];
  for (const x of TOOLS) for (const all of odd) for (const pr of [log, lin]) {
    const d = book.settle(make(x.id, all.slice(0, Math.max(least(x), Math.min(most(x), 6)))), pr); assert.ok(d.points.length >= 1);
    for (const s of shapesOf(d, pr, false, env)) if (s.k === 'text') assert.doesNotMatch(s.text, BAD, x.id); for (const f of figuresOf(d, pr, env)) assert.doesNotMatch(f.text, BAD, `${x.id}: ${f.label}: ${f.text}`);
  }
});

test('each tool that offers it finds a place for itself in what is on the screen', () => {
  for (const x of TOOLS) { const at = placeFor(x, env, log.t(0), log.t(log.w)); if (!x.auto) { assert.equal(at, null); continue; } if (x.btc) continue; assert.ok(at, x.id); assert.ok(at.length >= least(x) && at.length <= most(x), `${x.id}: ${at.length}`); assert.ok(at.every(a => a.p > 0 && Number.isFinite(a.t))); assert.ok(shapesOf(make(x.id, at), log, false, env).length > 0, x.id); }
  assert.ok(TOOLS.filter(x => x.auto).length > 50);
});

test('a drawing of any tool is kept, written to a file and read back as it was, with its settings and its ruler', () => {
  const all = TOOLS.map((x, i) => ({ ...book.settle(make(x.id, points(Math.max(least(x), Math.min(most(x), 7))), i % 2 === 0), log), id: `d${10000 + i}`, created: i })), coins = { BTC: all }, doc = readDoc(JSON.parse(exportText({ version: versionOf(coins), coins })))!;
  assert.equal(doc.version, 4); assert.equal(doc.coins.BTC!.length, all.length);
  doc.coins.BTC!.forEach((d, i) => { const was = all[i]!; assert.deepEqual([d.tool, d.points, d.opts, d.ruler, d.style, d.extendLeft, d.extendRight, d.text], [was.tool, was.points, was.opts, was.ruler, was.style, was.extendLeft, was.extendRight, was.text], was.tool); });
  const strange = { ...all[0]!, tool: 'from-the-future' }; assert.equal(readDoc({ version: 4, coins: { BTC: [strange] } })!.coins.BTC![0]!.tool, 'from-the-future', 'a tool this page does not know is kept'); assert.deepEqual(shapesOf(strange, log, false, env), []);
  for (const bad of [{ ...all[0]!, tool: 'No Good!' }, { ...all[0]!, tool: undefined }, { ...all[0]!, points: [] }, { ...all[0]!, points: Array.from({ length: 300 }, () => points(1)[0]) }]) assert.equal(readDoc({ version: 4, coins: { BTC: [bad] } })!.coins.BTC, undefined);
  assert.deepEqual(readDoc({ version: 4, coins: { BTC: [{ ...all[0]!, opts: { ok: 1, 'bad key': 2, long: 'x'.repeat(400), nan: NaN, deep: { a: 1 } } }] } })!.coins.BTC![0]!.opts, { ok: 1 });
});

test('the drawing code takes a tool\'s lines, handles and inside from the toolbox, and leaves it be until the toolbox is there', () => {
  const d = make('fibo', points(2)); kit.book = null; assert.deepEqual(strokesOf(d, log), []); assert.deepEqual(handlesOf(d, log), []);
  kit.book = book; kit.env = env; assert.ok(strokesOf(d, log).length > 4); assert.deepEqual(handlesOf(d, log).map(h => [h.t, h.p]), [[[0], [0]], [[1], [1]]]); kit.book = null; kit.env = NO_ENV;
  assert.equal(entryFor({ kind: 'kit', tool: 'fork', opts: { form: 'schiff' }, extendLeft: false, extendRight: false })!.id, 'fork-schiff'); assert.equal(entryFor({ kind: 'trend', extendLeft: true, extendRight: true })!.id, 'endless');
  assert.deepEqual(levelsOf('1; 0.5,0.5 x 0'), [0, 0.5, 1]);
});
