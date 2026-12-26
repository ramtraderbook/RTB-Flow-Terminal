import { t, tn } from '../i18n.ts';
import { el } from '../dom.ts';
import { awayBlock } from '../away/view.ts';
import { isCoarse } from '../device.ts';
import { heading, note, openPanel } from '../ui.ts';
import { DAY } from './candles.ts';
import { crestsOf, directionOn, followedBy, isLow, lastIn, SIGNALS, stayOn, zoneOf, type Compass, type CompassMark, type Signal, type Zone } from './compass-file.ts';
import { readingText, zoneInks } from './compass-paint.ts';
import { signalName, type CompassView, type Shown } from './compass-view.ts';
import { directionName, zoneName } from './compass-words.ts';
import { stateWords } from './compass-key.ts';
import { changeText, dayWords, macroPrice, nearDay } from './dates.ts';
import { HALVINGS } from './fold.ts';
import type { MacroPage } from './page.ts';

/**
 * All the Compass says, in one card: its seven zones with the prices they meet at, what is drawn of it, what its signals were followed by as the
 * cases they are, those since its rules were written first, and how it is made. The zones follow the pointer on the chart while the card is open.
 */
const TOP_DOWN: readonly Zone[] = [6, 5, 4, 3, 2, 1, 0];

export function openCompass(view: CompassView, page: MacroPage, at: HTMLElement): void {
  let off = (): void => {};
  openPanel(at, { title: t('Compass'), width: 480, align: 'left', stays: true, onClose: () => off() }, (_tools, body) => {
    const zones = el('div', { class: 'mc-zones', role: 'list' }), said = el('p', { class: 'mc-said' }), rest = el('div', {}), rare = el('p', { class: 'panel-note' }), s = page.settings.state.compass; let built: Compass | null = null;
    const part = (label: string, key: 'on' | 'line' | 'rails' | 'stripes', tip: string): HTMLButtonElement => { const b = el('button', { type: 'button', class: 'led-btn mc-toggle', textContent: label, tip }), show = (on: boolean): void => { b.dataset.state = on ? 'on' : 'off'; b.setAttribute('aria-pressed', String(on)); }; show(s[key]); b.onclick = () => { const on = b.dataset.state !== 'on'; view.set({ [key]: on }); show(on); }; return b; };
    const parts = el('div', { class: 'mc-choices mc-parts' }, part(t('Draw it'), 'on', t('Its strip under the price, the ruler beside the axis and the space to the right of today')), part(t('Balance line'), 'line', t('The price where the reading is ×1, drawn over the candles')), part(t('Four-year range'), 'rails', t('Where the readings of the four years before each day would put the price: the middle nine tenths of them, and the middle half')), part(t('Shade its zones'), 'stripes', t('Days in the two lowest and two highest zones, shaded behind the candles')));
    const fill = (): void => {
      const now = view.shown(), c = now?.c ?? null; if (!now || !c) { zones.replaceChildren(); said.textContent = stateWords(view); rest.replaceChildren(); built = null; return; }
      ladder(zones, now, page); const stay = now.supposed ? null : stayOn(c, now.day), way = now.supposed ? null : directionOn(c, now.day);
      said.replaceChildren(el('b', { textContent: readingText(now.m) }), ` ${[now.supposed ? t('if it closed there') : dayWords(c.days.from + now.day * DAY), stay ? tn(stay.days, '{zone} for {n} day', '{zone} for {n} days', { zone: zoneName(stay.zone) }) : zoneName(zoneOf(now.m, c.file.levels)), ...(way ? [directionName(way)] : [])].join(' · ')}`);
      if (built !== c) { built = c; rest.replaceChildren(...record(c, page)); rare.textContent = rareWords(c); }
    };
    body.append(el('p', { class: 'mc-asks', textContent: t('How far is the price from its balance? At ×1 it equals the balance. At ×0.5 it is half.') }), zones, said, parts, awayBlock('compass', t('When the Compass signals'), { lead: () => [rare] }), ...plusLine(page), rest, page.inGuide('macro-compass')); fill(); off = view.tell(fill);
  });
}

/** Where a membership is offered and there is none: that Plus brings the signals to a phone. */
function plusLine({ members }: MacroPage): HTMLElement[] {
  if (!members || members.pass(Date.now()) !== null) return []; const see = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('See what Plus adds') }); see.onclick = () => members.seePlus(see);
  return [heading(t('When the Compass signals')), note(t('With Plus, you can get Compass signals on your phone by push notification or Telegram, even with the page closed.')), see];
}

/** The zones from the highest down, each with the closes it lies between on the day shown and when the reading was last in it, the price in its place among them. */
function ladder(root: HTMLElement, s: Shown, page: MacroPage): void {
  const here = zoneOf(s.m, s.c.file.levels), inks = zoneInks(page.palette), e = s.edges, { from } = s.c.days, last = lastIn(s.c, s.day);
  root.replaceChildren(...TOP_DOWN.map(z => {
    const row = el('div', { class: `mc-zone-row${z === here ? ' here' : ''}`, role: 'listitem' }, el('i', {}), el('span', { textContent: zoneName(z) }), el('span', { class: z === here ? 'mc-zone-now' : 'mc-zone-last', textContent: z === here ? `${readingText(s.m)} · ${macroPrice(s.price)}` : last[z]! >= 0 ? t('last {day}', { day: nearDay(from + last[z]! * DAY, from + s.day * DAY) }) : '' }), el('span', { class: 'mc-zone-range', textContent: z === 6 ? t('above {price}', { price: macroPrice(e[5]!) }) : z === 0 ? t('below {price}', { price: macroPrice(e[0]!) }) : `${macroPrice(e[z - 1]!)} – ${macroPrice(e[z]!)}` }));
    row.style.setProperty('--zone', inks[z]!); return row;
  }));
}

