import { t, tn } from '../../../i18n.ts';
import { asked, at, flag, sceneOf } from '../scenes.ts';
import { about, day, daysWords, join, month, short, times, usd } from '../say.ts';
import { HALVINGS, type Truth } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "The halving halves the new coins, so the price must rise." How little of what is traded the new coins are; what three days do that nobody but chance has picked; and four highs that came at much the same time after a halving, each of them less high than the one before. */
export const HIGHS = ['2013-12-04', '2017-12-16', '2021-11-08', '2025-10-06'] as const, EVER = ['2011-06-08', '2022-12-31'] as const, SEEN = '2023-12-31', DRAWS = 8;
/** The day of the formula: https://cryptowords.github.io/modeling-bitcoins-value-with-scarcity */
export const MADE = '2019-03-22';

const halved = (c: Ctx, k: number): number => at(c, HALVINGS[k]!), peak = (c: Ctx, k: number): number => at(c, HIGHS[k]!);
/** New coins for every 1,000 there were, in the year after the halving; how often the price of its day fits into the high after it, and into the price a year before and after it; how many days the high took. */
const fresh = (c: Ctx, k: number): number => Math.round(c.T.perThousand(halved(c, k))), high = (c: Ctx, k: number): string => times(c.T.close(peak(c, k)) / c.T.close(halved(c, k))), took = (c: Ctx, k: number): number => peak(c, k) - halved(c, k);
const yearOn = (c: Ctx, k: number): string => times(c.T.close(halved(c, k) + 365) / c.T.close(halved(c, k))), yearTo = (c: Ctx, k: number): string => times(c.T.close(halved(c, k)) / c.T.close(halved(c, k) - 365));
/** After how many of a hundred days the price was higher a year later, or at least so many times as high; how often that is so for all of three days that chance picks; and how high it was after the weakest of the first three halvings. */
const ever = (c: Ctx, by?: number): number => c.T.risen(at(c, EVER[0]), at(c, EVER[1]), by), blind = (c: Ctx, by?: number): number => Math.round(100 * (ever(c, by) / 100) ** 3);
const least = (c: Ctx): number => Math.min(...[0, 1, 2].map(k => c.T.close(halved(c, k) + 365) / c.T.close(halved(c, k))));

/** A line on each halving, named by its year; the one that is asked about in the colour of what is asked. */
const lines = (c: Ctx, first: number, last: number, meant = -1): Mark[] => HALVINGS.slice(first, last + 1).map((_, i) => ({ k: 'days', from: halved(c, first + i), to: halved(c, first + i), words: t('Halving {year}', { year: String(c.T.year(halved(c, first + i))) }), ...(first + i === meant ? { tone: 'accent' as const } : {}) }));
/** How many new coins came for every thousand in the year after each, as bars; and the four highs, each with how many times the price of its halving it was. */
const shrinking = (c: Ctx, meant = -1): Scene => sceneOf(c, '2012-01-01', c.T.x, c.T.x, [...lines(c, 0, 3, meant), { k: 'bars', span: 365, of: [0, 1, 2, 3].map(k => [halved(c, k) + 365, fresh(c, k)] as const), ...(meant < 0 ? {} : { at: halved(c, meant) + 365 }), words: t('new coins in the year after, for every 1,000'), says: v => String(v) }]);
const highs = (c: Ctx): Scene => sceneOf(c, '2012-06-01', c.T.x, c.T.x, [...lines(c, 0, 3), ...[0, 1, 2, 3].map(k => flag(c, peak(c, k), `×${high(c, k)}`))]);
const allDays = (c: Ctx, marks: readonly Mark[]): Scene => sceneOf(c, '2011-06-01', SEEN, SEEN, marks);
const later = (c: Ctx): Mark[] => [{ k: 'paint', tone: d => d < at(c, EVER[0]) || d > at(c, EVER[1]) ? null : c.T.higher(d) ? 'profit' : 'loss' }, { k: 'note', words: t('teal: higher a year later') }];
const clock = (c: Ctx, more: readonly Mark[] = []): Scene => sceneOf(c, '2012-06-01', c.T.x, HALVINGS[3], [...lines(c, 0, 3, 3), ...[0, 1, 2].map(k => flag(c, peak(c, k), daysWords(took(c, k)))), ...more]);
const heights = (c: Ctx, cut: string | number, more: readonly Mark[]): Scene => sceneOf(c, '2023-01-01', c.T.x, cut, [...lines(c, 3, 3, 3), ...[0, 1, 2].map(k => ({ k: 'line' as const, price: c.T.close(halved(c, 3)) * c.T.close(peak(c, k)) / c.T.close(halved(c, k)), words: `${c.T.year(halved(c, k))}: ×${high(c, k)}`, dashed: true, under: true })), ...more], { reach: [c.T.close(halved(c, 3)) * 110] });
const formula = (c: Ctx, to: number): Mark => ({ k: 'curve', id: 's2f', of: c.T.of('stock_to_flow_price'), from: at(c, MADE), to, dashed: true, words: t('the formula') });

