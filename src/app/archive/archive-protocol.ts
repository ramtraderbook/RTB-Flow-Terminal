/** What the page and the long history's worker say to each other (`archive-client.ts`, `archive.worker.ts`). */
import type { ColumnsFrame } from '../../shared/columns.ts';
import type { ArchiveChange, HeldWindow } from './archive-source.ts';
import type { TilesInfo } from './tiles.ts';

export type ArchiveIn =
  | { type: 'init'; base: string; info: TilesInfo; silent?: boolean; sameOriginOnly?: boolean }
  | { type: 'info'; info: TilesInfo | null; silent?: boolean }
  | { type: 'view'; stepMs: number; windows: HeldWindow[]; focus?: HeldWindow }
  | { type: 'extend'; id: number; frame: ColumnsFrame; from: number; to: number; stepMs: number; grids?: Readonly<Record<string, number>>; gapsOnly?: boolean; cacheOnly?: boolean; onlyIds?: string[] };
export type ArchiveOut =
  | { type: 'change'; change: ArchiveChange }
  | { type: 'extended'; id: number; frame: ColumnsFrame }
  | { type: 'failed'; id: number; error: string };

/** The buffers of a frame's columns, each once: handed over instead of copied. */
export function buffersOf(frame: ColumnsFrame): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const set of frame.instruments) for (const array of [set.bins, set.bid, set.ask, set.lt]) if (array?.buffer instanceof ArrayBuffer) buffers.add(array.buffer);
  return [...buffers];
}
