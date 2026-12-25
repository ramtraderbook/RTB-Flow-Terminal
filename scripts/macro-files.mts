// Keeps the Macro view's files fresh (src/app/public/macro/; docs/reference.md, "The Macro view"), so that the page has every finished day from the site
// itself, and the free sources behind them are asked once a day and not by every visitor.
//
//   npm run macro:files                                   the site's files with the days since, into dist/macro (what the daily publication does)
//   npm run macro:files -- --out src/app/public/macro     the same for the copies that ship with the code
//   npm run macro:files -- --full --only chain,cost       every day from the sources again, for when one has changed its past: slow, by hand
//
// A file is taken from the site (--previous) where its copy there is sound and reaches further than the repository's (--fallback). The finished UTC days
// since are laid on it (scripts/macro-pack.mts); what comes of it is read back as the page reads it, and only then takes the file's place. Where
// anything fails the file stays as it was and a line says why: this never fails a publication. --only: some of prices, chain, cost, left.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DAY, startOf } from '../src/app/macro/candles.ts';
import { readBitview, type ChainSeries } from '../src/app/macro/data.ts';
import { isoDay } from '../src/app/macro/dates.ts';
import { BITVIEW, KLINES } from '../src/app/macro/load.ts';
import { MACRO_COINS, type MacroCoin } from '../src/app/macro/state.ts';
import {
  FIRST_MONTH_END, FIRST_SUNDAY, GENESIS, OVERLAP, better, chainFile, costFile, dateOn, inDollars, joinedPrices, laidChain, laidLeft, laidPrices, leftFile, monthEndsAfter,
  priceFile, questions, seriesOn, sundaysAfter, weekOn, wholeChain, type Cost, type Kind, type Left, type Row,
} from './macro-pack.mts';

export const PARTS = ['prices', 'chain', 'cost', 'left'] as const;
export type PartName = (typeof PARTS)[number];
export interface Options {
  /** Where the site has its files; null to go on from the repository's alone. */
  readonly previous: string | null; readonly fallback: string; readonly out: string; readonly full: boolean; readonly only: readonly PartName[];
}
/** What a run has of the world, so that a test can stand in for it. */
export interface World { readonly fetch: typeof fetch; readonly now: () => number; readonly wait: (ms: number) => Promise<void>; readonly say: (line: string) => void; readonly warn: (line: string) => void }
/** What became of a run: how often each source was asked, the files with new days, and why others still lack some. */
export interface Outcome { readonly asked: Readonly<Record<string, number>>; readonly renewed: readonly string[]; readonly behind: ReadonlyMap<string, string> }

/** A packed table is some hundreds of questions: it is made from nothing by hand alone. */
const NO_COPY = new Error('no copy to go on from (--full makes one)');
const why = (error: unknown): string => error instanceof Error ? error.message : String(error);
/** An answer that says no (an address there is nothing at): the same question would bring the same. */
class Refused extends Error {}

/**
 * A source, asked politely: so many questions at a time and a pause after each. One that is not answered is asked a second time a little later, and
 * after three that were not answered in a row nothing more is asked of it.
 */
