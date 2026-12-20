import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHECK_EVERY_MS, FIRST_CHECK_MS, MAX_PREWARM_ASSETS, QUIET_MS, SHOWN_AGAIN_MS, UPDATE_PARAM,
  answerFor, buildIn, buildOf, diffAssets, dueWhenShown, hashedAssetOf, i18nAssetsIn, mayOffer,
  ownAssets, ownBuild, prewarmAssets, shouldPrewarm, stripUpdateParam, updateAssetsIn, updateNavigationUrl,
  watchBuild, type BuildAnswer,
} from '../src/app/update-check.ts';
import { navigateToUpdate } from '../src/app/update-notice.ts';
import { backedKey } from '../src/app/backup.ts';
import { BOOT_SURFACE_KEY } from '../src/app/theme.ts';
import { STALE_EVENT } from '../src/app/lazy.ts';

test('a build is named by its first script, a hashed file under assets/; the development server\'s scripts name none', () => {
  assert.equal(buildOf('./assets/index-NYsfP7Ku.js'), 'index-NYsfP7Ku.js');
  assert.equal(buildOf('https://liquiditymapperfast.github.io/assets/index-Bkgn6_qH.js'), 'index-Bkgn6_qH.js', 'the address the DOM gives');
  assert.equal(buildOf('/project/assets/index-9FRy6JJ-.js?v=1'), 'index-9FRy6JJ-.js', 'a project path, a query');
  assert.equal(buildOf('./boot.ts'), null, 'the source page');
  assert.equal(buildOf('/@vite/client'), null);
  assert.equal(buildOf('./assets/index.js'), null, 'not hashed');
  assert.equal(buildOf(''), null);
  assert.equal(buildOf(null), null);
});

test('the build a page names is its first module script that is a build\'s, however the tag is written', () => {
  const built = '<head>\n  <script type="module" crossorigin src="./assets/index-Bkgn6_qH.js"></script>\n  <link rel="modulepreload" crossorigin href="./assets/main-OJqbL8zx.js">\n</head>';
  assert.equal(buildIn(built), 'index-Bkgn6_qH.js');
  assert.equal(buildIn("<script crossorigin src='./assets/index-Bkgn6_qH.js' type='module'></script>"), 'index-Bkgn6_qH.js', 'other order, single quotes');
  assert.equal(buildIn('<SCRIPT TYPE=module SRC=./assets/index-Bkgn6_qH.js></SCRIPT>'), 'index-Bkgn6_qH.js', 'unquoted, upper case');
  assert.equal(buildIn('<script src="./assets/old-AAAAAAAA.js"></script><script type="module" src="./assets/index-BBBBBBBB.js"></script>'), 'index-BBBBBBBB.js', 'a classic script is not the build');
  assert.equal(buildIn('<script data-type="module" src="./assets/x-AAAAAAAA.js"></script>'), null, 'an attribute that only ends in type');
  assert.equal(buildIn('<script type="module" src="/@vite/client"></script><script type="module" src="/boot.ts"></script>'), null, 'the development server');
  assert.equal(buildIn('<html><body>Not Found</body></html>'), null, 'a page that is not the site');
});

