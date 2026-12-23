// RTB: our own per-load cache of per-candle values, computed only when candlePoc or candleValue is on (never on the marks baseline).
import type { FootprintData } from '../panes/footprint.ts';
import type { FootprintSettings } from './settings.ts';
import type { Bar } from './types.ts';
import { valueOf, type CandleValue } from './value.ts';

const EMPTY: ReadonlyMap<number, CandleValue> = new Map();

/**
 * Candle POC / value area per bar for one loaded data version and row step, keyed like the marks. `computations` counts the per-bar
 * work so tests can prove nothing runs while both switches are off. The optional compute is for tests.
 */
export class CandleValueCache {
  #key = '';
  #values: ReadonlyMap<number, CandleValue> = EMPTY;
  computations = 0;
  constructor(private readonly compute: (bar: Bar, step: number) => CandleValue | null = valueOf) {}
  get(data: FootprintData, settings: Pick<FootprintSettings, 'candlePoc' | 'candleValue'>): ReadonlyMap<number, CandleValue> {
    if (!(settings.candlePoc || settings.candleValue) || !(data.step > 0)) return EMPTY;
    const key = `${data.version}|${data.step}`;
    if (key !== this.#key) {
      this.#key = key;
      const next = new Map<number, CandleValue>();
      for (const bar of data.bars.values()) {
        this.computations++;
        const value = this.compute(bar, data.step);
        if (value) next.set(bar.t, value);
      }
      this.#values = next;
    }
    return this.#values;
  }
}

/** The page's shared cache (heat-pane's overlay painter and hover helper). */
export const candleValueCache = new CandleValueCache();
