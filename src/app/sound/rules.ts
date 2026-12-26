import type { Print } from '../prints.ts';
import type { Liquidation } from '../liquidations.ts';
import type { Scope } from '../store.ts';

/** A size class of trade. A trade belongs to the highest tier whose threshold it reaches, and sounds only when that tier is on. */
export interface Tier { id: string; name: string; usd: number; on: boolean }

/**
 * What each panel may make a sound about, on top of the large-trade tiers. Each is off until chosen: a sound is for something rare,
 * discrete and worth looking up from another screen for, never for a state (a level, a trend) that is on screen all the time.
 */
export interface PanelSounds {
  /** Flow column: an exchange's cumulative delta moved far more in ten seconds than it usually does (`sensitivity` standard deviations), by at least `usd`. */
  flow: { burst: boolean; usd: number; sensitivity: number };
  /** Bar stats and footprint: a candle closed with a net taker delta of at least `usd` across the enabled venues. */
  bars: { delta: boolean; usd: number };
  /** Order book and heatmap: a wall of at least `usd` appeared near the price, or an established one was pulled without being traded through. */
  book: { wall: boolean; usd: number };
  /** Liquidity Tracker: the bids against the asks within 1 % of the price tipped past `pct` percent one way. */
  depth: { imbalance: boolean; pct: number };
  /**
   * Depth pane: the imbalance of the bids and asks within `range` of the price, over a recorded minute, went past percentile `pct` of the
   * minutes of the `hours` before it (`depth-watch.ts`).
   */
  depthPane: { extreme: boolean; range: number; pct: number; hours: number };
  /** Open interest: a candle closed with an unusual change in open interest (the sensitivity is Highlights'). */
  oi: { jump: boolean };
  /** RTB: footprint signal alerts at the close of a fully recorded, settled candle (off until chosen). */
  footprint: { exhaustion: boolean; unusual: boolean; orders: boolean; minOrderUsd: number };
}

export const DEFAULT_PANEL_SOUNDS: Readonly<PanelSounds> = Object.freeze({
  flow: { burst: false, usd: 2_000_000, sensitivity: 4 },
  bars: { delta: false, usd: 5_000_000 },
  book: { wall: false, usd: 20_000_000 },
  depth: { imbalance: false, pct: 70 },
  // The 99th percentile of six hours: on 36 hours of BTC (2026-10-10, ±20 %) that sounded 10 times, the 95th 18 times.
  depthPane: { extreme: false, range: 0.2, pct: 99, hours: 6 },
  oi: { jump: false },
  footprint: { exhaustion: false, unusual: false, orders: false, minOrderUsd: 5_000_000 }, // RTB: off by default; $5M gives about 2.3 order alerts an hour at 5m on a live BTC day
});
/** The bands the depth sound can add up, as the Depth pane's Range offers them. */
export const DEPTH_RANGES = [0.01, 0.02, 0.05, 0.1, 0.2] as const;
/** Longest baseline: the hours are loaded when the sound starts, about 3 MB of recording an hour from a server. */
export const DEPTH_MAX_HOURS = 12;

