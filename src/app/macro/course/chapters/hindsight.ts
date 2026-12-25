import { t, tn } from '../../../i18n.ts';
import { LOWS_LIT, LAMPS } from '../lamps.ts';
import { place } from '../order.ts';
import { about, day, inner, join, list, lowMonth, month, near, pct, short, times, usd } from '../say.ts';
import { END, type Answer, type Card, type CardId, type Chapter, type Ctx, type Edges, type Scene, type Verdict } from '../types.ts';
import { gave } from './line.ts';
import { FAMOUS } from './pair.ts';

/**
 * "Looking back, it was obvious." Two days whose readings are the same and whose following years were opposites, first without their dates, then every
 * day like them, then the day the course began with. The two were searched for because they are so alike, and the course says so.
 */
export const FIRST = '2014-11-02', SECOND = '2020-03-15';
/** The edges a hand can set: from a tenth of the day's price to twenty times. */
export const REACH = { from: 0.1, to: 20 } as const;
const a1 = (c: Ctx): number => c.T.at(FIRST), b1 = (c: Ctx): number => c.T.at(SECOND);
const bellOf = (c: Ctx): number => c.m.bell ?? 50;
/** Whether the person's own bell had rung in the fall a day belongs to, how long ago and at what price. */
function bell(c: Ctx, i: number): string {
  const n = bellOf(c), f = c.T.falls.find(q => i >= q.top && i < q.over), b = f && c.T.bell(f, n, i); if (!b) return t('not yet, rings at {n}', { n });
  const ago = i - b.day, k = times(c.T.close(b.day) / c.T.close(i)); if (!ago) return t('on this same day');
  return k === '1' ? tn(ago, '{n} day earlier, at about this price', '{n} days earlier, at about this price') : tn(ago, '{n} day earlier, at {k} times this price', '{n} days earlier, at {k} times this price', { k });
}
/** How many days before a day the person's own bell rang in the fall it belongs to; -1: it hadn't. */
function ago(c: Ctx, i: number): number { const f = c.T.falls.find(q => i >= q.top && i < q.over), b = f && c.T.bell(f, bellOf(c), i); return b ? i - b.day : -1; }
/** Of every hundred dollars gained or lost by the coins that moved lately: the losses, and the rest. */
const parts = (c: Ctx, i: number): { a: number; b: number } => { const a = Math.round(c.T.lossPart(i)); return { a, b: 100 - a }; };
const change = (share: number): string => share > 0 ? t('{n} % above it', { n: pct(share) }) : t('{n} % below it', { n: pct(share) });
/** The eight questions that can be asked of a day, with what it answers. */
export function cards(c: Ctx, both = false): Card[] {
  const make = (id: CardId, asks: string, of: (i: number) => string): Card => ({ id, asks, says: of(a1(c)), ...(both ? { second: of(b1(c)) } : {}) }), r = (i: number, id: 'sth_realized_price' | 'lth_realized_price'): number => c.T.close(i) / c.T.of(id)[i]! - 1;
  return [
    make('loss', t('How many coins are at a loss?'), i => t('{n} of 100', { n: c.T.seen[i]! })), make('sticker', t('How far is the price from the average sticker of all coins?'), i => change(-c.T.underSticker(i))),
    make('high', t('How far is the price below its high?'), i => `${pct(c.T.under(i))} %`), make('recent', t('How far is the price from the average sticker of the last five months?'), i => change(r(i, 'sth_realized_price'))),
    make('long', t('How far from all older coins’ average sticker?'), i => change(r(i, 'lth_realized_price'))), make('taken', t('Are losses being taken?'), i => t('${a} in losses for every ${b} in gains', parts(c, i))),
    make('lamps', t('How many lamps show “low”?'), i => String(i === a1(c) ? LOWS_LIT[FIRST] : LOWS_LIT[SECOND])), make('bell', t('Has your bell rung yet?'), i => bell(c, i)),
  ];
}
const DEFAULT: readonly CardId[] = ['loss', 'sticker', 'taken'];
export const chosen = (c: Ctx, both = false): Card[] => { const ids = c.m.three ?? DEFAULT; return cards(c, both).filter(q => ids.includes(q.id)); };
const blind = (c: Ctx, i: number, more: Partial<NonNullable<Scene['blind']>> = {}): Scene => ({ from: i - 365, to: i + 365, cut: i, blind: { day: i, ...more } });
/** The year after a day against the edges set for it. */
export interface Year { readonly low: number; readonly lowDay: number; readonly high: number; readonly end: number; /** The first day it closed outside, below or above; -1: never. */ readonly under: number; readonly over: number }
export function year(c: Ctx, i: number, e: Edges, until = i + 365): Year {
  const p = c.T.close(i), end = Math.min(until, c.T.days.n - 1); let low = Infinity, lowDay = i, high = 0, under = -1, over = -1;
  for (let k = i + 1; k <= end; k++) { const q = c.T.close(k) / p; if (q < low) { low = q; lowDay = k; } if (q > high) high = q; if (under < 0 && q < e.lo) under = k; if (over < 0 && q > e.hi) over = k; } return { low, lowDay, high, end: c.T.close(end) / p, under, over };
}
/** The first day's cover comes off. */
function lift(c: Ctx, e: Edges, dk = false): Verdict {
  const i = a1(c), y = year(c, i, e), w = { day: day(c.T, i), low: usd(c.T.close(y.lowDay)), f: pct(1 - y.low), n: y.lowDay - i, e: pct(y.end - 1), up: near(c.T, y.over), out: day(c.T, y.under) }, look = blind(c, i, { open: true, set: e }), base = { next: 'told', look, keep: { first: e } }, after = t('A year after that day, the price was {e} % higher.', w);
  if (y.under >= 0 && y.over >= 0) return { tag: 'out at both', ...base, say: join(t('It was {day}. First the price rose above your upper edge on {up}, then fell past the lower one to {low} after {n} days, {f} % below where the cover began.', w), after) };
  if (y.under >= 0) return { tag: 'out at the bottom', ...base, say: join(t('It was {day}. On {out} the price fell below your lower edge. The low was {low} after {n} days, {f} % below where the cover began.', w), after) };
  if (y.over >= 0) return { tag: 'out at the top', ...base, say: join(t('It was {day}. On {up} the price rose above your upper edge, then fell to {low} after {n} days, {f} % below where the cover began.', w), after) };
  return e.hi / e.lo > 6 ? { tag: dk ? 'dk-inside' : 'inside-with-room', ...base, say: join(t('It was {day}. The price fell {f} % to {low} after {n} days, inside your edges. You’d left plenty of room.', w), after) } : { tag: 'inside', ...base, say: join(t('It was {day}. Your edges held, even as the price fell {f} % to {low} after {n} days.', w), after) };
}
function liftSecond(c: Ctx, e: Edges): Verdict {
  const i = b1(c), y = year(c, i, e), before = c.m.first, deeper = !!before && e.lo <= before.lo - 0.05, w = { day: day(c.T, i), f: pct(1 - y.low), k: Math.round(y.end), up: day(c.T, y.over) }, look = blind(c, i, { open: true, set: e }), base = { next: 'same', look, keep: { second: e } };
  const low = t('The lowest close came one day later, {f} % down.', w), after = t('After a year the price was {k} times as high.', w);
  if (y.under >= 0) return { tag: 'out at the bottom', ...base, say: join(t('{day}.', w), t('One day later the price closed {f} % down, below your lower edge. That was the lowest close.', w), y.over >= 0 && t('On {up} the price crossed your upper edge.', w), after) };
  if (deeper) return { tag: 'learned from the first', ...base, say: join(t('After the first day, you set the lower edge deeper. This time the price went the other way. {day}.', w), low, y.over >= 0 && t('On {up} the price crossed your upper edge.', w), after) };
  return y.over >= 0 ? { tag: 'out at the top', ...base, say: join(t('{day}.', w), low, t('On {up} the price crossed your upper edge.', w), after) } : { tag: 'inside', ...base, say: join(t('{day}.', w), low, after, t('Your edges held, though you left them wide.')) };
}
/** Every day with half or more at a loss whose following year is known, as the five stretches they come in. */
const after = (c: Ctx): { of: readonly number[][]; days: number; lo: number; hi: number } => { const of = c.T.stretches(), y = of.flat().map(i => c.T.yearAfter(i)); return { of, days: y.length, lo: Math.min(...y.map(q => q.lo)), hi: Math.max(...y.map(q => q.hi)) }; };
const nameOf = (c: Ctx, days: readonly number[]): string => { const a = c.T.year(days[0]!), b = c.T.year(days[days.length - 1]!); return a === b ? String(a) : `${a}/${String(b).slice(2)}`; };
const SURE = (): ((n: number) => string) => n => t('{n} of 100 sure', { n });
const edgesOf = (a: Answer): Edges | null => a.kind === 'edges' ? { lo: a.lo, hi: a.hi } : null;
const dollars = (c: Ctx, e: Edges): { a: string; b: string } => ({ a: about(c.T.now * e.lo, 2), b: about(c.T.now * e.hi, 2) });
const today = (c: Ctx, marks: Scene['marks'] = []): Scene => ({ from: c.T.at('2025-01-01'), to: c.T.x + 365, cut: c.T.x, reach: [c.T.now * 0.3, 200_000], marks: [{ k: 'flag', day: c.T.x, words: `${short(c.T, c.T.x)} · ${usd(c.T.now)}` }, ...marks!] });
/** What has become of the edges set for 5 December 2026, up to the newest day there is. */
export function since(c: Ctx): string {
  const last = c.T.days.n - 1, n = last - c.T.x, e = c.m.now, y = year(c, c.T.x, e ?? { lo: 0, hi: Infinity }), out = Math.min(...[y.under, y.over].filter(i => i >= 0), Infinity), low = y.low < 1;
  const w = { n, day: day(c.T, last), price: usd(c.T.close(last)), out: Number.isFinite(out) ? day(c.T, out) : '', low: usd(c.T.close(y.lowDay)), at: day(c.T, y.lowDay), end: day(c.T, c.T.x + 365), start: usd(c.T.now) }, over = n > 365;
  return join(t('{n} days later, on {day}, a bitcoin costs {price}.', w), e && (Number.isFinite(out) ? t('The price left your edges on {out}.', w) : over ? t('All year long, the price stayed inside your edges.') : t('Your edges are still holding.')), low ? t('The lowest close since has been {low}, on {at}.', w) : t('No close since has fallen below {start}.', w), e && !over && t('This browser keeps your edges. Write them down too, and check back on {end}.', w));
}

