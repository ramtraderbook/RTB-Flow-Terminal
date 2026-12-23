import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AGGTRADES_PROVENANCE } from '../src/rtb/archive/aggtrades-import.mts';
import { archiveNotice, withArchiveNotice } from '../src/rtb/archive/notice.ts';
import {
  orderflowArchiveCoverage, orderflowArchiveManifestArrived, orderflowArchiveNotice, orderflowManifestCoverage,
  registerLocalArchive, registerOrderflowArchive, watchArchiveNotice,
} from '../src/rtb/archive/notice-coverage.ts';
import { readOrderflowManifestCoverage } from '../src/rtb/archive/orderflow-manifest.mts';
import { attachLocalOrderflow } from '../src/app/archive/local-orderflow.ts';
import type { DataSource } from '../src/app/source.ts';
import type { AppState } from '../src/app/store.ts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { publishOrderflow, writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import { createLocalServer } from '../src/server/http.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { HistoryStore } from '../src/server/history.mts';

const DAY = 86_400_000, D10 = Date.UTC(2026, 11, 10);
const days = Array.from({ length: 5 }, (_, i) => {
  const day = emptyOrderDay(D10 + i * DAY, `${AGGTRADES_PROVENANCE} + CryptoHFT via RTB Flow Data (liquidations)`);
  day.footprint.push({ inst: 'binance:BTCUSDT', t: day.day, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  return day;
});
const range = { t0: D10, t1: D10 + 5 * DAY };
const measure = (text: string): number => text.length * 6;
const original = { lines: ['Depth recorded from Jan 2'], width: 162 };

test('order-flow archive coverage and notice say reconstructed days are Binance perpetual only', () => {
  const coverage = orderflowArchiveCoverage(days);
  assert.equal(coverage.length, 1);
  assert.deepEqual([coverage[0]!.from, coverage[0]!.to, coverage[0]!.perpOnly, coverage[0]!.markets], [D10, D10 + 5 * DAY, true, ['binance:BTCUSDT']]);
  assert.ok(coverage[0]!.provenance.includes(AGGTRADES_PROVENANCE));
  const notice = orderflowArchiveNotice(coverage, range, { lang: 'en' });
  assert.ok(notice && /Dec 10.*14/.test(notice), String(notice));
  assert.match(notice!, /footprint and flow from Binance perp only/i);
  assert.equal(orderflowArchiveNotice(coverage, range, { lang: 'es' }), '10–14 dic: huella y flujo solo de Binance perpetuo');
  assert.equal(orderflowArchiveNotice(coverage, { t0: 0, t1: 0 }, { lang: 'en' }), null);
  assert.equal(orderflowArchiveNotice(coverage, { t0: D10 + 5 * DAY, t1: D10 + 6 * DAY }, { lang: 'en' }), null);
  const terminal = emptyOrderDay(D10, 'Terminal verified nightly backup');
  terminal.footprint.push({ inst: 'binance:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  assert.equal(orderflowArchiveCoverage([terminal])[0]?.perpOnly, false);
  assert.equal(orderflowArchiveNotice(orderflowArchiveCoverage([terminal]), { t0: D10, t1: D10 + DAY }, { lang: 'en' }), null);
  // Existing depth archive notice behavior stays unchanged.
  assert.equal(archiveNotice([], { t0: 0, t1: 1 }, { ids: [], lang: 'en' }), null);
});

test('order-flow manifest coverage reaches the legend lines and stays visible on the Liquidation levels layer', () => {
  const source = {}, healer = registerLocalArchive(source, {});
  registerOrderflowArchive(source);
  let redraws = 0;
  watchArchiveNotice(source, () => { redraws++; });
  const manifest = { coverage: [{ from: D10, to: D10 + 5 * DAY, markets: ['binance:BTCUSDT'], provenance: [AGGTRADES_PROVENANCE], perpOnly: true }] };
  assert.deepEqual(orderflowManifestCoverage(manifest).map(s => [s.from, s.to, s.perpOnly, s.markets]), [[D10, D10 + 5 * DAY, true, ['binance:BTCUSDT']]]);
  orderflowArchiveManifestArrived(source, manifest);
  assert.equal(redraws, 1);
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels'> & { layer?: AppState['layer'] } = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: D10, books: [] },
  };
  const row = withArchiveNotice(source, reading, range, () => ['binance:BTCUSDT'], measure, 220, () => undefined, original);
  assert.ok(row);
  assert.equal(row.lines[0], original.lines[0]);
  assert.match(row.lines.slice(1).join(' '), /Dec 10.*14.*footprint and flow from Binance perp only/i);
  assert.equal(withArchiveNotice(source, reading, { t0: D10 + 5 * DAY, t1: D10 + 6 * DAY }, () => [], measure, 220, () => undefined, original), original);
  const liquidationLayer = withArchiveNotice(source, { ...reading, layer: 'liquidation' }, range, () => ['binance:BTCUSDT'], measure, 220, () => undefined, original);
  assert.ok(liquidationLayer);
  assert.equal(liquidationLayer.lines[0], original.lines[0]);
  assert.match(liquidationLayer.lines.slice(1).join(' '), /Dec 10.*14.*footprint and flow from Binance perp only/i);
  orderflowArchiveManifestArrived(source, {});
  assert.equal(redraws, 2);
  assert.equal(withArchiveNotice(source, reading, range, () => ['binance:BTCUSDT'], measure, 220, () => undefined, original), original);
  // The healer registration also keeps its own depth coverage untouched.
  assert.ok(healer);
});

test('archive provenance read from published order-flow inputs becomes manifest coverage and legend lines', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-aggtrades-notice-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const day = emptyOrderDay(D10, `${AGGTRADES_PROVENANCE} + CryptoHFT via RTB Flow Data (liquidations)`);
  day.footprint.push({ inst: 'binance:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  writeOrderDay(root, day);
  publishOrderflow(root);
  const coverage = await readOrderflowManifestCoverage(root);
  assert.ok(coverage.some(span => span.perpOnly && span.from === D10 && span.to === D10 + DAY && span.markets.includes('binance:BTCUSDT')));
  const source = {};
  registerOrderflowArchive(source);
  orderflowArchiveManifestArrived(source, { coverage });
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels'> = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: D10, books: [] },
  };
  const row = withArchiveNotice(source, reading, { t0: D10, t1: D10 + DAY }, () => ['binance:BTCUSDT'], measure, 220, () => undefined, original);
  assert.match(row!.lines.slice(1).join(' '), /Dec 10: footprint and flow from Binance perp only/i);
});

test('a day with other venues added is not Binance-perp-only and names the instruments present', async t => {
  const day = emptyOrderDay(D10, `${AGGTRADES_PROVENANCE} + CryptoHFT via RTB Flow Data (liquidations)`);
  day.footprint.push({ inst: 'binance:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  day.footprint.push({ inst: 'bybit:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  day.flow.push({ inst: 'bybit:BTCUSDT', t: D10, seconds: Buffer.alloc(720).toString('base64') });
  const direct = orderflowArchiveCoverage([day]);
  assert.equal(direct[0]!.perpOnly, false);
  assert.deepEqual(direct[0]!.markets, ['binance:BTCUSDT', 'bybit:BTCUSDT']);
  assert.equal(orderflowArchiveNotice(direct, { t0: D10, t1: D10 + DAY }, { lang: 'en' }), null);
  const root = mkdtempSync(join(tmpdir(), 'rtb-aggtrades-notice-venues-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  day.flow.length = 0;
  writeOrderDay(root, day);
  publishOrderflow(root);
  const coverage = await readOrderflowManifestCoverage(root);
  const span = coverage.find(item => item.from === D10)!;
  assert.equal(span.perpOnly, false);
  assert.deepEqual(span.markets, ['binance:BTCUSDT', 'bybit:BTCUSDT']);
});

test('local order-flow latest.json fetch feeds the legend coverage', async () => {
  const source = { kind: 'server', footprint: async () => ({ step: 10, fine: 10, bars: [] }), prints: async () => [],
    flowMinutes: async () => ({ from: 0, to: 0, instruments: [] }) } as unknown as DataSource;
  attachLocalOrderflow(source, 'BTC', 'http://127.0.0.1:35901', '', { now: () => D10 + 30 * DAY, fetch: async url => {
    assert.match(url, /\/rtb-archive\/orderflow\/btc\/latest\.json$/);
    return Response.json({ first: D10, through: D10 + 5 * DAY, sets: { cflow: DAY }, coverage: [
      { from: D10, to: D10 + 5 * DAY, markets: ['binance:BTCUSDT'], provenance: [AGGTRADES_PROVENANCE], perpOnly: true },
    ] });
  } });
  await new Promise(resolve => setTimeout(resolve, 20));
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels'> = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: D10, books: [] },
  };
  const row = withArchiveNotice(source, reading, range, () => ['binance:BTCUSDT'], measure, 220, () => undefined, original);
  assert.match(row!.lines.join(' '), /Dec 10.*14.*footprint and flow from Binance perp only/i);
});

test('same-origin order-flow latest.json publishes provenance coverage to the app', async t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-aggtrades-notice-http-'));
  const day = emptyOrderDay(D10, AGGTRADES_PROVENANCE);
  day.footprint.push({ inst: 'binance:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  writeOrderDay(root, day);
  publishOrderflow(root);
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false, orderflowArchiveDir: root });
  t.after(() => { app.close(); rmSync(root, { recursive: true, force: true }); });
  const { port } = await app.start(0);
  const answer = await fetch(`http://127.0.0.1:${port}/rtb-archive/orderflow/btc/latest.json`);
  assert.equal(answer.status, 200);
  const manifest = await answer.json() as { coverage?: { from: number; to: number; perpOnly: boolean; markets: string[] }[] };
  assert.ok(manifest.coverage?.some(span => span.from === D10 && span.to === D10 + DAY && span.perpOnly && span.markets.includes('binance:BTCUSDT')));
});

test('order-flow notice and legend lines include every separate perp-only span the view overlaps', () => {
  const makeDay = (day: number) => {
    const value = emptyOrderDay(day, AGGTRADES_PROVENANCE);
    value.footprint.push({ inst: 'binance:BTCUSDT', t: day, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
    return value;
  };
  const coverage = orderflowArchiveCoverage([makeDay(D10), makeDay(D10 + DAY), makeDay(D10 + 3 * DAY)]);
  assert.equal(coverage.length, 2, 'a missing day separates the reconstructed spans');
  const both = orderflowArchiveNotice(coverage, { t0: D10, t1: D10 + 4 * DAY }, { lang: 'en' });
  assert.ok(both, 'notice is shown for the view');
  assert.match(both!, /Dec 10.*11/);
  assert.match(both!, /Dec 13/);
  assert.equal((both!.match(/Binance perp only/gi) ?? []).length, 1, 'the notice names the source once for all spans');
  const secondOnly = orderflowArchiveNotice(coverage, { t0: D10 + 3 * DAY, t1: D10 + 4 * DAY }, { lang: 'en' });
  assert.ok(secondOnly);
  assert.match(secondOnly!, /Dec 13/);
  assert.doesNotMatch(secondOnly!, /Dec 10/);

  const source = {};
  registerOrderflowArchive(source);
  orderflowArchiveManifestArrived(source, { coverage });
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels'> = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: D10, books: [] },
  };
  const row = withArchiveNotice(source, reading, { t0: D10, t1: D10 + 4 * DAY }, () => ['binance:BTCUSDT'], measure, 320, () => undefined, original);
  const text = row!.lines.join(' ');
  assert.match(text, /Dec 10.*11/);
  assert.match(text, /Dec 13/);
  const onlySecond = withArchiveNotice(source, reading, { t0: D10 + 3 * DAY, t1: D10 + 4 * DAY }, () => ['binance:BTCUSDT'], measure, 320, () => undefined, original);
  assert.match(onlySecond!.lines.join(' '), /Dec 13/);
  assert.doesNotMatch(onlySecond!.lines.join(' '), /Dec 10/);
});
