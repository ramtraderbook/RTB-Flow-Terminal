import { currentCoin } from '../coin.ts';
import { dataPass } from '../data/access.ts';
import { liqLevelsUrl } from '../liq-url.ts';
import { loopbackPage, plusTiers } from '../plus/config.ts';
import { plus } from '../plus/pass.ts';
import { Feed, FeedDays, FeedReader, type FeedAccess } from './feed.ts';
import { readArgus, readArgusNews, readSkiron, readSkironDay, type ArgusFile, type NewsFile, type SkironDay, type SkironMap } from './files.ts';

/** A new map of Skiron's comes every minute and Argus looks every few: each is asked for this often while it is wanted, today's hourly maps every few minutes. */
const LIVE_MS = 20_000, WARN_MS = 30_000, TODAY_MS = 3 * 60_000;
/** How often what is due is looked for, in a tab in sight. */
const TICK_MS = 5_000;

/**
 * What the $100 plan adds to the page, Bitcoin's alone: Skiron's map of the next hour (`skiron`) and the maps saved for each past hour, which Replay
 * reads (`maps`), Argus's warnings (`argus`) and what else it has said (`news`). Whoever draws one of them says while it is wanted (`demand`); nothing is
 * asked for otherwise, nor without a pass of that plan.
 * Nobody else sees that there is such a thing (as with the data downloads).
 */
export class InnerFeeds {
  readonly skiron: Feed<SkironMap>; readonly maps: FeedDays<SkironDay>; readonly argus: Feed<ArgusFile>; readonly news: Feed<NewsFile>;
  readonly #wanted = new Map<'skiron' | 'argus' | 'news', () => boolean>(); #timer: ReturnType<typeof setInterval> | null = null;
  constructor(readonly reader: FeedReader) {
    this.skiron = new Feed(reader, 'skiron', readSkiron, LIVE_MS); this.maps = new FeedDays(reader, 'skiron-maps', readSkironDay, TODAY_MS); this.argus = new Feed(reader, 'argus', readArgus, WARN_MS); this.news = new Feed(reader, 'argus-news', readArgusNews, WARN_MS);
  }
  /** Whether this browser's membership opens them. */
  get open(): boolean { return this.reader.pass() !== null; }
  /** While `wanted` says so, the file is kept fresh, also in a tab that draws nothing at that moment. */
  demand(what: 'skiron' | 'argus' | 'news', wanted: () => boolean): void { this.#wanted.set(what, wanted); this.#timer ??= setInterval(() => { this.tick(); }, TICK_MS); this.tick(); }
  tick(): void { if (typeof document !== 'undefined' && document.hidden) return; for (const [what, wanted] of this.#wanted) if (!this.open || wanted()) this[what].want(); }
  stop(): void { if (this.#timer !== null) clearInterval(this.#timer); this.#timer = null; }
}

/** The page's own, or null where there is nothing to read them with: another coin, a page without the tiers, or no levels service. */
export function innerFeeds(): InnerFeeds | null {
  if (!plusTiers() || currentCoin().coin !== 'BTC' || !liqLevelsUrl()) return null;
  const access: FeedAccess = { pass: () => dataPass(), refused: pass => { plus().refused(pass); }, levelsUrl: liqLevelsUrl, near: () => loopbackPage(location.hostname) ? 'inner/' : null };
  return new InnerFeeds(new FeedReader(access));
}
