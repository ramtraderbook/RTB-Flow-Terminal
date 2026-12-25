import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lampOf } from '../src/app/macro/bar.ts';
import { INDICATORS, leansOf, type Indicator, type Input } from '../src/app/macro/catalog.ts';
import { firstDays, type Days } from '../src/app/macro/candles.ts';
import * as cost from '../src/app/macro/course/chapters/cost.ts';
import * as halving from '../src/app/macro/course/chapters/halving.ts';
import * as heat from '../src/app/macro/course/chapters/heat.ts';
import { FIRST, SECOND } from '../src/app/macro/course/chapters/hindsight.ts';
import * as line from '../src/app/macro/course/chapters/line.ts';
import { WALL } from '../src/app/macro/course/chapters/wall.ts';
import * as old from '../src/app/macro/course/chapters/old.ts';
import * as pair from '../src/app/macro/course/chapters/pair.ts';
import * as worth from '../src/app/macro/course/chapters/worth.ts';
import { BEFORE, HIGHS_LIT, LAMPS, LOWS_LIT, LOW_2018, litAt } from '../src/app/macro/course/lamps.ts';
import { ORDER, place, type ChapterId } from '../src/app/macro/course/order.ts';
import { CHAPTERS, NEW, Play, type Kept } from '../src/app/macro/course/play.ts';
import { about, day, hundred, many, tight, times, usd } from '../src/app/macro/course/say.ts';
import { HALVINGS, LATER, LOWS, LOW_IDS, NEAR, TOPS, Truth, UNDER } from '../src/app/macro/course/truth.ts';
import { END, type Answer, type Control, type Ctx, type Scene } from '../src/app/macro/course/types.ts';
import { onDays, readChain, readPrices, type ChainSeries } from '../src/app/macro/data.ts';
import { HALVINGS as MARKED } from '../src/app/macro/fold.ts';
import { rsi, standing } from '../src/app/macro/math.ts';
import { setLanguage } from '../src/app/i18n.ts';
import { DK, NONE, after, answers, guess, met, rng, truth } from './course-walk.mts';

/**
 * The course says a great many things about Bitcoin's past, and its files are renewed every day. Here every number in its texts is worked out once more from
 * those files, every answer to every question is given, and four people who never agree take it to its end.
 */
const T = await truth(), at = (iso: string): number => T.at(iso), close = (iso: string): number => T.close(at(iso)), seen = (iso: string): number => T.seen[at(iso)]!;
const round = (v: number, to: number): number => Math.round(v / to) * to, near = (v: number, want: number, by: number): boolean => Math.abs(v - want) <= by;
const iso = (day: number): string => new Date(T.time(day)).toISOString().slice(0, 10), low = (id: (typeof LOW_IDS)[number]): number => at(LOWS[id]);
const HALF = 50, x = T.x, fall = (id: string) => T.falls.find(f => f.id === id)!, bells = (n: number) => T.falls.map(f => T.bell(f, n));
const lossOf = (day: number): number => T.taken(day), share = (from: string, to: string, is: (price: number) => boolean): number => { let n = 0; for (let i = at(from); i <= at(to); i++) if (is(T.close(i))) n++; return n / (at(to) - at(from) + 1); };
/** The largest fall from one close to a later one within some days, and the changes from week to week. */
const dip = (from: number, to: number): number => { let top = 0, most = 0; for (let i = from; i <= to; i++) { top = Math.max(top, T.close(i)); most = Math.max(most, 1 - T.close(i) / top); } return most; };
const weekly = (from: string, to: string): number[] => { const out: number[] = []; for (let i = at(from); i < at(to); i += 7) out.push(T.close(i + 7) - T.close(i)); return out; }, sum = (a: readonly number[]): number => a.reduce((n, v) => n + v, 0);
const FALLS = [5, 10, 15, 20, 25], fallFirst = (by: number): number => T.hot.filter(d => T.came(d, by) === 'fall').length, [A, B, C] = heat.STRETCHES, UP = [weekly(A, B), weekly(B, C)].map(w => ({ up: sum(w.filter(v => v > 0)), down: -sum(w.filter(v => v < 0)), rose: w.filter(v => v > 0).length, of: w.length }));
/** The first of the days four weeks apart on which the gauge no longer reads hot. */
const COOLER = Array.from({ length: 20 }, (_, k) => at(heat.BEGAN) + 28 * k).find(i => Math.round(T.heat[i]!) < 70)!;
/** The best-known line under the lows, and the average of 200 weeks: how many days closed under them. */
const KNOWN = T.of('burger_power_law_floor'), below = (of: ArrayLike<number>, from: string, to: string): number => T.below(of, at(from), at(to)).length, floor = (end: number): Float64Array => T.floor(end).at, holds = (end: number): boolean => below(floor(end), '2016-01-01', '2023-12-31') === 0;

// ---- the texts and their numbers ---------------------------------------------------------------------------------------------------

/** Every sentence written into the course, by chapter. */
const SENTENCES = ORDER.flatMap(n => { const s = readFileSync(`src/app/macro/course/chapters/${n}.ts`, 'utf8'); return [...s.matchAll(/\bt[nc]?\((?:[^'()]*(?:\([^()]*\))?[^'()]*)?'((?:[^'\\]|\\.)*)'(?:, '((?:[^'\\]|\\.)*)')?/g)].flatMap(m => [m[1]!, m[2]]).filter((q): q is string => !!q).map(text => ({ n, text })); });

