/** The trader card's facts (positions/trader/model.ts): the service's answer, the record's order, a close's range, Hyperliquid's answers. The figures are made up. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeZone } from '../src/app/format.ts';
import { setUnits } from '../src/app/units.ts';
import { lifeOf, parseLives, rowOf } from '../src/app/positions/lives.ts';
import { DAY_MS, type Life } from '../src/app/positions/format.ts';
import { FavouriteRings } from '../src/app/positions/trader/favourites.ts';
import { allTimePnl, closeProfit, closeRange, curvePoint, fromHigh, liveKey, missingWhy, parseAccount, parsePortfolio, parseTrader, recordRows, shortAddress, stance, type Account, type Curve, type CurveSpan, type LifeKey, type TraderAnswer } from '../src/app/positions/trader/model.ts';
import { TraderCard, curveReading, curveTimeAt, liveRowFacts, type Clicked, type TraderRings } from '../src/app/positions/trader/card.ts';
import type { TraderSource } from '../src/app/positions/trader/source.ts';
import { paletteOf } from '../src/app/theme.ts';

const DAY = Date.parse('2026-01-05T00:00:00Z'), MIN = 60_000, M = DAY / MIN;
const ROW = ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'];
const GROUP = ['other', 'profitable', 'losing', 'unlabelled'];
const ADDRESS = `0x${'ab'.repeat(20)}`;
/** Opened `at` minutes into the day, closed (`gone`) at a minute and a price where given. */
const row = (id: number, at: number, price: number, o: { long?: 0 | 1; coins?: number; gone?: number; last?: number; end?: number; day?: number } = {}): unknown[] => {
  const m = M + (o.day ?? 0) * 1440;
  return [id, m + at, price, o.long ?? 1, 1, 2, o.coins ?? 1, o.coins ?? 1, o.coins ?? 1, price, [], m + (o.last ?? 1439), o.gone === undefined ? null : m + o.gone, o.end ?? null];
};
const answer = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 1, coin: 'BTC', address: ADDRESS, row: ROW, group: GROUP,
  lives: [['2026-01-05', 1], ['2026-01-05', 2], ['2026-01-06', 3]], total: 3,
  days: { '2026-01-05': [row(1, 10, 100), row(2, 20, 110, { long: 0, gone: 90, last: 60, end: 105 })] }, more: [], unread: [], ...extra,
});

test('the service\'s answer is read, and anything else is refused whole', () => {
  const a = parseTrader(answer())!;
  assert.equal(a.address, ADDRESS);
  assert.deepEqual(a.lives, [{ day: '2026-01-05', id: 1 }, { day: '2026-01-05', id: 2 }, { day: '2026-01-06', id: 3 }]);
  assert.equal(a.total, 3);
  assert.equal(a.days.get('2026-01-05')!.n, 2);
  // An address not recorded is an answer too: the clicked row stands alone.
  const none = parseTrader(answer({ address: null, lives: [], total: 0, days: {} }))!;
  assert.equal(none.address, null);
  assert.equal(none.lives.length, 0);
  // More lives than listed: the total says so.
  assert.equal(parseTrader(answer({ total: 2_400 }))!.total, 2_400);
  // A total under what is listed is not believed.
  assert.equal(parseTrader(answer({ total: 1 }))!.total, 3);
  for (const bad of [null, [], {}, answer({ v: 2 }), answer({ address: '0xABC' }), answer({ address: `0x${'AB'.repeat(20)}` }), answer({ lives: [['2026-13-40', 1]] }),
    answer({ lives: [['2026-01-05', -1]] }), answer({ lives: [['2026-01-05', 1.5]] }), answer({ more: ['yesterday'] }), answer({ row: ROW.slice(1) }), answer({ days: { 'not a day': [] } })]) {
    assert.equal(parseTrader(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
});

test('the record lists the page\'s own copy first, then the answer\'s rows, then a file read since, and a position no file holds; newest first', () => {
  const a = parseTrader(answer())!;
  const today = parseLives({ v: 1, coin: 'BTC', day: '2026-01-06', asOf: DAY + 2 * DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(3, 5, 120, { day: 1 })] })!.rows;
  // The page's copy of position 1 says it closed; the answer's row did not know yet.
  const fresh = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(1, 10, 100, { gone: 300, last: 280, end: 99 })] })!.rows;
  const held = (k: { day: string; id: number }): { life: Life; rows: typeof today; i: number } | null =>
    k.day === '2026-01-06' && k.id === 3 ? { life: lifeOf(today, 0, DAY + 2 * DAY_MS), rows: today, i: 0 } : k.id === 1 ? { life: lifeOf(fresh, 0, DAY + DAY_MS), rows: fresh, i: 0 } : null;
  const rows = recordRows(a, held, new Map());
  assert.deepEqual(rows.map(r => r.key.id), [3, 2, 1]);
  assert.ok(rows.find(r => r.key.id === 1)!.life!.end, 'the page\'s newer copy wins over the answer\'s');
  assert.equal(rows.find(r => r.key.id === 2)!.life!.side, -1);
  // Nothing holds it: listed with no row.
  const bare = recordRows(parseTrader(answer({ days: {} }))!, () => null, new Map());
  assert.ok(bare.every(r => r.life === null && r.i === -1));
  // A day read since fills it in.
  const file = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(2, 20, 110, { long: 0 })] })!.rows;
  const filled = recordRows(parseTrader(answer({ days: {} }))!, () => null, new Map([['2026-01-05', { rows: file, asOf: DAY + DAY_MS }]]));
  assert.equal(filled.find(r => r.key.id === 2)!.life!.entry, 110);
});

