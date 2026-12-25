import { t, tn } from '../../../i18n.ts';
import { at, flag, price, sceneOf } from '../scenes.ts';
import { about, day, join, pct, short, times } from '../say.ts';
import { AHEAD, LATER, LONG, NEAR, SHORT, TOPS, type Truth } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "These two averages crossed at every top." A signal of two averages that the learner builds until it fits three great highs; how many others fit as well, what became of them at the next high, and what such averages listen to at all. */
export const FIRST = [50, 350] as const, FAMOUS = [111, 350] as const, WROTE = '2019-04-08';
const FROM = '2012-06-01', UNTIL = '2018-12-31', FALL = '2013-07-01', SINCE = '2019-06-01', PACES = [...TOPS, ...LATER] as const;
/** The high of October 2025: told, and never counted for or against a signal. */
export const LAST = '2025-10-06', BEGAN = '2013-09-04', AFTER = '2022-11-21';

const count = (n: number): string => n.toLocaleString('en-US');
const mine = (c: Ctx): readonly [number, number] => c.m.short && c.m.long ? [c.m.short, c.m.long] : FAMOUS;
/** Whether it is one they found by themselves. */
const found = (c: Ctx): boolean => !!c.m.looked && !(mine(c)[0] === FAMOUS[0] && mine(c)[1] === FAMOUS[1]);
/** How many of a hundred: of all pairs those that fit, and of these the ones that rang at the high of April 2021. */
const fits = (T: Truth): number => Math.round(100 * T.field.length / T.pairs);
const rang = (T: Truth): number => Math.round(100 * T.field.filter(q => q.next).length / T.field.length);
/** So many times as high as a year before. */
const pace = (c: Ctx, d: string): string => times(c.T.close(at(c, d)) / c.T.close(at(c, d) - 365));

