import { DRAW_DEFAULTS, readDrawSettings, type DrawSettings } from '../draw/settings.ts';
import type { Grain } from './candles.ts';
import { SCALES, type Scale } from './scale.ts';
import { FOLDS, type FoldBy } from './fold.ts';
import type { Holders } from './data.ts';
import { CATCHES, type Catches } from './magnet.ts';
import { GAUGE_LOOK, readGaugeLook, type GaugeLook } from './meter.ts';

/**
 * What the Macro view remembers, in a key of its own beside the page's settings: a layout or a backup of the live view never changes it. Read
 * field by field, so a setting this page does not know is left out and the rest stand. Pure but for the storage; tests/macro-state.test.mts.
 */
export const MACRO_KEY = 'hlm-macro-v1';

/** The coins with a history file, the largest first (Binance's by their dollars traded; Bitcoin and Ether lead whatever the month). */
export const MACRO_COINS = ['BTC', 'ETH', 'XRP', 'SOL', 'BNB', 'DOGE', 'ADA', 'TRX', 'LINK', 'ZEC'] as const;
export type MacroCoin = (typeof MACRO_COINS)[number];
export const isMacroCoin = (coin: string): coin is MacroCoin => (MACRO_COINS as readonly string[]).includes(coin);

/** How new drawings measure price: in growth (equal steps are equal percentages) or in dollars. */
export type DrawRuler = 'growth' | 'dollars';

export interface MacroSettings {
  /** The candles: of the length that suits the zoom, or held at one. */
  grain: Grain | 'auto';
  scale: Scale;
  /** The indicators drawn, over the price or in a strip under it, by id. */
  on: string[];
  /** The bar's instruments, in the order they stand. */
  pins: string[];
  /** The multiple each line over the price is drawn at (left out: 1). */
  by: Record<string, number>;
  /** Where the coins there are last moved, drawn behind the candles: every coin, those that lay still for five months, or none. */
  holders: 'off' | Holders;
  /** How strongly it is drawn, 0.15 to 1. */
  tint: number;
  /** The column at the right that adds the coins up by price for the day pointed at. */
  ladder: boolean;
  /** The line the price is measured against ('' : in dollars). */
  measure: string;
  /** The history folded on itself ('' : not). */
  fold: '' | FoldBy;
  /** Marks on the chart: the great highs and lows named, the halvings, days old coins moved. */
  turns: boolean; halvings: boolean; woke: boolean;
  /** A disc on every day for the coins that moved then and not since. */
  stay: boolean;
  draw: DrawSettings;
  /** The Compass, a member's: its strip and all that goes with it, and over the price its balance line, the four years before each day, and the outer zones' days shaded. */
  compass: { on: boolean; line: boolean; rails: boolean; stripes: boolean };
  /** Horizon, a member's too: the range of the two years ahead, right of today. */
  horizon: { on: boolean };
  /** What the magnet catches beside the candles' prices: the highs and lows that mattered, what the coins cost, the lines drawn. */
  catches: Catches;
  ruler: DrawRuler;
  /** The tool last used of each family: the one its key in the rail takes up. */
  tools: Record<string, string>;
  /** How tall a strip under the price stands where a hand has set it: a share of the chart, by its id. */
  tall: Record<string, number>;
  /** Whether the price is a line in the colours of all signals instead of candles, while their strip is drawn. */
  dyed: boolean;
  /** How the gauges look: their type, the colour of their light, their face, and how far back the faint mark stands (the Design Studio's Macro part). */
  gauge: GaugeLook;
  /** Whether the rail of drawing tools is out (not on a phone, where it covers the chart: there it is asked for each time). */
  tray: boolean;
}

