/**
 * Fetches each favourite trader's BTC record from the levels service (`TraderSource.ask(address)`), bounded so the server is never
 * hammered: at most once per 30 minutes per address, at most 2 requests in flight at once, and only while active (layer on, BTC, pass).
 * `busy` retries that address after 60 s, `failed` after 5 min, and `refused` halts all requests until the pass changes.
 */
import { FavouriteRings, type FavouriteStore } from './favourites.ts';
import type { TraderAnswer } from './model.ts';
import type { Asked } from './source.ts';

export const FAVOURITE_REFRESH_MS = 30 * 60_000;
export const FAVOURITE_BUSY_MS = 60_000;
export const FAVOURITE_FAILED_MS = 5 * 60_000;
export const FAVOURITE_CONCURRENCY = 2;

/** True only while the PnL positions layer is drawn on BTC with an active Plus pass. */
export const favouritesActive = (drawn: boolean, coin: string, pass: string | null): boolean =>
  drawn && coin === 'BTC' && pass !== null && pass.length > 0;

export interface FavouriteSourceDeps {
  store: FavouriteStore;
  ask: (address: string) => Promise<Asked>;
  now?: () => number;
  /** Current pass token (null when absent): a refusal clears once this changes to a new non-null pass. */
  pass?: () => string | null;
}

interface Entry {
  answer: TraderAnswer | null;
  nextAt: number;
  inFlight: boolean;
}

export class FavouriteSource {
  readonly store: FavouriteStore;
  readonly #ask: (address: string) => Promise<Asked>;
  readonly #now: () => number;
  readonly #pass: (() => string | null) | undefined;
  readonly #entries = new Map<string, Entry>();
  readonly #answers = new Map<string, TraderAnswer>();
  readonly #rings = new FavouriteRings();
  readonly #changeListeners = new Set<() => void>();
  readonly #updateListeners = new Set<() => void>();
  readonly #offStore: () => void;
  #active = false;
  #inFlight = 0;
  #refused = false;
  #refusedPass: string | null = null;

  constructor(deps: FavouriteSourceDeps) {
    this.store = deps.store;
    this.#ask = deps.ask;
    this.#now = deps.now ?? Date.now;
    this.#pass = deps.pass;
    this.#offStore = this.store.onChange(() => { this.#onStoreChange(); });
  }

  get rings(): FavouriteRings { return this.#rings; }
  get answers(): ReadonlyMap<string, TraderAnswer> { return this.#answers; }
  get active(): boolean { return this.#active; }
  get refused(): boolean { return this.#refused; }

  /** The last valid answer kept for `address`, or null if none yet. */
  answer(address: string): TraderAnswer | null { return this.#answers.get(address) ?? null; }
  /** True while `address` has no answer yet and is in flight or queued while active (not refused). */
  pending(address: string): boolean {
    if (this.#answers.has(address)) return false;
    return this.#entries.get(address)?.inFlight === true || (this.#active && !this.#refused);
  }

  /** Called only when the map rings' index (`rings.byDay` / `rings.key`) actually changes. */
  onChange(fn: () => void): () => void {
    this.#changeListeners.add(fn);
    return () => { this.#changeListeners.delete(fn); };
  }

  /** Called whenever any answer arrives, is dropped, active state flips, or refusal changes (for the list's counts). */
  onUpdate(fn: () => void): () => void {
    this.#updateListeners.add(fn);
    return () => { this.#updateListeners.delete(fn); };
  }

  /** Drive fetching when the layer, coin, replay, pass or 60 s cadence ticks. When `active` is false, asks nothing and keeps answers. */
  sync(active: boolean): void {
    const wasActive = this.#active;
    this.#active = active;
    if (!active) {
      if (wasActive) this.#emitUpdate();
      return;
    }
    const wasRefused = this.#refused;
    this.#checkPass();
    if (!wasActive || wasRefused !== this.#refused) this.#emitUpdate();
    this.#pump();
  }

  destroy(): void {
    this.#offStore();
    this.#active = false;
  }

  #checkPass(): void {
    if (!this.#refused || !this.#pass) return;
    const current = this.#pass();
    if (current !== null && current !== this.#refusedPass) {
      this.#refused = false;
      this.#refusedPass = null;
    }
  }

  #onStoreChange(): void {
    let dropped = false;
    for (const address of [...this.#entries.keys()]) {
      if (!this.store.has(address)) {
        this.#entries.delete(address);
        if (this.#answers.delete(address)) dropped = true;
      }
    }
    if (dropped) {
      if (this.#rings.set(this.#answers)) this.#emitChange();
      this.#emitUpdate();
    }
    if (this.#active) {
      const wasRefused = this.#refused;
      this.#checkPass();
      if (wasRefused !== this.#refused) this.#emitUpdate();
      this.#pump();
    }
  }

  #pump(): void {
    if (!this.#active || this.#refused) return;
    const now = this.#now();
    for (const fav of this.store.list) {
      if (this.#inFlight >= FAVOURITE_CONCURRENCY || this.#refused || !this.#active) break;
      const existing = this.#entries.get(fav.address);
      if (existing && (existing.inFlight || now < existing.nextAt)) continue;
      const entry: Entry = existing ?? { answer: null, nextAt: -Infinity, inFlight: false };
      entry.inFlight = true;
      this.#entries.set(fav.address, entry);
      this.#inFlight++;
      const reqPass = this.#pass?.() ?? null;
      void this.#runAsk(fav.address, entry, reqPass);
    }
  }

  async #runAsk(address: string, entry: Entry, reqPass: string | null): Promise<void> {
    let result: Asked;
    try {
      result = await this.#ask(address);
    } catch {
      result = 'failed';
    }
    this.#inFlight--;
    entry.inFlight = false;
    // Drop the answer if this favourite was removed (or replaced) while the request was in flight.
    if (this.#entries.get(address) !== entry || !this.store.has(address)) {
      this.#pump();
      return;
    }
    const at = this.#now();
    if (result === 'refused') {
      const currentPass = this.#pass?.() ?? null;
      if (!this.#pass || currentPass === reqPass) {
        this.#refused = true;
        this.#refusedPass = reqPass;
        this.#emitUpdate();
        return;
      }
      this.#pump();
      return;
    }
    if (result === 'busy') {
      entry.nextAt = at + FAVOURITE_BUSY_MS;
      this.#pump();
      return;
    }
    if (result === 'failed') {
      entry.nextAt = at + FAVOURITE_FAILED_MS;
      this.#pump();
      return;
    }
    entry.answer = result;
    entry.nextAt = at + FAVOURITE_REFRESH_MS;
    this.#answers.set(address, result);
    if (this.#rings.set(this.#answers)) this.#emitChange();
    this.#emitUpdate();
    this.#pump();
  }

  #emitChange(): void { for (const fn of this.#changeListeners) fn(); }
  #emitUpdate(): void { for (const fn of this.#updateListeners) fn(); }
}
// END OF FILE src/app/positions/trader/favourite-source.ts