test('a close\'s profit and its range: both sides, a short gaining as the price falls', () => {
  const a = parseTrader(answer())!;
  const short = recordRows(a, () => null, new Map()).find(r => r.key.id === 2)!.life!;
  // Short 1 BTC from 110, found closed at 105: +5.
  assert.equal(closeProfit(short), 5);
  // Between the checks the price went from 104 to 112: the profit lay between −2 and +6.
  assert.deepEqual(closeRange(short, 104, 112), { from: -2, to: 6 });
  const long: Life = { ...short, side: 1 };
  assert.deepEqual(closeRange(long, 104, 112), { from: -6, to: 2 });
  // Open, or prices that are not prices: no range.
  assert.equal(closeRange({ ...short, end: null }, 104, 112), null);
  assert.equal(closeRange(short, 0, 112), null);
  assert.equal(closeRange(short, 112, 104), null);
  assert.equal(closeProfit({ ...short, end: null }), null);
});

test('Hyperliquid\'s account: positions largest first, nothing invented for what it did not send', () => {
  const body = {
    marginSummary: { accountValue: '1000.5' },
    assetPositions: [
      { position: { coin: 'ETH', szi: '-2', positionValue: '6000', entryPx: '3100', unrealizedPnl: '200', leverage: { type: 'isolated', value: 5 }, liquidationPx: '3500' } },
      { position: { coin: 'BTC', szi: '0.5', positionValue: '45000', entryPx: '88000', unrealizedPnl: '1000', leverage: { type: 'cross', value: 20 }, liquidationPx: null } },
      { position: { coin: 'SOL', szi: '0', positionValue: '0', entryPx: '1', unrealizedPnl: '0' } },
      { position: { coin: 'XRP', szi: 'x', positionValue: '1', entryPx: '1', unrealizedPnl: '0' } },
      'not a position',
    ],
  };
  const acc = parseAccount(body, 7)!;
  assert.equal(acc.equity, 1000.5);
  assert.deepEqual(acc.positions.map(p => p.coin), ['BTC', 'ETH']);
  assert.deepEqual(acc.positions[1], { coin: 'ETH', side: -1, size: 2, usd: 6000, entry: 3100, pnl: 200, leverage: 5, cross: false, liq: 3500 });
  assert.equal(acc.positions[0]!.liq, null);
  assert.deepEqual(stance(acc.positions), { long: 45000, short: 6000, net: 39000, coins: 2 });
  for (const bad of [null, [], { marginSummary: {} , assetPositions: [] }, { marginSummary: { accountValue: '1' } }, { error: 'x' }]) assert.equal(parseAccount(bad, 0), null);
});