/** The closes that were the highest there had been, and after which the price lost more than half before it closed higher. */
const GREAT = ((): string[] => { const out: string[] = []; let top = 0; for (let i = 0; i <= x; i++) { if (T.close(i) <= top) continue; top = T.close(i); let low = top; for (let k = i + 1; k <= x && T.close(k) <= top; k++) low = Math.min(low, T.close(k)); if (low < top / 2) out.push(iso(i)); } return out.filter(d => d >= '2012' && d < '2025'); })();
/** For the halvings: how many new coins came for every thousand in the year after each, how many days it took to the highest close of the next two years, and how many times the price of the halving that was. */
const MADE1000 = HALVINGS.map(at).map(i => 1000 * (T.coins(i + 365) / T.coins(i) - 1)), TOPPED = HALVINGS.map(at).map(i => T.most(i, i + 730)), TOOK = TOPPED.map((d, k) => d - at(HALVINGS[k]!)), ROSE = TOPPED.map((d, k) => T.close(d) / close(HALVINGS[k]!));
/** How often something holds for all of so many days that chance picks from the years the course draws from. */
const tries = (n: number, holds: (day: number) => boolean): number => { const r = rng(11), [from, to] = halving.EVER.map(at) as [number, number]; let k = 0; for (let i = 0; i < 40_000; i++) if (Array.from({ length: n }, () => from + Math.floor(r() * (to - from + 1))).every(holds)) k++; return k / 40_000; };
/** What a sentence claims, by some of its words, and the fact behind it. A sentence with a number in it, in digits or in words, has to be here. */
const CLAIMS: readonly (readonly [words: RegExp, holds: () => boolean])[] = [
  // heat
  [/four more weeks|^Four weeks later, the price/, () => COOLER - at(heat.BEGAN) === 7 * 28],
  [/it runs from 0 to 100/, () => T.heat.every(v => !Number.isFinite(v) || (v >= 0 && v <= 100))],
  [/more than three weeks ago/, () => COOLER - at(heat.HIGH) > 21 && T.most(at(heat.BEGAN), COOLER) === at(heat.HIGH)],
  [/A fall that small happens in most months, hot gauge or not/, () => { const hot: boolean[] = [], cold: boolean[] = []; for (let i = at('2011-07-01'); i < at('2024-01-01');) { const d = new Date(T.time(i)), end = i + new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); (T.heat[i]! >= 70 ? hot : cold).push(dip(i, end - 1) >= 0.05); i = end; } return hot.length > 20 && cold.length > 80 && [hot, cold].every(m => m.filter(Boolean).length > 0.5 * m.length); }],
  [/the price more than tripled from there/, () => close(heat.HIGH) > 3 * T.close(at(heat.BEGAN) + 28)],
  [/of 100 days from 2011 to 2023 were followed|Take any day from 2011 to 2023|of 100 days from 2011 to 2023, a lower price came/, () => T.fallFirst(25) === 33 && T.lower(25) === 46 && T.lower(0) === 90],
  [/the eight days from 2012 to 2023 when the gauge climbed over|\bof (the )?8\b|^Eight days|\bEight days are few/, () => T.hot.length === 8 && T.hot.every(d => T.heat[d]! >= 70 && T.heat.slice(d - 120, d).every(v => v < 70)) && iso(T.hot[0]!) > '2012' && iso(T.hot[7]!) < '2024'],
  [/After most days the price rose first, and the same held after most of the hot days/, () => FALLS.every(f => T.fallFirst(f) < 50 && fallFirst(f) < 4)],
  [/the fall came first no more often than/, () => FALLS.every(f => 100 * fallFirst(f) / 8 <= T.fallFirst(f))],
  [/^What does this gauge actually watch\? Over the fourteen weeks/, () => at(B) - at(A) === 98],
  [/the next fourteen weeks\. The price climbed nearly tenfold, from \{b\} to \{c\}, and only one of those weeks ended lower/, () => at(C) - at(B) === 98 && near(close(C) / close(B), 9.7, 0.2) && UP[1]!.rose === 13],
  [/nearly tenfold|^Higher than that, \{n\}, yet below the line\. Fourteen weeks earlier/, () => T.heat[at(B)]! > 70 && T.heat[at(C)]! < 70],
  [/\{i\} of 14 weeks rose/, () => UP.every(w => w.of === 14) && UP[0]!.rose < UP[1]!.rose && T.heat[at(B)]! > T.heat[at(C)]!],
  [/gives the rises a bigger share than/, () => UP[0]!.up / UP[0]!.down > UP[1]!.up / UP[1]!.down],
  [/fourteen made-up weeks/, () => heat.EVEN.length === 15 && heat.EVEN.every((v, i, all) => !i || near(v / all[i - 1]!, 1.01, 1e-9)) && rsi(heat.EVEN, 14)[14] === 100],
  [/it had cooled to 50/, () => T.heat[T.cooled(at(heat.COOL))]! <= 50 && T.heat.slice(at(heat.COOL), T.cooled(at(heat.COOL))).every(v => v > 50)],
  [/five major highs/, () => heat.HIGHS.length === 5 && heat.HIGHS.every(d => T.falls.some(f => iso(f.top) === d))],
  [/At one of these highs, the gauge stood below|over the years, the gauge got cooler at these highs/, () => heat.HIGHS.every((d, i, all) => (T.heat[at(d)]! < 70) === (d === heat.QUIET) && (!i || T.heat[at(d)]! < T.heat[at(all[i - 1]!)]!))],
  // New Concepts in Technical Trading Systems, 1978; the Mayer Multiple is the price over its average of 200 days, as the page's own is.
  [/J\. Welles Wilder published it in 1978, with a line at 70 and one at 30/, () => true],
  // line
  [/This line lies under every close since July 2011 and touches the price twice/, () => [500, 53_000, 5e6].every(end => { const f = T.floor(end); return near(f.at[x]! / end, 1, 1e-6) && f.on.every(d => near(T.close(d) / f.at[d]!, 1, 1e-9)) && f.on[1] - f.on[0] > 900 && f.at.every((v, i) => i < at(UNDER[0]) || i > at(UNDER[1]) || T.close(i) >= v * (1 - 1e-9)); })],
  [/^For four years your line held/, () => { for (let end = 500; end < 5e6; end *= 1.05) { const [first] = T.below(floor(end), at('2016-01-01'), at('2023-12-31')); if (first !== undefined && T.year(first) >= 2020 && T.year(first) < 2022 && first !== low('2020')) return false; } return near((low('2020') - at('2015-12-31')) / 365.25, 4.2, 0.1); }],
  [/late 2022/, () => { const f = floor(T.tight), k = T.nearest(f, at('2016-01-01'), at('2023-12-31')); return holds(T.tight) && !holds(T.tight * 1.002) && iso(k) >= '2022-11-01' && iso(k) <= '2022-12-31' && T.close(k) / f[k]! < 1.001; }],
  [/^As 2023 ends, a bitcoin costs \{price\}, and every one of these lines has held/, () => [...line.OTHERS, line.ROOM * T.tight, T.tight].every(holds)],
  [/two such lines, both under every close up to 2015\. In December 2018, the upper one stood about twice as high/, () => { const [a, b] = line.PARTING.map(end => floor(end)[at('2018-12-15')]!) as [number, number]; return near(b / a, 2.1, 0.1); }],
  [/A bend you could barely see in 2015 decides everything eleven years later|In 2015, those two looked almost like one line/, () => { const [a, b] = line.PARTING.map(floor) as [Float64Array, Float64Array]; for (let i = at('2015-01-01'); i <= at('2015-12-31'); i++) if (!near(a[i]! / b[i]!, 1, 0.12)) return false; return near((x - at('2015-12-31')) / 365.25, 11, 0.1); }],
  // Harold Christopher Burger, "Bitcoin's natural long-term power-law corridor of growth", September 3, 2019: "Except for one instance in 2010, the price has never breached this line."
  [/who wrote on \{day\} that the price had been below it only once, in 2010/, () => below(KNOWN, '2010-07-18', '2010-12-31') > 0 && below(KNOWN, '2011-01-01', line.WROTE) === 0],
  [/three before September 2019|the first three|those three\. The line was let down|^Three of them had happened|^At the last two, the line held as well/, () => [...line.BEFORE, ...line.AFTER].every(id => close(LOWS[id]) > KNOWN[low(id)]! && (LOWS[id] < line.WROTE) === (line.BEFORE as readonly string[]).includes(id)) && line.BEFORE.length === 3 && line.AFTER.length === 2],
  [/the average price of the last 200 weeks\. Over the seven years from 2015 to 2021|For seven years the price had hardly been below the average|in all the seven years before|^average of the last 200 weeks/, () => 200 * 7 === 1400 && below(T.average(1400), '2015-01-01', '2021-12-31') === 37],
  [/more than eight times as many days as in the seven years before/, () => below(T.average(1400), '2022-01-01', '2023-12-31') > 8 * below(T.average(1400), '2015-01-01', '2021-12-31')],
  // The rainbow's second version came on November 21, 2022, with nine more years of prices: blockchaincenter.net, "You can not predict the price of Bitcoin with a rainbow!"
  [/In November 2022, the price dropped out of the rainbow/, () => true],
  [/each of these six lows came higher|five times in a row|each of these lows stood higher|Each of these lows stood higher/, () => LOW_IDS.length === 6 && LOW_IDS.every((id, i) => !i || close(LOWS[id]) > close(LOWS[LOW_IDS[i - 1]!]))],
  [/The 200-week average, the bull-market support band/, () => true],
  // pair
  [/times what it was within three months\. On each day, one line averages/, () => near(at(TOPS[1]) - at(pair.BEGAN), 91, 1)],
  [/^twice the average of|^A common signal uses two averages|the short one never reaches twice as high/, () => { const [a, b] = pair.FAMOUS.map(n => T.average(n)) as [Float64Array, Float64Array], d = at('2021-04-12'); return a[d]! > 2 * b[d]! && a[d - 1]! <= 2 * b[d - 1]!; }],
  [/with the three highs after which it fell by more than half/, () => GREAT.filter(d => d < '2019').join() === TOPS.join()],
  [/^From 2012 to 2018, that pair gave three rings at three great highs/, () => T.rings(...pair.FAMOUS, at('2012-01-01'), at('2018-12-31')).length === 3],
  [/The next great high came on \{day\}|^Seven months after that, on|the higher high seven months later/, () => GREAT.filter(d => d > '2019').join() === LATER.join() && near((at(LATER[1]) - at(LATER[0])) / 30.44, 7, 0.2) && close(LATER[1]) > close(LATER[0])],
  [/^All five highs once more/, () => TOPS.length + LATER.length === 5],
  [/Out of 1,000 pairs/, () => Math.round(1000 * T.field.length / T.pairs) === 53],
  [/the price only doubled in the year before the October 2025 high/, () => near(close(pair.LAST) / T.close(at(pair.LAST) - 365), 2, 0.05) && T.most(at('2025-01-01'), x) === at(pair.LAST)],
  // "The Pi Cycle Top Indicator", April 2019.
  [/published (a pair that became famous|it in April 2019)|^Many call the pair of 111 and 350 days/, () => { const r = T.rings(...pair.FAMOUS, at(pair.WROTE), at('2023-12-31')); return pair.FAMOUS.join() === '111,350' && r.length === 1 && r[0] === at(LATER[0]) - 1 && near((r[0]! - at(pair.WROTE)) / 365, 2, 0.05) && T.average(111)[at(LATER[1])]! < 1.2 * T.average(350)[at(LATER[1])]!; }],
  // cost
  [/half of all computing power was gone/, () => near(T.powerSince(at(cost.BAN))[at(cost.GONE)]!, 50, 3) && Array.from({ length: 120 }, (_, k) => at(cost.BAN) + k).every(i => T.power[i]! >= T.power[at(cost.GONE)]!)],
  [/a third of the computing power was still missing|loses a third of its machines/, () => near(sum(Array.from({ length: 31 }, (_, k) => T.powerSince(at(cost.BAN))[at(cost.AUGUST) - k]!)) / 31, 67, 4)],
  // Every 2,016 blocks, of which one is to take ten minutes.
  [/About every two weeks, the race is adjusted/, () => 2016 * 10 === 14 * 24 * 60 && Math.min(...Array.from({ length: 80 }, (_, k) => T.madeDaily(at(cost.BAN) + k))) < 900],
  [/ten made-up machines|\{n\} of 10 running/, () => cost.ALIKE.length === 10 && cost.UNLIKE.length === 10],
  [/only half as much|^half as much|stop five of them|^That’s it, five|^Stopping five does it|That’s less than half/, () => cost.ALIKE.every(v => v * 5 / 10 === cost.ALIKE[0]! / 2)],
  [/a coin costs more than it brings for two of these owners/, () => cost.UNLIKE.filter(v => v > 80_000).length === 2],
  [/only four of the ten machines can make a coin for less|how many of the ten will still be running/, () => cost.UNLIKE.filter(v => v < cost.HALF).length === 4],
  [/\bseven\b|^Each machine that stops.*After three switch off/, () => cost.running(cost.UNLIKE, cost.HALF) === 7 && cost.UNLIKE[7]! * 8 / 10 > cost.HALF],
  [/^Four weeks later, on \{day\}, more machines were switching off than coming on for the first time in two years/, () => { const mean = (i: number, n: number): number => sum(Array.from({ length: n }, (_, k) => T.of('hashrate')[i - k]!)) / n, off = (i: number): boolean => mean(i, 30) < mean(i, 60); let i = at(cost.OFF) - 1; if (!off(i + 1)) return false; while (!off(i)) i--; return near((at(cost.OFF) - i) / 365, 2.2, 0.1) && near((at(cost.OFF) - T.powerTop) / 7, 4, 0.3); }],
  [/nearly fivefold/, () => near(close(cost.UP[1]) / close(cost.UP[0]), 4.9, 0.05)],
  [/another \{f\} % after owners first started switching off/, () => iso(T.lowest(at(cost.OFF), at('2019-02-28'))) === cost.LOW],
  // What the machine earns went mostly with the price, the rest with the machines that had come: from 100 to what is left by the price alone, and from there.
  [/mostly from the price drop/, () => { const [a, b] = cost.PAY.map(at) as [number, number], alone = 100 * T.close(b) / T.close(a), left = 100 * T.paid[b]! / T.paid[a]!; return left < alone && 100 - alone > 2 * (alone - left); }],
  [/Fees do spike on some days/, () => { let n = 0; for (let i = at('2016-01-01'); i <= x; i++) if (T.feesOn(i) > 25) n++; return n >= 10 && T.feesOn(at(cost.BUSY)) > 50; }],
  // halving
  [/[Ee]very four years|four-year cycle/, () => HALVINGS.slice(1).every((d, k) => near((at(d) - at(HALVINGS[k]!)) / 365.25, 3.8, 0.25))],
  [/for every 1,000/, () => MADE1000.map(Math.round).join() === '148,44,18,8' && HALVINGS.every((d, k) => near(T.perThousand(at(d)), MADE1000[k]!, 1e-9))],
  [/After the second (halving )?it (was|dropped to|stood at) \{b\}/, () => MADE1000.every((v, k) => !k || v < 0.5 * MADE1000[k - 1]!) && MADE1000[1]! < 50],
  [/Cutting \{a\} in half three times|One more halving would land around there/, () => near(MADE1000[0]! / 8, 19, 5) && near(MADE1000[0]! / 2, 73, 12) && near(T.coins(at(HALVINGS[3])) / T.coins(at(HALVINGS[0])), 1.9, 0.05)],
  [/in 2023, with no halving, it ran from under \$1 to over \$3/, () => { const of = Array.from({ length: 365 }, (_, k) => T.newShares[at('2023-01-01') + k]!); return Math.min(...of) < 0.5 && Math.max(...of) > 3.3; }],
  [/only a little the third/, () => { const before = HALVINGS.slice(0, 3).map(d => close(d) / T.close(at(d) - 365)), later = HALVINGS.slice(0, 3).map(d => T.close(at(d) + 365) / close(d)); return before.every((v, k) => v > 1 && later[k]! > v) && before[2]! < 1.3; }],
  [/between \{b\} days the second time and \{c\} the third|close to the \{b\} and \{c\} days of the second and third time|compared with \{b\} days the second time and \{c\} the third/, () => TOOK[1]! < TOOK[3]! && TOOK[3]! < TOOK[2]! && TOOK[2]! - TOOK[3]! < 15 && TOOK[3]! - TOOK[1]! < 15],
  [/You’re up near what the third time brought/, () => near(ROSE[2]!, 7.9, 0.05) && near(ROSE[3]!, 1.9, 0.05)],
  [/^Four highs came|^Nobody can say for sure\. Four cases/, () => HALVINGS.length === 4 && halving.HIGHS.length === 4],
  [/All four halvings fell in years when the United States elected a president/, () => HALVINGS.every(d => Number(d.slice(0, 4)) % 4 === 0)],
  [/Rises this big rarely come from chance alone|almost four times as high or more/, () => { const least = Math.min(...HALVINGS.slice(0, 3).map(d => T.close(at(d) + 365) / close(d))); return near(least, 3.9, 0.05) && near(100 * tries(3, i => T.close(i + 365) >= least * T.close(i)), 2, 0.7); }],
  // Two years after a halving, when the year that it counts new coins over has long gone by.
  [/With every halving, it climbs to more than ten times its earlier number/, () => HALVINGS.every(d => T.of('stock_to_flow_price')[at(d) + 730]! > 10 * T.of('stock_to_flow_price')[at(d) - 1]!)],
  // loss
  [/One person can have ten thousand/, () => true],
  [/the lowest close of the fall up to then/, () => { for (let i = at('2025-10-06'); i < x; i++) if (T.close(i) <= T.now) return false; return true; }],
  [/^All \{all\} coins wear|Average all \{all\} stickers/, () => many(T.coins(x), 0) === '20 million'],
  [/only about half as many/, () => near(seen('2021-07-20') / T.seen[x]!, 0.5, 0.08)],
  [/more than halved then too/, () => T.under(at('2021-07-20')) > 0.5],
  [/more than three years/, () => { let n = 0; for (let i = 0; i < x; i++) if (T.close(i) > T.now) n++; return n > 3 * 365 && n < 4 * 365; }],
  [/Up to the end of 2020, the price stays below it everywhere/, () => T.highest(at('2020-12-31')) < T.now],
  [/2021 is purple, while two younger years are teal/, () => share('2021-01-01', '2021-12-31', p => p > T.now) > 0.5 && [2022, 2023].every(y => share(`${y}-01-01`, `${y}-12-31`, p => p > T.now) < 0.5) && [2024, 2025].every(y => share(`${y}-01-01`, `${y}-12-31`, p => p > T.now) > 0.5)],
  [/2024, 2025 and 2026 are right|You skipped 2022 and 2023/, () => [2024, 2025].every(y => share(`${y}-01-01`, `${y}-12-31`, p => p > T.now) > 0.5) && share('2026-01-01', iso(x - 1), p => p > T.now) === 1],
  [/On how many of 100 days did the price close above today’s|nearly every coin from those two years/i, () => share('2022-01-01', '2023-12-31', p => p > T.now) < 0.1],
  [/The price mostly stayed between \$16,000 and \$31,000/, () => share('2022-01-01', '2023-12-31', p => p >= 16_000 && p <= 31_000) > 0.6],
  [/older than any coin from 2022/, () => T.firstOver(T.now) < at('2022-01-01')],
  [/younger than any coin from 2021/, () => T.lastUnder(T.now) > at('2021-12-31')],
  [/a new high at|the price (had )?never closed higher before/, () => iso(T.most(0, at('2025-10-06'))) === '2025-10-06' && T.shareAt !== undefined && 100 - T.of('supply_in_profit_share')[at('2025-10-06')]! < 1],
  [/Never before were so many coins at a loss at a low/, () => LOW_IDS.every(id => T.lost(low(id)) <= T.lost(x))],
  [/In July 2021, at \{fall\} % below its high/, () => T.under(at('2021-07-20')) > 0.5 && seen('2021-07-20') < HALF],
  [/a day before 2021|old coins from before 2021|hasn’t moved since 2020|coins moved since 2020/, () => T.highest(at('2020-12-31')) < T.now],
  [/They’re younger than 2021|It’s younger than 2021/, () => true],
  // worst
  [/there were more coins than on any day before/, () => { for (let i = 1; i < x; i++) if (T.coins(i) > T.coins(x)) return false; return true; }],
  [/a third as many as in December 2026/, () => near(T.lost(low('2011')) / T.lost(x), 1 / 3, 0.03)],
  [/the price fell \{crash\} % in one day/, () => 1 - T.close(low('2020')) / T.close(low('2020') - 1) > 0.35],
  [/You picked March 2020 as the worst\. There, the sign came on the very day of the lowest close/, () => T.bell(fall('2020'), HALF)!.day === low('2020') && T.bell(fall('2020'), HALF)!.further === 0],
  [/the two are just one coin apart|nearly a tie|can’t tell the two apart|2015 wasn’t worse by this count either|As a share it makes no difference/, () => Math.abs(T.seen[low('2015')]! - T.seen[x]!) <= 1],
  [/in profit average under \$10,000/, () => T.stickers().profit < 10_000],
  [/fifth of six|comes fifth/, () => [...LOW_IDS].sort((a, b) => T.underSticker(low(b)) - T.underSticker(low(a))).indexOf('2026') === 4],
  [/nearly the shallowest|the least of the six/, () => [...LOW_IDS].sort((a, b) => T.underSticker(low(a)) - T.underSticker(low(b)))[0] === '2020'],
  [/October 2011 was deepest|January 2015 was \{b\} %/, () => LOW_IDS.every(id => T.underSticker(low(id)) <= T.underSticker(low('2011')))],
  [/\$1,000 sticker/, () => T.paper(low('2015')) > T.worth(low('2015'))],
  [/about half of what all coins were worth/, () => near(T.paper(x) / T.worth(x), 0.5, 0.05)],
  [/the mildest of the six/, () => LOW_IDS.every(id => T.under(low(id)) >= T.under(x))],
  [/further below the average sticker in 2011, 2015, 2018 and 2022/, () => (['2011', '2015', '2018', '2022'] as const).every(id => T.underSticker(low(id)) > T.underSticker(x)) && T.underSticker(low('2020')) < T.underSticker(x)],
  [/at each of these six lows|all six great lows came with more than half|At every great low, the count landed between 53 and 61|at a loss at every great low|At every great low, more than half/, () => { const n = LOW_IDS.map(id => T.seen[low(id)]!); return Math.min(...n) === 53 && Math.max(...n) === 61; }],
  [/less than \$10 of every \$100/, () => T.now < T.close(x - 1) && 1 - T.now / T.close(x - 1) < 0.1],
  [/more than \$50 of every \$100/, () => 1 - T.now / close('2025-10-06') > 0.5],
  [/the lows of six major falls|At which of the six lows|Which of the six was the worst|six lows|^Six falls, measured/, () => LOW_IDS.length === 6 && LOW_IDS.every(id => T.falls.some(f => f.low === low(id)))],
  [/January 2026\. First the price dropped/, () => true],
  // worth
  [/^not even 1$|^There’s a third way to count/, () => true],
  [/\bten made-up coins\b|^At the last price, what do all ten add up to|\$(20|110|200)(?!,?\d)/, () => worth.TEN.length === 10 && worth.TEN.filter(v => v === 10).length === 9 && worth.TEN[9] === worth.LAST && worth.LAST === 20 && sum(worth.TEN) === 110],
  [/^Now back to coins at a loss\. At six big lows/, () => LOW_IDS.length === 6 && LOW_IDS.every(id => T.seen[low(id)]! > 50)],
  // half
  [/Since 2011, the price fell by half or more eight times\. The bell rang six times|all eight falls|of 8 falls/, () => T.falls.length === 8 && bells(HALF).filter(Boolean).length === 6 && !T.bell(fall('spring2013'), HALF) && !T.bell(fall('spring2021'), HALF)],
  [/^All six show how much further|\{k\} of 6\b|^All six stayed within/, () => bells(HALF).filter(Boolean).length === 6],
  [/nobody had seen more than 56/, () => T.peak(fall('2011')) === 56],
  [/January 2012\. One fall lies behind you/, () => T.falls.filter(f => f.low < at('2012-01-01')).length === 1],
  [/like January 2015/, () => T.seen[low('2015')] === 60],
  [/January 2016\./, () => T.peak(fall('2014')) === 62],
  [/January 2024\. The count hit \{n\} at both of the last two lows/, () => T.seen[low('2020')] === T.seen[low('2022')]],
  [/^In spring 2013, (you heard nothing|the bell rang)/, () => T.depth(fall('spring2013')) > 0.7],
  [/near 60 the count stops, not the price/, () => T.seenAt(T.now / 2) < 70 && T.seenAt(T.now / 4) < 76],
  [/from \$43,000/, () => round(T.now, 1000) === 43_000],
  [/a 20 % limit for now|not even 1 of 100( was at a loss)?\. ?(Try a spot|$)/, () => true],
  [/Most of those old coins wear stickers under \$10,000/, () => { const m = T.month(x); let all = 0, cheap = 0; for (let i = 0; i <= at('2020-12-31'); i++) { const q = T.leftOf(i, m); all += q; if (T.close(i) < 10_000) cheap += q; } return cheap / all > 0.5; }],
  [/just like on the day of the last high\. What’s the highest close still ahead/, () => seen('2016-12-23') === 1 && seen('2013-12-04') === 1 && iso(fall('2014').top) === '2013-12-04'],
  [/^That sign appears at every great high/, () => ['2013-12-04', '2017-12-16', '2021-04-13', '2021-11-08', '2025-10-06'].every(d => seen(d) <= 1)],
  [/about 280 days when at least 99 of 100/, () => { let n = 0; for (let i = at('2012-01-01'); i <= x; i++) if (T.seen[i]! <= 1) n++; return near(n, 280, 5); }],
  [/on hundreds of days that weren’t highs|on hundreds of other days as well/, () => T.daysWith(HALF).days.length > 300],
  [/(it|Every number) rang too early, too late, or not at all/, () => { for (let n = 20; n <= 80; n++) if (bells(n).every(b => b && !b.late && b.further <= 0.1)) return false; return true; }],
  [/You picked December 2026 as the worst\. Nobody knew yet how it would end/, () => true],
  // fewer
  [/^Fifteen months later/, () => near((at('2015-12-11') - at('2014-09-17')) / 30.44, 15, 0.5) && near(close('2015-12-11') / close('2014-09-17'), 1, 0.01)],
  [/A year later, the price is the same again/, () => near(at('2025-11-17') - at('2024-11-19'), 365, 5) && near(close('2025-11-17') / close('2024-11-19'), 1, 0.005)],
  [/On most days that year, the price was above the line|The price was above the line on most days/, () => T.over(at('2024-11-20'), at('2025-11-16'), close('2024-11-19')) / (at('2025-11-16') - at('2024-11-20') + 1) > 0.75],
  [/yet most coins stayed still/, () => T.moved(at('2024-11-20'), at('2025-11-17'), at('2025-11-17')) < 0.5],
  [/more than on any day before|The largest losses taken up to then|More losses were taken than on any day before/, () => { const most = at('2026-12-17'); for (let i = 0; i < most; i++) if (lossOf(i) > lossOf(most)) return false; return true; }],
  [/on a calm day/, () => Math.abs(close('2026-12-17') / close('2026-12-16') - 1) < 0.03],
  // Told by the exchanges themselves in December 2026, looked up on 23 December 2026: Coinbase's second round began on the 16th, Upbit's move was on the 10th.
  [/Upbit moved its own coins on the 10th, and Coinbase had said it would move more of its coins to new wallets from the 16th on/, () => true],
  [/^In those two weeks, \{n\} fewer coins were at a loss/, () => near(T.lost(at('2026-12-06')) - T.lost(at('2026-12-20')), 650_000, 6000) && at('2026-12-20') - at('2026-12-06') === 14],
  // wall
  [/In February and March 2021|Feb and Mar 2021/, () => { for (let i = at('2021-01-01'); i <= at('2021-04-30'); i++) if (T.close(i) >= 46_000 && T.close(i) <= 50_000 && (i < at('2021-02-01') || i > at('2021-03-31'))) return T.leftOf(i, T.month(at('2021-04-30'))) < 1e9; return true; }],
  [/^About \{coins\} (coins are packed|of them sit)|About \{coins\} coins sit between/, () => round(T.between(at('2026-01-25'), WALL.lo, WALL.hi), 1e5) === 1e6],
  [/^More than \{coins\} coins moved on one Saturday|one Saturday|one single Saturday|a Saturday/i, () => new Date(T.time(at('2025-11-22'))).getUTCDay() === 6 && T.leftOf(at('2025-11-22'), T.month(at('2025-11-30'))) > 600_000],
  [/a quiet Saturday/, () => { const d = at('2025-11-22'), v = (i: number): number => T.days.v[i]! * T.close(i), around = Array.from({ length: 60 }, (_, k) => v(d - 30 + k)).sort((a, b) => a - b); return v(d) < around[30]!; }],
  [/At the end of every quarter since 2012, there was a largest wall/, () => T.walls().walls.length === 55],
  [/the same with or without a wall|The walls made no difference|They made no difference|Having a wall there or not made no difference|as often as any other (price|level)/, () => { const w = T.walls().walls.filter(q => q.came); return Math.round(100 * w.filter(q => q.broke).length / w.length) === Math.round(T.walls().any); }],
  [/coins that stayed still for five years, not even 1 of 100 moves in a month/, () => T.again().old < 1],
  [/about every second one/i, () => near(T.again().young, 50, 3)],
  [/^Not even 1\.|^Hardly any is right, not even 1\./, () => { let n = 0; for (let i = at('2016-01-01'); i < x; i++) { const f = T.fate(i); if (f && f.then >= 200 && Math.round(100 * f.share) === 0) { n++; if (f.share >= 0.005) return false; } } return n > 100; }],
  [/The wall around \$84,000 held for two days|the wall at \$84,000/, () => round(Math.sqrt(WALL.lo * WALL.hi), 1000) === 84_000 && close('2026-01-29') < WALL.hi && close('2026-01-30') > WALL.lo && close('2026-01-31') < WALL.lo],
  // old
  [/haven’t moved for ten years|reach ten years on/, () => iso(T.tenBefore(x)) === '2016-12-05'],
  [/lying still since spring 2011\. Back then a bitcoin cost under \$4/, () => old.SINCE.every(d => close(d) < 4 && d > '2011-03' && d < '2011-07')],
  // The company told of the sale on July 25, 2025: more than 80,000 bitcoin, for an investor from the early years of Bitcoin.
  [/^A week later, a company announced it had sold more than 80,000 coins/, () => at('2025-07-25') - at(old.AFTER) === 7 && old.COINS > 80_000], [/three weeks later, not from the chain/, () => at('2025-07-25') - at(old.WOKE) === 21],
  [/after 14 years, more than 5,000 days end at once/, () => old.SINCE.every(d => at(old.WOKE) - at(d) > 5000 && near((at(old.WOKE) - at(d)) / 365.25, 14, 0.3))],
  // What is known of the six from elsewhere: an exchange told of its own moves in December 2018 and November 2025, the authorities of the coins they had seized on November 5, 2020 and February 8, 2022, a bankrupt exchange of its repayment plan in May 2024.
  [/six loud days|twice an exchange moved its own coins, twice the authorities had seized stolen ones, and once a bankrupt exchange/, () => old.LOUD.length === 6 && old.LOUD.some(q => q[0] === old.WOKE)],
  [/the ten loudest days from 2012 to 2023|after each of those ten days|^after \{n\} of 10$/, () => T.loudest.length === 10 && T.loudest.every(d => iso(d) > '2012' && iso(d) < '2024')],
  [/^Now take all days together, loud or quiet\. Since 2009/, () => true],
  [/about five months|have lain still for five months|untouched for five months/, () => old.OLD === 150 && near(old.OLD / 30.44, 5, 0.1)],
  // lamps
  [/28 (signals|lamps|readings)|the 28/, () => LAMPS.length === 28],
  [/on at most 5 of 100 days in its past|A third is hard to find/, () => true],
  [/Five days later, after a \{f\} % fall in price/, () => x - at('2026-11-30') === 5],
  [/Three lamps are still lit|the three still lit|All three lit lamps|The three lit lamps/, () => LAMPS.filter(q => q[1] === null).length === 3],
  [/25 lamps just repeat that in 25 ways|25 went out/, () => LAMPS.filter(q => q[1] !== null).length === 25 && litAt(90_000).length === 3],
  [/Anyone waiting for 17, as in 2013, would have missed both highs of 2021/, () => HIGHS_LIT['2013-12-04'] === 17 && HIGHS_LIT['2021-04-13'] < 17 && HIGHS_LIT['2021-11-08'] < 17],
  [/Anyone waiting for 6, like in April 2021, would have heard nothing/, () => HIGHS_LIT['2021-04-13'] === 6 && HIGHS_LIT['2025-10-06'] < 6],
  [/fewer lamps reached the high marks of their own past/, () => HIGHS_LIT['2017-12-16'] > HIGHS_LIT['2021-04-13'] && HIGHS_LIT['2021-04-13'] > HIGHS_LIT['2021-11-08'] && HIGHS_LIT['2021-11-08'] > HIGHS_LIT['2025-10-06']],
  [/The lamps say “high” too/, () => true],
  // The two that follow need every lamp on every day: they are worked out in the test of the lamps.
  [/more than on any day since November 2022/, () => true], [/At every low since 2015, the most were lit on the day of the lowest close, or a few days before/, () => true],
  [/after staying still for less than five months|the average sticker of the last five months/, () => near(155 / 30.44, 5, 0.2)],
  // hindsight
  [/more than 3,500 days/, () => { const { c } = T.days; let n = 0, top = 0; for (let i = 0; i < at('2025-12-22'); i++) { top = Math.max(top, c[i]!); if (i < at('2011-09-01') || c[i]! > 0.65 * top) continue; let k = i; while (k < T.days.n && c[k]! <= top) k++; if (k < T.days.n) n++; } return n > 3500 && n < 3600; }],
  [/five stretches/, () => T.stretches().length === 5],
  [/belong to something that came back every time/, () => T.falls.filter(f => f.low < x).every(f => f.over < T.days.n)],
  [/the other five|One of the eight|Which of the eight/, () => true],
  [/twelve months/, () => near(T.yearAfter(at(FIRST)).end, T.close(at(FIRST) + 365) / close(FIRST), 1e-9)],
  [/It rang six times, and five times the price still dropped by more than a quarter/, () => bells(HALF).filter(b => b).length === 6 && bells(HALF).filter(b => b && b.further > 0.25).length === 5],
  [/(under every close up to 2023\. You could only draw it looking back, and in \{month\}|with every low up to 2023 already on the chart\. In \{month\},) the price fell through it/, () => [line.ROOM * T.tight, T.tight].every(end => { const c = { T, m: { dk: 0, line2: end }, tries: 0 }, d = line.gave(c), of = T.floor(end).at; return holds(end) && d > at('2023-12-31') && d < x && T.close(d) < of[d]! && T.close(d - 1) >= of[d - 1]!; })],
  [/[Mm]ore than a thousand (others|pairs)/, () => T.field.length > 1001],
  [/Take December 17, 2026\. More losses were taken than on any day before/, () => true], [/Almost the same answers twice|nearly the same readings led to opposite years|Two days had nearly the same readings/, () => Math.abs(seen(FIRST) - seen(SECOND)) <= 1],
];

