import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES, entryOf } from '../src/app/draw/kit/all.ts';
import { cardOf, countOf, pointsFor } from '../src/app/draw/kit/own.ts';
import { newDrawing, type Anchor, type Drawing } from '../src/app/draw/model.ts';
import { daysOf, envOf, plotOf, walk, when } from './kit-help.mts';

const days = daysOf(walk(1400, 11)), env = envOf(days), pr = plotOf(days, true), t0 = pr.t(0), t1 = pr.t(pr.w);
const own = (kind: Drawing['kind'], points: Anchor[], more: Partial<Drawing> = {}): Drawing => ({ ...newDrawing(kind, points, 1), ...more });

test('every entry with a place finds one in view, with its points on the chart', () => {
  for (const e of ENTRIES) { if (e.btc) continue; const at = pointsFor(e, env, t0, t1); if (!at) { assert.ok(e.kind === 'note' || (e.tool && !e.tool.auto), `${e.id} has no place`); continue; } for (const q of at) assert.ok(Number.isFinite(q.t) && q.p > 0, e.id); }
  assert.equal(pointsFor(entryOf('trend')!, { ...env, days: null }, t0, t1), null);
});

test('the figures of the page’s own kinds are words and numbers, never a hole', () => {
  const p = days.c[700]!, kinds: Drawing[] = [own('level', [{ t: when(700), p }]), own('zone', [{ t: when(600), p: p * 0.9 }, { t: when(800), p: p * 1.1 }]), own('trend', [{ t: when(300), p: days.l[300]! }, { t: when(900), p: days.l[900]! }], { ruler: 'growth', extendRight: true }), own('trend', [{ t: when(300), p: days.l[300]! }, { t: when(900), p: days.l[900]! }]),
    own('channel', [{ t: when(300), p: 500 }, { t: when(900), p: 900 }, { t: when(600), p: 1400 }], { ruler: 'growth' }), own('vline', [{ t: when(500), p }]), own('position', [{ t: when(700), p }, { t: when(700), p: p * 0.8 }, { t: when(900), p: p * 1.6 }]), own('note', [{ t: when(1), p }])];
  for (const d of kinds) { const f = cardOf(d, pr, env); if (d.kind !== 'note') assert.ok(f.length >= 3, d.kind); for (const q of f) assert.ok(q.label && q.text && !/NaN|undefined|Infinity|null/.test(q.text), `${d.kind} ${q.label}: ${q.text}`); }
  assert.deepEqual(cardOf(kinds[0]!, pr, { ...env, days: null }), []);
});

test('a position says which of its two prices came first', () => {
  const up = daysOf([...Array.from({ length: 50 }, () => 100), ...Array.from({ length: 50 }, (_, i) => 100 + i)], 0), e = envOf(up), at = (stop: number, target: number): string => cardOf(own('position', [{ t: when(40), p: 100 }, { t: when(40), p: stop }, { t: when(90), p: target }]), plotOf(up, false), e).pop()!.text;
  assert.match(at(90, 120), /^Target after/); assert.match(at(110, 80), /^Stop after/); assert.equal(at(90, 400), 'Neither reached yet');
});

test('a line, a level and a box are counted against luck, also where they end before today', () => {
  const p = days.l[500]!; for (const d of [own('level', [{ t: when(500), p }]), own('trend', [{ t: when(300), p: days.l[300]! }, { t: when(500), p }], { extendRight: false }), own('zone', [{ t: when(480), p: p * 0.95 }, { t: when(520), p: p * 1.05 }])]) { const c = countOf(d, env); assert.ok(c, d.kind); assert.ok(c.at >= 0 && c.at <= c.of && c.low <= c.high); assert.equal(c.from > 500, true); }
  assert.equal(countOf(own('note', [{ t: when(500), p }]), env), null); assert.equal(countOf(own('level', [{ t: when(1399), p }]), env), null);
});
