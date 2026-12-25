import { t, tn } from '../../../i18n.ts';
import { indicator } from '../../catalog.ts';
import { history } from './worst.ts';
import { BEFORE, HIGHS_LIT, LAMPS, LOWS_LIT, LOW_2018, litAt } from '../lamps.ts';
import { about, day, join, month, near, pct, short, usd } from '../say.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "28 signals say low. They can't all be wrong." How many of them look at anything but the price, and when they were made. */
const at = (c: Ctx, iso: string): number => c.T.at(iso);
const sceneOf = (c: Ctx, a: string, b: string | number, cut: string | number, marks: readonly Mark[], more: Partial<Scene> = {}): Scene => { const i = (v: string | number): number => typeof v === 'string' ? c.T.at(v) : v; return { from: i(a), to: i(b), cut: i(cut), marks, ...more }; };
const IDS = LAMPS.map(q => q[0]), ALL = IDS.length, COPIES = LAMPS.filter(q => q[1] !== null).length, REST = ALL - COPIES, NOV = '2026-11-30', LOW = '2018-12-15', HIGH = '2025-10-06';
const lamps = (lit: readonly string[]): Mark => ({ k: 'lamps', lit, out: IDS.filter(id => !lit.includes(id)) });
const lampCount = (n: number): string => tn(n, '{n} lamp', '{n} lamps');
const nov = (c: Ctx): number => c.T.close(at(c, NOV));
/** The price line pulled to a price, with the lamps that are then still lit. */
const pulled = (c: Ctx, price: number, from = '2026-08-01'): Scene => sceneOf(c, from, c.T.x, c.T.x, [{ k: 'line', price, words: usd(Math.round(price)), tone: 'accent' }, lamps(litAt(price))], { reach: [100_000] });
/** From here on nothing goes out any more. */
const last = (): number => Math.ceil(Math.max(...LAMPS.map(q => q[1] ?? 0)) / 1000) * 1000;
const then2018 = (c: Ctx, sorted: boolean): Scene => sceneOf(c, '2017-06-01', '2019-04-15', LOW, [{ k: 'flag', day: at(c, LOW), words: `${short(c.T, at(c, LOW))} · ${usd(c.T.close(at(c, LOW)))}` }, sorted ? { k: 'lamps', lit: LOW_2018.known, half: LOW_2018.undated, out: LOW_2018.later } : { k: 'lamps', lit: [...LOW_2018.known, ...LOW_2018.undated, ...LOW_2018.later] }]);
const highs = (c: Ctx, all: boolean): Scene => history(c, (Object.keys(HIGHS_LIT) as (keyof typeof HIGHS_LIT)[]).map((d): Mark => ({ k: 'flag', day: at(c, d), words: d !== HIGH || all ? String(HIGHS_LIT[d]) : '?', tone: d === HIGH ? 'accent' : 'plain' })));
const own = (c: Ctx): readonly { at: number; words: string }[] => c.m.sure1 === undefined ? [] : [{ at: c.m.sure1, words: t('at first') }];