/** From some days to where the price stood a year later. */
const onward = (of: readonly number[]): Mark => ({ k: 'leaps', of: of.map(d => [d, d + 365] as const) });
const afterThree = (c: Ctx): Scene => allDays(c, [...lines(c, 0, 2), onward([0, 1, 2].map(k => halved(c, k)))]);
/** The years before the first three halvings. */
const years = (c: Ctx): Mark[] => [0, 1, 2].map(k => ({ k: 'days', from: halved(c, k) - 365, to: halved(c, k), tone: 'accent' }));
/** How far the price was down a year after a day, in per cent. */
const fallen = (T: Truth, d: number): string => String(Math.round(100 * (1 - T.close(d + 365) / T.close(d))));

/** What the draws come to in the end. */
function summary(c: Ctx, n: number, h: number): string {
  const all = blind(c); if (!n) return t('We can skip the draws. In about {n} of 100 tries, the price stands higher a year after all three days.', { n: all });
  if (!h) return n === 1 ? t('Your one draw didn’t land three out of three. Across many draws, about {n} of 100 do.', { n: all }) : t('Across your {n} draws, none landed three out of three. Over many draws, about {all} of 100 do.', { n, all });
  return n === 1 ? t('That one draw matched what happened after the first three halvings. Over many draws, about {n} of 100 do.', { n: all }) : tn(h, 'Altogether, {h} of your {n} draws matched what happened after the first three halvings. Over many draws, about {all} of 100 do.', 'Altogether, {h} of your {n} draws matched what happened after the first three halvings. Over many draws, about {all} of 100 do.', { h, n, all });
}