test('the page has one module script, its first: what a build names it by', () => {
  const html = readFileSync('src/app/index.html', 'utf8');
  const modules = [...html.matchAll(/<script\b[^>]*>/gi)].filter(m => /\stype\s*=\s*["']?module/i.test(m[0]));
  assert.equal(modules.length, 1, 'vite turns this one into assets/index-<hash>.js');
});

test('an answer offers a newer build, takes the offer back on the tab\'s own, and changes nothing when nothing is known', () => {
  assert.equal(answerFor('index-A1234567.js', 'index-B1234567.js'), 'offer');
  assert.equal(answerFor('index-A1234567.js', 'index-A1234567.js'), 'withdraw', 'the site is back on this build');
  assert.equal(answerFor('index-A1234567.js', null), 'none', 'no answer, or one that names no build');
  assert.equal(answerFor(null, 'index-B1234567.js'), 'none', 'a page that is not a build');
});

test('a notice put away stays away a day, whatever is deployed meanwhile', () => {
  const now = 1_800_000_000_000;
  assert.equal(mayOffer(0, now), true, 'never put away');
  assert.equal(mayOffer(now - 60_000, now), false);
  assert.equal(mayOffer(now - QUIET_MS + 1, now), false);
  assert.equal(mayOffer(now - QUIET_MS, now), true, 'a day later it is said again');
  assert.equal(QUIET_MS, 86_400_000);
});

test('a question is due five minutes after the last one', () => {
  assert.equal(dueWhenShown(0, SHOWN_AGAIN_MS - 1), false);
  assert.equal(dueWhenShown(0, SHOWN_AGAIN_MS), true);
});

const ORIGIN = 'https://site.test';

/** A page for `watchBuild`: its address, its module scripts (absolute, as the DOM gives them), whether it is shown, and its listeners. */
function fakePage(scripts: string[], href = `${ORIGIN}/app/?coin=ETH`): { doc: Document; show(on: boolean): void; send(type: string): void } {
  let state: DocumentVisibilityState = 'visible';
  const listeners = new Map<string, (() => void)[]>();
  const url = new URL(href);
  const doc = {
    location: { href: url.href, origin: url.origin, protocol: url.protocol },
    get visibilityState() { return state; },
    querySelectorAll: () => scripts.map(src => ({ src })),
    addEventListener: (type: string, fn: () => void) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    removeEventListener: (type: string, fn: () => void) => { listeners.set(type, (listeners.get(type) ?? []).filter(x => x !== fn)); },
  } as unknown as Document;
  const send = (type: string): void => { for (const fn of listeners.get(type) ?? []) fn(); };
  return { doc, show(on) { state = on ? 'visible' : 'hidden'; send('visibilitychange'); }, send };
}

test('the page\'s own build is its own origin\'s first build script, and only a page served over HTTP has one', () => {
  assert.equal(ownBuild(fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]).doc), 'index-A1234567.js');
  assert.equal(ownBuild(fakePage(['chrome-extension://abc/assets/index-EXT12345.js', `${ORIGIN}/app/assets/index-A1234567.js`]).doc), 'index-A1234567.js', 'an extension\'s script before it is not the build');
  assert.equal(ownBuild(fakePage(['https://cdn.test/assets/index-CDN12345.js']).doc), null, 'another origin\'s build is not this page\'s');
  assert.equal(ownBuild(fakePage([`${ORIGIN}/@vite/client`, `${ORIGIN}/boot.ts`]).doc), null, 'the development server');
  assert.equal(ownBuild(fakePage(['file:///C:/share/site/assets/index-A1234567.js'], 'file:///C:/share/site/index.html').doc), null, 'a page opened from a file share asks nothing');
});

const settle = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** A stubbed site: what it serves (an HTML text, or a failure), and the questions it was asked. */
function fakeSite(t: TestContext, first: string): { asked: { url: string; cache: RequestCache | undefined }[]; serve(reply: string | Error | number): void; hold(): () => void } {
  let reply: string | Error | number = first, held: Promise<void> | null = null;
  const asked: { url: string; cache: RequestCache | undefined }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL | string, init?: RequestInit) => {
    asked.push({ url: String(url), cache: init?.cache });
    if (held) await held;
    if (reply instanceof Error) throw reply;
    return typeof reply === 'number' ? new Response('gone', { status: reply }) : new Response(reply);
  });
  return { asked, serve(next) { reply = next; }, hold() { let release = (): void => {}; held = new Promise<void>(resolve => { release = resolve; }); return () => { held = null; release(); }; } };
}
const page = (name: string): string => `<script type="module" src="./assets/${name}"></script>`;

