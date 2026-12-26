/**
 * Nested-ShadowRoot Real-Component Mini LiquidityMapperFast preview engine for Design Studio.
 * Mounts an isolated candidate ShadowRoot inside `.ls-preview-host` so hovering/staging designs, themes,
 * component anatomy, or Waves updates ONLY the miniature without mutating the outer Studio or live cockpit.
 */
import { el } from './dom.ts';
import { t } from './i18n.ts';
import { venueLabel } from './venues.ts';
import { pixelRatio } from './pixel-ratio.ts';
import { resolveThemeId, themeKey, type Palette } from './theme.ts';
import {
  applyLookToElement,
  type FpsStyle, type LookElementState, type LookSettings, type LookSnapshot, type ResolvedLook,
} from './look.ts';
import type { ResolvedChrome, SurfaceMaterial } from './chrome-profile.ts';
import { GLASS_DEFAULTS, readGlass, type GlassSettings, type SurfaceLight } from './glass/surface.ts';
import { sameHand, type HandSettings } from './glass/hand.ts';
import { TIMEFRAMES } from '../shared/series.ts';
import { LED_H, LED_W, drawLed, ledSprites, type LedSprites } from './fps/led.ts';
import { StreamRing, drawStream } from './fps/stream.ts';
import { drawScope } from './fps/scope.ts';
import { SAMPLE_SCENE, createPreviewMap, previewRampCss } from './look-preview-map.ts';
import type { MiniBookRow, MiniFigures, MiniFlowRow, MiniLive } from './look-scene.ts';
import { createPreviewWaves, type PreviewGlassRect, type PreviewWaveSource } from './look-preview-waves.ts';
import type { StudioMini } from './look-view.ts';

/** `view`: the small picture of the other view that shows on the page, where there is one. */
export type PreviewMode = 'view' | 'app' | 'panel' | 'states';

export interface LookPreviewOptions {
  /** Shared rewritten production stylesheet bundle (reused from parent Design Studio). */
  sheets: CSSStyleSheet[] | null;
  /** Raw rewritten stylesheet text fallback when `adoptedStyleSheets` is unavailable (e.g. FakeDOM tests). */
  css: string;
  /** Shared CSS token reset snippet applied to candidate ShadowRoot `:host`. */
  tokenResetCss: string;
  /** Initial narrow/phone compact recomposition flag. */
  initialCompact?: boolean;
  /** The page's own chart and figures (look-live.ts), asked at once and every `LIVE_EVERY_MS`; null, or left out, shows the sample. */
  live?: () => MiniLive | null;
  /** Told once the page's own chart is on the miniature: until then it is a sample. */
  onLive?: () => void;
  /** Another view's picture of itself (look-view.ts), in the miniature's place in the mode `view`. */
  view?: StudioMini;
  /** Something that stands in the middle of its bottom bar (look-view.ts `StudioPart`). */
  foot?: HTMLElement;
}

export interface LookPreviewController {
  /** Outer host element mounted into Design Studio's right stage (contains nested ShadowRoot). */
  readonly host: HTMLElement;
  /** Apply candidate appearance strictly to the nested candidate scope without touching parent Studio or documentElement. */
  update(snapshot: LookSnapshot, material: SurfaceMaterial): void;
  /** Update pop-up glass settings (`glass/surface.ts`) for the miniature without redrawing the map. */
  setGlass(glass: GlassSettings, redraw?: boolean): void;
  /** The pointer's rings as set (`glass/hand.ts`); `show`: one runs from the top bar, so a choice is seen without going there. */
  setHand(hand: HandSettings, show?: boolean): void;
  /** Switch visible preview overlay mode (`app` default, `panel` floating settings, `states` open menu + 3x2 button matrix). */
  setMode(mode: PreviewMode): void;
  /** Show or hide a live simulated focus indicator on an authentic control in the active `app` or `panel` preview mode. */
  setFocusPreview(active: boolean): void;
  /** Temporarily surface the floating panel while previewing Pop-up glass in `app` mode so the effect shows immediately. */
  setGlassPreview(active: boolean): void;
  /** Last optical parameters (`SurfaceLight` from `lightOf`) applied by the miniature's glass renderer. */
  readonly glassLights: { readonly bar: SurfaceLight | null; readonly panel: SurfaceLight | null };
  /** Update responsive narrow/phone layout state & re-measure canvas if resized. */
  setCompact(compact: boolean): void;
  /** Sync language/direction attributes from `documentElement`. */
  syncDocumentMeta(docEl: HTMLElement): void;
  /** Notify resize (called ONLY on open and window resize, never during hover). */
  resize(): void;
  /** Cleanly cancel rAF loops, detach listeners, and release offscreen caches. */
  destroy(): void;
}

type MaterialAwareApplyLook = (
  target: HTMLElement,
  themeName: string,
  look: LookSettings,
  prev?: LookElementState,
  material?: SurfaceMaterial,
) => { palette: Palette; resolved: ResolvedLook; chrome: ResolvedChrome; state: LookElementState };

const applyLookWithMaterial: MaterialAwareApplyLook = applyLookToElement;

const MINI_HOST_POSITION_CSS = `
:host {
  position: relative !important;
  inset: auto !important;
  z-index: auto !important;
  display: block !important;
  width: 100% !important;
  height: 100% !important;
  overflow: hidden !important;
  pointer-events: auto !important;
  contain: layout style;
}
ls-scope.ls-scope.ls-mini-scope {
  position: relative !important;
  inset: auto !important;
  display: flex !important;
  flex-direction: column;
  width: 100% !important;
  height: 100% !important;
  overflow: hidden !important;
  background: var(--bg);
  color: var(--text);
  margin: 0;
  pointer-events: auto !important;
}
`;

/** The least time between two rings a moved slider shows (ms). */
const SHOW_HAND_MS = 320;

/** How often the miniature follows the page behind it: often enough to be the live chart, seldom enough that trying a look stays smooth. */
const LIVE_EVERY_MS = 2_000;
const FLOW_ROWS = 5, BOOK_ROWS = 6;

