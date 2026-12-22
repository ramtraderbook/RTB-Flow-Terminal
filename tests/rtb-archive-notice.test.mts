import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { archiveNotice, withArchiveNotice } from '../src/rtb/archive/notice.ts';
import { archiveCoverage, archiveManifestArrived, registerLocalArchive, watchArchiveNotice } from '../src/rtb/archive/notice-coverage.ts';
import type { AppState } from '../src/app/store.ts';
import { publishArchive, writeDaily } from '../src/rtb/archive/publish.mts';

const DAY = 86_400_000, from = Date.UTC(2026, 0, 2), to = from + DAY;
const id = 'other:BTCUSD', step = 37.5;
const books = [{ id, step, provenance: ['Example Provider'], imported: true }];
const manifest = { steps: { [id]: 5 }, archive: { from, to: to + DAY, coverage: [
  { from, to, books }, { from: to, to: to + DAY, books: [{ id, step: 5, provenance: ['Native'], imported: false }] },
] } };
const coverage = () => archiveCoverage(manifest);
const view = { t0: from, t1: to + DAY };
const english = 'Before Jan 3: only other:BTCUSD, $37.5 bins.';

test('notice describes the selected imported book and uses its historical step, not the latest step', () => {
  assert.equal(archiveNotice(coverage(), view, { ids: [id], lang: 'en' }), english);
  assert.equal(archiveNotice(coverage(), view, { ids: [id, 'spot:X'], lang: 'es', label: () => 'Otro perp' }),
    'Antes del 3 ene: solo Otro perp, tramos de $37,5.');
});

test('notice gives applicable guidance when no archived book is selected', () => {
  assert.equal(archiveNotice(coverage(), view, { ids: ['spot:X'], lang: 'es', scopeControls: { both: 'Ambos', perp: 'Perp' } }),
    'Antes del 3 ene: solo other:BTCUSD, tramos de $37,5. Elegí Ambos o Perp para verlo.');
  assert.equal(archiveNotice(coverage(), view, { ids: [], lang: 'en' }), `${english} Select an archived book to see it.`);
});

test('notice is absent outside imported coverage, for an unframed view, or with a legacy manifest', () => {
  for (const range of [{ t0: to, t1: to + DAY }, { t0: from - DAY, t1: from }, { t0: 0, t1: 0 }]) {
    assert.equal(archiveNotice(coverage(), range, { ids: [], lang: 'en' }), null);
  }
  assert.deepEqual(archiveCoverage({ steps: manifest.steps, archive: { from, to } }), []);
  assert.deepEqual(archiveCoverage({ archive: { from, to, coverage: [{ from, to, books: [{ ...books[0], step: -1 }] }] } }), []);
});

test('an unsupported language falls back to English', () => {
  assert.equal(archiveNotice(coverage(), view, { ids: [id], lang: 'unknown' }), english);
});

test('legend wraps within its room and picks up source, range, filter and manifest changes', () => {
  const local = {}, hosted = {}, healer = registerLocalArchive(local, {});
  let redraws = 0;
  watchArchiveNotice(local, () => { redraws++; });
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels'> = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: from, books: [] },
  };
  const measure = (text: string) => text.length * 6;
  const original = { lines: ['Depth recorded from Jan 2'], width: 162 };
  const row = (source: object, range = view, ids = [id]) =>
    withArchiveNotice(source, reading, range, () => ids, measure, 180, () => undefined, original);
  assert.equal(row(local), original);
  archiveManifestArrived(healer, manifest);
  assert.equal(redraws, 1);
  assert.equal(row(hosted), original);
  const wrapped = row(local)!;
  assert.equal(wrapped.lines[0], original.lines[0]);
  assert.equal(wrapped.lines.slice(1).join(' '), english);
  assert.ok(wrapped.width <= 180);
  assert.match(row(local, view, [])!.lines.join(' '), /Select an archived book/);
  assert.equal(row(local, { t0: to, t1: to + DAY }), original);
  archiveManifestArrived(healer, manifest);
  assert.equal(redraws, 1);
  archiveManifestArrived(healer, {});
  assert.equal(redraws, 2);
  assert.equal(row(local), original);
});

test('the local depth archive notice stays off the Liquidation levels layer', () => {
  const local = {}, healer = registerLocalArchive(local, {});
  archiveManifestArrived(healer, manifest);
  const reading: Pick<AppState, 'scope' | 'heatmapSource' | 'disabledVenues' | 'markets' | 'levels' | 'layer'> = {
    scope: 'all', heatmapSource: 'aggregated', disabledVenues: [], markets: [], levels: { asOf: from, books: [] }, layer: 'liquidation',
  };
  const measure = (text: string) => text.length * 6;
  const original = { lines: ['Levels recorded from Jan 2'], width: 180 };
  assert.equal(withArchiveNotice(local, reading, view, () => [id], measure, 180, () => undefined, original), original);
  assert.equal(withArchiveNotice(local, reading, view, () => [id], measure, 180, () => undefined, null), null);
});

test('republishing unchanged legacy inputs adds dated coverage without rewriting tiles', t => {
  const root = mkdtempSync(join(tmpdir(), 'rtb-notice-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const row = (t: number, grid: number) => ({ inst: id, step: grid, column: {
    t, n: 1, bins: Int32Array.of(10), bid: Float32Array.of(1000), ask: Float32Array.of(0),
  } });
  writeDaily(root, from, 'flow', [row(from, step)]);
  writeDaily(root, to, 'terminal', [row(to, 5)]);
  const prior = publishArchive(root)!;
  const legacy = createHash('sha256').update(`rtb-archive-v2\n${prior.inputs.join('\n')}`).digest('hex');
  const snapshot = (gen: string) => join(root, 'snapshots', gen);
  if (legacy !== prior.generation) renameSync(snapshot(prior.generation), snapshot(legacy));
  const readManifest = (gen: string) => JSON.parse(readFileSync(join(snapshot(gen), 'btc', 'latest.json'), 'utf8'));
  const old = readManifest(legacy);
  delete old.archive.coverage;
  writeFileSync(join(snapshot(legacy), 'btc', 'latest.json'), JSON.stringify(old));
  writeFileSync(join(root, 'current.json'), JSON.stringify({ ...prior, generation: legacy }));
  const head = (gen: string) => join(snapshot(gen), 'btc', 't', '2', 'head.bin');
  const next = publishArchive(root)!;
  assert.notEqual(next.generation, legacy);
  assert.equal(statSync(head(next.generation)).ino, statSync(head(legacy)).ino);
  const actual = archiveCoverage(readManifest(next.generation));
  assert.deepEqual(actual.map(span => [span.from, span.to, span.books.map(b => [b.id, b.step, b.imported])]),
    [[from, to, [[id, step, true]]], [to, to + DAY, [[id, 5, false]]]]);
  assert.ok(actual.every(span => span.books.every(book => book.provenance.length > 0)));
  assert.deepEqual(publishArchive(root), next);
});