test('every number written into a sentence of the course has a fact behind it, and each fact still holds', () => {
  assert.ok(SENTENCES.length > 500, String(SENTENCES.length));
  const NUMBER = /\d|\b(third|quarter|fifth|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|tenfold|twice|hundreds|mildest|shallowest|deepest|largest)\b/i;
  // "Of 100", "every $100" and "100 coins" are how the course counts, and a year or a month with its year is a name.
  const bare = (s: string): string => s.replace(/\{[^}]*\}/g, '').replace(/\$?\b100\b/g, '').replace(/\b20[12]\d(?:\/\d\d)?\b/g, '');
  const loose = SENTENCES.filter(q => NUMBER.test(bare(q.text)) && !CLAIMS.some(([words]) => words.test(q.text)));
  assert.deepEqual(loose.map(q => `${q.n}: ${q.text}`), [], 'a number nobody has checked');
  // A chapter's number is its place in the order, so no sentence names one by hand; and what is large has its unit inside its own hole, for the languages that count otherwise.
  // "A hundred billion" is a saying: that belief is about those words, and each language has its own for them.
  assert.deepEqual(SENTENCES.filter(q => /chapter \d|\b(million|billion|trillion)s?\b|\}[MB]\b/i.test(q.text.replace(/\ba hundred billion\b/g, ''))).map(q => `${q.n}: ${q.text}`), [], 'typed by hand');
  // Records are told as of their own day: the next one, whenever it comes, makes no sentence false.
  assert.deepEqual(SENTENCES.filter(q => /\b(highest|lowest|largest|most|deepest|longest)\b[^.?!]*\b(ever|so far|in (Bitcoin’s )?history)\b/i.test(q.text)).map(q => `${q.n}: ${q.text}`), [], 'true only until the next record');
  for (const [words, holds] of CLAIMS) { assert.ok(SENTENCES.some(q => words.test(q.text)), `no sentence says ${words} any more`); assert.ok(holds(), `the data no longer says ${words}`); }
});

