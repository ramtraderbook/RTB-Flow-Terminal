import { isRefusal } from '../liq-history.ts';
import { planLink } from '../inner/feed.ts';
import { horizonEnt, horizonInPlus } from '../plus/config.ts';
import { dataLink } from '../plus/link.ts';
import { linkedPositionsFetch, positionsRead, type PositionsFetch } from '../positions/source.ts';
import { DAY } from './candles.ts';
import { nearby, type CompassState, type DailyFiles } from './compass-source.ts';
import { readHorizon, type HorizonFile } from './horizon-file.ts';

/**
 * Where Horizon's file comes from: the levels service, for members alone, by a pass of its level and the link of that plan (`horizonEnt`). Without one
 * nothing is asked and nothing is held (`locked`); what was read goes the moment the pass does. The other states are the Compass's (compass-source.ts). It is
 * made once a day, just after midnight UTC, so one read lasts until then. A file that is not as it should be is as good as none: `absent`.
 */
export type HorizonState = 'locked' | CompassState;
export interface HorizonAccess extends DailyFiles {
  /** The pass, where its level is at least `ent`, or Plus's where none is named. */
  pass(now: number, ent?: number): string | null;
  /** The gate refused this pass. */
  refused(pass: string): void;
}

/** `…/v1/btc/liquidations.json` → `…/v1/plus/btc/horizon.json`. */
export const horizonUrl = (levelsUrl: string): string | null => { const m = /^(.*)\/v1\/[a-z0-9]+\/liquidations\.json$/.exec(levelsUrl); return m ? `${m[1]}/v1/plus/btc/horizon.json` : null; };

/** Asked again after this: a read that failed, a day that is over but not in the file yet, and a service without a Horizon. */
const FAILED_MS = 60_000, LATE_MS = 5 * 60_000, ABSENT_MS = 30 * 60_000;

export class HorizonSource {
  #file: HorizonFile | null = null; #state: HorizonState = 'locked'; #busy = false; #again = 0; #refused: string | null = null;
  readonly #told = new Set<() => void>(); readonly #fetch: PositionsFetch;
  constructor(private access: HorizonAccess, fetch?: PositionsFetch, private near: (url: string) => Promise<unknown> = nearby, private now: () => number = Date.now) {
    this.#fetch = fetch ?? linkedPositionsFetch(horizonInPlus() ? dataLink() : planLink(() => access.levelsUrl()), positionsRead, () => this.#pass());
  }
  #pass(): string | null { const pass = this.access.pass(this.now(), horizonEnt()); return pass !== null && pass !== this.#refused ? pass : null; }

  /** Whether a pass opens it now. */
  get open(): boolean { return this.#pass() !== null; }
  get file(): HorizonFile | null { return this.open ? this.#file : null; }
  get state(): HorizonState { return this.open ? this.#state === 'locked' ? 'loading' : this.#state : 'locked'; }
  /** Whether the file is older than it should ever be: a day has closed since, and another one is over. */
  get late(): boolean { const { file } = this; return file !== null && this.now() >= file.asOf + 2 * DAY; }
  listen(told: () => void): () => void { this.#told.add(told); return () => { this.#told.delete(told); }; }

  /** Ask for it where it is due: a member's, and none held or a day closed since. Called with every change of the page. */
  want(): void {
    const now = this.now(), pass = this.#pass();
    if (pass === null) { if (this.#file || this.#state !== 'locked') { this.#file = null; this.#again = 0; this.#set('locked'); } return; }
    if (this.#busy || now < this.#again || (this.#file && now < this.#file.asOf + DAY)) return;
    void this.#read(pass);
  }
  async #read(pass: string): Promise<void> {
    this.#busy = true; if (!this.#file) this.#set('loading');
    let file: HorizonFile | null = null, state: HorizonState = 'failed', wait = FAILED_MS;
    try {
      const url = horizonUrl(this.access.levelsUrl()), answer = url ? await this.#fetch(url, pass, false) : { status: 404, body: null };
      if (this.#pass() !== pass) return;
      if (isRefusal(answer)) { this.#refused = pass; this.#file = null; this.#set('locked'); this.access.refused(pass); return; }
      if (answer.status === 200) file = readHorizon(answer.body);
      if (answer.status === 503) { state = 'waiting'; wait = Math.min(ABSENT_MS, Math.max(5_000, (answer.retryAfter ?? 60) * 1000)); }
      else if (answer.status === 404 || (answer.status === 200 && !file)) { state = 'absent'; wait = ABSENT_MS; }
    } catch { /* no answer: asked again */ } finally { this.#busy = false; }
    const near = file ? null : this.access.near('horizon');
    if (near) { this.#busy = true; try { file = readHorizon(await this.near(near)); } catch { /* there is none */ } finally { this.#busy = false; } if (this.#pass() !== pass) return; }
    // What is held stays where nothing newer came: some days old, it still says what it said, and that it is late.
    if (file && (!this.#file || file.asOf >= this.#file.asOf)) this.#file = file;
    this.#again = this.now() + (file && !near ? LATE_MS : wait); this.#set(this.#file ? 'ready' : state);
  }
  #set(state: HorizonState): void { this.#state = state; for (const told of this.#told) told(); }
}
