import test from 'node:test';
import assert from 'node:assert/strict';
import { liqProfile, liqStanding, parseTriggerGroups, parseTriggers, subtractTriggers, type LiqLevels, type LiqStanding } from '../src/app/liq-levels.ts';
import { breadthBars, breadthMax, oneTraderSteps, parseTakeBreadth, takeCountAt } from '../src/app/take-breadth.ts';
import { liqCardLines } from '../src/app/hover-rows.ts';

/** How many traders wait to take profit at each price, and the steps one of them makes (Karl, 2026-12-22). Mark 1,000, bins of $10, bands of $20. */
const AS_OF = Date.UTC(2026, 11, 22, 19, 30);
const kind = (bins: number[][], bands?: number[][]): Record<string, unknown> => ({ orders: 9, wallets: 9, bins, beyond: { longUsd: 0, shortUsd: 0 }, cut: { longUsd: 0, shortUsd: 0 }, ...(bands ? { breadth: { step: 20, least: 1000, bands } } : {}) });
const head = { v: 1, coin: 'BTC', venue: 'hyperliquid', attribution: 'x', snapshot: { asOf: AS_OF, createdAt: AS_OF, fetchedAt: AS_OF + 1000, ordersAt: AS_OF }, mark: 1000, markFrom: 'positions', step: 10 };
// Closing longs, above: $50K of seven traders at 1,040 (band 52), $400K at 1,060 (band 53) of which one has $390K. Closing shorts, below: $90K at 940 (band 47).
const BINS = [[94, 0, 0, 0, 90_000, 0, 3, 0, 30_000], [104, 0, 50_000, 0, 0, 7, 0, 9_000, 0], [106, 0, 400_000, 0, 0, 3, 0, 390_000, 0]];
const BANDS = [[47, 0, 3, 0, 0, 0, 30_000, 0, 94], [52, 7, 0, 5, 0, 9_000, 0, 104, 0], [53, 3, 0, 0, 0, 390_000, 0, 106, 0]];
const all = (bands: number[][] | undefined = BANDS): Record<string, unknown> => ({ ...head, stops: kind([]), takes: kind(BINS, bands) });
const takes = (raw: unknown = all()): LiqLevels => parseTriggers(raw, 'BTC')!.takes;
const stood = (l: LiqLevels): LiqStanding => liqStanding(l, null);

test('the counts are read with their sides swapped, as the take profits are, and a file without them or with bad ones still gives its levels', () => {
  const b = takes().breadth!;
  assert.deepEqual([b.step, b.least], [20, 1000]);
  assert.deepEqual(b.bands.get(47)!.long, { wallets: 3, together: 0, top: 30_000, at: 945 }, 'the shorts\' buys, below the price');
  assert.deepEqual(b.bands.get(52)!.short, { wallets: 7, together: 5, top: 9_000, at: 1045 }, 'the longs\' sells, above it');
  const none = parseTriggers({ ...head, stops: kind([]), takes: kind(BINS) }, 'BTC')!;
  assert.equal(none.takes.breadth, null);
  assert.equal(none.takes.k.length, 3);
  for (const bad of [[[47, 0, 3]], [[47, 1, 3, 2, 0, 0, 0, 0, 0]], [[47, 0, 3.5, 0, 0, 0, 0, 0, 0]], [BANDS[0]!, BANDS[0]!]]) {
    assert.equal(takes(all(bad)).breadth, null, JSON.stringify(bad));
    assert.equal(takes(all(bad)).k.length, 3, 'the levels stay');
  }
  assert.equal(parseTakeBreadth({ step: 5, least: 1000, bands: [] }, 10), null, 'no band is narrower than a bin');
});

