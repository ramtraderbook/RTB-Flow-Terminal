import { t } from './i18n.ts';
import type { AppState } from './store.ts';
import type { Side } from './layouts/dock-model.ts';
import { liqLevelsUrl } from './liq-url.ts';
import { SCOPE_OPTIONS } from './scope.ts';

/**
 * Keyboard shortcuts: one table, matched by one listener (main.ts). A key does nothing while typing in a field, while a dialog is open (the
 * coin picker, the screenshot editor) or with Ctrl, Alt or Meta held (so the browser's own shortcuts and AltGr characters pass through).
 * 1 to 7 are matched by their place on the keyboard (`code`), so they are the same keys on every layout; everything else by what it types, or
 * by its place where the keyboard types another script (Cyrillic, Greek, Korean: the F key is F there too).
 *
 * The keys are the page's own until a person changes one (keys-panel.ts). What they chose is kept apart from the table (`Chosen`, kept by
 * keys.ts), and the keys in force are worked out from both each time (`workOut`), so an action nobody touched has its own key whenever that
 * key is free.
 */

/** The features a letter switches on or off, each one the switch of its lamp button. */
export type Feature = 'footprint' | 'trades' | 'liquidations' | 'liqLevels' | 'absorption' | 'traded' | 'tpo' | 'keyLevels' | 'vwap' | 'highlights';
export type ShortcutAction =
  | { kind: 'timeframe'; tf: string }
  | { kind: 'recenter' }
  | { kind: 'now' }
  | { kind: 'column'; side: Side }
  | { kind: 'zoom'; dir: 1 | -1 }
  | { kind: 'toggle'; feature: Feature }
  | { kind: 'fold' }
  | { kind: 'range' }
  | { kind: 'draw' }
  | { kind: 'goto' }
  | { kind: 'maximize' }
  | { kind: 'screenshot' }
  | { kind: 'menu' }
  | { kind: 'list' }
  | { kind: 'show'; key: keyof AppState['show'] }
  | { kind: 'step'; dir: 1 | -1 }
  | { kind: 'scope' }
  | { kind: 'sounds' }
  | { kind: 'waves' }
  | { kind: 'shade' }
  | { kind: 'coin' }
  | { kind: 'view' };

export type ShortcutGroup = 'timeframe' | 'chart' | 'show' | 'tools' | 'panels' | 'more';
/**
 * A key by one name, the same in the table, on the list's caps and in what is kept: the character it types, in lower case (`f`, `+`, `[`,
 * `8`), or `home`, `end`, `contextmenu` and `shift+f10`. `pressNames` gives the names of a press.
 */
export type KeyName = string;
export interface Shortcut {
  /** What a changed key is kept under, and what a button says to have its key in its tooltip (tip.ts): never renamed. */
  id: string;
  group: ShortcutGroup;
  /** What it does, in the list. */
  label: string;
  /** Its name in a sentence ("Press a key for Maximize."), where the label is a sentence itself. */
  name?: string;
  /** The key it has, which a person may change: null for none. Left out where its keys are fixed. */
  key?: KeyName | null;
  /** Keys that are its own whatever a person chooses, so the list, the timeframes and the way back to now are always where they were. */
  fixed?: readonly KeyName[];
  action: ShortcutAction;
  /** Whether holding the key repeats it (zoom); a switch flipping back and forth while held would not help anyone. */
  repeat?: boolean;
}

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
const toggle = (key: KeyName, label: string, feature: Feature): Shortcut => ({ id: feature, group: 'show', label, key, action: { kind: 'toggle', feature } });
/** An action without a key of its own, for a person to give it one: a key everyone had at once would be a stray press that changes the page. */
const more = (id: string, label: string, action: ShortcutAction): Shortcut => ({ id, group: 'more', label, key: null, action });
/** The panes' switches, as the Panels deck names and orders them (toolbar.ts `PANE_TOGGLES`, held equal by tests/shortcuts.test.mts). */
const PANES: readonly (readonly [keyof AppState['show'], string])[] = [['cvd', t('Flow')], ['book', t('Book')], ['profile', t('Profile')], ['depth', t('Depth')], ['oi', 'OI'], ['sizes', t('Flow history')], ['ls', t('L/S')], ['stats', t('Stats')], ['volume', t('Volume')], ['delta', t('Delta')], ['lt', 'LT'], ['funding', t('Funding')]];

