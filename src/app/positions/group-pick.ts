/**
 * Whose positions are shown, as one control wherever it is chosen: the pane's header, the panel of the Chart deck's button, the Range panel. A list of
 * +PnL, −PnL and Everyone, then the eight by all-time profit under their heading (Karl, 2026-12-13), then the eight by account size under theirs (Karl,
 * 2026-12-16), its box always saying the one chosen. Eight the files read do not tell apart (`Positions.banded`, `accounted`) are left out, so no choice is
 * offered that would draw nothing; without either it is the three buttons it was before.
 *
 * Beside the list, a **+** (Karl, 2026-12-18, a member's idea; the rules Neon and the advisers agreed): with one of the eight chosen it opens the eight of
 * its list as a checklist, and up to three of them are shown together (`ComboGroup`); never one list's with the other's. A click in the list still
 * chooses one group alone. With +PnL, −PnL or Everyone chosen, or three combined, the + stays in place, muted, and says how it is used.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { nicknamesOn } from '../trader-names.ts';
import { segmented } from '../ui.ts';
import { bandChoices, groupChoices, sizeChoices } from './group-words.ts';
import { openMenu, type MenuItem } from '../menu.ts';
import { COMBO_MAX, groupOfMembers, isCombo, isGroup, membersOf, splitOf, type LitGroup, type PositionsGroup } from './model.ts';
import { groupLabel } from './group-words.ts';

export class GroupPick {
  readonly root = el('span', { class: 'pos-pick' });
  #key = '';
  #select: HTMLSelectElement | null = null;
  #seg: HTMLElement | null = null;
  #plus: HTMLButtonElement | null = null;
  /** The list's own entry for a combination chosen: the list's box says it as it says any group. */
  #combo: HTMLOptionElement | null = null;
  #menu: { close(): void; check(id: string, on: boolean): void } | null = null;

  constructor(private readonly state: () => { group: PositionsGroup; banded: boolean; accounted: boolean }, private readonly choose: (group: PositionsGroup) => void, private readonly plain = false) { this.sync(); }

  /** Say the group chosen. The control itself is made again only when what it offers changes, so the keyboard stays on it. */
  sync(): void {
    const { group, banded, accounted } = this.state(), key = banded || accounted ? `list|${banded}|${accounted}|${nicknamesOn()}` : 'seg';
    if (key !== this.#key) {
      // The list is made again: a checklist open on its + would stand over a + no longer in the page.
      this.#menu?.close();
      this.#key = key;
      const pick = (value: string): void => { if (isGroup(value) && value !== this.state().group) this.choose(value); };
      if (banded || accounted) {
        const select = this.#select = el('select', { class: 'pos-who', ariaLabel: t('Traders'), tip: t('Whose positions are shown, in the bars, the table and the circles: +PnL, −PnL, everyone, or one group by all-time profit or by account size.') });
        const options = (of: readonly [PositionsGroup, string][]): HTMLElement[] => of.map(([value, label]) => el('option', { value, textContent: label }));
        select.append(...options(groupChoices()), ...(banded ? [el('optgroup', { label: t('All-time profit') }, ...options(bandChoices()))] : []), ...(accounted ? [el('optgroup', { label: t('Account size') }, ...options(sizeChoices()))] : []));
        select.addEventListener('change', () => { pick(select.value); });
        const plus = this.#plus = el('button', { type: 'button', class: 'pos-plus' });
        plus.addEventListener('click', () => { this.#openPlus(); });
        this.#seg = null; this.#combo = null;
        this.root.replaceChildren(select, plus);
      } else {
        const seg = this.#seg = segmented(groupChoices(), group, pick);
        seg.classList.toggle('plain', this.plain); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', t('Traders'));
        this.#select = null; this.#plus = null; this.#combo = null;
        this.root.replaceChildren(seg);
      }
    }
    if (this.#select) this.#sayCombo(group);
    if (this.#select && this.#select.value !== group) this.#select.value = group;
    if (this.#plus) {
      const open = !!splitOf(group) && membersOf(group).length < COMBO_MAX, label = open ? t('Combine with up to two more groups of this list.') : membersOf(group).length >= COMBO_MAX
        ? t('Three groups are combined, the most. Untick one with + to swap it.') : t('Choose one group by all-time profit or by account size first; + then combines it with up to two more of the same list.');
      this.#plus.setAttribute('aria-disabled', String(!splitOf(group)));
      if (this.#plus.dataset.tip !== label) { this.#plus.dataset.tip = label; this.#plus.setAttribute('aria-label', label); }
    }
    groupChoices().forEach(([value], i) => {
      const b = this.#seg?.children[i];
      if (!b || b.getAttribute('aria-pressed') === String(value === group)) return;
      b.classList.toggle('on', value === group); b.setAttribute('aria-pressed', String(value === group));
    });
  }

  /** The list's box says a combination by its own entry at the top, there only while one is chosen. */
  #sayCombo(group: PositionsGroup): void {
    const select = this.#select!;
    if (!isCombo(group)) { if (this.#combo) { this.#combo.remove(); this.#combo = null; select.classList.remove('combined'); select.removeAttribute('title'); } return; }
    if (!this.#combo) { this.#combo = el('option', { value: group }); select.prepend(this.#combo); select.classList.add('combined'); }
    const label = groupLabel(group);
    if (this.#combo.value !== group) this.#combo.value = group;
    if (this.#combo.textContent !== label) { this.#combo.textContent = label; select.title = label; }
  }
  /** The eight of the chosen group's list, ticked where combined: each press adds one or takes it away, the menu staying open for the next. */
  #openPlus(): void {
    // A second press on the + closes its checklist.
    if (this.#menu) { this.#menu.close(); return; }
    const group = this.state().group, split = splitOf(group), plus = this.#plus;
    if (!split || !plus) return;
    const members = new Set(membersOf(group)), id = (i: number): string => `${split}:${i}`;
    const items: MenuItem[] = [
      { id: 'head', label: split === 'pnl' ? t('All-time profit') : t('Account size'), heading: true },
      ...Array.from({ length: 8 }, (_, i): MenuItem => ({ id: id(i), label: groupLabel(id(i) as LitGroup), checked: members.has(i) })),
    ];
    plus.classList.add('open');
    this.#menu = openMenu(plus, items, '', {
      onPreview: () => {},
      onSelect: chosen => {
        const now = membersIn(this.state().group, split), index = Number(chosen.slice(chosen.indexOf(':') + 1));
        // Taking the last away, or a fourth, changes nothing: the box keeps what is shown. Four made or lost are +PnL or −PnL, and one of them can still be taken away here.
        const next = now && groupOfMembers(split, now.includes(index) ? now.filter(i => i !== index) : [...now, index]);
        if (!next || !isGroup(next)) return;
        this.choose(next);
        const kept = new Set(membersIn(next, split) ?? []);
        for (let i = 0; i < 8; i++) this.#menu?.check(id(i), kept.has(i));
      },
    }, 'left', { stays: true, keepPanel: true, title: t('Combine groups'), onClose: () => { plus.classList.remove('open'); this.#menu = null; } });
  }
}

/** The groups of `split` that `group` is made of: its members, the four of +PnL or −PnL, or null where it is none of that list's. */
function membersIn(group: PositionsGroup, split: 'pnl' | 'size'): number[] | null {
  if (splitOf(group) === split) return membersOf(group);
  return split === 'pnl' && group === 'profitable' ? [0, 1, 2, 3] : split === 'pnl' && group === 'losing' ? [4, 5, 6, 7] : null;
}