/** The figures beside the sample chart. */
const SAMPLE_FIGURES: MiniFigures = {
  symbol: 'BTCUSDT', coin: 'BTC', timeframe: '15m', connection: { text: t('Sample data'), live: false }, venues: '',
  ramp: { lo: '$50K', hi: '$4M' }, price: '78,422.7',
  book: {
    asks: [['78,480', '24.8', 78], ['78,470', '13.2', 42], ['78,460', '31.4', 91], ['78,450', '18.6', 56], ['78,440', '9.5', 34], ['78,430', '21.0', 64]].map(([price, size, width]) => ({ price, size, width }) as MiniBookRow),
    bids: [['78,420', '22.4', 68], ['78,410', '14.1', 46], ['78,400', '28.9', 85], ['78,390', '16.3', 52], ['78,380', '34.2', 94], ['78,370', '11.8', 38]].map(([price, size, width]) => ({ price, size, width }) as MiniBookRow),
    spread: '0.1bp',
  },
  depth: { bids: '$14.8M', asks: '$9.2M', top: { venue: venueLabel('binance'), share: '44%' } },
  flow: {
    buyShare: 0.62, net: '+$4.8M', rising: true, volume: '$84.2M',
    venues: ([['binance', 0.78, '+$2.4M'], ['coinbase', 0.56, '+$1.6M'], ['bybit', -0.34, '−$0.8M'], ['hyperliquid', 0.44, '+$1.1M'], ['okx', 0.24, '+$0.5M']] as const).map(([id, share, value]) => ({ label: venueLabel(id), share, value })),
    sizes: [{ label: '≥ $1M', share: 0.68, value: '+$2.9M' }, { label: '$100K–$1M', share: 0.38, value: '+$1.4M' }, { label: '$10K–$100K', share: -0.2, value: '−$0.4M' }, { label: '< $10K', share: 0.26, value: '+$0.9M' }],
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function drawPencilIcon(): Element {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'draw-glyph');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M4.5 19.5l4.5-1.2L19.5 7.8 16.2 4.5 5.7 15 4.5 19.5z');
  svg.append(path);
  return svg;
}

function swatchNode(colors: readonly string[]): HTMLElement {
  return el('span', { class: 'swatch' }, ...colors.map(c => { const dot = el('i'); dot.style.background = c; return dot; }));
}

function makeSplitKey(
  label: string,
  state: 'off' | 'on' | 'locked',
  note: '' | 'running' | 'error',
  extraClass = '',
): { wrap: HTMLElement; main: HTMLButtonElement; cfg: HTMLButtonElement } {
  const main = el('button', { type: 'button', class: 'led-btn', textContent: label, tabIndex: -1 });
  main.dataset.state = state;
  if (note) main.dataset.note = note;
  const cfg = el('button', { type: 'button', class: 'split-cfg', tabIndex: -1, ariaHidden: 'true' });
  const wrap = el('span', { class: extraClass ? `split ${extraClass}` : 'split' }, main, cfg);
  return { wrap, main, cfg };
}

export function createLookPreview(opts: LookPreviewOptions): LookPreviewController {
  const host = el('div', { class: 'ls-preview-host' });
  const localCss = `${opts.tokenResetCss}\n${MINI_HOST_POSITION_CSS}`;

  const candidateScope = document.createElement('ls-scope');
  candidateScope.className = 'ls-scope ls-mini-scope look-studio-mini';
  // Keep desktop cockpit CSS rules active inside the miniature even on phones; narrow recomposition uses `data-mini-compact`.
  candidateScope.dataset.layout = 'desktop';
  candidateScope.dataset.miniMode = 'app';
  candidateScope.dataset.miniFocus = '0';
  let currentCompact = Boolean(opts.initialCompact);
  candidateScope.dataset.miniCompact = currentCompact ? '1' : '0';

  if (typeof host.attachShadow === 'function') {
    const shadow = host.attachShadow({ mode: 'open' });
    if (
      opts.sheets
      && 'adoptedStyleSheets' in shadow
      && typeof CSSStyleSheet === 'function'
      && typeof CSSStyleSheet.prototype.replaceSync === 'function'
    ) {
      const miniSheet = new CSSStyleSheet();
      miniSheet.replaceSync(localCss);
      shadow.adoptedStyleSheets = [...opts.sheets, miniSheet];
    } else {
      const styleEl = document.createElement('style');
      styleEl.textContent = `${opts.css}\n${localCss}`;
      shadow.append(styleEl);
    }
    shadow.append(candidateScope);
  } else {
    host.append(candidateScope);
  }

  // ---- 1. Mini Cockpit Toolbar (authentic `.toolbar.cockpit` decks, decorative & non-tabbable) ----
  // The chart's timeframe, lit, after the two before it (before the first ones, the two after it).
  const tfExtra = [el('button', { type: 'button', textContent: '1m', tabIndex: -1, class: 'ls-mini-tf-extra' }), el('button', { type: 'button', textContent: '5m', tabIndex: -1, class: 'ls-mini-tf-extra' })];
  const tfOn = el('button', { type: 'button', textContent: '15m', tabIndex: -1, class: 'on' });
  const tfSeg = el('div', { class: 'seg plain' }, ...tfExtra, tfOn);
  const coinBtn = el('button', { type: 'button', class: 'coin-btn', textContent: 'BTC', tabIndex: -1 });
  const marketDeck = el('fieldset', { class: 'deck deck-market tb-time ls-mini-deck-market' },
    el('legend', { textContent: t('Market') }),
    el('div', { class: 'deck-row' },
      coinBtn,
      tfSeg,
    ),
  );

  const rampLo = el('i'), rampHi = el('i');
  const rampPill = el('div', { class: 'legend ls-mini-ramp' }, rampLo, rampHi);
  const heatDeck = el('fieldset', { class: 'deck deck-heat ls-mini-deck-heat' },
    el('legend', { textContent: t('Heatmap') }),
    el('div', { class: 'deck-row' },
      el('div', { class: 'scale ls-mini-scale' }, rampPill),
    ),
  );

  const footprintKey = makeSplitKey(t('Footprint'), 'off', '', 'ls-mini-key-extra');
  const liqKey = makeSplitKey(t('Liq levels'), 'on', '');
  const soundKey = makeSplitKey(t('Sound'), 'locked', '');
  const scriptsKey = makeSplitKey(t('Scripts'), 'on', 'error', 'ls-mini-key-extra');
  const chartDeck = el('fieldset', { class: 'deck deck-chart ls-mini-deck-chart' },
    el('legend', { textContent: t('Chart') }),
    el('div', { class: 'deck-row' },
      footprintKey.wrap,
      liqKey.wrap,
      soundKey.wrap,
      scriptsKey.wrap,
    ),
  );

  const foldBtn = el('button', { type: 'button', class: 'bar-collapse', tabIndex: -1, ariaHidden: 'true' });
  const toolsDeck = el('fieldset', { class: 'deck deck-tools ls-mini-deck-tools' },
    el('legend', { class: 'tools-legend' },
      el('span', { class: 'lmf-plate', textContent: 'RTB FLOW' }), // RTB: keep the fork's top-bar mark in the Studio preview.
      el('span', { class: 'tools-legend-rule', ariaHidden: 'true' }),
      foldBtn,
    ),
    el('div', { class: 'deck-row' },
      el('button', { type: 'button', class: 'guide-btn', textContent: t('Guide'), tabIndex: -1 }),
      el('button', { type: 'button', textContent: t('More'), tabIndex: -1 }),
    ),
  );

  const toolbar = el('div', { class: 'toolbar cockpit ls-mini-bar' }, marketDeck, heatDeck, chartDeck, toolsDeck);

  // ---- 2. 3-Column Workspace (Flow & Range | Deterministic Heatmap | Order Book) ----
  const splitBar = el('div', { class: 'range-split-bar' }, el('i', { class: 'buy' }), el('i', { class: 'sell' }));
  const buyLabel = el('span', { class: 'buy' }), sellLabel = el('span', { class: 'sell' });
  const flowSplit = el('div', { class: 'range-split ls-mini-flow-split' }, splitBar, el('div', { class: 'range-split-labels' }, buyLabel, sellLabel));

  /** The rows' bars, whose tips are where a large change of theirs starts its wave. */
  interface FlowRowParts { readonly root: HTMLElement; readonly label: HTMLElement; readonly bar: HTMLElement; readonly tip: HTMLElement; readonly total: HTMLElement; share: number; shown: boolean }
  const flowRow = (): FlowRowParts => {
    const tip = el('i'), bar = el('span', { class: 'bars' }, tip), label = el('span', { class: 'label' }), total = el('span', { class: 'total' });
    return { root: el('div', { class: 'range-signed ls-mini-signed' }, label, bar, total), label, bar, tip, total, share: 0, shown: true };
  };
  const venueRows = Array.from({ length: FLOW_ROWS }, flowRow), sizeRows = Array.from({ length: FLOW_ROWS }, flowRow);
  const shownRows = (): FlowRowParts[] => [...venueRows, ...sizeRows].filter(r => r.shown);
  const deltaValue = el('span', { class: 'value' }), volumeValue = el('span', { class: 'value' }), flowReadout = el('span', { class: 'readout ls-mini-readout' });
  const deltaStat = el('div', { class: 'range-stat buy ls-mini-stat' }, el('span', { class: 'label', textContent: t('Delta') }), deltaValue);
  const flowRangeSummary = el('div', { class: 'ls-mini-range-box' },
    el('div', { class: 'ls-mini-sec-k', textContent: t('Range') }),
    deltaStat,
    el('div', { class: 'range-stat ls-mini-stat' }, el('span', { class: 'label', textContent: t('Volume') }), volumeValue),
  );
  const venueBox = el('div', { class: 'ls-mini-flow-rows' }, el('div', { class: 'ls-mini-sec-k', textContent: t('By venue') }), ...venueRows.map(r => r.root));
  const sizeBox = el('div', { class: 'ls-mini-flow-rows ls-mini-flow-sizes' }, el('div', { class: 'ls-mini-sec-k', textContent: t('By size') }), ...sizeRows.map(r => r.root));

  const flowPane = el('section', { class: 'pane cvd ls-mini-flow' },
    el('div', { class: 'pane-head ls-mini-pane-head' },
      el('span', { class: 'grip', ariaHidden: 'true' }),
      el('strong', { class: 'ls-mini-pane-title', textContent: t('Flow') }),
      flowReadout,
    ),
    el('div', { class: 'ls-mini-flow-body' }, flowSplit, venueBox, sizeBox, flowRangeSummary),
  );

  const mapCanvas = el('canvas', { class: 'ls-mini-map-canvas' });
  const mapRenderer = createPreviewMap(mapCanvas);

  const selectBtn = el('button', { type: 'button', class: 'led-btn map-select', tabIndex: -1 },
    el('span', { class: 'select-glyph', ariaHidden: 'true' }),
    t('Select'),
  );
  selectBtn.dataset.state = 'on';
  const drawBtn = el('button', { type: 'button', class: 'led-btn map-draw', tabIndex: -1 },
    drawPencilIcon(),
    t('Draw'),
  );
  drawBtn.dataset.state = 'off';
  const recenterBtn = el('button', { type: 'button', class: 'map-recenter', textContent: t('Recenter'), tabIndex: -1 });
  const mapTools = el('div', { class: 'map-tools compact ls-mini-map-tools' }, selectBtn, drawBtn, recenterBtn);

  const hudSymbol = el('span', { class: 'ls-mini-hud-sym' }), hudTf = el('span', { class: 'ls-mini-hud-tf' });
  const mapHud = el('div', { class: 'ls-mini-hud' }, hudSymbol, el('span', { class: 'ls-mini-hud-dot', textContent: '·' }), hudTf);

  const mapPane = el('section', { class: 'pane heat ls-mini-map' }, mapCanvas, mapHud, mapTools);

  interface BookRowParts { readonly root: HTMLElement; readonly bar: HTMLElement; readonly price: HTMLElement; readonly size: HTMLElement }
  const bookRow = (side: 'ask' | 'bid'): BookRowParts => {
    const bar = el('span', { class: `ls-mini-book-bar ${side}` }), price = el('span', { class: 'ls-mini-book-px' }), size = el('span', { class: 'ls-mini-book-sz' });
    return { root: el('div', { class: `ls-mini-book-row ${side}` }, bar, price, size), bar, price, size };
  };
  const askRows = Array.from({ length: BOOK_ROWS }, () => bookRow('ask')), bidRows = Array.from({ length: BOOK_ROWS }, () => bookRow('bid'));
  const spreadPrice = el('span', { class: 'ls-mini-spread-px' }), spreadBp = el('span', { class: 'ls-mini-spread-bp' });

  const bookPane = el('section', { class: 'pane ladder ls-mini-book' },
    el('div', { class: 'pane-head ls-mini-pane-head' },
      el('span', { class: 'grip', ariaHidden: 'true' }),
      el('strong', { class: 'ls-mini-pane-title', textContent: t('Order Book') }),
    ),
    el('div', { class: 'ls-mini-book-body' },
      el('div', { class: 'ls-mini-book-side asks' }, ...askRows.map(r => r.root)),
      el('div', { class: 'ls-mini-book-spread' },
        spreadPrice,
        spreadBp,
      ),
      el('div', { class: 'ls-mini-book-side bids' }, ...bidRows.map(r => r.root)),
    ),
  );

  // ---- 3. Mode Overlays (absolutely positioned inside workspace — zero layout shift on mode switch) ----
  const cardPrice = el('div', { class: 'hc-line bold' }), cardBids = el('span', { class: 'hc-value' }), cardAsks = el('span', { class: 'hc-value' });
  const cardVenue = el('span', { class: 'hc-label' }), cardShare = el('span', { class: 'hc-value' });
  const hoverCard = el('div', { class: 'hovercard on ls-mini-hovercard' },
    cardPrice,
    el('div', { class: 'hc-line hc-row c-below' }, el('span', { class: 'hc-label', textContent: t('Bids') }), cardBids),
    el('div', { class: 'hc-line hc-row c-above' }, el('span', { class: 'hc-label', textContent: t('Asks') }), cardAsks),
    el('div', { class: 'hc-line hc-row rule ls-mini-hc-venue' }, cardVenue, cardShare),
  );

  const panelSwitchInput = el('input', { type: 'checkbox', checked: true, tabIndex: -1 });
  const panelSwitch = el('label', { class: 'switch' }, panelSwitchInput, el('i'));
  const panelSpotBtn = el('button', { type: 'button', textContent: t('Spot'), tabIndex: -1 });
  const panelSeg = el('div', { class: 'seg plain ls-mini-panel-seg' },
    el('button', { type: 'button', class: 'on', textContent: t('All'), tabIndex: -1 }),
    el('button', { type: 'button', textContent: t('Perp'), tabIndex: -1 }),
    panelSpotBtn,
  );
  const panelNum = el('input', { type: 'number', value: '78420', step: '10', readOnly: true, tabIndex: -1 });
  const panelRange = el('input', { type: 'range', min: '0', max: '100', value: '68', tabIndex: -1 });
  const floatingPanel = el('div', { class: 'panel ls-mini-panel', hidden: true },
    el('div', { class: 'panel-head' },
      el('h3', { textContent: t('Liq levels') }),
      el('span', { class: 'ls-mini-panel-tag', textContent: t('Inspector') }),
      el('button', { type: 'button', class: 'panel-x', tabIndex: -1, ariaHidden: 'true' }),
    ),
    el('div', { class: 'panel-body ls-mini-panel-body' },
      el('div', { class: 'ls-mini-insp-row' }, el('span', { textContent: t('Live levels') }), panelSwitch),
      el('div', { class: 'ls-mini-insp-row' }, el('span', { textContent: t('Mode') }), panelSeg),
      el('div', { class: 'ls-mini-insp-row' }, el('span', { textContent: t('Threshold') }), panelNum),
      el('div', { class: 'ls-mini-insp-row' }, el('span', { textContent: t('Intensity') }), panelRange),
    ),
  );

  const statesMenu = el('div', { class: 'menu ls-inline-menu ls-mini-menu' },
    el('div', { class: 'menu-heading', textContent: t('Overlays') }),
    el('button', { type: 'button', class: 'menu-item current', tabIndex: -1 },
      swatchNode(['#22e39e', '#58a6ff']),
      el('span', { class: 'label', textContent: t('Order book depth') }),
      el('span', { class: 'tick' }),
    ),
    el('button', { type: 'button', class: 'menu-item ls-sim-menu-hi', tabIndex: -1 },
      swatchNode(['#f0b429', '#c48aff']),
      el('span', { class: 'label', textContent: t('Volume profile') }),
      el('span', { class: 'tick' }),
    ),
    el('button', { type: 'button', class: 'menu-item plain', tabIndex: -1 },
      el('span', { class: 'label', textContent: t('Key levels') }),
      el('span', { class: 'tick' }),
    ),
    el('button', { type: 'button', class: 'menu-item plain ls-mini-menu-extra', tabIndex: -1 },
      el('span', { class: 'label', textContent: t('VWAP') }),
      el('span', { class: 'tick' }),
    ),
  );

  const ledRun = el('button', { type: 'button', class: 'led-btn', textContent: t('Trades'), tabIndex: -1 });
  ledRun.dataset.state = 'on';
  ledRun.dataset.note = 'running';
  const ledLock = el('button', { type: 'button', class: 'led-btn', textContent: t('Sound'), tabIndex: -1 });
  ledLock.dataset.state = 'locked';
  const ledErr = el('button', { type: 'button', class: 'led-btn', textContent: t('Scripts'), tabIndex: -1 });
  ledErr.dataset.state = 'on';
  ledErr.dataset.note = 'error';

  const statesCard = el('div', { class: 'ls-mini-card ls-mini-states-card' },
    el('div', { class: 'ls-mini-card-k', textContent: t('Button states') }),
    el('div', { class: 'ls-states-row' },
      el('button', { type: 'button', textContent: t('Idle'), tabIndex: -1 }),
      el('button', { type: 'button', class: 'ls-sim-hover', textContent: t('Hover'), tabIndex: -1 }),
      el('button', { type: 'button', class: 'ls-sim-active', textContent: t('Pressed'), tabIndex: -1 }),
      el('button', { type: 'button', class: 'on', textContent: t('Latched'), tabIndex: -1 }),
      el('button', { type: 'button', class: 'ls-sim-focus', textContent: t('Focused'), tabIndex: -1 }),
      el('button', { type: 'button', disabled: true, textContent: t('Disabled'), tabIndex: -1 }),
    ),
    el('div', { class: 'ls-mini-led-row' }, ledRun, ledLock, ledErr),
  );

  const statesOverlay = el('div', { class: 'ls-mini-states', hidden: true }, statesMenu, statesCard);
  const overlays = el('div', { class: 'ls-mini-overlays' }, hoverCard, floatingPanel, statesOverlay);

  const workspace = el('div', { class: 'ls-mini-workspace' }, flowPane, mapPane, bookPane, overlays);

  // ---- 4. Compact Horizontal Flow/Book Summary Strip (shown ONLY in narrow/phone compact mode) ----
  const compactSplitBar = el('div', { class: 'range-split-bar ls-mini-compact-bar' },
    el('i', { class: 'buy' }),
    el('i', { class: 'sell' }),
  );
  const stripNet = el('span', { class: 'ls-mini-compact-val buy' }), stripBids = el('span', { class: 'ls-mini-compact-val buy' }), stripAsks = el('span', { class: 'ls-mini-compact-val sell' });
  const compactStrip = el('div', { class: 'ls-mini-compact-strip' },
    el('div', { class: 'ls-mini-compact-flow' },
      el('span', { class: 'ls-mini-compact-k', textContent: t('Flow') }),
      compactSplitBar,
      stripNet,
    ),
    el('div', { class: 'ls-mini-compact-book' },
      el('span', { class: 'ls-mini-compact-k', textContent: t('Book') }),
      stripBids,
      el('span', { class: 'ls-mini-compact-sep', textContent: '/' }),
      stripAsks,
    ),
  );

  // ---- 5. Mini Statusbar with Live Animated 106x20 FPS Canvas ----
  const fpsCanvas = el('canvas', { class: 'ls-fps-canvas', width: LED_W, height: LED_H });
  const connItem = el('span', { class: 'status-item status-conn' });
  const venuesItem = el('span', { class: 'status-item status-venues ls-mini-venues' });

  const markCoin = el('span'), markPrice = el('span');

  // ---- The figures: the page's own, or the sample's (written only where they changed) ----
  let scene = SAMPLE_SCENE, figures: MiniFigures = SAMPLE_FIGURES;
  const say = (node: HTMLElement, words: string): void => { if (node.textContent !== words) node.textContent = words; };
  const show = (node: HTMLElement, on: boolean): void => { const want = on ? '' : 'none'; if (node.style.display !== want) node.style.display = want; };
  const turn = (node: HTMLElement, buy: boolean): void => { node.classList.toggle('buy', buy); node.classList.toggle('sell', !buy); };
  const writeFlow = (rows: readonly FlowRowParts[], from: readonly MiniFlowRow[]): void => rows.forEach((row, i) => {
    const r = from[i];
    row.shown = r !== undefined; show(row.root, row.shown);
    if (!r) { say(row.label, ''); say(row.total, ''); return; }
    row.share = r.share;
    say(row.label, r.label); say(row.total, r.value);
    row.tip.className = r.share >= 0 ? 'up' : 'down'; row.root.classList.toggle('less', r.share < 0);
    row.bar.style.setProperty('--v', `${(Math.abs(r.share) * 50).toFixed(1)}%`);
  });
  const writeBook = (rows: readonly BookRowParts[], from: readonly MiniBookRow[] | undefined): void => rows.forEach((row, i) => {
    const r = from?.[i];
    say(row.price, r?.price ?? ''); say(row.size, r?.size ?? ''); row.bar.style.setProperty('--w', `${r?.width ?? 0}%`);
  });
  const writeFigures = (f: MiniFigures): void => {
    const { flow, book, depth } = f, names = Object.keys(TIMEFRAMES), at = names.indexOf(f.timeframe), beside = at >= 2 ? [at - 2, at - 1] : at === 1 ? [0, 2] : [1, 2];
    say(coinBtn, f.coin); say(tfOn, f.timeframe); tfExtra.forEach((node, i) => say(node, names[beside[i]!] ?? ''));
    say(hudSymbol, f.symbol); say(hudTf, f.timeframe);
    say(rampLo, f.ramp?.lo ?? ''); say(rampHi, f.ramp?.hi ?? '');
    const buy = flow ? Math.round(flow.buyShare * 100) : 50, net = flow?.net ?? '–', up = flow?.rising ?? true;
    splitBar.style.setProperty('--share', `${buy}%`); compactSplitBar.style.setProperty('--share', `${buy}%`);
    say(buyLabel, flow ? `${buy}%` : '–'); say(sellLabel, flow ? `${100 - buy}%` : '–');
    say(flowReadout, net); say(deltaValue, net); say(volumeValue, flow?.volume ?? '–'); say(stripNet, net);
    turn(deltaStat, up); turn(stripNet, up);
    writeFlow(venueRows, flow?.venues ?? []); writeFlow(sizeRows, flow?.sizes ?? []);
    show(venueBox, !!flow?.venues.length); show(sizeBox, !!flow?.sizes.length);
    writeBook(askRows, book?.asks); writeBook(bidRows, book?.bids);
    say(spreadPrice, f.price); say(spreadBp, book?.spread ?? '');
    say(cardPrice, f.price); say(cardBids, depth?.bids ?? '–'); say(cardAsks, depth?.asks ?? '–');
    say(cardVenue, depth?.top?.venue ?? '–'); say(cardShare, depth?.top?.share ?? '');
    say(stripBids, depth?.bids ?? '–'); say(stripAsks, depth?.asks ?? '–');
    // Real figures wear the page's lamp; the sample says it is one, on every width.
    const sample = f === SAMPLE_FIGURES;
    connItem.classList.toggle('status-conn', !sample); connItem.classList.toggle('ls-mini-sample', sample);
    if (sample) delete connItem.dataset.state; else connItem.dataset.state = f.connection.live ? 'live' : 'down';
    say(connItem, f.connection.text);
    say(markCoin, f.coin); say(markPrice, f.price);
    say(venuesItem, f.venues); show(venuesItem, f.venues !== '');
  };
  writeFigures(figures);
  const markItem = el('span', { class: 'status-item status-mark ls-mini-mark' },
    markCoin,
    markPrice,
  );
  const statusbar = el('footer', { class: 'statusbar ls-mini-status' },
    el('div', { class: 'fps-meter ls-mini-fps' }, fpsCanvas),
    connItem,
    venuesItem,
    ...(opts.foot ? [opts.foot] : []),
    el('span', { class: 'spacer' }),
    markItem,
  );

  const waves = createPreviewWaves();
  waves.canvas.hidden = true;

  const shell = el('div', { class: 'look-studio ls-mini-shell ls-specimen', ariaHidden: 'true' },
    toolbar,
    workspace,
    compactStrip,
    statusbar,
    waves.canvas,
  );
  const view = opts.view ?? null;
  view?.root.classList.add('ls-mini-view');
  candidateScope.append(shell, ...(view ? [view.root] : []));

  // ---- State & Caches ----
  let destroyed = false;
  let currentMode: PreviewMode = 'app';
  let focusPreviewActive = false;
  let glassPreviewActive = false;
  let prevLookState: LookElementState | undefined;
  let lastSig = '';
  let lastThemeKey = '';
  let activeTheme = '';
  let activeMaterial: SurfaceMaterial = 'solid';
  let activeGlass: GlassSettings = { ...GLASS_DEFAULTS };
  let activePalette: Palette | null = null;
  let activeChrome: ResolvedChrome | null = null;
  let mapW = 0;
  let mapH = 0;
  let mapDpr = 1;
  let mapRevision = '';
  let shellW = 0;
  let shellH = 0;
  let cachedMapRect = { x: 155, y: 48, w: 480, h: 360 };
  let cachedGlassRects: PreviewGlassRect[] = [];
  let cachedFlowEnds: PreviewWaveSource[] = [];
  let glassRectsDirty = true;
  const reducedMotionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const isPanelShown = (): boolean => currentMode === 'panel' || (currentMode === 'app' && glassPreviewActive);

  // Live animated FPS meter (lazy 7-segment sprite allocation; null-context safe).
  const fpsCtx = typeof fpsCanvas.getContext === 'function' ? fpsCanvas.getContext('2d') : null;
  const fpsRing = new StreamRing();
  for (let i = 0; i < 16; i++) {
    fpsRing.push(16.55 + Math.sin(i * 0.7) * 0.45);
  }
  let fpsSprites: LedSprites | null = null;
  let activeFpsMode: FpsStyle = 'stream';
  let fpsRaf = 0;
  let fpsLast = 0;
  let fpsLastSeg = 0;
  let fpsRatio = 1;
  let fpsCeiling = 60;

  const ensureLedSprites = (): LedSprites | null => {
    if (fpsSprites) return fpsSprites;
    try { fpsSprites = ledSprites(fpsRatio); } catch { fpsSprites = null; }
    return fpsSprites;
  };

  const sizeFpsCanvas = (): void => {
    const nextRatio = Math.max(1, Math.min(4, pixelRatio()));
    const nextW = Math.round(LED_W * nextRatio);
    const nextH = Math.round(LED_H * nextRatio);
    if (nextRatio === fpsRatio && fpsCanvas.width === nextW && fpsCanvas.height === nextH) return;
    fpsRatio = nextRatio;
    fpsCanvas.width = nextW;
    fpsCanvas.height = nextH;
    fpsSprites = null;
    fpsLastSeg = 0;
  };

  const relRect = (node: HTMLElement, origin: { left: number; top: number }): { x: number; y: number; w: number; h: number } | null => {
    if (node.hidden) return null;
    const r = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
  };

  /** The other view's glass: its bar, the foot they share, and its pop-up over its chart. */
  const measureViewGlass = (mini: StudioMini): void => {
    const box = mini.root.getBoundingClientRect(), { bar, panel, map } = mini.glass, at = relRect(map, box), bars = [relRect(bar, box), relRect(statusbar, box)], p = relRect(panel, box);
    shellW = Math.round(box.width); shellH = Math.round(box.height);
    if (at) cachedMapRect = at;
    cachedFlowEnds = [];
    cachedGlassRects = [...bars.flatMap(b => (b ? [{ ...b, kind: 'bar' as const, radius: 0 }] : [])), ...(p ? [{ ...p, kind: 'panel' as const, radius: 6 }] : [])];
  };

  const measureGlassGeometry = (): void => {
    glassRectsDirty = false;
    if (view && currentMode === 'view') { measureViewGlass(view); return; }
    const rootRect = typeof shell.getBoundingClientRect === 'function' ? shell.getBoundingClientRect() : null;
    if (rootRect && rootRect.width >= 40 && rootRect.height >= 40) {
      shellW = Math.round(rootRect.width);
      shellH = Math.round(rootRect.height);
      const mapBox = relRect(mapPane, rootRect);
      if (mapBox) cachedMapRect = mapBox;
      cachedFlowEnds = [];
      const endOf = (node: HTMLElement, along: number, buy: boolean): void => {
        const b = relRect(node, rootRect);
        if (b && b.y + b.h <= shellH) cachedFlowEnds.push({ x: b.x + b.w * along, y: b.y + b.h / 2, buy });
      };
      if (currentCompact) endOf(compactSplitBar, figures.flow?.buyShare ?? 0.5, figures.flow?.rising ?? true);
      else for (const { bar, share } of shownRows()) endOf(bar, 0.5 + share / 2, share >= 0);
      const rects: PreviewGlassRect[] = [];
      const barBox = relRect(toolbar, rootRect);
      if (barBox) rects.push({ ...barBox, kind: 'bar', radius: 0 });
      const statusBox = relRect(statusbar, rootRect);
      if (statusBox) rects.push({ ...statusBox, kind: 'bar', radius: 0 });
      if (!currentCompact && mapBox) {
        rects.push({ x: mapBox.x - 1, y: mapBox.y, w: 2, h: mapBox.h, kind: 'wall', radius: 0 });
        rects.push({ x: mapBox.x + mapBox.w - 1, y: mapBox.y, w: 2, h: mapBox.h, kind: 'wall', radius: 0 });
      }
      const panelShown = isPanelShown();
      if (panelShown) {
        const panelBox = relRect(floatingPanel, rootRect);
        if (panelBox) rects.push({ ...panelBox, kind: 'panel', radius: 6 });
      } else if (currentMode === 'states') {
        const menuBox = relRect(statesMenu, rootRect);
        if (menuBox) rects.push({ ...menuBox, kind: 'panel', radius: 6 });
        const cardBox = relRect(statesCard, rootRect);
        if (cardBox) rects.push({ ...cardBox, kind: 'panel', radius: 6 });
      }
      cachedGlassRects = rects;
      return;
    }
    // Headless / FakeDOM fallback geometry so tests verify Glass waves rendering cleanly.
    shellW = currentCompact ? 340 : 768;
    shellH = currentCompact ? 196 : 450;
    const barH = currentCompact ? 30 : 48;
    const footH = currentCompact ? 24 : 28;
    const mapX = currentCompact ? 0 : 155;
    const mapWidth = currentCompact ? shellW : Math.max(120, shellW - 290);
    const mapHeight = Math.max(60, shellH - barH - footH - (currentCompact ? 22 : 0));
    cachedMapRect = { x: mapX, y: barH, w: mapWidth, h: mapHeight };
    cachedFlowEnds = currentCompact ? [] : shownRows().map(({ share }, i) => ({ x: 96 + share * 18, y: barH + 60 + i * 18, buy: share >= 0 }));
    const fallbackRects: PreviewGlassRect[] = [
      { x: 0, y: 0, w: shellW, h: barH, kind: 'bar', radius: 0 },
      { x: 0, y: shellH - footH, w: shellW, h: footH, kind: 'bar', radius: 0 },
    ];
    if (!currentCompact) {
      fallbackRects.push(
        { x: mapX - 1, y: barH, w: 2, h: mapHeight, kind: 'wall', radius: 0 },
        { x: mapX + mapWidth - 1, y: barH, w: 2, h: mapHeight, kind: 'wall', radius: 0 },
      );
    }
    if (isPanelShown()) {
      fallbackRects.push({ x: mapX + Math.round((mapWidth - 240) / 2), y: barH + 8, w: 240, h: 184, kind: 'panel', radius: 6 });
    } else if (currentMode === 'states') {
      fallbackRects.push(
        { x: mapX + 12, y: barH + 24, w: 162, h: 122, kind: 'panel', radius: 6 },
        { x: mapX + 184, y: barH + 24, w: 264, h: 136, kind: 'panel', radius: 6 },
      );
    }
    cachedGlassRects = fallbackRects;
  };

  const drawWavesFrame = (now?: number): void => {
    if (destroyed || activeMaterial !== 'glass' || !activePalette || !activeChrome) return;
    if (glassRectsDirty || shellW === 0 || shellH === 0) measureGlassGeometry();
    const ts = typeof now === 'number' && Number.isFinite(now) ? now : (typeof performance !== 'undefined' ? performance.now() : 0);
    waves.draw({
      now: ts,
      width: shellW,
      height: shellH,
      dpr: mapDpr,
      mapRect: cachedMapRect,
      rects: cachedGlassRects,
      palette: activePalette,
      chrome: activeChrome,
      reducedMotion: Boolean(reducedMotionQuery?.matches),
      flowEnds: cachedFlowEnds,
      scene,
      glass: activeGlass,
      ...(view && currentMode === 'view'
        ? { mapCanvas: view.glass.map, mapRevision: `view|${lastThemeKey}|${cachedMapRect.w}|${cachedMapRect.h}` }
        : { mapCanvas, mapRevision }),
    });
    const fc = String(waves.frameCount);
    if (waves.canvas.dataset.frames !== fc) waves.canvas.dataset.frames = fc;
    if (waves.canvas.dataset.glassKind !== activeGlass.kind) waves.canvas.dataset.glassKind = activeGlass.kind;
  };

  // The pointer over the miniature's bars, splitters and pop-ups leaves a wake, and a press a ring, as on the page's glass; its chart takes none.
  const handOn = (e: PointerEvent): { x: number; y: number } | null => {
    if (destroyed || activeMaterial !== 'glass' || reducedMotionQuery?.matches) return null;
    const r = (view && currentMode === 'view' ? view.root : shell).getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return cachedGlassRects.some(g => x >= g.x - 2 && x <= g.x + g.w + 2 && y >= g.y && y <= g.y + g.h) ? { x, y } : null;
  };
  host.onpointermove = e => {
    const at = handOn(e);
    if (!at || e.pointerType === 'touch') waves.hand.lift(); else waves.hand.move(at.x, at.y, performance.now());
  };
  host.onpointerleave = () => { waves.hand.lift(); };
  host.onpointerdown = e => { const at = handOn(e); if (at) waves.hand.press(at.x, at.y, performance.now()); };
  let handShownAt = -Infinity;
  const setHand = (next: HandSettings, show = false): void => {
    if (destroyed) return;
    if (!sameHand(next, waves.hand.settings)) waves.hand.settings = next;
    const now = performance.now(), bar = cachedGlassRects.find(g => g.kind === 'bar');
    if (!show || !bar || activeMaterial !== 'glass' || reducedMotionQuery?.matches || now - handShownAt < SHOW_HAND_MS) return;
    handShownAt = now;
    waves.hand.press(bar.x + bar.w * 0.62, bar.y + bar.h / 2, now);
  };

  if (fpsCtx) {
    sizeFpsCanvas();
    const tickFps = (now: number): void => {
      if (destroyed || !fpsCtx) return;
      if (fpsLast > 0) {
        const dt = now - fpsLast;
        if (dt > 0.5 && dt < 250) {
          fpsRing.push(dt);
          const rate = 1000 / dt;
          if (rate > fpsCeiling * 1.1) {
            fpsCeiling = Math.min(480, Math.round(rate / 12) * 12 || 60);
          }
        }
      }
      fpsLast = now;
      if (activeFpsMode === 'stream') {
        drawStream(fpsCtx, fpsRatio, { ring: fpsRing, hz: fpsCeiling, fpsFallback: 60, lamp: 'green' });
      } else if (activeFpsMode === 'scope') {
        drawScope(fpsCtx, fpsRatio, { ring: fpsRing, hz: fpsCeiling, fpsFallback: 60, lamp: 'green' });
      } else if (fpsLastSeg === 0 || now - fpsLastSeg >= 250) {
        const sprites = ensureLedSprites();
        if (sprites) {
          fpsLastSeg = now;
          drawLed(fpsCtx, sprites, { text: String(fpsRing.liveFps ?? 60), tone: 'green', lamp: 'green', level: 0.1 });
        }
      }
      if (activeMaterial === 'glass' && !reducedMotionQuery?.matches) {
        drawWavesFrame(now);
      }
      fpsRaf = requestAnimationFrame(tickFps);
    };
    fpsRaf = requestAnimationFrame(tickFps);
  }

  const syncMapStats = (): void => {
    const d = String(mapRenderer.drawCount);
    const b = String(mapRenderer.blitCount);
    if (mapCanvas.dataset.draws !== d) mapCanvas.dataset.draws = d;
    if (mapCanvas.dataset.blits !== b) mapCanvas.dataset.blits = b;
  };

  const renderMap = (): void => {
    if (destroyed || !activeTheme) return;
    const w = mapW > 0 ? mapW : (currentCompact ? 340 : 480);
    const h = mapH > 0 ? mapH : (currentCompact ? 116 : 360);
    mapRenderer.render(activeTheme, w, h, mapDpr);
    mapRevision = `${lastThemeKey}|${w}|${h}|${mapDpr}|${scene.version}`;
    syncMapStats();
  };

  const measureAndRender = (): void => {
    if (destroyed) return;
    if (fpsCtx) sizeFpsCanvas();
    const cw = Math.round(mapPane.clientWidth || 0);
    const ch = Math.round(mapPane.clientHeight || 0);
    const nextW = cw >= 20 ? cw : (currentCompact ? 340 : 480);
    const nextH = ch >= 20 ? ch : (currentCompact ? 116 : 360);
    const nextDpr = Math.min(2, Math.max(1, pixelRatio()));
    glassRectsDirty = true;
    if (nextW === mapW && nextH === mapH && nextDpr === mapDpr) {
      if (activeMaterial === 'glass') drawWavesFrame();
      return;
    }
    mapW = nextW;
    mapH = nextH;
    mapDpr = nextDpr;
    renderMap();
    if (activeMaterial === 'glass') drawWavesFrame();
  };

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      if (!destroyed) measureAndRender();
    });
    ro.observe(mapPane);
    if (view) for (const part of [view.glass.bar, view.glass.panel]) ro.observe(part);
  }

  // The page behind goes on, and the miniature with it; a hidden page's stands still, and one that has nothing to give keeps the last there was.
  const follow = (first = false): void => {
    if (destroyed || (!first && document.hidden)) return;
    const next = opts.live?.() ?? null;
    if (!next) return;
    if (figures === SAMPLE_FIGURES) opts.onLive?.();
    scene = next.scene; figures = next.figures;
    mapRenderer.setScene(scene);
    writeFigures(figures);
    glassRectsDirty = true;
    renderMap();
  };
  follow(true);
  const followTimer = opts.live ? window.setInterval(follow, LIVE_EVERY_MS) : 0;

  const update = (snapshot: LookSnapshot, material: SurfaceMaterial): void => {
    if (destroyed) return;
    const resolvedThemeId = resolveThemeId(snapshot.theme);
    const tKey = themeKey(resolvedThemeId);
    const sig = `${tKey}|${snapshot.look.design}|${snapshot.look.led}|${snapshot.look.ledGlow}|${snapshot.look.focus}|${snapshot.look.cap}|${snapshot.look.finish}|${snapshot.look.fps}|${snapshot.look.backlight}|${material}`;
    if (sig === lastSig) return;
    lastSig = sig;
    activeTheme = snapshot.theme;

    const applied = applyLookWithMaterial(candidateScope, snapshot.theme, snapshot.look, prevLookState, material);
    prevLookState = applied.state;
    activePalette = applied.palette;
    activeChrome = applied.chrome;

    if (activeFpsMode !== applied.resolved.fps) {
      activeFpsMode = applied.resolved.fps;
      fpsLastSeg = 0;
    }

    if (view) { view.wear(applied.palette); glassRectsDirty = true; }

    // Palette-only chart & ramp repaint gate: Design, LED, glow, finish, focus, cap, Waves, Pop-up glass, backlight never redraw the map!
    // Paint the map BEFORE drawing Waves so frosted panels always sample the current theme's map on Frame 0 (including reduced motion).
    if (tKey !== lastThemeKey) {
      lastThemeKey = tKey;
      rampPill.style.background = previewRampCss(applied.palette.dark);
      if (mapW === 0 || mapH === 0) {
        mapW = Math.round(mapPane.clientWidth || 0) || (currentCompact ? 340 : 480);
        mapH = Math.round(mapPane.clientHeight || 0) || (currentCompact ? 116 : 360);
        mapDpr = Math.min(2, Math.max(1, pixelRatio()));
      }
      renderMap();
    }

    if (material === 'glass') {
      if (candidateScope.dataset.lsGlass !== '1') candidateScope.dataset.lsGlass = '1';
      if (activeMaterial !== 'glass') {
        activeMaterial = 'glass';
        waves.canvas.hidden = false;
        waves.resetClock();
        glassRectsDirty = true;
      }
      drawWavesFrame();
    } else {
      if ('lsGlass' in candidateScope.dataset) delete candidateScope.dataset.lsGlass;
      if (activeMaterial !== 'solid') {
        activeMaterial = 'solid';
        waves.clear();
        waves.canvas.hidden = true;
      }
    }
  };

  const setGlass = (glass: GlassSettings, redraw = true): void => {
    if (destroyed) return;
    const next = readGlass(glass);
    if (
      next.kind === activeGlass.kind
      && next.rim === activeGlass.rim
      && next.calm === activeGlass.calm
      && next.frost === activeGlass.frost
      && next.split === activeGlass.split
    ) return;
    activeGlass = next;
    if (redraw && activeMaterial === 'glass') drawWavesFrame();
  };

  const syncOverlayVisibility = (): void => {
    const panelShown = isPanelShown();
    liqKey.cfg.classList.toggle('open', panelShown);
    hoverCard.hidden = currentMode !== 'app' || panelShown;
    floatingPanel.hidden = !panelShown;
    statesOverlay.hidden = currentMode !== 'states';
  };

  const syncFocusTarget = (): void => {
    const panelShown = isPanelShown();
    const showApp = focusPreviewActive && currentMode === 'app' && !panelShown;
    const showPanelNum = focusPreviewActive && panelShown && !currentCompact;
    const showPanelSeg = focusPreviewActive && panelShown && currentCompact;
    if (liqKey.main.classList.contains('ls-sim-focus') !== showApp) liqKey.main.classList.toggle('ls-sim-focus', showApp);
    if (panelNum.classList.contains('ls-sim-focus') !== showPanelNum) panelNum.classList.toggle('ls-sim-focus', showPanelNum);
    if (panelSpotBtn.classList.contains('ls-sim-focus') !== showPanelSeg) panelSpotBtn.classList.toggle('ls-sim-focus', showPanelSeg);
    view?.focus(focusPreviewActive && currentMode === 'view');
    const attr = focusPreviewActive ? '1' : '0';
    if (candidateScope.dataset.miniFocus !== attr) candidateScope.dataset.miniFocus = attr;
  };

  /** The live miniature is always the full bar's arrangement, made narrow by its own rules; another view's is made of that view's parts, so it has the page's. */
  const syncArrangement = (): void => {
    if (!view) return;
    const page = document.documentElement.dataset, other = currentMode === 'view';
    candidateScope.dataset.layout = other && page.layout ? page.layout : 'desktop';
    if (other && page.bar) candidateScope.dataset.bar = page.bar;
    else delete candidateScope.dataset.bar;
  };

  const setMode = (mode: PreviewMode): void => {
    if (destroyed || mode === currentMode || (mode === 'view' && !view)) return;
    currentMode = mode;
    candidateScope.dataset.miniMode = mode;
    syncArrangement();
    // The foot, with the meter and the page's connection, stays under both views on the page, so it does here.
    (mode === 'view' && view ? view.root : shell).append(statusbar, waves.canvas);
    syncOverlayVisibility();
    syncFocusTarget();
    glassRectsDirty = true;
    if (activeMaterial === 'glass') drawWavesFrame();
  };

  const setFocusPreview = (active: boolean): void => {
    if (destroyed) return;
    const next = Boolean(active);
    if (next === focusPreviewActive) return;
    focusPreviewActive = next;
    syncFocusTarget();
  };

  const setGlassPreview = (active: boolean): void => {
    if (destroyed) return;
    const next = Boolean(active);
    if (next === glassPreviewActive) return;
    glassPreviewActive = next;
    syncOverlayVisibility();
    syncFocusTarget();
    glassRectsDirty = true;
    if (activeMaterial === 'glass') drawWavesFrame();
  };

  const setCompact = (compact: boolean): void => {
    if (destroyed) return;
    const next = Boolean(compact);
    if (next === currentCompact) return;
    currentCompact = next;
    candidateScope.dataset.miniCompact = next ? '1' : '0';
    syncFocusTarget();
    measureAndRender();
  };

  const syncDocumentMeta = (docEl: HTMLElement): void => {
    if (destroyed) return;
    if (docEl.lang) candidateScope.lang = docEl.lang;
    else candidateScope.removeAttribute('lang');
    if (docEl.dir) candidateScope.dir = docEl.dir;
    else candidateScope.removeAttribute('dir');
    syncArrangement();
  };

  const resize = (): void => {
    if (!destroyed) measureAndRender();
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    if (followTimer) window.clearInterval(followTimer);
    if (fpsRaf) {
      cancelAnimationFrame(fpsRaf);
      fpsRaf = 0;
    }
    ro?.disconnect();
    ro = null;
    view?.destroy();
    fpsSprites = null;
    waves.clear();
    mapRenderer.clearCache();
    host.remove();
  };

  return {
    host,
    update,
    setGlass,
    setMode,
    setFocusPreview,
    setGlassPreview,
    get glassLights() { return { bar: waves.lastBarLight, panel: waves.lastPanelLight }; },
    setHand,
    setCompact,
    syncDocumentMeta,
    resize,
    destroy,
  };
}
