import './away.css';
import type { Notify } from '../notify/notify.ts';
import type { AwayKind } from './api.ts';
import { away, AWAY_KEY } from './away.ts';
import { webBrowser } from './browser.ts';
import { awayTable } from './view.ts';
import { plusStorageName } from '../plus/config.ts';

/** What the page lends to it (main.ts, which fetches this file with a member's first pass). */
export interface AwayHost {
  readonly notify: Pick<Notify, 'away' | 'covered'>;
  /** Show what a message of that kind speaks of: whether the page had it to show by now. */
  readonly show: Readonly<Record<AwayKind, () => Promise<boolean>>>;
}
/** The address a new page is opened with by a message that was pressed, here or in Telegram. */
const LEADS = /^#ring-(argus|compass)$/;
/** How long after its own start the page looks after this browser's address, and how long it waits for what it is to show. */
const TEND_MS = 6_000, TRY_MS = 500, TRIES = 40;

/** The messages that come while the page is closed: their table in the Notify panel, one pop-up instead of two, the way in from a message, and this browser's address looked after. */
export function startAway({ notify, show }: AwayHost): void {
  const mine = away(); notify.away = awayTable; notify.covered = panel => panel === 'argus' && mine.here('argus');
  const lead = async (to: string): Promise<void> => { if (to !== 'argus' && to !== 'compass') return; for (let left = TRIES; left > 0 && !await show[to](); left--) await new Promise(done => { setTimeout(done, TRY_MS); }); };
  webBrowser.listen(told => { if (told.lmf === 'open') void lead(told.to); });
  const fromAddress = (): void => { const to = LEADS.exec(location.hash)?.[1]; if (!to) return; history.replaceState(history.state, '', `${location.pathname}${location.search}`); void lead(to); };
  fromAddress(); addEventListener('hashchange', fromAddress);
  addEventListener('storage', event => { if (event.key === plusStorageName(AWAY_KEY)) mine.reread(); });
  setTimeout(() => { void mine.tend(); }, TEND_MS);
}