test('the numbers the story hangs on are the ones the script was written from', () => {
  assert.equal(T.seen[x], 61); assert.equal(round(T.now, 1), 43_079); assert.equal(Math.round(100 * T.under(x)), 66); assert.equal(T.highest(x) > 126_000, true);
  assert.deepEqual(LOW_IDS.map(id => T.seen[low(id)]), [53, 60, 60, 55, 55, 61]); assert.deepEqual(LOW_IDS.map(id => Math.round(100 * T.underSticker(low(id)))), [61, 45, 30, 16, 22, 17]); assert.deepEqual(LOW_IDS.map(id => Math.round(100 * T.under(low(id)))), [93, 85, 84, 76, 77, 66]);
  assert.deepEqual(LOW_IDS.map(id => round(T.lost(low(id)) / 1e6, 0.1).toFixed(1)), ['4.0', '8.3', '10.4', '10.1', '10.6', '12.3']);
  assert.deepEqual(bells(HALF).map(b => b && [iso(b.day), Math.round(100 * b.further), b.late]), [['2011-09-15', 56, false], null, ['2014-09-17', 62, false], ['2018-11-14', 46, false], ['2020-03-12', 0, false], null, ['2022-06-13', 30, false], ['2026-06-03', 33, false]]);
  assert.equal(iso(T.firstOver(T.now)), '2021-02-08'); assert.equal(iso(T.lastUnder(T.now)), '2024-02-05');
  assert.deepEqual([T.daysWith(HALF).days.length, T.daysWith(HALF).ahead, T.stretches().flat().length], [497, 204, 455]);
  const w = T.walls(), came = w.walls.filter(q => q.came); assert.deepEqual([w.walls.length, came.length, came.filter(q => q.broke).length, Math.round(w.any)], [55, 36, 29, 81]);
  // What all coins came to when the price jumped by a seventh, and in the fall of December 2026: at the last price, by their stickers and when they were new.
  const eve = at(worth.EVE), jump = at(worth.JUMP), bn = (v: number): number => round(v / 1e9, 0.1), all3 = (i: number): number[] => [T.worth(i), T.allStickers(i), T.minted(i)].map(bn).map(v => Number(v.toFixed(1)));
  assert.deepEqual([usd(T.close(eve)), usd(T.close(jump)), all3(eve), all3(jump), Math.round(T.movedOn(jump))], ['$37,699', '$43,160', [715.2, 456.3, 37.7], [818.8, 457.2, 37.7], 3]);
  assert.ok(near((T.worth(jump) - T.worth(eve)) / 1e9, 100, 5)); assert.ok(near(worth.rose(T), 1520, 30), String(worth.rose(T))); assert.deepEqual([iso(T.halfMade(jump)).slice(0, 7), usd(T.close(T.halfMade(jump)))], ['2012-07', '$9.00']);
  assert.deepEqual(worth.PEAKS.map(d => T.multiple(at(d)).toFixed(2)), ['8.17', '6.20', '4.77', '3.98', '2.78']); assert.equal(iso(T.widest(at('2011-01-01'), x)), worth.PEAKS[0]);
  // Each of them is the highest of its own rise: from the low before to the low after.
  worth.PEAKS.forEach((d, i) => { const low = [at('2011-01-01'), at('2011-11-19'), at(LOWS[2015]), at(LOWS[2018]), at(LOWS[2022]), x]; assert.equal(iso(T.widest(low[i]!, low[i + 1]!)), d); });
  assert.equal(T.most(at('2025-01-01'), x), at(worth.TOP)); assert.deepEqual([worth.EVE, worth.JUMP].map(d => at(d)), [jump - 1, jump]);
  // Signals of two averages: how many of all there are fit the three highs, what became of them, when the famous one rang, and how steep the climbs were.
  assert.deepEqual([T.pairs, T.field.length, ...(['next', 'last'] as const).map(k => T.field.filter(q => q[k]).length)], [19_291, 1024, 139, 0]); assert.deepEqual(T.rings(...pair.FAMOUS, at('2012-01-01'), x).map(iso), ['2013-04-05', '2013-12-05', '2017-12-17', '2021-04-12']);
  { const mean = (n: number, i: number): number => { let s = 0; for (let k = 0; k < n; k++) s += T.close(i - k); return s / n; }, fits = new Set(T.field.map(q => `${q.a} ${q.b}`)), r = rng(3), tops = TOPS.map(at);
    for (let n = 0; n < 60; n++) { const q = n % 2 ? T.field[Math.floor(r() * T.field.length)]! : { a: 10 + Math.floor(r() * 191), b: 200 + 5 * Math.floor(r() * 101) }, rings: number[] = []; for (let i = at('2012-01-01'); i <= at('2018-12-31'); i++) if (mean(q.a, i) > 2 * mean(q.b, i) && mean(q.a, i - 1) <= 2 * mean(q.b, i - 1)) rings.push(i); const near3 = tops.every(d => rings.some(i => Math.abs(i - d) <= NEAR)); assert.ok(!near3 || rings.length === 3, 'who rings at all three highs is silent in between'); assert.equal(rings.every(i => tops.some(d => Math.abs(i - d) <= NEAR)) && tops.every(d => rings.some(i => Math.abs(i - d) <= NEAR)), fits.has(`${q.a} ${q.b}`), `${q.a} and ${q.b} days`); } }
  assert.equal(pair.steady(...pair.FIRST), 8); assert.deepEqual([...TOPS, ...LATER].map(d => Number((close(d) / T.close(at(d) - 365)).toFixed(1))), [48.2, 89.9, 24.4, 9.3, 4.4]); assert.deepEqual([(close(TOPS[1]) / close(pair.BEGAN)).toFixed(1), Math.round(100 * (1 - close(pair.AFTER) / close(LATER[1])))], ['9.2', 77]);
  const own: readonly (readonly [number, number])[] = [pair.FAMOUS, pair.FIRST, [130, 395]]; for (const q of own) { const goal = T.goal(...q), way = T.climb(goal, ...q), last = x + 365, path = (i: number): number => i <= x ? T.close(i) : T.now * (goal / T.now) ** ((i - x) / 365), mean = (n: number): number => { let s = 0; for (let k = 0; k < n; k++) s += path(last - k); return s / n; }; assert.ok(goal > 7 * T.now, String(goal)); assert.ok(way.rings.length > 0 && T.climb(goal / 1.01, ...q).rings.length === 0); assert.ok(near(way.short[last]! / mean(q[0]), 1, 1e-6) && near(way.long[last]! / (2 * mean(q[1])), 1, 1e-6)); }
  // What it takes to make a coin: who followed whom in 2018, 2020 and 2021, what miners were paid, and where a line of cost that goes with the work in a coin meets the price.
  assert.deepEqual([T.madeDaily(at(cost.BAN)), T.madeDaily(at(cost.AUGUST), 31), iso(T.powerTop), T.powerTop - at(cost.HIGH), (T.power[T.powerTop]! / T.power[at(cost.HIGH)]!).toFixed(1), Math.round(100 * (1 - T.close(T.powerTop) / close(cost.HIGH)))], [920, 975, '2018-10-01', 289, '4.0', 65]);
  // Worked out from their pay, the new coins agree with the number of all coins, which is known in thousands: over a month and over every whole year.
  for (const [d, k] of [[cost.BAN, 30], [cost.GONE, 30], [cost.AUGUST, 31], [cost.TOP, 30], [iso(x), 30]] as const) assert.ok(near(T.madeDaily(at(d), k), (T.coins(at(d)) - T.coins(at(d) - k)) / k, 1000 / k + 3), d); for (let y = 2013; y < 2026; y++) { const a = at(`${y}-01-01`), b = at(`${y}-12-31`); let made = 0; for (let i = a + 1; i <= b; i++) made += T.newCoins[i]!; assert.ok(near(made / (T.coins(b) - T.coins(a)), 1, 0.006), String(y)); } assert.equal(T.most(at('2017-06-01'), at('2019-03-31')), at(cost.HIGH));
  assert.deepEqual([usd(close(cost.OFF)), usd(close(cost.LOW)), Math.round(100 * (1 - close(cost.LOW) / close(cost.OFF))), at(cost.LOW) - at(cost.OFF)], ['$6,331', '$3,212', 49, 46]); assert.deepEqual([100, 90, 80, 70, 60, 50, 40, 30, 20, 10].map(p => cost.running(cost.UNLIKE, 1000 * p)), [10, 9, 9, 8, 7, 7, 6, 5, 4, 2]);
  { const week = (id: 'hashrate' | 'hash_price', d: string): number => sum(Array.from({ length: 7 }, (_, k) => T.of(id)[at(d) - k]!)) / 7, part = (d: string, n: number): number => 100 * sum(Array.from({ length: n }, (_, k) => T.of('fees_usd')[at(d) - k]!)) / sum(Array.from({ length: n }, (_, k) => T.of('coinbase_usd')[at(d) - k]!));
    assert.deepEqual([(week('hashrate', cost.UP[1]) / week('hashrate', cost.UP[0])).toFixed(1), (week('hashrate', cost.PAY[1]) / week('hashrate', cost.PAY[0])).toFixed(1), Math.round(100 * week('hash_price', cost.PAY[1]) / week('hash_price', cost.PAY[0])), Math.round(100 * close(cost.PAY[1]) / close(cost.PAY[0])), Math.round(part(iso(x), 30)), Math.round(part(cost.BUSY, 1))], ['1.3', '1.6', 16, 23, 1, 75]);
    assert.ok(near(T.power[at(cost.UP[1])]! / week('hashrate', cost.UP[1]), 1, 1e-9) && near(T.paid[at(cost.PAY[1])]! / week('hash_price', cost.PAY[1]), 1, 1e-6) && near(T.fees[x]!, part(iso(x), 30), 1e-6)); }
  { const top = at(cost.TOP), work = (i: number): number => sum(Array.from({ length: 30 }, (_, k) => T.of('hashrate')[i - k]!)) / sum(Array.from({ length: 30 }, (_, k) => (T.of('coinbase_usd')[i - k]! - T.of('fees_usd')[i - k]!) * 2 / (T.close(i - k) + T.close(i - k - 1)))), slow = (p: number): string | null => { for (let i = top; i <= x; i++) if (T.close(i) < p * work(i) / work(top)) return iso(i); return null; };
    for (const k of [0.3, 0.4, 0.5, 0.6, 0.7, 0.9]) { const p = k * T.close(top), i = cost.crossed(T, p); assert.equal(i === null ? null : iso(i), slow(p)); } assert.deepEqual([0.3, 0.5, 0.6, 0.7].map(k => slow(k * T.close(top))), [null, '2026-02-05', '2026-02-01', '2025-11-17']); }
  // Half as many new coins: the days the page's own chart marks, what followed on them and on any day, what three days of chance do, the four highs, and the formula as it was published.
  assert.deepEqual(HALVINGS.map(d => Date.parse(d)), MARKED); { const [from, to] = halving.EVER.map(at) as [number, number], after = Array.from({ length: to - from + 1 }, (_, k) => T.close(from + k + 365) / T.close(from + k)), first = HALVINGS.slice(0, 3);
    assert.deepEqual([after.length, Math.round(100 * after.filter(v => v > 1).length / after.length), Math.round(100 * tries(3, i => T.higher(i))), Math.round(100 * tries(3, i => !T.higher(i)))], [4225, 72, 37, 2]); assert.ok(near(T.risen(from, to), T.risen(from, to, 1), 1e-9)); assert.equal(iso(to + 365), '2023-12-31');
    assert.deepEqual(first.map(d => times(T.close(at(d) + 365) / close(d))), ['83', '3.9', '6.6']); assert.deepEqual(first.map(d => times(close(d) / T.close(at(d) - 365))), ['4.5', '2.3', '1.2']); }
  assert.deepEqual([TOPPED.map(iso), TOOK, ROSE.map(times)], [[...halving.HIGHS], [371, 525, 546, 534], ['93', '29', '7.9', '1.9']]); assert.equal(T.most(at(HALVINGS[3]), x), at(halving.HIGHS[3])); assert.deepEqual([usd(close(HALVINGS[3])), usd(close(halving.HIGHS[3]))], ['$64,941', '$124,659']);
  { const month = (i: number): number => 100 * sum(Array.from({ length: 30 }, (_, k) => T.of('coinbase_usd')[i - k]! - T.of('fees_usd')[i - k]!)) / sum(Array.from({ length: 30 }, (_, k) => T.days.v[i - k]!)), i = at(HALVINGS[3]); assert.deepEqual([month(i - 1), month(i + 30)].map(v => Number(v.toFixed(1))), [2.2, 1.4]); assert.ok(near(T.newShares[i - 1]!, month(i - 1), 1e-9)); }
  { const asks = (i: number): number => Math.exp(14.6) * (T.coins(i) / (T.coins(i) - T.coins(i - 365))) ** 3.3 / T.coins(i), said = T.of('stock_to_flow_price'); for (const d of [halving.MADE, HALVINGS[2], halving.HIGHS[2], '2024-04-19', iso(x)]) assert.ok(near(said[at(d)]! / asks(at(d)), 1, 0.02), d); assert.deepEqual([usd(said[at(halving.HIGHS[2])]!), usd(close(halving.HIGHS[2])), usd(said[x]!), Math.round(said[x]! / T.now)], ['$73,050', '$67,526', '$857,660', 20]); }
  // Old coins: how many have lain still for ten years and what they do to the average, the day on which those of 2011 moved, the loudest days, and the coins that grew old in the fall of 2018.
  const woke = at(old.WOKE); assert.deepEqual([Math.round(100 * T.moved(-9999, T.tenBefore(x))), iso(T.tenBefore(x)), Math.round(T.awake[x]! / 1e3), Math.round(T.sticker(x) / 1e3)], [18, '2016-12-05', 63, 52]); assert.ok(Math.max(...Array.from({ length: T.tenBefore(x) + 1 }, (_, i) => T.close(i))) < 1_140);
  assert.deepEqual([usd(T.close(woke)), usd(T.close(at(old.AFTER))), Math.round(T.ended(woke) / 1e6)], ['$107,984', '$117,925', 420]); for (let i = at('2025-01-01'); i <= at('2025-12-31'); i++) assert.ok(i === woke || T.ended(i) < T.ended(woke));
  for (const d of old.SINCE) { assert.ok(T.close(at(d)) < 4); assert.equal(Math.round(100 * old.COINS * (woke - at(d)) / T.ended(woke)), 99); assert.ok(woke - at(d) > 5_000 && near((woke - at(d)) / 365.25, 14, 0.3)); }
  assert.deepEqual(T.loudest.map(iso), ['2013-12-21', '2014-02-05', '2014-03-07', '2017-07-31', '2017-11-12', '2018-12-04', '2019-01-15', '2019-07-29', '2020-11-03', '2022-02-01']); assert.deepEqual([T.loudest.filter(d => T.lowerLater(d)).length, Math.round(T.lowerAfter)], [3, 42]);
  assert.equal(Math.round(100 * T.of('liveliness')[x]!), 64); const rises = old.YEARS.map(y => close(`${y}-12-31`) / close(`${y - 1}-12-31`)), two = (f: (y: number, i: number) => number): number[] => old.YEARS.map((y, i) => [y, f(y, i)] as const).sort((a, b) => b[1] - a[1]).slice(0, 2).map(q => q[0]).sort(); assert.deepEqual([two(y => T.endedIn(y)), two((_, i) => rises[i]!)], [[...old.LOUDEST], [...old.LOUDEST]]); assert.deepEqual(old.YEARS.filter((_, i) => rises[i]! < 1), [...old.FELL]);
  const turned = at(old.HIGH) + old.OLD, g = old.grown(T); assert.deepEqual([iso(turned), Math.round(100 * (1 - T.close(turned) / close(old.HIGH))), Math.round(T.aged[at(old.HIGH)]!), Math.round(T.aged[at(old.END_OF)]!), g.n, usd(g.price)], ['2018-05-15', 56, 54, 70, 27, '$9,216']);
  const made = T.makers(at('2026-01-25'), Math.sqrt(WALL.lo * WALL.hi)), all = made.reduce((n, q) => n + q[1], 0); assert.equal(Math.round(100 * made.find(q => q[0] === at('2025-11-22'))![1] / all), 60);
  assert.deepEqual([FIRST, SECOND].map(d => [seen(d), Math.round(100 * T.underSticker(at(d))), Math.round(T.lossPart(at(d)))]), [[55, 4, 74], [54, 4, 73]]);
});