test('Hyperliquid\'s profit curves: the perpetuals\' all-time, month and week, in time order', () => {
  const body = [
    ['day', { pnlHistory: [[1, '5']] }],
    ['perpAllTime', { pnlHistory: [[1, '0'], [2, '10'], [2, '11'], [3, 'x'], [4, '-3']] }],
    ['perpWeek', { pnlHistory: [] }],
  ];
  const c = parsePortfolio(body)!;
  assert.deepEqual(c.all, { t: [1, 2, 4], v: [0, 10, -3] });
  assert.equal(c.week, undefined);
  assert.equal(c.month, undefined);
  assert.equal(allTimePnl(c), -3);
  assert.equal(allTimePnl({}), null);
  for (const bad of [null, {}, [], [[1, 2]]]) assert.equal(parsePortfolio(bad), null);
});

test('a point of the profit curve: its equity then, matched by time and never borrowed, and how far under the high so far (Karl, 2026-12-20)', () => {
  const c = parsePortfolio([['perpMonth', { pnlHistory: [[10, '0'], [20, '50'], [30, '20'], [40, '60']], accountValueHistory: [[10, '100'], [20, '160'], [40, 'x'], [99, '7']] }]])!.month!;
  assert.deepEqual(c.e, [100, 160, null, null], 'a moment the equity history has no value for has none');
  assert.equal(parsePortfolio([['perpMonth', { pnlHistory: [[1, '2']] }]])!.month!.e, undefined, 'no equity history: none said');
  assert.deepEqual([0, 14, 15, 16, 40, 99].map(t => curvePoint(c, t)), [0, 0, 0, 1, 3, 3], 'the nearest point, the first of two as near');
  assert.equal(curvePoint({ t: [], v: [] }, 5), -1);
  assert.deepEqual([0, 1, 2, 3].map(i => fromHigh(c, i)), [{ drop: 0, at: 0 }, { drop: 0, at: 1 }, { drop: -30, at: 1 }, { drop: 0, at: 3 }]);
  assert.equal(curveTimeAt(c, 6, 312), 10, 'the padding is the first moment');
  assert.equal(curveTimeAt(c, 0, 312), 10, 'clamped at either end');
  assert.equal(curveTimeAt(c, 306, 312), 40);
  assert.equal(curveTimeAt(c, 156, 312), 25);
  const at = curveReading(c, 2);
  assert.match(at, /PnL \+\$20 · Equity — · From high −\$30$/);
  assert.match(curveReading(c, 1), /PnL \+\$50 · Equity \$160 · At high$/);
  assert.match(curveReading(c, null), / – /, 'at rest: the span\'s first and last moments');
  assert.equal(curveReading({ t: [], v: [] }, null), '');
});

test('an address is shortened to its start and end', () => {
  assert.equal(shortAddress(ADDRESS), '0xabab…abab');
});

test('an answer names each position once, BTC\'s alone, with whole counts and days in order', () => {
  const twice = parseTrader(answer({ lives: [['2026-01-05', 1], ['2026-01-05', 1], ['2026-01-05', 2]], more: ['2026-01-03', '2026-01-01', '2026-01-03'] }))!;
  assert.deepEqual(twice.lives.map(l => l.id), [1, 2]);
  assert.deepEqual(twice.more, ['2026-01-01', '2026-01-03']);
  assert.equal(parseTrader(answer({ coin: 'ETH' })), null);
  // A count that is not whole is not taken: the count of positions listed is said instead.
  assert.equal(parseTrader(answer({ total: 10.7 }))!.total, 3);
  // The same number on two days is two positions.
  assert.deepEqual(parseTrader(answer({ lives: [['2026-01-04', 1], ['2026-01-05', 1]] }))!.lives.map(l => `${l.day}|${l.id}`), ['2026-01-04|1', '2026-01-05|1']);
  assert.deepEqual(parseTrader(answer({ unread: ['2026-01-04', '2026-01-02', '2026-01-04'] }))!.unread, ['2026-01-02', '2026-01-04']);
  assert.equal(parseTrader(answer({ unread: Array.from({ length: 600 }, () => '2026-01-01') })), null);
  assert.equal(parseTrader(answer({ more: Array.from({ length: 600 }, () => '2026-01-01') })), null);
  const many: Record<string, unknown[]> = {};
  for (let d = 0; d < 600; d++) many[new Date(DAY - d * DAY_MS).toISOString().slice(0, 10)] = [];
  assert.equal(parseTrader(answer({ days: many })), null);
});