const flag = (value: unknown, fallback: boolean): boolean => typeof value === 'boolean' ? value : fallback;
const bound = (value: unknown, min: number, max: number, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
/** Panel sounds from storage, field by field, clamped. */
export function readPanelSounds(saved: unknown): PanelSounds {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, Record<string, unknown> | undefined>, d = DEFAULT_PANEL_SOUNDS;
  return {
    flow: { burst: flag(o.flow?.burst, d.flow.burst), usd: Math.round(bound(o.flow?.usd, 100_000, 1_000_000_000, d.flow.usd)), sensitivity: bound(o.flow?.sensitivity, 2, 10, d.flow.sensitivity) },
    bars: { delta: flag(o.bars?.delta, d.bars.delta), usd: Math.round(bound(o.bars?.usd, 100_000, 1_000_000_000, d.bars.usd)) },
    book: { wall: flag(o.book?.wall, d.book.wall), usd: Math.round(bound(o.book?.usd, 500_000, 5_000_000_000, d.book.usd)) },
    depth: { imbalance: flag(o.depth?.imbalance, d.depth.imbalance), pct: Math.round(bound(o.depth?.pct, 30, 95, d.depth.pct)) },
    depthPane: { extreme: flag(o.depthPane?.extreme, d.depthPane.extreme), range: DEPTH_RANGES.includes(o.depthPane?.range as never) ? o.depthPane!.range as number : d.depthPane.range,
      pct: Math.round(bound(o.depthPane?.pct, 90, 99.9, d.depthPane.pct) * 10) / 10, hours: Math.round(bound(o.depthPane?.hours, 2, DEPTH_MAX_HOURS, d.depthPane.hours)) },
    oi: { jump: flag(o.oi?.jump, d.oi.jump) },
    footprint: { exhaustion: flag(o.footprint?.exhaustion, d.footprint.exhaustion), unusual: flag(o.footprint?.unusual, d.footprint.unusual), orders: flag(o.footprint?.orders, d.footprint.orders), minOrderUsd: Math.round(bound(o.footprint?.minOrderUsd, 100_000, 1_000_000_000, d.footprint.minOrderUsd)) }, // RTB: field by field
  };
}

/** Liquidation sound settings: off until chosen, side filter, and three explicit coin-scaled tiers. */
export interface LiquidationSoundSettings { on: boolean; side: 'both' | 'long' | 'short'; tiers: Tier[] }
/** Smallest threshold a liquidation sound tier may have (matches the liquidation stream's recording floor). */
export const MIN_LIQ_TIER_USD = 100;
export const DEFAULT_LIQ_SOUNDS: Readonly<LiquidationSoundSettings> = Object.freeze({
  on: false, side: 'both',
  tiers: [
    { id: 'snap', name: 'Snap', usd: 10_000, on: false },
    { id: 'cascade', name: 'Cascade', usd: 50_000, on: true },
    { id: 'wipeout', name: 'Wipeout', usd: 250_000, on: true },
  ],
});

/** Merge saved liquidation sound settings over the defaults, keeping thresholds ascending above the floor. */
export function readLiqSounds(saved: unknown): LiquidationSoundSettings {
  const o = saved && typeof saved === 'object' ? saved as Partial<Record<keyof LiquidationSoundSettings, unknown>> : {};
  const d = DEFAULT_LIQ_SOUNDS;
  const savedTiers = Array.isArray(o.tiers) ? o.tiers as Partial<Tier>[] : [];
  let floor = MIN_LIQ_TIER_USD;
  const tiers = d.tiers.map((tier, i) => {
    const s = savedTiers.find(t => t?.id === tier.id) ?? savedTiers[i];
    const usd = typeof s?.usd === 'number' && Number.isFinite(s.usd) ? Math.max(floor, Math.round(s.usd)) : Math.max(floor, tier.usd);
    floor = usd + 100;
    return { id: tier.id, name: tier.name, usd, on: typeof s?.on === 'boolean' ? s.on : tier.on };
  });
  return { on: typeof o.on === 'boolean' ? o.on : d.on, side: o.side === 'long' || o.side === 'short' ? o.side : 'both', tiers };
}

export interface SoundSettings {
  /** Master switch. */
  on: boolean;
  /** 0 to 1. */
  volume: number;
  /** Which markets' trades sound: every enabled venue, or spot only, or perpetual only. */
  scope: Scope;
  /** Which side of large trades sounds: both, buys only, or sells only. */
  tradeSide: 'both' | 'buy' | 'sell';
  tiers: Tier[];
  /** Realtime liquidation sounds: three explicit tiers, off until chosen. */
  liquidations: LiquidationSoundSettings;
  /** A soft chime when a candle closes with unusually large volume. */
  barChime: boolean;
  /** The switch between the page's views clicks as it is turned (switch-click.ts). It is the switch's own and asks `volume`, not `on`. */
  click: boolean;
  /** What each panel may sound about. */
  panels: PanelSounds;
}

/** Smallest threshold a tier may have: the server keeps no trade below this. */
export const MIN_TIER_USD = 25_000;

export const DEFAULT_SOUNDS: Readonly<SoundSettings> = Object.freeze({
  on: false, volume: 0.35, scope: 'all' as Scope, tradeSide: 'both' as const, barChime: false, click: false, panels: DEFAULT_PANEL_SOUNDS,
  liquidations: DEFAULT_LIQ_SOUNDS,
  tiers: [
    { id: 'signal', name: 'Splash', usd: 50_000, on: false },
    { id: 'surge', name: 'Surge', usd: 150_000, on: false },
    { id: 'whale', name: 'Whale', usd: 400_000, on: true },
    { id: 'leviathan', name: 'Leviathan', usd: 1_500_000, on: true },
  ],
});

/** Merge a saved object over the defaults: unknown fields dropped, numbers clamped, thresholds kept ascending and above the floor. */
export function readSounds(saved: unknown): SoundSettings {
  const o = saved && typeof saved === 'object' ? saved as Partial<Record<keyof SoundSettings, unknown>> : {};
  const d = DEFAULT_SOUNDS;
  const savedTiers = Array.isArray(o.tiers) ? o.tiers as Partial<Tier>[] : [];
  let floor = MIN_TIER_USD;
  const tiers = d.tiers.map((tier, i) => {
    const s = savedTiers.find(t => t?.id === tier.id) ?? savedTiers[i];
    const usd = typeof s?.usd === 'number' && Number.isFinite(s.usd) ? Math.max(floor, Math.round(s.usd)) : Math.max(floor, tier.usd);
    floor = usd + 1_000;
    return { id: tier.id, name: tier.name, usd, on: typeof s?.on === 'boolean' ? s.on : tier.on };
  });
  return {
    on: typeof o.on === 'boolean' ? o.on : d.on,
    volume: typeof o.volume === 'number' && Number.isFinite(o.volume) ? Math.min(1, Math.max(0, o.volume)) : d.volume,
    scope: o.scope === 'spot' || o.scope === 'perp' ? o.scope : 'all',
    tradeSide: o.tradeSide === 'buy' || o.tradeSide === 'sell' ? o.tradeSide : 'both',
    barChime: typeof o.barChime === 'boolean' ? o.barChime : d.barChime,
    click: typeof o.click === 'boolean' ? o.click : d.click,
    panels: readPanelSounds(o.panels),
    liquidations: readLiqSounds(o.liquidations),
    tiers,
  };
}

/** One sweep: the prints of one side that landed within the coalescing window, across venues. `queuedAt` is when its first print was taken in (the caller's clock). */
/** `coins`: the event's coins, each print's dollars over its own price (a liquidation's over its reported price), for the Recent list (units.ts). */
export interface SoundEvent { side: 'buy' | 'sell'; usd: number; n: number; venues: number; largest: number; firstT: number; queuedAt: number; coins: number }
type Group = { first: number; usd: number; coins: number; n: number; venues: Set<string>; largest: number; firstT: number };

/**
 * Merges the fills of one aggressive order that arrive on several venues (or as several fills) into one event, so a sweep is one sound.
 * A group closes `windowMs` after its first print, by the clock the prints are added with: a drain that comes late (a tab whose timers
 * were throttled) does not stretch it, so fills further apart than the window are never one event.
 */
export class Coalescer {
  #groups = new Map<'buy' | 'sell', Group>();
  /** Groups that were already over when the next print of their side arrived: kept, complete, for the next drain. */
  #closed: SoundEvent[] = [];
  constructor(private windowMs = 250) {}
  static #event(side: 'buy' | 'sell', g: Group): SoundEvent { return { side, usd: g.usd, n: g.n, venues: g.venues.size, largest: g.largest, firstT: g.firstT, queuedAt: g.first, coins: g.coins }; }
  add(print: Print, now: number): void {
    let g = this.#groups.get(print.side);
    if (g && now - g.first >= this.windowMs) { this.#closed.push(Coalescer.#event(print.side, g)); this.#groups.delete(print.side); g = undefined; }
    if (!g) { g = { first: now, usd: 0, coins: 0, n: 0, venues: new Set(), largest: 0, firstT: print.t }; this.#groups.set(print.side, g); }
    g.usd += print.usd; g.coins += print.price > 0 ? print.usd / print.price : 0; g.n++; g.venues.add(print.id.split(':')[0]!); g.largest = Math.max(g.largest, print.usd); g.firstT = Math.min(g.firstT, print.t);
  }
  /** Events whose window has elapsed (all of them with `force`), oldest first. */
  drain(now: number, force = false): SoundEvent[] {
    const out = this.#closed.splice(0);
    for (const [side, g] of this.#groups) if (force || now - g.first >= this.windowMs) { out.push(Coalescer.#event(side, g)); this.#groups.delete(side); }
    return out;
  }
  /** Forget everything waiting (the sounds were switched off). */
  clear(): void { this.#groups.clear(); this.#closed.length = 0; }
}

/** One liquidation burst: the forced closes of one side within the coalescing window across venues. */
export interface LiqSoundEvent { side: 'long' | 'short'; usd: number; n: number; venues: number; largest: number; firstT: number; queuedAt: number; coins: number }

/**
 * Merges a liquidation cascade on one side (longs or shorts liquidated) arriving across venues within `windowMs` into one sound event,
 * so a burst of dozens of forced fills plays one escalated strike instead of flooding the audio engine.
 */
export class LiqCoalescer {
  #groups = new Map<'long' | 'short', Group>();
  #closed: LiqSoundEvent[] = [];
  constructor(private windowMs = 300) {}
  static #event(side: 'long' | 'short', g: Group): LiqSoundEvent { return { side, usd: g.usd, n: g.n, venues: g.venues.size, largest: g.largest, firstT: g.firstT, queuedAt: g.first, coins: g.coins }; }
  add(liq: Liquidation, now: number): void {
    let g = this.#groups.get(liq.side);
    if (g && now - g.first >= this.windowMs) { this.#closed.push(LiqCoalescer.#event(liq.side, g)); this.#groups.delete(liq.side); g = undefined; }
    if (!g) { g = { first: now, usd: 0, coins: 0, n: 0, venues: new Set(), largest: 0, firstT: liq.t }; this.#groups.set(liq.side, g); }
    g.usd += liq.usd; g.coins += liq.reported > 0 ? liq.usd / liq.reported : 0; g.n++; g.venues.add(liq.id.split(':')[0]!); g.largest = Math.max(g.largest, liq.usd); g.firstT = Math.min(g.firstT, liq.t);
  }
  drain(now: number, force = false): LiqSoundEvent[] {
    const out = this.#closed.splice(0);
    for (const [side, g] of this.#groups) if (force || now - g.first >= this.windowMs) { out.push(LiqCoalescer.#event(side, g)); this.#groups.delete(side); }
    return out;
  }
  clear(): void { this.#groups.clear(); this.#closed.length = 0; }
}

/** The tier a size belongs to: the highest threshold it reaches (null below the first). */
export function tierOf(usd: number, tiers: readonly Tier[]): { tier: Tier; index: number } | null {
  let found: { tier: Tier; index: number } | null = null;
  tiers.forEach((tier, index) => { if (usd >= tier.usd) found = { tier, index }; });
  return found;
}

export interface Note { freq: number; gain: number; decay: number; delay: number; wave: 'triangle' | 'sine' | 'sawtooth'; filterHz?: number }

/** Buys climb (E5 G#5 B5 E6), sells fall (B4 F#4 D4 B3): the contour says the side, the number of notes says the tier. */
const BUY = [659.26, 830.6, 987.76, 1318.52], SELL = [493.88, 369.99, 293.66, 246.94];
/** Shorts liquidated (forced buy) snap upward (C5 E5 A5); longs liquidated (forced sell) drop sharply (G4 Eb4 Bb3). */
const LIQ_SHORT = [523.25, 659.25, 880.0], LIQ_LONG = [392.0, 311.13, 233.08];

/**
 * The notes for one event. `index` is the tier's position (0 = smallest): one note for the first tier, up to four for the fourth.
 * Loudness grows with the square root of how far past its threshold the size is, within a bounded range, and `volume` scales it all.
 */
export function notesFor(side: 'buy' | 'sell', index: number, usd: number, tierUsd: number, volume: number): Note[] {
  const count = Math.min(4, index + 1), ladder = side === 'buy' ? BUY : SELL;
  const loud = Math.min(3, Math.max(1, Math.sqrt(usd / tierUsd)));
  const base = Math.min(0.35, 0.05 + 0.07 * loud) * volume * (side === 'sell' ? 1.2 : 1);
  return Array.from({ length: count }, (_, k) => ({ freq: ladder[k]!, gain: base * (k === count - 1 ? 1.15 : 0.85), decay: 0.22 + 0.06 * index + 0.04 * (loud - 1), delay: k * 0.08, wave: 'triangle' as const }));
}

/**
 * The notes for one liquidation event: a filtered sawtooth percussive strike so the ear separates forced closes from organic trade chimes.
 * Shorts liquidated rise; longs liquidated fall; tier index (0..2) adds strikes and weight.
 */
export function liqNotesFor(side: 'long' | 'short', index: number, usd: number, tierUsd: number, volume: number): Note[] {
  const count = Math.min(3, index + 1), ladder = side === 'short' ? LIQ_SHORT : LIQ_LONG;
  const loud = Math.min(3, Math.max(1, Math.sqrt(usd / Math.max(1, tierUsd))));
  const base = Math.min(0.3, 0.045 + 0.06 * loud) * volume * (side === 'long' ? 1.15 : 1);
  const filterHz = side === 'short' ? 1600 : 1100;
  return Array.from({ length: count }, (_, k) => ({
    freq: ladder[k]!, gain: base * (k === count - 1 ? 1.15 : 0.85),
    decay: (side === 'long' ? 0.17 : 0.15) + 0.05 * index + 0.03 * (loud - 1),
    delay: k * 0.065, wave: 'sawtooth' as const, filterHz,
  }));
}

/** A neutral two-note chime for an unusual candle: it carries no side. */
export function chimeNotes(volume: number): Note[] {
  return [{ freq: 880, gain: 0.1 * volume, decay: 0.35, delay: 0, wave: 'sine' }, { freq: 1174.66, gain: 0.08 * volume, decay: 0.5, delay: 0.12, wave: 'sine' }];
}

/** What an alert sounds like. Each panel has its own register and wave, so the ear can tell the panel before the eye finds it. */
export type AlertKind = 'flow-burst' | 'bar-delta' | 'wall-appeared' | 'wall-pulled' | 'imbalance' | 'depth-extreme' | 'oi-jump' | 'script' | 'argus' | 'footprint-exhaustion' | 'footprint-unusual' | 'footprint-orders'; // RTB: footprint signals

/**
 * The notes of a script's alert (`alert(text, sound=...)`), from the sounds the page already makes: the candle chime, the bar sound rising
 * or falling, the open-interest tick; `none` sounds nothing. A script picks one of these by name and never makes notes of its own.
 */
export function scriptNotes(sound: 'chime' | 'rise' | 'fall' | 'tick' | 'none', volume: number): Note[] {
  switch (sound) {
    case 'chime': return chimeNotes(volume);
    case 'rise': return alertNotes('bar-delta', 'buy', volume);
    case 'fall': return alertNotes('bar-delta', 'sell', volume);
    case 'tick': return alertNotes('oi-jump', null, volume);
    case 'none': return [];
  }
}

/**
 * Notes for a panel alert. Buying rises and selling falls (a bid-heavy book rises, an ask-heavy one falls), as the trade sounds do.
 * Flow is a high sine sweep, bars a mid triangle, walls a low sine thud, imbalance three triangle steps, the extreme depth a slow low swell
 * of two sines, open interest a double tick. Argus's three strokes stay on one pitch: it never says up or down.
 */
export function alertNotes(kind: AlertKind, side: 'buy' | 'sell' | null, volume: number): Note[] {
  const up = side !== 'sell', v = volume;
  switch (kind) {
    case 'flow-burst': return up
      ? [{ freq: 880, gain: 0.16 * v, decay: 0.3, delay: 0, wave: 'sine' }, { freq: 1318.5, gain: 0.18 * v, decay: 0.45, delay: 0.09, wave: 'sine' }]
      : [{ freq: 1318.5, gain: 0.18 * v, decay: 0.3, delay: 0, wave: 'sine' }, { freq: 880, gain: 0.2 * v, decay: 0.45, delay: 0.09, wave: 'sine' }];
    case 'bar-delta': return up
      ? [{ freq: 523.25, gain: 0.15 * v, decay: 0.45, delay: 0, wave: 'triangle' }, { freq: 783.99, gain: 0.16 * v, decay: 0.6, delay: 0.14, wave: 'triangle' }]
      : [{ freq: 783.99, gain: 0.16 * v, decay: 0.45, delay: 0, wave: 'triangle' }, { freq: 523.25, gain: 0.18 * v, decay: 0.6, delay: 0.14, wave: 'triangle' }];
    case 'wall-appeared': return [{ freq: up ? 164.81 : 130.81, gain: 0.3 * v, decay: 0.5, delay: 0, wave: 'sine' }, { freq: up ? 196 : 98, gain: 0.26 * v, decay: 0.6, delay: 0.12, wave: 'sine' }];
    case 'wall-pulled': return [{ freq: up ? 196 : 98, gain: 0.26 * v, decay: 0.4, delay: 0, wave: 'sine' }, { freq: up ? 130.81 : 82.41, gain: 0.22 * v, decay: 0.6, delay: 0.12, wave: 'sine' }];
    case 'imbalance': return (up ? [392, 493.88, 587.33] : [587.33, 493.88, 392]).map((freq, i) => ({ freq, gain: 0.14 * v, decay: 0.3, delay: i * 0.1, wave: 'triangle' as const }));
    case 'depth-extreme': return (up ? [220, 329.63] : [329.63, 220]).map((freq, i) => ({ freq, gain: (i ? 0.26 : 0.22) * v, decay: i ? 0.9 : 0.6, delay: i * 0.22, wave: 'sine' as const }));
    case 'oi-jump': return [{ freq: 1046.5, gain: 0.1 * v, decay: 0.12, delay: 0, wave: 'sine' }, { freq: 1046.5, gain: 0.1 * v, decay: 0.12, delay: 0.11, wave: 'sine' }];
    case 'script': return chimeNotes(v);
    // RTB: footprint signals: neutral registers for exhaustion and unusual cells; large orders rise for buys, fall for sells, and with neither leading stay on one note.
    case 'footprint-exhaustion': return [{ freq: 440, gain: 0.14 * v, decay: 0.5, delay: 0, wave: 'sine' }, { freq: 349.23, gain: 0.15 * v, decay: 0.65, delay: 0.16, wave: 'sine' }];
    case 'footprint-unusual': return [{ freq: 659.25, gain: 0.13 * v, decay: 0.28, delay: 0, wave: 'triangle' }, { freq: 880, gain: 0.15 * v, decay: 0.4, delay: 0.11, wave: 'triangle' }];
    case 'footprint-orders': if (side === null) return [{ freq: 493.88, gain: 0.15 * v, decay: 0.32, delay: 0, wave: 'triangle' }, { freq: 493.88, gain: 0.16 * v, decay: 0.45, delay: 0.1, wave: 'triangle' }];
      return up
      ? [{ freq: 392, gain: 0.15 * v, decay: 0.32, delay: 0, wave: 'triangle' }, { freq: 587.33, gain: 0.16 * v, decay: 0.45, delay: 0.1, wave: 'triangle' }]
      : [{ freq: 587.33, gain: 0.16 * v, decay: 0.32, delay: 0, wave: 'triangle' }, { freq: 392, gain: 0.18 * v, decay: 0.45, delay: 0.1, wave: 'triangle' }];
    case 'argus': return [0, 0.26, 0.52].map(delay => ({ freq: 587.33, gain: 0.15 * v, decay: 0.4, delay, wave: 'triangle' as const }));
  }
}
