/**
 * The catalog of controls and decks in the desktop top bar (pure, no DOM).
 *
 * Placement lives apart from runtime feature state: hiding a control never switches its feature off,
 * and switching a feature or applying a saved layout never edits the bar arrangement. Each control has
 * a stable id, a factory home deck, and a visual shape class (`kind`) so custom decks keep one shape
 * per row across all four frames (editor, bevel, text mode, paper).
 */
import { t } from '../i18n.ts';
import { PLUS_NAME } from '../plus/name.ts';

export const BUILTIN_DECK_IDS = ['market', 'time', 'heat', 'panels', 'chart', 'alerts', 'plus', 'tools'] as const;
export type BuiltinDeckId = typeof BUILTIN_DECK_IDS[number];

export const CUSTOM_DECK_IDS = ['custom-1', 'custom-2'] as const;
export type CustomDeckId = typeof CUSTOM_DECK_IDS[number];
export type BarDeckId = BuiltinDeckId | CustomDeckId;

/** Visual shape class: custom decks group controls by shape, keeping one shape per row. */
export type ControlKind = 'select' | 'tf' | 'pane' | 'split' | 'tool';

export const BAR_CONTROL_IDS = [
  // Market deck
  'market-pair', 'scope', 'venues',
  // Time deck
  'tf-1m', 'tf-5m', 'tf-15m', 'tf-30m', 'tf-1h', 'tf-4h', 'tf-1d', 'chart-type',
  // Heatmap deck (atomic instrument)
  'heatmap',
  // Panels deck (latched pane toggles)
  'pane-cvd', 'pane-book', 'pane-profile', 'pane-depth', 'pane-oi', 'pane-sizes',
  'pane-ls', 'pane-stats', 'pane-volume', 'pane-delta', 'pane-lt', 'pane-funding',
  // Chart deck (split buttons: lamp + settings key)
  'footprint', 'trades', 'liquidations', 'liqLevels', 'absorption',
  'traded', 'tpo', 'keyLevels', 'vwap', 'scripts',
  // Alerts deck (split buttons + notify bell)
  'highlights', 'notify', 'sound', 'waves',
  // Plus deck (dedicated space for Plus chart layers & future Plus features); the last two are the $100 plan's (inner/feeds.ts)
  'positions', 'skiron', 'argus',
  // Tools deck (page actions; fold arrow stays pinned to the trailing Tools deck edge)
  'plus', 'guide', 'author', 'install', 'shot',
] as const;

export type BarControlId = typeof BAR_CONTROL_IDS[number];

export interface BarControlDef {
  readonly id: BarControlId;
  readonly homeDeck: BuiltinDeckId;
  readonly kind: ControlKind;
  /** Localized display label for UI surfaces (customizer, Off the bar drawer, suggestions). */
  label(): string;
  /** Cannot be hidden (always visible on the bar). */
  readonly pinned?: boolean;
  /** Allowed to move across decks (Panels, Chart, Alerts, and Custom decks). */
  readonly crossDeck?: boolean;
  /** Eligible for passive "Unused" hide suggestions after >= 14 active days. */
  readonly suggestHide?: boolean;
  /** Opens a dedicated settings panel from the "Off the bar" drawer. */
  readonly hasSettings?: boolean;
  /** Has an on/off toggle action when hidden from the bar. */
  readonly toggleable?: boolean;
}

