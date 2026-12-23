// The page's first script: the language comes before anything is built, because the words are chosen as the page is made.
// A backup being restored comes first, before anything reads storage (backup.ts): it was left for this load, so nothing of the page that
// asked for it can write over it.
import { takeRestore } from './backup.ts';
import { addOverlay, language, type Pack } from './i18n.ts'; // RTB: overlay hook
import { loadLanguage } from './i18n-load.ts';
import { lazy } from './lazy.ts';
import { restoreLongReturn } from './plus/patreon-return.ts';
import { stripUpdateParam } from './update-check.ts';

takeRestore();
// Strip the transient `_u` update-navigation token before return restoration or language setup so the address bar stays clean.
stripUpdateParam();
// A way back from Patreon to the bare path an over-long address fell back to gets that address first, so its `?lang=` counts (patreon-return.ts).
restoreLongReturn();
await loadLanguage();
// RTB: overlay our own texts after upstream's pack (upstream wins on shared keys); English loads none.
const rtbPacks = import.meta.glob<Pack>('../rtb/i18n/*.json', { import: 'default' }); // RTB: overlay chunks
const rtbLoad = language() === 'en' ? undefined : rtbPacks[`../rtb/i18n/${language()}.json`]; // RTB: selected overlay
if (rtbLoad) try { addOverlay(await rtbLoad()); } catch (error) { console.error('The RTB text overlay could not be loaded; upstream pack texts are used.', error); } // RTB: merge overlay
// The rest of the page is a file of its own: a page opened before the site was rebuilt asks for one that is gone, and reloads once (see lazy.ts).
await lazy(() => import('./main.ts'), { reload: true });
