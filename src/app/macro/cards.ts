import { t, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { HoverCard } from '../hovercard.ts';
import { closePanel, heading, note, openPanel } from '../ui.ts';
import type { InfoLine } from '../infobox.ts';
import { DAY, type Days } from './candles.ts';
import { GROUPS, INDICATORS, groupAsks, groupName, hasFor, indicator, leansOf, type Indicator } from './catalog.ts';
import { lampOf } from './bar.ts';
import { earlierName, gauge, shownOf, turnGauge } from './meter.ts';
import { casesOf, type Case } from './record.ts';
import { changeText, dayWords, macroPrice, nearDay, shareText } from './dates.ts';
import { knownDay } from './math.ts';
import type { MacroPage, Ready } from './page.ts';
import { OPENS, PAST_H, measures, paintPast, paintPointed, pastOf, spotAt, type Past, type PastLook, type PastOf, type Spot } from './past.ts';
import { GREAT, tagsOf, tagsSaid } from './tags.ts';
import { pixelRatio } from '../pixel-ratio.ts';

/**
 * What an indicator is, said in three depths: a card under the pointer on its instrument, a pop-up with its whole past and record, and the
 * catalogue of all of them. Everything is shown before it is said: the reading over all its days with today's place on it comes first.
 */
export class Cards {
  #hover: HoverCard | null = null; #open: string | null = null;
  #seen: IntersectionObserver | null = null; #follow = 0;
  constructor(private page: MacroPage) {}

  /** Not beside its own pop-up, which says all of it: the bar asks again with every price, and the card would lie over what a press has just opened. */
  hover(id: string | null, at: HTMLElement | null): void {
    if (!id || !at || id === this.#open) { this.#hover?.hide(); return; }
    const i = indicator(id); if (!i) return;
    const r = this.page.ready(id), day = r ? knownDay(r.made.read, this.page.day) : this.page.day, box = at.getBoundingClientRect(), lines: InfoLine[] = [{ text: i.name(), bold: true }, { text: i.asks(), color: 'muted', wrap: true }];
    if (r) { const v = r.made.read[day]!, place = r.place[day]!; lines.push({ label: dayWords(this.page.allDays.from + day * DAY), text: Number.isFinite(v) ? i.say(v) : '–', rule: true }); if (Number.isFinite(place)) { const ever = everOf(r.made.read, day); lines.push(ever ? { text: ever === 'high' ? t('Higher than ever before') : t('Lower than ever before') } : { label: t('Higher than'), text: t('{share} of the days before', { share: shareText(Math.min(0.994, place)) }) }, ...this.#marks(id)); } }
    else lines.push({ text: t('Loading its past…'), color: 'muted', rule: true });
    lines.push({ label: t('Published'), text: published(i) });
    if (r && r.since > 0 && day < r.since) lines.push({ text: t('Dashed: on this day its rule did not exist yet, so nothing lights up.'), color: 'muted', wrap: true });
    lines.push({ text: t('Press to draw it. Right-click to open its past and record.'), color: 'muted', rule: true, wrap: true });
    (this.#hover ??= new HoverCard()).show(lines, box.left - 6, box.bottom - 8);
  }
  /** What the faint mark on its gauge says, and what it means that it is lit. */
  #marks(id: string): InfoLine[] {
    const { back } = this.page.look, { state, end } = shownOf(this.page.reading(id)), was = back && state === 'known' ? this.page.reading(id, back) : null;
    return [...(was && shownOf(was).state === 'known' ? [{ label: earlierName(back), text: shareText(was.place) }] : []), ...(state === 'known' && end ? [{ text: end === 'high' ? t('Lit: it is in its highest 5 % so far.') : t('Lit: it is in its lowest 5 % so far.'), wrap: true }] : [])];
  }
  /** The card of the panel of lamps: the day, how many readings stand at an edge, and what to make of that. */
  sayAll(lines: readonly string[] | null, at: HTMLElement): void {
    if (!lines || this.#open === 'catalogue') { this.#hover?.hide(); return; }
    const box = at.getBoundingClientRect(); (this.#hover ??= new HoverCard()).show(lines.map((text, i): InfoLine => i === 0 ? { text, bold: true } : i === lines.length - 1 && i > 1 ? { text, color: 'muted', rule: true, wrap: true } : { text, wrap: true }), box.left - 6, box.bottom - 8);
  }
  close(): void { this.#hover?.hide(); if (this.#open) closePanel(); }
  /** An indicator's gauge as it looks now, turned to the day shown where its past is here. */
  #gauge(id: string): SVGElement { const g = gauge(this.page.look, 'card', leansOf(id)); g.dataset.of = id; turnGauge(g, back => this.page.reading(id, back)); return g; }
  #turn(root: Element): void { const g = root.querySelector<SVGElement>('.mc-gauge[data-of]'); if (g) turnGauge(g, back => this.page.reading(g.dataset.of!, back)); }
  /** Those of a pop-up that is open, in another look. */
  dress(): void { if (this.#open) for (const g of document.querySelectorAll<SVGElement>('.panel .mc-gauge[data-of]')) g.replaceWith(this.#gauge(g.dataset.of!)); }

  /** The pop-up of one indicator. */
  open(id: string, at: HTMLElement): void {
    const i = indicator(id); if (!i) return; this.page.want(id);
    let off = (): void => {}, wait = 0; const picture = new PastPicture(this.page);
    openPanel(at, { title: i.name(), width: 470, align: 'left', stays: true, onClose: () => { off(); window.clearInterval(wait); picture.close(); if (this.#open === id) this.#open = null; } }, (_tools, body) => {
      const said = el('p', { class: 'mc-said' }), words = el('span', {}), record = el('div', { class: 'mc-record' }), dial = el('span', { class: 'mc-said-dial' }, this.#gauge(id) as unknown as Node); let seen = '', days = -1; said.append(dial, words);
      // It follows the day the chart shows, as its gauge does.
      const fill = (): boolean => {
        const r = this.page.make(id); if (!r) return false;
        const day = knownDay(r.made.read, this.page.day), v = r.made.read[day]!, place = r.place[day]!, key = `${day} ${this.page.days.n} ${v} ${this.page.palette.label}`; this.#turn(dial); if (key === seen) return true; seen = key;
        words.replaceChildren(el('b', { textContent: Number.isFinite(v) ? i.say(v) : '–' }), ` ${dayWords(this.page.allDays.from + day * DAY)}${Number.isFinite(place) ? ` · ${standsWords(r, day)}` : ''}`);
        picture.fill(r, day); if (days !== this.page.days.n) { days = this.page.days.n; record.replaceChildren(...recordOf(r, this.page)); } return true;
      };
      const s = this.page.settings.state, draw = toggle(t('Draw it'), s.on.includes(id), on => this.page.setOn(id, on)), pin = toggle(t('Keep in the bar'), s.pins.includes(id), on => this.page.setPin(id, on));
      body.append(el('p', { class: 'mc-asks', textContent: i.asks() }), picture.root, said, el('div', { class: 'mc-choices' }, draw, pin), heading(t('How it is made')), note(i.how()), ...this.page.course.lineTo(id), heading(t('Published')), note(publishedLong(i)), record, this.page.inGuide('macro-dials'));
      if (!fill()) { words.textContent = t('Loading its past…'); wait = window.setInterval(() => { if (fill()) window.clearInterval(wait); }, 120); } off = this.page.tell(() => { fill(); });
    });
    // Only now: opening it closed the one before, which may have been its own, and had the bar say again what the pointer rests on.
    this.#open = id; this.#hover?.hide();
  }

  /** All the indicators by the question they answer: each with its past, its needle, and whether it is drawn and pinned. */
  catalogue(at: HTMLElement): void {
    openPanel(at, { title: t('Indicators'), width: 860, align: 'edge', stays: true, resizable: 'macro-catalogue', onClose: () => { this.#seen?.disconnect(); window.clearInterval(this.#follow); this.#open = null; } }, (tools, body) => {
      const find = el('input', { type: 'search', class: 'mc-find', placeholder: t('Find an indicator'), ariaLabel: t('Find an indicator') }); tools.append(find);
      const cards: { i: Indicator; root: HTMLElement; group: HTMLElement }[] = [];
      // The names follow the day pointed at, and the indicators still being worked out as they come in.
      const lit = el('section', { class: 'mc-lit' }); this.#lit(lit); body.append(lit); window.clearInterval(this.#follow); this.#follow = window.setInterval(() => { if (lit.isConnected) this.#lit(lit); else window.clearInterval(this.#follow); }, 200);
      this.#seen?.disconnect(); const seen = this.#seen = new IntersectionObserver(found => { for (const f of found) if (f.isIntersecting) { seen.unobserve(f.target); this.#fill(f.target as HTMLElement); } }, { rootMargin: '120px' });
      for (const g of GROUPS) {
        const mine = [...INDICATORS.filter(i => i.group === g && hasFor(i, this.page.coin))]; if (!mine.length) continue;
        const grid = el('div', { class: 'mc-cards' }), box = el('section', { class: 'mc-group' }, el('h4', { textContent: groupName(g) }), el('p', { class: 'mc-asks', textContent: groupAsks(g) }), grid);
        for (const i of mine) { const root = this.#card(i); grid.append(root); cards.push({ i, root, group: box }); seen.observe(root); }
        body.append(box);
      }
      if (this.page.coin !== 'BTC') body.append(note(t('What the coins cost, who moves them and what miners earn are read from the chain, and so far only from Bitcoin’s.')));
      body.append(this.page.inGuide('macro-dials'));
      find.oninput = () => { const q = find.value.trim().toLowerCase(); setHidden(lit, !!q); for (const c of cards) c.root.hidden = !!q && ![c.i.name(), c.i.short(), c.i.asks(), c.i.since.by, c.i.id].some(w => w.toLowerCase().includes(q)); for (const c of cards) c.group.hidden = ![...c.group.querySelectorAll<HTMLElement>('.mc-card')].some(n => !n.hidden); };
      if (matchMedia('(pointer: fine)').matches) window.setTimeout(() => find.focus({ preventScroll: true }), 0);
    });
    this.#open = 'catalogue'; this.#hover?.hide();
  }
  /** What the lit lamps are, by name: the indicators that call the price high or low on the day shown. */
  #lit(root: HTMLElement): void {
    const { page } = this, day = page.day, all = INDICATORS.filter(i => hasFor(i, page.coin)).map(i => ({ i, lamp: lampOf(i, page.readingAt(i.id, day)) })), known = all.filter(x => x.lamp !== 'none').length;
    const said = `${day} ${known ? 1 : 0} ${all.filter(x => x.lamp === 'high' || x.lamp === 'low').map(x => x.i.id + x.lamp).join()}`; if (root.dataset.said === said) return; root.dataset.said = said;
    const row = (lamp: 'high' | 'low', word: string): Node[] => { const mine = all.filter(x => x.lamp === lamp); return [el('span', {}, word, el('b', { textContent: String(mine.length) })), el('div', {}, ...(mine.length ? mine.map(({ i }) => { const b = el('button', { type: 'button', class: 'mc-lit-name', textContent: i.short(), tip: i.name() }); b.onclick = () => this.open(i.id, b); return b; }) : [el('i', { textContent: t('none') })]))]; };
    root.replaceChildren(el('h4', { textContent: t('What they say about the price on {day}', { day: dayWords(page.allDays.from + day * DAY) }) }), ...(known ? [el('div', { class: 'mc-lit-rows' }, ...row('high', t('high')), ...row('low', t('low')))] : [el('p', { class: 'mc-asks', textContent: t('No indicator has a year of readings by then.') })]));
  }
  #card(i: Indicator): HTMLElement {
    const s = this.page.settings.state, name = el('button', { type: 'button', class: 'mc-card-name mc-flat', textContent: i.name(), tip: t('Its past, how it is made and its record') });
    const root = el('div', { class: 'mc-card' }, el('div', { class: 'mc-card-head' }, name, this.#gauge(i.id) as unknown as Node), el('canvas', { class: 'mc-spark' }), el('p', { textContent: i.asks() }), el('div', { class: 'mc-card-foot' }, toggle(t('Draw'), s.on.includes(i.id), on => this.page.setOn(i.id, on)), toggle(t('In the bar'), s.pins.includes(i.id), on => this.page.setPin(i.id, on)), el('span', { class: 'mc-when', textContent: i.since.sure === 'none' || i.since.sure === 'old' ? '' : published(i, true) })));
    root.dataset.id = i.id; name.onclick = () => this.open(i.id, name); return root;
  }
  #fill(root: HTMLElement): void {
    const id = root.dataset.id!; this.page.want(id);
    const draw = (): boolean => { const r = this.page.make(id); if (!r) return false; paintSpark(root.querySelector('canvas')!, r, this.page.days, knownDay(r.made.read, this.page.day), this.page); this.#turn(root); return true; };
    if (!draw()) { const wait = window.setInterval(() => { if (!root.isConnected || draw()) window.clearInterval(wait); }, 150); }
  }
}

/** Readings that say little on an even scale: those that keep close to the 1 between gain and loss, or between more and less, and growth, which goes by doublings; and the second line of a rule that has two. */
const NEAR = { scale: 'near', steps: [1.1, 0.9, 1.4] } as const, SCALES: Readonly<Record<string, Partial<Pick<PastOf, 'scale' | 'steps' | 'marks'>>>> = { sopr: NEAR, sthsopr: NEAR, hash: NEAR, pace: { scale: 'change', steps: [1, 3, 9] }, ma2y: { marks: [1, 5] } };
/**
 * The picture a pop-up opens with (past.ts) and its numbers in words. The day pointed at is shown in both rows, and near a great high or low that one;
 * what a finger has shown stays until it touches elsewhere. The picture itself is drawn once and kept: what a pointer adds lies over it.
 */
export class PastPicture {
  readonly #canvas = el('canvas', { class: 'mc-past', role: 'img' }); readonly #kept = el('canvas', {}); readonly #none = note(t('No reading by this day.')); readonly #said = note(''); readonly root = el('div', {}, this.#canvas, this.#none, this.#said);
  #from: PastOf | null = null; #look: PastLook | null = null; #plan: Past | null = null; #r: Ready | null = null; #card: HoverCard | null = null; readonly #gone = new AbortController(); #size: ResizeObserver | null = null;
  /** The day pointed at, and whether that is the great day there; how far the picture has opened. */
  #day = -1; #near = false; #at = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0; #frame = 0;
  constructor(private page: MacroPage) {
    const c = this.#canvas, { signal } = this.#gone; c.style.height = `${PAST_H}px`; setHidden(this.#none, true);
    c.onpointermove = c.onpointerdown = e => { const box = c.getBoundingClientRect(); this.#point(e.clientX - box.left, e.clientY - box.top, e); }; c.onpointerleave = e => { if (e.pointerType !== 'touch') this.#leave(); }; c.onpointercancel = () => this.#leave();
    addEventListener('pointerdown', e => { if (e.target !== c) this.#leave(); }, { capture: true, passive: true, signal }); addEventListener('scroll', e => { if (e.target instanceof Node && e.target.contains(c)) this.#leave(); }, { capture: true, passive: true, signal });
    if (typeof ResizeObserver === 'function') (this.#size = new ResizeObserver(() => this.#draw())).observe(this.root);
  }
  /** The pop-up is gone: so is the card beside the pointer. */
  close(): void { this.#gone.abort(); this.#size?.disconnect(); cancelAnimationFrame(this.#frame); this.#card?.remove(); this.#card = null; }
  fill(r: Ready, day: number): void {
    const { page } = this, { i, made } = r, { days, allDays } = page, multiple = !!i.log || i.over, tags = tagsOf(page.turnsFrom(GREAT), made.read, days.n, multiple), lines = i.over ? made.lines.slice(0, i.id === 'picycle' ? 2 : 1) : [], [line, second] = lines, at = days.from + day * DAY;
    // A line over the price is read as the price against it, and the Pi Cycle as one of its two lines against the other: the lower row's name says which.
    const name = !line || made.bands ? i.name() : second ? t('{line} ÷ ({other})', { line: line.name, other: second.name }) : t('Price ÷ {line}', { line: line.name });
    this.#r = r; this.#from = { days, read: made.read, day, when: page.day === allDays.n - 1 ? t('now') : nearDay(at, allDays.from + (allDays.n - 1) * DAY), since: r.since, tags, marks: i.over ? [1] : i.marks ?? [], scale: multiple ? 'multiple' : 'even', say: i.say, over: lines.map(l => l.data), upper: [t('Price'), ...lines.map(l => l.name)], lower: [name, i.short()], ...(made.bands ? { steps: [0, 4, 8].map(k => Math.sqrt(made.bands![k]! * made.bands![k + 1]!)) } : SCALES[i.id]) };
    this.#look = { palette: page.palette, ink: page.colorOf(i) };
    const v = made.read[day]!, words = tagsSaid(tags, i.say); setHidden(this.#said, !words); this.#said.textContent = words && `${words} ${tn(tags.length, 'Which day it was is known only afterwards.', 'Which days they were is known only afterwards.')}`; this.#canvas.setAttribute('aria-label', `${i.name()}, ${dayWords(at)}: ${Number.isFinite(v) ? i.say(v) : '–'}. ${words}`); this.#draw();
  }
  #draw(): void {
    const w = this.root.clientWidth, ratio = pixelRatio(), g = this.#kept.getContext('2d')!; if (!this.#from || w < 10) return;
    for (const c of [this.#canvas, this.#kept]) { c.width = Math.round(w * ratio); c.height = Math.round(PAST_H * ratio); } g.scale(ratio, ratio);
    this.#plan = pastOf(this.#from, w, measures(g)); setHidden(this.#canvas, !this.#plan); setHidden(this.#none, !!this.#plan);
    // What is pointed at stays pointed at while a new price comes in, unless a cut has taken its day away.
    if (this.#day >= (this.#plan?.n ?? 0)) this.#leave(); this.#paint(); if (this.#plan && !this.#at && !this.#frame) this.#open();
  }
  #open(): void { let from = 0; const on = (now: number): void => { from ||= now; this.#at = Math.min(1, Math.max(this.#at, (now - from) / OPENS)); this.#paint(); this.#frame = this.#at < 1 ? requestAnimationFrame(on) : 0; }; this.#frame = requestAnimationFrame(on); }
  #paint(): void { if (this.#plan) paintPast(this.#kept.getContext('2d')!, this.#from!, this.#plan, this.#look!, this.#at); this.#show(); }
  #show(): void {
    const g = this.#canvas.getContext('2d')!, ratio = pixelRatio(), s = this.#plan; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.#canvas.width, this.#canvas.height); g.drawImage(this.#kept, 0, 0); g.scale(ratio, ratio);
    if (s && this.#day >= 0) paintPointed(g, this.#from!, s, this.#look!, this.#day, this.#near ? s.spots.find(q => q.tag.day === this.#day) ?? null : null);
  }
  #leave(): void { if (this.#day < 0) return; this.#card?.hide(); this.#day = -1; this.#show(); }
  #point(x: number, y: number, e: PointerEvent): void {
    const s = this.#plan, r = this.#r; if (!s || !r) return; const spot = spotAt(s, x, y, e.pointerType === 'mouse' ? 11 : 20), day = spot ? spot.tag.day : x > s.left - 8 && x < s.right + 8 ? s.dayAt(x) : -1; if (day < 0) { this.#leave(); return; }
    // Who points has seen enough of the opening.
    if (this.#at < 1) { this.#at = 1; this.#paint(); } if (day !== this.#day || this.#near !== !!spot) { this.#day = day; this.#near = !!spot; this.#show(); } const { days } = this.page, v = r.made.read[day]!;
    (this.#card ??= new HoverCard()).show([...(spot ? [{ text: spot.tag.side === 'high' ? t('Great high') : t('Great low'), bold: true }] : []), { label: dayWords(days.from + day * DAY), text: macroPrice(spot ? spot.tag.p : days.c[day]!) }, { label: r.i.short(), text: Number.isFinite(v) ? r.i.say(v) : '–' }, ...(day < r.since ? [{ text: t('Before its rule was published.'), color: 'muted' as const, wrap: true }] : [])], e.clientX, e.clientY);
  }
}
/** Whether a reading stood higher, or lower, than on every day before it. */
function everOf(read: ArrayLike<number>, day: number): 'high' | 'low' | null {
  const v = read[day]!; let high = true, low = true; for (let i = 0; i < day && (high || low); i++) { if (read[i]! >= v) high = false; if (read[i]! <= v) low = false; } return high === low ? null : high ? 'high' : 'low';
}
/** Where a reading stands among those before it. All of them is said only where it is all. */
export function standsWords(r: Ready, day: number): string { const ever = everOf(r.made.read, day); return ever ? ever === 'high' ? t('higher than ever before') : t('lower than ever before') : t('higher than {share} of the days before', { share: shareText(Math.min(0.994, r.place[day]!)) }); }
/** What a reading's extremes were followed by, as the cases they are. */
export function recordOf(r: Ready, page: MacroPage): HTMLElement[] {
  const { days } = page, out: HTMLElement[] = [heading(t('Its record'))], all = (['high', 'low'] as const).map(side => ({ side, cases: casesOf(r.place, days, side, r.since) }));
  if (all.every(a => !a.cases.length)) return [];
  for (const { side, cases } of all) {
    if (!cases.length) continue;
    const known = cases.filter(c => c.known), shown = cases.slice(-6);
    const head = side === 'high' ? t('In its highest 5 % so far') : t('In its lowest 5 % so far');
    const count = r.since > 0 ? t('{known} of {n} since it was published', { known: known.length, n: cases.length }) : tn(cases.length, '{n} time', '{n} times');
    out.push(el('p', { class: 'mc-case-head' }, el('b', { textContent: head }), el('span', { textContent: shown.length < cases.length ? t('{count}, the last {n} shown here', { count, n: shown.length }) : count })), el('table', { class: 'mc-cases' }, el('tbody', {}, ...shown.map(c => caseRow(c, days, page, r.since > 0 && !c.known)))));
  }
  out.push(note(t('Each line is one stretch of days, not a rule. With so few of them, what followed says little about what comes next.'))); return out;
}
/** One case; `early` where it was before the day the rule was published, which only a rule with a date can say. */
function caseRow(c: Case, days: Days, page: MacroPage, early: boolean): HTMLElement {
  const row = el('tr', { class: early ? 'early' : '', tip: early ? t('Before the rule was published') : '' }, el('td', { textContent: dayWords(days.from + c.day * DAY) }), el('td', { textContent: tn(c.days, '{n} day', '{n} days') }), el('td', { textContent: macroPrice(c.price) }), el('td', { textContent: Number.isFinite(c.after) ? t('{change} a year later', { change: changeText(c.after) }) : t('the year is not over') }));
  row.onclick = () => { const at = days.from + c.day * DAY; page.chart.go(at - 400 * DAY, at + 500 * DAY); }; return row;
}

export function toggle(label: string, on: boolean, set: (on: boolean) => void): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'led-btn mc-toggle', textContent: label }), show = (v: boolean): void => { b.dataset.state = v ? 'on' : 'off'; b.setAttribute('aria-pressed', String(v)); }; show(on);
  b.onclick = () => { const v = b.dataset.state !== 'on'; set(v); show(v); }; return b;
}

const monthOf = (at: number): string => dayWords(at).replace(/\b0?1\b,?\s?/, '').replace(/\s+/g, ' ').trim();
/** When and by whom, in a few words. */
export function published(i: Indicator, short = false): string {
  const { at, by, sure } = i.since;
  if (sure === 'old') return t('Older than Bitcoin');
  if (sure === 'none' || at === null) return by ? t('No date found, {by}', { by }) : t('No date found');
  const when = sure === 'day' ? dayWords(at) : sure === 'year' ? String(new Date(at).getUTCFullYear()) : sure === 'by' ? t('by {month}', { month: monthOf(Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), 1)) }) : monthOf(at);
  return short || !by ? when : `${when}, ${by}`;
}
export function publishedLong(i: Indicator): string {
  const { sure } = i.since;
  if (sure === 'old') return t('A rule older than Bitcoin itself: nothing on this chart was used to make it.');
  if (sure === 'none') return `${published(i)}. ${t('Without a date, nobody can say which part of its past it was made from, so none of it is marked here.')}`;
  return `${sure === 'by' ? t('Published {when}', { when: published(i) }) : published(i)}. ${t('What is faint on the chart and dashed on its gauge came before that day. The rule was made knowing that past.')}`;
}

/** A reading over all its days as a card of the catalogue shows it: solid from the day it was published, with the lines its author drew and the day shown. */
export function paintSpark(canvas: HTMLCanvasElement, r: Ready, days: Days, day: number, page: MacroPage): void {
  const box = canvas.getBoundingClientRect(), ratio = pixelRatio(), w = box.width, h = box.height; if (w < 10) return;
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  const g = canvas.getContext('2d')!, p = page.palette, d = r.made.read, n = Math.min(days.n, d.length), log = !!r.i.log || r.i.over; g.scale(ratio, ratio); g.clearRect(0, 0, w, h);
  let first = 0; while (first < n && !Number.isFinite(d[first]!)) first++; if (first >= n - 2) return;
  const f = (v: number): number => log ? Math.log(Math.max(1e-12, v)) : v, seen = Array.from(d.subarray(first, n)).filter(v => Number.isFinite(v) && (!log || v > 0)).map(f).sort((a, b) => a - b);
  // The scale leaves out the wildest two hundredths at each end, which would flatten all the rest.
  let lo = seen[Math.floor(seen.length * 0.004)]!, hi = seen[Math.ceil(seen.length * 0.996) - 1]!; for (const m of r.i.marks ?? []) { if (log && !(m > 0)) continue; lo = Math.min(lo, f(m)); hi = Math.max(hi, f(m)); } if (!(hi > lo)) hi = lo + 1;
  // Room at either end for the ring on the day shown.
  const left = 5, right = w - 5, top = 5, foot = h - 4, x = (i: number): number => left + (i - first) / Math.max(1, n - 1 - first) * (right - left), y = (v: number): number => foot - (Math.min(hi, Math.max(lo, f(v))) - lo) / (hi - lo) * (foot - top);
  g.lineWidth = 1; for (const m of r.i.over ? [1] : r.i.marks ?? []) { if (log && !(m > 0)) continue; g.strokeStyle = p.muted; g.globalAlpha = 0.6; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(left, y(m)); g.lineTo(right, y(m)); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
  const step = Math.max(1, Math.floor((n - first) / (w * 2)));
  const run = (a: number, b: number, alpha: number): void => { g.globalAlpha = alpha; g.beginPath(); let on = false; for (let i = a; i < b; i += step) { const v = d[i]!; if (!Number.isFinite(v) || (log && !(v > 0))) { on = false; continue; } if (on) g.lineTo(x(i), y(v)); else { g.moveTo(x(i), y(v)); on = true; } } g.stroke(); g.globalAlpha = 1; };
  g.strokeStyle = page.colorOf(r.i); g.lineWidth = 1.2; g.lineJoin = 'round'; const since = Math.max(first, Math.min(n, r.since)); run(first, since + 1, 0.4); run(since, n, 1);
  const v = d[Math.min(day, n - 1)]!; if (Number.isFinite(v)) { g.fillStyle = p.bg; g.strokeStyle = page.colorOf(r.i); g.lineWidth = 2; g.beginPath(); g.arc(x(Math.min(day, n - 1)), y(v), 3, 0, 2 * Math.PI); g.fill(); g.stroke(); }
}
