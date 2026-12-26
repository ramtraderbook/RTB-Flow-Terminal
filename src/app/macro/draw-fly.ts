import { t } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { closePanel, openPanel } from '../ui.ts';
import { pictureOf } from '../draw/bar.ts';
import { lone } from '../ui/lone.ts';
import { ALIASES } from '../draw/kit/aliases.ts';
import type { Entry } from '../draw/kit/all.ts';
import { FAMILIES, familyName, familySays, type Family } from '../draw/kit/tool.ts';
import { quickOf, type MacroDraw } from './draw.ts';

/**
 * Picking a tool. Resting on a family in the rail opens its tools beside it; resting on one of them draws it on the chart at once, faintly, on the
 * turns it would be put on, so what a name means is seen before it is chosen. A press takes the tool up; the wand leaves the drawing where it was
 * shown. The catalogue holds every tool with a search that knows the names they go by elsewhere.
 */
const WAND = '<path d="M3.75 20 12.75 11"/><path d="M15.75 4v4M13.75 6h4M18.75 11v3M17.25 12.5h3M8.75 5v2.4M7.55 6.2h2.4"/>';

export class ToolFly {
  readonly root = el('div', { class: 'draw-editor mc-fly', hidden: true });
  #family: Family | null = null; #button: HTMLElement | null = null; #timer = 0; #leaving = false; #says = el('div', { class: 'mc-fly-says' }); #rows = new Map<string, HTMLElement>();
  constructor(private d: MacroDraw) {
    this.root.onpointerenter = () => { this.#leaving = false; window.clearTimeout(this.#timer); }; this.root.onpointerleave = () => { this.d.look(null); this.#tell(null); this.wait(); };
  }
  /** The pointer rests on a family: shown after a moment, sooner where another is open. */
  soon(f: Family, b: HTMLElement): void { this.#leaving = false; window.clearTimeout(this.#timer); this.#timer = window.setTimeout(() => this.open(f, b), this.#family ? 50 : 170); }
  /** The pointer went elsewhere: it closes unless it comes back. */
  wait(): void { window.clearTimeout(this.#timer); if (this.#family) this.#timer = window.setTimeout(() => this.close(), 340); }
  leave(): void { if (this.#family && !this.#leaving) { this.#leaving = true; this.wait(); } }
  toggle(f: Family, b: HTMLElement): void { openPanel(b, { title: familyName(f), width: 340, onClose: () => this.d.look(null) }, (_tools, body) => { body.append(el('p', { class: 'panel-note', textContent: familySays(f) }), ...this.d.entriesOf(f).map(e => this.#row(e, () => closePanel(), true))); }); }

  open(f: Family, b: HTMLElement): void {
    this.#leaving = false; window.clearTimeout(this.#timer); if (this.#family === f) return;
    this.#family = f; this.#button = b; this.#rows.clear(); this.d.look(null);
    this.root.replaceChildren(el('b', { class: 'mc-fly-name', textContent: familyName(f) }), ...this.d.entriesOf(f).map(e => this.#row(e, () => this.close(), false)), this.#says); this.#tell(null); setHidden(this.root, false); this.d.picking(true); this.sync(); this.#place();
  }
  close(): void { window.clearTimeout(this.#timer); this.#leaving = false; if (!this.#family) return; this.#family = null; setHidden(this.root, true); this.d.picking(false); this.d.look(null); }
  sync(): void { for (const [id, row] of this.#rows) row.classList.toggle('on', this.d.draw.tool !== null && this.#held(id)); }
  #held(id: string): boolean { const e = this.d.entriesOf(this.#family ?? 'lines').find(x => x.id === id); return e ? this.d.holds(e) : false; }
  #place(): void {
    const box = this.d.root.getBoundingClientRect(), b = this.#button!.getBoundingClientRect(), tall = this.root.offsetHeight, top = Math.max(6, Math.min(box.height - tall - 8, b.top - box.top - 30));
    this.root.style.top = `${top}px`; this.root.style.left = '6px';
  }
  #tell(e: Entry | null): void {
    const f = this.#family; if (!e) { this.#says.replaceChildren(el('span', { textContent: f ? familySays(f) : '' })); return; }
    const n = e.tool ? e.tool.points : e.kind === 'position' || e.kind === 'channel' ? 3 : e.kind === 'trend' || e.kind === 'zone' ? 2 : 1, points = typeof n === 'number' ? n : n[0], quick = quickOf(e.id);
    this.#says.replaceChildren(el('span', { textContent: e.says() }), el('small', { textContent: [e.tool?.pen ? t('Hold and drag to draw') : `${points}${typeof n === 'number' ? '' : '+'} ${points === 1 && typeof n === 'number' ? t('point') : t('points')}`, quick].filter(Boolean).join(' · ') }));
  }
  #row(e: Entry, done: () => void, words: boolean): HTMLElement {
    const d = this.d, take = el('button', { type: 'button', class: 'mc-tool-take mc-flat' }, pictureOf(e.glyph), el('span', {}, el('span', { textContent: e.name() }), ...(words ? [el('small', { textContent: e.says() })] : [])));
    const put = el('button', { type: 'button', class: 'mc-tool-put mc-flat', ariaLabel: `${t('Place it for me')}: ${e.name()}`, tip: t('Place it automatically on the turns in view') }); lone(put, WAND, 16, 1.5); setHidden(put, d.spots(e) === null);
    const row = el('div', { class: 'mc-tool' }, take, put); this.#rows.set(e.id, row);
    row.onpointerenter = p => { if (p.pointerType === 'touch') return; d.look(e); this.#tell(e); };
    take.onfocus = () => { if (take.matches(':focus-visible')) { d.look(e); this.#tell(e); } };
    take.onclick = () => { done(); d.take(e); }; put.onclick = () => { done(); d.put(e); }; return row;
  }

  /** Every tool there is, by family, with a search. */
  catalogue(at: HTMLElement): void {
    this.close(); const d = this.d, cards: { e: Entry; card: HTMLElement; text: string }[] = [], groups: { node: HTMLElement; of: HTMLElement[] }[] = [], none = el('p', { class: 'panel-note', textContent: t('No tool matches that name.'), hidden: true });
    const panel = openPanel(at, { title: t('All the drawing tools'), width: 900, align: 'left', resizable: 'hlm-macro-tools', onClose: () => d.look(null) }, (tools, body) => {
      const find = el('input', { type: 'search', class: 'mc-find', placeholder: t('Find a tool by any of its names'), ariaLabel: t('Find a tool') });
      find.oninput = () => { const words = find.value.toLowerCase().split(/\s+/).filter(Boolean); let any = false; for (const c of cards) { const on = words.every(w => c.text.includes(w)); setHidden(c.card, !on); any ||= on; } for (const g of groups) setHidden(g.node, g.of.every(c => c.hidden)); setHidden(none, any); };
      find.onkeydown = e => { if (e.key === 'Enter') cards.find(c => !c.card.hidden)?.card.querySelector<HTMLButtonElement>('.mc-tool-take')?.click(); };
      tools.append(find);
      for (const f of FAMILIES) {
        const own = d.entriesOf(f).map(e => { const card = this.#row(e, () => closePanel(), true); cards.push({ e, card, text: `${e.name()} ${e.says()} ${familyName(f)} ${ALIASES[e.id] ?? ''}`.toLowerCase() }); return card; });
        const node = el('section', { class: 'mc-toolgroup' }, el('h4', {}, familyName(f), el('small', { textContent: familySays(f) })), el('div', { class: 'mc-toolgrid' }, ...own)); groups.push({ node, of: own }); body.append(node);
      }
      body.append(none, d.page.inGuide('macro-tools')); window.setTimeout(() => { if (!matchMedia('(pointer: coarse)').matches) find.focus(); }, 0);
    });
    d.beside(panel, at);
  }
}
