/**
 * Favourite traders kept in this browser only (`lmf.favourites`): starred from the trader card, listed in the PnL positions panel,
 * and marked on the chart with a drawn five-pointed star (`starPoints`, `splitFavouriteStars`). Pure parser, backup, undo and star
 * geometry helpers, a `localStorage`-backed store that syncs across tabs and falls back to memory when storage throws, and a pre-built
 * day -> position-id index (`FavouriteRings`) for the chart painter.
 */
import type { TraderAnswer } from './model.ts';

/** A starred trader wallet (`address`: lowercase `0x` + 40 hex; `added`: ms). Extra fields (e.g. a future `note`) are ignored when read. */
export interface Favourite { address: string; added: number }

export const FAVOURITES_MAX = 30;
export const FAVOURITES_STORE = 'lmf.favourites';
/** Outer radius (CSS px) of a favourite's star on the chart, fixed regardless of circle size. */
export const FAVOURITE_STAR_RADIUS = 4.5;
/** Inner-to-outer radius ratio of the five-pointed star (as in `--lone-star-13`). */
export const FAVOURITE_STAR_INNER = 0.45;

export type StarPoint = readonly [number, number];
export interface FavouriteDot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly gone?: boolean | number | undefined;
}
export interface StarCenter { readonly x: number; readonly y: number }
export interface FavouriteStars { readonly open: StarCenter[]; readonly closed: StarCenter[] }

const STAR_DIR: readonly StarPoint[] = Array.from({ length: 10 }, (_, i) => {
  if (i === 0) return [0, -1] as const;
  if (i === 5) return [0, 1] as const;
  const a = (i * Math.PI) / 5;
  return [Math.sin(a), -Math.cos(a)] as const;
});

const ADDRESS_RE = /^0x[0-9a-f]{40}$/i;
/** Matches a standalone 0x + 40 hex address anywhere in untrusted text without taking prefixes of 41+ hex/alphanumeric tokens. */
const BACKUP_RE = /(?<![0-9a-z])0x[0-9a-f]{40}(?![0-9a-z])/gi;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameFavourites = (a: readonly Favourite[], b: readonly Favourite[]): boolean =>
  a.length === b.length && a.every((x, i) => x.address === b[i]!.address && x.added === b[i]!.added);

/** Ten vertices of a five-pointed star centred at `(cx, cy)`, alternating outer (`radius`) and inner (`radius * innerRatio`), first straight up. */
export function starPoints(cx: number, cy: number, radius: number, innerRatio = FAVOURITE_STAR_INNER): StarPoint[] {
  const inner = radius * innerRatio;
  return STAR_DIR.map(([dx, dy], i) => {
    const r = i % 2 === 0 ? radius : inner;
    return [cx + dx * r, cy + dy * r] as const;
  });
}

/** Star centre on a circle's upper-right edge (angle −45°, distance `dotRadius + 1`). */
export function starCenter(x: number, y: number, dotRadius: number): StarCenter {
  const off = (dotRadius + 1) * Math.SQRT1_2;
  return { x: x + off, y: y - off };
}

/** Splits a set of favourite positions into open (filled) and closed (outline) star centres from `gone`. */
export function splitFavouriteStars(positions: readonly FavouriteDot[]): FavouriteStars {
  const open: StarCenter[] = [], closed: StarCenter[] = [];
  for (const pos of positions) {
    const center = starCenter(pos.x, pos.y, pos.radius);
    if (pos.gone) closed.push(center); else open.push(center);
  }
  return { open, closed };
}

/** Lowercase `0x` + 40 hex, or null for anything else. */
export const normalizeAddress = (raw: unknown): string | null =>
  typeof raw === 'string' && ADDRESS_RE.test(raw) ? raw.toLowerCase() : null;