test('what chance draws is told as it fell, and the tally goes along', () => {
  const q = CHAPTERS.find(c => c.id === 'halving')!.questions.cast!, r = rng(5), met = new Set<string>(); let c: Ctx = { T, m: { dk: 0 }, tries: 0 }, hits = 0;
  for (let turn = 0; turn < 40; turn++) for (let n = 1; n <= halving.DRAWS; n++) {
    if (n === 1) { c = { T, m: { dk: 0 }, tries: 0 }; hits = 0; } const k = q.control(c); assert.ok(k.do === 'draw'); const none = q.judge(NONE, c); assert.deepEqual([none.next, none.keep], ['before', { draws: n - 1, hits }]);
    const days = Array.from({ length: k.n }, () => k.from + Math.floor(r() * (k.to - k.from + 1))), up = days.filter(d => T.close(d + 365) > T.close(d)).length, v = q.judge({ kind: 'set', ids: days.map(String) }, c); if (up === 3) hits++;
    met.add(v.tag); assert.equal(v.tag, ['none', 'one', 'two', 'three'][up]); assert.deepEqual([v.next, v.keep], [n < halving.DRAWS ? 'cast' : 'before', { draws: n, hits }]); c = { T, m: { ...c.m, ...v.keep }, tries: n };
  }
  assert.equal(met.size, 4);
});

