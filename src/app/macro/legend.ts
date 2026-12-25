import { t } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { compactBar } from '../device.ts';
import type { ChartLine, MacroChart } from './chart.ts';
import { barWords, changeText, dayWords, lengthWords, macroPrice, multipleText } from './dates.ts';
import { knownDay } from './math.ts';
import { DAY, type Grain } from './candles.ts';

/**
 * What is written over the chart's top left corner: the candle pointed at, and a line for each curve over the price with what it stands at that
 * day, the multiple it is drawn at and its keys. Its words change with the pointer; its elements only when the curves do.
 */
export interface LegendHost {
  coin(): string; title(): string;
  /** The indicator a curve belongs to, its name and how many of its days the price closed above it. */
  about(at: HTMLElement, id: string): void; remove(id: string): void; measure(id: string): void; multiple(at: HTMLElement, id: string): void;
  /** Put a line that was pulled away back in its own place; and all of the chart as it opens. */
  home(id: string): void; reset(): void;
  measuring(): string;
  /** The row the pointer is on: its lines light up on the chart; null when it leaves. */
  light(id: string | null): void;
  /** Where the prices and the on-chain figures are from, in a line; `short`: their names alone. */
  sources(short: boolean): string;
  /** The day the chart is cut at, in words; null: today. */
  asOf(): string | null;
}
export interface LegendLine { readonly id: string; readonly name: string; readonly short: string; readonly by: number; /** Off its own place. */ readonly moved: boolean; readonly lines: readonly ChartLine[]; readonly early: boolean }

