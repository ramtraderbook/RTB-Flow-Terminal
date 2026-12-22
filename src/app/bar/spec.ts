/**
 * Declarative desktop top-bar specification (`hlm-bar-v1`), pure validation, immutable editing
 * operations, one-shape-per-row layout planning, and AI proposal parsing/diffing.
 *
 * Storage rules:
 * - Stored in `localStorage` under `BAR_SPEC_KEY` (`hlm-bar-v1`), portable in full Backup (`backup.ts`),
 *   independent of chart Layouts (`hlm-layouts-v1`) and ignored on phones / compact bars (`compactBar()`).
 * - Unknown ids are dropped; pinned controls stay visible; non-cross-deck controls stay in their home
 *   deck; `tools` stays last (it anchors the fold key); newly shipped catalog controls absent from both
 *   `decks` and `hidden` are automatically inserted into their factory home deck so users never miss
 *   new features.
 */
import {
  BAR_CONTROLS, BUILTIN_DECK_IDS, CONTROL_BY_ID, CUSTOM_DECK_IDS,
  canPlaceInDeck, isBuiltinDeckId, isControlId, isCustomDeckId,
  type BarControlId, type BarDeckId, type BuiltinDeckId, type CustomDeckId,
} from './catalog.ts';

export const BAR_SPEC_KEY = 'hlm-bar-v1';
export const BAR_SPEC_VERSION = 1;
export const MAX_CUSTOM_DECKS = CUSTOM_DECK_IDS.length; // 2
export const MAX_DECK_TITLE = 24;
export const MAX_ITEMS_PER_CUSTOM_DECK = 12;
export const MAX_PASTE_CHARS = 65_536;
export const MAX_PROPOSAL_DECKS = 32;
export const MAX_PROPOSAL_ITEMS_PER_DECK = 64;
export const MAX_PROPOSAL_HIDDEN = 128;
export const MAX_PROPOSAL_WARNINGS = 8;

export interface BarDeckSpec {
  readonly id: BarDeckId;
  /** User-chosen title (optional for custom decks — localized fallback rendered if absent; optional override for built-in decks). Plain text, <= 24 chars. */
  readonly title?: string;
  /** Ordered control ids inside this deck. */
  readonly items: readonly BarControlId[];
}

export interface BarSpec {
  readonly version: 1;
  /** Ordered decks; `tools` is always trailing. */
  readonly decks: readonly BarDeckSpec[];
  /** Controls explicitly hidden from the bar (never includes pinned controls). */
  readonly hidden: readonly BarControlId[];
  /** Monotonic revision incremented on committed saves (detects stale proposals across tabs/prompts). */
  readonly rev: number;
}

/** Normalize a user-supplied deck title: strips control/bidi chars, collapses spaces, trims to <= MAX_DECK_TITLE; null if empty. */
export function cleanDeckTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw
    .replace(/[\u0000-\u001F\u007F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DECK_TITLE)
    .trim();
  return s ? s : null;
}

/** Factory default desktop top bar specification (matches the stock cockpit deck-for-deck). */
export function defaultBarSpec(rev = 0): BarSpec {
  const byDeck = new Map<BuiltinDeckId, BarControlId[]>();
  for (const id of BUILTIN_DECK_IDS) byDeck.set(id, []);
  for (const def of BAR_CONTROLS) byDeck.get(def.homeDeck)!.push(def.id);
  return {
    version: 1,
    decks: BUILTIN_DECK_IDS.map(id => ({ id, items: byDeck.get(id)! })),
    hidden: [],
    rev: Number.isInteger(rev) && rev >= 0 ? rev : 0,
  };
}

/** Whether `spec` matches the factory default arrangement (ignoring `rev`). */
export function isDefaultBarSpec(spec: BarSpec): boolean {
  if (spec.hidden.length > 0) return false;
  const def = defaultBarSpec();
  if (spec.decks.length !== def.decks.length) return false;
  for (let i = 0; i < def.decks.length; i++) {
    const a = spec.decks[i]!, b = def.decks[i]!;
    if (a.id !== b.id || a.title !== undefined || a.items.length !== b.items.length) return false;
    for (let j = 0; j < a.items.length; j++) if (a.items[j] !== b.items[j]) return false;
  }
  return true;
}

