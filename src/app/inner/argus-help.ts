import { el } from '../dom.ts';
import type { Explanation } from '../help.ts';
import { t } from '../i18n.ts';
import { lazy } from '../lazy.ts';
import { ARGUS, kindShort, neverSays } from './argus-words.ts';

/** Its moving figure, the Guide's own (play, pause, scrub; at its end with reduced motion), loaded with the Guide's words as the "?" opens. */
function figure(): Element {
  const slot = el('div', { class: 'help-guide-fig' });
  void lazy(() => import('../guide/guide.ts')).then(async m => {
    if (!m) { slot.remove(); return; } const made = await m.guideFigure('argus'); slot.append(made.root);
    // The panel builds its text again and throws the old one away: the figure stops with it.
    const gone = new IntersectionObserver(() => { if (!slot.isConnected) { made.dispose(); gone.disconnect(); } }); gone.observe(slot);
  });
  return slot;
}

/** What Argus is, behind the "?" at its name: for the members of its plan alone, so its words come with its code (help.ts `HELP` is in everyone's). */
export const argusHelp = (): Explanation => ({
  title: ARGUS, guide: 'argus',
  tip: t('Argus warns when the price is likely to move more in the next hour than in the last.'),
  body: [`${neverSays()} ${t('It is a warning, not a promise: some hours stay calm all the same.')}`],
  rows: [[kindShort('bigger'), t('The next hour moves clearly more than the last one.')], [kindShort('wakes'), t('An unusually big hour after a calm one.')], [kindShort('storm'), t('One of the biggest hours in recent weeks.')]],
  sections: [
    { id: 'ends', title: t('What can follow a warning'), figure, text: [] },
    { id: 'marks', title: t('The marks and the bars'), text: [
      t('Each earlier warning is a mark on the time axis: filled if the warning came true, hollow if it did not. A half-filled mark is not decided yet, or its outcome is not known.'),
      t('The bars show how much the price swung within the hour, whether up or down: an hour that ends where it began can still be a big one.'),
      t('Moving just a little more than the hour before does not make a warning come true. Each kind has its own measure.'),
    ] },
    { id: 'news', title: t('What just happened'), text: [t('Argus also notices what is unusual right now: heavy buying or selling, many liquidations at once, or the whole market moving together. It says what happened, never what comes next. It makes no sound and sends no messages.')] },
  ],
});