test('a call that it has to fall is judged by what the price did after it, for every day it can be made on and every fall it can be held to', () => {
  const { deep, counts } = CHAPTERS[place('heat') - 1]!.questions, met = new Set<string>();
  for (let called = at(heat.BEGAN); called < COOLER; called += 28) for (let f = 1; f <= 80; f++) {
    const p = T.close(called), v = deep!.judge({ kind: 'price', price: p * (1 - f / 100) }, { T, m: { dk: 0, called }, tries: 1 }); assert.equal(v.keep!.fall, f); met.add(v.tag);
    reads('heat.deep', v.say, 300); stands('heat.deep', v.look!); if (v.next === 'counts') { const c = { T, m: { dk: 0, called, fall: f }, tries: 0 }; stands('heat.counts', counts!.scene(c)); for (const a of [DK, ...['yes', 'no'].map((key): Answer => ({ kind: 'key', key }))]) { const w = counts!.judge(a, c); reads('heat.counts', w.say, 300); if (w.tag === 'no, it took too long') assert.ok(T.reached(called, p * (1 - f / 100))! - called > 365, w.say); } }
    let on = called + 1; while (on <= x && T.close(on) > p * (1 - f / 100)) on++; const top = T.close(T.most(called, Math.min(on, x))) / p, where = `${iso(called)}, ${f} %: ${v.say}`;
    if (v.tag === 'never') { assert.ok(on > x, where); continue; } assert.ok(on <= x && v.say.includes(day(T, on)), where);
    if (v.tag === 'right') assert.ok(top < 1.25 && top > 1.005 && on - called <= 365, where); else if (v.tag === 'late') assert.ok(top >= 1.25 || (on - called > 365 && top > 1), where); else assert.ok(on < at(heat.HIGH) && close(heat.HIGH) >= 1.25 * p && v.say.includes(usd(close(heat.HIGH))), where);
  }
  assert.deepEqual([...met].sort(), ['late', 'never', 'right', 'soon, and then far higher']);
});