/** Whether the user has reordered decks away from the factory sequence (or added a custom deck). */
export function hasCustomDeckOrder(spec: BarSpec): boolean {
  if (spec.decks.some(d => isCustomDeckId(d.id))) return true;
  if (spec.decks.length !== BUILTIN_DECK_IDS.length) return true;
  for (let i = 0; i < BUILTIN_DECK_IDS.length; i++) if (spec.decks[i]!.id !== BUILTIN_DECK_IDS[i]) return true;
  return false;
}

/**
 * Validate and normalize an arbitrary JSON value into a legal, idempotent `BarSpec`.
 * - Drops unknown ids and duplicates.
 * - Keeps pinned controls visible; keeps non-cross-deck controls in their home deck.
 * - Caps custom decks to `MAX_CUSTOM_DECKS` and enforces `tools` as the last deck.
 * - Places newly shipped catalog controls absent from both `decks` and `hidden` into their home deck.
 */
export function readBarSpec(raw: unknown): BarSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultBarSpec();
  const obj = raw as Record<string, unknown>;
  const rev = typeof obj.rev === 'number' && Number.isInteger(obj.rev) && obj.rev >= 0 && obj.rev < 1_000_000_000 ? obj.rev : 0;
  const rawDecks = Array.isArray(obj.decks) ? obj.decks : null;
  if (!rawDecks) return defaultBarSpec(rev);

  const placed = new Set<BarControlId>();
  const hiddenSet = new Set<BarControlId>();
  const decks: { id: BarDeckId; title?: string; items: BarControlId[] }[] = [];
  const seenDecks = new Set<BarDeckId>();
  let customCount = 0;

  // Read explicit hidden list first (pinned items cannot be hidden).
  if (Array.isArray(obj.hidden)) {
    for (const h of obj.hidden) {
      if (!isControlId(h)) continue;
      if (CONTROL_BY_ID.get(h)?.pinned) continue;
      hiddenSet.add(h);
    }
  }

  for (const entry of rawDecks) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const id = e.id;
    let deckId: BarDeckId | null = null;
    if (isBuiltinDeckId(id)) {
      if (seenDecks.has(id)) continue;
      deckId = id;
    } else if (isCustomDeckId(id)) {
      if (seenDecks.has(id) || customCount >= MAX_CUSTOM_DECKS) continue;
      deckId = id;
      customCount++;
    } else continue;

    seenDecks.add(deckId);
    const title = cleanDeckTitle(e.title) ?? undefined;
    decks.push({ id: deckId, ...(title ? { title } : {}), items: [] });
    const target = decks[decks.length - 1]!;
    const maxItems = isCustomDeckId(deckId) ? MAX_ITEMS_PER_CUSTOM_DECK : BAR_CONTROLS.length;
    if (Array.isArray(e.items)) {
      for (const item of e.items) {
        if (!isControlId(item) || placed.has(item)) continue;
        if (!canPlaceInDeck(item, deckId)) continue;
        if (target.items.length >= maxItems) continue;
        // A control listed explicitly in a deck takes precedence over being listed in hidden.
        hiddenSet.delete(item);
        placed.add(item);
        target.items.push(item);
      }
    }
  }

  const hadPlusDeck = seenDecks.has('plus');
  // Ensure every built-in deck exists (in default order for any missing ones).
  for (const id of BUILTIN_DECK_IDS) {
    if (!seenDecks.has(id)) {
      seenDecks.add(id);
      decks.push({ id, items: [] });
    }
  }
  // Legacy spec migration: saved bars created before the dedicated `plus` deck existed left `positions` in `chart`; move it into `plus`.
  if (!hadPlusDeck) {
    const chartDeck = decks.find(d => d.id === 'chart');
    const plusDeck = decks.find(d => d.id === 'plus');
    const posIdx = chartDeck ? chartDeck.items.indexOf('positions') : -1;
    if (chartDeck && plusDeck && posIdx >= 0 && !plusDeck.items.includes('positions')) {
      chartDeck.items.splice(posIdx, 1);
      plusDeck.items.push('positions');
    }
  }

  // Pin `tools` to the trailing position (it hosts the fold arrow and Classic minimize key).
  const toolsIdx = decks.findIndex(d => d.id === 'tools');
  if (toolsIdx >= 0 && toolsIdx !== decks.length - 1) {
    const [tools] = decks.splice(toolsIdx, 1);
    decks.push(tools!);
  }

  // Insert newly shipped (or unplaced pinned) catalog controls into their factory home deck.
  const deckMap = new Map(decks.map(d => [d.id, d]));
  const def = defaultBarSpec();
  const defIndex = new Map<BarControlId, number>();
  for (const d of def.decks) d.items.forEach((id, i) => defIndex.set(id, i));

  for (const c of BAR_CONTROLS) {
    if (placed.has(c.id)) continue;
    if (hiddenSet.has(c.id) && !c.pinned) continue;
    hiddenSet.delete(c.id);
    const home = deckMap.get(c.homeDeck)!;
    const want = defIndex.get(c.id) ?? home.items.length;
    // Insert right after the last earlier sibling from factory order that is still in home, or at start/end cleanly.
    let at = home.items.length;
    for (let i = 0; i < home.items.length; i++) {
      const siblingDef = defIndex.get(home.items[i]!);
      if (siblingDef !== undefined && siblingDef > want) { at = i; break; }
    }
    home.items.splice(at, 0, c.id);
    placed.add(c.id);
  }

  // Canonicalize hidden list order by catalog order for idempotent serialization.
  const hidden = BAR_CONTROLS.map(c => c.id).filter(id => hiddenSet.has(id) && !placed.has(id));
  return { version: 1, decks, hidden, rev };
}

