// What a browser runs while the page is closed (src/app/away/alert.worker.ts), as the build writes it (scripts/alert-worker.mts), in a scope of a browser's making.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { alertWorkerCode } from '../scripts/alert-worker.mts';

const source = fs.readFileSync('src/app/away/alert.worker.ts', 'utf8'), code = await alertWorkerCode(source), SITE = 'https://map.example/sub/';
interface Page { url: string; focused: boolean; visibilityState: string; told: unknown[]; came: number; focus(): Promise<void>; postMessage(m: unknown): void }
const page = (url: string, more: Partial<Page> = {}): Page => ({ url, focused: false, visibilityState: 'hidden', told: [], came: 0, async focus() { this.came++; }, postMessage(m) { this.told.push(JSON.parse(JSON.stringify(m))); }, ...more });
function browser(pages: Page[] = []) {
  const heard = new Map<string, (event: unknown) => void>(), shown: { title: string; options: Record<string, unknown> }[] = [], opened: string[] = [];
  const self = { location: { href: `${SITE}alert-worker.js` }, addEventListener: (type: string, then: (event: unknown) => void) => { heard.set(type, then); }, clients: { matchAll: async (o: unknown) => { assert.deepEqual(JSON.parse(JSON.stringify(o)), { type: 'window', includeUncontrolled: true }); return pages; }, openWindow: async (url: string) => { opened.push(url); } }, registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options: JSON.parse(JSON.stringify(options)) as Record<string, unknown> }); } } };
  // A plain script, as a browser takes it for such a worker: strict, with nothing but what the scope has.
  new vm.Script(code).runInNewContext({ self, URL, Intl });
  const send = async (type: string, event: object): Promise<void> => { const work: Promise<unknown>[] = []; heard.get(type)!({ ...event, waitUntil: (w: Promise<unknown>) => { work.push(w); } }); assert.ok(work.length, 'the browser is told to wait for it'); await Promise.all(work); };
  return { heard, shown, opened, push: (m: unknown) => send('push', { data: m === null ? null : { json: () => typeof m === 'string' ? JSON.parse(m) as unknown : m } }), press: async (tag: string, data: unknown) => { let closed = 0; await send('notificationclick', { notification: { tag, data, close: () => { closed++; } } }); assert.equal(closed, 1); } };
}
const TIME = Date.UTC(2026, 4, 6, 15, 5), message = (more: object = {}): object => ({ v: 1, title: 'Some title', body: 'Until {time}, up or down.', time: TIME, lang: 'en', tag: 'argus|5', to: 'argus', ...more });

test('it answers no request and holds nothing back: it listens for messages and presses alone', () => {
  assert.deepEqual([...browser().heard.keys()].sort(), ['notificationclick', 'push']); assert.doesNotMatch(code, /caches|fetch|importScripts|skipWaiting|claim/); assert.doesNotMatch(source, /^import (?!type)/m);
});

test('it can import nothing but types', async () => { await assert.rejects(alertWorkerCode("import { t } from '../i18n.ts'; console.log(t('x'));"), /nothing but types/); });

test('a message is shown with the hour of this device, under its tag, and is told to the pages that are open', async () => {
  const map = page(`${SITE}?coin=ETH`), other = page(`${SITE}plus/`), b = browser([map, other]); await b.push(message()); const [one] = b.shown; assert.equal(b.shown.length, 1); assert.equal(one!.title, 'Some title');
  assert.equal(one!.options.body, `Until ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(TIME)}, up or down.`); assert.equal(one!.options.tag, 'argus|5'); assert.equal(one!.options.lang, 'en'); assert.deepEqual(one!.options.data, { to: 'argus' });
  assert.ok(!('renotify' in one!.options), 'the same one a second time takes its place in silence'); for (const file of [one!.options.icon, one!.options.badge]) assert.ok(fs.existsSync(`src/app/public/${String(file)}`), String(file));
  assert.deepEqual(map.told, [{ lmf: 'rang', tag: 'argus|5', to: 'argus' }]); assert.deepEqual(other.told, [], 'a page that is not the map has nothing to do with it');
});

test('a message without a time, one it cannot read and an empty one are shown all the same', async () => {
  const b = browser(); await b.push(message({ time: undefined, body: 'The day closed.' })); await b.push('{'); await b.push(null); await b.push({ v: 9, title: 'Later', extra: 1 }); assert.deepEqual(b.shown.map(s => [s.title, s.options.body]), [['Some title', 'The day closed.'], ['RTB Flow Terminal', ''], ['RTB Flow Terminal', ''], ['Later', '']]); // RTB: fork fallback title
});

test('a press leads to the open page in front, else to one in sight, else to a new one', async () => {
  const behind = page(SITE), seen = page(`${SITE}?view=macro`, { visibilityState: 'visible' }), front = page(`${SITE}index.html?coin=BTC`, { visibilityState: 'visible', focused: true });
  await browser([behind, seen, front]).press('argus|5', { to: 'argus' }); assert.deepEqual([behind, seen, front].map(p => p.came), [0, 0, 1]); assert.deepEqual(front.told, [{ lmf: 'open', tag: 'argus|5', to: 'argus' }]);
  await browser([behind, seen]).press('compass|9', { to: 'compass' }); assert.equal(seen.came, 1); await browser([behind]).press('x', { to: 'argus' }); assert.equal(behind.came, 1);
  const b = browser([page(`${SITE}?coin=ETH`, { focused: true }), page(`${SITE}privacy/`)]); await b.press('x', { to: 'argus' }); assert.deepEqual(b.opened, [`${SITE}?coin=BTC#ring-argus`], 'another coin\'s page stays as it is'); await b.press('x', null); assert.equal(b.opened[1], `${SITE}?coin=BTC#ring-`);
});