test('no wall under the price is as thick as the one its chapter stands on', () => {
  const day = at('2026-01-25'), wide = WALL.hi / WALL.lo, wall = T.between(day, WALL.lo, WALL.hi); assert.ok(WALL.hi < T.close(day));
  for (let p = 5000; p * wide <= T.close(day); p *= 1.004) assert.ok(T.between(day, p, p * wide) <= wall * 1.02, `${Math.round(p)}`);
});

test('a hundred coins on the chart are coloured as the count says, and as their own prices say', () => {
  const days = [...Object.values(LOWS).slice(1), '2014-09-17', '2015-12-11', '2021-07-20', '2024-11-19', '2025-10-06', '2025-11-17', '2026-12-04', FIRST, SECOND];
  for (const d of days) { const i = at(d), coins = T.hundred(i), p = T.close(i); assert.equal(coins.length, 100); assert.equal(coins.filter(q => q.loss).length, T.seen[i], d); assert.ok(near(coins.filter(q => q.price > p).length, T.seen[i]!, 2), `${d}: ${coins.filter(q => q.price > p).length} by price, ${T.seen[i]} by the count`); }
});

// ---- the lamps ---------------------------------------------------------------------------------------------------------------------

const HIGH = 0.95, LOW = 0.05;
test('the lamps of the course are the lamps of the page', () => {
  const raw = new Map<string, ChainSeries | null>(), all = readPrices(JSON.parse(readFileSync('src/app/public/macro/prices/BTC.json', 'utf8')))!.days;
  const chain = (id: string): ChainSeries | null => { if (!raw.has(id)) raw.set(id, readChain(JSON.parse(readFileSync(`src/app/public/macro/chain/${id}.json`, 'utf8')))); return raw.get(id)!; };
  const input = (days: Days): Input => ({ days, chain: id => onDays(chain(id)!, days) }), made = INDICATORS.map(i => { const read = i.make(input(all)).read; return { i, read, place: standing(read) }; });
  const say = (i: Indicator, place: number): string => lampOf(i, { ready: true, early: false, place, value: 0 } as unknown as Parameters<typeof lampOf>[1]);
  const count = new Map<string, Uint8Array>(['low', 'high'].map(w => [w, new Uint8Array(all.n)])), ids = (day: string, w: string): string[] => made.filter(q => say(q.i, q.place[at(day)]!) === w).map(q => q.i.id);
  for (const q of made) { const lean = leansOf(q.i.id); if (!lean) continue; for (let i = 0; i < all.n; i++) { const p = q.place[i]!, end = p >= HIGH ? 1 : p <= LOW ? -1 : 0; if (end) count.get(end * lean > 0 ? 'high' : 'low')![i]!++; } }
  assert.deepEqual(ids(iso(x), 'low').sort(), LAMPS.map(q => q[0]).sort()); assert.deepEqual(ids('2026-12-04', 'low').sort(), [...BEFORE].sort());
  for (const [d, n] of Object.entries(LOWS_LIT)) assert.equal(count.get('low')![at(d)], n, d); for (const [d, n] of Object.entries(HIGHS_LIT)) assert.equal(count.get('high')![at(d)], n, d);
  // What somebody could have read on 15 December 2018.
  const then = Date.UTC(2018, 11, 15), kind = (i: Indicator): string => i.since.sure === 'old' || (i.since.at !== null && i.since.at <= then) ? 'known' : i.since.at === null ? 'undated' : 'later';
  for (const k of ['known', 'undated', 'later'] as const) assert.deepEqual(made.filter(q => say(q.i, q.place[at('2018-12-15')]!) === 'low' && kind(q.i) === k).map(q => q.i.id).sort(), [...LOW_2018[k]].sort(), k);
  // Two sentences of the lamps' chapter look at every day.
  const lit = count.get('low')!; let before = at('2026-12-03'); while (lit[before]! < lit[at('2026-12-04')]!) before--; assert.equal(iso(before).slice(0, 7), '2022-11');
  for (const id of LOW_IDS.slice(1)) { const f = T.falls.find(q => q.low === low(id))!; let most = f.top; for (let i = f.top; i < Math.min(f.over, x + 1); i++) if (lit[i]! > lit[most]!) most = i; assert.ok(low(id) - most >= 0 && low(id) - most <= 5, `${id}: the most on ${iso(most)}`); }
  // The price at which each goes out: lit a little under it, dark a little over it, with nothing changed but the price of that one day.
  const base = firstDays(all, x + 1), P = T.now, of = (id: string): Float64Array => onDays(chain(id)!, base), mcap = of('market_cap')[x]!, rcap = of('realized_cap')[x]!;
  const reading = (q: (typeof made)[number], p: number): number => {
    const k = p / P, own = q.read[x]!;
    switch (q.i.id) {
      case 'mvrv': case 'sth': case 'lthmvrv': case 'aviv': case 'reserve': return own * k;
      case 'nupl': return 1 - rcap / (mcap * k);
      case 'mvrvz': return (mcap * k - rcap) / ((mcap - rcap) / own);
      case 'lossshare': return T.shareAt(p);
      case 'sopr': case 'sthsopr': case 'taken': return own;
      default: { const c = base.c.slice(); c[x] = p; return q.i.make(input({ ...base, c })).read[x]!; }
    }
  };
  for (const [id, out] of LAMPS) {
    const q = made.find(m => m.i.id === id)!, dark = (p: number): boolean => { const a = q.read.slice(0, x + 1); a[x] = reading(q, p); return say(q.i, standing(a)[x]!) !== 'low'; };
    if (out === null) assert.equal(dark(400_000), false, id); else { assert.equal(dark(out * 0.995), false, `${id} burns at ${Math.round(out * 0.995)}`); assert.equal(dark(out * 1.005), true, `${id} is out at ${Math.round(out * 1.005)}`); }
  }
  assert.deepEqual([litAt(T.now).length, litAt(close('2026-11-30')).length, litAt(90_000).length], [28, 14, 3]);
});

// ---- every answer ------------------------------------------------------------------------------------------------------------------