/** What a first visit finds. Under the price stands the heat map of all signals (Karl, 2026-12-23); the Compass's strip opens from its gauge in the bar. */
export const MACRO_DEFAULTS: Readonly<MacroSettings> = {
  grain: 'auto', scale: 'log', on: ['sma200w', 'realized', 'together'],
  pins: ['sma200w', 'mayer', 'picycle', 'rsiw', 'realized', 'mvrvz', 'lossshare', 'sth', 'woke', 'lth', 'thermo', 'puell', 'hash', 'power', 'rainbow'],
  by: {}, holders: 'all', tint: 0.75, ladder: true, measure: '', fold: '', turns: true, halvings: true, woke: false, stay: false,
  compass: { on: false, line: true, rails: false, stripes: false }, horizon: { on: false }, draw: { ...DRAW_DEFAULTS }, catches: { ...CATCHES }, ruler: 'growth', tools: {}, tall: {}, dyed: false, gauge: { ...GAUGE_LOOK }, tray: true,
};

/** What a first visit on a phone finds otherwise: the heat map's 33 rows would take half of its chart. */
const ON_A_PHONE = { on: MACRO_DEFAULTS.on.filter(id => id !== 'together') };

/**
 * A phone's bar shows the gauge of all signals and one or two more before it is slid: of those pinned, these stand first there (Karl, 2026-12-23), what
 * the coins say of their holders before the averages. A computer has them all in sight, each in its group.
 */
export const PHONE_FIRST: readonly string[] = ['lossshare', 'realized', 'sma200w'];
export const phoneOrder = (pins: readonly string[]): string[] => [...PHONE_FIRST.filter(id => pins.includes(id)), ...pins.filter(id => !PHONE_FIRST.includes(id))];

/** The most indicators drawn at once and pinned to the bar: more is a chart nobody reads. */
export const MOST_ON = 12, MOST_PINS = 24;
const ID = /^[a-z][a-z0-9-]{1,23}$/;
const ids = (v: unknown, most: number): string[] | null => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, most) : null;
const flag = (v: unknown, fallback: boolean): boolean => typeof v === 'boolean' ? v : fallback;
const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T => all.includes(v as T) ? v as T : fallback;

/** Settings from storage: what is missing or not one of the choices is the default. */
export function readMacroSettings(saved: unknown): MacroSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>, d = MACRO_DEFAULTS;
  const by: Record<string, number> = {}, tools: Record<string, string> = {}, tall: Record<string, number> = {}, c = (s.catches && typeof s.catches === 'object' ? s.catches : {}) as Record<string, unknown>, q = (s.compass && typeof s.compass === 'object' ? s.compass : {}) as Record<string, unknown>, h = (s.horizon && typeof s.horizon === 'object' ? s.horizon : {}) as Record<string, unknown>;
  if (s.by && typeof s.by === 'object') for (const [id, k] of Object.entries(s.by)) if (ID.test(id) && typeof k === 'number' && k >= 0.01 && k <= 10_000) by[id] = k;
  if (s.tools && typeof s.tools === 'object') for (const [family, id] of Object.entries(s.tools)) if (ID.test(family) && typeof id === 'string' && ID.test(id)) tools[family] = id;
  if (s.tall && typeof s.tall === 'object') for (const [id, k] of Object.entries(s.tall)) if (ID.test(id) && typeof k === 'number' && k >= 0.03 && k <= 0.9) tall[id] = k;
  return {
    grain: oneOf(s.grain, ['auto', 'day', 'week', 'month'] as const, d.grain), scale: oneOf(s.scale, SCALES, d.scale),
    on: ids(s.on, MOST_ON) ?? [...d.on], pins: ids(s.pins, MOST_PINS) ?? [...d.pins], by,
    holders: oneOf(s.holders, ['off', 'all', 'old'] as const, d.holders), tint: typeof s.tint === 'number' && s.tint >= 0.15 && s.tint <= 1 ? s.tint : d.tint, ladder: flag(s.ladder, d.ladder),
    measure: typeof s.measure === 'string' && (s.measure === '' || ID.test(s.measure)) ? s.measure : d.measure,
    fold: oneOf(s.fold, ['', ...FOLDS] as const, d.fold),
    turns: flag(s.turns, d.turns), halvings: flag(s.halvings, d.halvings), woke: flag(s.woke, d.woke), stay: flag(s.stay, d.stay),
    compass: { on: flag(q.on, d.compass.on), line: flag(q.line, d.compass.line), rails: flag(q.rails, d.compass.rails), stripes: flag(q.stripes, d.compass.stripes) }, horizon: { on: flag(h.on, d.horizon.on) },
    draw: readDrawSettings(s.draw), catches: Object.fromEntries((Object.keys(CATCHES) as (keyof Catches)[]).map(k => [k, flag(c[k], CATCHES[k])])) as unknown as Catches,
    ruler: oneOf(s.ruler, ['growth', 'dollars'] as const, d.ruler), tools, tall, dyed: flag(s.dyed, d.dyed), gauge: readGaugeLook(s.gauge), tray: flag(s.tray, d.tray),
  };
}

