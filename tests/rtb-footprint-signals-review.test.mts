import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Bar, Row } from '../src/app/footprint/types.ts';
import { readFootprint, FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { signalSwitches, signalMinOrderUsd, signalReserve } from '../src/app/footprint/signal-settings.ts';
import { signalLegendItems } from '../src/app/footprint/signal-panel.ts';
import { exhaustionOf } from '../src/app/footprint/signals/exhaustion.ts';
import { unusualOf, UNUSUAL_DEFAULTS } from '../src/app/footprint/signals/unusual.ts';
import { bigOrdersOf, type BigOrderLike } from '../src/app/footprint/signals/big-orders.ts';
import { SignalsCache } from '../src/app/footprint/signals/cache.ts';
import { signalFineStep } from '../src/app/footprint/signal-fine.ts';
import { signalRowLines } from '../src/app/footprint/signal-hover.ts';
import type { SignalsFrame } from '../src/app/footprint/signal-view.ts';

const M1 = 60_000, M5 = 5 * M1, M15 = 15 * M1, H1 = 60 * M1, SETTLE = 2 * M1;
const T = Date.UTC(2026, 11, 20, 12);
const bar = (rows: Row[], t = T, minutes: number | null = 1): Bar => ({ t, rows, buyUsd: 0, sellUsd: 0, ...(minutes === null ? {} : { minutes }) });
const ctx = (tfMs = M5, now = T + tfMs + SETTLE, step = 1) => ({ step, tfMs, now, sourceNow: now });

test('review 1: unfinished auction is gone from settings, switches, legend, panel, guide and all packs', () => {
  const read = readFootprint({ signalAuction: true }) as unknown as Record<string, unknown>;
  assert.equal('signalAuction' in read, false);
  assert.equal('signalAuction' in FOOTPRINT_DEFAULTS, false);
  const sw = signalSwitches({ signalAuction: true } as never) as unknown as Record<string, unknown>;
  assert.equal('auction' in sw, false);
  assert.equal(signalReserve({ signalAuction: true } as never), 0);
  assert.equal(signalLegendItems().some(item => (item.key as string) === 'auction'), false);
  for (const file of ['src/app/footprint/panel.ts', 'src/app/footprint/signal-panel.ts', 'src/app/footprint/signal-hover.ts', 'src/app/footprint/signal-draw.ts', 'src/app/footprint/signal-settings.ts', 'src/app/footprint/signal-geometry.ts']) {
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(!/unfinished|auction|subasta/i.test(src), `${file} still names unfinished auction`);
  }
  for (const code of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.equal('Unfinished auction' in pack, false, `${code} page pack has auction key`);
    assert.ok(!Object.values(pack).some(v => /subasta sin terminar|unfinished auction|asta non terminata|ench[eè]re non terminée|unvollendete auktion|未完了のオークション|미완료 경매|leilão inacabado|незавершённый аукцион|bitmemiş müzayede|незавершений аукціон|未完成拍卖/i.test(v)), `${code} page pack mentions auction`);
    const guide = JSON.parse(fs.readFileSync(`src/rtb/guide/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    assert.ok(!Object.values(guide).some(v => /subasta sin terminar|unfinished auction|asta non terminata|ench[eè]re non terminée|unvollendete auktion|未完了のオークション|미완료 경매|leilão inacabado|незавершённый аукцион|bitmemiş müzayede|незавершений аукціон|未完成拍卖/i.test(v)), `${code} guide pack mentions auction`);
  }
  const guide = fs.readFileSync('src/rtb/guide/sections.ts', 'utf8');
  assert.ok(!/unfinished auction/i.test(guide));
});

test('review 2: exhaustion equal price bands judge a 21-row and a 26-row candle alike, one-row not judged, and range hover says too small', () => {
  const profile = (u: number): number => u < 0.03 ? 1 : u < 0.08 ? 5 : u < 0.13 ? 20 : 1;
  const make = (n: number): Bar => {
    const rows: Row[] = [];
    for (let i = 0; i < n; i++) rows.push([100 + i * (24 / (n - 1)), profile((n - 1 - i) / (n - 1)), 0]);
    return bar(rows, T, 5);
  };
  const a = exhaustionOf(make(21), ctx(M5, T + M5 + SETTLE, 24 / 20), {});
  const b = exhaustionOf(make(26), ctx(M5, T + M5 + SETTLE, 24 / 25), {});
  assert.equal(a.judged, true, '21 rows judged');
  assert.equal(b.judged, true, '26 rows judged');
  assert.equal(!!a.high, !!b.high, '21 and 26 rows judge the same run'); assert.equal(!!a.high, true, 'this profile is a shrinking run in both');
  const one = exhaustionOf(bar([[100, 100, 100]], T, 1), ctx(M1, T + M1 + SETTLE, 1), {});
  assert.equal(one.judged, false);
  assert.equal(one.high, null);
  const noRange = exhaustionOf(bar([[100, 100, 100], [101, 0, 0]], T, 1), ctx(M1, T + M1 + SETTLE, 1), {});
  assert.equal(noRange.judged, false);
  assert.equal(noRange.high, null);
  const frame = { active: true, exhaustion: new Map([[T, noRange]]), unusual: new Map(), orders: new Map(), coverage: new Map(), unjudged: new Map([[T, ['range']]]), fineStep: 1, path: null } as unknown as SignalsFrame;
  const lines = signalRowLines(frame, T, 1, 100, { signalExhaustion: true });
  const note = lines.find(l => l.label === 'Not judged');
  assert.ok(note && /range too small to judge/i.test(note.text ?? ''), `hover says range too small: ${note?.text}`);
  const es = JSON.parse(fs.readFileSync('src/rtb/i18n/es.json', 'utf8')) as Record<string, string>;
  assert.equal(es['Range too small to judge'], 'rango demasiado chico para juzgar');
});

test('review 3: fine step scales with coin price like the grid ($1 1m, $2 5m and 15m, $5 1h for BTC)', () => {
  assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(M1, 0.25, 48_000), 1);
  assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(M5, 0.25, 48_000), 2);
  assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(M15, 0.25, 48_000), 2);
  assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(H1, 0.25, 48_000), 5);
  for (const [tf, want] of [[M1, 0.05], [M5, 0.1], [M15, 0.1], [H1, 0.25]] as const) {
    assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(tf, 0.025, 3_000), want);
  }
  assert.equal((signalFineStep as unknown as (tfMs: number, fine: number, price?: number) => number)(M15, 0.25, 0), 2, 'unknown price falls back to the recorded fine coin scale');
});

test('review 4: large orders cut at ctx.now only in replay; live cache does no work on a clock tick behind prints', () => {
  const prints: BigOrderLike[] = [
    { t: T + 1_000, side: 'buy', price: 105, usd: 100_000 },
    { t: T + 3_000, side: 'sell', price: 110, usd: 200_000 },
  ];
  const live = bigOrdersOf(prints, bar([], T, 5), ctx(M5, T + 500), { cut: false });
  assert.equal(live.rows.length, 2, 'live page clock behind prints never hides live orders');
  const replay = bigOrdersOf(prints, bar([], T, 5), { ...ctx(M5, T + 1_500), replay: true } as never, { cut: false });
  assert.equal(replay.rows.length, 1, 'replay still cuts at its clock');
  const data = { version: 1, step: 1, bars: new Map([[T, bar([], T, 5)]]) };
  const cache = new SignalsCache();
  const c1 = { step: 1, tfMs: M5, now: T + 500, sourceNow: T + 500 };
  const first = cache.bigOrders(data, prints, 1, c1, { cut: false });
  assert.equal(first.get(T)?.rows.length, 2);
  const work = cache.computations;
  const c2 = { ...c1, now: T + 1_500 };
  const second = cache.bigOrders(data, prints, 1, c2, { cut: false });
  assert.equal(cache.computations, work, 'idle live clock tick recomputes nothing');
  assert.equal(second.get(T), first.get(T));
  const replayMap = cache.bigOrders(data, prints, 1, { ...c1, now: T + 1_500, replay: true } as never, { cut: false });
  assert.equal(replayMap.get(T)?.rows.length, 1);
});

test('review 5: unusual cells keep at most the strongest three per candle', () => {
  const vols = [10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20];
  const prev = vols.map((v, i) => bar([[100, v, 0], [101, 20, 0]], T - (vols.length - i) * M1, 1));
  const current = bar([[100, 9_000, 0], [101, 8_000, 0], [102, 7_000, 0], [103, 6_000, 0], [104, 5_000, 0]], T, 1);
  const got = unusualOf(current, prev, ctx(M1, T + M1 + SETTLE), { length: 12, mult: 2 });
  assert.ok(got);
  assert.equal(got.cells.length, 3, 'at most 3 strongest cells');
  assert.deepEqual(got.cells.map(c => c.low), [100, 101, 102], 'top three volumes kept, ordered by price');
  assert.equal((UNUSUAL_DEFAULTS as unknown as { maxCells?: number }).maxCells, 3);
  const two = unusualOf(current, prev, ctx(M1, T + M1 + SETTLE), { length: 12, mult: 2, maxCells: 2 });
  assert.deepEqual(two?.cells.map(c => c.low), [100, 101]);
});

test('review 6: default large-order size from live data keeps marks near 10-15% of drawn rows and the panel says so', () => {
  assert.equal(signalMinOrderUsd({}), 1_500_000);
  assert.equal(signalMinOrderUsd({ signalMinOrderUsd: 25_000 }), 25_000);
  const panel = fs.readFileSync('src/app/footprint/signal-panel.ts', 'utf8');
  assert.ok(/1\.5|por defecto|default/i.test(panel));
  const es = JSON.parse(fs.readFileSync('src/rtb/i18n/es.json', 'utf8')) as Record<string, string>;
  const noteKey = Object.keys(es).find(k => k.startsWith('Default $1.5M'));
  assert.ok(noteKey, 'a translated panel note explains the default size');
});
