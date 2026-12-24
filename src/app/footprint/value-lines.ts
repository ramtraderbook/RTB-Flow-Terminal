// RTB: plain hover lines for one candle's POC / VAH / VAL (neutral identity colours: these are levels, not sides).
import { price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import { layoutInfo, type InfoLine } from '../infobox.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { rowCellLines, type FootprintData, type RowCell } from '../panes/footprint.ts';
import type { Bar } from './types.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox, type CandleValue } from './value.ts';

/**
 * POC / VAH / VAL lines for a candle when either switch is on; ≈ in front when approximate. POC is the busiest row's middle price
 * (formatted with half-step decimals so it never rounds to a row edge); VAH/VAL are row edges. When the formatter's precision cap makes
 * the midpoint and an edge print equal (absurdly small steps), the POC line falls back to the row's low–high text. When the value area
 * cannot be read (sparse rows beyond the shared profile range), only the POC line is added.
 */
export function candleValueLines(settings: Pick<FootprintSettings, 'candlePoc' | 'candleValue'>, value: CandleValue | null, approx: boolean, step: number): InfoLine[] {
  if (!(settings.candlePoc || settings.candleValue) || !value) return [];
  const mark = approx ? '≈ ' : '';
  const lowText = fmtPrice(value.pocLow, step), highText = fmtPrice(value.pocLow + step, step), midText = fmtPrice(value.poc, step / 2);
  const pocText = midText === lowText || midText === highText ? `${lowText}–${highText}` : midText;
  const lines: InfoLine[] = [{ label: t('POC'), text: `${mark}${pocText}` }];
  if (value.val !== null && value.vah !== null) {
    lines.push({ label: t('VAH'), text: `${mark}${fmtPrice(value.vah, step)}` });
    lines.push({ label: t('VAL'), text: `${mark}${fmtPrice(value.val, step)}` });
  }
  return lines;
}

/**
 * Append the candle's POC / VAH / VAL lines to a row popup in place when either switch is on, refitting by reducing the named venue
 * lines if the box would grow past `maxHeight` (pane height less 8 px, the rule the row popup uses). Both switches off: nothing is read,
 * computed or built and `lines` is left untouched. The pieces (not a closure) are passed so the off state allocates nothing.
 */
export function appendCandleLevelLines(lines: InfoLine[], cell: RowCell, bar: Bar, venueLines: number, diagonal: { sell?: number; buy?: number } | undefined,
  markets: number, step: number, tf: string, data: FootprintData, tfMs: number, settings: FootprintSettings, maxHeight: number, cache: CandleValueCache = candleValueCache, sourceNow = pageNow(),
  tail: readonly InfoLine[] = []): void {
  const levels = settings.candlePoc || settings.candleValue;
  if (!levels && !tail.length) return;
  const value = levels ? cache.get(data, settings).get(bar.t) ?? null : null;
  const extra = [
    ...(levels ? candleValueLines(settings, value, valueApprox(bar, bar.t, tfMs, pageNow(), replaying() ? Infinity : sourceNow), step) : []),
    ...tail,
  ];
  if (!extra.length) return;
  const base = (n: number): InfoLine[] => [...rowCellLines(cell, bar, step, tf, diagonal, markets, n), ...extra];
  let n = venueLines, candidate = base(n), height = layoutInfo(() => 0, candidate).height;
  while (height > maxHeight && n > -1) {
    n--;
    candidate = base(n);
    height = layoutInfo(() => 0, candidate).height;
  }
  lines.splice(0, lines.length, ...candidate);
}