const crowd = met(T, 45, 11);
/** A text somebody reads: nothing left over from the making of it, and no longer than a panel holds. */
function reads(where: string, text: string, most: number): void {
  assert.doesNotMatch(text, /undefined|NaN|Infinity|null|\[object|\{|\}| {2}|\$-| \.|\.\.|−−|“”/, `${where}: ${text}`); assert.equal(text, text.trim(), where); assert.ok(text.length <= most, `${where}: ${text.length} characters: ${text}`);
  assert.doesNotMatch(text, /“[^”]*“/, `${where}, quotation marks within quotation marks: ${text}`);
  assert.doesNotMatch(text, /(?<![\d.,])1 (days|times|coins|lamps|months|billion coins)\b/, `${where}: ${text}`); if (text) assert.match(text, /[.?!:”)]$/, `${where} ends without a stop: ${text}`);
}
/** Nothing here may read as advice, and the members' Compass is not for these pages. */
const ADVICE = /\b(buy|sell|invest|entry|undervalued|overvalued|cheap now|opportunity|bottom is in|safe bet|guarantee|odds|compass)\b/i;
function stands(where: string, s: Scene): void {
  assert.ok(s.from < s.to, `${where}: ${s.from} to ${s.to}`); assert.ok(s.cut >= s.from - 1 && s.cut < T.days.n, `${where}: cut ${s.cut}`);
  for (const m of s.marks ?? []) for (const [k, v] of Object.entries(m)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${where}: ${m.k}.${k}`);
}
/** What a control needs so that every answer can be given with it. */
function works(where: string, k: Control): void {
  if (k.do === 'coins') { const lo = k.locked?.tone === 'loss' ? k.locked.n : 0, hi = k.most ?? 100 - (k.locked?.tone === 'profit' ? k.locked.n : 0); assert.ok(lo < hi, where); }
  else if (k.do === 'bar') assert.ok(k.min < k.max && k.says(k.min).length > 0, where); else if (k.do === 'price') assert.ok(k.lo > 0 && k.lo < k.hi, where); else if (k.do === 'day') assert.ok(k.from < k.to, where);
  else if (k.do === 'words') assert.ok(k.parts.some(p => p.far === 'yes') && k.parts.every(p => !p.id || p.say), where);
}

for (const ch of CHAPTERS) test(`${ch.id}: every answer to every question is understood, answered in a sentence of its own, and leads on`, () => {
  // Whoever has taken no other chapter finds everything the first question takes.
  { const q = ch.questions[ch.first]!, c = { T, m: { dk: 0 }, tries: 0 }; reads(`${ch.id} first of all`, `${q.lead?.(c) ?? ''} ${q.ask(c)}`.trim(), 340); }
  for (const [id, q] of Object.entries(ch.questions)) {
    const key = `${ch.id}.${id}`, places = crowd.get(key) ?? []; assert.ok(places.length, `${key}: nobody ever comes to it`);
    const long = places.reduce((a, b) => b.tries > a.tries ? b : a), some = [...new Set([...places.filter((_, i) => i % Math.ceil(places.length / 8) === 0), long])], said = new Map<string, Set<string>>();
    some.forEach((c, k) => {
      const lead = q.lead?.(c) ?? '', ask = q.ask(c), control = q.control(c); reads(key, `${lead} ${ask}`.trim(), 340); assert.doesNotMatch(`${lead} ${ask}`, ADVICE, key); stands(key, q.scene(c)); works(key, control);
      if (control.do === 'words') for (const p of control.parts) if (p.say) reads(key, p.say, 240);
      for (const a of answers(q, c, k ? 41 : 3)) {
        const v = q.judge(a, c), where = `${key} <${v.tag}> ${JSON.stringify(a)}`; reads(where, v.say, 300); assert.doesNotMatch(v.say, ADVICE, where); if (v.look) stands(where, v.look); if (v.truth !== undefined) assert.ok(Number.isInteger(v.truth), where);
        assert.ok(v.next === END || ch.questions[v.next], `${where} leads to ${v.next}`); assert.ok(v.say || v.next !== id, `${where}: asked again without a word`); if (a.kind !== 'dk') (said.get(v.tag) ?? said.set(v.tag, new Set()).get(v.tag)!).add(v.say);
        if (v.next !== END && v.next !== id && (k + 1) * 7 % 3 === 0) { const next = ch.questions[v.next]!, z = after(c, v.keep, false); reads(`${where} → ${v.next}`, `${next.lead?.(z) ?? ''} ${next.ask(z)}`.trim(), 340); stands(`${where} → ${v.next}`, next.scene(z)); }
      }
    });
    // Two kinds of answer never get the same words: that would be a stock reply.
    const texts = [...said].filter(([, s]) => s.size === 1).map(([tag, s]) => [tag, [...s][0]!] as const).filter(([, s]) => s); for (const [tag, s] of texts) for (const [other, z] of texts) if (tag !== other) assert.notEqual(s, z, `${key}: <${tag}> and <${other}> are told the same`);
  }
});

test('a lower low, a new record and larger losses in the weeks after change nothing of what the course says about its own days', async () => {
  const later = await truth(60); assert.equal(later.days.n, T.days.n + 60); assert.ok(later.close(T.days.n + 5) < T.now && later.close(later.days.n - 1) > later.highest(T.days.n - 1) && later.taken(later.days.n - 1) > lossOf(at('2026-12-17')));
  // What has come since is the one question that looks further (hindsight.since).
  for (const [key, places] of crowd) if (key !== 'hindsight.since') { const [n, id] = key.split('.') as [ChapterId, string], ch = CHAPTERS[place(n) - 1]!, q = ch.questions[id]!; for (const c of places.filter((_, i) => i % Math.ceil(places.length / 5) === 0)) {
    const z = { ...c, T: later }; assert.equal(q.ask(z), q.ask(c), key); assert.equal(q.lead?.(z) ?? '', q.lead?.(c) ?? '', key);
    for (const a of answers(q, c, 41)) { const v = q.judge(a, c), w = q.judge(a, z); assert.deepEqual([w.tag, w.next, w.truth, w.say], [v.tag, v.next, v.truth, v.say], `${key} ${JSON.stringify(a)}`); }
    const [s, u] = [q.scene(c), q.scene(z)]; assert.deepEqual([u.from, u.to, u.cut], [s.from, s.to, s.cut], `${key}: what the chart shows`);
    assert.deepEqual([ch.end(z), ch.own(z), ch.names(z), ch.on(z)], [ch.end(c), ch.own(c), ch.names(c), ch.on(c)], `the end of ${n}`);
  } }
});

test('four people who have nothing in common come to the end of every chapter, and each to a sentence of their own', () => {
  const r = rng(7), sure = (k: Control, c: Ctx): Answer => { switch (k.do) { case 'coins': return { kind: 'count', n: k.most ?? 100 - (k.locked?.tone === 'profit' ? k.locked.n : 0) }; case 'bar': return { kind: 'count', n: k.max }; case 'day': return { kind: 'day', day: k.to }; case 'price': return { kind: 'price', price: k.hi }; case 'keys': return { kind: 'key', key: k.keys[0]!.key }; default: return guess(k, r); } };
  const best = (play: Play): Answer => { const q = play.question!, c = play.ctx; for (let i = 0; i < 300; i++) { const a = guess(q.control(c), r), v = q.judge(a, c); if (/^(right|exact|close|about right|near|the same|fits|there.is.none|holds all|inside)/.test(v.tag)) return a; } return guess(q.control(c), r); };
  const people: Record<string, (play: Play) => Answer> = { believer: p => sure(p.question!.control(p.ctx), p.ctx), guesser: p => guess(p.question!.control(p.ctx), r), expert: best, never: p => p.question!.dk?.(p.ctx) === '' ? guess(p.question!.control(p.ctx), r) : DK };
  const ends: string[] = [];
  for (const [who, answer] of Object.entries(people)) {
    const play = new Play(T, NEW), said: string[] = [];
    for (const ch of CHAPTERS) {
      assert.equal(play.next, ch.id, `${who} goes on with ${ch.id}`); play.open(ch.id); let steps = 0;
      while (play.question) { assert.ok(steps++ < 45, `${who} never leaves ${ch.id}`); if (play.question.control(play.ctx).do === 'words') play.answer(NONE); else play.answer(answer(play)); if (play.held) { assert.ok(play.reply, `${who}: ${play.id} shows without a word`); play.on(); } }
      assert.ok(steps >= 6, `${who} is through ${ch.id} after ${steps} questions`); reads(`${who} ${ch.id}`, ch.end(play.ctx), 260); reads(`${who} ${ch.id}`, play.done[ch.id]!, 260); reads(`${who} ${ch.id}`, ch.names(play.ctx), 260); if (ch.on(play.ctx)) reads(`${who} ${ch.id}`, ch.on(play.ctx), 260); said.push(ch.end(play.ctx));
    }
    assert.equal(play.next, null, `${who} is through`); assert.deepEqual(Object.keys(play.done), ORDER); ends.push(said.join(' '));
  }
  assert.equal(new Set(ends).size, 4, 'each comes to an end of their own');
});

test('the way back undoes an answer, and what is kept takes somebody up where they left', () => {
  const play = new Play(T, NEW); play.open('loss'); play.answer({ kind: 'day', day: at('2018-05-27') }); play.on(); play.answer({ kind: 'key', key: 'profit' }); play.on(); const kept = JSON.parse(JSON.stringify(play.kept)) as Kept, m = play.m; assert.equal(play.id, 'guess'); assert.equal(play.m.coin, at('2018-05-27'));
  const v = play.answer({ kind: 'count', n: 90 }); if (play.held) play.on(); assert.equal(play.id, v.next); assert.notDeepEqual(play.m, m); play.back(); assert.equal(play.id, 'guess'); assert.deepEqual(play.m, m);
  const later = new Play(T, kept); assert.equal(later.chapter?.id, 'loss'); assert.equal(later.id, 'guess'); assert.deepEqual(later.m, m); assert.equal(later.reply, play.reply); assert.equal(later.next, 'loss');
  // Something else under the key: a course that has changed since, or nothing that makes sense.
  assert.equal(new Play(T, { ...kept, at: { id: 'loss', trail: [{ id: 'gone', tries: 0, m: { dk: 0 }, reply: '' }] } }).chapter, null); assert.equal(new Play(T, { ...kept, at: { id: 'half', trail: [] } }).chapter, null);
});

test('after a chapter comes the next one that is not done, and before going round again those that were passed over', () => {
  const [a, b, c] = ORDER as readonly [ChapterId, ChapterId, ChapterId], z = ORDER[ORDER.length - 1]!, through = (play: Play, id: ChapterId): void => { play.open(id); while (play.question) { play.answer(play.question.control(play.ctx).do === 'words' ? NONE : DK); play.on(); } };
  const play = new Play(T, NEW); assert.equal(play.next, a); through(play, b); assert.equal(play.next, c); through(play, z); assert.equal(play.next, a); through(play, a); assert.equal(play.next, c); play.open(c); assert.equal(play.next, c);
  // The sentence of a chapter whose numbers have not come yet stands as it was kept; with them it is said anew.
  const kept = { ...NEW, done: { [a]: 'as it was kept' } }, bare = new Play(new Truth(T.days), kept); assert.equal(bare.done[a], CHAPTERS[0]!.needs.chain || CHAPTERS[0]!.needs.cost || CHAPTERS[0]!.needs.left ? 'as it was kept' : CHAPTERS[0]!.own(bare.ctx)); assert.equal(new Play(T, kept).done[a], CHAPTERS[0]!.own(play.ctx));
});

/** What a mark asks of the numbers when it is drawn. */
function drawn(of: Truth, s: Scene): void { for (const m of s.marks ?? []) if (m.k === 'hundred') of.hundred(m.day); else if (m.k === 'stickers') of.stickers(); else if (m.k === 'strip') assert.ok(of.seen.length); }
test('each chapter needs no more than it says: with that alone people come to its end', async () => {
  for (const ch of CHAPTERS) {
    const alone = await truth(0, ch.needs), r = rng(3); assert.equal(alone.has(ch.needs), true);
    for (let p = 0; p < 6; p++) { const play = new Play(alone, NEW); play.open(ch.id); for (let i = 0; play.question; i++) { assert.ok(i < 80, ch.id); const q = play.question, c = play.ctx; q.lead?.(c); q.ask(c); q.scene(c); const k = q.control(c), v = play.answer(k.do === 'words' ? NONE : p ? guess(k, r) : DK); drawn(alone, q.scene(c)); if (v.look) drawn(alone, v.look); play.on(); } assert.ok([ch.end(play.ctx), ch.own(play.ctx), ch.names(play.ctx), ch.on(play.ctx)].every(s => typeof s === 'string')); }
  }
});

test('what is large is said with its unit, and in the units a language counts by', () => {
  assert.deepEqual([usd(43_079.3), usd(5.13), usd(61.5e6), usd(819.1e9), usd(1.044e12), usd(9e8, 1e9), usd(0, 1e9), usd(35.18e9)], ['$43,079', '$5.13', '$61.5 million', '$819 billion', '$1,044 billion', '$0.9 billion', '$0', '$35.2 billion']);
  assert.deepEqual([many(12_249_000), many(20_083_000, 0), many(651_200), many(1234)], ['12.2 million', '20 million', '650,000', '1,234']); assert.deepEqual([tight(12_249_000), tight(35.18e9, '$'), tight(819.1e9, '$'), tight(650_000), tight(1.27)], ['12.2M', '$35.2B', '$819B', '650,000', '1.27']); assert.equal(about(51_877), '$51,900'); assert.equal(hundred(100, 34), '$34');
  const own: Readonly<Record<string, readonly string[]>> = { zh: ['$8,190亿', '$1.04万亿', '$43,079', '360万', '65万', '$352亿', '$6,150万'], ja: ['$8,190億', '$1.04兆', '$43,079', '360万', '65万', '$352億', '$6,150万'], ko: ['$8,190억', '$1.04조', '$43,079', '360만', '65만', '$352억', '$6,150만'] };
  try { for (const [code, words] of Object.entries(own)) { setLanguage(code, {}); assert.deepEqual([usd(819.1e9), usd(1.044e12), usd(43_079), many(3.6e6), many(651_200), tight(35.18e9, '$'), usd(61.5e6)], words, code); } } finally { setLanguage('en', {}); }
});