export const BAR_CONTROLS: readonly BarControlDef[] = [
  // Market
  { id: 'market-pair', homeDeck: 'market', kind: 'select', label: () => t('Coin and market'), pinned: true },
  { id: 'scope', homeDeck: 'market', kind: 'select', label: () => t('Spot / Perp / Both') },
  { id: 'venues', homeDeck: 'market', kind: 'select', label: () => t('Venues'), hasSettings: true },
  // Time
  { id: 'tf-1m', homeDeck: 'time', kind: 'tf', label: () => '1m', suggestHide: true },
  { id: 'tf-5m', homeDeck: 'time', kind: 'tf', label: () => '5m', suggestHide: true },
  { id: 'tf-15m', homeDeck: 'time', kind: 'tf', label: () => '15m', suggestHide: true },
  { id: 'tf-30m', homeDeck: 'time', kind: 'tf', label: () => '30m', suggestHide: true },
  { id: 'tf-1h', homeDeck: 'time', kind: 'tf', label: () => '1h', suggestHide: true },
  { id: 'tf-4h', homeDeck: 'time', kind: 'tf', label: () => '4h', suggestHide: true },
  { id: 'tf-1d', homeDeck: 'time', kind: 'tf', label: () => '1d', suggestHide: true },
  { id: 'chart-type', homeDeck: 'time', kind: 'tf', label: () => t('Chart type'), pinned: true },
  // Heatmap
  { id: 'heatmap', homeDeck: 'heat', kind: 'select', label: () => t('Heatmap'), pinned: true, hasSettings: true },
  // Panels
  { id: 'pane-cvd', homeDeck: 'panels', kind: 'pane', label: () => t('Flow'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-book', homeDeck: 'panels', kind: 'pane', label: () => t('Book'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-profile', homeDeck: 'panels', kind: 'pane', label: () => t('Profile'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-depth', homeDeck: 'panels', kind: 'pane', label: () => t('Depth'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-oi', homeDeck: 'panels', kind: 'pane', label: () => 'OI', crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-sizes', homeDeck: 'panels', kind: 'pane', label: () => t('Flow history'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-ls', homeDeck: 'panels', kind: 'pane', label: () => t('L/S'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-stats', homeDeck: 'panels', kind: 'pane', label: () => t('Stats'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-volume', homeDeck: 'panels', kind: 'pane', label: () => t('Volume'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-delta', homeDeck: 'panels', kind: 'pane', label: () => t('Delta'), crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-lt', homeDeck: 'panels', kind: 'pane', label: () => 'LT', crossDeck: true, suggestHide: true, toggleable: true },
  { id: 'pane-funding', homeDeck: 'panels', kind: 'pane', label: () => t('Funding'), crossDeck: true, suggestHide: true, toggleable: true },
  // Chart
  { id: 'footprint', homeDeck: 'chart', kind: 'split', label: () => t('Footprint'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'trades', homeDeck: 'chart', kind: 'split', label: () => t('Trades'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'liquidations', homeDeck: 'chart', kind: 'split', label: () => t('Liquidations'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'liqLevels', homeDeck: 'chart', kind: 'split', label: () => t('Liq levels'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'absorption', homeDeck: 'chart', kind: 'split', label: () => t('Absorption'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'traded', homeDeck: 'chart', kind: 'split', label: () => t('Volume profile'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'tpo', homeDeck: 'chart', kind: 'split', label: () => t('TPO'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'keyLevels', homeDeck: 'chart', kind: 'split', label: () => t('Key levels'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'vwap', homeDeck: 'chart', kind: 'split', label: () => t('VWAP'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'scripts', homeDeck: 'chart', kind: 'split', label: () => t('Scripts'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  // Alerts
  { id: 'highlights', homeDeck: 'alerts', kind: 'split', label: () => t('Highlights'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'notify', homeDeck: 'alerts', kind: 'split', label: () => t('Notify'), crossDeck: true, hasSettings: true },
  { id: 'sound', homeDeck: 'alerts', kind: 'split', label: () => t('Sounds'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  { id: 'waves', homeDeck: 'alerts', kind: 'split', label: () => t('Waves'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  // Plus
  { id: 'positions', homeDeck: 'plus', kind: 'split', label: () => t('PnL positions'), crossDeck: true, suggestHide: true, hasSettings: true, toggleable: true },
  // The $100 plan's: on its members' bar alone, and named nowhere to anyone else (toolbar.ts `innerOffered`). Argus is read, not switched.
  { id: 'skiron', homeDeck: 'plus', kind: 'split', label: () => 'Skiron', crossDeck: true, hasSettings: true, toggleable: true },
  { id: 'argus', homeDeck: 'plus', kind: 'split', label: () => 'Argus', crossDeck: true, hasSettings: true },
  // Tools
  { id: 'plus', homeDeck: 'tools', kind: 'tool', label: () => 'Plus' },
  { id: 'guide', homeDeck: 'tools', kind: 'tool', label: () => t('Guide') },
  { id: 'author', homeDeck: 'tools', kind: 'tool', label: () => t('Author') },
  { id: 'install', homeDeck: 'tools', kind: 'tool', label: () => t('Install') },
  { id: 'shot', homeDeck: 'tools', kind: 'tool', label: () => t('Screenshot') },
];

export const CONTROL_BY_ID: ReadonlyMap<BarControlId, BarControlDef> = new Map(BAR_CONTROLS.map(c => [c.id, c]));

export function isControlId(id: unknown): id is BarControlId {
  return typeof id === 'string' && CONTROL_BY_ID.has(id as BarControlId);
}

export function isBuiltinDeckId(id: unknown): id is BuiltinDeckId {
  return typeof id === 'string' && (BUILTIN_DECK_IDS as readonly string[]).includes(id);
}

export function isCustomDeckId(id: unknown): id is CustomDeckId {
  return typeof id === 'string' && (CUSTOM_DECK_IDS as readonly string[]).includes(id);
}

export function isDeckId(id: unknown): id is BarDeckId {
  return isBuiltinDeckId(id) || isCustomDeckId(id);
}

/** Factory localized title of a built-in deck. */
export function builtinDeckTitle(id: BuiltinDeckId): string {
  switch (id) {
    case 'market': return t('Market');
    case 'time': return t('Time');
    case 'heat': return t('Heatmap');
    case 'panels': return t('Panels');
    case 'chart': return t('Chart');
    case 'alerts': return t('Alerts');
    case 'plus': return PLUS_NAME;
    case 'tools': return 'RTB FLOW';
  }
}

/** Whether `controlId` is allowed to sit in `deckId` under the visual-grammar and home-deck rules. */
export function canPlaceInDeck(controlId: BarControlId, deckId: BarDeckId): boolean {
  const def = CONTROL_BY_ID.get(controlId);
  if (!def) return false;
  if (def.homeDeck === deckId) return true;
  if (!def.crossDeck) return false;
  return deckId === 'panels' || deckId === 'chart' || deckId === 'alerts' || deckId === 'plus' || isCustomDeckId(deckId);
}

/** Map a timeframe string ('1m'..'1d') to its catalog control id. */
export function tfControlId(tf: string): BarControlId | null {
  const id = `tf-${tf}`;
  return isControlId(id) ? id : null;
}

/** Map a pane show key ('cvd'..'funding') to its catalog control id. */
export function paneControlId(pane: string): BarControlId | null {
  const id = `pane-${pane}`;
  return isControlId(id) ? id : null;
}
