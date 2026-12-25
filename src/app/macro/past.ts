import { t } from '../i18n.ts';
import type { Palette } from '../theme.ts';
import { DAY, type Days } from './candles.ts';
import { axisPrice, macroPrice } from './dates.ts';
import type { Tag } from './tags.ts';
import { heatInks } from './together-map.ts';
import type { Turn } from './turns.ts';

/**
 * The picture of a pop-up: the price over what the indicator read, on the same days. The great highs and lows are those of the price, marked and
 * named there by their year, and from each a hair line goes down to what was read on that day. At the right edge these readings stand together, the
 * highs' in one column and the lows' in another, and a line from today's reading runs through both: whether today is like the days of the highs,
 * like those of the lows or like neither is seen at once, and nothing has to be looked up. `pastOf` says where everything stands and knows no
 * page, `paintPast` draws it. tests/macro-past.test.mts.
 */
export interface PastOf {
  /** The coin's days up to the last one shown, and what was read on each. */
  readonly days: Days; readonly read: ArrayLike<number>;
  /** The day the needles stand on, and what to call it: "now", or the date where it is one of the past. */
  readonly day: number; readonly when: string;
  /** The day its rule was published on: 0 for one older than the coin, -1 where none is known. */
  readonly since: number;
  readonly tags: readonly Tag[];
  /** The lines its author drew; readings to write at its scale where round numbers would not do, the ones that matter most first. */
  readonly marks: readonly number[]; readonly steps?: readonly number[];
  /** Equal steps are equal numbers, equal multiples, or equal growth of what is read as a change (+100 % is a doubling); `near` spreads what lies close to the first of its author's lines, where only the side of it counts. */
  readonly scale: 'even' | 'multiple' | 'change' | 'near';
  say(v: number): string;
  /** The lines the chart draws over the price for it, by day; what stands in the upper row by name, the price first; and the name of the lower, with a shorter one for where it has no room. */
  readonly over: readonly ArrayLike<number>[]; readonly upper: readonly string[]; readonly lower: readonly [string, string];
}
export interface Box { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }
/** A word of the picture: `x` is its left edge, `y` its middle. */
export interface Word { readonly text: string; readonly x: number; readonly y: number; readonly w: number }
export interface Level { readonly v: number; readonly y: number; readonly text: string }
type Side = Turn['side'];
/** A great day: its place on the price and on the reading, and where its hair line begins, under its year where that hangs from it. */
export interface Spot { readonly tag: Tag; readonly x: number; readonly top: number; readonly foot: number; readonly from: number; readonly year: Word | null }
/** All that was read on the highs, or on the lows, from the lowest to the highest, with its name over it or under it. */
export interface Column { readonly side: Side; readonly x: number; readonly y0: number; readonly y1: number; readonly word: Word }
export interface Past {
  readonly w: number; /** The plot's edges: the scales stand left of it, the day shown and the two columns right of it. */ readonly left: number; readonly right: number;
  /** The first day shown and the one after the last. */ readonly first: number; readonly n: number;
  x(day: number): number; dayAt(x: number): number; /** The height of a price and of a reading. */ priceY(p: number): number; readY(v: number): number;
  readonly upper: readonly Word[]; readonly lower: Word; readonly prices: readonly Level[]; readonly marks: readonly Level[]; readonly levels: readonly Level[]; readonly axis: readonly Word[];
  readonly spots: readonly Spot[]; readonly columns: readonly Column[];
  /** The day the rule was published, with the word for it; null where there is none to show, or no room to say what the line is. */
  readonly published: { readonly x: number; readonly word: Word } | null;
  /** The day shown: its place in both rows, and what stands beside it. */
  readonly now: { readonly x: number; readonly top: number; readonly foot: number; readonly word: Word; readonly price: Word; readonly read: Word } | null;
}

/** The two rows (px) and all of it; in the upper some room is kept for the years over a high and under a low, in the lower for half a dot. */
export const PAST_H = 318, PRICE: readonly [number, number] = [15, 144], READ: readonly [number, number] = [170, 300];
/** Where the names of the rows, and the years along the foot, have their middle. */
const NAMED = 7, BETWEEN = READ[0] - 10, FOOT = PAST_H - 7;
const YEARS = 14, HALF = 6, SAMPLE = 14;
/** The columns: how wide, how far from the plot and from each other; and the room for a month and its year beside them. */
export const COLUMN = 9; const OFF = 11, APART = 5, MONTH = 48;

