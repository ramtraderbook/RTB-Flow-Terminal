import { t, tn } from '../../i18n.ts';
import { el } from '../../dom.ts';
import { LANDSCAPE_MAX_HEIGHT, compactBar, isCoarse } from '../../device.ts';
import { lampOf } from '../bar.ts';
import { gauge, turnGauge } from '../meter.ts';
import { DAY } from '../candles.ts';
import { indicator, leansOf } from '../catalog.ts';
import { LOSS } from '../scale.ts';
import { changeText, dayWords, lengthWords, macroPrice, shareText } from '../dates.ts';
import { weightAt } from '../here.ts';
import type { MacroPage } from '../page.ts';
import type { MacroSettings } from '../state.ts';
import { TOGETHER, VOTERS } from '../together.ts';
import { FALLING, asks, sinceDay, type Facts } from './facts.ts';
import { ease, readMs, rest, type Film } from './film.ts';
import { lowestAfter, pickDay, type LikeDay } from './like.ts';
import { draw, flag, held, hung, plate, ring, seen, span, wires, yourTurn, type Box, type Mark, type Stage } from './stage.ts';
import type { Caption, DepthBar, FigureRow, Strip } from './strip.ts';

/**
 * The scenes of the tour of the Macro view. They tell one story with the real page: the hand goes through the coin's life and the dials answer it;
 * the visitor points at a day of their own; that day and today are set side by side; and a day like today, chosen by chance, is shown with its
 * future hidden, so that what the page is for (what could be known then?) is felt before it is explained. Nothing a scene does is kept: it is
 * drawn with settings lent for the time (state.ts `lend`), and the tour takes away what it put up (tour.ts).
 */
export type SceneId = 'life' | 'yours' | 'coins' | 'then' | 'before' | 'after' | 'now' | 'more' | 'dial' | 'signals' | 'fold' | 'ruler' | 'data' | 'compass';
/** What has happened in this tour so far: the day the visitor took (or the page for them), and the day like today with what they said of it. */
export interface Story { day: number; pick: LikeDay | null; shown: number[]; said: 'ahead' | 'behind' | null }
export interface Take {
  readonly page: MacroPage; readonly film: Film; readonly stage: Stage; readonly strip: Strip; readonly f: Facts; readonly story: Story;
  /** Show a caption (with words of its own), and wait until it has been read; where nothing moves by itself, until the visitor goes on. */
  say(id: string, title?: string, body?: string): void; read(): Promise<void>;
  /** The visitor's own hand leads: `tell` is called with each day it points at; the day it took, or null when nobody came. */
  lead(tell: (day: number) => void): Promise<number | null>;
  /** A key on the chart takes a day for them. */
  take(day: number): void;
  /** Play another scene of the tour, or one of the closer looks. */
  open(id: SceneId): void; guide(): void; course(): void; end(): void;
}
export interface Scene {
  readonly id: SceneId;
  captions(f: Facts, page: MacroPage, open: Pick<Take, 'open' | 'guide' | 'course' | 'end'>): Caption[];
  /** About how long it plays by itself (ms). */
  readonly ms: number;
  can?(page: MacroPage, f: Facts): boolean;
  /** Its view is cut at a day of the past: the replay stays on from the scene before. */
  readonly cut?: true;
  readonly set?: Partial<MacroSettings>;
  play(k: Take): Promise<void>;
}

