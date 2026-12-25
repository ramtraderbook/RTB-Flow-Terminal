/**
 * Live in-place desktop top-bar customizer and "Off the bar" quick panel.
 *
 * Editing happens directly on the real `.toolbar.cockpit` DOM so `#fit()`, `--bar-zoom`, fractional-zoom
 * font measurements, and all four frames (editor, bevel, text mode, paper) match what Keep commits.
 * Inner live controls are marked `inert` under focusable `.bar-grip` overlays so dragging or clicking
 * never toggles a feature, moves a slider, or fires a notification while live `sync()` keeps lamps current.
 */
import { el } from '../dom.ts';
import { t, tn } from '../i18n.ts';
import { copyText } from '../clipboard.ts';
import { closeLookStudio } from '../look-studio.ts';
import { closeMenus, openMenu, type MenuItem } from '../menu.ts';
import { closePanel, heading, note } from '../ui.ts';
import {
  BAR_CONTROLS, BUILTIN_DECK_IDS, CONTROL_BY_ID,
  builtinDeckTitle, isBuiltinDeckId, isCustomDeckId,
  type BarControlId, type BarDeckId, type CustomDeckId,
} from './catalog.ts';
import {
  MAX_CUSTOM_DECKS, MAX_DECK_TITLE, MAX_PASTE_CHARS,
  addCustomDeck, canDropControlInDeck, cleanDeckTitle, defaultBarSpec, deleteCustomDeck, diffBarSpecs,
  extractJsonObject, hideControl, isDefaultBarSpec, moveControl, moveDeck,
  parseProposedBarSpec, renameDeck, showControl,
  type BarDeckSpec, type BarDiffSummary, type BarSpec,
} from './spec.ts';
import {
  computeBarSuggestions, usageSummaryForAi,
  type BarSuggestion, type BarUsageTracker,
} from './usage.ts';
import { buildBarAiPrompt, type BarFitSnapshot } from './prompt.ts';

export interface BarProposalBanner {
  readonly diff: BarDiffSummary;
  readonly stale: boolean;
  readonly warnings: readonly string[];
  readonly ignoredCount: number;
  readonly source: 'paste' | 'agent';
}

export interface BarSwitch { readonly name: string; readonly tip: string; readonly on: boolean; set(on: boolean): void }
export interface BarEditorHost {
  readonly barRoot: HTMLElement;
  getSavedSpec(): BarSpec;
  /** Re-read the freshest committed spec from storage (detects concurrent cross-tab saves). */
  getLatestSavedSpec(): BarSpec;
  /** Adopt the freshest committed spec from storage before closing on Revert. */
  reloadSavedSpec(): void;
  getAvailableIds(): ReadonlySet<BarControlId>;
  getActiveIds(): ReadonlySet<BarControlId>;
  getFit(): BarFitSnapshot;
  /** Measure normal-mode layout (including any temporary hidden timeframe) before committing. */
  validateCommit(spec: BarSpec): BarFitSnapshot;
  /** Fallback element to restore keyboard focus to when the opener is unavailable. */
  getReturnFocusTarget(): HTMLElement;
  applyDraft(spec: BarSpec | null, editing: boolean): void;
  commitSpec(spec: BarSpec): BarSpec;
  toggleControl(id: BarControlId): void;
  openSettings(id: BarControlId, anchor?: HTMLElement): void;
  readonly usage: BarUsageTracker;
  onEditingChange(editing: boolean): void;
  /** A switch for the bottom bar, for the members who have something to switch there; it holds at once, whatever becomes of the draft. */
  below?(): BarSwitch | null;
  /** Whether browser WebMCP agents are allowed to read local usage summaries (tab-local opt-in). */
  getShareUsageWithAgent(): boolean;
  setShareUsageWithAgent(on: boolean): void;
}

/** Display title of a deck (user title if set, else localized factory or custom fallback title). */
export function deckTitleOf(deck: BarDeckSpec): string {
  if (deck.title) return deck.title;
  if (isBuiltinDeckId(deck.id)) return builtinDeckTitle(deck.id);
  const n = deck.id === 'custom-1' ? 1 : 2;
  return t('Custom {n}', { n });
}

/** Mark grid row-start and top-row children dynamically so segment seams stay crisp at any column count (normal & edit mode). */
export function markSegGrid(seg: HTMLElement, cols: number): void {
  const c = Math.max(1, cols);
  let i = 0;
  for (const child of seg.children) {
    if (!(child instanceof HTMLElement)) continue;
    child.classList.add('seg-marked');
    child.classList.toggle('seg-row-start', i % c === 0);
    child.classList.toggle('seg-top-row', i < c);
    i++;
  }
}

/** Format a localized single-line summary of a proposed diff. */
export function formatDiffSummary(diff: BarDiffSummary, spec: BarSpec): string {
  const parts: string[] = [];
  if (diff.reorderedDecks) parts.push(t('Reorders decks'));
  if (diff.reorderedInDecks.length) {
    const decks = diff.reorderedInDecks.map(id => {
      const d = spec.decks.find(x => x.id === id);
      return d ? deckTitleOf(d) : isBuiltinDeckId(id) ? builtinDeckTitle(id) : id;
    }).join(', ');
    parts.push(t('Reorders buttons in {decks}', { decks }));
  }
  for (const d of diff.addedDecks) {
    const name = d.title ?? (d.id === 'custom-1' ? t('Custom {n}', { n: 1 }) : t('Custom {n}', { n: 2 }));
    parts.push(t('Adds deck “{name}”', { name }));
  }
  for (const d of diff.renamedDecks) {
    if (d.title) {
      parts.push(t('Renames deck to “{name}”', { name: d.title }));
    } else {
      const deckName = isBuiltinDeckId(d.id) ? builtinDeckTitle(d.id) : t('Custom {n}', { n: d.id === 'custom-1' ? 1 : 2 });
      parts.push(t('Resets title of {deck}', { deck: deckName }));
    }
  }
  if (diff.removedDecks.length) parts.push(tn(diff.removedDecks.length, 'Removes {n} custom deck', 'Removes {n} custom decks'));
  if (diff.movedControls.length) parts.push(tn(diff.movedControls.length, 'Moves {n} control', 'Moves {n} controls'));
  if (diff.hiddenAdded.length) {
    const names = diff.hiddenAdded.slice(0, 3).map(id => CONTROL_BY_ID.get(id)?.label() ?? id).join(', ');
    const more = diff.hiddenAdded.length > 3 ? ` +${diff.hiddenAdded.length - 3}` : '';
    parts.push(t('Hides {names}', { names: `${names}${more}` }));
  }
  if (diff.hiddenRemoved.length) {
    const names = diff.hiddenRemoved.slice(0, 3).map(id => CONTROL_BY_ID.get(id)?.label() ?? id).join(', ');
    const more = diff.hiddenRemoved.length > 3 ? ` +${diff.hiddenRemoved.length - 3}` : '';
    parts.push(t('Shows {names}', { names: `${names}${more}` }));
  }
  if (diff.hiddenStillActive.length) {
    const names = diff.hiddenStillActive.slice(0, 3).map(id => CONTROL_BY_ID.get(id)?.label() ?? id).join(', ');
    parts.push(t('Still on: {names}', { names }));
  }
  if (!parts.length) return isDefaultBarSpec(spec) ? t('Matches the default bar.') : t('No visible change from your current bar.');
  return parts.join(' · ');
}

