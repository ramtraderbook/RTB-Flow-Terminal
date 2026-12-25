import { t } from '../../../i18n.ts';
import { change, day, hundred, join, near, pct, short, tight, usd } from '../say.ts';
import { END, type Chapter, type Ctx, type Mark, type Scene, type Verdict } from '../types.ts';

/** "Fewer coins at a loss: people are recovering." The count falls when a coin moves, not when a loss is healed; and a coin may move without anybody letting go. */
const at = (c: Ctx, iso: string): number => c.T.at(iso);
const sceneOf = (c: Ctx, a: string, b: string, cut: string, marks: readonly Mark[], more: Partial<Scene> = {}): Scene => ({ from: at(c, a), to: at(c, b), cut: at(c, cut), marks, ...more });
const P = '2014-09-17', Q = '2015-12-11', TOP = '2013-12-04', R = '2024-11-19', S = '2025-11-17', D0 = '2026-12-06', D1 = '2026-12-20', MOST = '2026-12-17';
const price = (c: Ctx, iso: string): string => usd(c.T.close(at(c, iso)));
const level = (c: Ctx, iso: string): Mark => ({ k: 'line', price: c.T.close(at(c, iso)), words: price(c, iso) });
const flag = (c: Ctx, iso: string, count = true): Mark => ({ k: 'flag', day: at(c, iso), words: count ? t('{day}: {n} of 100', { day: short(c.T, at(c, iso)), n: c.T.seen[at(c, iso)]! }) : short(c.T, at(c, iso)) });
/** The two days with one price, and the days between. */
const pair = (c: Ctx, marks: readonly Mark[] = [], both = true): Scene => sceneOf(c, '2013-09-15', '2015-12-31', Q, [level(c, P), flag(c, P), flag(c, Q, both), ...marks]);
const sticker = (c: Ctx, i: number, now: number): Mark => ({ k: 'coin', day: i, loss: c.T.close(i) > now, words: `${short(c.T, i)} · ${usd(c.T.close(i))}` });
const counts = (c: Ctx): { a: number; b: number } => ({ a: c.T.seen[at(c, P)]!, b: c.T.seen[at(c, Q)]! });
const taken = (c: Ctx, from: string, to: string): number => { let sum = 0; for (let i = at(c, from) + 1; i <= at(c, to); i++) sum += c.T.taken(i); return sum; };
const mirror = (c: Ctx, marks: readonly Mark[] = [], both = false): Scene => sceneOf(c, '2024-09-01', '2025-12-15', S, [level(c, R), flag(c, R), flag(c, S, both), ...marks]);
const above = (c: Ctx): number => Math.round(100 * c.T.over(at(c, R) + 1, at(c, S) - 1, c.T.close(at(c, R))) / (at(c, S) - at(c, R) - 1));
const losses = (c: Ctx): Mark => ({ k: 'bars', tone: 'loss', words: t('losses taken each day'), says: v => tight(v, '$'), at: at(c, MOST), of: Array.from({ length: at(c, D1) - at(c, D0) + 1 }, (_, i) => [at(c, D0) + i, c.T.taken(at(c, D0) + i)] as const) });
const december = (c: Ctx, marks: readonly Mark[] = []): Scene => sceneOf(c, '2026-11-20', '2026-12-21', D1, [{ k: 'flag', day: at(c, D0), words: `${near(c.T, at(c, D0))} · ${price(c, D0)}` }, { k: 'flag', day: at(c, D1), words: `${near(c.T, at(c, D1))} · ${price(c, D1)}` }, ...marks]);
/** 650,000: how many fewer were at a loss, in round tens of thousands. */
const fewer = (c: Ctx): string => (Math.round((c.T.lost(at(c, D0)) - c.T.lost(at(c, D1))) / 1e4) * 1e4).toLocaleString('en-US');
/** What is known of those weeks, whichever way somebody comes to it. */
const known = (): string => t('We know this about those weeks. Upbit moved its own coins on the 10th, and Coinbase had said it would move more of its coins to new wallets from the 16th on.');

