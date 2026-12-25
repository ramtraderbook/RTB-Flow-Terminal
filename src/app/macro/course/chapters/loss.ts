import { t } from '../../../i18n.ts';
import { place } from '../order.ts';
import { day, hundred, join, list, many, month, pct, short, usd } from '../say.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "The price has crashed. Almost everyone must be at a loss." Who is at a loss, and what decides it: the price of the day a coin last moved. */
const from = (c: Ctx, iso: string): number => c.T.at(iso);
const sceneOf = (c: Ctx, a: string | number, b: string | number, marks: readonly Mark[], more: Partial<Scene> = {}): Scene => ({ from: typeof a === 'string' ? c.T.at(a) : a, to: typeof b === 'string' ? c.T.at(b) : b, cut: c.T.x, marks, ...more });
const now = (c: Ctx, words = short(c.T, c.T.x)): Mark => ({ k: 'line', price: c.T.now, words: `${words} · ${usd(c.T.now)}` });
const coin = (c: Ctx, i: number, price = c.T.now): Mark => ({ k: 'coin', day: i, loss: c.T.close(i) > price, words: `${short(c.T, i)} · ${usd(c.T.close(i))}` });
const mine = (c: Ctx): Mark[] => c.m.coin === undefined ? [] : [coin(c, c.m.coin)];
const seen = (c: Ctx): number => c.T.seen[c.T.x]!;
const JULY = '2021-07-20', HIGH = '2025-10-06';
/** Coins of a hundred that haven't moved since 2020, and those that have moved since the last lower close. */
const old = (c: Ctx): number => Math.round(100 * c.T.moved(-9999, from(c, '2020-12-31')));
const young = (c: Ctx): number => Math.round(100 * c.T.moved(c.T.lastUnder(c.T.now) + 1, c.T.x));
/** The highest price of the years before 2021. */
const oldTop = (c: Ctx): number => Math.max(...[2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020].map(y => c.T.topOf(y)));
/** Whoever has looked at the old coins hasn't seen the young side yet, and the other way round. */
const edge = (c: Ctx): string => c.m.old ? 'youngest' : 'oldest';
const YEARS = Array.from({ length: 16 }, (_, i) => 2011 + i);
/** The years most of whose coins are at a loss. */
export const LOST = [2021, 2024, 2025, 2026] as const;
const yearDays = (c: Ctx, y: number): [number, number] => [from(c, `${y}-01-01`), Math.min(c.T.x, from(c, `${y}-12-31`))];
const whole = (c: Ctx, marks: readonly Mark[]): Scene => sceneOf(c, '2011-01-01', c.T.x, marks);
const dots = (c: Ctx): Mark[] => [now(c), { k: 'hundred', day: c.T.x }, { k: 'note', words: t('100 coins on the day each last moved, stacked when many share one day') }];

