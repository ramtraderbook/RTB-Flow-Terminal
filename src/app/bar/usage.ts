/**
 * Local-only toolbar usage tracking and explainable suggestion engine (`lmf.bar.usage`).
 *
 * Privacy & safety guarantees:
 * - Strictly local: stored under `BAR_USAGE_KEY` (`lmf.bar.usage`), listed in `LOCAL_ONLY` in
 *   `backup.ts` so it never travels in backups and never leaves this browser unless the person
 *   explicitly opts in on an AI export.
 * - Suggestion-only: never silently hides or moves any control.
 * - Cross-tab safe: each control stores a rolling 90-day bitset of active days (three 30-bit masks
 *   anchored to `epochDay`) merged via idempotent bitwise OR, plus a `clearedAt` timestamp so clearing
 *   counters in one tab prevents another open tab from resurrecting stale counts.
 */
import { BAR_CONTROLS, CONTROL_BY_ID, isControlId, type BarControlId } from './catalog.ts';
import type { BarSpec } from './spec.ts';

export const BAR_USAGE_KEY = 'lmf.bar.usage';
export const BAR_USAGE_VERSION = 1;
/** Number of rolling UTC days kept in each control's bitset (3 * 30 bits). */
export const USAGE_WINDOW_DAYS = 90;
/** Minimum distinct foreground days before suggesting any unused control to hide. */
export const MIN_DAYS_FOR_HIDE = 14;
/** Minimum hidden opens (or hidden active days) before suggesting "Show on bar". */
export const MIN_HIDDEN_OPENS_FOR_SHOW = 3;
export const MIN_HIDDEN_DAYS_FOR_SHOW = 2;
/** Days a dismissed suggestion stays suppressed. */
export const DISMISS_DAYS = 30;
/** Minimum dwell minutes that protects an active-on-load control from hide suggestions. */
export const PROTECT_DWELL_MIN = 5;

/** 90-bit rolling day bitset: bit 0 = `epochDay`, bit k = `epochDay - k` (0 <= k < 90). */
export type DayBits = readonly [number, number, number];
const ZERO_BITS: DayBits = [0, 0, 0];
const MASK30 = 0x3fffffff;

export function utcDay(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 86_400_000);
}

/** Shift a 90-bit bitset forward by `shift` days (older bits past 89 fall off). */
export function shiftBits(bits: DayBits, shift: number): DayBits {
  if (shift <= 0) return bits;
  if (shift >= USAGE_WINDOW_DAYS) return ZERO_BITS;
  const out = [0, 0, 0];
  for (let b = 0; b < USAGE_WINDOW_DAYS - shift; b++) {
    const srcWord = Math.floor(b / 30), srcBit = b % 30;
    if (((bits[srcWord]! >>> srcBit) & 1) === 0) continue;
    const dst = b + shift, dstWord = Math.floor(dst / 30), dstBit = dst % 30;
    out[dstWord] = (out[dstWord]! | (1 << dstBit)) & MASK30;
  }
  return [out[0]!, out[1]!, out[2]!];
}

/** Set bit `offset` (0 = newest day `epochDay`, up to 89). */
export function setBit(bits: DayBits, offset: number): DayBits {
  if (offset < 0 || offset >= USAGE_WINDOW_DAYS) return bits;
  const word = Math.floor(offset / 30), bit = offset % 30;
  const next: [number, number, number] = [bits[0], bits[1], bits[2]];
  next[word] = (next[word]! | (1 << bit)) & MASK30;
  return next;
}

export function orBits(a: DayBits, b: DayBits): DayBits {
  return [(a[0] | b[0]) & MASK30, (a[1] | b[1]) & MASK30, (a[2] | b[2]) & MASK30];
}

