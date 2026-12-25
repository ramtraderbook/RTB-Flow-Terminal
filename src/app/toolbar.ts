import { TIMEFRAMES } from './hub.ts';
import type { Drawn } from './candle-switch.ts';
import { paletteOf, themeKey } from './theme.ts';
import type { LookSnapshot } from './look.ts';
import { openLookStudio } from './look-studio.ts';
import type { StudioPart, StudioPartTell, StudioView } from './look-view.ts';
import type { MiniLive } from './look-scene.ts';
import { buildThemeEditor, newThemeEditorState } from './theme-editor.ts';
import { openMyData } from './backup-panel.ts';
import { AVAILABLE_LAYERS, flippedTheme, readCellDetails, themeChange, type Store, type AppState, type CellDetails, type Layer, type PhoneTape } from './store.ts';
import { VPN_HINT, VenueNotice, blockedVenues, idleText, idleVenues } from './venue-notice.ts';
import type { VenueEntry } from './source.ts';
import { clock, usd, zoneName } from './format.ts';
import { amount, coinText } from './units.ts';
import { venueLabel } from './panes/ladder-pane.ts';
import { el, setHidden } from './dom.ts';
import { BAR_ZOOM_FLOOR, DEFAULT_COLLAPSE_ORDER, ROWS_ORDER, arrangeBar, planBarCollapse, type BarFit } from './bar-fit.ts';
import {
  BAR_CONTROLS, CONTROL_BY_ID, isCustomDeckId, paneControlId, tfControlId,
  type BarControlId, type BarDeckId,
} from './bar/catalog.ts';
import {
  BAR_SPEC_KEY, defaultBarSpec, diffBarSpecs, hasCustomDeckOrder, isDefaultBarSpec,
  loadBarSpec, parseProposedBarSpec, planDeckRows, saveBarSpec, showControl,
  type BarDeckSpec, type BarDiffSummary, type BarSpec,
} from './bar/spec.ts';
import { BarUsageTracker, computeBarSuggestions, usageSummaryForAi } from './bar/usage.ts';
import { BarEditor, buildOffBarPanel, deckTitleOf, markSegGrid, type BarSwitch } from './bar/editor.ts';
import type { BarFitSnapshot } from './bar/prompt.ts';
import { lazy } from './lazy.ts';
import { alignRows } from './ui/fit-grid.ts';
import { setTip } from './tip.ts';
import { InstallButton } from './install.ts';
import { BarQuote, type QuoteForm } from './bar-quote.ts';
import { toggleAuthor } from './author.ts';
import { PLUS_NAME, togglePlus } from './plus/panel.ts';
import { plusKey } from './plus/button.ts';
import { shotKey, takePicture } from './screenshot/button.ts';
import { plus } from './plus/pass.ts';
import { plusPlaced } from './plus/config.ts';
import { plusLit } from './plus/tiers.ts';
import { mayDownload } from './data/access.ts';
import type { SetId } from './data/csv.ts';
import { HELP, helpButton, setTourStarter, showGuide, showTour, type HelpId } from './help.ts';
import { openVenueDialog } from './venue-dialog.ts';
import type { VenueControl } from './source.ts';
import { coverage } from './panes/levels-data.ts';
import { SCOPE_OPTIONS, activeIds, chipClick, heatmapSourceOf, kindOf, scopeCounts, scopedOut } from './scope.ts';
import { HIGHLIGHT_LIMITS } from './anomaly.ts';
import { rangeRow, switchRow, note, togglePanel, openPanel, checkRow, heading, selectRow, numberRow, openedPanel, button, sizeRow } from './ui.ts';
import { SIZE_MAX_USD } from './sizes.ts';
import { showPatch, togglePatch, type Feature } from './shortcuts.ts';
import { buildKeysPanel } from './keys-panel.ts';
import { buildGallery, newGalleryState } from './layouts/gallery.ts';
import type { LayoutActions } from './layouts/actions.ts';
import { TourInvite } from './tour/invite.ts';
import { UpdateNotice } from './update-notice.ts';
import { toggleNews } from './news/panel.ts';
import { newsSeen } from './news/seen.ts';
import type { BuildAnswer } from './update-check.ts';
import { clampGoTo, formatDateTime, parseDateTime } from './price-line.ts';
import { ABSORPTION_LIMITS, type AbsorptionSettings } from './absorption.ts';
import { BUBBLE_LIMITS, BUBBLE_MINIMUMS, type BubbleSettings } from './prints.ts';
import { LIQUIDATION_LIMITS, LIQUIDATION_MINIMUMS, coverageLines, type LiquidationSettings } from './liquidations.ts';
import { buildKeyLevelPanel } from './keylevels/panel.ts';
import { buildLiqLevelPanel, releaseLiqLevelPanel } from './liq-panel.ts';
import type { LiqLevelsSource } from './liq-levels.ts';
import { liqLevelsUrl } from './liq-url.ts';
import { compareLocked, curveOf, groupName, kindName, plusOn, viewKey, type LiqCurve } from './liq-view.ts';
import { LEVEL_STYLES, LIQ_CONTRAST, contrastLut, liqMapOff, drawnFrom, hotColour, rampBackground, sideColours, stepAmounts, whoColours, type LevelStyle } from './liq-heat.ts';
import { drawLookPicture, STYLE_CUT } from './liq-look-pic.ts';
import { SKIRON_SINCE } from './inner/files.ts';
import { SKIRON, type SkironKey } from './inner/skiron-chart.ts';
import { layerTip, LAYER_NAMES, liqMapHere, LIQ_ACROSS, LIQ_LOOK_NAME_MAX, LIQ_LOOKS, LIQ_MAP_DEFAULTS, LIQ_OPACITY, LIQ_SAVED_MAX, drawsAs, lookOf, lookScaleOf, savedLookOf, withLook, type LiqLookId, type LiqLookScale, type LiqSavedLook, LIQ_SIDE_SCALES, LIQ_SIDES, MAP_KINDS, type LiqAcross, type LiqSideScale, liqMapCaption, liqMapShown, MAP_TRADERS, pressMapShow, tradersName, tradersOf, type MapTraders, type LiqMapSettings, type LiqScaleDrawn, type LiqSides } from './liq-map.ts';
import { LANE_SHADINGS, type LaneShading } from './liq-math.ts';
import { lookWords } from './levels-look.ts';
import type { AnchorSnapshot } from './traded/anchor.ts';
import type { Anchor } from './anchors/anchors.ts';
import type { ProfileAnchorStart } from './traded/anchor.ts';
import { buildVwapPanel, type DrawnFrom, type RollingReach, type RuleStart, type VwapMarkets, type WhaleInfo } from './vwap/panel.ts';
import { buildTpoPanel, type TpoInfo } from './tpo/panel.ts';
import { buildFootprintPanel } from './footprint/panel.ts';
import type { FlowBook } from './flow-book.ts';
import type { KeyLevelHistory } from './keylevels/history.ts';
import { INLINE_CHIPS, chipPlan, exchangeGroups } from './chips.ts';
import { openMenu, type MenuItem } from './menu.ts';
import { setSelectPreview } from './touch-select.ts';
import { buildCandleColorsPanel } from './candle-colours-panel.ts';
import { buildSoundPanel } from './sound/panel.ts';
import type { Sounds } from './sound/sounds.ts';
import type { Alerts } from './sound/alerts.ts';
import type { Panel } from './ui.ts';
import { HEAT_STYLES, legendBackground, type HeatStyleId } from './heatmap/lut.ts';
import { HEAT_LIT, readHeatLit, readHeatScale, type HeatScale } from './heatmap/scales.ts';
import { readBookLevels } from './heatmap/gl.ts';
import { CONTRAST } from './heatmap/window.ts';
import { CHART_HIDDEN, CHART_TYPES, chartChoiceName, chartChoiceOf, chartChoicePatch, chartTypeGlyph, chartTypeName, chartTypeTip, readChartChoice, type ChartChoice } from './chart-type.ts';
import { compactBar, isCoarse, isPhone, layoutMode, onLayoutMode } from './device.ts';
import { DOCK_TABS, axisOf, type DockTab } from './dock.ts';
import { sheetPlan, type SheetPlan } from './sheet-plan.ts';
import { createLevelsControl, levelsMap, type LevelsControl } from './levels-control.ts';
import { effectiveChoice, isHandheldPhone, savesData, type PhoneHistory } from './history-window.ts';
import { closeSheet, openSheet, type Sheet } from './sheet.ts';
import { toast } from './toast.ts';
import { wakeLockSupported } from './wake.ts';
import { LANGUAGES, language, pickLanguage, saveLanguage, savedLanguage } from './i18n.ts';
import { t, tc, tn } from './i18n.ts';
import { coinChoice, currentCoin, scaledUsd, unscaledUsd } from './coin.ts';
import { buildTradedPanel } from './traded/panel.ts';
import type { ProfileRoom } from './traded/arrange.ts';
import { venueMark } from './venue-marks.ts';
import { readWaveStrength } from './glass/waves.ts';
import { SURFACE_GLASSES, tuned, type GlassSettings, type SurfaceGlass } from './glass/surface.ts';
import type { Notify } from './notify/notify.ts';
import { buildNotifyPanel } from './notify/panel.ts';
import type { DrawController } from './draw/controller.ts';
import { gridStepFor } from '../shared/grid.ts';

/** How a timeframe is said in a tooltip. */
const TIMEFRAME_NAMES: Readonly<Record<string, string>> = { '1m': t('1-minute'), '5m': t('5-minute'), '15m': t('15-minute'), '30m': t('30-minute'), '1h': t('1-hour'), '4h': t('4-hour'), '1d': t('Daily') };
const timeframeTip = (tf: string): string => t('{timeframe} candles. The footprint, the bar stats and the open-interest bars follow this too.', { timeframe: TIMEFRAME_NAMES[tf] ?? tf });
/** Why the Spot or Perp filter hides a venue, in the words for that venue's kind (a venue of the other kind, or one that is neither). */
function hiddenByFilter(venue: string, kind: 'spot' | 'perp' | null, scope: string): string {
  const back = scope === 'spot';
  if (kind === 'perp' && back) return t('{venue} is a perpetual venue, so the Spot filter hides it. Click to show it: the filter goes back to Both.', { venue });
  if (kind === 'spot') return t('{venue} is a spot venue, so the Perp filter hides it. Click to show it: the filter goes back to Both.', { venue });
  return back ? t('{venue} is an unclassified venue, so the Spot filter hides it. Click to show it: the filter goes back to Both.', { venue }) : t('{venue} is an unclassified venue, so the Perp filter hides it. Click to show it: the filter goes back to Both.', { venue });
}
// Liquidation levels are not a layer but the Chart deck's Liq levels, drawn over the heatmap.
/** The layers the menu offers (the ones with no data source are left out: nothing in the menu says "upcoming"). */
/** What the Waves strength does, for its slider in the Waves panel and in a phone's Settings. */
const WAVE_STRENGTH_TIP = t('How strongly the waves are drawn, from barely there at the left to strong at the right. A busy market is held back at any strength.');

/** The four per-panel optical overrides exposed under Fine-tune (`glass/surface.ts`). */
export type GlassSliderKey = 'rim' | 'calm' | 'frost' | 'split';

/** Minimal store surface needed by `buildPopupGlass` (both the real `Store` and test fakes satisfy this). */
export interface GlassStore {
  readonly state: { readonly glass: GlassSettings };
  set(patch: Partial<Pick<AppState, 'glass'>>): void;
}

/** Shared words for the desktop Waves panel and the phone Settings sheet, kept short for phone keys and narrow rows. */
export interface PopupGlassTexts {
  readonly label: string;
  readonly fineTune: string;
  readonly modified: string;
  readonly kinds: Readonly<Record<SurfaceGlass, string>>;
  readonly notes: Readonly<Record<SurfaceGlass, string>>;
  readonly sliders: readonly { readonly key: GlassSliderKey; readonly name: string; readonly tip: string }[];
  readonly reset: string;
  readonly resetTip: string;
}

export interface PopupGlassControls {
  readonly kindRow: HTMLElement;
  readonly fold: HTMLDetailsElement;
  readonly resetRow: HTMLElement;
  follow(): void;
}

/** Whether any of the four optical sliders differs from the active glass kind's own preset. */
export const hasCustomGlass = (glass: GlassSettings): boolean =>
  glass.rim !== null || glass.calm !== null || glass.frost !== null || glass.split !== null;

/** Words for Pop-up glass and its Fine-tune fold: one source for the desktop Waves panel and the phone Settings sheet. */
export function popupGlassTexts(): PopupGlassTexts {
  return {
    label: t('Pop-up glass'),
    fineTune: t('Fine-tune'),
    modified: t('Modified'),
    kinds: {
      // Context separates the glass kind from the verb "Clear" used to wipe local settings (e.g. Spanish "Borrar").
      clear: tc('Clear', 'pop-up glass'),
      satin: t('Satin'),
      frosted: t('Frosted'),
      smoked: t('Smoked'),
      fluted: t('Fluted'),
    },
    notes: {
      clear: t('Sharp ripples across the whole panel.'),
      satin: t('Matte inside, light on the border.'),
      frosted: t('Soft light with the blurred chart showing through.'),
      smoked: t('Darker glass, quietest inside, crisp rim.'),
      fluted: t('Vertical ribs bend the blurred chart sideways.'),
    },
    sliders: [
      { key: 'rim', name: t('Border light'), tip: t('Brightness of order and wave light on the border. 0% turns it off.') },
      { key: 'calm', name: t('Inner calm'), tip: t('Dims light behind text. 0% is full light, 100% border only.') },
      { key: 'frost', name: t('Frost'), tip: t('How much of the blurred chart shows through. 0% shows only the tint.') },
      { key: 'split', name: t('Colour split'), tip: t('How far colours split along the border. 0% stays one colour.') },
    ],
    reset: t('Back to this glass\'s own values'),
    resetTip: t('Return the four sliders to this glass\'s own values.'),
  };
}

/**
 * Pop-up glass controls shared by the desktop Waves panel (`layout: 'panel'`, kind `<select>`) and the phone Settings sheet
 * (`layout: 'sheet'`, one row of five 44 px keys). Both mount the same four `rangeRow` sliders and reset key inside a `Fine-tune`
 * `<details>` fold that starts closed until any override is non-null, writes `store.state.glass`, and follows external store
 * updates without rebuilding under a dragged slider.
 */
export function buildPopupGlass(
  store: GlassStore,
  options: { layout: 'panel' | 'sheet'; onToggle?: () => void },
): PopupGlassControls {
  const texts = popupGlassTexts();
  const g = store.state.glass, vals = tuned(g);
  const pct = (v: number): string => `${v}%`;
  let wasCustom = hasCustomGlass(g);
  let dragging: HTMLInputElement | null = null;
  const trackDrag = (input: HTMLInputElement): void => {
    input.addEventListener('pointerdown', () => { dragging = input; }, { passive: true });
    const end = (): void => { if (dragging === input) dragging = null; };
    input.addEventListener('pointerup', end, { passive: true });
    input.addEventListener('pointercancel', end, { passive: true });
    input.addEventListener('blur', end);
  };

  let kindRow: HTMLElement;
  let kindSelect: HTMLSelectElement | null = null;
  let kindDesc: HTMLElement | null = null;
  let kindButtons: Map<SurfaceGlass, HTMLButtonElement> | null = null;
  let kindNoteEl: HTMLElement | null = null;

  const pickKind = (kind: SurfaceGlass): void => {
    store.set({ glass: { kind, rim: null, calm: null, frost: null, split: null } });
    follow();
  };

  if (options.layout === 'panel') {
    kindRow = selectRow(
      texts.label,
      texts.notes[g.kind],
      SURFACE_GLASSES.map(k => [k, texts.kinds[k]] as [string, string]),
      g.kind,
      v => {
        const kind = SURFACE_GLASSES.includes(v as SurfaceGlass) ? (v as SurfaceGlass) : store.state.glass.kind;
        pickKind(kind);
      },
    );
    kindSelect = kindRow.querySelector<HTMLSelectElement>('select');
    kindDesc = kindRow.querySelector<HTMLElement>('.desc');
  } else {
    kindButtons = new Map<SurfaceGlass, HTMLButtonElement>();
    for (const k of SURFACE_GLASSES) {
      const btn = el('button', {
        type: 'button',
        class: k === g.kind ? 'glass-kind on' : 'glass-kind',
        textContent: texts.kinds[k],
        tip: texts.notes[k],
        onclick: () => pickKind(k),
      });
      btn.dataset.glassKind = k;
      btn.setAttribute('aria-pressed', String(k === g.kind));
      kindButtons.set(k, btn);
    }
    const group = el('div', { class: 'glass-kinds', role: 'group', ariaLabel: texts.label }, ...kindButtons.values());
    kindNoteEl = el('p', { class: 'sheet-note glass-kind-note', textContent: texts.notes[g.kind] });
    kindRow = el('div', { class: 'sheet-field stack glass-kind-field' },
      el('span', { class: 'sheet-label', textContent: texts.label }),
      group,
      kindNoteEl);
  }

  const resetBtn = button(
    texts.reset,
    () => {
      store.set({ glass: { kind: store.state.glass.kind, rim: null, calm: null, frost: null, split: null } });
      follow();
    },
    texts.resetTip,
    'glass-reset-btn',
  );
  const resetRow = el('p', { class: 'panel-note glass-reset', hidden: !wasCustom }, resetBtn);
  const foldSum = el('span', { class: 'liq-sec-sum', textContent: wasCustom ? texts.modified : '' });

  const updateCustom = (cg: GlassSettings): void => {
    const custom = hasCustomGlass(cg);
    setHidden(resetRow, !custom);
    const sumText = custom ? texts.modified : '';
    if (foldSum.textContent !== sumText) foldSum.textContent = sumText;
    // Open the fold when an override appears from outside; leave a fold the user opened or closed manually alone.
    if (custom && !wasCustom && !fold.open) {
      fold.open = true;
      options.onToggle?.();
    }
    wasCustom = custom;
  };

  const sliders = texts.sliders.map(({ key, name, tip }) => {
    const row = rangeRow(name, tip, { min: 0, max: 100, step: 1, value: vals[key], format: pct }, v => {
      const next: GlassSettings = { ...store.state.glass, [key]: v };
      store.set({ glass: next });
      updateCustom(next);
    });
    // Mark sheet sliders as `.sheet-field` so holding one triggers the sheet's live peek fade (`#fillSheet`).
    if (options.layout === 'sheet') row.classList.add('sheet-field', 'stack', 'glass-slider-field');
    const input = row.querySelector<HTMLInputElement>('input[type="range"]')!;
    const out = row.querySelector<HTMLOutputElement>('output')!;
    trackDrag(input);
    return { key, row, input, out };
  });

  const fold = el('details', { class: 'liq-sec glass-tune', open: wasCustom },
    el('summary', {}, el('span', { class: 'liq-sec-name', textContent: texts.fineTune }), foldSum),
    ...sliders.map(x => x.row),
    resetRow,
  );
  if (options.onToggle) fold.addEventListener('toggle', options.onToggle);

  const follow = (): void => {
    const cg = store.state.glass, cv = tuned(cg);
    const desc = texts.notes[cg.kind];
    if (kindSelect && kindDesc) {
      setValue(kindSelect, cg.kind);
      if (kindDesc.textContent !== desc) { kindDesc.textContent = desc; setTip(kindRow, desc); }
    }
    if (kindButtons && kindNoteEl) {
      for (const [k, btn] of kindButtons) {
        const on = k === cg.kind;
        if (btn.classList.contains('on') !== on) {
          btn.classList.toggle('on', on);
          btn.setAttribute('aria-pressed', String(on));
        }
      }
      if (kindNoteEl.textContent !== desc) kindNoteEl.textContent = desc;
    }
    for (const { key, input, out } of sliders) {
      if (dragging === input) continue;
      setValue(input, String(cv[key]));
      const txt = pct(cv[key]);
      if (out.textContent !== txt) out.textContent = txt;
    }
    updateCustom(cg);
  };

  return { kindRow, fold, resetRow, follow };
}
/** A chosen venue that has no book for this long gets a chip saying so (a start-up that is merely slow does not). */
const IDLE_GRACE_MS = 20_000;
/**
 * Whether there is a layer to choose (Karl, 2026-11-12: each button in the bar a precious resource): the Layer menu stands in the Heatmap deck
 * and in Settings only once a second layer can be drawn; while Liquidity is the only one it is left out.
 */
const LAYER_CHOICE = AVAILABLE_LAYERS.length > 1;
/** The $100 plan's controls (inner/feeds.ts), as the bar's catalogue names them. */
const INNER_CONTROLS = ['skiron', 'argus'] as const;
export type InnerControl = typeof INNER_CONTROLS[number];
const isInner = (id: string): id is InnerControl => (INNER_CONTROLS as readonly string[]).includes(id);
/** The heatmap's colour range and smoothing, said alike by Settings' rows and the Heatmap key's panel. */
/** The Liquidations layer's Colour range (liq-map.ts `hold`), on its key's lock and in the Colour range row. */
const LIQ_RANGE_TIP = t('Colour range: Auto, the amounts the shades stand for follow the view (kept while you drag the chart); Hold, they stay, so a shade keeps its amount as you move. Changing kinds, traders or the unit lets go.');
const LIQ_RANGE_LOCAL_TIP = t('Local compares each level with the levels around it, so it has no range to hold.');
const LIQ_RANGE_MOMENT_TIP = t('Each moment draws every snapshot against its own largest level, so it has no range to hold.');
const LOCK_OPEN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/></svg>';
const LOCK_SHUT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const COLOUR_RANGE_TIP = t('Auto: the colour window follows the data (recomputed on recenter, market change, zoom and every 10 s). Off: it stays where it is.');
/** The Liquidations map's level styles (liq-heat.ts `GLOWS`), each with what it does. */
function styleWords(s: LevelStyle): { name: string; hint: string } {
  if (s === 'soft') return { name: t('Soft'), hint: t('Big levels glow and the small ones stay visible around them.') };
  if (s === 'bold') return { name: t('Bold'), hint: t('The widest glow, for a small screen or a wide view.') };
  if (s === 'plain') return { name: t('Plain'), hint: t('Every level as a thin line, without a glow.') };
  return { name: t('Crisp'), hint: t('Big levels glow, the rest step back.') };
}
const SMOOTHING_TIP = t('How the order book\'s levels are drawn when price rows get thin (zoomed out). Smooth spreads each over a few pixels, so far walls stay visible. Crisp, Soft and Bold draw every row exactly and let the big walls glow: the glow is emphasis only. Plain draws every row exactly.');
const BOOK_LEVEL_OPTIONS: [string, string][] = [['auto', t('Smooth')], ['crisp', t('Crisp')], ['soft', t('Soft')], ['bold', t('Bold')], ['off', t('Plain')]];
/**
 * Cell details (heatmap/cell-menu.ts): what opens the card of a map cell. A mouse has three choices; a touch screen two, its On being the menu
 * (the box's tap), and a saved On hover shown there as On without being rewritten.
 */
const CELL_DETAILS_TIP = t('Off: the small box alone, and no Cell details in the map’s menu. Right click: a right click on the map opens its menu, whose Cell details shows the card of that price and moment, pinned there (× or Esc closes it). On hover: the card opens once the pointer rests on the map, and a click pins it.');
/** The line under Cell details: what the chosen one does; the full words are its tip. */
const cellDetailsHint = (v: CellDetails, touch: boolean): string => v === 'off' ? t('The small box at the pointer, nothing more.') : touch ? t('Tap the small box, then Cell details.')
  : v === 'hover' ? t('Rest the pointer on the map; a click pins the card.') : t('Right click the map, then Cell details.');
const CELL_DETAILS_OPTIONS: readonly [string, string][] = [['off', t('Off')], ['menu', t('Right click')], ['hover', t('On hover')]];
const CELL_DETAILS_TOUCH_TIP = t('On: a tap on the small box opens the map’s menu, whose Cell details shows the card of that price and moment. Off: the menu keeps its other actions.');
const CELL_DETAILS_TOUCH: readonly [string, string][] = [['off', t('Off')], ['menu', t('On')]];
const COLOUR_SCALE_TIP = t('Classic: one colour window over everything on screen. Spot and perps apart: spot books and perpetual books each get their own window, and each cell takes the stronger colour, so spot walls stay visible beside the much larger perpetual books. Walls: each kind on its own scale, measured against the book away from the price: orange where a wall reaches what the largest walls far from the price reach, the deep book near the price kept cool, and nothing a flat red. For the Size colours.');
const WALLS_LIT_TIP = t('How many walls turn orange: the share of the book beyond 3 % of the price that reaches orange, from 0.3 % to 3 %.');
const HEAT_SCALE_OPTIONS: [HeatScale, string][] = [['classic', t('Classic')], ['apart', t('Spot and perps apart')], ['walls', t('Walls')]];
const fmtLit = (v: number): string => `${v.toFixed(1)} %`;

/** The liquidation heat map's switch to follow the page's levels: a phone's map draws them as lanes and has no column to name. */
const sameName = (): string => isHandheldPhone() ? t('Same as the levels') : t('Same as the levels column');

/** The Chart type menu's row that opens the Candle colours panel (not a chart type). */
const CANDLE_COLOURS_ITEM = 'candle-colours';
/** The Chart type menu's switch for the high and low price tags (chart-extremes.ts). */
const EXTREME_TAGS_ITEM = 'extreme-tags';

/**
 * The pane switches in the top bar, in order: the two side columns first (they vanish and return at once), then what the map shows. The
 * candles have no switch here since 2026-11-12: the Chart type button takes them off the map (Hidden) and is lit while they are drawn. Nor
 * has Mirror (the same day, Karl: each button a precious resource): it is no pane but what hovering the profile column or the book shows, and
 * its switch is in the order book's Cues panel. Flow history has one since 2026-11-21 (Karl: found only in the flow column's and the Bar
 * stats' settings, it was hard to discover). The deck is a grid of six columns, each as wide as its widest name, so the order sets its width:
 * Flow history ends the first row, over Funding, which widened the deck by 5 px in English where beside Stats it took 16 and in the empty
 * twelfth cell 36; with the buttons' sides at 3 px (styles.css; 12 px back), 1,366 px in English stays one row at 0.85 in the default frame
 * (measured in Chrome: 7.5 px to spare, 1.9 before it; docs/reference.md "Flow history" names the languages whose deck ends wider). A
 * phone's Settings shows the same buttons.
 */
const PANE_TOGGLES: readonly (readonly [keyof AppState['show'], string])[] = [['cvd', t('Flow')], ['book', t('Book')], ['profile', t('Profile')], ['depth', t('Depth')], ['oi', 'OI'], ['sizes', t('Flow history')], ['ls', t('L/S')], ['stats', t('Stats')], ['volume', t('Volume')], ['delta', t('Delta')], ['lt', 'LT'], ['funding', t('Funding')]];

/** Assign a form control's value only when it differs: assigning to an open select closes its popup. */
/** A theme's colour as red, green and blue, read back from a canvas (which takes any CSS colour). */
function rgbOfCss(css: string): [number, number, number] {
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = css; g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  return [r!, gr!, b!];
}
function setValue(control: HTMLSelectElement | HTMLInputElement, value: string): void { if (control.value !== value) control.value = value; }

/** Light or dim a button's lamp (`.led-btn`): it says whether the feature the button opens is on. Written only when it changes. */
function lamp(button: HTMLElement, on: boolean): void { const state = on ? 'on' : 'off'; if (button.dataset.state !== state) button.dataset.state = state; }

/**
 * A split button (Karl, 2026-10-17): `main` switches its feature on or off in one click and its lamp says which; the small key joined to its
 * right, with drawn sliders, opens the feature's settings. The pair is one element, so the deck and the phone's Settings lay it out whole.
 */
function splitButton(main: HTMLButtonElement, key: HTMLButtonElement): HTMLElement { return el('span', { class: 'split' }, main, key); }

/** The settings key of a split button, named for its feature (`Settings: VWAP`) for a tooltip and a screen reader. */
function settingsKey(name: string): HTMLButtonElement {
  const label = `${t('Settings')}: ${name}`;
  return el('button', { type: 'button', class: 'split-cfg', ariaLabel: label, tip: label });
}

/**
 * One deck of the full top bar: a framed group (a fieldset, whose legend sits in the frame line) of up to two rows of controls. Its frame is
 * the theme's (chrome.css): an etched group box on the bevel, a double rule in text mode, a hairline pair in the editor.
 */
/** The decks whose rows end together, in aligned columns where that costs no width (Toolbar #alignDecks), and how much width is rounding: any
 *  more would widen the deck, and the bar would zoom or break sooner. */
const ALIGNED_DECKS = new Set(['market', 'heat', 'chart', 'alerts', 'plus']), ALIGN_SLACK_PX = 0.5;

/** The page's mark: RTB FLOW reversed out of a small plate, the full name as its tip (styles.css `.lmf-plate`). */
const lmfPlate = (): HTMLElement => el('span', { class: 'lmf-plate', textContent: 'RTB FLOW', tip: 'RTB Flow Terminal', ariaLabel: 'RTB Flow Terminal' });

function deck(id: string, title: string, ...rows: HTMLElement[][]): HTMLElement {
  // RTB: the page's mark (styles.css) is RTB FLOW on its plate, the full name its tip.
  const legend = id === 'tools'
    ? el('legend', { class: 'tools-legend' },
      lmfPlate(),
      el('span', { class: 'tools-legend-rule', ariaHidden: 'true' }))
    : el('legend', { textContent: title });
  const box = el('fieldset', { class: `deck deck-${id}` }, legend,
    ...rows.filter(r => r.length).map(r => el('div', { class: 'deck-row' }, ...r)));
  box.dataset.deck = id;
  return box;
}

export interface DeckPopoverLayoutInput {
  readonly deckId: string;
  /** Visible non-segmented controls (split buttons, LED buttons, plain buttons, etc.). */
  readonly itemCount: number;
  /** Visible pane toggle buttons inside `.seg.toggles` (0 when absent). */
  readonly paneCount: number;
  /** Longest label text among non-segmented controls. */
  readonly maxItemLabel: string;
  /** Longest label text among `.seg.toggles` buttons. */
  readonly maxPaneLabel: string;
  /** Active `html[data-led]` indicator style (`badge` needs extra left clearance). */
  readonly ledStyle?: string;
  /** Active `html[data-philosophy]` (`neumorphism` needs wider gutters for outer shadow clearance). */
  readonly philosophy?: string;
  /** Active `html[data-frame]` (`textmode` monospace runs wider). */
  readonly frame?: string;
}

export interface DeckPopoverLayout {
  readonly kind: 'panes' | 'splits' | 'mixed';
  /** Column count for split/item grid (`0` when `kind === 'panes'`). */
  readonly cols: number;
  /** Column count for `.seg.toggles` grid (`0` when `kind === 'splits'`). */
  readonly paneCols: number;
  /** Target popover panel width in px (clamped to viewport by `openPanel`). */
  readonly width: number;
}

/** Whether a button `click` event came from keyboard activation (Enter/Space) rather than a pointer click/tap. */
export function isKeyboardActivation(event: { detail?: number; pointerType?: string } | null | undefined): boolean {
  if (!event) return false;
  if (typeof event.pointerType === 'string' && event.pointerType !== '') return false;
  return (event.detail ?? 0) === 0;
}

/**
 * Restore inline `grid-column` spans that were temporarily cleared while a deck's rows lived inside a popover,
 * and re-register every restored node in `tracked` (`#spanned`) so subsequent `#alignDecks()` / `#unfit()` passes
 * can never leave stale `span N` styles behind if `#alignDecks()` ran while the popover was open.
 */
export function restoreSpannedGridCols<T extends { style: { gridColumn: string } }>(
  saved: readonly { el: T; val: string }[],
  tracked: T[],
): void {
  for (const { el: node, val } of saved) {
    node.style.gridColumn = val;
    if (!tracked.includes(node)) tracked.push(node);
  }
}

/** Estimate rendered label width in px at the desktop panel font size (12px) across all 12 languages. */
function estimatePopoverLabelPx(text: string, mono = false): number {
  let px = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x2e80) px += 12.5;
    else if (mono) px += 7.5;
    else if (ch === ' ') px += 3.6;
    else if ('ilIjtfr1.,'.includes(ch)) px += 4.3;
    else if (/[WMmwА-ЯЁЖШЩЮФ]/.test(ch)) px += 8.5;
    else if (/[A-Z]/.test(ch)) px += 7.6;
    else px += 6.6;
  }
  return Math.ceil(px);
}

/**
 * Plan symmetric CSS Grid column counts and pixel width for a collapsed desktop deck popover.
 * - Pure pane decks (`Panels`): 1 col for 1 item, 2 cols for 2 or 4 items, 3 cols for 3 or 5+ items (default 12 -> 3×4).
 * - Pure split/item decks (`Chart`, `Alerts`, custom): 1 col for 1–3 items (zero blank tail cell), 2 cols for 4+ items (Alerts 2×2, Chart 2×5).
 * - Mixed custom decks: stack panes grid and splits grid vertically to one shared edge-to-edge width.
 * - Width adapts automatically to localized label lengths (all 12 languages), wide `data-led="badge"` indicators, `textmode` monospace, and `neumorphism` shadow gutters.
 */
export function planDeckPopoverLayout(input: DeckPopoverLayoutInput): DeckPopoverLayout {
  const itemCount = Math.max(0, Math.floor(input.itemCount));
  const paneCount = Math.max(0, Math.floor(input.paneCount));
  const kind: DeckPopoverLayout['kind'] = paneCount > 0 && itemCount > 0 ? 'mixed' : paneCount > 0 ? 'panes' : 'splits';

  const paneCols = paneCount === 0 ? 0 : paneCount === 1 ? 1 : (paneCount === 2 || paneCount === 4) ? 2 : 3;
  const cols = itemCount === 0
    ? 0
    : (kind === 'mixed' && itemCount === 2 && paneCols >= 2)
      ? 2
      : itemCount <= 3
        ? 1
        : 2;

  const mono = input.frame === 'textmode';
  const badgeExtra = input.ledStyle === 'badge' ? 14 : 0;
  const neu = input.philosophy === 'neumorphism';
  // Panel chrome: horizontal panel-body padding (28px, or 36px in Neumorphism) + 4px shell border.
  const panelChrome = neu ? 40 : 32;
  const splitColGap = neu ? 12 : 8;
  const paneColGap = neu ? 10 : 6;

  let splitNeed = 0;
  if (cols > 0) {
    const labelPx = estimatePopoverLabelPx(input.maxItemLabel, mono);
    // Split cell chrome: LED left pad (22px + badgeExtra) + right pad (10px) + settings cap (24px) + safety (8px).
    const cellW = Math.max(cols === 1 ? 176 : 134, labelPx + 64 + badgeExtra);
    splitNeed = cellW * cols + splitColGap * (cols - 1) + panelChrome;
  }

  let paneNeed = 0;
  if (paneCols > 0) {
    const labelPx = estimatePopoverLabelPx(input.maxPaneLabel, mono);
    // Pane button chrome: horizontal padding (14px) + safety (10px).
    const cellW = Math.max(paneCols === 1 ? 140 : 96, labelPx + 24);
    paneNeed = cellW * paneCols + paneColGap * (paneCols - 1) + panelChrome;
  }

  const floorW = kind === 'panes'
    ? (paneCols === 1 ? 200 : paneCols === 2 ? 260 : 336)
    : cols <= 1
      ? 220
      : (input.deckId === 'alerts' ? 304 : 340);
  const raw = Math.max(floorW, splitNeed, paneNeed);
  const width = Math.min(468, Math.ceil(raw / 2) * 2);
  return { kind, cols, paneCols, width };
}

