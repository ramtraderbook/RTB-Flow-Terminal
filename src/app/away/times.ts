import { el } from '../dom.ts';
import { language, t, tn } from '../i18n.ts';
import { drawn } from './drawn.ts';

/**
 * How often it came in the last four weeks, as a calendar, for whoever thinks of switching it on: a mark a message in its day, a moon for one that would have
 * woken them, last in its day. By the clock of the device, which is the one its owner sleeps by. (Karl and Fable, 2026-12-25: dots at their hour, which stood
 * here before, were read as piles.) tests/away-times.test.mts.
 */
const DAY = 86_400_000, HOUR = 3_600_000;
export const WEEKS = 4, NIGHT = { from: 23, to: 7 } as const;
const DAYS = WEEKS * 7;

export interface DayCount { readonly day: number; readonly night: number }
/** `lead`: the weekday the first of the days falls on, 0 a Monday. */
export interface Lately { readonly lead: number; readonly days: readonly DayCount[] }
/** Each of the last four weeks' days, today the last; null where what is known does not go back that far. */
export function latelyOf(times: readonly number[], since: number, now: number): Lately | null {
  // Local wall time as if it were UTC, so that days are 24 hours long whatever the clocks do. Day 0 was a Thursday.
  const wall = (at: number): number => at - new Date(at).getTimezoneOffset() * 60_000, first = Math.floor(wall(now) / DAY) - DAYS + 1; if (Math.floor(wall(since) / DAY) > first) return null;
  const days = Array.from({ length: DAYS }, () => ({ day: 0, night: 0 }));
  for (const at of times) { const day = at <= now ? days[Math.floor(wall(at) / DAY) - first] : undefined; if (!day) continue; const hour = wall(at) % DAY / HOUR; if (hour >= NIGHT.from || hour < NIGHT.to) day.night++; else day.day++; }
  return { lead: (first + 3) % 7, days };
}

/** The picture's own units: about a pixel. Five marks, one of them a moon, fit side by side; more lie closer. */
const WIDTH = 352, GAP = 2, CELL = (WIDTH - 6 * GAP) / 7, TALL = 19, DOT = 3.4, MOON = 4.8, ROOM = CELL - 5;
const dot = (x: number, y: number): SVGElement => drawn('circle', { class: 'aw-mark', cx: x, cy: y, r: DOT });
const moon = (x: number, y: number): SVGElement => drawn('path', { class: 'aw-mark', d: `M${x + MOON * .3} ${y - MOON}A${MOON} ${MOON} 0 1 0 ${x + MOON} ${y + MOON * .3}A${MOON * .82} ${MOON * .82} 0 0 1 ${x + MOON * .3} ${y - MOON}z` });
/** The marks of a day in a row, about the middle of their cell. */
function marks({ day, night }: DayCount, x: number, y: number): SVGElement[] {
  const wide = [...Array.from({ length: day }, () => DOT), ...Array.from({ length: night }, () => MOON)].map(r => 2 * r), sum = wide.reduce((a, b) => a + b, 0), gap = wide.length > 1 ? Math.min(2.2, (ROOM - sum) / (wide.length - 1)) : 0; let at = x - (sum + gap * (wide.length - 1)) / 2;
  return wide.map((w, i) => { const mark = (i < day ? dot : moon)(at + w / 2, y); at += w + gap; return mark; });
}
/** One of the marks on its own, before the words that name it. */
const sample = (mark: SVGElement): SVGElement => drawn('svg', { viewBox: '-5 -5 10 10', 'aria-hidden': 'true' }, mark);
function weekdays(): string[] { const names = (code: string): string[] => { const f = new Intl.DateTimeFormat(code, { weekday: 'short', timeZone: 'UTC' }); return Array.from({ length: 7 }, (_, i) => f.format((4 + i) * DAY)); }; try { return names(language()); } catch { return names('en'); } }

/** What it comes to, in figures that are the picture's key as well, and the picture; nothing where four weeks are not known. */
export function lately(times: readonly number[], since: number, now = Date.now()): HTMLElement[] {
  const known = latelyOf(times, since, now); if (!known) return []; const { lead, days } = known, day = days.reduce((sum, d) => sum + d.day, 0), night = days.reduce((sum, d) => sum + d.night, 0), rows = Math.ceil((lead + DAYS) / 7);
  const cells = days.flatMap((d, i) => { const at = lead + i, x = at % 7 * (CELL + GAP), y = Math.floor(at / 7) * (TALL + GAP); return [drawn('rect', { class: i === DAYS - 1 ? 'aw-day aw-today' : 'aw-day', x, y, width: CELL, height: TALL, rx: 2 }), ...marks(d, x + CELL / 2, y + TALL / 2)]; });
  return [el('p', { class: 'aw-often', textContent: tn(day + night, '{n} warning in the last four weeks', '{n} warnings in the last four weeks') }),
    el('p', { class: 'panel-note aw-key' }, el('span', {}, sample(dot(0, 0)), t('{n} by day', { n: day })), el('span', {}, sample(moon(0, 0)), t('{n} at night ({from} to {to}, your time)', { n: night, from: `${NIGHT.from}:00`, to: `${NIGHT.to}:00` }))),
    el('div', { class: 'aw-lately', ariaHidden: 'true' }, ...weekdays().map(name => el('span', { textContent: name })), drawn('svg', { viewBox: `-1 -1 ${WIDTH + 2} ${rows * (TALL + GAP) - GAP + 2}` }, ...cells))];
}