export const SHORTCUTS: readonly Shortcut[] = [
  ...TIMEFRAMES.map((tf, i): Shortcut => ({ id: `tf-${tf}`, group: 'timeframe', label: tf, fixed: [String(i + 1)], action: { kind: 'timeframe', tf } })),
  { id: 'recenter', group: 'chart', label: t('Recenter'), key: 'r', fixed: ['home'], action: { kind: 'recenter' } },
  { id: 'now', group: 'chart', label: t('Back to live'), fixed: ['end'], action: { kind: 'now' } },
  { id: 'zoom-in', group: 'chart', label: t('Zoom time in'), key: '+', action: { kind: 'zoom', dir: 1 }, repeat: true },
  { id: 'zoom-out', group: 'chart', label: t('Zoom time out'), key: '-', action: { kind: 'zoom', dir: -1 }, repeat: true },
  { id: 'maximize', group: 'chart', label: t('Maximize the panel under the pointer, or restore the panels'), name: t('Maximize'), key: 'z', action: { kind: 'maximize' } },
  { id: 'view', group: 'chart', label: t('Switch to Macro: the whole price history, and back'), name: t('Macro'), key: 'w', action: { kind: 'view' } },
  toggle('f', t('Footprint'), 'footprint'),
  toggle('t', t('Trades'), 'trades'),
  toggle('l', t('Liquidations'), 'liquidations'),
  // Only where the levels file has an address (liq-url.ts); without one the Chart deck has no button for it either.
  ...(liqLevelsUrl() ? [toggle('q', t('Liquidation levels'), 'liqLevels')] : []),
  toggle('a', t('Absorption'), 'absorption'),
  toggle('p', t('Volume profile'), 'traded'),
  toggle('o', t('TPO'), 'tpo'),
  { id: 'fold', group: 'show', label: t('TPO: fold into profiles or lay out in time'), name: t('TPO layout'), key: 'u', action: { kind: 'fold' } },
  toggle('k', t('Key levels'), 'keyLevels'),
  toggle('v', t('VWAP'), 'vwap'),
  toggle('h', t('Highlights'), 'highlights'),
  { id: 'left-column', group: 'show', label: t('Left column'), key: '[', action: { kind: 'column', side: 'left' } },
  { id: 'right-column', group: 'show', label: t('Right column'), key: ']', action: { kind: 'column', side: 'right' } },
  { id: 'goto', group: 'tools', label: t('Go to a date and time'), name: t('Go to'), key: 'g', action: { kind: 'goto' } },
  { id: 'range', group: 'tools', label: t('Range: the next drag selects (Esc cancels)'), name: t('Range'), key: 'x', action: { kind: 'range' } },
  { id: 'draw', group: 'tools', label: t('Drawing tools: levels, zones, lines and notes (Delete removes the one selected, Ctrl+Z undoes)'), name: t('Draw'), key: 'd', action: { kind: 'draw' } },
  { id: 'screenshot', group: 'tools', label: t('Screenshot'), key: 's', action: { kind: 'screenshot' } },
  // The system's keys for a menu (heatmap/cell-menu.ts): F10 alone stays the browser's.
  { id: 'menu', group: 'tools', label: t('The map’s menu at the crosshair: cell details, an alert, the TPO block’s edits'), fixed: ['shift+f10', 'contextmenu'], action: { kind: 'menu' } },
  { id: 'list', group: 'tools', label: t('This list'), fixed: ['?'], action: { kind: 'list' } },
  ...PANES.map(([key, label]): Shortcut => ({ ...more(`show-${key}`, label, { kind: 'show', key }), group: 'panels' })),
  more('show-script', t('Scripts'), { kind: 'show', key: 'script' }),
  more('show-mirror', t('Mirror'), { kind: 'show', key: 'mirror' }),
  more('sounds', t('Sounds'), { kind: 'sounds' }),
  more('waves', t('Waves'), { kind: 'waves' }),
  more('scope', SCOPE_OPTIONS.map(([, label]) => label).join(' / '), { kind: 'scope' }),
  more('shade', `${t('Light')} / ${t('Dark')}`, { kind: 'shade' }),
  more('tf-shorter', t('Shorter timeframe'), { kind: 'step', dir: -1 }),
  more('tf-longer', t('Longer timeframe'), { kind: 'step', dir: 1 }),
  more('coin', t('Another coin'), { kind: 'coin' }),
];

