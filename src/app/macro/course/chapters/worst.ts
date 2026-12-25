import { t } from '../../../i18n.ts';
import { about, brief, day, join, lowDay, lowMonth, many, month, pct, short, tight, usd } from '../say.ts';
import { LOW_IDS, type Low } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Measure, type Pick, type Scene, type Verdict } from '../types.ts';

/** "More coins at a loss than ever. The worst crash ever." What the count sees and what it doesn't; what "worst" is measured by. */
export const HISTORY = '2011-01-01';
export const rings = (c: Ctx, words: (id: Low) => string = id => brief(c.T, lowDay(c.T, id))): Pick[] => LOW_IDS.map(id => ({ id, day: lowDay(c.T, id), words: words(id) }));
const all = (c: Ctx, marks: readonly Mark[] = [], more: Partial<Scene> = {}): Scene => ({ from: c.T.at(HISTORY), to: c.T.x, cut: c.T.x, marks, ...more });
const sceneOf = (c: Ctx, a: string, b: string | number, marks: readonly Mark[], more: Partial<Scene> = {}): Scene => ({ from: c.T.at(a), to: typeof b === 'string' ? c.T.at(b) : b, cut: c.T.x, marks, ...more });
const now = (c: Ctx): Mark => ({ k: 'line', price: c.T.now, words: `${short(c.T, c.T.x)} · ${usd(c.T.now)}` });
const coin = (c: Ctx, i: number): Mark => ({ k: 'coin', day: i, loss: c.T.close(i) > c.T.now, words: `${short(c.T, i)} · ${usd(c.T.close(i))}` });
/** What a coin has lost, of a hundred dollars. */
const lost = (c: Ctx, price: number): number => 100 * (1 - c.T.now / price);
/** The price on the person's own coin; 0 where there is none, or where its loss would read as $0 of every $100. */
const yours = (c: Ctx): number => { const p = c.m.coin === undefined ? 0 : c.T.close(c.m.coin); return p > c.T.now && lost(c, p) < 0.5 ? 0 : p; };
const valued = (c: Ctx, by: Measure, id: Low): number => { const i = lowDay(c.T, id); return by === 'number' ? c.T.lost(i) : by === 'sticker' ? c.T.underSticker(i) : c.T.under(i); };
const first = (c: Ctx, by: Measure): Low => LOW_IDS.reduce((a, b) => valued(c, by, b) > valued(c, by, a) ? b : a);
const place = (c: Ctx, by: Measure, id: Low): number => 1 + LOW_IDS.filter(q => valued(c, by, q) > valued(c, by, id)).length;
const said = (c: Ctx, by: Measure, id: Low): string => by === 'number' ? t('{coins} coins', { coins: many(valued(c, by, id)) }) : by === 'sticker' ? t('{n} % below the average sticker', { n: pct(valued(c, by, id)) }) : t('{n} % below the high', { n: pct(valued(c, by, id)) });
/** From the price up to the average sticker of its time, at each of the six. */
const bars = (c: Ctx, named = true): Mark[] => LOW_IDS.map(id => { const i = lowDay(c.T, id); return { k: 'drop', day: i, from: c.T.sticker(i), to: c.T.close(i), ...(named ? { words: `${pct(c.T.underSticker(i))} %` } : {}), tone: 'loss' }; });
const A = ['2026-01-28', '2026-01-29'] as const, B = ['2026-01-29', '2026-02-05'] as const;
const january = (c: Ctx): Scene => sceneOf(c, '2026-01-10', '2026-02-10', [{ k: 'days', from: c.T.at(A[1]), to: c.T.at(A[1]), words: 'A', tone: 'accent' }, { k: 'days', from: c.T.at(B[0]) + 1, to: c.T.at(B[1]), words: 'B', tone: 'plain' }], { cut: c.T.at('2026-02-10') });
const counts = (c: Ctx): { n0: number; n1: number; n2: number } => ({ n0: c.T.seen[c.T.at(A[0])]!, n1: c.T.seen[c.T.at(A[1])]!, n2: c.T.seen[c.T.at(B[1])]! });
const PASSED = 88_000;
const stickers = (c: Ctx): Scene => sceneOf(c, '2019-01-01', c.T.x, [now(c)], { reach: [6000, 130_000] });
/** The gap between the price and the average sticker, once that is known. */
const gap = (c: Ctx, more: readonly Mark[] = []): Scene => { const s = c.T.sticker(c.T.x); return sceneOf(c, '2021-01-01', c.T.x, [now(c), ...more, { k: 'line', price: s, tone: 'accent', words: t('average sticker {price}', { price: about(s) }) }, { k: 'drop', day: c.T.x, from: s, to: c.T.now, words: `${pct(c.T.underSticker(c.T.x))} %`, tone: 'loss' }]); };
const under = (c: Ctx): string => pct(c.T.underSticker(c.T.x));