/** Count set bits within the newest `limit` days (default all 90). */
export function countBits(bits: DayBits, limit: number = USAGE_WINDOW_DAYS): number {
  const cap = Math.max(0, Math.min(USAGE_WINDOW_DAYS, limit));
  let total = 0;
  for (let i = 0; i < cap; i++) {
    const word = Math.floor(i / 30), bit = i % 30;
    if ((bits[word]! >>> bit) & 1) total++;
  }
  return total;
}

export interface ControlUsage {
  /** Distinct foreground days the control was deliberately used (button, settings, shortcut). */
  readonly days: DayBits;
  /** Distinct foreground days the control was opened while hidden off the bar. */
  readonly hiddenDays: DayBits;
  /** Distinct foreground days dwell minutes were accumulated while this feature was ON. */
  readonly dwellDays: DayBits;
  /** Coarse count of deliberate activations (capped at 10,000). */
  readonly actions: number;
  /** Coarse visible dwell minutes while this feature was ON (capped at 100,000; ages out once `dwellDays` empties). */
  readonly dwellMin: number;
  /** Count of times opened from Off the bar while hidden (capped at 1,000; ages out once `hiddenDays` empties). */
  readonly hiddenOpens: number;
}

export interface BarUsageData {
  readonly version: 1;
  /** Passive local counting is OFF by default (opt-in); cleared and paused when false. */
  readonly enabled: boolean;
  /** Monotonic timestamp of the latest `enabled` toggle so stale tabs cannot reverse an ON/OFF switch. */
  readonly prefAt: number;
  /** Epoch ms when counters were last cleared (prevents another open tab from restoring old data). */
  readonly clearedAt: number;
  /** UTC day index of bit 0 across all bitsets in this record. */
  readonly epochDay: number;
  /** Distinct foreground days the page itself was active (denominator for suggestions). */
  readonly activeDays: DayBits;
  /** Per-control usage stats. */
  readonly items: Readonly<Partial<Record<BarControlId, ControlUsage>>>;
  /** Controls the person marked "Always keep" (never suggested to hide). */
  readonly keep: readonly BarControlId[];
  /** Controls whose suggestion was dismissed, mapped to the UTC day index of dismissal. */
  readonly dismissed: Readonly<Partial<Record<BarControlId, number>>>;
}

const EMPTY_ITEM: ControlUsage = { days: ZERO_BITS, hiddenDays: ZERO_BITS, dwellDays: ZERO_BITS, actions: 0, dwellMin: 0, hiddenOpens: 0 };

export function emptyUsage(nowMs: number = Date.now(), enabled = false, clearedAt = 0, prefAt = 0): BarUsageData {
  return { version: 1, enabled, prefAt, clearedAt, epochDay: utcDay(nowMs), activeDays: ZERO_BITS, items: {}, keep: [], dismissed: {} };
}

function readBits(v: unknown): DayBits {
  if (!Array.isArray(v) || v.length !== 3) return ZERO_BITS;
  const nums = v.map(x => typeof x === 'number' && Number.isFinite(x) ? (x | 0) & MASK30 : 0);
  return [nums[0]!, nums[1]!, nums[2]!];
}