/** What a key press carries that matters here (a KeyboardEvent, or a plain object in tests). */
export interface KeyPress { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey?: boolean; repeat: boolean; target: unknown; defaultPrevented?: boolean }

/**
 * Whether the press belongs to something else: a field being typed in, an open dialog, a modifier (a browser shortcut, AltGr), or a handler
 * that already used it (a menu takes Home and End).
 */
export function ignored(e: KeyPress, dialogOpen: boolean): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || dialogOpen || e.defaultPrevented) return true;
  const target = e.target as { tagName?: unknown; isContentEditable?: unknown } | null;
  return !!target && (target.isContentEditable === true || (typeof target.tagName === 'string' && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
}

/** One key types both, the second with or without Shift: the + key of a US keyboard types = alone. */
const SAME_KEY: Readonly<Record<string, KeyName>> = { '=': '+', _: '-' };
/** What a Latin keyboard types where another script has letters too (a Russian one types х on the [ key). */
const SIGN_PLACES: Readonly<Record<string, KeyName>> = { BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Backquote: '`' };

/**
 * The names a press goes by, the one that counts most first. The places of 1 to 7 are those digits whatever they type (& on AZERTY), unless
 * Shift is held: there the place types a sign of its own (? on a Russian keyboard's 7). Then what the key types; a letter of another script is
 * the one a Latin keyboard has in its place, so AZERTY's A stays A and a Russian keyboard's а is F. Last the brackets by their place, for the
 * layouts where typing one needs AltGr, which a shortcut leaves to the browser (ü is the [ key of a German keyboard): not with Shift, nor where
 * the key types a bracket itself (] is where a Japanese keyboard has [).
 */
export function pressNames(e: Pick<KeyPress, 'key' | 'code' | 'shiftKey'>): KeyName[] {
  const names: KeyName[] = [], digit = /^Digit([1-7])$/.exec(e.code)?.[1], place = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase() ?? SIGN_PLACES[e.code];
  if (digit !== undefined && !e.shiftKey) names.push(digit);
  const otherScript = /^[\p{L}\p{M}]+$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key);
  // (A Turkish İ is an i with a mark of its own once in lower case.)
  const typed = e.key.toLowerCase().replace('\u0307', '');
  names.push(otherScript && place !== undefined ? place : typed === 'f10' && e.shiftKey ? 'shift+f10' : SAME_KEY[typed] ?? typed);
  if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.shiftKey && typed !== '[' && typed !== ']') names.push(SIGN_PLACES[e.code]!);
  return names;
}

const has = (s: Shortcut, name: KeyName): boolean => s.key === name || (s.fixed?.includes(name) ?? false);
const found = (names: readonly KeyName[], list: readonly Shortcut[]): Shortcut | null => { for (const name of names) { const hit = list.find(s => has(s, name)); if (hit) return hit; } return null; };
/** The shortcut a press means among `list` (the keys in force: keys.ts `shortcuts`), or null. */
export function matchShortcut(e: KeyPress, dialogOpen: boolean, list: readonly Shortcut[] = SHORTCUTS): Shortcut | null {
  if (ignored(e, dialogOpen)) return null;
  const hit = found(pressNames(e), list);
  return hit && (!e.repeat || hit.repeat) ? hit : null;
}

// ---- the person's own keys -------------------------------------------------------------------------------------------

/** What a person chose, by shortcut id: a key, or null for none. An id it does not name has the page's own key, while that key is free. */
export type Chosen = Readonly<Record<string, KeyName | null>>;