export const chapter: Chapter = {
  id: 'worst', belief: () => t('More coins at a loss than ever. The worst crash ever.'), first: 'worst',
  about: () => t('Six falls, measured in more than one way. Do they agree on the worst?'),
  needs: { chain: ['supply_in_profit_share', 'circulating_supply', 'realized_price'], cost: true },
  questions: {
    worst: {
      lead: c => join(c.m.coin === undefined && t('Every coin wears a sticker with the price from the day it last moved. If that’s above the price now, the coin is at a loss.'), t('On {day}, the number of coins at a loss reached {coins}, higher than at any low before.', { coins: many(c.T.lost(c.T.x)), day: day(c.T, c.T.x) })),
      ask: () => t('The chart marks the lows of six major falls. Which one would you call the worst?'),
      control: c => ({ do: 'pick', of: rings(c) }), scene: c => all(c),
      judge(a, c) {
        const coins = many(c.T.coins(c.T.x)); if (a.kind !== 'key') return { tag: 'dk', next: 'share15', say: t('Let’s take the sentence at its word. Most coins at a loss would make December 2026 the worst, though there were more coins than on any day before, {coins} in all.', { coins }) };
        const id = a.key as Low, i = lowDay(c.T, id), w = { month: lowMonth(c.T, id), lost: many(c.T.lost(i)), fewer: many(c.T.lost(c.T.x) - c.T.lost(i)), fall: pct(c.T.under(i)), crash: pct(c.T.close(i) / c.T.close(i - 1) - 1) }, keep = { worst: id };
        if (id === '2026') return { tag: id, next: 'share15', keep, say: t('Going by the number of coins, yes. Still, there were more coins than on any day before, {coins} in all.', { coins }) };
        const say = id === '2011' ? t('In {month}, the price fell {fall} % below the high. Only {lost} coins were at a loss, a third as many as in December 2026, so you didn’t go by the number of coins.', w)
          : id === '2020' ? t('In {month}, the price fell {crash} % in one day, with {lost} coins at a loss, {fewer} fewer than in December 2026. You didn’t go by the number of coins.', w)
          : t('In {month}, {lost} coins were at a loss, {fewer} fewer than in December 2026. The number of coins didn’t guide you.', w);
        return { tag: id, next: 'two', keep, say };
      },
    },
    share15: {
      ask: c => t('Back in January 2015, there were {coins} coins. How many of 100 were at a loss?', { coins: many(c.T.coins(lowDay(c.T, '2015'))) }),
      control: c => ({ do: 'coins', mark: { at: c.T.seen[c.T.x]!, words: month(c.T, c.T.x) } }),
      scene: c => sceneOf(c, '2013-01-01', lowDay(c.T, '2015'), [{ k: 'flag', day: lowDay(c.T, '2015'), words: short(c.T, lowDay(c.T, '2015')) }], { cut: lowDay(c.T, '2015') }),
      judge(a, c) {
        const n = c.T.seen[lowDay(c.T, '2015')]!, m = c.T.seen[c.T.x]!, w = { n, m }, shown = { next: 'two', truth: n, look: this.scene(c) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('It was {n}, and {m} in December 2026. That count can’t tell the two apart, so something else has to decide.', w) };
        if (a.n < n - 5) return { tag: 'fewer', ...shown, say: t('It was {n}. Did you expect fewer because there were fewer coins? As a share it makes no difference, {n} then and {m} in December 2026. Something else has to decide.', w) };
        return a.n > n + 5 ? { tag: 'more', ...shown, say: t('It was {n}, so 2015 wasn’t worse by this count either, {n} then and {m} in December 2026. Something else has to decide.', w) } : { tag: 'about right', ...shown, say: t('It was {n}, compared with {m} in December 2026. As a share, the two are just one coin apart. Something else has to decide.', w) };
      },
    },
    two: {
      ask: c => {
        const p = yours(c), gone = Math.round(lost(c, p));
        if (p <= c.T.now) return t('Look for a day whose coin is at a loss on {day}, but by less than $10 of every $100.', { day: day(c.T, c.T.x) });
        return gone > 50 ? t('Your coin has lost ${gone} of every $100. Can you find a day whose coin is at a loss too, but by less than $10 of every $100?', { gone }) : t('Your coin has lost ${gone} of every $100. Can you find a day whose coin has lost more than $50 of every $100?', { gone });
      },
      control: c => ({ do: 'day', from: c.T.at('2021-01-01'), to: c.T.x - 1 }),
      scene: c => { const p = yours(c), big = p > c.T.now && lost(c, p) <= 50.5; return sceneOf(c, '2021-01-01', c.T.x, [now(c), ...(p > c.T.now ? [coin(c, c.m.coin!)] : []), ...(c.tries ? [{ k: 'band', tone: 'accent', lo: big ? c.T.now * 2 : c.T.now, hi: big ? 130_000 : c.T.now / 0.9 } as Mark] : [])]); },
      judge(a, c) {
        const p = yours(c), own = p > c.T.now, big = own && Math.round(lost(c, p)) <= 50, next = 'january';
        const small = c.T.x - 1, high = c.T.at('2025-10-06'), shown = (i: number, j: number): Scene => sceneOf(c, '2021-01-01', c.T.x, [now(c), coin(c, i), coin(c, j)]);
        const given = { a: day(c.T, small), pa: usd(c.T.close(small)), x: Math.round(lost(c, c.T.close(small))), b: day(c.T, high), pb: usd(c.T.close(high)), y: Math.round(lost(c, c.T.close(high))) };
        const gone = Math.round(lost(c, p)), alike = t('The count treats both alike, each as one coin at a loss.');
        const dk: Verdict = !own ? { tag: 'dk', next, look: shown(small, high), say: join(t('Take {a} at {pa}, where a coin lost {x} %, and {b} at {pb}, where a coin lost {y} %.', given), alike) }
          : big ? { tag: 'dk', next, look: shown(c.m.coin!, high), say: join(t('Take {b} at {pb}, where a coin lost {y} %. Yours lost {gone} %.', { ...given, gone }), alike) }
          : { tag: 'dk', next, look: shown(c.m.coin!, small), say: join(t('Take {a} at {pa}, where a coin lost {x} %. Yours lost {gone} %.', { ...given, gone }), alike) };
        if (a.kind !== 'day') return dk;
        const q = c.T.close(a.day), x = Math.max(1, Math.round(lost(c, q))), w = { day: day(c.T, a.day), price: usd(q), x, gone, y: given.y, pb: given.pb };
        if (q > c.T.now && (big ? lost(c, q) >= 50 : lost(c, q) <= 10)) return own ? { tag: 'fits', next, look: shown(c.m.coin!, a.day), say: join(t('A coin from {day} at {price} lost {x} %, while yours lost {gone} %.', w), alike) } : { tag: 'fits', next, look: shown(high, a.day), say: join(t('A coin from {day} at {price} lost {x} %. A coin that moved at {pb} lost {y} %.', w), alike) };
        if (c.tries >= 2) return { ...dk, tag: 'after three tries', say: join(q <= c.T.now ? t('That coin from {day} is in profit.', w) : t('That coin from {day} has a loss of {x} %.', w), dk.say) };
        if (q <= c.T.now) return { tag: 'in profit', next: 'two', say: t('At {price} on {day}, that coin is in profit. The band shows where to look.', w) };
        return big ? { tag: 'too small a loss', next: 'two', say: t('A coin from {day} at {price} lost {x} %, not more than half. Try picking inside the band.', w) } : { tag: 'too large a loss', next: 'two', say: t('On {day} at {price}, that coin lost {x} %, which is too much. The band marks the range you need.', w) };
      },
    },
    january: {
      ask: c => t('Look at January 2026. First the price dropped {a} % in a day, then another {b} % in a week. Which of the two falls pushed more coins into a loss?', { a: pct(c.T.close(c.T.at(A[1])) / c.T.close(c.T.at(A[0])) - 1), b: pct(c.T.close(c.T.at(B[1])) / c.T.close(c.T.at(B[0])) - 1) }),
      control: () => ({ do: 'keys', keys: [{ key: 'a', words: t('A, the day') }, { key: 'b', words: t('B, the week') }] }), scene: january,
      judge(a, c) {
        const w = counts(c), next = 'average';
        if (a.kind !== 'key') return { tag: 'dk', next: 'passed', say: t('Let’s follow a single coin through both falls.') };
        return a.key === 'a' ? { tag: 'the day', next, say: t('Yes, the smaller fall. The count rose from {n0} to {n1} of 100 in that single day, and only to {n2} the week after. A coin is counted when the price drops below its sticker. The count doesn’t see how far the price falls after.', w) }
          : { tag: 'the week', next, say: t('It was the smaller fall instead. The count rose from {n0} to {n1} of 100 in that single day, and only to {n2} the week after. A coin is counted when the price drops below its sticker. The count doesn’t see how far the price falls after.', w) };
      },
    },
    passed: {
      ask: () => t('Picture a coin whose sticker says {price}. During which of the two falls did it cross from profit to loss?', { price: usd(PASSED) }),
      control: () => ({ do: 'keys', keys: [{ key: 'a', words: t('A, the day') }, { key: 'b', words: t('B, the week') }] }),
      scene: c => { const s = january(c); return { ...s, marks: [...s.marks!, { k: 'line', price: PASSED, words: usd(PASSED), tone: 'accent' }] }; },
      judge(a, c) {
        const w = { ...counts(c), price: usd(PASSED), hi: usd(c.T.close(c.T.at(A[0]))), lo: usd(c.T.close(c.T.at(A[1]))) }, next = 'average';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('During A, the price fell from {hi} to {lo}, crossing {price}. A took the count from {n0} to {n1} of 100, and B only to {n2}. After a coin is counted, the count misses further drops.', w) };
        return a.key === 'a' ? { tag: 'the day', next, say: t('Yes, in A, and it gets counted once. A took the count from {n0} to {n1} of 100, and B only to {n2}. After a coin is counted, the count doesn’t see how far the price falls next.', w) }
          : { tag: 'the week', next, say: t('When B began, the price was already at {lo}, so the coin was counted in A. A took the count from {n0} to {n1} of 100, and B only to {n2}. The count doesn’t see how far the price falls next.', w) };
      },
    },
    average: {
      ask: c => t('We need a measure that sees how far the price fell. Average all {all} stickers together. Where does that average sit on {day}? Drag the line.', { all: many(c.T.coins(c.T.x), 0), day: day(c.T, c.T.x) }),
      control: () => ({ do: 'price', lo: 10_000, hi: 130_000 }), scene: c => sceneOf(c, '2021-01-01', c.T.x, [now(c)]),
      judge(a, c) {
        const s = c.T.sticker(c.T.x), q = c.T.stickers(), w = { avg: about(s), x: under(c), l: about(q.loss), n: c.T.seen[c.T.x]!, rest: 100 - c.T.seen[c.T.x]! }, next = 'under';
        if (a.kind !== 'price') return { tag: 'dk', next: 'halves', say: t('Let’s split the coins into two heaps.') };
        const mark: Mark = { k: 'line', price: a.price, words: usd(a.price), tone: 'plain', dashed: true }, look = gap(c, Math.abs(Math.log(a.price / s)) > 0.06 ? [mark] : []);
        if (a.price < c.T.now) return { tag: 'under the price', next, look, keep: { near: false }, say: t('Below the price? Taken together, all coins would then be in profit. The average sticker is {avg}, leaving the price {x} % below it.', w) };
        if (a.price < 46_000) return { tag: 'over the price, too low', next, look, keep: { near: false }, say: t('Above the price is right, though the average sticker sits a bit higher, at {avg}. The price is {x} % below it.', w) };
        return a.price <= 60_000 ? { tag: 'close', next, look, keep: { near: true }, say: t('Right around there. The average sticker is {avg}, with the price {x} % below it.', w) }
          : { tag: 'too high', next, look, keep: { near: false }, say: t('Too high. Of every 100 coins, the {n} at a loss average {l} on their stickers, and the other {rest} from years of lower prices pull the average down to {avg}. The price is {x} % below it.', w) };
      },
    },
    halves: {
      ask: c => { const q = c.T.stickers(), n = c.T.seen[c.T.x]!; return t('Of every 100 coins, the {n} at a loss average {l} on their stickers, and the {rest} in profit average under $10,000. Where is the average of all coins? Drag the line between the two.', { n, rest: 100 - n, l: about(q.loss) }); },
      control: c => ({ do: 'price', lo: 9000, hi: c.T.stickers().loss }),
      scene: c => { const q = c.T.stickers(), n = c.T.seen[c.T.x]!, s = stickers(c); return { ...s, marks: [{ k: 'line', price: q.loss, tone: 'loss', words: t('{n} coins at a loss, {price} on average', { n, price: about(q.loss) }) }, { k: 'line', price: q.profit, tone: 'profit', words: t('{n} coins in profit, {price} on average', { n: 100 - n, price: about(q.profit, 2) }) }] }; },
      judge(a, c) {
        const s = c.T.sticker(c.T.x), n = c.T.seen[c.T.x]!, w = { avg: about(s), x: under(c), n, rest: 100 - n }, base = this.scene(c), look: Scene = { ...base, marks: [...base.marks!, { k: 'line', price: s, tone: 'accent', words: t('average sticker {price}', { price: about(s) }) }] }, next = 'under', keep = { near: false };
        if (a.kind !== 'price') return { tag: 'dk', next, look, keep, say: t('The average is {avg}, closer to the {n} at a loss. On this day the price is {x} % below it.', w) };
        if (a.price > 60_000) return { tag: 'too high', next, look, keep, say: t('Not that high. The {rest} in profit pull the average down to {avg}, with the price {x} % below it.', w) };
        return a.price >= 45_000 ? { tag: 'close', next, look, keep, say: t('Right around {avg}. On this day the price is {x} % below the average.', w) } : { tag: 'too low', next, look, keep, say: t('The {n} at a loss outweigh the {rest}, placing the average in the upper half at {avg}. The price is {x} % below it.', w) };
      },
    },
    under: {
      ask: () => t('At which of the six lows did the price fall furthest below the average sticker of that time?'),
      control: c => ({ do: 'pick', of: rings(c) }), scene: c => all(c),
      judge(a, c) {
        const v = (id: Low): string => pct(valued(c, 'sticker', id)), w = { a: v('2011'), b: v('2015'), d: v('2018') }, next = 'again', look = all(c, bars(c));
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('The bars show {a} % below in October 2011, {b} % in January 2015, and {d} % in December 2018. December 2026 had the most coins at a loss, but comes fifth of six.', w) };
        const id = a.key as Low, q = { month: lowMonth(c.T, id), x: v(id), ...w };
        if (id === '2011') return { tag: id, next: c.m.near ? 'more' : next, look, say: t('Yes, {a} % below. January 2015 was {b} %, December 2018 {d} %. December 2026 had the most coins at a loss, but comes fifth of six.', w) };
        if (id === '2020') return { tag: id, next, look, say: t('In {month}, the price was {x} % below the average sticker, the least of the six. That drop was fast, not deep. October 2011 was deepest at {a} %, and December 2026 comes fifth.', q) };
        return id === '2026' ? { tag: id, next, look, say: t('In {month}, the price was {x} % below, fifth of six. That low had the most coins at a loss, but was nearly the shallowest. October 2011 was deepest at {a} %.', q) } : { tag: id, next, look, say: t('In {month}, the price was {x} % below, while October 2011 was deepest at {a} %. December 2026 had the most coins at a loss, but comes fifth of six.', q) };
      },
    },
    more: {
      ask: () => t('One more question for you. Can the paper losses of all coins add up to more than all those coins are worth?'),
      control: () => ({ do: 'keys', keys: [{ key: 'no', words: t('No') }, { key: 'yes', words: t('Yes') }] }),
      scene: c => all(c, bars(c)),
      judge(a, c) {
        const i = lowDay(c.T, '2015'), w = { day: day(c.T, i), worth: usd(c.T.worth(i)), lost: usd(c.T.paper(i)), left: usd(c.T.close(i)), gone: usd(1000 - Math.round(c.T.close(i))) }, next = 'again';
        const look = sceneOf(c, '2013-06-01', i, [{ k: 'line', price: 1000, words: t('sticker {price}', { price: '$1,000' }), tone: 'plain' }, { k: 'drop', day: i, from: 1000, to: c.T.close(i), words: t('{lost} lost, {left} left', { lost: w.gone, left: w.left }), tone: 'loss' }], { cut: i, reach: [1000] });
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('Picture one coin with a $1,000 sticker when the price is {left}. It has lost {gone} and is worth {left}. On {day}, all coins together were worth {worth}, while losses reached {lost}.', w) };
        return a.key === 'yes' ? { tag: 'yes', next, look, say: t('They can, and they did. On {day}, all coins were worth {worth}, while losses reached {lost}. In December 2026, those losses were about half of what all coins were worth.', w) } : { tag: 'no', next, look, say: t('They did on {day}. All coins were worth {worth}, while losses reached {lost}. A coin with a $1,000 sticker had lost {gone} and was worth {left}.', w) };
      },
    },
    again: {
      lead: () => t('You can compare the bars by eye, since the same height on this chart always means the same percentage.'),
      ask: () => t('Let’s try that question once more. Which of the six was the worst?'),
      control: c => ({ do: 'pick', of: rings(c, id => `${brief(c.T, lowDay(c.T, id))}: ${pct(c.T.underSticker(lowDay(c.T, id)))} %`) }), scene: c => all(c, bars(c, false)),
      judge(a, c) {
        if (a.kind !== 'key') return { tag: 'dk', next: 'words', say: t('That’s a fair place to land. The answer depends on what you measure, and the sentence doesn’t say.') };
        const id = a.key as Low, w = { month: lowMonth(c.T, id), before: c.m.worst ? lowMonth(c.T, c.m.worst) : '' }, next = 'why', keep = { worst2: id };
        if (!c.m.worst) return { tag: 'now decided', next, keep, say: t('This time you picked {month}, after leaving it open.', w) };
        return id === c.m.worst ? { tag: 'the same', next, keep, say: t('Still {month}, then.', w) } : { tag: 'another', next, keep, say: t('You switched from {before} to {month}. Something changed your mind.', w) };
      },
    },
    why: {
      ask: () => t('What guided your choice?'),
      control: () => ({ do: 'keys', keys: [{ key: 'number', words: t('The number of coins') }, { key: 'sticker', words: t('How far below the average sticker') }, { key: 'high', words: t('How far below the high') }, { key: 'else', words: t('Something else') }] }),
      scene: c => all(c, bars(c)),
      judge(a, c) {
        const id = c.m.worst2 ?? c.m.worst ?? '2026', next = 'words';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('Then hold on to that question. Worst by what? The sentence doesn’t say either.') };
        if (a.key === 'else') return { tag: 'something else', next, say: t('That’s fair. How fast the price fell, which exchange failed, or what it cost you are measures too, and the sentence names none of them.') };
        const by = a.key as Measure, win = first(c, by), look = all(c, LOW_IDS.map((q): Mark => ({ k: 'flag', day: lowDay(c.T, q), words: by === 'number' ? tight(valued(c, by, q)) : `${pct(valued(c, by, q))} %`, tone: q === win ? 'accent' : 'plain' }))), keep = { by }, w = { month: lowMonth(c.T, id), winner: lowMonth(c.T, win), a: said(c, by, win), b: said(c, by, id) };
        if (win !== id) return { tag: 'doesn’t fit', next: 'clash', keep, look, say: t('By that measure, {winner} was the worst at {a}, compared with {b} in {month}.', w) };
        return by === 'number' ? { tag: 'fits, by number', next, keep, look, say: t('By that measure, {month} really was the worst at {b}. By the average sticker, though, it comes fifth of six.', w) } : { tag: 'fits, by depth', next, keep, look, say: t('By that measure, {month} really was the worst at {b}. By the number of coins, though, it comes last.', w) };
      },
    },
    clash: {
      ask: () => t('Only one of the two can stay. Which goes?'),
      control: c => ({ do: 'keys', keys: [{ key: 'day', words: lowMonth(c.T, c.m.worst2 ?? c.m.worst ?? '2026') }, { key: 'measure', words: t('The measure') }] }),
      scene: c => all(c, LOW_IDS.map((q): Mark => { const by = c.m.by ?? 'number'; return { k: 'flag', day: lowDay(c.T, q), words: by === 'number' ? tight(valued(c, by, q)) : `${pct(valued(c, by, q))} %`, tone: q === first(c, by) ? 'accent' : 'plain' }; })),
      judge(a, c) {
        const next = 'words', w = { month: lowMonth(c.T, c.m.worst2 ?? c.m.worst ?? '2026'), winner: lowMonth(c.T, first(c, c.m.by ?? 'number')) }; if (a.kind !== 'key') return { tag: 'dk', next, say: t('Then let’s leave it open. That measure points to {winner}, and {month} would need a different one.', w) };
        return a.key === 'day' ? { tag: 'the day', next, keep: { worst2: first(c, c.m.by ?? 'number') }, say: t('So {winner} is your pick, with a measure you can name. That’s more than the sentence gives us.', w) } : { tag: 'the measure', next, say: t('That’s fair. How fast the price fell, which exchange failed, or what it cost you are measures too, and the sentence names none of them.') };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'more', text: t('More coins'), far: 'no', say: t('That part holds up, at {n}. Still, there were more coins than on any day before, {coins} in all.', { n: many(c.T.lost(c.T.x)), coins: many(c.T.coins(c.T.x)) }) }, { text: t('at a loss') },
        { id: 'ever', text: t('than ever.'), far: 'yes', say: t('As a number it’s true, but as a share it’s nearly a tie, {m} of 100 compared with {n} in January 2015.', { m: c.T.seen[c.T.x]!, n: c.T.seen[lowDay(c.T, '2015')]! }) },
        { id: 'worst', text: t('The worst'), far: 'yes', say: t('That claim needs a measure. Going by the average sticker, December 2026 comes fifth of six.') },
        { id: 'crash', text: t('crash'), far: 'yes', say: t('A crash is a fall from the high. Measured that way, this was the mildest of the six at {a} %, compared with {b} % in 2011.', { a: pct(c.T.under(c.T.x)), b: pct(c.T.under(lowDay(c.T, '2011'))) }) }, { text: t('ever.') },
      ] }),
      scene: c => all(c, bars(c)), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => { const a = c.m.worst, b = c.m.worst2, named = c.m.by !== undefined && first(c, c.m.by) === (b ?? a); return !a && !b ? t('You left the question open, since the answer depends on the measure.') : a && b && a !== b ? t('You started with {a} as the worst and ended with {b}.', { a: lowMonth(c.T, a), b: lowMonth(c.T, b) }) : named ? t('You picked {a} as the worst, and now you can name your measure.', { a: lowMonth(c.T, (a ?? b)!) }) : t('You called {a} the worst, though the measure is still open.', { a: lowMonth(c.T, (a ?? b)!) }); },
  own: () => t('More coins were at a loss than at any low before, but the price fell further below the average sticker in 2011, 2015, 2018 and 2022.'),
  names: c => t('Many call the average sticker “realized price”, and the price divided by it “MVRV”, which was {x} on {day}.', { x: (c.T.now / c.T.sticker(c.T.x)).toFixed(2), day: day(c.T, c.T.x) }),
  on: () => t('You can count losses in coins or in dollars, and most people reach for dollars. When all coins together gain a hundred billion in a day, did that much money really come in?'),
};
export { all as history, place as rank };