test('the page asks a couple of minutes in, then every quarter of an hour while shown, and when shown again after five minutes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const site = fakeSite(t, page('index-A1234567.js')), tab = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]), answers: [BuildAnswer, string | null][] = [];
  const watch = watchBuild((meaning, deployed) => answers.push([meaning, deployed]), tab.doc);
  assert.equal(watch.own, 'index-A1234567.js');

  tab.show(true); await settle();
  assert.equal(site.asked.length, 0, 'nothing at the start, shown or not');
  t.mock.timers.tick(FIRST_CHECK_MS - 1); await settle();
  assert.equal(site.asked.length, 0);
  t.mock.timers.tick(1); await settle();
  assert.deepEqual(site.asked, [{ url: `${ORIGIN}/app/`, cache: 'no-cache' }], 'the page itself, past the cache');
  assert.deepEqual(answers, [['withdraw', 'index-A1234567.js']], 'the same build');

  site.serve(page('index-B1234567.js'));
  t.mock.timers.tick(CHECK_EVERY_MS - FIRST_CHECK_MS); await settle();
  assert.equal(site.asked.length, 2, 'a quarter of an hour from the start');
  assert.deepEqual(answers.at(-1), ['offer', 'index-B1234567.js']);

  tab.show(false);
  t.mock.timers.tick(CHECK_EVERY_MS); await settle();
  assert.equal(site.asked.length, 2, 'a hidden tab asks nothing');
  tab.show(true); await settle();
  assert.equal(site.asked.length, 3, 'shown again, the last question a quarter of an hour old');
  tab.show(false); t.mock.timers.tick(SHOWN_AGAIN_MS - 1); tab.show(true); await settle();
  assert.equal(site.asked.length, 3, 'shown again within five minutes of the last question');
  tab.show(false); t.mock.timers.tick(7 * 60_000); tab.show(true); await settle();
  assert.equal(site.asked.length, 4, 'shown again twelve minutes after it');
  t.mock.timers.tick(3 * 60_000 + 1); await settle();
  assert.equal(site.asked.length, 4, 'the quarter-hourly question three minutes after a shown-again one waits for the next quarter');
  t.mock.timers.tick(CHECK_EVERY_MS); await settle();
  assert.equal(site.asked.length, 5);
});

test('a tab hidden when its first question was due asks when it is shown again, not a quarter of an hour later', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const site = fakeSite(t, page('index-B1234567.js')), tab = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]), answers: BuildAnswer[] = [];
  watchBuild(meaning => answers.push(meaning), tab.doc);
  tab.show(false);
  t.mock.timers.tick(FIRST_CHECK_MS); await settle();
  assert.equal(site.asked.length, 0, 'hidden at two minutes');
  t.mock.timers.tick(60_000); tab.show(true); await settle();
  assert.equal(site.asked.length, 1, 'shown at three minutes: a page opened from the cache is told then');
  assert.deepEqual(answers, ['offer']);
});

test('a part of the page that could not be fetched makes it ask at once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const site = fakeSite(t, page('index-B1234567.js')), tab = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]), answers: BuildAnswer[] = [];
  watchBuild(meaning => answers.push(meaning), tab.doc);
  tab.send(STALE_EVENT); await settle();
  assert.equal(site.asked.length, 1, 'before the first question\'s time');
  assert.deepEqual(answers, ['offer']);
});

test('one question at a time, and one that fails or names no build changes nothing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const site = fakeSite(t, '<html><body>Not Found</body></html>'), answers: BuildAnswer[] = [];
  const watch = watchBuild(meaning => answers.push(meaning), fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]).doc);
  const release = site.hold();
  const first = watch.check(), second = watch.check();
  await settle();
  assert.equal(site.asked.length, 1, 'the second waits for the first');
  release();
  assert.equal(await first, null); assert.equal(await second, null);
  site.serve(new TypeError('offline'));
  assert.equal(await watch.check(), null);
  site.serve(404);
  assert.equal(await watch.check(), null);
  assert.deepEqual(answers, ['none', 'none', 'none']);
});

