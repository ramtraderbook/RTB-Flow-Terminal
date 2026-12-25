import { t, tn } from '../../../i18n.ts';
import { asked, at, flag, price, sceneOf } from '../scenes.ts';
import { change, day, daysWords, join, list, month, pct, short, usd } from '../say.ts';
import { END, type Chapter, type Ctx, type Mark, type Pick, type Scene, type Verdict } from '../types.ts';

/** "It's overbought. It has to fall." A gauge that ends at a hundred has to come down again; a price has no such end. */
/** The day the gauge first went over 70 in the rise of 2020, and the high that followed. */
export const BEGAN = '2020-10-23', HIGH = '2021-04-13';
/** Five great highs, and the one the gauge did not call hot. */
export const HIGHS = ['2013-04-09', '2013-12-04', '2017-12-16', '2021-04-13', '2021-11-08'] as const, QUIET = '2021-11-08';
const HOT = 70;
const reads = (c: Ctx, i: number): number => Math.round(c.T.heat[i]!);
const gauge = (c: Ctx, upto?: number): Mark => ({ k: 'gauge', id: 'heat', words: t('the gauge'), of: c.T.heat, lo: 0, hi: 100, ticks: [0, 50, 100], says: v => String(v), reads: v => t('gauge at {n}', { n: Math.round(v) }), lines: [{ at: HOT, words: t('“overbought” from {n} on', { n: HOT }) }], ...(upto === undefined ? {} : { upto }) });

const called = (c: Ctx): number => c.m.called ?? at(c, BEGAN);
/** What became of a call: when the price had fallen so far, and what it did before. */
interface Fate { readonly kind: 'never' | 'soon' | 'late' | 'right'; readonly on: number; readonly top: number }
function fate(c: Ctx, fall: number): Fate {
  const { T } = c, i = called(c), p = T.close(i), on = T.reached(i, p * (1 - fall / 100)), high = at(c, HIGH); if (on === null) return { kind: 'never', on: T.x, top: T.most(i, T.x) };
  const top = T.most(i, on); if (T.close(top) >= 1.25 * p || on - i > 365) return { kind: 'late', on, top }; return on < high && T.close(high) >= 1.25 * p ? { kind: 'soon', on, top: high } : { kind: 'right', on, top };
}
/** The call, the line it was held to, and the price up to where that was settled. */
function settled(c: Ctx, fall: number): Scene {
  const { T } = c, i = called(c), goal = T.close(i) * (1 - fall / 100), f = fate(c, fall), end = f.kind === 'soon' ? f.top + 7 : f.on, low = T.lowest(i, T.x), days = f.kind === 'never' ? [i, ...(low > i ? [low] : [])] : f.kind === 'right' ? [i, f.on] : [...new Set([i, f.top, f.on])];
  return sceneOf(c, '2020-01-01', end + Math.round((end - at(c, '2020-01-01')) * 0.03), end, [{ k: 'line', price: goal, words: `${usd(goal)} · ${change(-fall / 100)}`, tone: 'accent' }, ...days.map(d => flag(c, d))]);
}
const own = (c: Ctx): number => c.m.fall ?? 25;
/** The fall somebody named, in fives, and no larger than what all eight days had settled by the end of 2023. */
const by = (c: Ctx): number => Math.max(5, Math.min(25, Math.round(own(c) / 5) * 5));
const fell = (c: Ctx): number[] => c.T.hot.filter(d => c.T.came(d, by(c)) === 'fall');
const picks = (c: Ctx): Pick[] => c.T.hot.map(d => ({ id: String(d), day: d, words: short(c.T, d) }));
const named = (c: Ctx, days: readonly number[]): string => list(days.map(d => month(c.T, d)));

