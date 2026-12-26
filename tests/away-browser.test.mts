// This browser's own address for messages (src/app/away/browser.ts), with a service worker and a message service made up here.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { device, webBrowser } from '../src/app/away/browser.ts';

const KEY = 'BBBB', bytes = (text: string): ArrayBuffer => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer, broken = (name: string): DOMException => new DOMException('Registration failed - push service error', name);
interface Held { key: string; dropped: number; drops: 'yes' | 'fails' }
/** A page's `navigator` for one test: what its service answers, one after the other, and what it holds already. */
function browser({ answers = ['yes'], held = null, state = 'activated', extra = {} }: { answers?: ('yes' | DOMException | 'never')[]; held?: Held | null; state?: string; extra?: object } = {}): { asked: number; registered: [string, string | undefined][]; held: Held | null } {
  const seen = { asked: 0, registered: [] as [string, string | undefined][], held };
  const subscription = (key: string): object => ({ options: { applicationServerKey: bytes(key) }, unsubscribe: async () => { seen.held!.dropped++; if (seen.held!.drops === 'fails') throw broken('AbortError'); return true; }, toJSON: () => ({ endpoint: `https://push.example/${key}`, expirationTime: null, keys: { p256dh: 'P', auth: 'A' } }) });
  const pushManager = { getSubscription: async () => held && subscription(held.key), subscribe: async ({ userVisibleOnly, applicationServerKey }: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
    assert.equal(userVisibleOnly, true); const answer = answers[Math.min(seen.asked++, answers.length - 1)]!; if (answer === 'never') return new Promise(() => {}); if (answer !== 'yes') throw answer; return subscription(btoa(String.fromCharCode(...applicationServerKey)));
  } };
  const worker = { state, addEventListener: () => {} }, registration = { active: state === 'activated' ? worker : null, waiting: null, installing: worker, pushManager };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', serviceWorker: { register: async (path: string, how?: { scope?: string }) => { seen.registered.push([path, how?.scope]); return registration; }, getRegistration: async () => registration }, ...extra } });
  return seen;
}
/** Lets the timers run while `work` goes on. */
async function through<T>(work: Promise<T>, ms: number): Promise<T> { let done = false; void work.then(() => { done = true; }); for (let gone = 0; !done && gone <= ms; gone += 500) { for (let i = 0; i < 20; i++) await Promise.resolve(); if (!done) mock.timers.tick(500); } assert.ok(done, `no answer within ${ms} ms`); return work; }

test('its address: the worker in a folder without a page, and what the server needs of the answer', async () => {
  const seen = browser(), made = await webBrowser.address(KEY); assert.deepEqual(made, { ok: true, address: { endpoint: 'https://push.example/BBBB', p256dh: 'P', auth: 'A' } }); assert.deepEqual(seen.registered, [['./alert-worker.js', './alert-worker/']]); assert.equal(seen.asked, 1);
});
test('an address made for another key of the server is dropped first, whether the browser manages that or not', async () => {
  for (const drops of ['yes', 'fails'] as const) { const held: Held = { key: 'AAAA', dropped: 0, drops }; browser({ held }); assert.equal((await webBrowser.address(KEY)).ok, true, drops); assert.equal(held.dropped, 1); }
  const same: Held = { key: KEY, dropped: 0, drops: 'yes' }; browser({ held: same }); assert.equal((await webBrowser.address(KEY)).ok, true); assert.equal(same.dropped, 0, 'one for this key stays');
});
test('an old address is let go before a new one is made, or the worker would be gone from under it', async () => {
  for (const locks of [false, true]) {
    const steps: string[] = []; let line: Promise<unknown> = Promise.resolve(), clear = (): void => {}; const cleared = new Promise<void>(done => { clear = done; });
    const worker = { state: 'activated', addEventListener: () => {} }, old = { options: { applicationServerKey: bytes(KEY) }, unsubscribe: async () => { steps.push('dropping'); await cleared; steps.push('dropped'); return true; } }; let held: typeof old | null = old;
    const registration = { active: worker, waiting: null, installing: null, unregister: async () => { steps.push('unregistered'); held = null; return true; }, pushManager: { getSubscription: async () => held, subscribe: async () => { steps.push('made'); return { toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'P', auth: 'A' } }) }; } } };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', serviceWorker: { register: async () => { steps.push('registered'); return registration; }, getRegistration: async () => registration }, ...(locks ? { locks: { request: (name: string, work: () => Promise<unknown>) => { assert.equal(name, 'lmf.away'); const next = line.then(work); line = next.catch(() => {}); return next; } } } : {}) } });
    const gone = webBrowser.forget(), made = webBrowser.address(KEY); for (let i = 0; i < 20; i++) await Promise.resolve(); assert.deepEqual(steps, ['dropping'], `locks: ${locks}`); clear(); await gone; assert.equal((await made).ok, true); assert.deepEqual(steps, ['dropping', 'dropped', 'unregistered', 'registered', 'made']);
  }
});
test('a service that is not there yet is asked again; one that says no is not', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const late = browser({ answers: [broken('AbortError'), broken('AbortError'), 'yes'] }); assert.equal((await through(webBrowser.address(KEY), 10_000)).ok, true); assert.equal(late.asked, 3);
    const none = browser({ answers: [broken('AbortError')] }); assert.deepEqual(await through(webBrowser.address(KEY), 10_000), { ok: false, why: 'service' }); assert.equal(none.asked, 3);
    const silent = browser({ answers: ['never'] }); assert.deepEqual(await through(webBrowser.address(KEY), 95_000), { ok: false, why: 'service' }); assert.equal(silent.asked, 1);
    const no = browser({ answers: [broken('NotAllowedError')] }); assert.deepEqual(await through(webBrowser.address(KEY), 10_000), { ok: false, why: 'denied' }); assert.equal(no.asked, 1);
    const brave = browser({ answers: [broken('AbortError')], extra: { brave: {} } }); assert.deepEqual(await through(webBrowser.address(KEY), 10_000), { ok: false, why: 'brave' }); assert.equal(brave.asked, 1, 'its owner has switched it off');
    browser({ state: 'installing' }); assert.deepEqual(await through(webBrowser.address(KEY), 25_000), { ok: false, why: 'service' }, 'a worker that never starts');
  } finally { mock.timers.reset(); }
});
test('what the thing is called that the page is open on', () => {
  const on = (userAgent: string, extra: object = {}): string => { browser({ extra: { userAgent, ...extra } }); return device(); };
  assert.equal(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'computer'); assert.equal(on('Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143 Mobile Safari/537.36'), 'phone'); assert.equal(on('Mozilla/5.0 (Linux; Android 16; SM-X910) Chrome/143 Safari/537.36'), 'tablet');
  assert.equal(on('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)', { platform: 'iPhone', maxTouchPoints: 5 }), 'iPhone'); assert.equal(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 5 }), 'iPad', 'an iPad says it is a Mac');
});
