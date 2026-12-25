import type { Engine } from '../../shared/engine.ts';
import { COLUMN_MS } from '../../shared/recorder.ts';
import { importSince, refillWork } from '../history-window.ts';
import type { TilesInfo } from '../archive/tiles.ts';
import type { Recordings } from './idb.ts';
import type { LateHours } from './late-hours.ts';
import { HOUR_MS, heldOf, holdsTrades, importHistory, type ImportOptions, type ImportTotals } from './history-import.ts';

/**
 * What the page missed while it slept, read from the recorded history when it wakes (2026-12-24). A phone freezes the page once its screen is
 * off, a computer suspends, a line goes down: nothing was recorded meanwhile, and the page used to go on with that hole. The long history's
 * tiles close it for the whole hours, at two minutes a column and wider; the hour under way stayed empty up to the moment the page woke, and
 * the trades, the flow, the liquidations, the open interest and the Tape kept the hole for good.
 *
 * The engine notices the stretch (`Engine.beat`, `onMissed`), and the hours it touches are read as those that come in late after an opening
 * are (late-hours.ts), judged by what the running engine holds. One reading at a time: stretches missed meanwhile are read after it, together.
 *
 * An opening has a hole of its own, a sleep or not: the service writes a minute after it has ended, so it had neither the minute the page
 * opened in nor, often, the one before. They are read the way a wake's last minutes are (`opened`).
 */

export interface RefillOptions {
  engine: Engine;
  /** Where what is read goes: into the engine and its recordings, the page told where it is. */
  late: LateHours;
  /** The page's recordings once they are open; null: it keeps none this visit, and nothing is read. */
  kept: () => Recordings | null;
  /** The service's folder for the coin, how many hours of it this page reads (app/history-window.ts `historyHours`), and the page's retention. */
  url: string; hours: number; retentionMs: number;
  /** The device's share of the history (`historyWork`). */
  share: number;
  /** The opening's own import has finished: it is never read beside. */
  ready: Promise<void>;
  /** An hour that was read, from its start or from inside it. */
  read?: (hour: number, whole: boolean) => void;
  /** Once a stretch has been read (or given up for now): where it began, and from where on it was read. */
  done?: (from: number, since: number) => void;
  /** The service's steps and tiles, as each reading finds them. */
  found?: (steps: Record<string, number>, tiles: TilesInfo | null) => void;
  now?: () => number; wait?: (ms: number) => Promise<void>; fetcher?: ImportOptions['fetcher']; retryMs?: readonly number[];
}

/** A line that comes back with the screen needs a few seconds: the first pauses are short, then as patient as the opening's. */
const RETRY_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000, 120_000];
/**
 * A minute that has ended is in the service's open hour some 10 to 30 s later (measured 2026-12-24: written every ten seconds, kept half a
 * minute on the way). So the last minutes, the one the page woke in among them, are read once more this long after a minute has ended.
 */
const PUBLISHED_MS = 35_000;
/** The last minutes are asked for this often at most, a minute apart: until the feeds are back and the service has them. */
const LAST_READS = 4;
/** The last minutes read again: those the service may not have had as the first reading began. */
const LAST_MINUTES = 3;
/**
 * After an opening they are read later, once a minute's sums are in for certain (written up to 25 s after it, and a copy on the way can be a
 * minute old): asked for at `PUBLISHED_MS` they came in two readings (measured 2026-12-24), and every opening pays for them, 300 to 800 KB
 * measured, more in a busy hour (a piece of ten minutes was over a megabyte that day). At most this many readings, failed ones again after these pauses. Until its first piece is cut the hour comes
 * whole (half a megabyte after five busy minutes); a whole hour larger than this is left (bytes as sent; the pieces have no such limit).
 */
const OPENING_PUBLISHED_MS = 95_000, OPENING_READS = 2, OPENING_RETRY_MS: readonly number[] = [1_000, 4_000], OPENING_BYTES = 1_000_000;
/** A book's minute of this many samples counts as held, as at the opening (`hoursToRead`). */
const HELD_SAMPLES = 6;

/** Past the browser's own copy, which answers up to a minute late: the minute just ended is what is asked for. */
const fresh: NonNullable<ImportOptions['fetcher']> = (url, init) => fetch(url, { ...init, cache: 'no-cache' });
const minuteOf = (t: number): number => Math.floor(t / COLUMN_MS) * COLUMN_MS, hourOf = (t: number): number => Math.floor(t / HOUR_MS) * HOUR_MS;
type Stretch = { from: number; to: number };