test('a page that is not a build asks nothing and listens to nothing', async () => {
  const tab = fakePage([`${ORIGIN}/boot.ts`]);
  let listened = false;
  (tab.doc as unknown as { addEventListener: () => void }).addEventListener = () => { listened = true; };
  const watch = watchBuild(() => assert.fail('no answer'), tab.doc);
  assert.equal(watch.own, null);
  assert.equal(await watch.check(), null);
  assert.equal(listened, false);
});

test('hashedAssetOf accepts only strict relative content-hashed JS/CSS/WASM assets under assets/', () => {
  assert.equal(hashedAssetOf('./assets/main-Drb12bEw.js'), './assets/main-Drb12bEw.js');
  assert.equal(hashedAssetOf('assets/main-CytU2Ild.css'), './assets/main-CytU2Ild.css');
  assert.equal(hashedAssetOf('./assets/hlm_kernels_bg-DY6x_7Ax.wasm'), './assets/hlm_kernels_bg-DY6x_7Ax.wasm');
  assert.equal(hashedAssetOf('./assets/feeds.worker-BNavI_DV.js'), './assets/feeds.worker-BNavI_DV.js');
  assert.equal(hashedAssetOf('./assets/main-Drb12bEw.js.map'), null, 'never source maps');
  assert.equal(hashedAssetOf('./assets/index.js'), null, 'unhashed');
  assert.equal(hashedAssetOf('https://evil.test/assets/main-Drb12bEw.js'), null, 'cross-origin');
  assert.equal(hashedAssetOf('../assets/main-Drb12bEw.js'), null, 'traversal');
  assert.equal(hashedAssetOf('./assets/main-Drb12bEw.js?x=1'), null, 'query');
  assert.equal(hashedAssetOf('./coins.json'), null);
});

test('updateAssetsIn extracts startup assets, skips feeds.worker on server mode, picks only the active non-English language pack, and caps count', () => {
  const html = [
    '<head>',
    '  <script type="module" crossorigin src="./assets/index-B1234567.js"></script>',
    '  <link rel="modulepreload" crossorigin href="./assets/patreon-return-P1234567.js">',
    '  <link rel="modulepreload" crossorigin href="./assets/main-M1234567.js">',
    '  <link rel="preload" as="style" crossorigin href="./assets/main-C1234567.css">',
    '  <link rel="preload" as="fetch" type="application/wasm" crossorigin href="./assets/hlm_kernels_bg-W1234567.wasm">',
    '  <link rel="prefetch" href="./assets/feeds.worker-F1234567.js">',
    '  <link rel="prefetch" href="./assets/raster.worker-R1234567.js">',
    '  <link rel="prefetch" href="https://cdn.evil/assets/bad-X1234567.js">',
    '  <meta name="hlm-i18n" content="{&quot;de&quot;:&quot;./assets/de-D1234567.js&quot;,&quot;fr&quot;:&quot;./assets/fr-F1234567.js&quot;,&quot;bad&quot;:&quot;../evil.js&quot;}">',
    '</head>',
  ].join('\n');
  assert.deepEqual(i18nAssetsIn(html), { de: './assets/de-D1234567.js', fr: './assets/fr-F1234567.js' });
  assert.deepEqual(updateAssetsIn(html, { language: 'en', includeFeedsWorker: true }), [
    './assets/index-B1234567.js',
    './assets/patreon-return-P1234567.js',
    './assets/main-M1234567.js',
    './assets/main-C1234567.css',
    './assets/hlm_kernels_bg-W1234567.wasm',
    './assets/feeds.worker-F1234567.js',
    './assets/raster.worker-R1234567.js',
  ]);
  assert.deepEqual(updateAssetsIn(html, { language: 'de', includeFeedsWorker: false }), [
    './assets/index-B1234567.js',
    './assets/patreon-return-P1234567.js',
    './assets/main-M1234567.js',
    './assets/main-C1234567.css',
    './assets/hlm_kernels_bg-W1234567.wasm',
    './assets/raster.worker-R1234567.js',
    './assets/de-D1234567.js',
  ]);
  const many = Array.from({ length: 30 }, (_, i) => `<link rel="modulepreload" href="./assets/c${i}-A1234567.js">`).join('');
  assert.equal(updateAssetsIn(many).length, MAX_PREWARM_ASSETS);
});

