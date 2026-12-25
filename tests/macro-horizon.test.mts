// Horizon's file (macro/horizon-file.ts), read as strictly as nothing half read may ever be drawn, and where it comes from (macro/horizon-source.ts). Every number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { DAY } from '../src/app/macro/candles.ts';
import { FAR, LINES, bendsBetween, dayAfter, daysAfter, heldAs, insideOn, madeOn, pricesOn, reachIn, reachOf, readHorizon, widest, type HorizonRecord } from '../src/app/macro/horizon-file.ts';
import { HorizonSource, horizonUrl } from '../src/app/macro/horizon-source.ts';
import { MACRO_KEY, MacroStore, readMacroSettings } from '../src/app/macro/state.ts';

/** Made from the close of 2 March 2020 at $1,000: each line grows evenly by its own rate, so a price between two points is known by hand. */
const MADE = Date.UTC(2020, 2, 2), END = MADE + DAY, RATE = { p10: -0.004, p25: -0.002, p50: 0, p75: 0.002, p90: 0.004 };
const line = (rate: number, points = 146): number[] => Array.from({ length: points }, (_, i) => 1000 * Math.exp(rate * 5 * (i + 1)));
const record = { from: '2001-01-01', to: '2009-12-31', wide: 90, narrow: 60, rows: [{ days: 20, wide: 96, narrow: 70 }, { days: 100, wide: 86, narrow: 58 }, { days: 730, wide: 40, narrow: 20 }] };
function raw(over: Record<string, unknown> = {}, without: readonly string[] = []): Record<string, unknown> {
  const f: Record<string, unknown> = { v: 1, asOf: END, close: 1000, step: 5, ...Object.fromEntries(LINES.map(k => [k, line(RATE[k])])), trust: 'full', record: structuredClone(record), ...over };
  for (const k of without) delete f[k]; return f;
}
const near = (a: number, b: number): void => { assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} beside ${b}`); };

test('a whole file is read as it is; its day is the one that ended when it was made', () => {
  const f = readHorizon(raw())!; assert.equal(f.trust, 'full'); assert.equal(madeOn(f), MADE); assert.equal(FAR, 730); assert.equal(reachIn(f), 730); assert.deepEqual(f.record.rows, record.rows); assert.equal(f.record.from, Date.UTC(2001, 0, 1)); assert.deepEqual(widest(f), { lo: 'p10', hi: 'p90', of: 'wide' });
  assert.equal(readHorizon(raw({ trust: 'limited' }))!.trust, 'limited');
  // Rounded to a few figures two lines may meet.
  const flat = line(0); assert.ok(readHorizon(raw({ p25: flat, p50: flat, p75: flat })));
});
test('what is left out says how far it is to be trusted: thin has the inner range alone, none has no line', () => {
  const thin = readHorizon(raw({ trust: 'thin' }, ['p10', 'p90']))!; assert.deepEqual(Object.keys(thin.lines), ['p25', 'p50', 'p75']); assert.deepEqual(widest(thin), { lo: 'p25', hi: 'p75', of: 'narrow' }); assert.equal(pricesOn(thin, 10)!.p90, undefined);
  const none = readHorizon(raw({ trust: 'none' }, LINES))!; assert.deepEqual(none.lines, {}); assert.equal(pricesOn(none, 10), null); assert.equal(reachOf(none, 0, 365), null); assert.equal(reachIn(none), 730);
  assert.equal(readHorizon(raw({ trust: 'thin' })), null, 'thin with its outer lines'); assert.equal(readHorizon(raw({ trust: 'thin' }, ['p10'])), null); assert.equal(readHorizon(raw({ trust: 'none' })), null); assert.equal(readHorizon(raw({}, ['p10', 'p90'])), null, 'full without them');
});
test('whatever is wrong with a file, it is no file', () => {
  const bent = (k: string, i: number, v: unknown): Record<string, unknown> => { const f = raw(), l = [...f[k] as unknown[]]; l[i] = v; return { ...f, [k]: l }; }, rec = (over: Record<string, unknown>): Record<string, unknown> => raw({ record: { ...record, ...over } }), rows = (...q: unknown[]): Record<string, unknown> => rec({ rows: q });
  const wrong: Record<string, unknown> = {
    nothing: null, text: 'x', list: [], empty: {}, 'another form': raw({ v: 2 }), 'another step': raw({ step: 7 }), 'no day': raw({ asOf: '2020-03-03' }), 'the middle of a day': raw({ asOf: END + 5 }), 'before all days': raw({ asOf: -DAY }), 'no number': raw({ asOf: NaN }), 'no close': raw({ close: 0 }), 'a close in words': raw({ close: '1000' }),
    'another word': raw({ trust: 'high' }), 'no trust': raw({}, ['trust']), 'a line short': raw({ p50: line(0).slice(1) }), 'a line long': raw({ p50: [...line(0), 1000] }), 'a hole': bent('p25', 3, null), 'a price of nothing': bent('p10', 72, 0), endless: bent('p90', 0, Infinity), 'lines that cross': bent('p25', 40, 2000), 'a reach of its own': raw(Object.fromEntries(LINES.map(k => [k, line(RATE[k], 100)]))), 'lines of two reaches': raw({ p90: line(RATE.p90, 73) }), 'a line that is none': raw({ p75: 'x' }), 'a line of null': raw({ p10: null }),
    'no record': raw({}, ['record']), 'a record of nothing': raw({ record: null }), 'no rows': rec({ rows: [] }), 'rows of null': rows(null), 'more than all of them': rows({ days: 30, wide: 101, narrow: 5 }), 'days that fall': rows({ days: 90, wide: 8, narrow: 5 }, { days: 30, wide: 8, narrow: 5 }), 'days past its reach': rows({ days: 800, wide: 8, narrow: 5 }), 'half a day': rows({ days: 1.5, wide: 8, narrow: 5 }), 'no aim': rec({ wide: undefined }), 'a day that is none': rec({ from: '2001-13-01' }), 'from after to': rec({ from: '2011-01-01' }),
  };
  for (const [what, file] of Object.entries(wrong)) assert.equal(readHorizon(file), null, what);
});

test('one made before they reached two years is read as it is, and says nothing past its own end', () => {
  const f = readHorizon(raw(Object.fromEntries(LINES.map(k => [k, line(RATE[k], 73)]))))!; assert.equal(reachIn(f), 365); near(pricesOn(f, 365)!.p90!, 1000 * Math.exp(0.004 * 365)); assert.equal(pricesOn(f, 366), null); assert.deepEqual(bendsBetween(f, 360, 900), [360, 365]); assert.equal(reachOf(f, 366, 700), null);
});
test('between its days a line is straight in the logarithm of the price, from the day’s own close on', () => {
  const f = readHorizon(raw())!; for (const n of [0, 1, 2.5, 5, 7, 100, 365, 729.9, 730]) for (const k of LINES) near(pricesOn(f, n)![k]!, 1000 * Math.exp(RATE[k] * n)); assert.equal(pricesOn(f, -0.1), null); assert.equal(pricesOn(f, 730.1), null);
  assert.equal(dayAfter(f, 0), MADE); assert.equal(dayAfter(f, 79), MADE + 79 * DAY); assert.equal(daysAfter(f, dayAfter(f, 79)), 79);
  assert.deepEqual(bendsBetween(f, -20, 11), [0, 5, 10, 11]); assert.deepEqual(bendsBetween(f, 5, 10), [5, 10]); assert.deepEqual(bendsBetween(f, 725, 900), [725, 730]); assert.deepEqual(bendsBetween(f, -9, -1), []); assert.deepEqual(bendsBetween(f, 731, 800), []); assert.equal(bendsBetween(f, 0, 730).length, 147);
});
test('how far it reaches is asked of the days in sight alone', () => {
  const f = readHorizon(raw())!, a = reachOf(f, -400, 100)!, b = reachOf(f, 0, 9999)!; near(a.lo, 1000 * Math.exp(-0.4)); near(a.hi, 1000 * Math.exp(0.4)); near(b.hi, 1000 * Math.exp(0.004 * 730)); assert.equal(reachOf(f, 800, 900), null); assert.equal(reachOf(f, -500, -1), null);
  const thin = reachOf(readHorizon(raw({ trust: 'thin' }, ['p10', 'p90']))!, 0, 100)!; near(thin.hi, 1000 * Math.exp(0.2));
});
test('of a hundred all are inside at first, and as many as were measured on the days they were measured on', () => {
  const r = readHorizon(raw())!.record; assert.equal(insideOn(r, 'wide', 0), 100); near(insideOn(r, 'wide', 10), 98); for (const q of record.rows) { assert.equal(insideOn(r, 'wide', q.days), q.wide); assert.equal(insideOn(r, 'narrow', q.days), q.narrow); } near(insideOn(r, 'wide', 60), 91); assert.equal(insideOn({ ...r, rows: r.rows.slice(0, 1) }, 'wide', 300), 96);
  const held = (...wide: number[]): string => { const { as, to } = heldAs({ ...r, rows: wide.map((w, i) => ({ days: 10 * (i + 1), wide: w, narrow: 0 })) } as HorizonRecord); return to ? `${as} ${to}` : as; }; assert.equal(heldAs(r).as, 'near'); assert.equal(held(95, 85, 88), 'held 30'); assert.equal(held(84, 60), 'never'); assert.equal(held(95, 88, 60), 'near 20'); assert.equal(held(95, 70, 91), 'mixed 30'); assert.equal(held(95, 70, 91, 50), 'mixed 30'); assert.equal(held(91), 'held 10');
});

const LEVELS_URL = 'https://levels.example/v1/btc/liquidations.json', URL_ = 'https://levels.example/v1/plus/btc/horizon.json';
const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
/** A source over a clock, a pass and a service that are the test's. */
function source(answer: () => { status: number; body: unknown; retryAfter?: number }, near: unknown = null) {
  const s = { pass: null as string | null, now: END + 3_600_000, asked: [] as [string, string][], refused: [] as string[], near: [] as string[] };
  const src = new HorizonSource({ pass: () => s.pass, refused: p => { s.refused.push(p); }, levelsUrl: () => LEVELS_URL, near: name => near ? `macro/${name}.json` : null },
    async (url, pass) => { s.asked.push([url, pass]); return answer(); }, async url => { s.near.push(url); return near; }, () => s.now);
  return { s, src };
}
test('nothing is asked for and nothing held without a member’s pass', async () => {
  assert.equal(horizonUrl(LEVELS_URL), URL_); assert.equal(horizonUrl('https://levels.example/other.json'), null);
  const { s, src } = source(() => ({ status: 200, body: raw() })); src.want(); await settled(); assert.equal(s.asked.length, 0); assert.equal(src.state, 'locked'); assert.equal(src.file, null); assert.equal(src.late, false);
  s.pass = 'A'; let told = 0; src.listen(() => told++); src.want(); assert.equal(src.state, 'loading'); await settled(); assert.deepEqual(s.asked, [[URL_, 'A']]); assert.equal(src.state, 'ready'); assert.ok(src.file && told >= 2);
  src.want(); await settled(); assert.equal(s.asked.length, 1, 'it changes once a day');
  s.pass = null; assert.equal(src.file, null, 'gone with the pass, before anything is asked'); src.want(); assert.equal(src.state, 'locked'); s.pass = 'B'; assert.equal(src.file, null); src.want(); await settled(); assert.equal(s.asked.length, 2);
});
test('once the next day has closed it is asked for until it comes; what is held stays, and two days on it is late', async () => {
  const { s, src } = source(() => ({ status: 200, body: raw() })); s.pass = 'A'; src.want(); await settled(); s.now = END + DAY - 1; src.want(); await settled(); assert.equal(s.asked.length, 1);
  s.now = END + DAY + 20_000; src.want(); await settled(); assert.equal(s.asked.length, 2); src.want(); await settled(); assert.equal(s.asked.length, 2, 'not again at once'); s.now += 5 * 60_000; src.want(); await settled(); assert.equal(s.asked.length, 3); assert.equal(src.state, 'ready'); assert.equal(src.late, false);
  s.now = END + 2 * DAY; assert.equal(src.late, true); assert.ok(src.file, 'the last one stays');
});
test('a refused pass is given back and never used again; a service without a Horizon, or with one nobody can read, is asked again later', async () => {
  const { s, src } = source(() => ({ status: 403, body: { error: 'plus_required' } })); s.pass = 'A'; src.want(); await settled(); assert.deepEqual(s.refused, ['A']); assert.equal(src.state, 'locked'); src.want(); await settled(); assert.equal(s.asked.length, 1);
  for (const answer of [{ status: 404, body: null }, { status: 200, body: raw({ step: 6 }) }, { status: 200, body: null }]) { const none = source(() => answer); none.s.pass = 'A'; none.src.want(); await settled(); assert.equal(none.src.state, 'absent'); assert.equal(none.src.file, null); assert.deepEqual(none.s.near, []); none.s.now += 60_000; none.src.want(); await settled(); assert.equal(none.s.asked.length, 1); none.s.now += 30 * 60_000; none.src.want(); await settled(); assert.equal(none.s.asked.length, 2); }
  const soon = source(() => ({ status: 503, body: null, retryAfter: 9 })); soon.s.pass = 'A'; soon.src.want(); await settled(); assert.equal(soon.src.state, 'waiting'); soon.s.now += 10_000; soon.src.want(); await settled(); assert.equal(soon.s.asked.length, 2);
  const down = source(() => { throw new Error('no answer'); }); down.s.pass = 'A'; down.src.want(); await settled(); assert.equal(down.src.state, 'failed'); down.s.now += 60_000; down.src.want(); await settled(); assert.equal(down.s.asked.length, 2);
});
test('on this computer a file beside the page stands in, for a member too alone', async () => {
  const { s, src } = source(() => ({ status: 404, body: null }), raw()); src.want(); await settled(); assert.deepEqual(s.near, []); s.pass = 'A'; src.want(); await settled(); assert.deepEqual(s.near, ['macro/horizon.json']); assert.equal(src.state, 'ready'); assert.ok(src.file);
  const odd = source(() => ({ status: 404, body: null }), { v: 1 }); odd.s.pass = 'A'; odd.src.want(); await settled(); assert.equal(odd.src.state, 'absent');
});
test('it is off until it is switched on, and kept apart from the Compass', () => {
  assert.deepEqual(readMacroSettings(null).horizon, { on: false }); assert.deepEqual(readMacroSettings({ horizon: { on: 'yes' } }).horizon, { on: false }); assert.deepEqual(readMacroSettings({ horizon: 7 }).horizon, { on: false });
  const kept = new Map<string, string>(), store = new MacroStore({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } as Storage); store.set({ horizon: { on: true } }); assert.equal(store.state.compass.on, false); assert.deepEqual(readMacroSettings(JSON.parse(kept.get(MACRO_KEY)!)).horizon, { on: true });
});
test('no range of the real one is among what the site serves', () => { assert.deepEqual(readdirSync('src/app/public', { recursive: true }).map(String).filter(f => /horizon/i.test(f)), []); });
