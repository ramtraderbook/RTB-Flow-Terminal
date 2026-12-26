import { t, tc } from '../i18n.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import type { Palette } from '../theme.ts';
import { RUNS_ON, TOO_ROUGH } from './ahead.ts';
import { paintFigure, paintReadingRing, restAt, words, type Level } from './ahead-paint.ts';
import { DAY, type Days } from './candles.ts';
import { groupName, leansOf } from './catalog.ts';
import { traceOf, type Pointer, type StripArt, type StripRoom } from './chart.ts';
import { published } from './cards.ts';
import { dayWords, macroPrice, shareText } from './dates.ts';
import { knownDay } from './math.ts';
import { HIGH, LOW } from './meter.ts';
import type { MacroPage } from './page.ts';
import { ALL_SIGNALS, FAMILIES, TOGETHER, hundred, votersOf, votesSaid } from './together.ts';
import { columnDays, fillRow, heatInks, heatLut, inkOf, mapHeight, mapRoom, mapRows, type HeatInks, type Lane, type MapRoom, type MapRow } from './together-map.ts';

/**
 * The strip of all signals under the price: the reading on top, 0 to 100, with the room between its lowest and its highest family shaded; and under it
 * the heat map (together-map.ts), a row for each of the signals it is made of. The reading's own colours, from its foot to its top, are the key to the
 * rows'. What the pointer rests on, a row or the reading, colours the price over it: what a signal said is then read where the price was. Right of today
 * they run on by the way to the price supposed there (ahead-view.ts), and by themselves as if the price stood still: hatched, for none of it has happened.
 * Pulled taller the rows get their names; pulled low they give way to the reading.
 */
const FONT = '11px ui-sans-serif, system-ui, sans-serif', BOLD = '600 11px ui-sans-serif, system-ui, sans-serif', SMALL = '10px ui-sans-serif, system-ui, sans-serif', SMALL_BOLD = '600 10px ui-sans-serif, system-ui, sans-serif';
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v)), DWELL_MS = 130, BAY = 96;
const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
const counts = FAMILIES.map(f => votersOf(f).length);
/** The figures of the reading's scale and where they stand. */
const scaleAt = (r: StripRoom, room: MapRoom, top: number, foot: number): { readonly v: number; readonly y: number }[] => (room.line.h >= 60 ? [1, 0.5, 0] : [1, 0]).map(v => ({ v, y: clamp(top + (1 - v) * (foot - top), r.top + 9, r.top + r.h - 7) }));

interface Pixels { readonly canvas: HTMLCanvasElement; readonly image: ImageData; readonly px: Uint32Array }
/** A picture of this size to fill pixel by pixel: the one held where it fits. */
function pixels(held: Pixels | null, w: number, h: number): Pixels {
  if (held && held.canvas.width === w && held.canvas.height === h) return held;
  const canvas = held?.canvas ?? document.createElement('canvas'); canvas.width = w; canvas.height = h; const image = canvas.getContext('2d')!.createImageData(w, h); return { canvas, image, px: new Uint32Array(image.data.buffer) };
}