class Source {
  asked = 0; #busy = 0; #unanswered = 0; #gone: Error | null = null; readonly #line: (() => void)[] = [];
  constructor(readonly name: string, private world: World, private until: number, private atOnce: number, private pause: number) {}
  async bytes(url: string, patience = 15_000): Promise<Uint8Array> {
    if (this.#busy < this.atOnce) this.#busy++; else await new Promise<void>(go => { this.#line.push(go); });
    try {
      for (let second = false; ; second = true) {
        if (this.#gone) throw this.#gone;
        try { const got = await this.#ask(url, patience); this.#unanswered = 0; return got; }
        catch (error) {
          if (error instanceof Refused) { this.#unanswered = 0; throw error; }
          const said = new Error(`${this.name}: ${why(error)}`); if (++this.#unanswered >= 3) this.#gone = said;
          if (second || this.#gone) throw said;
          await this.world.wait(2_000);
        }
      }
    } finally { void this.world.wait(this.pause).then(() => { const next = this.#line.shift(); if (next) next(); else this.#busy--; }); }
  }
  async #ask(url: string, patience: number): Promise<Uint8Array> {
    const left = this.until - this.world.now(); if (left <= 0) throw new Error('the run is out of time');
    this.asked++;
    const r = await this.world.fetch(url, { headers: { 'user-agent': 'liquidity-mapper-fast macro files' }, signal: AbortSignal.timeout(Math.min(patience, left)) });
    if (r.status === 400 || r.status === 404) throw new Refused(`${this.name}: HTTP ${r.status}, ${(await r.text()).slice(0, 300)}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async json(url: string, patience?: number): Promise<unknown> {
    const bytes = await this.bytes(url, patience);
    try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; } catch { throw new Error(`${this.name}: an answer that is no JSON`); }
  }
}

/** Something asked for once, when it is first needed. */
const once = <T,>(make: () => Promise<T>): (() => Promise<T>) => { let held: Promise<T> | null = null; return () => held ??= make(); };
const candle = (source: string, values: readonly unknown[]): Row => {
  const [day, open, high, low, close, dollars] = values.map(v => typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN) as [number, number, number, number, number, number];
  if (![day, open, high, low, close, dollars].every(Number.isFinite)) throw new Error(`${source}: no candles in the answer`);
  return [day, open, high, low, close, dollars];
};
const list = (source: string, raw: unknown): unknown[][] => { if (!Array.isArray(raw) || !raw.every(Array.isArray)) throw new Error(`${source}: no candles in the answer`); return raw; };

/** A market's daily candles from `from` on, the day under way the last. */
async function klines(binance: Source, symbol: string, from: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = from; ;) {
    const page = list('Binance', await binance.json(`${KLINES}?symbol=${symbol}&interval=1d&startTime=${start}&limit=1000`)).map(k => candle('Binance', [k[0], k[1], k[2], k[3], k[4], k[7]]));
    rows.push(...page); if (page.length < 1000) return rows;
    start = page.at(-1)![0] + DAY;
  }
}
/** Series by the day from `start` on, the day under way the last. One Bitview does not have fails its whole question: it is left out and the others are asked for again. */
async function series(bitview: Source, ids: readonly string[], start: number): Promise<Map<string, ChainSeries>> {
  try {
    const raw = await bitview.json(`${BITVIEW}/series/bulk?series=${ids.join(',')}&index=day1&start=${isoDay(start)}`, 30_000), out = new Map<string, ChainSeries>();
    if (!Array.isArray(raw) || raw.length !== ids.length) throw new Error('Bitview: an answer to another question');
    ids.forEach((id, i) => { const s = readBitview(raw[i], id); if (s && s.from === start && s.data.length) out.set(id, s); });
    return out;
  } catch (error) {
    const unknown = error instanceof Refused ? ids.find(id => error.message.includes(`'${id}'`)) : undefined; if (!unknown) throw error;
    return ids.length > 1 ? series(bitview, ids.filter(id => id !== unknown), start) : new Map<string, ChainSeries>();
  }
}

export async function macroFiles(o: Options, world: World): Promise<Outcome> {
  const began = world.now(), today = startOf(began, 'day'), until = o.full ? Infinity : began + 180_000;
  const site = new Source('the site', world, until, 12, 0), bitview = new Source('Bitview', world, until, 2, 250), binance = new Source('Binance', world, until, 4, 100), older = new Source('Bitstamp or Bitfinex', world, until, 1, 500);
  const renewed: string[] = [], behind = new Map<string, string>(), ends = new Map<string, number>(), copies = new Map<string, number>();
  const write = (name: string, bytes: Uint8Array): void => { const file = path.join(o.out, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.new`, bytes); fs.renameSync(`${file}.new`, file); };

  interface Held<T> { readonly name: string; readonly file: T | null }
  /** The copy of a file to go on from. It stands in --out from here on, whatever comes after. */
  async function take<T>(kind: Kind<T>, name: string): Promise<Held<T>> {
    const own = await fs.promises.readFile(path.join(o.fallback, name)).then(b => new Uint8Array(b), () => null), ownFile = own && await kind.read(own);
    let there: Uint8Array | null = null, theirs: T | null = null, said = o.previous === null ? 'the site not asked' : 'the site\'s no further, or of another history';
    if (o.previous !== null) try { there = await site.bytes(`${o.previous}${name}`, 20_000); theirs = await kind.read(there); if (!theirs) said = 'the site\'s not of its form'; } catch (error) { said = error instanceof Refused ? 'not on the site' : why(error); }
    const which = better(kind, theirs, ownFile, today), file = which === 'site' ? theirs : ownFile;
    said = which === 'site' ? 'the site\'s' : `${which ? 'the repository\'s' : 'none'} (${said})`; copies.set(said, (copies.get(said) ?? 0) + 1);
    if (file) { write(name, which === 'site' ? there! : own!); ends.set(name, kind.end(file)); }
    return { name, file };
  }
  /** Puts what `make` gives in the place of the copy held, once it reads back as the page will read it and nothing speaks against it. A history made anew may differ from the one held: that is said. */
  async function put<T>(kind: Kind<T>, held: Held<T>, make: () => Promise<T>): Promise<void> {
    try {
      const bytes = kind.write(await make()), back = await kind.read(bytes); if (!back) throw new Error('what came of the answers is no file of its form');
      const fault = held.file && kind.fault(back, held.file); if (fault && !o.full) throw new Error(fault);
      if (fault) world.say(`${held.name}: ${fault}`);
      write(held.name, bytes); ends.set(held.name, kind.end(back)); renewed.push(held.name);
    } catch (error) { behind.set(held.name, why(error)); }
  }
  /** Where the finished days of an answer end whose last day is `last`: a day is over once the source has a later one. */
  const finished = (last: number, name: string, held: number): number => { const end = Math.min(today, last); if (end <= held) throw new Error(`${name}: ${isoDay(held)} is not over there yet`); return end; };

  const bitcoin = once(() => klines(binance, 'BTCUSDT', 0));
  const bitfinex = async (symbol: string, from = 0): Promise<{ name: string; rows: Row[] }> => ({ name: 'Bitfinex',
    rows: list('Bitfinex', await older.json(`https://api-pub.bitfinex.com/v2/candles/trade:1D:${symbol}/hist?limit=10000&sort=1`, 30_000)).map(k => candle('Bitfinex', [k[0], k[1], k[3], k[4], k[2], Number(k[5]) * Number(k[2])])).filter(r => r[0] >= from) });
  const pair = async (symbol: string): Promise<{ name: string; rows: Row[] }> => ({ name: 'Binance, BTC pair', rows: inDollars(await klines(binance, symbol, 0), await bitcoin()) });
  /** Where a coin's days are from before Binance traded it for dollars, the oldest first: another exchange, or Binance's own market of it for Bitcoin. */
  const before: Partial<Record<MacroCoin, () => Promise<{ name: string; rows: Row[] }[]>>> = {
    BTC: async () => {
      const raw = await bitview.json(`${BITVIEW}/series/price_ohlc/day1`, 30_000) as { data?: unknown }, chain = list('Bitview', Array.isArray(raw?.data) ? raw.data.map(p => p ?? [0, 0, 0, 0]) : null);
      const stamp: Row[] = [];
      for (let t = Date.UTC(2011, 7, 18); t < today; t += 1000 * DAY) {
        const page = await older.json(`https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=${t / 1000}`, 30_000) as { data?: { ohlc?: unknown } } | null, rows = page?.data?.ohlc;
        if (!Array.isArray(rows)) throw new Error('Bitstamp: no candles in the answer');
        for (const k of rows as Record<string, unknown>[]) stamp.push(candle('Bitstamp', [Number(k.timestamp) * 1000, k.open, k.high, k.low, k.close, Number(k.volume) * Number(k.close)]));
      }
      return [{ name: 'On-chain estimate', rows: chain.map((p, i) => candle('Bitview', [GENESIS + i * DAY, ...p, 0])).filter(r => r[3] > 0 && r[4] > 0) }, { name: 'Bitstamp', rows: [...new Map(stamp.map(r => [r[0], r])).values()].sort((a, b) => a[0] - b[0]) }];
    },
    ETH: async () => [await bitfinex('tETHUSD')], XRP: async () => [await bitfinex('tXRPUSD')], ZEC: async () => [await bitfinex('tZECUSD', Date.UTC(2016, 10, 12))],
    BNB: async () => [await pair('BNBBTC')], ADA: async () => [await pair('ADABTC')], TRX: async () => [await pair('TRXBTC')], LINK: async () => [await pair('LINKBTC')],
  };

  const parts: Record<PartName, () => Promise<void>> = {
    async prices() {
      const files = await Promise.all(MACRO_COINS.map(coin => take(priceFile, `prices/${coin}.json`)));
      await Promise.all(MACRO_COINS.map(async (coin, i) => {
        const held = files[i]!, { file } = held; if (!o.full && file && priceFile.end(file) >= today) return;
        await put(priceFile, held, async () => {
          if (o.full || !file) return joinedPrices(coin, [...await before[coin]?.() ?? [], { name: 'Binance', rows: coin === 'BTC' ? await bitcoin() : await klines(binance, `${coin}USDT`, 0) }], today);
          const rows = await klines(binance, `${coin}USDT`, priceFile.end(file) - OVERLAP * DAY);
          return laidPrices(file, rows, finished(rows.at(-1)?.[0] ?? 0, 'Binance', priceFile.end(file)));
        });
      }));
    },
    async chain() {
      const files = await Promise.all(seriesOn(today).map(async id => ({ id, held: await take(chainFile, `chain/${id}.json`) })));
      const lacking = files.filter(({ held: { file } }) => o.full || !file || chainFile.end(file) < today).map(f => ({ ...f, start: o.full || !f.held.file ? GENESIS : chainFile.end(f.held.file) - OVERLAP * DAY }));
      await Promise.all(questions(lacking, today).map(async group => {
        const answer = series(bitview, group.map(g => g.id), group[0]!.start); answer.catch(() => { /* said for each file */ });
        for (const { id, held } of group) await put(chainFile, held, async () => {
          const got = (await answer).get(id); if (!got) throw new Error('Bitview has no such series, or not from that day on');
          const last = got.from + (got.data.length - 1) * DAY;
          return o.full || !held.file ? wholeChain(got, Math.min(today, last)) : laidChain(held.file, got, finished(last, 'Bitview', chainFile.end(held.file)));
        });
      }));
    },
    async cost() {
      const held = await take(costFile, 'cost.bin'); if (!o.full && !held.file) throw NO_COPY;
      const base: Cost = o.full ? { from: FIRST_SUNDAY, weeks: [] } : held.file!, due = sundaysAfter(o.full ? FIRST_SUNDAY - DAY : costFile.end(base) - DAY, today); if (!due.length) return;
      await put(costFile, held, async () => {
        const weeks = [...base.weeks];
        for (const day of due) try {
          await over(day); const [all, old] = await Promise.all(['all', 'lth'].map(who => bitview.json(`${BITVIEW}/urpd/${who}/${isoDay(day)}?agg=log100`))); weeks.push(weekOn(day, all, old));
          if (o.full && weeks.length % 50 === 0) world.say(`cost.bin: ${weeks.length} of ${due.length} weeks`);
        } catch (error) { if (o.full || weeks.length === base.weeks.length) throw error; behind.set(held.name, `not beyond ${isoDay(day - 7 * DAY)}: ${why(error)}`); break; }
        return { from: base.from, weeks };
      });
    },
    async left() {
      const held = await take(leftFile, 'left.bin'); if (!o.full && !held.file) throw NO_COPY;
      const base: Left | null = o.full ? null : held.file, due = monthEndsAfter(base ? leftFile.end(base) - DAY : FIRST_MONTH_END - DAY, today);
      // A table made anew has the newest day besides, until its month is over.
      if (!base && due.at(-1) !== today - DAY) due.push(today - DAY);
      if (!due.length) return;
      await put(leftFile, held, async () => {
        let table = base;
        for (const day of due) try {
          const first = await over(day), date = dateOn(day, await bitview.json(`${BITVIEW}/utxo-set/${isoDay(day)}`, 60_000), first); table = table ? laidLeft(table, date) : { from: GENESIS, dates: [date] };
          if (o.full && table.dates.length % 25 === 0) world.say(`left.bin: ${table.dates.length} of ${due.length} dates`);
        } catch (error) { if (o.full || !table || table === base) throw error; behind.set(held.name, `not beyond ${isoDay(leftFile.end(table) - DAY)}: ${why(error)}`); break; }
        return table!;
      });
    },
  };
  /** The first block of every day, the one under way included: it says which days are over, and which blocks were theirs. */
  const heights = once(async () => { const raw = await bitview.json(`${BITVIEW}/series/first_height/day1`) as { data?: unknown } | null; if (!Array.isArray(raw?.data) || !raw.data.every(v => typeof v === 'number')) throw new Error('Bitview: no blocks by day in the answer'); return raw.data as number[]; });
  const over = async (day: number): Promise<number[]> => { const first = await heights(); finished(GENESIS + (first.length - 1) * DAY, 'Bitview', day); return first; };

  await Promise.all(o.only.map(async part => { try { await parts[part](); } catch (error) { world.warn(`${part}: ${why(error)}`); } }));

  world.say(`copies gone on from: ${[...copies].map(([said, n]) => `${n} ${said}`).join('; ')}`);
  for (const part of o.only) {
    const by = new Map<number, number>(); for (const [name, end] of ends) if (name.startsWith(part)) by.set(end, (by.get(end) ?? 0) + 1);
    world.say(`${part}: ${[...by].sort((a, b) => b[0] - a[0]).map(([end, n]) => `${n > 1 || by.size > 1 ? `${n} ` : ''}to the end of ${isoDay(end - DAY)}`).join(', ') || 'none'}`);
  }
  const reasons = new Map<string, string[]>(); for (const [name, reason] of behind) reasons.set(reason, [...reasons.get(reason) ?? [], name]);
  for (const [reason, names] of reasons) world.warn(`behind: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}: ${reason}`);
  const asked = Object.fromEntries([site, bitview, binance, older].map(s => [s.name, s.asked]));
  world.say(`${renewed.length} files renewed; asked: ${Object.entries(asked).filter(([, n]) => n).map(([name, n]) => `${name} ${n}`).join(', ') || 'nobody'}; ${((world.now() - began) / 1000).toFixed(1)} s`);
  return { asked, renewed, behind };
}

async function main(args: readonly string[]): Promise<void> {
  const arg = (name: string): string | undefined => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const only = (arg('only') ?? PARTS.join()).split(',').filter((p): p is PartName => (PARTS as readonly string[]).includes(p));
  if (!only.length) { console.error('usage: macro-files [--previous <address>] [--fallback <folder>] [--out <folder>] [--full] [--only prices,chain,cost,left]'); process.exitCode = 2; return; }
  const warn = (line: string): void => { console.log(`${process.env.GITHUB_ACTIONS ? '::warning::Macro\'s files: ' : 'note: '}${line}`); };
  try {
    await macroFiles({ previous: arg('previous') ?? 'https://liquiditymapper.com/macro/', fallback: arg('fallback') ?? 'src/app/public/macro', out: arg('out') ?? 'dist/macro', full: args.includes('--full'), only },
      { fetch, now: Date.now, wait: ms => new Promise(done => { setTimeout(done, ms); }), say: line => { console.log(line); }, warn });
  } catch (error) { warn(why(error)); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
