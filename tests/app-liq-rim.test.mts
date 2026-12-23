import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { LiquidatedSide, Liquidation } from '../src/shared/liquidations.ts';
import { LADDER_COL3_MIN, LADDER_PAIR_MIN } from '../src/app/liq-split.ts';
import { LiqRim, RIM_GAP_MS, RIM_LATE_MS, RIM_MIN_USD, RIM_PX, RIM_WAKE_MS, rimHeight, rimPieces, rimStarts, rimStrength, type RimLight } from '../src/app/glass/liq-rim.ts';

const source = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** A light's keeper on a clock of the test's own. */
function bench(over: { min?: number } = {}) {
  const lit: { at: number; lights: readonly RimLight[] }[] = [];
  const state = { now: 100_000, shown: true, newest: 5_000_000 as number | null, timer: null as { fn: () => void; at: number } | null };
  const rim = new LiqRim({
    shown: () => state.shown, newest: () => state.newest, min: () => over.min ?? RIM_MIN_USD, height: price => price / 1_000,
    light: lights => lit.push({ at: state.now, lights }), now: () => state.now,
    setTimer: (fn, ms) => { assert.equal(state.timer, null, 'one wait at a time'); return (state.timer = { fn, at: state.now + ms }); }, clearTimer: () => { state.timer = null; },
  });
  const liq = (side: LiquidatedSide, usd: number, price = 500, t = 5_000_000): Liquidation => ({ t, id: 'bybit:BTCUSDT', side, usd, price, reported: price, kind: 'fill' } as Liquidation);
  const pass = (ms: number): void => { const to = state.now + ms; while (state.timer && state.timer.at <= to) { const due = state.timer; state.now = due.at; state.timer = null; due.fn(); } state.now = to; };
  return { rim, lit, state, liq, pass };
}

test('the first liquidation lights at once, what follows within the gap waits and lights as one', () => {
  const b = bench();
  b.rim.take([b.liq('long', 5_000)]);
  assert.equal(b.lit.length, 1); assert.deepEqual(b.lit[0]!.lights.map(l => l.side), ['long']);
  b.pass(100); b.rim.take([b.liq('long', 10_000, 400)]); b.pass(100); b.rim.take([b.liq('long', 30_000, 800)]);
  assert.equal(b.lit.length, 1, 'not before the gap is over');
  b.pass(RIM_GAP_MS);
  assert.equal(b.lit.length, 2); assert.equal(b.lit[1]!.at - b.lit[0]!.at, RIM_GAP_MS);
  const [light] = b.lit[1]!.lights;
  assert.equal(light!.v, 0.7, 'at their price, each weighed by its size');
  assert.equal(light!.strength, rimStrength(40_000, RIM_MIN_USD), 'as strong as the two together');
  assert.equal(b.state.timer, null, 'and nothing waits after it');
});

test('a cascade lights the border under twice a second, both sides in one', () => {
  const b = bench();
  for (let i = 0; i < 1_000; i++) { b.rim.take([b.liq(i % 2 ? 'long' : 'short', 50_000)]); b.pass(10); }
  assert.ok(b.lit.length >= 16 && b.lit.length <= 18, `${b.lit.length} in ten seconds`);
  for (let i = 1; i < b.lit.length; i++) assert.ok(b.lit[i]!.at - b.lit[i - 1]!.at >= RIM_GAP_MS);
  assert.deepEqual([...b.lit[3]!.lights].map(l => l.side).sort(), ['long', 'short']);
});

test('the smallest that lights is judged on what came together, and what is under it is let go', () => {
  const b = bench();
  b.rim.take([b.liq('long', 400)]); assert.equal(b.lit.length, 0);
  b.pass(5_000); b.rim.take([b.liq('long', 700)]); assert.equal(b.lit.length, 0, 'small ones seconds apart never add up to one');
  b.rim.take([b.liq('long', 600), b.liq('long', 600), b.liq('short', 300)]);
  assert.deepEqual(b.lit.map(l => l.lights.map(x => x.side)), [['long']], 'each side is judged by itself');
});

test('only what happens now lights: not late ones, not unseen ones, not what waited while the page was away', () => {
  const b = bench();
  b.rim.take([b.liq('long', 9_000, 500, 5_000_000 - RIM_LATE_MS - 1)]); assert.equal(b.lit.length, 0, 'sent long after it happened');
  b.state.newest = null; b.rim.take([b.liq('long', 9_000, 500, 1)]); assert.equal(b.lit.length, 1, 'with no trade to tell the time by it is taken');
  b.state.newest = 5_000_000; b.pass(1_000);

  b.state.shown = false; b.rim.take([b.liq('long', 9_000)]); b.state.shown = true; b.pass(5_000);
  assert.equal(b.lit.length, 1, 'another tab, a replay, the glass off: nothing, and nothing later');

  b.rim.take([b.liq('long', 9_000)]); b.rim.take([b.liq('long', 9_000)]); assert.equal(b.lit.length, 2);
  b.state.shown = false; b.pass(RIM_GAP_MS); b.state.shown = true; b.pass(5_000);
  assert.equal(b.lit.length, 2, 'the tab left while one waited');

  b.rim.take([b.liq('short', 9_000)]); b.rim.take([b.liq('short', 9_000)]); assert.equal(b.lit.length, 3);
  b.rim.drop(); assert.equal(b.state.timer, null); b.pass(5_000); assert.equal(b.lit.length, 3, 'the page hidden while one waited');

  b.rim.woken(); b.rim.take(Array.from({ length: 50 }, () => b.liq('long', 90_000))); b.pass(RIM_WAKE_MS - 1);
  assert.equal(b.lit.length, 3, 'shown again: what the phone slept through is no cascade');
  b.pass(1); b.rim.take([b.liq('long', 9_000)]); assert.equal(b.lit.length, 4);
});

