// The page's first script: the language comes before anything is built, because the words are chosen as the page is made.
// A backup being restored comes first, before anything reads storage (backup.ts): it was left for this load, so nothing of the page that
// asked for it can write over it.
import { takeRestore } from './backup.ts';
import { loadLanguage } from './i18n-load.ts';
import { lazy } from './lazy.ts';
import { restoreLongReturn } from './plus/patreon-return.ts';
import { stripUpdateParam } from './update-check.ts';
import { loadRtbOverlay } from '../rtb/i18n/overlay.ts'; // RTB: overlay hook

takeRestore();
// Strip the transient `_u` update-navigation token before return restoration or language setup so the address bar stays clean.
stripUpdateParam();
// A way back from Patreon to the bare path an over-long address fell back to gets that address first, so its `?lang=` counts (patreon-return.ts).
restoreLongReturn();
await loadLanguage();
await loadRtbOverlay(); // RTB: load our overlay after upstream's pack
// The rest of the page is a file of its own: a page opened before the site was rebuilt asks for one that is gone, and reloads once (see lazy.ts).
await lazy(() => import('./main.ts'), { reload: true });