/** Load the saved bar spec from storage (or factory default on missing/invalid/unavailable storage). */
export function loadBarSpec(storage: Pick<Storage, 'getItem'> | null = safeLocalStorage()): BarSpec {
  if (!storage) return defaultBarSpec();
  try {
    const raw = storage.getItem(BAR_SPEC_KEY);
    if (!raw) return defaultBarSpec();
    return readBarSpec(JSON.parse(raw));
  } catch {
    return defaultBarSpec();
  }
}

/** Save a committed bar spec (bumping `rev`), returning the saved spec. Preserves `rev` across Reset so older proposals remain stale. */
export function saveBarSpec(spec: BarSpec, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeLocalStorage()): BarSpec {
  const clean = readBarSpec({ ...spec, rev: spec.rev + 1 });
  if (!storage) return clean;
  try {
    storage.setItem(BAR_SPEC_KEY, JSON.stringify(clean));
  } catch { /* storage full or unavailable */ }
  return clean;
}

function safeLocalStorage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

/** ---- Immutable editing operations ------------------------------------------------------------------------------------------- */

/** Move a deck to `toIndex` (clamped before the trailing `tools` deck). */
export function moveDeck(spec: BarSpec, deckId: BarDeckId, toIndex: number): BarSpec {
  if (deckId === 'tools') return spec;
  const from = spec.decks.findIndex(d => d.id === deckId);
  if (from < 0) return spec;
  const maxIndex = Math.max(0, spec.decks.length - 2); // tools stays last
  const clamped = Math.max(0, Math.min(maxIndex, toIndex));
  if (from === clamped) return spec;
  const decks = [...spec.decks];
  const [moved] = decks.splice(from, 1);
  decks.splice(clamped, 0, moved!);
  return { ...spec, decks };
}

/** Hide a non-pinned control from whichever deck currently holds it. */
export function hideControl(spec: BarSpec, controlId: BarControlId): BarSpec {
  const def = CONTROL_BY_ID.get(controlId);
  if (!def || def.pinned) return spec;
  if (spec.hidden.includes(controlId)) return spec;
  const decks = spec.decks.map(d => d.items.includes(controlId) ? { ...d, items: d.items.filter(id => id !== controlId) } : d);
  const hidden = BAR_CONTROLS.map(c => c.id).filter(id => id === controlId || spec.hidden.includes(id));
  return { ...spec, decks, hidden };
}