/** A phone's bar: its row of instruments shows only a few at a time (a scene slides it to the one it is about, the lamps at its end too), and most keys are behind its three dots. */
const narrow = (page: MacroPage): boolean => page.root.clientWidth < 700;
/** A phone held either way: a past day's candles need all the room there is, so the lines and their names make way. */
const cramped = (page: MacroPage): boolean => narrow(page) || page.root.clientHeight <= LANDSCAPE_MAX_HEIGHT;
const dayText = (page: MacroPage, day: number): string => dayWords(page.allDays.from + day * DAY);
const yearOf = (page: MacroPage, day: number): string => String(new Date(page.allDays.from + day * DAY).getUTCFullYear());
const closeOf = (page: MacroPage, day: number): number => page.allDays.c[day]!;
/** The share of the coins at a loss on a day, or null before the first day known. */
export function lossAt(page: MacroPage, day: number): number | null {
  const c = page.cost; if (!c) return null; const w = weightAt(c, 0, 0, page.allDays.from + (day + 1) * DAY, closeOf(page, day)); return w.all ? 1 - w.under / w.all : null;
}
/** The dials in the bar that stand at an end on a day, the furthest out first, no more than two of one deck. */
export function litDials(page: MacroPage, stage: Stage, day: number, most: number): HTMLElement[] {
  const decks = new Map<Element | null, number>();
  return page.settings.state.pins.flatMap(id => { const at = page.bar.dialOf(id), r = page.readingAt(id, day); return at && stage.box(at) && r.ready && (r.place >= 0.95 || r.place <= 0.05) ? [{ at, off: Math.abs(r.place - 0.5) }] : []; })
    .sort((a, b) => b.off - a.off).filter(q => { const d = q.at.closest('.deck'), n = decks.get(d) ?? 0; decks.set(d, n + 1); return !d || n < 2; }).slice(0, most).map(q => q.at);
}
/** What answers a day: light from it to the dials that stand at an end (on a phone to the lamps), and beside it what all of them together say. */
export function answering(page: MacroPage, stage: Stage, day: () => number, k: () => number = () => 1, out: () => number = () => 1): Mark {
  let at = -1, lit: HTMLElement[] = [], n = { high: 0, low: 0 }; if (narrow(page)) page.bar.slideTo(page.bar.lampsAt);
  return (g, s, now) => {
    const d = day(); if (d !== at) { at = d; n = page.tally(d); lit = !n.high && !n.low ? [] : narrow(page) ? [page.bar.lampsAt] : litDials(page, stage, d, 4); }
    const a = k(), o = out(); draw(wires(() => s.on(d), () => lit.map(b => s.box(b)), () => a * o), g, s, now); for (const b of lit) draw(ring(() => s.box(b), () => Math.max(0, (a - 0.7) / 0.3) * o), g, s, now);
    if (!n.high && !n.low) return; const q = s.on(d), left = q.x > s.plot.x + s.plot.w * 0.72, up = n.high >= n.low; g.globalAlpha = Math.min(1, a * 1.6) * o; plate(g, s.p, up ? t('{n} say high', { n: n.high }) : t('{n} say low', { n: n.low }), q.x + (left ? -16 : 22), q.y + (up ? -20 : 34), left ? -1 : 1, s.plot.x + s.plot.w);
  };
}
/** The dials answer the day the hand is at, for as long as it rests there. */
async function answer({ page, film, stage }: Take, day: number, ms: number): Promise<void> {
  let k = 0, out = 1; const off = stage.add(answering(page, stage, () => day, () => k, () => out)); await film.over(260, v => { k = rest(v); }); await film.over(ms); await film.over(130, v => { out = 1 - v; }); off();
}
/** What one dial says on a day, large beside it: the one that stands highest of those in sight (on a phone, of all in the bar, with its light to the lamps). */
async function oneDial({ page, film, stage }: Take, day: number): Promise<void> {
  const high = page.settings.state.pins.flatMap(id => { const i = indicator(id), r = page.readingAt(id, day), key = page.bar.dialOf(id) ?? null; return i && lampOf(i, r) === 'high' ? [{ i, r, key, seen: stage.box(key) !== null }] : []; }), one = high.sort((a, b) => Number(b.seen) - Number(a.seen) || b.r.place - a.r.place)[0]; if (!one) return;
  const said = t('higher than {share} of the days before', { share: shareText(one.r.place) }), dial = gauge(page.look, 'large', leansOf(one.i.id)), card = el('div', { class: 'mc-tour-dial' }, el('b', { textContent: one.i.name() }), dial as unknown as Node, el('span', { textContent: said })), to = one.seen ? one.key : page.bar.lampsAt; if (narrow(page) && !one.seen) page.bar.slideTo(to); turnGauge(dial, back => back ? null : { place: 0.5, early: false, ready: true }); stage.root.append(card);
  let k = 0, top = { x: 0, y: 0 }; const off = [stage.add((_g, s) => { const q = s.on(day), p = s.plot, w = card.offsetWidth, h = card.offsetHeight, x = Math.max(p.x + 6, Math.min(p.x + p.w - w - 6, q.x + 26)), y = Math.min(q.y + 34, p.y + p.h - h - 8); card.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; card.style.opacity = k.toFixed(2); top = { x: x + w / 2, y }; }),
    stage.add(wires(() => top, () => [stage.box(to)], () => k)), stage.add(ring(() => stage.box(to), () => k))];
  await film.over(280, v => { k = rest(v); }); turnGauge(dial, back => back ? page.readingAt(one.i.id, day - back) : one.r); await film.over(Math.max(2300, readMs(one.i.name() + said) * 0.8)); await film.over(180, v => { k = 1 - v; }); for (const f of off) f(); card.remove();
}
async function glide({ film, stage }: Take, to: number, ms: number): Promise<void> { const from = stage.hand ?? to; await film.over(ms, k => { stage.hand = from + (to - from) * ease(k); }); stage.hand = to; }
/** The hand goes to a key of the bar and presses it. */
async function pressKey({ film, stage }: Take, of: () => Box | null, run: () => void): Promise<void> {
  const b = of(), a = stage.hand !== null ? stage.on(stage.hand) : { x: stage.plot.x + stage.plot.w / 2, y: stage.plot.y + stage.plot.h * 0.4 }; if (!b) { run(); return; } stage.hand = null; stage.release();
  await film.over(800, k => { const e = ease(k); stage.at = { x: a.x + (b.x + b.w * 0.6 - a.x) * e, y: a.y + (b.y + b.h * 0.6 - a.y) * e }; });
  const off = stage.add(ring(of)); await film.over(380); await film.over(140, k => { stage.press = k; }); run(); await film.over(200, k => { stage.press = 1 - k; }); await film.over(500); off();
}
const topKey = (page: MacroPage, word: string): HTMLElement | null => [...page.bar.root.querySelectorAll<HTMLElement>('button')].find(b => b.textContent === word && b.getClientRects().length > 0) ?? page.bar.root.querySelector<HTMLElement>('.mc-more');

