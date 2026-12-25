import { t } from '../../../i18n.ts';
import { at, flag, price, sceneOf } from '../scenes.ts';
import { about, day, join, near, pct, short, times, usd } from '../say.ts';
import { AHEAD, type Truth } from '../truth.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "It can't go below what it costs to make one." The number of new coins is set, so every machine that stops makes a coin cheaper for the others; who follows whom on the way down and on the way up; and a line of cost that the learner lays through a fall. */
export const BAN = '2021-05-13', GONE = '2021-07-02', AUGUST = '2021-08-31', HIGH = '2017-12-16', OFF = '2018-10-30', LOW = '2018-12-15', UP = ['2020-10-23', '2021-04-13'] as const, PAY = ['2021-11-08', '2022-11-21'] as const, TOP = '2025-10-06', BUSY = '2024-04-20';
/** Ten made-up machines: all alike; and ten of which a coin costs each a little more than the one before. */
export const ALIKE = Array.from({ length: 10 }, () => 60_000), UNLIKE = Array.from({ length: 10 }, (_, i) => 20_000 + 8_000 * i), HALF = 50_000;
/** The price at which two of them lose money; and what a coin is said to cost where the learner's own line says too little to go on with. */
const TWO = 80_000, SAY = 80_000;

/** How many of ten still run at a price: the dearest stop, one after the other, until a coin costs none of the others more than it brings. */
export const running = (costs: readonly number[], p: number): number => { let n = costs.length; while (n && costs[n - 1]! * n / costs.length > p) n--; return n; };
const miners = (c: Ctx, costs: readonly number[], off: number, price?: number): Scene => ({ ...sceneOf(c, TOP, c.T.x, c.T.x, []), miners: { costs, off, ...(price === undefined ? { goal: costs[0]! / 2 } : { price }) } });

/** The computing power under the price, in per cent of what it was on a day. */
const power = (c: Ctx, from: string, hi: number, ticks: readonly number[], more: Partial<Extract<Mark, { k: 'gauge' }>> = {}): Mark => ({ k: 'gauge', id: `power/${from}`, words: t('computing power, {day} = 100', { day: short(c.T, at(c, from)) }), of: c.T.powerSince(at(c, from)), lo: 0, hi, ticks, says: v => String(v), reads: v => t('power at {n}', { n: Math.round(v) }), ...more });
const grown = (c: Ctx, from: string, to: number): number => c.T.powerSince(at(c, from))[to]! / 100;
const ban = (c: Ctx, cut: string, made: boolean): Scene => sceneOf(c, '2021-03-01', '2021-09-10', cut, [flag(c, BAN), power(c, BAN, 125, [0, 50, 100], { points: [at(c, BAN), at(c, GONE)], ...(made ? { id: 'power/coins', second: { of: c.T.madeSince(at(c, BAN)), words: t('new coins, by the month'), reads: v => t('new coins at {n}', { n: Math.round(v) }) } } : {}) })]);
const winter = (c: Ctx, cut: string, marks: readonly Mark[], points: readonly string[]): Scene => sceneOf(c, '2018-06-01', '2019-02-28', cut, [...marks, power(c, HIGH, 450, [0, 200, 400], { points: points.map(d => at(c, d)) })], { reach: [2_500, 9_500] });