/** Single source of truth for whether `controlId` can be dropped into or moved into `targetDeckId` (including custom-deck capacity). */
export function canDropControlInDeck(spec: BarSpec, controlId: BarControlId, targetDeckId: BarDeckId): boolean {
  if (!canPlaceInDeck(controlId, targetDeckId)) return false;
  const destDeck = spec.decks.find(d => d.id === targetDeckId);
  if (!destDeck) return false;
  if (isCustomDeckId(targetDeckId) && !destDeck.items.includes(controlId) && destDeck.items.length >= MAX_ITEMS_PER_CUSTOM_DECK) return false;
  return true;
}

/** Show a hidden control (placing it in `targetDeckId` if valid and has room, otherwise its factory home deck). */
export function showControl(spec: BarSpec, controlId: BarControlId, targetDeckId?: BarDeckId, toIndex?: number): BarSpec {
  const def = CONTROL_BY_ID.get(controlId);
  if (!def) return spec;
  const dest: BarDeckId = targetDeckId && canDropControlInDeck(spec, controlId, targetDeckId) ? targetDeckId : def.homeDeck;
  return moveControl(spec, controlId, dest, toIndex);
}

/** Move a control (whether currently visible or hidden) into `targetDeckId` at `toIndex` (default end). */
export function moveControl(spec: BarSpec, controlId: BarControlId, targetDeckId: BarDeckId, toIndex?: number): BarSpec {
  if (!canDropControlInDeck(spec, controlId, targetDeckId)) return spec;

  const hidden = spec.hidden.filter(id => id !== controlId);
  const decks = spec.decks.map(d => {
    const cleaned = d.items.filter(id => id !== controlId);
    if (d.id !== targetDeckId) return cleaned.length === d.items.length ? d : { ...d, items: cleaned };
    const idx = toIndex === undefined ? cleaned.length : Math.max(0, Math.min(cleaned.length, toIndex));
    const next = [...cleaned];
    next.splice(idx, 0, controlId);
    return { ...d, items: next };
  });
  return { ...spec, decks, hidden };
}

/** Add a new custom deck (up to `MAX_CUSTOM_DECKS`), placed immediately before `tools`. */
export function addCustomDeck(spec: BarSpec, rawTitle: string): { spec: BarSpec; id: CustomDeckId } | null {
  const title = cleanDeckTitle(rawTitle);
  if (!title) return null;
  const used = new Set(spec.decks.map(d => d.id));
  const id = CUSTOM_DECK_IDS.find(cid => !used.has(cid));
  if (!id) return null;
  const decks = [...spec.decks];
  const toolsIdx = decks.findIndex(d => d.id === 'tools');
  const insertAt = toolsIdx >= 0 ? toolsIdx : decks.length;
  decks.splice(insertAt, 0, { id, title, items: [] });
  return { spec: { ...spec, decks }, id };
}

/** Rename a custom deck (or set/clear a custom title override on a built-in deck). */
export function renameDeck(spec: BarSpec, deckId: BarDeckId, rawTitle: string): BarSpec {
  const title = cleanDeckTitle(rawTitle);
  if (isCustomDeckId(deckId) && !title) return spec;
  const decks = spec.decks.map(d => {
    if (d.id !== deckId) return d;
    if (!title) {
      const { title: _old, ...rest } = d;
      return rest;
    }
    return { ...d, title };
  });
  return { ...spec, decks };
}

/** Delete a custom deck, returning any controls inside it cleanly to their factory home decks. */
export function deleteCustomDeck(spec: BarSpec, deckId: CustomDeckId): BarSpec {
  const target = spec.decks.find(d => d.id === deckId);
  if (!target) return spec;
  let next: BarSpec = { ...spec, decks: spec.decks.filter(d => d.id !== deckId) };
  for (const item of target.items) {
    const def = CONTROL_BY_ID.get(item);
    if (def) next = moveControl(next, item, def.homeDeck);
  }
  return next;
}

/** ---- One-control-shape-per-row layout planning ------------------------------------------------------------------------------ */

export interface DeckRowPlan {
  readonly kind: 'seg' | 'items';
  readonly items: readonly BarControlId[];
}