test('the strength goes by the logarithm of the size, from a light that shows to the full one', () => {
  assert.equal(rimStrength(1_000, 1_000), 0.3); assert.equal(rimStrength(600_000, 1_000), 1); assert.equal(rimStrength(5e7, 1_000), 1);
  assert.equal(rimStrength(10, 1_000), 0.3);
  const s = [1_000, 10_000, 100_000, 600_000].map(v => rimStrength(v, 1_000));
  for (let i = 1; i < s.length; i++) assert.ok(s[i]! > s[i - 1]!);
});

test('the height is the one the ladder draws the price at', () => {
  const f = { price: 50_000, span: 1_000, h: 400, pad: 12 };
  assert.equal(rimHeight(50_000, f), 0.5); assert.equal(rimHeight(51_000, f) * f.h, 12); assert.equal(rimHeight(49_000, f) * f.h, 388);
  assert.ok(rimHeight(52_000, f) < 0, 'above the prices shown'); assert.ok(rimHeight(48_000, f) > 1, 'below them');
  // The pane's own arithmetic, one ladder and several alike: a change there must be made here.
  const pane = source('src/app/panes/liq-pane.ts');
  assert.equal(pane.split('mid = H / 2, half = H / 2 - PAD').length, 3); assert.equal(pane.split('yOf = (pr: number): number => mid - (pr - price) / span * half;').length, 3);
});

test('the four pieces are the border and nothing of the chart, on whole pixels of any screen', () => {
  for (const dpr of [1, 1.25, 1.5, 2]) for (const box of [{ x: 0, y: 246, w: 390, h: 518.828125 }, { x: 423.375, y: 175.9375, w: 360.625, h: 177.78125 }]) {
    const pieces = rimPieces(box, RIM_PX, dpr), inner = { x0: box.x + RIM_PX, y0: box.y + RIM_PX, x1: box.x + box.w - RIM_PX, y1: box.y + box.h - RIM_PX }, eps = 1e-6;
    assert.equal(pieces.length, 4);
    for (const p of pieces) {
      assert.ok(p.w > 0 && p.h > 0);
      assert.ok(p.x >= box.x - eps && p.y >= box.y - eps && p.x + p.w <= box.x + box.w + eps && p.y + p.h <= box.y + box.h + eps, 'inside the box');
      assert.ok(p.x + p.w <= inner.x0 + eps || p.x >= inner.x1 - eps || p.y + p.h <= inner.y0 + eps || p.y >= inner.y1 - eps, `clear of the chart at ${dpr}`);
      for (const edge of [p.x, p.y, p.x + p.w, p.y + p.h]) assert.ok(Math.abs(edge * dpr - Math.round(edge * dpr)) < eps, 'on whole pixels');
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const a = pieces[i]!, b = pieces[j]!;
      assert.ok(a.x + a.w <= b.x + eps || b.x + b.w <= a.x + eps || a.y + a.h <= b.y + eps || b.y + b.h <= a.y + eps, 'no piece lies on another');
    }
  }
});