export const chapter: Chapter = {
  id: 'lamps', belief: () => t('28 signals say low. They can’t all be wrong.'), first: 'sure',
  about: () => t('Are 28 readings that agree really separate witnesses?'),
  needs: {}, open: true,
  questions: {
    sure: {
      lead: c => t('On {day}, {n} lamps on this page say “low”. Behind each lamp is an indicator that was as low as this on at most 5 of 100 days in its past.', { day: day(c.T, c.T.x), n: ALL }),
      ask: () => t('Seeing those lamps, how sure are you that the low is in?'),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 sure', { n }) }), scene: c => sceneOf(c, '2017-01-01', c.T.x, c.T.x, [lamps(IDS)]),
      judge(a) {
        if (a.kind !== 'count') return { tag: 'dk', next: 'back', say: t('Then treat those lamps as witnesses and question them first.') };
        const w = { s: a.n, n: ALL }, keep = { sure1: a.n };
        if (a.n >= 70) return { tag: 'sure', next: 'back', keep, say: t('{s} of 100. With {n} witnesses all agreeing, a court would be satisfied. Let’s question them.', w) };
        return a.n >= 30 ? { tag: 'half sure', next: 'back', keep, say: t('At {s} of 100, {n} lamps as witnesses still leave you unsure. Let’s question them.', w) } : { tag: 'hardly sure', next: 'pull', keep, say: a.n ? t('Only {s}, with {n} lamps as witnesses? Then you must think there’s a flaw in them. Let’s look for it.', w) : t('Not sure at all, with {n} lamps as witnesses? Then you must think something is wrong with them. Let’s see what.', w) };
      },
    },
    back: {
      lead: c => t('On {day}, {few} lamps were on. Five days later, after a {f} % fall in price, {n} lamps were lit.', { day: near(c.T, at(c, NOV)), few: LOWS_LIT[NOV], n: ALL, f: pct(c.T.now / nov(c) - 1) }),
      ask: c => t('What did those extra lamps see? Put only the price back to {price}, what a bitcoin cost on {day}. No coin moves, and nobody lets go. How many of the {n} stay lit?', { day: near(c.T, at(c, NOV)), price: about(nov(c)), n: ALL }),
      control: () => ({ do: 'bar', min: 0, max: ALL, says: lampCount }), scene: c => sceneOf(c, '2026-08-01', c.T.x, c.T.x, [lamps(IDS), { k: 'line', price: c.T.now, words: usd(c.T.now) }], { reach: [100_000] }),
      judge(a, c) {
        const n = litAt(nov(c)).length, w = { n }, shown = { next: 'pull', truth: n, look: pulled(c, nov(c)) }, tail = t('Half the lamps go out, even though only the price changed.');
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: join(t('That leaves {n} still lit.', w), tail) };
        if (a.n > n + 7) return { tag: 'too many', ...shown, say: join(t('You thought those lamps were looking at more than the price, yet only {n} stay lit.', w), tail) };
        return a.n >= n - 3 ? { tag: 'about right', ...shown, say: join(t('That leaves {n} still lit.', w), tail) } : { tag: 'too few', ...shown, say: t('Not so fast. For now, {n} lamps stay lit. The other half goes out, even though only the price changed.', w) };
      },
    },
    pull: {
      ask: () => t('Pull the price line up until no more lamps go out.'),
      control: c => ({ do: 'price', lo: c.T.now, hi: 100_000, start: c.T.now, live: price => pulled(c, price), says: price => `${usd(Math.round(price))} · ${lampCount(litAt(price).length)}`, until: price => litAt(price).length <= REST }),
      scene: c => pulled(c, c.T.now),
      judge(a) {
        const w = { price: usd(last()), rest: REST, copies: COPIES, n: ALL }, look = undefined, next = 'three';
        return a.kind === 'price' ? { tag: 'pulled', next, look, say: t('From {price} on, no more lamps go out. Only the price changed, yet {copies} of the {n} went dark.', w) } : { tag: 'dk', next, look, say: t('The chart pulls the price up for you. At {price}, {rest} stay lit, while the other {copies} went dark from the price alone.', w) };
      },
    },
    three: {
      ask: () => t('Three lamps are still lit. Tap one to see what it looks at.'),
      control: () => ({ do: 'lamps', ids: IDS }), scene: c => pulled(c, last()),
      judge(a, c) {
        const next = 'witness'; if (a.kind !== 'key') return { tag: 'dk', next, say: t('Those lamps all ask one question. When coins moved lately, were they at a gain or at a loss? At a loss.') };
        const i = indicator(a.key)!, w = { name: i.short(), asks: i.asks() };
        if (a.key === 'taken') return { tag: a.key, next, say: t('You tapped {name}. It asks whether coins that moved lately were at a gain or at a loss. Mostly at a loss. That’s about people, not the price.', w) };
        if (a.key === 'sopr') return { tag: a.key, next, say: t('You tapped {name}. It asks if coins that moved this week were worth more or less than their sticker. Less. That’s about people, not the price.', w) };
        if (a.key === 'sthsopr') return { tag: a.key, next, say: t('{name} is a twin of SOPR beside it. It looks at coins that moved lately after staying still for less than five months. Were they worth more or less than their sticker? Less.', w) };
        return !c.tries ? { tag: 'a dark lamp', next: 'three', say: t('You tapped {name}. It asks, “{asks}” That’s one of the {n} that went out from the price alone.', { ...w, n: COPIES }) } : c.tries < 3 ? { tag: 'another dark lamp', next: 'three', say: t('The {name} lamp asks, “{asks}” It’s dark too. Look for the three still lit.', w) } : { tag: 'a dark lamp, once more', next, say: t('That lamp, {name}, is also one of the {n} that went out. All three lit lamps ask one question. When coins moved lately, were they at a gain or at a loss? At a loss.', { ...w, n: COPIES }) };
      },
    },
    witness: {
      ask: () => t('Of those {n} lamps, how many witnesses do you have who don’t copy each other?', { n: ALL }),
      control: () => ({ do: 'bar', min: 1, max: ALL, says: n => tn(n, '{n} witness', '{n} witnesses') }), scene: c => pulled(c, last()),
      judge(a) {
        const next = 'highs', two = t('One tells you the price is low compared with its past. The other says whoever lets go now does so at a loss, mostly because the price is low.');
        if (a.kind !== 'count') return { tag: 'dk', next, keep: { witnesses: 2 }, say: join(t('Two at most.'), two) };
        const keep = { witnesses: a.n };
        if (a.n === 1) return { tag: 'one', next, keep, say: t('That’s strict. One witness says the price is low compared with its past. The three lit lamps might pass as a second, saying whoever lets go now does so at a loss. Still, that happens mostly because the price is low.') };
        if (a.n <= 3) return { tag: 'two or three', next, keep, say: join(t('Right around there.'), two) };
        return a.n < 10 ? { tag: 'a few', next, keep, say: t('Try naming them. Witness one says the price is low compared with its past. Witness two says whoever lets go now does so at a loss. A third is hard to find.') } : { tag: 'many', next, keep, say: t('{copies} of those lamps went dark from the price alone. They’re one witness wearing {copies} coats.', { copies: COPIES }) };
      },
    },
    highs: {
      ask: c => t('The lamps say “high” too. On the highest close of 2013, {a} did, then {b} in 2017, {d} in April 2021, and {e} in November 2021. How many did on the highest close of {month}?', { a: HIGHS_LIT['2013-12-04'], b: HIGHS_LIT['2017-12-16'], d: HIGHS_LIT['2021-04-13'], e: HIGHS_LIT['2021-11-08'], month: month(c.T, at(c, HIGH)) }),
      control: () => ({ do: 'bar', min: 0, max: 30, says: lampCount }), scene: c => highs(c, false),
      judge(a, c) {
        const n = HIGHS_LIT[HIGH], w = { n, b: HIGHS_LIT['2017-12-16'] }, shown = { next: 'when', truth: n, look: highs(c, true) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Only {n}. That’s down from {b} to {n}, so anyone waiting for the old number would have heard nothing.', w) };
        if (a.n <= n + 2) return { tag: 'about right', ...shown, say: t('It was {n}. As the swings grew smaller, fewer lamps reached the high marks of their own past. Will that keep going? Nobody knows.', w) };
        return a.n <= 12 ? { tag: 'too many', ...shown, say: t('Fewer, just {n}. Anyone waiting for 6, like in April 2021, would have heard nothing.', w) } : { tag: 'far too many', ...shown, say: t('Far fewer, only {n}. Anyone waiting for 17, as in 2013, would have missed both highs of 2021 and this one.', w) };
      },
    },
    when: {
      ask: c => t('Look at the low on {day}, where {n} lamps say “low”. How many of them could someone have read on that day?', { day: day(c.T, at(c, LOW)), n: LOW_2018.known.length + LOW_2018.undated.length + LOW_2018.later.length }),
      control: () => ({ do: 'bar', min: 0, max: LOW_2018.known.length + LOW_2018.undated.length + LOW_2018.later.length, says: lampCount }), scene: c => then2018(c, false),
      judge(a, c) {
        const w = { n: LOW_2018.known.length, most: LOW_2018.known.length + LOW_2018.undated.length, later: LOW_2018.later.length }, shown = { next: 'most', truth: w.n, look: then2018(c, true) };
        if (a.kind !== 'count') return { tag: 'dk', ...shown, say: t('Just {n} for certain, {most} at most. The other {later} were invented afterwards, by people looking back at that low.', w) };
        if (a.n > w.most) return { tag: a.n >= 25 ? 'nearly-all' : 'too-many', ...shown, say: a.n >= 25 ? t('Nowhere near that many. Only {n} for certain, {most} at most. The other {later} didn’t exist yet. People built them later, with that low in front of them.', w) : t('Fewer than that, {n} for certain and {most} at most. The other {later} came later, built by people who could already see that low.', w) };
        return { tag: 'about right', ...shown, say: t('There were {n} for certain, {most} at most. The other {later} came later. No wonder they light up at that low, since whoever built them could see it.', w) };
      },
    },
    most: {
      lead: () => t('You can say one thing for the lamps. At every low since 2015, the most were lit on the day of the lowest close, or a few days before.'),
      ask: c => t('Try waiting for the most. On {day}, {n} lamps are lit, more than on any day since November 2022. Is that the most?', { day: day(c.T, c.T.x - 1), n: BEFORE.length }),
      control: () => ({ do: 'keys', keys: [{ key: 'yes', words: t('Yes') }, { key: 'no', words: t('No') }, { key: 'nobody', words: t('Nobody can know') }] }), dk: () => '', scene: c => sceneOf(c, '2026-08-01', c.T.x, c.T.x - 1, [{ k: 'flag', day: c.T.x - 1, words: `${near(c.T, c.T.x - 1)} · ${usd(c.T.close(c.T.x - 1))}` }, { k: 'lamps', lit: BEFORE }]),
      judge(a, c) {
        const w = { n: ALL, f: pct(c.T.now / c.T.close(c.T.x - 1) - 1) }, look = sceneOf(c, '2026-08-01', c.T.x, c.T.x, [{ k: 'flag', day: c.T.x, words: `${near(c.T, c.T.x)} · ${usd(c.T.now)}` }, lamps(IDS)]), next = 'sure2', once = t('You only see which day had the most once the fall is over.');
        if (a.kind === 'key' && a.key === 'yes') return { tag: 'yes', next, look, say: join(t('The next day, {n} lamps were lit and the price was {f} % lower. Was {n} the most? Nobody on that day could tell.', w), once) };
        return a.kind === 'key' && a.key === 'no' ? { tag: 'no', next, look, say: join(t('Right, {n} lamps were lit the next day. Was that the most? Nobody on that day could tell.', w), once) } : { tag: 'nobody can know', next, look, say: join(t('Exactly. By the next day, {n} lamps were lit, and nobody could tell on that day either.', w), once) };
      },
    },
    sure2: {
      ask: c => t('Back to {day} once more, with the same {n} lamps lit. How sure are you now that the low is in?', { day: day(c.T, c.T.x), n: ALL }),
      control: c => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 sure', { n }), marks: own(c) }), scene: c => sceneOf(c, '2017-01-01', c.T.x, c.T.x, [lamps(IDS)]),
      judge(a, c) {
        const next = 'words'; if (a.kind !== 'count') return { tag: 'dk', next, say: t('After all we checked, that’s a fair answer. The lamps describe a day, not what comes next.') };
        const s = c.m.sure1, w = { s2: a.n, s1: s ?? 0 }, keep = { sure2: a.n };
        if (s === undefined) return { tag: 'for the first time', next, keep, say: t('{s2} of 100. Earlier you didn’t pick a number. Now you did, knowing what the lamps really say.', w) };
        if (a.n <= s - 8) return { tag: 'lower', next, keep, say: t('Down from {s1} to {s2}. Not one lamp changed, only how you count them.', w) };
        if (a.n >= s + 8) return { tag: 'higher', next, keep, say: t('Up from {s1} to {s2}? Something here must have convinced you. Name it, and check that it isn’t the price again.', w) };
        return { tag: 'the same', next, keep, say: s >= 50 ? t('Much the same, at {s2}. Then the 28 lamps were never what made you sure. It’s worth asking yourself what did.', w) : t('Much the same, at {s2}. So you never counted the lamps one by one.', w) };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'signals', text: t('28 signals'), far: 'yes', say: t('There are 28 lamps, but two witnesses at best.') }, { text: t('say') },
        { id: 'low', text: t('low.'), far: 'yes', say: t('This small word has two meanings. The price really is low compared with its past. Still, none of the lamps says this is the low.') }, { text: t('They') },
        { id: 'cant', text: t('can’t'), far: 'yes', say: t('They can be wrong. On {day}, {n} lamps said “low”, yet the price fell another {f} %.', { day: day(c.T, at(c, '2018-11-24')), n: LOWS_LIT['2018-11-24'], f: pct(c.T.toCome(at(c, '2018-11-24'))) }) },
        { id: 'all', text: t('all'), far: 'yes', say: t('Because the lamps look at the same thing, they end up right together or wrong together.') }, { text: t('be wrong.') },
      ] }),
      scene: c => sceneOf(c, '2017-01-01', c.T.x, c.T.x, [lamps(IDS)]), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => c.m.sure1 === undefined || c.m.sure2 === undefined ? t('Those {n} lamps give you two witnesses at best.', { n: ALL }) : t('At first you chose {s1} of 100, and {s2} at the end, with the same {n} lamps.', { s1: c.m.sure1, s2: c.m.sure2, n: ALL }),
  own: () => t('The price is low compared to its past, and 25 lamps just repeat that in 25 ways. None of them can tell you if this is the low.'),
  names: () => t('You’ll find every lamp’s indicator in this page’s bar, along with who published it and when.'),
  on: () => t('Afterwards, everyone can see which day was the low. Looking back, it was obvious. Was it? Next, you get a day of your own.'),
};
