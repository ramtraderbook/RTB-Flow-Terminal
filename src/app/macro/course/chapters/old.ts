import { t, tc } from '../../../i18n.ts';
import { at, flag, price, sceneOf } from '../scenes.ts';
import { about, day, join, many, month, near, pct, short, tight, usd } from '../say.ts';
import { TODAY } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "Old coins are moving: the early owners are getting out." A coin that moves ends its silence, and that is all the chain shows: not who moved it, nor why. Most silence ends on the climbs, and a coin grows old by being left alone. */
export const WOKE = '2025-07-04', AFTER = '2025-07-18', COINS = 80_009, SINCE = ['2011-04-02', '2011-05-04'] as const;
/** Six loud days, and what is known of them from outside the chain: an exchange that put its own coins somewhere else, stolen coins that were seized, a bankrupt exchange that got ready to pay its customers, and one early owner. */
export const LOUD = [['2018-12-04', 'exchange'], ['2020-11-03', 'seized'], ['2022-02-01', 'seized'], ['2024-05-28', 'paying'], [WOKE, 'owner'], ['2025-11-22', 'exchange']] as const;
/** The years that can be chosen from, the two in which the most silence ended, and those in which the price fell. */
export const YEARS = Array.from({ length: 12 }, (_, i) => 2012 + i), LOUDEST = [2013, 2017] as const, FELL = [2014, 2018, 2022] as const;
/** The high a coin moves on, half a year later, and for how many days a coin has to lie still to count as old. */
export const HIGH = '2017-12-16', END_OF = '2018-06-30', OLD = 150;

/** Of a hundred coins, how many haven't moved for ten years. */
const asleep = (c: Ctx): number => c.T.moved(-9999, c.T.tenBefore(c.T.x));
/** The highest price any of them can have on its sticker. */
const dearest = (c: Ctx): number => { let p = 0; for (let i = c.T.tenBefore(c.T.x); i >= 0; i--) p = Math.max(p, c.T.close(i)); return p; };
/** Their own coin where it has lain for two years, or else one of the high of 2013. */
const mine = (c: Ctx): number => c.m.coin !== undefined && c.T.x - c.m.coin >= 730 ? c.m.coin : at(c, '2013-12-04');
const lain = (c: Ctx): number => c.T.x - c.m.coin!;
const said = (what: (typeof LOUD)[number][1]): string => what === 'exchange' ? t('exchange') : what === 'seized' ? t('seized') : what === 'paying' ? t('paying back') : t('early owner');

