// RTB: plain hover lines for one candle's POC / VAH / VAL (neutral identity colours: these are levels, not sides).
import { price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import { layoutInfo, type InfoLine } from '../infobox.ts';
import { pageNow } from '../replay/clock.ts';
import type { FootprintData } from '../panes/footprint.ts';
import type { Bar } from './types.ts';
import type { FootprintSettings } from './settings.ts';
import { candleValueCache, type CandleValueCache } from './value-cache.ts';
import { valueApprox, type CandleValue } from './value.ts';

/**
 * POC / VAH / VAL lines for a candle when either switch is on; ≈ in front when approximate. POC is the busiest row's middle price
 * (formatted with half-step decimals so it never rounds to a row edge); VAH/VAL are row edges. When the value area cannot be read
 * (sparse rows beyond the shared profile range), only the POC line is added.
 */
export function candleValueLines(settings: Pick<FootprintSettings, 'candlePoc' | 'candleValue'>, value: CandleValue | null, approx: boolean, step: number): InfoLine[] {
  if (!(settings.candlePoc || settings.candleValue) || !value) return [];
  const mark = approx ? '≈ ' : '';
  const lines: InfoLine[] = [{ label: t('POC'), text: `${mark}${fmtPrice(value.poc, step / 2)}` }];
  if (value.val !== null && value.vah !== null) {
    lines.push({ label: t('VAH'), text: `${mark}${fmtPrice(value.vah, step)}` });
    lines.push({ label: t('VAL'), text: `${mark}${fmtPrice(value.val, step)}` });
  }
  return lines;
}

/**
 * Append the candle's POC / VAH / VAL lines to a row popup in place when either switch is on, refitting by reducing the named venue
 * lines (`base`) if the box would grow past `maxHeight` (pane height less 8 px, the rule the row popup uses). Both switches off:
 * nothing is read or computed and `lines` is left untouched.
 */
export function appendCandleLevelLines(lines: InfoLine[], base: (venueLines: number) => InfoLine[], venueLines: number, bar: Bar, data: FootprintData,
  step: number, tfMs: number, settings: FootprintSettings, maxHeight: number, cache: CandleValueCache = candleValueCache): void {
  if (!(settings.candlePoc || settings.candleValue)) return;
  const value = cache.get(data, settings).get(bar.t) ?? null;
  const extra = candleValueLines(settings, value, valueApprox(bar, bar.t, tfMs, pageNow()), step);
  if (!extra.length) return;
  let n = venueLines, candidate = [...base(n), ...extra], height = layoutInfo(() => 0, candidate).height;
  while (height > maxHeight && n > -1) {
    n--;
    candidate = [...base(n), ...extra];
    height = layoutInfo(() => 0, candidate).height;
  }
  lines.splice(0, lines.length, ...candidate);
}