/** A high, and the ring of a signal that came nearest to it: how many days later it was, or none within three months. */
const nearest = (rings: readonly number[], high: number): number | null => { let by: number | null = null; for (const i of rings) if (Math.abs(i - high) <= 90 && (by === null || Math.abs(i - high) < Math.abs(by))) by = i - high; return by; };
const off = (by: number): string => by ? by < 0 ? tn(-by, '{n} day before', '{n} days before') : tn(by, '{n} day after', '{n} days after') : t('on the day');
const drawn = (of: ArrayLike<number>, twice: ArrayLike<number>, [a, b]: readonly [number, number], from: number, to: number): Mark[] => [{ k: 'curve', id: 'long', of: twice, from, to, dashed: true, words: t('twice the average of {n} days', { n: b }) }, { k: 'curve', id: 'short', of, from, to, tone: 'accent', words: t('average of {n} days', { n: a }) }];
const lines = (c: Ctx, q: readonly [number, number], from: string, to: string): Mark[] => drawn(c.T.average(q[0]), c.T.average(q[1]).map(v => 2 * v), q, at(c, from), at(c, to));
const bells = (days: readonly number[], near: (day: number) => boolean = () => true): Mark[] => days.map(day => ({ k: 'bell', day, tone: near(day) ? 'accent' : 'plain' }));
/** The signal at work: where it rings, and at each great high how far from it. */
const working = (c: Ctx, a: number, b: number): Scene => {
  const rings = c.T.known(a, b); return sceneOf(c, FROM, UNTIL, UNTIL, [...bells(rings, i => TOPS.some(d => Math.abs(i - at(c, d)) <= NEAR)), ...lines(c, [a, b], FROM, UNTIL),
    ...TOPS.map(d => { const by = nearest(rings, at(c, d)); return flag(c, d, by === null ? t('no ring') : off(by), by !== null && Math.abs(by) <= NEAR ? 'accent' : undefined); })]);
};
const reads = (c: Ctx, a: number, b: number): string => { const rings = c.T.known(a, b), good = TOPS.filter(d => rings.some(i => Math.abs(i - at(c, d)) <= NEAR)).length, other = rings.filter(i => !TOPS.some(d => Math.abs(i - at(c, d)) <= NEAR)).length; return join(t('Rings at {n} of {all} highs.', { n: good, all: TOPS.length }), other ? tn(other, 'Once elsewhere.', '{n} times elsewhere.') : t('Silent elsewhere.')); };
/** What the learner's own signal did at the high of April 2021. */
const own = (c: Ctx): string => { const [a, b] = mine(c), rings = c.T.rings(a, b, at(c, '2019-01-01'), at(c, '2023-12-31')), by = rings.length ? rings.map(i => i - at(c, LATER[0])).sort((p, q) => Math.abs(p) - Math.abs(q))[0]! : null, w = { day: by === null ? '' : day(c.T, at(c, LATER[0]) + by) }; return join(by === null ? t('Your signal stayed silent.') : Math.abs(by) <= NEAR ? t('Your signal rang near the high, on {day}.', w) : t('Yours missed. It rang on {day}.', w), c.m.trust === undefined ? '' : t('Earlier you were {n} % sure.', { n: c.m.trust })); };
/** The five great highs, each with how many times the price had gone up in the year before. */
const climbs = (c: Ctx): Scene => sceneOf(c, FROM, '2022-06-30', '2022-06-30', PACES.map(d => flag(c, d, `×${pace(c, d)}`, d === LATER[1] ? 'accent' : undefined)));
const later = (c: Ctx): Scene => sceneOf(c, SINCE, '2022-06-30', '2022-06-30', [...bells(c.T.rings(...mine(c), at(c, SINCE), at(c, '2022-06-30'))), ...lines(c, mine(c), SINCE, '2022-06-30'), flag(c, LATER[0], short(c.T, at(c, LATER[0]))), flag(c, LATER[1])]);
/** From the last day on an even climb to a price a year ahead; `told`: with the two averages along it, and the day on which they ring. */
const ahead = (c: Ctx, goal: number, told = false): Scene => {
  const { T } = c, to = T.x + AHEAD, from = at(c, '2023-06-01'), way = T.climb(goal, ...mine(c)); return sceneOf(c, from, to, T.x, [{ k: 'curve', id: 'climb', of: way.path, from: T.x, to, tone: 'accent', dashed: true }, ...(told ? [{ k: 'line' as const, price: goal, tone: 'accent' as const, dashed: true, words: about(goal) }, ...bells(way.rings.slice(0, 1)), ...drawn(way.short, way.long, mine(c), from, to)] : []), flag(c, T.x)], { reach: [20_000, 5e6] });
};
const field = (c: Ctx, lit: 'none' | 'fits' | 'next', known = false): Scene => ({ ...sceneOf(c, FROM, UNTIL, UNTIL, []), field: { lit, mine: mine(c), known } });
/** The climb of 2013 with an average of few days and one of many. */
const fall = (c: Ctx, named: boolean): Scene => sceneOf(c, FALL, TOPS[1], TOPS[1], FIRST.map((n, i): Mark => ({ k: 'curve', id: `of ${n}`, of: c.T.average(n), from: at(c, FALL), to: at(c, TOPS[1]), tone: i ? 'plain' : 'accent', ...(named ? { words: t('average of {n} days', { n }) } : {}) })), { reach: [c.T.average(FIRST[1])[at(c, FALL)]!] });
const TOY = { min: 2, max: 40 } as const;
/** From how many times a year on a steady climb makes the first pair ring. */
export const steady = (short: number, long: number): number => { const mean = (g: number, n: number): number => g ? (1 - Math.exp(-g * n)) / (n * (1 - Math.exp(-g))) : 1; let k = 1; while (mean(Math.log(k) / 365, short) <= 2 * mean(Math.log(k) / 365, long)) k++; return k; };

