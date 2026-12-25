import { COLUMN_MS } from '../../shared/recorder.ts';
import {
  HOUR_MS, clipCoverage, decodeHour, footprintVolume, fullerFootprint, heldOf, holdsTrades, hourWork, hoursToRead, joinParts, noRows,
  openHourParts, ownsMinute, ownsTime, planAbsorption, planCoverage, planFootprint, planImport, reachesBack, recordedFrom, tradeImport, tradesCut, within,
  type Held, type HistoryColumn, type HistoryLatest, type HistoryRows, type TradeImport,
} from '../../shared/history-hour.ts';
import { parseTilesInfo, type TilesInfo } from '../archive/tiles.ts';

export {
  HOUR_MS, clipCoverage, decodeHour, footprintVolume, fullerFootprint, heldOf, holdsTrades, hourWork, hoursToRead, joinParts, noRows,
  openHourParts, ownsMinute, ownsTime, planAbsorption, planCoverage, planFootprint, planImport, recordedFrom, tradeImport, tradesCut, within,
  type Held, type HistoryColumn, type HistoryLatest, type HistoryRows, type TradeImport,
};

/** Only the flow minutes of `rows`, with every other recording left empty (for extending a phone's Flow view without holding books or trades). */
export const flowRowsOnly = (rows: HistoryRows): HistoryRows => ({ ...noRows(), flow: rows.flow, hour: rows.hour });

/**
 * The recorded history (hlm-history): minute columns of the default books, and their taker flow, liquidations, open interest, large trades,
 * footprint minutes, absorption candidates and the stretches their trades were recorded over, recorded on a server by the same rules as this
 * page records them, one compressed file per hour. Read once when the page opens, into the recordings, while the engine already runs on the
 * live feeds; the engine is given them when they are in (shared/engine.ts `attach`), so the panes show the day before the visit. A
 * minute the page already holds with at least as many samples stays as it is, and a book whose minutes here lie on another grid step than
 * the page's own keeps its own (the engine holds one step per book).
 *
 * The page waits for them `budgetMs` at most: it opens on the hours that are in by then, and the others are read on behind it, each joining
 * the running engine as it lands (`Engine.lateRows`), tried again when it fails. Until 2026-12-16 the import stopped at its budget, and an
 * hour cut there stayed missing until the page was opened again: the day's files had grown from 17 to 49 MB in six weeks, and a fresh visit
 * lost one to several of the busiest hours (the largest files) on a fast line and nearly all of them at 20 Mbit/s.
 */

/**
 * Hour files read at once. The service is behind Cloudflare (HTTP/2 and 3: one connection, many streams), and a fresh visit's day is some
 * 25 files of 0.5-1 MB: four at a time left the line idle between round trips (3.4 s for 17 MB on a fast line, Research_Findings.md). A
 * slow or data-saving line keeps four: the page opens at the import's budget, and eight files half read then would be none whole. Once it has
 * opened, at most `PARALLEL_LATE` at once, at the browser's lowest priority: the page's own questions go first.
 */
const PARALLEL = 8, PARALLEL_SLOW = 4, PARALLEL_LATE = 4;
/**
 * An hour (or `latest.json`) that could not be read is asked for again after each of these, then given up for this visit: a line that drops
 * for a moment, or a service started again, costs no hour. One the service says it does not have (404), or whose file came whole
 * and is not one, is asked for once more only.
 */
const RETRY_MS: readonly number[] = [2_000, 10_000, 30_000, 60_000, 120_000];
/** One hour's file may take this long (the largest, 5 MB, at a quarter of a megabit a second); `latest.json`, once the page has opened, this long. */
const FILE_MS = 180_000, LATEST_LATE_MS = 20_000;
/** A file left because it is larger than `ImportOptions.newest`: not asked for again. */
const TOO_LARGE = 413;
const parallelFiles = (): number => {
  const link = (globalThis.navigator as { connection?: { saveData?: boolean; effectiveType?: string } } | undefined)?.connection;
  return link && (link.saveData === true || /(^|-)(2g|3g)$/.test(link.effectiveType ?? '')) ? PARALLEL_SLOW : PARALLEL;
};

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

