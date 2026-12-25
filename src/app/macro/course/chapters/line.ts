import { t, tc, tn } from '../../../i18n.ts';
import { asked, at, flag, price, sceneOf } from '../scenes.ts';
import { about, brief, change, day, join, list, month, pct, short, times, usd } from '../say.ts';
import { COUNTED, LOWS, LOW_IDS, TODAY, UNDER, type Low } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Tone, type Verdict } from '../types.ts';

/** "The price has never closed below this line." A line that is laid under the lows holds there because it was laid there: loose, it says nothing, and tight, it can break. */
const [FROM, FIRST] = UNDER;
/** Four lines that lie under every close as well as anybody's own, by where they end; and two of them whose ways part. */
export const OTHERS = [1_400, 5_000, 16_000, 40_000] as const, PARTING = [5_000, 74_000] as const;
/** Where the line ends that is drawn for somebody who won't guess, and how near to the highest one a line has to come. */
export const GIVEN = 53_000, ROOM = 0.8;
/** The day the best-known of these lines was published, the lows there had been, and those that came after. */
export const WROTE = '2019-09-03', BEFORE = ['2011', '2015', '2018'] as const, AFTER = ['2020', '2022'] as const;
/** The day the price fell through it and came back. */
export const DEEP = '2020-03-13';
const WEEKS = 1400;

const known = (c: Ctx): Float64Array => c.T.of('burger_power_law_floor');
const line = (c: Ctx, end: number, o: { readonly to?: string; readonly words?: string; readonly tone?: Tone } = {}): Mark => ({ k: 'curve', id: `line ${Math.round(end)}`, of: c.T.floor(end).at, from: at(c, FROM), to: at(c, o.to ?? TODAY), ...(o.words ? { words: o.words } : {}), ...(o.tone ? { tone: o.tone } : {}) });
const best = (c: Ctx, to: string, words = t('the best-known line')): Mark => ({ k: 'curve', id: 'known', of: known(c), from: at(c, FROM), to: at(c, to), words, dashed: true });
/** The days after 2015 that closed under a line, in the colour of a loss. */
const broken = (c: Ctx, of: ArrayLike<number>): Mark => ({ k: 'paint', tone: d => d > at(c, FIRST) && c.T.close(d) < of[d]! ? 'loss' : null });
const under = (c: Ctx, end: number): number[] => c.T.below(c.T.floor(end).at, at(c, FIRST) + 1, at(c, COUNTED));