/** Whether a shortcut may have this key: one character that can be seen, by the name `pressNames` gives it. */
const usable = (name: unknown): name is KeyName => typeof name === 'string' && /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(name) && name === name.toLowerCase() && !Object.hasOwn(SAME_KEY, name);
const fixedKeys = (table: readonly Shortcut[]): Set<KeyName> => new Set(table.flatMap(s => s.fixed ?? []));
const changeable = (s: Shortcut): boolean => s.key !== undefined;

/**
 * The table with the keys in force: the fixed keys first, then what the person chose (the first of two that chose one key), then the page's
 * own keys where they are still free. What cannot be a choice counts as none. So no two shortcuts ever share a key, whatever was kept.
 */
export function workOut(chosen: Chosen, table: readonly Shortcut[] = SHORTCUTS): Shortcut[] {
  const taken = fixedKeys(table), now = new Map<string, KeyName | null>();
  const take = (id: string, key: KeyName): boolean => { if (taken.has(key)) return false; taken.add(key); now.set(id, key); return true; };
  for (const s of table) {
    if (!changeable(s) || !Object.hasOwn(chosen, s.id)) continue;
    const key = chosen[s.id];
    if (key === null) now.set(s.id, null); else if (usable(key)) take(s.id, key);
  }
  for (const s of table) if (changeable(s) && !now.has(s.id) && (s.key === null || !take(s.id, s.key!))) now.set(s.id, null);
  return table.map(s => changeable(s) ? { ...s, key: now.get(s.id) ?? null } : s);
}

/** The choices with `id` given `key` (null: none). Whoever else had chosen that key lets it go, and a choice that is the page's own is no choice. */
export function giveKey(chosen: Chosen, id: string, key: KeyName | null, table: readonly Shortcut[] = SHORTCUTS): Chosen {
  const next: Record<string, KeyName | null> = {};
  for (const [other, k] of Object.entries(chosen)) if (other !== id && (key === null || k !== key)) next[other] = k;
  if (key !== (table.find(s => s.id === id)?.key ?? null)) next[id] = key;
  return next;
}

/**
 * The choices with `id` given the key of a press (`chooseKey`). A shortcut the press found until now by the key's place alone, and no longer
 * will (the [ of the left column on a German keyboard, once its ü is something else), has no key any more: it is said, not left to fail.
 */
export function givePress(chosen: Chosen, id: string, choice: { name: KeyName; press: readonly KeyName[] }, table: readonly Shortcut[] = SHORTCUTS): Chosen {
  const before = found(choice.press, workOut(chosen, table)), next = giveKey(chosen, id, choice.name, table);
  // (Judged by what it has after: a column that had ü itself has the page's [ again, which that same ü is in the place of.)
  const after = before && before.id !== id ? workOut(next, table).find(s => s.id === before.id) : undefined;
  return after?.key != null && choice.press.includes(after.key) ? giveKey(next, after.id, null, table) : next;
}

/** What was kept, read back: only shortcuts of the table whose key can be changed, only keys a shortcut may have, no key twice. */
export function readChosen(raw: unknown, table: readonly Shortcut[] = SHORTCUTS): Chosen {
  const out: Record<string, KeyName | null> = {}, taken = fixedKeys(table);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const s of table) {
    if (!changeable(s) || !Object.hasOwn(raw, s.id)) continue;
    const key = (raw as Record<string, unknown>)[s.id];
    if (key === s.key) continue;
    if (key === null) out[s.id] = null; else if (usable(key) && !taken.has(key)) { taken.add(key); out[s.id] = key; }
  }
  return out;
}

/** The keys that do nothing alone: a press of one waits for the key it is held for. */
const ALONE = /^(Shift|Control|Alt|AltGraph|Meta|OS|CapsLock|NumLock|ScrollLock|Fn|FnLock|Hyper|Super|Symbol|SymbolLock)$/;
/**
 * The key a person presses to give it to a shortcut: its name (and all the names of the press, for `givePress`), or why it cannot be one: it is
 * held with a key the browser's own shortcuts use, it is one of the page's fixed keys (`name` says which), or it types nothing (Enter, F5, an
 * arrow). Null while there is nothing to say yet: a modifier alone, a key still held.
 */
