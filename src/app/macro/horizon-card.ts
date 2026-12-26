import { horizonInPlus } from '../plus/config.ts';
import { t, tn } from '../i18n.ts';
import { compactBar } from '../device.ts';
import { el, setHidden } from '../dom.ts';
import { closePanel, heading, note, openPanel } from '../ui.ts';
import { toggle } from './cards.ts';
import { dayWords } from './dates.ts';
import { AIMS, monthsIn } from './horizon-dots.ts';
import { HorizonFigure } from './horizon-figure.ts';
import { heldAs, madeOn, type HorizonRecord } from './horizon-file.ts';
import { stateWords, trustWords, type HorizonView } from './horizon-view.ts';
import type { MacroPage } from './page.ts';

/**
 * What Horizon is, in one card: a hundred dots on their way through the range, what was measured of such ranges against what they aim at, how the range
 * is made, what it is not, and how to use it. A visitor without a pass sees the same with a range made up, and nothing of what was measured.
 */
export function openHorizon(view: HorizonView, page: MacroPage, at: HTMLElement): void {
  let off = (): void => {};
  openPanel(at, { title: t('Horizon'), width: 480, align: 'left', stays: true, onClose: () => off() }, (_tools, body) => {
    const figure = new HorizonFigure(() => page.palette), said = el('p', { class: 'mc-hz-stand' }), held = note(''), keys = el('div', { class: 'mc-choices' }), foot = el('p', { class: 'panel-note mc-foot-note' }), draw = toggle(t('Draw it'), view.on, on => view.set(on));
    const see = el('button', { type: 'button', textContent: t('See two years ahead') }), plus = el('button', { type: 'button', class: 'pos-plus-link', textContent: horizonInPlus() ? t('See what Plus adds') : t('See what Pro adds') }); see.onclick = () => { if (compactBar()) closePanel(); view.show(); }; plus.onclick = () => view.seePlus(plus); keys.append(draw, see, plus);
    const fill = (): void => {
      const { file, state } = view, locked = state === 'locked'; figure.show(file);
      const stands = file ? [view.late ? t('No newer one has arrived yet: this is the latest available.') : '', trustWords(file.trust)].filter(Boolean) : [], made = !file?.lines.p50; said.textContent = stands.join(' '); setHidden(said, !stands.length);
      held.replaceChildren(...(file ? [] : [el('b', { textContent: locked ? t('Members see the measured figures here.') : stateWords(state) }), ' ']), [file ? `${heldSaid(file.record)} ${t('Counted on ranges made from {from} to {to}. Past results are no promise.', { from: dayWords(file.record.from), to: dayWords(file.record.to) })}` : '', made ? t('The range and dots are an example only, with no real prices.') : ''].filter(Boolean).join(' '));
      foot.textContent = file ? t('Made from the close of {day} (UTC). The next one follows the next close.', { day: dayWords(madeOn(file)) }) : ''; setHidden(foot, !file);
      setHidden(draw, locked); setHidden(see, !view.due); setHidden(plus, !locked); draw.dataset.state = view.on ? 'on' : 'off'; draw.setAttribute('aria-pressed', String(view.on));
    };
    body.append(el('p', { class: 'mc-asks', textContent: t('How far could the price move over the next two years?') }), said, figure.root, held, keys, heading(t('What it is')), note(t('The range the price could move in over the next two years, updated after every daily close. Out of 100 prices, the outer range aims to hold {wide} and the inner one {narrow}. The dotted line is the middle: as many end above it as below.', { wide: AIMS.wide, narrow: AIMS.narrow })),
      heading(t('How it is made')), note(t('From Bitcoin’s earlier years: what followed days like today. Calculated on the server after each close.')), heading(t('What it is not')), note(t('Not a target and not advice. It shows how far the price could move, not which way.')),
      heading(t('How to use it')), el('ul', { class: 'mc-hz-use' }, ...[t('Point to the right of today: the row at the top left shows the prices for that day.'), t('Compare a price you have in mind with the ranges: is it inside the inner one, the outer one, or outside both?'), t('Read a range together with the figure at its edge: how many of 100 ended inside, beside what it aims for.')].map(textContent => el('li', { textContent }))), page.inGuide('macro-horizon'), foot);
    fill(); const heard = view.tell(fill); off = () => { heard(); figure.dispose(); };
  });
}

/**
 * How the outer range did in the test, said from the record alone, so that it is true of whatever the record says. It stands under the table of the test and
 * says how far the range itself reaches, since how far it did well was once read as that.
 */
export function heldSaid(r: HorizonRecord): string {
  const { as, to } = heldAs(r), short = r.rows.filter(q => q.days > to).map(q => Math.round(q.wide)), least = Math.min(...short), most = Math.max(...short), of = { in: least === most ? String(least) : `${least}–${most}`, aim: Math.round(r.wide) };
  switch (as) {
    case 'held': return t('All the way out to two years, the outer range was about right.');
    case 'near': return tn(Math.max(1, monthsIn(to)), 'For the first month, the outer range was about right. Beyond that, out to two years, it was too narrow: {in} of 100 prices ended inside, not {aim}.', 'For the first {n} months, the outer range was about right. Beyond that, out to two years, it was too narrow: {in} of 100 prices ended inside, not {aim}.', of);
    case 'never': return t('All the way out to two years, the outer range was too narrow: {in} of 100 prices ended inside, not {aim}.', of);
    default: return t('For some time spans, the outer range was about right; for others, too narrow.');
  }
}
