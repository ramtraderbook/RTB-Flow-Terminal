import { anchorDay, clock, clockYear } from '../format.ts';
import { t, tn } from '../i18n.ts';
import type { AwayKind, Way } from './api.ts';
import type { Problem, Trip } from './away.ts';
import type { Device } from './browser.ts';

/** What the page says of the messages that come while it is closed, wherever it speaks of them. Pure, tests/away-words.test.mts. */
export const closedWords = (): string => t('Even when the page is closed');
export const openWords = (): string => t('Only while the page is open');
export const kindWords = (kind: AwayKind): string => kind === 'argus' ? t('Argus warnings') : t('Compass signals');

export const deviceName = (device: Device): string => device === 'computer' ? t('This computer') : device === 'phone' ? t('This phone') : device === 'tablet' ? t('This tablet') : t('This {device}', { device });
/** What a place is, said under its name: a computer's browser has to run, a phone's is woken. */
export const deviceWords = (device: Device): string => device === 'computer' ? t('Only in this browser, while it is running.') : t('Only in this browser.');
export const homeWords = (): string => t('Apple allows messages only for a page on the Home Screen.');
export const cannotWords = (): string => t('This browser cannot receive these messages.');
export const chatWords = (): string => t('On every device where you use Telegram.');
/** The server knows a UTC day alone: its noon, by this device's calendar, and never a day that has not begun here. */
const sinceDay = (way: Way, now: number): string => anchorDay(Math.min(way.since + 43_200_000, now), now);
/** What has not come yet, by its name: an example that came is none of it. */
const noneWords = (kinds: readonly AwayKind[]): string => kinds.length > 1 ? t('No warning or signal yet.') : kinds[0] === 'argus' ? t('No warning yet.') : t('No signal yet.');
/** Since when a place has it, and when the last message came: of `kinds`, or nothing of what has not come where none are named. */
export const sinceWords = (way: Way, kinds: readonly AwayKind[], now = Date.now()): string => {
  const since = t('On since {day}.', { day: sinceDay(way, now) }), last = way.rang !== null ? t('Last message: {time}.', { time: now - way.rang < 20 * 3_600_000 ? clock(way.rang) : clockYear(way.rang, now) }) : kinds.length ? noneWords(kinds) : '';
  return last ? `${since} ${last}` : since;
};
export const otherWords = (way: Way, now = Date.now()): string => t('Another browser, since {day}', { day: sinceDay(way, now) });
export const othersWords = (n: number): string => tn(n, 'You also get messages in another browser.', 'You also get messages in {n} other browsers.');

export const seconds = (ms: number): string => (Math.max(100, ms) / 1_000).toFixed(ms < 9_950 ? 1 : 0);
/** How an example went, as far as is known: the message service had it, this browser got it. */
export const tripWords = (trip: Trip, place: Way['place']): string => trip.here !== null ? t('Arrived in {n} s.', { n: seconds(trip.here) }) : trip.sent === null ? t('An example is on its way. The first one can take a few seconds.') : place === 'telegram' ? t('Sent. Check Telegram.') : t('Sent. It should arrive any moment.');

export function problemWords(why: Problem, device: Device): string {
  switch (why) {
    case 'denied': return device === 'iPhone' || device === 'iPad' ? t('Messages from this page are switched off. Allow them in your {device} settings, then switch this on again.', { device }) : t('The browser blocks pop-ups for this site: allow notifications in its site settings (the icon left of the address), then switch this on again.');
    case 'dismissed': return t('Not allowed yet. Switch this on again and choose Allow.');
    case 'service': return t('This browser could not reach its message service. Try again in a moment.');
    case 'brave': return t('Brave has its message service switched off. In Brave settings, under Privacy and security, switch on “Use Google services for push messaging”, then try again.');
    case 'unreachable': return t('Could not reach it: check the connection.');
    case 'unfit': return t('This browser’s message service is not supported here. Use Telegram or another browser.');
    case 'busy': return t('Too many attempts in a short time. Try again in a moment.');
    case 'gone': return t('No longer connected. Switch this on again.');
    case 'lost': return t('The example did not get through. Try again in a moment.');
  }
}