/**
 * Split a deck's visible items into at most 2 rows while keeping one visual control shape per row:
 * - In mixed / custom decks: `pane` toggles sit together in one contiguous segmented row (`seg`),
 *   and `split` buttons sit in their own row (`items`).
 * - Pure `pane` decks sit in a single `.seg.toggles` grid (2-row CSS grid with `ceil(n/2)` columns).
 * - Pure `split` decks split evenly across 2 rows when there are 2+ items (matching Chart & Alerts).
 */
export function planDeckRows(deckId: BarDeckId, visibleItems: readonly BarControlId[]): DeckRowPlan[] {
  if (!visibleItems.length) return [];
  if (deckId === 'market') {
    const row1 = visibleItems.filter(id => id === 'market-pair');
    const row2 = visibleItems.filter(id => id !== 'market-pair');
    return [row1, row2].filter(r => r.length > 0).map(items => ({ kind: 'items', items }));
  }
  if (deckId === 'time' || deckId === 'heat') {
    return [{ kind: 'items', items: visibleItems }];
  }
  if (deckId === 'tools') {
    // Preserve stock row grouping when items are in factory order; otherwise split balanced across <= 2 rows.
    const row1Ids = new Set<BarControlId>(['plus', 'guide']);
    const r1 = visibleItems.filter(id => row1Ids.has(id));
    const r2 = visibleItems.filter(id => !row1Ids.has(id));
    if (r1.length && r2.length) return [{ kind: 'items', items: r1 }, { kind: 'items', items: r2 }];
    const half = Math.ceil(visibleItems.length / 2);
    if (visibleItems.length <= 2) return [{ kind: 'items', items: visibleItems }];
    return [{ kind: 'items', items: visibleItems.slice(0, half) }, { kind: 'items', items: visibleItems.slice(half) }];
  }

  // Panels, Chart, Alerts, and Custom decks: separate latched `pane` toggles from `split` buttons!
  const panes = visibleItems.filter(id => CONTROL_BY_ID.get(id)?.kind === 'pane');
  const splits = visibleItems.filter(id => CONTROL_BY_ID.get(id)?.kind !== 'pane');

  if (panes.length && splits.length) {
    // Mixed deck: one control shape per row! Preserve whichever kind appeared first in the deck.
    const firstIsPane = CONTROL_BY_ID.get(visibleItems[0]!)?.kind === 'pane';
    return firstIsPane
      ? [{ kind: 'seg', items: panes }, { kind: 'items', items: splits }]
      : [{ kind: 'items', items: splits }, { kind: 'seg', items: panes }];
  }
  if (panes.length) {
    return [{ kind: 'seg', items: panes }];
  }
  // Pure splits: 1 item -> 1 row; 2+ items -> 2 balanced rows (ceiling on top, matching Chart & Alerts).
  if (splits.length === 1) return [{ kind: 'items', items: splits }];
  const top = Math.ceil(splits.length / 2);
  return [{ kind: 'items', items: splits.slice(0, top) }, { kind: 'items', items: splits.slice(top) }];
}

/** ---- AI / Paste JSON extraction, validation & human diff -------------------------------------------------------------------- */

/** Extract the first JSON object from raw text or a fenced ```json ... ``` AI reply (size-bounded). */
export function extractJsonObject(text: string): unknown {
  if (text.length > MAX_PASTE_CHARS) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  // Prefer fenced code block if present (handles prose around JSON from Claude/Codex CLI!).
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    // Last fallback: try slice from first '{' to last '}'.
    const first = candidate.indexOf('{'), last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try { return JSON.parse(candidate.slice(first, last + 1)); } catch { return null; }
    }
    return null;
  }
}

export type ProposalParseResult =
  | { readonly ok: true; readonly spec: BarSpec; readonly warnings: readonly string[]; readonly ignoredCount: number; readonly stale: boolean }
  | { readonly ok: false; readonly reason: 'empty' | 'not-json' | 'bad-shape' | 'version' | 'no-decks' | 'no-valid-decks' | 'too-large' };