function capInt(v: unknown, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

export function readBarUsage(raw: unknown, nowMs: number = Date.now()): BarUsageData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyUsage(nowMs);
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : false;
  const prefAt = typeof obj.prefAt === 'number' && Number.isFinite(obj.prefAt) && obj.prefAt >= 0 ? Math.floor(obj.prefAt) : 0;
  const clearedAt = typeof obj.clearedAt === 'number' && Number.isFinite(obj.clearedAt) && obj.clearedAt >= 0 ? Math.floor(obj.clearedAt) : 0;
  const today = utcDay(nowMs);
  const savedEpoch = typeof obj.epochDay === 'number' && Number.isInteger(obj.epochDay) && obj.epochDay > 0 ? obj.epochDay : today;
  const shift = Math.max(0, today - savedEpoch);
  const epochDay = Math.max(today, savedEpoch);

  const activeDays = shiftBits(readBits(obj.activeDays), shift);
  const items: Partial<Record<BarControlId, ControlUsage>> = {};
  if (obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)) {
    for (const [k, v] of Object.entries(obj.items as Record<string, unknown>)) {
      if (!isControlId(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      const rec = v as Record<string, unknown>;
      const days = shiftBits(readBits(rec.days), shift);
      const hiddenDays = shiftBits(readBits(rec.hiddenDays), shift);
      const rawDwellMin = capInt(rec.dwellMin, 100_000);
      // Backward compatibility: seed dwellDays from saved epoch if a legacy record has dwellMin without dwellDays.
      const rawDwellDays = rec.dwellDays !== undefined ? readBits(rec.dwellDays) : rawDwellMin > 0 ? setBit(ZERO_BITS, 0) : ZERO_BITS;
      const dwellDays = shiftBits(rawDwellDays, shift);
      const dwellMin = countBits(dwellDays) > 0 ? rawDwellMin : 0;
      const hiddenOpens = countBits(hiddenDays) > 0 ? capInt(rec.hiddenOpens, 1_000) : 0;
      const actions = countBits(days) > 0 ? capInt(rec.actions, 10_000) : 0;
      items[k] = { days, hiddenDays, dwellDays, actions, dwellMin, hiddenOpens };
    }
  }
  const keepSet = new Set<BarControlId>();
  if (Array.isArray(obj.keep)) for (const id of obj.keep) if (isControlId(id)) keepSet.add(id);

  const dismissed: Partial<Record<BarControlId, number>> = {};
  if (obj.dismissed && typeof obj.dismissed === 'object' && !Array.isArray(obj.dismissed)) {
    for (const [k, v] of Object.entries(obj.dismissed as Record<string, unknown>)) {
      if (!isControlId(k) || typeof v !== 'number' || !Number.isInteger(v)) continue;
      if (epochDay - v < DISMISS_DAYS) dismissed[k] = v;
    }
  }
  return { version: 1, enabled, prefAt, clearedAt, epochDay, activeDays, items, keep: [...keepSet], dismissed };
}

/** Align `u` to `targetEpoch` without losing history newer than 90 days; expires stale counters once their 90-day bitsets empty. */
function alignEpoch(u: BarUsageData, targetEpoch: number): BarUsageData {
  const shift = targetEpoch - u.epochDay;
  if (shift <= 0) return u;
  const items: Partial<Record<BarControlId, ControlUsage>> = {};
  for (const [k, v] of Object.entries(u.items) as [BarControlId, ControlUsage][]) {
    const days = shiftBits(v.days, shift);
    const hiddenDays = shiftBits(v.hiddenDays, shift);
    const dwellDays = shiftBits(v.dwellDays, shift);
    items[k] = {
      days,
      hiddenDays,
      dwellDays,
      actions: countBits(days) > 0 ? v.actions : 0,
      dwellMin: countBits(dwellDays) > 0 ? v.dwellMin : 0,
      hiddenOpens: countBits(hiddenDays) > 0 ? v.hiddenOpens : 0,
    };
  }
  return { ...u, epochDay: targetEpoch, activeDays: shiftBits(u.activeDays, shift), items };
}

/**
 * Cross-tab idempotent merge:
 * - Resolves the `enabled` preference independently via monotonic `prefAt` so toggling off -> on in Tab A
 *   cannot be reversed by a stale Tab B.
 * - If one side has a newer `clearedAt`, that side's counters win cleanly (no stale resurrection).
 * - Otherwise align epochs, bitwise-OR day bitsets, and take max on coarse monotonic counters.
 */
export function mergeBarUsage(stored: BarUsageData, local: BarUsageData): BarUsageData {
  const prefFromStored = stored.prefAt > local.prefAt;
  const enabled = prefFromStored ? stored.enabled : local.enabled;
  const prefAt = Math.max(stored.prefAt, local.prefAt);

  if (stored.clearedAt > local.clearedAt) {
    return enabled === stored.enabled && prefAt === stored.prefAt ? stored : { ...stored, enabled, prefAt };
  }
  if (local.clearedAt > stored.clearedAt) {
    return enabled === local.enabled && prefAt === local.prefAt ? local : { ...local, enabled, prefAt };
  }
  if (!enabled) {
    return emptyUsage(Math.max(stored.epochDay, local.epochDay) * 86_400_000, false, Math.max(stored.clearedAt, local.clearedAt), prefAt);
  }
  const epoch = Math.max(stored.epochDay, local.epochDay);
  const a = alignEpoch(stored, epoch), b = alignEpoch(local, epoch);
  const items: Partial<Record<BarControlId, ControlUsage>> = {};
  const ids = new Set<BarControlId>([...Object.keys(a.items) as BarControlId[], ...Object.keys(b.items) as BarControlId[]]);
  for (const id of ids) {
    const ia = a.items[id] ?? EMPTY_ITEM, ib = b.items[id] ?? EMPTY_ITEM;
    const days = orBits(ia.days, ib.days);
    const hiddenDays = orBits(ia.hiddenDays, ib.hiddenDays);
    const dwellDays = orBits(ia.dwellDays, ib.dwellDays);
    items[id] = {
      days,
      hiddenDays,
      dwellDays,
      actions: countBits(days) > 0 ? Math.min(10_000, Math.max(ia.actions, ib.actions)) : 0,
      dwellMin: countBits(dwellDays) > 0 ? Math.min(100_000, Math.max(ia.dwellMin, ib.dwellMin)) : 0,
      hiddenOpens: countBits(hiddenDays) > 0 ? Math.min(1_000, Math.max(ia.hiddenOpens, ib.hiddenOpens)) : 0,
    };
  }
  const keep = [...new Set([...a.keep, ...b.keep])];
  const dismissed: Partial<Record<BarControlId, number>> = { ...a.dismissed };
  for (const [k, v] of Object.entries(b.dismissed) as [BarControlId, number][]) {
    if (dismissed[k] === undefined || v > dismissed[k]!) dismissed[k] = v;
  }
  return {
    version: 1,
    enabled,
    prefAt,
    clearedAt: Math.max(a.clearedAt, b.clearedAt),
    epochDay: epoch,
    activeDays: orBits(a.activeDays, b.activeDays),
    items,
    keep,
    dismissed,
  };
}

/** Record today as a foreground active day. */
export function touchActiveDay(usage: BarUsageData, nowMs: number = Date.now()): BarUsageData {
  if (!usage.enabled) return usage;
  const today = utcDay(nowMs);
  const aligned = alignEpoch(usage, today);
  const nextDays = setBit(aligned.activeDays, Math.max(0, aligned.epochDay - today));
  if (nextDays[0] === aligned.activeDays[0] && nextDays[1] === aligned.activeDays[1] && nextDays[2] === aligned.activeDays[2] && aligned === usage) return usage;
  return { ...aligned, activeDays: nextDays };
}

/** Record a deliberate user interaction with `controlId` (`fromHidden`: opened while hidden off the bar). */
export function recordControlUse(usage: BarUsageData, controlId: BarControlId, nowMs: number = Date.now(), fromHidden = false): BarUsageData {
  if (!usage.enabled || !CONTROL_BY_ID.has(controlId)) return usage;
  const today = utcDay(nowMs);
  const aligned = touchActiveDay(usage, nowMs);
  const offset = Math.max(0, aligned.epochDay - today);
  const prev = aligned.items[controlId] ?? EMPTY_ITEM;
  const next: ControlUsage = {
    days: setBit(prev.days, offset),
    hiddenDays: fromHidden ? setBit(prev.hiddenDays, offset) : prev.hiddenDays,
    dwellDays: prev.dwellDays,
    actions: Math.min(10_000, prev.actions + 1),
    dwellMin: prev.dwellMin,
    hiddenOpens: fromHidden ? Math.min(1_000, prev.hiddenOpens + 1) : prev.hiddenOpens,
  };
  return { ...aligned, items: { ...aligned.items, [controlId]: next } };
}

/** Record coarse foreground dwell minutes for controls whose features are currently ON while visible. */
export function recordDwellMinutes(usage: BarUsageData, activeIds: readonly BarControlId[], minutes: number, nowMs: number = Date.now()): BarUsageData {
  if (!usage.enabled || minutes <= 0 || !activeIds.length) return usage;
  const today = utcDay(nowMs);
  const aligned = touchActiveDay(usage, nowMs);
  const offset = Math.max(0, aligned.epochDay - today);
  const items: Partial<Record<BarControlId, ControlUsage>> = { ...aligned.items };
  let changed = false;
  for (const id of activeIds) {
    if (!CONTROL_BY_ID.has(id)) continue;
    const prev = items[id] ?? EMPTY_ITEM;
    const nextMin = Math.min(100_000, prev.dwellMin + Math.floor(minutes));
    const nextDwellDays = setBit(prev.dwellDays, offset);
    if (nextMin !== prev.dwellMin || nextDwellDays[0] !== prev.dwellDays[0] || nextDwellDays[1] !== prev.dwellDays[1] || nextDwellDays[2] !== prev.dwellDays[2]) {
      items[id] = { ...prev, dwellMin: nextMin, dwellDays: nextDwellDays };
      changed = true;
    }
  }
  return changed ? { ...aligned, items } : aligned;
}

export function markAlwaysKeep(usage: BarUsageData, controlId: BarControlId): BarUsageData {
  if (usage.keep.includes(controlId)) return usage;
  return { ...usage, keep: [...usage.keep, controlId] };
}

export function dismissSuggestion(usage: BarUsageData, controlId: BarControlId, nowMs: number = Date.now()): BarUsageData {
  const today = utcDay(nowMs);
  return { ...usage, dismissed: { ...usage.dismissed, [controlId]: today } };
}

export function setUsageEnabled(usage: BarUsageData, enabled: boolean, nowMs: number = Date.now()): BarUsageData {
  const prefAt = Math.max(nowMs, usage.prefAt + 1);
  if (!enabled) return emptyUsage(nowMs, false, Math.max(nowMs, usage.clearedAt + 1), prefAt);
  return touchActiveDay({ ...usage, enabled: true, prefAt }, nowMs);
}

export function clearUsage(usage: BarUsageData, nowMs: number = Date.now(), enabled: boolean = usage.enabled): BarUsageData {
  return emptyUsage(nowMs, enabled, Math.max(nowMs, usage.clearedAt + 1), usage.prefAt);
}

/** ---- Explainable Suggestions ------------------------------------------------------------------------------------------------ */

export interface BarSuggestion {
  readonly kind: 'show' | 'hide';
  readonly controlId: BarControlId;
  /** Evidence numbers for localized formatting. */
  readonly activeDays: number;
  readonly hiddenOpens: number;
}

/**
 * Compute gentle, asymmetric suggestions:
 * - Promote (`show`): lower threshold — if a hidden control was opened >= 3 times (or on >= 2 distinct days).
 * - Demote (`hide`): requires >= 14 distinct foreground active days, never pinned, eligible (`suggestHide`),
 *   not currently ON, not in sticky `keep`, not dismissed, and 0 used days + < 5 dwell minutes.
 */
export function computeBarSuggestions(
  usage: BarUsageData,
  spec: BarSpec,
  availableIds: ReadonlySet<BarControlId>,
  activeIds: ReadonlySet<BarControlId>,
  nowMs: number = Date.now(),
): BarSuggestion[] {
  if (!usage.enabled) return [];
  const today = utcDay(nowMs);
  const aligned = alignEpoch(usage, today);
  const totalActiveDays = countBits(aligned.activeDays);
  const hiddenSet = new Set(spec.hidden);
  const keepSet = new Set(aligned.keep);
  const isDismissed = (id: BarControlId): boolean => {
    const at = aligned.dismissed[id];
    return at !== undefined && today - at < DISMISS_DAYS;
  };

  const promote: BarSuggestion[] = [];
  const demote: BarSuggestion[] = [];

  for (const def of BAR_CONTROLS) {
    if (!availableIds.has(def.id) || isDismissed(def.id)) continue;
    const stat = aligned.items[def.id] ?? EMPTY_ITEM;
    if (hiddenSet.has(def.id)) {
      const hDays = countBits(stat.hiddenDays);
      if (stat.hiddenOpens >= MIN_HIDDEN_OPENS_FOR_SHOW || hDays >= MIN_HIDDEN_DAYS_FOR_SHOW) {
        promote.push({ kind: 'show', controlId: def.id, activeDays: hDays, hiddenOpens: stat.hiddenOpens });
      }
      continue;
    }
    if (totalActiveDays < MIN_DAYS_FOR_HIDE) continue;
    if (def.pinned || !def.suggestHide || activeIds.has(def.id) || keepSet.has(def.id)) continue;
    const usedDays = countBits(stat.days);
    if (usedDays === 0 && stat.dwellMin < PROTECT_DWELL_MIN) {
      demote.push({ kind: 'hide', controlId: def.id, activeDays: totalActiveDays, hiddenOpens: 0 });
    }
  }

  return [...promote, ...demote];
}

/** Coarse, privacy-respecting usage summary exported ONLY when the person explicitly opts in. */
export interface UsageSummaryEntry {
  readonly id: BarControlId;
  readonly daysUsed: number;
  readonly dwellMin: number;
  readonly hiddenOpens: number;
  readonly alwaysKeep?: boolean;
}

export function usageSummaryForAi(usage: BarUsageData, availableIds: ReadonlySet<BarControlId>, nowMs: number = Date.now()): { activeDays: number; items: UsageSummaryEntry[] } {
  const aligned = alignEpoch(usage, utcDay(nowMs));
  const keepSet = new Set(aligned.keep);
  const items: UsageSummaryEntry[] = [];
  for (const def of BAR_CONTROLS) {
    if (!availableIds.has(def.id)) continue;
    const stat = aligned.items[def.id] ?? EMPTY_ITEM;
    const daysUsed = countBits(stat.days);
    if (daysUsed > 0 || stat.dwellMin > 0 || stat.hiddenOpens > 0 || keepSet.has(def.id)) {
      items.push({
        id: def.id,
        daysUsed,
        dwellMin: stat.dwellMin,
        hiddenOpens: stat.hiddenOpens,
        ...(keepSet.has(def.id) ? { alwaysKeep: true } : {}),
      });
    }
  }
  return { activeDays: countBits(aligned.activeDays), items };
}

/** Stateful localStorage-backed tracker with 30s/visibility flush and cross-tab storage sync. */
export class BarUsageTracker {
  #data: BarUsageData;
  #dirty = false;
  #timer: ReturnType<typeof setInterval> | null = null;
  #lastDwellAt = Date.now();
  #onChange: () => void = () => {};
  #getActive: () => readonly BarControlId[] = () => [];
  #onVis: (() => void) | null = null;
  #onStorage: ((e: StorageEvent) => void) | null = null;

  constructor(private storage: Storage | null = safeStorage()) {
    this.#data = this.#readFromStorage();
    if (this.#data.enabled && typeof document !== 'undefined' && document.visibilityState !== 'hidden') {
      const touched = touchActiveDay(this.#data);
      if (touched !== this.#data) { this.#data = touched; this.#dirty = true; }
    }
  }

  get data(): BarUsageData { return this.#data; }

  start(getActive: () => readonly BarControlId[], onChange: () => void): void {
    this.#getActive = getActive;
    this.#onChange = onChange;
    this.#lastDwellAt = Date.now();
    if (typeof window === 'undefined') return;
    this.#timer = setInterval(() => this.#tick(), 30_000);
    this.#onVis = () => {
      if (document.visibilityState === 'hidden') { this.#sampleDwell(); this.flush(); }
      else {
        this.#lastDwellAt = Date.now();
        if (this.#data.enabled) {
          const next = touchActiveDay(this.#data);
          if (next !== this.#data) { this.#data = next; this.#dirty = true; }
        }
      }
    };
    document.addEventListener('visibilitychange', this.#onVis);
    window.addEventListener('pagehide', this.#onVis);
    this.#onStorage = (e: StorageEvent) => {
      if (e.key !== BAR_USAGE_KEY) return;
      const wasEnabled = this.#data.enabled;
      const incoming = this.#readFromStorage();
      this.#data = mergeBarUsage(incoming, this.#data);
      if (!wasEnabled && this.#data.enabled) this.#lastDwellAt = Date.now();
      this.#onChange();
    };
    window.addEventListener('storage', this.#onStorage);
  }

  destroy(): void {
    this.flush();
    if (this.#timer !== null) { clearInterval(this.#timer); this.#timer = null; }
    if (this.#onVis && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.#onVis);
      window.removeEventListener('pagehide', this.#onVis);
    }
    if (this.#onStorage && typeof window !== 'undefined') window.removeEventListener('storage', this.#onStorage);
  }

  noteUse(controlId: BarControlId, fromHidden = false): void {
    if (!this.#data.enabled) return;
    const next = recordControlUse(this.#data, controlId, Date.now(), fromHidden);
    if (next !== this.#data) { this.#data = next; this.#dirty = true; if (fromHidden) this.#onChange(); }
  }

  setEnabled(enabled: boolean): void {
    const now = Date.now();
    this.#lastDwellAt = now;
    this.#data = setUsageEnabled(this.#data, enabled, now);
    this.#dirty = true;
    this.flush();
    this.#onChange();
  }

  clear(): void {
    const now = Date.now();
    this.#lastDwellAt = now;
    this.#data = clearUsage(this.#data, now, this.#data.enabled);
    this.#dirty = true;
    this.flush();
    this.#onChange();
  }

  alwaysKeep(controlId: BarControlId): void {
    this.#data = markAlwaysKeep(this.#data, controlId);
    this.#dirty = true;
    this.flush();
    this.#onChange();
  }

  dismiss(controlId: BarControlId): void {
    this.#data = dismissSuggestion(this.#data, controlId, Date.now());
    this.#dirty = true;
    this.flush();
    this.#onChange();
  }

  flush(): void {
    if (!this.#dirty || !this.storage) return;
    try {
      const stored = this.#readFromStorage();
      const merged = mergeBarUsage(stored, this.#data);
      this.#data = merged;
      this.storage.setItem(BAR_USAGE_KEY, JSON.stringify(merged));
      this.#dirty = false;
    } catch { /* storage full or unavailable */ }
  }

  #tick(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.#sampleDwell();
    this.flush();
  }

  #sampleDwell(): void {
    const now = Date.now();
    if (!this.#data.enabled) { this.#lastDwellAt = now; return; }
    const elapsedMin = Math.floor((now - this.#lastDwellAt) / 60_000);
    if (elapsedMin <= 0) return;
    this.#lastDwellAt += elapsedMin * 60_000;
    const active = this.#getActive();
    if (!active.length) return;
    const next = recordDwellMinutes(this.#data, active, Math.min(elapsedMin, 5), now);
    if (next !== this.#data) { this.#data = next; this.#dirty = true; }
  }

  #readFromStorage(): BarUsageData {
    if (!this.storage) return emptyUsage();
    try {
      const raw = this.storage.getItem(BAR_USAGE_KEY);
      return raw ? readBarUsage(JSON.parse(raw)) : emptyUsage();
    } catch { return emptyUsage(); }
  }
}

function safeStorage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
