// RTB: RTB-owned guide word overlay loading and merge. Upstream's guide.ts calls withRtbGuideWords after loading upstream's pack.
export type GuidePack = Readonly<Record<string, string>>;

/** Merge our guide overlay under upstream's pack: a key both define keeps upstream's text. */
export function mergeGuidePacks(upstream: GuidePack, overlay: GuidePack): GuidePack {
  return Object.keys(overlay).length ? { ...overlay, ...upstream } : upstream;
}

/**
 * Merge this language's RTB guide overlay under upstream's loaded pack; English fetches nothing extra,
 * and an overlay that cannot be fetched leaves upstream's words as they are.
 */
export async function withRtbGuideWords(code: string, upstream: GuidePack): Promise<GuidePack> {
  if (code === 'en') return upstream;
  const packs = import.meta.glob<GuidePack>('./i18n/*.json', { import: 'default' });
  const load = packs[`./i18n/${code}.json`];
  if (!load) return upstream;
  try {
    return mergeGuidePacks(upstream, await load());
  } catch (error) {
    console.error(`The ${code} RTB guide overlay could not be loaded; upstream guide texts are used.`, error);
    return upstream;
  }
}
