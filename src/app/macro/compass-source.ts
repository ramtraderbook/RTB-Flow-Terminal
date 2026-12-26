import { FREE_PASS } from '../plus/config.ts';
import { positionsRead, type PositionsFetch } from '../positions/source.ts';
import { DAY } from './candles.ts';
import { readCompass, type CompassFile } from './compass-file.ts';

/**
 * Where the Compass's file comes from: the levels service, for everyone and without a pass. It changes once a day, just after midnight UTC, so one read
 * lasts until then; the day under way is told from the price by the file itself.
 *
 * `loading`: the first read is on its way. `ready`: there is a file. `waiting`: the service has none yet. `absent`: this service has no Compass.
 * `failed`: it could not be read. All but the first two are asked again after a while.
 */
export type CompassState = 'loading' | 'ready' | 'waiting' | 'absent' | 'failed';
/** Where the files made of Bitcoin's daily closes lie (the Compass's, Horizon's). */
export interface DailyFiles {
  /** The levels file's address: they lie beside it. */
  levelsUrl(): string;
  /** A file beside the page that stands in where the service has none: on a page served from this computer, else null. */
  near(name: 'compass' | 'horizon'): string | null;
}

/** `…/v1/btc/liquidations.json` → `…/v1/plus/btc/compass-open.json`. */
export function compassUrl(levelsUrl: string): string | null { const m = /^(.*)\/v1\/[a-z0-9]+\/liquidations\.json$/.exec(levelsUrl); return m ? `${m[1]}/v1/plus/btc/compass-open.json` : null; }

/** Asked again after this: a read that failed, a day that is over but not in the file yet, and a service without a Compass. */
const FAILED_MS = 60_000, LATE_MS = 5 * 60_000, ABSENT_MS = 30 * 60_000;

export class CompassSource {
  #file: CompassFile | null = null; #state: CompassState = 'loading'; #busy = false; #again = 0;
  readonly #told = new Set<() => void>();
  constructor(private files: DailyFiles, private fetch: PositionsFetch = positionsRead('no-cache'), private near: (url: string) => Promise<unknown> = nearby, private now: () => number = Date.now) {}

  get file(): CompassFile | null { return this.#file; }
  get state(): CompassState { return this.#state; }
  listen(told: () => void): () => void { this.#told.add(told); return () => { this.#told.delete(told); }; }

  /** Ask for it where it is due: none held, or a finished day missing in it. Called with every change of the page. */
  want(): void { const now = this.now(); if (!this.#busy && now >= this.#again && !(this.#file && now < this.#file.asOf + 2 * DAY)) void this.#read(); }
  async #read(): Promise<void> {
    this.#busy = true; if (!this.#file) this.#set('loading');
    let file: CompassFile | null = null, state: CompassState = 'failed', wait = FAILED_MS;
    try {
      const url = compassUrl(this.files.levelsUrl()), answer = url ? await this.fetch(url, FREE_PASS, false) : { status: 404, body: null };
      if (answer.status === 200) file = readCompass(answer.body);
      else if (answer.status === 503) { state = 'waiting'; wait = Math.min(ABSENT_MS, Math.max(5_000, (answer.retryAfter ?? 60) * 1000)); }
      else if (answer.status === 404) { state = 'absent'; wait = ABSENT_MS; }
    } catch { /* no answer: asked again */ }
    const near = file ? null : this.files.near('compass'); if (near) try { file = readCompass(await this.near(near)); } catch { /* there is none */ }
    // What is held stays where nothing newer came: a day old, it still says today's reading.
    this.#busy = false; if (file && (!this.#file || file.asOf >= this.#file.asOf)) this.#file = file;
    this.#again = this.now() + (file && !near ? LATE_MS : wait); this.#set(this.#file ? 'ready' : state);
  }
  #set(state: CompassState): void { this.#state = state; for (const told of this.#told) told(); }
}
export const nearby = async (url: string): Promise<unknown> => { const answer = await fetch(url, { cache: 'no-cache' }); if (!answer.ok) throw new Error(String(answer.status)); return answer.json(); };
