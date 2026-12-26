import type { Told } from './browser.ts';

/**
 * What the browser runs while the page is closed: its message service wakes this script with a message of the Plus server, the script shows it, and a press on
 * it leads to the page. It answers no request of the page and its scope holds none (browser.ts), so it can never serve an old build. The build writes it to
 * `alert-worker.js` as a script by itself (scripts/alert-worker.mts): only types may be imported here. tests/away-worker.test.mts.
 */
interface Page { readonly url: string; readonly focused: boolean; readonly visibilityState: string; focus(): Promise<unknown>; postMessage(told: Told): void }
interface Late { waitUntil(work: Promise<unknown>): void }
const scope = self as unknown as {
  readonly location: { readonly href: string };
  readonly clients: { matchAll(options: { type: 'window'; includeUncontrolled: true }): Promise<readonly Page[]>; openWindow(url: string): Promise<unknown> };
  readonly registration: { showNotification(title: string, options: NotificationOptions & { badge?: string }): Promise<void> };
  addEventListener(type: 'push', then: (event: Late & { readonly data: { json(): unknown } | null }) => void): void;
  addEventListener(type: 'notificationclick', then: (event: Late & { readonly notification: Pick<Notification, 'close' | 'data' | 'tag'> }) => void): void;
};
const HOME = new URL('./', scope.location.href);

/** What came. Whatever is missing in it, something has to be shown: a browser takes the address back from a page that is woken and stays silent. */
interface Message { readonly title: string; readonly body: string; readonly time: number | null; readonly lang: string; readonly tag: string; readonly to: string }
function read(data: { json(): unknown } | null): Message {
  let o: Partial<Record<keyof Message, unknown>> = {}; try { const raw = data?.json(); if (typeof raw === 'object' && raw !== null) o = raw; } catch { /* no message of ours */ }
  const text = (v: unknown, otherwise = ''): string => typeof v === 'string' ? v : otherwise;
  return { title: text(o.title, 'RTB Flow Terminal'), body: text(o.body), time: typeof o.time === 'number' ? o.time : null, lang: text(o.lang), tag: text(o.tag), to: text(o.to) }; // RTB: fallback title carries the fork's name
}
/** The open windows that show the map: not the Plus page, nor the legal ones. */
const pages = async (): Promise<Page[]> => (await scope.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(page => { const at = new URL(page.url); return at.origin === HOME.origin && (at.pathname === HOME.pathname || at.pathname === `${HOME.pathname}index.html`); });

scope.addEventListener('push', event => { event.waitUntil(show(read(event.data))); });
async function show(m: Message): Promise<void> {
  // The hour as this device writes it. A message that comes a second time (the same tag) takes the first one's place, and is not heard again.
  const time = m.time === null ? '' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(m.time);
  await scope.registration.showNotification(m.title, { body: m.body.replace('{time}', time), lang: m.lang, tag: m.tag, icon: './icons/rtb-icon-192.png', badge: './icons/badge-96.png', data: { to: m.to } }); // RTB: fork icon
  for (const page of await pages()) page.postMessage({ lmf: 'rang', tag: m.tag, to: m.to });
}

scope.addEventListener('notificationclick', event => { event.notification.close(); event.waitUntil(open(event.notification.tag, String((event.notification.data as { to?: unknown } | null)?.to ?? ''))); });
/** To the page: the open one in front, or a new one. All of it is Bitcoin's, whose address names no coin. */
async function open(tag: string, to: string): Promise<void> {
  const bitcoin = (await pages()).filter(page => [null, 'BTC'].includes(new URL(page.url).searchParams.get('coin'))), page = bitcoin.find(p => p.focused) ?? bitcoin.find(p => p.visibilityState === 'visible') ?? bitcoin[0];
  if (page) { page.postMessage({ lmf: 'open', tag, to }); await page.focus(); return; }
  await scope.clients.openWindow(new URL(`./?coin=BTC#ring-${encodeURIComponent(to)}`, HOME).href);
}
