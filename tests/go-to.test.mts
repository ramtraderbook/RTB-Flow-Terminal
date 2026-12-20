import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

/** The few matchers these tests use, over node:assert. */
const expect = (actual: unknown) => ({
  toBe: (want: unknown): void => assert.equal(actual, want),
  toEqual: (want: unknown): void => assert.deepEqual(actual, want),
  toBeCloseTo: (want: number, digits = 2): void => assert.ok(Math.abs((actual as number) - want) < 10 ** -digits / 2, `${String(actual)} is not close to ${want}`),
  toBeGreaterThan: (want: number): void => assert.ok((actual as number) > want, `${String(actual)} is not above ${want}`),
});
import {
  CENTER_PRICE_SPAN_DEFAULT,
  CENTER_PRICE_SPAN_MAX,
  CENTER_PRICE_SPAN_MIN,
  GO_TO_PAD,
  centeredPriceRange,
  goToBounds,
  goToTimeWindow,
  overviewFitPrices,
  positionSpot,
  sameBounds,
} from '../src/app/panes/go-to.ts';

describe('positionSpot', () => {
  it('uses the opening time and first-seen circle price when positive', () => {
    expect(positionSpot({ t: 1_700_000_000_000, first: 45_716, entry: 45_716 }))
      .toEqual({ t: 1_700_000_000_000, price: 45_716 });
  });

  it('prefers first over average entry when adds moved average entry away from the drawn circle', () => {
    expect(positionSpot({ t: 1_700_000_000_000, first: 45_716, entry: 48_200 }))
      .toEqual({ t: 1_700_000_000_000, price: 45_716 });
  });

  it('falls back to average entry if first is missing or non-positive', () => {
    expect(positionSpot({ t: 1_700_000_000_000, first: 0, entry: 45_716 }))
      .toEqual({ t: 1_700_000_000_000, price: 45_716 });
    expect(positionSpot({ t: 1_700_000_000_000, first: Number.NaN, entry: 45_716 }))
      .toEqual({ t: 1_700_000_000_000, price: 45_716 });
  });
});

describe('goToTimeWindow', () => {
  it('keeps the current time span centred on t', () => {
    const t = 1_700_000_000_000;
    const span = 12 * 3_600_000;
    expect(goToTimeWindow({ t0: 2_000_000_000_000, t1: 2_000_000_000_000 + span }, t))
      .toEqual({ t0: t - span / 2, t1: t + span / 2 });
  });

  it('uses fallbackSpanMs when the view has not been framed yet', () => {
    const t = 1_700_000_000_000;
    const fallback = 4 * 3_600_000;
    expect(goToTimeWindow({ t0: 0, t1: 0 }, t, 30_000, fallback))
      .toEqual({ t0: t - fallback / 2, t1: t + fallback / 2 });
  });

  it('enforces minSpanMs when the current span is narrower', () => {
    const t = 1_700_000_000_000;
    expect(goToTimeWindow({ t0: 100, t1: 500 }, t, 30_000))
      .toEqual({ t0: t - 15_000, t1: t + 15_000 });
  });
});

describe('centeredPriceRange', () => {
  it('centres on a position near the bottom of the candle range while preserving candle-fit height', () => {
    const price = 45_716;
    const candles = { lo: 45_700, hi: 50_700 };
    const out = centeredPriceRange(price, candles, { p0: 88_000, p1: 92_000 });
    const expectedHeight = (candles.hi - candles.lo) * (1 + 2 * GO_TO_PAD);
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(expectedHeight, 8);
  });

  it('centres on a position near the top of the candle range symmetrically', () => {
    const price = 50_690;
    const candles = { lo: 45_700, hi: 50_700 };
    const out = centeredPriceRange(price, candles, { p0: 88_000, p1: 92_000 });
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(5_000 * 1.36, 8);
  });

  it('preserves proportional viewport height when no candles cover the target window yet', () => {
    const price = 45_716;
    const current = { p0: 88_000, p1: 92_000 }; // 4,000 / 90,000 = 4.444%
    const out = centeredPriceRange(price, null, current);
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(4_000 * (price / 90_000), 8);
    // Repeated jumps at the same spot stay identical (idempotent).
    const second = centeredPriceRange(price, null, out);
    expect(second.p0).toBeCloseTo(out.p0, 8);
    expect(second.p1).toBeCloseTo(out.p1, 8);
  });

  it('falls back to the default height share when both candles and current view are unset', () => {
    const price = 45_716;
    const out = centeredPriceRange(price, null, { p0: 0, p1: 0 });
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(price * CENTER_PRICE_SPAN_DEFAULT, 8);
  });

  it('clamps microscopic or flat candle ranges up to the minimum share', () => {
    const price = 45_716;
    const out = centeredPriceRange(price, { lo: 45_715.5, hi: 45_716.5 }, { p0: 45_000, p1: 46_000 });
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(price * CENTER_PRICE_SPAN_MIN, 8);
  });

  it('clamps huge macro candle ranges so p0 stays positive and price stays centred', () => {
    const price = 45_716;
    const out = centeredPriceRange(price, { lo: 15_000, hi: 105_000 }, { p0: 40_000, p1: 50_000 });
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 8);
    expect(out.p1 - out.p0).toBeCloseTo(price * CENTER_PRICE_SPAN_MAX, 8);
    expect(out.p0).toBeGreaterThan(0);
  });

  it('scales cleanly for micro-priced coins', () => {
    const price = 0.000012;
    const out = centeredPriceRange(price, null, { p0: 0, p1: 0 });
    expect((out.p0 + out.p1) / 2).toBeCloseTo(price, 12);
    expect(out.p1 - out.p0).toBeCloseTo(price * CENTER_PRICE_SPAN_DEFAULT, 12);
    expect(out.p0).toBeGreaterThan(0);
  });
});