export const meets = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
export const boxOf = (q: Word, pad = 0): Box => ({ x0: q.x - pad, x1: q.x + q.w + pad, y0: q.y - 5.5 - pad, y1: q.y + 5.5 + pad });
/** A number at a scale, without the noughts that say nothing there: 7, not 7.00. */
export const plain = (text: string): string => text.replace(/(\.\d*?)0+(?!\d)/, '$1').replace(/\.(?!\d)/, '');

/** Round numbers between `lo` and `hi` that stand at least `apart` px from each other where the whole is `px` tall. */
export function roundsOf(lo: number, hi: number, px: number, multiple: boolean, apart: number): number[] {
  if (!(hi > lo) || (multiple && !(lo > 0))) return [];
  const out: number[] = [];
  if (multiple && hi / lo > 3) {
    const per = px / Math.log10(hi / lo), steps = per * 0.3 >= apart ? [1, 2, 5] : per * 0.47 >= apart ? [1, 3] : [1], every = Math.max(1, Math.ceil(apart / per));
    for (let e = Math.floor(Math.log10(lo)); e <= Math.log10(hi); e++) if (e % every === 0) for (const s of steps) { const v = Number((s * 10 ** e).toPrecision(3)); if (v >= lo && v <= hi) out.push(v); }
    return out;
  }
  const need = (hi - lo) * apart / px, e = 10 ** Math.floor(Math.log10(need)), step = [1, 2, 5, 10].find(s => s * e >= need * 0.999)! * e;
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9 && out.length < 40; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/** Where everything stands in a picture `w` px wide; null before it knows three days. `wide` measures a text. */
export function pastOf(q: PastOf, w: number, wide: (text: string, bold?: boolean) => number): Past | null {
  const { days, read, scale, say } = q, n = Math.min(days.n, read.length), least = scale === 'multiple' ? 0 : scale === 'change' ? -1 : -Infinity, on = (v: number | undefined): v is number => Number.isFinite(v) && v! > least, mid = q.marks[0] ?? 0;
  const f = scale === 'multiple' ? Math.log : scale === 'change' ? Math.log1p : scale === 'near' ? (v: number): number => Math.sign(v - mid) * Math.sqrt(Math.abs(v - mid)) : (v: number): number => v;
  let first = 0; while (first < n && !on(read[first])) first++; if (first > n - 3 || !(w > 200)) return null;
  const day = Math.min(q.day, n - 1), shown = on(read[day]) ? read[day]! : NaN, tags = q.tags.filter(g => g.day >= first && g.day < n && on(g.v));

  // The scale of the readings holds every great day, the lines its author drew and the day shown; of the rest all but the wildest hundredth at each end, which would flatten it.
  let count = 0; const all = new Float64Array(n - first); for (let i = first; i < n; i++) if (on(read[i])) all[count++] = f(read[i]!); const sorted = all.subarray(0, count).sort();
  let lo = sorted[Math.floor(count * 0.01)]!, hi = sorted[Math.ceil(count * 0.99) - 1]!; for (const v of [...tags.map(g => g.v), ...q.marks, shown]) if (on(v)) { lo = Math.min(lo, f(v)); hi = Math.max(hi, f(v)); } if (!(hi > lo)) { lo -= 0.5; hi += 0.5; }
  let p0 = Infinity, p1 = 0; for (let i = first; i < n; i++) { p0 = Math.min(p0, days.l[i]!); p1 = Math.max(p1, days.h[i]!); } const span = Math.log(p1 / p0) || 1;
  const topY = PRICE[0] + YEARS, tall = PRICE[1] - YEARS - topY, priceY = (p: number): number => topY + (1 - Math.log(p / p0) / span) * tall, readTall = READ[1] - READ[0] - 2 * HALF, readY = (v: number): number => READ[0] + HALF + (1 - (f(v) - lo) / (hi - lo)) * readTall;

  // The numbers at the left: round prices, the author's lines, and round readings only where those leave the scale open.
  const prices = roundsOf(p0, p1, tall, true, 26).map((v): Level => ({ v, y: priceY(v), text: `$${axisPrice(v)}` })), marks = q.marks.filter(on).map((v): Level => ({ v, y: readY(v), text: plain(say(v)) })), levels: Level[] = [];
  const back = scale === 'multiple' ? Math.exp : scale === 'change' ? Math.expm1 : scale === 'near' ? (v: number): number => mid + Math.sign(v) * v * v : (v: number): number => v, nought = scale === 'multiple' ? plain(say(0)) : '';
  for (const v of q.steps?.filter(on) ?? roundsOf(back(lo), back(hi), readTall, scale === 'multiple', 32)) { const y = readY(v), text = plain(say(v)); if (y > READ[0] && y < READ[1] && text !== nought && ![...marks, ...levels].some(m => Math.abs(m.y - y) < 28 || m.text === text)) levels.push({ v, y, text }); }
  // Of two lines of its author's too near each other, the first keeps its number.
  for (let i = 1; i < marks.length; i++) if (marks.slice(0, i).some(m => m.text && Math.abs(m.y - marks[i]!.y) < 12)) marks[i] = { ...marks[i]!, text: '' };
  const beside = { word: q.when, price: macroPrice(days.c[day]!), read: Number.isFinite(shown) ? say(shown) : '' };
  const captions = { high: t('at the highs'), low: t('at the lows') }, sides = (['high', 'low'] as const).filter(side => tags.some(g => g.side === side)), bars = OFF + sides.length * (COLUMN + APART) + 3;
  // The plot is as wide on any day looked back to: room is kept beside it for the longest price and for the longest of the readings.
  const left = Math.ceil(Math.max(20, ...[...prices, ...marks, ...levels].map(l => wide(l.text)))) + 7, right = w - Math.ceil(Math.max(bars + Math.max(MONTH, wide(beside.word), ...[beside.read, ...tags.map(g => say(g.v))].map(o => wide(o, true))), OFF + Math.max(wide(macroPrice(p1), true), wide(beside.price, true)), ...sides.map(s => OFF + 10 + wide(captions[s])))) - 1;
  const x = (d: number): number => left + (d - first + 0.5) / (n - first) * (right - left), dayAt = (px: number): number => Math.max(first, Math.min(n - 1, Math.floor(first + (px - left) / (right - left) * (n - first))));
  /** Whether a line runs through a box, `low` and `high` being its ends on a day (px). */
  const runs = (b: Box, high: (i: number) => number, low: (i: number) => number): boolean => { if (b.x1 < left || b.x0 > right) return false; for (let i = dayAt(b.x0), last = dayAt(b.x1); i <= last; i++) if (high(i) < b.y1 && low(i) > b.y0) return true; return false; };

  // The great days, and the years at them: the largest turns first, a year once on each side, over the high or under the low, or to that side of it where nothing
  // stands in its way: no other year, no dot, not the price, and no other hair line but at its very edge, where the word cuts it. A line over the price is left free too
  // where there is a choice.
  const bare = tags.map(tag => ({ tag, x: x(tag.day), top: priceY(tag.p), foot: readY(tag.v) })), years = new Map<Tag, Word>(), said = new Set<string>(), short = right - left < 260, over = q.over.map(l => (i: number): number => l[i]! > 0 ? priceY(l[i]!) : -99);
  const free = (word: Word, own: Tag, all: boolean): boolean => { const b = boxOf(word); return b.x0 >= left - 3 && b.x1 <= right + 7 && !bare.some(o => meets(b, { x0: o.x - 4, x1: o.x + 4, y0: o.top - 4, y1: o.top + 4 }) || (o.tag !== own && o.x > b.x0 + 3 && o.x < b.x1 - 3 && o.top < b.y1)) && ![...years.values()].some(o => meets(boxOf(o, 3), b)) && !runs(b, i => priceY(days.h[i]!), i => priceY(days.l[i]!)) && !(all && over.some(y => runs(b, y, y))); };
  for (const s of [...bare].sort((a, b) => b.tag.size - a.tag.size)) {
    const { tag } = s, year = String(new Date(days.from + tag.day * DAY).getUTCFullYear()), text = short ? `’${year.slice(2)}` : year, width = wide(text), key = tag.side + year; if (said.has(key)) continue;
    const near = [s.x - width / 2, s.x + 3 - width, s.x - 3].map((at): Word => ({ text, w: width, x: at, y: s.top + (tag.side === 'high' ? -10 : 11) })), word = near.find(o => free(o, tag, true)) ?? near.find(o => free(o, tag, false)); if (word) { years.set(tag, word); said.add(key); }
  }
  const spots = bare.map((s): Spot => { const year = years.get(s.tag) ?? null; return { ...s, year, from: year && s.tag.side === 'low' ? year.y + 7 : s.top }; });
  const every = [1, 2, 4, 5, 10].find(k => k * 365.25 / (n - first) * (right - left) >= wide('2000') + 9) ?? 20, axis: Word[] = [];
  for (let year = Math.ceil(new Date(days.from + first * DAY).getUTCFullYear() / every) * every; ; year += every) { const i = (Date.UTC(year, 0, 1) - days.from) / DAY; if (i > n - 1) break; const text = String(year), width = wide(text), mid = x(i); if (i >= first && mid - width / 2 >= left - 8 && mid + width / 2 <= right + 4) axis.push({ text, w: width, x: mid - width / 2, y: FOOT }); }

  // The rows by name, each name behind a sample of its line; as many of the upper one's as there is room for.
  const upper: Word[] = []; for (const text of q.upper) { const before = upper.at(-1), at = before ? before.x + before.w + 12 + SAMPLE : left + SAMPLE, width = wide(text, true); if (at + width > w) break; upper.push({ text, x: at, y: NAMED, w: width }); }
  const lower = q.lower.map((text): Word => ({ text, x: left + SAMPLE, y: BETWEEN, w: wide(text, true) })).find((o, i) => i === 1 || o.x + o.w < right)!;
  // The day the rule was published on, where a word beside it tells what the line is: between the rows, or low or high in the lower one, clear of the reading.
  let published: Past['published'] = null; if (q.since > first && q.since < n) {
    const at = x(q.since), text = t('published'), width = wide(text), name: Box = { ...boxOf(lower, 2), x0: left, x1: lower.x + lower.w + 10 }, readings = bare.map((o): Box => ({ x0: o.x - 5, x1: o.x + 5, y0: o.foot - 5, y1: o.foot + 5 })), line = (i: number): number => on(read[i]) ? readY(read[i]!) : -99;
    const word = [BETWEEN, READ[1] - 7, READ[0] + 7, READ[1] - 22, READ[0] + 22].flatMap(y => [at + 5, at - 5 - width].map((x0): Word => ({ text, w: width, x: x0, y }))).find(o => { const b = boxOf(o, 1); return b.x0 >= left && b.x1 <= right + 4 && !meets(b, name) && !readings.some(r => meets(r, b)) && !marks.some(m => m.y > b.y0 && m.y < b.y1) && !runs(b, line, line); });
    if (word) published = { x: at, word };
  }

  // The two columns, the higher one named above and the other below, each beside its own readings.
  const mean = (side: Side): number => { const own = spots.filter(s => s.tag.side === side); return own.reduce((sum, s) => sum + s.foot, 0) / own.length; }, up = sides.length < 2 ? sides[0] : mean('high') <= mean('low') ? 'high' : 'low';
  const columns = sides.map((side, k): Column => { const ys = spots.filter(s => s.tag.side === side).map(s => s.foot), text = captions[side]; return { side, x: right + OFF + k * (COLUMN + APART), y0: Math.min(...ys), y1: Math.max(...ys), word: { text, w: wide(text), x: right + OFF + 10, y: side === up ? BETWEEN : FOOT } }; });
  const line = priceY(days.c[day]!), foot = readY(shown), y = Math.max(READ[0] + 15, Math.min(READ[1] - 5, foot));
  const now = Number.isFinite(shown) ? { x: x(day), top: line, foot, word: { text: beside.word, w: wide(beside.word), x: right + bars, y: y - 13 }, read: { text: beside.read, w: wide(beside.read, true), x: right + bars, y }, price: { text: beside.price, w: wide(beside.price, true), x: right + OFF, y: line } } : null;
  return { w, left, right, first, n, x, dayAt, priceY, readY, upper, lower, prices, marks, levels, axis, spots, columns, published, now };
}

/** The great day pointed at: by its dot on either row or by its mark in a column, the nearest within reach. */
export function spotAt(s: Past, x: number, y: number, reach: number): Spot | null {
  let best: Spot | null = null, least = reach;
  for (const q of s.spots) { const column = s.columns.find(c => c.side === q.tag.side)!, far = Math.min(Math.hypot(q.x - x, q.top - y), Math.hypot(q.x - x, q.foot - y), Math.hypot(Math.max(0, column.x - x, x - column.x - COLUMN), q.foot - y)); if (far <= least) { least = far; best = q; } }
  return best;
}

const FACE = 'ui-sans-serif, system-ui, sans-serif', FONT = `11px ${FACE}`, BOLD = `600 11px ${FACE}`;
/** Measures texts as the picture writes them. */
export const measures = (g: CanvasRenderingContext2D) => (text: string, bold = false): number => { g.font = bold ? BOLD : FONT; return g.measureText(text).width; };

/** What the painter needs besides the plan: the theme, and the indicator's own colour. */
export interface PastLook { readonly palette: Palette; readonly ink: string }

/** A line over many days on few pixels: in each column of them from where it comes in to where it leaves, by way of its lowest and highest, so that no peak is lost. */
function trace(g: CanvasRenderingContext2D, s: Past, a: number, b: number, low: (i: number) => number, high: (i: number) => number, end: (i: number) => number): void {
  g.beginPath(); let on = false, col = NaN, y0 = 0, y1 = 0, last = 0;
  const close = (): void => { if (on && Number.isFinite(col)) { g.lineTo(col / 2, y0); g.lineTo(col / 2, y1); g.lineTo(col / 2, last); } };
  for (let i = Math.max(a, s.first); i < b; i++) {
    const v = end(i); if (!Number.isFinite(v)) { close(); on = false; col = NaN; continue; }
    const at = Math.round(s.x(i) * 2); if (at !== col) { close(); if (on) g.lineTo(at / 2, v); else g.moveTo(at / 2, v); on = true; col = at; y0 = Infinity; y1 = -Infinity; }
    y0 = Math.min(y0, high(i)); y1 = Math.max(y1, low(i)); last = v;
  }
  close(); g.stroke();
}
/** Takes away what is drawn round a word or a dot, so that the panel itself shows there, whatever it is made of. */
function clear(g: CanvasRenderingContext2D, path: () => void): void { g.save(); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1; g.beginPath(); path(); g.fillStyle = '#000'; g.fill(); g.restore(); }

/** How long the picture takes to open (ms). */
export const OPENS = 1700;
/** How far one step of the opening has come, from still (0) to done (1), slowing down towards its end. */
const step = (at: number, from: number, to: number): number => 1 - (1 - Math.max(0, Math.min(1, (at - from) / (to - from)))) ** 3;

/**
 * Draws the picture; `at` is how far it has opened. It opens in the order it is read: from the price's great days the hair lines fall to what was read on
 * them, one after the other; those readings then go over to the two columns, all at once; and at last today's line runs through these.
 */
export function paintPast(g: CanvasRenderingContext2D, q: PastOf, s: Past, look: PastLook, at = 1): void {
  const { palette: p, ink } = look, { days, read, since, over } = q, inks = heatInks(p), inkOf = (side: Side): string => side === 'high' ? inks.high : inks.low, known = (day: number): boolean => day >= since;
  const fallen = (o: Spot): number => { const from = 0.42 * (o.x - s.left) / (s.right - s.left); return step(at, from, from + 0.18); }, gone = step(at, 0.6, 0.9), through = step(at, 0.86, 1);
  const word = (o: Word, bold = false): void => { g.font = bold ? BOLD : FONT; g.fillText(o.text, o.x, o.y + 0.5); }, line = (x0: number, y0: number, x1: number, y1: number): void => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }, level = (y: number): void => line(s.left, Math.round(y) + 0.5, s.right, Math.round(y) + 0.5);
  const inside = ([top, foot]: readonly [number, number], draw: () => void): void => { g.save(); g.beginPath(); g.rect(s.left - 1, top, s.right - s.left + 3, foot - top); g.clip(); draw(); g.restore(); };
  g.clearRect(0, 0, s.w, PAST_H); g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineJoin = 'round'; g.lineWidth = 1;

  // The scales: a thread for a round number, a dashed line for one its author drew.
  g.strokeStyle = p.muted; g.globalAlpha = 0.16; for (const l of [...s.prices, ...s.levels]) level(l.y); g.globalAlpha = 0.75; g.setLineDash([3, 3]); for (const l of s.marks) level(l.y); g.setLineDash([]); g.globalAlpha = 1;
  g.font = FONT; g.textAlign = 'right'; for (const l of [...s.prices, ...s.levels, ...s.marks]) { g.fillStyle = s.marks.includes(l) ? p.text : p.muted; g.fillText(l.text, s.left - 6, l.y + 0.5); } g.textAlign = 'left'; g.fillStyle = p.muted; for (const o of s.axis) word(o);

  // From each great day of the price down to what was read on it.
  for (const o of s.spots) { g.strokeStyle = inkOf(o.tag.side); g.globalAlpha = known(o.tag.day) ? 0.6 : 0.33; line(o.x, o.from, o.x, o.from + (o.foot - o.from) * fallen(o)); } g.globalAlpha = 1;

  // The lines the chart draws for this indicator, and over them the price they are drawn on.
  inside(PRICE, () => { g.strokeStyle = ink; g.lineWidth = 1.3; over.forEach((l, k) => { const y = (i: number): number => l[i]! > 0 ? s.priceY(l[i]!) : NaN; g.setLineDash(k ? [4, 3] : []); trace(g, s, s.first, s.n, y, y, y); }); });
  g.strokeStyle = p.muted; g.lineWidth = 1.2; trace(g, s, s.first, s.n, i => s.priceY(days.l[i]!), i => s.priceY(days.h[i]!), i => s.priceY(days.c[i]!));
  g.fillStyle = p.text; for (const { year } of s.spots) if (year) { clear(g, () => g.rect(year.x - 0.5, year.y - 5.5, year.w + 1, 11)); word(year); }

  // What was read: faint until the day its rule was published, for nobody could read it before.
  const own = (i: number): number => q.scale === 'multiple' && !(read[i]! > 0) ? NaN : s.readY(read[i]!), day = Math.max(s.first, Math.min(s.n, since));
  inside(READ, () => { g.strokeStyle = ink; g.lineWidth = 1.6; if (day > s.first) { g.globalAlpha = 0.42; trace(g, s, s.first, day + 1, own, own, own); g.globalAlpha = 1; } trace(g, s, day, s.n, own, own, own); });
  if (s.published) { const { word: o } = s.published, x = Math.round(s.published.x) + 0.5; g.strokeStyle = p.text; g.globalAlpha = 0.5; g.lineWidth = 1; g.setLineDash([2, 3]); line(x, o.y < READ[0] ? BETWEEN - 6 : READ[0], x, READ[1]); g.setLineDash([]); g.globalAlpha = 1; clear(g, () => g.rect(o.x - 2, o.y - 6, o.w + 4, 12)); g.fillStyle = p.muted; word(o); }

  // The rows by name, each behind a piece of its line.
  [...s.upper.map((o, k) => ({ o, color: k ? ink : p.muted, dashed: k > 1 })), { o: s.lower, color: ink, dashed: false }].forEach(({ o, color, dashed }) => { clear(g, () => g.rect(o.x - SAMPLE - 1, o.y - 7, o.w + SAMPLE + 4, 14)); g.strokeStyle = color; g.lineWidth = 2; g.setLineDash(dashed ? [3, 2] : []); line(o.x - SAMPLE, o.y + 0.5, o.x - 4, o.y + 0.5); g.setLineDash([]); g.fillStyle = p.text; word(o, true); });

  // The great days themselves.
  const dot = (o: Spot, y: number, r: number, alpha: number): void => { clear(g, () => g.arc(o.x, y, r + 1.3, 0, 2 * Math.PI)); g.globalAlpha = alpha; g.fillStyle = inkOf(o.tag.side); g.beginPath(); g.arc(o.x, y, r, 0, 2 * Math.PI); g.fill(); g.globalAlpha = 1; };
  for (const o of s.spots) { dot(o, o.top, 2.8, 1); if (fallen(o) > 0.9) dot(o, o.foot, 3.4, known(o.tag.day) ? 1 : 0.6); }

  // What was read on them, in two columns beside the day shown.
  for (const c of s.columns) {
    g.fillStyle = inkOf(c.side); g.globalAlpha = 0.22 * gone; g.beginPath(); g.roundRect(c.x, c.y0 - 2, COLUMN, c.y1 - c.y0 + 4, 2); g.fill();
    if (gone > 0) for (const o of s.spots) if (o.tag.side === c.side) { g.globalAlpha = known(o.tag.day) ? 1 : 0.55; g.fillRect(o.x + (c.x - o.x) * gone, Math.round(o.foot) - 1, COLUMN, 2); }
    g.globalAlpha = gone; g.beginPath(); g.arc(c.word.x - 7, c.word.y, 3, 0, 2 * Math.PI); g.fill(); g.fillStyle = p.text; word(c.word); g.globalAlpha = 1;
  }
  if (s.now) {
    // From a day looked back to, a thread leads to its price at the edge.
    const { now } = s; g.strokeStyle = p.text; g.lineWidth = 1; if (now.price.x - now.x > 24) { g.globalAlpha = 0.35; line(now.x, now.top, now.price.x - 4, now.top); g.globalAlpha = 1; }
    g.strokeStyle = ink; g.lineWidth = 1.5; line(now.x, now.foot, now.x + (now.read.x - 4 - now.x) * through, now.foot);
    for (const [y, color] of [[now.top, p.text], [now.foot, ink]] as const) { clear(g, () => g.arc(now.x, y, 4.4, 0, 2 * Math.PI)); g.strokeStyle = color; g.lineWidth = 2; g.beginPath(); g.arc(now.x, y, 3.6, 0, 2 * Math.PI); g.stroke(); }
    g.fillStyle = p.muted; word(now.word); g.fillStyle = p.text; word(now.read, true); word(now.price, true);
  }
}