type Fetch = (url: string, init: { signal: AbortSignal; priority?: 'low' }) => Promise<{ ok: boolean; status: number; headers?: { get(name: string): string | null }; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface ImportOptions {
  /** The service's folder for the coin (`historyUrl`). */
  url: string;
  /** What the page holds, read from its recordings. */
  held: Held;
  /** Adds columns to the recordings (memory and storage); returns how many it took. */
  add: (columns: HistoryColumn[]) => number;
  /** Adds the other recordings (flow, liquidations, open interest, large trades, trade coverage) the same way; returns how many it took. */
  addRows?: (rows: HistoryRows) => number | Promise<number>;
  since: number; now: number;
  /**
   * The page waits for the import this long, and for the service's `latest.json` `latestMs`: a service that is slow or gone costs a visit a few
   * seconds at most (the engine starts with what has arrived). What has not arrived by then is read on (`ImportDone.rest`); `add` and
   * `addRows` are called for it too, so they give it to the running engine from the moment the import resolves (no task runs between that and
   * the code waiting for it).
   */
  budgetMs?: number; latestMs?: number;
  /** An hour whose last part came in after the import had resolved, and whether it is sealed (as `ImportTotals.read`). */
  landed?: (hour: number, sealed: boolean) => void;
  /** `latest.json` came in after the import had resolved: the service's steps and tiles, which the import could not give then. */
  foundLate?: (found: ImportFound) => void;
  /** The pauses before an hour is asked for again (`RETRY_MS`). */
  retryMs?: readonly number[];
  /**
   * The device's share of the history (`HISTORY_WORK`, app/history-window.ts: footprint rows and large trades, `hourWork`), what it holds of
   * its own recordings already spent (`Recordings.work`). Bounded, the hours are read one at a time, newest first: the hour that would pass it
   * keeps the newest minutes of its footprint and large trades that fit (`tradesCut`), and every older hour is taken light (`decodeHour`):
   * their books, flow, open interest, liquidations and absorption, which cost little, without their footprint minutes and large trades. No
   * hour is taken whole past the share, the newest included (2026-12-04: on 2026-12-03 an hour alone held up to twice a phone's share). So a
   * busy market costs a phone the older minutes' trades, never its page, and its map keeps the hours it reads.
   */
  work?: number;
  fetcher?: Fetch;
  /** The service's `latest.json` asked for already (`readLatest`, while the page's recordings were read back): it is not asked again. */
  latest?: Promise<LatestAnswer>;
  /**
   * Take only the flow minutes of each hour: reads one file at a time at low fetch priority, skips decoding footprint and large trades
   * (`decodeHour` with `tradesFrom = Infinity`), drops book columns and all other rows at once without calling `add`, and never marks hours
   * sealed (`ImportTotals.read` stays empty so a later full read still takes them). Absent: full import, unchanged.
   */
  only?: 'flow';
  /**
   * For a few minutes of the hour under way (`since`): it is read from its end back, the tail and then the pieces before it, only until they
   * hold those minutes whole (`reachesBack`, three parts at most). Where that cannot be, the whole hour, if its file is no larger than this.
   */
  newest?: number;
  /**
   * Optional cold-start yield gate: after `latest.json` arrives (with archive tiles), holds `m1` hour downloads briefly until the initial
   * visible heatmap tiles finish downloading (or a short safety cap / `1m` columns request cancels it), keeping the shared CDN pipe clear.
   */
  deferStart?: Promise<void>;
}

/** The next task: what runs on this thread between (the engine's passes) gets its turn. */
const nextTask = (): Promise<void> => wait(0);

/** What the service's `latest.json` said, or why it could not be read (`readLatest`). */
export type LatestAnswer = { latest: HistoryLatest; error?: undefined } | { latest?: undefined; error: string };

/**
 * The service's `latest.json`, given up after `latestMs` or when `signal` aborts; never rejects. The import asks for it first; a page asks
 * for it while its recordings are read back (app/browser/feeds.worker.ts), so the import does not wait a round trip for it after them.
 */
export async function readLatest(url: string, { latestMs = 2_000, fetcher = (u, init) => fetch(u, init), signal }: { latestMs?: number; fetcher?: Fetch; signal?: AbortSignal } = {}): Promise<LatestAnswer> {
  const first = new AbortController(), timer = setTimeout(() => first.abort(), latestMs), stop = (): void => first.abort();
  signal?.addEventListener('abort', stop);
  try {
    const response = await fetcher(`${url}/latest.json`, { signal: first.signal });
    if (!response.ok) return { error: `latest.json: HTTP ${response.status}` };
    const latest = await response.json() as HistoryLatest | null;
    if (!latest || latest.v !== 1 || typeof latest.steps !== 'object' || latest.steps === null) return { error: `latest.json: unreadable (${latest === null ? 'null' : typeof latest})` };
    return { latest };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

/** What an import did. */
export interface ImportTotals {
  hours: number; columns: number; rows: number;
  /** Hours that could not be read (while the import goes on: so far, each to be asked for again). */
  failed: number;
  /** The sealed hours read whole: they do not change, so they are not read again (`Held.imported`). */
  read: number[];
  /** The hours whose footprint minutes and large trades were cut or left out, past the device's share (`ImportOptions.work`). */
  over: number;
}
/** What `latest.json` says besides the hours: the service's grid steps and the long history's tiles (app/archive/), never asked for again. */
export interface ImportFound { steps: Record<string, number>; tiles: TilesInfo | null }
export interface ImportDone extends ImportTotals, Partial<ImportFound> {
  error?: string;
  /** The hours still to come, and the import's end (what it did in all, `failed` the hours it gave up): only where it is not finished. */
  waiting: number; rest?: Promise<ImportTotals & { error?: string }>;
}

/**
 * Reads the hours the page lacks, newest first, and adds their minutes. Resolves once it has read them all, at its budget, or as soon as all
 * that is left is to ask again for what failed, with what it did by then; what is left is read on behind the page (`ImportDone.rest`). Never
 * rejects.
 */
export function importHistory({ url, held, add, addRows, since, now, budgetMs = 5_000, latestMs = 2_000, work = Infinity, fetcher = (u, init) => fetch(u, init), latest: asked, landed, foundLate, retryMs = RETRY_MS, only, newest, deferStart }: ImportOptions): Promise<ImportDone> {
  const done = { hours: 0, columns: 0, rows: 0, read: [] as number[], over: 0 };
  const flowOnly = only === 'flow', bounded = Number.isFinite(work), before = Math.floor(now / COLUMN_MS) * COLUMN_MS;
  let spent = 0, light = false;
  /** Hours not asked for yet, those to be asked for again (and when), those being read or added now, and those given up. */
  let queue: number[] = [], reading = 0, lost = 0;
  const again: { hour: number; tries: number; at: number }[] = [];
  let found: ImportFound | null = null, problem: string | undefined, late = false, finished = false;
  let resolve!: (result: ImportDone) => void;
  const result = new Promise<ImportDone>(r => { resolve = r; });
  const totals = (): ImportTotals => ({ ...done, read: [...done.read], failed: lost + again.length });
  /** The import resolves, once: from here on what it adds goes to the running engine. */
  const handOver = (): void => {
    if (late) return;
    late = true; clearTimeout(budget);
    const error = problem ?? (found ? undefined : `latest.json: none in ${budgetMs} ms`);
    resolve({ ...totals(), ...(found ?? {}), ...(error !== undefined ? { error } : {}), waiting: queue.length + again.length + reading, ...(finished ? {} : { rest }) });
  };
  const budget = setTimeout(handOver, budgetMs);

  /** The service's `latest.json`, asked for again behind the page while it fails; null when it never came. */
  const readManifest = async (): Promise<HistoryLatest | null> => {
    let answer = await (asked ?? readLatest(url, { latestMs, fetcher }));
    for (const pause of retryMs) {
      if (answer.latest) break;
      problem = answer.error;
      handOver();
      await wait(pause);
      answer = await readLatest(url, { latestMs: LATEST_LATE_MS, fetcher });
    }
    problem = answer.error;
    return answer.latest ?? null;
  };

  const run = async (): Promise<void> => {
    const manifest = await readManifest();
    if (!manifest) return;
    const steps: Record<string, number> = {};
    for (const [inst, step] of Object.entries(manifest.steps)) if (typeof step === 'number' && step > 0 && Number.isFinite(step)) steps[inst] = step;
    const latest = { ...manifest, steps }, parts = openHourParts(latest);
    found = { steps, tiles: parseTilesInfo(latest.tiles) };
    if (late) foundLate?.(found);
    queue = hoursToRead(latest, held, since, now).reverse();
    if (deferStart && found.tiles && queue.length) await deferStart;
    const address = (n: number): string => `${url}/m1/${String(n).padStart(13, '0')}.bin`;
    /** The open hour from its pieces and tail, read at once (`openHourParts`); null when any of them fails, and the whole hour is read. */
    const openFromParts = async (hour: number, signal: AbortSignal): Promise<ArrayBuffer | null> => {
      if (hour !== latest.open || !parts) return null;
      // The first part that fails stops the others: the whole hour is read instead.
      const own = new AbortController(), stop = (): void => own.abort();
      signal.addEventListener('abort', stop);
      const part = async (n: number): Promise<ArrayBuffer> => {
        const r = await fetcher(address(n), { signal: own.signal, ...(flowOnly || newest !== undefined ? { priority: 'low' as const } : {}) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      };
      try {
        if (newest === undefined) return joinParts(await Promise.all(parts.map(part)), hour);
        for (let i = parts.length - 1, read: ArrayBuffer[] = []; i >= Math.max(0, parts.length - 3); i--) {
          read = [await part(parts[i]!), ...read];
          const joined = joinParts(read, hour);
          if (!joined || i === 0 || reachesBack(joined, since)) return joined;
        }
        return null;
      } catch { own.abort(); return null; } finally { signal.removeEventListener('abort', stop); }
    };
    /** An hour's bytes and how long the service says they last; the status that said no. */
    const readHour = async (hour: number): Promise<{ buffer: ArrayBuffer | null; cache: string; status: number }> => {
      const own = new AbortController(), limit = setTimeout(() => own.abort(), FILE_MS);
      try {
        const open = await openFromParts(hour, own.signal);
        if (open) return { buffer: open, cache: '', status: 200 };
        const r = await fetcher(address(hour), { signal: own.signal, ...(late || flowOnly ? { priority: 'low' as const } : {}) });
        if (newest !== undefined && !(Number(r.headers?.get('content-length') ?? NaN) <= newest)) { own.abort(); return { buffer: null, cache: '', status: TOO_LARGE }; }
        return { buffer: r.ok ? await r.arrayBuffer() : null, cache: r.headers?.get('cache-control') ?? '', status: r.status };
      } finally { clearTimeout(limit); }
    };
    /**
     * The next hour to ask for: one due to be asked for again, else the newest not asked for yet; waits for the first due when there is nothing
     * else, null at the end. A bounded import waits for a newer hour that has just failed (twice at most) before it goes on to older ones: the
     * device's share is the newest hours'.
     */
    const next = async (index: number): Promise<{ hour: number; tries: number } | null> => {
      for (;;) {
        if (late && index >= PARALLEL_LATE) return null;
        const clock = performance.now(), due = again.findIndex(a => a.at <= clock);
        if (due >= 0) return again.splice(due, 1)[0]!;
        if (queue.length && !(bounded && again.some(a => a.tries <= 2))) return { hour: queue.shift()!, tries: 0 };
        if (!again.length) return null;
        // All that is left is to ask again: the page does not wait for that.
        if (!reading && !queue.length) handOver();
        await wait(Math.max(0, Math.min(...again.map(a => a.at)) - clock));
      }
    };
    const worker = async (_: unknown, index: number): Promise<void> => {
      for (let turn = await next(index); turn; turn = await next(index)) {
        const { hour, tries } = turn;
        let file: ReturnType<typeof decodeHour> = null, cache = '', status = 0, tradesFrom = -Infinity;
        reading++;
        try {
          const read = await readHour(hour);
          ({ cache, status } = read);
          let buffer = read.buffer;
          read.buffer = null;
          // Weighed before it is read, over what is kept of it: the hour whose trades would pass the device's share keeps its newest minutes
          // that fit, and every older one is taken light (trades with a hole in the middle would be half a history; the newest minutes are
          // the ones kept whole). A flow-only pass skips heavy records unread and drops columns and other rows at once.
          const cut = flowOnly ? { from: Infinity, work: 0 } : !bounded ? { from: -Infinity, work: 0 } : light || !buffer ? { from: Infinity, work: 0 } : tradesCut(buffer, Math.max(since, hour), before, work - spent);
          file = buffer ? decodeHour(buffer, tradesFrom = cut.from) : null;
          buffer = null;
          if (file?.hour !== hour) file = null;
          if (file && flowOnly) file = { hour: file.hour, columns: [], rows: flowRowsOnly(file.rows) };
          if (file && !flowOnly) { spent += cut.work; if (cut.from > -Infinity) { done.over++; light = true; } }
        } catch { file = null; }
        if (!file) {
          const pause = status === TOO_LARGE || ((status === 404 || status === 200) && tries > 0) ? undefined : retryMs[tries];
          if (pause === undefined) lost++;
          else { again.push({ hour, tries: tries + 1, at: performance.now() + pause }); again.sort((a, b) => b.hour - a.hour); }
          reading--;
          continue;
        }
        try {
          // Decoding, taking the columns and taking the rest are each a task of their own: the page's engine runs its live feeds on this
          // thread meanwhile, and an hour in one go held the book still for a few hundred milliseconds.
          if (!flowOnly) {
            await nextTask();
            const take = planImport(held, file.columns, since, before, steps);
            // What is added counts as held, so a later hour (or a minute sent twice) is judged against it.
            for (const c of take) { held.samples.set(`${c.inst}|${c.column.t}`, c.column.n); if (!held.steps.has(c.inst)) held.steps.set(c.inst, c.step); }
            done.columns += add(take);
          }
          if (addRows) { await nextTask(); done.rows += await addRows(within(file.rows, since, before, tradesFrom)); }
          done.hours++;
          // A sealed hour (the service answers it `immutable`; an hour still open, or a copy of it a cache kept, is not) will not change:
          // it is not read again (`Held.imported`). A flow-only pass leaves every hour unsealed so a later full read still takes it whole.
          const sealed = !flowOnly && hour + HOUR_MS <= before && hour !== latest.open && /\bimmutable\b/.test(cache);
          if (sealed) { done.read.push(hour); held.imported.add(hour); }
          if (late || flowOnly) landed?.(hour, sealed);
        } catch (error) { lost++; console.warn('recorded history: an hour could not be added:', error); }
        reading--;
      }
    };
    // A bounded or flow-only import reads one file at a time: what it holds is what it has weighed, and a phone holds one file being read, not eight.
    await Promise.all(Array.from({ length: bounded || flowOnly ? 1 : parallelFiles() }, worker));
  };
  const rest = run().catch((error: unknown) => { problem = error instanceof Error ? error.message : String(error); })
    .then(() => { finished = true; handOver(); return { ...totals(), ...(problem !== undefined ? { error: problem } : {}) }; });
  return result;
}