type DragPayload = { kind: 'deck'; deckId: BarDeckId } | { kind: 'control'; controlId: BarControlId };

export class BarEditor {
  #open = false;
  #draft: BarSpec | null = null;
  #baseRev = 0;
  #conflictBanner = false;
  #overflowBanner = false;
  #proposal: BarProposalBanner | null = null;
  #justHidActive: BarControlId | null = null;
  #includeUsageInCopy = false;
  #pasteOpen = false;
  #pasteError = '';
  #pasteToken = 0;
  #addDeckOpen = false;
  #renamingDeck: BarDeckId | null = null;
  #drag: DragPayload | null = null;
  #returnFocus: HTMLElement | null = null;

  #drawer: HTMLElement | null = null;
  #headSlot: HTMLElement | null = null;
  #bannersSlot: HTMLElement | null = null;
  #bodySlot: HTMLElement | null = null;
  #footSlot: HTMLElement | null = null;
  #fitBadge: HTMLElement | null = null;
  #keepBtn: HTMLButtonElement | null = null;
  #onKey: ((e: KeyboardEvent) => void) | null = null;
  #onResize: (() => void) | null = null;

  constructor(private readonly host: BarEditorHost) {}

  get isOpen(): boolean { return this.#open; }
  get draft(): BarSpec | null { return this.#draft; }

  /** Open the live editor on the saved bar, or on a proposed draft (from Paste AI or WebMCP). */
  open(proposal?: { spec: BarSpec; diff: BarDiffSummary; stale: boolean; warnings: readonly string[]; ignoredCount: number; source: 'paste' | 'agent' }): 'opened' | 'busy' {
    if (this.#open) {
      // Never overwrite an open human edit with an external agent proposal.
      if (proposal?.source === 'agent') return 'busy';
      if (proposal) {
        this.#draft = proposal.spec;
        this.#proposal = { diff: proposal.diff, stale: proposal.stale, warnings: proposal.warnings, ignoredCount: proposal.ignoredCount, source: proposal.source };
        this.#pasteOpen = false;
        this.#pasteError = '';
        this.#pasteToken++;
        this.#conflictBanner = false;
        this.#overflowBanner = false;
        this.#applyAndRender();
      }
      return 'opened';
    }
    if (proposal?.source === 'agent' && document.querySelector('dialog[open], .look-studio-host') !== null) return 'busy';
    this.#returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closePanel();
    closeMenus();
    closeLookStudio();
    const latest = this.host.getLatestSavedSpec();
    this.#open = true;
    this.#baseRev = latest.rev;
    this.#conflictBanner = false;
    this.#overflowBanner = false;
    this.#draft = proposal ? proposal.spec : latest;
    this.#proposal = proposal ? { diff: proposal.diff, stale: proposal.stale, warnings: proposal.warnings, ignoredCount: proposal.ignoredCount, source: proposal.source } : null;
    this.#justHidActive = null;
    this.#pasteOpen = false;
    this.#pasteError = '';
    this.#pasteToken++;
    this.#addDeckOpen = false;
    this.#renamingDeck = null;

    this.#headSlot = el('div', { class: 'bar-ed-head' });
    this.#bannersSlot = el('div', { class: 'bar-ed-banners' });
    this.#bodySlot = el('div', { class: 'bar-ed-body' });
    this.#footSlot = el('div', { class: 'bar-ed-foot' });
    this.#drawer = el('section', { id: 'bar-editor', class: 'bar-editor', role: 'region', ariaLabel: t('Customize top bar') },
      this.#headSlot, this.#bannersSlot, this.#bodySlot, this.#footSlot,
    );
    document.body.append(this.#drawer);

    // Bubble-phase Escape so topmost menus, panels, and modal dialogs always take Escape first.
    this.#onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]') !== null || document.querySelector('.menu') !== null || document.querySelector('.panel') !== null || document.querySelector('.look-studio-host') !== null) return;
      if (this.#addDeckOpen || this.#pasteOpen || this.#renamingDeck) {
        e.preventDefault();
        this.#addDeckOpen = false; this.#pasteOpen = false; this.#renamingDeck = null; this.#pasteError = ''; this.#pasteToken++;
        this.#renderHead();
        this.#renderBanners();
        this.reposition();
        return;
      }
      e.preventDefault();
      this.revert();
    };
    document.addEventListener('keydown', this.#onKey, false);
    this.#onResize = () => this.reposition();
    window.addEventListener('resize', this.#onResize);

    this.host.onEditingChange(true);
    this.#applyAndRender();
    return 'opened';
  }

  /** Commit the draft and exit edit mode (validates normal-mode fit and cross-tab revision first). */
  keep(): void {
    if (!this.#open || !this.#draft) return;
    const fit = this.host.validateCommit(this.#draft);
    if (fit.overflow) {
      this.#overflowBanner = true;
      this.#renderBanners();
      this.#syncFitReadout(fit);
      return;
    }
    this.#overflowBanner = false;
    const latest = this.host.getLatestSavedSpec();
    if (latest.rev !== this.#baseRev) {
      this.#baseRev = latest.rev;
      this.#conflictBanner = true;
      this.#renderBanners();
      this.reposition();
      return;
    }
    this.host.commitSpec({ ...this.#draft, rev: latest.rev });
    this.#teardown();
  }

  /** Discard all uncommitted changes and restore the latest saved bar from storage. */
  revert(): void {
    if (!this.#open) return;
    this.host.reloadSavedSpec();
    this.#teardown();
  }

  /** Toggle edit mode from the status bar's Bar button. */
  toggle(): void {
    if (this.#open) this.revert();
    else this.open();
  }

  /** Reposition the fixed drawer flush beneath the live top bar and refresh the live fit pill. */
  reposition(): void {
    if (!this.#open || !this.#drawer) return;
    const rect = this.host.barRoot.getBoundingClientRect();
    const top = Math.max(0, Math.round(rect.bottom));
    this.#drawer.style.top = `${top}px`;
    this.#drawer.style.maxHeight = `${Math.max(160, window.innerHeight - top - 34)}px`;
    this.#syncFitReadout();
  }

  /** Refresh live body/footer badges when active features or usage stats change underneath without clobbering active inputs. */
  refresh(): void {
    if (!this.#open) return;
    this.#renderBody();
    this.#renderFoot();
    this.#syncFitReadout();
  }

  /**
   * Wire drag-and-drop, focusable grips, deck controls, and keyboard moves onto the live top bar's
   * freshly arranged decks while in edit mode.
   */
  decorateLiveBar(barRoot: HTMLElement, spec: BarSpec): void {
    if (!this.#open) return;
    const deckEls = [...barRoot.querySelectorAll<HTMLElement>(':scope > fieldset.deck')];

    for (const deckEl of deckEls) {
      const deckId = deckEl.dataset.deck as BarDeckId | undefined;
      if (!deckId) continue;
      const deckSpec = spec.decks.find(d => d.id === deckId);
      if (!deckSpec) continue;
      const isTools = deckId === 'tools';
      const isCustom = isCustomDeckId(deckId);

      // Decorate legend for deck dragging & keyboard reordering (tools stays pinned trailing).
      const legend = deckEl.querySelector<HTMLElement>(':scope > legend');
      if (legend) {
        const idx = spec.decks.findIndex(d => d.id === deckId);
        const maxMove = Math.max(0, spec.decks.length - 2);
        if (!isTools) {
          legend.classList.add('bar-ed-legend');
          legend.draggable = true;
          legend.dataset.dragDeck = deckId;
          const titleSpan = el('span', { class: 'bar-ed-deck-title', textContent: deckTitleOf(deckSpec) });
          const leftBtn = el('button', {
            type: 'button', class: 'bar-ed-mini', textContent: '←',
            ariaLabel: t('Move deck left'), disabled: idx <= 0,
            onclick: e => { e.stopPropagation(); this.#mutate(moveDeck(this.#draft!, deckId, idx - 1)); },
          });
          const rightBtn = el('button', {
            type: 'button', class: 'bar-ed-mini', textContent: '→',
            ariaLabel: t('Move deck right'), disabled: idx >= maxMove,
            onclick: e => { e.stopPropagation(); this.#mutate(moveDeck(this.#draft!, deckId, idx + 1)); },
          });
          const tools: HTMLElement[] = [
            el('span', { class: 'bar-ed-grip-dots', textContent: '⋮⋮', ariaHidden: 'true' }),
            titleSpan,
            leftBtn,
            rightBtn,
            el('button', {
              type: 'button', class: 'bar-ed-mini', textContent: '✎',
              ariaLabel: t('Rename deck'),
              onclick: e => { e.stopPropagation(); this.#renamingDeck = deckId; this.#renderDrawer(); },
            }),
          ];
          if (isCustom) {
            tools.push(
              el('button', {
                type: 'button', class: 'bar-ed-mini bar-ed-del', textContent: '×',
                ariaLabel: t('Remove custom deck'),
                onclick: e => { e.stopPropagation(); this.#mutate(deleteCustomDeck(this.#draft!, deckId)); },
              }),
            );
          }
          legend.replaceChildren(...tools);
          legend.ondragstart = e => {
            this.#drag = { kind: 'deck', deckId };
            deckEl.classList.add('bar-dragging');
            e.dataTransfer?.setData('text/plain', `deck:${deckId}`);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
          };
          legend.ondragend = () => {
            this.#drag = null;
            this.#clearDropMarks(barRoot);
          };
        }
      }

      // Deck-level dragover / drop for both deck reordering and cross-deck control drops.
      deckEl.ondragover = e => {
        if (!this.#drag) return;
        if (this.#drag.kind === 'deck') {
          if (isTools || this.#drag.deckId === deckId) return;
          e.preventDefault();
          this.#clearDropMarks(barRoot);
          const r = deckEl.getBoundingClientRect();
          deckEl.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
          return;
        }
        if (!this.#draft || !canDropControlInDeck(this.#draft, this.#drag.controlId, deckId)) return;
        e.preventDefault();
        deckEl.classList.add('drop-deck');
      };
      deckEl.ondragleave = e => {
        if (!deckEl.contains(e.relatedTarget as Node | null)) {
          deckEl.classList.remove('drop-before', 'drop-after', 'drop-deck');
        }
      };
      deckEl.ondrop = e => {
        if (!this.#drag) return;
        e.preventDefault();
        const payload = this.#drag;
        this.#drag = null;
        this.#clearDropMarks(barRoot);
        if (payload.kind === 'deck') {
          if (isTools || payload.deckId === deckId) return;
          const r = deckEl.getBoundingClientRect();
          const targetIdx = this.#draft!.decks.findIndex(d => d.id === deckId);
          const fromIdx = this.#draft!.decks.findIndex(d => d.id === payload.deckId);
          const after = e.clientX >= r.left + r.width / 2;
          let dest = after ? targetIdx + 1 : targetIdx;
          if (fromIdx < dest) dest--;
          this.#mutate(moveDeck(this.#draft!, payload.deckId, dest));
          return;
        }
        if (!this.#draft || !canDropControlInDeck(this.#draft, payload.controlId, deckId)) return;
        this.#mutate(moveControl(this.#draft, payload.controlId, deckId));
      };

      // Decorate every editable control slot inside this deck.
      const slots = [...deckEl.querySelectorAll<HTMLElement>('.bar-slot[data-bar-id]')];
      for (const slot of slots) {
        const controlId = slot.dataset.barId as BarControlId | undefined;
        if (!controlId) continue;
        const def = CONTROL_BY_ID.get(controlId);
        if (!def) continue;

        // Make inner real control inert so pointer/keyboard never fires trading actions while editing.
        for (const child of [...slot.children]) {
          if (child instanceof HTMLElement && !child.classList.contains('bar-grip')) child.inert = true;
        }

        const grip = el('button', {
          type: 'button',
          class: def.pinned ? 'bar-grip pinned' : 'bar-grip',
          ariaLabel: def.pinned
            ? t('{name} (pinned on the bar)', { name: def.label() })
            : t('{name}: drag to move, press Enter for options, or Delete to hide', { name: def.label() }),
        });
        grip.draggable = !def.pinned || def.crossDeck === true || deckSpec.items.length > 1;
        grip.ondragstart = e => {
          e.stopPropagation();
          this.#drag = { kind: 'control', controlId };
          slot.classList.add('bar-dragging');
          this.#markLegalDecks(barRoot, controlId);
          e.dataTransfer?.setData('text/plain', `control:${controlId}`);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        };
        grip.ondragend = () => {
          this.#drag = null;
          this.#clearDropMarks(barRoot);
        };
        grip.ondragover = e => {
          if (this.#drag?.kind !== 'control') return;
          if (this.#drag.controlId === controlId) { e.preventDefault(); e.stopPropagation(); return; }
          if (!this.#draft || !canDropControlInDeck(this.#draft, this.#drag.controlId, deckId)) return;
          e.preventDefault();
          e.stopPropagation();
          this.#clearSlotMarks(barRoot);
          const r = slot.getBoundingClientRect();
          slot.classList.add(e.clientX < r.left + r.width / 2 ? 'slot-before' : 'slot-after');
        };
        grip.ondrop = e => {
          if (this.#drag?.kind !== 'control') return;
          e.preventDefault();
          e.stopPropagation();
          const dragged = this.#drag.controlId;
          this.#drag = null;
          this.#clearDropMarks(barRoot);
          if (dragged === controlId || !this.#draft || !canDropControlInDeck(this.#draft, dragged, deckId)) return;
          const r = slot.getBoundingClientRect();
          const deckNow = this.#draft.decks.find(d => d.id === deckId);
          if (!deckNow) return;
          const without = deckNow.items.filter(id => id !== dragged);
          const targetIdx = without.indexOf(controlId);
          const dest = targetIdx < 0 ? without.length : (e.clientX < r.left + r.width / 2 ? targetIdx : targetIdx + 1);
          this.#mutate(moveControl(this.#draft, dragged, deckId, dest));
        };
        grip.onclick = e => {
          e.stopPropagation();
          this.#openSlotMenu(grip, controlId, deckId);
        };
        grip.onkeydown = e => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const deckNow = this.#draft!.decks.find(d => d.id === deckId);
            if (!deckNow) return;
            const at = deckNow.items.indexOf(controlId);
            const next = e.key === 'ArrowLeft' ? at - 1 : at + 1;
            if (next >= 0 && next < deckNow.items.length) {
              this.#mutate(moveControl(this.#draft!, controlId, deckId, next));
              requestAnimationFrame(() => barRoot.querySelector<HTMLElement>(`.bar-slot[data-bar-id="${controlId}"] > .bar-grip`)?.focus({ preventScroll: true }));
            }
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            e.stopPropagation();
            if (!def.pinned) this.#hideDraftControl(controlId);
          }
        };
        slot.append(grip);
      }
    }
  }

  #openSlotMenu(anchor: HTMLElement, controlId: BarControlId, deckId: BarDeckId): void {
    if (!this.#draft) return;
    const def = CONTROL_BY_ID.get(controlId);
    const deckSpec = this.#draft.decks.find(d => d.id === deckId);
    if (!def || !deckSpec) return;
    const at = deckSpec.items.indexOf(controlId);
    const items: MenuItem[] = [];
    if (at > 0) items.push({ id: 'left', label: t('Move left') });
    if (at >= 0 && at < deckSpec.items.length - 1) items.push({ id: 'right', label: t('Move right') });
    for (const d of this.#draft.decks) {
      if (d.id !== deckId && canDropControlInDeck(this.#draft, controlId, d.id)) {
        items.push({ id: `to:${d.id}`, label: t('Move to {deck}', { deck: deckTitleOf(d) }) });
      }
    }
    if (!def.pinned) items.push({ id: 'hide', label: t('Hide from bar'), action: true });
    if (!items.length) return;
    openMenu(anchor, items, '', {
      onPreview: () => {},
      onSelect: id => {
        if (!this.#draft) return;
        if (id === 'left') this.#mutate(moveControl(this.#draft, controlId, deckId, at - 1));
        else if (id === 'right') this.#mutate(moveControl(this.#draft, controlId, deckId, at + 1));
        else if (id === 'hide') this.#hideDraftControl(controlId);
        else if (id.startsWith('to:')) this.#mutate(moveControl(this.#draft, controlId, id.slice(3) as BarDeckId));
      },
    }, 'left', { title: def.label(), keepPanel: true });
  }

  #hideDraftControl(controlId: BarControlId): void {
    if (!this.#draft) return;
    const wasActive = this.host.getActiveIds().has(controlId);
    this.#justHidActive = wasActive ? controlId : null;
    this.#mutate(hideControl(this.#draft, controlId));
  }

  #mutate(next: BarSpec): void {
    this.#draft = next;
    this.#proposal = null;
    this.#overflowBanner = false;
    this.#applyAndRender();
  }

  #applyAndRender(): void {
    if (!this.#open || !this.#draft) return;
    this.host.applyDraft(this.#draft, true);
    this.#renderDrawer();
    this.reposition();
  }

  #syncFitReadout(override?: BarFitSnapshot): void {
    if (!this.#fitBadge || !this.#keepBtn) return;
    const fit = override ?? this.host.getFit();
    const pct = Math.round(fit.zoom * 100);
    const rowLabel = tn(fit.rows, '{n} row', '{n} rows');
    this.#fitBadge.textContent = fit.overflow
      ? t('{rows} · {pct}% · Deck too wide', { rows: rowLabel, pct })
      : t('{rows} · {pct}%', { rows: rowLabel, pct });
    this.#fitBadge.dataset.state = fit.overflow ? 'warn' : 'ok';
    this.#keepBtn.disabled = !!fit.overflow;
  }

  #markLegalDecks(barRoot: HTMLElement, controlId: BarControlId): void {
    const draft = this.#draft;
    for (const d of barRoot.querySelectorAll<HTMLElement>(':scope > fieldset.deck')) {
      const id = d.dataset.deck as BarDeckId | undefined;
      if (!id) continue;
      const legal = draft !== null && canDropControlInDeck(draft, controlId, id);
      d.classList.toggle('bar-legal', legal);
      d.classList.toggle('bar-illegal', !legal);
    }
    this.#drawer?.classList.toggle('can-hide', !CONTROL_BY_ID.get(controlId)?.pinned);
  }

  #clearSlotMarks(barRoot: HTMLElement): void {
    for (const elNode of barRoot.querySelectorAll('.slot-before, .slot-after')) {
      elNode.classList.remove('slot-before', 'slot-after');
    }
  }

  #clearDropMarks(barRoot: HTMLElement): void {
    for (const elNode of barRoot.querySelectorAll('.drop-before, .drop-after, .drop-deck, .slot-before, .slot-after, .bar-dragging, .bar-legal, .bar-illegal')) {
      elNode.classList.remove('drop-before', 'drop-after', 'drop-deck', 'slot-before', 'slot-after', 'bar-dragging', 'bar-legal', 'bar-illegal');
    }
    this.#drawer?.classList.remove('can-hide', 'drop-hide');
  }

  #teardown(): void {
    const returnTo = this.#returnFocus;
    this.#open = false;
    this.#draft = null;
    this.#proposal = null;
    this.#justHidActive = null;
    this.#conflictBanner = false;
    this.#overflowBanner = false;
    this.#pasteOpen = false;
    this.#pasteError = '';
    this.#pasteToken++;
    this.#addDeckOpen = false;
    this.#renamingDeck = null;
    this.#drag = null;
    this.#returnFocus = null;
    closeMenus();
    if (this.#onKey) { document.removeEventListener('keydown', this.#onKey, false); this.#onKey = null; }
    if (this.#onResize) { window.removeEventListener('resize', this.#onResize); this.#onResize = null; }
    this.#drawer?.remove();
    this.#drawer = null;
    this.#headSlot = null;
    this.#bannersSlot = null;
    this.#bodySlot = null;
    this.#footSlot = null;
    this.#fitBadge = null;
    this.#keepBtn = null;
    this.host.applyDraft(null, false);
    this.host.onEditingChange(false);
    // Restore focus cleanly to the opener (or the status bar's Bar button if the opener was detached/hidden).
    const target = returnTo && returnTo.isConnected && returnTo.getClientRects().length > 0 ? returnTo : this.host.getReturnFocusTarget();
    if (target.isConnected && target.getClientRects().length > 0) target.focus({ preventScroll: true });
  }

  #renderDrawer(): void {
    this.#renderHead();
    this.#renderBanners();
    this.#renderBody();
    this.#renderFoot();
    this.#syncFitReadout();
  }

  #renderHead(): void {
    const head = this.#headSlot, draft = this.#draft;
    if (!head || !draft) return;
    const avail = this.host.getAvailableIds();
    const active = this.host.getActiveIds();
    const customCount = draft.decks.filter(d => isCustomDeckId(d.id)).length;

    const fitBadge = el('span', { class: 'bar-ed-fit' });
    this.#fitBadge = fitBadge;
    const keepBtn = el('button', { type: 'button', class: 'bar-ed-keep', textContent: t('Keep'), onclick: () => this.keep() });
    this.#keepBtn = keepBtn;
    const revertBtn = el('button', { type: 'button', textContent: t('Revert'), onclick: () => this.revert() });
    const resetBtn = el('button', {
      type: 'button', textContent: t('Reset'),
      disabled: isDefaultBarSpec(draft),
      tip: t('Put every deck and button back to its default place.'),
      onclick: () => { this.#justHidActive = null; this.#mutate(defaultBarSpec(draft.rev)); },
    });
    const addDeckBtn = el('button', {
      type: 'button', textContent: t('+ Custom deck'),
      disabled: customCount >= MAX_CUSTOM_DECKS,
      tip: customCount >= MAX_CUSTOM_DECKS
        ? t('You can have up to {n} custom decks.', { n: MAX_CUSTOM_DECKS })
        : t('Create a named deck and drag pane or chart buttons into it.'),
      onclick: () => { this.#addDeckOpen = !this.#addDeckOpen; this.#pasteOpen = false; this.#renamingDeck = null; this.#pasteToken++; this.#renderHead(); this.#renderBanners(); this.reposition(); },
    });
    const copyBtn = el('button', {
      type: 'button', textContent: t('Copy for AI'),
      tip: t('Copy a self-contained prompt with your current bar so an AI assistant can suggest a cleaner arrangement.'),
      onclick: () => {
        const usage = this.#includeUsageInCopy ? usageSummaryForAi(this.host.usage.data, avail) : null;
        const prompt = buildBarAiPrompt({ spec: draft, availableIds: avail, activeIds: active, fit: this.host.getFit(), usage });
        void copyText(prompt).then(ok => {
          if (!ok) return;
          copyBtn.textContent = t('Copied');
          setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = t('Copy for AI'); }, 1500);
        });
      },
    });
    const includeUsageBox = el('input', { type: 'checkbox', checked: this.#includeUsageInCopy });
    includeUsageBox.onchange = () => { this.#includeUsageInCopy = includeUsageBox.checked; };
    const includeUsageLabel = el('label', {
      class: 'bar-ed-check',
      tip: t('Include coarse local active-day counts in the copied AI prompt. Off by default.'),
    }, includeUsageBox, el('span', { textContent: t('Include usage') }));

    const pasteBtn = el('button', {
      type: 'button', textContent: t('Paste AI JSON'),
      class: this.#pasteOpen ? 'on' : '',
      tip: t('Paste an AI reply or drop a JSON file to preview its bar proposal before keeping it.'),
      onclick: () => { this.#pasteOpen = !this.#pasteOpen; this.#addDeckOpen = false; this.#renamingDeck = null; this.#pasteError = ''; this.#pasteToken++; this.#renderHead(); this.#renderBanners(); this.reposition(); },
    });

    head.replaceChildren(
      el('strong', { class: 'bar-ed-title', textContent: t('Customize top bar') }),
      fitBadge,
      el('span', { class: 'bar-ed-spacer' }),
      addDeckBtn, copyBtn, includeUsageLabel, pasteBtn, resetBtn, revertBtn, keepBtn,
    );
    this.#syncFitReadout();
  }

  #renderBanners(): void {
    const slot = this.#bannersSlot, draft = this.#draft;
    if (!slot || !draft) return;
    const active = this.host.getActiveIds();
    const banners: HTMLElement[] = [];

    // Multi-tab save conflict notice.
    if (this.#conflictBanner) {
      banners.push(el('div', { class: 'bar-ed-banner' },
        el('span', { class: 'bar-ed-warn', textContent: t('Another tab changed the top bar while you were editing. Press Keep again to overwrite, or Revert to use the newer layout.') }),
      ));
    }

    // Normal-mode overflow notice (e.g., if a hidden active timeframe would widen the bar after Keep).
    if (this.#overflowBanner) {
      banners.push(el('div', { class: 'bar-ed-banner' },
        el('span', { class: 'bar-ed-warn', textContent: t('The bar is too wide to keep this layout at the current window width. Hide a control or shorten a custom deck first.') }),
      ));
    }

    // Inline add-custom-deck row.
    if (this.#addDeckOpen) {
      const input = el('input', { type: 'text', class: 'bar-ed-input', maxLength: MAX_DECK_TITLE, placeholder: t('Custom deck name (e.g. Scalp)'), ariaLabel: t('Custom deck name') });
      const commit = (): void => {
        const added = addCustomDeck(draft, input.value);
        if (!added) return;
        this.#addDeckOpen = false;
        this.#mutate(added.spec);
      };
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
      banners.push(el('div', { class: 'bar-ed-banner' },
        input,
        el('button', { type: 'button', textContent: t('Add deck'), onclick: commit }),
        el('button', { type: 'button', textContent: t('Cancel'), onclick: () => { this.#addDeckOpen = false; this.#renderBanners(); this.reposition(); } }),
      ));
      requestAnimationFrame(() => input.focus());
    }

    // Inline rename-custom-deck row.
    if (this.#renamingDeck) {
      const targetId = this.#renamingDeck;
      const curDeck = draft.decks.find(d => d.id === targetId);
      if (curDeck) {
        const input = el('input', { type: 'text', class: 'bar-ed-input', maxLength: MAX_DECK_TITLE, value: curDeck.title ?? deckTitleOf(curDeck), ariaLabel: t('Deck name') });
        const commit = (): void => {
          if (isCustomDeckId(targetId) && !cleanDeckTitle(input.value)) return;
          this.#renamingDeck = null;
          this.#mutate(renameDeck(draft, targetId, input.value));
        };
        input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
        banners.push(el('div', { class: 'bar-ed-banner' },
          el('span', { textContent: t('Rename deck:') }),
          input,
          el('button', { type: 'button', textContent: t('Rename'), onclick: commit }),
          el('button', { type: 'button', textContent: t('Cancel'), onclick: () => { this.#renamingDeck = null; this.#renderBanners(); this.reposition(); } }),
        ));
        requestAnimationFrame(() => { input.focus(); input.select(); });
      }
    }

    // Inline Paste AI JSON / file-drop box (bounded size & session-scoped async reads).
    if (this.#pasteOpen) {
      const sessionToken = this.#pasteToken;
      const area = el('textarea', {
        class: 'bar-ed-paste', rows: 3,
        placeholder: t('Paste the AI reply (the first JSON block is read) or drop a .json file here…'),
        ariaLabel: t('Paste AI JSON'),
      });
      const applyRawText = (rawText: string): void => {
        if (sessionToken !== this.#pasteToken || !this.#open || !this.#pasteOpen) return;
        if (rawText.length > MAX_PASTE_CHARS) {
          this.#pasteError = t('That file or text is too large to be a bar layout.');
          this.#renderBanners();
          this.reposition();
          return;
        }
        const parsedJson = extractJsonObject(rawText);
        const latestSaved = this.host.getLatestSavedSpec();
        const res = parseProposedBarSpec(parsedJson, latestSaved);
        if (!res.ok) {
          this.#pasteError = res.reason === 'version' ? t('That proposal is for a newer version of the bar.')
            : res.reason === 'too-large' ? t('That file or text is too large to be a bar layout.')
            : t('No valid bar JSON found in what you pasted.');
          this.#renderBanners();
          this.reposition();
          return;
        }
        const diff = diffBarSpecs(latestSaved, res.spec, active);
        this.#pasteOpen = false;
        this.#pasteError = '';
        this.#pasteToken++;
        this.#draft = res.spec;
        this.#overflowBanner = false;
        this.#proposal = { diff, stale: res.stale, warnings: res.warnings, ignoredCount: res.ignoredCount, source: 'paste' };
        this.#applyAndRender();
      };
      area.ondragover = e => { e.preventDefault(); area.classList.add('drop-deck'); };
      area.ondragleave = () => area.classList.remove('drop-deck');
      area.ondrop = e => {
        e.preventDefault();
        area.classList.remove('drop-deck');
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        if (file.size > MAX_PASTE_CHARS) {
          this.#pasteError = t('That file or text is too large to be a bar layout.');
          this.#renderBanners();
          this.reposition();
          return;
        }
        void file.text().then(text => applyRawText(text));
      };
      banners.push(el('div', { class: 'bar-ed-banner bar-ed-paste-box' },
        area,
        el('div', { class: 'bar-ed-paste-actions' },
          el('button', { type: 'button', class: 'bar-ed-keep', textContent: t('Preview proposal'), onclick: () => applyRawText(area.value) }),
          el('button', { type: 'button', textContent: t('Cancel'), onclick: () => { this.#pasteOpen = false; this.#pasteError = ''; this.#pasteToken++; this.#renderHead(); this.#renderBanners(); this.reposition(); } }),
          ...(this.#pasteError ? [el('span', { class: 'bar-ed-warn', textContent: this.#pasteError })] : []),
        ),
      ));
      requestAnimationFrame(() => area.focus());
    }

    // Active AI / Paste proposal diff banner.
    if (this.#proposal) {
      const p = this.#proposal;
      const summary = formatDiffSummary(p.diff, draft);
      banners.push(el('div', { class: 'bar-ed-banner bar-ed-proposal' },
        el('strong', { textContent: p.source === 'agent' ? t('AI proposal preview:') : t('Proposal preview:') }),
        el('span', { textContent: summary }),
        ...(p.stale ? [el('span', { class: 'bar-ed-warn', textContent: t('Built from an older bar revision — review before keeping.') })] : []),
        ...(p.ignoredCount > 0 ? [el('span', { class: 'bar-ed-muted', textContent: tn(p.ignoredCount, '{n} invalid or pinned entry ignored.', '{n} invalid or pinned entries ignored.') })] : []),
      ));
    }

    // Inline notice when the person just hid a control whose feature is currently ON.
    if (this.#justHidActive && draft.hidden.includes(this.#justHidActive) && active.has(this.#justHidActive)) {
      const hidId = this.#justHidActive;
      const def = CONTROL_BY_ID.get(hidId);
      if (def) {
        banners.push(el('div', { class: 'bar-ed-banner bar-ed-active-note' },
          el('span', { textContent: t('{name} is now off the bar, and its feature stays on.', { name: def.label() }) }),
          ...(def.toggleable ? [el('button', {
            type: 'button', textContent: t('Switch off'),
            onclick: () => { this.host.toggleControl(hidId); this.#justHidActive = null; this.#renderBanners(); this.#renderBody(); },
          })] : []),
          el('button', { type: 'button', textContent: t('Put back'), onclick: () => { this.#justHidActive = null; this.#mutate(showControl(draft, hidId)); } }),
        ));
      }
    }

    slot.replaceChildren(...banners);
  }

  #renderBody(): void {
    const root = this.#drawer, body = this.#bodySlot, draft = this.#draft;
    if (!root || !body || !draft) return;
    const avail = this.host.getAvailableIds();
    const active = this.host.getActiveIds();

    // Make the drawer body a drop target to hide dragged controls from the bar.
    body.ondragover = e => {
      if (this.#drag?.kind !== 'control') return;
      if (CONTROL_BY_ID.get(this.#drag.controlId)?.pinned) return;
      e.preventDefault();
      root.classList.add('drop-hide');
    };
    body.ondragleave = e => {
      if (!body.contains(e.relatedTarget as Node | null)) root.classList.remove('drop-hide');
    };
    body.ondrop = e => {
      if (this.#drag?.kind !== 'control') return;
      const id = this.#drag.controlId;
      this.#drag = null;
      this.#clearDropMarks(this.host.barRoot);
      if (CONTROL_BY_ID.get(id)?.pinned) return;
      e.preventDefault();
      this.#hideDraftControl(id);
    };

    const sections: HTMLElement[] = [];
    const hiddenAvail = draft.hidden.filter(id => avail.has(id));
    const activeHidden = hiddenAvail.filter(id => active.has(id));

    if (activeHidden.length) {
      const row = el('div', { class: 'bar-ed-chips' });
      for (const id of activeHidden) {
        const def = CONTROL_BY_ID.get(id);
        if (!def) continue;
        row.append(el('span', { class: 'bar-ed-pill active' },
          el('span', { class: 'bar-ed-lamp', ariaHidden: 'true' }),
          el('span', { textContent: def.label() }),
          ...(def.hasSettings ? [el('button', { type: 'button', textContent: t('Settings'), onclick: () => this.host.openSettings(id) })] : []),
          ...(def.toggleable ? [el('button', { type: 'button', textContent: t('Off'), onclick: () => { this.host.toggleControl(id); this.#renderBody(); } })] : []),
          el('button', { type: 'button', textContent: t('Show'), onclick: () => this.#mutate(showControl(draft, id)) }),
        ));
      }
      sections.push(el('div', { class: 'bar-ed-sec' }, el('h4', { textContent: t('On, off the bar') }), row));
    }

    // Local usage suggestions (passive, explainable, never auto-applied).
    const suggestions = computeBarSuggestions(this.host.usage.data, draft, avail, active);
    if (suggestions.length) {
      const list = el('div', { class: 'bar-ed-suggestions' });
      for (const sug of suggestions.slice(0, 6)) {
        list.append(this.#renderSuggestion(sug, draft));
      }
      sections.push(el('div', { class: 'bar-ed-sec' }, el('h4', { textContent: t('Suggestions from local use') }), list));
    }

    // Off-the-bar tray grouped by factory home deck.
    const tray = el('div', { class: 'bar-ed-tray' });
    if (!hiddenAvail.length) {
      tray.append(el('p', { class: 'bar-ed-empty', textContent: t('Nothing is off the bar yet. Drag any button down here to hide it, drag deck titles to reorder them, or create a custom deck.') }));
    } else {
      for (const homeId of BUILTIN_DECK_IDS) {
        const groupItems = hiddenAvail.filter(id => CONTROL_BY_ID.get(id)?.homeDeck === homeId);
        if (!groupItems.length) continue;
        const chips = el('div', { class: 'bar-ed-chips' });
        for (const id of groupItems) {
          const def = CONTROL_BY_ID.get(id)!;
          const isOn = active.has(id);
          const chip = el('span', { class: isOn ? 'bar-ed-chip active' : 'bar-ed-chip' });
          chip.draggable = true;
          chip.ondragstart = e => {
            this.#drag = { kind: 'control', controlId: id };
            this.#markLegalDecks(this.host.barRoot, id);
            e.dataTransfer?.setData('text/plain', `control:${id}`);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
          };
          chip.ondragend = () => { this.#drag = null; this.#clearDropMarks(this.host.barRoot); };
          chip.append(
            el('span', { class: 'bar-ed-grip-dots', textContent: '⋮⋮', ariaHidden: 'true' }),
            ...(isOn ? [el('span', { class: 'bar-ed-lamp', ariaHidden: 'true' })] : []),
            el('span', { textContent: def.label() }),
            el('button', {
              type: 'button', textContent: '+', ariaLabel: t('Show {name} on bar', { name: def.label() }),
              tip: t('Put back on the bar'),
              onclick: () => this.#mutate(showControl(draft, id)),
            }),
          );
          chips.append(chip);
        }
        tray.append(el('div', { class: 'bar-ed-group' }, el('span', { class: 'bar-ed-group-name', textContent: builtinDeckTitle(homeId) }), chips));
      }
    }
    sections.push(el('div', { class: 'bar-ed-sec' }, el('h4', { textContent: t('Off the bar') }), tray));
    const below = this.host.below?.();
    if (below) {
      const box = el('input', { type: 'checkbox', checked: below.on }); box.onchange = () => { below.set(box.checked); };
      sections.push(el('div', { class: 'bar-ed-sec' }, el('h4', { textContent: t('Bottom bar') }), el('label', { class: 'bar-ed-check', tip: below.tip }, box, el('span', { textContent: below.name }))));
    }
    body.replaceChildren(...sections);
  }

  #renderFoot(): void {
    const foot = this.#footSlot;
    if (!foot) return;
    // Footer: local learning state + clear + off/on + separate WebMCP usage share opt-in.
    const learningOn = this.host.usage.data.enabled;
    const shareAgentBox = el('input', { type: 'checkbox', checked: this.host.getShareUsageWithAgent() });
    shareAgentBox.onchange = () => this.host.setShareUsageWithAgent(shareAgentBox.checked);
    foot.replaceChildren(
      el('span', { textContent: learningOn ? t('Learning locally: on (stays in this browser, suggestions only)') : t('Learning locally: off (opt-in, stays in this browser, never sent anywhere)') }),
      ...(learningOn ? [el('button', { type: 'button', class: 'bar-ed-link', textContent: t('Clear'), onclick: () => { this.host.usage.clear(); this.#renderBody(); this.#renderFoot(); } })] : []),
      el('button', {
        type: 'button', class: 'bar-ed-link',
        textContent: learningOn ? t('Turn off') : t('Turn on'),
        onclick: () => { this.host.usage.setEnabled(!learningOn); this.#renderBody(); this.#renderFoot(); },
      }),
      el('span', { class: 'bar-ed-spacer' }),
      el('label', { class: 'bar-ed-check', tip: t('Allow a browser AI connected via WebMCP to read coarse local usage counts. Off by default.') },
        shareAgentBox, el('span', { textContent: t('Share usage with browser AI') })),
    );
  }

  #renderSuggestion(sug: BarSuggestion, draft: BarSpec): HTMLElement {
    const def = CONTROL_BY_ID.get(sug.controlId);
    const name = def?.label() ?? sug.controlId;
    if (sug.kind === 'show') {
      const reason = sug.hiddenOpens >= 2
        ? tn(sug.hiddenOpens, '{name} — opened {n} time off the bar', '{name} — opened {n} times off the bar', { name })
        : tn(sug.activeDays, '{name} — used on {n} day off the bar', '{name} — used on {n} days off the bar', { name });
      return el('div', { class: 'bar-ed-sug' },
        el('span', { textContent: reason }),
        el('button', { type: 'button', textContent: t('Show on bar'), onclick: () => this.#mutate(showControl(draft, sug.controlId)) }),
        el('button', { type: 'button', textContent: t('Dismiss'), onclick: () => { this.host.usage.dismiss(sug.controlId); this.#renderDrawer(); } }),
      );
    }
    const reason = tn(sug.activeDays, '{name} — unused over {n} active day', '{name} — unused over {n} active days', { name });
    return el('div', { class: 'bar-ed-sug' },
      el('span', { textContent: reason }),
      el('button', { type: 'button', textContent: t('Hide'), onclick: () => this.#hideDraftControl(sug.controlId) }),
      el('button', { type: 'button', textContent: t('Always keep'), onclick: () => { this.host.usage.alwaysKeep(sug.controlId); this.#renderDrawer(); } }),
      el('button', { type: 'button', textContent: t('Dismiss'), onclick: () => { this.host.usage.dismiss(sug.controlId); this.#renderDrawer(); } }),
    );
  }
}

/**
 * Build the quick "Controls off the bar" panel (opened from the status bar's `Off bar` badge or
 * right-click menu without entering full drag-and-drop edit mode). Active hidden controls appear first.
 */
export function buildOffBarPanel(
  tools: HTMLElement,
  body: HTMLElement,
  opts: {
    spec: BarSpec;
    availableIds: ReadonlySet<BarControlId>;
    activeIds: ReadonlySet<BarControlId>;
    notifyCaution: boolean;
    onToggle(id: BarControlId): void;
    onOpenSettings(id: BarControlId, anchor: HTMLElement): void;
    onShowOnBar(id: BarControlId): void;
    onCustomize(): void;
  },
): void {
  tools.replaceChildren(
    el('button', { type: 'button', textContent: t('Customize top bar…'), onclick: () => opts.onCustomize() }),
  );
  const hidden = opts.spec.hidden.filter(id => opts.availableIds.has(id));
  if (!hidden.length) {
    body.replaceChildren(note(t('Every control is on the top bar.')));
    return;
  }
  const active = hidden.filter(id => opts.activeIds.has(id));
  const inactive = hidden.filter(id => !opts.activeIds.has(id));

  const renderRow = (id: BarControlId, isOn: boolean): HTMLElement => {
    const def = CONTROL_BY_ID.get(id)!;
    const isNotifyWarn = id === 'notify' && opts.notifyCaution;
    const row = el('div', { class: 'offbar-row' },
      el('span', { class: isNotifyWarn ? 'offbar-lamp caution' : isOn ? 'offbar-lamp on' : 'offbar-lamp', ariaHidden: 'true' }),
      el('span', { class: 'offbar-name', textContent: def.label() }),
      ...(isNotifyWarn ? [el('span', { class: 'offbar-warn', textContent: t('Needs attention') })] : []),
    );
    const actions = el('span', { class: 'offbar-actions' });
    if (def.toggleable) {
      actions.append(el('button', {
        type: 'button', textContent: isOn ? t('Off') : t('On'),
        onclick: () => opts.onToggle(id),
      }));
    }
    if (def.hasSettings) {
      const settingsBtn = el('button', {
        type: 'button', textContent: t('Settings'),
        onclick: () => opts.onOpenSettings(id, settingsBtn),
      });
      actions.append(settingsBtn);
    }
    actions.append(el('button', {
      type: 'button', textContent: t('Show'),
      tip: t('Put back on the bar'),
      onclick: () => opts.onShowOnBar(id),
    }));
    row.append(actions);
    return row;
  };

  const frag: HTMLElement[] = [];
  if (active.length) {
    frag.push(heading(t('On now')));
    for (const id of active) frag.push(renderRow(id, true));
  }
  if (inactive.length) {
    frag.push(heading(t('Other controls off the bar')));
    for (const id of inactive) frag.push(renderRow(id, false));
  }
  body.replaceChildren(...frag);
}
