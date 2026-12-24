import { readGrouping, type PriceGrouping } from './grouping.ts'; // RTB: fixed price grouping (coin-free multiple)
import { readLevelColor } from './candle-colour.ts'; // RTB: candle level mark colour (#rrggbb or absent)
/**
 * The footprint's own settings (whether it shows is `show.footprint`; the imbalance ratio, minimum and stacked rows are the bar statistics'
 * `barStatOptions`, shared so the strip and the cells agree): what each row prints, whether diagonal imbalances are outlined, and whether
 * stacked imbalances and each candle's point of control run on as zones and lines until price reaches them.
 */
export interface FootprintSettings {
  /** What a row prints: sold × bought, their difference, their sum, or nothing. */
  text: 'split' | 'delta' | 'total' | 'none';
  diagonal: boolean;
  zones: boolean;
  nakedPoc: boolean;
  /**
   * Whose trades the footprint (and the bar statistics, which read it) counts: the chart market's, or every market the flow views count
   * (the venues switched on, inside the Spot / Perp filter: `flowIds`) added together on the chart market's candles, or the markets picked
   * (`customMarkets.footprint`, market-choice.ts), whatever the chips and the filter say.
   */
  markets: 'chart' | 'all' | 'custom';
  /**
   * How a row's bar length follows its volume (every row has one, as long as its volume against the busiest row in view): in proportion, by
   * its square root, or by its logarithm (`barFraction`). The venue pieces of a bar keep their shares of it.
   */
  widths: 'linear' | 'sqrt' | 'log';
  // RTB: number colours and bar intensity, both saved with the footprint's other settings and carried in layouts.
  /** How row numbers are coloured: neutral text, or each side's own candle colour (sold falling, bought rising). */
  numbers: 'neutral' | 'sides';
  /** How strongly row bars show: strong is the original opacity, medium 60 % of it and soft 35 %. */
  bars: 'strong' | 'medium' | 'soft';
  candlePoc?: boolean; // RTB: per-candle point of control, optional so the baseline defaults literal stays untouched
  candleValue?: boolean; // RTB: per-candle value area, optional so the baseline defaults literal stays untouched
  /** RTB: colour of the bracket, POC block and row line (`#rrggbb`); absent = the theme's profile colour. */
  levelColor?: string;
  /** RTB: fixed price grouping as a multiple of the recorded fine step, or `auto` (optional: absent reads as auto). */
  grouping?: PriceGrouping;
  /** RTB: how each price row is drawn: absent is the original sold | bought bars; our style table owns the others. */
  style?: FootprintStyle;
  /** RTB: printed number size: absent is Normal (10.5 px), medium 12.5 px, large 14.5 px. */
  numberSize?: 'medium' | 'large'; // RTB: absent is Normal
  /** RTB: exhaustion at the extremes mark, aggressive volume shrinking into an extreme (optional, absent = off). */
  signalExhaustion?: boolean;
  /** RTB: unusual cell mark, a row much busier than in recent candles (optional, absent = off). */
  signalUnusual?: boolean;
  /** RTB: large orders in their cell mark, recorded market orders from the floor (optional, absent = off). */
  signalOrders?: boolean;
  /** RTB: point-of-control path between candles (optional, absent = off). */
  signalPocPath?: boolean;
  /** RTB: smallest large order in BTC dollars; absent = $25,000 (validated from the page's size floor). */
  signalMinOrderUsd?: number;
}

/** RTB: our footprint row styles, one per file under `styles/`; the original bars are the absence of this setting. */
export type FootprintStyle = 'delta' | 'volume' | 'cells';

/** Diagonal imbalances outlined, the numbers as before; zones and naked points of control off until chosen; every venue added together (2026-10-13). RTB: numbers by side and medium bars by default. */
export const FOOTPRINT_DEFAULTS: Readonly<FootprintSettings> = { text: 'split', diagonal: true, zones: false, nakedPoc: false, markets: 'all', widths: 'sqrt', numbers: 'sides', bars: 'medium' };

const flag = (value: unknown, fallback: boolean): boolean => typeof value === 'boolean' ? value : fallback;
// RTB: only our three style ids are accepted; anything else (or absence) reads as the original bars.
const readStyle = (value: unknown): FootprintStyle | undefined => value === 'delta' || value === 'volume' || value === 'cells' ? value : undefined;

export function readFootprint(saved: unknown): FootprintSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof FootprintSettings, unknown>>, d = FOOTPRINT_DEFAULTS;
  const levelColor = readLevelColor(s.levelColor); // RTB: #rrggbb only; anything else reads as absent (the theme's profile colour)
  const style = readStyle(s.style); // RTB: footprint style, absent for the original bars
  const numberSize = s.numberSize === 'medium' || s.numberSize === 'large' ? s.numberSize : undefined; // RTB: absent reads as Normal
  const minOrder = typeof s.signalMinOrderUsd === 'number' && Number.isFinite(s.signalMinOrderUsd) && s.signalMinOrderUsd >= 25_000 && s.signalMinOrderUsd <= 1e10 ? s.signalMinOrderUsd : undefined;
  return {
    text: s.text === 'delta' || s.text === 'total' || s.text === 'none' ? s.text : 'split',
    diagonal: flag(s.diagonal, d.diagonal), zones: flag(s.zones, d.zones), nakedPoc: flag(s.nakedPoc, d.nakedPoc),
    markets: s.markets === 'chart' || s.markets === 'custom' ? s.markets : 'all',
    widths: s.widths === 'linear' || s.widths === 'log' ? s.widths : d.widths,
    numbers: s.numbers === 'neutral' ? 'neutral' : d.numbers, // RTB: missing or invalid reads as sides
    bars: s.bars === 'strong' || s.bars === 'soft' ? s.bars : d.bars, // RTB: missing or invalid reads as medium
    candlePoc: flag(s.candlePoc, false), candleValue: flag(s.candleValue, false), // RTB: old saves/layouts and defaults read as off (explicit false normalizes layouts)
    grouping: readGrouping(s.grouping), // RTB: old saves/layouts and unknown values read as auto
    ...(style ? { style } : {}), // RTB: omitted while the original bars are used, so old saves and defaults stay identical
    ...(levelColor ? { levelColor } : {}), // RTB: omitted while the theme's profile colour is used, so old saves and defaults stay identical
    ...(numberSize ? { numberSize } : {}), // RTB: omitted while Normal, so old saves and defaults stay identical
    // RTB: signals off by default; false/absent adds no key
    ...(s.signalExhaustion === true ? { signalExhaustion: true } : {}),
    ...(s.signalUnusual === true ? { signalUnusual: true } : {}),
    ...(s.signalOrders === true ? { signalOrders: true } : {}),
    ...(s.signalPocPath === true ? { signalPocPath: true } : {}),
    ...(minOrder !== undefined ? { signalMinOrderUsd: minOrder } : {}),
  };
}