export class Legend {
  readonly root = el('div', { class: 'mc-legend' });
  #candle = el('div', { class: 'mc-candle' });
  #rows = el('div', { class: 'mc-lines' });
  /** Horizon's row, under the curves' (horizon-view.ts writes it). */
  readonly horizon = el('div', { class: 'mc-hz', hidden: true });
  /** Room under the lines for a word of the page's own that holds for this chart too (Argus's warning, inner/argus). */
  readonly guest = el('div', { class: 'mc-guest' });
  #note = el('div', { class: 'mc-note' });
  #reset = el('button', { type: 'button', class: 'mc-reset', hidden: true, tip: t('Returns every line and strip to its place, fits prices to the candles, and resets the time range to how the chart opens. Your drawings stay.') }, el('span', { textContent: t('Reset the chart') }));
  #built = ''; #values = new Map<string, { value: HTMLElement; by: HTMLButtonElement; home: HTMLButtonElement; row: HTMLElement; measure: HTMLButtonElement }>();
  /** The row of an indicator, for what opens beside it. */
  at(id: string): HTMLElement | null { return this.#values.get(id)?.row ?? null; }
  constructor(private chart: MacroChart, private host: LegendHost) { this.#reset.onclick = () => this.host.reset(); this.root.append(this.#candle, this.#rows, this.horizon, this.guest, this.#note, this.#reset); }
  /** The line that says where the figures are from. */
  get note(): HTMLElement { return this.#note; }
  /** As wide as the chart has room for it (px), or 0: as wide as its style lets it be. */
  fit(room: number): void { const to = room ? `${room}px` : ''; if (this.root.style.maxWidth !== to) this.root.style.maxWidth = to; }
  /** How far down the chart leaves room for it. The key at its foot comes and goes, and the candles do not make way for it. */
  get height(): number { return this.#note.offsetTop + this.#note.offsetHeight; }
  /** Where it ends with the button under it, while that is there: the candles do not make room for it, words over the plot do. */
  get foot(): number { return this.#reset.hidden ? this.height : this.#reset.offsetTop + this.#reset.offsetHeight; }

  /** The figures of the candle and the curves on the day pointed at. */
  say(lines: readonly LegendLine[], day: number, moved: boolean): void {
    const { chart, host } = this, days = chart.days; setHidden(this.#reset, !moved || !days.n); setHidden(this.#rows, !days.n); setHidden(this.#note, !days.n);
    // While another coin is on its way nothing of the one before it is said.
    if (!days.n) { this.#candle.textContent = ''; return; }
    const q = chart.pointer, under = q && q.region !== 'ladder' && q.region !== 'axis' ? chart.barUnder(q.x) : null, bars = under?.bars ?? chart.bars(), i = under?.i ?? bars.n - 1;
    const o = bars.o[i]!, h = bars.h[i]!, l = bars.l[i]!, c = bars.c[i]!, flat = chart.flat === 1, say = (v: number): string => flat ? multipleText(v / chart.unit) : macroPrice(v), up = c >= o;
    const part = (label: string, text: string, cls = ''): HTMLElement => el('span', { class: `mc-part ${cls}` }, el('i', { textContent: label }), el('b', { textContent: text }));
    // A phone has no room for the whole candle. First the day, the one every gauge and line is read on, and its price; then what the candle that holds it has
    // changed, called by its length (Karl, 2026-12-23: a month's name and candle stood over one day's readings). While a finger rests on one, its four prices
    // are a line under that, bare: the price over them has the dollar.
    const slim = compactBar(), bare = (label: string, v: number): HTMLElement => part(label, say(v).replace(/^\$/, ''));
    if (slim) this.#candle.replaceChildren(el('b', { class: 'mc-day', textContent: dayWords(days.from + day * DAY) }), part('', say(chart.closeOn(day))), part(grainName(bars.grain), changeText(c / o - 1), up ? 'up' : 'down'),
      ...(under ? [el('span', { class: 'mc-whole' }, bare(t('O'), o), bare(t('H'), h), bare(t('L'), l), bare(t('C'), c))] : []), ...this.#fromHigh(day));
    else this.#candle.replaceChildren(el('strong', { textContent: host.coin() }), el('span', { class: 'mc-grain', textContent: `${grainName(bars.grain)} · ${barWords(bars.t[i]!, bars.grain)}` }),
      part(t('O'), say(o)), part(t('H'), say(h)), part(t('L'), say(l)), part(t('C'), say(c)), part('', changeText(c / o - 1), up ? 'up' : 'down'), ...this.#fromHigh(day));
    const key = `${slim}|${lines.map(x => `${x.id}:${x.name}`).join('|')}`;
    if (key !== this.#built) { this.#built = key; this.#build(lines, slim); }
    for (const x of lines) {
      const at = this.#values.get(x.id); if (!at) continue;
      const { data } = x.lines[0]!, v = data[knownDay(data, day)], text = v !== undefined && Number.isFinite(v) ? macroPrice(v) : '–', by = x.by === 1 ? '×1' : multipleText(x.by);
      if (at.value.textContent !== text) at.value.textContent = text;
      if (at.by.textContent !== by) at.by.textContent = by;
      at.row.classList.toggle('moved', x.moved); setHidden(at.home, !x.moved); at.row.classList.toggle('early', x.early); at.measure.setAttribute('aria-pressed', String(host.measuring() === x.id));
    }
    const asOf = host.asOf(), note = [asOf ? t('Cut off at {day}: only what was known by then', { day: asOf }) : '', host.sources(slim)].filter(Boolean).join(' · ');
    if (this.#note.textContent !== note) this.#note.textContent = note;
    this.#note.classList.toggle('cut', asOf !== null);
  }
  #fromHigh(day: number): HTMLElement[] {
    const { days } = this.chart; let top = 0, at = 0; for (let i = 0; i <= day && i < days.n; i++) if (days.h[i]! > top) { top = days.h[i]!; at = i; }
    if (!top || at === day) return [];
    return [el('span', { class: 'mc-part mc-off', tip: t('How far below the highest price up to that day, and how long after') }, el('i', { textContent: t('from the high') }), el('b', { textContent: changeText(days.c[day]! / top - 1) }), el('i', { textContent: lengthWords(day - at) }))];
  }
  #build(lines: readonly LegendLine[], slim: boolean): void {
    this.#values.clear();
    this.#rows.replaceChildren(...lines.map(x => {
      const l = x.lines[0]!, value = el('span', { class: 'mc-value' }), by = el('button', { type: 'button', class: 'mc-by', tip: t('The multiple it is drawn at. Drag the line, or its tag on the price axis, to change it') }), home = el('button', { type: 'button', class: 'mc-home', hidden: true, ariaLabel: `${t('Put the line back in its place')}: ${x.name}`, tip: t('Put the line back in its place. Double-clicking the line does the same.') });
      const help = el('button', { type: 'button', class: 'script-row-about', ariaLabel: `${t('What this shows')}: ${x.name}`, tip: t('What this shows') }), measure = el('button', { type: 'button', class: 'mc-measure', textContent: '÷', tip: t('Measure the price against this line: it lies flat, and the axis shows multiples of it') }), off = el('button', { type: 'button', textContent: '×', ariaLabel: `${t('Remove')}: ${x.name}`, tip: t('Remove') });
      by.onclick = () => this.host.multiple(by, x.id); home.onclick = () => this.host.home(x.id); help.onclick = () => this.host.about(help, x.id); measure.onclick = () => this.host.measure(x.id); off.onclick = () => this.host.remove(x.id);
      const key = el('span', { class: `mc-key${l.dashed ? ' dashed' : ''}` }); key.style.setProperty('--key', l.color);
      // On a phone the name opens the card, which holds the rest.
      const name = slim ? el('button', { type: 'button', class: 'mc-name', textContent: x.short, ariaLabel: `${t('What this shows')}: ${x.name}` }) : el('span', { class: 'mc-name', textContent: x.name }); if (slim) name.onclick = () => this.host.about(name, x.id);
      const row = el('div', { class: 'mc-line' }, key, name, el('span', { class: 'mc-place' }, by, home), value, ...(slim ? [] : [el('span', { class: 'script-row-tool mc-tools' }, help, measure, off)]));
      row.onpointerenter = e => { if (e.pointerType !== 'touch') this.host.light(x.id); }; row.onpointerleave = () => this.host.light(null);
      this.#values.set(x.id, { value, by, home, row, measure }); return row;
    }));
    setHidden(this.#rows, !lines.length);
  }
}

/** The keys beside a strip's name: what it shows, and putting it away. One set a strip, placed as the chart draws. */
export class StripTools {
  readonly root = el('div', { class: 'mc-striptools' });
  #built = '';
  constructor(private chart: MacroChart, private host: Pick<LegendHost, 'about' | 'remove'> & { /** Make a strip tall, or let it stand as it would again. */ tall(id: string): void; isTall(id: string): boolean; /** Whether the price can be drawn in a strip's colours, whether it is, and to change it. */ dyes(id: string): boolean; dyed(): boolean; dye(): void }) {}
  /** The key that opens a strip's card. */
  at(id: string): HTMLElement | null { const i = this.chart.strips.findIndex(s => s.id === id); return this.root.children[i]?.querySelector<HTMLElement>('.script-row-about') ?? null; }
  place(): void {
    const c = this.chart, key = c.strips.map(s => s.id).join();
    if (key !== this.#built) {
      this.#built = key;
      this.root.replaceChildren(...c.strips.map(s => { const help = el('button', { type: 'button', class: 'script-row-about', ariaLabel: `${t('What this shows')}: ${s.name}`, tip: t('What this shows') }), off = el('button', { type: 'button', textContent: '×', ariaLabel: `${t('Remove')}: ${s.name}`, tip: t('Remove') }); help.onclick = () => this.host.about(help, s.id); off.onclick = () => this.host.remove(s.id); const tall = el('button', { type: 'button', class: 'mc-tall', ariaLabel: `${t('Taller')}: ${s.name}`, tip: t('Taller, or back to normal. Drag its top edge for any height.') }); tall.onclick = () => this.host.tall(s.id);
        const dye = this.host.dyes(s.id) ? el('button', { type: 'button', class: 'mc-dye', ariaLabel: t('Show the price in these colours'), tip: t('Show the price in these colours, as one line instead of candles') }) : null; if (dye) dye.onclick = () => this.host.dye(); return el('span', { class: 'script-row-tool mc-tools' }, ...(dye ? [dye] : []), tall, help, off); }));
    }
    [...this.root.children].forEach((n, i) => { const top = `${c.stripTop(i) + 4}px`, right = `${c.width - c.plotW + 6}px`, s = (n as HTMLElement).style, press = (cls: string, on: boolean): void => { const b = n.querySelector<HTMLElement>(cls); if (b && b.ariaPressed !== String(on)) b.ariaPressed = String(on); }; press('.mc-tall', this.host.isTall(c.strips[i]!.id)); press('.mc-dye', this.host.dyed()); if (s.top !== top) s.top = top; if (s.right !== right) s.right = right; });
  }
}

const grainName = (g: Grain): string => ({ day: t('Day'), week: t('Week'), month: t('Month') })[g];
