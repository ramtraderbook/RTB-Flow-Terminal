// RTB: the Footprint panel's Signals section (T18/T19): three mark switches, the POC path switch, the smallest
// large order, a small legend of the marks and live one-line notes for cut/uncovered/not-judged answers.
import type { Store } from '../store.ts';
import { el } from '../dom.ts';
import { heading, note, switchRow, sizeRow } from '../ui.ts';
import { t } from '../i18n.ts';
import { paletteOf } from '../theme.ts';
import { ours } from '../../rtb/ui/ours.ts';
import { scaledUsd, unscaledUsd } from '../coin.ts';
import { SIZE_MAX_USD } from '../sizes.ts';
import type { FootprintSettings } from './settings.ts';
import { SIGNAL_ORDER_FLOOR_USD, signalMinOrderUsd, signalSwitches } from './signal-settings.ts';
import { onSignalsStatus, signalsNotJudgedNote, signalsOrdersNote, signalsStatus } from './signal-status.ts';

const ORDER_PRESETS = [25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 1_500_000, 2_000_000, 2_500_000, 5_000_000, 10_000_000];

export type SignalLegendKey = 'exhaustion' | 'unusual' | 'orders' | 'path' | 'zone' | 'untouched';

export function signalLegendItems(): { key: SignalLegendKey; name: string; desc: string }[] {
  return [
    { key: 'exhaustion', name: t('Exhaustion at the extremes'), desc: t('Volume shrinks across 3 or more equal price bands toward the extreme, all counted markets together.') },
    { key: 'unusual', name: t('Unusual cells'), desc: t('Much more volume than the rows of recent candles.') },
    { key: 'orders', name: t('Large orders in their cell'), desc: t('From the chosen size: at most the strongest 3 rows of a candle by the sum of its large orders, a solid side-coloured pennant over a panel-colour halo.') },
    { key: 'path', name: t('Point-of-control path between candles'), desc: t('A thin line joining consecutive exact candles\' points of control, with a node where they join.') },
    { key: 'zone', name: t('Stacked imbalance zones'), desc: t('Already exists: a faint band that runs on to the right.') },
    { key: 'untouched', name: t('Untouched points of control'), desc: t('Already exists: a dotted line that runs on to the right.') },
  ];
}

/** Inline SVG for one legend entry, matching the system B artboard shapes (neutral by default, side colours for orders, profile colour for the path). */
export function signalLegendSvg(key: SignalLegendKey, palette: { text: string; muted: string; poc: string; candleUp: string; candleDown: string; panel: string }): string {
  const neutral = palette.text, muted = palette.muted;
  switch (key) {
    case 'exhaustion': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><rect x="19.5" y="4.4" width="11" height="2.2" rx="1.1" fill="${neutral}" opacity="0.88"/><rect x="19.5" y="9.9" width="7.5" height="2.2" rx="1.1" fill="${neutral}" opacity="0.88"/><rect x="19.5" y="15.4" width="4" height="2.2" rx="1.1" fill="${neutral}" opacity="0.88"/><line x1="19" y1="4" x2="19" y2="18" stroke="${muted}" stroke-width="1" opacity="0.5"/></svg>`;
    case 'unusual': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><rect x="7" y="6.5" width="22" height="9" rx="1" fill="${neutral}" opacity="0.1"/><rect x="22" y="6.5" width="6.8" height="9" rx="2" fill="${neutral}" opacity="0.9"/></svg>`;
    case 'orders': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><line x1="10" y1="3" x2="10" y2="19" stroke="${muted}" stroke-width="1" opacity="0.45"/><path d="M 27 6 L 19 2.2 L 19 9.8 Z" fill="${palette.candleDown}" stroke="${palette.panel}" stroke-width="2"/><path d="M 27 6 L 19 2.2 L 19 9.8 Z" fill="${palette.candleDown}"/><path d="M 29 16 L 21 12.2 L 21 19.8 Z" fill="${palette.candleUp}" stroke="${palette.panel}" stroke-width="2"/><path d="M 29 16 L 21 12.2 L 21 19.8 Z" fill="${palette.candleUp}"/></svg>`;
    case 'path': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><line x1="7" y1="15.5" x2="29" y2="15.5" stroke="${palette.poc}" stroke-width="1.3" opacity="0.65"/><polyline points="8,15.5 13,15.5 13,6.5 27,6.5" fill="none" stroke="${palette.poc}" stroke-width="1.7" stroke-linejoin="round"/><circle cx="13" cy="15.5" r="2.6" fill="${palette.poc}" stroke="${palette.panel}" stroke-width="1"/><circle cx="13" cy="6.5" r="2.6" fill="${palette.poc}" stroke="${palette.panel}" stroke-width="1"/></svg>`;
    case 'zone': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><rect x="8" y="6" width="22" height="10" fill="${palette.candleDown}" opacity="0.17"/><line x1="8" y1="6" x2="30" y2="6" stroke="${palette.candleDown}" stroke-width="1" stroke-dasharray="2 2.5" opacity="0.85"/><line x1="8" y1="16" x2="30" y2="16" stroke="${palette.candleDown}" stroke-width="1" stroke-dasharray="2 2.5" opacity="0.85"/></svg>`;
    case 'untouched': return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><line x1="6" y1="11" x2="30" y2="11" stroke="${palette.poc}" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.85"/><circle cx="7" cy="11" r="2.4" fill="${palette.panel}" stroke="${palette.poc}" stroke-width="1.4"/></svg>`;
  }
}