/** Over the picture: the day pointed at in both rows, or a great day with its hair line, its dots and its mark in the column in full. */
export function paintPointed(g: CanvasRenderingContext2D, q: PastOf, s: Past, look: PastLook, day: number, spot: Spot | null): void {
  const { palette: p, ink } = look, inks = heatInks(p), color = spot ? spot.tag.side === 'high' ? inks.high : inks.low : p.text, x = spot ? spot.x : s.x(day), v = q.read[day]!, top = spot ? spot.top : s.priceY(q.days.c[day]!), foot = Number.isFinite(v) && (q.scale !== 'multiple' || v > 0) ? s.readY(v) : NaN;
  g.strokeStyle = color; g.lineWidth = spot ? 1.6 : 1; g.globalAlpha = spot ? 1 : 0.55; g.beginPath(); g.moveTo(x, spot ? spot.from : PRICE[0]); g.lineTo(x, spot ? foot : READ[1]); g.stroke(); g.globalAlpha = 1;
  for (const [y, fill] of [[top, p.text], [foot, ink]] as const) if (Number.isFinite(y)) { g.fillStyle = spot ? color : fill; g.beginPath(); g.arc(x, Math.max(0, Math.min(READ[1], y)), spot ? 5 : 3.4, 0, 2 * Math.PI); g.fill(); g.strokeStyle = p.panel; g.lineWidth = 1.5; g.stroke(); }
  const column = spot && s.columns.find(c => c.side === spot.tag.side); if (column) { g.fillStyle = color; g.fillRect(column.x - 2, Math.round(spot.foot) - 2, COLUMN + 4, 4); }
}