export const chapter: Chapter = {
  id: 'halving', belief: () => t('The halving halves the new coins, so the price must rise.'), first: 'new',
  about: () => t('About every four years, fewer new coins are made. How much does that explain?'),
  needs: { chain: ['circulating_supply', 'coinbase_usd', 'fees_usd', 'stock_to_flow_price'] },
  questions: {
    new: {
      lead: c => t('Every four years or so, the number of new coins a day drops by half. That’s the halving. After the first one, the next year added {n} new coins for every 1,000 already there.', { n: fresh(c, 0) }),
      ask: c => t('The fourth halving was on {day}. In the year after it, how many came for every 1,000?', { day: day(c.T, halved(c, 3)) }),
      control: () => ({ do: 'bar', min: 0, max: 150, says: n => t('{n} for every 1,000', { n }) }), scene: c => sceneOf(c, '2012-01-01', c.T.x, c.T.x, lines(c, 0, 3, 3)),
      judge(a, c) {
        const [p, q, r, n] = [0, 1, 2, 3].map(k => fresh(c, k)) as [number, number, number, number], w = { a: p, b: q, c: r, n }, shown = { next: 'trade', truth: n, look: shrinking(c, 3) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Only {n}. Across the four halvings, the year after brought {a}, {b}, {c} and {n} new coins for every 1,000. Half of something small is smaller still.', w) };
        if (a.n >= 4 && a.n <= 13) return { tag: 'near', ...shown, say: t('Yes, that small: {n}. After the second it was {b}, and after the third {c}. Each one cuts in half what’s already a tiny share of all the coins.', w) };
        if (a.n >= 14 && a.n <= 24) return { tag: 'halved thrice', ...shown, say: t('Cutting {a} in half three times lands around there, and it’s close. By then there were almost twice as many coins to compare with, so it was only {n}.', w) };
        if (a.n >= 60 && a.n <= 85) return { tag: 'halved once', ...shown, say: t('One more halving would land around there, had the number of coins stayed the same. By the fourth, there had been three more, and almost twice as many coins to compare with. It was {n}.', w) };
        return a.n > n ? { tag: 'too many', ...shown, say: t('Fewer than that, {n}. After the second it dropped to {b}, and after the third to {c}.', w) } : { tag: 'too few', ...shown, say: t('A bit more, {n}. After the second halving it stood at {b}, after the third at {c}, and each time something small was cut in half.', w) };
      },
    },
    trade: {
      lead: () => t('Fewer new coins sound like a big change, yet what are they next to all the trading? Suppose every new coin from the month before the fourth halving went to Binance, one of many exchanges.'),
      ask: () => t('Out of every $100 traded there that month, how many dollars would be new coins?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('${n} of $100', { n }) }), scene: c => sceneOf(c, '2022-01-01', '2024-12-31', '2024-12-31', lines(c, 3, 3, 3)),
      judge(a, c) {
        const from = halved(c, 3) - 1, to = halved(c, 3) + 30, n = Math.round(c.T.newShares[from]!), w = { n, b: Math.round(c.T.newShares[to]!), m: 100 - n };
        const shown = { next: 'ever', truth: n, look: sceneOf(c, '2022-01-01', '2024-12-31', '2024-12-31', [...lines(c, 3, 3, 3), { k: 'gauge', id: 'new/traded', words: t('new coins in every $100 traded on Binance, by month'), of: c.T.newShares, lo: 0, hi: 4, ticks: [0, 1, 2, 3], says: v => `$${v}`, reads: v => t('new coins: ${n} of $100', { n: Number(v.toFixed(1)) }), points: [from, to] }]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Roughly ${n}. The remaining ${m} would be coins people already had. In the month after the halving, the new ones come to around ${b}.', w) };
        if (a.n <= 4) return { tag: 'near', ...shown, say: t('Tiny indeed: about ${n}, then about ${b} the month after. Swings in trading move that share far more: in 2023, with no halving, it ran from under $1 to over $3.', w) };
        return a.n <= 25 ? { tag: 'too much', ...shown, say: t('Smaller than that, roughly ${n}, and about ${b} in the month after the halving. Almost everything traded would still be coins people already had.', w) } : { tag: 'far too much', ...shown, say: t('Nowhere near that much: about ${n}, then around ${b} in the month after the halving. Nearly everything traded there has been in somebody’s hands before.', w) };
      },
    },
    ever: {
      lead: c => t('Still, the price was higher a year after each of the first three halvings: {a}, {b} and {c} times as high.', { a: yearOn(c, 0), b: yearOn(c, 1), c: yearOn(c, 2) }),
      ask: () => t('Compare that with any day from June 2011 to the end of 2022. For how many of 100 such days was the price higher a year later?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 days', { n }), is: n => t('{n} of 100', { n }), dots: true } }), scene: afterThree,
      judge(a, c) {
        const n = Math.round(ever(c)), w = { n, m: 100 - n }, shown = { next: 'guess', truth: n, look: allDays(c, [...lines(c, 0, 2), ...later(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The answer is {n} of 100. In those years, a higher price a year later was usual, halving or not, so three out of three means less than it seems.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: t('Right in that range: {n}. Through those years, a higher price a year later was what usually happened, with or without a halving.', w) };
        if (a.n >= n) return { tag: 'too many', ...shown, say: t('Not quite that many, {n}. The remaining {m} came mostly in three stretches: from late 2013 to 2014, late 2017 to spring 2018, and early 2021 to mid-2022.', w) };
        return a.n < 50 ? { tag: 'far too few', ...shown, say: t('Many more than you guessed, {n}. Across those years, the price stood higher a year after most days, halving or not.', w) } : { tag: 'too few', ...shown, say: t('Even more, {n}. Seen next to that, three out of three after the halvings looks less like a law and more like what usually happened.', w) };
      },
    },
    guess: {
      lead: () => t('Let’s try a test with no halvings at all. Chance picks three days from those years, blind to the chart.'),
      ask: () => t('In how many of 100 tries will the price be higher a year later for all three of them?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 tries', { n }) }), scene: c => allDays(c, []),
      judge(a, c) {
        const n = blind(c), k = Math.round(ever(c)), w = { n, k, q: Math.round(100 * (ever(c) / 100) ** 2) }, shown = { next: 'cast', truth: n };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('You get all three in about {n} of 100 tries. When the price stood higher a year after {k} of 100 days, that isn’t so rare.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: t('Pretty much there: about {n}. Out of 100 tries, the price is higher a year after the first day in {k}, the second one too in {q}, and all three in {n}.', w) };
        if (Math.abs(a.n - k) <= 6) return { tag: 'one day', ...shown, say: t('That’s near the count for a single day. All three need a higher price a year later, which happens in about {n} of 100 tries.', w) };
        return a.n > n ? { tag: 'too many', ...shown, say: t('Not quite so often: about {n} of 100. All three days have to make it, and every extra day makes that rarer.', w) } : { tag: 'too few', ...shown, say: t('More often than you guessed, about {n} of 100. Getting all three sounds rare, yet in those years most days were followed by a higher price a year later.', w) };
      },
    },
    cast: {
      lead: c => { const n = c.tries, h = n ? c.m.hits ?? 0 : 0; return !n ? t('Let’s try it out. Each draw picks three days by chance.') : n === 1 ? h ? t('Your first draw landed three out of three.') : t('Your first draw fell short of three out of three.') : h ? tn(h, 'Out of your {n} draws, {h} landed three out of three.', 'Out of your {n} draws, {h} landed three out of three.', { h, n }) : t('Out of your {n} draws, none landed three out of three.', { n }); },
      ask: c => c.tries ? t('Try three more days?') : t('Draw three days and check where the price stood a year later.'),
      control: c => ({ do: 'draw', from: at(c, EVER[0]), to: at(c, EVER[1]), n: 3, words: c.tries ? t('Draw three more') : t('Draw three days'), none: c.tries ? t('That’s enough') : t('Go on without drawing') }), scene: c => allDays(c, []), dk: () => '',
      judge(a, c) {
        const drawn = a.kind === 'set', n = c.tries + (drawn ? 1 : 0), before = c.tries ? c.m.hits ?? 0 : 0;
        if (!drawn) return { tag: 'enough', next: 'before', look: allDays(c, later(c)), say: summary(c, n, before), keep: { draws: n, hits: before } };
        const ids = a.ids.map(Number), up = ids.filter(d => c.T.higher(d)), low = ids.filter(d => !c.T.higher(d)), hits = before + (up.length === 3 ? 1 : 0), last = n >= DRAWS, look = allDays(c, [onward(ids), { k: 'signs', of: ids.map(d => ({ day: d, words: short(c.T, d), up: c.T.higher(d) })) }]);
        const w = { day: day(c.T, low[0] ?? 0), up: day(c.T, up[0] ?? 0), f: low[0] === undefined ? '' : fallen(c.T, low[0]), n: Math.round(100 * (1 - ever(c) / 100) ** 3) }, keep = { draws: n, hits }, end = last ? summary(c, n, hits) : '', next = last ? 'before' : 'cast';
        switch (up.length) {
          case 3: return { tag: 'three', next, look, keep, say: join(t('All three times, the price stood higher a year later, just as after the first three halvings. And only chance picked these days.'), end) };
          case 2: return { tag: 'two', next, look, keep, say: join(t('For two of the days, the price was higher a year later. After {day}, it was {f} % lower.', w), end) };
          case 1: return { tag: 'one', next, look, keep, say: join(t('Only after {up} was the price higher a year later.', w), end) };
          default: return { tag: 'none', next, look, keep, say: join(t('None of the three had a higher price a year later. That’s rare, about {n} of 100 draws.', w), end) };
        }
      },
    },
    before: {
      lead: () => t('Here is one more test. If the halving drives the rise, the year before shouldn’t look like the year after.'),
      ask: () => t('What did the price do in the year before each of the first three halvings?'),
      control: () => ({ do: 'keys', keys: [{ key: 'fell', words: t('It fell') }, { key: 'rose', words: t('It rose') }, { key: 'both', words: t('Up in some, down in others') }] }), scene: c => sceneOf(c, '2011-06-01', HALVINGS[2], HALVINGS[2], [...lines(c, 0, 2), ...years(c)]),
      judge(a, c) {
        const w = { a: yearTo(c, 0), b: yearTo(c, 1), c: yearTo(c, 2) }, shown = { next: 'clock', look: sceneOf(c, '2011-06-01', HALVINGS[2], HALVINGS[2], [...lines(c, 0, 2), ...years(c), { k: 'paint', tone: d => [0, 1, 2].some(k => d > halved(c, k) - 365 && d <= halved(c, k)) ? 'profit' : null }]) };
        if (a.kind !== 'key') return { tag: 'dk', ...shown, say: t('The price rose every time, ending {a}, {b} and {c} times as high as a year earlier. Some say everyone saw the halving coming. That may be true, yet the chart can’t show it.', w) };
        if (a.key === 'rose') return { tag: 'rose', ...shown, say: t('Yes, each time: by the halving, the price stood {a}, {b} and {c} times as high as a year earlier, while new coins still came at the old pace.', w) };
        return a.key === 'fell' ? { tag: 'fell', ...shown, say: t('Actually, the price rose in all three years, to {a}, {b} and {c} times where it started. It rose before a halving as well as after.', w) } : { tag: 'both', ...shown, say: t('In fact, the price rose every time, though only a little the third: {a}, {b} and {c} times as high. Rises after a halving were larger, yet three cases can’t tell us why.', w) };
      },
    },
    clock: {
      lead: c => t('One pattern does look like a rhythm. Within the two years after each of the first three halvings, the price hit its high after {a}, {b} and {c} days.', { a: took(c, 0), b: took(c, 1), c: took(c, 2) }),
      ask: c => t('The fourth halving fell on {day}. When would you expect the high? Pick a day on the chart.', { day: day(c.T, halved(c, 3)) }),
      control: c => ({ do: 'day', from: halved(c, 3) + 1, to: c.T.x, blind: true, says: d => tn(d - halved(c, 3), '{day}, {n} day after it', '{day}, {n} days after it', { day: short(c.T, d) }) }), scene: c => clock(c),
      judge(a, c) {
        const d = peak(c, 3), w = { day: day(c.T, d), n: took(c, 3), a: took(c, 0), b: took(c, 1), c: took(c, 2) }, own = a.kind === 'day' && Math.abs(a.day - d) > 30 ? [{ k: 'days' as const, from: a.day, to: a.day, words: t('your day') }] : [], shown = { next: 'high', look: clock(c, [...own, { k: 'days', from: d, to: d, words: t('the high: {day}', { day: short(c.T, d) }), tone: 'accent' }]) };
        if (a.kind !== 'day') return { tag: 'dk', ...shown, say: t('It was {day}, {n} days after the halving, right between {b} days the second time and {c} the third.', w) };
        if (Math.abs(a.day - d) <= 45) return { tag: 'near', ...shown, say: t('Right around then. The high came on {day}, {n} days after the halving, between {b} days the second time and {c} the third.', w) };
        if (Math.abs(a.day - halved(c, 3) - took(c, 0)) <= 45) return { tag: 'as the first', ...shown, say: t('That’s roughly how long it took after the first halving. This time the price took longer, reaching its high on {day}, after {n} days.', w) };
        return a.day < d ? { tag: 'too early', ...shown, say: t('Later than that. The high didn’t come until {day}, {n} days after the halving, close to the {b} and {c} days of the second and third time.', w) } : { tag: 'too late', ...shown, say: t('Sooner than that. The high came on {day}, {n} days after the halving, compared with {b} days the second time and {c} the third.', w) };
      },
    },
    high: {
      lead: c => t('Those first three highs reached {a}, {b} and {c} times the price on the day of the halving. On {day}, a coin cost {p}.', { a: high(c, 0), b: high(c, 1), c: high(c, 2), day: day(c.T, halved(c, 3)), p: usd(c.T.close(halved(c, 3))) }),
      ask: c => t('How high did the price get this time, on {day}? The dashed lines show where those first three rises would put it.', { day: day(c.T, peak(c, 3)) }),
      control: c => ({ do: 'price', lo: 30_000, hi: 8_000_000, on: peak(c, 3), says: p => t('{p}, {n} times', { p: about(p), n: times(p / c.T.close(halved(c, 3))) }) }), scene: c => heights(c, HALVINGS[3], [asked(c, peak(c, 3))]),
      judge(a, c) {
        const p = c.T.close(halved(c, 3)), top = c.T.close(peak(c, 3)), w = { p: usd(top), k: high(c, 3), a: high(c, 0), b: high(c, 1), c: high(c, 2) }, shown = { next: 'cause', look: heights(c, c.T.x, [flag(c, peak(c, 3), `${usd(top)} · ×${high(c, 3)}`, 'accent')]) }, by = a.kind === 'price' ? a.price / p : 0;
        if (a.kind !== 'price') return { tag: 'dk', ...shown, say: t('This time the price reached {p}, or {k} times the price on the day of the halving. Before that, it was {a}, {b} and {c} times.', w) };
        if (by >= 1.5 && by <= 2.45) return { tag: 'near', ...shown, say: t('Right around there. The high was {p}, {k} times the price on the day of the halving, down from {a}, {b} and {c} times before.', w) };
        if (by >= 5 && by <= 12) return { tag: 'as the third', ...shown, say: t('You’re up near what the third time brought. This time the high reached {p}, {k} times the price on the day of the halving.', w) };
        return by > 2 ? { tag: 'too high', ...shown, say: t('Lower than that. The price reached {p}, {k} times the price on the day of the halving, after {a}, {b} and {c} times before.', w) } : { tag: 'too low', ...shown, say: t('Higher than you put it, up to {p}. That comes to {k} times the price on the day of the halving, after {a}, {b} and {c} times before.', w) };
      },
    },
    cause: {
      lead: c => t('Four highs came {a}, {b}, {c} and {d} days after a halving, at {e}, {f}, {g} and {h} times that day’s price.', { a: took(c, 0), b: took(c, 1), c: took(c, 2), d: took(c, 3), e: high(c, 0), f: high(c, 1), g: high(c, 2), h: high(c, 3) }),
      ask: () => t('What do you think is behind it?'),
      control: () => ({ do: 'keys', keys: [{ key: 'halving', words: t('The halving itself') }, { key: 'expect', words: t('Everyone expects it, so it happens') }, { key: 'else', words: t('Something else that comes every four years') }, { key: 'chance', words: t('Chance') }] }), scene: highs,
      judge(a, c) {
        const w = { a: fresh(c, 0), b: fresh(c, 1), c: fresh(c, 2), d: fresh(c, 3), n: blind(c), m: blind(c, least(c)) }, next = 'model', look = highs(c);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('Nobody can say for sure. Four cases leave room for each of these answers, and plenty of others too.') };
        switch (a.key) {
          case 'halving': return { tag: 'halving', next, look: shrinking(c), say: t('Maybe. Rises this big rarely come from chance alone. Yet each halving holds back less than the last, with {a}, {b}, {c} and {d} new coins for every 1,000, and four cases can’t tell it apart from anything else that comes every four years.', w) };
          case 'expect': return { tag: 'expected', next, look, say: t('That could be. A rhythm built on belief lasts as long as enough people expect it, and on a chart nobody can tell that apart from the halving itself.') };
          case 'else': return { tag: 'something else', next, look, say: t('It’s possible. All four halvings fell in years when the United States elected a president, for instance. With four cases, we can’t tell which mattered.') };
          default: return { tag: 'chance', next, look: afterThree(c), say: t('Chance may explain a lot: the price is higher a year after all three days it picks in about {n} of 100 tries. Still, a year after each of the first three halvings, it stood almost four times as high or more. Chance lands three like that in only about {m} of 100.', w) };
        }
      },
    },
    model: {
      lead: c => t('In March 2019, PlanB published what became a famous formula: it works out a price from how scarce new coins are. After the 2020 halving, it rose to about {x}, and in {month} the actual price reached {p}.', { x: about(c.T.of('stock_to_flow_price')[peak(c, 2)]!, 2), month: month(c.T, peak(c, 2)), p: usd(c.T.close(peak(c, 2))) }),
      ask: c => t('Where does it put the price on {day}?', { day: day(c.T, c.T.x) }),
      control: c => ({ do: 'price', lo: 30_000, hi: 4_000_000, on: c.T.x, says: p => about(p) }), scene: c => sceneOf(c, '2018-06-01', c.T.x, c.T.x, [formula(c, at(c, '2024-04-19'))], { reach: [2_000_000] }),
      judge(a, c) {
        const f = c.T.of('stock_to_flow_price')[c.T.x]!, p = c.T.now, w = { f: usd(f), p: usd(p), k: times(f / p) }, shown = { next: 'words', look: sceneOf(c, '2018-06-01', c.T.x, c.T.x, [formula(c, c.T.x), flag(c, c.T.x)], { reach: [2_000_000] }) };
        if (a.kind !== 'price') return { tag: 'dk', ...shown, say: t('The formula puts the price at {f}, {k} times that day’s {p}. Only two halvings had happened when it was written.', w) };
        if (Math.abs(Math.log(a.price / f)) <= Math.log(1.4)) return { tag: 'near', ...shown, say: t('Around where you put it: the formula gives {f}, {k} times that day’s price of {p}.', w) };
        if (a.price <= 2 * p) return { tag: 'as the price', ...shown, say: t('That’s near the actual price that day, {p}. The formula puts it at {f}, {k} times as much, since it looks only at how scarce new coins are.', w) };
        return a.price < f ? { tag: 'too low', ...shown, say: t('Higher than that: the formula gives {f}. With every halving, it climbs to more than ten times its earlier number. The actual price that day was {p}.', w) } : { tag: 'too high', ...shown, say: t('Not quite that high: the formula lands at {f}, still {k} times that day’s price of {p}.', w) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'halves', text: t('The halving halves the new coins,'), far: 'fine', say: t('That much is true. Next to all existing coins, each halving holds back less than the one before: {a} new coins for every 1,000 after the first, {d} after the fourth.', { a: fresh(c, 0), d: fresh(c, 3) }) },
        { id: 'so', text: t('so the price'), far: 'yes', say: t('The price rose in the year before each of the first three halvings as well, while new coins were still coming at the old pace.') },
        { id: 'must', text: t('must rise.'), far: 'yes', say: t('After each of the first three halvings, the price did rise. Still, three days picked by chance alone do the same in about {n} of 100 tries.', { n: blind(c) }) },
      ] }),
      scene: highs, judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => {
    const n = c.m.draws ?? 0, h = c.m.hits ?? 0; if (!n) return t('In about {n} of 100 tries, three days picked by chance match what happened after the first three halvings.', { n: blind(c) });
    return n === 1 ? h ? t('In your draw, three days picked by chance matched what happened after the first three halvings.') : t('In your draw, three days picked by chance didn’t match what happened after the first three halvings.') : h ? tn(h, 'Out of your {n} draws, {h} matched what happened after the first three halvings.', 'Out of your {n} draws, {h} matched what happened after the first three halvings.', { h, n }) : t('None of your {n} draws matched what happened after the first three halvings.', { n });
  },
  own: c => t('Every halving does cut the new coins in half. A year after each of the first three, the price stood higher, as it did after {n} of 100 days in those years.', { n: Math.round(ever(c)) }),
  names: () => t('People call the formula “stock-to-flow”: the stock is all existing coins, and the flow is the new ones made in a year. Many call the rhythm the “four-year cycle”.'),
  on: () => t('By itself, one count says little. What happens when 28 signals all say the same thing on the same day?'),
};