// ---- the story -------------------------------------------------------------------------------------------------------------------

const life: Scene = {
  id: 'life', ms: 16_500,
  captions: (f, page) => [
    { id: 'life', title: f.coin === 'BTC' ? t('The whole life of Bitcoin') : t('The life of {coin} so far', { coin: f.coin }), body: narrow(page) ? t('Every great high and low since {year}. Watch which lamps light up at each of them.', { year: String(f.year) }) : t('Every great high and low since {year}. Watch which gauges light up at each of them.', { year: String(f.year) }) },
    { id: 'today', ...todayWords(f, page) }],
  play: async k => {
    const { f, film, stage, page } = k; k.say('life'); stage.hand = f.last; await film.over(700);
    for (const [i, day] of f.stops.slice(0, -1).entries()) { await glide(k, day, 540); if (!i) await oneDial(k, day); await answer(k, day, 780); }
    await glide(k, f.last, 540); const today = (): void => { const w = todayWords(f, page); k.say('today', w.title, w.body); }; let of = page.tally(f.last).of; today();
    // Where the tour got here before all the indicators were worked out, the count goes on with them.
    k.stage.add(() => { const n = page.tally(f.last).of; if (n !== of) { of = n; today(); } }); await answer(k, f.last, 1500); await k.read();
  },
};
function todayWords(f: Facts, page: MacroPage): { title: string; body: string } {
  const n = page.tally(f.last), at = { price: macroPrice(f.price), under: shareText(f.under), low: n.low, high: n.high, of: Math.max(n.of, 1) };
  return { title: t('Today'), body: f.under < 0.02 ? t('{price}, about as high as it has ever been. Out of {of} indicators, {high} say high and {low} say low. Many use the same prices, so these are not {of} separate opinions.', at) : t('{price}, {under} below its record high. Out of {of} indicators, {low} say low and {high} say high. Many use the same prices, so these are not {of} separate opinions.', at) };
}

