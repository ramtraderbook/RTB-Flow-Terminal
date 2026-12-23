// RTB: RTB-owned guide word overlay loading and merge. Upstream's guide.ts calls applyRtbGuideWords after setting upstream's words.
import { currentGuideWords, setGuideWords } from '../../app/guide/words.ts';
export type GuidePack = Readonly<Record<string, string>>;

/** Merge our guide overlay under upstream's pack: a key both define keeps upstream's text. */
export function mergeGuidePacks(upstream: GuidePack, overlay: GuidePack): GuidePack {
  return Object.keys(overlay).length ? { ...overlay, ...upstream } : upstream;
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
