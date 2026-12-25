// RTB: RTB-owned guide word overlay loading and merge. Upstream's guide.ts calls applyRtbGuideWords after setting upstream's words.
import { currentGuideWords, setGuideWords } from '../../app/guide/words.ts';
export type GuidePack = Readonly<Record<string, string>>;

/** RTB: guide strings our fork rebrands from upstream's English (translated in our guide overlay packs, never in upstream's packs). */
export const RTB_GUIDE_REBRANDED = [
  'RTB Flow Terminal shows you where the orders are. An exchange keeps a list of everyone waiting to buy below the price and everyone waiting to sell above it: the **order book**. This page reads that list from the largest exchanges, adds them together and draws it as a map that moves with the price. Where a lot of size is waiting, the map lights up: those are the **walls** price tends to react to.',
] as const;

// RTB: upstream keeps the old product name in this retired guide key; our content.ts says RTB Flow Terminal instead (our overlay carries the new key).
const RTB_GUIDE_RETIRED = new Set([
  'LiquidityMapperFast shows you where the orders are. An exchange keeps a list of everyone waiting to buy below the price and everyone waiting to sell above it: the **order book**. This page reads that list from the largest exchanges, adds them together and draws it as a map that moves with the price. Where a lot of size is waiting, the map lights up: those are the **walls** price tends to react to.',
]);

/** Merge our guide overlay under upstream's pack: a key both define keeps upstream's text. */
export function mergeGuidePacks(upstream: GuidePack, overlay: GuidePack): GuidePack {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(upstream)) if (!RTB_GUIDE_RETIRED.has(key)) base[key] = value;
  return Object.keys(overlay).length ? { ...overlay, ...base } : base;
}

async function loadRtbGuidePack(code: string): Promise<GuidePack | null> {
  if (code === 'en') return null;
  const packs = import.meta.glob<GuidePack>('./i18n/*.json', { import: 'default' });
  const load = packs[`./i18n/${code}.json`];
  if (!load) return null;
  try {
    return await load();
  } catch (error) {
    console.error(`The ${code} RTB guide overlay could not be loaded; upstream guide texts are used.`, error);
    return null;
  }
}

/** Merge this language's RTB guide overlay under upstream's loaded pack; English fetches nothing extra. */
export async function withRtbGuideWords(code: string, upstream: GuidePack): Promise<GuidePack> {
  const overlay = await loadRtbGuidePack(code);
  return overlay ? mergeGuidePacks(upstream, overlay) : upstream;
}

/**
 * Merge this language's RTB guide overlay under the guide words just set from upstream's pack; English loads nothing extra,
 * upstream keeps precedence on shared keys, and a failed overlay load leaves upstream's words in place.
 */
export async function applyRtbGuideWords(code: string): Promise<void> {
  if (code === 'en') return;
  const upstream = currentGuideWords();
  if (!Object.keys(upstream).length) return; // upstream's pack did not load; keep the guide in English
  const overlay = await loadRtbGuidePack(code);
  if (overlay) setGuideWords(mergeGuidePacks(upstream, overlay));
}