export class AllStrip implements StripArt {
  readonly still: StripArt = { height: (h, narrow) => this.height(h, narrow), paint: (ctx, r) => this.paint(ctx, r), follow: (ctx, r) => this.#say(ctx, r, '', false) };
  #rows: { of: number; rows: MapRow[] } | null = null; #picture: Pixels | null = null; #ahead: Pixels | null = null; #lut: { of: HeatInks; colours: Uint32Array } | null = null;
  /** What the pointer is on, a signal's id or that of the reading; since when it has been here; and what is shown for it. */
  #under = ''; #led = ''; #rested = 0; #wait = 0; #shown = ''; #tapped = ''; #last: { r: StripRoom; room: MapRoom } | null = null; #card: HoverCard | null = null;
  constructor(private page: MacroPage) {}

  height(chart: number, narrow: boolean): number { return mapHeight(chart, narrow); }
  #rowsOn(days: Days): readonly MapRow[] { if (this.#rows?.of !== days.from) this.#rows = { of: days.from, rows: mapRows(days.from) }; return this.#rows.rows; }
  #colours(p: Palette): { inks: HeatInks; lut: Uint32Array } { const inks = heatInks(p); if (!this.#lut || this.#lut.of.low !== inks.low || this.#lut.of.high !== inks.high) this.#lut = { of: inks, colours: heatLut(inks) }; return { inks, lut: this.#lut.colours }; }
  #room(ctx: CanvasRenderingContext2D, r: StripRoom): MapRoom { const px = ctx.getTransform().a || 1; return mapRoom(r.h, counts, y => Math.round((r.top + y) * px) / px - r.top); }
  /** The reading's scale. */
  #scale(r: StripRoom, l: Lane): (v: number) => number { const top = r.top + l.y + 4, foot = r.top + l.y + l.h - 5; return v => foot - v * (foot - top); }

  paint(ctx: CanvasRenderingContext2D, r: StripRoom): void {
    const { page } = this, q = page.votes, all = page.ready(TOGETHER);
    if (!q || !all) { ctx.fillStyle = r.p.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t('Loading…'), r.plotW / 2, r.top + r.h / 2); return; }
    const { p, view: v, days, plotW: pw } = r, room = this.#room(ctx, r), { inks, lut } = this.#colours(p), y = this.#scale(r, room.line), top = y(1), foot = y(0), x = (d: number): number => v.xOf(days.from + (d + 0.5) * DAY, pw);
    const hue = ctx.createLinearGradient(0, top, 0, foot); for (let k = 0; k <= 12; k++) hue.addColorStop(k / 12, inkOf(1 - k / 12, inks));
    ctx.save(); ctx.beginPath(); ctx.rect(0, r.top + 1, pw, r.h - 1); ctx.clip();
    ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.globalAlpha = 0.6; ctx.setLineDash([3, 3]); const mid = Math.round(y(0.5)) + 0.5; line(ctx, 0, mid, pw, mid); ctx.setLineDash([]); ctx.globalAlpha = 1;
    const step = Math.max(1, Math.floor(0.8 * (v.t1 - v.t0) / (pw * DAY))), a = clamp(Math.floor((v.t0 - days.from) / DAY) - step, 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY) + step, 0, days.n), on: number[] = [];
    for (let d = a - a % step; d < b; d += step) if (Number.isFinite(q.read[d]!)) on.push(d); const last = knownDay(q.read, Math.max(0, b - 1)); if (on.length && last > on[on.length - 1]!) on.push(last);
    if (on.length > 1) {
      const band = new Path2D(), path = new Path2D(); on.forEach((d, i) => { if (i) { band.lineTo(x(d), y(q.high[d]!)); path.lineTo(x(d), y(q.read[d]!)); } else { band.moveTo(x(d), y(q.high[d]!)); path.moveTo(x(d), y(q.read[d]!)); } }); for (let i = on.length - 1; i >= 0; i--) band.lineTo(x(on[i]!), y(q.low[on[i]!]!)); band.closePath();
      ctx.globalAlpha = 0.2; ctx.fillStyle = hue; ctx.fill(band); ctx.globalAlpha = 1; ctx.lineJoin = 'round';
      // A thread until its own rule was written, like every row under it.
      const born = clamp(x(all.since), 0, pw); for (const [x0, x1, wide] of [[0, born, 1.3], [born, pw, 2.6]] as const) if (x1 > x0) { ctx.save(); ctx.beginPath(); ctx.rect(x0, r.top, x1 - x0, r.h); ctx.clip(); ctx.strokeStyle = p.panel; ctx.globalAlpha = 0.7; ctx.lineWidth = wide + 2; ctx.stroke(path); ctx.globalAlpha = 1; ctx.strokeStyle = hue; ctx.lineWidth = wide; ctx.stroke(path); ctx.restore(); }
    }
    this.#paintEnds(ctx, r, q.place, all.since, top - 4, foot + 2, inks); if (room.rows.length) this.#paintRows(ctx, r, room, lut); ctx.restore();
    this.#paintKey(ctx, r, room, hue, top, foot); if (room.named) this.#paintNames(ctx, r, room);
  }
  /** The days it was among its own highest or lowest twentieth: along the top and the foot, hollow before its rule was written, as in every strip. */
  #paintEnds(ctx: CanvasRenderingContext2D, r: StripRoom, place: Float64Array, since: number, top: number, foot: number, k: HeatInks): void {
    const { view: v, days, plotW: pw } = r, a = clamp(Math.floor((v.t0 - days.from) / DAY), 0, days.n), b = clamp(Math.ceil((v.t1 - days.from) / DAY), 0, days.n), at = (d: number): number => v.xOf(days.from + d * DAY, pw); ctx.lineWidth = 1;
    for (const high of [true, false]) {
      const hot = (d: number): boolean => high ? place[d]! >= HIGH : place[d]! <= LOW, y = Math.round(high ? top : foot); ctx.fillStyle = ctx.strokeStyle = high ? k.high : k.low;
      for (let d = a; d < b; d++) { if (!hot(d)) continue; let e = d; while (e + 1 < b && (hot(e + 1) || (e + 2 < b && hot(e + 2))) && (e + 1 < since) === (d < since)) e++; const x0 = at(d), wide = Math.max(1.5, at(e + 1) - x0); if (d >= since) ctx.fillRect(x0, y, wide, 3); else ctx.strokeRect(x0 + 0.5, y + 0.5, Math.max(1, wide - 1), 2); d = e; }
    }
  }
  /** The rows, made as a picture a pixel tall for each and as wide as the plot is on this screen, and drawn from it: a thread up to the day its rule was published, its whole height from there on. */
  #paintRows(ctx: CanvasRenderingContext2D, r: StripRoom, room: MapRoom, lut: Uint32Array): void {
    const { view: v, days, plotW: pw, top } = r, rows = this.#rowsOn(days), k = ctx.getTransform().a || 1, cols = Math.max(1, Math.round(pw * k)), at = columnDays(v.t0, v.t1, days.from, cols), pic = this.#picture = pixels(this.#picture, cols, rows.length);
    rows.forEach((row, i) => { const place = this.page.placeOf(row.i.id); if (place) fillRow(pic.px, i * cols, at, place.subarray(0, days.n), leansOf(row.i.id) < 0, lut); else pic.px.fill(0, i * cols, (i + 1) * cols); });
    pic.canvas.getContext('2d')!.putImageData(pic.image, 0, 0); ctx.imageSmoothingEnabled = false; const one = 1 / k;
    rows.forEach((row, i) => {
      const lane = room.rows[i]!, tall = Math.max(one, lane.h - (lane.h >= 4 ? Math.max(one, Math.round(k) / k * 1) : 0)), thin = Math.max(one, Math.round(tall * 0.36 * k) / k), over = Math.round((tall - thin) / 2 * k) / k, born = row.since < 0 ? 0 : clamp(Math.round(v.xOf(days.from + row.since * DAY, pw) * k), 0, cols);
      if (born > 0) ctx.drawImage(pic.canvas, 0, i, born, 1, 0, top + lane.y + over, born / k, thin); if (born < cols) ctx.drawImage(pic.canvas, born, i, cols - born, 1, born / k, top + lane.y, (cols - born) / k, tall);
    });
  }
  /** The colours from the reading's foot to its top beside its scale, which is their key, with what the two ends mean where there is room. */
  #paintKey(ctx: CanvasRenderingContext2D, r: StripRoom, room: MapRoom, hue: CanvasGradient, top: number, foot: number): void {
    const { p } = r, x = r.axisX - 6; ctx.fillStyle = hue; ctx.fillRect(x, top, 4, foot - top); ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = p.muted;
    for (const at of scaleAt(r, room, top, foot)) ctx.fillText(hundred(at.v), r.axisX + 6, at.y);
    if (r.axisX - r.plotW >= BAY) { ctx.textAlign = 'right'; ctx.fillText(t('as high as ever'), x - 5, top + 4); ctx.fillText(t('as low as ever'), x - 5, foot - 3); ctx.textAlign = 'left'; }
  }
  /** Where the names stand: in the column beside the plot, or over its left end where that column is closed. */
  #paintNames(ctx: CanvasRenderingContext2D, r: StripRoom, room: MapRoom): void {
    const { p, top } = r, rows = this.#rowsOn(r.days), bay = r.axisX - r.plotW >= BAY; ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    if (!bay) { const wide = Math.max(...rows.map(q => ctx.measureText(q.i.short()).width)) + 14, first = room.rows[0]!, end = room.rows[room.rows.length - 1]!; ctx.globalAlpha = 0.86; ctx.fillStyle = p.panel; ctx.fillRect(0, top + first.y, wide, end.y + end.h - first.y); ctx.globalAlpha = 1; }
    ctx.fillStyle = p.muted; rows.forEach((q, i) => { const l = room.rows[i]!; ctx.fillText(q.i.short(), bay ? r.plotW + 8 : 6, top + l.y + l.h / 2, bay ? r.axisX - r.plotW - 12 : 200); });
  }

  // ---- what follows the pointer ----------------------------------------------------------------------------------------------------

  follow(ctx: CanvasRenderingContext2D, r: StripRoom, q: Pointer | null): void {
    this.#see(ctx, r, q); const room = q?.region === 'strip' && q.x <= r.view.xOf(r.days.from + r.days.n * DAY, r.plotW) ? this.#room(ctx, r) : null; if (q && room && this.#hit(r, room, q.y) === TOGETHER) this.#clearBeside(ctx, r, room, q.y, true);
    this.#paintAhead(ctx, r); this.#say(ctx, r, this.#led || this.#shown, true);
  }
  /** Room for a height's own figure on the scale, and for its line and the days counted on either side of it on the way there: what stands beside the scale this close to it goes. */
  #clearBeside(ctx: CanvasRenderingContext2D, r: StripRoom, room: MapRoom, y: number, lined: boolean): void {
    const f = this.#scale(r, room.line), top = f(1), foot = f(0); ctx.fillStyle = r.p.panel; for (const at of scaleAt(r, room, top, foot)) if (Math.abs(at.y - y) < 15) ctx.fillRect(r.axisX + 1, at.y - 6, r.w - r.axisX - 1, 12);
    if (lined && r.axisX - r.plotW >= BAY) for (const at of [top + 4, foot - 3]) if (at - y > -20 && at - y < 21) ctx.fillRect(r.plotW + 1, at - 7, r.axisX - r.plotW - 8, 14);
  }
  /**
   * The room right of today: every row that can be told runs on by the way supposed, and the reading's line with them, dotted, to a ring where it ends. What is
   * read there stands on the scale at its height, with a dot in its colour, and while a hand is on the place a line goes across all the days: by it one sees
   * which earlier highs and lows it is level with (Karl, 2026-12-25: "I cannot know if it's level 17, level 99, level 100").
   */
  #paintAhead(ctx: CanvasRenderingContext2D, r: StripRoom): void {
    const on = this.page.ahead.rows; if (!on) return; const { way, to } = on, { p, view: v, days, plotW: pw, top } = r, room = this.#room(ctx, r), { inks, lut } = this.#colours(p), k = ctx.getTransform().a || 1, last = days.n - 1, at = (d: number): number => v.xOf(days.from + (last + d) * DAY, pw), y = this.#scale(r, room.line);
    const a = Math.max(0, Math.round(at(1) * k)), b = Math.min(Math.round(pw * k), Math.round(at(way.days + 1) * k)), cols = b - a; if (cols < 2) return; const end = way.read(way.days), hand = to !== null && this.page.ahead.handed, level = Math.round(y(end)) + 0.5;
    if (to) this.#clearBeside(ctx, r, room, y(end), hand); if (hand) { ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.setLineDash([3, 3]); line(ctx, 0, level, r.axisX - 9, level); ctx.setLineDash([]); ctx.globalAlpha = 1; } ctx.save(); ctx.beginPath(); ctx.rect(0, top + 1, pw, r.h - 1); ctx.clip();
    if (room.rows.length) {
      const rows = this.#rowsOn(days), pic = this.#ahead = pixels(this.#ahead, cols, rows.length), day = Int32Array.from({ length: cols }, (_, c) => clamp(Math.floor((v.tOf((a + c + 0.5) / k, pw) - days.from) / DAY) - last, 1, way.days)), beat = Math.max(3, Math.round(4 * k)), gap = Math.max(1, Math.round(1.4 * k));
      rows.forEach((row, i) => { for (let c = 0; c < cols; c++) { const q = c % beat < beat - gap ? way.place(row.i.id, day[c]!) : NaN; pic.px[i * cols + c] = q === q ? lut[Math.round(q * 255)]! : 0; } }); pic.canvas.getContext('2d')!.putImageData(pic.image, 0, 0); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = to ? 1 : 0.5; const one = 1 / k;
      rows.forEach((row, i) => { if (!RUNS_ON.has(row.i.id)) return; const lane = room.rows[i]!, tall = Math.max(one, lane.h - (lane.h >= 4 ? Math.max(one, Math.round(k) / k) : 0)), thin = row.since === Infinity ? Math.max(one, Math.round(tall * 0.36 * k) / k) : tall; ctx.drawImage(pic.canvas, 0, i, cols, 1, a / k, top + lane.y + Math.round((tall - thin) / 2 * k) / k, cols / k, thin); }); ctx.globalAlpha = 1;
    }
    const now = this.page.votes, from = now ? knownDay(now.read, last) : -1, was = now?.read[from], path = new Path2D(), x = (d: number): number => at(d + 0.5); if (was === undefined || !Number.isFinite(was)) { ctx.restore(); return; }
    path.moveTo(v.xOf(days.from + (from + 0.5) * DAY, pw), y(was)); for (let d = 1, step = Math.max(1, Math.round((v.t1 - v.t0) / DAY / pw * 1.5)); d < way.days; d += step) path.lineTo(x(d), y(way.read(d))); path.lineTo(x(way.days), y(end));
    const hue = ctx.createLinearGradient(0, y(1), 0, y(0)); for (let c = 0; c <= 12; c++) hue.addColorStop(c / 12, inkOf(1 - c / 12, inks)); ctx.strokeStyle = hue; ctx.lineWidth = to ? 2 : 1.7; ctx.globalAlpha = to ? 1 : 0.8; ctx.setLineDash(to ? [2.5, 3] : [1.5, 3.5]); ctx.stroke(path); ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (to) paintReadingRing(ctx, p, x(way.days), y(end), inkOf(end, inks));
    else { const text = t('if the price stayed the same'); ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const wide = ctx.measureText(text).width, right = Math.min(pw - 6, x(way.days)); if (right - wide > at(1) + 8) words(ctx, text, right - wide, Math.min(y(end) + 11, y(0) - 2), p.muted, p.panel); }
    ctx.restore(); if (to) { paintReadingRing(ctx, p, r.axisX - 4, y(end), inkOf(end, inks)); paintFigure(ctx, p, hundred(end), y(end), r); }
  }
  /** The hand of the tour on a signal's row, as if the pointer were there, without its card; '' lets go. And where that row is on the chart, or null where the strip is too low for rows. */
  lead(id: string): void { if (id === this.#led) return; this.#led = id; this.page.wear(id); this.page.chart.invalidateOver(); }
  rowAt(id: string): number | null { const l = this.#last, lane = l?.room.rows[this.#rowsOn(l.r.days).findIndex(q => q.i.id === id)]; return l && lane ? l.r.top + lane.y + lane.h / 2 : null; }
  /** The heading, the day's place on the reading, each family's vote beside its rows and each row's number beside the scale; `lit`: what is pointed at. */
  #say(ctx: CanvasRenderingContext2D, r: StripRoom, lit: string, hand: boolean): void {
    const { page } = this, there = hand ? page.ahead.supposed : null, on = there ? page.ahead.rows : null, far = on?.way.days ?? 0, real = page.allOn(), now = on ? { day: real?.day ?? 0, read: on.way.read(far), place: NaN, votes: page.ahead.all!.votes } : real, { p, top, days, plotW: pw } = r, room = this.#room(ctx, r), { inks } = this.#colours(p), rows = this.#rowsOn(days), many = room.rows.length > 0, bay = r.axisX - pw >= BAY, families = many && (bay || !room.named);
    ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.font = BOLD; const name = ALL_SIGNALS.name(), said = now ? hundred(now.read) : '–', a = ctx.measureText(name).width, b = ctx.measureText(said).width; ctx.font = FONT;
    const more = on ? r.narrow ? '' : on.way.hold ? t('if the price stays flat, then moves to {price} over the last {n} days before {day}', { price: macroPrice(there!.price), n: far - on.way.hold, day: dayWords(there!.at) }) : t('if the price moves evenly to {price} by {day}', { price: macroPrice(there!.price), day: dayWords(there!.at) }) : now ? [...(families ? [] : [votesSaid(now.votes)]), ...(Number.isFinite(now.place) && !r.narrow ? [t('higher than {share} of the days before', { share: shareText(now.place) })] : []), ...(many && !r.narrow ? [t('thin: before a signal was published')] : [])].join(' · ') : '', c = more ? ctx.measureText(more).width + 9 : 0;
    ctx.globalAlpha = 0.84; ctx.fillStyle = p.panel; ctx.fillRect(4, top + 5, a + b + c + 24, 14); ctx.globalAlpha = 1; ctx.fillStyle = now ? inkOf(now.read, inks) : p.muted; ctx.fillRect(6, top + 8, 8, 8);
    ctx.font = BOLD; ctx.fillStyle = p.text; ctx.fillText(name, 18, top + 6.5); ctx.fillText(said, 26 + a, top + 6.5); ctx.font = FONT; ctx.fillStyle = p.muted; ctx.fillText(more, 35 + a + b, top + 6.5);
    if (!now) return; const at = days.from, x = r.view.xOf(at + (now.day + 0.5) * DAY, pw), y = this.#scale(r, room.line)(now.read);
    if (!on && x >= 0 && x <= pw) { ctx.fillStyle = p.bg; ctx.strokeStyle = inkOf(now.read, inks); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }
    if (!many) return; ctx.textBaseline = 'middle';
    const row = rows.findIndex(q => q.i.id === lit); if (row >= 0) {
      const l = room.rows[row]!, y0 = top + l.y; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.globalAlpha = 0.85; line(ctx, 0, Math.round(y0 - 1) + 0.5, pw, Math.round(y0 - 1) + 0.5); line(ctx, 0, Math.round(y0 + l.h - 1) + 0.5, pw, Math.round(y0 + l.h - 1) + 0.5); ctx.globalAlpha = 1;
      const text = rows[row]!.i.short(), mid = y0 + l.h / 2, tag = bay ? pw : 0; ctx.font = SMALL_BOLD; ctx.fillStyle = p.text; const wide = ctx.measureText(text).width + 14; ctx.fillRect(tag, mid - 7, bay ? r.axisX - pw : wide, 14); ctx.fillStyle = p.bg; ctx.fillText(text, tag + (bay ? 8 : 6), mid + 0.5);
    }
    if (families) {
      let i = 0; ctx.font = SMALL_BOLD; FAMILIES.forEach((f, k) => {
        const first = room.rows[i]!, end = room.rows[i + counts[k]! - 1]!, mid = top + (first.y + end.y + end.h) / 2, label = groupName(f), vote = hundred(now.votes[k]!), wide = ctx.measureText(label).width, all = wide + ctx.measureText(vote).width + 15; i += counts[k]!; if (row >= 0 && !bay && Math.abs(top + room.rows[row]!.y - mid) < 13) return;
        ctx.globalAlpha = 0.88; ctx.fillStyle = p.panel; ctx.fillRect(4, mid - 7, all, 14); ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.fillText(label, 9, mid + 0.5); ctx.fillStyle = p.text; ctx.fillText(vote, 14 + wide, mid + 0.5);
      });
    }
    // The day's number of each row where rows are tall enough, and of the one pointed at in any case.
    rows.forEach((q, i) => {
      if (!room.named && i !== row) return; const place = this.page.placeOf(q.i.id), l = room.rows[i]!; if (!place) return; const v = place[knownDay(place, page.day)] ?? NaN, turned = on ? on.way.place(q.i.id, far) : leansOf(q.i.id) < 0 ? 1 - v : v, end = turned >= HIGH || turned <= LOW;
      ctx.font = end || i === row ? SMALL_BOLD : SMALL; ctx.fillStyle = end || i === row ? p.text : p.muted; ctx.fillText(hundred(turned), r.axisX + 6, top + l.y + l.h / 2);
    });
  }
  /** What a height of the strip asks for of a day to come: the reading at that height, or a signal by its row. */
  asks(y: number): { readonly id: string; readonly level: number | null } | null {
    const l = this.#last, id = l ? this.#hit(l.r, l.room, y) : ''; if (!l || !id) return null; const f = this.#scale(l.r, l.room.line), foot = f(0), top = f(1); return { id, level: id === TOGETHER ? clamp((foot - y) / (foot - top), 0, 1) : null };
  }
  /** The line at the pointer's height, over the days there are, with the reading it stands for; right of today it lies on what would be read at the place supposed, whatever of the strip is pointed at. */
  level(r: StripRoom, q: Pointer): Level | null {
    const l = this.#last, all = this.page.votes, now = this.page.allOn(); if (!l || !all || !now) return null; const y = this.#scale(r, l.room.line), foot = y(0), top = y(1), read = (d: number): number => all.read[d]!;
    if (q.x > r.view.xOf(r.days.from + r.days.n * DAY, r.plotW)) { const on = this.page.ahead.rows; if (!on?.to || !this.page.ahead.handed) return null; const v = on.way.read(on.way.days); return { y: y(v), v, say: hundred, read, ...traceOf(r, read, y), ink: inkOf(v, heatInks(r.p)), beside: true, ring: r.view.xOf(r.days.from + (r.days.n - 0.5 + on.way.days) * DAY, r.plotW) }; }
    if (this.#hit(r, l.room, q.y) !== TOGETHER || q.y < top - 4 || q.y > foot + 5) return null;
    const at = clamp(restAt(q.y, y(now.read)), top, foot), v = at === y(now.read) ? now.read : (foot - at) / (foot - top); return { y: at, v, say: hundred, read, ...traceOf(r, read, y), ink: inkOf(now.read, heatInks(r.p)), beside: true };
  }
  /** What is at a height in the strip: a signal's id, or that of the reading over the rows. */
  #hit(r: StripRoom, room: MapRoom, y: number): string {
    const at = y - r.top, { rows } = room; if (at < 4 || at >= r.h) return ''; if (!rows.length || at <= rows[0]!.y - 3) return TOGETHER;
    let best = 0; rows.forEach((l, i) => { if (Math.abs(l.y + l.h / 2 - at) < Math.abs(rows[best]!.y + rows[best]!.h / 2 - at)) best = i; }); return this.#rowsOn(r.days)[best]!.i.id;
  }
  /** What the pointer is on. It is shown once the pointer has rested a moment, and from then on at once for whatever it comes to, until it leaves the strip. */
  #see(ctx: CanvasRenderingContext2D, r: StripRoom, q: Pointer | null): void {
    const room = this.#room(ctx, r); this.#last = { r, room }; if (this.#led) return; this.#under = q !== null && q.region === 'strip' && q.x < r.axisX ? this.#hit(r, room, q.y) : '';
    if (!this.#under) { this.#rested = 0; window.clearTimeout(this.#wait); this.#tapped = ''; } else if (!this.#rested) { this.#rested = performance.now(); this.#wait = window.setTimeout(() => this.page.chart.invalidateOver(), DWELL_MS + 12); }
    const shown = this.#under && (this.#shown || q!.touch || performance.now() - this.#rested >= DWELL_MS) ? this.#under : ''; if (shown !== this.#shown) { this.#shown = shown; this.page.wear(shown); }
    const later = q !== null && this.page.ahead.rows !== null && q.x > r.view.xOf(r.days.from + r.days.n * DAY, r.plotW) && q.x < r.plotW;
    if (shown && shown !== TOGETHER && (!later || !RUNS_ON.has(shown))) { const box = this.page.chart.over.getBoundingClientRect(); (this.#card ??= new HoverCard()).show(later ? this.#endSays(shown) : this.#rowSays(shown, r.days), box.left + q!.x, box.top + r.top + 6); } else this.#card?.hide();
  }
  /** Why a row ends today. */
  #endSays(id: string): InfoLine[] {
    const r = this.page.held(id); return r ? [{ text: r.i.name(), bold: true }, { text: t('It ends today.'), rule: true }, { text: TOO_ROUGH.has(id) ? t('It can be worked out for a future price, but on past days it came out too far off to show on its own. It still counts in the overall reading.') : t('It depends on what people do with their coins, which no price can tell.'), color: 'muted', wrap: true }] : [];
  }
  #rowSays(id: string, days: Days): InfoLine[] {
    const r = this.page.held(id); if (!r) return []; const day = knownDay(r.made.read, this.page.day), v = r.made.read[day]!, place = r.place[day]!, turned = leansOf(id) < 0;
    return [{ text: r.i.name(), bold: true }, { text: r.i.asks(), color: 'muted', wrap: true }, { label: dayWords(days.from + day * DAY), text: Number.isFinite(v) ? r.i.say(v) : '–', rule: true }, ...(Number.isFinite(place) ? [{ label: t('How high the price stands by it'), text: tc('{n} of 100', 'a reading from 0 to 100', { n: hundred(turned ? 1 - place : place) }) }] : []), ...(turned ? [{ text: t('A high reading means a low price, so it is reversed.'), color: 'muted' as const, wrap: true }] : []),
      { label: t('Published'), text: published(r.i, true) }, ...(r.i.since.sure === 'none' ? [{ text: t('Thin all along: without a date, nobody can say when it was available to read.'), color: 'muted' as const, wrap: true }] : r.since > 0 && day < r.since ? [{ text: t('Thin: on this day its rule did not exist yet.'), color: 'muted' as const, wrap: true }] : []), { text: this.page.chart.pointer?.touch ? t('The price above is in its colours. Touch it again to open its card.') : t('The price above is in its colours. Press to open its card.'), color: 'muted', rule: true, wrap: true }];
  }
  /** The signal a press at this height opens: with a mouse the one there, with a finger the one it touched before, for the first touch only shows it. */
  pick(y: number, touch: boolean): string { const l = this.#last, id = l ? this.#hit(l.r, l.room, y) : ''; if (!id || id === TOGETHER) { this.#tapped = ''; return ''; } const again = !touch || this.#tapped === id; this.#tapped = id; return again ? id : ''; }
  /** Let go of what is shown. */
  quiet(): void { this.#under = this.#shown = this.#tapped = this.#led = ''; this.#rested = 0; window.clearTimeout(this.#wait); this.#card?.hide(); this.page.wear(''); }
}