export function chooseKey(e: KeyPress, table: readonly Shortcut[] = SHORTCUTS): { name: KeyName; press: readonly KeyName[]; no?: 'fixed' } | { no: 'modifier' | 'unusable' } | null {
  if (e.repeat || ALONE.test(e.key)) return null;
  if (e.ctrlKey || e.metaKey || e.altKey) return { no: 'modifier' };
  const press = pressNames(e), fixed = fixedKeys(table), name = press.find(n => fixed.has(n) || usable(n));
  return name === undefined ? { no: 'unusable' } : fixed.has(name) ? { name, press, no: 'fixed' } : { name, press };
}

/** What a key says on its cap. */
export function capOf(name: KeyName): string {
  switch (name) {
    case 'home': return t('Home');
    case 'end': return t('End');
    case 'contextmenu': return t('Menu key');
    case 'shift+f10': return t('Shift+F10');
    case '-': return '−';
    // A letter whose capital is another one or two (ß, ı) stays as it is typed.
    default: { const upper = name.toUpperCase(); return upper.toLowerCase() === name ? upper : name; }
  }
}
/** The caps of a shortcut: the key it has, then its fixed ones. */
export const capsOf = (s: Shortcut): string[] => [...(s.key != null ? [s.key] : []), ...(s.fixed ?? [])].map(capOf);

// ---- what a shortcut changes -------------------------------------------------------------------------------------------

/** The change to the state that switches `feature` the other way. */
export function togglePatch(state: AppState, feature: Feature): Partial<AppState> {
  switch (feature) {
    case 'footprint': return { show: { ...state.show, footprint: !state.show.footprint } };
    case 'trades': return { show: { ...state.show, bubbles: !state.show.bubbles } };
    case 'traded': return { show: { ...state.show, traded: !state.show.traded } };
    case 'liquidations': return { liquidations: { ...state.liquidations, on: !state.liquidations.on } };
    case 'liqLevels': return { liqLevels: { ...state.liqLevels, on: !state.liqLevels.on } };
    case 'absorption': return { absorption: { ...state.absorption, on: !state.absorption.on } };
    case 'keyLevels': return { keyLevels: { ...state.keyLevels, on: !state.keyLevels.on } };
    case 'vwap': return { vwap: { ...state.vwap, on: !state.vwap.on } };
    case 'tpo': return { tpo: { ...state.tpo, on: !state.tpo.on } };
    case 'highlights': return { highlight: { ...state.highlight, on: !state.highlight.on } };
  }
}

/**
 * The change that shows or hides a pane, for its button in the Panels deck and its key. Depth switched on brings every Depth pane back, the
 * first too where it was closed beside a copy (depth-copies.ts): the switch is the way back to it, as it is to a pane closed alone.
 */
export function showPatch(state: Pick<AppState, 'show'>, key: keyof AppState['show']): Partial<AppState> {
  const on = !state.show[key];
  return { show: { ...state.show, [key]: on }, ...(key === 'depth' && on ? { depthFirst: true } : {}) };
}

/** The timeframe one longer (`dir` 1) or shorter than the chart's, or no change at either end. */
export function timeframePatch(state: Pick<AppState, 'timeframe'>, dir: 1 | -1): Partial<AppState> {
  const at = TIMEFRAMES.indexOf(state.timeframe), next = TIMEFRAMES[at + dir];
  return at < 0 || next === undefined ? {} : { timeframe: next };
}

/** The next of Both, Spot and Perp. */
export function scopePatch(state: Pick<AppState, 'scope'>): Partial<AppState> {
  const at = SCOPE_OPTIONS.findIndex(([value]) => value === state.scope);
  return { scope: SCOPE_OPTIONS[(at + 1) % SCOPE_OPTIONS.length]![0] };
}

export const GROUP_TITLES: Readonly<Record<ShortcutGroup, string>> = { timeframe: t('Timeframe'), chart: t('Chart'), show: t('On or off'), tools: t('Tools'), panels: t('Panels'), more: t('More') };

/** The TPO folded into its profiles or laid out in time; with the TPO off, it is switched on laid out (the key asks to see that). */
export function foldPatch(state: AppState): Partial<AppState> {
  return { tpo: { ...state.tpo, on: true, unfold: state.tpo.on ? !state.tpo.unfold : true } };
}
