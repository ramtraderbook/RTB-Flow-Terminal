import type { Days } from '../../macro/candles.ts';
import type { Turn } from '../../macro/turns.ts';
import { zigzag } from './stats.ts';

/**
 * What became of a shape every earlier time this coin made it. A shape is a run of neighbouring turns that pass a test; it is known only on the day
 * its last turn is, when price has gone back from it by as much as the turns are large, and what followed is counted from that day on, never from
 * the turn itself, which nobody could have bought. Beside it stands the same count after any run of as many turns. Pure; tests/kit-record.test.mts.
 */
export interface Found { readonly turns: readonly Turn[]; readonly known: number; readonly up: boolean }
export const SIZES: readonly number[] = [0.12, 0.22, 0.4];

/** The first day after a turn on which the close had gone `size` away from it, or -1. */
export function knownOn(days: Days, q: Turn, size: number): number {
  for (let i = q.day + 1; i < days.n; i++) { const g = Math.log(days.c[i]! / q.p); if (q.side === 'high' ? g <= -size : g >= size) return i; if (q.side === 'high' ? days.h[i]! > q.p : days.l[i]! < q.p) return -1; } return -1;
}

/** Every run of `k` neighbouring turns, at three sizes of turn, that `test` says points up or down; one a last turn. `null` from the test: not the shape. */
export function findAll(days: Days, turns: readonly Turn[], k: number, test: (q: readonly Turn[]) => boolean | null): Found[] {
  const out: Found[] = [], seen = new Set<number>();
  for (const size of SIZES) { const z = zigzag(turns, size); for (let i = 0; i + k <= z.length; i++) { const q = z.slice(i, i + k), last = q[k - 1]!; if (seen.has(last.day)) continue; const up = test(q); if (up === null) continue; const known = knownOn(days, last, size); if (known < 0) continue; seen.add(last.day); out.push({ turns: q, known, up }); } }
  return out.sort((a, b) => a.known - b.known);
}

/** How many of them price had gone the expected way after `within` days, of those as long ago as that. */
export function followed(days: Days, found: readonly Found[], within: number): { went: number; of: number } {
  let went = 0, of = 0; for (const f of found) { const end = f.known + within; if (end >= days.n) continue; of++; if ((days.c[end]! > days.c[f.known]!) === f.up) went++; } return { went, of };
}

/** The same count after any run of `k` turns, the way its last turn points: up from a low, down from a high. */
export function anyRun(days: Days, turns: readonly Turn[], k: number, within: number): { went: number; of: number } { return followed(days, findAll(days, turns, k, q => q[k - 1]!.side === 'low'), within); }