const yours: Scene = {
  id: 'yours', ms: 11_000,
  captions: (f, page) => [
    { id: 'yours', title: isCoarse() ? t('Touch a day you remember') : t('Point at a day you remember'), body: t('The day you first bought, or the high of {year}. Every gauge turns to that day, using only what was known by then.', { year: yearOf(page, famousOf(page, f)) }) },
    { id: 'pointed', ...pointedWords(page, f.last) }],
  play: async k => {
    const { page, f, story, stage } = k, famous = famousOf(page, f), high = page.allDays.h[famous]!; let mine = true, at: number | null = null; k.say('yours'); stage.add(yourTurn(t('Your turn'), () => mine));
    stage.add(held(() => at, d => isCoarse() ? [macroPrice(closeOf(page, d))] : [`${dayText(page, d)} · ${macroPrice(closeOf(page, d))}`, t('Press to use this day')]));
    // One day is offered where it stands, for whoever has none in mind: over its high, or, without room there, under what followed it, on a line of its own.
    const take = el('button', { type: 'button', class: 'mc-tour-side mc-tour-take', textContent: t('Use the high of {year}', { year: yearOf(page, famous) }), onclick: () => k.take(famous) }); stage.root.append(take); let side: { room: string; up: boolean } | null = null;
    stage.add((g, s) => {
      const p = s.plot, d = page.allDays, w = take.offsetWidth, h = take.offsetHeight, x = s.x(famous), y = s.y(high), legend = s.box(page.chart.root.querySelector('.mc-legend')), over = y - 31 - h, left = Math.max(p.x + 4, Math.min(p.x + p.w - w - 4, x - w / 2)), room = `${p.w}|${p.h}|${w}`;
      // Its side is chosen once: the words over the chart grow by a line when a day is pointed at, and it does not jump for that.
      if (side?.room !== room || page.chart.moving) side = { room, up: over >= p.y + 4 && !(legend && left < legend.x + legend.w && over < legend.y + legend.h + 4) }; const { up } = side;
      let foot = y; if (!up) for (let i = famous; i < d.n && s.x(i) < left + w + 6; i++) foot = Math.max(foot, s.y(d.l[i]!)); const top = up ? over : Math.min(p.y + p.h - h - 6, foot + 30);
      if (!up) { g.strokeStyle = s.p.text; g.lineWidth = 1.4; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(x, y); g.lineTo(x, top); g.stroke(); }
      take.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`; take.style.setProperty('--tip', `${(x - left).toFixed(1)}px`); take.classList.toggle('under', !up);
    });
    const day = await k.lead(d => { mine = false; at = d; if (isCoarse()) k.strip.word(t('Use this day')); const w = pointedWords(page, d); k.say('pointed', w.title, w.body); }); mine = false; at = null; take.remove(); k.strip.word(null); story.day = day ?? famous;
  },
};
function pointedWords(page: MacroPage, day: number): { title: string; body: string } {
  const n = page.tally(day), at = { price: macroPrice(closeOf(page, day)), high: n.high, low: n.low };
  return { title: dayText(page, day), body: !n.of ? at.price : n.high || n.low ? t('{price}. Indicators saying high: {high}, low: {low}.', at) : t('{price}. No indicator says high or low: an ordinary day.', at) };
}
/** The day the page takes for a visitor who takes none: of the great highs, the one most measures called high. */
export function famousOf(page: MacroPage, f: Facts): number {
  const highs = f.stops.slice(0, -1).filter((_, i) => i % 2 === 0), of = (d: number): number => { const n = page.tally(d); return n.of ? n.high / n.of : 0; };
  return highs.reduce((a, b) => of(b) > of(a) + 1e-9 ? b : a, highs[0] ?? Math.max(60, f.last - 1460));
}

const coins: Scene = {
  id: 'coins', ms: 9_000, can: page => page.coin === 'BTC' && page.cost !== null,
  captions: () => [{ id: 'coins', title: t('What the coins cost'), body: t('Behind the candles, each coin is shown at the price where it last moved, taken as its cost. Teal is in profit that day, purple is at a loss.') }],
  play: async k => {
    const { page, film, stage, strip, story, f } = k, then = lossAt(page, story.day), now = lossAt(page, f.last); k.say('coins');
    const rows = (a: number, b: number): FigureRow[] => [...(then === null ? [] : [{ word: dayText(page, story.day), value: t('{share} at a loss', { share: shareText(then) }), share: then * a, color: LOSS }]), { word: t('Today'), value: b > 0 && now !== null ? t('{share} at a loss', { share: shareText(now) }) : '', share: (now ?? 0) * b, color: LOSS }];
    let lit = 0; const column = (): Box | null => { const c = stage.column; return c.w > 4 ? c : null; }; strip.figure(rows(0, 0)); stage.hand ??= story.day;
    stage.add(wires(() => stage.on(stage.hand ?? f.last), () => [column()], () => lit)); await glide(k, story.day, 760); await film.over(300, v => { lit = rest(v); }); await film.over(500, v => strip.figure(rows(rest(v), 0))); await film.over(1700);
    await film.over(120, v => { lit = 1 - v; }); await glide(k, f.last, 900); await film.over(300, v => { lit = rest(v); }); await film.over(500, v => strip.figure(rows(1, rest(v)))); await film.over(1200); await k.read();
  },
};

const then: Scene = {
  id: 'then', ms: 11_500, cut: true,
  captions: (f, page) => [
    { id: 'then', title: t('Only what was known that day'), body: thenBody(page, f.last) },
    { id: 'since', title: t('From that day to today'), body: t('{change}. At its lowest since, on {day}, it was {share} below that day’s price.', { change: '+1,234 %', share: shareText(0.99), day: dayText(page, f.last) }) }],
  can: (page, f) => f.last > 400,
  play: async k => {
    const { page, film, stage, story, f } = k, day = Math.max(60, Math.min(f.last - 30, story.day)), d = page.allDays; page.chart.fit(0); page.replayTo(day);
    k.say('then', undefined, thenBody(page, day));
    stage.add(flag(() => day, dayText(page, day))); const key = topKey(page, t('Replay')); let k1 = 0; stage.add(ring(() => stage.box(key), () => k1)); await film.over(900); await film.over(320, v => { k1 = rest(v); }); await k.read(); k1 = 0;
    await film.over(3000, v => page.replayTo(day + (f.last - day) * ease(v))); const s = sinceDay(d, day); let grown = 0;
    k.say('since', undefined, s.low ? t('{change}. At its lowest since, on {day}, it was {share} below that day’s price.', { change: changeText(s.change), share: shareText(-s.low.share), day: dayText(page, s.low.day) }) : t('{change}. It never closed lower again.', { change: changeText(s.change) }));
    stage.add(span(() => ({ day, price: d.c[day]! }), () => ({ day: f.last, price: d.c[f.last]! }), changeText(s.change), () => grown)); if (s.low) { const low = s.low; stage.add((g, st) => { if (grown < 1) return; const q = st.on(low.day); g.fillStyle = st.p.bg; g.strokeStyle = st.p.text; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 4.5, 0, 2 * Math.PI); g.fill(); g.stroke(); plate(g, st.p, changeText(low.share), q.x, q.y + 20, 0, st.plot.x + st.plot.w); }); }
    await film.over(900, v => { grown = v; }); await k.read();
  },
};
const thenBody = (page: MacroPage, day: number): string => compactBar() ? t('On {day}, the chart ended here. Replay, under the three dots, takes you to any day like this.', { day: dayText(page, day) }) : t('On {day}, the chart ended here. The Replay button at the top takes you to any day like this.', { day: dayText(page, day) });

/** The part of the window a past day stands at: what is right of it is empty, and as wide whatever came after. */
const STANDS = 0.58, WINDOW = 4 * 365.25;
const before: Scene = {
  id: 'before', ms: 13_000, cut: true, can: (_, f) => asks(f.like),
  captions: (f, page) => [{ id: 'before', ...beforeWords(page, f, f.like.days[0] ?? null) }],
  play: async k => {
    const { page, film, stage, story, f } = k, pick = pickDay(f.like, Math.random, story.shown); if (!pick) return; story.pick = pick; story.said = null; story.shown = [...story.shown, pick.day];
    if (cramped(page)) page.settings.lend({ on: [] });
    const { day } = pick, w = beforeWords(page, f, pick), so = lowestSo(page, pick), at = page.allDays.from + (day + 1) * DAY, wide = Math.min(WINDOW, f.last * 0.7) * DAY; page.replayTo(day); page.chart.go(at - wide * STANDS, at + wide * (1 - STANDS), 1100);
    k.say('before', w.title, w.body); stage.add(flag(() => day, dayText(page, day))); await film.over(1300); let u = 0; if (so < day) stage.add(seen(so, page.allDays.l[so]!, `${macroPrice(page.allDays.l[so]!)} ${changeText(page.allDays.l[so]! / page.allDays.h[pick.fall.high]! - 1)}`, () => u)); await film.over(300, v => { u = v; });
    let said: (v: 'ahead' | 'behind') => void = () => {}; const answered = new Promise<'ahead' | 'behind'>(done => { said = done; });
    const key = (word: string, is: 'ahead' | 'behind'): HTMLButtonElement => el('button', { type: 'button', class: `mc-tour-side ${is}`, textContent: word, onclick: () => said(is) });
    const both = el('div', { class: 'mc-tour-ask' }, key(t('That was the low'), 'behind'), key(t('It went lower'), 'ahead')); stage.root.append(both);
    let placed = '', top = 0; stage.add((_g, s) => { const size = `${s.plot.w}|${s.plot.h}|${both.offsetWidth}`; if (size !== placed) { both.classList.remove('aside'); top = answersAt(page, s, day, both); placed = `${s.plot.w}|${s.plot.h}|${both.offsetWidth}`; } both.style.left = `${s.x(day + 0.5).toFixed(1)}px`; both.style.top = `${top.toFixed(1)}px`; }); story.said = await film.ask(11_000, answered); both.remove();
  },
};
/** How high the two answers stand: over the candles beside the day, or under them where they would hide the high it is all about. Without room for
    either (a phone held sideways) they stand one over the other on the empty side of the day. */
function answersAt(page: MacroPage, s: Stage, day: number, both: HTMLElement): number {
  const d = page.allDays, h = both.offsetHeight, left = s.x(day) - both.offsetWidth / 2, legend = s.box(page.chart.root.querySelector('.mc-legend')), free = Math.max(s.plot.y + 8, legend && left < legend.x + legend.w ? legend.y + legend.h + 8 : 0);
  let high = Infinity, low = 0; for (let i = day; i >= 0 && s.x(i) > left - 8; i--) { high = Math.min(high, s.y(d.h[i]!)); low = Math.max(low, s.y(d.l[i]!)); }
  // The words at a great high or low stand up to 24 px off it; the day's date is at the foot.
  const over = high - 24 - h, under = low + 28, usual = Math.max(free, s.plot.y + s.plot.h * 0.16); if (over >= free) return Math.min(usual, over); if (under + h <= s.floor - 36) return under;
  both.classList.add('aside'); return usual;
}
/** The day of the lowest price of such a day's fall, as far as it had come by then. */
function lowestSo(page: MacroPage, { day, fall }: LikeDay): number { const d = page.allDays; let low = fall.high; for (let i = fall.high + 1; i <= day; i++) if (d.l[i]! < d.l[low]!) low = i; return low; }
function beforeWords(page: MacroPage, f: Facts, q: LikeDay | null): { title: string; body: string } {
  const at = { day: dayText(page, q?.day ?? f.last), under: shareText(q?.under ?? f.like.under), low: macroPrice(q ? page.allDays.l[lowestSo(page, q)]! : f.price) };
  return f.like.today ? { title: t('Have we been here before?'), body: t('{day}: {under} below its high, about as far down as today. What came after is hidden. Its lowest so far: {low}. Was that the low?', at) }
    : { title: t('A day in the middle of a fall'), body: t('{day}: {under} below its high. What came after is hidden, from the gauges too. Its lowest so far: {low}. Was that the low?', at) };
}

const after: Scene = {
  id: 'after', ms: 9_000, cut: true, can: (_, f) => asks(f.like),
  captions: (f, page) => { const q = f.like.days[0]; return q ? [{ id: 'after', ...afterWords(page, q) }] : []; },
  play: async k => {
    const { page, film, stage, f, story } = k; story.pick ??= pickDay(f.like, Math.random, story.shown); const pick = story.pick; if (!pick) return; const { day, fall } = pick, d = page.allDays, w = afterWords(page, pick), stop = stillFell(page, pick);
    // On to the lowest price that was to come, where it rests, then well past it or to the new high: the fall is seen to its end.
    const end = Math.min(f.last, Math.max(day + 240, stop ? stop.day + 150 : 0, pick.ahead ? 0 : Math.min(fall.over + 20, day + 900))), v = page.chart.view, t1 = Math.max(v.t1, d.from + (end + 40) * DAY); page.replayTo(day); if (cramped(page)) page.settings.lend({ on: [] }); if (t1 > v.t1 + DAY) page.chart.go(v.t0, t1, 2600);
    stage.add(flag(() => day, dayText(page, day), () => 1, story.said === null ? '' : story.said === 'ahead' ? t('You said: it went lower') : t('You said: that was the low'))); k.say('after', w.title, w.body); let grown = 0; const to = stop?.day ?? (fall.low === day ? null : fall.low), rested = stop ? Math.min(end, stop.day + 4) : end;
    if (to !== null) stage.add(span(() => ({ day, price: d.c[day]! }), () => ({ day: to, price: d.l[to]! }), changeText(d.l[to]! / d.c[day]! - 1), () => grown));
    await film.over(stop ? 2000 : 2900, u => page.replayTo(day + (rested - day) * ease(u))); await film.over(900, u => { grown = u; }); if (stop) { await film.over(1700); await film.over(1600, u => page.replayTo(rested + (end - rested) * ease(u))); } await k.read();
  },
};
/** The lowest price still to come after such a day, where it was a fall worth the name: with the low behind, the price has gone far under many a day all the same. */
const FELL = 0.1;
function stillFell(page: MacroPage, q: LikeDay): { day: number; share: number } | null { const low = lowestAfter(page.allDays, q); return low && (q.ahead || low.share >= FELL) ? low : null; }
function afterWords(page: MacroPage, q: LikeDay): { title: string; body: string } {
  const d = page.allDays, { low, over } = q.fall, off = { time: lengthWords(low - q.day), share: shareText(1 - d.l[low]! / d.c[q.day]!), high: lengthWords(over - q.day) };
  if (q.ahead) return { title: t('It went lower'), body: t('The low came {time} later, {share} below this day’s price. The next new high took {high} from here.', off) };
  if (low === q.day) return { title: t('That was the low'), body: t('It was this very day. The next new high came {high} later.', off) };
  const fell = stillFell(page, q); if (fell) return { title: t('That was the low'), body: t('Even so, {time} later the price fell {share} below this day’s price again. The next new high took {high} from here.', { ...off, time: lengthWords(fell.day - q.day), share: shareText(fell.share) }) };
  return { title: t('That was the low'), body: t('The low had come {time} earlier, {share} below this day’s price. The next new high took {high} from here.', { ...off, time: lengthWords(q.day - low) }) };
}

/**
 * What the great falls that came this far down say of this one, both ways where they do: each may have gone deeper, and each have been shallower
 * than the one before. How many days they spent at this depth is left out: a price falls fast and recovers slowly, so most such days lie behind a
 * low, and a count of them would read as odds.
 */
export function depthWords(f: Facts): string {
  const { falls, deeper, milder } = f.depths, n = falls.length;
  if (f.under < FALLING) return tn(n, '{n} great fall of this coin is over. Nobody knows how deep the next one goes, or when it comes.', '{n} great falls of this coin are over. Nobody knows how deep the next one goes, or when it comes.');
  const came = tn(n, '{n} great fall came this far down before.', '{n} great falls came this far down before.');
  if (deeper === n && milder) return `${came} ${t('Each went deeper than this one so far, yet each was shallower than the last. Both are true. Neither says what comes next.')}`;
  const went = deeper === n ? (n === 1 ? t('It went deeper than this one has so far.') : t('Each went deeper than this one has so far.')) : deeper ? tn(deeper, '{n} of them went deeper than this one has so far.', '{n} of them went deeper than this one has so far.') : t('This one has already gone deeper.');
  return `${came} ${went} ${n === 1 ? t('One fall proves nothing: nobody knows yet what comes next.') : t('So few falls prove nothing: nobody knows yet what comes next.')}`;
}
const now: Scene = {
  id: 'now', ms: 10_500, can: (_, f) => f.depths.falls.length > 0,
  captions: f => [{ id: 'now', title: f.under < FALLING ? t('And the next time?') : t('And today?'), body: depthWords(f) }],
  play: async k => {
    const { page, film, stage, strip, f } = k, { low, depth } = f.depths, falls = f.depths.falls.slice(-5), falling = f.under >= FALLING;
    const bars: DepthBar[] = falls.map(q => ({ word: yearOf(page, q.high), depth: q.depth })), marks = falls.map(({ high, low: at }) => ({ high, low: at })); if (falling) { bars.push({ word: t('Now'), depth, open: true }); marks.push({ high: f.high, low }); }
    const grown = marks.map(() => 0); k.say('now'); strip.depths(bars, 0); stage.add(hung(marks, i => grown[i]!)); await film.over(700);
    for (const i of marks.keys()) { strip.depths(bars, i + 1); await film.over(620, v => { grown[i] = ease(v); }); await film.over(260); } await film.over(1200); await k.read();
  },
};

const more: Scene = {
  id: 'more', ms: 0,
  captions: (_f, page, q) => {
    const key = (word: string, run: () => void, cls = ''): HTMLButtonElement => el('button', { type: 'button', class: cls, textContent: word, onclick: run }), look = (id: SceneId, word: string): HTMLButtonElement[] => LOOKS[id]?.can?.(page, _f) === false ? [] : [key(word, () => q.open(id))];
    return [{ id: 'more', title: t('The page is yours'), body: t('Look closer at one thing, or explore on your own. The round knob at the top turns back to Live.'),
      keys: [...(asks(_f.like) ? [key(t('Guess another day'), () => q.open('before'))] : []), ...look('dial', t('Show one indicator')), ...look('signals', t('All signals together')), ...look('fold', t('Compare the cycles')), ...look('ruler', t('Draw with the magnet')), ...look('compass', t('Compass')), ...look('data', t('My data')), key(t('Guide'), () => q.guide()), key(t('Take the course'), () => q.course(), 'mc-tour-course'), key(t('Done'), () => q.end(), 'mc-tour-begin')] }];
  },
  play: async k => { k.say('more'); await k.film.over(400); },
};

// ---- one thing more closely ------------------------------------------------------------------------------------------------------

const dial: Scene = {
  id: 'dial', ms: 9_000, set: { on: [] },
  captions: () => [{ id: 'dial', title: t('One gauge, one indicator'), body: t('Further right means higher than nearly all days before, further left means lower. It lights up near either end. Press a gauge to show its indicator.') }],
  play: async k => {
    const { page, film, stage, f } = k, id = ['lossshare', 'mvrv', 'rsiw', 'rsim'].find(q => page.ready(q) && page.bar.dialOf(q)) ?? page.settings.state.pins.find(q => page.bar.dialOf(q)) ?? ''; k.say('dial'); const at = page.bar.dialOf(id); if (at) page.bar.slideTo(at); await film.over(400);
    await pressKey(k, () => stage.box(at), () => page.settings.lend({ on: [id] })); stage.at = null; const [a, b] = [famousOf(page, f), f.last]; stage.hand = a; await film.over(700); await glide(k, b, 2600); await k.read();
  },
};
const signals: Scene = {
  id: 'signals', ms: 17_000, can: page => page.coin === 'BTC', set: { on: [], tall: {}, dyed: false },
  captions: () => [
    { id: 'signals', title: t('All signals together'), body: t('One gauge adds up {n} signals. Under the price, each is a row: the scale’s top colour where it called the price high, its bottom colour where it called it low.', { n: VOTERS.length }) },
    { id: 'signals-row', title: t('What one signal said'), body: t('Point at a row, and the price above takes its colours. The row stays thin until the day the signal was published: before that, nobody could read it.') },
  ],
  play: async k => {
    const { page, film, stage, f } = k, key = page.bar.root.querySelector('.mc-all'); k.say('signals'); page.want(TOGETHER); if (key) page.bar.slideTo(key); await film.over(400);
    await pressKey(k, () => stage.box(key), () => page.settings.lend({ on: [TOGETHER] })); stage.at = null; let gone = false;
    // Its parts may still be on their way.
    try { await film.ask(9000, (async () => { while (!gone && !page.ready(TOGETHER)) await new Promise(done => window.setTimeout(done, 100)); return null; })()); } finally { gone = true; }
    stage.hand = famousOf(page, f); await film.over(900); await glide(k, f.last, 2400); await k.read(); const rows = ['rsiw', 'mvrvz'].filter(id => page.rowOf(id) !== null); if (!rows.length) return;
    k.say('signals-row'); let from = stage.on(f.last); stage.hand = null; stage.release();
    for (const id of rows) {
      const a = from, b = { x: stage.plot.x + stage.plot.w * 0.42, y: stage.plot.y + page.rowOf(id)! }; await film.over(900, v => { const e = ease(v); stage.at = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }; }); page.lead(id); from = b; await film.over(2400);
    }
    await k.read();
  },
};
const fold: Scene = {
  id: 'fold', ms: 9_000,
  captions: (_f, page) => [{ id: 'fold', title: t('Fold'), body: page.coin === 'BTC' ? t('The four-year stretches are laid over one another, starting at ×1 from each halving. The line compares them at the same age.') : t('The cycles are laid over one another, starting at ×1 from each high. The line compares them at the same age.') }],
  play: async k => {
    const { page, film, stage } = k; k.say('fold'); await film.over(400); await pressKey(k, () => stage.box(topKey(page, t('Fold'))), () => page.settings.lend({ fold: page.coin === 'BTC' ? 'halving' : 'top' })); stage.at = null; await film.over(700);
    await film.over(3000, v => page.foldAt(0.02 + (page.foldToday - 0.02) * ease(v))); page.foldAt(null); await film.over(900); await k.read();
  },
};
const ruler: Scene = {
  id: 'ruler', ms: 10_000, can: page => page.turnsFrom(0.35).some(q => q.side === 'low'),
  captions: () => [{ id: 'ruler', title: t('Drawing with the magnet'), body: t('A point you draw snaps to a nearby high or low, to the exact day, even on monthly candles. What you draw here is not saved.') }],
  play: async k => {
    const { page, film, stage, f } = k, d = page.allDays, lows = f.stops.slice(0, -1).filter((_, i) => i % 2 === 1), a = lows[lows.length - 1] ?? 0, b = f.high > a ? f.high : f.last; k.say('ruler'); if (!isCoarse()) page.settings.lend({ tray: true }); await film.over(500);
    const from = { x: 0, y: 0 }, to = { t: d.from + (a + 0.5) * DAY, p: d.l[a]! }, far = { t: d.from + (b + 0.5) * DAY, p: d.h[b]! }, spot = (q: { t: number; p: number }): { x: number; y: number } => ({ x: stage.x((q.t - d.from) / DAY - 0.5), y: stage.y(q.p) }); from.x = stage.plot.x + stage.plot.w * 0.35; from.y = stage.plot.y + stage.plot.h * 0.45;
    // Near the low the point leaves the hand and goes to it; then the ruler is drawn out to the high, and caught there.
    await film.over(1200, v => { const e = ease(v), z = spot(to); stage.at = { x: from.x + (z.x + 13 - from.x) * e, y: from.y + (z.y + 11 - from.y) * e }; }); const caught = (q: { t: number; p: number }, words: string): (() => void) => stage.add((g, s) => { const z = spot(q); g.strokeStyle = s.p.accent; g.lineWidth = 2.2; g.beginPath(); g.arc(z.x, z.y, 7, 0, 2 * Math.PI); g.stroke(); plate(g, s.p, words, z.x + 16, z.y - 20, 1, s.plot.x + s.plot.w); });
    const first = caught(to, t('The low: {price}, {day}', { price: macroPrice(to.p), day: dayText(page, a) })); await film.over(700); await film.over(140, v => { stage.press = v; }); await film.over(140, v => { stage.press = 1 - v; }); await film.over(500); first();
    await film.over(1700, v => { const e = ease(v), z = spot(far), s = spot(to); stage.at = { x: s.x + 13 + (z.x - s.x) * e, y: s.y + 11 + (z.y - s.y) * e }; const p = v >= 0.97 ? far : { t: stage.tAt(stage.at.x), p: stage.priceAt(stage.at.y) }; page.drawing.show('measure', [to, p]); });
    page.drawing.show('measure', [to, far]); caught(far, t('The high: {price}, {day}', { price: macroPrice(far.p), day: dayText(page, b) })); await film.over(1200); await k.read();
  },
};
const data: Scene = {
  id: 'data', ms: 7_000,
  captions: () => [{ id: 'data', title: t('What you make is yours'), body: t('Your drawings, settings and scripts stay in this browser. My data saves them as one file, and brings them back anywhere.') }],
  play: async k => { const { page, film, stage } = k; k.say('data'); await film.over(300); let u = 0; stage.add(ring(() => stage.box(topKey(page, t('My data'))), () => u)); await film.over(400, v => { u = rest(v); }); await film.over(1500); await k.read(); },
};
const compass: Scene = {
  id: 'compass', ms: 9_000, can: page => page.compass.held !== null,
  captions: () => [{ id: 'compass', title: t('The Compass'), body: t('One gauge shows where the price stands in its cycle, from Deep value to Extreme risk. Its strip under the chart shows this for every day.') }],
  play: async k => {
    const { page, film, stage, f } = k; k.say('compass'); const key = page.bar.root.querySelector('.mc-compass'); if (key) page.bar.slideTo(key); await film.over(300); let u = 0; stage.add(ring(() => stage.box(key), () => u)); await film.over(400, v => { u = rest(v); }); page.settings.lend({ compass: { ...page.settings.state.compass, on: true } }); stage.hand = f.last; await film.over(600);
    for (const day of f.stops.slice(0, -1).slice(-4)) { await glide(k, day, 700); await film.over(900); } await glide(k, f.last, 700); await k.read();
  },
};

/** The tour, in its order. */
export const STORY: readonly Scene[] = [life, yours, coins, then, before, after, now, more];
/** What can be looked at by itself, from the tour's end or from the guide. */
export const LOOKS: Partial<Record<SceneId, Scene>> = { dial, signals, fold, ruler, data, compass };