export function buildSignalLegend(store: Store): HTMLElement {
  const palette = paletteOf(store.state.theme);
  const box = el('div', { class: 'signal-legend' });
  for (const item of signalLegendItems()) {
    const ico = el('span', { class: 'signal-legend-ico' });
    ico.innerHTML = signalLegendSvg(item.key, palette);
    box.append(el('span', { class: 'signal-legend-item' },
      ico,
      el('span', { class: 'signal-legend-text' }, el('b', { textContent: item.name }), el('span', { textContent: item.desc }))));
  }
  return box;
}

/** The Footprint panel's Signals section rows (heading through legend/notes), kept pure of drawing. */
export function footprintSignalRows(store: Store, rebuild: () => void): HTMLElement[] {
  const fp = store.state.footprint, sw = signalSwitches(fp);
  const set = (change: Partial<FootprintSettings>): void => { store.set({ footprint: { ...store.state.footprint, ...change } }); };
  const notJudgedNote = el('p', { class: 'panel-note', hidden: true });
  const ordersNote = el('p', { class: 'panel-note', hidden: true });
  const syncNotes = (): void => {
    const state = store.state, cur = signalSwitches(state.footprint), st = signalsStatus();
    const live = state.show.footprint && (cur.exhaustion || cur.unusual || cur.orders || cur.pocPath);
    const n1 = live ? signalsNotJudgedNote(st) : null;
    const n2 = live && cur.orders ? signalsOrdersNote(st) : null;
    notJudgedNote.hidden = !n1; if (n1 && notJudgedNote.textContent !== n1) notJudgedNote.textContent = n1;
    ordersNote.hidden = !n2; if (n2 && ordersNote.textContent !== n2) ordersNote.textContent = n2;
  };
  const offStatus = onSignalsStatus(() => { if (!notJudgedNote.isConnected) { offStatus(); return; } syncNotes(); });
  const setFlag = (change: Partial<Pick<FootprintSettings, 'signalExhaustion' | 'signalUnusual' | 'signalOrders' | 'signalPocPath'>>): void => {
    set(change); syncNotes();
  };
  syncNotes();
  return [
    heading(ours(t('Signals'))),
    switchRow(ours(t('Exhaustion at the extremes')), t('Marks 3 or more equal price bands in the outer 15% of the candle whose aggressive volume shrinks toward the extreme (buys at the high, sells at the low), all counted markets together; boundary rows are split by price. Hollow when approximate; not judged where the range is too small to give every band a row.'), sw.exhaustion, on => setFlag({ signalExhaustion: on })),
    switchRow(ours(t('Unusual cells')), t('Marks at most the 3 strongest rows of a candle whose volume is much more than the rows of recent candles: over 3.5 standard deviations above the mean of the rows of the previous 30 fully recorded closed candles inside a recent stretch (at least 12 rows, all prices pooled). Hollow when approximate.'), sw.unusual, on => setFlag({ signalUnusual: on })),
    switchRow(ours(t('Large orders in their cell')), t('Marks at most the strongest 3 rows of a candle by the sum of their recorded market orders from this size up (a buy at its lowest fill, a sell at its highest): a solid pennant in its side\'s colour over a panel-colour halo, hollow when approximate. The hover still tells the large orders of any row. A cut or missing answer is said in the note and the hover.'), sw.orders, on => setFlag({ signalOrders: on })),
    switchRow(ours(t('Point-of-control path between candles')), t('Draws a thin line along each exact candle\'s point-of-control row base and across the gap to the next exact candle, with a node where they join; broken where a candle has no point of control or is incomplete.'), sw.pocPath, on => setFlag({ signalPocPath: on })),
    sizeRow(
      ours(t('Smallest large order')),
      t('Recorded market orders from this size up are marked in their row (coin-scaled, never under $25,000: the recording keeps large orders from there).'),
      { sign: '≥', value: scaledUsd(signalMinOrderUsd(fp)), presets: ORDER_PRESETS.map(scaledUsd), min: scaledUsd(SIGNAL_ORDER_FLOOR_USD), max: scaledUsd(SIZE_MAX_USD), hint: t('From {min}.', { min: `$${Math.round(scaledUsd(SIGNAL_ORDER_FLOOR_USD) / Math.max(1, scaledUsd(1)))}` }) },
      v => { set({ signalMinOrderUsd: unscaledUsd(v) }); rebuild(); syncNotes(); },
    ),
    note(t('Default $1.5M (BTC-sized): on a live day of BTC, with at most 3 rows a candle, it marked about 0.4 rows a candle at 1m, 1.3 at 5m, 2.4 at 15m and 3 at 1h; choose any size from $25,000 up.')),
    buildSignalLegend(store),
    notJudgedNote,
    ordersNote,
    note(t('Unusual cells, large orders and the point-of-control path are read from the footprint rows on the grouping drawn now, in dollars; exhaustion reads its own fine load (above). They are not tick-level facts and prove no pull or hidden order. Large orders mark at most the strongest 3 rows of a candle by the sum of its large orders, reuse the prints the page holds from $25,000 up, and their hover tells every row; a cut answer, a print book not loaded yet or coverage that does not reach a candle or size is said above, never silently.')),
  ];
}
