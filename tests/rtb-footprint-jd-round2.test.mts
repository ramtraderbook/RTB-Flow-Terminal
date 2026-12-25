// RTB: round-2 verifier guards for JD-A-101 cancellation, the throttled-tab queue, and honest docs/panel words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withFootprintDeadline, footprintLoadForSignals } from '../src/app/footprint/signal-load.ts';
import { ensureOwnPrints, ownPrintsFor, rememberPrintsHub } from '../src/app/footprint/signals/print-windows.ts';
import { FootprintAlerts, type FootprintAlertOut } from '../src/app/footprint/signals/alerts.ts';
import { footprintAlertsTick } from '../src/app/footprint/signal-tick.ts';
import { initialState } from '../src/app/store.ts';
import { TIMEFRAMES } from '../src/app/hub.ts';
import type { Print } from '../src/app/prints.ts';
import type { FootprintLoad } from '../src/app/panes/footprint.ts';
import type { FootprintResponse } from '../src/app/source.ts';

const M = 60_000, T = 1_800_000_000_000, ID = 'binance:BTCUSDT:perp';
const flush = async (n = 10): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };

test('JD-A-101: one hour of timed-out loads: signals abort, probes stay bounded and a late answer does nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  let calls = 0, outstanding = 0, maxOutstanding = 0;
  const signals: AbortSignal[] = [];
  let lateResolve: ((body: FootprintResponse) => void) | null = null;
  const load: FootprintLoad = (_inst, _tf, _from, _to, _step, _cuts, _budget, _venues, _sums, _priority, signal) => {
    calls++; outstanding++; maxOutstanding = Math.max(maxOutstanding, outstanding);
    if (signal) signals.push(signal);
    return new Promise<FootprintResponse>(ok => { if (calls === 1) lateResolve = ok; }).then(body => {
      outstanding = Math.max(0, outstanding - 1);
      return body;
    });
  };
  const wrapped = withFootprintDeadline(load);
  for (let s = 0; s < 3600; s++) {
    const p = wrapped('x', '1m', 0, 1, 10, [], 5000, false, false);
    p.catch(() => {});
    t.mock.timers.tick(1000);
    await Promise.resolve();
  }
  t.mock.timers.tick(70_000); await flush();
  assert.ok(calls >= 1 && calls <= 45, `uncancellable probes stay bounded over an hour (asked ${calls})`);
  assert.ok(maxOutstanding <= calls, `at most one abandoned probe per slot (${maxOutstanding})`);
  assert.ok(signals.length > 0 && signals.every(sig => sig.aborted), 'every timed-out request had its signal aborted');
  assert.ok(lateResolve, 'first request exists');
  const beforeLate = outstanding;
  (lateResolve as unknown as (body: FootprintResponse) => void)({ step: 10, fine: 1, bars: [] });
  await flush();
  assert.equal(outstanding, beforeLate - 1, 'the late answer settles only the old promise, never a rejected wrapper');
});

test('JD-A-101: a cancelling load frees outstanding at once and backs off before asking again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  let calls = 0;
  const signals: AbortSignal[] = [];
  const load: FootprintLoad = (_i, _t, _f, _to, _s, _c, _b, _v, _su, _p, signal) => {
    calls++; if (signal) signals.push(signal);
    return new Promise<FootprintResponse>((_ok, bad) => signal?.addEventListener('abort', () => bad(new Error('aborted'))));
  };
  const wrapped = withFootprintDeadline(load);
  for (let s = 0; s < 3600; s++) {
    wrapped('x', '1m', 0, 1, 10, [], 5000, false, false).catch(() => {});
    t.mock.timers.tick(1000);
    await Promise.resolve();
  }
  t.mock.timers.tick(25_000);
  await flush();
  assert.ok(signals.length > 0 && signals.every(s => s.aborted));
  assert.ok(calls <= 90, `backoff kept the hourly requests bounded (${calls})`);
});

test('JD-A-101: our server load passes the AbortSignal to getFootprint/fetch and aborts it on timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => t.mock.timers.reset());
  const realFetch = globalThis.fetch;
  let seen: AbortSignal | undefined;
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    seen = init?.signal ?? undefined;
    return new Promise((_ok, bad) => { init?.signal?.addEventListener('abort', () => bad(new Error('aborted'))); });
  }) as typeof fetch;
  try {
    const hub = { source: { kind: 'server', bootstrap: () => ({}) }, footprint: async () => { throw new Error('hub call must not be used'); } };
    const wrapped = withFootprintDeadline(footprintLoadForSignals(hub as never));
    const p = wrapped('x', '1m', 0, 1, 10, [], 5000, false, false);
    p.catch(() => {});
    t.mock.timers.tick(60_000);
    await flush();
    assert.ok(seen, 'getFootprint received the signal');
    assert.equal(seen!.aborted, true, 'fetch signal aborted at the deadline');
  } finally { globalThis.fetch = realFetch; }
});

