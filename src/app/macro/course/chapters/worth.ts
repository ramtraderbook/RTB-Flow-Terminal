import { t } from '../../../i18n.ts';
import { at, flag, price, sceneOf } from '../scenes.ts';
import { about, day, many, month, near, tight, times, usd } from '../say.ts';
import { TODAY, type Truth } from '../truth.ts';
import { END, type Chapter, type Column, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "Bitcoin rose by a hundred billion yesterday, so a hundred billion came in." All coins are counted at the last price, whoever paid it; what they cost when they last moved is another sum, and what they were worth when they were new a third. */
export const EVE = '2022-02-27', JUMP = '2022-02-28';
/** The great highs of the multiple, by the days they fell on, and the high of the price since then. */
export const PEAKS = ['2011-06-04', '2013-11-18', '2017-12-07', '2021-02-21', '2024-03-11'] as const, TOP = '2025-10-06';
/** The two years in which the average sticker ran after the price: up to the high of 2013 and up to that of 2025. */
export const RACE = '2013-12-04', START = '2024-10-06', SPEEDS = [RACE, '2017-12-16', TOP] as const;
/** The days on which all coins lost what the sentence says they gain, and the highs before the two falls that came earlier. */
export const FELL = '2026-11-30', HIGHS = [['2017-12-16', '2018-12-15'], ['2021-11-08', '2022-11-21']] as const;
/** Ten made-up coins: the last of them has just gone for twice as much. */
export const TEN = [10, 10, 10, 10, 10, 10, 10, 10, 10, 20] as const, LAST = 20;
/** Whoever says no more coins than this knows already that a sale speaks for the others too. */
const FEW = 10;

const bn = (v: number): string => usd(v, 1e9), sum = (v: number, sign = ''): string => tight(v, `${sign}$`, 1e9);
const gained = (c: Ctx): number => c.T.worth(at(c, JUMP)) - c.T.worth(at(c, EVE)), grew = (c: Ctx): number => c.T.allStickers(at(c, JUMP)) - c.T.allStickers(at(c, EVE));
/** Of a hundred coins, how many moved on the chain on the day of the jump, and by how much their stickers rose, one with another: without the coins that were made on that day, which had none. */
const moved = (c: Ctx): number => Math.round(c.T.movedOn(at(c, JUMP)));
export function rose(T: Truth): number { const i = T.at(JUMP), born = T.coins(i) - T.coins(i - 1); return (T.allStickers(i) - T.allStickers(i - 1) - born * T.close(i)) / (T.movedOn(i) / 100 * T.coins(i) - born); }
const sums = (c: Ctx, from: string, words: string, of: readonly Column[]): Mark => ({ k: 'columns', from: at(c, from), words, of, says: v => v ? sum(v) : '$0' }), allOf = (c: Ctx, day: string): string => t('all {coins} coins', { coins: many(c.T.coins(at(c, day)), 0) });
/** The rise of the price, and beside it what all coins came to before and after. */
const jump = (c: Ctx, more: readonly Column[] = []): Scene => sceneOf(c, '2022-02-01', '2022-04-14', JUMP, [flag(c, EVE, price(c, EVE)), flag(c, JUMP, price(c, JUMP)), sums(c, '2022-03-04', allOf(c, JUMP), [{ words: t('at the last price'), of: [{ value: c.T.worth(at(c, EVE)), words: sum(c.T.worth(at(c, EVE))) }, { value: gained(c), tone: 'profit', words: sum(gained(c), '+') }] }, ...more])]);
const stickers = (c: Ctx, told: boolean): Column => ({ words: t('by their stickers'), ask: !told, of: [{ value: c.T.allStickers(at(c, EVE)), words: sum(c.T.allStickers(at(c, EVE))) }, ...(told ? [{ value: grew(c), tone: 'profit' as const, words: sum(grew(c), '+'), fresh: true }] : [])] });
const fresh = (c: Ctx, told: boolean): Column => { const v = c.T.minted(at(c, JUMP)); return { words: t('when they were new'), ask: !told, of: told ? [{ value: v, tone: 'accent', words: sum(Math.round(v / 1e9) * 1e9), fresh: true }] : [] }; };

/** The price and the average sticker: how far one stands over the other is what the multiple says. */
const average = (c: Ctx, from: string, to: string): Mark => ({ k: 'curve', id: 'sticker', of: c.T.of('realized_price'), from: at(c, from), to: at(c, to), words: t('average sticker') });
const both = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2011-01-01', TODAY, TODAY, [average(c, '2011-01-01', TODAY), ...marks]);
const widest = (c: Ctx): number => c.T.widest(at(c, '2011-01-01'), c.T.x);
const by = (c: Ctx, day: string | number): string => times(c.T.multiple(at(c, day)));
/** The multiple itself through all days, under the price. */
const strip = (c: Ctx, lines: readonly { readonly at: number; readonly words: string }[] = []): Mark => ({ k: 'gauge', id: 'multiple', words: t('last price ÷ average sticker'), of: c.T.multiples, lo: 0.35, hi: 10, log: true, ticks: [1, 3, 10], says: v => `×${times(v)}`, reads: v => `×${times(v)}`, lines });
const peaks = (c: Ctx): Scene => both(c, [strip(c), ...PEAKS.map(d => flag(c, d, `×${by(c, d)}`))]);
/** How many times over the price, and the average sticker, went up in the year before a day. */
const pace = (c: Ctx, day: string): number => c.T.close(at(c, day)) / c.T.close(at(c, day) - 365), lag = (c: Ctx, day: string): number => c.T.sticker(at(c, day)) / c.T.sticker(at(c, day) - 365);
const race = (c: Ctx, to: string, marks: readonly Mark[] = []): Scene => sceneOf(c, '2024-06-15', '2025-10-31', TOP, [average(c, '2024-06-15', to), flag(c, START, price(c, START)), flag(c, TOP, price(c, TOP)), ...marks], { reach: [25_000, 135_000] });
/** The price at which all coins would be worth so many times their stickers, none of them having moved. */
const goal = (c: Ctx): number => c.T.multiple(at(c, PEAKS[2])) * c.T.sticker(c.T.x);
const climb = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2017-01-01', '2028-03-31', TODAY, [average(c, '2017-01-01', TODAY), strip(c, [{ at: c.T.multiple(at(c, PEAKS[2])), words: `×${by(c, PEAKS[2])}` }]), ...marks], { reach: [1e6] });

const missing = (c: Ctx): number => c.T.worth(at(c, FELL)) - c.T.worth(c.T.x), sank = (c: Ctx): number => c.T.allStickers(at(c, FELL)) - c.T.allStickers(c.T.x);
const fell = (c: Ctx, told: boolean): Scene => sceneOf(c, '2026-11-10', '2027-01-19', TODAY, [flag(c, FELL, price(c, FELL)), flag(c, TODAY, price(c, TODAY)), sums(c, '2026-12-10', allOf(c, TODAY), [{ words: t('at the last price'), of: [{ value: c.T.now * c.T.coins(c.T.x), words: sum(c.T.worth(c.T.x)) }, { value: missing(c), tone: 'loss', gone: true, words: sum(missing(c), '−') }] }, ...(told ? [{ words: t('by their stickers'), of: [{ value: c.T.allStickers(c.T.x), words: sum(c.T.allStickers(c.T.x)) }, { value: sank(c), tone: 'loss' as const, gone: true, fresh: true, words: sum(sank(c), '−') }] }] : [])])]);
/** What all coins were worth beyond their stickers at the high, and of a hundred dollars of it, how many were taken before it was gone. */
const paper = (c: Ctx): number => c.T.worth(at(c, TOP)) - c.T.allStickers(at(c, TOP)), took = (c: Ctx, from: string = TOP, to: string = TODAY): number => c.T.gains(at(c, from), at(c, to)) / (c.T.worth(at(c, from)) - c.T.allStickers(at(c, from)));
const taken = (c: Ctx, told: boolean): Scene => {
  const i = at(c, TOP), all = c.T.allStickers(i), part = took(c) * paper(c), foot = { value: all, words: t('stickers {sum}', { sum: sum(all) }) };
  return sceneOf(c, '2025-06-15', '2028-06-15', TODAY, [flag(c, TOP, price(c, TOP)), flag(c, TODAY, price(c, TODAY)), sums(c, '2026-12-31', t('all coins on {day}', { day: day(c.T, i) }), [{ words: t('at the last price'), of: told ? [foot, { value: part, tone: 'accent', words: t('taken {sum}', { sum: sum(part) }), fresh: true }, { value: paper(c) - part, tone: 'profit', gone: true, fresh: true, words: t('never taken') }] : [foot, { value: paper(c), tone: 'profit', words: t('gain on paper {sum}', { sum: sum(paper(c)) }) }] }])]);
};
const ten = (told: boolean): NonNullable<Scene['ten']> => ({ stickers: TEN, last: LAST, told });

export const chapter: Chapter = {
  id: 'worth', belief: () => t('Bitcoin rose by a hundred billion yesterday, so a hundred billion came in.'), first: 'one',
  about: () => t('What all coins are worth, how much money moves, and whether the two are equal.'),
  needs: { chain: ['circulating_supply', 'realized_price', 'realized_profit_sum_24h', 'thermo_cap'], left: true },
  questions: {
    one: {
      lead: c => t('Take {day}, when a bitcoin rose from {from} to {to}. Since every coin is counted at the last price, all {all} together were worth {sum} more than a day earlier.', { day: day(c.T, at(c, JUMP)), from: price(c, EVE), to: price(c, JUMP), all: many(c.T.coins(at(c, JUMP)), 0), sum: bn(gained(c)) }),
      ask: () => t('For that, how many of 100 coins had to change hands at the new price?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 coins', { n }), is: () => t('not even 1') } }), scene: c => jump(c),
      judge(a, c) {
        const w = { k: moved(c) }, shown = { truth: 0, look: jump(c) };
        if (a.kind !== 'count') return { tag: 'dk', next: 'ten', ...shown, say: t('It takes just one sale. That sale sets the last price, and every coin that sat still is counted at it.') };
        const keep = { hands: a.n }; if (a.n === 0) return { tag: 'right', next: 'purse', keep, ...shown, say: t('Not even one. The sale of just a piece of a coin sets the last price for every other coin too. That day, {k} of 100 coins moved on the chain, more than was needed.', w) };
        if (a.n <= FEW) return { tag: 'a few', next: 'purse', keep, ...shown, say: t('Even fewer would do. One sale is enough to set the price used for every other coin. That day, {k} of 100 coins moved on the chain, for whatever reason.', w) };
        return a.n < 100 ? { tag: 'many', next: 'ten', keep, ...shown, say: t('That would follow if every coin had to be paid for. Instead, the last sale sets the price, and all the other coins are counted at it, though nobody paid that much for them.') } : { tag: 'all', next: 'ten', keep, ...shown, say: t('If all coins had to change hands first, nobody could name a price until every coin moved. People don’t wait for that. The last sale sets the price used for every coin.') };
      },
    },
    ten: {
      lead: () => t('Let’s shrink this down so we can count it. Here are ten made-up coins, each with a sticker showing what it cost at its last sale, $10. Now one of them goes for $20.'),
      ask: () => t('At the last price, what do all ten add up to?'),
      control: () => ({ do: 'bar', min: 0, max: 30, says: n => usd(n * 10).replace(/\.00$/, '') }), scene: c => ({ ...jump(c), ten: ten(false) }),
      judge(a, c) {
        const n = TEN.length * LAST / 10, shown = { next: 'purse', truth: n, look: { ...jump(c), ten: ten(true) } };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('They add up to $200, ten times the last price. The other nine rose by $10 each, though nobody paid for them.') };
        if (a.n === n) return { tag: 'right', ...shown, say: t('Right, $200. Nine of the ten never moved, yet each still counts for $20.') };
        if (a.n === 11) return { tag: 'by their stickers', ...shown, say: t('You added up their stickers, and that gives $110. At the last price, they come to $200, as if all ten had gone for $20.') };
        return a.n < n ? { tag: 'too little', ...shown, say: t('Higher than that, $200. At the last price, all ten count for $20 each, even the nine that sat still.') } : { tag: 'too much', ...shown, say: t('Not that high, $200. Ten coins at $20 each give that sum, even though nine of them never moved.') };
      },
    },
    purse: {
      lead: c => c.m.hands !== undefined && c.m.hands <= FEW ? t('Here are ten made-up coins, each with a $10 sticker from its last sale. Now one goes for $20, so at the last price all ten add up to $200 instead of $100.') : t('Before that sale, the ten coins were worth $100. Now they count for $200.'),
      ask: () => t('Where is the $20 that somebody paid?'),
      control: () => ({ do: 'keys', keys: [{ key: 'coin', words: t('In the coin') }, { key: 'giver', words: t('With whoever let the coin go') }, { key: 'market', words: t('In the market') }] }), scene: c => ({ ...jump(c), ten: ten(true) }),
      judge(a): Verdict {
        const next = 'cost'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('With whoever let the coin go. Every dollar paid goes to another person, so none stays in the coin.') };
        if (a.key === 'coin') return { tag: 'in the coin', next, say: t('The coin itself only got a new sticker. The $20 went to whoever let it go, and they can spend it on bread.') };
        return a.key === 'giver' ? { tag: 'with the giver', next, say: t('Yes. Just $20 changed hands, leaving one person with $20 more and one coin less. Yet all ten coins now count for $100 more.') } : { tag: 'in the market', next, say: t('A market isn’t a pot where money collects. Whenever somebody pays, somebody else gets that money, so the $20 went to whoever let the coin go.') };
      },
    },
    cost: {
      lead: c => t('Back to the real coins, counted by their stickers. Each shows the price when that coin last moved. The day before the jump, all stickers came to {sum}.', { sum: bn(c.T.allStickers(at(c, EVE))) }),
      ask: c => t('When {k} of 100 coins moved on {day} and took on a new sticker, how much did the sum of stickers grow?', { day: near(c.T, at(c, JUMP)), k: moved(c) }),
      control: c => ({ do: 'bar', min: 0, max: Math.round(gained(c) / 1e8), says: n => bn(n * 1e8) }), scene: c => jump(c, [stickers(c, false)]),
      judge(a, c) {
        const n = Math.round(grew(c) / 1e8), w = { x: bn(grew(c)), sum: bn(gained(c)), d: about(rose(c.T), 2) }, shown = { next: 'made', truth: n, look: jump(c, [stickers(c, true)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The stickers grew by {x}, while all coins at the last price jumped by {sum}. The coins that moved already wore stickers near the new price, about {d} below it on average.', w) };
        if (a.n <= 20) return { tag: 'near', ...shown, say: t('Only {x}. A coin that moves has often moved recently, so its old sticker already sat near the new price, about {d} below it on average.', w) };
        return a.n <= 200 ? { tag: 'by the average', ...shown, say: t('That would fit if coins with an average sticker had moved. Instead, those that moved wore stickers near the new price, about {d} below it on average, so the sum of stickers grew by {x}.', w) } : { tag: 'far too much', ...shown, say: t('Far less, just {x}. All coins at the last price added {sum}, while the sum of stickers grew by less than a hundredth of that.', w) };
      },
    },
    made: {
      lead: () => t('There’s a third way to count them. Every coin started out new with a miner. Count each coin at the price on the day it was made.'),
      ask: c => t('How much do all {all} coins add up to that way?', { all: many(c.T.coins(at(c, JUMP)), 0) }),
      control: c => ({ do: 'bar', min: 0, max: Math.round(c.T.worth(at(c, JUMP)) / 1e9), says: n => bn(n * 1e9) }), scene: c => jump(c, [stickers(c, true), fresh(c, false)]),
      judge(a, c) {
        const i = at(c, JUMP), n = Math.round(c.T.minted(i) / 1e9), half = c.T.halfMade(i), w = { x: bn(n * 1e9), y: bn(c.T.allStickers(i)), z: bn(c.T.worth(i)), month: month(c.T, half), p: price(c, half).replace(/\.00$/, '') }, shown = { next: 'most', truth: n, look: jump(c, [stickers(c, true), fresh(c, true)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('They come to {x}. That gives three sums for the same coins: {x} when they were new, {y} by their stickers, and {z} at the last price.', w) };
        if (Math.abs(a.n - n) <= 20) return { tag: 'near', ...shown, say: t('They come to {x}, even though those coins count for {z} at the last price. Half were already made by {month}, when a bitcoin cost {p}.', w) };
        return a.n > n ? { tag: 'too much', ...shown, say: t('Less than that, {x}. Half of these coins were already made by {month}, when a bitcoin cost {p}.', w) } : { tag: 'too little', ...shown, say: t('Higher than that, {x}. That’s what miners were paid in new coins up to that day.', w) };
      },
    },
    most: {
      lead: c => c.tries ? '' : t('On that day, the last price was {k} times the average sticker of all coins. Here are both as lines since 2011. The further the price stands above the average, the higher that multiple.', { k: by(c, JUMP) }),
      ask: c => c.tries ? t('On what day did the price stand furthest above the average sticker?') : t('When did the price stand furthest above the average sticker? Pick that day.'),
      control: c => ({ do: 'day', from: at(c, '2011-01-01'), to: c.T.x, snap: d => c.T.widest(Math.max(at(c, '2011-01-01'), d - 30), Math.min(c.T.x, d + 30)) }), scene: c => both(c),
      judge(a, c) {
        const { T } = c, i = widest(c), w = { day: day(T, i), p: usd(T.close(i)), k: by(c, i), s: usd(T.sticker(i)) }, next = 'lower', look = peaks(c);
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('That was on {day}, when a bitcoin cost {p}, {k} times the average sticker of {s}.', w) };
        const m = T.multiple(a.day), v = { ...w, day: day(T, a.day), k: times(m), p: usd(T.close(a.day)), s: usd(T.sticker(a.day)) }; if (a.day === i) return { tag: 'right', next, look, say: t('You found the spot. On {day}, a bitcoin cost {p}, {k} times the average sticker.', v) };
        if (m >= 0.9 * T.multiple(i)) return { tag: 'near', next, look, say: t('Very close. The gap was widest on {day}, when a bitcoin cost {p}, {k} times the average sticker.', w) };
        if (c.tries) return { tag: 'missed twice', next, look, say: t('The widest gap came near the start, on {day}. A bitcoin cost {p}, {k} times the average sticker.', w) };
        if (Math.abs(a.day - at(c, TOP)) <= 60) return { tag: 'near the highest price', next: 'most', say: t('The price stood near its highest on {day}, yet at only {k} times the average sticker. High doesn’t mean far above. Look for the widest gap.', v) };
        if (m >= 2.5) return { tag: 'another high', next: 'most', say: t('That’s already wide, {k} times the average sticker on {day}. There’s an even wider gap.', v) };
        if (m < 0.95) return { tag: 'below it', next: 'most', say: t('The price actually lay below the average sticker on {day}, at {p} compared with {s}. Look for where it stands furthest above.', v) };
        return m < 1.15 ? { tag: 'side by side', next: 'most', say: t('Those two lines sat close together on {day}, with the price at {p} and the average sticker at {s}. Look for the widest gap while the price is on top.', v) } : { tag: 'elsewhere', next: 'most', say: t('On {day}, the price stood at {k} times the average sticker. Follow the two lines to where it stands furthest above.', v) };
      },
    },
    lower: {
      lead: c => { if (c.tries) return ''; const [a, b, k, d, e] = PEAKS.map(q => by(c, q)); return t('With every big rise, the multiple peaked lower: {a}, then {b}, {k}, {d}, and {e}.', { a: a!, b: b!, k: k!, d: d!, e: e! }); },
      ask: () => t('What might explain that?'),
      control: () => ({ do: 'keys', keys: [{ key: 'fewer', words: t('Fewer coins move, so the stickers lag') }, { key: 'slow', words: t('The price climbs more slowly') }, { key: 'big', words: t('Bitcoin has grown too big') }] }), scene: peaks,
      judge(a, c) {
        const [x, y, z] = SPEEDS.map(d => times(pace(c, d))), w = { x: x!, y: y!, z: z!, a: Math.round(c.T.movedInYear(at(c, RACE))), b: Math.round(c.T.movedInYear(at(c, TOP))) }, next = 'race';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('Compare the climbs. In the year before the 2013 high, the price reached {x} times its starting price, in 2017 {y} times, and in 2025 {z} times. A slower climb gives the stickers time to keep up.', w) };
        if (a.key === 'slow') return { tag: 'right', next, say: t('Yes, the pace changed. In the year up to the 2013 high, the price grew to {x} times its starting price, {y} times in 2017, and {z} times in 2025. The slower the climb, the closer the stickers stay.', w) };
        if (c.tries) return { tag: 'something else twice', next, say: t('Compare the speed of each climb. In the year up to the 2013 high, the price reached {x} times its starting price, and only {z} times in the year up to the 2025 high. That let the stickers keep up.', w) };
        return a.key === 'fewer' ? { tag: 'fewer coins', next: 'lower', say: t('Fewer coins do move now: {a} of 100 in the year up to the 2013 high, and {b} in the year up to the 2025 high. Yet lagging stickers would make the multiple higher, not lower.', w) } : { tag: 'too big', next: 'lower', say: t('Size may be one reason the price moves differently now. Still, the multiple only compares two prices, the last price and the average sticker. Between those two, what changed?') };
      },
    },
    race: {
      lead: c => t('Before the 2013 high, the price rose to {a} times what it had been a year earlier, while the average sticker reached only {b} times. Up to the 2025 high, the price doubled in a year, from {p} to {q}.', { a: times(pace(c, RACE)), b: times(lag(c, RACE)), p: price(c, START), q: price(c, TOP) }),
      ask: c => t('The average sticker started that year at {s}. Drag its line to where you think it ended.', { s: usd(c.T.sticker(at(c, START))) }),
      control: c => ({ do: 'price', lo: 25_000, hi: 135_000, on: at(c, TOP) }), scene: c => race(c, START),
      judge(a, c) {
        const i = at(c, TOP), s = c.T.sticker(i), w = { x: usd(s), k: times(lag(c, TOP)) }, next = 'pull', look = race(c, TOP, [{ k: 'line', price: s, words: usd(s), tone: 'accent', dashed: true }]);
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: t('The average sticker reached {x}, {k} times where it started. Following behind the price, it kept the gap small.', w) };
        if (Math.abs(Math.log(a.price / s)) < 0.15) return { tag: 'near', next, look, say: t('Very close. The average ended at {x}, {k} times where it started, nearly keeping pace as the price doubled.', w) };
        if (a.price >= 0.97 * c.T.close(i)) return { tag: 'as high as the price', next, look, say: t('At a new high, the average can’t pass the price, and would match it only if every coin moved on the last day. Most moved earlier at lower prices, leaving the average at {x}, still {k} times where it started.', w) };
        return a.price > s ? { tag: 'too high', next, look, say: t('Lower than that, at {x}. The average only moves as coins move and take on new stickers. Even so, it grew to {k} times where it started.', w) } : { tag: 'too low', next, look, say: t('Higher, at {x}, {k} times where it started. Since the price took a full year to double, enough coins moved to lift the average along with it.', w) };
      },
    },
    pull: {
      lead: c => t('By {day}, the multiple is down to {m}. Imagine somebody deciding not to call the price high until the multiple reaches {k} again, its 2017 peak.', { day: day(c.T, c.T.x), m: by(c, TODAY), k: by(c, PEAKS[2]) }),
      ask: () => t('If no coin moved on the way, how high would the price need to rise for that multiple? Drag the line.'),
      control: c => ({ do: 'price', lo: c.T.now, hi: 1e6, on: c.T.x + 200 }), scene: c => climb(c),
      judge(a, c) {
        const g = goal(c), w = { x: about(g), k: by(c, PEAKS[3]) }, next = 'gone', look = climb(c, [{ k: 'line', price: g, words: about(g), tone: 'accent' }, { k: 'drop', day: c.T.x + 200, from: c.T.sticker(c.T.x), to: g, words: `×${by(c, PEAKS[2])}` }]);
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: t('It would take {x} if no coin moved. Coins do move and lift the average, so the price needed for that multiple keeps climbing. In 2021, the multiple got no higher than {k}.', w) };
        if (Math.abs(Math.log(a.price / g)) < 0.2) return { tag: 'near', next, look, say: t('About {x}, yes. Yet coins move on the way up and take on higher stickers. That lifts the average, so the price needed for that multiple keeps moving up.', w) };
        return a.price < g ? { tag: 'too low', next, look, say: t('Higher than that, {x}, and only if no coin moves. Every coin that moves on the way up lifts the average sticker, pushing the price for that multiple higher too.', w) } : { tag: 'too high', next, look, say: t('If no coin moved, {x} would do. Once coins move on the way up, they lift the average and raise the price that multiple takes, so a higher guess isn’t as far off as it seems.', w) };
      },
    },
    gone: {
      lead: c => t('Now look at a fall. Between {a} and {b}, the price fell from {p} to {q}, leaving all coins together worth {sum} less.', { a: near(c.T, at(c, FELL)), b: day(c.T, c.T.x), p: price(c, FELL), q: price(c, TODAY), sum: bn(missing(c)) }),
      ask: () => t('Where did all that money go?'),
      control: () => ({ do: 'keys', keys: [{ key: 'out', words: t('Somebody took it out') }, { key: 'gold', words: t('Into other things, like gold') }, { key: 'none', words: t('Nowhere') }] }), scene: c => fell(c, false),
      judge(a, c) {
        const w = { x: bn(sank(c)), sum: bn(missing(c)), up: bn(gained(c)) }, next = 'paper', look = fell(c, true);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('Think back to the way up. In February 2022, all coins were worth {up} more in a day without anyone paying that. There was never a pile of money to go anywhere.', w) };
        if (a.key === 'out') return { tag: 'taken out', next, look, say: t('Anyone who let a coin go was paid by somebody else, so no pot was emptied. Counted by their stickers, all coins together were worth just {x} less.', w) };
        return a.key === 'gold' ? { tag: 'into other things', next, look, say: t('Some may have let coins go and put that money into gold. What they got came from whoever paid them, so it still exists. The missing {sum} was only a drop in the last price, counted across all coins.', w) } : { tag: 'nowhere', next, look, say: t('Nowhere at all. That missing sum was only a drop in the last price, counted across all coins. What people had paid for their coins had gone to whoever let them go, long before this fall.') };
      },
    },
    paper: {
      lead: c => t('On {day}, all coins at the last price came to {gain} more than their stickers. People call that a gain on paper. By {b}, none of it was left.', { day: day(c.T, at(c, TOP)), gain: bn(paper(c)), b: day(c.T, c.T.x) }),
      ask: () => t('For every $100 of that gain on paper, how much did people actually take by moving their coins?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => `$${n}` }), scene: c => taken(c, false),
      judge(a, c) {
        const n = Math.round(100 * took(c)), [p, q] = HIGHS.map(([from, to]) => `$${Math.round(100 * took(c, from, to))}`), w = { x: `$${n}`, r: `$${100 - n}`, p: p!, q: q! }, shown = { next: 'words', truth: n, look: taken(c, true) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Only up to {x}. The falls after the 2017 and 2021 highs were much the same, up to {p} and up to {q}. The rest never reached anyone’s hands.', w) };
        if (Math.abs(a.n - n) <= 8) return { tag: 'near', ...shown, say: t('No more than {x}. At least {r} never reached anyone’s hands. It was only a gain on paper, counted on coins that didn’t move while the price was up.', w) };
        return a.n > n ? { tag: 'too much', ...shown, say: t('Less than that, {x} at most. Every dollar one person takes must be paid by somebody else, and the price fell long before that much was paid.', w) } : { tag: 'too little', ...shown, say: t('It could be a bit higher, up to {x}. Even then, at least {r} existed only on paper, from a last price counted on coins that didn’t move while the price stood high.', w) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'rose', text: t('Bitcoin rose by a hundred billion'), far: 'no', say: t('People really do count that way, the last price times all coins.') }, { text: t('yesterday,') },
        { id: 'so', text: t('so'), far: 'yes', say: t('That short word hides the whole error. The last sale set a new price for every coin, however little was paid.') },
        { id: 'sum', text: t('a hundred billion'), far: 'yes', say: t('The sum of all stickers grew by only {x} that day, nowhere near a hundred billion.', { x: bn(grew(c)) }) },
        { id: 'in', text: t('came in.'), far: 'fine', say: t('Look closely at those words. Whoever pays for a coin pays somebody else. The money changes hands, and none of it stays in the coin.') },
      ] }),
      scene: c => jump(c, [stickers(c, true), fresh(c, true)]), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => c.m.hands === undefined ? t('You passed on the first question. One sale was all it took to give every coin a new price.') : c.m.hands === 0 ? t('Right from the start, you saw that a single sale is enough.') : t('You started by saying {n} of 100 coins had to change hands. In the end, a single sale was enough.', { n: c.m.hands }),
  own: c => t('Counted at the last price, all coins were worth a hundred billion more. {k} of 100 moved on the chain, and every dollar paid went to whoever let a coin go.', { k: moved(c) }),
  names: () => t('Others call that multiple MVRV, market cap divided by realized cap. The Z-score, NUPL, and AVIV measure the same gap differently. Thermocap is what all coins were worth when new, and NVT compares market cap with the dollars moving on the chain.'),
  on: () => t('Now back to coins at a loss. At six big lows, they made up more than half of all coins. Could that really be a sign of the low?'),
};