/**
 * Validate a proposed JSON bar spec (from Paste JSON, `.json` drop, or WebMCP `propose_toolbar`).
 * Strict bounded shape checks + capped warning codes (no untrusted string echoing) + stale `baseRevision` detection.
 */
export function parseProposedBarSpec(raw: unknown, current: BarSpec): ProposalParseResult {
  if (raw === null || raw === undefined) return { ok: false, reason: 'empty' };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'bad-shape' };
  const obj = raw as Record<string, unknown>;
  if (obj.version !== undefined && obj.version !== BAR_SPEC_VERSION) return { ok: false, reason: 'version' };
  if (!Array.isArray(obj.decks)) return { ok: false, reason: 'no-decks' };
  if (obj.decks.length > MAX_PROPOSAL_DECKS) return { ok: false, reason: 'too-large' };
  if (obj.hidden !== undefined && !Array.isArray(obj.hidden)) return { ok: false, reason: 'bad-shape' };
  const hiddenRaw = Array.isArray(obj.hidden) ? obj.hidden : [];
  if (hiddenRaw.length > MAX_PROPOSAL_HIDDEN) return { ok: false, reason: 'too-large' };

  const warningSet = new Set<string>();
  const addWarning = (code: string): void => {
    if (warningSet.size < MAX_PROPOSAL_WARNINGS) warningSet.add(code);
  };
  let ignoredCount = 0;

  const baseRev = typeof obj.baseRevision === 'number' && Number.isInteger(obj.baseRevision) ? obj.baseRevision
    : typeof obj.rev === 'number' && Number.isInteger(obj.rev) ? obj.rev : undefined;
  const stale = baseRev !== undefined && baseRev !== current.rev;

  // Report unknown ids or pinned-hide attempts using bounded codes (never echoing arbitrary raw strings).
  for (const h of hiddenRaw) {
    if (!isControlId(h)) { ignoredCount++; addWarning('unknown-control'); }
    else if (CONTROL_BY_ID.get(h)?.pinned) { ignoredCount++; addWarning(`pinned:${h}`); }
  }

  let validDeckCount = 0;
  let customSeen = 0;
  const seenDeckIds = new Set<BarDeckId>();
  const seenItemIds = new Set<BarControlId>();
  const boundedDecks: unknown[] = [];

  for (const d of obj.decks) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) { ignoredCount++; addWarning('bad-deck-entry'); continue; }
    const rec = d as Record<string, unknown>;
    const id = rec.id;
    let deckId: BarDeckId | null = null;
    if (isBuiltinDeckId(id)) {
      if (seenDeckIds.has(id)) { ignoredCount++; addWarning('duplicate-deck'); continue; }
      deckId = id;
    } else if (isCustomDeckId(id)) {
      if (seenDeckIds.has(id)) { ignoredCount++; addWarning('duplicate-deck'); continue; }
      if (customSeen >= MAX_CUSTOM_DECKS) { ignoredCount++; addWarning('custom-deck-limit'); continue; }
      deckId = id;
      customSeen++;
    } else {
      ignoredCount++; addWarning('unknown-deck'); continue;
    }
    if (rec.items !== undefined && !Array.isArray(rec.items)) {
      ignoredCount++; addWarning('bad-deck-items'); continue;
    }
    const rawItems = Array.isArray(rec.items) ? rec.items : [];
    if (rawItems.length > MAX_PROPOSAL_ITEMS_PER_DECK) return { ok: false, reason: 'too-large' };

    seenDeckIds.add(deckId);
    validDeckCount++;
    const cleanItems: BarControlId[] = [];
    const cap = isCustomDeckId(deckId) ? MAX_ITEMS_PER_CUSTOM_DECK : BAR_CONTROLS.length;
    for (const item of rawItems) {
      if (!isControlId(item)) { ignoredCount++; addWarning('unknown-control'); continue; }
      if (seenItemIds.has(item)) { ignoredCount++; addWarning('duplicate-control'); continue; }
      if (!canPlaceInDeck(item, deckId)) { ignoredCount++; addWarning('disallowed-deck'); continue; }
      if (cleanItems.length >= cap) { ignoredCount++; addWarning('custom-deck-full'); continue; }
      seenItemIds.add(item);
      cleanItems.push(item);
    }
    boundedDecks.push({ id: deckId, ...(rec.title !== undefined ? { title: rec.title } : {}), items: cleanItems });
  }

  // Reject arrays containing only invalid deck entries (or completely empty proposals with nothing to hide).
  if (validDeckCount === 0 && (obj.decks.length > 0 || hiddenRaw.length === 0)) {
    return { ok: false, reason: 'no-valid-decks' };
  }

  // Build normalized spec preserving current.rev (Keep bumps rev when committed).
  const spec = readBarSpec({ version: 1, decks: boundedDecks, hidden: hiddenRaw, rev: current.rev });
  return { ok: true, spec, warnings: [...warningSet], ignoredCount, stale };
}