/** What a coin cost on the high of 2025 by the learner's line, and where that line goes: with the work there was in a coin on every day since. */
const cost = (c: Ctx, p: number): Float64Array => { const { T } = c, from = at(c, TOP), { work } = T, base = work[from]!; return Float64Array.from({ length: T.x + 1 }, (_, i) => i < from ? NaN : p * work[i]! / base); };
/** The first day on which the price closed under it. */
const under = (c: Ctx, p: number): number | null => { const line = cost(c, p); for (let i = at(c, TOP); i <= c.T.x; i++) if (c.T.close(i) < line[i]!) return i; return null; };
const laid = (c: Ctx, p: number, marks: readonly Mark[] = []): Scene => sceneOf(c, '2025-08-01', c.T.x, c.T.x, [{ k: 'curve', id: 'cost', of: cost(c, p), from: at(c, TOP), to: c.T.x, tone: 'accent', words: t('the cost, by your line') }, flag(c, TOP), ...marks], { reach: [18_000] });
/** What a coin costs by that line on the course's day, where it lies well over the price; or else a number for everybody. */
const today = (c: Ctx): { readonly cost: number; readonly own: boolean } => { const p = c.m.costs === undefined ? 0 : cost(c, c.m.costs)[c.T.x]!; return p > 1.2 * c.T.now ? { cost: p, own: true } : { cost: SAY, own: false }; };
/** The price as it stays, and the cost on its way to where the learner puts it, over a year of empty paper; `told`: as it goes once it has got there. */
const settle = (c: Ctx, end: number, told = false): Scene => {
  const { T } = c, from = today(c).cost, to = T.x + AHEAD, run = (f: (share: number) => number): Float64Array => Float64Array.from({ length: to + 1 }, (_, i) => i < T.x ? NaN : f((i - T.x) / AHEAD));
  return sceneOf(c, '2026-06-01', to, T.x, [{ k: 'curve', id: 'price', of: run(() => T.now), from: T.x, to, dashed: true, words: t('the price stays') }, { k: 'curve', id: 'end', of: run(s => from * (end / from) ** (told ? Math.min(1, 1.6 * s) : s)), from: T.x, to, tone: 'accent', words: t('the cost') }, flag(c, T.x)], { reach: [18_000, 170_000] });
};