/** The line somebody pulls while all that is known is 2015; and the same with the years up to 2023 behind it. */
const pulled = (c: Ctx, end: number): Scene => sceneOf(c, FROM, TODAY, FIRST, [line(c, end, { tone: 'accent' }), ...c.T.floor(end).on.map((d): Mark => ({ k: 'flag', day: d, tone: 'accent' }))], { reach: [1, 5e6] });
const opened = (c: Ctx, end: number, marks: readonly Mark[] = []): Scene => sceneOf(c, FROM, TODAY, COUNTED, [line(c, end, { tone: 'accent' }), broken(c, c.T.floor(end).at), ...marks], { reach: [1, Math.max(3e5, end)] });
/** Drawn with every low in sight, nearer by: the first day under the line has a ring. */
function fitted(c: Ctx, end: number): Scene { const [first] = under(c, end); return sceneOf(c, '2014-06-01', TODAY, COUNTED, [line(c, end, { tone: 'accent' }), broken(c, c.T.floor(end).at), ...(first === undefined ? [] : [flag(c, first, short(c.T, first), 'loss')])], { reach: [150, 1e6] }); }
/** Their own line: the second one they drew, or the highest there is. */
const own = (c: Ctx): number => c.m.line2 ?? c.T.tight;
const crowd = (c: Ctx, to: string = TODAY, o: { readonly words?: string } = {}): Mark[] => OTHERS.map((end, i) => line(c, end, { to, ...(i || !o.words ? {} : { words: o.words }) }));
/** On the last day of 2023: how far the price would have to fall to reach a line. */
const down = (c: Ctx, end: number): number => 1 - c.T.floor(end).at[at(c, COUNTED)]! / c.T.close(at(c, COUNTED));
function loose(c: Ctx, told: boolean): Scene {
  const i = at(c, COUNTED), p = c.T.close(i), fall = (d: number, end: number): Mark => ({ k: 'drop', day: i + d, from: p, to: p * (1 - down(c, end)), words: change(-down(c, end)), tone: 'loss' });
  return sceneOf(c, '2015-01-01', '2024-09-30', i, [...crowd(c, '2024-09-30', { words: t('the lowest') }), line(c, own(c), { to: '2024-09-30', tone: 'accent', words: t('the highest') }), flag(c, i), ...(told ? [fall(150, OTHERS[0]), fall(70, own(c))] : [])]);
}
/** Two lines that both lie under every close up to 2015, on a day. */
const parting = (c: Ctx, to: string): Scene => sceneOf(c, FROM, TODAY, '2018-12-15', PARTING.map(end => line(c, end, { to, words: usd(Number(c.T.floor(end).at[at(c, to)]!.toPrecision(2))) })), { reach: [1, 1e5] });
const apart = (c: Ctx, day: string): [number, number] => PARTING.map(end => c.T.floor(end).at[at(c, day)]!) as [number, number];
const over = (c: Ctx, day: string): number => c.T.close(at(c, day)) / known(c)[at(c, day)]! - 1;
const storm = (c: Ctx, cut: string, marks: readonly Mark[] = []): Scene => sceneOf(c, '2020-03-01', '2020-04-05', cut, [{ k: 'spans', from: at(c, '2020-03-01'), to: at(c, '2020-04-05') }, best(c, '2020-04-05'), ...marks], { reach: [2_500, 10_000] });
const average = (c: Ctx, cut: string, marks: readonly Mark[] = []): Scene => sceneOf(c, '2014-06-15', COUNTED, cut, [{ k: 'curve', id: 'average', of: c.T.average(WEEKS), from: at(c, '2014-06-15'), to: at(c, cut), words: t('average of the last 200 weeks') }, ...marks], { reach: [100, 70_000] });
const days = (c: Ctx, from: string, to: string): number[] => c.T.below(c.T.average(WEEKS), at(c, from), at(c, to));
const share = (c: Ctx): number => Math.round(100 * days(c, '2022-01-01', COUNTED).length / (at(c, COUNTED) - at(c, '2022-01-01') + 1));
/** The first close under their line after the days it was drawn by, and how far the price stands under it on the course's day. */
export const gave = (c: Ctx): number => c.T.below(c.T.floor(own(c)).at, at(c, COUNTED) + 1, c.T.x)[0]!;
const far = (c: Ctx): number => 1 - c.T.now / own(c);
const now = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2015-01-01', TODAY, TODAY, [line(c, own(c), { tone: 'accent', words: t('your line') }), broken(c, c.T.floor(own(c)).at), ...marks]);