/** The settings in use, kept as they change; every listener hears of a change once, after all of it is made. */
export class MacroStore {
  /** The settings as they are drawn with: the person's own, under what is lent. */
  state: MacroSettings;
  #own: MacroSettings; #lent: Partial<MacroSettings> = {};
  readonly #listeners = new Set<(s: MacroSettings, changed: ReadonlySet<keyof MacroSettings>) => void>();
  readonly #storage: Storage | null;
  /** `small`: on a phone, where a first visit starts with less (`ON_A_PHONE`). */
  constructor(storage: Storage | null = safeStorage(), small = false) {
    this.#storage = storage; let saved: unknown = null;
    try { const raw = storage?.getItem(MACRO_KEY); saved = raw ? JSON.parse(raw) : null; } catch { /* kept nothing readable: the defaults */ }
    this.state = this.#own = readMacroSettings(saved ?? (small ? ON_A_PHONE : null));
  }
  subscribe(f: (s: MacroSettings, changed: ReadonlySet<keyof MacroSettings>) => void): () => void { this.#listeners.add(f); return () => { this.#listeners.delete(f); }; }
  /** What the person sets is theirs: it is kept, and stays when a loan ends. */
  set(patch: Partial<MacroSettings>): void {
    // Lines drawn for the tour are not taken over with the one that was pressed, and those of one's own that it hid are not lost.
    const lines = this.#lent.on, own = this.#own.on, { on } = patch, mine = on && lines ? { ...patch, on: [...own.filter(id => on.includes(id) || !lines.includes(id)), ...on.filter(id => !own.includes(id) && !lines.includes(id))] } : patch;
    this.#own = { ...this.#own, ...mine }; for (const k of Object.keys(patch) as (keyof MacroSettings)[]) if (k in this.#lent) { const { [k]: _, ...rest } = this.#lent; this.#lent = rest; }
    try { this.#storage?.setItem(MACRO_KEY, JSON.stringify(this.#own)); } catch { /* storage full or switched off: they last as long as the page */ }
    this.#tell({ ...this.#own, ...this.#lent }, Object.keys(patch) as (keyof MacroSettings)[]);
  }
  /**
   * Settings lent for a while, for a scene of the tour: the chart is drawn with them and nothing of them is kept, so a tab closed in the middle opens
   * again as it was. What the person sets meanwhile takes the place of the loan. Null: all of it is given back.
   */
  lend(patch: Partial<MacroSettings> | null): void {
    const was = this.#lent; this.#lent = patch ? { ...was, ...patch } : {}; const next = { ...this.#own, ...this.#lent };
    const keys = [...new Set([...Object.keys(was), ...Object.keys(this.#lent)])].filter(k => JSON.stringify(next[k as keyof MacroSettings]) !== JSON.stringify(this.state[k as keyof MacroSettings])) as (keyof MacroSettings)[]; if (keys.length) this.#tell(next, keys);
  }
  #tell(next: MacroSettings, keys: readonly (keyof MacroSettings)[]): void { this.state = next; const changed = new Set(keys); for (const f of [...this.#listeners]) f(next, changed); }
}
function safeStorage(): Storage | null { try { return window.localStorage; } catch { return null; } }
