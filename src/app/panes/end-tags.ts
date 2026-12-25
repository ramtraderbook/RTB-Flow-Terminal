/**
 * The figures at the ends of a pane's lines, on a phone: each a tag in the 34 px price strip at its line's height, as the map's price has one, so that a
 * line is read where it is and nothing lies over the candles. Pure here; the drawing is the pane's (lower-panes.ts `endTags`).
 */
export interface EndTag { y: number; text: string; color: string }

/** A tag's height, and how far apart two of them stand. */
export const TAG_H = 14, TAG_STEP = 15;

/**
 * Where the tags stand, top to bottom: each at its line's height, one that would lie over another pushed down, and all of them lifted back up from the
 * floor. None where they would not fit one under the other: a pile of figures says less than the lines alone.
 */
export function placeTags(tags: readonly EndTag[], height: number): EndTag[] {
  const room = height - 2 * (TAG_H / 2 + 1);
  if ((tags.length - 1) * TAG_STEP > room) return [];
  const out = tags.map(tag => ({ ...tag })).sort((a, b) => a.y - b.y), least = TAG_H / 2 + 1;
  for (const [k, tag] of out.entries()) tag.y = Math.max(tag.y, k ? out[k - 1]!.y + TAG_STEP : least);
  for (let k = out.length - 1, floor = height - least; k >= 0; k--) { out[k]!.y = Math.min(out[k]!.y, floor); floor = out[k]!.y - TAG_STEP; }
  return out;
}

/** A figure in at most five characters, the most the strip holds: "262.6K" is "263K" there, "−3.21K" is "−3.2K". One that is shorter stays as it is. */
export function short(text: string): string {
  const m = /^([+−-]?)(\d+)\.(\d+)([A-Z%]?)$/.exec(text);
  if (text.length <= 5 || !m) return text;
  const [, sign, whole, rest, unit] = m as unknown as [string, string, string, string, string], value = Number(`${whole}.${rest}`);
  // One decimal fewer at a time: rounding up may add a figure in front ("99.95%" is "100%").
  for (let digits = rest.length - 1; digits > 0; digits--) { const out = `${sign}${value.toFixed(digits)}${unit}`; if (out.length <= 5) return out; }
  return `${sign}${value.toFixed(0)}${unit}`;
}