export const chapter: Chapter = {
  id: 'loss', belief: () => t('The price has crashed. Almost everyone must be at a loss.'), first: 'coin',
  about: () => t('Every coin wears a price sticker. Count how many are still in profit.'),
  needs: { chain: ['supply_in_profit_share', 'circulating_supply'], left: true },
  questions: {
    coin: {
      lead: c => t('Let’s start on {day}, the lowest close of the fall up to then. A bitcoin costs {price}, {fall} % below its high {n} months before.', { day: day(c.T, c.T.x), price: usd(c.T.now), fall: pct(c.T.under(c.T.x)), n: Math.round((c.T.x - from(c, HIGH)) / 30.44) }),
      ask: () => t('Every coin wears a price sticker with the day it last moved and the price on that day. Pick any day, and a coin from then is yours.'),
      control: c => ({ do: 'day', from: from(c, '2016-01-01'), to: c.T.x - 1 }), dk: () => t('Pick one for me'),
      scene: c => sceneOf(c, '2016-01-01', c.T.x, [{ k: 'flag', day: c.T.x, words: usd(c.T.now) }]),
      judge(a, c) {
        const at = a.kind === 'day' ? a.day : from(c, '2024-03-14'); return { tag: 'any day', next: 'plain', say: '', keep: { coin: at } };
      },
    },
    plain: {
      lead: c => t('Your coin last moved on {day} at {price} and has stayed still since. That’s its sticker.', { day: day(c.T, c.m.coin!), price: usd(c.T.close(c.m.coin!)) }),
      ask: c => t('Today the price is {price}. Is your coin in profit or at a loss?', { price: usd(c.T.now) }),
      control: () => ({ do: 'keys', keys: [{ key: 'profit', words: t('In profit') }, { key: 'loss', words: t('At a loss') }] }),
      scene: c => sceneOf(c, '2016-01-01', c.T.x, [now(c), ...mine(c)]),
      judge(a, c) {
        const p = c.T.close(c.m.coin!), loss = p > c.T.now, price = usd(p), today = usd(c.T.now), next = 'guess', even = Math.round(100 * c.T.now / p) === 100;
        if (a.kind !== 'key') return { tag: 'dk', next, say: loss ? t('Compare the two prices. It moved at {price} and is worth {today} now, so it’s at a loss.', { price, today }) : t('Compare the two prices. It moved at {price} and is worth {today} now, so it’s in profit.', { price, today }) };
        if ((a.key === 'loss') !== loss) return { tag: 'the other way round', next, say: loss ? t('Check the two prices again. With {price} on its sticker and {today} now, it’s worth less, so it’s at a loss.', { price, today }) : t('Check the two prices again. With {price} on its sticker and {today} now, it’s worth more, so it’s in profit.', { price, today }) };
        if (even) return { tag: 'as good as even', next, say: loss ? t('Just barely at a loss. Its sticker says {price}.', { price }) : t('Just barely in profit. Its sticker says {price}.', { price }) };
        return { tag: loss ? 'at-a-loss' : 'in-profit', next, say: loss ? t('Yes, at a loss. It moved at {price}, leaving only {left} of every $100.', { price, left: hundred(p, c.T.now) }) : t('Yes, in profit. It moved at {price}, turning every $100 into {much}.', { price, much: hundred(p, c.T.now) }) };
      },
    },
    guess: {
      ask: c => t('All {all} coins wear a sticker like that. How many of 100 coins do you think are at a loss today?', { all: many(c.T.coins(c.T.x), 0) }),
      control: () => ({ do: 'coins' }), scene: c => sceneOf(c, '2016-01-01', c.T.x, [now(c), ...mine(c)]),
      judge(a, c) {
        const n = seen(c), fall = c.T.under(c.T.x), own = c.m.coin === undefined ? null : c.T.close(c.m.coin) > c.T.now;
        if (a.kind !== 'count') return { tag: 'dk', next: 'one', say: t('No need to guess. We can count.') };
        const g = a.n, keep = { g1: g }, shown = { truth: n, look: this.scene(c) };
        if (g === 100) return { tag: 'all', next: 'old', keep: { ...keep, old: true }, say: own === false ? t('Every coin? Yours isn’t, and even the oldest coins would have to be at a loss.') : t('Every coin? That would mean even the oldest coins are at a loss.') };
        if (g >= 75) return { tag: 'far too many', next: 'old', keep: { ...keep, old: true }, say: t('If {g} are at a loss, even old coins from before 2021 must be among them.', { g }) };
        if (g === n) return { tag: 'exact', next: 'again', keep, ...shown, say: t('It really is {n}. Luck, or did you work it out?', { n }) };
        if (g > n + 4) return { tag: 'near the fall', next: 'again', keep, ...shown, say: t('The answer is {n}. You came close, and closer still to the {fall} % fall from the high.', { n, fall: pct(fall) }) };
        if (g >= n - 4) return { tag: 'near', next: 'again', keep, ...shown, say: t('The answer is {n}, just {off} away. Luck, or did you work it out?', { n, off: Math.abs(g - n) }) };
        if (g >= 44) return { tag: 'too few', next: 'lately', keep, say: t('With {g}, even some of the youngest coins would have to be in profit.', { g }) };
        if (g >= 1) return { tag: 'far too few', next: 'lately', keep, say: t('With only {g}, most coins would need a sticker below {price}, including many young ones.', { g, price: usd(c.T.now) }) };
        return { tag: 'none', next: 'lately', keep, say: own ? t('None? Yours already is, and no other coin could wear a sticker above {price}.', { price: usd(c.T.now) }) : t('None? That would mean no coin wears a sticker above {price}.', { price: usd(c.T.now) }) };
      },
    },
    old: {
      ask: () => t('Find a day before 2021 that would leave its coin at a loss today.'),
      control: c => ({ do: 'day', from: from(c, '2012-01-01'), to: from(c, '2020-12-31'), none: true }),
      scene: c => sceneOf(c, '2012-01-01', '2020-12-31', [now(c)], { reach: [c.T.now] }),
      judge(a, c) {
        const top = usd(oldTop(c)), look = (more: Mark[] = []): Scene => sceneOf(c, '2012-01-01', '2020-12-31', [now(c), ...more], { reach: [c.T.now] });
        if (a.kind === 'none') return { tag: 'there is none', next: 'atmost', say: t('There isn’t one. Across all those years, the highest price was {top}.', { top }) };
        if (a.kind !== 'day') return { tag: 'dk', next: 'atmost', say: t('Follow today’s price line. Up to the end of 2020, the price stays below it everywhere.'), look: look() };
        const p = c.T.close(a.day), w = { day: day(c.T, a.day), price: usd(p), much: hundred(p, c.T.now), top };
        return c.tries ? { tag: 'a second one', next: 'atmost', say: t('On {day} the price was {price}, so that coin is in profit again. In all those years, the highest price was {top}.', w), look: look([coin(c, a.day)]) } : { tag: 'a day', next: 'old', say: t('A coin from {day} moved at {price}, so it’s in profit. Every $100 has grown to {much}. Try another.', w) };
      },
    },
    atmost: {
      lead: c => t('Every coin that hasn’t moved since 2020 is in profit, {n} of 100 coins.', { n: old(c) }),
      ask: c => t('Now {rest} are left. How many of the 100 are at a loss, do you think?', { rest: 100 - old(c) }),
      control: c => ({ do: 'coins', locked: { n: old(c), tone: 'profit' } }),
      scene: c => sceneOf(c, '2011-01-01', c.T.x, [now(c), { k: 'days', from: from(c, '2011-01-01'), to: from(c, '2020-12-31'), tone: 'profit', words: t('{n} of 100 coins', { n: old(c) }) }]),
      judge(a, c) {
        const n = seen(c), rest = 100 - old(c), g1 = c.m.g1 ?? 100, next = 'years';
        if (a.kind !== 'count') return { tag: 'dk', next, truth: n, look: this.scene(c), say: t('It’s {n}, meaning {not} of the {rest} that could be at a loss are not.', { n, rest, not: rest - n }) };
        const g = a.n, w = { g, n, g1, rest, off: Math.abs(g - n), not: rest - n, x: rest - g }, shown = { next, truth: n, look: this.scene(c) };
        if (g === n) return { tag: 'exact', ...shown, say: t('It really is {n}. You started at {g1} and reasoned your way here.', w) };
        if (g >= rest - 5) return { tag: 'nearly all that are left', ...shown, say: t('You guessed {g}, nearly every coin left. It’s actually {n}, so {not} coins moved since 2020 and are still in profit.', w) };
        if (g >= n - 4) return { tag: 'near', ...shown, say: t('With {g}, you’re {off} away from {n}. You started at {g1}.', w) };
        return { tag: 'too few', ...shown, say: t('If it were {g}, {x} of those {rest} would be in profit. It’s {n}, so only {not} are.', w) };
      },
    },
    one: {
      ask: c => t('A coin last moved yesterday at {price}. Today a coin costs {today}. Is it in profit or at a loss?', { price: usd(c.T.close(c.T.x - 1)), today: usd(c.T.now) }),
      control: () => ({ do: 'keys', keys: [{ key: 'profit', words: t('In profit') }, { key: 'loss', words: t('At a loss') }] }),
      scene: c => sceneOf(c, '2026-11-20', c.T.x, [now(c), coin(c, c.T.x - 1)]),
      judge(a, c) {
        const w = { price: usd(c.T.close(c.T.x - 1)), today: usd(c.T.now) }, next = 'lately';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('At {price} then and {today} now, it’s at a loss, like every coin from a day with a higher price.', w) };
        return a.key === 'loss' ? { tag: 'at a loss', next, say: t('Yes, at a loss, like every coin that moved when the price was higher than today.') } : { tag: 'the other way round', next, say: t('With {price} on its sticker and {today} now, it’s at a loss, like any coin from a day with a higher price.', w) };
      },
    },
    lately: {
      ask: () => t('Look back and pick the last day the price closed lower than today.'),
      control: c => ({ do: 'day', from: from(c, '2023-01-01'), to: c.T.x - 1 }),
      scene: c => sceneOf(c, '2023-01-01', c.T.x, [now(c)]),
      judge(a, c) {
        const last = c.T.lastUnder(c.T.now), w = { last: day(c.T, last) }, next = 'atleast', look = sceneOf(c, '2023-01-01', c.T.x, [now(c), { k: 'days', from: last + 1, to: c.T.x, tone: 'loss' }, coin(c, last)]);
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('That was {last}. Every close after it stayed above today’s price.', w) };
        const d = { day: day(c.T, a.day), price: usd(c.T.close(a.day)), ...w };
        if (Math.abs(a.day - last) <= 3) return { tag: 'right', next, look, say: t('You found it. The last lower close was on {last}.', w) };
        if (c.T.close(a.day) < c.T.now) return { tag: 'lower, but earlier', next, look, say: t('On {day} it was {price}, which is lower, though the last time was {last}.', d) };
        return c.tries < 2 ? { tag: 'higher', next: 'lately', say: t('On {day} it was {price}. That’s higher, so coins from then are at a loss. Look back from today.', d) } : { tag: 'higher, a third time', next, look, say: t('The price on {day} was {price}, higher again. The last lower close was {last}, and every close since stayed higher.', d) };
      },
    },
    atleast: {
      lead: c => t('Every coin that moved since then is at a loss. That’s {n} of 100 coins already.', { n: young(c) }),
      ask: () => t('Guess again. How many are at a loss altogether?'),
      control: c => ({ do: 'coins', locked: { n: young(c), tone: 'loss' } }),
      scene: c => sceneOf(c, '2023-01-01', c.T.x, [now(c), { k: 'days', from: c.T.lastUnder(c.T.now) + 1, to: c.T.x, tone: 'loss', words: t('{n} of 100 coins', { n: young(c) }) }]),
      judge(a, c) {
        const n = seen(c), y = young(c), w = { n, young: y, few: n - y }, shown = { next: 'years', truth: n, look: this.scene(c) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('It’s {n}, those {young} plus {few} older coins.', w) };
        const g = { g: a.n, ...w }, began = c.m.g1 === undefined ? '' : t('Earlier you guessed {g1}.', { g1: c.m.g1 });
        if (a.n === n) return { tag: 'exact', ...shown, say: join(t('It really is {n}, those {young} plus {few} older coins.', w), began) };
        if (a.n <= y) return { tag: 'only those', ...shown, say: t('Only those {young}? A few older coins join them, making {n}.', w) };
        return a.n <= n + 4 ? { tag: 'near', ...shown, say: join(t('{g} is close. It’s {n}, those {young} and {few} older ones.', g), began) } : { tag: 'too many', ...shown, say: t('You guessed {g}, expecting many old coins. Only {few} more are at a loss, making {n}.', g) };
      },
    },
    again: {
      ask: c => t('Try another day. On {day}, the price was {fall} % below its high. How many of 100 coins were at a loss?', { day: day(c.T, from(c, JULY)), fall: pct(c.T.under(from(c, JULY))) }),
      control: c => ({ do: 'coins', mark: { at: seen(c), words: month(c.T, c.T.x) } }),
      scene: c => sceneOf(c, '2020-01-01', JULY, [{ k: 'flag', day: from(c, JULY), words: `${short(c.T, from(c, JULY))} · ${usd(c.T.close(from(c, JULY)))}` }], { cut: from(c, JULY) }),
      judge(a, c) {
        const n = c.T.seen[from(c, JULY)]!, w = { n }, shown = { next: 'since', truth: n, look: this.scene(c) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('It was {n}. Even though the price had more than halved then too, only about half as many coins were at a loss as in December 2026.', w) };
        if (a.n === n) return { tag: 'exact', ...shown, say: t('Exactly {n}. So you didn’t go by the size of the fall alone. What else on the chart told you?', w) };
        if (Math.abs(a.n - n) <= 7) return { tag: 'near', ...shown, say: t('It was {n}, close again. So you didn’t go by the size of the fall alone. What else on the chart told you?', w) };
        return a.n > n ? { tag: 'too many', ...shown, say: t('Fewer than you guessed, {n}. The price had more than halved then too, yet only about half as many coins were at a loss as in December 2026.', w) } : { tag: 'too few', ...shown, say: t('More than you guessed, {n}, yet still only about half as many coins as in December 2026.', w) };
      },
    },
    since: {
      ask: c => t('A coin is at a loss only if the price was higher on its day. Pick the first day the price rose above that of {day}.', { day: day(c.T, from(c, JULY)) }),
      control: c => ({ do: 'day', from: from(c, '2020-01-01'), to: from(c, JULY) }),
      scene: c => sceneOf(c, '2020-01-01', JULY, [{ k: 'line', price: c.T.close(from(c, JULY)), words: `${short(c.T, from(c, JULY))} · ${usd(c.T.close(from(c, JULY)))}` }], { cut: from(c, JULY) }),
      judge(a, c) {
        const end = from(c, JULY), first = c.T.firstOver(c.T.close(end), 0), base = this.scene(c), look: Scene = { ...base, marks: [...base.marks!, { k: 'days', from: first, to: end, tone: 'loss', words: t('{n} days', { n: end - first }) }] };
        const w = { first: day(c.T, first), n: Math.round((end - first) / 10) * 10 }, next = 'years';
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('It was {first}, only {n} days earlier. In December 2026, the days with a higher price add up to more than three years.', w) };
        const d = { day: day(c.T, a.day), price: usd(c.T.close(a.day)), ...w };
        if (Math.abs(a.day - first) <= 4) return { tag: 'right', next, look, say: t('Yes, {first}. Only coins from those {n} days could be at a loss. In December 2026, the days with a higher price add up to more than three years.', w) };
        if (c.T.close(a.day) > c.T.close(end)) return { tag: 'higher, but later', next, look, say: t('The price on {day} was higher, though {first} came first. Only coins from {n} days could be at a loss. In December 2026, the days with a higher price add up to more than three years.', d) };
        if (a.day === end) return { tag: 'the day itself', next: c.tries < 2 ? 'since' : next, look: c.tries < 2 ? undefined : look, say: c.tries < 2 ? t('You picked the day itself. Look back for the first day with a higher price.') : t('It was {first}, only {n} days earlier. In December 2026, the days with a higher price add up to more than three years.', w) };
        return c.tries < 2 ? { tag: 'lower', next: 'since', say: t('On {day} the price was {price}, which is lower. Move forward in time.', d) } : { tag: 'lower, a third time', next, look, say: t('The price on {day} was {price}, lower again. It was {first}, only {n} days earlier. In December 2026, the days with a higher price add up to more than three years.', d) };
      },
    },
    years: {
      ask: c => t('Today, {n} of 100 coins are at a loss. Paint the years when they last moved.', { n: seen(c) }),
      control: c => ({ do: 'years', years: YEARS, live: ids => whole(c, [now(c), ...ids.map((id): Mark => { const [a, b] = yearDays(c, Number(id)); return { k: 'days', from: a, to: b, tone: 'loss' }; })]) }),
      scene: c => whole(c, [now(c)]),
      judge(a, c) {
        const look = whole(c, dots(c));
        if (a.kind !== 'set') return { tag: 'dk', next: 'mid', look, say: t('Here they are. Coins at a loss are purple, and coins in profit are teal. 2021 is purple, while two younger years are teal.') };
        const ys = a.ids.map(Number).sort(), early = ys.filter(y => y < 2021), between = ys.filter(y => y === 2022 || y === 2023), missing = LOST.filter(y => !ys.includes(y)), late = missing.filter(y => y > 2021);
        if (early.length) { const y = early[early.length - 1]!; return { tag: 'a year before 2021', next: between.length ? 'mid' : edge(c), look, say: t('No coin from {year} can be at a loss. The highest price that year was {top}.', { year: y, top: usd(c.T.topOf(y)) }) }; }
        if (between.length) return { tag: '2022 or 2023', next: 'mid', look, say: between.length > 1 ? t('You included {years}. They’re younger than 2021, so that feels natural.', { years: list(between.map(String)) }) : t('You included {year}. It’s younger than 2021, so that feels natural.', { year: between[0]! }) };
        if (late.length) { const y = late[0]!, [f, z] = yearDays(c, y), n = Math.min(z, c.T.x - 1) - f + 1, over = c.T.over(f, Math.min(z, c.T.x - 1), c.T.now); return { tag: 'a late year left out', next: edge(c), look, say: over === n ? t('You left out {year}, though the price closed higher than today on every one of its days.', { year: y }) : t('You left out {year}, though the price closed higher than today on {over} of its {n} days.', { year: y, over, n }) }; }
        if (missing.length) return { tag: '2021 left out', next: edge(c), look, say: t('2024, 2025 and 2026 are right, yet the purple begins earlier.') };
        return { tag: 'exactly those', next: edge(c), look, say: t('Those are the ones. You skipped 2022 and 2023, though they’re younger than 2021.') };
      },
    },
    mid: {
      ask: () => t('Check 2022 and 2023. On how many of 100 days did the price close above today’s?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 days', { n }) }),
      scene: c => sceneOf(c, '2022-01-01', '2023-12-31', [now(c)]),
      judge(a, c) {
        const [f, z] = [from(c, '2022-01-01'), from(c, '2023-12-31')], n = Math.round(100 * c.T.over(f, z, c.T.now) / (z - f + 1)), next = edge(c);
        const look = sceneOf(c, '2022-01-01', '2023-12-31', [now(c), { k: 'paint', tone: i => i < f || i > z ? null : c.T.close(i) > c.T.now ? 'loss' : 'profit' }]), shown = { next, look, truth: n };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('The price closed above the line on only {n} of 100 days. Coins from all the rest are in profit.', { n }) };
        if (a.n <= n + 6) return { tag: 'about right', ...shown, say: t('Only {n} of 100, so nearly every coin from those two years is in profit.', { n }) };
        return a.n <= 40 ? { tag: 'too many', ...shown, say: t('Even fewer, {n} of 100. Nearly every coin from those two years is in profit.', { n }) } : { tag: 'far too many', ...shown, say: t('Far fewer, {n} of 100. The price mostly stayed between $16,000 and $31,000, leaving those coins in profit.', { n }) };
      },
    },
    oldest: {
      ask: () => t('Find the oldest coin at a loss today and pick its day.'),
      control: c => ({ do: 'day', from: from(c, '2020-07-01'), to: c.T.x - 1 }),
      scene: c => sceneOf(c, '2020-07-01', c.T.x, [now(c)]),
      judge(a, c) {
        const first = c.T.firstOver(c.T.now), look = sceneOf(c, '2020-07-01', c.T.x, [now(c), { k: 'hundred', day: c.T.x }, coin(c, first)]), next = 'high', w = { first: day(c.T, first) };
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('It moved on {first}, the first day the price stood above today’s. It’s older than any coin from 2022, yet at a loss. A coin’s age doesn’t decide, only the price on its day.', w) };
        const p = c.T.close(a.day), d = { day: day(c.T, a.day), price: usd(p), ...w };
        if (p > c.T.now && a.day <= first + 35) return { tag: 'right', next, look: { ...look, marks: [...look.marks!.slice(0, 2), coin(c, a.day)] }, say: t('A coin from {day}, at {price}, is older than any coin from 2022 or 2023, yet at a loss. What matters isn’t how old it is, but the price on its day.', d) };
        if (c.tries < 1 || (c.tries < 2 && p <= c.T.now)) return p > c.T.now ? { tag: 'at a loss, but younger', next: 'oldest', say: t('A coin from {day} is at a loss, though older ones are too.', d) } : c.tries ? { tag: 'in profit again', next: 'oldest', say: t('On {day} it was {price}, so that coin is in profit too. Look for where the price first rises above today’s line.', d) } : { tag: 'in profit', next: 'oldest', say: t('A coin from {day} moved at {price}, so it’s in profit.', d) };
        return { tag: p > c.T.now ? 'at-a-loss-but-younger-again' : 'in-profit-a-third-time', next, look, say: join(p > c.T.now ? t('That coin is at a loss too, yet still not the oldest.') : t('On {day} it’s in profit again.', d), t('The oldest coin at a loss moved on {first}, the first day the price stood above today’s. It’s older than any coin from 2022. Age can’t tell you, only the price of its day.', w)) };
      },
    },
    youngest: {
      ask: () => t('Find the youngest coin in profit today and pick its day.'),
      control: c => ({ do: 'day', from: from(c, '2021-01-01'), to: c.T.x - 1 }),
      scene: c => sceneOf(c, '2021-01-01', c.T.x, [now(c)]),
      judge(a, c) {
        const last = c.T.lastUnder(c.T.now), look = sceneOf(c, '2021-01-01', c.T.x, [now(c), { k: 'hundred', day: c.T.x }, coin(c, last)]), next = 'high', w = { last: day(c.T, last), n: young(c) };
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('It moved on {last}. Every coin that moved later is at a loss, {n} of 100 coins. Whether a coin is young or old doesn’t decide. The price on its day does.', w) };
        const p = c.T.close(a.day), d = { day: day(c.T, a.day), price: usd(p), ...w };
        if (p < c.T.now && a.day >= last - 65) return { tag: 'right', next, look: { ...look, marks: [...look.marks!.slice(0, 2), coin(c, a.day)] }, say: t('A coin from {day}, at {price}, is younger than any coin from 2021, yet in profit. Every coin that moved after {last} is at a loss, {n} of 100 coins.', { ...d }) };
        if (c.tries < 1 || (c.tries < 2 && p >= c.T.now)) return p < c.T.now ? { tag: 'in profit, but older', next: 'youngest', say: t('A coin from {day} is in profit, though younger ones are too.', d) } : c.tries ? { tag: 'at a loss again', next: 'youngest', say: t('On {day} it was {price}, so that coin is at a loss too. Look for where the price last dips below today’s line.', d) } : { tag: 'at a loss', next: 'youngest', say: t('A coin from {day} moved at {price}, so it’s at a loss.', d) };
        return { tag: p < c.T.now ? 'in-profit-but-older-again' : 'at-a-loss-a-third-time', next, look, say: join(p < c.T.now ? t('That coin is in profit too, yet still not the youngest.') : t('On {day} it’s at a loss again.', d), t('The youngest coin in profit is from {last}. Everything that moved later is at a loss, {n} of 100 coins. A coin’s sticker price decides, not how old it is.', w)) };
      },
    },
    high: {
      ask: c => t('Take the opposite day, {day}, a new high at {price}. How many of 100 coins were at a loss?', { day: day(c.T, from(c, HIGH)), price: usd(c.T.close(from(c, HIGH))) }),
      control: () => ({ do: 'coins' }),
      scene: c => sceneOf(c, '2013-01-01', HIGH, [{ k: 'flag', day: from(c, HIGH), words: `${short(c.T, from(c, HIGH))} · ${usd(c.T.close(from(c, HIGH)))}` }], { cut: from(c, HIGH) }),
      judge(a, c) {
        if (a.kind !== 'count') return { tag: 'dk', next: 'none', say: t('Let’s look for a single one.') };
        const at = from(c, HIGH), look = sceneOf(c, '2013-01-01', HIGH, [{ k: 'line', price: c.T.close(at), words: `${short(c.T, at)} · ${usd(c.T.close(at))}` }, { k: 'hundred', day: at }], { cut: at });
        if (a.n <= 2) return { tag: 'right', next: 'words', truth: 0, look, say: t('Not even 1. At a new high, almost every coin is in profit, since the price never closed higher before. It couldn’t be any other way, so it’s no news.') };
        return { tag: 'too many', next: 'none', say: t('For {g} to be at a loss, there must be a day with a higher price.', { g: a.n }) };
      },
    },
    none: {
      ask: c => t('Pick a day before {day} when the price was above {price}.', { day: day(c.T, from(c, HIGH)), price: usd(c.T.close(from(c, HIGH))) }),
      control: c => ({ do: 'day', from: from(c, '2013-01-01'), to: from(c, HIGH), none: true }),
      scene: c => sceneOf(c, '2013-01-01', HIGH, [{ k: 'line', price: c.T.close(from(c, HIGH)), words: `${short(c.T, from(c, HIGH))} · ${usd(c.T.close(from(c, HIGH)))}` }], { cut: from(c, HIGH) }),
      judge(a, c) {
        const at = from(c, HIGH), base = this.scene(c), look: Scene = { ...base, marks: [...base.marks!, { k: 'hundred', day: at }] };
        if (a.kind === 'day' && !c.tries) return a.day === at ? { tag: 'the day itself', next: 'none', say: t('You picked the day itself. Look earlier.') } : { tag: 'a day', next: 'none', say: t('On {day} the price was {price}. That’s lower, so coins from then are in profit.', { day: day(c.T, a.day), price: usd(c.T.close(a.day)) }) };
        return { tag: a.kind === 'none' ? 'there-is-none' : a.kind === 'dk' ? 'dk' : 'a-second-one', next: 'words', truth: 0, look, say: join(a.kind === 'day' && a.day !== at && t('The price on {day} was {price}, lower again.', { day: day(c.T, a.day), price: usd(c.T.close(a.day)) }), t('There is no such day, since the price had never closed higher before. Not even 1 of 100 coins was at a loss. On a new high it couldn’t be any other way, so it’s no news.')) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { text: t('The price') }, { id: 'crashed', text: t('has crashed.'), far: 'no', say: t('That part is true, at {fall} % below the high.', { fall: pct(c.T.under(c.T.x)) }) },
        { id: 'almost', text: t('Almost'), far: 'yes', say: t('More than half isn’t almost all, and here it’s {n} of 100.', { n: seen(c) }) },
        { id: 'everyone', text: t('everyone'), far: 'yes', say: t('We’re counting coins here, not people. One person can have ten thousand, another a hundredth of one.') },
        { id: 'must', text: t('must'), far: 'yes', say: t('A fall doesn’t force that. In July 2021, at {fall} % below its high, {n} of 100 coins were at a loss.', { fall: pct(c.T.under(from(c, JULY))), n: c.T.seen[from(c, JULY)]! }) },
        { text: t('be') }, { id: 'loss', text: t('at a loss.'), far: 'fine', say: t('A subtle point. A sticker shows the price when a coin last moved, not what its owner paid. Chapter {n} returns to it.', { n: place('fewer') }) },
      ] }),
      scene: c => whole(c, dots(c)), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => c.m.g1 === undefined ? t('{n} of 100, and you know which coins they are.', { n: seen(c) }) : c.m.g1 === seen(c) ? t('You had {n} from the start. Now you know which coins they are.', { n: seen(c) }) : t('You started at {g1} of 100. It’s {n}, and you know which coins they are.', { g1: c.m.g1, n: seen(c) }),
  own: c => t('The price has crashed. {n} of 100 coins last moved when the price was higher.', { n: seen(c) }),
  names: c => t('Many call that {n} % “supply in loss” and the other {rest} % “supply in profit”.', { n: seen(c), rest: 100 - seen(c) }),
  on: c => t('{n} of 100 comes to {coins} coins. Never before were so many coins at a loss at a low. Does that make this the worst crash of all?', { n: seen(c), coins: many(c.T.lost(c.T.x)) }),
};