test('diffAssets skips assets already referenced by the running page', () => {
  const current = new Set(['./assets/hlm_kernels_bg-W1234567.wasm', './assets/raster.worker-R1234567.js']);
  assert.deepEqual(
    diffAssets(['./assets/index-B1234567.js', './assets/hlm_kernels_bg-W1234567.wasm', './assets/main-M1234567.js'], current),
    ['./assets/index-B1234567.js', './assets/main-M1234567.js'],
  );
  const fakeDoc = {
    location: { href: `${ORIGIN}/app/?coin=BTC`, origin: ORIGIN, protocol: 'https:' },
    querySelectorAll: (sel: string) => sel.startsWith('script')
      ? [{ src: `${ORIGIN}/app/assets/index-A1234567.js` }]
      : [{ href: `${ORIGIN}/app/assets/hlm_kernels_bg-W1234567.wasm` }, { href: 'https://other.test/assets/x-12345678.js' }],
    querySelector: () => ({ getAttribute: () => '{"de":"./assets/de-D1234567.js"}' }),
  } as unknown as Document;
  const own = ownAssets(fakeDoc, 'de');
  assert.equal(own.has('./assets/index-A1234567.js'), true);
  assert.equal(own.has('./assets/hlm_kernels_bg-W1234567.wasm'), true);
  assert.equal(own.has('./assets/de-D1234567.js'), true);
  assert.equal(own.has('./assets/x-12345678.js'), false);
});

test('updateNavigationUrl, stripUpdateParam, and navigateToUpdate preserve params/hash and clean up _u on boot', () => {
  const next = updateNavigationUrl('https://liquiditymapper.com/?coin=ETH&lang=de#guide/mirror', 'index-Ab12Cd34.js', 1234);
  assert.equal(next, `https://liquiditymapper.com/?coin=ETH&lang=de&${UPDATE_PARAM}=Ab12Cd34#guide/mirror`);
  const second = updateNavigationUrl(next!, 'index-Ab12Cd34.js', 5678);
  assert.notEqual(second, next, 'always produces a distinct URL even if _u already matched');
  assert.equal(updateNavigationUrl('file:///C:/dist/index.html', 'index-Ab12Cd34.js'), null);

  let replaced = '';
  const host = {
    location: { href: next!, search: `?coin=ETH&lang=de&${UPDATE_PARAM}=Ab12Cd34` },
    history: { state: { keep: 1 }, replaceState: (_s: unknown, _t: string, url?: string | URL | null) => { replaced = String(url ?? ''); } },
  };
  assert.equal(stripUpdateParam(host), true);
  assert.equal(replaced, 'https://liquiditymapper.com/?coin=ETH&lang=de#guide/mirror');
  assert.equal(stripUpdateParam({ location: { href: replaced, search: '?coin=ETH&lang=de' }, history: host.history }), false);

  let navReplaced = '', reloaded = 0;
  navigateToUpdate('index-Zz99Yy88.js', { href: 'https://liquiditymapper.com/', replace: u => { navReplaced = String(u); }, reload: () => { reloaded++; } });
  assert.equal(navReplaced, `https://liquiditymapper.com/?${UPDATE_PARAM}=Zz99Yy88`);
  assert.equal(reloaded, 0);
  navigateToUpdate('index-Zz99Yy88.js', { href: 'file:///C:/index.html', replace: () => { assert.fail('non-http'); }, reload: () => { reloaded++; } });
  assert.equal(reloaded, 1);
});

