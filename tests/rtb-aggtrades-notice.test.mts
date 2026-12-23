import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGGTRADES_PROVENANCE } from '../src/rtb/archive/aggtrades-import.mts';
import { archiveNotice } from '../src/rtb/archive/notice.ts';
import { orderflowArchiveCoverage, orderflowArchiveNotice } from '../src/rtb/archive/notice-coverage.ts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';

const DAY = 86_400_000, D10 = Date.UTC(2026, 11, 10);
const days = Array.from({ length: 5 }, (_, i) => {
  const day = emptyOrderDay(D10 + i * DAY, `${AGGTRADES_PROVENANCE} + CryptoHFT via RTB Flow Data (liquidations)`);
  day.footprint.push({ inst: 'binance:BTCUSDT', t: day.day, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  return day;
});

test('order-flow archive coverage and notice say reconstructed days are Binance perpetual only', () => {
  const coverage = orderflowArchiveCoverage(days);
  assert.equal(coverage.length, 1);
  assert.deepEqual([coverage[0]!.from, coverage[0]!.to, coverage[0]!.perpOnly, coverage[0]!.markets], [D10, D10 + 5 * DAY, true, ['binance:BTCUSDT']]);
  assert.ok(coverage[0]!.provenance.includes(AGGTRADES_PROVENANCE));
  const notice = orderflowArchiveNotice(coverage, { t0: D10, t1: D10 + 5 * DAY }, { lang: 'en' });
  assert.ok(notice && /Dec 10.*14/.test(notice), String(notice));
  assert.match(notice!, /Binance perpetual only/i);
  assert.match(notice!, /RTB Flow Data aggTrades/);
  assert.equal(orderflowArchiveNotice(coverage, { t0: D10, t1: D10 + 5 * DAY }, { lang: 'es' }), '10–14 dic: solo perpetuo de Binance, RTB Flow Data aggTrades.');
  assert.equal(orderflowArchiveNotice(coverage, { t0: 0, t1: 0 }, { lang: 'en' }), null);
  assert.equal(orderflowArchiveNotice(coverage, { t0: D10 + 5 * DAY, t1: D10 + 6 * DAY }, { lang: 'en' }), null);
  const terminal = emptyOrderDay(D10, 'Terminal verified nightly backup');
  terminal.footprint.push({ inst: 'binance:BTCUSDT', t: D10, step: 0.25, bins: [[1, 1, 0, 1, 0]], stats: null });
  assert.equal(orderflowArchiveCoverage([terminal])[0]?.perpOnly, false);
  assert.equal(orderflowArchiveNotice(orderflowArchiveCoverage([terminal]), { t0: D10, t1: D10 + DAY }, { lang: 'en' }), null);
  // Existing depth archive notice behavior stays unchanged.
  assert.equal(archiveNotice([], { t0: 0, t1: 1 }, { ids: [], lang: 'en' }), null);
});