export const chapter: Chapter = {
  id: 'pair', belief: () => t('These two averages crossed at every top.'), first: 'calm',
  about: () => t('Build a signal to fit past highs, then test it on the next high.'),
  needs: {},
  questions: {
    calm: {
      lead: c => t('Late in 2013, the price climbed to {k} times what it was within three months. On each day, one line averages the previous {a} days and the other averages the previous {b}.', { k: times(c.T.close(at(c, TOPS[1])) / c.T.close(at(c, BEGAN))), a: FIRST[0], b: FIRST[1] }),
      ask: () => t('Which line is the average of {b} days?', { b: FIRST[1] }),
      control: () => ({ do: 'keys', keys: [{ key: 'steep', words: t('The steep one') }, { key: 'flat', words: t('The flat one') }] }),
      scene: c => fall(c, false),
      judge(a, c) {
        const next = 'steady', look = fall(c, true);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('It’s the flat one. Across a long stretch of days, a few wild weeks barely move the line.') };
        return a.key === 'flat' ? { tag: 'right', next, look, say: t('Yes, the flat one. Spread over so many days, a few wild weeks barely show, yet they drive a short average.') } : { tag: 'the steep one', next, look, say: t('The steep one follows the rise closely, so it’s the short average. Over so many days, a few wild weeks leave the long one flat.') };
      },
    },
    steady: {
      lead: () => t('A common signal uses two averages and rings when the short one rises above twice the long one. Try it on a made-up price climbing evenly.'),
      ask: () => t('How steep must the climb be for this signal to ring? Drag the bar.'),
      control: () => ({ do: 'bar', min: TOY.min, max: TOY.max, start: 2, says: n => t('{n} times in a year', { n }), live: (n, c) => toy(c, n) }), scene: c => toy(c, 2),
      judge(a, c) {
        const n = steady(...FIRST), w = { n }, look = toy(c, n), next = 'tune'; if (a.kind !== 'count') return { tag: 'dk', next, look, say: t('This pair begins ringing at {n} times in a year. On any flatter climb, the long average stays too close.', w) };
        if (a.n === n) return { tag: 'right', next, look, say: t('Right where it begins. Any flatter, and the long average keeps pace so the short one never reaches twice as high.') };
        return a.n > n ? { tag: 'steeper', next, look, say: t('The signal rings there, and it already begins at {n} times in a year. Below that, the long average keeps pace too well.', w) } : { tag: 'too flat', next, look, say: t('Silent there. This pair needs {n} times in a year, or the long average doesn’t fall far enough behind.', w) };
      },
    },
    tune: {
      lead: c => c.tries ? '' : t('Here’s the real price up to 2018, with the three highs after which it fell by more than half. Drag the point to pick your two averages.'),
      ask: () => t('Make your signal ring within two weeks of all three highs, and never in between.'),
      control: c => ({ do: 'pad', a: { ...SHORT, words: t('short average') }, b: { ...LONG, words: t('long average') }, start: c.tries ? mine(c) : FIRST, reads: (a, b, q) => reads(q, a, b), live: (a, b, q) => working(q, a, b) }), scene: c => working(c, ...(c.tries ? mine(c) : FIRST)), dk: () => t('Show me one'),
      judge(a, c) {
        const next = 'sure'; if (a.kind !== 'pair') { const keep = { short: FAMOUS[0], long: FAMOUS[1], looked: 1 }; return { tag: 'dk', next, keep, look: working(c, ...FAMOUS), say: t('Let’s use one somebody already found, {a} and {b} days. It rings near all three highs and stays silent in between.', { a: FAMOUS[0], b: FAMOUS[1] }) }; }
        const { T } = c, rings = T.known(a.a, a.b), looked = (c.tries ? c.m.looked ?? 0 : 0) + a.looked, keep = { short: a.a, long: a.b, looked }, by = TOPS.map(d => nearest(rings, at(c, d))), missed = TOPS.findIndex((_, i) => by[i] === null || Math.abs(by[i]!) > NEAR);
        if (T.fits(a.a, a.b)) return { tag: 'fits', next, keep, look: working(c, a.a, a.b), say: tn(looked, 'Three highs, three rings, and not a sound in between. And that on your very first try.', 'That fits all three highs with three rings and stays silent in between. You looked at {n} pairs of lengths.') };
        if (c.tries >= 2) return { tag: 'third miss', next, keep: { short: FAMOUS[0], long: FAMOUS[1], looked }, look: working(c, ...FAMOUS), say: t('That takes patience, and you’ve already looked at {n} pairs. Let’s take {a} and {b} days instead. That pair rings near all three highs and stays silent in between.', { n: looked, a: FAMOUS[0], b: FAMOUS[1] }) };
        const w = { high: day(T, at(c, TOPS[missed]!)), n: Math.abs(by[missed] ?? 0) }; return by[missed] === null ? { tag: 'no ring at a high', next: 'tune', keep, say: t('Your signal stayed silent around the high of {high}. Try moving the point elsewhere.', w) } : { tag: 'too far from a high', next: 'tune', keep, say: by[missed]! < 0 ? t('It rang {n} days before the high of {high}. That’s too early, so try another spot.', w) : t('It rang {n} days after the high of {high}, and that’s too late. Move the point again.', w) };
      },
    },
    sure: {
      lead: () => t('From 2012 to 2018, that pair gave three rings at three great highs, and not one false ring.'),
      ask: () => t('How sure are you that this signal will ring when the next great high comes?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} % sure', { n }) }), scene: c => working(c, ...mine(c)),
      judge(a) {
        const next = 'many'; if (a.kind !== 'count') return { tag: 'dk', next, say: t('Fair enough. That depends on something not on the chart yet: how rare a signal like this is.') }; const keep = { trust: a.n };
        if (a.n >= 75) return { tag: 'very', next, keep, say: t('Three out of three is hard to ignore. Let’s see how rare such a signal really is.') };
        return a.n >= 35 ? { tag: 'half', next, keep, say: t('Neither convinced nor dismissive. What helps decide is how rare a signal like this is.') } : { tag: 'little', next, keep, say: t('Even a clean record doesn’t convince you. So let’s count how many signals have one.') };
      },
    },
    many: {
      lead: c => t('Back to the field. Every point is a pair of lengths, {all} in total.', { all: count(c.T.pairs) }),
      ask: () => t('How many of 100 pairs match yours, ringing at all three highs and staying silent in between?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 pairs', { n }), is: n => t('{n} pairs', { n }), dots: true } }), scene: c => field(c, 'none'),
      judge(a, c) {
        const n = fits(c.T), w = { n, k: count(c.T.field.length) }, shown = { next: 'next', truth: n, look: field(c, 'fits') };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Every lit point has that clean record. That’s {n} of 100, or {k} signals, with yours as one of them.', w) };
        if (Math.abs(a.n - n) <= 3) return { tag: 'near', ...shown, say: t('The lit band is {n} of 100 pairs, or {k} signals with a clean record like yours.', w) };
        return a.n < n ? { tag: 'too few', ...shown, say: t('More than you guessed: {n} of 100, or {k} signals in all. Yours is far from the only one.', w) } : { tag: 'too many', ...shown, say: t('Fewer than you guessed, {n} of 100. Still, that lights up {k} signals with your clean record.', w) };
      },
    },
    next: {
      lead: c => t('Up to the end of 2018, all {k} signals shared that clean record. The next great high came on {day}.', { day: day(c.T, at(c, LATER[0])), k: count(c.T.field.length) }),
      ask: () => t('How many of 100 signals rang within two weeks of that high?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 signals', { n }), is: n => t('{n} rang', { n }), dots: true } }), scene: c => sceneOf(c, '2018-06-01', '2021-07-20', '2021-07-20', [flag(c, LATER[0])]),
      judge(a, c) {
        const n = rang(c.T), w = { n, r: 100 - n }, shown = { next: 'higher', truth: n, look: field(c, 'next') };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: join(t('Out of 100, {n} rang. Up to 2018, nothing separated them from the other {r}.', w), own(c)) }; if (a.n === 0) return { tag: 'none', ...shown, say: join(t('Some did ring, {n} of 100. Up to 2018, their record looked just like the rest.', w), own(c)) };
        if (Math.abs(a.n - n) <= 5) return { tag: 'near', ...shown, say: join(t('The chart shows {n} of 100 ringing. Up to 2018, nothing told them apart from the other {r}.', w), own(c)) };
        return a.n < n ? { tag: 'too few', ...shown, say: join(t('More than that, {n} of 100 rang. Nothing in their clean record showed which signals would.', w), own(c)) } : { tag: 'too many', ...shown, say: join(t('Fewer than that, just {n} of 100. All had the same clean record on those three highs, yet most missed the fourth.', w), own(c)) };
      },
    },
    higher: {
      lead: c => t('Seven months after that, on {day}, the price closed even higher, at {p}.', { day: day(c.T, at(c, LATER[1])), p: price(c, LATER[1]) }),
      ask: () => t('How many of 100 signals rang within two weeks of that day?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 signals', { n }), is: n => t('{n} rang', { n }), dots: true } }), scene: c => sceneOf(c, SINCE, '2022-06-30', LATER[1], [flag(c, LATER[0], short(c.T, at(c, LATER[0]))), flag(c, LATER[1])]),
      judge(a, c) {
        const w = { k: count(c.T.field.length), f: pct(1 - c.T.close(at(c, AFTER)) / c.T.close(at(c, LATER[1]))) }, shown = { next: 'why', truth: 0, look: later(c) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Not one rang. The highest close of those years passed in silence, and within about a year the price fell by {f} %.', w) };
        return a.n === 0 ? { tag: 'right', ...shown, say: t('Yes, not one of all {k}. The highest close of those years went by in silence.', w) } : { tag: 'some', ...shown, say: t('Not even one of the {k} signals rang. All stayed silent, and within about a year the price fell by {f} %.', w) };
      },
    },
    why: {
      lead: () => t('All five highs once more. Each number shows how many times as high the price stood as a year before.'),
      ask: () => t('Why did all the signals stay silent in November 2021?'),
      control: () => ({ do: 'keys', keys: [{ key: 'steep', words: t('The climb was too flat') }, { key: 'market', words: t('The market had changed') }, { key: 'luck', words: t('No reason, just bad luck') }] }), scene: climbs,
      judge(a, c) {
        const w = { k: pace(c, LATER[1]), a: pace(c, TOPS[2]), n: count(c.T.field.length) }, next = 'ahead';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('Remember the made-up price. These signals need a steep climb. Before the first three highs, the price reached at least {a} times what it was a year earlier, here only {k} times.', w) };
        if (a.key === 'steep') return { tag: 'steepness', next, say: t('That’s the reason. Before the first three highs, the price reached at least {a} times what it was a year earlier, here {k} times. The averages never said “high”. They only said “steep”.', w) };
        return a.key === 'market' ? { tag: 'the market', next, say: t('It had, and you can measure how. At the first three highs, the price stood at least {a} times as high as a year earlier, this time {k} times. The averages only listen to how steep it is.', w) } : { tag: 'bad luck', next, say: t('One silent signal could be bad luck. When all {n} stay silent, there’s a reason. Here the price reached {k} times what it was a year earlier, down from at least {a} times before the first three highs.', w) };
      },
    },
    ahead: {
      lead: c => t('Now take your signal to {day}, when the price is {p}.', { day: day(c.T, c.T.x), p: price(c, c.T.x) }),
      ask: () => t('On a steady climb from here, how high must the price rise in a year for your signal to ring? Drag the line.'),
      control: c => ({ do: 'price', lo: c.T.now, hi: 5e6, start: 1.5 * c.T.now, on: c.T.x + AHEAD, says: p => about(p), live: (p, q) => ahead(q, p) }), scene: c => ahead(c, 1.5 * c.T.now),
      judge(a, c) {
        const goal = c.T.goal(...mine(c)), w = { goal: about(goal), k: times(goal / c.T.now) }, shown = { next: 'told', look: ahead(c, goal, true) }, then = t('By comparison, the price only doubled in the year before the October 2025 high.');
        if (a.kind !== 'price') return { tag: 'dk', ...shown, say: join(t('Your signal waits for about {goal}, {k} times as much in a year.', w), then) };
        if (a.price < goal / 1.25) return { tag: 'too low', ...shown, say: join(t('At that price, your signal would stay silent. It needs about {goal}, {k} times as much in a year.', w), then) };
        return a.price <= goal * 1.25 ? { tag: 'near', ...shown, say: join(t('Right around there, about {goal}, or {k} times as much in a year.', w), then) } : { tag: 'too high', ...shown, say: join(t('Your signal would ring lower down, around {goal}, still {k} times as much in a year.', w), then) };
      },
    },
    told: {
      lead: () => t('Somebody shows you a chart of a signal like yours, with a clean record: three highs and three rings.'),
      ask: () => t('What would you ask first?'),
      control: () => ({ do: 'keys', keys: [{ key: 'often', words: t('How often it was right') }, { key: 'tried', words: t('How many others they tried') }, { key: 'made', words: t('What it listens to') }] }), scene: c => field(c, 'fits'),
      judge(a, c) {
        const w = { n: count(c.T.field.length - 1), k: Math.round(1000 * c.T.field.length / c.T.pairs), looked: found(c) ? c.m.looked! : 0 }, next = 'verdict';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('Ask how many pairs they tried. Out of 1,000 pairs, {k} have that clean record on their own, yet only the chosen one gets shown.', w) };
        if (a.key === 'often') return { tag: 'how often', next, say: t('The chart already tells you: three out of three. Another {n} signals on this field share that exact record.', w) };
        return a.key === 'tried' ? { tag: 'how many tried', next, say: join(t('No chart can answer that. Out of 1,000 pairs on this field, {k} have that clean record on their own.', w), w.looked ? tn(w.looked, 'You found one on your first try.', 'You looked at {n} pairs yourself.') : '') } : { tag: 'what it listens to', next, say: t('Asking what it listens to goes straight to the point. This kind of signal only reads how steep a climb is, never where it ends.') };
      },
    },
    verdict: {
      lead: c => { const w = { a: FAMOUS[0], b: FAMOUS[1], day: day(c.T, famous(c.T)[0]!) }; return String(mine(c)) === String(FAMOUS) ? t('Your pair, {a} and {b} days, is a famous one. Philip Swift published it in April 2019. Its lines crossed on {day}, one day before the high, and stayed far apart in November 2021.', w) : t('In April 2019, Philip Swift published a pair that became famous, {a} and {b} days. Its lines crossed on {day}, one day before the high, and stayed far apart in November 2021.', w); },
      ask: () => t('What do you think of this rule?'),
      control: () => ({ do: 'keys', keys: [{ key: 'works', words: t('It works') }, { key: 'luck', words: t('It was luck') }, { key: 'few', words: t('One good call, too little to tell') }] }),
      scene: c => sceneOf(c, '2019-01-01', '2022-06-30', '2022-06-30', [...lines(c, FAMOUS, '2019-01-01', '2022-06-30'), ...famous(c.T).map((i): Mark => ({ k: 'bell', day: i, words: short(c.T, i), tone: 'accent' })), flag(c, LATER[1], short(c.T, at(c, LATER[1])))]),
      judge(a, c) {
        const n = rang(c.T), w = { n }, next = 'words';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('Two things are clear. The rule was published two years ahead and rang within a day. At a higher high later on, it stayed silent.') };
        if (a.key === 'works') return { tag: 'works', next, say: t('From one ring alone? Anyone waiting for another ring heard nothing at the higher high seven months later.') };
        return a.key === 'luck' ? { tag: 'luck', next, say: t('Maybe, since {n} of 100 signals with the same clean record rang too. Still, this pair was written down two years ahead, the only way anyone can put a rule to the test.', w) } : { tag: 'too little', next, say: t('The chart can’t settle more than that. Publishing the rule beforehand, as Swift did, is what lets a rule be tested and shown wrong.') };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'two', text: t('These two averages'), far: 'yes', say: t('These two did, plus {n} other pairs from the field. You only hear about the pair somebody chose.', { n: count(c.T.field.length - 1) }) },
        { id: 'crossed', text: t('crossed'), far: 'no', say: t('They did cross, within days of each of the three early highs.') },
        { id: 'every', text: t('at every top.'), far: 'yes', say: t('Every top known when the pair was picked had a ring. The higher high of November 2021 passed in silence.') },
      ] }),
      scene: climbs, judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => found(c) ? tn(c.m.looked!, 'Your signal of {a} and {b} days fit on the first try, and {k} other pairs fit just as well.', 'After looking at {n} pairs, you found your signal of {a} and {b} days, and {k} others fit just the same.', { a: c.m.short!, b: c.m.long!, k: count(c.T.field.length - 1) }) : t('The pair of {a} and {b} days is one of {n} pairs that fit the first three highs.', { a: FAMOUS[0], b: FAMOUS[1], n: count(c.T.field.length) }),
  own: () => t('Two averages were chosen because they had crossed at three known highs. Their real test began the day after.'),
  names: () => t('Many call the pair of 111 and 350 days the “Pi Cycle Top”. Shaping a rule until it fits the past is called “overfitting”. The Golden Ratio Multiplier, the Two-Year Multiplier and Terminal Price also look for a ceiling, and face the same question.'),
  on: () => t('Up to now we’ve looked only at the price on the chart. Yet every coin carries its own price too, from the day it last moved.'),
};
function toy(c: Ctx, n: number): Scene { return { ...sceneOf(c, FROM, UNTIL, UNTIL, []), climb: { times: n, short: FIRST[0], long: FIRST[1] } }; }
/** The days since 2019 on which the famous pair rang. */
function famous(T: Truth): number[] { return T.rings(...FAMOUS, T.at('2019-01-01'), T.at('2023-12-31')); }