test('a position worth under a dollar is left out, and a liquidation price far off its entry is none', () => {
  const pos = (coin: string, szi: string, usd: string, entry: string, liq: string) => ({ position: { coin, szi, positionValue: usd, entryPx: entry, unrealizedPnl: '0', leverage: { type: 'cross', value: 5 }, liquidationPx: liq } });
  const acc = parseAccount({ marginSummary: { accountValue: '10' }, assetPositions: [pos('IMX', '-0.1', '0.4', '0.12', '70156'), pos('APT', '-100', '56', '0.56', '2204923'),
    pos('BTC', '1', '45000', '45000', 'Infinity'), pos('ETH', '2', '6000', '3000', '2400'), pos('SOL', '10', '1000', '100', '4'), pos('X'.repeat(25), '1', '10', '10', '5')] }, 0)!;
  // Dust left out; a liquidation price kept near the market (ETH), none where it is far below it (SOL: 4 against a mark of 100) or not a number.
  assert.deepEqual(acc.positions.map(p => [p.coin, p.liq]), [['BTC', null], ['ETH', 2400], ['SOL', null], ['APT', null]]);
  assert.equal(stance(acc.positions).coins, 4);
  // Near the market now, not the entry: a long whose price went up thirty times keeps a liquidation price near today's.
  assert.equal(parseAccount({ marginSummary: { accountValue: '1' }, assetPositions: [pos('UP', '1', '300', '10', '250')] }, 0)!.positions[0]!.liq, 250);
  assert.equal(parseAccount({ marginSummary: { accountValue: '1' }, assetPositions: Array.from({ length: 1_001 }, () => ({})) }, 0), null);
});

test('a listed position with no row says why: too small for the files, being read, not readable, or not read here', () => {
  const a = parseTrader(answer({ more: ['2026-01-02', '2026-01-03'], unread: ['2026-01-04'] }))!;
  const none = new Set<string>();
  const no = (): boolean => false;
  assert.equal(missingWhy('2026-01-05', a, new Map(), none, none, no), 'small');
  assert.equal(missingWhy('2026-01-03', a, new Map([['2026-01-03', {}]]), none, none, no), 'small');
  assert.equal(missingWhy('2026-01-03', a, new Map(), new Set(['2026-01-03']), none, no), 'reading');
  assert.equal(missingWhy('2026-01-04', a, new Map(), none, none, no), 'unread');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, new Set(['2026-01-02']), no), 'unread');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, none, no), 'older');
  assert.equal(missingWhy('2026-01-06', a, new Map(), none, none, no), 'older');
  // A day the page holds for the map (today's, or one it drew) is read: a position not in it was too small for the files.
  assert.equal(missingWhy('2026-01-06', a, new Map(), none, none, d => d === '2026-01-06'), 'small');
  assert.equal(missingWhy('2026-01-02', a, new Map(), none, none, d => d === '2026-01-02'), 'small');
});

test('a profit curve answer with far more spans than Hyperliquid names is not one', () => {
  const span = (name: string) => [name, { pnlHistory: [[1, '0'], [2, '5']] }];
  assert.ok(parsePortfolio([span('perpAllTime')]));
  assert.equal(parsePortfolio([span('perpAllTime'), ...Array.from({ length: 64 }, (_, i) => span(`x${i}`))]), null);
  assert.equal(parsePortfolio([['perpAllTime', { pnlHistory: Array.from({ length: 20_001 }, (_, i) => [i, '1']) }]])?.all, undefined);
});

test('a row is found by its id, the first of two with one id, and none is -1', () => {
  const rows = parseLives({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, rows: [row(7, 10, 100), row(9, 20, 101), row(7, 30, 102)] })!.rows;
  assert.equal(rowOf(rows, 9), 1);
  assert.equal(rowOf(rows, 7), 0);
  assert.equal(rowOf(rows, 8), -1);
});