test('JD-A-101: the alert print loader aborts timed-out requests, caps unsettled at two and drops a late answer', async () => {
  const realNow = Date.now;
  let now = T;
  Date.now = () => now;
  try {
    const signals: AbortSignal[] = [];
    let outstanding = 0, maxOutstanding = 0;
    const resolvers: ((rows: { prints: Print[]; floor: number; final: boolean }) => void)[] = [];
    const source = {
      printsOf: (_from: number, _to: number, _min: number, _only: unknown, signal?: AbortSignal) => {
        outstanding++; maxOutstanding = Math.max(maxOutstanding, outstanding);
        if (signal) signals.push(signal);
        return new Promise<{ prints: Print[]; floor: number; final: boolean }>(ok => { resolvers.push(ok as never); signal?.addEventListener('abort', () => { outstanding = Math.max(0, outstanding - 1); }); });
      },
    };
    const hub = { prints: { items: [] as Print[], version: 1 }, source, sourceNow: () => now };
    rememberPrintsHub(hub as never);
    for (let s = 0; s < 3600; s++) {
      now = T + s * 1000;
      ensureOwnPrints(hub.prints, T, T + 60_000, 25_000, [ID], 5_000_000);
    }
    assert.ok(maxOutstanding <= 2, `at most two print requests outstanding (${maxOutstanding})`);
    assert.ok(signals.length > 0 && signals.every(s => s.aborted), 'timed-out print requests aborted their signal');
    resolvers[0]?.({ prints: [{ t: T + 1, id: ID, side: 'buy', price: 48_000, usd: 6e6 }], floor: 25_000, final: true });
    await flush();
    assert.equal(ownPrintsFor(hub.prints, T, T + 60_000, 25_000, [ID]), undefined, 'late answer dropped');
  } finally { Date.now = realNow; }
});

function rigFuzz(tf: '1m' | '5m' | '15m' | '1h', seed: number) {
  const ms = TIMEFRAMES[tf]!;
  const state = initialState();
  state.timeframe = tf; state.mark.price = 48_000; state.marketId = ID;
  state.markets = [{ instrumentId: ID, venue: 'binance', marketType: 'perpetual' }];
  state.sounds.panels.footprint = { ...state.sounds.panels.footprint, orders: true };
  let clock = T;
  const book = { items: [] as Print[], version: 1 };
  let rngState = seed >>> 0;
  const rnd = (): number => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 0x1_0000_0000; };
  type Event = { at: number; order: number; run: () => void };
  const events: Event[] = [];
  const later = (run: () => void): void => {
    const at = clock + Math.floor(rnd() * 15_001);
    events.push({ at, order: rnd(), run });
    events.sort((a, b) => a.at - b.at || a.order - b.order);
  };
  const barsOf = (from: number, to: number, step: number): FootprintResponse => ({
    from, step, fine: 1,
    bars: Array.from({ length: Math.max(0, (to - from) / ms) }, (_, i) => ({
      t: from + i * ms, minutes: ms / M, rows: [[48_000, 6e6, 0]], buyUsd: 6e6, sellUsd: 0,
    })),
  });
  const printsOf = (from: number, to: number): Print[] =>
    from + 1 >= T && from + 1 < to ? [{ t: from + 1, id: ID, side: 'buy', price: 48_000, usd: 6e6 }] : [];
  const source = {
    printsOf: undefined,
    prints: (from: number, to: number) => new Promise<Print[]>(ok => later(() => ok(printsOf(from, to)))),
  };
  const load: FootprintLoad = (_inst, _tf, from, to, step, _cuts, budget) => {
    if (budget === 0) return Promise.resolve({ step, fine: 1, bars: [] });
    return new Promise<FootprintResponse>(ok => later(() => ok(barsOf(from, to, step))));
  };
  const fired: FootprintAlertOut[] = [];
  const engine = new FootprintAlerts({
    state: () => state, startedAt: T, coin: () => 'BTC', markets: () => [ID], rowStep: () => 10,
    load, hub: { prints: book, source, sourceNow: () => clock } as never,
    prints: { book: () => book, revision: () => 1, printsFrom: () => 25_000, printsWithin: () => 25_000 },
    sourceNow: () => clock, fire: a => { fired.push(a); },
  });
  return { engine, clock: () => clock, setClock: (v: number) => { clock = v; }, events, rnd, fired, ms };
}