/** Two times fourteen weeks, one after the other, and what each week brought. */
export const STRETCHES = ['2012-10-09', '2013-01-15', '2013-04-23'] as const;
const [A, B, C] = STRETCHES;
const weeks = (c: Ctx, from: string, to: string): (readonly [number, number])[] => { const out: (readonly [number, number])[] = []; for (let d = at(c, from) + 7; d <= at(c, to); d += 7) out.push([d, c.T.close(d) - c.T.close(d - 7)]); return out; };
const sums = (c: Ctx, from: string, to: string): { up: number; down: number; rose: number } => { let up = 0, down = 0, rose = 0; for (const [, v] of weeks(c, from, to)) { if (v > 0) { up += v; rose++; } else down -= v; } return { up, down, rose }; };
const rise = (c: Ctx): number => Math.round(100 * (c.T.close(at(c, B)) / c.T.close(at(c, A)) - 1));
const stretch = (c: Ctx, cut: string, marks: readonly Mark[] = []): Scene => sceneOf(c, '2012-08-30', '2013-04-28', cut, [flag(c, at(c, A)), flag(c, at(c, B)), ...(cut === C ? [flag(c, at(c, C))] : []), ...marks]);
/** The same with a bar for every week, each stretch on its own scale: in dollars the second is a hundred times the first. */
function beside(c: Ctx, told: boolean): Scene {
  const said = (a: string, b: string): { words?: string } => { const s = sums(c, a, b); return told ? { words: t('up {a}, down {b}', { a: usd(s.up), b: usd(s.down) }) } : {}; }, mark = (d: string): Mark => flag(c, at(c, d), t('{price}, gauge at {n}', { price: price(c, at(c, d)), n: reads(c, at(c, d)) }));
  return { ...sceneOf(c, '2012-08-30', '2013-04-28', C, [flag(c, at(c, A), price(c, at(c, A))), mark(B), mark(C), { k: 'bars', of: [...weeks(c, A, B), ...weeks(c, B, C)], span: 7, says: v => v < 0 ? `−${usd(-v)}` : usd(v), ...(told ? {} : { words: t('each week’s rise or fall') }), parts: [{ from: at(c, A), to: at(c, B), ...said(A, B) }, { from: at(c, B), to: at(c, C), ...said(B, C) }] }]), tall: true };
}
export const EVEN = Array.from({ length: 15 }, (_, k) => 100 * 1.01 ** k);
const even = (c: Ctx): Scene => ({ ...beside(c, true), made: { closes: EVEN, words: t('fourteen made-up weeks, up from 100') } });

export const COOL = '2016-05-28';
const cool = (c: Ctx): number => c.T.cooled(at(c, COOL));
const cooled = (c: Ctx): { of: number; higher: number } => { const back = c.T.hot.map(d => [d, c.T.cooled(d)] as const).filter(q => q[1] <= at(c, '2023-12-31')); return { of: back.length, higher: back.filter(([d, k]) => c.T.close(k) > c.T.close(d)).length }; };