test('shouldPrewarm respects hidden tabs, Save-Data, and 2G connections', () => {
  assert.equal(shouldPrewarm({ visibilityState: 'visible' }, {}), true);
  assert.equal(shouldPrewarm({ visibilityState: 'hidden' }, {}), false);
  assert.equal(shouldPrewarm({ visibilityState: 'visible' }, { connection: { saveData: true } }), false);
  assert.equal(shouldPrewarm({ visibilityState: 'visible' }, { connection: { effectiveType: '2g' } }), false);
  assert.equal(shouldPrewarm({ visibilityState: 'visible' }, { connection: { effectiveType: 'slow-2g' } }), false);
  assert.equal(shouldPrewarm({ visibilityState: 'visible' }, { connection: { effectiveType: '4g', saveData: false } }), true);
});

test('prewarmAssets fetches with bounded concurrency, drains bodies to cache, handles errors, and aborts cleanly', async () => {
  let inflight = 0, maxInflight = 0, bodiesRead = 0;
  const seen: { url: string; mode?: RequestMode; credentials?: RequestCredentials }[] = [];
  const res = await prewarmAssets(
    ['./assets/index-B1234567.js', './assets/main-M1234567.js', './assets/main-C1234567.css', './assets/bad-40400000.js'],
    {
      base: `${ORIGIN}/app/?coin=BTC`,
      concurrency: 2,
      fetchImpl: (async (url: URL | string, init?: RequestInit) => {
        inflight++; maxInflight = Math.max(maxInflight, inflight);
        seen.push({ url: String(url), mode: init?.mode, credentials: init?.credentials });
        await new Promise(r => setTimeout(r, 10));
        inflight--;
        if (String(url).includes('bad-404')) return new Response('gone', { status: 404 });
        return { ok: true, arrayBuffer: async () => { bodiesRead++; return new ArrayBuffer(4); } } as unknown as Response;
      }) as typeof fetch,
    },
  );
  assert.equal(res.fetched, 3);
  assert.equal(res.failed, 1);
  assert.equal(res.aborted, false);
  assert.equal(bodiesRead, 3, 'every ok response body is consumed so HTTP cache commits it');
  assert.ok(maxInflight <= 2, `concurrency capped at 2, saw ${maxInflight}`);
  for (const req of seen) {
    assert.equal(req.mode, 'cors');
    assert.equal(req.credentials, 'same-origin');
    assert.ok(req.url.startsWith(`${ORIGIN}/app/assets/`));
  }
  const ctrl = new AbortController();
  ctrl.abort();
  const aborted = await prewarmAssets(['./assets/index-B1234567.js'], { base: `${ORIGIN}/app/`, signal: ctrl.signal });
  assert.equal(aborted.aborted, true);
  assert.equal(aborted.fetched, 0);
});

test('watchBuild prewarms changed startup assets on offer, skips when dismissed, cancels on withdraw, and switches on superseding build', async t => {
  const fetched: string[] = [];
  let html = '<script type="module" src="./assets/index-B1234567.js"></script><link rel="modulepreload" href="./assets/main-M1234567.js"><link rel="prefetch" href="./assets/feeds.worker-F1234567.js">';
  t.mock.method(globalThis, 'fetch', async (url: URL | string) => {
    const s = String(url);
    if (s.endsWith('/app/')) return new Response(html);
    fetched.push(s);
    return new Response('ok');
  });
  let offered = true;
  const tab = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]);
  const watch = watchBuild(() => {}, tab.doc, {
    prewarm: { language: () => 'en', includeFeedsWorker: () => false, mayOffer: () => offered, settleMs: 0 },
  });
  try {
    await watch.check();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(watch.staged, 'index-B1234567.js');
    assert.deepEqual(fetched.sort(), [`${ORIGIN}/app/assets/index-B1234567.js`, `${ORIGIN}/app/assets/main-M1234567.js`], 'feeds.worker excluded in server mode');

    // Same build again does not re-fetch.
    await watch.check();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetched.length, 2);

    // Superseding deploy prewarms the newer build.
    html = '<script type="module" src="./assets/index-C1234567.js"></script><link rel="modulepreload" href="./assets/main-M2234567.js">';
    await watch.check();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(watch.staged, 'index-C1234567.js');
    assert.equal(fetched.length, 4);

    // Rollback to own build clears staged build.
    html = '<script type="module" src="./assets/index-A1234567.js"></script>';
    await watch.check();
    assert.equal(watch.staged, null);

    // Dismissed notice skips prewarming.
    offered = false;
    html = '<script type="module" src="./assets/index-D1234567.js"></script>';
    await watch.check();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(watch.staged, null);
    assert.equal(fetched.length, 4);
  } finally { watch.stop(); }
});