describe('goToBounds', () => {
  const current = { t0: 1_700_100_000_000, t1: 1_700_186_400_000, p0: 88_000, p1: 92_000 };
  const targetT = 1_700_000_000_000;

  it('keeps plain Go to date behaviour unchanged when no price is supplied', () => {
    const candles = { lo: 45_700, hi: 50_700 };
    const out = goToBounds(current, targetT, candles);
    const pad = (candles.hi - candles.lo) * GO_TO_PAD;
    expect(out.t1 - out.t0).toBe(current.t1 - current.t0);
    expect((out.t0 + out.t1) / 2).toBe(targetT);
    expect(out.p0).toBeCloseTo(candles.lo - pad, 8);
    expect(out.p1).toBeCloseTo(candles.hi + pad, 8);
  });

  it('preserves current price bounds on plain Go to when no candles cover the window', () => {
    const out = goToBounds(current, targetT, null);
    expect(out.p0).toBe(current.p0);
    expect(out.p1).toBe(current.p1);
  });

  it('centres both time and price when a target price is supplied', () => {
    const out = goToBounds(current, targetT, { lo: 45_700, hi: 50_700 }, { price: 45_716 });
    expect(out.t1 - out.t0).toBe(current.t1 - current.t0);
    expect((out.t0 + out.t1) / 2).toBe(targetT);
    expect((out.p0 + out.p1) / 2).toBeCloseTo(45_716, 8);
  });

  it('falls back to plain candle-fit if a non-positive or NaN price is passed', () => {
    const candles = { lo: 45_700, hi: 50_700 };
    const plain = goToBounds(current, targetT, candles);
    expect(goToBounds(current, targetT, candles, { price: 0 })).toEqual(plain);
    expect(goToBounds(current, targetT, candles, { price: Number.NaN })).toEqual(plain);
  });
});

describe('overviewFitPrices and sameBounds', () => {
  const bounds = { t0: 1_699_956_800_000, t1: 1_700_043_200_000, p0: 44_700, p1: 46_732 };

  it('keeps the position centred when overview history arrives later', () => {
    const next = overviewFitPrices({ bounds, price: 45_716 }, { lo: 45_700, hi: 50_700 });
    expect((next.p0 + next.p1) / 2).toBeCloseTo(45_716, 8);
    expect(next.p1 - next.p0).toBeCloseTo(5_000 * 1.36, 8);
  });

  it('preserves plain 18%-padded overview fit when pending has no target price', () => {
    const next = overviewFitPrices({ bounds }, { lo: 45_700, hi: 50_700 });
    expect(next.p0).toBeCloseTo(45_700 - 900, 8);
    expect(next.p1).toBeCloseTo(50_700 + 900, 8);
  });

  it('detects whether the user moved or zoomed the view before overview history arrived', () => {
    expect(sameBounds(bounds, { ...bounds })).toBe(true);
    expect(sameBounds({ ...bounds, t0: bounds.t0 + 1 }, bounds)).toBe(false);
    expect(sameBounds({ ...bounds, p0: bounds.p0 - 10 }, bounds)).toBe(false);
  });
});