export const chapter: Chapter = {
  id: 'heat', belief: () => t('It’s overbought. It has to fall.'), first: 'stop',
  about: () => t('A gauge calls the price “too hot”. What is it watching, and what can it tell you?'),
  needs: {},
  questions: {
    stop: {
      lead: c => c.tries ? '' : t('The upper line shows the price of a bitcoin. The lower one is a gauge many people watch, and it runs from 0 to 100. On {day}, it climbs over {n}, and from there on people call the price “overbought”. What comes next is covered.', { day: day(c.T, at(c, BEGAN)), n: HOT }),
      ask: c => t('With a bitcoin at {price}, the gauge reads {n}. What do you say?', { price: price(c, stop(c)), n: reads(c, stop(c)) }),
      control: () => ({ do: 'keys', keys: [{ key: 'now', words: t('It has to fall now') }, { key: 'wait', words: t('Not yet, show me four more weeks') }] }),
      scene: c => sceneOf(c, '2020-01-01', '2021-06-15', stop(c), [gauge(c), flag(c, stop(c))]),
      judge(a, c) {
        const i = stop(c), next = i + 28, x = c.T.close(next) / c.T.close(i) - 1, high = at(c, HIGH); if (a.kind === 'key' && a.key === 'now') return { tag: 'now', next: 'deep', keep: { called: i }, say: '' };
        if (c.tries && a.kind !== 'key') return { tag: 'dk', next: 'deep', say: t('Then let’s go back to the day it all began and see what happened from there.') };
        if (reads(c, next) < HOT) return { tag: 'never called it', next: 'first', look: sceneOf(c, '2020-01-01', '2021-06-15', next, [gauge(c), flag(c, high), flag(c, next)]), say: t('Four weeks later, the gauge is down to {n}, and you never called a fall. The highest close was {high}, more than three weeks ago, when the gauge read {m}.', { n: reads(c, next), high: price(c, high), m: reads(c, high) }) };
        const on = x > 0.05 ? t('Four weeks later, the price is up {x} %.', { x: pct(x) }) : t('After four more weeks, the price has barely moved.');
        return a.kind === 'key' ? { tag: 'not yet', next: 'stop', say: on } : { tag: 'dk at first', next: 'stop', say: join(t('You don’t have to call a fall on the first day.'), on) };
      },
    },
    deep: {
      lead: c => c.tries ? '' : c.m.called === undefined ? t('Suppose someone calls a fall on {day}, at {price}.', { day: day(c.T, called(c)), price: price(c, called(c)) }) : t('You made your call on {day}, at {price}.', { day: day(c.T, called(c)), price: price(c, called(c)) }),
      ask: () => t('How far must the price fall for that call to come true? Drag the line down.'),
      control: c => { const p = c.T.close(called(c)); return { do: 'price', lo: p / 5, hi: p, start: p, says: q => `${usd(q)} · ${change(q / p - 1)}`, live: q => drawn(c, q) }; },
      scene: c => drawn(c, c.T.close(called(c))),
      judge(a, c) {
        const { T } = c, i = called(c), p = T.close(i), fall = a.kind === 'price' ? Math.max(1, Math.round(100 * (1 - a.price / p))) : 25, f = fate(c, fall), low = T.lowest(i, T.x), first = a.kind === 'price' ? '' : t('Few who make such a call name a price. Let’s try {n} % lower.', { n: fall });
        if (a.kind === 'price' && fall < 5 && !c.tries) return { tag: 'hardly a fall', next: 'deep', say: t('A fall that small happens in most months, hot gauge or not. Pull the line down to a fall that really counts.') };
        const w = { on: day(T, f.on), time: daysWords(f.on - i), top: price(c, f.top), today: day(T, T.x), price: usd(p), low: price(c, low), up: pct(T.close(f.top) / p - 1), n: reads(c, i) }, keep = a.kind === 'price' ? { fall } : {}, look = settled(c, fall), dk = a.kind === 'price' ? '' : 'dk, ';
        switch (f.kind) {
          case 'never': return { tag: `${dk}never`, next: 'first', look, keep, say: join(first, low === i ? t('The price never got that low. Up to {today}, it hasn’t closed below {price} again.', w) : t('The price never fell that far. Up to {today}, the lowest close since then was {low}.', w)) };
          case 'soon': return { tag: `${dk}soon, and then far higher`, next: 'counts', look, keep, say: join(first, t('The price hit that line {time} later, on {on}, then turned and climbed to {top}.', w)) };
          case 'late': return { tag: `${dk}late`, next: 'counts', look, keep, say: join(first, t('The price reached that level {time} later, on {on}. On the way there, it had climbed to {top}.', w)) };
          default: { const nov = at(c, BEGAN) + 28; return { tag: `${dk}right`, next: 'first', look, keep, say: join(first, t('The price got there {time} later, on {on}, after rising {up} % at most. So that call came true, with the gauge at {n}.', w), t('Back in {month}, the gauge had read {m} at {low}, and the price more than tripled from there.', { month: month(T, nov), m: reads(c, nov), low: price(c, nov) })) }; }
        }
      },
    },
    counts: {
      ask: () => t('The price did fall that far. Would you count the call as right?'),
      control: () => ({ do: 'keys', keys: [{ key: 'yes', words: t('Yes') }, { key: 'no', words: t('No') }] }), scene: c => settled(c, own(c)),
      judge(a, c) {
        const next = 'first', f = fate(c, own(c)); if (a.kind !== 'key') return { tag: 'dk', next, say: t('That depends on what was meant. Saying “it has to fall” names no price and no day, so nobody can settle it.') };
        if (a.key === 'yes') return { tag: 'yes', next, say: t('Then you don’t need the gauge. Whatever it read, {n} of 100 days from 2011 to 2023 were followed, sooner or later, by a price {f} % lower.', { n: c.T.lower(own(c)), f: own(c) }) };
        if (f.kind === 'soon') return { tag: 'no, it was over too soon', next, say: t('The fall did come first, but it lasted only days, and a much larger rise followed right after.') };
        return c.T.close(f.top) >= 1.25 * c.T.close(called(c)) ? { tag: 'no, it rose first', next, say: t('So it isn’t enough that a fall comes some day, not when the price has climbed a long way first.') } : { tag: 'no, it took too long', next, say: t('Then waiting more than a year is too long. That a fall comes some day isn’t enough.') };
      },
    },
    first: {
      lead: c => t('Let’s try a test we can settle. Here are the eight days from 2012 to 2023 when the gauge climbed over {n} after months below it. After each, we can check which came first: a fall of {f} % or a rise of {f} %.', { f: by(c), n: HOT }),
      ask: () => t('After which of these days did the fall come first?'),
      control: c => ({ do: 'pick', of: picks(c), many: true }), scene: c => hot(c),
      judge(a, c) {
        const right = fell(c), f = by(c), k = right.length, ids = a.kind === 'set' ? a.ids.map(Number) : [], hit = right.filter(d => ids.includes(d)), wrong = ids.filter(d => !right.includes(d)).sort((p, q) => p - q), next = 'any', look = hot(c, [{ k: 'signs', of: c.T.hot.map(d => ({ day: d, words: short(c.T, d), up: !right.includes(d) })) }]);
        const w = { f, days: named(c, right), hit: named(c, hit), wrong: named(c, wrong), missed: named(c, right.filter(d => !hit.includes(d))), n: c.T.hot.length - k }, rest = t('After the other {n}, the price rose {f} % first.', w);
        if (a.kind !== 'set') return { tag: 'dk', next, look, say: t('Follow the arrows. Only after {days} did the fall come first.', w) }; if (!ids.length) return { tag: 'none', next, look, say: join(tn(k, 'There was one after all, {days}.', 'There were {n} after all, {days}.', { days: w.days }), rest) };
        if (!wrong.length) return hit.length === k ? { tag: 'exact', next, look, say: join(t('That’s right, {days}.', w), rest) } : { tag: 'one missed', next, look, say: join(t('You got {hit} right, and the fall came first after {missed} too.', w), rest) };
        return hit.length === k ? { tag: 'too many', next, look, say: join(t('You spotted {days}, though after {wrong} the rise came first.', w), tn(k, 'That makes 1 of 8.', 'That makes {n} of 8.')) } : { tag: 'the wrong ones', next, look, say: join(t('After {wrong}, the rise came first.', w), t('The fall came first only after {days}.', w)) };
      },
    },
    any: {
      lead: c => tn(fell(c).length, 'After 1 of 8 hot days, the fall came first. On its own, that says little until we know how all the other days did.', 'After {n} of 8 hot days, the fall came first. On its own, that says little until we know how all the other days did.'),
      ask: c => t('Take any day from 2011 to 2023, whatever the gauge read. After how many of 100 did a fall of {f} % come before a rise of {f} %?', { f: by(c) }),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 days', { n }) }), scene: c => sceneOf(c, '2011-06-08', '2023-12-31', '2023-12-31', []),
      judge(a, c) {
        const n = c.T.fallFirst(by(c)), k = fell(c).length, w = { n, k }, next = 'calm', look = sceneOf(c, '2011-06-08', '2023-12-31', '2023-12-31', [{ k: 'paint', tone: d => d < at(c, '2011-06-08') || d > at(c, '2023-12-31') ? null : c.T.came(d, by(c)) === 'fall' ? 'loss' : c.T.came(d, by(c)) === 'rise' ? 'profit' : null }, { k: 'note', words: t('purple: the fall came first') }]), shown = { next, truth: n, look };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The fall came first after {n} of 100 days, and after {k} of the 8 hot ones. Eight days can’t prove the gauge wrong, but nothing here proves it right.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: join(a.n === n ? t('Yes, exactly {n}.', w) : t('Not far off, it was {n}.', w), t('After a hot day, the fall came first no more often than after any other. Eight days are few, though, so that alone proves nothing.')) };
        return a.n > n ? { tag: 'too many', ...shown, say: t('Not that many, only {n}. After most days the price rose first, and the same held after most of the hot days.', w) } : { tag: 'too few', ...shown, say: t('More than that, {n}. After the hot days, the fall came first no more often than that, {k} of 8 times.', w) };
      },
    },
    calm: {
      lead: c => t('What does this gauge actually watch? Over the fourteen weeks up to {day}, the price moved from {a} to {b}, up {x} %.', { day: day(c.T, at(c, B)), a: price(c, at(c, A)), b: price(c, at(c, B)), x: rise(c) }),
      ask: () => t('What does the gauge read at the end of that stretch?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => String(n) }), scene: c => stretch(c, B),
      judge(a, c) {
        const n = reads(c, at(c, B)), w = { n, x: rise(c) }, shown = { next: 'steep', truth: n, look: stretch(c, B, [gauge(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The gauge reads {n}, already “overbought” after a climb of only {x} %.', w) };
        if (Math.abs(a.n - n) <= 5) return { tag: 'near', ...shown, say: join(a.n === n ? t('Yes, exactly {n}.', w) : t('Close, the gauge reads {n}.', w), t('Even a rise of just {x} % pushed the reading over the line.', w)) };
        return a.n < n ? { tag: 'too low', ...shown, say: t('Hotter than that, {n}. A climb of only {x} % pushed the gauge into “overbought”.', w) } : { tag: 'too high', ...shown, say: t('Cooler than that, {n}. Even so, a rise of just {x} % put the gauge into “overbought”.', w) };
      },
    },
    steep: {
      lead: c => t('Now take the next fourteen weeks. The price climbed nearly tenfold, from {b} to {c}, and only one of those weeks ended lower.', { b: price(c, at(c, B)), c: price(c, at(c, C)) }),
      ask: () => t('Where does the gauge stand now?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => String(n) }), scene: c => stretch(c, C),
      judge(a, c) {
        const n = reads(c, at(c, C)), w = { n, x: rise(c), m: reads(c, at(c, B)) }, shown = { next: 'sees', truth: n, look: stretch(c, C, [gauge(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The gauge reads {n}. A rise of {x} % counted as “overbought”, and a climb of nearly tenfold doesn’t.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: join(a.n === n ? t('Yes, exactly {n}.', w) : t('Close, the gauge reads {n}.', w), t('A climb of nearly tenfold didn’t carry your guess up high, and it didn’t carry the gauge there either.')) };
        if (a.n < n) return { tag: 'too low', ...shown, say: t('Higher than that, {n}, yet below the line. Fourteen weeks earlier, a rise of {x} % had been enough for “overbought”.', w) };
        return a.n >= 85 ? { tag: 'far too high', ...shown, say: t('Just {n}. After a climb of nearly tenfold, the gauge is back below “overbought”.', w) } : { tag: 'too high', ...shown, say: t('Cooler, {n}. A rise of {x} % had pushed the gauge to {m}, and a climb of nearly tenfold brings it back under the line.', w) };
      },
    },
    sees: {
      lead: c => c.tries ? '' : t('Below the price, bars now show each week’s rise or fall in dollars. Each stretch uses its own scale.'),
      ask: () => t('What do you think the gauge is watching?'),
      control: () => ({ do: 'keys', keys: [{ key: 'high', words: t('How high the price is') }, { key: 'far', words: t('How far the price rose') }, { key: 'many', words: t('How many weeks went up') }, { key: 'both', words: t('How big the rises are beside the falls') }] }),
      scene: c => beside(c, false),
      judge(a, c) {
        const one = sums(c, A, B), two = sums(c, B, C), w = { a: usd(one.up), b: usd(one.down), c: usd(two.up), d: usd(two.down), n: reads(c, at(c, B)), m: reads(c, at(c, C)), p: price(c, at(c, B)), q: price(c, at(c, C)), i: one.rose, j: two.rose }, look = beside(c, true), next = 'even';
        const does = t('The gauge adds up the rises and the falls, with the latest weeks counting most, and shows what share came from rises. {a} up against {b} down gives the rises a bigger share than {c} against {d}.', w);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: join(t('Compare the two colours.'), does) }; if (a.key === 'both') return { tag: 'right', next, look, say: join(t('Yes, that’s all it’s watching.'), does) };
        if (c.tries) return { tag: 'a second miss', next, look, say: join(t('That isn’t it either. Compare the two colours.'), does) };
        if (a.key === 'high') return { tag: 'the height', next: 'sees', say: t('The gauge read {n} at {p}, then {m} at {q}. On {day}, at {price}, it reads {k}. So it can’t be how high the price is.', { ...w, day: day(c.T, c.T.x), price: usd(c.T.now), k: reads(c, c.T.x) }) };
        return a.key === 'far' ? { tag: 'how far', next: 'sees', say: t('Then the gauge would have to read hotter after nearly tenfold than after {x} %, yet it’s cooler. Look at the single weeks.', { x: rise(c) }) } : { tag: 'how many weeks', next: 'sees', say: t('Count them: {i} of 14 weeks rose in the first stretch, and {j} of 14 in the second. Yet the gauge reads hotter after the first.', w) };
      },
    },
    even: {
      ask: () => t('Test that on fourteen made-up weeks. In every one of them the price rises 1 %, making {x} % altogether. What does the gauge read?', { x: Math.round(EVEN[14]! - 100) }),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => String(n) }), scene: c => even(c),
      judge(a, c) {
        const x = Math.round(EVEN[14]! - 100), shown = { next: 'cool', truth: 100, look: even(c) }; if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The gauge reads 100. Not one week fell, so every move it adds up is a rise.') };
        if (a.n >= 97) return { tag: 'exact', ...shown, say: t('All the way to 100, as hot as the gauge gets, after rising {x} %. With no falling week, nothing weighs against the rises.', { x }) };
        return a.n >= 65 ? { tag: 'high', ...shown, say: t('Even hotter, all the way to 100. When no week falls, the rises make up everything.') } : { tag: 'too low', ...shown, say: t('The gauge hits 100. You might have gone by how small the rise is, yet the gauge only sees that nothing fell.') };
      },
    },
    cool: {
      lead: c => t('The gauge can’t pass 100, so it does have to come down eventually. On {a}, it climbed over {n}, with the price at {price}. By {b}, it had cooled to 50.', { a: day(c.T, at(c, COOL)), b: day(c.T, cool(c)), n: HOT, price: price(c, at(c, COOL)) }),
      ask: () => t('Where do you think the price was then?'),
      control: () => ({ do: 'price', lo: 50, hi: 50_000 }),
      scene: c => sceneOf(c, '2016-01-01', cool(c) + 14, at(c, COOL), [gauge(c, cool(c)), flag(c, at(c, COOL)), asked(c, cool(c))], { reach: [50, 50_000] }),
      judge(a, c) {
        const i = at(c, COOL), k = cool(c), p = c.T.close(k), q = c.T.close(i), of = cooled(c), w = { p: usd(p), q: usd(q), x: Math.round(p / q), n: of.of, m: of.higher }, all = t('By the end of 2023, the gauge had cooled like that after {n} of the 8 hot days. After {m} of those, the price then stood higher than on the hot day itself.', w), next = 'quiet';
        const look = sceneOf(c, '2016-01-01', k + 14, k, [gauge(c), flag(c, i), flag(c, k)]); if (a.kind !== 'price') return { tag: 'dk', next, look, say: join(t('The price stood at {p}, {x} times as high. Only the gauge came down.', w), all) };
        if (a.price < 0.9 * q) return { tag: 'lower than it began', next, look, say: join(t('Much higher, at {p}. The gauge had to come down. The price didn’t.', w), all) }; if (a.price <= 1.3 * q) return { tag: 'the same as before', next, look, say: join(t('Not back at the start, but up at {p}. The gauge can come down while the price rises.', w), all) };
        if (a.price >= p / 1.35 && a.price <= p * 1.35) return { tag: 'near', next, look, say: join(t('Close, the price was at {p}. You didn’t confuse the gauge with the price.', w), all) }; return a.price < p ? { tag: 'higher, but not enough', next, look, say: join(t('Higher, yes, and much more so. The price stood at {p}, {x} times what it had been.', w), all) } : { tag: 'too high', next, look, say: join(t('Not quite that high, yet at {p} it was still {x} times what it had been.', w), all) };
      },
    },
    quiet: {
      lead: c => c.tries ? '' : t('So a hot gauge doesn’t have to bring a fall. Now ask the other way round: does a fall need a hot gauge? Shown here are five major highs.'),
      ask: () => t('At one of these highs, the gauge stood below {n}. Which one?', { n: HOT }),
      control: c => ({ do: 'pick', of: HIGHS.map(d => ({ id: d, day: at(c, d), words: short(c.T, at(c, d)) })) }), scene: c => sceneOf(c, '2012-06-01', '2022-12-31', '2022-12-31', []),
      judge(a, c) {
        const q = at(c, QUIET), low = c.T.falls.find(f => f.id === '2022')!.low, w = { day: day(c.T, q), n: reads(c, q), fall: pct(1 - c.T.close(low) / c.T.close(q)), by: month(c.T, low) }, next = 'words', look = sceneOf(c, '2012-06-01', '2022-12-31', '2022-12-31', [gauge(c), ...HIGHS.map((d): Mark => ({ k: 'flag', day: at(c, d), words: String(reads(c, at(c, d))), tone: d === QUIET ? 'accent' : 'plain' }))]);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('That was {day}, when the gauge read {n}. The price stood higher than on any day before without being called “overbought”, and by {by} it had fallen {fall} %.', w) }; if (a.key === QUIET) return { tag: 'right', next, look, say: t('Yes, {day}, at {n}. At its highest close up to then, the price wasn’t “overbought”, and by {by} it had fallen {fall} %.', w) };
        const z = { ...w, other: day(c.T, at(c, a.key)), m: reads(c, at(c, a.key)) }; if (c.tries >= 2) return { tag: 'a third miss', next, look, say: t('The gauge read {m} on that one. It was {day}, at {n}, and from there the price went on to fall {fall} % without a hot gauge.', z) };
        return c.tries ? { tag: 'a second miss', next: 'quiet', say: t('On {other}, the gauge read {m}. Still not it: over the years, the gauge got cooler at these highs.', z) } : { tag: 'another one', next: 'quiet', say: t('The gauge read {m} on {other}. Pick another high.', z) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { text: t('It’s') },
        { id: 'over', text: t('overbought.'), far: 'yes', say: t('That word suggests people bought too much. The gauge knows nothing about people. It only weighs rises against falls.') },
        { id: 'must', text: t('It has to'), far: 'yes', say: t('The gauge has to come down, because it stops at 100. The price has no limit like that.') },
        { id: 'fall', text: t('fall.'), far: 'fine', say: t('Sooner or later, it nearly always does. After {n} of 100 days from 2011 to 2023, a lower price came at some point, whatever the gauge read. Without a price and a date, that word can’t be wrong, and it helps nobody.', { n: c.T.lower(0) }) },
      ] }),
      scene: c => stretch(c, C, [gauge(c)]), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => { const i = c.m.called; if (i === undefined) return c.m.fall === undefined ? t('Across that whole stretch, you never said “now”.') : t('You didn’t name a day, but you did say how far the price should fall. From {day} to {today}, a fall of {f} % never came.', { f: c.m.fall, day: day(c.T, called(c)), today: day(c.T, c.T.x) }); return t('Your call came on {day}, at {price}. Within the year after that, the price closed as high as {high}.', { day: day(c.T, i), price: price(c, i), high: price(c, c.T.most(i, i + 365)) }); },
  own: () => t('Over the last weeks, the rises have been much bigger than the falls. That’s all a hot gauge tells you.'),
  names: () => t('The gauge’s name is RSI, set here to fourteen weeks. J. Welles Wilder published it in 1978, with a line at 70 and one at 30 for “oversold”. Another measure, the Mayer Multiple, checks how far the price is from its average of the last 200 days.'),
  on: () => t('So a gauge can’t find a ceiling. Many people look for a floor instead, a line the price has never closed below.'),
};
function stop(c: Ctx): number { return at(c, BEGAN) + 28 * Math.min(c.tries, 6); }
/** The line somebody pulls down, and the fall it would take. */
function drawn(c: Ctx, goal: number): Scene { const i = called(c), p = c.T.close(i), x = 1 - goal / p; return sceneOf(c, '2020-01-01', i + 90, i, [flag(c, i), { k: 'line', price: goal, tone: 'accent' }, ...(x >= 0.005 ? [{ k: 'drop' as const, day: i + 45, from: p, to: goal, words: change(-x), tone: 'loss' as const }] : [])], { reach: [p / 5] }); }
/** The eight hot days on the price, from 2012 to 2023. */
function hot(c: Ctx, marks: readonly Mark[] = []): Scene { return sceneOf(c, '2012-01-01', '2023-12-31', '2023-12-31', marks); }