/** Checked parser for `{ v: 1, list: Favourite[] }`: malformed input reads as `[]`, bad entries are dropped, duplicates keep the first, capped at `FAVOURITES_MAX`. */
export function readFavourites(raw: string | null): Favourite[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!isObject(parsed) || parsed.v !== 1 || !Array.isArray(parsed.list)) return [];
  const out: Favourite[] = [], seen = new Set<string>();
  for (const entry of parsed.list) {
    if (out.length >= FAVOURITES_MAX) break;
    if (!isObject(entry)) continue;
    const address = normalizeAddress(entry.address);
    if (address === null || seen.has(address)) continue;
    if (typeof entry.added !== 'number' || !Number.isFinite(entry.added) || entry.added < 0) continue;
    seen.add(address);
    out.push({ address, added: entry.added });
  }
  return out;
}

/** Every `0x` + 40 hex address found anywhere in pasted text, lowercased, deduplicated, in order of appearance. */
export function parseBackup(text: string): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const match of text.matchAll(BACKUP_RE)) {
    const address = match[0].toLowerCase();
    if (!seen.has(address)) { seen.add(address); out.push(address); }
  }
  return out;
}

/** Plain text backup: one address per line. */
export const backupText = (list: readonly Pick<Favourite, 'address'>[]): string => list.map(f => f.address).join('\n');

/** Pure undo helper: puts a removed favourite back with its old `added` timestamp unless invalid, already present, or full. */
export function restoreFavourite(list: readonly Favourite[], entry: Favourite): Favourite[] {
  const address = normalizeAddress(entry.address);
  if (address === null || !Number.isFinite(entry.added) || entry.added < 0) return [...list];
  if (list.length >= FAVOURITES_MAX || list.some(f => f.address === address)) return [...list];
  const restored: Favourite = { address, added: entry.added };
  const at = list.findIndex(f => f.added > entry.added);
  if (at < 0) return [...list, restored];
  return [...list.slice(0, at), restored, ...list.slice(at)];
}

export type FavouriteStorage = Pick<Storage, 'getItem' | 'setItem'>;
export interface StorageChange { readonly key: string | null; readonly newValue: string | null; readonly storageArea?: FavouriteStorage | null | undefined }
export interface StorageSource {
  addEventListener(type: 'storage', fn: (e: StorageChange) => void): void;
  removeEventListener(type: 'storage', fn: (e: StorageChange) => void): void;
}

const kept = (): FavouriteStorage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
const defaultEvents = (): StorageSource | null => typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;

/**
 * The visitor's favourites in this tab: read once from `localStorage`, written only when the visitor changes them, kept in agreement
 * across tabs via the `storage` event, and held in memory alone when storage is absent or throws (private mode).
 */