export const chapter: Chapter = {
  id: 'line', belief: () => t('The price has never closed below this line.'), first: 'draw',
  about: () => t('Draw your own floor under the lows, then follow it through the years.'),
  needs: { chain: ['burger_power_law_floor'] },
  questions: {
    draw: {
      lead: () => t('We’re at the end of 2015, and what comes later is covered. A day’s last price is its close. This line lies under every close since July 2011 and touches the price twice. From here on, it can bend in many ways.'),
      ask: () => t('Drag its far end in December 2026 as high as you dare, but so that the price will never close below it.'),
      control: c => ({ do: 'price', lo: 500, hi: 5e6, start: 500, on: c.T.x, says: p => about(p), live: p => pulled(c, p) }),
      scene: c => pulled(c, 500),
      judge(a, c) {
        const { T } = c, end = a.kind === 'price' ? a.price : GIVEN, of = T.floor(end).at, [first] = under(c, end), low = at(c, LOWS[2022]), next = 'again', w = { price: about(end), day: first === undefined ? '' : day(T, first), month: month(T, low) };
        if (a.kind !== 'price') return { tag: 'dk', next, look: opened(c, end), say: t('Nobody could tell back then. Take a line that lets Bitcoin’s growth slow as it gets older. It ends at {price}, and up to the end of 2023 the price never closed below it.', w) };
        const keep = { line1: end }; if (first !== undefined) {
          const look = opened(c, end, [flag(c, first, undefined, 'loss')]), year = T.year(first); if (year < 2018) return { tag: 'broke early', next, look, keep, say: t('Your line gave way on {day}. A line that steep expects the pace of the first years to go on.', w) };
          if (year < 2020) return { tag: 'broke after 2017', next, look, keep, say: t('Your line made it through the rise of 2017. Then the growth slowed down, and on {day} the price closed below it.', w) };
          return year < 2022 ? { tag: 'broke in 2020', next, look, keep, say: t('For four years your line held, until the price closed below it on {day}.', w) } : { tag: 'broke in 2022', next, look, keep, say: t('Your line came through the lows of 2018 and 2020, until the price closed below it on {day}.', w) };
        }
        const near = T.nearest(of, at(c, FIRST) + 1, at(c, COUNTED)), k = T.close(low) / of[low]!; if (near >= at(c, '2018-01-01')) return { tag: 'held, close', next, look: opened(c, end, [flag(c, near)]), keep, say: t('Your line held to the end of 2023. The price came closest to it in {near}, {x} % above.', { near: month(T, near), x: pct(T.close(near) / of[near]! - 1) }) };
        const look = opened(c, end, [flag(c, low)]); return k < 2 ? { tag: 'held, with room', next, look, keep, say: t('Your line held to the end of 2023. Even at the low of {month}, the price stood {x} % above it.', { ...w, x: pct(k - 1) }) } : { tag: 'held, far off', next, look, keep, say: t('Your line held with ease. Even at the low of {month}, the price stood {n} times as high.', { ...w, n: times(k) }) };
      },
    },
    again: {
      lead: c => c.tries ? '' : c.m.line1 !== undefined && !under(c, c.m.line1).length ? t('Your line held. Could it have gone any higher?') : t('Now every low of those years is right in front of you.'),
      ask: () => t('Pull the line once more, as high as it can go without a single close below it up to the end of 2023.'),
      control: c => ({ do: 'price', lo: 500, hi: 1e6, start: start(c), on: c.T.x, snap: p => { const by = Math.log(p / c.T.tight); return by > -0.03 && by < 0.09 ? c.T.tight : p; }, says: p => { const n = under(c, p).length; return `${about(p)} · ${n ? tn(n, '{n} day below', '{n} days below') : t('no day below')}`; }, live: p => fitted(c, p) }),
      scene: c => fitted(c, start(c)),
      judge(a, c) {
        const { T } = c, top = T.tight, w = { price: about(top) }, next = 'others'; if (a.kind !== 'price') return { tag: 'dk', next, keep: { line2: top }, say: t('The highest one ends at {price}. It touches the price in late 2022 and lies under every other close. Let’s take that one as yours.', w) };
        const of = under(c, a.price), n = of.length, near = T.nearest(T.floor(a.price).at, at(c, FIRST) + 1, at(c, COUNTED)), x = pct(T.close(near) / T.floor(a.price).at[near]! - 1);
        if (n) return c.tries >= 2 ? { tag: 'too high, a third time', next, keep: { line2: top }, say: t('Let’s set its end at {price}, as high as it goes. There the line touches the price in late 2022 and lies under every other close.', w) } : { tag: 'too high', next: 'again', keep: { line2: a.price }, say: tn(n, 'With its end that high, one close lies below the line, on {day}. Let it down a little.', 'With its end that high, {n} closes lie below the line, the first on {day}. Let it down until every close stays above it.', { day: day(T, of[0]!) }) };
        if (a.price >= ROOM * top) return { tag: 'right', next, keep: { line2: a.price }, say: T.close(near) / T.floor(a.price).at[near]! < 1.005 ? t('Now the line touches the price in late 2022 and lies under every other close. Since July 2011, the price has never closed below it.') : t('Your line has held at every close since July 2011. In late 2022, the price came within {x} % of it, so there’s little room left above.', { x }) };
        return c.tries >= 2 ? { tag: 'room, a third time', next, keep: { line2: top }, say: t('Your line holds, and its end can go up to {price}. There it touches the price in late 2022. Let’s set it there.', w) } : { tag: 'room above it', next: 'again', keep: { line2: a.price }, say: t('Every close stays above that line, yet the price never came closer than {x} %. You can pull it higher.', { x }) };
      },
    },
    others: {
      ask: () => t('Now you can say it: the price has never closed below this line. How many other lines would let you say the same?'),
      control: () => ({ do: 'keys', keys: [{ key: 'none', words: t('None at all') }, { key: 'few', words: t('A handful') }, { key: 'many', words: t('As many as I like') }] }),
      scene: c => opened(c, own(c)),
      judge(a, c) {
        const next = 'loose', look = opened(c, own(c), crowd(c)), w = { a: usd(OTHERS[0]), b: usd(OTHERS[OTHERS.length - 1]!), n: OTHERS.length }; if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('As many as you like, because every line that runs lower than yours will do. Here are {n} of them, ending between {a} and {b}.', w) };
        if (a.key === 'many') return { tag: 'right', next, look, say: t('Yes, any line running below yours works as well. Here are {n} more, ending between {a} and {b}.', w) };
        return a.key === 'few' ? { tag: 'a handful', next, look, say: t('More than a handful. Any line running lower than yours counts too. Here are {n} of them, ending between {a} and {b}.', w) } : { tag: 'none', next, look, say: t('Let your line down by a dollar and the sentence stays true. Here are {n} more, ending between {a} and {b}, with no close below any of them up to the end of 2023.', w) };
      },
    },
    loose: {
      lead: c => t('As 2023 ends, a bitcoin costs {price}, and every one of these lines has held.', { price: price(c, COUNTED) }),
      ask: () => t('From here, how far would the price have to fall to break the lowest line?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => change(-n / 100) }), scene: c => loose(c, false),
      judge(a, c) {
        const n = Math.round(100 * down(c, OTHERS[0])), w = { n, m: pct(down(c, own(c))) }, shown = { next: 'gap', truth: n, look: loose(c, true) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The lowest line would hold until the price had lost {n} %, so it says almost nothing. The highest one would break after {m} %. It says more, and that’s why it can be wrong.', w) };
        return a.n >= n - 6 ? { tag: 'near', ...shown, say: t('By {n} %. A line that loose is hardly ever wrong, and it says almost nothing. The highest one breaks after a fall of {m} %, so it says a good deal more.', w) } : { tag: 'too little', ...shown, say: t('Further still, by {n} %. Almost the whole price could be gone before that line breaks, so it tells you next to nothing. The highest one breaks after {m} %.', w) };
      },
    },
    gap: {
      lead: c => { const [a, b] = apart(c, '2018-12-15'); return t('Take two such lines, both under every close up to 2015. In December 2018, the upper one stood about twice as high as the lower one, {b} against {a}.', { a: about(a, 2), b: about(b, 2) }); },
      ask: () => t('How many times as high as the lower one will the upper one stand in December 2026?'),
      control: () => ({ do: 'bar', min: 2, max: 30, says: n => t('{n} times as high', { n }) }), scene: c => parting(c, '2018-12-15'),
      judge(a, c) {
        const [lo, hi] = PARTING, n = Math.round(hi / lo), w = { n, a: usd(lo), b: usd(hi) }, shown = { next: 'known', truth: n, look: parting(c, TODAY) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The upper one stands {n} times as high, {b} against {a}. In 2015, those two looked almost like one line. Only the bend sets them apart.', w) };
        if (Math.abs(a.n - n) <= 3) return { tag: 'near', ...shown, say: t('It’s {n} times as high, {b} against {a}. A bend you could barely see in 2015 decides everything eleven years later.', w) };
        return a.n < n ? { tag: 'too few', ...shown, say: t('Higher still, {n} times, {b} against {a}. The further a line runs past the last low it touched, the more it shows the hand that drew it.', w) } : { tag: 'too many', ...shown, say: t('Not quite as high, though it’s still {n} times, {b} against {a}. And yet both lines lie under the same lows.', w) };
      },
    },
    known: {
      lead: c => t('The best-known line of this kind comes from Harold Christopher Burger, who wrote on {day} that the price had been below it only once, in 2010.', { day: day(c.T, at(c, WROTE)) }),
      ask: () => t('Which of the marked lows had already happened by then?'),
      control: c => ({ do: 'pick', of: [...BEFORE, ...AFTER].map(id => ({ id, day: at(c, LOWS[id]), words: brief(c.T, at(c, LOWS[id])) })), many: true }), scene: c => sceneOf(c, FROM, '2022-12-31', '2022-12-31', [best(c, '2022-12-31')]),
      judge(a, c) {
        const ids = a.kind === 'set' ? a.ids : [], name = (of: readonly Low[]): string => list(of.map(id => month(c.T, at(c, LOWS[id])))), late = AFTER.filter(id => ids.includes(id)), missed = BEFORE.filter(id => !ids.includes(id)), next = 'wick';
        const w = { a: pct(over(c, LOWS[2020])), b: pct(over(c, LOWS[2022])), late: name(late), missed: name(missed), p: name([AFTER[0]]), q: name([AFTER[1]]) }, look = sceneOf(c, FROM, '2022-12-31', '2022-12-31', [best(c, '2022-12-31'), { k: 'days', from: at(c, WROTE), to: at(c, WROTE), words: brief(c.T, at(c, WROTE)), tone: 'accent' }, ...[...BEFORE, ...AFTER].map((id): Mark => flag(c, LOWS[id], brief(c.T, at(c, LOWS[id])), (AFTER as readonly string[]).includes(id) ? 'accent' : 'plain'))]);
        const held = t('At the last two, the line held as well. The price closed {a} % above it in {p} and {b} % above it in {q}.', w);
        if (a.kind !== 'set') return { tag: 'dk', next, look, say: join(t('Only the three before September 2019. The line was let down until it lay under them, so it had to hold there.'), held) };
        if (late.length) return { tag: 'one too many', next, look, say: join(t('Not {late}, which came later. The line was let down until it lay under the first three, so it had to hold there.', w), held) };
        if (!ids.length) return { tag: 'none', next, look, say: join(t('Three of them had happened, {missed}. The line was let down until it lay under them, so it had to hold there.', w), held) };
        return missed.length ? { tag: 'one missing', next, look, say: join(t('All of the first three had happened, {missed} included. The line was let down until it lay under them, so it had to hold there.', w), held) } : { tag: 'right', next, look, say: join(t('Yes, those three. The line was let down until it lay under them, so it had to hold there.'), held) };
      },
    },
    wick: {
      lead: c => t('On {day}, the price closed at {price}, {x} % above the best-known line. Each bar runs from a day’s lowest price to its highest.', { day: day(c.T, at(c, LOWS[2020])), price: price(c, LOWS[2020]), x: pct(over(c, LOWS[2020])) }),
      ask: () => t('How low did the price go on the next day?'),
      control: c => ({ do: 'price', lo: 2_500, hi: 6_000, on: at(c, DEEP) }), scene: c => storm(c, LOWS[2020], [asked(c, DEEP)]),
      judge(a, c) {
        const i = at(c, DEEP), low = c.T.days.l[i]!, edge = known(c)[i]!, w = { low: usd(low), x: pct(1 - low / edge), close: price(c, i) }, next = 'avg', look = storm(c, '2020-04-05', [{ k: 'line', price: low, words: `${short(c.T, i)} · ${usd(low)}`, tone: 'accent', dashed: true }]);
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: t('The price fell to {low}, {x} % below the line, then closed back above it at {close}. Only the word “closed” kept the sentence true.', w) };
        if (a.price >= edge) return { tag: 'above the line', next, look, say: t('Lower still, down to {low}, {x} % below the line. By the close, the price stood back above it at {close}. Counting only closes hides all of that.', w) };
        return a.price >= low * 0.9 ? { tag: 'near', next, look, say: t('The price dropped to {low} and ended the day back at {close}. So it did fall below the line. It just didn’t close there.', w) } : { tag: 'too low', next, look, say: t('Not quite that low, yet {low} is still {x} % below the line. By the close, the price stood back above it at {close}, so closes alone miss that fall.', w) };
      },
    },
    avg: {
      lead: c => t('Some floors aren’t drawn by hand at all. One is the average price of the last 200 weeks. Over the seven years from 2015 to 2021, the price closed below it on only {n} days.', { n: days(c, '2015-01-01', '2021-12-31').length }),
      ask: () => t('And in 2022 and 2023? On how many of 100 days did the price close below it?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 days', { n }) }), scene: c => average(c, '2021-12-31'),
      judge(a, c) {
        const n = share(c), w = { n, k: days(c, '2015-01-01', '2021-12-31').length }, shown = { next: 'dec', truth: n, look: average(c, COUNTED, [{ k: 'paint', tone: d => d >= at(c, '2015-01-01') && c.T.close(d) < c.T.average(WEEKS)[d]! ? 'loss' : null }]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('On {n} of 100 days, after just {k} days in all the seven years before. An average can’t hold the price up. It’s made of the price, and it follows it.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: t('On {n} of 100 days. An average is made of past prices, so it can’t hold the price up. It only follows behind.', w) };
        return a.n < n ? { tag: 'too few', ...shown, say: t('More than that, {n} of 100. For seven years the price had hardly been below the average, then it spent much of the next two there. The average only followed.', w) } : { tag: 'too many', ...shown, say: t('Fewer than that, {n} of 100. Still, that’s more than eight times as many days as in the seven years before. The average held nothing up, it only followed.', w) };
      },
    },
    dec: {
      lead: c => t('Now for your own line. It was drawn with every low up to 2023 in sight, and it ends at {price} in December 2026.', { price: about(own(c)) }),
      ask: c => t('Where does the price close on {day}?', { day: day(c.T, c.T.x) }),
      control: c => ({ do: 'price', lo: 5_000, hi: 500_000, on: c.T.x }), scene: c => sceneOf(c, '2015-01-01', TODAY, COUNTED, [line(c, own(c), { tone: 'accent', words: t('your line') })], { reach: [5_000, 500_000] }),
      judge(a, c) {
        const { T } = c, p = T.now, w = { price: usd(p), x: pct(far(c)), day: day(T, gave(c)) }, next = 'out', look = now(c, [...new Set([gave(c), T.x])].map(d => flag(c, d, undefined, 'loss')));
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: t('It closes at {price}, {x} % below your line. The first close below it had come on {day}.', w) };
        if (a.price >= own(c)) return { tag: 'on the line or above', next, look, say: t('You trusted your line to hold. The price closed at {price}, {x} % below it, and the line had first given way on {day}.', w) }; if (a.price > 1.2 * p) return { tag: 'below the line, not by enough', next, look, say: t('You expected your line to break, and so it did, first on {day}. The price closed lower still, at {price}, {x} % below it.', w) };
        return a.price >= p / 1.2 ? { tag: 'near', next, look, say: t('Close, the price was at {price}, {x} % below your line. You didn’t trust a line laid under every low, and on {day} it did give way.', w) } : { tag: 'far too low', next, look, say: t('Not quite that far down, but at {price}. Your line did break, first on {day}, and now the price stands {x} % below it.', w) };
      },
    },
    out: {
      lead: c => t('The best-known line broke as well. On {day}, the price closed {x} % below it.', { day: day(c.T, c.T.x), x: pct(over(c, TODAY)) }),
      ask: () => t('Suppose someone has trusted a line like this for years. What would you say to them now?'),
      control: () => ({ do: 'keys', keys: [{ key: 'slip', words: t('Just a slip, the line still holds') }, { key: 'broken', words: t('The line is broken') }, { key: 'again', words: t('It needs to be drawn again') }] }), scene: c => now(c, [best(c, TODAY)]),
      judge(a): Verdict {
        const next = 'hold'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('They could ask themselves what the line had promised them. It was laid under the lows there had been, and that’s all it could ever do.') };
        if (a.key === 'slip') return { tag: 'a slip', next, say: t('Then you’d have to name a price where it stops being a slip. Without that price, nothing can break the line, and a line that can’t break says nothing.') };
        return a.key === 'broken' ? { tag: 'broken', next, say: t('Then “never” only described the past. The line held on every day it was laid under, and on many days after that, yet it promised nothing ahead.') } : { tag: 'drawn again', next, say: t('That has happened before. In November 2022, the price dropped out of the rainbow, a chart of coloured bands, and its keeper drew a new version that fitted, with the remark that nobody can predict the price with a rainbow.') };
      },
    },
    hold: {
      ask: () => t('Even so, lines like these held for years. What kept the price above them?'),
      control: () => ({ do: 'keys', keys: [{ key: 'people', words: t('People waiting at the line') }, { key: 'grew', words: t('Bitcoin grew, and its lows rose too') }, { key: 'luck', words: t('Luck') }] }), scene: c => sceneOf(c, FROM, TODAY, TODAY, LOW_IDS.map(id => flag(c, LOWS[id], price(c, LOWS[id])))),
      judge(a): Verdict {
        const next = 'words'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('What the chart shows is that each of these six lows came higher than the last. A line just takes that growth and carries it on.') };
        if (a.key === 'people') return { tag: 'people', next, say: t('People may have waited there, though the chart can’t show them. What it shows is that each of these lows stood higher than the last.') };
        return a.key === 'grew' ? { tag: 'the growth', next, say: t('That matches what the chart shows. Each of these lows stood higher than the one before. Where the next low lands, a line can only guess.') } : { tag: 'luck', next, say: t('Luck may have played a part. Still, each low stood higher than the last, five times in a row, and that growth was real. No line can know what comes next.') };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { text: t('The price') },
        { id: 'never', text: t('has never'), far: 'yes', say: t('“Never” is true of any line that is laid under the lows of the past. It tells you how the line was drawn, not what comes next.') },
        { id: 'closed', text: tc('closed', 'the price closed'), far: 'fine', say: t('That word hides a lot. On {day}, the price fell {x} % below the best-known line, yet by the close it stood back above it.', { day: day(c.T, at(c, DEEP)), x: pct(1 - c.T.days.l[at(c, DEEP)]! / known(c)[at(c, DEEP)]!) }) },
        { text: t('below') },
        { id: 'this', text: t('this line.'), far: 'yes', say: t('Which one? You can draw as many as you like. Up to the end of 2023, every line like yours held that ended at {price} or lower.', { price: about(c.T.tight) }) },
      ] }),
      scene: c => now(c, [best(c, TODAY)]), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => { const w = { a: about(c.m.line1 ?? GIVEN), b: about(own(c)), price: usd(c.T.now), day: day(c.T, c.T.x) }; return c.m.line1 === undefined ? t('With every low up to 2023 in sight, your line ended at {b}. On {day}, the price closed at {price}.', w) : t('Your first line, drawn at the end of 2015, ended at {a}. With every low up to 2023 in sight, the second ended at {b}. On {day}, the price closed at {price}.', w); },
  own: () => t('This line was laid under lows that were already past. The tighter it lies, the more it says, and the sooner it can break.'),
  names: () => t('People call lines like these power law, floor model or rainbow. The 200-week average, the bull-market support band, CVDD, balanced price and delta price are used as floors in the same way.'),
  on: () => t('A floor is a single line. Others look at two, and say that wherever these two cross, a great high is near.'),
};
/** Where the second line starts from: their last try, or their first line, as far as the chart reaches. */
function start(c: Ctx): number { return Math.min(1e6, c.m.line2 ?? c.m.line1 ?? GIVEN); }