export const chapter: Chapter = {
  id: 'fewer', belief: () => t('Fewer coins at a loss: people are recovering.'), first: 'same',
  about: () => t('A rising price can lower that count. What else can?'),
  needs: { chain: ['supply_in_profit_share', 'circulating_supply', 'realized_loss_sum_24h'], left: true }, open: true,
  questions: {
    same: {
      lead: c => join(c.m.coin === undefined && !c.m.worst && c.m.limit === undefined && t('Every coin wears a sticker with the price from the day it last moved. If that’s above the price now, the coin is at a loss.'), t('A coin costs {price} on {day}, with {n} of 100 coins at a loss.', { day: day(c.T, at(c, P)), price: price(c, P), n: counts(c).a })),
      ask: c => t('Fifteen months later, on {day}, the price is back where it was, at {price}. How many of 100 are at a loss now?', { day: day(c.T, at(c, Q)), price: price(c, Q) }),
      control: c => ({ do: 'coins', mark: { at: counts(c).a, words: short(c.T, at(c, P)) } }), scene: c => pair(c, [], false),
      judge(a, c) {
        const { a: before, b: n } = counts(c), look = pair(c), w = { n, before }; if (a.kind !== 'count') return { tag: 'dk', next: 'still', say: t('Let’s look at a single coin instead.') };
        const q = { ...w, g: a.n }; if (a.n === n) return { tag: 'exact', next: 'helped', truth: n, look, say: t('Exactly {n}. Why did the count fall?', q) };
        if (a.n < before - 5) return { tag: 'fewer', next: 'helped', truth: n, look, say: t('Yes, fewer, {n}. What brought the count down?', q) };
        return a.n <= before + 5 ? { tag: 'the same', next: 'move', truth: n, look, say: t('With {g}, you expect the same price to leave the count much as before. That would happen if no coin had moved, yet it’s {n}.', q) } : { tag: 'more', next: 'still', truth: n, look, say: t('You picked {g}. Does a long wait push the count up? It’s {n}.', q) };
      },
    },
    helped: {
      ask: c => t('Maybe a higher price in between let coins out. Pick a day between the two dates when the price closed above {price}.', { price: price(c, Q) }),
      control: c => ({ do: 'day', from: at(c, P) + 1, to: at(c, Q) - 1, none: true }), scene: c => pair(c),
      judge(a, c) {
        const none = t('There’s no such day. None of the {n} days in between had a higher close, so the price can’t be what made the count fall.', { n: at(c, Q) - at(c, P) - 1 });
        if (a.kind === 'day' && !c.tries) return { tag: 'a day', next: 'helped', say: t('{price} on {day} is lower. Try another.', { day: day(c.T, a.day), price: usd(c.T.close(a.day)) }) };
        return { tag: a.kind === 'none' ? 'there-is-none' : a.kind === 'day' ? 'a-second-one' : 'dk', next: 'move', say: a.kind === 'day' ? join(t('On {day}, {price} is lower again.', { day: day(c.T, a.day), price: usd(c.T.close(a.day)) }), none) : none };
      },
    },
    still: {
      ask: c => t('Follow one coin that moved on {top} at {high}. On {a}, it’s at a loss. What about on {b}, at the same price, if it stayed still?', { top: day(c.T, at(c, TOP)), high: price(c, TOP), a: day(c.T, at(c, P)), b: day(c.T, at(c, Q)) }),
      control: () => ({ do: 'keys', keys: [{ key: 'still', words: t('Still at a loss') }, { key: 'no', words: t('No longer') }] }), scene: c => pair(c, [sticker(c, at(c, TOP), c.T.close(at(c, Q)))], c.tries > 0),
      judge(a, c) {
        const w = { ...counts(c), high: price(c, TOP), now: price(c, Q) }, next = 'move';
        if (a.kind !== 'key') return { tag: 'dk', next, say: t('This coin still wears a {high} sticker, and the price is {now}, so it’s at a loss by just as much. Yet the count fell from {a} to {b}.', w) };
        return a.key === 'still' ? { tag: 'still', next, say: t('Yes, still at a loss, by just as much. Waiting never changes a sticker. Even so, the count fell from {a} to {b}.', w) } : { tag: 'no longer', next, say: t('Nothing changed for this coin. With {high} on its sticker while the price is {now}, it remains at a loss. Yet the count went from {a} to {b}.', w) };
      },
    },
    move: {
      ask: c => t('Try getting this coin out of the count yourself. It moved on {top} at {high}. Without changing the price, get it out by {b}. Pick the day it moves.', { top: day(c.T, at(c, TOP)), high: price(c, TOP), b: day(c.T, at(c, Q)) }),
      control: c => ({ do: 'day', from: at(c, TOP) + 1, to: at(c, Q) }), scene: c => pair(c, [sticker(c, at(c, TOP), c.T.close(at(c, Q)))]),
      judge(a, c) {
        const goal = c.T.close(at(c, Q)), dk = at(c, '2015-01-14'), to = a.kind === 'day' ? a.day : dk, p = c.T.close(to), w = { day: day(c.T, to), p: usd(p), b: day(c.T, at(c, Q)), now: usd(goal) }, look = pair(c, [sticker(c, to, goal)]);
        if (a.kind !== 'day') return { tag: 'dk', next: 'gone', look, keep: { moved: dk }, say: t('A coin gets a new sticker only when it moves. If it moves on {day} at {p}, then on {b} it counts as a coin in profit.', w) };
        if (p < goal && to > at(c, P)) return { tag: 'lower', next: 'gone', look, keep: { moved: to }, say: t('Moving on {day} gives the coin a {p} sticker. On {b}, it counts as a coin in profit.', w) };
        if (c.tries >= 2) { const d = { ...w, day: day(c.T, dk), p: usd(c.T.close(dk)) }; return { tag: 'a third time', next: 'gone', look: pair(c, [sticker(c, dk, goal)]), keep: { moved: dk }, say: t('Not that day either. Let’s move the coin on {day} at {p} instead. On {b}, it counts as a coin in profit.', d) }; }
        if (p < goal) return { tag: 'lower, but too early', next: 'move', say: t('At {p} on {day}, the price is low enough. Still, the coin would already be out of the count on {a}, so it can’t have left later. Pick a day after {a}.', { ...w, a: day(c.T, at(c, P)) }) };
        return { tag: 'higher', next: 'move', say: t('Moving on {day} gives the coin a {p} sticker. That isn’t below {now}, so the coin doesn’t count as in profit. Try a day with a lower price.', w) };
      },
    },
    gone: {
      ask: c => t('Now the coin is out of the count. Where is the {loss} loss between {high} and {p}?', { loss: usd(Math.round(c.T.close(at(c, TOP))) - Math.round(c.T.close(movedOn(c)))), high: price(c, TOP), p: usd(c.T.close(movedOn(c))) }),
      control: () => ({ do: 'keys', keys: [{ key: 'gone', words: t('Gone') }, { key: 'before', words: t('With the one who let go') }, { key: 'after', words: t('With the one who has the coin') }] }),
      scene: c => pair(c, [sticker(c, movedOn(c), c.T.close(at(c, Q))), { k: 'drop', day: movedOn(c), from: c.T.close(at(c, TOP)), to: c.T.close(movedOn(c)), words: `−${pct(1 - c.T.close(movedOn(c)) / c.T.close(at(c, TOP)))} %`, tone: 'loss' }]),
      judge(a, c) {
        const w = { high: price(c, TOP), p: usd(c.T.close(movedOn(c))) }, next = 'mirror', shared = t('Between those two dates, {n} of 100 coins got a new sticker, and {sum} in losses were taken this way.', { sum: usd(taken(c, P, Q), 1e9), n: Math.round(100 * c.T.moved(at(c, P) + 1, at(c, Q), at(c, Q))) });
        if (a.kind !== 'key') return { tag: 'dk', next, say: join(t('Trace the coin from {high} down to {p}. That loss stayed with the one who let go. The count sees only the coin.', w), shared) };
        if (a.key === 'gone') return { tag: 'gone', next, say: join(t('The loss looks gone because the count forgot it. Yet someone started at {high} and let go at {p}. The loss was taken, not healed.', w), shared) };
        return a.key === 'before' ? { tag: 'the one who let go', next, say: join(t('Yes, and for good. The coin starts over with a new sticker, while the count watches only the coin.'), shared) } : { tag: 'the one who has it now', next, say: join(t('The new owner starts at {p} and has lost nothing. That loss stayed with the one who let go.', w), shared) };
      },
    },
    mirror: {
      ask: c => t('Now try the reverse. On {day}, a coin costs {price}, with {n} of 100 at a loss. A year later, the price is the same again. How many are at a loss now?', { day: day(c.T, at(c, R)), price: price(c, R), n: c.T.seen[at(c, R)]! }),
      control: c => ({ do: 'coins', mark: { at: c.T.seen[at(c, R)]!, words: short(c.T, at(c, R)) } }), scene: c => mirror(c),
      judge(a, c) {
        const n = c.T.seen[at(c, S)]!, before = c.T.seen[at(c, R)]!, w = { n, before }, look = mirror(c, [{ k: 'paint', tone: i => i > at(c, R) && i < at(c, S) ? c.T.close(i) > c.T.close(at(c, R)) ? 'loss' : null : null }], true), next = 'december';
        if (a.kind !== 'count') return { tag: 'dk', next: 'stick', say: t('Let’s check the days in between first.') };
        if (a.n <= 5) return { tag: 'as few', next: 'stick', say: t('Still almost none? Then hardly any coins can have moved while the price was higher in between.') };
        if (a.n <= 20) return { tag: 'too few', next, truth: n, look, say: t('More is right, in fact {n}. On most days that year, the price was above the line, so coins moving on those days got stickers above it. A higher price in between doesn’t take coins out of the count. It adds more.', w) };
        return a.n <= 50 ? { tag: 'about right', next, truth: n, look, say: t('It’s {n}. You worked out the reverse. On most days that year, the price was above the line, and coins moving on those days got stickers above it. A higher price in between doesn’t take coins out of the count. It puts more in.', w) } : { tag: 'too many', next, truth: n, look, say: t('Not quite that many, it’s {n}. The price was above the line on most days, yet most coins stayed still.', w) };
      },
    },
    stick: {
      ask: c => t('Look between those dates. On how many of 100 days did the price close above {price}?', { price: price(c, R) }),
      control: () => ({ do: 'bar', min: 0, max: 100, says: n => t('{n} of 100 days', { n }) }), scene: c => mirror(c),
      judge(a, c) {
        const n = above(c), w = { n, a: c.T.seen[at(c, R)]!, b: c.T.seen[at(c, S)]! }, look = mirror(c, [{ k: 'paint', tone: i => i > at(c, R) && i < at(c, S) ? c.T.close(i) > c.T.close(at(c, R)) ? 'loss' : null : null }], true), next = 'december', tail = t('Any coin that moved on one of those days got a sticker above the line. That’s how {a} of 100 became {b} at the same price.', w);
        if (a.kind !== 'count') return { tag: 'dk', next, truth: n, look, say: join(t('On {n} of them.', w), tail) };
        return a.n >= 60 ? { tag: 'most of them', next, truth: n, look, say: join(t('Most of that year, {n} of them.', w), tail) } : { tag: 'too few', next, truth: n, look, say: join(t('More than your guess, {n} of them.', w), tail) };
      },
    },
    december: {
      lead: c => t('At the same price, the count drops when losses are taken. Let’s test that on the two weeks after {day}.', { day: day(c.T, c.T.x) }),
      ask: c => t('On {a} the price was {pa}, and on {b} it was {pb}, with {n} fewer coins at a loss. Pick the day in between when the most losses were taken.', { a: near(c.T, at(c, D0)), pa: price(c, D0), b: near(c.T, at(c, D1)), pb: price(c, D1), n: fewer(c) }),
      control: c => ({ do: 'day', from: at(c, D0), to: at(c, D1) }), scene: c => december(c),
      judge(a, c) {
        const most = at(c, MOST), rise = pct(c.T.close(most) / c.T.close(most - 1) - 1), w = { most: near(c.T, most), sum: usd(c.T.taken(most), 1e9), rise }, look = december(c, [losses(c)]), next = 'what';
        if (a.kind !== 'day') return { tag: 'dk', next, look, say: t('Losses taken peaked on {most} at {sum}, more than on any day before. Yet the price rose {rise} % that day.', w) };
        if (a.day === most) return { tag: 'right', next, look, say: t('Yes, {most}, with {sum} in losses taken, more than on any day before. Yet the price rose {rise} %.', w) };
        const move = c.T.close(a.day) / c.T.close(a.day - 1) - 1, q = { ...w, day: near(c.T, a.day), x: change(move), y: usd(c.T.taken(a.day), 1e9) };
        return move < -0.01 ? { tag: 'a day of falling prices', next, look, say: t('You looked for a drop. On {day}, the price moved {x}, with {y} in losses taken. The most came on {most} at {sum}, more than on any day before. Yet the price rose {rise} %.', q) } : { tag: 'another day', next, look, say: t('On {day}, losses taken were {y}. The most came on {most} at {sum}, more than on any day before. Yet the price rose {rise} %.', q) };
      },
    },
    what: {
      ask: () => t('The largest losses taken up to then, and on a calm day. What could explain that?'),
      control: () => ({ do: 'keys', keys: [{ key: 'up', words: t('People gave up') }, { key: 'own', words: t('Somebody moved their own coins') }] }), scene: c => december(c, [losses(c)]),
      judge(a) {
        if (a.kind !== 'key') return { tag: 'dk', next: 'then', say: t('Start with the first thought, that people gave up. If so, an enormous number of coins changed hands.') };
        return a.key === 'up' ? { tag: 'people gave up', next: 'then', say: t('Follow that thought. If people gave up, an enormous number of coins changed hands.') } : { tag: 'their own coins', next: 'apart', say: join(t('That makes sense.'), known()) };
      },
    },
    then: {
      ask: () => t('What would you expect the price to do on a day like that?'),
      control: () => ({ do: 'keys', keys: [{ key: 'fall', words: t('Fall hard') }, { key: 'still', words: t('Hardly move') }] }), scene: c => december(c, [losses(c)]),
      judge(a, c) {
        const most = at(c, MOST), w = { rise: pct(c.T.close(most) / c.T.close(most - 1) - 1) }, next = 'apart';
        if (a.kind !== 'key') return { tag: 'dk', next, say: join(t('The price rose {rise} %.', w), known()) };
        return a.key === 'fall' ? { tag: 'fallen', next, say: join(t('Instead, the price rose {rise} %.', w), known()) } : { tag: 'hardly moved', next, say: join(t('The price rose {rise} %, so price alone doesn’t rule out people giving up.', w), known()) };
      },
    },
    apart: {
      lead: () => t('Those coins got new stickers and counted as losses taken, even though nobody had let go of them.'),
      ask: c => t('In those two weeks, {n} fewer coins were at a loss. Out of 100 of them, how many came from somebody who really gave up?', { n: fewer(c) }),
      control: () => ({ do: 'coins', of: { says: n => t('{n} of 100 gave up', { n }), is: n => t('{n} gave up', { n }) } }), scene: c => december(c, [losses(c)]),
      judge(a, c) {
        const next = 'words'; if (a.kind === 'count') return { tag: 'a number', next, say: t('Nobody can tell, not even this page. The chain shows that a coin moved, never why. This time, “I don’t know” was the right answer.') };
        return c.m.dk > 2 ? { tag: 'dk, as so often', next, say: t('And this time, “I don’t know” is the right answer. The chain shows that a coin moved, never why. Anyone giving you a number here made it up.') } : { tag: 'dk', next, say: t('“I don’t know” is the right answer. The chain shows that a coin moved, never why. Anyone giving you a number here made it up.') };
      },
    },
    words: {
      ask: () => t('Let’s revisit the sentence. Tap the words that claim too much.'),
      control: c => ({ do: 'words', parts: [
        { id: 'fewer', text: t('Fewer coins'), far: 'no', say: t('That much can be counted directly, so it stands.') }, { text: t('at a loss:') },
        { id: 'people', text: t('people'), far: 'yes', say: t('The count tracks coins, not people. Anyone who let go of one at a loss keeps that loss for good, and the count no longer sees them.') },
        { id: 'recovering', text: t('are recovering.'), far: 'yes', say: t('Only a higher price shrinks a loss on paper. From {a} to {b} at the same price, coins left the count by moving, not recovering.', { a: counts(c).a, b: counts(c).b }) },
      ] }),
      scene: c => pair(c), judge: (): Verdict => ({ tag: 'done', next: END, say: '' }),
    },
  },
  end: c => c.m.moved === undefined ? '' : t('We moved a coin out of the count at {p}, leaving {left} of every $100.', { p: usd(c.T.close(movedOn(c))), left: hundred(c.T.close(at(c, TOP)), c.T.close(movedOn(c))) }),
  own: () => t('Fewer coins at a loss at the same price means coins moved and got lower stickers. The chain never says why they moved.'),
  names: () => t('Many call the losses taken on a day “realized loss”, and the losses still on paper “unrealized loss”.'),
  on: () => t('A sticker only shows a coin’s last move, never why it moved. Even so, where many stickers sit close together, people say the price will hold.'),
};
function movedOn(c: Ctx): number { return c.m.moved ?? c.T.at('2015-01-14'); }
