import { onIos, standalone } from '../install.ts';
import { addressOf, type PushAddress } from './api.ts';

/**
 * This browser as a place that messages reach while the page is closed: its own message service (Google's, Mozilla's, Apple's, Microsoft's) keeps a
 * connection for all its pages, and wakes `alert-worker.js` with a message only this browser can read. That worker shows it and leads to the page when it is
 * pressed. Its scope is a folder without a page, so it never stands between a page and its files.
 */
export const WORKER = './alert-worker.js', SCOPE = './alert-worker/';
/** `home`: an iPhone or iPad, where Apple allows it to a page opened from the Home Screen alone. */
export type Can = 'yes' | 'home' | 'no';
export type Device = 'computer' | 'phone' | 'tablet' | 'iPhone' | 'iPad';
/** Why this browser gave no address: the person said no, closed the question, or its message service did not answer (`brave`: where a setting keeps it off). */
export type NoAddress = 'denied' | 'dismissed' | 'service' | 'brave';
/** What the alert worker tells an open page: a message came (`rang`), or one was pressed (`open`). */
export interface Told { readonly lmf: 'rang' | 'open'; readonly tag: string; readonly to: string }

export interface AwayBrowser {
  can(): Can;
  /** Ask the person, straight from their press. */
  allow(): Promise<'granted' | 'denied' | 'dismissed'>;
  allowed(): boolean;
  /** This browser's address for messages of the server with that key. */
  address(key: string): Promise<{ readonly ok: true; readonly address: PushAddress } | { readonly ok: false; readonly why: NoAddress }>;
  /** Whether it has one now. */
  addressed(): Promise<boolean>;
  forget(): Promise<void>;
  listen(then: (told: Told) => void): () => void;
}

/** What to call the thing the page is open on. */
export function device(): Device {
  if (typeof navigator === 'undefined') return 'computer'; const { userAgent } = navigator;
  if (onIos()) return /iP(hone|od)/.test(userAgent) ? 'iPhone' : 'iPad';
  return /Android/i.test(userAgent) ? /Mobile/i.test(userAgent) ? 'phone' : 'tablet' : 'computer';
}

/** How long the worker may take to start, and the browser's service to give an address: a browser that asks it for the first time ever waits up to 50 s. */
const START_MS = 20_000, SERVICE_MS = 90_000;
/** A browser that is still finding its service, just after its own start, may answer with an error: it is asked this often, with a rest between. */
const TRIES = 3, REST_MS = 2_000;
const within = async <T>(work: Promise<T>, ms: number): Promise<T> => { let timer: ReturnType<typeof setTimeout> | undefined; try { return await Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => { no(new Error('late')); }, ms); })]); } finally { clearTimeout(timer); } };
const bytesOf = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => { const x = a ? new Uint8Array(a) : null; return x !== null && x.length === b.length && x.every((v, i) => v === b[i]); };

/**
 * One thing at a time, in every tab of this browser: an old address is let go together with its worker, and a new one made meanwhile would be gone with it.
 * A browser without locks keeps the order within the tab.
 */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if ('locks' in navigator) return navigator.locks.request('lmf.away', work) as Promise<T>;
  const next = last.then(work); last = next.catch(() => {}); return next;
}

export const webBrowser: AwayBrowser = {
  can() {
    if (onIos() && !standalone()) return 'home';
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof PushManager === 'function' && typeof Notification === 'function' && typeof Notification.requestPermission === 'function' ? 'yes' : 'no';
  },
  allowed: () => typeof Notification === 'function' && Notification.permission === 'granted',
  async allow() { const said = await Notification.requestPermission(); return said === 'default' ? 'dismissed' : said; },
  address: key => inTurn(async () => {
    try {
      const raw = bytesOf(key), worker = await navigator.serviceWorker.register(WORKER, { scope: SCOPE }); await active(worker);
      // An address made for another key of the server is of no use to this one.
      const old = await worker.pushManager.getSubscription(); if (old && !sameKey(old.options.applicationServerKey, raw)) await old.unsubscribe().catch(() => false);
      const address = addressOf((await within(subscribed(worker.pushManager, raw), SERVICE_MS)).toJSON());
      return address ? { ok: true, address } : { ok: false, why: 'service' };
    } catch (error) {
      if (refused(error)) return { ok: false, why: 'denied' };
      return { ok: false, why: 'brave' in navigator ? 'brave' : 'service' };
    }
  }),
  async addressed() { try { const worker = await navigator.serviceWorker.getRegistration(SCOPE); return this.allowed() && worker != null && await worker.pushManager.getSubscription() !== null; } catch { return false; } },
  forget: () => inTurn(async () => {
    // What cannot be let go now is no address of the server any more either.
    try { const worker = await navigator.serviceWorker.getRegistration(SCOPE); if (!worker) return; await within((async () => (await worker.pushManager.getSubscription())?.unsubscribe())(), START_MS).catch(() => {}); await worker.unregister(); } catch { /* this browser has no such thing */ }
  }),
  listen(then) {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {};
    const heard = (event: MessageEvent): void => { const told = event.data as Partial<Told> | null; if (told && (told.lmf === 'rang' || told.lmf === 'open')) then({ lmf: told.lmf, tag: String(told.tag), to: String(told.to) }); };
    navigator.serviceWorker.addEventListener('message', heard); navigator.serviceWorker.startMessages();
    return () => { navigator.serviceWorker.removeEventListener('message', heard); };
  },
};
/** The address the browser's service gives for messages of the server with that key. Brave with its service switched off says so at once. */
async function subscribed(manager: PushManager, applicationServerKey: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  const tries = 'brave' in navigator ? 1 : TRIES;
  for (let left = tries; ; left--) {
    try { return await manager.subscribe({ userVisibleOnly: true, applicationServerKey }); } catch (error) { if (left <= 1 || refused(error)) throw error; await new Promise(done => { setTimeout(done, REST_MS); }); }
  }
}
const refused = (error: unknown): boolean => error instanceof DOMException && error.name === 'NotAllowedError';
/** Once the worker runs: an address is given to an active one alone. */
async function active(worker: ServiceWorkerRegistration): Promise<void> {
  const next = worker.active ? null : worker.waiting ?? worker.installing; if (!next) return;
  await within(new Promise<void>((yes, no) => { const look = (): void => { if (next.state === 'activated') yes(); else if (next.state === 'redundant') no(new Error('redundant')); }; next.addEventListener('statechange', look); look(); }), START_MS);
}