/** Every coin by the year it last moved, those of ten years ago and before picked out. */
const byYear = (c: Ctx): Mark => ({ k: 'bars', span: 365, tone: 'accent', on: d => c.T.year(d) <= 2016, words: t('coins by the year they last moved'), says: v => tight(v), of: Array.from({ length: 18 }, (_, i) => { const y = 2009 + i, end = Math.min(c.T.x, at(c, `${y}-12-31`)); return [end, c.T.moved(at(c, `${y}-01-01`), end) * c.T.coins(c.T.x)] as const; }) });
/** The average sticker of all coins, and without those that have lain still for ten years. */
const average = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2023-01-01', TODAY, TODAY, [{ k: 'curve', id: 'sticker', of: c.T.of('realized_price'), from: at(c, '2023-01-01'), to: c.T.x, words: t('average sticker of all coins') }, ...marks], { reach: [15_000, 130_000] });
const all = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2009-01-01', TODAY, TODAY, [...(c.m.coin === undefined ? [] : [{ k: 'coin' as const, day: c.m.coin, loss: c.T.close(c.m.coin) > c.T.now, words: short(c.T, c.m.coin) }]), ...marks]);
/** The silence that ended on each day, and one of those days. */
const silence = (c: Ctx, from: string, to: string, on?: string): Mark => ({ k: 'bars', tone: 'accent', words: t('days of silence ended each day'), says: v => tight(v), ...(on ? { at: at(c, on) } : {}), of: Array.from({ length: at(c, to) - at(c, from) + 1 }, (_, i) => [at(c, from) + i, c.T.ended(at(c, from) + i)] as const) });
const summer = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2025-06-01', '2025-07-31', '2025-07-31', [silence(c, '2025-06-01', '2025-07-31', WOKE), flag(c, WOKE), ...marks]);
const loud = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2018-07-01', TODAY, TODAY, [silence(c, '2018-07-01', TODAY), ...marks]);
/** Of all days of silence there have been, how many have ended; and closer by, where it's the ups and downs that count. */
const share = (c: Ctx, near = false): Mark => ({ k: 'gauge', id: 'ended', words: t('of 100 days of silence, how many have ended'), of: c.T.of('liveliness'), ...(near ? { lo: 0.3, hi: 0.66, ticks: [0.4, 0.6] } : { lo: 0, hi: 1, ticks: [0, 0.5, 1] }), says: v => String(Math.round(100 * v)), reads: v => t('{n} of 100 have ended', { n: Math.round(100 * v) }) });
const years = (c: Ctx, ids: readonly (number | string)[]): Mark[] => ids.map(y => ({ k: 'days', from: at(c, `${y}-01-01`), to: at(c, `${y}-12-31`), tone: 'accent' }));
const twelve = (c: Ctx, marks: readonly Mark[]): Scene => sceneOf(c, '2012-01-01', '2023-12-31', '2023-12-31', marks);
/** The silence that ended on each day up to 2023, for every coin there was. */
const ten = (c: Ctx, marks: readonly Mark[]): Scene => twelve(c, [{ k: 'bars', tone: 'accent', words: t('days of silence ended each day, per coin at the time'), says: v => String(v), of: Array.from({ length: at(c, '2023-12-31') - at(c, '2012-01-01') + 1 }, (_, i) => [at(c, '2012-01-01') + i, c.T.ended(at(c, '2012-01-01') + i) / c.T.coins(at(c, '2012-01-01') + i)] as const) }, ...marks]);
const byYears = (c: Ctx): Mark => ({ k: 'bars', span: 365, tone: 'accent', on: d => (LOUDEST as readonly number[]).includes(c.T.year(d)), words: t('days of silence ended each year, per coin at the time'), says: v => String(v), of: YEARS.map(y => [at(c, `${y}-12-31`), c.T.endedIn(y)] as const) });

/** The fall after the high of 2017, and the part of all coins that counts as old. */
const fall = (c: Ctx, to: string, marks: readonly Mark[] = []): Scene => sceneOf(c, '2017-06-15', to, to, marks);
const left = (c: Ctx): Mark => ({ k: 'coin', day: at(c, HIGH), loss: true, words: `${short(c.T, at(c, HIGH))} · ${price(c, HIGH)}` });
const turned = (c: Ctx): number => at(c, HIGH) + OLD;
const aged = (c: Ctx, day: string | number): number => Math.round(c.T.aged[at(c, day)]!);
const held = (c: Ctx): Mark => ({ k: 'gauge', id: 'aged', words: t('of 100 coins, how many are old'), of: c.T.aged, lo: 45, hi: 80, ticks: [50, 70], says: v => String(v), reads: v => t('{n} of 100 are old', { n: Math.round(v) }) });
/** The days on which the coins had last moved that weren't old at the high and were half a year later: how many of a hundred they are, and at what price on average. */
export function grown(T: Ctx['T']): { from: number; to: number; n: number; price: number } {
  const from = T.at(HIGH) - OLD + 1, to = T.at(END_OF) - OLD, m = T.month(T.at(END_OF)); let coins = 0, paid = 0; for (let i = from; i <= to; i++) { const n = T.leftOf(i, m); coins += n; paid += n * T.close(i); } return { from, to, n: Math.round(100 * coins / T.left.supply[m]!), price: paid / coins };
}