test('B104 fuzz: throttled 1-89 s gaps and answers 0-15 s late in any order alert every eligible candle once, none twice, none from sleep or before opening', async () => {
  for (const tf of ['1m', '5m', '15m', '1h'] as const) {
    for (const seed of [0x1234, 0x9e3779b9]) {
      const w = rigFuzz(tf, seed);
      const host = { footprint: w.engine };
      const openedAt = T;
      const pendingExpected = new Set<number>();
      const firedKeys = new Set<string>();
      let lastTickSource: number | null = null;
      let lastTickTime: number | null = null;
      let afterSleep = false;
      const checkFired = (): void => {
        for (const a of w.fired) {
          if (firedKeys.has(a.key)) continue;
          firedKeys.add(a.key);
          const t = Number(a.key.split('|').at(-1));
          assert.ok(pendingExpected.has(t), `${tf} seed ${seed}: unexpected alert for ${t}`);
          pendingExpected.delete(t);
        }
      };
      const modelTick = (time: number, gap: number): void => {
        const slept = gap > 90_000;
        if (slept) {
          for (const t of [...pendingExpected]) if (!w.fired.some(a => Number(a.key.split('|').at(-1)) === t)) pendingExpected.delete(t);
          lastTickSource = time;
          lastTickTime = time;
          afterSleep = true;
        }
        const effectiveGap = slept ? 0 : lastTickTime === null ? 0 : time - lastTickTime;
        const prev = afterSleep ? time : lastTickSource;
        const maxAge = 30_000 + effectiveGap;
        const latest = Math.floor((time - w.ms - 120_000) / w.ms) * w.ms;
        if (Number.isFinite(latest)) {
          for (let t = latest, count = 0; count < 3; t -= w.ms) {
            const settleAt = t + w.ms + 120_000, age = time - settleAt;
            if (age < 0) break;
            const atWake = afterSleep && settleAt === time;
            const sincePrev = prev === null ? age <= 30_000 : settleAt > prev || atWake;
            if (!sincePrev) break;
            if (age > maxAge && !atWake) break;
            if (t + w.ms <= openedAt) break;
            pendingExpected.add(t);
            count++;
            if (atWake || (prev !== null && settleAt <= prev)) break;
            if (prev === null && age > 30_000) break;
          }
        }
        afterSleep = false;
        lastTickSource = time;
        lastTickTime = time;
      };
      const resolveDue = async (until: number): Promise<void> => {
        while (w.events.length && w.events[0]!.at <= until) {
          const ev = w.events.shift()!;
          w.setClock(ev.at);
          ev.run();
          await flush();
          checkFired();
        }
      };
      for (let step = 0; step < 800; step++) {
        const sleep = w.rnd() < 0.02;
        const gap = sleep ? 91_000 + Math.floor(w.rnd() * 60_000) : 1000 + Math.floor(w.rnd() * 89_000);
        const target = w.clock() + gap;
        await resolveDue(target);
        w.setClock(target);
        footprintAlertsTick(host, target);
        await flush();
        checkFired();
        modelTick(target, lastTickTime === null ? 0 : target - lastTickTime);
        await resolveDue(target);
        checkFired();
      }
      while (w.events.length) await resolveDue(w.events[0]!.at + 1);
      checkFired();
      assert.equal(pendingExpected.size, 0, `${tf} seed ${seed}: every eligible candle alerted (missing ${[...pendingExpected].slice(0, 5).join(',')})`);
      assert.equal(firedKeys.size, w.fired.length, `${tf} seed ${seed}: no alert fired twice`);
    }
  }
});

test('docs and panel say the 90 s threshold is a heuristic and phone/suspended tabs may miss alerts', () => {
  const panel = fs.readFileSync('src/app/footprint/signal-alert-panel.ts', 'utf8');
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  const docs = fs.readFileSync('docs/rtb/footprint-signals.md', 'utf8') + '\n' + fs.readFileSync('docs/rtb/footprint-signals-ui.md', 'utf8');
  for (const [name, text] of [['panel', panel], ['guide', guide], ['docs', docs]] as const) {
    assert.match(text, /heuristic/i, `${name}: says heuristic`);
    assert.match(text, /pocket|suspended/i, `${name}: says phone in pocket or suspended tab`);
  }
});
