// RTB S4: without a membership and nothing switched on, the closed-page messages register no service worker, ask no notification
// permission and send no request to the messaging service; upstream's GET /bell on opening a member's panel stays as upstream made it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Away, type AwayDeps } from '../src/app/away/away.ts';
import type { AwayApi } from '../src/app/away/api.ts';
import type { AwayBrowser } from '../src/app/away/browser.ts';

const read = (file: string): string => fs.readFileSync(file, 'utf8');

function stand(o: { member: boolean; pass: string | null; stored?: string | null }) {
  const asked: { api: string; browser: string }[] = [];
  const touched = (api: string): void => { asked.push({ api, browser: '' }); };
  const brow = (browser: string): void => { asked.push({ api: '', browser }); };
  const api = {
    state: async () => { touched('state'); return { ok: false as const, why: 'none' as const }; },
    browser: async () => { touched('browser'); return { ok: false as const, why: 'none' as const }; },
    chat: async () => { touched('chat'); return { ok: false as const, why: 'none' as const }; },
    kinds: async () => { touched('kinds'); return { ok: false as const, why: 'none' as const }; },
    test: async () => { touched('test'); return { ok: false as const, why: 'none' as const }; },
    off: async () => { touched('off'); return false; },
  };
  const browser: AwayBrowser = {
    can: () => 'yes',
    allow: async () => { brow('allow'); return 'granted'; },
    allowed: () => false,
    address: async () => { brow('address'); return { ok: true, address: { endpoint: 'x', p256dh: 'y', auth: 'z' } }; },
    addressed: async () => { brow('addressed'); return false; },
    forget: async () => { brow('forget'); },
    listen: () => { brow('listen'); return () => {}; },
  };
  const store = new Map<string, string>();
  if (o.stored) store.set('lmf.away', o.stored);
  const deps: AwayDeps = {
    api: api as unknown as AwayApi, browser, storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } },
    member: () => o.member, pass: () => o.pass, lang: () => 'es', now: () => Date.UTC(2026, 11, 26), later: () => () => {}, hidden: () => false,
  };
  return { model: new Away(deps), asked, store };
}

test('S4: our page loads away/start only for a known membership, and away/start never registers a worker or asks permission', () => {
  const main = read('src/app/main.ts');
  assert.match(main, /if \(awayBegun \|\| !plus\(\)\.known\) return; awayBegun = true;\s*\n\s*void lazy\(\(\) => import\('\.\/away\/start\.ts'\)\)/);
  assert.match(main, /if \(plusTiers\(\)\) \{ plus\(\)\.subscribe\(beginAway\); beginAway\(\); \}/);
  const start = read('src/app/away/start.ts');
  assert.doesNotMatch(start, /serviceWorker|requestPermission|fetch\(|new Notification/, 'loading the away view makes no permission or request call');
  const browser = read('src/app/away/browser.ts');
  assert.equal((browser.match(/navigator\.serviceWorker\.register\(/g) ?? []).length, 1, 'the worker is registered in one place only');
  assert.equal((browser.match(/Notification\.requestPermission\(\)/g) ?? []).length, 1, 'permission is requested in one place only');
  const address = browser.slice(browser.indexOf('address:'), browser.indexOf('addressed:'));
  assert.ok(address.includes('serviceWorker.register'), 'registration lives in address(), called only from a switch or tend with a stored id');
  const away = read('src/app/away/away.ts');
  assert.match(away, /if \(this\.#asking\) return this\.#asking; if \(this\.deps\.pass\(\) === null/);
});

test('S4: without a membership and nothing switched on, Away makes no request, registers nothing, asks no permission and forgets nothing', async () => {
  const { model, asked, store } = stand({ member: false, pass: null });
  asked.length = 0; // browser.listen from construction is not a request or a registration
  await model.look(true);
  model.back();
  await model.tend();
  model.arm('compass');
  model.leave(false);
  await Promise.resolve();
  assert.deepEqual(asked, [], 'no API call and no browser allow/address/addressed/forget');
  assert.equal(store.size, 0, 'nothing kept');
  assert.equal(model.state, null);
});

test('S4: with a membership but no pass and nothing switched on, opening a view or leaving still makes no request', async () => {
  const { model, asked } = stand({ member: true, pass: null });
  asked.length = 0;
  await model.look(true);
  model.back();
  await model.tend();
  model.arm('argus');
  model.leave(true);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.deepEqual(asked, [], 'the pass check stops look() before any fetch; no stored address means tend() does nothing');
});

test('S4: a press to switch a kind on is the only path that asks permission and registers the worker', async () => {
  const state = { may: ['compass'] as const, ways: [], key: 'KEY', bot: null, looked: { compass: null }, skew: 0 };
  const asked: string[] = [];
  const store = new Map<string, string>();
  const api = {
    state: async () => { asked.push('state'); return { ok: true as const, value: state }; },
    browser: async () => { asked.push('browser'); return { ok: false as const, why: 'none' as const }; },
  };
  const browser: AwayBrowser = {
    can: () => 'yes', allowed: () => false,
    allow: async () => { asked.push('allow'); return 'denied'; },
    address: async () => { asked.push('address'); return { ok: false, why: 'denied' }; },
    addressed: async () => false, forget: async () => { asked.push('forget'); }, listen: () => () => {},
  };
  const model = new Away({
    api: api as unknown as AwayApi, browser, storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } },
    member: () => true, pass: () => 'PASS', lang: () => 'es', now: () => Date.UTC(2026, 11, 26), later: () => () => {}, hidden: () => false,
  });
  await model.look(true);
  assert.deepEqual(asked, ['state'], 'a panel opening asks the server for what is on (upstream), before any switch');
  asked.length = 0;
  await model.turn('browser', 'compass', true);
  assert.deepEqual(asked, ['allow'], 'only the press asks the browser permission; denied stops before registering');
  assert.equal(model.doing('browser').problem?.why, 'denied');
});
