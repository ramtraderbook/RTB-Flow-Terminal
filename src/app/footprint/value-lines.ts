// RTB: plain hover lines for one candle's POC / VAH / VAL (neutral identity colours: these are levels, not sides).
import { price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';
import type { FootprintSettings } from './settings.ts';
import type { CandleValue } from './value.ts';

/** The switches and reading a popup needs to add the candle's lines. */
export interface CandleLevelLines { settings: Pick<FootprintSettings, 'candlePoc' | 'candleValue'>; value: CandleValue | null; approx: boolean }

/** POC / VAH / VAL lines for a candle when either switch is on; ≈ in front of each figure when approximate. */
export function candleValueLines(settings: Pick<FootprintSettings, 'candlePoc' | 'candleValue'>, value: CandleValue | null, approx: boolean, step: number): InfoLine[] {
  if (!(settings.candlePoc || settings.candleValue) || !value) return [];
  const mark = approx ? '≈ ' : '';
  return [
    { label: t('POC'), text: `${mark}${fmtPrice(value.poc, step)}` },
    { label: t('VAH'), text: `${mark}${fmtPrice(value.vah, step)}` },
    { label: t('VAL'), text: `${mark}${fmtPrice(value.val, step)}` },
  ];
}
