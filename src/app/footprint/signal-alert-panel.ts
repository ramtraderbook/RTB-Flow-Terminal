// RTB: the Footprint signals' alert switches in the Sounds panel (T21): each writes sounds.panels.footprint, and the
// smallest large order is the same setting the marks read (state.footprint.signalMinOrderUsd).
import type { Store } from '../store.ts';
import { heading, note, numberRow, switchRow } from '../ui.ts';
import { t } from '../i18n.ts';
import { scaledUsd, unscaledUsd } from '../coin.ts';
import { readSounds } from '../sound/rules.ts';
import { ours } from '../../rtb/ui/ours.ts';
import { signalMinOrderUsd } from './signal-settings.ts';
import type { FootprintAlertKind } from './signals/alerts.ts';

const labelOf = (kind: FootprintAlertKind): string =>
  kind === 'exhaustion' ? t('Exhaustion at the extremes') : kind === 'unusual' ? t('Unusual cells') : t('Large orders in their cell');
const tipOf = (kind: FootprintAlertKind): string =>
  kind === 'exhaustion'
    ? t('Marks 3 equal price bands in the outer 15% of the candle whose aggressive volume shrinks toward the extreme (buys at the high, sells at the low), all counted markets together; boundary rows are split by price. Hollow when approximate; not judged where the range is too small to give every band a row.')
    : kind === 'unusual'
      ? t('Marks at most the 3 strongest rows of a candle whose volume is much more than the rows of recent candles: over 3.5 standard deviations above the mean of the rows of the previous 30 fully recorded closed candles inside a recent stretch (at least 12 rows, all prices pooled). Hollow when approximate.')
      : t("Marks at most the strongest 3 rows of a candle by the sum of their recorded market orders from this size up (a buy at its lowest fill, a sell at its highest): a solid pennant in its side's colour over a panel-colour halo, hollow when approximate. The hover still tells the large orders of any row. A cut or missing answer is said in the note and the hover.");

/** Typed number-row value (display / coin-scaled USD) to the stored alert threshold in BTC-sized USD, floor $100,000. */
export const alertMinOrderFromDisplay = (displayUsd: number): number => Math.max(100_000, unscaledUsd(displayUsd));
/** Typed number-row value (display / coin-scaled USD) to the stored marks floor in BTC-sized USD, floor $25,000. */
export const markMinOrderFromDisplay = (displayUsd: number): number => Math.max(25_000, unscaledUsd(displayUsd));

export function footprintAlertRows(store: Store, rerender: () => void): HTMLElement[] {
  const set = (kind: FootprintAlertKind, on: boolean): void => {
    const cur = store.state.sounds;
    store.set({ sounds: readSounds({ ...cur, panels: { ...cur.panels, footprint: { ...cur.panels.footprint, [kind]: on } } }) });
    rerender();
  };
  const fp = store.state.footprint;
  const setOrderMin = (usd: number): void => {
    const cur = store.state.sounds;
    store.set({ sounds: readSounds({ ...cur, panels: { ...cur.panels, footprint: { ...cur.panels.footprint, minOrderUsd: Math.max(100_000, Math.round(usd)) } } }) });
    rerender();
  };
  const rows: HTMLElement[] = [
    heading(ours(t('Footprint signals'))),
    ...(['exhaustion', 'unusual', 'orders'] as const).map(kind => switchRow(ours(labelOf(kind)), tipOf(kind), store.state.sounds.panels.footprint[kind], on => set(kind, on))),
    numberRow(
      ours(t('Smallest order to alert (USD)')),
      t('The order alert fires only for a candle whose marks include a large order at least this size (coin-scaled). Default $5M: on a live day of BTC it gave about 2.3 an hour at 5m and 1.7 at 15m.'),
      { min: scaledUsd(100_000), step: scaledUsd(500_000), value: scaledUsd(store.state.sounds.panels.footprint.minOrderUsd) },
      v => { if (Number.isFinite(v)) setOrderMin(alertMinOrderFromDisplay(v)); },
    ),
    numberRow(
      ours(t('Smallest large order')),
      t('Recorded market orders from this size up are marked in their row (coin-scaled, never under $25,000: the recording keeps large orders from there).'),
      { min: scaledUsd(25_000), step: scaledUsd(100_000), value: scaledUsd(signalMinOrderUsd(fp)) },
      v => { if (Number.isFinite(v)) { store.set({ footprint: { ...store.state.footprint, signalMinOrderUsd: markMinOrderFromDisplay(v) } }); rerender(); } },
    ),
    note(t('Alerts wait two minutes after the candle closes for late trades and fire once for each kind. They read the chart\'s markets and timeframe, need the footprint\'s recorded bars and the same Smallest large order (default $1.5M) and 3-row cap as the marks, and load those bars only while a switch here is on: the Footprint itself need not be shown. The order alert has a size of its own, Smallest order to alert (USD) (default $5M), above the marks\' $1.5M: an order below it marks its row but does not alert.')),
    note(t('They obey Sounds and Notify\'s Panel alerts switch and none fires in a replay. A hidden tab whose timers slow to about once a minute still alerts for the candle that settled since its last tick, never twice for one candle. The 90 s gap is only a heuristic: a phone in a pocket or a suspended tab may miss alerts, and a tab asleep for minutes misses those candles and alerts again from the first candle that settles after it wakes. Unusual cells need the previous 30 recorded candles and the recording keeps a week, so they are not judged on 1d candles.')),
  ];
  return rows;
}