/** The edges somebody has set for that year, for whoever comes back to look; empty: there are none. */
export const watched = (c: Ctx): string => c.m.now ? join(t('Your edges for the year after {day} are {a} to {b}.', { day: day(c.T, c.T.x), ...dollars(c, c.m.now) }), since(c)) : '';

export const chapter: Chapter = {
  id: 'hindsight', belief: () => t('Looking back, it was obvious.'), first: 'three',
  about: () => t('A day with no date, three questions, and the year that followed.'),
  needs: { chain: ['supply_in_profit_share', 'realized_price', 'sth_realized_price', 'lth_realized_price', 'realized_loss_sum_24h', 'realized_profit_sum_24h'] }, open: true,
  questions: {
    three: {
      lead: () => t('Here is an unknown day from Bitcoin’s past, with no date or dollar price. The scale shows multiples of that day’s price, and everything after is covered.'),
      ask: () => t('Ask three questions about this day. Pick the cards you want.'),
      control: c => ({ do: 'cards', cards: cards(c).map(({ id, asks }) => ({ id, asks })), choose: 3, none: t('I know this day') }), scene: c => blind(c, a1(c)),
      judge(a) {
        if (a.kind === 'none') return { tag: 'I know this day', next: 'which', say: t('Really? Let’s see where it is.') };
        if (a.kind !== 'set') return { tag: 'dk', next: 'range', keep: { three: DEFAULT }, say: t('Try these three. They show how many coins are at a loss, how far down the price is, and if people who let go take a loss.') };
        const ids = a.ids as CardId[], keep = { three: ids }, lamps = ids.includes('lamps');
        if (ids.includes('taken')) return { tag: lamps ? 'people-and-lamps' : 'one-about-people', next: 'range', keep, say: lamps ? t('One asks about people, the other two about the price. That includes the lamps, since nearly all depend on price alone.') : t('Two look at the price and one looks at people, so you aren’t relying on price alone.') };
        return { tag: lamps ? 'lamps-among-them' : 'three-times-the-price', next: 'swap', keep, say: lamps ? t('Three answers, yet hardly more than one witness. Two compare the price with its past, and nearly all the lamps do the same.') : t('Three answers, yet only one witness. All three compare the price with its past.') };
      },
    },
    swap: {
      ask: c => t('One of the eight asks about people instead: “{card}” Would you swap one of yours for it?', { card: cards(c).find(q => q.id === 'taken')!.asks }),
      control: () => ({ do: 'keys', keys: [{ key: 'swap', words: t('Swap one') }, { key: 'keep', words: t('Keep mine') }] }), dk: () => '', scene: c => blind(c, a1(c)),
      judge(a, c) {
        const next = 'range'; if (a.kind === 'key' && a.key === 'swap') { const three = [...(c.m.three ?? DEFAULT).slice(0, 2), 'taken' as const]; return { tag: 'swap', next, keep: { three }, say: t('${a} in losses for every ${b} in gains. That gives you two witnesses, if you count this one on its own.', parts(c, a1(c))) }; }
        return { tag: 'keep', next, say: c.m.witnesses !== undefined && c.m.witnesses <= 3 ? t('Fair enough. In chapter {k} you put the witnesses among 28 lamps at {n}. Weigh these three the same way.', { n: c.m.witnesses, k: place('lamps') }) : t('Fair enough. Keep in mind that they count as one when you weigh them.') };
      },
    },
    which: {
      ask: () => t('Pick the day on the chart.'), control: c => ({ do: 'day', from: c.T.at('2011-06-01'), to: c.T.x }), dk: () => t('Actually, I’m not sure'),
      scene: c => ({ from: c.T.at('2011-01-01'), to: c.T.x, cut: c.T.x }),
      judge(a, c) {
        const next = 'range', keep = { three: c.m.three ?? DEFAULT }; if (a.kind !== 'day') return { tag: 'dk', next, keep, say: t('It only looked familiar then. Chart shapes do that. Set your range without knowing the day.') };
        const off = Math.abs(a.day - a1(c));
        return off <= 45 ? { tag: 'right', next, keep: { ...keep, knew: true }, say: join(off <= 7 ? t('Yes, it’s {day}.', { day: day(c.T, a1(c)) }) : t('Close enough. It’s {day}.', { day: day(c.T, a1(c)) }), t('That means you’re remembering the chart, not reading it. Set your range anyway. The next day comes without a chart.')) } : { tag: 'another day', next, keep, say: t('It isn’t {day}. Looking back, chart shapes look a lot alike. Set your range without knowing the day.', { day: day(c.T, a.day) }) };
      },
    },
    range: {
      ask: () => t('How far could the price go over the next twelve months? Set the lowest and highest lines so you’d be surprised if it went outside them.'),
      control: c => ({ do: 'edges', ...REACH, cards: chosen(c) }), scene: c => blind(c, a1(c)),
      judge(a, c) { const e = edgesOf(a); return e ? lift(c, e) : { tag: 'dk', next: 'low', say: t('Nobody knows what comes next. Let’s take it one step at a time.') }; },
    },
    low: {
      ask: () => t('How deep a fall would surprise you? Set the lower edge.'), control: c => ({ do: 'edges', ...REACH, only: 'lo', cards: chosen(c) }), scene: c => blind(c, a1(c)),
      judge: a => { const e = edgesOf(a); return e ? { tag: 'set', next: 'top', keep: { half: e.lo }, say: '' } : { tag: 'dk', next: 'top', keep: { half: 0.5 }, say: t('Let’s set it at half for now.') }; },
    },
    top: {
      ask: () => t('How far up would surprise you? Set the upper edge.'), control: c => ({ do: 'edges', ...REACH, only: 'hi', cards: chosen(c) }), scene: c => blind(c, a1(c), { pale: { lo: c.m.half ?? 0.5, hi: REACH.to } }),
      judge(a, c) { const e = edgesOf(a), v = lift(c, { lo: c.m.half ?? 0.5, hi: e ? e.hi : 2 }, true); return e ? v : { ...v, say: join(t('Let’s set it at double for now.'), v.say) }; },
    },
    told: {
      ask: () => t('With the cover off, which of your three answers should have told you?'),
      control: c => ({ do: 'keys', keys: [...chosen(c).map(q => ({ key: q.id, words: `${q.asks} ${q.says!}` })), { key: 'none', words: t('None of them') }] }), scene: c => blind(c, a1(c), { open: true, ...(c.m.first ? { set: c.m.first } : {}) }),
      judge(a, c) {
        const next = 'twin'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('Bring all three along then. Let’s try another day.') };
        if (a.key === 'none') return { tag: 'none', next, say: t('None of them? Let’s see if the next day looks any clearer.') };
        const q = chosen(c).find(z => z.id === a.key)!; return { tag: 'a card', next, keep: { held: q.id }, say: t('Hold on to “{asks}” and its answer: {says}. Another day is next.', { asks: inner(q.asks), says: inner(q.says!) }) };
      },
    },
    twin: {
      lead: c => { const q = c.m.held && chosen(c, true).find(z => z.id === c.m.held); return q ? t('You kept one card: “{asks}” On the first day: {says}. On this day: {second}.', { asks: inner(q.asks), says: q.says!, second: q.second! }) : ''; },
      ask: () => t('Another unknown day, and your same three questions. Set the lowest and highest prices for the next twelve months.'),
      control: c => ({ do: 'edges', ...REACH, cards: chosen(c, true).map(q => ({ id: q.id, asks: q.asks, says: q.second! })) }), scene: c => blind(c, b1(c), { ...(c.m.knew ? { bare: true } : {}), ...(c.m.first ? { pale: c.m.first } : {}) }),
      judge(a, c) { const e = edgesOf(a); return e ? liftSecond(c, e) : { tag: 'dk', next: 'low2', say: t('Let’s take it one step at a time again.') }; },
    },
    low2: {
      ask: () => t('How deep a fall would surprise you this time? Set the lower edge.'), control: c => ({ do: 'edges', ...REACH, only: 'lo', cards: chosen(c, true).map(q => ({ id: q.id, asks: q.asks, says: q.second! })) }), scene: c => blind(c, b1(c), { ...(c.m.knew ? { bare: true } : {}), ...(c.m.first ? { pale: c.m.first } : {}) }),
      judge(a, c) { const e = edgesOf(a); return e ? { tag: 'set', next: 'top2', keep: { half: e.lo }, say: '' } : { tag: 'dk', next: 'top2', keep: { half: c.m.first?.lo ?? 0.5 }, say: t('Let’s use the one from before.') }; },
    },
    top2: {
      ask: () => t('How far up would surprise you? Set the upper edge.'), control: c => ({ do: 'edges', ...REACH, only: 'hi', cards: chosen(c, true).map(q => ({ id: q.id, asks: q.asks, says: q.second! })) }), scene: c => blind(c, b1(c), { ...(c.m.knew ? { bare: true } : {}), pale: { lo: c.m.half ?? 0.5, hi: REACH.to } }),
      judge(a, c) { const e = edgesOf(a), v = liftSecond(c, { lo: c.m.half ?? 0.5, hi: e ? e.hi : c.m.first?.hi ?? 2 }); return e ? v : { ...v, say: join(t('Let’s use the one from before.'), v.say) }; },
    },
    same: {
      ask: () => t('Almost the same answers twice, yet opposite years followed. What do you make of it?'),
      control: () => ({ do: 'keys', keys: [{ key: 'worthless', words: t('The readings tell us nothing') }, { key: 'wrong', words: t('I picked the wrong questions') }, { key: 'few', words: t('Two days aren’t enough') }] }), scene: c => blind(c, b1(c), { open: true, ...(c.m.second ? { set: c.m.second } : {}) }),
      judge(a) {
        const next = 'five'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('Two days can’t tell us much, and these two were picked from more than 3,500 days for looking alike. Let’s check all days like them.') };
        if (a.key === 'wrong') return { tag: 'the wrong questions', next: 'others', say: t('Let’s flip over the other five cards.') };
        return a.key === 'few' ? { tag: 'too few', next, say: t('True, and there’s more. These two were picked from more than 3,500 days precisely because they look so alike. Let’s check all days like them.') } : { tag: 'worthless', next, say: t('Both times they were right about the day itself. They just said nothing about the year after. Is it always like that?') };
      },
    },
    others: {
      ask: () => t('Which of the eight cards would have told these two days apart?'),
      control: c => ({ do: 'cards', cards: cards(c, true), choose: 1, none: t('None of them'), heads: [short(c.T, a1(c)), short(c.T, b1(c))] }), scene: c => blind(c, b1(c), { open: true }),
      judge(a, c) {
        const next = 'five', searched = t('Besides, these two were picked from more than 3,500 days because they look so alike. Let’s check all days like them.'), rung = [ago(c, a1(c)), ago(c, b1(c))] as const, slide = rung[0] >= 20 && rung[1] >= 0 && rung[1] <= 10;
        if (a.kind === 'none' && slide) { const q = cards(c, true).find(z => z.id === 'bell')!; return { tag: 'none, but the bell', next, say: t('Only your bell differs. First: {a}. Then: {b}. The first followed a slow slide and the second a crash, yet two days can’t tell if that decides it. Let’s check all days like them.', { a: q.says!, b: q.second! }) }; }
        if (a.kind === 'none') return { tag: 'none', next, say: join(t('None of them would.'), searched) };
        if (a.kind !== 'set') return { tag: 'dk', next, say: join(t('Look across the pairs. Hardly any differ.'), searched) };
        const q = cards(c, true).find(z => z.id === a.ids[0])!, w = { a: q.says!, b: q.second! };
        if (q.id === 'lamps') { const i = c.T.at('2014-10-04'); return { tag: 'the lamps', next, say: t('{a} against {b}. More lamps before the year that went up? On {day} it was {b} too, and a year later the price was {f} % lower. Let’s check all days like them.', { ...w, day: day(c.T, i), f: pct(1 - c.T.yearAfter(i).end) }) }; }
        if (q.id === 'bell' && Math.min(...rung) >= 20) return { tag: 'the bell, both times long ago', next, say: join(t('First: {a}. Then: {b}. Both times the bell rang months before, and the price kept falling.', w), searched) };
        if (q.id === 'bell' && slide) return { tag: 'the bell', next, say: t('First: {a}. Then: {b}. The first followed a slow slide and the second a crash, yet two days can’t tell if that decides it. Let’s check all days like them.', w) };
        return { tag: 'another', next, say: join(t('{a} and {b}. No real difference there.', w), searched) };
      },
    },
    five: {
      ask: c => t('By {day}, five stretches with half or more of all coins at a loss lay more than a year back. That gives {n} days whose following year we know. Set your edges so every one of those years fits inside.', { day: day(c.T, c.T.x), n: after(c).days }),
      control: () => ({ do: 'edges', ...REACH }), scene: c => ({ from: c.T.x - 1, to: c.T.x + 365, cut: c.T.x, blind: { day: c.T.x, after: true } }),
      judge(a, c) {
        const q = after(c), years = q.of.map(s => s.map(i => i)), e = edgesOf(a), w = { f: pct(1 - q.lo), k: Math.round(q.hi) }, look: Scene = { from: c.T.x - 1, to: c.T.x + 365, cut: c.T.x, blind: { day: c.T.x, after: true, years, ...(e ? { set: e } : {}) } }, next = 'now';
        const wide = t('The price ranged from {f} % lower to {k} times as high.', w), five = t('Those five stretches also belong to something that came back every time. If it hadn’t, nobody would draw this chart.');
        if (!e) return { tag: 'dk', next, look, say: join(wide, five) };
        const keep = { five: e }, down = q.of.filter(s => s.some(i => c.T.yearAfter(i).lo < e.lo)), up = q.of.filter(s => s.some(i => c.T.yearAfter(i).hi > e.hi)), names = (s: number[][]): string => list(s.map(d => nameOf(c, d)));
        if (down.length && up.length) return { tag: 'out at both', next, look, keep, say: join(t('Both edges were crossed.'), wide, five) };
        if (down.length) return { tag: 'out at the bottom', next, look, keep, say: join(t('After {years}, the fall went past your lower edge.', { years: names(down) }), wide, five) };
        return up.length ? { tag: 'out at the top', next, look, keep, say: join(t('After {years}, the rise went above your upper edge.', { years: names(up) }), wide, five) } : { tag: 'holds all', next, look, keep, say: join(t('Every year fits inside. That’s how wide the price has ranged, from {f} % lower to {k} times as high.', w), five) };
      },
    },
    now: {
      lead: c => t('Now comes the day this course keeps coming back to, {day}, at {price}. {n} of 100 coins were at a loss. The price was {x} % below the average sticker, with ${a} in losses for every ${b} in gains, and {lamps} lamps showed “low”.', { ...parts(c, c.T.x), day: day(c.T, c.T.x), price: usd(c.T.now), n: c.T.seen[c.T.x]!, x: pct(c.T.underSticker(c.T.x)), lamps: LAMPS.length }),
      ask: () => t('On that day, nobody knew what would follow. Set your edges for the next twelve months.'), control: c => ({ do: 'edges', ...REACH, dollars: c.T.now }), scene: c => today(c),
      judge(a, c) {
        const e = edgesOf(a), next = 'sure3'; if (!e) return { tag: 'dk', next, say: t('Leaving it open is an answer too. Readings describe the day you’re looking at, not what comes next.') };
        const w = dollars(c, e), last = c.m.five, wide = last ? Math.log(e.hi / e.lo) / Math.log(last.hi / last.lo) : 1, keep = { now: e };
        if (wide < 0.7) return { tag: 'narrower', next, keep, say: t('From {a} to {b}, narrower than for the earlier days. Then you must know something about this day that those didn’t show.', w) };
        if (wide > 1.4) return { tag: 'wider', next, keep, say: t('From {a} to {b}, wider than for the earlier days. Then you’re leaving room for something none of those days showed.', w) };
        return { tag: 'as wide', next, keep, say: last ? t('From {a} to {b}. That’s roughly as wide as for the earlier days.', w) : t('You set {a} to {b}.', w) };
      },
    },
    sure3: {
      ask: () => t('And how sure are you now that the low was in on that day?'),
      control: c => ({ do: 'bar', min: 0, max: 100, says: SURE(), marks: [...(c.m.sure1 === undefined ? [] : [{ at: c.m.sure1, words: t('at first') }]), ...(c.m.sure2 === undefined ? [] : [{ at: c.m.sure2, words: t('after chapter {n}', { n: place('lamps') }) }])] }), scene: c => today(c),
      judge(a, c) {
        const next = 'since'; if (a.kind !== 'count') return { tag: 'dk', next, say: t('After all those questions, you’ve earned that answer.') };
        const s = c.m.sure1, w = { s3: a.n, s1: s ?? 0, k: place('lamps') }, keep = { sure3: a.n }; if (s === undefined) return { tag: 'for the first time', next, keep, say: t('{s3} of 100. Keep that number, since it appears on the last page.', w) };
        if (a.n <= s - 8) return { tag: 'lower', next, keep, say: t('You said {s1} of 100 when you first saw the 28 lamps, and {s3} now. Nothing about that day has changed.', w) };
        return a.n >= s + 8 ? { tag: 'higher', next, keep, say: t('{s3} of 100, up from {s1} at the start of chapter {k}. You’ve seen what followed such days, though remember how few there were.', w) } : { tag: 'the same', next, keep, say: t('{s3} of 100, about where you started chapter {k}. Now you know what that number rests on, and what it doesn’t.', w) };
      },
    },
    since: {
      lead: since, ask: () => t('One last thing. Someone points to a chart and says the low is in. What do you ask first?'),
      control: () => ({ do: 'keys', keys: [{ key: 'line', words: t('Was that line drawn before the low, or after?') }, { key: 'pair', words: t('How many other signs fit the past just as well?') }, { key: 'worst', words: t('Lowest by which measure?') }, { key: 'half', words: t('How often did that sign come too early?') }, { key: 'fewer', words: t('Did someone let go, or did coins just move?') }, { key: 'lamps', words: t('How many of those signals are one and the same?') }, { key: 'hindsight', words: t('What followed all the other days like this one?') }] }),
      scene: c => ({ from: c.T.at('2025-06-01'), to: Math.max(c.T.days.n - 1, c.T.x + 365), cut: c.T.days.n - 1, reach: [c.T.now * 0.4], marks: [{ k: 'flag', day: c.T.x, words: `${short(c.T, c.T.x)} · ${usd(c.T.now)}` }, ...(c.m.now ? [{ k: 'band' as const, lo: c.T.now * c.m.now.lo, hi: c.T.now * c.m.now.hi, from: c.T.x, to: c.T.x + 365, tone: 'accent' as const, words: t('your edges') }] : [])] }),
      judge(a, c) {
        const next = 'words'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('Start with the shortest one then. How do you know?') };
        const of: Record<string, () => string> = {
          line: () => { const w = { month: month(c.T, gave(c)) }; return c.m.line2 === undefined ? t('Take the highest line under every close up to 2023. You could only draw it looking back, and in {month} the price fell through it.', w) : t('You drew your own line with every low up to 2023 already on the chart. In {month}, the price fell through it.', w); },
          pair: () => { // The person's own pair, where it did mark all three; whoever was shown the famous one, or left halfway, hears of all pairs.
            const { short: a, long: b } = c.m; return a !== undefined && b !== undefined && (a !== FAMOUS[0] || b !== FAMOUS[1]) && c.T.fits(a, b) ? t('The signal you built, {a} and {b} days, marked three highs out of three. So did more than a thousand others.', { a, b }) : t('More than a thousand pairs of moving averages mark the three great highs of the past. You only hear about the pair somebody picked.');
          },
          worst: () => c.m.worst ? t('Just like the six lows. You picked {month} as the worst, then had to say by what measure.', { month: lowMonth(c.T, c.m.worst) }) : t('Just like the six lows. Which of them looked worst depended on what you measured.'),
          half: () => c.m.bell === undefined ? t('Think of the bell at half. It rang six times, and five times the price still dropped by more than a quarter.') : t('Think of your bell set at {n}. Every number rang too early, too late, or not at all.', { n: c.m.bell }),
          fewer: () => t('Take December 17, 2026. More losses were taken than on any day before, yet nobody can say who gave up.'),
          lamps: () => t('Remember the 28 lamps. When nothing but the price changed, 25 went out.'),
          hindsight: () => { const q = after(c); return t('Think of those five stretches, from {f} % lower to {k} times as high. Anyone who shows you one day picked it.', { f: pct(1 - q.lo), k: Math.round(q.hi) }); },
        };
        return { tag: `as in ${a.key}`, next, say: of[a.key]!() };
      },
    },
    words: {
      ask: () => t('Now for the last sentence. Tap the words that claim too much.'),
      control: c => { const e = c.m.first; return { do: 'words', parts: [
        { id: 'back', text: t('Looking back,'), far: 'no', say: t('That much is honest. Most people leave it out.') }, { text: t('it') },
        { id: 'was', text: t('was'), far: 'yes', say: e ? t('Now it looks obvious. On the day itself, you set your edges from {a} to {b} times the price.', { a: times(e.lo), b: times(e.hi) }) : t('Now it looks obvious. On the day itself, you left it open.') },
        { id: 'obvious', text: t('obvious.'), far: 'yes', say: t('Two days had nearly the same readings, and you would have had to tell them apart.') },
      ] }; },
      scene: c => blind(c, a1(c), { open: true }), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: () => t('That was the last chapter.'),
  own: () => t('Looking back, it seems obvious. On the day itself, nearly the same readings led to opposite years.'),
  names: () => t('Elsewhere, people call this “hindsight bias”.'),
  on: () => '',
};