test('liveRowFacts formats open, stopped, exact-closed and interval-closed live positions without inventing exit price or profit', () => {
  setUnits('coin'); setTimeZone('utc');
  try {
    const base: Life = { t: DAY + 14 * 60 * MIN + 32 * MIN, first: 87_420, entry: 87_420, side: 1, coins0: 1, coins: 1.24, most: 1.24, steps: [{ t: DAY + 14 * 60 * MIN + 34 * MIN, entry: 87_420, coins: 1.24 }], end: null, exact: true, asOf: DAY + 14 * 60 * MIN + 38 * MIN };
    const open = liveRowFacts(base);
    assert.equal(open.status, 'Open');
    assert.deepEqual(open.facts.map(([k]) => k), ['Opened', 'Average entry', 'Largest size', 'Added', 'Open as of']);
    assert.equal(open.facts[1]![1], '87,420');
    assert.equal(open.facts[2]![1], '1.24 BTC');

    const stopped = liveRowFacts({ ...base, stopped: true });
    assert.equal(stopped.status, 'Last seen open');
    assert.equal(stopped.facts.at(-1)![0], 'Last seen open');

    const closed = liveRowFacts({ ...base, end: { from: DAY + 14 * 60 * MIN + 38 * MIN, to: DAY + 14 * 60 * MIN + 38 * MIN, price: 88_999 } });
    assert.equal(closed.status, 'closed');
    assert.deepEqual(closed.facts.map(([k]) => k), ['Opened', 'Average entry', 'Largest size', 'Added', 'Closed', 'Held for']);
    assert.equal(closed.facts.at(-1)![1], '6 min');
    const flat = closed.facts.flat().join(' ');
    assert.ok(!flat.includes('88,999') && !flat.includes('$') && !flat.includes('≈'), `no exit price or profit invented: ${flat}`);

    const interval = liveRowFacts({ ...base, end: { from: DAY + 14 * 60 * MIN + 38 * MIN, to: DAY + 14 * 60 * MIN + 58 * MIN, price: null } });
    assert.deepEqual(interval.facts.map(([k]) => k), ['Opened', 'Average entry', 'Largest size', 'Added', 'Closed between', 'Held for']);

    const wide = liveRowFacts({ ...base, end: { from: DAY + 14 * 60 * MIN + 38 * MIN, to: DAY + 18 * 60 * MIN, price: null } });
    assert.deepEqual(wide.facts.map(([k]) => k), ['Opened', 'Average entry', 'Largest size', 'Added', 'Closed between']);
  } finally { setUnits('usd'); setTimeZone('local'); }
});

test('FavouriteRings tracks wallet addresses even when a starred trader has no checked positions', () => {
  const rings = new FavouriteRings();
  const empty: TraderAnswer = { address: ADDRESS, lives: [], total: 0, days: new Map(), more: [], unread: [] };
  const k0 = rings.key;
  assert.equal(rings.set(new Map([[ADDRESS, empty]])), true);
  assert.notEqual(rings.key, k0);
  assert.equal(rings.byDay.size, 0);
  assert.ok(rings.addresses.has(ADDRESS));
  assert.equal(rings.set(new Map([[ADDRESS, empty]])), false);
  assert.equal(rings.set(new Map()), true);
  assert.equal(rings.addresses.size, 0);
});

