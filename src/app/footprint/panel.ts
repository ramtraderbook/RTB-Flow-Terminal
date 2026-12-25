import type { Store } from '../store.ts';
import { heading, note, numberRow, selectRow, switchRow } from '../ui.ts';
import { helpButton } from '../help.ts';
import { t, tc } from '../i18n.ts'; // RTB: tc for the number-size context key
import { scaledUsd, unscaledUsd } from '../coin.ts';
import type { StatOptions } from '../stat-options.ts';
import type { FootprintSettings } from './settings.ts';
import type { FlowBook } from '../flow-book.ts';
import { marketPicker } from '../market-picker.ts';
import { candleLevelRows } from './candle-levels.ts'; // RTB: per-candle POC / value area setting rows
import { priceGroupingRows } from './grouping-panel.ts'; // RTB: fixed price grouping setting row
import { styleRows } from './style-panel.ts'; // RTB: footprint style row
import { footprintStatsRows } from './stats-preset-panel.ts'; // RTB: Footprint statistics row
import { footprintModeRows } from './mode-panel.ts'; // RTB: footprint mode section
import { footprintSignalRows } from './signal-panel.ts'; // RTB: footprint signals section
import { ours, oursNote } from '../../rtb/ui/ours.ts'; // RTB: mark fork-added control labels and foot note
import { readNumberSize } from './number-size.ts'; // RTB: printed number size setting
import { applyFootprintNumberSize } from '../../rtb/mode/footprint-mode-runtime.ts'; // RTB: mode-aware number size control

/**
 * The Footprint panel: its first row shows or hides the footprint (the Bar stats table has its own switch); then what each row prints, and the
 * imbalances: whether diagonal ones are outlined, and the ratio, minimum, empty-row rule and stacked rows, which are the bar statistics' too.
 */
