import { CONTROL_BY_ID } from '../bar/catalog.ts';
import { anchorDay, clock, clockYear, fixedFormat, startOfDay } from '../format.ts';
import { t, tn } from '../i18n.ts';
import type { ArgusEnd, ArgusNow, Count } from './argus-state.ts';
import type { ArgusKind, ArgusWarning } from './files.ts';

/**
 * Argus's words, the same wherever it speaks: its clock in the bar, the legends of the Live and the Macro view, its marks, cards and panel, and the notice.
 * They say how big an hour may be, never which way it goes and never more than that this is a warning. Pure, tests/inner-argus.test.mts.
 */
/** Its name, the same in every language, as the bar's catalogue has it. */
export const ARGUS = CONTROL_BY_ID.get('argus')!.label();
/** What a kind of warning says, inside a line. */
export const kindPhrase = (kind: ArgusKind): string => kind === 'bigger' ? t('bigger move than the last hour') : kind === 'wakes' ? t('unusually big hour after a calm one') : t('one of the biggest hours in recent weeks');
/** The same on a line of its own. */
export const kindName = (kind: ArgusKind): string => kind === 'bigger' ? t('Bigger move than the last hour') : kind === 'wakes' ? t('Unusually big hour after a calm one') : t('One of the biggest hours in recent weeks');
/** The same where a table has room for a few words. */
export const kindShort = (kind: ArgusKind): string => kind === 'bigger' ? t('Bigger move') : kind === 'wakes' ? t('Big after a calm hour') : t('One of the biggest');

/** How big an hour's move was. */
export const moveText = (v: number): string => `${fixedFormat(2).format(v)} %`;
/** A moment of today by its time alone, any other with its date. */
export const lookedAt = (at: number, now = Date.now()): string => clock(at, at < startOfDay(now));
export const minutesLeft = (left: number): string => t('{n} min left', { n: left });

/** What Argus can say now: what its list says, that a replay is on, that the list is on its way, or that there is none to be had. */
export type Says = ArgusNow | 'replay' | 'loading' | 'missing';
const phrases = (now: ArgusNow, words: (kind: ArgusKind) => string): string[] => [...new Set(now.running.map(w => words(w.kind)))];

/** Its line in a legend: what runs and how long that still has, or, long after its last look, when that was. '' while there is nothing to say. */
export function legendWords(says: Says): string {
  if (typeof says === 'string') return '';
  if (says.running.length) return [ARGUS, ...phrases(says, kindPhrase), minutesLeft(says.left)].join(' · ');
  return says.overdue ? lookedWords(says.checked) : '';
}
/** How long an hour still has, and when it ends. */
export const untilWords = (left: number, until: number): string => t('{n} min left, until {time}', { n: left, time: clock(until) });
export const lookedWords = (checked: number): string => t('Argus last checked at {time}', { time: lookedAt(checked) });
/** What its clock says when it is pointed at, and to a screen reader. */
export function clockWords(says: Says): string {
  if (says === 'loading') return t('Loading…'); if (says === 'missing') return t('Argus cannot be reached right now.'); if (says === 'replay') return t('Argus is paused during a replay.');
  if (says.running.length) return `${phrases(says, kindName).join('. ')}. ${untilWords(says.left, says.until)}`;
  return says.overdue ? lookedWords(says.checked) : t('No warning. Checked {time}', { time: lookedAt(says.checked) });
}

/** A mark's one line: what was said and when; or how many stand there together, from the first to the last. */
export function markWords(set: readonly ArgusWarning[]): string {
  const first = set[0]!, last = set[set.length - 1]!; if (set.length === 1) return `${kindName(first.kind)} · ${clockYear(first.t)}`;
  return `${manyWords(set.length)} · ${clockYear(first.t)} – ${startOfDay(first.t) === startOfDay(last.t) ? clock(last.t) : clockYear(last.t)}`;
}
export const manyWords = (n: number): string => tn(n, '{n} warning', '{n} warnings');
/** How a warning ended. `left`: the minutes its hour still has, null in a replay, where they are not counted. */
export function endWords(end: ArgusEnd, left: number | null): string {
  switch (end) {
    case 'came': return t('It came true.');
    case 'not': return t('It did not come true.');
    case 'soon': return t('The hour is over. The outcome appears in a few minutes.');
    case 'open': return t('The outcome is not known.');
    case 'runs': return left === null ? t('The hour is not over yet.') : t('The hour is not over: {n} min left.', { n: left });
  }
}
/** How many of the last ones came true: a count of what was, not of what comes. */
export const countWords = (c: Count): string => c.kind === null ? t('Of the last {n} warnings, {m} came true.', { n: c.n, m: c.came }) : t('Of the last {n} warnings of this kind, {m} came true.', { n: c.n, m: c.came });
/** The same of one kind, in a line of them. */
export const kindCount = (c: Count & { readonly kind: ArgusKind }): string => `${kindShort(c.kind)}: ${t('{n} of {total}', { n: c.came, total: c.n })}`;
export const neverSays = (): string => t('Up or down: Argus never says which.');
/** Since when its warnings are kept: said while there are few of them. */
export const sinceWords = (since: number): string => t('Recorded since {time}', { time: anchorDay(since) });

/** The notice of a warning that has just come. */
export const noticeWords = (w: ArgusWarning, until: number): string => t('Argus warns: {what}. Until {time}, up or down.', { what: kindPhrase(w.kind), time: clock(until) });