/** Top bar: market, timeframe, layer, pane toggles, heatmap colour, venues, appearance. */

export class Toolbar {
  readonly root = el('header', { class: 'toolbar' });
  /** The coin every view shows; choosing another loads the page again for it (app/coin.ts). */
  #coin = el('button', { type: 'button', class: 'coin-btn', textContent: currentCoin().coin, ariaLabel: t('Coin'), tip: t('Coin: which coin every view shows. Choosing another loads the page again for it.'), onclick: () => { const liq = this.store.state.liqLevels.on && !!liqLevelsUrl(); void lazy(() => import('./coin-dialog.ts')).then(m => m?.openCoinDialog({ liq, positions: this.positionsOffered?.() ?? false })); } });
  /** Says once why the page is on BTC when another coin was asked for. */
  #coinNotice = el('div', { class: 'notice info', role: 'status', hidden: true });
  #market = el('select', { class: 'market', ariaLabel: t('Market'), tip: t("Market: whose candles, footprint and open interest the chart shows. The heatmap always combines every enabled venue's book, whatever is chosen here.") });
  #timeframes = el('div', { class: 'seg' });
  /** The map's layer: two buttons side by side, so the second is seen without opening a menu (it was a select until 2026-12-22, easily missed). */
  #layer = el('div', { class: 'seg liq-traders map-layer', role: 'group', ariaLabel: t('Layer'), tip: layerTip() });
  #toggles = el('div', { class: 'seg toggles' });
  #chips = el('div', { class: 'chips' });
  /** Venues this location cannot reach, beside the live ones, so their absence is explained where it is noticed. */
  #blocked = el('div', { class: 'chips blocked-chips' });
  readonly #notice = new VenueNotice();
  readonly #install = new InstallButton();
  /**
   * The Install key of the compact bar, until the page is installed (install.ts hides it then, and where a browser has no way to install a page). It never
   * goes into a menu (Karl, 2026-12-23); the price beside the coin takes its room once it is gone.
   */
  readonly #installBar = new InstallButton({ compact: true });
  #guide = el('button', { type: 'button', class: 'guide-btn', textContent: t('Guide'), tip: t('The whole story of what everything is and how to use it, with moving pictures. Every button also explains itself on hover.'), onclick: () => { showGuide(); } });
  /** The quick tour (tour/tour.ts), which lights the page a part at a time; beside the Guide, which is the whole story. */
  #tour = el('button', { type: 'button', class: 'tour-btn', textContent: t('Tour'), tip: t('A one-minute tour of the page: what the map shows and where everything is. The Guide goes deeper.'), onclick: () => { this.#sheet?.close(); this.startTour(); } });
  /** Offers the tour once to a visitor who has never been offered it (a notice under the bar). */
  readonly #invite = new TourInvite(() => this.startTour(), () => compactBar() ? t('You can take the tour any time from Settings.') : t('You can take the tour any time from the Guide.'));
  /**
   * Plus, the paid tier (`plus/`): in the bar where the Tour stood (Karl, 2026-11-17: the bar has no room for one more button without
   * breaking into two rows on a 1,366 px screen; the Tour is the Guide's first button and the first visit's invitation). Lit while this
   * browser has Plus (under the tiers, a pass of Plus's level: `plusLit`); it opens what Plus is, and the way to it, on a click only
   * (plus/button.ts: the Macro view's bar has the same key).
   */
  readonly #plus = plusKey();
  /** Says when the site serves a newer build than this tab runs (update-notice.ts): in the status bar on a computer, under the bar otherwise. */
  readonly #update = new UpdateNotice(() => this.openNews());
  readonly #shot = shotKey(() => takePicture());
  #author = el('button', { type: 'button', class: 'author-btn', textContent: t('Author'), tip: t('Who made this, and where to find the code. Free to use, no account, open source.') });
  #scope = el('div', { class: 'seg scope', tip: t('Which markets the liquidity views draw. A filter on the enabled venues: it never switches a venue on or off.') });
  #soundButton = el('button', { class: 'led-btn sound-btn', textContent: t('Sounds'), tip: t('Sound notifications') });
  #soundPanel: Panel | null = null;
  #sounds: Sounds | null = null;
  /** Where the language and theme buttons live on a desktop screen (the status bar), or null. */
  #statusHost: HTMLElement | null = null;
  /** Where the update notice lives on a desktop screen (its slot in the status bar), or null. */
  #statusNotices: HTMLElement | null = null;
  /** The status bar's first buttons, before Keys (Run locally and Connect AI: run-local/button.ts, ai-connect/button.ts). */
  #statusLeads: readonly HTMLElement[] = [];
  #venueMenu: Panel | null = null;
  #alerts: Alerts | null = null;
  /**
   * Notify (notify/): the alerts as a pop-up here and messages to a phone. In the top bar it is one bell beside Highlights, a glyph the size of
   * a settings key: a labelled split button there pushed the bar onto two rows at common widths in most languages (measured 2026-11-26 over 12
   * languages, 4 frames and 7 widths: 11 more two-row cases; the bell, none). It opens the panel, where the switch is, and is lit while this tab
   * sends, amber while Notify is on with nowhere to send or another tab of the coin sends. A phone's or tablet's Settings, which has room for
   * words, keeps the labelled split button (lamp and key).
   */
  #notifyBell = el('button', { type: 'button', class: 'notify-key', ariaLabel: t('Notify'), tip: t('Alerts as a pop-up on this computer and as messages to your phone (Telegram, ntfy or Discord), sent by this tab') });
  #notifyButton = el('button', { class: 'led-btn notify-btn', textContent: t('Notify'), tip: t('Alerts as a pop-up on this computer and as messages to your phone (Telegram, ntfy or Discord), sent by this tab') });
  #notifyPanel: Panel | null = null;
  #notify: Notify | null = null;
  #draw: DrawController | null = null;
  /**
   * The features that are switched on and set in a panel: one button each, whose lamp (`.led-btn`) is lit while the feature is on. The Chart
   * and Alerts decks' are split buttons (`splitButton`: the button switches, its key opens the panel). Trades
   * and Absorption mark market orders on the map, Highlights and Sound point out what is unusual, so they stand in those pairs.
   */
  #trades = el('button', { class: 'led-btn', textContent: t('Trades'), tip: HELP.bubbles.tip });
  /** The settings keys of the Chart deck's split buttons (`splitButton`): each opens its feature's panel, which is placed from the key. */
  #settingsKeys: Record<Exclude<Feature, 'highlights'>, HTMLButtonElement> = {
    trades: settingsKey(t('Trades')), footprint: settingsKey(t('Footprint')), vwap: settingsKey(t('VWAP')), keyLevels: settingsKey(t('Key levels')),
    liquidations: settingsKey(t('Liquidations')), liqLevels: settingsKey(t('Liquidation levels')), traded: settingsKey(t('Volume profile')), absorption: settingsKey(t('Absorption')),
    tpo: settingsKey(t('TPO')),
  };
  /** The Alerts deck's settings keys: Highlights, Notify, Sound and Waves are switched and set the same way. */
  #alertKeys = { highlights: settingsKey(t('Highlights')), notify: settingsKey(t('Notify')), sound: settingsKey(t('Sounds')), waves: settingsKey(t('Waves')) };
  #alertSplits: { highlights: HTMLElement; notify: HTMLElement; sound: HTMLElement; waves: HTMLElement } | null = null;
  /** The split buttons themselves (the button and its key), built once the buttons and keys exist. */
  #splits: Record<Exclude<Feature, 'highlights'>, HTMLElement> | null = null;
  #absorption = el('button', { class: 'led-btn', textContent: t('Absorption'), tip: HELP.absorption.tip });
  /** Liquidations on the map (liquidations.ts), set in its panel. */
  #liquidations = el('button', { class: 'led-btn', textContent: t('Liquidations'), tip: HELP.liquidations.tip });
  #liquidationPanel: Panel | null = null;
  /** The previous day's, week's and month's levels (keylevels/), set in its panel. */
  #keyLevels = el('button', { class: 'led-btn', textContent: t('Key levels'), tip: HELP.keyLevels.tip });
  #keyLevelPanel: Panel | null = null;
  /** Hyperliquid's liquidation levels over the map and in the profile column (liq-levels.ts), set in its panel; only where its file has an address. */
  #liqLevels = el('button', { class: 'led-btn liq-levels-btn', textContent: t('Liq levels'), tip: HELP.liqLevels.tip });
  #liqLevelPanel: Panel | null = null;
  /** The levels' source (set by the page once the hub exists), for its panel. */
  liqSource: LiqLevelsSource | null = null;
  /** The footprint (on/off is `show.footprint`), set in its panel: a lamp button since it holds settings, not one of the pane toggles. */
  #footprint = el('button', { class: 'led-btn', textContent: t('Footprint'), tip: HELP.footprint.tip });
  #footprintPanel: Panel | null = null;
  /** The flow book (set by the page once the hub exists): the footprint's market picker puts markets with recorded flow first. */
  flow: FlowBook | null = null;
  /** The VWAP lines (vwap/), set in its panel. */
  #vwap = el('button', { class: 'led-btn', textContent: t('VWAP'), tip: HELP.vwap.tip });
  /**
   * The person's scripts (script/): the lamp is `show.script` (they run and draw: on the map, and in rows under it for those placed there),
   * the key opens the Scripts panel, where they are written and switched on one by one (`onOpenScripts`, set by the page).
   */
  #scripts = el('button', { class: 'led-btn', textContent: t('Scripts'), tip: HELP.script.tip });
  #scriptsKey = settingsKey(t('Scripts'));
  #scriptsSplit = splitButton(this.#scripts, this.#scriptsKey);
  /** The key that opens the Scripts panel: stable panel identity (placed via `ui.ts` fallback if hidden off the bar). */
  get scriptsAnchor(): HTMLElement { return this.#scriptsKey; }
  onOpenScripts: (anchor: HTMLElement) => void = () => {};
  #vwapPanel: Panel | null = null;
  /** The TPO (tpo/), set in its panel. */
  #tpo = el('button', { class: 'led-btn', textContent: t('TPO'), tip: HELP.tpo.tip });
  #tpoPanel: Panel | null = null;
  /** The Auto row size and whose candles the TPO reads (set by the page), for its panel. */
  tpoInfo: () => TpoInfo = () => ({ auto: 0, market: null, minutes: 30 });
  /** What the page knows of the whale sums (set by the page), for the VWAP panel. */
  whaleInfo: () => WhaleInfo | null = () => null;
  /** Whether each rolling VWAP's history holds a whole window (set by the page), for the VWAP panel to say which have no line. */
  rollingReach: RollingReach = () => 'coming';
  /** The markets the VWAP lines read and how each stands (`HeatPane.vwapMarketStates`), for the VWAP panel. */
  vwapMarkets: VwapMarkets = () => [];
  /** Where a live anchor's rule lands now (`HeatPane.ruleStart`), for the VWAP and Volume profile panels' anchor rows. */
  ruleStart: RuleStart = () => ({ state: 'coming' });
  /** Where each anchored VWAP's line is drawn from (`HeatPane.anchorDrawnFrom`), for the VWAP panel's rows. */
  anchorDrawnFrom: DrawnFrom = () => null;
  /** The key levels' candles (set by the page), for the panel to say whose they are and whether they could be read. */
  keyHistory: KeyLevelHistory | null = null;
  /** The volume profile's candles of one bar size (set by the page), for its panel to say whether they could be read. */
  profileHistory: ((barMs: number) => KeyLevelHistory) | null = null;
  /** The room the map's profiles have (heat-pane.ts `profileRoom`), for the Volume profile panel to say what has none; set by the page. */
  profileRoom: (() => ProfileRoom) | null = null;
  /** The columns' anchored window and taking it again now (heat-pane.ts `anchoredWindow`, `updateAnchored`), for the Volume profile panel; set by the page. */
  anchoredWindow: (() => AnchorSnapshot | null) | null = null;
  updateAnchored: (() => void) | null = null;
  /** Where the profile's anchor starts now (`HeatPane.profileAnchorStart`), for its row in the Volume profile panel; set by the page. */
  profileAnchorStart: ((a: Anchor) => ProfileAnchorStart) | null = null;
  /** The bar a profile anchor at a moment is worked out on (`HeatPane.profileAnchorBar`), for the panel's date field. */
  profileAnchorBar: ((at: number) => number) | null = null;
  /** Where the page's data comes from (set by the page): a page reading the exchanges itself keeps liquidations only while it is open. */
  sourceKind: 'server' | 'browser' = 'server';
  #highlights = el('button', { class: 'led-btn', textContent: t('Highlights'), tip: t('What stands out: unusual volume, open-interest changes and depth imbalance') });
  /** The volume profile: the traded-volume column beside the book profile and the point-of-control lines on the chart, set in its panel (traded/panel.ts). */
  #traded = el('button', { class: 'led-btn', textContent: t('Volume profile'), tip: HELP.traded.tip });
  #tradedPanel: Panel | null = null;
  /** The Range tool: lit while it is armed or a selection is shown (range/tool.ts). */
  #range = el('button', { class: 'led-btn', textContent: t('Range'), tip: HELP.range.tip });
  onRange: () => void = () => {};
  /**
   * The same tool from the map's own corner, beside Recenter, where a person looking at the map finds it (the toolbar's Range button is easy to
   * miss). Its lamp follows the toolbar's.
   */
  #rangeCorner = el('button', { type: 'button', class: 'led-btn map-select', ariaLabel: t('Select an area'), tip: t('Select an area and add up what traded there: drag across the map for a box, or across a pane under it for a stretch of time. Ctrl+drag (Cmd on a Mac) selects at any time.') },
    el('i', { class: 'select-glyph', ariaHidden: 'true' }), t('Select'));
  /** The map's top-right corner: Select and Recenter, side by side. */
  #mapTools = el('div', { class: 'map-tools' });
  /** Go to a date and time (the map's corner, beside Select; G). */
  #goto = el('button', { type: 'button', class: 'map-goto', textContent: t('Go to'), tip: t('Go to a date and time'), onclick: () => this.openGoTo() });
  /** What Go to moves and reads (set by main). */
  goTo: { centre(): number; earliest(): { depth: number | null; candles: number | null; plus: number | null; levels?: number | null }; go(t: number): void; live(): void; replay(t: number): void } | null = null;
  /**
   * The Range button on the page as it is laid out, which a Range panel with no selection to stand beside opens by: the map corner's Select on
   * a desktop (the toolbar's Range is then left out of the bar), else the toolbar's (a phone's sheet).
   */
  get rangeButton(): HTMLElement { return this.#rangeCorner.isConnected && this.#rangeCorner.getClientRects().length ? this.#rangeCorner : this.#range; }
  /** The show/hide buttons of the panes, in the order of `PANE_TOGGLES`. */
  #toggleButtons: HTMLButtonElement[] = [];
  /** Persistent map of timeframe buttons and pane toggle buttons, so custom bars can show subsets cleanly. */
  #tfButtons = new Map<string, HTMLButtonElement>();
  #paneButtons = new Map<keyof AppState['show'], HTMLButtonElement>();
  /** Custom desktop bar arrangement (`hlm-bar-v1`), draft during live editing, and local-only usage tracker (`lmf.bar.usage`). */
  #barSpec: BarSpec = loadBarSpec();
  #barDraft: BarSpec | null = null;
  #barEditing = false;
  #barUsage = new BarUsageTracker();
  #barEditor!: BarEditor;
  #shareUsageWithAgent = false;
  #barOverflow = false;
  #barStatusSig = '';
  #collapsedDecks = new Set<string>();
  #fittedCollapsed = '';
  #deckCollapseBtns = new Map<HTMLElement, { deckId: string; title: string; button: HTMLButtonElement; label: HTMLElement }>();
  #deckExpandedW = new Map<HTMLElement, number>();
  #deckPopover: { deckEl: HTMLElement; deckId: string; button: HTMLButtonElement; rows: HTMLElement[]; panel: Panel; cleanup: () => void } | null = null;
  #tempTfShown: string | null = null;
  /** Status-bar entry to live top-bar customization (with quiet suggestion dot when local usage has advice). */
  #barButton = el('button', { type: 'button', class: 'bar-customize-btn', textContent: t('Bar'), tip: t('Customize the top bar: reorder decks, hide unused buttons, create custom decks, or let an AI suggest a layout.') });
  /** Fixed-width status-bar badge when hidden controls are currently active (or tinted caution when hidden Notify is armed/amber). */
  #offBarButton = el('button', { type: 'button', class: 'offbar-btn', hidden: true });
  #offBarPanel: Panel | null = null;
  #tradePanel: Panel | null = null;
  #absorptionPanel: Panel | null = null;
  #heatPanel: Panel | null = null;
  /** The threshold each venue is judged at now, in words (set by the page, which knows the venues and the recorded minutes). */
  absorptionInfo: () => string = () => '';
  #heat = {
    style: el('select', { ariaLabel: t('Colours'), tip: `${t('Heatmap colouring.')} ${HEAT_STYLES.map(s => `${s.label}: ${s.title}.`).join(' ')}` }),
    lo: el('i'), hi: el('i'), legend: el('span', { class: 'legend' }),
    contrast: el('input', { type: 'range', min: String(CONTRAST.min), max: String(CONTRAST.max), step: '1', tip: t('Contrast: right reveals thinner liquidity, left keeps only the biggest walls, and the far left tones even those down. Double-click to reset.') }),
    smooth: el('select', { ariaLabel: t('Level style'), tip: SMOOTHING_TIP }),
    scale: el('select', { ariaLabel: t('Colour scale'), tip: COLOUR_SCALE_TIP }),
    lit: el('input', { type: 'range', min: String(HEAT_LIT.min), max: String(HEAT_LIT.max), step: String(HEAT_LIT.step), ariaLabel: t('Walls lit'), tip: WALLS_LIT_TIP }),
    litOut: el('output'),
    details: el('select', { ariaLabel: t('Cell details'), tip: CELL_DETAILS_TIP }),
    detailsTouch: el('select', { ariaLabel: t('Cell details'), tip: CELL_DETAILS_TOUCH_TIP }),
    auto: el('button', { class: 'led-btn', textContent: t('Auto'), tip: COLOUR_RANGE_TIP }),
  };
  /**
   * Under the Liquidations layer the deck's slots hold the layer's own controls, not the order book's dimmed (the three advisers, 2026-12-18):
   * the map's shading in the Colours' slot, nothing yet in the Source's. The slots go wherever the controls go (deck, phone Settings).
   */
  #sourceSlot = el('span', { class: 'heat-slot' });
  #colourSlot = el('span', { class: 'heat-slot' });
  /** The map's Traders under the layer, in the Source slot (liq-map.ts): Everyone, +PnL, −PnL; the lit one is what the map draws. */
  #liqTraders = el('div', { class: 'seg liq-traders', role: 'group', ariaLabel: t('Traders') }, ...MAP_TRADERS.map(g => { const b = el('button', { type: 'button', textContent: g === 'compare' ? t('Compare') : groupName(g) }); b.dataset.group = g; return b; }));
  /** The map's Show rows in a phone's Settings sheet (`#fillSheet`), under the layer alone; the desktop's panel builds its own. */
  #liqSameBox = el('input', { type: 'checkbox' });
  #liqKindSel = el('select', { ariaLabel: t('Kinds') });
  #liqSidesSel = el('select', { ariaLabel: t('Sides') });
  #liqStyleSel = el('select', { ariaLabel: t('Level style') });
  #liqLookSel = el('select', { ariaLabel: t('Looks') });
  #liqAcrossSel = el('select', { ariaLabel: t('Compare over time') });
  #liqSideScaleSel = el('select', { ariaLabel: t('Longs and shorts') });
  #liqOpacity = el('input', { type: 'range', min: String(LIQ_OPACITY.min), max: String(LIQ_OPACITY.max), step: '5', ariaLabel: t('Opacity') });
  #liqOpacityOut = el('output');
  #sheetShowRows: HTMLElement[] = [];
  /** Skiron's hourly maps beside the two heat maps of everyone, for as long as a membership opens them (`Store.offerSkiron`): whether that changed. */
  #offerSkiron(): boolean {
    const held = this.#layer.querySelector('[data-layer="skiron"]'); if (!held === !this.store.skironOffered) return false;
    if (held) held.remove();
    else {
      const b = el('button', { type: 'button', textContent: SKIRON, tip: t('The maps Skiron saved, one each hour, behind the candles: where forced trades would have landed, and where they did.'), onclick: () => this.store.set({ layer: 'skiron' }) });
      b.dataset.layer = 'skiron'; this.#layer.append(b);
    }
    return true;
  }
  /** Adds rows to the ones of the Liquidations layer alone. */
  #sheetShow(...rows: HTMLElement[]): HTMLElement[] { this.#sheetShowRows.push(...rows); return rows; }
  #sheetFootRows: HTMLElement[] = [];
  #liqShading = el('select', { ariaLabel: t('Shading'), tip: t('How strongly each level is drawn: Balanced, where the money is; Steps, each shade three times the amount of the one before; Local, a level against the levels around it.') });
  /** The Settings sheet's Source and Colours rows, renamed and hidden under the Liquidations layer (`#layerRows`), and the order book's own. */
  #sheetSourceRow: HTMLElement | null = null;
  #sheetColourRow: HTMLElement | null = null;
  #sheetBookRows: HTMLElement[] = [];
  /**
   * The Liquidations key's lock (Colour range, liq-map.ts `hold`), beside the key under the layer: open, the amounts follow the view; closed,
   * they stay as they were when it was pressed. The three advisers' "lock on the key", 2026-12-18.
   */
  #liqLock = el('button', { class: 'liq-lock', type: 'button', hidden: true });
  /** Contrast with its key, and Colour range: neither of them anything Skiron's hourly maps have. */
  #sheetScaleRows: HTMLElement[] = [];
  #layerRows(layer: Layer): void {
    const liq = layer === 'liquidation', hourly = layer === 'skiron', rest = liq || hourly;
    for (const row of this.#sheetBookRows) if (row.hidden !== rest) row.hidden = rest;
    for (const row of [this.#sheetSourceRow, this.#sheetColourRow, ...this.#sheetScaleRows]) if (row && row.hidden !== hourly) row.hidden = hourly;
    for (const row of [...this.#sheetShowRows, ...this.#sheetFootRows]) if (row.hidden !== !liq) row.hidden = !liq;
    const label = this.#sheetColourRow?.querySelector('.sheet-label'), text = liq ? t('Shading') : t('Colours');
    if (label && label.textContent !== text) label.textContent = text;
    const source = this.#sheetSourceRow?.querySelector('.sheet-label'), sourceText = liq ? t('Traders') : t('Source');
    if (source && source.textContent !== sourceText) source.textContent = sourceText;
  }
  /** The scale the Liquidations layer was last drawn on (set by the page: the heat pane's `liqMapScale`), for the key's amounts. */
  liqScaleOf: () => LiqScaleDrawn | null = () => null;
  /** The key of Skiron's hourly maps (set by the page: the heat pane's hook), null without them. */
  skironKeyOf: (theme: string) => SkironKey | null = () => null;
  /** The Walls lit row in the phone Settings sheet, hidden unless the scale is Walls. */
  #heatLitRow: HTMLElement | null = null;
  #source = el('select', { class: 'heat-source', ariaLabel: t('Source'), tip: t('Heatmap source') });
  #theme = el('button', { class: 'theme-btn', tip: t('Appearance: design, colours, component details and FPS meter') });
  /** Solid or glass, in any theme (store `material`): a lamp on the full bar, a switch in a phone's Settings. */
  #glass = el('button', { type: 'button', class: 'led-btn glass-btn', textContent: t('Waves'), tip: t('Waves: the bars and panels around the chart turn to glass; large orders and large flow changes light it and send waves across the screen') });
  #glassSwitch = el('input', { type: 'checkbox' });
  /**
   * A phone's Waves key (Karl, 2026-12-10): the glass in one tap from the top bar, the same setting as the Settings sheet's Waves switch and
   * the full bar's lamp. Its two drawn waves drift while it is on (still with reduced motion), and it is dim and still while it is off; over
   * the glass it is a lens of its own, lit by the waves more strongly than the bar (glass/ui-glass.ts `LENS`). It stands in the Tape tab's
   * key's place, which takes it back on that tab (`setTapeView`): an upright phone's top row has no room for both (2.9 px were left at 390 px
   * with Install offered), so the Waves wait in Settings there, and upright the row is never wider than the Tape tab's.
   */
  #waves = el('button', { type: 'button', class: 'waves-btn', ariaLabel: t('Waves'), tip: t('Waves: the bars and panels around the chart turn to glass; large orders and large flow changes light it and send waves across the screen'), onclick: () => this.store.set({ material: this.store.state.material === 'glass' ? 'solid' : 'glass' }) }, el('span', { class: 'waves-ico' }, el('i'), el('i')));
  /** A frame asked for to see whether the Waves key has room in the row (`#fitRow`). */
  #rowFrame = 0;
  /** Timers and alternating animation phases driving LED brightness flicker pulses cleanly even on back-to-back alerts or quiet spells. */
  #soundFlashTimer = 0;
  #waveFlashTimer = 0;
  #lastSoundFlash = 0;
  #soundFlashPhase = false;
  #waveFlashPhase = false;
  /** How strongly the waves are drawn (store `waveStrength`): a slider under the Waves switch in a phone's Settings; the full bar has it in the Waves panel. */
  #waveStrength = el('input', { type: 'range', min: '0', max: '100', step: '5', ariaLabel: t('Wave strength') });
  #waveStrengthOut = el('output');
  /** The page's language: the code of the one in use, and a menu of the others (a language is chosen before the page is built, so choosing one reloads it). */
  /** Which clock the page's times are on: UTC, or the computer's own. */
  #zone = el('button', { class: 'zone-btn' });
  /** The time zone in a phone's Settings: both clocks side by side, the one in use lit (the bar's single button names only the current one). */
  #zoneLocal = el('button', { type: 'button', textContent: t('Local') });
  #zoneUtc = el('button', { type: 'button', textContent: 'UTC' });
  #zoneSeg = el('div', { class: 'seg zone-seg', role: 'group', ariaLabel: t('Time zone') }, this.#zoneLocal, this.#zoneUtc);
  /** What sizes are written in, dollars or the coin (units.ts): beside the clock, one button naming the units in use; both side by side in a phone's Settings. */
  #units = el('button', { type: 'button', class: 'units-btn', ariaLabel: t('Units') });
  #unitsUsd = el('button', { type: 'button', textContent: 'USD' });
  #unitsCoin = el('button', { type: 'button', textContent: currentCoin().coin });
  #unitsSeg = el('div', { class: 'seg zone-seg', role: 'group', ariaLabel: t('Units') }, this.#unitsUsd, this.#unitsCoin);
  /** A phone's Settings: how much recorded history it reads when the page opens (app/history-window.ts). */
  #historyChoices = new Map<Exclude<PhoneHistory, 'auto'>, HTMLButtonElement>([['recent', el('button', { type: 'button', textContent: t('3 h') })], ['day', el('button', { type: 'button', textContent: t('Day') })], ['off', el('button', { type: 'button', textContent: t('Off') })]]);
  #historySeg = el('div', { class: 'seg zone-seg', role: 'group', ariaLabel: t('History'), tip: t('How much recorded history this device downloads when the page opens: the last 3 hours (a few MB), the whole day (tens of MB) or none. It applies the next time the page opens.') }, ...this.#historyChoices.values());
  /** The compact bar's light-or-dark key (Karl, 2026-11-01): one tap swaps the light theme and the dark one last shown (`flippedTheme`). */
  #flip = el('button', { type: 'button', class: 'flip-btn' });
  /** The same as the first of Settings' tools on a phone, where the price has the key's place in the bar (Karl, 2026-12-23). */
  #flipTile = el('button', { type: 'button', class: 'flip-tile', onclick: () => this.flipTheme() }, el('span'));
  /** The price and the day's change after the coin in the compact bar (bar-quote.ts); main gives it the price of a day ago. */
  readonly quote: BarQuote;
  /**
   * A phone's Tape tab: the tape as a list or as a chart (Karl, 2026-11-14: "a direct button at the top bar ... a wave icon"). A wave while the
   * list shows (press for the chart), lines while the chart does (press for the list); right after the spacer, so nothing else in the bar
   * moves when it comes, and only on that tab (`setTapeView`).
   */
  #tapeView = el('button', { type: 'button', class: 'tape-view-btn', hidden: true, onclick: () => this.store.set({ phoneTape: this.store.state.phoneTape === 'chart' ? 'list' : 'chart' }) });
  /** The list of keyboard shortcuts (also the ? key); on the status bar, so a phone, which has no keyboard, does not show it. */
  #keys = el('button', { type: 'button', class: 'keys-btn', textContent: t('Keys'), tip: t('Keyboard shortcuts'), onclick: () => this.openShortcuts() });
  /** What's new (news/panel.ts): in the status bar, and a tile of Settings on a compact bar. Its dot says the list has entries it was not opened for yet (`#lightNews`). */
  #news = el('button', { type: 'button', class: 'news-btn', textContent: t('What\'s new'), onclick: () => this.openNews() });
  /** The data downloads (data/panel.ts), for the membership that has them (data/access.ts). */
  #data = el('button', { type: 'button', class: 'data-btn', textContent: t('Data'), tip: t('Download the recorded data'), hidden: !mayDownload(), onclick: () => this.openData() });
  /** The browser tab's switches (tab-title.ts): the price in its title, the candle under way as its icon. The status bar's key opens them; the Settings sheet holds them as rows. */
  #tab = el('button', { type: 'button', class: 'tab-btn', textContent: t('Tab'), tip: t('The browser tab: the price in its title and the candle under way as its icon.'), onclick: () => this.#openTab() });
  #tabPrice = el('input', { type: 'checkbox' });
  #tabIcon = el('input', { type: 'checkbox' });
  /** Layouts, from the map's corner (a compact bar has it in Settings): the layout the screen is showing, the ready-made ones and the person's own (layouts/gallery.ts). `layouts` is set by main. */
  #layoutCorner = el('button', { type: 'button', class: 'map-layout', ariaLabel: t('Layouts'), tip: t('Layouts: choose a ready-made arrangement of the panels, or save your own'), onclick: () => this.#openLayouts(this.#layoutCorner) }, t('Layouts'));
  layouts: LayoutActions | null = null;
  /** The lamp panel open now, with what redraws it. */
  #open: { panel: Panel; redraw: () => void } | null = null;
  #language = el('button', { class: 'language-btn', ariaLabel: t('Language'), tip: t('Language: the page uses the language of your browser unless you choose another here') }, el('span', { textContent: language().toUpperCase() }));
  #status = el('span', { class: 'status', tip: t('Connection to the data source: live when frames are arriving.') });
  /** The page's mark in the phone's and tablet's bar: the desktop's RTB FLOW plate at every width (the whole name stood there over 760 px). */
  #brand = el('span', { class: 'brand' }, lmfPlate());
  #venuesButton: HTMLElement | null = null;
  /** The Venues button's word, and on the full bar how many of the venues with a book are switched on. */
  #venuesLabel = el('span', { textContent: t('Venues') });
  #venuesCount = el('span', { class: 'count' });
  /** The venues with a book now (from the last frame), for the switches the full bar's Venues button opens. */
  #venueList: readonly string[] = [];
  /** Opens the dialog that chooses which exchanges feed the page. */
  #openFeeds: () => void = () => {};
  /** The venues the source last reported, and the ones with a book on the map (chips for chosen venues that have none say why). */
  #entries: readonly VenueEntry[] = [];
  #drawn: ReadonlySet<string> = new Set();
  #idleSince = new Map<string, number>();
  #idleKey = '';
  #heatctl = el('span', { class: 'heatctl' });
  /** The colour ramp and the contrast slider under it: one unit, so the Settings sheet can give it a row of its own. */
  #heatScale = el('span', { class: 'scale' });
  /**
   * The full bar's key to the heatmap's colour range and smoothing (Karl, 2026-11-12: each button a precious resource), joined to the end of
   * the colour scale as one unit; a phone's Settings keeps them as rows of their own.
   */
  #heatKey = settingsKey(t('Heatmap'));
  #heatSplit = el('span', { class: 'split heat-split' });
  #spacer = el('span', { class: 'spacer' });
  /** Phone only: the button that opens Settings, where every control that does not fit the top bar lives. */
  #more = el('button', { type: 'button', class: 'more-btn', ariaLabel: t('Settings'), tip: t('Settings: panels, heatmap colouring, venues, sound, theme and the guide.') });
  /**
   * Folds the bar away (`state.barCollapsed`), the chart taking its room as a browser's full screen does (Karl, 2026-10-24: "the ability
   * to collapse the header bar ... on an iPad ... to maximize screen space"). Folded, the bar is a thin strip, `#expand`, that brings it
   * back: a tab floating over the top of the screen covered one of the map's buttons or another, whatever the layout.
   */
  #collapse = el('button', { type: 'button', class: 'bar-collapse', ariaLabel: t('Hide the controls'), tip: t('Hide the controls'), ariaExpanded: 'true', onclick: () => this.store.set({ barCollapsed: true }) });
  #expand = el('button', { type: 'button', class: 'bar-expand', ariaLabel: t('Show the controls'), tip: t('Show the controls'), onclick: () => this.store.set({ barCollapsed: false }) });
  #sheet: Sheet | null = null;
  /** A phone's tab on screen (main.ts `syncTapeTab`): what the Settings sheet holds there (sheet-plan.ts), and what it was last filled for. */
  #dockTab: DockTab = 'map'; #sheetKey = '';
  /** The liquidation levels' control the sheet holds on the Liq tab: let go when the sheet closes or is filled again. */
  #sheetLevels: LevelsControl | null = null;
  /** Where Recenter lives on the full toolbar's screens: in a corner of the map it acts on, not among the venues (null until the map exists). */
  #mapHost: HTMLElement | null = null;
  /** What the full bar was last fitted to (`#fit`), and the elements that break it into rows where it is. */
  #fitted: BarFit | null = null; #fittedOrder = ''; #deckBreaks: HTMLElement[] = []; #fitFrame = 0;
  /** The full bar's decks in their own order (the one row's); in rows they stand in `ROWS_ORDER` (bar-fit.ts). */
  #decks: HTMLElement[] = [];
  /** The controls given a span by #alignDecks, so that it can be taken back when they leave their deck. */
  #spanned: HTMLElement[] = [];
  /** Settings' "Keep screen on" switch (only where the browser can hold the screen awake). */
  #awake = el('input', { type: 'checkbox' });
  /** A phone's Tape tab on its bar or not (`phoneTapeTab`). */
  #tapeTab = el('input', { type: 'checkbox' });
  #recenter = el('button', { textContent: t('Recenter'), tip: t('Jump back to the live edge and fit the price range to the recent candles (or double-click the price scale).') });
  onRecenter: () => void = () => {};
  /**
   * The map's maximize button, the corner's last (TradingView's): the map over the whole screen, the panes under it and the columns beside
   * it out of sight, or all given back. There while there is something to fold away, or the map is maximized (`setMapMax`); the page does the rest.
   */
  #mapMax = el('button', { type: 'button', class: 'map-max', hidden: true, onclick: () => this.onMapMax() });
  onMapMax: () => void = () => {};
  /** Show the map's maximize button as the map is: `shown` while it would change something, `on` (lit) while the map is maximized. */
  setMapMax(shown: boolean, on: boolean): void {
    const words = on ? t('Restore the panels (or double-click the chart)') : t('Maximize the chart to the whole screen (or double-click it)');
    this.#mapMax.hidden = !shown && !on;
    this.#mapMax.dataset.state = on ? 'on' : 'off';
    this.#mapMax.setAttribute('aria-pressed', String(on));
    if (this.#mapMax.getAttribute('aria-label') !== words) { setTip(this.#mapMax, words); this.#mapMax.setAttribute('aria-label', words); }
  }
  /** Preview a theme without keeping it (`null` puts the saved one back). */
  onPreviewTheme: (id: string | null) => void = () => {};
  /** Preview a full appearance snapshot (design + theme + component anatomy) from the Design Studio without saving it (`null` restores). */
  onPreviewLook: (snapshot: LookSnapshot | null) => void = () => {};
  /** The page's chart and figures for the Design Studio's miniature (look-live.ts), null until the map has drawn. */
  miniature: () => MiniLive | null = () => null;
  /** Refit the desktop cockpit toolbar after an appearance change (e.g. switching frame or LED badge width). */
  refitAppearance(): void { this.#fit(); }
  /** The page's other view while it shows (macro/): its part of the Design Studio. Null while this bar's own view does. */
  otherView: () => { studio(): StudioView } | null = () => null;
  /** The Design Studio, asked for from elsewhere than its key. */
  openAppearance(): void { this.#openThemes(); }
  /** Hovering a row of the Chart type menu draws the map with it without keeping it (Hidden: without the price); leaving the menu puts the kept one back (null). */
  onPreviewChartType: (id: ChartChoice | null) => void = () => {};
  /** Hovering or focusing a row of a Colour scale list previews that scale on the map (`null` puts the kept one back). */
  onPreviewHeatScale: (scale: HeatScale | null) => void = () => {};
  /** The desktop Heatmap panel opened (`hold`: kept warm until it closes), or the pointer/focus reached a Colour scale list: warm uncached scales ahead of hover. */
  onWarmHeatScales: (hold?: boolean) => void = () => {};
  /** The Heatmap panel (or tablet Settings sheet) closed: end any preview and free non-drawn cached scales. */
  onHeatPanelClose: () => void = () => {};
  /** Colour scale currently drawn on the map (follows hover preview once swapped in, so the legend ramp stays in sync). */
  #drawnHeatScale: HeatScale | null = null;
  /**
   * How the map draws its price (chart-type.ts): a cell of the Time deck, beside the timeframes, as a chart's type usually sits. Its menu also
   * takes the price off the map (Hidden), and the button is lit while the price is drawn, as the timeframe in use is.
   */
  #chartType = el('button', { type: 'button', class: 'chart-type', ariaLabel: t('Chart type') });
  #candlePanel: Panel | null = null;
  /** Brings the open Waves panel's switch, kind, sliders and reset button to the store in place without rebuilding. */
  #wavesPanelFollow: (() => void) | null = null;
  /** Brings the open Settings sheet's Pop-up glass keys, sliders and fold to the store in place without rebuilding. */
  #wavesSheetFollow: (() => void) | null = null;
  /** The drawing tools' button (draw/bar.ts, set by the page), in the map's corner beside Select. */
  #drawCorner: HTMLElement | null = null;
  setDrawButton(button: HTMLElement): void { this.#drawCorner = button; this.#arrange(); }
  /** The switch between the views (macro/switch.ts): in the full bar's first deck, and by itself at the end of a phone's timeframes. */
  #view: { deck: HTMLElement; key: HTMLElement } | null = null;
  hostView(deck: HTMLElement, key: HTMLElement): void { this.#view = { deck, key }; this.#arrange(); }
  onSelectMarket: (id: string) => void = () => {};
  /** The person applied a venue selection (a server brings the new feeds up some seconds later). */
  onVenuesApplied: () => void = () => {};

  /**
   * What the scripts are doing, on their lamp (set by the Scripts pane): `running` while one that is on waits for its first answer (the first
   * can take a while on a busy page), `error` with the name of one that stopped, '' otherwise. The tip says it.
   */
  setScriptsStatus(note: 'running' | 'error' | '', name: string): void {
    if ((this.#scripts.dataset.note ?? '') !== note) { if (note) this.#scripts.dataset.note = note; else delete this.#scripts.dataset.note; }
    this.#scripts.dataset.tip = note === 'error' ? `${HELP.script.tip} ${t('“{name}” stopped with an error: open Scripts to see it.', { name })}` : note === 'running' ? `${HELP.script.tip} ${t('running…')}` : HELP.script.tip;
  }

  constructor(private store: Store, private venueControl: VenueControl) {
    this.quote = new BarQuote(store);
    // Whether a press is under way, for a refresh of the open panel that waits for one to end (`refreshOpenPanel`).
    window.addEventListener('pointerdown', () => { this.#pressing = true; }, true);
    for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, () => { this.#pressing = false; }, true);
    // The Guide's link to the tour starts it as the Tour button does (the bar unfolded for it).
    setTourStarter(() => this.startTour());
    newsSeen.onChange = () => this.#lightNews(); this.#lightNews();
    // Plus coming or going while the Liquidation levels panel is open redraws it: its Plus tags lock or unlock, and its note says what is drawn.
    let wasOn = plusLit();
    const lit = (): void => {
      const off = !mayDownload(); if (this.#data.hidden !== off) this.#data.hidden = off;
      const on = plusLit();
      if (on !== wasOn) { wasOn = on; if (this.#liqLevelPanel && this.#open?.panel === this.#liqLevelPanel) this.refreshOpenPanel(); }
    };
    lit(); plus().subscribe(lit);
    // A notice that comes, goes, or wraps differently moves the ones under it.
    if (typeof ResizeObserver === 'function') {
      const stack = new ResizeObserver(() => this.#stackNotices());
      for (const notice of this.#notices()) stack.observe(notice);
    }
    const missing = coinChoice().notice;
    if (missing) {
      this.#coinNotice.append(el('span', { class: 'notice-mark mark-info', ariaHidden: 'true' }), el('span', { textContent: missing.reason === 'unreadable' ? t('The coin list could not be read, so only BTC is offered.') : t('{coin} is not on the coin list, so the page is on BTC.', { coin: missing.coin }) }),
        el('button', { class: 'notice-close', tip: t('Dismiss'), ariaLabel: t('Dismiss'), onclick: () => { this.#coinNotice.hidden = true; } }));
      this.#coinNotice.hidden = false;
    }
    this.#market.onchange = () => this.onSelectMarket(this.#market.value);
    this.#chartType.onclick = () => {
      // The four types and Hidden (no price), each previewed on the map while the pointer or the keys are on it, and after a line the candles'
      // colours (a panel). A type draws the price that way, Hidden takes it away and keeps the type (chartChoicePatch).
      // A switch after them: the highest and the lowest price on screen tagged with their prices (chart-extremes.ts, on by default).
      const state = this.store.state;
      const items: MenuItem[] = [...CHART_TYPES.map(id => ({ id, label: chartTypeName(id) })), { id: CHART_HIDDEN, label: chartChoiceName(CHART_HIDDEN) },
        { id: EXTREME_TAGS_ITEM, label: t('High and low prices'), checked: state.extremeTags, tip: t('The highest and the lowest price of the candles on screen, each with a small tag of its exact price.') },
        { id: CANDLE_COLOURS_ITEM, label: t('Candle colours…'), action: true }];
      openMenu(this.#chartType, items, chartChoiceOf(state.chartType, state.show.candles), { onPreview: id => this.onPreviewChartType(readChartChoice(id)), onSelect: id => {
        this.onPreviewChartType(null);
        const chosen = readChartChoice(id);
        if (chosen) this.store.set(chartChoicePatch(chosen, this.store.state.show)); else if (id === EXTREME_TAGS_ITEM) this.store.set({ extremeTags: !this.store.state.extremeTags }); else if (id === CANDLE_COLOURS_ITEM) this.#openCandleColours();
      } }, 'left', { title: t('Chart type') });
    };
    for (const tf of Object.keys(TIMEFRAMES)) {
      const b = el('button', { textContent: tf, tip: timeframeTip(tf), onclick: () => this.store.set({ timeframe: tf }) });
      b.dataset.shortcut = `tf-${tf}`;
      this.#tfButtons.set(tf, b);
      this.#timeframes.append(b);
    }
    this.#timeframes.append(this.#chartType);
    for (const [id, label] of LAYER_NAMES) {
      if (AVAILABLE_LAYERS.includes(id) && (id !== 'liquidation' || liqMapHere())) {
        const b = el('button', { type: 'button', textContent: label, onclick: () => this.store.set({ layer: id }) });
        b.dataset.layer = id; this.#layer.append(b);
      }
    }
    this.#layer.hidden = this.#layer.children.length <= 1;
    this.#offerSkiron();
    for (const [key, label] of PANE_TOGGLES) {
      const button = el('button', { textContent: label, tip: HELP[key as HelpId].tip, onclick: () => {
        const on = !this.store.state.show[key];
        this.store.set(showPatch(this.store.state, key));
        // Flow history sits under the map on a phone's Map tab, which the page opens as it is switched on (main.ts): Settings closes so that
        // it is seen at once.
        if (key === 'sizes' && on && isPhone()) this.#sheet?.close();
      } });
      button.dataset.pane = key; button.dataset.shortcut = `show-${key}`;
      this.#paneButtons.set(key, button);
      this.#toggleButtons.push(button); this.#toggles.append(button);
    }
    this.#settingsKeys.trades.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => this.#buildTrades(tools, body, () => this.#tradePanel?.render(build));
      this.#tradePanel = this.#track(togglePanel(this.#settingsKeys.trades, { title: t('Trades'), width: 380, align: 'left', onClose: () => { this.#tradePanel = null; } }, build), build);
    };
    this.#trades.onclick = () => this.store.set(togglePatch(this.store.state, 'trades'));
    this.#settingsKeys.footprint.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildFootprintPanel(this.store, this.flow, tools, body, () => this.#footprintPanel?.render(build));
      this.#footprintPanel = this.#track(togglePanel(this.#settingsKeys.footprint, { title: t('Footprint'), width: 440, align: 'left', onClose: () => { this.#footprintPanel = null; } }, build), build);
    };
    this.#footprint.onclick = () => this.store.set(togglePatch(this.store.state, 'footprint'));
    this.#settingsKeys.vwap.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildVwapPanel(this.store, tools, body, () => this.#vwapPanel?.render(build), this.whaleInfo, this.rollingReach, this.vwapMarkets, this.ruleStart, this.anchorDrawnFrom);
      this.#vwapPanel = this.#track(togglePanel(this.#settingsKeys.vwap, { title: t('VWAP'), width: 420, align: 'left', stays: true, onClose: () => { this.#vwapPanel = null; if (this.store.state.vwapAnchoring && !this.#placing) this.store.set({ vwapAnchoring: false }); } }, build), build);
    };
    this.#vwap.onclick = () => this.store.set(togglePatch(this.store.state, 'vwap'));
    this.#settingsKeys.tpo.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildTpoPanel(this.store, tools, body, () => this.#tpoPanel?.render(build), this.tpoInfo);
      this.#tpoPanel = this.#track(togglePanel(this.#settingsKeys.tpo, { title: t('TPO'), width: 440, align: 'left', onClose: () => { this.#tpoPanel = null; } }, build), build);
    };
    this.#tpo.onclick = () => this.store.set(togglePatch(this.store.state, 'tpo'));
    this.#scripts.onclick = () => this.store.set({ show: { ...this.store.state.show, script: !this.store.state.show.script } });
    this.#scriptsKey.onclick = () => this.onOpenScripts(this.#scriptsKey);
    this.#settingsKeys.keyLevels.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildKeyLevelPanel(this.store, tools, body, () => this.#keyLevelPanel?.render(build), this.keyHistory);
      this.#keyLevelPanel = this.#track(togglePanel(this.#settingsKeys.keyLevels, { title: t('Key levels'), width: 420, align: 'left', onClose: () => { this.#keyLevelPanel = null; } }, build), build);
    };
    this.#keyLevels.onclick = () => this.store.set(togglePatch(this.store.state, 'keyLevels'));
    this.#settingsKeys.liquidations.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => this.#buildLiquidations(tools, body, () => this.#liquidationPanel?.render(build));
      this.#liquidationPanel = this.#track(togglePanel(this.#settingsKeys.liquidations, { title: t('Liquidations'), width: 400, align: 'left', onClose: () => { this.#liquidationPanel = null; } }, build), build);
    };
    this.#liquidations.onclick = () => this.store.set(togglePatch(this.store.state, 'liquidations'));
    this.#settingsKeys.liqLevels.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildLiqLevelPanel(this.store, tools, body, () => this.#liqLevelPanel?.render(build), this.liqSource);
      this.#liqLevelPanel = this.#track(togglePanel(this.#settingsKeys.liqLevels, { title: t('Liquidation levels'), width: 400, align: 'left', onClose: () => { this.#liqLevelPanel = null; releaseLiqLevelPanel(); } }, build), build);
    };
    this.#liqLevels.onclick = () => this.store.set(togglePatch(this.store.state, 'liqLevels'));
    this.#alertSplits = { highlights: splitButton(this.#highlights, this.#alertKeys.highlights), notify: splitButton(this.#notifyButton, this.#alertKeys.notify), sound: splitButton(this.#soundButton, this.#alertKeys.sound), waves: splitButton(this.#glass, this.#alertKeys.waves) };
    // Anchor desktop Notify panel to `#notifyBell` (which lives inside the deck fieldset even when `#alertSplits.notify` is temporarily hosted inside a collapsed deck popover).
    this.#alertKeys.notify.onclick = () => this.#openNotify(compactBar() ? this.#alertKeys.notify : this.#notifyBell);
    this.#notifyBell.onclick = () => this.#openNotify(this.#notifyBell);
    // The lamp switches Notify; with nowhere to send yet it opens the panel instead, where a pop-up or a phone channel is set up.
    this.#notifyButton.onclick = () => {
      const notify = this.#notify; if (!notify) return;
      if (!notify.settings.on && !notify.channels().length) { notify.set({ on: true }); this.#openNotify(compactBar() ? this.#alertKeys.notify : this.#notifyBell); return; }
      notify.set({ on: !notify.settings.on });
    };
    // The buttons that have a key, or can be given one: their tooltips end with the one they have now (tip.ts).
    for (const [button, id] of [[this.#trades, 'trades'], [this.#footprint, 'footprint'], [this.#vwap, 'vwap'], [this.#keyLevels, 'keyLevels'], [this.#liquidations, 'liquidations'],
      [this.#liqLevels, 'liqLevels'], [this.#traded, 'traded'], [this.#absorption, 'absorption'], [this.#tpo, 'tpo'], [this.#highlights, 'highlights'], [this.#scripts, 'show-script'],
      [this.#soundButton, 'sounds'], [this.#glass, 'waves'], [this.#coin, 'coin'], [this.#range, 'range'], [this.#rangeCorner, 'range'], [this.#goto, 'goto'], [this.#recenter, 'recenter'],
      [this.#keys, 'list'], [this.#flip, 'shade']] as const) button.dataset.shortcut = id;
    const k = this.#settingsKeys;
    this.#splits = {
      trades: splitButton(this.#trades, k.trades), footprint: splitButton(this.#footprint, k.footprint), vwap: splitButton(this.#vwap, k.vwap),
      keyLevels: splitButton(this.#keyLevels, k.keyLevels), liquidations: splitButton(this.#liquidations, k.liquidations), liqLevels: splitButton(this.#liqLevels, k.liqLevels),
      traded: splitButton(this.#traded, k.traded), absorption: splitButton(this.#absorption, k.absorption), tpo: splitButton(this.#tpo, k.tpo),
    };
    for (const [value, label] of SCOPE_OPTIONS) this.#scope.append(el('button', { textContent: label, onclick: () => this.store.set({ scope: value }) }));
    for (const b of this.#scope.children) (b as HTMLElement).dataset.shortcut = 'scope';
    this.#alertKeys.sound.onclick = () => {
      const sounds = this.#sounds; if (!sounds) return;
      const build = (tools: HTMLElement, body: HTMLElement): void => { tools.append(helpButton('sounds')); buildSoundPanel(this.store, sounds, () => this.#soundPanel?.render(build), tools, body, this.#alerts); };
      this.#soundPanel = this.#track(togglePanel(this.#alertKeys.sound, { title: t('Sounds'), width: 420, align: 'left', onClose: () => { this.#soundPanel = null; } }, build), build);
    };
    this.#soundButton.onclick = () => this.toggleSounds();
    this.#alertKeys.highlights.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => { tools.append(helpButton('highlights')); this.#buildHighlights(tools, body); };
      this.#track(togglePanel(this.#alertKeys.highlights, { title: t('Highlights'), width: 380, align: 'left' }, build), build);
    };
    this.#highlights.onclick = () => this.store.set(togglePatch(this.store.state, 'highlights'));
    this.#alertKeys.waves.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => this.#buildWaves(tools, body);
      this.#track(togglePanel(this.#alertKeys.waves, { title: t('Waves'), width: 400, align: 'left', onClose: () => { this.#wavesPanelFollow = null; } }, build), build);
    };
    this.#heatKey.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => this.#buildHeat(tools, body, () => this.#heatPanel?.render(build));
      this.#heatPanelBuild = build;
      this.#heatPanel = this.#track(togglePanel(this.#heatKey, { title: t('Heatmap'), width: 380, align: 'left', onClose: () => { this.#heatPanel = null; this.#liqNaming = null; this.#heatPanelBuild = null; this.onHeatPanelClose(); } }, build), build);
      if (this.#heatPanel && this.store.state.layer === 'liquidity') this.onWarmHeatScales(true);
    };
    this.#settingsKeys.traded.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => buildTradedPanel(this.store, tools, body, () => this.#tradedPanel?.render(build), () => gridStepFor(this.store.state.mark.price > 0 ? this.store.state.mark.price : 1), { browser: this.sourceKind === 'browser', candles: this.profileHistory, room: () => this.profileRoom?.() ?? null, anchored: () => this.anchoredWindow?.() ?? null, updateNow: () => this.updateAnchored?.(), anchorStart: a => this.profileAnchorStart?.(a) ?? { state: 'coming' }, anchorBar: at => this.profileAnchorBar?.(at) ?? 5 * 60_000 });
      // While Place the anchor is armed the panel stays open over a click on the map (that click places it, Sol: closing it first disarmed
      // it); otherwise a press outside closes it as before.
      const store = this.store;
      this.#tradedPanel = this.#track(togglePanel(this.#settingsKeys.traded, { title: t('Volume profile'), width: 520, align: 'left', get stays(): boolean { return store.state.profileAnchoring; }, onClose: () => { this.#tradedPanel = null; if (this.store.state.profileAnchoring && !this.#placing) this.store.set({ profileAnchoring: false }); } }, build), build);
    };
    this.#traded.onclick = () => this.store.set(togglePatch(this.store.state, 'traded'));
    this.#settingsKeys.absorption.onclick = () => {
      const build = (tools: HTMLElement, body: HTMLElement): void => this.#buildAbsorption(tools, body, () => this.#absorptionPanel?.render(build));
      this.#absorptionPanel = this.#track(togglePanel(this.#settingsKeys.absorption, { title: t('Absorption'), width: 400, align: 'left', onClose: () => { this.#absorptionPanel = null; } }, build), build);
    };
    this.#absorption.onclick = () => this.store.set(togglePatch(this.store.state, 'absorption'));
    for (const style of HEAT_STYLES) this.#heat.style.append(new Option(style.label, style.id));
    this.#heat.style.onchange = () => this.store.set({ heat: { ...this.store.state.heat, style: this.#heat.style.value as HeatStyleId } });
    // Under the Liquidations layer the slider is the layer's own (liq-map.ts), with its own middle.
    const liqLayer = (): boolean => this.store.state.layer === 'liquidation';
    this.#heat.contrast.oninput = () => liqLayer() ? this.store.set({ liqMap: { ...this.store.state.liqMap, contrast: Number(this.#heat.contrast.value) } }) : this.store.set({ heat: { ...this.store.state.heat, contrast: Number(this.#heat.contrast.value) } });
    this.#heat.contrast.ondblclick = () => liqLayer() ? this.store.set({ liqMap: { ...this.store.state.liqMap, contrast: LIQ_CONTRAST.neutral } }) : this.store.set({ heat: { ...this.store.state.heat, contrast: CONTRAST.neutral } });
    for (const [value, label] of BOOK_LEVEL_OPTIONS) this.#heat.smooth.append(new Option(label, value));
    this.#heat.smooth.onchange = () => this.store.set({ heat: { ...this.store.state.heat, smooth: readBookLevels(this.#heat.smooth.value) } });
    for (const [value, label] of HEAT_SCALE_OPTIONS) this.#heat.scale.append(new Option(label, value));
    this.#heat.scale.onchange = () => this.store.set({ heat: { ...this.store.state.heat, scale: readHeatScale(this.#heat.scale.value) } });
    this.#wireHeatScaleSelect(this.#heat.scale);
    this.#heat.lit.oninput = () => { const lit = readHeatLit(Number(this.#heat.lit.value)); this.#heat.litOut.textContent = fmtLit(lit); this.store.set({ heat: { ...this.store.state.heat, lit } }); };
    this.#heat.auto.onclick = () => liqLayer() ? this.#toggleLiqHold() : this.store.set({ heat: { ...this.store.state.heat, auto: !this.store.state.heat.auto } });
    this.#liqLock.onclick = () => this.#toggleLiqHold();
    for (const [value, label] of CELL_DETAILS_OPTIONS) this.#heat.details.append(new Option(label, value));
    this.#heat.details.onchange = () => this.store.set({ cellDetails: readCellDetails(this.#heat.details.value) });
    for (const [value, label] of CELL_DETAILS_TOUCH) this.#heat.detailsTouch.append(new Option(label, value));
    this.#heat.detailsTouch.onchange = () => this.store.set({ cellDetails: readCellDetails(this.#heat.detailsTouch.value) });
    this.#heat.legend.append(this.#heat.lo, this.#heat.hi);
    for (const shading of LANE_SHADINGS) this.#liqShading.append(new Option(lookWords(shading).name, shading));
    this.#liqShading.onchange = () => this.store.set({ liqMap: { ...this.store.state.liqMap, shading: this.#liqShading.value as LaneShading } });
    for (const b of this.#liqTraders.children) (b as HTMLButtonElement).onclick = () => { if (this.#pressLiqShow({ group: (b as HTMLElement).dataset.group as MapTraders })) togglePlus(b as HTMLElement); };
    for (const k of MAP_KINDS) this.#liqKindSel.append(new Option(kindName(k), k));
    // A paid kind without Plus changes nothing: the select goes back to the kind drawn.
    this.#liqKindSel.onchange = () => { this.#pressLiqShow({ kind: this.#liqKindSel.value as LiqCurve }); setValue(this.#liqKindSel, curveOf(this.#liqShown().view)); };
    for (const v of LEVEL_STYLES) this.#liqStyleSel.append(new Option(styleWords(v).name, v));
    this.#liqStyleSel.onchange = () => this.store.set({ liqMap: { ...this.store.state.liqMap, style: this.#liqStyleSel.value as LevelStyle } });
    for (const v of LIQ_SIDES) this.#liqSidesSel.append(new Option(sidesName(v), v));
    this.#liqSidesSel.onchange = () => this.store.set({ liqMap: { ...this.store.state.liqMap, sides: this.#liqSidesSel.value as LiqSides } });
    this.#liqLookSel.onchange = () => {
      const v = this.#liqLookSel.value, q = this.store.state.liqMap, look = v.startsWith('saved:') ? this.store.state.liqLooks[Number(v.slice(6))] : LIQ_LOOKS.find(l => l.id === v)?.scale;
      if (look) this.store.set({ liqMap: withLook(q, look) });
    };
    for (const v of LIQ_ACROSS) this.#liqAcrossSel.append(new Option(v === 'moment' ? t('Each moment') : t('Whole view'), v));
    this.#liqAcrossSel.onchange = () => { const v = this.#liqAcrossSel.value as LiqAcross; this.store.set({ liqMap: { ...this.store.state.liqMap, across: v, ...(v === 'moment' ? { hold: false } : {}) } }); };
    for (const v of LIQ_SIDE_SCALES) this.#liqSideScaleSel.append(new Option(sideScaleName(v), v));
    this.#liqSideScaleSel.onchange = () => this.store.set({ liqMap: { ...this.store.state.liqMap, sideScale: this.#liqSideScaleSel.value as LiqSideScale } });
    this.#liqOpacity.oninput = () => { const v = Number(this.#liqOpacity.value); this.#liqOpacityOut.textContent = `${v} %`; this.store.set({ liqMap: { ...this.store.state.liqMap, opacity: v } }); };
    this.#liqSameBox.onchange = () => {
      const view = this.#liqShown().view;
      this.store.set({ liqMap: { ...this.store.state.liqMap, ...(this.#liqSameBox.checked ? { same: true, compare: false } : { same: false, kind: curveOf(view), group: view.group, compare: false }) } });
    };
    this.#source.onchange = () => this.store.set({ heatmapSource: this.#source.value });
    this.#theme.onclick = () => this.#openThemes();
    this.#language.onclick = () => this.#openLanguages();
    this.#zone.onclick = () => this.store.set({ timeZone: this.store.state.timeZone === 'utc' ? 'local' : 'utc' });
    this.#zoneLocal.onclick = () => this.store.set({ timeZone: 'local' });
    this.#zoneUtc.onclick = () => this.store.set({ timeZone: 'utc' });
    this.#units.onclick = () => this.store.set({ units: this.store.state.units === 'coin' ? 'usd' : 'coin' });
    this.#unitsUsd.onclick = () => this.store.set({ units: 'usd' });
    this.#unitsCoin.onclick = () => this.store.set({ units: 'coin' });
    for (const [choice, b] of this.#historyChoices) b.onclick = () => this.store.set({ phoneHistory: choice });
    this.#flip.onclick = () => this.flipTheme();
    this.#recenter.onclick = () => this.onRecenter();
    // On a phone the button is in Settings, which would cover the map the selection is dragged on.
    this.#range.onclick = () => { this.#sheet?.close(); this.onRange(); };
    this.#rangeCorner.onclick = () => this.onRange();
    this.#author.onclick = () => { toggleAuthor(this.#author); };
    this.venueControl.watch?.(entries => { this.#entries = entries; this.#notice.update(entries); this.#showIdle(this.#drawn); });
    this.#openFeeds = () => void openVenueDialog(this.venueControl, () => this.#selectionProduct(), () => this.onVenuesApplied());
    // On the full bar the venues are no longer chips beside it: the button opens their switches (and, from there, the feeds); on a phone,
    // whose Settings lists every chip, it chooses the feeds.
    const venues = el('button', { class: 'venues-btn', tip: t('Choose which exchanges feed the map. The choice is kept in this browser; nothing changes until you press Apply.'),
      onclick: () => { if (compactBar()) this.#openFeeds(); else this.#openVenueMenu(venues, this.#venueList); } }, this.#venuesLabel, this.#venuesCount);
    this.#heatScale.append(this.#heat.legend, this.#heat.contrast);
    this.#fillHeatControls();
    this.#more.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>';
    this.#more.onclick = () => this.#toggleSheet();
    this.#tapeTab.onchange = () => this.store.set({ phoneTapeTab: this.#tapeTab.checked });
    this.#awake.onchange = () => this.store.set({ keepAwake: this.#awake.checked });
    this.#tabPrice.onchange = () => this.store.set({ tabPrice: this.#tabPrice.checked });
    this.#tabIcon.onchange = () => this.store.set({ tabIcon: this.#tabIcon.checked });
    this.#glass.onclick = () => this.toggleWaves();
    this.#glassSwitch.onchange = () => this.store.set({ material: this.#glassSwitch.checked ? 'glass' : 'solid' });
    this.#waveStrength.oninput = () => { const v = readWaveStrength(Number(this.#waveStrength.value)); this.#waveStrengthOut.textContent = `${v}%`; this.store.set({ waveStrength: v }); };
    const shoot = this.#shot.onclick;
    // The screenshot is of the page, so Settings must be out of the picture before it is taken.
    this.#shot.onclick = event => { if (!this.#sheet) { shoot?.call(this.#shot, event); return; } this.#sheet.close(); requestAnimationFrame(() => requestAnimationFrame(() => { shoot?.call(this.#shot, event); })); };
    this.#venuesButton = venues;
    this.#initBarCustomizer();
    this.#arrange();
    onLayoutMode(() => { this.#arrange(); });
    // The bar is fitted when it is laid out, and again when what its decks' widths depend on changes: the window, the fonts, the theme and
    // frame, the language. Its own height changing (the fit itself, folding it away) asks again and finds the same answer.
    const refit = (): void => { if (this.#fitFrame) return; this.#fitFrame = requestAnimationFrame(() => { this.#fitFrame = 0; this.#fit(); this.#fitRow(); }); };
    addEventListener('resize', refit);
    // The Waves key's room changes with the coin's name and the Install key coming or going too (#fitRow).
    const roomFor = new ResizeObserver(() => this.#askRow());
    roomFor.observe(this.#coin); roomFor.observe(this.#installBar.root);
    this.quote.onWidth = () => this.#askRow();
    void document.fonts?.ready.then(refit);
    new MutationObserver(refit).observe(document.documentElement, { attributes: true, attributeFilter: ['data-frame', 'data-theme', 'data-bar', 'lang'] });
    new ResizeObserver(refit).observe(this.root);
  }

  /**
   * Put every control where the current arrangement wants it. The full toolbar is one wrapping row in its original order; the compact
   * one (a phone, or any screen a finger drives) keeps market, timeframe, status and Settings in a slim top bar and moves the rest into
   * the Settings sheet, grouped by purpose. The same elements move in both directions, so their handlers and state survive a rotation
   * or a window resize.
   */
  /** The heatmap's colour controls gathered in one holding place, from which the full bar's Heatmap deck and a phone's Settings take them. */
  #fillHeatControls(): void { this.#heatctl.replaceChildren(this.#colourSlot, this.#heatScale, this.#heat.auto, this.#heat.smooth); }

  /** The desktop status bar takes the language and theme buttons (and the connection text) from the top bar. */
  /** Remember the lamp panel just opened (or none) and how to redraw it. */
  /** The Candle colours panel (the Chart type menu's last row), under the chart type's button. */
  #openCandleColours(): void {
    const build = (tools: HTMLElement, body: HTMLElement): void => buildCandleColorsPanel(this.store, tools, body, () => this.#candlePanel?.render(build));
    this.#candlePanel = this.#track(togglePanel(this.#chartType, { title: t('Candle colours'), width: 380, align: 'left', onClose: () => { this.#candlePanel = null; } }, build), build);
  }

  #track(panel: Panel | null, build: (tools: HTMLElement, body: HTMLElement) => void): Panel | null {
    this.#open = panel ? { panel, redraw: () => panel.render(build) } : null;
    return panel;
  }

  /** Redraw the lamp panel that is open, after its feature was switched from the keyboard, so its switch says what the lamp does. */
  refreshOpenPanel(): void {
    if (!this.#open || openedPanel() !== this.#open.panel) return;
    // A field being worked in the panel (a date half typed, a colour picker open) is not pulled away by a refresh from the page (history
    // that landed, a profile taken again): the refresh waits until the field is left (Sol, review 2026-11-11).
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.#open.panel.body.contains(active) && active.matches('input:not([type=checkbox]):not([type=radio]), select, textarea')) {
      if (this.#refreshWaits !== active) {
        this.#refreshWaits = active;
        // Not inside the blur: a press on the panel's Move or Add blurs the field first, and a redraw then would remove the button before its
        // click (Sol, review round 2). After the press is over (its click dispatched), and only for the panel still open.
        const panel = this.#open.panel, later = (): void => { window.setTimeout(() => { if (this.#refreshWaits === active) this.#refreshWaits = null; if (this.#open?.panel === panel) this.refreshOpenPanel(); }, 0); };
        active.addEventListener('blur', () => { if (this.#pressing) window.addEventListener('pointerup', later, { once: true, capture: true }); else later(); }, { once: true });
      }
      return;
    }
    this.#open.redraw();
  }
  /** The field of the open panel a refresh waits to be left (`refreshOpenPanel`), if any. */
  #refreshWaits: HTMLElement | null = null;
  /** A pointer is down somewhere on the page (a press under way; `refreshOpenPanel` waits for it to end). Kept by the constructor's listeners. */
  #pressing = false;
  /** Redraw the Volume profile panel if it is the one open: what of the profiles has no room changed (a resize), and its sketch and note say so. */
  refreshTradedPanel(): void { if (this.#tradedPanel && this.#open?.panel === this.#tradedPanel) this.refreshOpenPanel(); }
  /** Set while the panels close for an anchor to be placed on a phone, so their closing does not disarm it. */
  #placing = false;
  /**
   * An anchor (the VWAP's or the profile's) was armed: on a phone or a touch tablet its panel and the Settings sheet cover the map, so they
   * close, the placement staying armed, and a note says to tap the candle, with Cancel (Sol, code review 2026-11-10: the sheet's scrim took
   * the tap and its closing disarmed the placement). On a desktop the panel stays open over the map and nothing changes.
   */
  anchorArmed(): void {
    if (!compactBar()) return;
    this.#placing = true;
    try { this.#vwapPanel?.close(); this.#tradedPanel?.close(); closeSheet(); } finally { this.#placing = false; }
    toast(t('Tap the candle on the map where the anchor goes.'), { ms: 30_000, action: { label: t('Cancel'), run: () => this.store.set({ vwapAnchoring: false, profileAnchoring: false }) } });
  }
  /**
   * A word while an anchor is being placed and a click placed nothing (the empty future, too far back): the tool stays armed, with Cancel. On
   * a phone it says again to tap a candle, and stays as long as the first note did, since it took that note's place.
   */
  anchorHint(message: string): void {
    const phone = compactBar(), text = phone ? `${message} ${t('Tap the candle on the map where the anchor goes.')}` : message;
    toast(text, { ms: phone ? 30_000 : 4_000, action: { label: t('Cancel'), run: () => this.store.set({ vwapAnchoring: false, profileAnchoring: false }) } });
  }

  /**
   * The Go to panel: a date and time on the page's clock, the map centred on it at its zoom. It says how far back the depth and the candles
   * reach (the chart holds its last 500 candles), goes to the start of them for an earlier moment and to the live edge for one to come.
   */
  openGoTo(): void {
    // A phone has no corner key: Settings' tile opens it there, a sheet that covers the map, so it goes away once the map has moved.
    const phone = compactBar(), anchor = phone ? this.#more : this.#goto;
    const host = this.goTo; if (!host || !anchor.isConnected) return;
    const zone = this.store.state.timeZone;
    let message = '';
    const build = (_tools: HTMLElement, body: HTMLElement): void => {
      const input = el('input', { type: 'datetime-local', class: 'goto-time', value: formatDateTime(host.centre(), zone), ariaLabel: t('Date and time') });
      const go = (): void => {
        const asked = parseDateTime(input.value, zone);
        if (asked === null) { message = t('Choose a date and a time.'); panel?.render(build); return; }
        // A membership's older history (Plus) and the levels history (under the Liquidations layer) can be gone to.
        const { depth, candles, plus, levels = null } = host.earliest();
        const liqBound = this.#layerFrom(levels);
        const earliest = [depth, candles, plus, liqBound].filter((v): v is number => v !== null).reduce<number | null>((a, b) => a === null ? b : Math.min(a, b), null);
        const where = clampGoTo(asked, earliest, Date.now());
        if (where.clamped === 'live') { host.live(); message = t('That is still to come: back at the live edge.'); }
        else { host.go(where.t); message = where.clamped === 'before' ? t('Nothing is held that far back: at the start of what is, {time}.', { time: clock(where.t, true) }) : t('At {time}.', { time: clock(where.t, true) }); }
        if (phone) { panel?.close(); toast(message); return; }
        panel?.render(build);
      };
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      // Replay from the moment chosen: the same clamp as Go, and nothing to replay from now or later.
      const replay = (): void => {
        const asked = parseDateTime(input.value, zone);
        if (asked === null) { message = t('Choose a date and a time.'); panel?.render(build); return; }
        const { depth, candles, levels = null } = host.earliest();
        const liqBound = this.#layerFrom(levels);
        const earliest = [depth, candles, liqBound].filter((v): v is number => v !== null).reduce<number | null>((a, b) => a === null ? b : Math.min(a, b), null);
        const where = clampGoTo(asked, earliest, Date.now());
        if (where.clamped === 'live') { message = t('That is still to come: there is nothing to replay yet.'); panel?.render(build); return; }
        host.replay(where.t); panel?.close();
      };
      body.append(el('div', { class: 'goto-row' }, input, button(t('Go'), go, t('Centre the map on this moment')), button(t('Replay from here'), replay, t('Play what was recorded back from this moment, as if it were live'))));
      if (message) body.append(el('p', { class: 'panel-note goto-message', textContent: message }));
      // Under the Liquidations layer the map draws the levels' history: where it begins, not the book's.
      const { depth, candles, levels = null } = host.earliest(), liqLayer = this.store.state.layer === 'liquidation';
      body.append(note([liqLayer && levels !== null ? t('Liquidation levels are recorded from {time}.', { time: clock(levels, true) }) : this.store.state.layer === 'skiron' ? t('Skiron\'s hourly maps begin at {time}.', { time: clock(Date.parse(SKIRON_SINCE), true) }) : depth !== null ? t('Depth is recorded from {time}.', { time: clock(depth, true) }) : '', candles !== null ? t('Candles at this timeframe reach back to {time}.', { time: clock(candles, true) }) : ''].filter(Boolean).join(' ')));
      requestAnimationFrame(() => input.focus());
    };
    const panel = togglePanel(anchor, { title: t('Go to'), width: 340, align: 'right', stays: true }, build);
  }

  /** From when on the heat map chosen shows something, where that is not the book's own recording: the levels' history, or Skiron's hourly maps. */
  #layerFrom(levels: number | null): number | null { const { layer } = this.store.state; return layer === 'liquidation' ? levels : layer === 'skiron' ? Date.parse(SKIRON_SINCE) : null; }

  #openLayouts(anchor: HTMLElement): void {
    const actions = this.layouts; if (!actions) return;
    const ui = newGalleryState();
    // A redraw after the panel was closed (a toast's Undo, a frame later) leaves it closed.
    const build = (_tools: HTMLElement, body: HTMLElement): void => buildGallery(actions, body, () => { if (panel && openedPanel() === panel) panel.render(build); }, ui, () => this.openBackup(anchor));
    const panel = togglePanel(anchor, { title: t('Layouts'), width: 560, align: 'right' }, build);
    // The toast of a deleted layout can outlive the panel it was deleted from: its Undo redraws the Layouts panel that is open then.
    actions.onListChanged = () => { if (panel && openedPanel() === panel) panel.render(build); };
  }

  /** My data (backup-panel.ts), from the Layouts panel, a touch screen's Settings or the Run locally panel. */
  openBackup(anchor: HTMLElement): void { openMyData(anchor); }

  /** The status bar's words on the recording, where they have no room in it (status-led.ts): its Data button says them, and the window it opens. */
  sayOnData(words: readonly { readonly text: string; readonly tip: string }[]): void { this.#onData = words; setTip(this.#data, [t('Download the recorded data'), ...words.map(word => word.text)].join('\n')); }
  #onData: readonly { readonly text: string; readonly tip: string }[] = [];
  /** The Data window: from its button, or a pane's own at that pane's set. Its anchor is the status bar's button, or the Plus button for someone looking at the samples. */
  openData(set?: SetId, from?: HTMLElement): void {
    const anchor = from ?? (this.#data.isConnected && !this.#data.hidden ? this.#data : this.#plus);
    void lazy(() => import('./data/panel.ts')).then(m => m?.openData(anchor, set, this.#onData));
  }
  /** The switches a key can have too (main.ts), as their buttons press them. */
  toggleSounds(): void {
    const on = !this.store.state.sounds.on, sounds = this.#sounds;
    this.store.set({ sounds: { ...this.store.state.sounds, on } });
    // The press is the gesture a browser waits for before it lets a page play sound.
    if (on && sounds) void sounds.engine.unlock().then(() => this.store.set({ soundState: sounds.engine.state }));
  }
  toggleWaves(): void { this.store.set({ material: this.store.state.material === 'glass' ? 'solid' : 'glass' }); }
  #clearWaveFlash(): void {
    if (this.#waveFlashTimer) { self.clearTimeout(this.#waveFlashTimer); this.#waveFlashTimer = 0; }
    this.#glass.classList.remove('flash');
    this.#waves.classList.remove('flash');
  }
  /** Briefly brighten the active Waves LED when a market order or flow wave fires (rate-limited by UiGlass). */
  flashWaves(strength = 1): void {
    if (this.store.state.material !== 'glass' || !(strength > 0)) { this.#clearWaveFlash(); return; }
    const boost = (0.55 + 0.45 * Math.min(1, Math.max(0, strength))).toFixed(2);
    this.#waveFlashPhase = !this.#waveFlashPhase;
    const phase = this.#waveFlashPhase ? 'a' : 'b';
    this.#glass.style.setProperty('--flash-boost', boost);
    this.#waves.style.setProperty('--flash-boost', boost);
    this.#glass.dataset.flash = phase;
    this.#waves.dataset.flash = phase;
    this.#glass.classList.add('flash');
    this.#waves.classList.add('flash');
    if (this.#waveFlashTimer) self.clearTimeout(this.#waveFlashTimer);
    this.#waveFlashTimer = self.setTimeout(() => {
      this.#waveFlashTimer = 0;
      this.#glass.classList.remove('flash');
      this.#waves.classList.remove('flash');
    }, 360);
  }
  flipTheme(): void { const s = this.store.state; this.store.set(themeChange(s, flippedTheme(s), true)); }
  openCoins(): void { this.#coin.click(); }

  /** The list of keyboard shortcuts, where a key is changed too (keys-panel.ts; the status bar's Keys button, and ?). */
  openShortcuts(): void {
    if (!this.#keys.isConnected) return;
    let stop = (): void => {};
    togglePanel(this.#keys, { title: t('Keyboard shortcuts'), width: 720, align: 'right', onClose: () => stop() }, (tools, body) => { stop(); stop = buildKeysPanel(tools, body); });
  }

  /** What changed on the page, day by day: from its button, Settings, or the notice that a newer version is out. */
  openNews(): void {
    this.#sheet?.close();
    toggleNews(this.#news.isConnected && !compactBar() ? this.#news : this.#more);
  }
  /** The dot on What's new, laid over the button's corner: it changes no box. */
  #lightNews(): void {
    const unseen = newsSeen.unseen;
    this.#news.toggleAttribute('data-unseen', unseen);
    setTip(this.#news, unseen ? t('What changed on this page, day by day. The dot: there is something you have not looked at yet.') : t('What changed on this page, day by day'));
  }

  /** Put the status buttons in the status bar's `host`, `leads` first (Run locally and Connect AI), and the update notice in its `notices`. */
  hostStatusControls(host: HTMLElement, notices: HTMLElement | null = null, leads: readonly HTMLElement[] = []): void { this.#statusHost = host; this.#statusNotices = notices; this.#statusLeads = leads; this.#arrange(); }

  /** What the site's answer about the build it serves means (update-check.ts `watchBuild`): offer the newer one, take the offer back, or nothing. */
  answerBuild(meaning: BuildAnswer, deployed: string | null = null): void { this.#update.answer(meaning, deployed); }
  /** Whether the update notice is currently allowed to be shown (false during the 24-hour quiet window after dismissal). */
  mayOfferBuild(): boolean { return this.#update.mayOfferNow(); }
  /** Register a hook fired when the user dismisses the update notice (cancels background prewarming). */
  onDismissBuild(fn: (() => void) | null): void { this.#update.onDismiss = fn; }

  /** The browser tab's two switches, from the status bar's Tab key. */
  #openTab(): void {
    const build = (_tools: HTMLElement, body: HTMLElement): void => {
      const s = this.store.state;
      body.append(
        switchRow(t('Price in the title'), t('The tab\'s title starts with the price and which way the candle under way is going.'), s.tabPrice, on => this.store.set({ tabPrice: on })),
        switchRow(t('Candle as the icon'), t('The tab\'s icon is the candle under way, so a pinned tab, which shows no title, still shows where the price is going. Safari keeps the page\'s own icon.'), s.tabIcon, on => this.store.set({ tabIcon: on })));
    };
    togglePanel(this.#tab, { title: t('Browser tab'), width: 340, align: 'right' }, build);
  }

  /** Take the tour (the Tour button, the invitation): a bar folded away is brought back for it and folded again after. */
  startTour(): void {
    if (this.#barEditing) return;
    // The invitation has been answered, whichever button answered it.
    this.#invite.root.hidden = true;
    showTour({ prepare: () => {
      if (!this.store.state.barCollapsed) return () => {};
      this.store.set({ barCollapsed: false });
      // The setting is written as it changes: a tab closed or reloaded in the middle of the tour must not leave the bar unfolded for good.
      const fold = (): void => this.store.set({ barCollapsed: true });
      window.addEventListener('pagehide', fold);
      return () => { window.removeEventListener('pagehide', fold); fold(); };
    } });
  }
  /** Offer the tour to a visitor who has not been offered it; false when something is open over the page and it should be tried again. */
  inviteToTour(): boolean { return this.#invite.offer(); }

  /**
   * The notices lie over the top of the chart, one under the other, each under the one above by what that one measures now: a notice that wraps on a narrow
   * screen (the blocked venues' is three lines on a phone) is taller than the fixed step the stylesheet would give it, and the next would cover its words.
   */
  #stackNotices(): void {
    let top = 4;
    for (const notice of this.#notices()) {
      // One that lies elsewhere (the update notice in the status bar) is not stacked; nor is the tour's invitation on a phone, which waits above
      // the tab bar (mobile.css): the open tab's own buttons are right under the bar.
      if (notice.hidden || notice.parentElement !== this.root || (notice === this.#invite.root && isPhone())) { notice.style.top = ''; continue; }
      notice.style.top = `calc(100% + ${top}px)`; notice.style.setProperty('--stacked', `${top}px`);
      top += notice.offsetHeight + 4;
    }
  }

  /** The notices that can lie under the bar, top first (the update notice is a line of the status bar on a computer). */
  #notices(): HTMLElement[] { return [this.#notice.root, this.#coinNotice, this.#invite.root, this.#update.root]; }

  /** The Tape tab's switch: `shows` is what the tab shows now, null hides the switch (another tab, or not a phone). */
  setTapeView(shows: PhoneTape | null): void {
    const b = this.#tapeView;
    b.hidden = shows === null;
    // The Waves key has this place on every other tab (only a phone's bar shows it: mobile.css).
    if (this.#waves.hidden !== !b.hidden) this.#waves.hidden = !b.hidden;
    this.#askRow();
    if (shows === null || b.dataset.shows === shows) return;
    b.dataset.shows = shows;
    const toChart = shows === 'list';
    b.setAttribute('aria-label', toChart ? t('Tape as a chart') : t('Tape as a list'));
    setTip(b, toChart ? t('The tape as a chart: every trade since the page opened, by price, with the book on both sides.') : t('The tape as a list: every order as it arrives, newest on top.'));
  }

  /** Fold the bar away or bring it back (`state.barCollapsed`): kept ephemerally unfolded while editing so `#fit()` always measures live. */
  setCollapsed(collapsed: boolean): void {
    const effective = collapsed && !this.#barEditing;
    const held = this.root.contains(document.activeElement) || (this.#deckPopover?.panel.root.contains(document.activeElement) ?? false);
    if (effective) this.#closeDeckPopover();
    this.root.classList.toggle('collapsed', effective);
    this.#collapse.setAttribute('aria-expanded', String(!effective));
    // A control of the bar that held the focus goes with the fold (the Hide button, or the Tour button after a tour that had unfolded the bar): the arrow that unfolds it takes the focus.
    if (effective && held) this.#expand.focus({ preventScroll: true });
  }

  /**
   * Open the Volume profile panel (from a band's header on the map, or a tag of what has no room) and show where each measure is drawn: a
   * band's settings live with the profile's, a click from where it is drawn. An open panel stays and only scrolls there.
   */
  openTradedPanel(): void {
    if (!this.#tradedPanel) this.#settingsKeys.traded.click();
    this.#tradedPanel?.body.querySelector('[data-section="placement"]')?.scrollIntoView({ block: 'start' });
  }

  /** The Tape view's choices (panes/candle-pane.ts `settingsFields`), a section of the phone's Settings; set by the page. */
  tapeFields: (() => [string, HTMLElement][]) | null = null;
  /**
   * A phone tab's pane's own settings (the Flow column's, the order book's, the Tape list's): how the Settings sheet opens them, or null where
   * the tab has none of its own beyond the sheet; set by the page.
   */
  ownSettings: ((tab: DockTab) => (() => void) | null) | null = null;
  /** Go to the Map tab (the dock's own tap); set by the page. */
  showMap: (() => void) | null = null;

  /**
   * The phone's tab on screen, or the arrangement, changed: an open Settings sheet is filled again for it (a Panels switch can take away the
   * tab it was opened on), so it never offers what changes nothing on the tab now shown.
   */
  setTab(tab: DockTab): void {
    this.#dockTab = tab;
    if (this.#sheet && this.#sheetKey !== this.#planKey()) this.#fillSheet(this.#sheet.body);
  }

  /** Put Recenter in a corner of the map `host` (on the full toolbar; the compact bar keeps it beside the timeframes). */
  placeRecenter(host: HTMLElement): void { this.#mapHost = host; this.#arrange(); }
  /** The PnL positions' split button (positions/toggle.ts), handed over by the page under the tiers only: held in its own Plus deck on the full bar once subscribed to Plus. */
  #positions: HTMLElement | null = null;
  /** The $100 plan's two (inner/): Skiron's split button and Argus's clock, in the same deck, for its members alone; set by the page. */
  #inner: Record<InnerControl, HTMLElement | null> = { skiron: null, argus: null };
  innerOffered: (() => boolean) | null = null;
  /** What those features add to the list of the Bar button: the switch of what they show in the bottom bar. */
  innerSwitch: (() => BarSwitch | null) | null = null;
  /** Their part of the Design Studio (inner/stripe/studio.ts). */
  innerStudio: ((tell: StudioPartTell) => StudioPart | null) | null = null;
  #plusDeckShown = '';
  /** Whether this visitor has the PnL positions (a Plus member, on a desktop): gates the dedicated Plus deck and what the coin picker says of them; set by the page. */
  positionsOffered: (() => boolean) | null = null;
  #hasPositions(): boolean { return this.#positions !== null && this.positionsOffered?.() === true; }
  #innerNode(id: InnerControl): HTMLElement | null { return this.innerOffered?.() === true ? this.#inner[id] : null; }
  /** What the Plus deck holds for this visitor, or '' where it is not there. */
  #plusDeckKey(): string { return [this.#hasPositions() ? 'positions' : '', ...INNER_CONTROLS.filter(id => this.#innerNode(id))].filter(Boolean).join(); }
  placePositions(button: HTMLElement | null): void { this.#positions = button; this.#arrange(); }
  placeInner(id: InnerControl, button: HTMLElement | null): void { this.#inner[id] = button; this.#arrange(); }
  /** Open what its button opens, from another place (a phone's member pop-up). */
  openInner(id: InnerControl): void { const node = this.#innerNode(id); (node instanceof HTMLButtonElement ? node : node?.querySelector('button'))?.click(); }
  /** Rebuild the desktop bar whenever a membership activates or expires so the dedicated Plus deck, and what it holds, appears or hides cleanly. */
  syncPositionsAccess(): void { if (this.#plusDeckKey() !== this.#plusDeckShown) this.#arrange(); }

  #arrange(): void {
    this.#closeDeckPopover();
    this.#recenter.classList.toggle('map-recenter', !compactBar() && this.#mapHost !== null);
    if (!compactBar()) {
      this.#sheet?.close();
      this.#fillHeatControls();
      // The colour scale with the Heatmap key at its end (the scale may come back from a phone's Settings row).
      this.#heatSplit.replaceChildren(this.#heatScale, this.#liqLock, this.#heatKey);
      const inCorner = this.#mapHost !== null;
      if (inCorner) { this.#mapTools.replaceChildren(this.#layoutCorner, this.#goto, this.#rangeCorner, ...(this.#drawCorner ? [this.#drawCorner] : []), this.#recenter, this.#mapMax); this.#mapHost!.prepend(this.#mapTools); }
      const host = this.#statusHost;
      // With a status bar the connection state and the language and theme buttons live there.
      host?.replaceChildren(...this.#statusLeads, this.#data, this.#news, this.#offBarButton, this.#barButton, this.#keys, this.#tab, this.#zone, this.#units, this.#language, this.#theme);
      // A console of decks, each a framed group of what belongs together, at most two rows tall, wrapping as whole decks (Karl,
      // 2026-10-16: one wrapping row read as a jumble). The venues are switched from the Venues button, not listed as chips.
      setTip(this.#venuesButton!, t('Venues: switch each exchange on or off for the map, the book and the flow column, or choose which ones feed the page'));
      this.root.classList.add('cockpit');
      this.root.classList.toggle('bar-editing', this.#barEditing);
      this.#barButton.hidden = false;
      this.#collapse.hidden = this.#barEditing;
      this.#collapse.disabled = this.#barEditing;
      this.#restoreLiveControls();
      const sp = this.#splits!;
      // The name of the page is the last deck's title: what it holds is about the page itself (the guide, the author, installing it). The
      // arrow that folds the bar away sits on that deck's bottom edge, taking no width: room kept for it at the bar's end wrapped this deck
      // onto a second row at 1,600 px, doubling the bar, and the top edge holds the title.
      // The Guide and the Author share its first row and the marks its second, Install before the screenshot: offered, the two marks halve the
      // row, otherwise the screenshot takes it whole (Karl, 2026-11-30: with the Plus button hidden the Guide stood alone, a gap beside it). While
      // Plus is sold, and again under the tiers (`plusPlaced`), its button stands beside the Guide and Author leads the marks, as before
      // (`.deck-tools-plus`, styles.css).
      const unhosted = host ? [] : [this.#tab, this.#zone, this.#units, this.#language, this.#theme, this.#status];
      const activeSpec = this.#barEditing && this.#barDraft ? this.#barDraft : this.#barSpec;
      this.#plusDeckShown = this.#plusDeckKey();
      this.#deckBreaks = []; this.#fitted = null; this.#fittedOrder = ''; this.#fittedCollapsed = ''; this.#collapsedDecks.clear();
      if (!this.#barEditing && isDefaultBarSpec(activeSpec)) {
        const tools = !plusPlaced()
          ? deck('tools', 'RTB FLOW', [this.#guide, this.#author], [this.#install.root, this.#shot, ...unhosted])
          : deck('tools', 'RTB FLOW', [this.#plus, this.#guide], [this.#author, this.#install.root, this.#shot, ...unhosted]);
        tools.classList.toggle('deck-tools-plus', plusPlaced());
        (tools.querySelector(':scope > legend') ?? tools).append(this.#collapse);
        this.#decks = [
          deck('market', t('Market'), [this.#coin, this.#market], [this.#scope, this.#venuesButton!]),
          deck('time', t('Time'), [this.#timeframes], inCorner ? [] : [this.#recenter]),
          deck('heat', t('Heatmap'), [...(LAYER_CHOICE ? [this.#layer] : []), this.#sourceSlot, this.#colourSlot], [this.#heatSplit]),
          deck('panels', t('Panels'), [this.#toggles]),
          // The Range tool is the map corner's Select when the map holds its tools (Karl, 2026-10-27: the deck's Range was the same button twice).
          deck('chart', t('Chart'), [sp.footprint, sp.trades, sp.liquidations, ...(liqLevelsUrl() ? [sp.liqLevels] : []), sp.absorption], [sp.traded, sp.tpo, sp.keyLevels, sp.vwap, this.#scriptsSplit, ...(inCorner ? [] : [this.#range])]),
          // Waves beside Sounds (Karl, 2026-10-30, from the status bar's corner): with Highlights, the three ways the page says that something large
          // happened, marked, heard and seen across the screen.
          deck('alerts', t('Alerts'), [this.#alertSplits!.highlights, this.#notifyBell], [this.#alertSplits!.sound, this.#alertSplits!.waves]),
          // Dedicated Plus deck appears once subscribed to Plus, prioritized over collapsible decks on tighter screens.
          ...(this.#plusDeckShown ? [deck('plus', PLUS_NAME, this.#hasPositions() ? [this.#positions!] : [], INNER_CONTROLS.flatMap(id => this.#innerNode(id) ?? []))] : []),
          tools];
      } else {
        this.#decks = this.#buildCustomDecks(activeSpec, inCorner, unhosted);
      }
      if (this.#view) this.#decks.unshift(this.#view.deck);
      this.#prepareCollapsibleDecks();
      // The update notice is a line of the status bar, where it covers nothing (under the bar it would lie over the map's own buttons);
      // without a status bar it waits under the bar with the others.
      const notices = host ? this.#statusNotices : null;
      notices?.replaceChildren(this.#update.root);
      this.root.replaceChildren(...this.#decks, this.#expand, this.#notice.root, this.#coinNotice, this.#invite.root, ...(notices ? [] : [this.#update.root]));
      if (this.#barEditing) this.#barEditor.decorateLiveBar(this.root, activeSpec);
      this.#fit();
      this.#syncBarStatus();
      return;
    }
    // A phone or compact touch bar ignores desktop customization and always keeps the full canonical controls.
    if (this.#barEditing) this.#barEditor.revert();
    this.#offBarPanel?.close();
    this.#barButton.hidden = true;
    this.#offBarButton.hidden = true;
    this.#collapse.hidden = false;
    this.#collapse.disabled = false;
    this.root.classList.remove('bar-editing');
    this.#restoreLiveControls();
    // A phone has Range in Settings and Recenter beside the timeframes: the map's corner stays clear.
    this.#mapTools.remove();
    setTip(this.#venuesButton!, t('Choose which exchanges feed the map. The choice is kept in this browser; nothing changes until you press Apply.'));
    this.root.classList.remove('cockpit'); this.root.classList.toggle('has-plus', plusPlaced());
    this.#unfit();
    this.root.replaceChildren(
      el('div', { class: 'tb-bar' },
        // The coin alone (Karl, 2026-10-17): the market is chosen in Settings, where the venues are. Plus ends the row; on a phone it takes the
        // fold arrow's place (Karl, 2026-12-07: "maybe replacing the collapse button with the plus button"; nine keys did not fit, and the
        // arrow was already cut off on the Tape tab), and folding the bar is a tile of Settings there (mobile.css `.has-plus`).
        el('div', { class: 'tb-row tb-main' }, this.#brand, this.#coin, this.quote.root, this.#spacer, this.#installBar.root, this.#tapeView, this.#waves, this.#status, this.#flip, this.#more, ...(plusPlaced() ? [this.#plus] : []), this.#collapse),
        el('div', { class: 'tb-row tb-time' }, this.#timeframes, ...(this.#view ? [this.#view.key] : []), this.#recenter)),
      this.#expand, this.#notice.root, this.#coinNotice, this.#invite.root, this.#update.root);
  }

  #askRow(): void { if (this.#rowFrame) return; this.#rowFrame = requestAnimationFrame(() => { this.#rowFrame = 0; this.#fitRow(); }); }

  /**
   * What the compact row has room for beside its keys, tried in this order and measured in the page, never chosen by a width: the price with the
   * day's change after it (where timeframes in the same row keep a finger's width); with the change under it (the Install key takes the room of the
   * longer line); the same without the page's mark, without
   * the Waves key, without both; and no price. What gives way is gone whole (`no-room`, mobile.css), so no key is ever cut off and no empty place
   * is left: a long coin's name beside Install does it, or one row that holds the timeframes too (VIRTUAL at 600 px held sideways ended 22 px past
   * the screen). The Waves wait in Settings, under Alerts. Asked when the window, the coin's name, the Install key, the tab or the length of the
   * price changes, never by a change of state, so switching the Waves moves nothing.
   */
  #fitRow(): void {
    const key = this.#waves, mark = this.#brand, row = key.parentElement;
    if (!row) return;
    const box = getComputedStyle(row).display === 'contents' ? row.parentElement : row;
    if (!box) return;
    key.classList.remove('no-room'); mark.classList.remove('no-room');
    const waves = !key.hidden && getComputedStyle(key).display !== 'none';
    const items: Element[] = [];
    const take = (node: Element): void => { for (const child of node.children) { if (getComputedStyle(child).display === 'contents') take(child); else items.push(child); } };
    take(box);
    const edge = box.getBoundingClientRect().right - (parseFloat(getComputedStyle(box).paddingRight) || 0) + 0.5;
    const fits = (form: QuoteForm, noMark: boolean, noWaves: boolean): boolean => {
      this.quote.form = form; mark.classList.toggle('no-room', noMark); key.classList.toggle('no-room', noWaves);
      return Math.max(...items.map(node => node.getBoundingClientRect().right)) <= edge;
    };
    // What may give way, in turn; the Tape tab's own key has the Waves key's place there and stays.
    const away: [boolean, boolean][] = waves ? [[false, false], [true, false], [false, true], [true, true]] : [[false, false], [true, false]];
    const time = items.find(node => node.classList.contains('seg')), pressable = (): boolean => !time || time.getBoundingClientRect().width >= time.childElementCount * 32;
    if (this.quote.known && ((fits('line', false, false) && pressable()) || away.some(([m, w]) => fits('stack', m, w)))) return;
    away.some(([m, w]) => fits('none', m, w));
  }

  /**
   * Scale the full bar, or break it into rows, to fit its window (`fitBar`, bar-fit.ts). The decks are measured at their own size, the bar
   * laid out as one row at zoom 1 (`.fitting`); what is applied is `--bar-zoom` (the stylesheet's `zoom`), a break before each deck that begins
   * a row, and each deck's own width as how much it grows with its row (`--deck-grow`): the decks of a row grow by one factor, keeping their
   * proportions. Nothing is written when the answer is the one already applied, so a bar that has not changed does not move.
   */
  #fit(): void {
    const bar = this.root;
    // A bar folded away has no decks to measure (they are not laid out): its fit stays, and is right again the moment it unfolds.
    if (!bar.classList.contains('cockpit') || !bar.isConnected || bar.classList.contains('collapsed')) return;
    this.#alignDecks();
    this.#syncCollapsedDecks();
    const decks = this.#decks.filter(d => d.parentElement === bar), ids = decks.map(d => d.dataset.deck ?? ''), style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0, pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    // Measure each deck's expanded natural width and (for collapsible decks) compact popover-trigger width at `zoom`.
    const measureExpanded = (zoom: number): { widths: number[]; available: number } => {
      bar.style.setProperty('--fit-zoom', String(zoom)); bar.classList.add('fitting');
      const widths = decks.map(d => {
        if (this.#deckPopover?.deckEl === d) return this.#deckExpandedW.get(d) ?? d.getBoundingClientRect().width / zoom;
        const w = d.getBoundingClientRect().width / zoom;
        if (zoom === 1) this.#deckExpandedW.set(d, w);
        return w;
      });
      const available = bar.getBoundingClientRect().width;
      bar.classList.remove('fitting');
      return { widths, available };
    };
    const measureCollapsed = (zoom: number, fallback: readonly number[]): number[] => {
      if (this.#barEditing || !this.#deckCollapseBtns.size) return [...fallback];
      bar.style.setProperty('--fit-zoom', String(zoom)); bar.classList.add('fitting', 'fitting-collapsed');
      const widths = decks.map((d, k) => d.dataset.collapsible === '1' ? d.getBoundingClientRect().width / zoom : fallback[k]!);
      bar.classList.remove('fitting', 'fitting-collapsed');
      return widths;
    };
    // The bevel frame is not scaled: held, a button's borders go from 1 + 1 px to 2 + 0, and under a fractional zoom those snap apart (1 + 1 px, then 1 + 0:
    // the box loses a pixel when it is pressed or switched on). It collapses lower-priority decks first, then takes balanced rows at zoom 1.
    const activeSpec = this.#barEditing && this.#barDraft ? this.#barDraft : this.#barSpec;
    const rowsOrder = (this.#barEditing || hasCustomDeckOrder(activeSpec)) ? ids : ROWS_ORDER;
    const floor = document.documentElement.dataset.frame === 'bevel' ? 1 : BAR_ZOOM_FLOOR;
    const first = measureExpanded(1), available = first.available, measured = new Set([1]);
    let expandedWidths = first.widths;
    let collapsedWidths = measureCollapsed(1, expandedWidths);
    let plan = this.#barEditing
      ? { ...arrangeBar(ids, expandedWidths, gap, pad, available, floor, rowsOrder), collapsed: [] as readonly string[] }
      : planBarCollapse(ids, expandedWidths, collapsedWidths, gap, pad, available, floor, rowsOrder, this.#collapsedDecks);
    let fit = plan.fit;
    // A scaled bar is measured again at its scale, and fitted with each deck's widest width so far, until the scale it takes is one it was
    // measured at: what it is fitted with is never narrower than what it draws at that scale, so no row it is given overflows.
    for (let tries = 0; tries < 20 && !measured.has(fit.zoom); tries++) {
      const thereExp = measureExpanded(fit.zoom).widths;
      const thereCol = measureCollapsed(fit.zoom, thereExp);
      measured.add(fit.zoom);
      expandedWidths = expandedWidths.map((w, k) => Math.max(w, thereExp[k] ?? 0));
      collapsedWidths = collapsedWidths.map((w, k) => Math.max(w, thereCol[k] ?? 0));
      plan = this.#barEditing
        ? { ...arrangeBar(ids, expandedWidths, gap, pad, available, floor, rowsOrder), collapsed: [] as readonly string[] }
        : planBarCollapse(ids, expandedWidths, collapsedWidths, gap, pad, available, floor, rowsOrder, this.#collapsedDecks);
      fit = plan.fit;
    }
    const nextCollapsed = new Set(plan.collapsed);
    decks.forEach((d, k) => {
      d.classList.toggle('deck-collapsed', nextCollapsed.has(ids[k]!));
    });
    if (this.#deckPopover && !nextCollapsed.has(this.#deckPopover.deckId)) {
      this.#closeDeckPopover();
      this.#alignDecks();
    }
    this.#collapsedDecks = nextCollapsed;
    const widths = ids.map((id, k) => nextCollapsed.has(id) ? collapsedWidths[k]! : expandedWidths[k]!);
    this.#barOverflow = available > 0 && widths.some(w => w * fit.zoom + pad > available + 1);
    // Its own width is where it starts in its row, not what its contents would ask for (a grid of even columns asks for its widest times
    // their number), and half a pixel under it, so that rounding never moves a deck of a row that just fits onto the next: the row is broken
    // where the fit broke it. Written whenever it changes (a theme or a font can change a deck and not the fit), and only then, so a refit
    // that finds the same answer writes nothing.
    decks.forEach((d, k) => {
      const grow = String(Math.round(widths[k]!)), basis = `${Math.max(0, widths[k]! - 0.5).toFixed(2)}px`;
      if (d.style.getPropertyValue('--deck-grow') !== grow) d.style.setProperty('--deck-grow', grow);
      if (d.style.getPropertyValue('--deck-w') !== basis) d.style.setProperty('--deck-w', basis);
    });
    const was = this.#fitted, order = plan.order.join(), collapsedKey = plan.collapsed.join(',');
    if (was && was.zoom === fit.zoom && was.breaks.join() === fit.breaks.join() && this.#fittedOrder === order && this.#fittedCollapsed === collapsedKey) {
      if (this.#barEditing) this.#barEditor.reposition();
      return;
    }
    this.#fitted = fit; this.#fittedOrder = order; this.#fittedCollapsed = collapsedKey;
    bar.style.setProperty('--bar-zoom', String(fit.zoom));
    for (const b of this.#deckBreaks) b.remove();
    this.#deckBreaks = [];
    // The decks in the order taken, moving only those out of place (a deck moved loses the keyboard, which is given back).
    const active = document.activeElement, shown = plan.order.map(k => decks[k]!);
    shown.forEach((d, k) => { const here = bar.children[k]; if (here !== d) bar.insertBefore(d, here ?? null); });
    if (active instanceof HTMLElement && active !== document.activeElement && bar.contains(active)) active.focus({ preventScroll: true });
    for (const k of fit.breaks) {
      const at = shown[k]; if (!at) continue;
      const b = el('span', { class: 'deck-break', ariaHidden: 'true' }); at.before(b); this.#deckBreaks.push(b);
    }
    bar.classList.toggle('wrapped', this.#deckBreaks.length > 0);
    if (this.#barEditing) this.#barEditor.reposition();
  }
  /**
   * A deck's rows end together at both its edges (Karl, 2026-11-01: a deck's two rows did not line up, and a row shorter than the other ended
   * short of the deck's edge). Where it costs the deck no width (ALIGN_SLACK_PX: rounding), its rows are one grid (fit-grid.ts `alignRows`): as
   * many columns as the longest row has controls, each as wide as the widest control in it, a shorter row's spare column given to the control
   * that costs least, written as `--deck-cols-px` (the deck at its own width) and `--deck-cols-fr` (a deck grown with its row shares the room
   * by the same proportions). Where aligning would widen the deck, and so break the bar into rows sooner, each row's controls only share the
   * room to its end (`deck-flush`). The controls are measured at their own size (the deck laid out in rows, the bar as it is measured). Time,
   * Panels and Tools are grids of their own.
   */
  #alignDecks(): void {
    const bar = this.root, decks = this.#decks.filter(d => {
      if (d.parentElement !== bar) return false;
      if (this.#deckPopover?.deckEl === d) return false;
      const id = d.dataset.deck ?? '';
      if (d.classList.contains('deck-mixed') || d.querySelector(':scope > .deck-row > .seg.toggles')) return false;
      return ALIGNED_DECKS.has(id) || isCustomDeckId(id);
    });
    for (const c of this.#spanned.splice(0)) c.style.removeProperty('grid-column');
    if (!decks.length) return;
    const zoom = bar.style.getPropertyValue('--fit-zoom');
    bar.style.setProperty('--fit-zoom', '1'); bar.classList.add('fitting');
    for (const d of decks) d.classList.remove('deck-grid', 'deck-flush');
    const unwrap = (c: Element): HTMLElement | null => {
      if (!(c instanceof HTMLElement) || c.hidden) return null;
      // `.heat-slot` is `display: contents`, so its rendered child is the real grid item to measure and span.
      if (c.classList.contains('heat-slot')) {
        const inner = c.firstElementChild;
        return inner instanceof HTMLElement && !inner.hidden && getComputedStyle(inner).display !== 'none' ? inner : null;
      }
      return getComputedStyle(c).display !== 'none' ? c : null;
    };
    const rows = decks.map(d => [...d.querySelectorAll(':scope > .deck-row')].map(r => [...r.children].map(unwrap).filter((x): x is HTMLElement => x !== null)).filter(r => r.length));
    const widths = rows.map(rs => rs.map(r => r.map(c => c.getBoundingClientRect().width)));
    const gaps = decks.map(d => { const r = d.querySelector(':scope > .deck-row'); return r ? parseFloat(getComputedStyle(r).columnGap) || 0 : 0; });
    bar.classList.remove('fitting');
    if (zoom) bar.style.setProperty('--fit-zoom', zoom); else bar.style.removeProperty('--fit-zoom');
    decks.forEach((d, k) => {
      const { cols, spans, width, natural } = alignRows(widths[k]!, gaps[k]!);
      if (width > natural + ALIGN_SLACK_PX) { d.classList.add('deck-flush'); return; }
      // A column never narrower than its controls: they are measured at zoom 1, and text drawn at the bar's fractional zoom is a little wider
      // (Liq levels went onto two lines at 1536-1680 px, Karl 2026-11-02), so each track may grow to its contents.
      const px = cols.map(w => `${w.toFixed(2)}px`);
      d.style.setProperty('--deck-cols-px', px.map(p => `minmax(${p}, max-content)`).join(' '));
      d.style.setProperty('--deck-cols-fr', cols.map(w => `minmax(max-content, ${Math.max(1, w).toFixed(2)}fr)`).join(' '));
      rows[k]!.forEach((r, i) => r.forEach((c, j) => { const span = spans[i]![j]!; if (span > 1) { c.style.gridColumn = `span ${span}`; this.#spanned.push(c); } }));
      d.classList.add('deck-grid');
    });
  }
  /** The compact bar is not scaled or broken: what the full bar applied is let go. */
  #unfit(): void {
    this.#closeDeckPopover();
    for (const c of this.#spanned.splice(0)) c.style.removeProperty('grid-column');
    this.root.style.removeProperty('--bar-zoom'); this.root.classList.remove('fitting', 'fitting-collapsed', 'wrapped');
    for (const b of this.#deckBreaks) b.remove();
    this.#deckBreaks = []; this.#fitted = null; this.#fittedOrder = ''; this.#fittedCollapsed = '';
    this.#collapsedDecks.clear(); this.#deckCollapseBtns.clear(); this.#deckExpandedW.clear();
  }

  /** Attach hidden compact popover trigger buttons to collapsible decks (never Market, Time, Heatmap, PLUS, or LMF). */
  #prepareCollapsibleDecks(): void {
    this.#deckCollapseBtns.clear();
    this.#deckExpandedW.clear();
    if (this.#barEditing) return;
    for (const deckEl of this.#decks) {
      const deckId = deckEl.dataset.deck ?? '';
      if (!DEFAULT_COLLAPSE_ORDER.includes(deckId)) continue;
      deckEl.dataset.collapsible = '1';
      const title = deckEl.querySelector(':scope > legend')?.textContent?.trim() || deckId;
      const maxCount = Math.max(1, this.#deckControlIds(deckId).length);
      const label = el('span', { class: 'deck-collapse-label', textContent: t('Off') });
      const stack = el('span', { class: 'deck-collapse-stack' },
        el('span', { class: 'deck-collapse-sizer', ariaHidden: 'true', textContent: t('Off') }),
        el('span', { class: 'deck-collapse-sizer', ariaHidden: 'true', textContent: t('{n} on', { n: maxCount }) }),
        label,
      );
      const caret = el('span', { class: 'deck-collapse-caret', ariaHidden: 'true' });
      const btn = el('button', { type: 'button', class: 'led-btn deck-collapse-btn' }, stack, caret);
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.onclick = event => this.#toggleDeckPopover(deckEl, deckId, title, btn, isKeyboardActivation(event));
      deckEl.append(btn);
      this.#deckCollapseBtns.set(deckEl, { deckId, title, button: btn, label });
    }
  }

  #restoreDeckPopoverRows(pop: { deckEl: HTMLElement; button: HTMLButtonElement; rows: HTMLElement[]; cleanup: () => void }): void {
    pop.cleanup();
    for (const row of pop.rows) {
      if (row.parentElement !== pop.deckEl) {
        if (pop.button.parentElement === pop.deckEl) pop.button.before(row);
        else pop.deckEl.append(row);
      }
    }
    pop.button.classList.remove('open');
    pop.button.setAttribute('aria-expanded', 'false');
  }

  #closeDeckPopover(): void {
    const pop = this.#deckPopover;
    if (!pop) return;
    this.#deckPopover = null;
    pop.panel.close();
    this.#restoreDeckPopoverRows(pop);
  }

  #toggleDeckPopover(deckEl: HTMLElement, deckId: string, title: string, btn: HTMLButtonElement, keyboardOpen = false): void {
    if (this.#deckPopover?.deckEl === deckEl) {
      this.#closeDeckPopover();
      return;
    }
    const rows = [...deckEl.querySelectorAll<HTMLElement>(':scope > .deck-row')];
    if (!rows.length) return;

    // Clear any inline `grid-column` spans applied by `#alignDecks()` while rows live in the popover grid,
    // tag each row's role (`data-pop-row`) so CSS needs zero `:has()`, and collect longest labels for sizing.
    const savedGridCols: Array<{ el: HTMLElement; val: string }> = [];

    // Inside a collapsed popover there is room for words: temporarily promote the compact top-bar `#notifyBell`
    // into its full labelled `.split` counterpart (`#alertSplits.notify`) so Alerts & custom decks align uniformly,
    // restoring `#notifyBell` to its exact sibling slot on close.
    let swappedNotify: { parent: HTMLElement; next: ChildNode | null } | null = null;
    if (this.#alertSplits && rows.some(r => r.contains(this.#notifyBell)) && this.#notifyBell.parentElement) {
      if (this.#notifyBell.style.gridColumn) {
        savedGridCols.push({ el: this.#notifyBell, val: this.#notifyBell.style.gridColumn });
        this.#notifyBell.style.removeProperty('grid-column');
      }
      if (this.#notifyBell.dataset.state && !this.#notifyButton.dataset.state) {
        this.#notifyButton.dataset.state = this.#notifyBell.dataset.state;
      }
      swappedNotify = { parent: this.#notifyBell.parentElement, next: this.#notifyBell.nextSibling };
      this.#notifyBell.replaceWith(this.#alertSplits.notify);
    }

    const rootDs = document.documentElement.dataset;
    const mono = rootDs.frame === 'textmode';
    const pickLonger = (cur: string, next: string): string =>
      estimatePopoverLabelPx(next, mono) > estimatePopoverLabelPx(cur, mono) ? next : cur;
    let itemCount = 0, paneCount = 0;
    let maxItemLabel = '', maxPaneLabel = '';

    for (const row of rows) {
      const seg = row.querySelector<HTMLElement>(':scope > .seg.toggles');
      if (seg) {
        row.dataset.popRow = 'panes';
        for (const child of seg.children) {
          if (!(child instanceof HTMLElement) || child.hidden) continue;
          paneCount++;
          maxPaneLabel = pickLonger(maxPaneLabel, child.textContent?.trim() ?? '');
        }
        continue;
      }
      row.dataset.popRow = 'splits';
      for (const child of row.children) {
        if (!(child instanceof HTMLElement) || child.hidden) continue;
        if (child.style.gridColumn) {
          savedGridCols.push({ el: child, val: child.style.gridColumn });
          child.style.removeProperty('grid-column');
        }
        itemCount++;
        const main = child.classList.contains('split') ? child.firstElementChild : child;
        const text = main?.textContent?.trim() || main?.getAttribute('aria-label')?.trim() || '';
        maxItemLabel = pickLonger(maxItemLabel, text);
      }
    }

    const layout = planDeckPopoverLayout({
      deckId,
      itemCount,
      paneCount,
      maxItemLabel,
      maxPaneLabel,
      ledStyle: rootDs.led,
      philosophy: rootDs.philosophy,
      frame: rootDs.frame,
    });

    let panelRef: Panel | null = null;
    // On pointer open, focus lives silently on `panel.root` (`tabIndex = -1`, `outline: none`) so Safari/WebKit
    // (which does not focus `<button>` on mouse click) and Chrome/Firefox all step directly onto the first control
    // on a single `Tab` press without painting a focus ring on mouse open.
    const onPanelKeydown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Tab' && !ev.shiftKey && panelRef && document.activeElement === panelRef.root) {
        const first = panelRef.body.querySelector<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)');
        if (first) {
          ev.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      panelRef?.root.removeEventListener('keydown', onPanelKeydown);
      if (swappedNotify && this.#alertSplits) {
        const { parent, next } = swappedNotify;
        if (this.#alertSplits.notify.parentElement === parent) {
          this.#alertSplits.notify.replaceWith(this.#notifyBell);
        } else if (next && next.parentNode === parent) {
          parent.insertBefore(this.#notifyBell, next);
        } else {
          parent.append(this.#notifyBell);
        }
      }
      restoreSpannedGridCols(savedGridCols, this.#spanned);
      for (const row of rows) delete row.dataset.popRow;
    };

    let record: { deckEl: HTMLElement; deckId: string; button: HTMLButtonElement; rows: HTMLElement[]; panel: Panel; cleanup: () => void } | null = null;
    const panel = openPanel(btn, {
      title,
      width: layout.width,
      align: 'left',
      onClose: () => {
        if (record) this.#restoreDeckPopoverRows(record);
        else cleanup();
        if (this.#deckPopover === record) this.#deckPopover = null;
      },
    }, (_tools, body) => {
      // Tag the panel shell BEFORE `openPanel` measures `natural()` height so philosophy padding/gaps apply on frame 1.
      const shell = body.parentElement;
      if (shell) {
        shell.classList.add('deck-popover');
        shell.tabIndex = -1;
        shell.dataset.deck = deckId;
        shell.dataset.kind = layout.kind;
        if (layout.cols > 0) shell.dataset.cols = String(layout.cols);
        if (layout.paneCols > 0) shell.dataset.paneCols = String(layout.paneCols);
      }
      const wrap = el('div', { class: 'deck-popover-body' }, ...rows);
      wrap.dataset.deck = deckId;
      wrap.dataset.kind = layout.kind;
      if (layout.cols > 0) {
        wrap.dataset.cols = String(layout.cols);
        wrap.style.setProperty('--deck-pop-cols', String(layout.cols));
      }
      if (layout.paneCols > 0) {
        wrap.dataset.paneCols = String(layout.paneCols);
        wrap.style.setProperty('--deck-pop-pane-cols', String(layout.paneCols));
      }
      wrap.addEventListener('click', event => {
        if (this.#barEditing || compactBar()) return;
        const id = this.#controlIdOfNode(event.target as Node);
        if (id) {
          this.#barUsage.noteUse(id, false);
          this.#syncBarStatus();
        }
      });
      body.append(wrap);
    });
    panelRef = panel;
    panel.root.addEventListener('keydown', onPanelKeydown);
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    record = { deckEl, deckId, button: btn, rows, panel, cleanup };
    this.#deckPopover = record;
    if (keyboardOpen) {
      const firstControl = panel.body.querySelector<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)');
      firstControl?.focus({ preventScroll: true });
    } else {
      panel.root.focus({ preventScroll: true });
    }
  }

  #deckControlIds(deckId: string): BarControlId[] {
    const spec = this.#barEditing && this.#barDraft ? this.#barDraft : this.#barSpec;
    const avail = this.#availableBarIds();
    const deckSpec = spec.decks.find(d => d.id === deckId);
    const ids = deckSpec ? deckSpec.items.filter(id => avail.has(id)) : [];
    if (!this.#plusDeckKey() && deckId !== 'plus') {
      const plusSpec = spec.decks.find(d => d.id === 'plus');
      if (plusSpec) {
        for (const id of plusSpec.items) {
          if (avail.has(id) && CONTROL_BY_ID.get(id)?.homeDeck === deckId && !ids.includes(id)) ids.push(id);
        }
      }
    }
    return ids;
  }

  /** Sync compact collapsed-deck trigger badges (active count, LED lamp, caution state, and active-feature tooltip). */
  #syncCollapsedDecks(): void {
    if (!this.#deckCollapseBtns.size) return;
    const active = this.#activeBarIds();
    const notifyLocked = this.#notifyBell.dataset.state === 'locked';
    for (const info of this.#deckCollapseBtns.values()) {
      const ids = this.#deckControlIds(info.deckId);
      const onIds = ids.filter(id => active.has(id));
      const caution = ids.includes('notify') && notifyLocked;
      const lampState = caution || onIds.length > 0 ? 'on' : 'off';
      if (info.button.dataset.state !== lampState) info.button.dataset.state = lampState;
      if (caution) {
        if (info.button.dataset.note !== 'running') info.button.dataset.note = 'running';
      } else if (info.button.dataset.note !== undefined) {
        delete info.button.dataset.note;
      }
      const text = onIds.length > 0 ? t('{n} on', { n: onIds.length }) : t('Off');
      if (info.label.textContent !== text) info.label.textContent = text;
      const aria = `${info.title}: ${text}`;
      if (info.button.getAttribute('aria-label') !== aria) info.button.setAttribute('aria-label', aria);
      const names = onIds.map(id => CONTROL_BY_ID.get(id)?.label() ?? id).join(', ');
      const tip = caution && names
        ? `${info.title} — ${t('Needs attention')} · ${names}`
        : caution
          ? `${info.title} — ${t('Needs attention')}`
          : names
            ? t('{deck} — active: {names}. Click to open.', { deck: info.title, names })
            : t('{deck} — none active. Click to open.', { deck: info.title });
      setTip(info.button, tip);
    }
  }

  /** What the phone's Settings sheet holds on the tab on screen (sheet-plan.ts); a tablet in the desktop's arrangement has every section. */
  #plan(): SheetPlan { return sheetPlan({ phone: isPhone(), handheld: isHandheldPhone(), tab: this.#dockTab, axis: axisOf(layoutMode()) }); }
  /** What the sheet would be filled with now: its plan, and whether the tab's pane has settings of its own to open (the Tape's list has, its chart not). */
  #planKey(): string { return `${JSON.stringify(this.#plan())}|${this.ownSettings?.(this.#dockTab) ? 1 : 0}`; }

  #toggleSheet(): void {
    if (this.#sheet) { this.#sheet.close(); return; }
    // The sheet's own heading says "Venues", so the button beside it says what it does.
    this.#venuesLabel.textContent = t('Choose…'); this.#venuesCount.hidden = true;
    this.#sheet = openSheet(t('Settings'), body => this.#fillSheet(body), () => {
      this.#sheet = null; this.#heatLitRow = null; this.#sheetKey = ''; this.#wavesSheetFollow = null;
      this.#sheetLevels?.destroy(); this.#sheetLevels = null;
      this.#more.classList.remove('open'); this.#venuesLabel.textContent = t('Venues'); this.#venuesCount.hidden = false; if (!isPhone()) this.onHeatPanelClose();
    });
    this.#more.classList.add('open');
  }

  /**
   * Fill the Settings sheet for the tab on screen (sheet-plan.ts; Karl, 2026-12-10): the tab's own settings first, then what holds wherever it
   * is opened, without what changes nothing on that tab. Filled again while open (another tab), the section at the top of its view stays put.
   */
  #fillSheet(body: HTMLElement): void {
    const plan = this.#plan();
    // While a slider is held, every other row fades (the 2026-12-18 design: the map shows through, nothing moves).
    if (!body.dataset.fade) {
      body.dataset.fade = '1';
      body.addEventListener('pointerdown', e => {
        const row = (e.target as HTMLElement).closest?.('.sheet-field');
        if (!row || !(e.target instanceof HTMLInputElement) || e.target.type !== 'range') return;
        row.classList.add('held'); body.classList.add('sliding');
        const done = (): void => { row.classList.remove('held'); body.classList.remove('sliding'); window.removeEventListener('pointerup', done); window.removeEventListener('pointercancel', done); };
        window.addEventListener('pointerup', done); window.addEventListener('pointercancel', done);
      });
    }
    this.#sheetKey = this.#planKey();
    const top = body.getBoundingClientRect().top;
    const kept = [...body.querySelectorAll<HTMLElement>(':scope > .sheet-sec')].find(s => s.getBoundingClientRect().bottom > top + 1);
    const keptKey = kept?.dataset.sec ?? '', keptAt = kept ? kept.getBoundingClientRect().top - top : 0;
    this.#sheetLevels?.destroy(); this.#sheetLevels = null;
    // Settings is a list of labelled rows, each control the same element the desktop toolbar holds (see #arrange).
    const field = (label: string, control: HTMLElement, stacked = false): HTMLElement => el('div', { class: stacked ? 'sheet-field stack' : 'sheet-field' }, el('span', { class: 'sheet-label', textContent: label }), control);
    const section = (key: string, title: string, children: HTMLElement[], action?: HTMLElement): HTMLElement => {
      const sec = el('section', { class: 'sheet-sec' }, el('div', { class: 'sheet-sec-head' }, el('h4', { textContent: title }), ...(action ? [action] : [])), ...children);
      sec.dataset.sec = key;
      return sec;
    };
    const tiles = (...children: HTMLElement[]): HTMLElement => el('div', { class: 'sheet-tiles' }, ...children);
    // My data: a tool of its own on a phone, which has no Layouts panel; beside Layouts on a tablet.
    const backup = button(t('My data'), () => { this.#sheet?.close(); this.openBackup(this.#more); }, t('Everything the page keeps in this browser, to one file and back'));
    // On a phone Plus has the fold arrow's place in the bar: folding it is here.
    const fold = button(t('Hide the controls'), () => { this.#sheet?.close(); this.store.set({ barCollapsed: true }); });
    // The tab's own settings, first. On the Liq tab the levels' control itself (the one its Scales key opens), let go when the sheet closes.
    const own: HTMLElement[] = [];
    const ownOpen = plan.own ? this.ownSettings?.(this.#dockTab) ?? null : null;
    const openOwn = (tip = ''): HTMLElement => button(t('Settings'), () => { this.#sheet?.close(); ownOpen?.(); }, tip);
    const tabName = DOCK_TABS.find(spec => spec.id === this.#dockTab)?.label ?? '';
    if (plan.own === 'liq') {
      const control = createLevelsControl(this.store, { locked: () => { this.#sheet?.close(); togglePlus(this.#more); }, done: () => this.#sheet?.close(), depthFrom: null });
      control.root.classList.add('lv-in-sheet');
      this.#sheetLevels = control;
      own.push(section('own', t('Liquidation levels'), [control.root], helpButton('liqLevels')));
    } else if (plan.own === 'tape' && this.tapeFields) {
      // What the tab shows first (the list or the chart); the list's own settings where it shows; the chart's rows (shown with the chart).
      const [view, ...rows] = this.tapeFields().map(([label, control]) => field(label, control));
      own.push(section('own', tabName, [...(view ? [view] : []), ...(ownOpen ? [tiles(openOwn(t('Tape settings: what a row is, the smallest order, the side.')))] : []), ...rows], helpButton('candlePane')));
    } else if (plan.own === 'pane' && ownOpen) {
      own.push(section('own', tabName, [tiles(openOwn(this.#dockTab === 'flow' ? t('How the column ranks and draws the exchanges.') : ''))]));
    }
    const litRow = field(t('Walls lit'), el('span', { class: 'wave-strength', tip: WALLS_LIT_TIP }, this.#heat.lit, this.#heat.litOut));
    litRow.hidden = this.store.state.layer !== 'liquidity' || this.store.state.heat.scale !== 'walls';
    this.#heatLitRow = plan.map ? litRow : null;
    const popupGlass = buildPopupGlass(this.store, { layout: 'sheet' });
    this.#wavesSheetFollow = popupGlass.follow;
    this.#heatctl.replaceChildren();
    body.replaceChildren(
      ...own,
      section('tools', t('Tools'), [tiles(this.#tour, this.#flipTile, ...(plan.range ? [this.#range] : []), ...(plan.map && this.goTo ? [button(t('Go to'), () => { this.#sheet?.close(); this.openGoTo(); }, t('Go to a date and time'))] : []), this.#guide, this.#news, ...(plan.screenshot ? [this.#shot] : []), this.#author, this.#install.root, ...(isPhone() ? [backup] : []), ...(isPhone() && plusPlaced() ? [fold] : []))]),
      section('panels', t('Panels'), [this.#toggles, el('p', { class: 'sheet-note', textContent: t('Depth, OI, Delta, L/S and Stats are under More in the bar. Switched on here, each has a tab of its own.') }),
        ...(isPhone() ? [field(t('Tape'), el('label', { class: 'switch', tip: t('A tab with every order as it arrives.') }, this.#tapeTab, el('i')))] : [])]),
      // A phone arranges its panes by tab; a touch tablet that keeps the desktop's arrangement has the layouts here, its map's corner being clear of buttons.
      ...(isPhone() ? [] : [section('layouts', t('Layouts'), [tiles(button(t('Layouts'), () => { this.#sheet?.close(); this.#openLayouts(this.#more); }, t('Layouts: choose a ready-made arrangement of the panels, or save your own')), backup)])]),
      // A tab that covers the map: its sections are on the Map tab, one press away (the sheet stays open, filled for the map).
      ...(plan.toMap ? [section('map', t('Map'), [el('p', { class: 'sheet-note', textContent: t('The chart and heatmap settings are on the Map tab.') }),
        tiles(button(t('Open the map'), () => { this.showMap?.(); this.#sheet?.body.querySelector('[data-sec="chart"]')?.scrollIntoView({ block: 'start' }); }))])] : []),
      // The PnL positions (under the tiers alone) after Liq levels, as in the Chart deck; on a phone too since 2026-12-22 (Karl), without their pane.
      ...(plan.map ? [section('chart', t('Chart'), [tiles(...(['footprint', 'trades', 'liquidations', ...(liqLevelsUrl() ? ['liqLevels'] as const : [])] as const).map(f => this.#splits![f]), ...(this.#positions ? [this.#positions] : []), ...INNER_CONTROLS.flatMap(id => this.#innerNode(id) ?? []), ...(['absorption', 'traded', 'tpo', 'keyLevels', 'vwap'] as const).map(f => this.#splits![f]), this.#scriptsSplit)])] : []),
      ...(plan.map ? [section('heatmap', t('Heatmap'), [
        // Under the Liquidations layer its own shading takes the Colours' row and the book's Source row rests (liq-map.ts); `sync` keeps both
        // in step when Layer is flipped in the open sheet, which is not filled again for it.
        ...(LAYER_CHOICE && !this.#layer.hidden ? [field(t('Layer'), this.#layer)] : []), this.#sheetSourceRow = field(t('Source'), this.#sourceSlot),
        // The rows in the desktop panel's order (`#buildLiqHeat`): the look, how strong, what is shown, then the finer settings.
        ...(this.#sheetShowRows = [field(t('Looks'), this.#liqLookSel), field(t('Level style'), this.#liqStyleSel)]),
        ...(this.#sheetScaleRows = [field(t('Contrast'), this.#heatScale, true)]),
        ...this.#sheetShow(field(t('Opacity'), el('span', { class: 'wave-strength', tip: t('How strongly the map shows under the candles; its key is not changed.') }, this.#liqOpacity, this.#liqOpacityOut)),
          field(sameName(), (() => { this.#liqSameBox.setAttribute('aria-label', sameName()); return el('label', { class: 'switch', tip: isHandheldPhone() ? t('Kinds and traders follow the levels setting.') : t('Kinds and traders follow the levels column.') }, this.#liqSameBox, el('i')); })()),
          field(t('Kinds'), this.#liqKindSel), field(t('Sides'), this.#liqSidesSel)),
        this.#sheetColourRow = field(t('Colours'), this.#colourSlot),
        ...this.#sheetShow(field(t('Compare over time'), this.#liqAcrossSel), field(t('Longs and shorts'), this.#liqSideScaleSel)),
        this.#sheetScaleRows[1] = field(t('Colour range'), this.#heat.auto), ...(this.#sheetBookRows = [field(t('Level style'), this.#heat.smooth),
        field(t('Colour scale'), this.#heat.scale)]), litRow,
        // A phone or a touch screen chooses Off or On (the box's tap opens the menu); a mouse the three.
        field(t('Cell details'), isPhone() || isCoarse() ? this.#heat.detailsTouch : this.#heat.details),
        // The map's Reset at the foot, as in the desktop panel.
        ...(this.#sheetFootRows = [field(t('Reset map'), button(t('Reset map'), () => this.store.set({ liqMap: { ...LIQ_MAP_DEFAULTS } }), t('The map\'s settings as they first were: the same as the levels column, both sides, Balanced, Auto, Contrast in the middle, full opacity. Your saved looks stay.')))])], helpButton('heatmap'))] : []),
      section('venues', t('Venues'), [field(t('Market'), this.#market, true), field(t('Markets'), this.#scope, true), el('div', { class: 'sheet-chips' }, this.#chips, this.#blocked)], this.#venuesButton!),
      section('alerts', t('Alerts'), [tiles(this.#alertSplits!.highlights, this.#alertSplits!.sound, this.#alertSplits!.notify),
        field(t('Waves'), el('label', { class: 'switch', tip: t('Waves: the bars and panels around the chart turn to glass; large orders and large flow changes light it and send waves across the screen') }, this.#glassSwitch, el('i'))),
        field(t('Wave strength'), el('span', { class: 'wave-strength', tip: WAVE_STRENGTH_TIP }, this.#waveStrength, this.#waveStrengthOut)),
        popupGlass.kindRow,
        popupGlass.fold]),
      section('appearance', t('Appearance'), [field(t('Language'), this.#language), field(t('Theme'), this.#theme), field(t('Time zone'), this.#zoneSeg), field(t('Units'), this.#unitsSeg),
        ...(wakeLockSupported() ? [field(t('Keep screen on'), el('label', { class: 'switch', tip: t('Stops the screen turning off while this page is open. If the screen sleeps, recording stops; when you come back, the page loads what it missed, unless History is off.') }, this.#awake, el('i')))] : []),
        field(t('Price in the title'), el('label', { class: 'switch', tip: t('The tab\'s title starts with the price and which way the candle under way is going.') }, this.#tabPrice, el('i'))),
        field(t('Candle as the icon'), el('label', { class: 'switch', tip: t('The tab\'s icon is the candle under way, so a pinned tab, which shows no title, still shows where the price is going. Safari keeps the page\'s own icon.') }, this.#tabIcon, el('i'))),
        // A phone in the hand reads only the last hours of the recorded history on opening, and a choice made here holds wherever this
        // sheet can be opened (the compact bar; app/history-window.ts).
        field(t('History'), this.#historySeg)]));
    this.#layerRows(this.store.state.layer);
    const again = keptKey ? body.querySelector<HTMLElement>(`:scope > [data-sec="${keptKey}"]`) : null;
    if (again) body.scrollTop += again.getBoundingClientRect().top - top - keptAt;
  }

  /** The candles the map draws (candle-switch.ts), told as they change. */
  setDrawn(drawn: Drawn): void { this.#onMap = drawn; this.#syncTimeframes(this.store.state); }
  #onMap: Drawn | null = null;
  /**
   * The timeframe lit is the one on the map: zoomed out until the chosen one's candles have no room, the longer one drawn (Karl, 2026-12-17). The
   * chosen one then keeps a line under its name, as it comes back on zooming in. Weeks have no button: the chosen one's line stands alone.
   */
  #syncTimeframes(state: AppState): void {
    const own = TIMEFRAMES[state.timeframe] ?? 0, drawn = this.#onMap && !this.#onMap.line && this.#onMap.ms > own ? this.#onMap.ms : own, key = `${own}|${drawn}`;
    // Option A: if the active timeframe is hidden on a customized desktop bar, update the Time segment in place without rebuilding the whole bar.
    if (!compactBar() && !this.#barEditing) {
      const activeTfId = tfControlId(state.timeframe);
      const wantTemp = activeTfId !== null && this.#barSpec.hidden.includes(activeTfId) ? state.timeframe : null;
      if (wantTemp !== this.#tempTfShown) this.#syncTempTimeframe(wantTemp);
    }
    if (this.#timeframes.dataset.drawn === key) return;
    this.#timeframes.dataset.drawn = key;
    for (const [name, b] of this.#tfButtons) {
      const away = drawn !== own && TIMEFRAMES[name] === own;
      b.classList.toggle('on', TIMEFRAMES[name] === drawn); b.classList.toggle('chosen', away);
      setTip(b, away ? t('The timeframe you chose. Zoomed out this far its candles would be too thin, so the map draws the longer ones that are lit. Zoom in and these come back.') : timeframeTip(name));
    }
  }

  /** Update controls from state; `window` is the USD range currently mapped onto the colour ramp. Only touches DOM that changed, so open dropdowns and clicks survive 4 Hz data frames. */
  /** `window`: the heatmap's colour window, in coins when `coins` says so (the raster it was taken from was; units.ts). */
  sync(state: AppState, window: { lo: number; hi: number; coins?: boolean }, drawnScale: HeatScale = state.heat.scale): void {
    const instruments = state.markets.filter(m => m.instrumentId);
    const marketKey = instruments.map(m => m.instrumentId).join(',');
    if (this.#market.dataset.key !== marketKey) {
      // Short on both bars: the phone's has room for about two dozen characters, and the full one's sits in a deck titled Market. So
      // "perpetual" becomes "perp".
      const label = (m: (typeof instruments)[number]): string => {
        const venue = venueLabel(m.instrumentId ?? ''), symbol = String(m.symbol ?? m.instrumentId);
        const kind = m.marketType === 'perpetual' ? t('perpetual') : m.marketType === 'spot' ? t('spot') : m.marketType ?? '';
        // A symbol that already says "PERP" needs no type after it.
        const type = m.marketType === 'perpetual' ? (/perp/i.test(symbol) ? '' : t('perp')) : kind;
        return [venue, symbol, type].filter(Boolean).join(' ');
      };
      this.#market.replaceChildren(...instruments.map(m => new Option(label(m), m.instrumentId)));
      this.#market.dataset.key = marketKey;
    }
    setValue(this.#market, state.marketId);
    this.#syncTimeframes(state);
    // Lit while the price is drawn, as the timeframe in use is; its drawing is the type's, kept while the price is hidden.
    const priceShown = state.show.candles, look = `${state.chartType}|${priceShown}`;
    if (this.#chartType.dataset.look !== look) {
      this.#chartType.dataset.look = look;
      if (this.#chartType.dataset.type !== state.chartType) { this.#chartType.dataset.type = state.chartType; this.#chartType.replaceChildren(chartTypeGlyph(state.chartType)); }
      this.#chartType.classList.toggle('on', priceShown);
      this.#chartType.setAttribute('aria-label', `${t('Chart type')}: ${chartChoiceName(chartChoiceOf(state.chartType, priceShown))}`);
      setTip(this.#chartType, priceShown ? `${chartTypeTip(state.chartType)} ${t('Click for the other ways to draw the price, or Hidden to take it off the map.')}`
        : t('The price is hidden, so the heatmap and the trade bubbles show with nothing on top. Click to draw it again as candles, outline candles, OHLC bars or a line.'));
    }
    const offered = this.#offerSkiron();
    for (const b of this.#layer.children) { const on = (b as HTMLElement).dataset.layer === state.layer; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    this.#toggleButtons.forEach((b, i) => b.classList.toggle('on', state.show[PANE_TOGGLES[i]![0]]));
    lamp(this.#trades, state.show.bubbles); lamp(this.#liquidations, state.liquidations.on); lamp(this.#liqLevels, state.liqLevels.on); lamp(this.#absorption, state.absorption.on); lamp(this.#highlights, state.highlight.on); lamp(this.#traded, state.show.traded); lamp(this.#keyLevels, state.keyLevels.on); lamp(this.#vwap, state.vwap.on); lamp(this.#tpo, state.tpo.on); lamp(this.#scripts, state.show.script); lamp(this.#footprint, state.show.footprint); lamp(this.#range, state.rangeTool || state.range !== null); lamp(this.#rangeCorner, state.rangeTool || state.range !== null);
    if (this.#tapeTab.checked !== state.phoneTapeTab) this.#tapeTab.checked = state.phoneTapeTab;
    if (this.#awake.checked !== state.keepAwake) this.#awake.checked = state.keepAwake;
    if (this.#tabPrice.checked !== state.tabPrice) this.#tabPrice.checked = state.tabPrice;
    if (this.#tabIcon.checked !== state.tabIcon) this.#tabIcon.checked = state.tabIcon;
    // The choice that applies here: before one is made, a phone's last hours or a tablet's day (`effectiveChoice`).
    const historyNow = effectiveChoice(isHandheldPhone(), state.phoneHistory, savesData(), true);
    for (const [choice, b] of this.#historyChoices) { b.classList.toggle('on', historyNow === choice); b.setAttribute('aria-pressed', String(historyNow === choice)); }
    lamp(this.#glass, state.material === 'glass');
    if (state.material !== 'glass') this.#clearWaveFlash();
    if (this.#waves.dataset.state !== (state.material === 'glass' ? 'on' : 'off')) { lamp(this.#waves, state.material === 'glass'); this.#waves.setAttribute('aria-pressed', String(state.material === 'glass')); }
    if (this.#glassSwitch.checked !== (state.material === 'glass')) this.#glassSwitch.checked = state.material === 'glass';
    setValue(this.#waveStrength, String(state.waveStrength));
    if (this.#waveStrengthOut.textContent !== `${state.waveStrength}%`) this.#waveStrengthOut.textContent = `${state.waveStrength}%`;
    this.#wavesPanelFollow?.();
    this.#wavesSheetFollow?.();
    setValue(this.#heat.smooth, state.heat.smooth);
    setValue(this.#heat.scale, state.heat.scale);
    setValue(this.#heat.details, state.cellDetails);
    setValue(this.#heat.detailsTouch, state.cellDetails === 'off' ? 'off' : 'menu');
    setValue(this.#heat.lit, String(state.heat.lit));
    const litText = fmtLit(state.heat.lit);
    if (this.#heat.litOut.textContent !== litText) this.#heat.litOut.textContent = litText;
    if (this.#heatLitRow) this.#heatLitRow.hidden = state.layer !== 'liquidity' || state.heat.scale !== 'walls';
    const liq = state.layer === 'liquidation', hourly = state.layer === 'skiron';
    setValue(this.#heat.style, state.heat.style); setValue(this.#heat.contrast, String(liq ? state.liqMap.contrast : state.heat.contrast));
    setValue(this.#liqShading, state.liqMap.shading);
    this.#drawnHeatScale = drawnScale;
    const shifted = state.heat.style === 'size' && drawnScale === 'walls';
    // Under the Liquidations layer the deck's slots take the layer's own controls (its shading; the book's Source rests out of sight), the
    // key shows its two ramps and amounts, and Contrast is the layer's. The order book's controls with no counterpart rest, dimmed.
    const source = liq ? this.#liqTraders : this.#source, colour = liq ? this.#liqShading : this.#heat.style;
    let heatDeckChanged = offered;
    if (this.#sourceSlot.firstChild !== source) { this.#sourceSlot.replaceChildren(source); heatDeckChanged = true; }
    // Skiron's hourly maps have one source and one look: both slots rest.
    if (this.#sourceSlot.hidden !== hourly) { this.#sourceSlot.hidden = this.#colourSlot.hidden = hourly; heatDeckChanged = true; }
    if (liq) {
      this.#showLiqTraders(state);
      const shown = this.#liqShown(state);
      setValue(this.#liqKindSel, curveOf(shown.view)); setValue(this.#liqSidesSel, state.liqMap.sides); setValue(this.#liqStyleSel, state.liqMap.style);
      setValue(this.#liqAcrossSel, state.liqMap.across); setValue(this.#liqSideScaleSel, state.liqMap.sideScale);
      // The looks' list: the five, the visitor's own, and "Own settings" while the settings are none of them.
      const lookAt = lookOf(state.liqMap, state.liqLooks) ?? '', lookKey = `${state.liqLooks.map(l => l.name).join('|')}|${lookAt === ''}|${language()}`;
      if (this.#liqLookSel.dataset.key !== lookKey) {
        this.#liqLookSel.dataset.key = lookKey;
        this.#liqLookSel.replaceChildren(...(lookAt === '' ? [new Option(t('Own settings'), '')] : []), ...LIQ_LOOKS.map(l => new Option(lookName(l.id), l.id)), ...state.liqLooks.map((l, i) => new Option(l.name, `saved:${i}`)));
      }
      setValue(this.#liqLookSel, lookAt);
      if (document.activeElement !== this.#liqOpacity) { setValue(this.#liqOpacity, String(state.liqMap.opacity)); this.#liqOpacityOut.textContent = `${state.liqMap.opacity} %`; }
      const local = (this.liqScaleOf()?.shading ?? state.liqMap.shading) === 'local';
      if (this.#liqAcrossSel.disabled !== local) this.#liqAcrossSel.disabled = local;
      const oneScale = local || state.liqMap.sides !== 'both';
      if (this.#liqSideScaleSel.disabled !== oneScale) this.#liqSideScaleSel.disabled = oneScale;
      if (this.#liqSameBox.checked !== state.liqMap.same) this.#liqSameBox.checked = state.liqMap.same;
      this.#liqPanelFollow?.();
    }
    if (this.#colourSlot.firstChild !== colour) { this.#colourSlot.replaceChildren(colour); heatDeckChanged = true; }
    this.#layerRows(state.layer);
    if (this.#heatPanel && this.#heatPanelBuild && this.#heatPanelFor !== this.#heatPanelKey()) this.#heatPanel.render(this.#heatPanelBuild);
    setTip(this.#heat.contrast, liq ? t('Contrast: right brings the smaller levels up, left leaves only the largest, and the far left switches the map off; the middle draws the map as it is. Double-click to reset.') : t('Contrast: right reveals thinner liquidity, left keeps only the biggest walls, and the far left tones even those down. Double-click to reset.'));
    this.#showHeatKey(state.theme, liq, shifted);
    for (const c of [this.#heat.smooth, this.#heat.scale, this.#heat.lit]) if (c.disabled !== (liq || hourly)) c.disabled = liq || hourly;
    if (this.#heat.contrast.disabled !== hourly) this.#heat.contrast.disabled = hourly;
    // Colour range: the order book's Auto, or under the layer its own (lit while the amounts follow the view); Local has no range to hold.
    // Each moment has none either: each snapshot is drawn against its own largest.
    const local = liq && (this.liqScaleOf()?.shading ?? state.liqMap.shading) === 'local', moment = liq && !local && state.liqMap.across === 'moment', held = liq && state.liqMap.hold && !moment;
    const noRange = local || moment || hourly;
    if (this.#heat.auto.disabled !== noRange) this.#heat.auto.disabled = noRange;
    lamp(this.#heat.auto, liq ? !held : state.heat.auto);
    setTip(this.#heat.auto, liq ? (local ? LIQ_RANGE_LOCAL_TIP : moment ? LIQ_RANGE_MOMENT_TIP : LIQ_RANGE_TIP) : COLOUR_RANGE_TIP);
    if (this.#liqLock.hidden !== !liq) { this.#liqLock.hidden = !liq; heatDeckChanged = true; }
    this.#liqLock.disabled = noRange;
    if (heatDeckChanged && !compactBar()) { this.#fitted = null; this.#fit(); }
    if (this.#liqLock.dataset.held !== String(held)) { this.#liqLock.dataset.held = String(held); this.#liqLock.innerHTML = held ? LOCK_SHUT : LOCK_OPEN; }
    this.#liqLock.setAttribute('aria-pressed', String(held));
    this.#liqLock.setAttribute('aria-label', t('Hold the colour range'));
    setTip(this.#liqLock, local ? LIQ_RANGE_LOCAL_TIP : moment ? LIQ_RANGE_MOMENT_TIP : held ? t('Held: each shade keeps its amount as you move the chart. Click to let the colours follow the view again.') : LIQ_RANGE_TIP);
    if (!liq && !hourly) {
      // The Liquidations key may have hidden an end it had no amount for.
      this.#heat.lo.hidden = false; this.#heat.hi.hidden = false;
      const lo = window.coins ? coinText(window.lo) : usd(window.lo), hi = window.coins ? coinText(window.hi) : usd(window.hi);
      if (this.#heat.lo.textContent !== lo) this.#heat.lo.textContent = lo;
      if (this.#heat.hi.textContent !== hi) this.#heat.hi.textContent = hi;
    }
    this.#showTheme(state.theme);
    this.#showZone(state.timeZone);
    this.#showUnits(state.units);
    this.#showFlip(state.theme);
    const soundState = !state.sounds.on ? 'off' : state.soundState !== 'running' ? 'locked' : 'on';
    if (this.#soundButton.dataset.state !== soundState) {
      this.#soundButton.dataset.state = soundState;
      setTip(this.#soundButton, soundState === 'off' ? t('Sound notifications: off') : soundState === 'locked' ? t('Sound is on but the browser keeps audio locked until you click or press a key on the page') : t('Sound notifications: on'));
      this.#soundPanel?.reposition();
    }
    if (soundState !== 'on' || state.lastSound <= 0) {
      if (this.#soundFlashTimer) { self.clearTimeout(this.#soundFlashTimer); this.#soundFlashTimer = 0; }
      this.#soundButton.classList.remove('flash');
    } else if (state.lastSound !== this.#lastSoundFlash) {
      this.#lastSoundFlash = state.lastSound;
      const soundLeft = 360 - Math.max(0, Date.now() - state.lastSound);
      if (soundLeft > 0) {
        this.#soundFlashPhase = !this.#soundFlashPhase;
        this.#soundButton.dataset.flash = this.#soundFlashPhase ? 'a' : 'b';
        this.#soundButton.classList.add('flash');
        if (this.#soundFlashTimer) self.clearTimeout(this.#soundFlashTimer);
        this.#soundFlashTimer = self.setTimeout(() => { this.#soundFlashTimer = 0; this.#soundButton.classList.remove('flash'); }, soundLeft);
      }
    }
    if (this.#status.textContent !== state.status) this.#status.textContent = state.status;
    const live = state.connected ? 'live' : 'down';
    if (this.#status.dataset.state !== live) this.#status.dataset.state = live;
    const books = state.levels?.books ?? [];
    const sourceKey = books.map(b => b.id).join(',');
    if (this.#source.dataset.key !== sourceKey) {
      // The phone's Settings and the full bar's deck already say "Heatmap" above this choice.
      this.#source.replaceChildren(new Option(t('Aggregated'), 'aggregated'), ...books.map(b => new Option(venueLabel(b.id), b.id)));
      this.#source.dataset.key = sourceKey;
    }
    const shown = heatmapSourceOf(state);
    setValue(this.#source, shown);
    const venues = [...new Set(books.map(b => b.venue))];
    this.#drawn = new Set(venues); this.#showIdle(this.#drawn);
    this.#venueList = venues;
    const count = venues.length ? `${venues.filter(v => !state.disabledVenues.includes(v)).length}/${venues.length}` : '';
    if (this.#venuesCount.textContent !== count) this.#venuesCount.textContent = count;
    const scoped = (v: string) => !scopedOut(state, v);
    const counts = scopeCounts(state);
    [...this.#scope.children].forEach((b, i) => { const [value] = SCOPE_OPTIONS[i]!; b.classList.toggle('on', state.scope === value); setTip(b as HTMLElement, value === 'all' ? t('Every enabled venue') : (value === 'spot' ? t('Spot venues only ({n} enabled)', { n: counts[value] }) : t('Perpetual venues only ({n} enabled)', { n: counts[value] }))); });
    this.#scope.classList.toggle('inert', shown !== 'aggregated');
    // The full bar shows a handful of chips and puts the rest in a menu; the phone's Settings sheet has room for every one.
    const plan = chipPlan(venues, compactBar() ? Infinity : INLINE_CHIPS);
    const chipOf = (v: string): HTMLElement => el('button', { class: (state.disabledVenues.includes(v) ? 'chip off' : 'chip') + (scoped(v) ? '' : ' scoped-out'), tip: t('Show / hide this venue'),
      onclick: () => this.store.set(chipClick(this.store.state, v)) }, venueMark(v, 13), venueLabel(v));
    const chipKey = venues.map(v => v + (state.disabledVenues.includes(v) ? '-' : '+') + (scoped(v) ? 's' : 'x')).join(',') + '|' + plan.shown.length;
    if (this.#chips.dataset.key !== chipKey) {
      this.#chips.dataset.key = chipKey;
      const more = plan.more.length ? [el('button', { class: 'chip more-chip', textContent: `+${plan.more.length}`, tip: t('{n} more venues: click to show or hide each one', { n: plan.more.length }), onclick: event => this.#openVenueMenu(event.currentTarget as HTMLElement, venues) })] : [];
      this.#chips.replaceChildren(...plan.shown.map(chipOf), ...more);
      this.#venueMenu?.render((tools, body) => this.#buildVenueMenu(tools, body, venues));
    }
    setTip(this.#scope, shown === 'aggregated' ? t('Which markets the liquidity views draw (a filter on the enabled venues; it never switches one on or off)') : t('The heatmap shows a single venue, so this filter only affects the profile, depth, ladder and LT'));
    // Tooltips carry each venue's book reach, so a thin book on the map is explained by its feed.
    plan.shown.forEach((v, i) => {
      const cov = coverage(books.find(b => b.venue === v), state.mark.price);
      const kind = kindOf(state.markets, books.find(b => b.venue === v)?.id ?? '');
      const title = !scoped(v)
        ? hiddenByFilter(venueLabel(v), kind, state.scope)
        : cov ? t('{venue}: {levels} levels, reaches {bp} bp each side. Click to show / hide.', { venue: venueLabel(v), levels: cov.levels, bp: Math.round(cov.bp / 2) }) : t('Show / hide this venue');
      const chip = this.#chips.children[i] as HTMLElement | undefined;
      if (chip && chip.dataset.tip !== title) setTip(chip, title);
    });
    this.#syncBarStatus();
  }

  /** Every venue that has a book, grouped by exchange, each a switch: what the chips do, for all of them at once. */
  #openVenueMenu(anchor: HTMLElement, venues: readonly string[]): void {
    this.#venueMenu = togglePanel(anchor, { title: t('Venues on the map'), width: 300, align: 'left', onClose: () => { this.#venueMenu = null; } }, (tools, body) => this.#buildVenueMenu(tools, body, venues));
  }
  #buildVenueMenu(tools: HTMLElement, body: HTMLElement, venues: readonly string[]): void {
    tools.replaceChildren(
      el('button', { type: 'button', textContent: t('Choose…'), tip: t('Choose which exchanges feed the map. The choice is kept in this browser; nothing changes until you press Apply.'), onclick: () => { this.#venueMenu?.close(); this.#openFeeds(); } }),
      el('button', { type: 'button', textContent: t('All on'), tip: t('Show every venue'), onclick: () => this.store.set({ disabledVenues: [] }) }),
      el('button', { type: 'button', textContent: t('All off'), tip: t('Hide every venue'), onclick: () => this.store.set({ disabledVenues: [...venues] }) }));
    body.replaceChildren(note(t('Chips are switches: a venue that is off keeps its book but is left out of the map, the book and the flow column.')));
    // On the full bar the venues that cannot be reached are said here, not beside the button: the bar must not change its width for them.
    if (!compactBar() && this.#blocked.childElementCount) body.append(el('div', { class: 'sheet-chips' }, this.#blocked));
    for (const group of exchangeGroups(venues)) {
      const head = heading(venueLabel(group.key)); head.prepend(venueMark(group.key, 13));
      body.append(head);
      for (const v of group.venues) body.append(checkRow(venueLabel(v), scopedOut(this.store.state, v) ? t('Hidden by the Spot / Perp filter') : t('Show on the map'), !this.store.state.disabledVenues.includes(v), () => { this.store.set(chipClick(this.store.state, v)); }));
    }
  }

  /**
   * Chips beside the venue chips for the venues a person chose that are not on the map: refused by this location, failing, left off the
   * map as faulty, or (after a short wait, so a normal start does not flicker) still connecting.
   */
  #showIdle(drawn: ReadonlySet<string>): void {
    const now = Date.now(), idle = idleVenues(this.#entries, drawn);
    for (const id of [...this.#idleSince.keys()]) if (!idle.some(v => v.id === id)) this.#idleSince.delete(id);
    for (const v of idle) if (!this.#idleSince.has(v.id)) this.#idleSince.set(v.id, now);
    const shown = idle.filter(v => v.kind === 'faulty' || now - (this.#idleSince.get(v.id) ?? now) >= IDLE_GRACE_MS);
    const blocked = blockedVenues(this.#entries), key = blocked.map(v => v.id).join(',') + '|' + shown.map(v => `${v.id}:${v.kind}:${v.status}`).join(',');
    if (key === this.#idleKey) return;
    this.#idleKey = key;
    this.#blocked.replaceChildren(
      ...blocked.map(v => el('span', { class: 'chip blocked', tip: `${v.name}: ${VPN_HINT}` }, el('i', { class: 'chip-mark mark-ban', ariaHidden: 'true' }), v.name)),
      ...shown.map(v => el('span', { class: v.kind === 'faulty' ? 'chip blocked faulty' : 'chip blocked', tip: idleText(v) }, el('i', { class: `chip-mark ${v.kind === 'faulty' ? 'mark-warn' : 'mark-wait'}`, ariaHidden: 'true' }), v.name)));
    if (this.#venuesButton) { const state = this.#blocked.childElementCount ? 'warn' : ''; if ((this.#venuesButton.dataset.state ?? '') !== state) this.#venuesButton.dataset.state = state; }
  }

  /** The sound engine the Sounds panel controls. */
  attachSounds(sounds: Sounds): void { this.#sounds = sounds; }
  attachAlerts(alerts: Alerts): void { this.#alerts = alerts; }
  /** Notify and the drawings whose bells its panel lists: its lamp follows it, and its open panel is redrawn when it changes. */
  attachNotify(notify: Notify, draw: DrawController): void {
    this.#notify = notify; this.#draw = draw;
    const refresh = (): void => { if (this.#notifyPanel && openedPanel() === this.#notifyPanel) this.refreshOpenPanel(); };
    notify.subscribe(() => { this.#syncNotify(); refresh(); });
    // The panel lists the bells: one put on, switched off or gone off redraws it while it is open.
    draw.onDrawings = refresh;
    this.#syncNotify();
  }

  /** The Notify panel, placed by what opened it (the top bar's bell, or the Settings tile's key). */
  #openNotify(anchor: HTMLElement): void {
    const notify = this.#notify, draw = this.#draw; if (!notify || !draw) return;
    const build = (tools: HTMLElement, body: HTMLElement): void => { tools.append(helpButton('notify')); buildNotifyPanel(notify, draw, this.store, () => this.#notifyPanel?.render(build), tools, body); };
    this.#notifyPanel = this.#track(togglePanel(anchor, { title: t('Notify'), width: 430, align: 'left', onClose: () => { this.#notifyPanel = null; } }, build), build);
  }

  /** The Notify lamp: off, lit while this tab sends, amber while it is on with nowhere to send or another tab of the coin sends. */
  #syncNotify(): void {
    const notify = this.#notify; if (!notify) return;
    const s = notify.settings, where = notify.channels().length;
    const state = !s.on ? 'off' : where && notify.sender.holder ? 'on' : 'locked';
    const tip = state === 'off' ? t('Notify: off. Alerts as a pop-up on this computer and as messages to your phone, sent by this tab') : state === 'on' ? t('Notify: on, sending from this tab') : !where ? t('Notify is on with nowhere to send: set up a pop-up or a phone channel in its panel') : t('Notify is on; another tab of this coin sends, and this one takes over when it closes');
    // Said again whenever the words change, not only the state: amber is two cases (nowhere to send, another tab sends).
    if (this.#notifyBell.dataset.tip === tip) return;
    this.#notifyBell.dataset.tip = tip;
    for (const b of [this.#notifyBell, this.#notifyButton]) { b.dataset.state = state; setTip(b, tip); }
    this.#notifyPanel?.reposition();
    this.#syncBarStatus();
  }

  /** Redraw the parts of the toolbar that depend on the palette (the legend ramp) for a previewed theme. */
  previewTheme(id: string): void {
    const scale = this.#drawnHeatScale ?? this.store.state.heat.scale;
    const state = this.store.state, shifted = state.heat.style === 'size' && scale === 'walls', liq = state.layer === 'liquidation';
    this.#showHeatKey(id, liq, shifted);
  }
  /** The Heatmap deck's colour key: the order book's ramp, or under the Liquidations layer the longs' and shorts' colours. */
  #showHeatKey(theme: string, liq: boolean, shifted: boolean): void {
    if (liq) { this.#showLiqKey(theme); return; }
    if (this.store.state.layer === 'skiron') { this.#showSkironKey(theme); return; }
    const style = this.store.state.heat.style;
    const key = `${style}|${shifted ? 1 : 0}|${themeKey(theme)}`;
    if (this.#heat.legend.dataset.key === key) return;
    this.#heat.legend.dataset.key = key;
    this.#heat.legend.style.background = legendBackground(style, paletteOf(theme), shifted);
    setTip(this.#heat.legend, '');
  }
  /** The key under Skiron's hourly maps: both sides' shades against each other, and at each end the share its darkest stands for. */
  #showSkironKey(theme: string): void {
    const { legend, lo, hi } = this.#heat, k = this.skironKeyOf(theme), key = `skiron|${themeKey(theme)}|${k?.most ?? ''}`;
    if (legend.dataset.key === key) return;
    legend.dataset.key = key; legend.style.background = k?.ramp ?? '';
    for (const end of [lo, hi]) { end.textContent = k?.most ?? ''; end.hidden = !k?.most; }
    setTip(legend, k?.tip ?? '');
  }
  #toggleLiqHold(): void { const m = this.store.state.liqMap; this.store.set({ liqMap: { ...m, hold: !m.hold } }); }
  /** What the map draws now for the settings (liq-map.ts `liqMapShown`), for its controls: the deck's Traders and the panel's Show rows. */
  #liqShown(state: AppState = this.store.state): ReturnType<typeof liqMapShown> { return liqMapShown(state.liqMap, state.liqLevels, plusOn(), compareLocked()); }
  /**
   * A kind or traders chosen for the map (`pressMapShow`): its own choice, ending Same as the levels column. Without Plus a paid one changes
   * nothing and says so (true): the deck's buttons then open the Plus panel from their click; a select's change does not (Plus opens only
   * on a click or a key, plus-tiers.test), where the Kinds row's line says what the history keeps.
   */
  #pressLiqShow(change: { kind?: LiqCurve; group?: MapTraders }): boolean {
    const r = pressMapShow(this.#liqShown(), change, plusOn(), compareLocked());
    if (r && r !== 'plus') this.store.set({ liqMap: { ...this.store.state.liqMap, ...r } });
    return r === 'plus';
  }
  #showLiqTraders(state: AppState): void {
    const shown = this.#liqShown(state), same = state.liqMap.same;
    const who = tradersOf(shown), ink = whoColours(paletteOf(state.theme).dark), locked = compareLocked();
    for (const b of this.#liqTraders.children as Iterable<HTMLElement>) {
      const g = b.dataset.group as MapTraders, on = g === who;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      // Comparing, the two groups' buttons wear their colours: the buttons are the names the map's colours need.
      const line = who !== 'compare' ? '' : g === 'profitable' ? `inset 0 -3px ${ink.plus}` : g === 'losing' ? `inset 0 -3px ${ink.minus}` : '';
      if (b.dataset.line !== line) { b.dataset.line = line; b.style.boxShadow = line; }
      if (g === 'compare' && b.dataset.locked !== String(locked)) {
        b.dataset.locked = String(locked); b.classList.toggle('compare-locked', locked);
        setTip(b, `${t('+PnL vs −PnL: every level in the colour of the group that holds more of it, at least twice as much as the other, or mixed. How strong it is says how large, both groups together.')}${locked ? ` ${t('Part of Plus.')}` : ''}`);
      }
    }
    const local = (this.liqScaleOf()?.shading ?? state.liqMap.shading) === 'local';
    setTip(this.#liqTraders, `${local ? t('Whose levels the map draws: everyone\'s, the +PnL traders\' or the −PnL traders\'. Under Local each group is weighed against its own neighbours.')
      : t('Whose levels the map draws: everyone\'s, the +PnL traders\' or the −PnL traders\'. +PnL and −PnL share one scale, so a shade is the same amount in both.')} ${same
      ? t('Now the same as the levels column; a choice here gives the map its own.') : t('The map\'s own choice; Same as the levels column, in the Heatmap settings, follows the column again.')}`);
  }
  /**
   * The key under the Liquidations layer (the three advisers, 2026-12-18): two thin ramps, the longs' above in the falling colour (they sell)
   * and the shorts' below in the rising one, each from faint to full through the map's own shading and Contrast; at their ends the amounts
   * the shades stand for, per 1/32 % of price in the page's unit (Balanced: the median level and full strength; Steps: the first shade's
   * start and the last's; Local: two to sixteen times the levels around). The tip says it in words, with what the map draws.
   */
  #showLiqKey(theme: string): void {
    const st = this.store.state, drawn = this.liqScaleOf(), shading = drawn?.shading ?? st.liqMap.shading, lut = contrastLut(st.liqMap.contrast), off = liqMapOff(st.liqMap.contrast);
    const ends = off ? { lo: t('Off'), hi: '' } : drawn ? liqKeyEnds(shading, drawn) : { lo: '', hi: '' }, cut = drawn && !off ? liqDrawnFrom(shading, drawn, lut) : null;
    const key = ['liq', themeKey(theme), shading, st.liqMap.contrast, ends.lo, ends.hi, ends.loS ?? '', ends.hiS ?? '', cut === null ? '' : `${cut.long}|${cut.short}`, drawn?.caption ?? '', drawn?.takesAlone ? 1 : 0, drawn?.hot ? 1 : 0, drawn?.chosen ?? '', drawn?.held ? 1 : 0, drawn?.sides ?? '', drawn?.pooled ?? '', drawn?.moment ? 1 : 0, drawn?.each ? 1 : 0, drawn?.compare ? 1 : 0].join('|');
    if (this.#heat.legend.dataset.key === key) return;
    this.#heat.legend.dataset.key = key;
    const p = paletteOf(theme), c = sideColours(p), hotOf = (css: string): string | null => drawn?.hot ? `rgb(${hotColour(rgbOfCss(css), p.dark, drawn.compare).join(',')})` : null;
    // One ramp where one side is shown: the sellers' (the longs') or the buyers' (the shorts').
    const sides = drawn?.sides ?? 'both';
    const strip = (css: string): string => rampBackground(css, shading, lut, hotOf(css)), who = whoColours(p.dark);
    // Comparing: three, in the buttons' order, the mixed between the two groups.
    this.#heat.legend.style.background = drawn?.compare ? `${strip(who.plus)} top / 100% 33.4% no-repeat, ${strip(who.mixed)} center / 100% 33.4% no-repeat, ${strip(who.minus)} bottom / 100% 33.4% no-repeat`
      : sides === 'both' ? `${rampBackground(c.long, shading, lut, hotOf(c.long))} top / 100% 50% no-repeat, ${rampBackground(c.short, shading, lut, hotOf(c.short))} bottom / 100% 50% no-repeat`
      : rampBackground(sides === 'longs' ? c.long : c.short, shading, lut, hotOf(sides === 'longs' ? c.long : c.short));
    // Each side: each end names both sides' amounts, each underlined in its side's colour (the upper strip's first).
    const pair = (a: string, b: string): HTMLElement[] => [a, b].map((text, k) => { const mark = el('b', { class: 'side-amt', textContent: text }); mark.style.borderBottomColor = k ? c.short : c.long; return mark; });
    if (ends.loS !== undefined && ends.hiS !== undefined) { this.#heat.lo.replaceChildren(...pair(ends.lo, ends.loS)); this.#heat.hi.replaceChildren(...pair(ends.hi, ends.hiS)); }
    else { this.#heat.lo.textContent = ends.lo; this.#heat.hi.textContent = ends.hi; }
    this.#heat.lo.hidden = !ends.lo; this.#heat.hi.hidden = !ends.hi;
    setTip(this.#heat.legend, off ? t('The map is off: move the slider to the right to bring it back.') : drawn ? liqKeyTip(shading, drawn, cut) : t('Liquidation levels through time: the upper strip the longs\' (they sell), the lower the shorts\' (they buy).'));
  }
  #showTheme(id: string): void {
    const p = paletteOf(id), key = themeKey(id);
    const compact = compactBar();
    const cacheKey = `${key}|${compact ? 'c' : 'd'}`;
    if (this.#theme.dataset.theme === cacheKey) return;
    this.#theme.dataset.theme = cacheKey;
    const swatch = el('span', { class: 'swatch' }, ...[p.bg, p.panel, p.bid, p.ask].map(color => { const dot = el('i'); dot.style.background = color; return dot; }));
    this.#theme.replaceChildren(swatch, el('span', { textContent: compact ? p.label : t('Appearance') }));
    this.#theme.setAttribute('aria-label', `${t('Appearance')}: ${p.label}`);
  }
  /** The light-or-dark key shows what a tap brings: the sun on a dark theme, the moon on a light one. */
  #showFlip(id: string): void {
    const to = paletteOf(id).dark ? 'light' : 'dark';
    if (this.#flip.dataset.to === to) return;
    this.#flip.dataset.to = to;
    this.#flip.setAttribute('aria-label', to === 'light' ? t('Light theme') : t('Dark theme'));
    this.#flipTile.dataset.to = to; this.#flipTile.lastElementChild!.textContent = to === 'light' ? t('Light theme') : t('Dark theme');
    setTip(this.#flip, t('Light or dark: one tap switches the theme. Every theme is in Settings, under Appearance.'));
  }
  /** The zone button says the clock the page is on, and what a click does (the name of the computer's own zone is part of it). */
  #showZone(zone: AppState['timeZone']): void {
    this.#zoneLocal.classList.toggle('on', zone !== 'utc'); this.#zoneUtc.classList.toggle('on', zone === 'utc');
    if (this.#zone.dataset.zone === zone) return;
    this.#zone.dataset.zone = zone;
    this.#zone.textContent = zone === 'utc' ? 'UTC' : t('Local');
    setTip(this.#zone, zone === 'utc'
      ? t('Times are shown in UTC. Click to show them in your computer\'s time ({zone}).', { zone: zoneName('local') })
      : t('Times are shown in your computer\'s time ({zone}). Click to show them in UTC.', { zone: zoneName('local') }));
  }
  /** The units button names what sizes are written in, and says what a click does. */
  #showUnits(units: AppState['units']): void {
    this.#unitsUsd.classList.toggle('on', units !== 'coin'); this.#unitsCoin.classList.toggle('on', units === 'coin');
    if (this.#units.dataset.units === units) return;
    const coin = currentCoin().coin;
    this.#units.dataset.units = units;
    this.#units.textContent = units === 'coin' ? coin : 'USD';
    setTip(this.#units, units === 'coin'
      ? t('Sizes are shown in {coin}: each amount over the price it was valued at. Click to show them in dollars.', { coin })
      : t('Sizes are shown in dollars. Click to show them in {coin}: each amount over the price it was valued at.', { coin }));
  }
  /** Choose the page's language, or let the browser's preference decide. The page is then built again in it. */
  #openLanguages(): void {
    const saved = savedLanguage(), codes = LANGUAGES.map(l => l.code);
    const browser = LANGUAGES.find(l => l.code === pickLanguage(navigator.languages?.length ? navigator.languages : [navigator.language], codes))?.name ?? LANGUAGES[0]!.name;
    const items = [{ id: 'auto', label: `${t('Automatic')} · ${browser}` }, ...LANGUAGES.map(l => ({ id: l.code, label: l.name }))];
    openMenu(this.#language, items, saved, {
      onPreview: () => {},
      onSelect: id => {
        if (id === saved) return;
        saveLanguage(id);
        // An address that names a language (?lang=) would override what was just chosen, so it goes.
        const url = new URL(window.location.href);
        if (url.searchParams.has('lang')) { url.searchParams.delete('lang'); window.location.replace(url); } else window.location.reload();
      },
    }, 'right', { title: t('Language') });
  }

  #openThemes(): void {
    openLookStudio(this.#theme, this.store, {
      onPreview: snap => this.onPreviewLook(snap),
      miniature: () => this.miniature(),
      onEditCustomTheme: () => this.#openThemeEditor(),
      onCustomizeBar: () => this.openBarCustomizer(),
      onApplied: () => this.refitAppearance(),
      view: this.otherView()?.studio() ?? null,
      part: tell => this.innerOffered?.() === true ? this.innerStudio?.(tell) ?? null : null,
    });
  }

  /** The Theme panel (the theme menu's last row): start a theme of one's own, or edit the one on the screen. */
  #openThemeEditor(): void {
    const ui = newThemeEditorState();
    const build = (_tools: HTMLElement, body: HTMLElement): void => buildThemeEditor(this.store, body, () => { if (panel && openedPanel() === panel) panel.render(build); }, ui);
    const panel = togglePanel(this.#theme, { title: t('Your own theme'), width: 400, align: 'right' }, build);
  }

  #buildHighlights(_tools: HTMLElement, body: HTMLElement): void {
    const set = (change: Partial<AppState['highlight']>) => this.store.set({ highlight: { ...this.store.state.highlight, ...change } });
    const h = this.store.state.highlight;
    body.append(
      switchRow(t('Highlight what stands out'), t('Unusual volume, open-interest changes and depth imbalance are drawn at full strength; the rest is dimmed.'), h.on, on => set({ on })),
      rangeRow(t('Sensitivity'), t('How far above its recent average something must be: lower flags more, higher flags only the extremes.'), { ...HIGHLIGHT_LIMITS.mult, value: h.mult, format: v => `${v}σ` }, mult => set({ mult })),
      rangeRow(t('Baseline'), t('How many preceding bars the average and spread are taken from.'), { ...HIGHLIGHT_LIMITS.length, value: h.length, format: v => tn(v, '{n} bar', '{n} bars') }, length => set({ length })),
      note(t('A bar is flagged when its value exceeds the mean plus the sensitivity times the standard deviation of the bars before it. The bar itself never raises its own threshold, and nothing is flagged until a dozen bars exist.')),
    );
  }

  /** Register hover preview and background warm triggers on a Colour scale `<select>` (no-op on phones). */
  #wireHeatScaleSelect(select: HTMLSelectElement): void {
    setSelectPreview(select, value => {
      if (isPhone()) return;
      this.onPreviewHeatScale(value === null ? null : readHeatScale(value));
    });
    select.addEventListener('pointerenter', () => { if (!isPhone()) this.onWarmHeatScales(); });
    select.addEventListener('focus', () => { if (!isPhone()) this.onWarmHeatScales(); });
  }

  /**
   * The Heatmap key's panel: colour range, vertical smoothing, colour scale and (under Walls) Walls lit.
   * A phone's Settings sheet shows the same controls as rows.
   */
  #buildHeat(tools: HTMLElement, body: HTMLElement, rebuild: () => void): void {
    this.#heatPanelFor = this.#heatPanelKey();
    if (this.store.state.layer === 'liquidation') { this.#buildLiqHeat(body, rebuild); return; }
    // Skiron's hourly maps: nothing to set but what a pointed step tells.
    if (this.store.state.layer === 'skiron') { body.append(note(t('Each past hour is a column showing the map saved when that hour began. Each shade shows a share of that map, on one scale across everything in view.')), this.#cellDetailsRow()); return; }
    const set = (change: Partial<AppState['heat']>): void => { this.store.set({ heat: { ...this.store.state.heat, ...change } }); };
    const h = this.store.state.heat, choices: [string, string][] = [['auto', t('Auto')], ['off', t('Off')]];
    tools.append(helpButton('heatmap'));
    const scaleRow = selectRow(t('Colour scale'), COLOUR_SCALE_TIP, HEAT_SCALE_OPTIONS, h.scale, v => { set({ scale: readHeatScale(v) }); rebuild(); });
    const scaleSelect = scaleRow.querySelector('select');
    if (scaleSelect) this.#wireHeatScaleSelect(scaleSelect);
    body.append(
      selectRow(t('Colour range'), COLOUR_RANGE_TIP, choices, h.auto ? 'auto' : 'off', v => set({ auto: v === 'auto' })),
      selectRow(t('Level style'), SMOOTHING_TIP, BOOK_LEVEL_OPTIONS, h.smooth, v => set({ smooth: readBookLevels(v) })),
      scaleRow,
    );
    if (h.scale === 'walls') body.append(
      rangeRow(t('Walls lit'), WALLS_LIT_TIP, { min: HEAT_LIT.min, max: HEAT_LIT.max, step: HEAT_LIT.step, value: h.lit, format: fmtLit }, v => set({ lit: readHeatLit(v) })),
    );
    body.append(this.#cellDetailsRow());
  }

  /** The Cell details row of the Heatmap panel, under either layer: a touch screen (a tablet with the full bar too) chooses Off or On, a saved On hover shown as On; a mouse the three. */
  #cellDetailsRow(): HTMLElement {
    const touch = isPhone() || isCoarse(), details = this.store.state.cellDetails;
    const row = selectRow(t('Cell details'), cellDetailsHint(details, touch), touch ? CELL_DETAILS_TOUCH : CELL_DETAILS_OPTIONS, touch && details !== 'off' ? 'menu' : details, v => this.store.set({ cellDetails: readCellDetails(v) }));
    setTip(row, touch ? CELL_DETAILS_TOUCH_TIP : CELL_DETAILS_TIP);
    return row;
  }

  /**
   * The Heatmap panel under the Liquidations layer (2026-12-18, laid out again 2026-12-22 after Karl's "do they make sense?", with the three
   * advisers). From the choice most people make to the ones few do: the Looks as pictures, the level style as pictures, Contrast and Opacity;
   * what the map shows; the scaling behind the looks, folded at first; Cell details; Reset map. Each row says its chosen option in a line, a
   * control that does nothing under the other choices says why in that line, and nothing is greyed out without words.
   */
  #buildLiqHeat(body: HTMLElement, rebuild: () => void): void {
    const m = this.store.state.liqMap, set = (change: Partial<LiqMapSettings>): void => { this.store.set({ liqMap: { ...this.store.state.liqMap, ...change } }); };
    const shown = this.#liqShown(), view = shown.view, drawn = this.liqScaleOf(), local = (drawn?.shading ?? m.shading) === 'local';
    const section = (id: string, title: string, summary: () => string, ...rows: HTMLElement[]): { root: HTMLElement; say: () => void } => {
      const sum = el('span', { class: 'liq-sec-sum' }), say = (): void => { const text = summary(); if (sum.textContent !== text) sum.textContent = text; };
      const root = el('details', { class: 'liq-sec', open: !this.#liqFolded.has(id) }, el('summary', {}, el('span', { class: 'liq-sec-name', textContent: title }), sum), ...rows);
      root.addEventListener('toggle', () => { if ((root as HTMLDetailsElement).open) this.#liqFolded.delete(id); else this.#liqFolded.add(id); });
      say();
      return { root, say };
    };
    // Contrast and Opacity are read as they slide (the panel is not built again under the pointer).
    const contrastText = (v: number): string => liqMapOff(v) ? t('Off') : v > 0 ? `+${v}` : String(v);
    const contrast = rangeRow(t('Contrast'), t('Left: only the largest levels. Far left: map off.'),
      { min: LIQ_CONTRAST.min, max: LIQ_CONTRAST.max, step: 1, value: m.contrast, format: contrastText }, v => set({ contrast: v }));
    setTip(contrast, t('Right brings the smaller levels up, left leaves only the largest, and the far left switches the map off; the middle draws the map as it is. Double-click to reset.'));
    const slider = contrast.querySelector('input')!;
    slider.ondblclick = () => { slider.value = String(LIQ_CONTRAST.neutral); slider.dispatchEvent(new Event('input')); };
    const opacity = rangeRow(t('Opacity'), t('How strongly the map shows under the candles.'),
      { min: LIQ_OPACITY.min, max: LIQ_OPACITY.max, step: 5, value: m.opacity, format: v => `${v} %` }, v => set({ opacity: v }));
    // Show.
    const kinds = selectRow(t('Kinds'), shown.heldNote ?? kindHint(curveOf(view)), MAP_KINDS.map(k => [k, kindName(k)] as [string, string]), curveOf(view), v => { this.#pressLiqShow({ kind: v as LiqCurve }); rebuild(); });
    const traders = selectRow(t('Traders'), compareLocked() && !m.same && m.compare ? t('Comparing the two groups is part of Plus.') : tradersHint(tradersOf(shown), local),
      MAP_TRADERS.map(g => [g, g === 'compare' && compareLocked() ? `${tradersName(g)} (Plus)` : tradersName(g)] as [string, string]), tradersOf(shown), v => { this.#pressLiqShow({ group: v as MapTraders }); rebuild(); });
    // A select's change never opens Plus: without it the choice is there to be read, not to be taken.
    if (compareLocked()) traders.querySelector<HTMLOptionElement>('option[value="compare"]')!.disabled = true;
    const show = section('show', t('Show'), () => `${liqMapCaption(this.#liqShown(), levelsMap.compact)} · ${sidesName(this.store.state.liqMap.sides)}`,
      switchRow(t('Same as the levels column'), m.same ? t('Kinds and traders follow the levels column.') : t('The map\'s own kinds and traders; on, the levels column\'s again.'),
        m.same, on => set(on ? { same: true, compare: false } : { same: false, kind: curveOf(view), group: view.group, compare: false })),
      kinds, traders,
      selectRow(t('Sides'), sidesHint(m.sides), LIQ_SIDES.map(v => [v, sidesName(v)] as [string, string]), m.sides, v => { set({ sides: v as LiqSides }); rebuild(); }));
    // Fine-tuning: the scaling a look sets, one rule at a time. Local compares each level with its neighbours and has neither comparison nor
    // range; one side shown has its own scale; under Each moment there are no amounts to hold.
    const idle = (row: HTMLElement): HTMLElement => { row.querySelector('select')!.disabled = true; row.classList.add('dim'); return row; };
    const moment = !local && m.across === 'moment';
    const shadingRow = selectRow(t('Shading'), lookWords(m.shading).hint, LANE_SHADINGS.map(s => [s, lookWords(s).name] as [string, string]), m.shading, v => { set({ shading: v as LaneShading }); rebuild(); });
    const across = selectRow(t('Compare over time'), local ? t('Local compares each level with its neighbours already.') : moment
      ? t('Each moment against its own largest level: quiet times show too.') : t('Every level against the whole view: a busy day outshines a quiet one.'),
    LIQ_ACROSS.map(v => [v, v === 'moment' ? t('Each moment') : t('Whole view')] as [string, string]), m.across, v => { set({ across: v as LiqAcross, ...(v === 'moment' ? { hold: false } : {}) }); rebuild(); });
    if (local) idle(across);
    const sideScale = selectRow(t('Longs and shorts'), local ? t('Local compares each level with its neighbours already.') : m.sides !== 'both' ? t('One side is shown: it has its own scale already.')
      : m.sideScale === 'each' ? t('The weaker side shows its shape too; compare shades within a side only.') : t('A shade is the same amount on both.'),
    LIQ_SIDE_SCALES.map(v => [v, sideScaleName(v)] as [string, string]), m.sideScale, v => { set({ sideScale: v as LiqSideScale }); rebuild(); });
    if (local || m.sides !== 'both') idle(sideScale);
    const range = selectRow(t('Colour range'), local ? t('Local compares each level with its neighbours: it has no range to hold.') : moment ? LIQ_RANGE_MOMENT_TIP
      : m.hold ? t('The amounts stay as you move the chart.') : t('The amounts follow the view.'),
    [['auto', t('Auto')], ['hold', t('Hold')]], m.hold && !moment ? 'hold' : 'auto', v => { set({ hold: v === 'hold' }); rebuild(); });
    if (local || moment) idle(range);
    const fine = section('fine', t('Fine-tuning'), () => {
      const q = this.store.state.liqMap, ql = q.shading === 'local', qm = !ql && q.across === 'moment';
      return [lookWords(q.shading).name, qm ? t('Each moment') : '', !ql && q.sides === 'both' && q.sideScale === 'each' ? sideScaleName('each') : '', ql || qm ? '' : q.hold ? t('Hold') : t('Auto')].filter(Boolean).join(' · ');
    }, shadingRow, across, sideScale, range);
    // The deck's Contrast slider moves the panel's too (the panel is not built again for it); the lit look and the sections' lines follow.
    const opSlider = opacity.querySelector('input')!, looks = this.#liqLooks(m, set, rebuild, !!drawn?.wide);
    this.#liqPanelFollow = () => {
      if (!body.isConnected) { this.#liqPanelFollow = null; return; }
      const q = this.store.state.liqMap;
      for (const [input, v, text] of [[slider, q.contrast, contrastText(q.contrast)], [opSlider, q.opacity, `${q.opacity} %`]] as const) {
        if (document.activeElement === input || input.value === String(v)) continue;
        input.value = String(v);
        const out = input.nextElementSibling;
        if (out) out.textContent = text;
      }
      show.say(); fine.say(); looks.follow();
    };
    const reset = button(t('Reset map'), () => { this.store.set({ liqMap: { ...LIQ_MAP_DEFAULTS } }); rebuild(); },
      t('The map\'s settings as they first were: the same as the levels column, both sides, Balanced, Auto, Contrast in the middle, full opacity. Your saved looks stay.'), 'liq-reset');
    body.append(looks.root, this.#liqStyles(m, set, rebuild), contrast, opacity, show.root, fine.root, el('div', { class: 'liq-tail' }, this.#cellDetailsRow()), el('div', { class: 'liq-foot' }, reset));
  }
  /** A small picture of the made-up scene under a look and level style (liq-look-pic.ts), kept while its theme and settings are the same. */
  #liqPicture(scale: LiqLookScale, style: LevelStyle, close: boolean): HTMLCanvasElement {
    const p = paletteOf(this.store.state.theme), key = [scale.shading, scale.contrast, scale.across, scale.sideScale, style, close, p.bg, p.text, p.candleUp, p.candleDown].join('|');
    let kept = this.#liqPics.get(key);
    if (!kept) {
      kept = el('canvas', {});
      drawLookPicture(kept, scale, style, p, close ? 180 : 230, close ? STYLE_CUT : undefined);
      if (this.#liqPics.size > 40) this.#liqPics.clear();
      this.#liqPics.set(key, kept);
    }
    // Each card gets a copy: a canvas stands in one place, and a saved look may have a ready-made one's very settings.
    const pic = el('canvas', { class: 'liq-pic', width: kept.width, height: kept.height });
    pic.setAttribute('aria-hidden', 'true');
    pic.getContext('2d')!.drawImage(kept, 0, 0);
    return pic;
  }
  /**
   * The Liquidations panel's Looks (liq-map.ts `LIQ_LOOKS`): the five, then the visitor's own, each a picture of the same made-up scene drawn with
   * it, so what a look does is seen before it is chosen; the one the settings stand on is lit and its line said under them. The last card saves
   * the settings as a look: always there and always pressed to some effect (it opens the name's field, or says in words why there is nothing
   * to save). Until 2026-12-22 the field was there greyed out, and what was typed went to the page's shortcuts.
   */
  #liqLooks(m: LiqMapSettings, set: (change: Partial<LiqMapSettings>) => void, rebuild: () => void, wide: boolean): { root: HTMLElement; follow: () => void } {
    const cards = el('div', { class: 'liq-looks' }), lit: [HTMLButtonElement, () => boolean][] = [], state = this.store.state;
    const card = (name: string, tip: string, pic: HTMLElement, press: () => void, on: () => boolean, dim = false): HTMLButtonElement => {
      const b = el('button', { class: dim ? 'liq-look dim' : 'liq-look', type: 'button', tip }, pic, el('span', { class: 'liq-look-name', textContent: name }));
      b.dataset.focus = `look:${name}`;
      b.onclick = press; lit.push([b, on]);
      return b;
    };
    for (const look of LIQ_LOOKS) cards.append(card(lookName(look.id), lookHint(look.id), this.#liqPicture(look.scale, m.style, false), () => { set(withLook(this.store.state.liqMap, look.scale)); rebuild(); },
      () => drawsAs(this.store.state.liqMap, look.scale), wide && look.scale.shading === 'local'));
    state.liqLooks.forEach((look, i) => {
      const drop = el('button', { class: 'liq-look-x', type: 'button', textContent: '×', tip: t('Remove this look') });
      drop.setAttribute('aria-label', t('Remove {name}', { name: look.name }));
      drop.onclick = () => { this.store.set({ liqLooks: this.store.state.liqLooks.filter((_, k) => k !== i) }); rebuild(); };
      cards.append(el('span', { class: 'liq-saved' }, card(look.name, t('Your look: {what}.', { what: savedWords(look) }), this.#liqPicture(look, look.style ?? m.style, false), () => { set(withLook(this.store.state.liqMap, look)); rebuild(); },
        () => savedLookOf(this.store.state.liqMap, this.store.state.liqLooks) === i, wide && look.shading === 'local'), drop));
    });
    const line = el('p', { class: 'panel-note liq-look-line' });
    // Why nothing was saved, said until the settings change or something else is pressed.
    let refused = '';
    const follow = (): void => {
      const own = this.store.state.liqLooks, on = lookOf(this.store.state.liqMap, own);
      for (const [b, is] of lit) { const yes = is(); b.classList.toggle('on', yes); b.setAttribute('aria-pressed', String(yes)); }
      line.textContent = refused || (on === null ? t('Your own settings. Save look keeps them.') : on.startsWith('saved:') ? t('Your look: {what}.', { what: savedWords(own[Number(on.slice(6))]!) })
        : on === 'standouts' && wide ? t('Stand-outs needs a view of 120 days or less; this one draws Balanced.') : lookHint(on as LiqLookId));
      line.classList.toggle('warn', refused !== '');
      refused = '';
    };
    const root = el('div', { class: 'liq-looks-block' }, el('div', { class: 'liq-head' }, el('span', { class: 'liq-sec-name', textContent: t('Looks') }), helpButton('heatmap')), cards, line);
    const naming = (opened: boolean): void => {
      const name = el('input', { type: 'text', maxLength: LIQ_LOOK_NAME_MAX, placeholder: t('Name of the look'), ariaLabel: t('Name of the look'), value: this.#liqNaming ?? '' });
      name.dataset.focus = 'look-name'; name.dataset.escape = '';
      name.oninput = () => { this.#liqNaming = name.value; };
      const stop = (): void => { this.#liqNaming = null; rebuild(); };
      const keep = (): void => {
        const q = this.store.state.liqMap, own = this.store.state.liqLooks;
        if (own.length >= LIQ_SAVED_MAX) return stop();
        const n = (name.value.trim() || t('Look {n}', { n: own.length + 1 })).slice(0, LIQ_LOOK_NAME_MAX);
        this.#liqNaming = null;
        this.store.set({ liqLooks: [...own, { name: n, ...lookScaleOf(q), style: q.style }] }); rebuild();
      };
      name.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); keep(); }
        // Esc leaves the name, not the panel.
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
      };
      line.replaceWith(el('div', { class: 'liq-save' }, name, button(t('Save'), keep, '', 'primary'), button(t('Cancel'), stop, '')));
      if (opened) name.focus({ preventScroll: true });
    };
    const add = el('button', { class: 'liq-look liq-add', type: 'button', tip: t('Keeps the shading, Contrast and level style on screen now as a look of your own, in this browser.') },
      el('span', { class: 'liq-pic', textContent: '+' }), el('span', { class: 'liq-look-name', textContent: t('Save look') }));
    add.onclick = () => {
      const own = this.store.state.liqLooks, i = savedLookOf(this.store.state.liqMap, own);
      refused = i >= 0 ? t('Saved already as {name}.', { name: own[i]!.name }) : own.length >= LIQ_SAVED_MAX ? t('Six looks at most: remove one to save another.') : '';
      if (refused) { follow(); return; }
      this.#liqNaming = ''; naming(true);
    };
    cards.append(add);
    follow();
    if (this.#liqNaming !== null) naming(false);
    return { root, follow };
  }
  /** Level style as four pictures of one large level with small ones beside it, drawn closer than the looks', where the glow is what differs. */
  #liqStyles(m: LiqMapSettings, set: (change: Partial<LiqMapSettings>) => void, rebuild: () => void): HTMLElement {
    const cards = LEVEL_STYLES.map(s => {
      const on = s === m.style, b = el('button', { class: on ? 'liq-look on' : 'liq-look', type: 'button', tip: styleWords(s).hint }, this.#liqPicture(LIQ_LOOKS[0]!.scale, s, true), el('span', { class: 'liq-look-name', textContent: styleWords(s).name }));
      b.setAttribute('aria-pressed', String(on)); b.dataset.focus = `style:${s}`;
      b.onclick = () => { set({ style: s }); rebuild(); };
      return b;
    });
    const group = el('div', { class: 'liq-looks liq-styles', role: 'group' }, ...cards);
    group.setAttribute('aria-label', t('Level style'));
    return el('div', { class: 'liq-looks-block' }, el('div', { class: 'liq-head' }, el('span', { class: 'liq-sec-name', textContent: t('Level style') })), group, el('p', { class: 'panel-note', textContent: styleWords(m.style).hint }));
  }
  /** The Liquidations panel's sections folded in this window (`#buildLiqHeat`), kept while the panel is built again. */
  #liqFolded = new Set<string>(['fine']);
  /** The name being given to a look in the open panel, or null; the pictures drawn, by what they were drawn from. */
  #liqNaming: string | null = null;
  #liqPics = new Map<string, HTMLCanvasElement>();
  /** Brings the open Liquidations panel's sliders and section lines to the settings (`#buildLiqHeat`); null with the panel closed. */
  #liqPanelFollow: (() => void) | null = null;
  /** What the open Heatmap panel was built for (`#heatPanelKey`): a flip of the Layer menu, or a change under the layer that one of its rows
   *  reads, builds it again; `#heatPanelBuild` is its builder. */
  #heatPanelFor = '';
  #heatPanelBuild: ((tools: HTMLElement, body: HTMLElement) => void) | null = null;
  #heatPanelKey(): string {
    const s = this.store.state;
    if (s.layer !== 'liquidation') return `${s.layer}|${s.cellDetails}`;
    const shown = this.#liqShown(s);
    return `liquidation|${s.liqMap.shading}|${s.liqMap.hold}|${this.liqScaleOf()?.shading ?? ''}|${s.liqMap.same}|${s.liqMap.sides}|${s.liqMap.across}|${s.liqMap.sideScale}|${s.liqMap.style}|${s.theme}|${s.cellDetails}|${s.liqLooks.map(l => l.name).join('/')}|${viewKey(shown.view)}|${liqMapCaption(shown, levelsMap.compact)}|${shown.heldNote ?? ''}`;
  }

  /**
   * The Waves panel (Karl, 2026-11-06: "a configuration key to the Waves button just like the Sounds button has, with a scale so people can
   * adjust the strength"): the same switch as the lamp, how strongly the waves and sparks are drawn, the pop-up glass kind and its four
   * optical sliders (`glass/surface.ts`), and what holds waves back on a busy market.
   */
  #buildWaves(_tools: HTMLElement, body: HTMLElement): void {
    const s = this.store.state;
    const pct = (v: number): string => `${v}%`;
    let dragging: HTMLInputElement | null = null;
    const wavesRow = switchRow(t('Waves'), t('Waves: the bars and panels around the chart turn to glass; large orders and large flow changes light it and send waves across the screen'), s.material === 'glass', on => this.store.set({ material: on ? 'glass' : 'solid' }));
    const wavesCheck = wavesRow.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const strengthRow = rangeRow(t('Strength'), WAVE_STRENGTH_TIP, { min: 0, max: 100, step: 5, value: s.waveStrength, format: pct }, v => this.store.set({ waveStrength: readWaveStrength(v) }));
    const strengthInput = strengthRow.querySelector<HTMLInputElement>('input[type="range"]')!;
    const strengthOut = strengthRow.querySelector<HTMLOutputElement>('output')!;
    strengthInput.addEventListener('pointerdown', () => { dragging = strengthInput; }, { passive: true });
    const endDrag = (): void => { if (dragging === strengthInput) dragging = null; };
    strengthInput.addEventListener('pointerup', endDrag, { passive: true });
    strengthInput.addEventListener('pointercancel', endDrag, { passive: true });
    strengthInput.addEventListener('blur', endDrag);

    const popupGlass = buildPopupGlass(this.store, { layout: 'panel', onToggle: () => openedPanel()?.reposition() });

    // Follow external store changes (Design Studio, shortcuts) in place without rebuilding under a dragged slider.
    const follow = (): void => {
      const st = this.store.state;
      if (wavesCheck.checked !== (st.material === 'glass')) wavesCheck.checked = st.material === 'glass';
      if (dragging !== strengthInput) {
        setValue(strengthInput, String(st.waveStrength));
        const stxt = pct(st.waveStrength);
        if (strengthOut.textContent !== stxt) strengthOut.textContent = stxt;
      }
      popupGlass.follow();
    };
    this.#wavesPanelFollow = follow;

    body.append(
      wavesRow,
      strengthRow,
      popupGlass.kindRow,
      popupGlass.fold,
      note(t('A busy market holds its waves back by itself: orders that come together at one place make one larger wave, only a few start each second, and the fuller the screen already is, the smaller each new one, so a cascade looks about as lively as an ordinary busy moment. The strength applies on top.')),
    );
  }

  /** The trade bubbles' settings: whether they show, the smallest order and the side drawn, their size and opacity, and size labels. */
  #buildTrades(tools: HTMLElement, body: HTMLElement, rebuild: () => void): void {
    const b = this.store.state.tradeBubbles, L = BUBBLE_LIMITS;
    tools.append(helpButton('bubbles'));
    const set = (change: Partial<BubbleSettings>): void => { this.store.set({ tradeBubbles: { ...this.store.state.tradeBubbles, ...change } }); };
    body.append(
      switchRow(t('Show trade bubbles'), t('Large market orders where they traded, the fills of one order added together.'), this.store.state.show.bubbles, on => { this.store.set({ show: { ...this.store.state.show, bubbles: on } }); rebuild(); }),
      sizeRow(t('Smallest order'), t('Orders under this are not drawn. Every order from {floor} is recorded, so a lower choice brings them back.', { floor: `$${usd(scaledUsd(BUBBLE_MINIMUMS[0]!))}` }),
        { sign: '≥', value: scaledUsd(b.minUsd), presets: BUBBLE_MINIMUMS.map(scaledUsd), min: scaledUsd(BUBBLE_MINIMUMS[0]!), max: scaledUsd(SIZE_MAX_USD) }, v => set({ minUsd: unscaledUsd(v) })),
      selectRow(t('Side'), t('Both sides, or only the market buys or only the market sells.'), [['both', t('Both')], ['buy', t('Buys only')], ['sell', t('Sells only')]], b.side, v => set({ side: v === 'buy' || v === 'sell' ? v : 'both' })),
      rangeRow(t('Bubble size'), t('Every bubble larger or smaller; their sizes keep their proportions.'), { min: L.scale.min, max: L.scale.max, step: L.scale.step, value: b.scale, format: v => `×${v.toFixed(1)}` }, scale => set({ scale })),
      rangeRow(t('Opacity'), t('How solid the bubbles are: lower lets the map and the candles show through.'), { min: L.opacity.min, max: L.opacity.max, step: L.opacity.step, value: b.opacity, format: v => `${Math.round(v * 100)}%` }, opacity => set({ opacity })),
      switchRow(t('Write the size in large bubbles'), t('Only bubbles big enough to hold the number get one, so zooming out drops them; hover or tap any bubble for its size.'), b.labels, labels => set({ labels })),
      switchRow(t('Show the exchange in each bubble'), t('Its mark in the middle of every bubble large enough to hold it. Hover a bubble and the other venues step back, so the places that venue traded stand out.'), b.marks, marks => set({ marks })),
      switchRow(t('Live trades'), t('Every market order as it arrives, as a dot at its own exchange\'s price (the fills of one order added together), with the chart market\'s price line through them. Kept in this page only: a reload starts empty.'), b.live, live => { set({ live }); rebuild(); }),
    );
    if (b.live) body.append(
      rangeRow(t('Live trades opacity'), t('How strong the dots are. Where orders crowd together their volume adds up, so busy prices show stronger.'), { min: L.liveOpacity.min, max: L.liveOpacity.max, step: L.liveOpacity.step, value: b.liveOpacity, format: v => `${Math.round(v * 100)}%` }, liveOpacity => set({ liveOpacity })),
      switchRow(t('Venue lines'), t('A faint price line for every other exchange too. Their prices differ a little, so the lines stack.'), b.venueLines, venueLines => set({ venueLines })),
    );
    const whale = this.store.state.sounds.tiers[2]?.usd;
    if (whale) body.append(note(t('Orders from the Whale size in Sounds ({value}) get a bright ring.', { value: `$${usd(scaledUsd(whale))}` })));
    body.append(note(t('These settings change only the bubbles: sounds and the flow column\'s dots keep their own sizes.')));
  }

  /** The liquidations' settings: whether they show, the smallest drawn, the side, their size and labels, and which venues report them. */
  #buildLiquidations(tools: HTMLElement, body: HTMLElement, rebuild: () => void): void {
    const s = this.store.state.liquidations, L = LIQUIDATION_LIMITS;
    tools.append(helpButton('liquidations'));
    const set = (change: Partial<LiquidationSettings>): void => { this.store.set({ liquidations: { ...this.store.state.liquidations, ...change } }); };
    body.append(
      switchRow(t('Show liquidations'), t('Positions the exchanges closed by force, where the market was when it happened.'), s.on, on => { set({ on }); rebuild(); }),
      sizeRow(t('Smallest liquidation'), t('Smaller ones are not drawn. Every one from {floor} is recorded, so a lower choice brings them back.', { floor: `$${usd(scaledUsd(LIQUIDATION_MINIMUMS[0]!))}` }),
        { sign: '≥', value: scaledUsd(s.minUsd), presets: LIQUIDATION_MINIMUMS.map(scaledUsd), min: scaledUsd(LIQUIDATION_MINIMUMS[0]!), max: scaledUsd(SIZE_MAX_USD) }, v => set({ minUsd: unscaledUsd(v) })),
      selectRow(t('Side'), t('Both, or only the longs closed (forced selling) or only the shorts closed (forced buying).'), [['both', t('Both')], ['long', t('Longs closed')], ['short', t('Shorts closed')]], s.side, v => set({ side: v === 'long' || v === 'short' ? v : 'both' })),
      rangeRow(t('Size'), t('Every diamond larger or smaller; their sizes keep their proportions.'), { min: L.scale.min, max: L.scale.max, step: L.scale.step, value: s.scale, format: v => `×${v.toFixed(1)}` }, scale => set({ scale })),
      switchRow(t('Write the size beside the larger ones'), t('Only where it fits; hover or tap any diamond for its size.'), s.labels, labels => set({ labels })),
      switchRow(t('Only when zoomed in'), t('They appear and grow as you zoom in, so the candles stay clear in a wide view.'), s.near, near => set({ near })),
    );
    // Which of the venues switched on report them at all: said here, not on the chart.
    const state = this.store.state, markets = activeIds(state).map(id => ({ venue: id.slice(0, id.indexOf(':')), spot: kindOf(state.markets, id) === 'spot' }));
    for (const line of coverageLines(markets)) body.append(note(line.text));
    if (this.sourceKind !== 'server') body.append(note(t('This page reads the exchanges itself and keeps liquidations only while it is open.')));
  }

  /** The absorption settings: whether the marks show, how the threshold is set, and the threshold each venue is judged at now. */
  #buildAbsorption(tools: HTMLElement, body: HTMLElement, rebuild: () => void): void {
    const a = this.store.state.absorption, L = ABSORPTION_LIMITS;
    tools.append(helpButton('absorption'));
    const set = (change: Partial<AbsorptionSettings>, again = false): void => { this.store.set({ absorption: { ...this.store.state.absorption, ...change } }); if (again) rebuild(); };
    body.append(
      switchRow(t('Show absorption marks'), t('Squares where market orders of one side met resting orders at one price for more than the threshold within 10 ms.'), a.on, on => set({ on })),
      selectRow(t('Threshold'), t('Automatic follows each venue: the mean plus a number of standard deviations of its recent window sums. Fixed is one USD size for every venue.'), [['auto', t('Automatic')], ['fixed', t('Fixed size')]], a.mode, mode => set({ mode: mode === 'fixed' ? 'fixed' : 'auto' }, true)),
    );
    if (a.mode === 'auto') body.append(
      rangeRow(t('Standard deviations'), t('Higher marks fewer, only the largest. The usual setting is 10.'), { min: L.k.min, max: L.k.max, step: L.k.step, value: a.k, format: v => `${v} SD` }, k => set({ k })),
      numberRow(t('Over the last (minutes)'), t('How far back the window sums the threshold is taken from reach. The threshold is worked out again every minute.'), { min: L.sdMinutes.min, max: L.sdMinutes.max, step: 1, value: a.sdMinutes }, sdMinutes => set({ sdMinutes })),
    );
    else body.append(numberRow(t('Size (USD)'), t('A window sum at one price must reach this to be marked, on every venue.'), { min: scaledUsd(L.fixedUsd.min), step: scaledUsd(25_000), value: scaledUsd(a.fixedUsd) }, fixedUsd => set({ fixedUsd: unscaledUsd(fixedUsd) })));
    body.append(switchRow(t('Write the volume beside each mark'), t('The USD taken at that level, added up over the marks drawn as one.'), a.volume, volume => set({ volume })));
    const now = this.absorptionInfo();
    body.append(note(now ? t('Thresholds now: {list}', { list: now }) : t('The thresholds appear once a minute of trading has been recorded.')));
    body.append(note(t('The threshold that applies now judges every mark on the map, so changing it, or the market moving it, redraws the history. Each venue is judged at its own threshold. A mark says what traded, not what price did next.')));
  }

  /** The server anchors venue selection on a USDT/USDC-quoted product; prefer the current market, else the first such market. */
  #selectionProduct(): string {
    const { markets, marketId } = this.store.state;
    const stable = (m: { quote?: string }) => /^(USDT|USDC)$/i.test(String(m.quote ?? ''));
    const current = markets.find(m => (m.instrumentId ?? m.id) === marketId);
    if (current && stable(current)) return marketId;
    return markets.find(m => stable(m) && m.marketType === 'perpetual')?.instrumentId ?? markets.find(stable)?.instrumentId ?? marketId;
  }

  /** ---- Top-bar personalization, local usage tracking, Off-the-bar panel & WebMCP adapter ------------------------------------- */

  #initBarCustomizer(): void {
    this.#barButton.onclick = () => this.#barEditor.toggle();
    this.#barButton.setAttribute('aria-controls', 'bar-editor');
    this.#barButton.setAttribute('aria-expanded', 'false');
    this.#offBarButton.onclick = () => this.#openOffBar();

    this.#barEditor = new BarEditor({
      barRoot: this.root,
      getSavedSpec: () => this.#barSpec,
      getLatestSavedSpec: () => loadBarSpec(),
      reloadSavedSpec: () => { this.#barSpec = loadBarSpec(); },
      getAvailableIds: () => this.#availableBarIds(),
      getActiveIds: () => this.#activeBarIds(),
      getFit: () => this.#barFitSnapshot(),
      validateCommit: spec => this.#measureSpecFit(spec),
      getReturnFocusTarget: () => this.#barButton,
      applyDraft: (spec, editing) => {
        this.#barDraft = spec;
        this.#barEditing = editing;
        this.#arrange();
      },
      commitSpec: spec => {
        this.#barSpec = saveBarSpec(spec);
        this.#barDraft = null;
        this.#barEditing = false;
        if (this.store.state.barCollapsed) this.store.set({ barCollapsed: false });
        this.#arrange();
        return this.#barSpec;
      },
      toggleControl: id => { this.#toggleControlById(id, true); this.#syncBarStatus(); },
      openSettings: (id, anchor) => { this.#openControlSettingsById(id, anchor, true); },
      usage: this.#barUsage,
      onEditingChange: editing => {
        this.#barEditing = editing;
        this.#barButton.classList.toggle('open', editing);
        this.#barButton.setAttribute('aria-expanded', String(editing));
        // Ephemeral DOM-only unfold while editing (never mutates persisted barCollapsed on preview/Revert, and measures synchronously).
        this.setCollapsed(editing ? false : this.store.state.barCollapsed);
        this.#syncBarStatus();
      },
      below: () => this.innerSwitch?.() ?? null,
      getShareUsageWithAgent: () => this.#shareUsageWithAgent,
      setShareUsageWithAgent: on => { this.#shareUsageWithAgent = on; },
    });

    // Right-click on the desktop top bar opens a compact context menu (Customize / Off the bar / Reset).
    this.root.addEventListener('contextmenu', event => {
      if (compactBar() || this.#barEditing) return;
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('.notice')) return;
      event.preventDefault();
      const items: MenuItem[] = [{ id: 'customize', label: t('Customize top bar…') }];
      if (this.#barSpec.hidden.some(id => this.#availableBarIds().has(id))) {
        items.push({ id: 'offbar', label: t('Controls off the bar…') });
      }
      if (!isDefaultBarSpec(this.#barSpec)) {
        items.push({ id: 'reset', label: t('Reset bar to default'), action: true });
      }
      const anchor = target.closest<HTMLElement>('fieldset.deck > legend, fieldset.deck') ?? this.root;
      openMenu(anchor, items, '', {
        onPreview: () => {},
        onSelect: id => {
          if (id === 'customize') this.#barEditor.open();
          else if (id === 'offbar') this.#openOffBar();
          else if (id === 'reset') { this.#barSpec = saveBarSpec(defaultBarSpec(this.#barSpec.rev)); this.#arrange(); }
        },
      }, 'left', { title: t('Top bar') });
    });

    // Record deliberate clicks on live top-bar controls locally (never while editing).
    this.root.addEventListener('click', event => {
      if (this.#barEditing || compactBar()) return;
      const id = this.#controlIdOfNode(event.target as Node | null);
      if (id) this.#barUsage.noteUse(id, false);
    }, true);

    // Adopt committed bar edits from other open tabs without interrupting an active edit.
    window.addEventListener('storage', event => {
      if (event.key !== BAR_SPEC_KEY || this.#barEditing) return;
      this.#barSpec = loadBarSpec();
      this.#arrange();
    });

    this.#barUsage.start(() => [...this.#activeBarIds()], () => {
      this.#syncBarStatus();
      this.#barEditor.refresh();
    });
  }

  /** Record a deliberate keyboard shortcut or external activation in the local usage tracker. */
  noteControlUse(id: BarControlId): void {
    this.#barUsage.noteUse(id, this.#barSpec.hidden.includes(id));
  }

  /** Whether the desktop bar customizer is currently open. */
  get isCustomizingBar(): boolean { return this.#barEditing; }

  /** Open the live bar editor directly (e.g. from a shortcut or status bar). */
  openBarCustomizer(): void {
    if (compactBar()) return;
    this.#barEditor.open();
  }

  /** Measure the normal-mode layout of `spec` (including any Option A temporary timeframe) synchronously before committing. */
  #measureSpecFit(spec: BarSpec): BarFitSnapshot {
    if (compactBar()) return this.#barFitSnapshot();
    const prevEditing = this.#barEditing;
    const prevDraft = this.#barDraft;
    const prevSpec = this.#barSpec;
    this.#barEditing = false;
    this.#barDraft = null;
    this.#barSpec = spec;
    this.setCollapsed(false);
    this.#arrange();
    const snapshot = this.#barFitSnapshot();
    this.#barSpec = prevSpec;
    this.#barDraft = prevDraft;
    this.#barEditing = prevEditing;
    this.setCollapsed(prevEditing ? false : this.store.state.barCollapsed);
    this.#arrange();
    return snapshot;
  }

  /** Option A: update only the Time deck's segment in place when a hidden timeframe activates/deactivates (preserves focus & panels). */
  #syncTempTimeframe(wantTemp: string | null): void {
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timeDeck = this.#barSpec.decks.find(d => d.id === 'time');
    if (!timeDeck) return;
    const avail = this.#availableBarIds();
    const visibleTfs = timeDeck.items.filter(id => id.startsWith('tf-') && avail.has(id));
    for (const b of this.#tfButtons.values()) b.classList.remove('tf-temp', 'seg-marked', 'seg-row-start', 'seg-top-row');
    this.#chartType.classList.remove('seg-marked', 'seg-row-start', 'seg-top-row');
    const tfNodes: HTMLElement[] = [];
    for (const id of visibleTfs) {
      const b = this.#tfButtons.get(id.slice(3));
      if (b) tfNodes.push(b);
    }
    this.#tempTfShown = null;
    if (wantTemp) {
      const tempBtn = this.#tfButtons.get(wantTemp);
      if (tempBtn) {
        tempBtn.classList.add('tf-temp');
        this.#tempTfShown = wantTemp;
        tfNodes.push(tempBtn);
      }
    }
    tfNodes.push(this.#chartType);
    const cols = Math.max(2, Math.min(4, Math.ceil(tfNodes.length / 2)));
    this.#timeframes.style.setProperty('--tf-cols', String(cols));
    this.#timeframes.replaceChildren(...tfNodes);
    markSegGrid(this.#timeframes, cols);
    this.#fitted = null;
    this.#fit();
    if (activeEl && activeEl.isConnected && activeEl !== document.activeElement) activeEl.focus({ preventScroll: true });
    openedPanel()?.reposition();
  }

  /** Restore every persistent live control to a clean, non-inert state before rebuilding the bar or phone sheet. */
  #restoreLiveControls(): void {
    const allLive: (HTMLElement | null)[] = [
      this.#coin, this.#market, this.#scope, this.#venuesButton, this.#chartType,
      this.#sourceSlot, this.#colourSlot, this.#source, this.#liqTraders, this.#layer, this.#heat.style, this.#liqShading, this.#heatSplit,
      this.#scriptsSplit, this.#positions, this.#notifyBell,
      this.#plus, this.#guide, this.#author, this.#install.root, this.#shot,
      ...this.#tfButtons.values(),
      ...this.#paneButtons.values(),
      ...(this.#splits ? Object.values(this.#splits) : []),
      ...(this.#alertSplits ? [this.#alertSplits.highlights, this.#alertSplits.notify, this.#alertSplits.sound, this.#alertSplits.waves] : []),
    ];
    for (const node of allLive) if (node) { node.inert = false; node.classList.remove('seg-marked', 'seg-row-start', 'seg-top-row'); }
    for (const b of this.#tfButtons.values()) b.classList.remove('tf-temp');
    this.#timeframes.style.removeProperty('--tf-cols');
    this.#timeframes.replaceChildren(...this.#tfButtons.values(), this.#chartType);
    this.#toggles.style.removeProperty('--panel-cols');
    this.#toggles.replaceChildren(...this.#toggleButtons);
    this.#tempTfShown = null;
  }

  /** Map any DOM element clicked inside the top bar back to its catalog control id. */
  #controlIdOfNode(node: Node | null): BarControlId | null {
    if (!node) return null;
    const hit = (elNode: HTMLElement | null): boolean => elNode !== null && elNode.contains(node);
    if (hit(this.#coin) || hit(this.#market)) return 'market-pair';
    if (hit(this.#scope)) return 'scope';
    if (hit(this.#venuesButton)) return 'venues';
    if (hit(this.#chartType)) return 'chart-type';
    for (const [tf, b] of this.#tfButtons) if (hit(b)) return tfControlId(tf);
    if (hit(this.#sourceSlot) || hit(this.#source) || hit(this.#layer) || hit(this.#colourSlot) || hit(this.#heat.style) || hit(this.#heatSplit)) return 'heatmap';
    for (const [key, b] of this.#paneButtons) if (hit(b)) return paneControlId(key);
    if (this.#splits) {
      for (const [key, sp] of Object.entries(this.#splits)) if (hit(sp)) return key as BarControlId;
    }
    if (hit(this.#scriptsSplit)) return 'scripts';
    if (hit(this.#positions)) return 'positions';
    for (const id of INNER_CONTROLS) if (hit(this.#inner[id])) return id;
    if (this.#alertSplits) {
      if (hit(this.#alertSplits.highlights)) return 'highlights';
      if (hit(this.#alertSplits.notify)) return 'notify';
      if (hit(this.#alertSplits.sound)) return 'sound';
      if (hit(this.#alertSplits.waves)) return 'waves';
    }
    if (hit(this.#notifyBell)) return 'notify';
    if (hit(this.#plus)) return 'plus';
    if (hit(this.#guide)) return 'guide';
    if (hit(this.#author)) return 'author';
    if (hit(this.#install.root)) return 'install';
    if (hit(this.#shot)) return 'shot';
    return null;
  }

  /** Controls currently available on this page/build (conditional features like liqLevels, positions, plus, install). */
  #availableBarIds(): Set<BarControlId> {
    const out = new Set<BarControlId>();
    const activeSpec = this.#barEditing && this.#barDraft ? this.#barDraft : this.#barSpec;
    for (const def of BAR_CONTROLS) {
      if (def.id === 'liqLevels' && !liqLevelsUrl()) continue;
      if (def.id === 'positions' && !this.#hasPositions()) continue;
      if (isInner(def.id) && !this.#innerNode(def.id)) continue;
      if (def.id === 'plus' && !plusPlaced()) continue;
      // Hide Install from the UI/catalog when the browser isn't offering it, unless the person explicitly hid it.
      if (def.id === 'install' && this.#install.root.hidden && !activeSpec.hidden.includes('install')) continue;
      out.add(def.id);
    }
    return out;
  }

  /** Controls whose underlying feature is currently ON (for Off-the-bar lamps, caution badge, and dwell tracking). */
  #activeBarIds(): Set<BarControlId> {
    const s = this.store.state, out = new Set<BarControlId>();
    for (const [key] of PANE_TOGGLES) {
      const id = paneControlId(key);
      if (id && s.show[key]) out.add(id);
    }
    if (s.show.footprint) out.add('footprint');
    if (s.show.bubbles) out.add('trades');
    if (s.liquidations.on) out.add('liquidations');
    if (liqLevelsUrl() && s.liqLevels.on) out.add('liqLevels');
    if (this.#positions && this.#positions.querySelector<HTMLElement>('.led-btn')?.dataset.state === 'on') out.add('positions');
    if (this.#innerNode('skiron')?.querySelector<HTMLElement>('.led-btn')?.dataset.state === 'on') out.add('skiron');
    if (s.absorption.on) out.add('absorption');
    if (s.show.traded) out.add('traded');
    if (s.tpo.on) out.add('tpo');
    if (s.keyLevels.on) out.add('keyLevels');
    if (s.vwap.on) out.add('vwap');
    if (s.show.script) out.add('scripts');
    if (s.highlight.on) out.add('highlights');
    if (this.#notify?.settings.on) out.add('notify');
    if (s.sounds.on) out.add('sound');
    if (s.material === 'glass') out.add('waves');
    return out;
  }

  /** Whether Notify is hidden and currently in its armed/amber caution state (nowhere to send or another tab sends). */
  #isHiddenNotifyCaution(): boolean {
    if (!this.#barSpec.hidden.includes('notify')) return false;
    return this.#notifyBell.dataset.state === 'locked';
  }

  #barFitSnapshot(): BarFitSnapshot {
    const fit = this.#fitted;
    return {
      rows: fit ? fit.breaks.length + 1 : 1,
      zoom: fit ? fit.zoom : 1,
      width: Math.round(this.root.getBoundingClientRect().width),
      ...(this.#barOverflow ? { overflow: true } : {}),
    };
  }

  /** Wrap a live control node inside a focusable edit-mode `.bar-slot` when customizing. */
  #slotWrap(id: BarControlId, node: HTMLElement): HTMLElement {
    if (!this.#barEditing) return node;
    const slot = el('span', { class: 'bar-slot' }, node);
    slot.dataset.barId = id;
    if (CONTROL_BY_ID.get(id)?.pinned) slot.dataset.barPinned = '1';
    return slot;
  }

  /** Resolve a catalog control id to its live persistent DOM node (or null if unavailable). */
  #liveNodeFor(id: BarControlId): HTMLElement | null {
    const sp = this.#splits!, al = this.#alertSplits!;
    if (id === 'scope') return this.#scope;
    if (id === 'venues') return this.#venuesButton;
    if (id === 'chart-type') return this.#chartType;
    if (id.startsWith('tf-')) return this.#tfButtons.get(id.slice(3)) ?? null;
    if (id.startsWith('pane-')) return this.#paneButtons.get(id.slice(5) as keyof AppState['show']) ?? null;
    switch (id) {
      case 'footprint': return sp.footprint;
      case 'trades': return sp.trades;
      case 'liquidations': return sp.liquidations;
      case 'liqLevels': return liqLevelsUrl() ? sp.liqLevels : null;
      case 'positions': return this.#hasPositions() ? this.#positions : null;
      case 'skiron': case 'argus': return this.#innerNode(id);
      case 'absorption': return sp.absorption;
      case 'traded': return sp.traded;
      case 'tpo': return sp.tpo;
      case 'keyLevels': return sp.keyLevels;
      case 'vwap': return sp.vwap;
      case 'scripts': return this.#scriptsSplit;
      case 'highlights': return al.highlights;
      case 'notify': return this.#notifyBell;
      case 'sound': return al.sound;
      case 'waves': return al.waves;
      case 'plus': return plusPlaced() ? this.#plus : null;
      case 'guide': return this.#guide;
      case 'author': return this.#author;
      case 'install': return this.#install.root.hidden && !this.#barEditing ? null : this.#install.root;
      case 'shot': return this.#shot;
      default: return null;
    }
  }

  /** Build the cockpit decks from a customized or draft `BarSpec`, honoring one-shape-per-row and Option A hidden active TF. */
  #buildCustomDecks(spec: BarSpec, inCorner: boolean, unhosted: HTMLElement[]): HTMLElement[] {
    const avail = this.#availableBarIds();
    const editing = this.#barEditing;
    const plusAllowed = this.#plusDeckKey() !== '';
    const out: HTMLElement[] = [];
    // When Plus access is absent, never render the Plus deck; temporarily fold any ordinary controls parked there back into their home decks without mutating the saved spec.
    const plusFallback = new Map<BarDeckId, BarControlId[]>();
    if (!plusAllowed) {
      const plusSpec = spec.decks.find(x => x.id === 'plus');
      if (plusSpec) {
        for (const id of plusSpec.items) {
          if (!avail.has(id)) continue;
          const home = CONTROL_BY_ID.get(id)?.homeDeck;
          if (!home || home === 'plus') continue;
          const bucket = plusFallback.get(home) ?? [];
          bucket.push(id);
          plusFallback.set(home, bucket);
        }
      }
    }

    for (const d of spec.decks) {
      if (d.id === 'plus' && !plusAllowed) continue;
      const extra = plusFallback.get(d.id) ?? [];
      const visible = [...d.items.filter(id => avail.has(id)), ...extra.filter(id => !d.items.includes(id))];
      const title = deckTitleOf(d);

      if (d.id === 'market') {
        const pair = editing
          ? this.#slotWrap('market-pair', el('span', { class: 'bar-market-pair' }, this.#coin, this.#market))
          : null;
        const r1 = pair ? [pair] : [this.#coin, this.#market];
        const r2 = visible.filter(id => id !== 'market-pair').map(id => {
          const n = this.#liveNodeFor(id);
          return n ? this.#slotWrap(id, n) : null;
        }).filter((x): x is HTMLElement => x !== null);
        out.push(deck('market', title, r1, r2));
        continue;
      }

      if (d.id === 'time') {
        const tfNodes: HTMLElement[] = [];
        const visibleTfs = visible.filter(id => id.startsWith('tf-'));
        for (const id of visibleTfs) {
          const b = this.#tfButtons.get(id.slice(3));
          if (b) tfNodes.push(this.#slotWrap(id, b));
        }
        // Option A: if the active timeframe is hidden (and not editing), show it temporarily with a dotted outline until switched away.
        const activeTf = this.store.state.timeframe;
        const activeTfId = tfControlId(activeTf);
        if (!editing && activeTfId && spec.hidden.includes(activeTfId)) {
          const tempBtn = this.#tfButtons.get(activeTf);
          if (tempBtn) {
            tempBtn.classList.add('tf-temp');
            this.#tempTfShown = activeTf;
            tfNodes.push(tempBtn);
          }
        }
        tfNodes.push(this.#slotWrap('chart-type', this.#chartType));
        const cols = Math.max(2, Math.min(4, Math.ceil(tfNodes.length / 2)));
        this.#timeframes.style.setProperty('--tf-cols', String(cols));
        this.#timeframes.replaceChildren(...tfNodes);
        markSegGrid(this.#timeframes, cols);
        out.push(deck('time', title, [this.#timeframes], inCorner ? [] : [this.#recenter]));
        continue;
      }

      if (d.id === 'heat') {
        if (editing) {
          const heatBody = el('div', { class: 'bar-heat-wrap' },
            el('div', { class: 'deck-row' }, ...(LAYER_CHOICE ? [this.#layer] : []), this.#sourceSlot, this.#colourSlot),
            el('div', { class: 'deck-row' }, this.#heatSplit),
          );
          const box = deck('heat', title, [this.#slotWrap('heatmap', heatBody)]);
          box.classList.add('deck-heat-edit');
          out.push(box);
        } else {
          out.push(deck('heat', title, [...(LAYER_CHOICE ? [this.#layer] : []), this.#sourceSlot, this.#colourSlot], [this.#heatSplit]));
        }
        continue;
      }

      if (d.id === 'tools') {
        // Keep a persistent Install slot whenever the saved spec keeps 'install' in tools (so a late beforeinstallprompt reveals it
        // in place), and never treat an explicitly hidden 'install' as stock tools (so beforeinstallprompt cannot resurrect it).
        const toolsIds = d.items.filter(id => id === 'install' ? true : avail.has(id));
        const defaultTools = defaultBarSpec().decks.find(x => x.id === 'tools')!.items.filter(id => id === 'install' ? true : avail.has(id));
        const exactDefaultTools = !editing && !d.title && toolsIds.length === defaultTools.length && toolsIds.every((id, i) => id === defaultTools[i]);
        let toolsDeck: HTMLElement;
        if (exactDefaultTools) {
          toolsDeck = !plusPlaced()
            ? deck('tools', 'RTB FLOW', [this.#guide, this.#author], [this.#install.root, this.#shot, ...unhosted])
            : deck('tools', 'RTB FLOW', [this.#plus, this.#guide], [this.#author, this.#install.root, this.#shot, ...unhosted]);
          toolsDeck.classList.toggle('deck-tools-plus', plusPlaced());
        } else {
          const renderedIds = editing ? toolsIds.filter(id => id !== 'install' || !this.#install.root.hidden) : toolsIds;
          const rows = planDeckRows('tools', renderedIds).map(r => r.items.map(id => {
            if (id === 'install') return editing ? this.#slotWrap('install', this.#install.root) : this.#install.root;
            const n = this.#liveNodeFor(id);
            return n ? this.#slotWrap(id, n) : null;
          }).filter((x): x is HTMLElement => x !== null)).filter(r => r.length > 0);
          if (unhosted.length) {
            if (rows.length >= 2) rows[1]!.push(...unhosted);
            else rows.push(unhosted);
          }
          if (!rows.length && editing) {
            rows.push([el('span', { class: 'bar-ed-empty-slot', textContent: t('Drop buttons here') })]);
          }
          toolsDeck = deck('tools', title, ...rows);
          toolsDeck.classList.add('deck-tools-custom');
        }
        (toolsDeck.querySelector(':scope > legend') ?? toolsDeck).append(this.#collapse);
        out.push(toolsDeck);
        continue;
      }

      // Panels, Chart, Alerts, Plus (only when subscribed), and Custom decks (`custom-1`, `custom-2`).
      if (!visible.length && !editing) continue;
      const plans = planDeckRows(d.id, visible);
      const isMixed = plans.length > 1 && plans.some(p => p.kind === 'seg') && plans.some(p => p.kind === 'items');
      const rows: HTMLElement[][] = [];

      for (const plan of plans) {
        if (plan.kind === 'seg') {
          const btns = plan.items.map(id => {
            const n = this.#liveNodeFor(id);
            return n ? this.#slotWrap(id, n) : null;
          }).filter((x): x is HTMLElement => x !== null);
          if (!btns.length) continue;
          const seg = d.id === 'panels' && !isMixed ? this.#toggles : el('div', { class: 'seg toggles' });
          const cols = isMixed ? btns.length : Math.max(1, Math.min(6, Math.ceil(btns.length / 2)));
          seg.style.setProperty('--panel-cols', String(cols));
          seg.replaceChildren(...btns);
          markSegGrid(seg, cols);
          rows.push([seg]);
        } else {
          const nodes = plan.items.map(id => {
            const n = this.#liveNodeFor(id);
            return n ? this.#slotWrap(id, n) : null;
          }).filter((x): x is HTMLElement => x !== null);
          if (d.id === 'chart' && !inCorner && plan === plans[plans.length - 1]) nodes.push(this.#range);
          if (nodes.length) rows.push(nodes);
        }
      }

      if (!rows.length && editing) {
        rows.push([el('span', { class: 'bar-ed-empty-slot', textContent: t('Drop buttons here') })]);
      }

      const box = deck(d.id, title, ...rows);
      if (isCustomDeckId(d.id)) box.classList.add('deck-custom');
      if (isMixed) box.classList.add('deck-mixed');
      out.push(box);
    }

    return out;
  }

  /** Sync the status bar's `Off bar` badge, collapsed deck indicators, and quiet suggestion dot (writes DOM only on change). */
  #syncBarStatus(): void {
    if (compactBar()) {
      this.#barButton.hidden = true;
      this.#offBarButton.hidden = true;
      return;
    }
    this.#syncCollapsedDecks();
    const avail = this.#availableBarIds();
    const active = this.#activeBarIds();
    const hiddenAvail = this.#barSpec.hidden.filter(id => avail.has(id));
    const activeHiddenCount = hiddenAvail.filter(id => active.has(id)).length;
    const notifyCaution = this.#isHiddenNotifyCaution();
    const suggestions = computeBarSuggestions(this.#barUsage.data, this.#barSpec, avail, active);
    const hasSuggest = suggestions.length > 0;
    const showBadge = activeHiddenCount > 0 || notifyCaution;
    const sig = `${hiddenAvail.join(',')}|${[...active].sort().join(',')}|${notifyCaution ? 1 : 0}|${hasSuggest ? 1 : 0}`;
    if (sig === this.#barStatusSig) return;
    this.#barStatusSig = sig;

    this.#barButton.toggleAttribute('data-suggest', hasSuggest);
    setTip(this.#barButton, hasSuggest
      ? t('Customize the top bar. The dot: there are local usage suggestions to review.')
      : t('Customize the top bar: reorder decks, hide unused buttons, create custom decks, or let an AI suggest a layout.'));

    this.#offBarButton.hidden = !showBadge;
    if (showBadge) {
      const count = Math.max(activeHiddenCount, notifyCaution ? 1 : 0);
      this.#offBarButton.textContent = t('Off bar: {n}', { n: count });
      this.#offBarButton.dataset.state = notifyCaution ? 'caution' : 'on';
      setTip(this.#offBarButton, notifyCaution
        ? t('Notify is hidden off the bar and needs attention. Click to inspect active controls off the bar.')
        : tn(count, '{n} active feature is hidden off the bar. Click to switch it, open its settings, or put it back.', '{n} active features are hidden off the bar. Click to switch them, open settings, or put them back.'));
    } else {
      delete this.#offBarButton.dataset.state;
    }

    if (this.#offBarPanel && openedPanel() === this.#offBarPanel) {
      this.#renderOffBarPanel();
    }
    if (this.#barEditing) this.#barEditor.refresh();
  }

  #openOffBar(): void {
    const anchor = this.#offBarButton.hidden ? this.#barButton : this.#offBarButton;
    const build = (tools: HTMLElement, body: HTMLElement): void => this.#fillOffBar(tools, body);
    this.#offBarPanel = togglePanel(anchor, {
      title: t('Controls off the bar'), width: 340, align: 'right',
      onClose: () => { this.#offBarPanel = null; },
    }, build);
  }

  #renderOffBarPanel(): void {
    this.#offBarPanel?.render((tools, body) => this.#fillOffBar(tools, body));
  }

  #fillOffBar(tools: HTMLElement, body: HTMLElement): void {
    buildOffBarPanel(tools, body, {
      spec: this.#barSpec,
      availableIds: this.#availableBarIds(),
      activeIds: this.#activeBarIds(),
      notifyCaution: this.#isHiddenNotifyCaution(),
      onToggle: id => { this.#toggleControlById(id, true); this.#syncBarStatus(); this.#renderOffBarPanel(); },
      onOpenSettings: (id, anchor) => { this.#openControlSettingsById(id, anchor, true); },
      onShowOnBar: id => {
        const latest = loadBarSpec();
        const next = showControl(latest, id);
        if (this.#measureSpecFit(next).overflow) {
          this.#offBarPanel?.close();
          const diff = diffBarSpecs(latest, next, this.#activeBarIds());
          this.#barEditor.open({ spec: next, diff, stale: false, warnings: [], ignoredCount: 0, source: 'paste' });
          return;
        }
        this.#barSpec = saveBarSpec(next);
        this.#arrange();
        this.#renderOffBarPanel();
      },
      onCustomize: () => { this.#offBarPanel?.close(); this.#barEditor.open(); },
    });
  }

  /** Toggle a feature by catalog id (used from the Off-the-bar panel and editor). */
  #toggleControlById(id: BarControlId, fromHidden = false): void {
    this.#barUsage.noteUse(id, fromHidden);
    if (id.startsWith('pane-')) {
      const key = id.slice(5) as keyof AppState['show'];
      this.store.set(showPatch(this.store.state, key));
      return;
    }
    switch (id) {
      case 'footprint': case 'trades': case 'liquidations': case 'liqLevels':
      case 'absorption': case 'traded': case 'tpo': case 'keyLevels': case 'vwap': case 'highlights':
        this.store.set(togglePatch(this.store.state, id));
        return;
      case 'scripts':
        this.store.set({ show: { ...this.store.state.show, script: !this.store.state.show.script } });
        return;
      case 'positions':
        this.#positions?.querySelector<HTMLButtonElement>('.led-btn')?.click();
        return;
      case 'skiron':
        this.#inner.skiron?.querySelector<HTMLButtonElement>('.led-btn')?.click();
        return;
      case 'sound':
        this.toggleSounds();
        return;
      case 'waves':
        this.toggleWaves();
        return;
    }
  }

  /** Open a control's settings panel by catalog id using its own stable button identity (`ui.ts` handles visible placement when detached). */
  #openControlSettingsById(id: BarControlId, _anchor?: HTMLElement, fromHidden = false): void {
    this.#barUsage.noteUse(id, fromHidden);
    switch (id) {
      case 'venues': if (this.#venuesButton) this.#openVenueMenu(this.#venuesButton, this.#venueList); return;
      case 'heatmap': this.#heatKey.click(); return;
      case 'scripts': this.onOpenScripts(this.#scriptsKey); return;
      case 'positions': this.#positions?.querySelector<HTMLButtonElement>('.split-cfg')?.click(); return;
      // Argus's clock is one button: its press opens all it says.
      case 'skiron': case 'argus': (this.#inner[id]?.querySelector<HTMLButtonElement>('.split-cfg') ?? this.#inner[id]?.querySelector<HTMLButtonElement>('button'))?.click(); return;
      case 'notify': this.#openNotify(this.#notifyBell); return;
      case 'highlights': this.#alertKeys.highlights.click(); return;
      case 'sound': this.#alertKeys.sound.click(); return;
      case 'waves': this.#alertKeys.waves.click(); return;
      case 'footprint': case 'trades': case 'liquidations': case 'liqLevels':
      case 'absorption': case 'traded': case 'tpo': case 'keyLevels': case 'vwap':
        this.#settingsKeys[id].click();
        return;
    }
  }

  /** Adapter for WebMCP browser agent tools (`src/app/agent/register.ts` & `tools.ts`). */
  barAgentApi(): {
    spec(): BarSpec;
    availableIds(): ReadonlySet<BarControlId>;
    activeIds(): ReadonlySet<BarControlId>;
    fit(): BarFitSnapshot;
    usageIfAllowed(): { activeDays: number; items: readonly { id: BarControlId; daysUsed: number; dwellMin: number; hiddenOpens: number; alwaysKeep?: boolean }[] } | null;
    propose(raw: unknown):
      | { status: 'shown'; fit: BarFitSnapshot; diff: BarDiffSummary; stale: boolean; warnings: readonly string[] }
      | { status: 'busy' }
      | { status: 'invalid'; reason: string };
  } {
    return {
      spec: () => this.#barSpec,
      availableIds: () => this.#availableBarIds(),
      activeIds: () => this.#activeBarIds(),
      fit: () => this.#barFitSnapshot(),
      usageIfAllowed: () => this.#shareUsageWithAgent ? usageSummaryForAi(this.#barUsage.data, this.#availableBarIds()) : null,
      propose: raw => {
        if (compactBar()) return { status: 'invalid', reason: 'compact-bar' };
        // Refuse busy/modal states before doing any validation work.
        if (this.#barEditing || document.querySelector('dialog[open]') !== null) return { status: 'busy' };
        const latest = loadBarSpec();
        this.#barSpec = latest;
        const parsed = parseProposedBarSpec(raw, latest);
        if (!parsed.ok) return { status: 'invalid', reason: parsed.reason };
        const diff = diffBarSpecs(latest, parsed.spec, this.#activeBarIds());
        const opened = this.#barEditor.open({ spec: parsed.spec, diff, stale: parsed.stale, warnings: parsed.warnings, ignoredCount: parsed.ignoredCount, source: 'agent' });
        if (opened === 'busy') return { status: 'busy' };
        return { status: 'shown', fit: this.#barFitSnapshot(), diff, stale: parsed.stale, warnings: parsed.warnings };
      },
    };
  }
}

/** The amounts at the ends of the Liquidations key (`Toolbar.#showLiqKey`), in the page's unit; full strength reaches what lies above too. */
function liqKeyEnds(shading: LaneShading, d: LiqScaleDrawn): { lo: string; hi: string; loS?: string; hiS?: string } {
  if (shading === 'local') return { lo: '2×', hi: '16×' };
  // Each moment: shares of each snapshot's largest, no amounts.
  if (d.moment) return { lo: '', hi: '' };
  const one = (u: { med: number; top: number }): { lo: string; hi: string } => {
    if (!(u.med > 0)) return { lo: '–', hi: '–' };
    if (shading === 'steps') { const at = stepAmounts(u.med); return { lo: amount(at[0]!), hi: `${amount(at[at.length - 1]!)}+` }; }
    return { lo: amount(u.med), hi: `${amount(u.top)}+` };
  };
  if (d.each && d.short) { const l = one(d), s = one(d.short); return l.lo === '–' && s.lo === '–' ? { lo: '', hi: '' } : { lo: l.lo, hi: l.hi, loS: s.lo, hiS: s.hi }; }
  return d.med > 0 ? one(d) : { lo: '', hi: '' };
}
/** The least amount drawn after Contrast (`drawnFrom`), on each side's scale under Each side; none under Each moment (no amounts). */
function liqDrawnFrom(shading: LaneShading, d: LiqScaleDrawn, lut: Uint8Array): { long: number | null; short: number | null } | null {
  if (d.moment) return null;
  const long = drawnFrom(shading, d, lut), short = d.each && d.short ? drawnFrom(shading, { ...d.short, floor: d.floor }, lut) : null;
  return long === null && short === null ? null : { long, short };
}
/** The Liquidations key's words: what is drawn, which strip is whose, what the shades stand for, and from where the map draws anything. */
function liqKeyTip(shading: LaneShading, d: LiqScaleDrawn, cut: { long: number | null; short: number | null } | null): string {
  const what = d.caption;
  const strips = d.compare ? t('Upper strip: +PnL traders hold at least twice as much. Middle: mixed. Lower: −PnL traders hold at least twice as much. The shade is both groups together.')
    : d.sides === 'longs' ? (d.takesAlone ? t('The longs\' take profits alone, above the price (they sell).') : t('The longs\' levels alone, below the price (they sell).'))
    : d.sides === 'shorts' ? (d.takesAlone ? t('The shorts\' take profits alone, below the price (they buy).') : t('The shorts\' levels alone, above the price (they buy).'))
    : d.takesAlone ? t('Upper strip: the longs\' take profits, above the price (they sell). Lower: the shorts\', below it (they buy).')
    : t('Upper strip: the longs\' levels, below the price (they sell). Lower: the shorts\', above it (they buy).');
  const s = d.short, each = d.each && !!s;
  const scale = shading === 'local' ? t('Local: a level lights from twice to sixteen times the levels around it.')
    : d.moment ? `${t('Each moment: every snapshot is drawn against its own largest level, at full strength; a shade is a share of that moment\'s largest, not an amount.')}${each ? ` ${t('Each side against its own largest.')}` : ''}`
    : shading === 'steps' ? (each
      ? t('Steps, each side on its own scale: each shade three times the amount of the one before, the longs\' from {ll} to {lh} and more, the shorts\' from {sl} to {sh} and more, per 0.03 % of price.', { ll: amount(stepAmounts(d.med)[0]!), lh: amount(stepAmounts(d.med).at(-1)!), sl: amount(stepAmounts(s!.med)[0]!), sh: amount(stepAmounts(s!.med).at(-1)!) })
      : t('Steps: each shade three times the amount of the one before, from {lo} to {hi} and more, per 0.03 % of price.', { lo: amount(stepAmounts(d.med)[0]!), hi: amount(stepAmounts(d.med).at(-1)!) }))
    : each ? t('Balanced, each side on its own scale, per 0.03 % of price: the longs\' median level {lm}, full strength from {lt}; the shorts\' median {sm}, full strength from {st}.', { lm: amount(d.med), lt: amount(d.top), sm: amount(s!.med), st: amount(s!.top) })
    : t('Balanced: the median level {med}, full strength from {top}, per 0.03 % of price.', { med: amount(d.med), top: amount(d.top) });
  // The dollar floor often sets both sides' least amount: then it is said once.
  const from = !cut ? '' : each && cut.long !== null && cut.short !== null && amount(cut.long) !== amount(cut.short) ? ` ${t('Drawn from {long} (longs) and {short} (shorts).', { long: amount(cut.long), short: amount(cut.short) })}`
    : cut.long !== null ? ` ${t('Drawn from {amount}.', { amount: amount(cut.long) })}` : '';
  const local = d.chosen === 'local' && shading !== 'local' ? ` ${t('Local needs the half-hourly history: on views over 120 days Balanced is drawn.')}` : '';
  const held = d.held ? ` ${t('Held: these amounts stay as you move the chart.')}` : '';
  const pooled = !d.pooled ? '' : d.moment ? ` ${t('+PnL and −PnL share each moment\'s largest: a shade is the same share in both.')}` : ` ${t('+PnL and −PnL share this scale: a shade is the same amount in both.')}`;
  return `${what}. ${strips} ${scale}${from}${local}${pooled}${held}`;
}
/** A look's name and the line said under it when chosen (`#liqLooks`). */
function lookName(id: LiqLookId): string {
  return id === 'steps' ? t('Size steps') : id === 'largest' ? t('Largest only') : id === 'standouts' ? t('Stand-outs') : id === 'longview' ? t('Quiet times too') : t('Standard');
}
function lookHint(id: LiqLookId): string {
  return id === 'steps' ? t('Six shades, each three times the last: read sizes off the key.')
    : id === 'largest' ? t('Only the very largest levels.')
    : id === 'standouts' ? t('Levels much larger than the ones around them.')
    : id === 'longview' ? t('Quiet times show as strongly as busy ones.')
    : t('Big levels stand out, small ones stay faint.');
}
/** The choices of Longs and shorts (`sideScale`) in words. */
function sideScaleName(v: LiqSideScale): string { return v === 'each' ? t('Own scales') : t('One scale'); }
/** A saved look's scaling and level style in words. */
function savedWords(l: LiqSavedLook): string {
  return [lookWords(l.shading).name, l.shading !== 'local' && l.across === 'moment' ? t('Each moment') : '', l.shading !== 'local' && l.sideScale === 'each' ? sideScaleName('each') : '',
    l.contrast ? `${t('Contrast')} ${l.contrast > 0 ? '+' : ''}${l.contrast}` : '', l.style ? styleWords(l.style).name : ''].filter(Boolean).join(' · ');
}
/** Sides' choices in words, and the line said under the chosen one. */
function sidesName(sides: LiqSides): string {
  return sides === 'longs' ? t('Longs') : sides === 'shorts' ? t('Shorts') : t('Both');
}
function sidesHint(sides: LiqSides): string {
  return sides === 'longs' ? t('The longs\' levels alone, scaled on their own.') : sides === 'shorts' ? t('The shorts\' levels alone, scaled on their own.') : t('Longs and shorts.');
}
/** The line said under the chosen kind and traders (`#buildLiqHeat`). */
function kindHint(kind: LiqCurve): string {
  return kind === 'stops' ? t('Where stop orders would trigger.') : kind === 'both' ? t('Liquidations and stops added up.') : kind === 'takes' ? t('Take profits alone: they close positions the other way.') : t('Where positions would be liquidated.');
}
function tradersHint(group: MapTraders, local: boolean): string {
  return group === 'compare' ? t('Coloured by the group that holds at least twice as much, or mixed.') : group === 'all' ? t('Every trader\'s levels.') : local ? t('One group\'s levels; under Local each group is weighed against its own neighbours.') : t('One group\'s levels, on the scale +PnL and −PnL share.');
}