export function buildFootprintPanel(store: Store, flow: FlowBook | null, tools: HTMLElement, body: HTMLElement, rebuild: () => void): void {
  const fp = store.state.footprint, o = store.state.barStatOptions;
  const set = (change: Partial<FootprintSettings>): void => { store.set({ footprint: { ...store.state.footprint, ...change } }); };
  const setOptions = (change: Partial<StatOptions>): void => { store.set({ barStatOptions: { ...store.state.barStatOptions, ...change } }); };
  tools.append(helpButton('footprint'));
  const foot = oursNote(); // RTB: foot line near the first rows of the panel
  body.append(
    switchRow(t('Show the footprint'), t('Zoom in on the candles to see, at each price, what was sold and bought at market.'), store.state.show.footprint, on => { store.set({ show: { ...store.state.show, footprint: on } }); rebuild(); }),
    ...footprintStatsRows(store), // RTB: Footprint statistics row
    ...(foot ? [note(t('* added by RTB Flow Terminal'))] : []), // RTB: foot line for fork-added labels (key requested here for the src/app text scan)
    ...footprintModeRows(), // RTB: footprint mode section
    heading(t('Markets')),
    selectRow(t('Count'), t('Whose market orders the footprint and the bar statistics count.'), [['all', t('Aggregated: every market switched on')], ['chart', t('The chart market')], ['custom', t('Chosen markets')]], fp.markets, v => { set({ markets: v === 'chart' || v === 'custom' ? v : 'all' }); rebuild(); }),
    ...(fp.markets === 'custom'
      ? [note(t('The markets ticked below are added together onto the chart market\'s candles, whatever the venue chips and the Spot / Perp filter say; with none ticked, none is counted. Each market\'s trades stay at its own prices, so a USD spot market can sit 10 basis points or more from the perpetuals. The bar statistics\' oi chg row counts the OI pane\'s markets.')), marketPicker(store, flow, 'footprint')]
      : [note(t('Aggregated adds every market whose venue is switched on, inside the Spot / Perp filter, onto the chart market\'s candles. Each market\'s trades stay at its own prices: perpetuals trade within a few basis points of each other, but USD spot markets can sit 10 basis points or more away, so choose Perp in the filter to keep the rows sharp. Open interest in the bar statistics stays the OI pane\'s market.'))]),
    heading(t('Cells')),
    ...styleRows(store), // RTB: footprint style row
    selectRow(t('Numbers'), t('What each row prints once the candles are wide enough.'), [['split', t('Sold × bought')], ['delta', t('Delta')], ['total', t('Total')], ['none', t('None')]], fp.text, v => set({ text: v === 'delta' || v === 'total' || v === 'none' ? v : 'split' })),
    // RTB: number size row (pure helper for the setting and fallback note)
    selectRow(ours(t('Number size')), t('How large the footprint\'s printed numbers are: Normal is the original 10.5 px, Medium 12.5 px and Large 14.5 px. With a fixed Price grouping whose rows are too short or too narrow for the chosen size, numbers draw at the largest smaller size that fits (Normal at worst); Auto grouping coarsens rows to keep them tall enough. Outside Footprint mode this is your own setting; inside the mode the mode\'s Number size setting applies.'), [['normal', t('Normal')], ['medium', tc('Medium', 'number size')], ['large', t('Large')]], readNumberSize(fp.numberSize), v => { if (applyFootprintNumberSize(store, v)) rebuild(); }), // RTB: fork-added row
    // RTB: number colours and bar intensity (both validated like every footprint setting).
    selectRow(ours(t('Number colours')), t('Colour the numbers by side: sold in the falling colour and bought in the rising colour, or keep them all neutral in the text colour. Every number has a thin contour in the background colour so it reads over any bar.'), [['neutral', t('Neutral')], ['sides', t('By side')]], fp.numbers, v => set({ numbers: v === 'neutral' ? 'neutral' : 'sides' })), // RTB: fork-added row
    selectRow(t('Bar width'), t('Every row has a bar as long as its volume against the busiest row in view: in proportion, by the square root (small rows show, the busiest is not far longer) or by the logarithm (small rows show most).'), [['linear', t('In proportion')], ['sqrt', t('Square root')], ['log', t('Logarithmic')]], fp.widths, v => set({ widths: v === 'linear' || v === 'log' ? v : 'sqrt' })),
    selectRow(ours(t('Bar intensity')), t('Controls how strongly a row\'s bar stands out over the chart: Strong is the full opacity, Medium and Soft let the numbers read clearly while the imbalance keeps its colour.'), [['strong', t('Strong')], ['medium', tc('Medium', 'footprint strength')], ['soft', t('Soft')]], fp.bars, v => set({ bars: v === 'strong' || v === 'soft' ? v : 'medium' })), // RTB: fork-added row
    ...priceGroupingRows(store, grouping => set({ grouping })), // RTB: fixed price grouping row + live fallback note
    heading(t('Imbalances')),
    switchRow(t('Mark diagonal imbalances'), t('Outline a row\'s sells where they are at least the ratio times the buys one row up, and its buys against the sells one row down.'), fp.diagonal, diagonal => set({ diagonal })),
    numberRow(t('Imbalance ratio'), t('A level counts as imbalanced when its volume is at least this many times the opposite volume one row away'), { min: 1, step: 0.5, value: o.imbRatio }, v => setOptions({ imbRatio: Math.max(1, v) })),
    numberRow(t('Imbalance min USD'), t('Ignore imbalanced levels smaller than this'), { min: 0, step: scaledUsd(1000), value: scaledUsd(o.imbMinUsd) }, v => setOptions({ imbMinUsd: unscaledUsd(Math.max(0, v)) })),
    switchRow(t('Count against an empty row'), t('A row beside one where nothing traded, inside the candle, counts as imbalanced however small it is (from the minimum).'), o.imbZeros, imbZeros => setOptions({ imbZeros })),
    numberRow(t('Stacked rows'), t('Adjacent imbalanced rows on one side that count as a stack'), { min: 2, step: 1, value: o.stackedN }, v => setOptions({ stackedN: Math.max(2, Math.round(v)) })),
    note(t('The ratio, the minimum and the stacked rows are the bar statistics\' too. Imbalances are read on the rows shown: zooming changes the row size, and with it which rows stand out.')),
    ...candleLevelRows(fp, set), // RTB: per-candle point of control and value area settings
    ...footprintSignalRows(store, rebuild), // RTB: footprint signals section
    heading(t('Running on')),
    switchRow(t('Stacked imbalance zones'), t('A band where a closed candle stacked imbalances on one side (support from buys, resistance from sells), until a later candle trades into it.'), fp.zones, zones => set({ zones })),
    switchRow(t('Untouched points of control'), t('Each closed candle\'s busiest row, dotted to the right edge while no later candle has traded through it.'), fp.nakedPoc, nakedPoc => set({ nakedPoc })),
    note(t('Both show while the footprint does, and whether a later candle reached them is read from the candles of the market on the chart.')),
  );
}
