import type { Engine } from '../../shared/engine.ts';
import type { TilesInfo } from '../archive/tiles.ts';
import type { Recordings } from './idb.ts';
import type { FeedsOut } from './protocol.ts';
import type { HistoryRows } from './history-import.ts';

type LateWord = Extract<FeedsOut, { type: 'late' }>;

/**
 * The page hears of the hours that come in late this long after the first of them, then after 4 s, 8 s, and every 16 s at most, and once more
 * when no more will come: each word of it makes every pane ask again, so a slow line costs a few rounds of questions rather than one an hour.
 */
const LATE_FIRST_MS = 800, LATE_AGAIN_MS = 2_500, LATE_MOST_MS = 8_000;
/**
 * The hours of the recorded history that come in once the engine runs: into it and its recordings, and the page told where they are, several
 * at a time.
 */
export class LateHours {
  /** The engine has its recordings: what the import adds from here on goes to it. */
  on = false;
  #from = Infinity; #to = -Infinity; #found: { tiles: TilesInfo | null; hourBooks: boolean } | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null; #saidAt = -Infinity; #again = LATE_AGAIN_MS;
  /** `tell`: the page's word of them (browser/protocol.ts `late`). */
  constructor(private readonly engine: Engine, private readonly tell: (word: LateWord) => void) {}

  begin(): void { this.on = true; }
  addColumns(kept: Recordings, columns: Parameters<Recordings['importColumns']>[0]): number {
    const taken = this.engine.lateColumns(columns);
    for (const { inst, step, column } of taken) kept.columns.save(inst, column, step);
    return taken.length;
  }
  async addRows(kept: Recordings, rows: HistoryRows): Promise<number> {
    const taken = kept.lateRows(rows, this.engine.holds);
    await this.engine.lateRows(taken, () => new Promise<void>(resolve => setTimeout(resolve, 0)));
    return Object.values(taken).reduce((sum, list: readonly unknown[]) => sum + list.length, 0);
  }
  landed(hour: number): void { this.#from = Math.min(this.#from, hour); this.#to = Math.max(this.#to, hour + 3_600_000); this.#soon(); }
  found(tiles: TilesInfo | null, hourBooks: boolean): void { this.#found = { tiles, hourBooks }; this.#soon(); }
  #soon(): void { this.#timer ??= setTimeout(() => this.say(), Math.max(LATE_FIRST_MS, this.#saidAt + this.#again - performance.now())); }
  /** Tell the page now what it has not heard of yet, if anything. */
  say(): void {
    if (this.#timer) clearTimeout(this.#timer); this.#timer = null;
    const any = this.#to > this.#from, found = this.#found;
    if (!any && !found) return;
    if (this.#saidAt > -Infinity) this.#again = Math.min(LATE_MOST_MS, this.#again * 2);
    this.#saidAt = performance.now();
    this.tell({ type: 'late', from: any ? this.#from : 0, to: any ? this.#to : 0, ...(found ?? {}) });
    this.#from = Infinity; this.#to = -Infinity; this.#found = null;
  }
}
