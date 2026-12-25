import { isRefusal } from '../liq-history.ts';
import { dataLink } from '../plus/link.ts';
import { linkedPositionsFetch, positionsRead, type PositionsFetch } from '../positions/source.ts';
import { DAY } from './candles.ts';
import { readCompass, type CompassFile } from './compass-file.ts';

/**
 * Where the Compass's file comes from: the levels service, for members alone, through the tab's data link as every members' file (plus/link.ts). Without a
 * pass of Plus's level nothing is asked and nothing is held: what was read goes the moment the pass does. The file changes once a day, just after
 * midnight UTC, so one read lasts until then; the day under way is told from the price by the file itself.
 *
 * `locked`: no pass opens it. `loading`: the first read is on its way. `ready`: there is a file. `waiting`: the service has none yet. `absent`: this
 * service has no Compass. `failed`: it could not be read. All but the first two are asked again after a while.
 */
export type CompassState = 'locked' | 'loading' | 'ready' | 'waiting' | 'absent' | 'failed';
export interface CompassAccess {
  /** The pass, where its level is at least `ent`, or Plus's where none is named: that opens the Compass. */
  pass(now: number, ent?: number): string | null;
  /** The gate refused this pass. */
  refused(pass: string): void;
  /** The levels file's address: the Compass lies beside it. */
  levelsUrl(): string;
  /** A members' file beside the page that stands in where the service has none (the Compass's, Horizon's): on a page served from this computer, else null. */
  near(name: 'compass' | 'horizon'): string | null;
}

/** `…/v1/btc/liquidations.json` → `…/v1/plus/btc/compass.json`. */
export function compassUrl(levelsUrl: string): string | null { const m = /^(.*)\/v1\/[a-z0-9]+\/liquidations\.json$/.exec(levelsUrl); return m ? `${m[1]}/v1/plus/btc/compass.json` : null; }

/** Asked again after this: a read that failed, a day that is over but not in the file yet, and a service without a Compass. */
const FAILED_MS = 60_000, LATE_MS = 5 * 60_000, ABSENT_MS = 30 * 60_000;

export class CompassSource {
  #file: CompassFile | null = null; #state: CompassState = 'locked'; #busy = false; #again = 0; #refused: string | null = null;
  readonly #told = new Set<() => void>(); readonly #fetch: PositionsFetch;
  constructor(private access: CompassAccess, fetch?: PositionsFetch, private near: (url: string) => Promise<unknown> = nearby, private now: () => number = Date.now) {
    this.#fetch = fetch ?? linkedPositionsFetch(dataLink(), positionsRead, () => this.#pass());
  }
  #pass(): string | null { const pass = this.access.pass(this.now()); return pass !== null && pass !== this.#refused ? pass : null; }

  /** Whether a pass opens it now. */
  get open(): boolean { return this.#pass() !== null; }
  get file(): CompassFile | null { return this.open ? this.#file : null; }
  get state(): CompassState { return this.open ? this.#state === 'locked' ? 'loading' : this.#state : 'locked'; }
  listen(told: () => void): () => void { this.#told.add(told); return () => { this.#told.delete(told); }; }

  /** Ask for it where it is due: a member's, and none held or a finished day missing in it. Called with every change of the page. */
  want(): void {
    const now = this.now(), pass = this.#pass();
    if (pass === null) { if (this.#file || this.#state !== 'locked') { this.#file = null; this.#again = 0; this.#set('locked'); } return; }
    if (this.#busy || now < this.#again || (this.#file && now < this.#file.asOf + 2 * DAY)) return;
    void this.#read(pass);
  }
  async #read(pass: string): Promise<void> {
    this.#busy = true; if (!this.#file) this.#set('loading');
    let file: CompassFile | null = null, state: CompassState = 'failed', wait = FAILED_MS;
    try {
      const url = compassUrl(this.access.levelsUrl()), answer = url ? await this.#fetch(url, pass, false) : { status: 404, body: null };
      if (this.#pass() !== pass) return;
      if (isRefusal(answer)) { this.#refused = pass; this.#file = null; this.#set('locked'); this.access.refused(pass); return; }
      if (answer.status === 200) file = readCompass(answer.body);
      else if (answer.status === 503) { state = 'waiting'; wait = Math.min(ABSENT_MS, Math.max(5_000, (answer.retryAfter ?? 60) * 1000)); }
      else if (answer.status === 404) { state = 'absent'; wait = ABSENT_MS; }
    } catch { /* no answer: asked again */ } finally { this.#busy = false; }
    const near = file ? null : this.access.near('compass');
    if (near) { this.#busy = true; try { file = readCompass(await this.near(near)); } catch { /* there is none */ } finally { this.#busy = false; } if (this.#pass() !== pass) return; }
    // What is held stays where nothing newer came: a day old, it still says today's reading.
    if (file && (!this.#file || file.asOf >= this.#file.asOf)) this.#file = file;
    this.#again = this.now() + (file && !near ? LATE_MS : wait); this.#set(this.#file ? 'ready' : state);
  }
  #set(state: CompassState): void { this.#state = state; for (const told of this.#told) told(); }
}
export const nearby = async (url: string): Promise<unknown> => { const answer = await fetch(url, { cache: 'no-cache' }); if (!answer.ok) throw new Error(String(answer.status)); return answer.json(); };