test('the border never costs the ladder a column, and takes at most three pixels of one', () => {
  const pane = source('src/app/panes/liq-pane.ts');
  assert.match(pane, /const room = plotW \+ \(this\.#body\.classList\.contains\('rimmed'\) \? 2 \* RIM_PX : 0\);/);
  assert.equal(pane.split('ladderColumnsFit(room, ').length, 3); assert.ok(!pane.includes('ladderColumnsFit(plotW'));
  assert.ok(2 * RIM_PX / 3 <= 2 && 2 * RIM_PX / 2 <= 3 && LADDER_COL3_MIN >= 76 && LADDER_PAIR_MIN >= 96);
});

test('a light starts at its height on both sides and reaches each corner as far off as the way along the border', () => {
  const box = { x: 10, y: 100, w: 300, h: 400 }, px = 4, [top, bottom, left, right] = rimStarts(box, px, 0.25);
  const y = 100 + px + 0.25 * (400 - 2 * px);
  assert.deepEqual(left, [{ x: 12, y }]); assert.deepEqual(right, [{ x: 308, y }]);
  // The corner (12, 102) is y - 102 from where the light starts; a point 50 px along the top is 50 further.
  assert.equal(Math.hypot(62 - top![0]!.x, 102 - top![0]!.y), (y - 102) + 50);
  assert.equal(Math.hypot(258 - top![1]!.x, 102 - top![1]!.y), (y - 102) + 50);
  assert.equal(Math.hypot(62 - bottom![0]!.x, 498 - bottom![0]!.y), (498 - y) + 50);
  const above = rimStarts(box, px, -0.2);
  assert.deepEqual(above[0], [{ x: 160, y: 102 }]); assert.deepEqual(above[1], [], 'past the range it lights the edge it is past');
  assert.equal(102 - above[2]![0]!.y, 160 - 12, 'and runs down both sides from there');
  const below = rimStarts(box, px, 1.2);
  assert.deepEqual(below[1], [{ x: 160, y: 498 }]); assert.deepEqual(below[0], []);
});

test('the page lights the border for live liquidations alone, in their side\'s colour, and nothing else reaches it', () => {
  const main = source('src/app/main.ts'), glass = source('src/app/glass/ui-glass.ts'), css = source('src/app/mobile.css');
  assert.match(main, /hub\.onLiveLiquidations = fresh => \{ if \(replaying\(\)\) return; [^}]*rim\.take\(fresh\); \}/);
  assert.equal(main.split('rim.take(').length, 2, 'one way in');
  assert.match(main, /shown: \(\) => liqShown\(\) && glass\.showing && liq\.ladder\(\) !== null && !document\.hidden && !replaying\(\)/);
  assert.match(main, /if \(document\.hidden\) rim\.drop\(\); else rim\.woken\(\);/);
  // What waits is let go the moment it would no longer be seen, not when its light would start: the tab may be back by then.
  assert.match(main, /liq\.setShown\(on\); if \(!on\) rim\.drop\(\);/); assert.match(main, /if \(store\.state\.material !== 'glass'\) rim\.drop\(\);/); assert.match(main, /changed\.has\('replay'\)\) \{ rim\.drop\(\);/);
  assert.match(glass, /ink = \{ long: rgb\(p\.candleDown\), short: rgb\(p\.candleUp\) \}/);
  // The pane's pair: shorts above the price in the rising candle's colour, longs below in the falling one's.
  assert.match(source('src/app/panes/liq-pane.ts'), /candleDown/);
  // Never one of the surfaces orders light and waves cross.
  const surfaces = glass.slice(glass.indexOf('const SURFACES'), glass.indexOf('];', glass.indexOf('const SURFACES')));
  assert.ok(surfaces.length > 50 && !surfaces.includes('liq'));
  assert.match(glass, /#drawRim[\s\S]*?uniform1i\(u\('hasWaves'\), 0\); gl\.uniform1i\(u\('border'\), this\.#reduced\?\.matches \? 2 : 1\)/);
  // One tail for all three channels: split, its edge took the other side's hue in nearly every theme.
  assert.match(glass, /float a = \(border == 2 \? k\.w : env\)/); assert.match(glass, /float lit = 0\.0;/);
  assert.match(css, new RegExp(`\\.liq-body\\.rimmed \\{ border: ${RIM_PX}px solid var\\(--face\\); \\}`), 'the glass is drawn over a border as wide as it thinks');
});

test('the border is drawn where it stands at once, and no wave is drawn over the levels', () => {
  const main = source('src/app/main.ts'), glass = source('src/app/glass/ui-glass.ts');
  assert.match(glass, /if \(!this\.#moved && t - this\.#last < pace - 4 && this\.#alive\(t\)\)/);
  for (const when of [/liqFull\.sync\(\); candle\.setShown[^\n]*glass\.moved\(\); \};/, /onLayoutMode\([^\n]*glass\.moved\(\); \}\);/, /liq\.setFull\(on\); coverPanes\(\); glass\.moved\(\);/, /liq\.onMoved = \(\) => glass\.moved\(\);/]) assert.match(main, when);
  assert.match(source('src/app/panes/liq-pane.ts'), /this\.onMoved\(\); \}\)\.observe\(this\.#body\)/);
  const over = glass.indexOf('useProgram(this.#over)'), rings = glass.indexOf('if (ringing && !full) this.#drawRings('), clear = glass.indexOf('if (box && (waving || ringing))'), rim = glass.indexOf('if (box) this.#drawRim');
  assert.ok(over > 0 && rings > over && clear > rings && rim > clear, 'the waves and the pointer\'s rings, then the ladder\'s place cleared, then its border');
  assert.match(glass, /for \(const r of ladderFull\(\) \? \[\] : this\.#surfaces\)/, 'no glass of a panel beside it over the full-screen ladder');
  assert.match(glass, /\n    this\.#base = now;\n/, 'a page open for days still counts a light\'s age in single milliseconds');
});

test('Waves switched on over the ladder is answered once, in no side\'s colour', () => {
  const main = source('src/app/main.ts'), glass = source('src/app/glass/ui-glass.ts');
  assert.match(main, /changed\.has\('material'\)\) \{[^}]*if \(state\.material === 'glass' && liqShown\(\)\) glass\.greetRim\(\); \}/);
  assert.equal(main.split('greetRim(').length, 2, 'never on a load');
  assert.match(glass, /side: null, strength: 0\.8/); assert.match(glass, /neutral = rgb\(p\.text\)/);
});