export const chapter: Chapter = {
  id: 'cost', belief: () => t('It can’t go below what it costs to make one.'), first: 'half',
  about: () => t('Does what miners spend hold up the price, or do miners follow the price?'),
  needs: { chain: ['circulating_supply', 'hashrate', 'hash_price', 'fees_usd', 'coinbase_usd'] },
  questions: {
    half: {
      lead: c => t('Computers race to add the next block and earn new coins. In May 2021, China began banning those machines, and by {day}, half of all computing power was gone.', { day: near(c.T, at(c, GONE)) }),
      ask: c => t('Before the ban, {n} new coins arrived each day. In August, a third of the computing power was still missing. How many came a day then?', { n: c.T.madeDaily(at(c, BAN)) }),
      control: () => ({ do: 'bar', min: 0, max: 60, says: n => t('{n} new coins a day', { n: (25 * n).toLocaleString('en-US') }) }), scene: c => ban(c, GONE, false),
      judge(a, c) {
        const n = c.T.madeDaily(at(c, AUGUST), 31), w = { n: n.toLocaleString('en-US') }, shown = { next: 'alike', truth: Math.round(n / 25), look: ban(c, '2021-09-10', true) }, rule = t('Fewer coins came for a few weeks, until the race got easier. About every two weeks, the race is adjusted so new coins keep arriving at the same pace.');
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: join(t('The answer is {n} a day, no fewer than before the ban.', w), rule) }; const v = 25 * a.n;
        if (v < 500) return { tag: 'far fewer', ...shown, say: join(t('Much higher than that, {n} a day, as if nobody had left.', w), rule) }; if (v < 850) return { tag: 'as the power', ...shown, say: join(t('A factory that loses a third of its machines makes less, yet new coins don’t work that way. There were {n} a day.', w), rule) };
        return v <= 1_100 ? { tag: 'near', ...shown, say: join(t('That’s the idea, {n} a day. The machines left, yet the coins kept appearing.', w), rule) } : { tag: 'more', ...shown, say: join(t('Not quite so high, {n} a day, even though that’s a little more than before.', w), rule) };
      },
    },
    alike: {
      lead: c => c.tries ? '' : t('Whether many machines run or few, the number of new coins is set. Here are ten made-up machines sharing them equally. Each spends {cost} on electricity for a coin.', { cost: usd(ALIKE[0]!) }),
      ask: () => t('Drag the bar to switch off machines until a coin costs the rest only half as much.'),
      control: () => ({ do: 'bar', min: 0, max: 9, start: 0, says: n => t('{n} switched off', { n }), live: (n, c) => miners(c, ALIKE, n) }), scene: c => miners(c, ALIKE, 0),
      judge(a, c) {
        const next = 'who', look = miners(c, ALIKE, 5); if (a.kind !== 'count') return { tag: 'dk', next, look, say: t('You need to stop five of them. The remaining five then share all the coins, giving each twice as many for the same power bill.') };
        const w = { n: a.n, m: 10 - a.n, cost: usd(ALIKE[0]! * (10 - a.n) / 10) }; if (a.n === 5) return { tag: 'exact', next, look, say: t('That’s it, five. Those five still running now share all the coins, so each gets twice as many while its power bill stays the same.') };
        if (c.tries >= 2) return { tag: 'third miss', next, look, say: t('Stopping five does it. Once half the machines are off, the rest share all the coins, so each gets twice as many for its power bill.') };
        return a.n < 5 ? { tag: 'too few', next: 'alike', say: t('A coin still costs {cost} when {m} are running. Try switching off more.', w) } : { tag: 'too many', next: 'alike', say: t('Switch {n} off, and the cost of a coin drops to {cost}. That’s less than half, so keep more running.', w) };
      },
    },
    who: {
      lead: () => t('Not all real machines are the same, and electricity costs vary from place to place. Here, a coin costs each owner a little more than the one before.'),
      ask: c => t('When the price drops to {p}, a coin costs more than it brings for two of these owners. What will those two do?', { p: usd(TWO) }),
      control: () => ({ do: 'keys', keys: [{ key: 'keep', words: t('Keep their coins until the price is back') }, { key: 'off', words: t('Switch their machines off') }, { key: 'on', words: t('Go on at a loss') }] }), scene: c => miners(c, UNLIKE, 0, TWO),
      judge(a) {
        const next = 'ten'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('At least one of those machines will stop before long. Every time a machine stops, making a coin gets a little cheaper for the rest.') };
        if (a.key === 'keep') return { tag: 'keep the coins', next, say: t('Some owners do keep their coins while their savings last. Even so, the power bill arrives every month and must be paid in dollars, so in the end some have to stop.') };
        return a.key === 'off' ? { tag: 'switch off', next, say: t('When machines stop, fewer of them share the same coins, so every machine left gets more. You’ve just seen what that does to the cost.') } : { tag: 'go on', next, say: t('Many owners keep running for a while, hoping for a higher price. Whoever runs out of money first has to stop, making a coin cheaper for the rest.') };
      },
    },
    ten: {
      lead: () => t('Now the price drops all the way to {p}. Looking at the bars, only four of the ten machines can make a coin for less.', { p: usd(HALF) }),
      ask: () => t('Once things settle, how many of the ten will still be running?'),
      control: () => ({ do: 'bar', min: 0, max: 10, says: n => t('{n} still running', { n }) }), scene: c => miners(c, UNLIKE, 0, HALF),
      judge(a, c) {
        const n = running(UNLIKE, HALF), w = { most: usd(UNLIKE[n - 1]! * n / 10), more: usd(UNLIKE[n]! * (n + 1) / 10) }, shown = { next: 'after', truth: n, look: miners(c, UNLIKE, 10 - n, HALF) }, why = t('Each machine that stops brings the cost down for the rest. After three switch off, even the most expensive machine left makes a coin for {most}.', w);
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: join(t('There will be seven.'), why) }; if (a.n === n) return { tag: 'right', ...shown, say: join(t('It really is seven.'), why) };
        if (a.n > n) return { tag: 'too many', ...shown, say: t('Not that many, only seven. If eight kept running, a coin would cost the most expensive machine {more}. With seven, its cost drops to {most}, just below the price.', w) };
        return a.n === 4 ? { tag: 'the four', ...shown, say: join(t('That’s how the bars look at the start, yet they don’t stay there. In the end, seven keep running.'), why) } : { tag: 'too few', ...shown, say: join(t('More than you guessed, seven.'), why) };
      },
    },
    after: {
      lead: c => t('Now let’s leave those ten made-up machines behind. In the real world, the price hit a high on {day}, then spent a year falling.', { day: day(c.T, at(c, HIGH)) }),
      ask: () => t('Within the time shown here, on which day did all machines together reach their highest computing power? Pick that day on the chart.'),
      control: c => ({ do: 'day', from: at(c, '2017-06-01'), to: at(c, '2019-03-31') }), scene: c => sceneOf(c, '2017-06-01', '2019-03-31', '2019-03-31', [flag(c, HIGH)]),
      judge(a, c) {
        const high = at(c, HIGH), top = c.T.powerTop, w = { day: day(c.T, top), n: top - high, f: pct(1 - c.T.close(top) / c.T.close(high)), k: times(grown(c, HIGH, top)) }, shown = { next: 'off', look: sceneOf(c, '2017-06-01', '2019-03-31', '2019-03-31', [flag(c, HIGH), flag(c, top, undefined, 'accent'), power(c, HIGH, 450, [0, 200, 400], { points: [high, top] })]) };
        if (a.kind !== 'day') return { tag: 'dk', ...shown, say: t('The high for computing power came on {day}, {n} days after the price high. New machines kept joining all that time, even as the price dropped {f} %.', w) };
        if (a.day <= high + 14) return { tag: 'with the price', ...shown, say: t('Computing power reached its high much later, on {day}. By then, it was {k} times what it had been at the price high, even with the price {f} % lower.', w) };
        if (Math.abs(a.day - top) <= 45) return { tag: 'near', ...shown, say: t('Right around then, on {day}. Machines kept coming in for {n} days after the price high, even while the price fell by {f} %.', w) };
        return a.day < top ? { tag: 'too early', ...shown, say: t('Later than that, on {day}. By then, {n} days had passed since the price high, and the price had already lost {f} %.', w) } : { tag: 'too late', ...shown, say: t('Earlier than that, on {day}. Even so, {n} days went by after the price high with more machines still coming on.', w) };
      },
    },
    off: {
      lead: c => t('Four weeks later, on {day}, more machines were switching off than coming on for the first time in two years. At {p}, the price no longer covered everybody’s power bill.', { day: day(c.T, at(c, OFF)), p: price(c, OFF) }),
      ask: () => t('What was the lowest close still ahead that winter? Find its price on the chart.'),
      control: () => ({ do: 'price', lo: 1_500, hi: 9_000 }), scene: c => winter(c, OFF, [flag(c, OFF)], [OFF]),
      judge(a, c) {
        const p = c.T.close(at(c, OFF)), low = c.T.close(at(c, LOW)), w = { p: usd(p), low: usd(low), f: pct(1 - low / p), n: at(c, LOW) - at(c, OFF) }, shown = { next: 'up', look: winter(c, '2019-02-28', [flag(c, OFF), flag(c, LOW, undefined, 'accent')], [OFF, LOW]) };
        if (a.kind !== 'price') return { tag: 'dk', ...shown, say: t('The price fell to {low}, another {f} % lower, in just {n} days. Machines were switching off the whole time, yet that didn’t hold the price up.', w) };
        if (a.price >= 0.9 * p) return { tag: 'it holds', ...shown, say: t('If cost were a floor, the price would have stopped near {p}, where owners first started switching off. Instead, it went down to {low}, losing another {f} %.', w) };
        if (Math.abs(Math.log(a.price / low)) <= Math.log(1.25)) return { tag: 'near', ...shown, say: t('Close to it, {low}. Even after owners first started switching off, the price lost another {f} % in just {n} days.', w) };
        return a.price > low ? { tag: 'not far enough', ...shown, say: t('Even lower, down to {low}. A coin already cost many owners more than it brought, yet the price still fell another {f} % to get there.', w) } : { tag: 'too far', ...shown, say: t('Not quite so far, the low was {low}. Even so, that was another {f} % below the price where owners first started switching off.', w) };
      },
    },
    up: {
      lead: c => t('That was on the way down. Now take a rise. Between {a} and {b}, the price climbed nearly fivefold.', { a: day(c.T, at(c, UP[0])), b: day(c.T, at(c, UP[1])) }),
      ask: () => t('By the end of that rise, how many times as much computing power was running as at the start?'),
      control: () => ({ do: 'bar', min: 5, max: 60, says: n => t('{n} times as much', { n: times(n / 10) }) }), scene: c => sceneOf(c, '2020-09-01', UP[1], UP[1], [flag(c, UP[0]), flag(c, UP[1])]),
      judge(a, c) {
        const n = grown(c, UP[0], at(c, UP[1])), w = { n: times(n) }, shown = { next: 'fees', truth: Math.round(10 * n), look: sceneOf(c, '2020-09-01', UP[1], UP[1], [flag(c, UP[0]), flag(c, UP[1]), power(c, UP[0], 150, [0, 50, 100], { points: UP.map(d => at(c, d)) })]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Computing power grew to {n} times as much. Machines came long after the price rose, so higher cost couldn’t have pushed it up.', w) }; const v = a.n / 10;
        if (Math.abs(v - n) <= 0.3) return { tag: 'near', ...shown, say: t('That’s about it, {n} times. Rising or falling, the price moves first and the machines follow behind.', w) };
        return v > n ? { tag: 'too much', ...shown, say: t('Not that high, only {n} times. If cost were what pushed the price up, the machines would have had to arrive first.', w) } : { tag: 'less', ...shown, say: t('There was growth, to {n} times as much computing power. Next to a price that climbed nearly fivefold, though, the machines were far behind.', w) };
      },
    },
    fees: {
      lead: () => t('Why do the machines follow the price at all? Miners run them to add blocks, and for that they get new coins plus the fees people pay to send coins.'),
      ask: c => t('In the month up to {day}, how many dollars out of every $100 miners earned came from fees?', { day: day(c.T, c.T.x) }),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('${n} of $100', { n }) }), scene: c => sceneOf(c, '2016-01-01', c.T.x, c.T.x, []),
      judge(a, c) {
        const n = Math.round(c.T.fees[c.T.x]!), w = { n, m: 100 - n, day: day(c.T, at(c, BUSY)), k: Math.round(c.T.feesOn(at(c, BUSY))) }, shown = { next: 'pay', truth: n, look: sceneOf(c, '2016-01-01', c.T.x, c.T.x, [{ k: 'gauge', id: 'fees', words: t('fees in every $100 of pay, by the month'), of: c.T.fees, lo: 0, hi: 32, ticks: [0, 10, 20, 30], says: v => `$${v}`, reads: v => t('fees: ${n} of $100', { n: Math.round(v) }), points: [c.T.x] }]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Fees made up around ${n}, while the other ${m} came from new coins. So whenever the price drops, miners earn less that very same day.', w) };
        return a.n <= n + 4 ? { tag: 'near', ...shown, say: t('Hardly any, around ${n}. Almost all of what miners earn is new coins, and the price of the day decides what those coins are worth.', w) } : { tag: 'too much', ...shown, say: t('Less than that, about ${n}. Fees do spike on some days, reaching ${k} on {day}. Most of the time, though, new coins make up almost all of miners’ pay, so it falls with the price.', w) };
      },
    },
    pay: {
      lead: c => t('Picture a machine earning $100 a day in the week leading up to {a}. A year later, on {b}, the price stood {f} % lower.', { a: day(c.T, at(c, PAY[0])), b: day(c.T, at(c, PAY[1])), f: pct(1 - c.T.close(at(c, PAY[1])) / c.T.close(at(c, PAY[0]))) }),
      ask: () => t('How much was that same machine earning a day by then?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('${n} a day', { n }) }), scene: c => sceneOf(c, '2021-09-01', PAY[1], PAY[1], [flag(c, PAY[0]), flag(c, PAY[1])]),
      judge(a, c) {
        const [i, k] = PAY.map(d => at(c, d)) as [number, number], { paid } = c.T, base = paid[i]!, n = Math.round(100 * paid[k]! / base), alone = Math.round(100 * c.T.close(k) / c.T.close(i)), w = { n, alone, k: times(c.T.power[k]! / c.T.power[i]!) };
        const shown = { next: 'line', truth: n, look: sceneOf(c, '2021-09-01', PAY[1], PAY[1], [flag(c, PAY[0]), flag(c, PAY[1]), { k: 'gauge', id: 'paid', words: t('what the machine earns, {day} = $100', { day: short(c.T, i) }), of: paid.map(v => 100 * v / base), lo: 0, hi: 120, ticks: [0, 50, 100], says: v => `$${v}`, reads: v => t('${n} a day', { n: Math.round(v) }), points: [i, k] }]) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('That machine was down to ${n} a day. Any owner with a higher power bill lost money every day, yet the price still went there.', w) };
        if (Math.abs(a.n - n) <= 3) return { tag: 'near', ...shown, say: t('That’s about right. Earnings fell to ${n}, mostly from the price drop. The rest went to new machines, with {k} times the computing power sharing the same coins.', w) };
        if (a.n > n && a.n <= alone + 5) return { tag: 'as the price', ...shown, say: t('The price drop alone would have left ${alone}. With {k} times the computing power sharing the same coins, though, earnings fell to ${n}.', w) };
        return a.n > n ? { tag: 'too much', ...shown, say: t('Lower than that, ${n}. The price had fallen, and {k} times the computing power was now sharing the same coins.', w) } : { tag: 'too little', ...shown, say: t('More than that, ${n} a day. Even so, that’s hard to live on when the power bill stays just as high.', w) };
      },
    },
    line: {
      lead: () => t('What does a real coin cost to make? Nobody knows, since every owner pays a different bill. The chain does show how much computing goes into one, and your line moves with that.'),
      ask: c => t('A coin was worth {p} on {day}. What would you guess it cost to make one then? Drag the line.', { day: day(c.T, at(c, TOP)), p: price(c, TOP) }),
      control: c => ({ do: 'price', lo: 15_000, hi: c.T.close(at(c, TOP)), start: c.T.close(at(c, TOP)), on: at(c, TOP), says: p => about(p), live: (p, q) => laid(q, p) }), scene: c => laid(c, c.T.close(at(c, TOP))),
      judge(a, c) {
        const { T } = c, top = T.close(at(c, TOP)), p = a.kind === 'price' ? a.price : top / 2, i = under(c, p), further = i === null ? 0 : 1 - T.now / T.close(i), w = { cost: about(p), day: i === null ? '' : day(T, i), p: i === null ? '' : usd(T.close(i)), f: pct(further), left: Math.round(100 * (1 - p / top)), today: day(T, T.x) };
        const shown = { next: 'floor', keep: { costs: p }, look: laid(c, p, i === null ? [flag(c, T.x)] : [flag(c, i, undefined, 'accent'), flag(c, T.x)]) };
        if (a.kind !== 'price') return { tag: 'dk', ...shown, say: t('That’s the honest answer. Let’s try half of the price, {cost}. With that line, the price dropped below the cost on {day} and lost another {f} % from there.', w) };
        if (i === null) return { tag: 'never', ...shown, say: t('Your line sits so low that the price never reached it. At the high, though, ${left} of every $100 would have been left over, which would have brought in new machines until little remained.', w) };
        return further >= 0.1 ? { tag: 'fell through', ...shown, say: t('Where you placed your line, the price slipped below the cost on {day}, at {p}. Nothing held it up, and it went on to lose another {f} %.', w) } : { tag: 'just reached', ...shown, say: t('With your line, the price only reached the cost in the last days before {today}. Back at the high, ${left} of every $100 would have been left over.', w) };
      },
    },
    floor: {
      lead: c => { const q = today(c), w = { cost: about(q.cost), day: day(c.T, c.T.x), p: usd(c.T.now) }; return q.own ? t('On {day}, your line puts the cost at {cost}, while the price is {p}. Imagine the price stays there for good.', w) : t('One last question. Suppose making a coin costs {cost} on {day}, and the price stays at {p} for good.', w); },
      ask: () => t('What will the cost be a year later? Drag the end of its line.'),
      control: c => ({ do: 'price', lo: 18_000, hi: 160_000, start: today(c).cost, on: c.T.x + AHEAD, says: p => about(p), live: (p, q) => settle(q, p) }), scene: c => settle(c, today(c).cost),
      judge(a, c) {
        const p = c.T.now, q = today(c).cost, next = 'words', look = settle(c, p, true), w = { p: about(p), x: a.kind === 'price' ? about(Math.abs(a.price - p)) : '' };
        if (a.kind !== 'price') return { tag: 'dk', next, look, say: t('The cost drops to about {p}. While a coin costs more, machines stop. If a coin cost much less, new ones would come. So the cost settles where the price is.', w) }; const e = a.price;
        if (e > 1.12 * q) return { tag: 'more', next, look, say: t('For the cost to rise, more machines would have to join, and nobody switches on one that loses money. Instead they stop, one by one, until a coin costs about {p}.', w) };
        if (e >= 0.88 * q) return { tag: 'unchanged', next, look, say: t('Leaving the cost there would mean losing {x} on every coin, day after day. Long before the year is over, machines stop until a coin costs about {p}.', w) };
        if (e > 1.12 * p) return { tag: 'in between', next, look, say: t('On its way down, the cost passes through there. Still, {x} would be lost on every coin, so more machines stop until a coin costs about {p}.', w) };
        return e >= 0.75 * p ? { tag: 'near the price', next, look, say: t('Yes, near {p}. Machines stop until the rest can live on what a coin brings. So the cost doesn’t hold the price up. It comes down to the price.', w) } : { tag: 'far less', next, look, say: t('Down there, {x} would be left over on every coin, which would bring machines back. The cost settles near the price, at about {p}.', w) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'cant', text: t('It can’t go below'), far: 'yes', say: t('The price can go below. In late 2018, it dropped another {f} % after owners first started switching off.', { f: pct(1 - c.T.close(at(c, LOW)) / c.T.close(at(c, OFF))) }) },
        { id: 'costs', text: t('what it costs'), far: 'yes', say: t('The cost isn’t a fixed number. Every owner pays a different bill, and the cost drops each time a machine stops.') },
        { id: 'make', text: t('to make one.'), far: 'fine', say: t('A subtle point. Making a coin isn’t like building a chair. The number of new coins is already set, and the machines only share them.') },
      ] }),
      scene: c => c.m.costs === undefined ? sceneOf(c, '2025-08-01', c.T.x, c.T.x, [flag(c, TOP), flag(c, c.T.x)]) : laid(c, c.m.costs, [flag(c, c.T.x)]), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => {
    if (c.m.costs === undefined) return t('In late 2018, machines were switching off for weeks, yet the price went on falling.'); const i = under(c, c.m.costs), w = { cost: about(c.m.costs), top: day(c.T, at(c, TOP)), day: i === null ? '' : day(c.T, i) };
    return i === null ? t('Your line put the cost at {cost} on {top}. The price stayed above your line, though that left a wide gap at the high.', w) : t('Your line put the cost at {cost} on {top}. On {day}, the price crossed below that cost and kept falling.', w);
  },
  own: () => t('When the price falls below what a coin costs, machines stop until the cost comes down to meet it.'),
  names: () => t('Many call computing power “hash rate” and what a machine earns “hash price”. “Hash Ribbons” mark when machines switch off and when they come back. The “Puell Multiple” compares what miners earn in a day with the average over the past year.'),
  on: () => t('We know ahead of time how many new coins arrive, and when that number drops by half. Many people think that makes the price rise. Does it?'),
};

/** For a test: the day on which the price fell under a cost laid at the high. */
export const crossed = (T: Truth, p: number): number | null => under({ T, m: { dk: 0 }, tries: 0 }, p);
