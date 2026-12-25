import { t } from '../../i18n.ts';

/**
 * The chapters in their order, in the parts the first page gathers them under, by names that never change. What a browser has kept, what a chapter remembers
 * of another one and what an indicator's card opens all go by the name; the number a chapter is called by is its place in here and nothing else, so that
 * one can be added or moved without a word changing anywhere.
 */
export const PARTS = [
  { name: () => t('The price alone'), of: ['heat', 'line', 'pair'] },
  { name: () => t('The price on each coin'), of: ['loss', 'worst', 'worth', 'half'] },
  { name: () => t('The coins that move'), of: ['fewer', 'wall', 'old'] },
  { name: () => t('The coins being made'), of: ['cost', 'halving'] },
  { name: () => t('The pieces put together'), of: ['lamps', 'hindsight'] },
] as const satisfies readonly { name: () => string; of: readonly string[] }[];
export type ChapterId = (typeof PARTS)[number]['of'][number];
export const ORDER: readonly ChapterId[] = PARTS.flatMap(p => [...p.of]);
/** The number a chapter is called by. */
export const place = (id: ChapterId): number => ORDER.indexOf(id) + 1;
export const isChapter = (id: unknown): id is ChapterId => (ORDER as readonly unknown[]).includes(id);

/** The indicators whose idea each chapter puts to the test: their cards have a line that leads to it. */
export const IDEAS: Readonly<Record<ChapterId, readonly string[]>> = {
  heat: ['rsiw', 'rsim', 'mayer', 'sma200d'],
  line: ['sma200w', 'bmsb', 'power', 'floors', 'rainbow', 'ahr999', 'cvdd', 'balanced', 'delta'],
  pair: ['golden', 'ma2y', 'picycle', 'terminal'],
  loss: ['lossshare'],
  worst: ['fall', 'realized', 'median'],
  worth: ['mvrv', 'mvrvz', 'nupl', 'sth', 'lthmvrv', 'aviv', 'nvt', 'thermo'],
  half: ['exhaust'],
  fewer: ['sopr', 'sthsopr', 'lthsopr', 'taken', 'exposed'],
  wall: ['whales', 'small', 'sthcost'],
  old: ['woke', 'lth', 'lthcost', 'liveliness', 'cdd', 'reserve', 'rhodl', 'vaulted', 'active', 'cointime', 'tmm'],
  cost: ['puell', 'hash', 'hashrate', 'hashprice', 'fees'],
  halving: ['s2f', 'pace'],
  lamps: ['together'],
  hindsight: ['swing'],
};
export const chapterOf = (indicator: string): ChapterId | undefined => ORDER.find(id => IDEAS[id].includes(indicator));