/** Minimal DOM shim for testing TraderCard's state, loads, rings and rendered text in Node. */
class FakeNode {
  parentNode: FakeEl | null = null;
  constructor(public text = '') {}
  get textContent(): string { return this.text; }
  set textContent(v: string) { this.text = v; }
}
class FakeEl extends FakeNode {
  readonly childNodes: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  className = '';
  hidden = false;
  disabled = false;
  checked = false;
  type = '';
  value = '';
  tabIndex = 0;
  role = '';
  title = '';
  width = 0;
  height = 0;
  clientWidth = 360;
  clientHeight = 96;
  connectedRoot = false;
  onclick: ((e: unknown) => void) | null = null;
  onchange: ((e: unknown) => void) | null = null;
  readonly classList = {
    add: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); for (const c of cs) s.add(c); this.className = [...s].join(' '); },
    remove: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); for (const c of cs) s.delete(c); this.className = [...s].join(' '); },
    toggle: (c: string, force?: boolean) => { const has = this.classList.contains(c), on = force ?? !has; if (on) this.classList.add(c); else this.classList.remove(c); return on; },
    contains: (c: string) => this.className.split(/\s+/).includes(c),
  };
  constructor(readonly tagName: string) { super(); }
  get children(): FakeEl[] { return this.childNodes.filter((n): n is FakeEl => n instanceof FakeEl); }
  get childElementCount(): number { return this.children.length; }
  get isConnected(): boolean { for (let n: FakeEl | null = this; n; n = n.parentNode) if (n.connectedRoot) return true; return false; }
  override get textContent(): string { return this.childNodes.length ? this.childNodes.map(n => n.textContent).join('') : this.text; }
  override set textContent(v: string) { this.childNodes.length = 0; this.text = String(v ?? ''); }
  append(...nodes: (FakeNode | string)[]): void {
    for (const n of nodes) {
      const child = typeof n === 'string' ? new FakeNode(n) : n;
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  appendChild<T extends FakeNode>(n: T): T { this.append(n); return n; }
  replaceChildren(...nodes: (FakeNode | string)[]): void { this.childNodes.length = 0; this.text = ''; this.append(...nodes); }
  remove(): void { if (!this.parentNode) return; const i = this.parentNode.childNodes.indexOf(this); if (i >= 0) this.parentNode.childNodes.splice(i, 1); this.parentNode = null; }
  setAttribute(k: string, v: string): void {
    this.attributes.set(k, v);
    if (k === 'class') this.className = v;
    else if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  }
  getAttribute(k: string): string | null { return this.attributes.get(k) ?? null; }
  removeAttribute(k: string): void { this.attributes.delete(k); }
  addEventListener(t: string, fn: (e: unknown) => void): void { const list = this.listeners.get(t) ?? []; list.push(fn); this.listeners.set(t, list); }
  removeEventListener(t: string, fn: (e: unknown) => void): void { const list = this.listeners.get(t); if (list) this.listeners.set(t, list.filter(f => f !== fn)); }
  closest(sel: string): FakeEl | null { for (let n: FakeEl | null = this; n; n = n.parentNode) if (n.matches(sel)) return n; return null; }
  matches(sel: string): boolean {
    if (sel.startsWith('.')) return sel.slice(1).split('.').every(c => this.classList.contains(c));
    return this.tagName.toLowerCase() === sel.toLowerCase();
  }
  querySelectorAll(sel: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (e: FakeEl): void => { for (const c of e.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel: string): FakeEl | null { return this.querySelectorAll(sel)[0] ?? null; }
  getContext(): null { return null; }
  scrollIntoView(): void {}
  focus(): void {}
  getBoundingClientRect() { return { left: 0, top: 0, right: 360, bottom: 96, width: 360, height: 96 }; }
  click(): void { const e = { target: this }; this.onclick?.(e); for (const fn of this.listeners.get('click') ?? []) fn(e); }
}

test('TraderCard opens on a clicked live position without auto-selecting another row or stopping on an empty BTC record', async () => {
  const g = globalThis as unknown as { document?: unknown; requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
  const saved = [g.document, g.requestAnimationFrame, g.cancelAnimationFrame];
  let rafId = 0;
  g.document = { createElement: (tag: string) => new FakeEl(tag), createTextNode: (text: string) => new FakeNode(text) };
  g.requestAnimationFrame = () => ++rafId;
  g.cancelAnimationFrame = () => {};
  setUnits('coin'); setTimeZone('utc');
  const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  try {
    const asked: (LifeKey | string)[] = [], askedAcc: string[] = [], askedPort: string[] = [], ringsLog: (TraderRings | null)[] = [];
    let currentAnswer: TraderAnswer = { address: ADDRESS, lives: [], total: 0, days: new Map(), more: [], unread: [] };
    let onlyOn = true;
    const acc: Account = { equity: 50_000, at: Date.now(), positions: [{ coin: 'ETH', side: 1, size: 2, usd: 6_000, entry: 3_000, pnl: 200, leverage: 5, cross: true, liq: null }] };
    const curves: Partial<Record<CurveSpan, Curve>> = { all: { t: [DAY, DAY + DAY_MS], v: [0, 12_500] } };
    const source = {
      ask: async (who: LifeKey | string) => { asked.push(who); return currentAnswer; },
      day: async () => 'failed' as const,
      account: async (addr: string) => { askedAcc.push(addr); return acc; },
      portfolio: async (addr: string) => { askedPort.push(addr); return curves; },
      refresh: () => {},
      lives: { holds: () => false },
    } as unknown as TraderSource;

    let bodyEl = new FakeEl('div');
    const card = new TraderCard({
      source,
      anchor: () => new FakeEl('div') as unknown as HTMLElement,
      minutes: () => false,
      palette: () => paletteOf('light'),
      rings: r => { ringsLog.push(r); },
      show: () => {},
      only: { get: () => onlyOn, set: on => { onlyOn = on; } },
      panel: (_anchor, opts, fill) => {
        const tools = new FakeEl('div'), body = new FakeEl('div');
        tools.connectedRoot = body.connectedRoot = true;
        bodyEl = body;
        fill(tools as unknown as HTMLElement, body as unknown as HTMLElement);
        return {
          el: body as unknown as HTMLElement,
          close: () => { opts.onClose?.(); },
          reposition: () => {},
          placeNear: () => {},
        } as unknown as ReturnType<typeof import('../src/app/ui.ts').openPanel>;
      },
    }, () => null);

    const liveLife: Life = { t: DAY + 14 * 60 * MIN, first: 87_420, entry: 87_420, side: 1, coins0: 1.24, coins: 1.24, most: 1.24, steps: [], end: { from: DAY + 14 * 60 * MIN + 6 * MIN, to: DAY + 14 * 60 * MIN + 6 * MIN, price: 89_000 }, exact: true, asOf: DAY + 14 * 60 * MIN + 6 * MIN };
    const clicked: Clicked = { key: { day: '2026-01-05', id: 0 }, life: liveLife, group: 'Made $10K–$100K', box: null, live: { id: 77, address: ADDRESS } };

    // 1. Empty BTC record: opens by address, keeps live:77 selected, loads Hyperliquid account & curve, shows empty-record message.
    card.show(clicked);
    assert.equal(card.selected, liveKey(77));
    await flush();
    assert.deepEqual(asked, [ADDRESS]);
    assert.deepEqual(askedAcc, [ADDRESS]);
    assert.deepEqual(askedPort, [ADDRESS]);
    assert.equal(card.selected, liveKey(77));
    const textEmpty = bodyEl.textContent;
    assert.ok(textEmpty.includes('From live trades'), textEmpty);
    assert.ok(textEmpty.includes('No BTC positions recorded at our periodic checks.'), textEmpty);
    assert.ok(textEmpty.includes('BTC record (0)'), textEmpty);
    assert.ok(textEmpty.includes('+$12.5K') && textEmpty.includes('$50K'), 'headline figures loaded');
    assert.ok(!textEmpty.includes('89,000'), 'no exit price invented');
    const lastRing = ringsLog.at(-1)!;
    assert.equal(lastRing.selected, 'live:77');
    assert.equal(lastRing.address, ADDRESS);
    assert.equal(lastRing.only, true);
    assert.ok(lastRing.keys.has('live:77'));

    // Clicking the same live circle again closes the card.
    card.show(clicked);
    assert.equal(card.open, false);

    // 2. Non-empty BTC record: does NOT auto-select the check row; BTC record count excludes the live row; switching rows works both ways.
    currentAnswer = parseTrader(answer({ lives: [['2026-01-05', 1]], total: 1, days: { '2026-01-05': [row(1, 10, 100)] } }))!;
    card.show(clicked);
    await flush();
    assert.equal(card.selected, 'live:77', 'must not auto-select check row 2026-01-05|1');
    assert.ok(bodyEl.textContent.includes('BTC record (1)'), 'live position is not counted in BTC record');
    const nonEmptyRing = ringsLog.at(-1)!;
    assert.equal(nonEmptyRing.selected, 'live:77');
    assert.ok(nonEmptyRing.keys.has('live:77') && nonEmptyRing.keys.has('2026-01-05|1'));

    const rows = bodyEl.querySelectorAll('.trader-row');
    assert.equal(rows.length, 2, 'live row above + 1 BTC record row');
    assert.ok(rows[0]!.classList.contains('on') && !rows[1]!.classList.contains('on'));
    rows[1]!.click();
    assert.equal(card.selected, '2026-01-05|1');
    bodyEl.querySelectorAll('.trader-row')[0]!.click();
    assert.equal(card.selected, 'live:77');
    card.close();

    // 3. Favourites path (showWallet) still auto-selects the newest check row and handles empty records unchanged.
    card.showWallet(ADDRESS);
    await flush();
    assert.equal(card.selected, '2026-01-05|1');
    card.close();
    currentAnswer = { address: ADDRESS, lives: [], total: 0, days: new Map(), more: [], unread: [] };
    card.showWallet(ADDRESS);
    await flush();
    assert.ok(bodyEl.textContent.includes('No followed positions of this trader yet.'));
    card.close();
  } finally {
    [g.document, g.requestAnimationFrame, g.cancelAnimationFrame] = saved;
    setUnits('usd'); setTimeZone('local');
  }
});