test('boot surface hint stays local to this browser and never travels in backups', () => {
  assert.equal(BOOT_SURFACE_KEY, 'hlm-boot-surface');
  assert.equal(backedKey(BOOT_SURFACE_KEY), false);
});

test('watchBuild stop() cancels in-flight checks and unregisters listeners; hiding the tab halts queued prewarm downloads', async t => {
  const fetched: string[] = [];
  let releaseCheck!: () => void;
  const holdCheck = new Promise<void>(r => { releaseCheck = r; });
  t.mock.method(globalThis, 'fetch', async (url: URL | string) => {
    const s = String(url);
    if (s.endsWith('/app/')) {
      await holdCheck;
      return new Response('<script type="module" src="./assets/index-B1234567.js"></script><link rel="modulepreload" href="./assets/main-M1234567.js">');
    }
    fetched.push(s);
    return new Response('ok');
  });
  const answers: BuildAnswer[] = [];
  const tab = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]);
  const watch = watchBuild(m => answers.push(m), tab.doc, {
    prewarm: { language: () => 'en', includeFeedsWorker: () => false, settleMs: 0 },
  });
  const pending = watch.check();
  watch.stop();
  releaseCheck();
  assert.equal(await pending, null, 'in-flight check returns null once stopped');
  assert.deepEqual(answers, [], 'stopped watcher never delivers stale answer');
  assert.deepEqual(fetched, [], 'stopped watcher never starts prewarming');
  tab.send(STALE_EVENT);
  await settle();
  assert.deepEqual(answers, [], 'stale listener removed on stop()');

  // Now verify hiding the tab mid-prewarm aborts active work and does not dispatch remaining queued assets.
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>(r => { releaseFirst = r; });
  const queued: string[] = [];
  let abortedCount = 0;
  const tab2 = fakePage([`${ORIGIN}/app/assets/index-A1234567.js`]);
  t.mock.method(globalThis, 'fetch', async (url: URL | string, init?: RequestInit) => {
    const s = String(url);
    if (s.endsWith('/app/')) {
      return new Response([
        '<script type="module" src="./assets/index-C1234567.js"></script>',
        '<link rel="modulepreload" href="./assets/a-C1234567.js">',
        '<link rel="modulepreload" href="./assets/b-C1234567.js">',
        '<link rel="modulepreload" href="./assets/c-C1234567.js">',
      ].join(''));
    }
    queued.push(s);
    init?.signal?.addEventListener('abort', () => { abortedCount++; });
    await firstGate;
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Response('ok');
  });
  const watch2 = watchBuild(() => {}, tab2.doc, {
    prewarm: { language: () => 'en', includeFeedsWorker: () => false, settleMs: 0, concurrency: 1 },
  });
  try {
    await watch2.check();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(queued.length, 1, 'only first asset dispatched at concurrency 1');
    tab2.show(false);
    releaseFirst();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(abortedCount, 1, 'in-flight fetch aborted when tab became hidden');
    assert.equal(queued.length, 1, 'remaining queued assets were not dispatched after hiding');
    assert.equal(watch2.staged, null);
  } finally { watch2.stop(); }
});