export const chapter: Chapter = {
  id: 'old', belief: () => t('Old coins are moving: the early owners are getting out.'), first: 'asleep',
  about: () => t('When coins move after years of stillness, you check what the blockchain shows.'),
  needs: { chain: ['circulating_supply', 'realized_price', 'coindays_destroyed', 'liveliness', 'lth_supply'], left: true },
  questions: {
    asleep: {
      lead: c => c.m.coin === undefined || lain(c) < 2 ? t('Leave a coin untouched, and each day it grows a day older. Some haven’t moved since Bitcoin’s first year.') : t('Your coin last moved on {day} and has stayed still since. By {today}, that’s {n} days.', { day: day(c.T, c.m.coin), today: day(c.T, c.T.x), n: many(lain(c)) }),
      ask: () => t('How many of 100 coins do you think haven’t moved for ten years or more?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 lying still', { n }), is: n => t('{n} lying still', { n }) } }), scene: c => all(c),
      judge(a, c) {
        const n = Math.round(100 * asleep(c)), w = { n, coins: many(asleep(c) * c.T.coins(c.T.x)) }, shown = { next: 'quiet', truth: n, look: all(c, [byYear(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('It’s {n} of 100, or {coins} coins. Some owners are waiting, others lost their keys, and from outside both look the same.', w) };
        if (Math.abs(a.n - n) <= 4) return { tag: 'near', ...shown, say: t('Yes, {n} of 100, or {coins} coins. The bars group coins by the year they last moved, and those from 2016 or earlier stand out.', w) };
        return a.n < n ? { tag: 'too few', ...shown, say: t('More stay still than you guessed: {n} of 100, or {coins} coins that last moved in 2016 or earlier.', w) } : { tag: 'too many', ...shown, say: t('Fewer than you guessed: {n} of 100, still {coins} coins that last moved in 2016 or earlier.', w) };
      },
    },
    quiet: {
      lead: c => t('Quiet coins still count. Each wears a sticker with the price from the day it last moved, and on {today} all stickers averaged {s}.', { today: day(c.T, c.T.x), s: about(c.T.sticker(c.T.x)) }),
      ask: c => t('Now leave out the {n} of 100 that haven’t moved for ten years. What is the average sticker of the rest? Drag the line.', { n: Math.round(100 * asleep(c)) }),
      control: () => ({ do: 'price', lo: 15_000, hi: 130_000 }), scene: c => average(c),
      judge(a, c) {
        const T = c.T, s = T.sticker(T.x), v = T.awake[T.x]!, w = { x: about(v), s: about(s), up: pct(v / s - 1), p: usd(dearest(c)) }, next = 'woke', look = average(c, [{ k: 'curve', id: 'awake', of: T.awake, from: at(c, '2023-01-01'), to: T.x, words: t('without the old ones'), tone: 'accent' }]);
        const so = t('An average always depends on which coins you count.');
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: join(t('The average rises to about {x}, {up} % higher. No old coin wears a sticker above {p}, so including them pulls it down.', w), so) };
        if (a.price < 0.98 * s) return { tag: 'lower', next, look, say: join(t('The average goes the other way. Old coins wear the lowest stickers, at most {p}, so leaving them out lifts it to about {x}.', w), so) };
        if (Math.abs(a.price / v - 1) <= 0.07) return { tag: 'near', next, look, say: join(t('Right around there, about {x}. No old coin wears a sticker above {p}, so leaving them out lifts the average by {up} %.', w), so) };
        return a.price < v ? { tag: 'too little', next, look, say: join(t('It lies above your line, at about {x}. No old coin wears a sticker above {p}, so those coins pull the average down a lot.', w), so) } : { tag: 'too high', next, look, say: join(t('Right direction, yet the average lands near {x}, {up} % higher. Old coins wear stickers of {p} at most.', w), so) };
      },
    },
    woke: {
      lead: c => t('On {day}, {coins} old coins moved after lying still since spring 2011. Back then a bitcoin cost under $4, and on this day they were worth {sum}.', { day: day(c.T, at(c, WOKE)), coins: many(COINS), sum: usd(COINS * c.T.close(at(c, WOKE))) }),
      ask: () => t('Where did the price stand two weeks later? Drag the line.'),
      control: c => ({ do: 'price', lo: 60_000, hi: 180_000, on: at(c, AFTER) }), scene: c => sceneOf(c, '2025-03-15', '2025-08-31', WOKE, [flag(c, WOKE)], { reach: [60_000, 180_000] }),
      judge(a, c) {
        const from = c.T.close(at(c, WOKE)), to = c.T.close(at(c, AFTER)), w = { p: usd(to), up: pct(to / from - 1) }, next = 'weigh', look = sceneOf(c, '2025-03-15', '2025-08-31', AFTER, [flag(c, WOKE), flag(c, AFTER)], { reach: [60_000, 180_000] });
        const known = t('A week later, a company announced it had sold more than 80,000 coins for an early owner. That owner really was getting out.');
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: join(t('The price had climbed to {p}, {up} % above where it was when the coins moved.', w), known) };
        if (a.price < 0.985 * from) return { tag: 'lower', next, look, say: join(t('Instead of falling, the price climbed to {p}.', w), known) }; if (a.price < 1.04 * from) return { tag: 'about the same', next, look, say: join(t('The price didn’t stay flat. It rose to {p}.', w), known) };
        return a.price <= 1.06 * to ? { tag: 'near', next, look, say: join(t('The price did climb, reaching {p}.', w), known) } : { tag: 'too high', next, look, say: join(t('The price climbed, just not that high. It reached {p}.', w), known) };
      },
    },
    weigh: {
      lead: () => t('Each day a coin lies still, it gathers a day of silence. A move ends that silence: after 14 years, more than 5,000 days end at once. A coin that moved only yesterday ends a single day.'),
      ask: c => t('Put together all the days of silence that ended on {day}. How many of 100 came from those {coins} coins?', { day: day(c.T, at(c, WOKE)), coins: many(COINS) }),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 days', { n }), is: n => t('{n} days', { n }), dots: true } }), scene: c => sceneOf(c, '2025-06-01', '2025-07-31', '2025-07-31', [flag(c, WOKE)]),
      judge(a, c) {
        const i = at(c, WOKE), n = Math.round(100 * COINS * (i - at(c, SINCE[1])) / c.T.ended(i)), w = { n }, shown = { next: 'safe', truth: n, look: summer(c) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The share was {n} of 100. Most other coins moving that day had lain still only briefly, so they hardly count on such a loud day.', w) };
        return a.n >= 90 ? { tag: 'near', ...shown, say: t('The share came to {n} of 100. The coins of one owner outweighed the rest, making that the loudest day of 2025.', w) } : { tag: 'too few', ...shown, say: t('Almost all of them: {n} of 100. Because one old coin outweighs thousands of young ones here, a single owner can make a loud day.', w) };
      },
    },
    safe: {
      lead: c => mine(c) === c.m.coin ? t('Picture your own coin from {day}. You move it from an old wallet into a new one. Both belong to you, and nobody pays anything.', { day: day(c.T, mine(c)) }) : t('Suppose you own a coin that hasn’t moved since {month}. You move it from an old wallet into a new one. Both belong to you, and nobody pays anything.', { month: month(c.T, mine(c)) }),
      ask: () => t('What can anyone see on the chain?'),
      control: () => ({ do: 'keys', keys: [{ key: 'mine', words: t('That the coin is still yours') }, { key: 'moved', words: t('That an old coin has moved') }, { key: 'sold', words: t('That an old coin was sold') }] }), scene: c => sceneOf(c, Math.max(0, mine(c) - 200), TODAY, TODAY, [{ k: 'coin', day: mine(c), loss: c.T.close(mine(c)) > c.T.now, words: `${short(c.T, mine(c))} · ${price(c, mine(c))}` }]),
      judge(a, c) {
        const next = 'names', look = sceneOf(c, Math.max(0, mine(c) - 200), TODAY, TODAY, [flag(c, mine(c), t('was here')), { k: 'coin', day: c.T.x, loss: false, words: t('new sticker, {price}', { price: usd(c.T.now) }) }]), seen = t('From the outside, anyone watching might think somebody is getting out.');
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: join(t('Only that an old coin moved, nothing else. The chain doesn’t record who moved it or why.'), seen) };
        if (a.key === 'mine') return { tag: 'still yours', next, look, say: join(t('You know the coin is yours, yet the chain can’t tell. It only shows an old coin moving and getting a new sticker.'), seen) };
        return a.key === 'moved' ? { tag: 'moved', next, look, say: join(t('That’s all the chain shows. The coin gets a new sticker, and nothing says both wallets are yours.'), seen) } : { tag: 'sold', next, look, say: join(t('No sale happened here, and the chain doesn’t report one. It only shows that a coin moved, never the reason.'), seen) };
      },
    },
    names: {
      lead: () => t('The chart marks six loud days where we know what actually happened.'), ask: () => t('Tap each day when you think an early owner was getting out.'),
      control: c => ({ do: 'pick', many: true, of: LOUD.map(([d]) => ({ id: d, day: at(c, d), words: short(c.T, at(c, d)) })) }), scene: c => loud(c),
      judge(a, c) {
        const ids = a.kind === 'set' ? a.ids : [], w = { day: day(c.T, at(c, WOKE)) }, next = 'after', look = loud(c, LOUD.map(([d, what]): Mark => ({ k: 'flag', day: at(c, d), words: said(what), tone: d === WOKE ? 'accent' : 'plain' })));
        const rest = t('On the others, twice an exchange moved its own coins, twice the authorities had seized stolen ones, and once a bankrupt exchange prepared to pay customers back.');
        if (a.kind !== 'set') return { tag: 'dk', next, look, say: join(t('As far as anyone knows, it was only {day}.', w), rest) }; if (!ids.length) return { tag: 'none', next, look, say: join(t('There really was one: {day}.', w), rest) };
        if (!ids.includes(WOKE)) return { tag: 'without it', next, look, say: join(t('Not where you tapped. The early owner’s move was on {day}.', w), rest) };
        return ids.length === 1 ? { tag: 'exact', next, look, say: join(t('That’s the one, {day}, as far as anyone knows.', w), rest) } : { tag: 'too many', next, look, say: join(t('You got {day} right, though it’s the only one.', w), rest) };
      },
    },
    after: {
      lead: () => t('A loud day doesn’t tell you who moved the coins. Does the price fall after one? Here on the chart are the ten loudest days from 2012 to 2023.'),
      ask: () => t('A month after each of those ten days, how many times was the price lower?'),
      control: () => ({ do: 'bar', min: 0, max: 10, says: n => t('after {n} of 10', { n }) }), scene: c => ten(c, c.T.loudest.map(d => flag(c, d, ''))),
      judge(a, c) {
        const { loudest } = c.T, n = loudest.filter(d => c.T.lowerLater(d)).length, w = { n, up: 10 - n, k: Math.round(c.T.lowerAfter) }, shown = { next: 'life', truth: n, look: ten(c, [{ k: 'signs', of: loudest.map(d => ({ day: d, words: short(c.T, d), up: !c.T.lowerLater(d) })) }]) };
        const any = t('Across all days in those years, the price was lower a month later for {k} of 100.', w);
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: join(t('Follow the arrows. The price stood lower after {n} of the days and higher after {up}.', w), any) }; if (a.n === n) return { tag: 'exact', ...shown, say: join(t('Exactly {n} of them, while after the other {up} the price stood higher.', w), any) };
        if (a.n > n) return { tag: 'too many', ...shown, say: join(t('Fewer than you guessed, even if the sentence suggests more. The price stood lower after {n}, and higher after the other {up}.', w), any) }; return { tag: 'too few', ...shown, say: join(t('The price was lower after {n} of them, more than you guessed. After the other {up}, it stood higher.', w), any) };
      },
    },
    life: {
      lead: () => t('Now take all days together, loud or quiet. Since 2009, each coin has gathered one day of silence for every day it lay still.'),
      ask: () => t('Looking at all those days of silence, how many of 100 have ended in a move?'),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 days ended', { n }), is: n => t('{n} days ended', { n }), dots: true } }), scene: c => sceneOf(c, '2011-01-01', TODAY, TODAY, []),
      judge(a, c) {
        const n = Math.round(100 * c.T.of('liveliness')[c.T.x]!), w = { n, r: 100 - n }, shown = { next: 'when', truth: n, look: sceneOf(c, '2011-01-01', TODAY, TODAY, [share(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('It comes to {n} of 100, so most silence ends one day. The strip traces how that share changed over the years.', w) };
        if (Math.abs(a.n - n) <= 6) return { tag: 'near', ...shown, say: t('The count is {n} of 100. The other {r} sit with coins that still haven’t moved, and each day adds to their silence.', w) };
        return a.n < n ? { tag: 'too few', ...shown, say: t('More than that: {n} of 100. Plenty of coins wait for years, yet sooner or later most move.', w) } : { tag: 'too many', ...shown, say: t('Lower than you guessed: {n} of 100. The other {r} belong to coins that haven’t moved since gathering that silence.', w) };
      },
    },
    when: {
      lead: () => t('The strip climbs when plenty of old coins move, and drifts down when most coins stay still.'), ask: () => t('Between 2012 and 2023, which two years saw the most silence end? Pick them.'),
      control: c => ({ do: 'years', years: YEARS, choose: 2, tone: 'accent', live: ids => twelve(c, [share(c, true), ...years(c, ids)]) }), scene: c => twelve(c, [share(c, true)]),
      judge(a, c) {
        const ids = a.kind === 'set' ? a.ids.map(Number) : [], [x, y] = [...LOUDEST].sort((p, q) => c.T.endedIn(q) - c.T.endedIn(p)), hit = LOUDEST.filter(q => ids.includes(q)), w = { a: String(x), b: String(y), hit: String(hit[0] ?? ''), miss: String(LOUDEST.find(q => !ids.includes(q)) ?? '') }, next = 'turn', look = twelve(c, [byYears(c), ...years(c, LOUDEST)]);
        if (a.kind !== 'set') return { tag: 'dk', next, look, say: t('Those two years were {a} and {b}, when the price climbed most. Old coins move on the way up, more than on the way down.', w) };
        if (hit.length === 2) return { tag: 'right', next, look, say: t('Those are the two, {a} and {b}, when the price climbed most. So the sentence isn’t empty: when the price rises, old coins move.', w) };
        if (hit.length === 1) return { tag: 'one of the two', next, look, say: t('You got {hit}, and the other one is {miss}. Those two years had the steepest climbs, and old coins moved along the way.', w) };
        return ids.some(q => (FELL as readonly number[]).includes(q)) ? { tag: 'years of falls', next, look, say: t('You looked where the price fell, yet it was the other way round. Most silence ended in {a} and {b}, the two years with the steepest climbs.', w) } : { tag: 'other years', next, look, say: t('The top years were {a} and {b}. In no other of these years did the price climb as much, and old coins moved along the way.', w) };
      },
    },
    turn: {
      lead: () => t('When the price falls, people say the opposite: “the old hands are gathering coins again”. For them, a coin isn’t old after ten years but after {n} days of stillness, about five months.', { n: OLD }),
      ask: c => t('Say a coin moves on {day}, at the high, and nobody touches it again. On which day does it start counting as old? Pick it.', { day: day(c.T, at(c, HIGH)) }),
      control: c => ({ do: 'day', from: at(c, HIGH) + 1, to: at(c, '2018-12-31') }), scene: c => fall(c, '2018-12-31', [left(c)]),
      judge(a, c) {
        const i = turned(c), w = { day: day(c.T, i), f: pct(1 - c.T.close(i) / c.T.close(at(c, HIGH))) }, next = 'grew', look = fall(c, '2018-12-31', [left(c), { k: 'days', from: at(c, HIGH), to: i, words: t('{n} days', { n: OLD }), tone: 'accent' }, flag(c, i)]), only = t('The coin simply lay still while the price fell {f} %.', w);
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: join(t('It counts as old from {day} on.', w), only) }; if (Math.abs(a.day - i) <= 12) return { tag: 'near', next, look, say: join(t('Yes, it turns old on {day}.', w), only) };
        return a.day < i ? { tag: 'too early', next, look, say: join(t('Still too young on that day. It turns old on {day}.', w), only) } : { tag: 'too late', next, look, say: join(t('Earlier than you picked: it turns old on {day}.', w), only) };
      },
    },
    grew: {
      lead: c => t('At that high, {a} of 100 coins counted as old. Half a year later, on {day}, the price was down {f} %.', { a: aged(c, HIGH), day: day(c.T, at(c, END_OF)), f: pct(1 - c.T.close(at(c, END_OF)) / c.T.close(at(c, HIGH))) }),
      ask: () => t('By then, how many of 100 coins counted as old?'),
      control: c => ({ do: 'coins', mark: { at: aged(c, HIGH), words: near(c.T, at(c, HIGH)) }, of: { says: n => t('{n} of 100 old', { n }), is: n => t('{n} old', { n }) } }), scene: c => fall(c, END_OF, [flag(c, HIGH), flag(c, END_OF)]),
      judge(a, c) {
        const was = aged(c, HIGH), n = aged(c, END_OF), w = { n, was }, shown = { next: 'who', truth: n, look: fall(c, END_OF, [flag(c, HIGH, String(was)), flag(c, END_OF, String(n), 'accent'), held(c)]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The share climbed from {was} to {n} of 100, even as the price kept falling.', w) };
        if (a.n < was) return { tag: 'fewer than before', ...shown, say: t('Actually, the share rose from {was} to {n} of 100. Leave a coin untouched and it grows old, whatever the price does.', w) };
        if (Math.abs(a.n - n) <= 4) return { tag: 'near', ...shown, say: t('You have the right idea: {n} of 100. Over half a year of falling prices, far more coins turned old.', w) };
        return a.n < n ? { tag: 'a little more', ...shown, say: t('Higher than your guess: the share reached {n} of 100 while the price fell.', w) } : { tag: 'too many', ...shown, say: t('Not quite that high: {n} of 100, still well above the {was} at the high.', w) };
      },
    },
    who: {
      lead: () => t('Some old coins moved during that half-year, turning young again as soon as they did. Even so, more coins counted as old by the end.'),
      ask: () => t('How did the share of old coins grow?'),
      control: () => ({ do: 'keys', keys: [{ key: 'hands', words: t('Old hands took over coins at low prices') }, { key: 'still', words: t('Nobody touched the coins') }, { key: 'fresh', words: t('New people came and kept their coins') }] }), scene: c => fall(c, END_OF, [held(c)]),
      judge(a, c) {
        const g = grown(c.T), w = { n: g.n, a: month(c.T, g.from), b: month(c.T, g.to), p: usd(g.price) }, next = 'words', look = fall(c, END_OF, [{ k: 'days', from: g.from, to: g.to, words: t('{n} of 100 coins last moved here', { n: g.n }), tone: 'accent' }, { k: 'line', price: g.price, words: t('{price} on average', { price: usd(g.price) }) }, held(c)]);
        if (a.kind !== 'key') return { tag: 'dk', next, look, say: t('Nobody had to act at all. {n} of 100 coins last moved between {a} and {b}, and simply being left alone turned them old.', w) };
        if (a.key === 'hands') return { tag: 'old hands', next, look, say: t('Any coin taken over in spring 2018 would have moved, got a new sticker, and turned young again. The newly old coins had last moved between {a} and {b}, at {p} on average, and stayed still since.', w) };
        return a.key === 'still' ? { tag: 'untouched', next, look, say: t('That’s how it happened. {n} of 100 coins last moved between {a} and {b}, at {p} on average, and stayed untouched until they turned old.', w) } : { tag: 'new people', next, look, say: t('Partly, though the chain can’t show if they were new people. The newly old coins last moved between {a} and {b}, at {p} on average. Whoever owned them did nothing in the fall, and that turned them old.', w) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'old', text: tc('Old coins', 'a sentence begins'), far: 'no', say: t('How long a coin has lain still is right there on the chain, down to the day.') },
        { id: 'moving', text: t('are moving:'), far: 'no', say: t('Old coins really do move, and most often when the price is climbing.') },
        { id: 'owners', text: t('the early owners'), far: 'yes', say: t('Out of those six loud days, only one was an early owner. The chain records coins, never people.') },
        { id: 'out', text: t('are getting out.'), far: 'yes', say: t('A move isn’t proof of a sale. That the coins of {day} were sold, we know from a company’s announcement three weeks later, not from the chain.', { day: day(c.T, at(c, WOKE)) }) },
      ] }),
      scene: c => loud(c, LOUD.map(([d, what]): Mark => ({ k: 'flag', day: at(c, d), words: said(what), tone: d === WOKE ? 'accent' : 'plain' }))), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => {
    if (c.m.coin === undefined) return t('The loudest day of 2025 came from one owner, yet nobody could be sure of that until a company announced it.'); const n = lain(c), w = { n: many(n), k: Math.round(100 * asleep(c)) };
    if (n < OLD) return t('Leave your coin untouched, and on {day} it will have lain still for five months. Then it counts as old.', { day: day(c.T, c.m.coin + OLD) }); if (c.m.coin <= c.T.tenBefore(c.T.x)) return t('Your coin has stayed untouched for {n} days, making it one of the {k} of 100 that haven’t moved for ten years or more.', w);
    const d = new Date(c.T.time(c.m.coin)), turns = Math.round((Date.UTC(d.getUTCFullYear() + 10, d.getUTCMonth(), d.getUTCDate()) - c.T.time(0)) / 864e5); return t('Your coin has stayed untouched for {n} days. Leave it alone, and it will reach ten years on {day}.', { ...w, day: day(c.T, turns) });
  },
  own: () => t('Old coins are moving, mostly when the price climbs. Who moves them and why isn’t on the chain.'),
  names: () => t('Others call silence that ends “coin days destroyed” and the share on the strip “liveliness”. Coins untouched for five months are said to belong to “long-term holders”. Reserve Risk, RHODL and Cointime set counts like these against the price.'),
  on: () => t('Every coin was new once, and new ones still come every day. What does it cost to make one, and does that hold up the price?'),
};