export class FavouriteStore {
  #list: Favourite[] = [];
  #set = new Set<string>();
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly storage: FavouriteStorage | null = kept(),
    private readonly now: () => number = Date.now,
    private readonly events: StorageSource | null = defaultEvents(),
  ) {
    let raw: string | null = null;
    try { raw = this.storage?.getItem(FAVOURITES_STORE) ?? null; } catch { /* private mode: start empty */ }
    this.#replace(readFavourites(raw));
    this.events?.addEventListener('storage', this.#onStorage);
  }

  get list(): readonly Favourite[] { return this.#list; }
  get full(): boolean { return this.#list.length >= FAVOURITES_MAX; }

  has(address: string): boolean {
    const norm = normalizeAddress(address);
    return norm !== null && this.#set.has(norm);
  }

  /** Add one address; returns false when invalid, already present, or full. */
  add(address: string): boolean {
    const norm = normalizeAddress(address);
    if (norm === null || this.#set.has(norm) || this.#list.length >= FAVOURITES_MAX) return false;
    this.#replace([...this.#list, { address: norm, added: this.now() }]);
    this.#write();
    this.#notify();
    return true;
  }

  /** Remove one address; returns true when it was present. */
  remove(address: string): boolean {
    const norm = normalizeAddress(address);
    if (norm === null || !this.#set.has(norm)) return false;
    this.#replace(this.#list.filter(f => f.address !== norm));
    this.#write();
    this.#notify();
    return true;
  }

  /** Put a removed favourite back with its old `added` timestamp; returns true when restored. */
  restore(entry: Favourite): boolean {
    const next = restoreFavourite(this.#list, entry);
    if (next.length === this.#list.length) return false;
    this.#replace(next);
    this.#write();
    this.#notify();
    return true;
  }

  /** Add as many valid, unseen addresses as fit within `FAVOURITES_MAX`; returns how many were added. */
  addMany(addresses: readonly string[]): number {
    let added = 0;
    const next = [...this.#list], seen = new Set(this.#set), at = this.now();
    for (const raw of addresses) {
      if (next.length >= FAVOURITES_MAX) break;
      const norm = normalizeAddress(raw);
      if (norm === null || seen.has(norm)) continue;
      seen.add(norm);
      next.push({ address: norm, added: at });
      added++;
    }
    if (!added) return 0;
    this.#replace(next);
    this.#write();
    this.#notify();
    return added;
  }

  onChange(fn: () => void): () => void {
    this.#listeners.add(fn);
    return () => { this.#listeners.delete(fn); };
  }

  destroy(): void { this.events?.removeEventListener('storage', this.#onStorage); }

  readonly #onStorage = (e: StorageChange): void => {
    if (e.storageArea && this.storage && e.storageArea !== this.storage) return;
    if (e.key !== null && e.key !== FAVOURITES_STORE) return;
    const next = e.key === null ? [] : readFavourites(e.newValue);
    if (sameFavourites(this.#list, next)) return;
    this.#replace(next);
    this.#notify();
  };

  #replace(next: Favourite[]): void {
    this.#list = next;
    this.#set = new Set(next.map(f => f.address));
  }

  #write(): void {
    try {
      this.storage?.setItem(FAVOURITES_STORE, JSON.stringify({ v: 1, list: this.#list }));
    } catch { /* private mode or full quota: kept in memory only */ }
  }

  #notify(): void { for (const fn of this.#listeners) fn(); }
}

function sameByDay(a: Map<string, Set<number>>, b: Map<string, Set<number>>): boolean {
  if (a.size !== b.size) return false;
  for (const [day, ids] of a) {
    const other = b.get(day);
    if (!other || other.size !== ids.size) return false;
    for (const id of ids) if (!other.has(id)) return false;
  }
  return true;
}

function sameAddresses(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const address of a) if (!b.has(address)) return false;
  return true;
}

/**
 * Day -> position-id and wallet-address index built once whenever the favourites' answers change, never per frame.
 * Same lookup shape as `Positions`'s `#traderIndex`; `key` advances only when the indexed set changes.
 */
export class FavouriteRings {
  #byDay = new Map<string, Set<number>>();
  #addresses = new Set<string>();
  #key = 'fav|0';
  #seq = 0;

  constructor(answers?: ReadonlyMap<string, TraderAnswer>) {
    if (answers) this.set(answers);
  }

  get byDay(): Map<string, Set<number>> { return this.#byDay; }
  get addresses(): ReadonlySet<string> { return this.#addresses; }
  get key(): string { return this.#key; }

  /** Rebuild the index from `answers`; returns true iff the set of starred positions or addresses changed. */
  set(answers: ReadonlyMap<string, TraderAnswer>): boolean {
    const next = new Map<string, Set<number>>();
    const nextAddresses = new Set<string>();
    for (const [key, answer] of answers) {
      const address = normalizeAddress(answer.address ?? key);
      if (address) nextAddresses.add(address);
      for (const life of answer.lives) {
        let ids = next.get(life.day);
        if (!ids) next.set(life.day, ids = new Set());
        ids.add(life.id);
      }
    }
    if (sameByDay(this.#byDay, next) && sameAddresses(this.#addresses, nextAddresses)) return false;
    this.#byDay = next;
    this.#addresses = nextAddresses;
    this.#key = `fav|${++this.#seq}`;
    return true;
  }
}
// END OF FILE src/app/positions/trader/favourites.ts