test('the traders outside the group are the file\'s own count, never a difference', () => {
  const part = { ...head, groups: { profitable: { stops: kind([]), takes: kind([[94, 0, 0, 0, 30_000, 0, 1, 0, 30_000]], [[47, 0, 1, 0, 0, 0, 30_000, 0, 94]]) },
    others: { takes: { breadth: { step: 20, least: 1000, bands: [[47, 0, 2, 0, 0, 0, 29_000, 0, 94]] } } } } };
  const group = parseTriggerGroups(part, 'BTC')!, rest = subtractTriggers(parseTriggers(all(), 'BTC')!, group)!;
  assert.equal(group.takes.breadth!.bands.get(47)!.long.wallets, 1);
  assert.deepEqual(rest.takes.breadth!.bands.get(47)!.long, { wallets: 2, together: 0, top: 29_000, at: 945 });
  const older = parseTriggerGroups({ ...part, groups: { profitable: part.groups.profitable } }, 'BTC')!;
  assert.equal(subtractTriggers(parseTriggers(all(), 'BTC')!, older)!.takes.breadth, null, 'an older file: nothing is drawn, not everyone\'s');
});

test('the strip: a bar a band while its orders stand, scaled by the traders on their own, steady while the view moves by less than half', () => {
  const l = takes(), b = l.breadth!, s = stood(l);
  assert.deepEqual(breadthBars(b, s, 900, 1100), [{ lo: 940, side: 'long', own: 3, together: 0 }, { lo: 1040, side: 'short', own: 2, together: 5 }, { lo: 1060, side: 'short', own: 3, together: 0 }]);
  assert.equal(breadthMax(b, s, 900, 1100), 3, 'five that are one hand do not set the scale');
  assert.equal(breadthMax(b, s, 960, 1000), breadthMax(b, s, 965, 1005));
  // Price has been through 940 to 950 since: nobody waits there any more.
  const n = l.k.length, made = { first: new Float64Array(n).fill(NaN), gone: new Float64Array(n).fill(NaN), frac: new Float64Array(n) };
  const through = { long: { ...made, first: Float64Array.of(1, NaN, NaN), gone: Float64Array.of(2, NaN, NaN), frac: Float64Array.of(1, 0, 0) }, short: made };
  const after = liqStanding(l, through);
  assert.deepEqual(breadthBars(b, after, 900, 1000), []);
  assert.equal(takeCountAt(b, after, 'long', 945), null);
  assert.deepEqual(takeCountAt(b, s, 'long', 945), { wallets: 3, together: 0, top: 30_000, at: 945, lo: 940, hi: 960 });
});

test('a circle stands on a step one trader makes: half the band or more, and a tenth of the curve or more', () => {
  const l = takes(), b = l.breadth!, s = stood(l), prof = liqProfile(s, 10, 900, 1100, 1000);
  assert.deepEqual(oneTraderSteps(b, s, prof), [{ p: 1065, usd: 50_000 + 200_000, side: 'short' }], 'halfway up its step; a third of a band is not one trader\'s');
  assert.deepEqual(oneTraderSteps(b, s, liqProfile(s, 10, 900, 1050, 1000)), [], 'none out of view');
});

test('the card says the band\'s traders, the ones together where there are some, and the largest wallet', () => {
  const f = { kind: 'liq' as const, side: 'short' as const, lo: 1040, hi: 1050, step: 10, level: 0, total: 0, split: null, positions: 0, top: 0, below: 1, above: 1, pct: '4%', totals: false, bandSplit: null, takes: 5 };
  const said = (traders: { lo: number; hi: number; wallets: number; together: number; top: number } | null): unknown[] => liqCardLines({ ...f, traders }).slice(liqCardLines(f).length).map(x => [x.label, x.text]);
  assert.deepEqual(said({ lo: 1040, hi: 1060, wallets: 7, together: 5, top: 9_000 }), [['Traders taking profit, 1,040–1,060', '7'], ['Same order, placed together', '5'], ['Largest wallet', '$9K']]);
  assert.deepEqual(said({ lo: 1060, hi: 1080, wallets: 3, together: 0, top: 390_000 }).length, 2);
  assert.deepEqual(said(null), []);
});
