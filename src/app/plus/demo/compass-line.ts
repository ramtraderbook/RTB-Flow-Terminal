/**
 * The example that the Compass's pictures draw (the one in what Plus adds, compass.ts, and the guide's, guide/figures.ts): a line of readings
 * through seven zones, then a price supposed on a day to come. All of it is an invention, and the zones are as tall as one another here: where
 * the real ones meet and what they read comes with a member's file alone (macro/compass-source.ts), so nothing of either can be read off it.
 * One clock runs it, 0 to 1, and everything the pictures move asks here, so that line, needle, marks and names agree.
 */
/** The line, as shares of the dial (0 its left end, 1 its right): it turns at each of these, evenly spaced in time; and what the supposed price reads. */
export const LINE: readonly number[] = [0.5, 0.63, 0.55, 0.93, 0.6, 0.37, 0.46, 0.07, 0.22], SUPPOSED = 0.5, TODAY = LINE[LINE.length - 1]!;
export const ZONES = [0, 1, 2, 3, 4, 5, 6] as const, ZONE_COUNT = ZONES.length;
/** The moments: the line has come to today, a price is asked about, it is read, the picture fades, and it starts anew. */
export const ENDS = 0.52, ASKS = 0.6, READ = 0.69, FADES = 0.95, ANEW = 0.97;
/** A stretch of the movement: the needle goes from one place to another between two moments, slowly at both ends. */
export interface Leg { readonly t0: number; readonly t1: number; readonly a: number; readonly b: number }
export const LEGS: readonly Leg[] = [
  ...LINE.slice(1).map((b, i): Leg => ({ t0: ENDS * i / (LINE.length - 1), t1: ENDS * (i + 1) / (LINE.length - 1), a: LINE[i]!, b })),
  { t0: ENDS, t1: ASKS, a: TODAY, b: TODAY }, { t0: ASKS, t1: READ, a: TODAY, b: SUPPOSED }, { t0: READ, t1: ANEW, a: SUPPOSED, b: SUPPOSED }, { t0: ANEW, t1: 1, a: LINE[0]!, b: LINE[0]! },
];
export const eased = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;
export const zoneAt = (q: number): (typeof ZONES)[number] => Math.min(ZONE_COUNT - 1, Math.max(0, Math.ceil(q * ZONE_COUNT - 1e-9) - 1)) as (typeof ZONES)[number];
/** Where the needle is at a moment, how much of the line there is by then (0 to 1), and how high the line is at a share of its days. */
export const needleAt = (u: number): number => { const l = LEGS.find(q => u < q.t1) ?? LEGS[LEGS.length - 1]!; return l.a + (l.b - l.a) * eased((u - l.t0) / (l.t1 - l.t0)); };
export const knownAt = (u: number): number => u >= ANEW ? 0 : Math.min(1, u / ENDS);
export const lineAt = (share: number): number => { const k = Math.min(LINE.length - 2, Math.floor(share * (LINE.length - 1))); return LINE[k]! + (LINE[k + 1]! - LINE[k]!) * eased(share * (LINE.length - 1) - k); };
/** The moment within a leg at which it is at `q`; null where it never is. */
const crosses = (l: Leg, q: number): number | null => (q - l.a) * (q - l.b) >= 0 ? null : l.t0 + (l.t1 - l.t0) * Math.acos(1 - 2 * (q - l.a) / (l.b - l.a)) / Math.PI;
/** The zones the needle passes through, each from its moment on. */
export function passes(): { at: number; zone: number }[] {
  const out: { at: number; zone: number }[] = [{ at: 0, zone: zoneAt(LINE[0]!) }];
  for (const l of LEGS) {
    const met = ZONES.slice(1).flatMap(k => { const at = crosses(l, k / ZONE_COUNT); return at === null ? [] : [{ at, zone: l.b > l.a ? k : k - 1 }]; });
    out.push(...met.sort((x, y) => x.at - y.at));
  }
  return out;
}
/** The signals along the line, by their share of its days: the first time it comes into each of the two outer zones of either side. */
export function signals(): { at: number; edge: number; deep: boolean }[] {
  return ([[5, true], [6, true], [2, false], [1, false]] as const).flatMap(([k, up]) => {
    for (const l of LEGS.slice(0, LINE.length - 1)) { const at = crosses(l, k / ZONE_COUNT); if (at !== null && l.b > l.a === up) return [{ at: at / ENDS, edge: k / ZONE_COUNT, deep: k === 1 || k === 6 }]; }
    return [];
  });
}
