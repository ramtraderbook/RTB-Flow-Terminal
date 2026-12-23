// RTB: RTB-owned text overlay loading and merge. Upstream's boot.ts calls loadRtbOverlay once after the language pack loads.
import { currentPack, language, setLanguage, type Pack } from '../../app/i18n.ts';

/** Merge our overlay under upstream's pack: a key both define keeps upstream's text. */
export function mergePacks(upstream: Pack, overlay: Pack): Pack {
  return Object.keys(overlay).length ? { ...overlay, ...upstream } : upstream;
}

/** Add our overlay's words to the loaded pack; upstream's texts win on shared keys. */
export function applyOverlay(overlay: Pack): void {
  setLanguage(language(), mergePacks(currentPack(), overlay));
}

/** Load and apply this language's RTB overlay; English loads none and a failed load keeps upstream's pack. */
export async function loadRtbOverlay(): Promise<void> {
  const code = language();
  if (code === 'en') return;
  const packs = import.meta.glob<Pack>('./*.json', { import: 'default' });
  const load = packs[`./${code}.json`];
  if (!load) return;
  try {
    applyOverlay(await load());
  } catch (error) {
    console.error(`The ${code} RTB text overlay could not be loaded; upstream pack texts are used.`, error);
  }
}