export interface BarDiffSummary {
  readonly reorderedDecks: boolean;
  readonly reorderedInDecks: readonly BarDeckId[];
  readonly addedDecks: readonly { id: BarDeckId; title: string | null }[];
  readonly removedDecks: readonly BarDeckId[];
  readonly renamedDecks: readonly { id: BarDeckId; title: string | null }[];
  readonly hiddenAdded: readonly BarControlId[];
  readonly hiddenRemoved: readonly BarControlId[];
  readonly movedControls: readonly { id: BarControlId; from: BarDeckId; to: BarDeckId }[];
  readonly hiddenStillActive: readonly BarControlId[];
}

/** Structured diff between two specs (used to build localized human summary lines and WebMCP responses). */
export function diffBarSpecs(before: BarSpec, after: BarSpec, activeIds: ReadonlySet<BarControlId> = new Set()): BarDiffSummary {
  const beforeOrder = before.decks.map(d => d.id);
  const afterOrder = after.decks.map(d => d.id);
  const commonBefore = beforeOrder.filter(id => afterOrder.includes(id));
  const commonAfter = afterOrder.filter(id => beforeOrder.includes(id));
  const reorderedDecks = commonBefore.some((id, i) => commonAfter[i] !== id);

  const beforeDeckMap = new Map(before.decks.map(d => [d.id, d]));
  const afterDeckMap = new Map(after.decks.map(d => [d.id, d]));
  const addedDecks = after.decks.filter(d => !beforeDeckMap.has(d.id)).map(d => ({ id: d.id, title: d.title ?? null }));
  const removedDecks = before.decks.filter(d => !afterDeckMap.has(d.id)).map(d => d.id);
  const renamedDecks = after.decks
    .filter(d => beforeDeckMap.has(d.id) && (d.title ?? null) !== (beforeDeckMap.get(d.id)!.title ?? null))
    .map(d => ({ id: d.id, title: d.title ?? null }));

  const reorderedInDecks: BarDeckId[] = [];
  for (const d of after.decks) {
    const prev = beforeDeckMap.get(d.id);
    if (!prev) continue;
    const prevSet = new Set(prev.items);
    const nextSet = new Set(d.items);
    const sharedBefore = prev.items.filter(id => nextSet.has(id));
    const sharedAfter = d.items.filter(id => prevSet.has(id));
    if (sharedBefore.some((id, i) => sharedAfter[i] !== id)) reorderedInDecks.push(d.id);
  }

  const beforeHidden = new Set(before.hidden);
  const afterHidden = new Set(after.hidden);
  const hiddenAdded = after.hidden.filter(id => !beforeHidden.has(id));
  const hiddenRemoved = before.hidden.filter(id => !afterHidden.has(id));

  const homeBefore = new Map<BarControlId, BarDeckId>();
  for (const d of before.decks) for (const id of d.items) homeBefore.set(id, d.id);
  const movedControls: { id: BarControlId; from: BarDeckId; to: BarDeckId }[] = [];
  for (const d of after.decks) {
    for (const id of d.items) {
      const from = homeBefore.get(id);
      if (from && from !== d.id) movedControls.push({ id, from, to: d.id });
    }
  }

  const hiddenStillActive = hiddenAdded.filter(id => activeIds.has(id));
  return { reorderedDecks, reorderedInDecks, addedDecks, removedDecks, renamedDecks, hiddenAdded, hiddenRemoved, movedControls, hiddenStillActive };
}
