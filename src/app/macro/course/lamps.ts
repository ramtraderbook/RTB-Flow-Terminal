/**
 * The page's lamps on the course's days, as its own indicators light them (catalog.ts, bar.ts `lampOf`): which say "low", and how many. Working them out takes
 * every on-chain series the page has, so they are written down here; tests/macro-course.test.mts lights them anew from the page's files and fails when one differs.
 */

/** The 28 that say "low" on 5 December 2026, each with the price at which it would go out if the price of that day were another and nothing else; null: at no price. */
export const LAMPS: readonly (readonly [id: string, out: number | null])[] = [
  ['mvrv', 43343],
  ['nupl', 43345],
  ['delta', 44428],
  ['mvrvz', 44972],
  ['sma200d', 45442],
  ['mayer', 45442],
  ['sthcost', 48837],
  ['sth', 49051],
  ['bmsb', 49932],
  ['ma2y', 51266],
  ['vaulted', 52318],
  ['terminal', 52708],
  ['cointime', 53161],
  ['median', 58494],
  ['rsiw', 59980],
  ['lossshare', 61407],
  ['rsim', 63301],
  ['sma200w', 63969],
  ['cvdd', 67023],
  ['ahr999', 68238],
  ['reserve', 69185],
  ['floors', 69911],
  ['power', 78875],
  ['s2f', 79340],
  ['rainbow', 89275],
  ['sopr', null],
  ['sthsopr', null],
  ['taken', null],
];
/** Those still lit at a price. */
export const litAt = (price: number): string[] => LAMPS.filter(([, out]) => out === null || out > price).map(q => q[0]);
/** The day before. */
export const BEFORE: readonly string[] = ['sma200w', 'sma200d', 'mayer', 'bmsb', 'ma2y', 'rsiw', 'rsim', 'median', 'sthcost', 'vaulted', 'cointime', 'cvdd', 'terminal', 'lossshare', 'sth', 'sopr', 'sthsopr', 'taken', 'reserve', 'power', 'floors', 'rainbow', 's2f', 'ahr999'];
/** 15 December 2018: those that were older than Bitcoin or published by then, those whose date nobody found, and those published later. */
export const LOW_2018 = {
  known: ['sma200w', 'sma200d', 'mayer', 'rsiw', 'rsim', 'pace', 'realized', 'mvrv', 'mvrvz'],
  undated: ['bmsb', 'ma2y', 'median', 'delta', 'lossshare'],
  later: ['golden', 'sthcost', 'lthcost', 'tmm', 'vaulted', 'cointime', 'balanced', 'cvdd', 'terminal', 'nupl', 'sth', 'lthmvrv', 'aviv', 'sopr', 'lthsopr', 'puell', 'ahr999'],
} as const;
/** How many say "low" on some other days, and how many say "high" on the five highs. */
export const LOWS_LIT = { '2014-10-04': 11, '2014-11-02': 9, '2018-11-24': 21, '2020-03-15': 11, '2026-11-30': 12, '2026-12-04': 24 } as const;
export const HIGHS_LIT = { '2013-12-04': 17, '2017-12-16': 18, '2021-04-13': 6, '2021-11-08': 3, '2025-10-06': 2 } as const;