/** How seldom it signals, for whoever thinks of being told: the days with one, over the years it has a reading for. */
function rareWords(c: Compass): string {
  const given = c.marks.filter(m => (SIGNALS as readonly string[]).includes(m.kind)), days = new Set(given.map(m => m.day)).size, last = given.at(-1), first = c.reading.findIndex(m => m > 0); if (!last || first < 0) return '';
  return `${tn(days, 'Rare: {n} signal in {years} years under today’s rules.', 'Rare: {n} signals in {years} years under today’s rules.', { years: Math.round((c.asOf - first) / 365.25) })} ${t('Last signal: {signal}, {day}.', { signal: signalName(last.kind as Signal), day: dayWords(c.days.from + last.day * DAY) })}`;
}

/** What its signals were followed by, told as cases and not as a rate. */
function record(c: Compass, page: MacroPage): HTMLElement[] {
  const { days, file } = c, known = c.marks.filter(m => m.known), out: HTMLElement[] = [heading(t('Since its rules were written on {day}', { day: dayWords(file.rulesSince) }))];
  out.push(known.length ? table(c, known, page, true) : note(t('No signal has appeared since.')), heading(t('Every signal')));
  for (const [kind, title] of [['deep', signalName('deep')], ['value', signalName('value')], ['risk', signalName('risk')], ['extreme', signalName('extreme')], ['up', t('First turn upward after a value signal')], ['down', t('First turn downward after a risk signal')]] as [CompassMark['kind'], string][]) {
    const own = c.marks.filter(m => m.kind === kind); if (own.length) out.push(el('p', { class: 'mc-case-head' }, el('b', { textContent: title }), el('span', { textContent: tn(own.length, '{n} time', '{n} times') })), table(c, own, page, false));
  }
  out.push(note(`${t('Days in italics are from before the rules. They were calculated later, knowing what followed.')} ${t('Each line is one stretch of days, not a rule. With so few of them, what followed says little about what comes next.')}`));
  const crests = crestsOf(c, HALVINGS), of = (high: boolean): string => crests.filter(q => q.high === high).map(q => readingText(q.m)).join(', ');
  out.push(heading(t('From one halving to the next')), note(`${t('Its highest readings: {list}.', { list: of(true) })} ${t('Its lowest: {list}.', { list: of(false) })} ${t('The highs have been lower each time, and no risk signal appeared at the last great high. A level the price once passed does not have to be reached again.')}`));
  out.push(heading(t('What if')), note(t('Point at a price on the axis, and everything here shows what a close there tonight would read. Point to the right of today to see what that price would read on that day if the price moved there in equal steps. Press to keep that point, and drag its ring. Point at a reading to the right of today in the strip instead, and the chart shows its price.')), ...(isCoarse() ? [note(t('Press and drag in the strip to the right of today. The price follows your finger.'))] : []));
  out.push(heading(t('How it is made')), note(`${t('Uses daily closes alone, based on the AHR999 index. It compares the price against what it cost over recent months and against its long-term growth curve, with its own scale and signals.')} ${t('That curve has been public in this form since {curve}, and the signal rules were written on {rules}. Anything faint or hollow is from before.', { curve: dayWords(file.curveSince), rules: dayWords(file.rulesSince) })} ${t('It says where the price stands, not where it goes.')}`),
    el('p', { class: 'panel-note mc-foot-note', textContent: t('Calculated up to the close of {day} (UTC). The day in progress uses the latest price.', { day: dayWords(file.asOf) }) })); void days; return out;
}
function table(c: Compass, marks: Compass['marks'], page: MacroPage, named: boolean): HTMLElement {
  const { days } = c, title = (k: CompassMark['kind']): string => k === 'up' ? t('Turned upward') : k === 'down' ? t('Turned downward') : signalName(k);
  return el('table', { class: 'mc-cases mc-signals' }, el('tbody', {}, ...marks.map(m => {
    const low = m.kind === 'up' || (m.kind !== 'down' && isLow(m.kind as Signal)), f = followedBy(days, m.day, low), day = dayWords(days.from + m.day * DAY);
    const row = el('tr', { class: m.known || named ? '' : 'early', tip: t('Show it on the chart') }, el('td', { textContent: named ? `${title(m.kind)}, ${day}` : day }), el('td', { textContent: macroPrice(f.price) }), el('td', { textContent: f.over ? t('{change} a year later', { change: changeText(f.change) }) : t('{change} so far', { change: changeText(f.change) }) }), el('td', { textContent: f.farDays > 0 ? low ? t('lowest {change}', { change: changeText(f.far) }) : t('highest {change}', { change: changeText(f.far) }) : '' }));
    row.onclick = () => { const at = days.from + m.day * DAY; page.chart.go(at - 400 * DAY, at + 500 * DAY); }; return row;
  })));
}
