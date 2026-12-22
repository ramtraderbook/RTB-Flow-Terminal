/**
 * The long history (`archive-source.ts`) as the page holds it: its files are fetched, read and merged in a worker of its own, so a view over
 * weeks costs the page's thread nothing (read there, hundreds of windows of eleven books froze the screen for seconds at each change of zoom
 * level; Karl, 2026-12-07). The worker is started once the service says it has tiles. Where there is none to start (a test, a browser that
 * refuses it) the page does the work itself; one that fails later leaves the engine's own columns.
 */
import type { ColumnsFrame } from '../../shared/columns.ts';
import { buffersOf, type ArchiveIn, type ArchiveOut } from './archive-protocol.ts';
import { ArchiveColumns, type ArchiveChange, type HeldWindow, type TileFetch } from './archive-source.ts';
import type { TilesInfo } from './tiles.ts';

const MINUTE = 60_000;

export interface ArchiveWorker { postMessage(message: ArchiveIn, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<ArchiveOut>) => void) | null; onerror: ((event: ErrorEvent) => void) | null }
const spawnWorker = (): ArchiveWorker | null => {
  if (typeof Worker === 'undefined') return null;
  try { return new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' }) as unknown as ArchiveWorker; } catch { return null; }
};

export class ArchiveClient {
  #info: TilesInfo | null = null;
  #worker: ArchiveWorker | null = null;
  /** The page's own, where there is no worker. */
  #here: ArchiveColumns | null = null;
  #failed = false;
  #next = 0;
  #waiting = new Map<number, { resolve: (frame: ColumnsFrame) => void; reject: (error: Error) => void }>();
  #view: { stepMs: number; windows: readonly HeldWindow[]; focus?: HeldWindow } = { stepMs: 0, windows: [] };
  /** Said when files have come that answers could now use (`ArchiveColumns.onChange`). */
  onChange: ((change: ArchiveChange) => void) | null = null;

  constructor(private readonly base: string, private readonly spawn: () => ArchiveWorker | null = spawnWorker, private readonly fetchTile?: TileFetch, private readonly sameOriginOnly = false) {}

  /** The service's `tiles` section, or null when it has none. `silent`: skip emitting the whole-view `onChange(null)` invalidation. */
  setInfo(info: TilesInfo | null, silent = false): void {
    this.#info = info;
    if (this.#here) { this.#here.setInfo(info, silent); return; }
    if (this.#worker) { this.#post({ type: 'info', info, ...(silent ? { silent: true } : {}) }); return; }
    if (!info || this.#failed || !this.base) return;
    const worker = this.spawn();
    if (!worker) {
      this.#here = new ArchiveColumns(this.base, this.fetchTile);
      this.#here.onChange = change => this.onChange?.(change);
      this.#here.setInfo(info, silent);
      this.#sayView();
      return;
    }
    this.#worker = worker;
    worker.onmessage = event => {
      const message = event.data;
      if (message.type === 'change') { this.onChange?.(message.change); return; }
      const call = this.#waiting.get(message.id);
      this.#waiting.delete(message.id);
      if (message.type === 'extended') call?.resolve(message.frame); else call?.reject(new Error(message.error));
    };
    worker.onerror = event => {
      console.warn('long history:', event.message);
      // Its questions' arrays went with it: they are asked again, and answered by the engine alone from here on.
      this.#failed = true; this.#worker = null;
      const calls = [...this.#waiting.values()];
      this.#waiting.clear();
      for (const call of calls) call.reject(new Error(event.message || 'archive'));
    };
    this.#post({ type: 'init', base: this.base, info, ...(silent ? { silent: true } : {}), ...(this.sameOriginOnly ? { sameOriginOnly: true } : {}) });
    this.#sayView();
  }

  /** Where the archive's depth begins (its oldest window), or null when there is none. */
  first(): number | null { return this.#info && !this.#failed ? this.#info.first : null; }
  /** The archive's finest window (ms), or null when there is none. */
  minStepMs(): number | null { return this.#info && !this.#failed ? this.#info.levels[0]! * MINUTE : null; }
  /** Whether the archive knows its tiles and serves `stepMs` directly (not failed, level present in `latest.json`). */
  supports(stepMs: number): boolean {
    if (!this.#info || this.#failed) return false;
    const level = Math.round(stepMs / MINUTE);
    return level * MINUTE === stepMs && this.#info.levels.includes(level);
  }

  /** The step the map reads now and the windows it holds there (`ArchiveColumns.view`); each frame may say it, and the same again is not sent. */
  view(stepMs: number, windows: readonly HeldWindow[], focus?: HeldWindow): void {
    const had = this.#view;
    const sameFocus = (!focus && !had.focus) || (Boolean(focus && had.focus) && focus!.from === had.focus!.from && focus!.to === had.focus!.to);
    if (had.stepMs === stepMs && sameFocus && had.windows.length === windows.length && had.windows.every((w, i) => w.from === windows[i]!.from && w.to === windows[i]!.to)) return;
    this.#view = { stepMs, windows: windows.map(w => ({ from: w.from, to: w.to })), ...(focus ? { focus: { from: focus.from, to: focus.to } } : {}) };
    this.#sayView();
  }

  #sayView(): void {
    const { stepMs, windows, focus } = this.#view;
    if (!stepMs) return;
    if (this.#here) this.#here.view(stepMs, windows, focus);
    else this.#post({ type: 'view', stepMs, windows: [...windows], ...(focus ? { focus } : {}) });
  }

  /** The engine's answer with the windows before its data filled from the archive (`ArchiveColumns.extend`). The frame is handed over: use the one that comes back. */
  async extend(frame: ColumnsFrame, from: number, to: number, stepMs: number, grids?: Readonly<Record<string, number>>, gapsOnly = false, cacheOnly = false, onlyIds?: readonly string[]): Promise<ColumnsFrame> {
    if (this.#here) return this.#here.extend(frame, from, to, stepMs, grids, gapsOnly, cacheOnly, onlyIds);
    // A step the archive does not keep, or a question wholly after it, is the engine's alone.
    const supported = this.#info ? (this.#info.levels.includes(stepMs / MINUTE) || (gapsOnly && stepMs === MINUTE && this.#info.levels.includes(2))) : false;
    if (!this.#worker || !this.#info || !supported || to <= this.#info.first) return frame;
    const id = ++this.#next;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#post({ type: 'extend', id, frame, from, to, stepMs, ...(grids ? { grids } : {}), ...(gapsOnly ? { gapsOnly: true } : {}), ...(cacheOnly ? { cacheOnly: true } : {}), ...(onlyIds ? { onlyIds: [...onlyIds] } : {}) }, buffersOf(frame));
    });
  }

  #post(message: ArchiveIn, transfer: Transferable[] = []): void { this.#worker?.postMessage(message, transfer); }
}