export class Refill {
  readonly #o: RefillOptions;
  readonly #now: () => number; readonly #wait: (ms: number) => Promise<void>;
  /** The stretches missed and not read yet. */
  #owed: Stretch[] = [];
  /** The opening whose last minutes are still to be read. */
  #opened: number | null = null;
  #running: Promise<void> | null = null;
  /** The footprint rows and large trades all of them have brought past the device's share (`refillWork`), and the minute the last reading went up to. */
  #beyond = 0; #reached = 0;
  /** The instruments whose books and whose trades the service has brought. */
  readonly #books = new Set<string>(); readonly #trades = new Set<string>();

  constructor(options: RefillOptions) {
    this.#o = options;
    this.#now = options.now ?? Date.now;
    this.#wait = options.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  /** The engine heard nothing over [from, to) (`Engine.onMissed`): read once nothing else is being read. */
  missed(from: number, to: number): boolean { this.#owed.push({ from, to }); this.again(); return true; }
  /** The page is looked at again: what could not be read before is asked for once more. */
  again(): void { if (this.#owed.length || this.#opened !== null) this.#running ??= this.#run().finally(() => { this.#running = null; }); }
  /** The page opened at `at`: the minutes the service had not written then are read once, when it has them. */
  opened(at: number): void { this.#opened = at; this.again(); }
  /** Settles once nothing is being read. */
  get idle(): Promise<void> { return this.#running ?? Promise.resolve(); }

  async #run(): Promise<void> {
    await this.#o.ready;
    const kept = this.#o.kept(), opened = this.#opened;
    this.#opened = null;
    try {
      if (kept && opened !== null) {
        const start = minuteOf(opened) - (LAST_MINUTES - 1) * COLUMN_MS;
        // The minute the feeds came in is the first they could not hold whole. Asleep before it was read: it is read with what was missed.
        this.#reached = minuteOf(this.#o.engine.listeningSince ?? this.#now());
        if (!this.#owed.length) await this.#last(kept, start, true).catch((error: unknown) => { console.warn('recorded history: the minutes the page opened in could not be read:', error); });
        this.#o.late.say();
        if (this.#owed.length) this.#owed.unshift({ from: start, to: opened });
      }
      while (kept && this.#owed.length) {
        const stretches = this.#owed.splice(0);
        let left: Stretch[] = stretches, failed = true;
        try { ({ left, failed } = await this.#read(kept, stretches)); }
        catch (error) { console.warn('recorded history: what the page missed could not be read:', error); }
        // Kept for the next time the page is looked at, or wakes: not asked for over and over while the service is away. A page that slept
        // again since has woken again, and tries at once.
        const slept = this.#owed.length > 0;
        this.#owed.unshift(...left);
        if (failed && !slept) break;
      }
    } finally {
      // Past what was read the page counts every trade itself again, whatever became of the reading.
      this.#o.engine.refilledTo(this.#reached || minuteOf(this.#now()));
      if (!kept) this.#owed = [];
    }
  }

  /** Reads what was missed over `stretches`: what is left of it, and whether that is because the service could not be read. */
  async #read(kept: Recordings, stretches: readonly Stretch[]): Promise<{ left: Stretch[]; failed: boolean }> {
    const { engine, late, hours, retentionMs } = this.#o;
    const oldest = importSince(this.#now(), hours, retentionMs), wanted = stretches.filter(s => s.to > oldest), from = Math.min(...stretches.map(s => s.from));
    if (!wanted.length) { this.#reached = minuteOf(this.#now()); this.#o.done?.(from, oldest); return { left: [], failed: false }; }
    // From the start of the hour it broke off in, so the hour is taken whole and counts as read, and the minutes the service had not written
    // yet as the page opened come too. A phone's share is spent on the newest first, so the held minutes before cost what it slept through nothing.
    const since = Math.max(oldest, hourOf(Math.min(...wanted.map(s => s.from))));
    const total = await this.#pass(kept, since, wanted);
    let left = total.error || total.failed ? wanted : [], failed = left.length > 0;
    late.say();
    this.#o.done?.(from, since);
    const minutes = Math.round(wanted.reduce((ms, s) => ms + s.to - s.from, 0) / COLUMN_MS);
    if (failed) console.warn(`recorded history: ${minutes} minutes the page missed could not all be read, asked for again later`);
    else console.info(`recorded history: ${minutes} minutes the page missed read from ${total.hours} hours${total.over ? `, ${total.over} of them without all of their trades, past what this device holds` : ''}`);
    if (!failed) ({ left, failed } = await this.#last(kept, Math.max(since, this.#reached - LAST_MINUTES * COLUMN_MS)));
    late.say();
    return { left, failed };
  }

  /**
   * The minutes from `start` on that the service had not written yet, and the one the page woke or opened in: once the feeds have been back for
   * a whole minute. After an `opening` only of the hour under way: the one before is a whole file.
   */
  async #last(kept: Recordings, start: number, opening = false): Promise<{ left: Stretch[]; failed: boolean }> {
    const { engine } = this.#o;
    for (let i = 0; i < (opening ? OPENING_READS : LAST_READS); i++) {
      const now = this.#now(), at = Math.max(minuteOf(now), this.#reached + COLUMN_MS) + (opening ? OPENING_PUBLISHED_MS : PUBLISHED_MS);
      if (at > now) await this.#wait(at - now);
      // Asleep again meanwhile: these minutes are read with what it missed now.
      engine.beat();
      if (this.#owed.length) return { left: [{ from: start, to: this.#now() }], failed: false };
      const from = opening ? Math.max(start, hourOf(this.#now())) : start;
      if (opening && from > (engine.listeningSince ?? Infinity)) break;
      const last = await this.#pass(kept, from, [{ from, to: this.#now() }], opening ? 'opening' : 'wake'), listening = engine.listeningSince;
      if (last.error || last.failed) return { left: [{ from: start, to: this.#reached }], failed: true };
      if (listening !== null && listening < this.#reached && !this.#lacks(from, this.#reached, last.over > 0)) break;
    }
    return { left: [], failed: false };
  }

  /**
   * The hours the page lacks from `since` to now, those `stretches` touch whatever else it holds of them. `last`: a few minutes only, those the
   * page would have recorded itself had its feeds been there at once; they do not wait for room in the device's share.
   */
  async #pass(kept: Recordings, since: number, stretches: readonly Stretch[], last?: 'wake' | 'opening'): Promise<ImportTotals & { error?: string }> {
    const { engine, late, url, share } = this.#o, now = this.#now(), epoch = kept.writeEpoch(), again = new Set<number>();
    this.#reached = minuteOf(now);
    for (const s of stretches) for (let h = hourOf(Math.max(s.from, since)); h < s.to; h += HOUR_MS) again.add(h);
    const { columns, coverage } = engine.heldFrom(since), held = engine.workHeld;
    const done = await importHistory({
      url, since, now, held: heldOf(columns, coverage, kept.importedHours(), again), work: refillWork(share, held, last ? 0 : this.#beyond),
      budgetMs: 0, latestMs: 10_000, retryMs: this.#o.retryMs ?? (last === 'opening' ? OPENING_RETRY_MS : RETRY_MS), fetcher: this.#o.fetcher ?? fresh,
      ...(last === 'opening' ? { newest: OPENING_BYTES } : {}),
      add: taken => { for (const c of taken) this.#books.add(c.inst); return late.addColumns(kept, taken); },
      addRows: async rows => {
        for (const row of rows.coverage) this.#trades.add(row.inst);
        const count = await late.addRows(kept, rows);
        if (rows.hour !== null) { this.#o.read?.(rows.hour, rows.hour >= since); late.landed(rows.hour); }
        return count;
      },
      foundLate: found => this.#o.found?.(found.steps, found.tiles),
    });
    const total = done.rest ? await done.rest : done;
    // An hour read from inside it is not marked: the minutes before may be another visit's to read.
    const whole = total.read.filter(hour => hour >= since);
    if (whole.length) void kept.markImported(whole, epoch);
    this.#beyond += Math.max(0, Math.min(engine.workHeld - held, engine.workHeld - share));
    return total;
  }

  /** Whether a minute of [from, to) is still missing for a market this page listens to and the service records; `light`: its trades are not asked about. */
  #lacks(from: number, to: number, light: boolean): boolean {
    const { columns, coverage } = this.#o.engine.heldFrom(from), listening = new Set(this.#o.engine.listening), samples = new Map<string, number>(), spans = new Map<string, Stretch[]>();
    for (const { instrumentId, column } of columns) samples.set(`${instrumentId}|${column.t}`, column.n);
    for (const row of coverage) { const list = spans.get(row.inst); if (list) list.push(row); else spans.set(row.inst, [row]); }
    for (let t = from; t < to; t += COLUMN_MS) for (const id of listening) {
      if (this.#books.has(id) && (samples.get(`${id}|${t}`) ?? 0) < HELD_SAMPLES) return true;
      if (!light && this.#trades.has(id) && !holdsTrades(spans.get(id) ?? [], t, t + COLUMN_MS)) return true;
    }
    return false;
  }
}
