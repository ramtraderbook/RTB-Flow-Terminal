// The PnL positions (the tiers' Plus, owner's go-ahead 2026-12-02): the levels service's files as served, read and checked; the switch
// states (hidden without the tiers, the Plus mark below level 10, a member's switch); nothing opening Plus by itself; the pane's blocks and the
// leading side in words; the dots culled to the view, sized on one scale and drawn so they build up; the reader's answers (refusal, not
// ready, a gap, today's pair). The made-up files come from scripts/positions-fixture.mts, in the service's exact shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { makeFixtures, type Fixtures } from '../scripts/positions-fixture.mts';
import { BLOCK_MS, DAY_MS, DOT_GROUP, MAX_DOTS, dayStartOf, parseDay, parseDots, parseIndex, sameAnchor, type PositionsDots, INDEX_DAYS_MAX, dayText } from '../src/app/positions/format.ts';
import { setLanguage } from '../src/app/i18n.ts';
import { readFileSync as readPack } from 'node:fs';
import { dotsFrom, R_MAX, SIZE_KEY, STRENGTH_EVEN, blockAt, blockBars, countScale, dominance, dotRadius, dotShown, entryHistogram, leadOf, lowerBound, niceCeil, placeDots, unlabelledShare, type BlockBar } from '../src/app/positions/model.ts';
import { Splat, depthOf } from '../src/app/positions/splat.ts';
import { legendSentence, legendTitle, positionsLegend } from '../src/app/positions/legend.ts';
import { HELP } from '../src/app/help.ts';
import { SECTIONS, readingMinutes, sectionsShown } from '../src/app/guide/content.ts';
import { buildIndex, entriesOf, search } from '../src/app/guide/search.ts';
import { pressPositions, positionsAbsent, positionsStand, positionsSwitch } from '../src/app/positions/switch.ts';
import { POSITIONS_STORE, PositionsPrefs, readPositionsSettings } from '../src/app/positions/settings.ts';
import { AT_ONCE, DOTS_BYTES_MAX, FAILED_WAIT_MS, FILE_BYTES_MAX, PositionsSource, TODAY_EVERY_MS, TODAY_FLOOR_MS, linkRefused, linkedPositionsFetch, positionsRead, positionsUrls } from '../src/app/positions/source.ts';
import { DataLink, linkable, type LinkSource } from '../src/app/plus/link.ts';
import { Positions, type PositionsEnv } from '../src/app/positions/positions.ts';
import { createPositionsToggle } from '../src/app/positions/toggle.ts';
import { blockCard, blockLines, blockTable, cutoffNote, nowWhere, utcDay, valueLead } from '../src/app/positions/inspector.ts';
import { sizesLines } from '../src/app/positions/detail-table.ts';
import { PALETTES } from '../src/app/theme.ts';
import { inCoins, setUnits } from '../src/app/units.ts';
import { tableInk } from '../src/app/panes/pane-table.ts';
import { PLUS_TIERS, plusTiers, setPlusTiersForTests } from '../src/app/plus/config.ts';
import type { LiqAnswer, LiqFetch } from '../src/app/liq-history.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

const END = Date.parse('2026-12-02T14:05:00Z');
let fixtures: Fixtures | null = null;
/** One set of made-up files for the tests that read them (seeded: the same every run). */
const made = (): Fixtures => fixtures ??= makeFixtures({ end: END, days: 7, seed: 7, gap: 3 });
const roundTrip = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

// ---- the files as served -------------------------------------------------------------------------------------------------------------

test('the made-up files read as the service writes them: the index, every day, its dots, and today\'s pair of one snapshot', () => {
  const f = made();
  const index = parseIndex(roundTrip(f.index));
  assert.ok(index);
  assert.equal(index.today, '2026-12-02');
  assert.equal(index.days.length, 6, 'seven sealed days with one left out (the gap)');
  assert.ok(!index.days.includes('2026-11-29'), 'the third day back is the gap');
  for (const [name, files] of f.days) {
    const day = parseDay(roundTrip(files.day)), dots = parseDots(roundTrip(files.dots));
    assert.ok(day && dots, name);
    assert.equal(day.day, name); assert.equal(day.blocks.length, 4, 'a sealed day has its four blocks');
    assert.ok(day.blocks.every((b, i) => b.start === day.dayStart + i * BLOCK_MS));
    assert.ok(sameAnchor(day.anchor, dots.anchor), 'a day\'s totals and dots are of one anchor');
    assert.ok(day.anchor.asOf >= day.dayStart + DAY_MS && day.anchor.asOf < day.dayStart + DAY_MS + 3 * 3_600_000, 'anchored within three hours after the day');
    // Every position still open is a dot (but those without an entry price, which cannot be placed), each in its block and side.
    const open = day.blocks.reduce((n, b) => n + b.long.all.open + b.short.all.open, 0);
    assert.equal(dots.n + dots.skipped, open, name);
    for (let i = 1; i < dots.n; i++) assert.ok(dots.t[i]! >= dots.t[i - 1]!, 'in time order');
    // About 55 columns a day: the open times are HyperTracker's moments, shared, never spread.
    const columns = new Set(Array.from(dots.t.subarray(0, dots.n)));
    assert.ok(columns.size >= 45 && columns.size <= 65, `${name}: ${columns.size} columns`);
    assert.ok(dots.n >= 4_000 && dots.n <= 9_000, `${name}: ${dots.n} dots`);
    // The group cells agree with the dots: +PnL's open count is its dots'.
    const profitable = day.blocks.reduce((n, b) => n + b.long.profitable.open + b.short.profitable.open, 0);
    let dotsProfitable = 0; for (let i = 0; i < dots.n; i++) if (dots.group[i] === DOT_GROUP.profitable) dotsProfitable++;
    assert.ok(Math.abs(profitable - dotsProfitable) <= dots.skipped, name);
  }
  const today = parseDay(roundTrip(f.today!.day)), todayDots = parseDots(roundTrip(f.today!.dots));
  assert.ok(today && todayDots);
  assert.equal(today.blocks.length, 3, 'today at 14:05Z (positions to about 13:30Z) has begun three blocks');
  assert.ok(sameAnchor(today.anchor, todayDots.anchor));
});

test('the index: today may be null, days that are not days are left out, anything else is no index', () => {
  assert.deepEqual(parseIndex({ v: 1, coin: 'BTC', days: ['2026-11-30', 'nope', '2026-11-29', '2026-11-30', '2026-02-30'], today: null }), { days: ['2026-11-29', '2026-11-30'], lives: null, today: null });
  assert.equal(parseIndex({ v: 2, coin: 'BTC', days: [], today: null }), null, 'another format');
  assert.equal(parseIndex({ v: 1, coin: 'BTC', days: [], today: '12/02/2026' }), null, 'a today that is not a day');
  assert.equal(parseIndex({ v: 1, coin: 'BTC', today: null }), null);
  assert.equal(parseIndex(null), null); assert.equal(parseIndex([]), null);
  assert.equal(dayStartOf('2026-12-02'), Date.parse('2026-12-02T00:00:00Z')); assert.equal(dayStartOf('2026-13-01'), null);
});

const cell = (open: number, seen: number, unlabelled = 0, usd = open * 1_000): Record<string, number> => ({ open, usd, seen, unlabelled });
const side = (all: Record<string, number>, profitable: Record<string, number>, losing: Record<string, number>): Record<string, unknown> => ({ all, profitable, losing });
const anchor = { asOf: Date.parse('2026-12-01T00:20:00Z'), createdAt: Date.parse('2026-12-01T00:55:00Z'), fetchedAt: Date.parse('2026-12-01T00:55:20Z') };
const D0 = Date.parse('2026-11-30T00:00:00Z');
/** A line's words; for a line in pieces (its measure muted, who leads in the side's colour), the pieces joined, which must say the same. */
const said = (l: { text: string; runs?: readonly { text: string }[] }): string => {
  if (l.runs) assert.equal(l.runs.map(r => r.text).join(''), l.text, 'a line in pieces says what its text says');
  return l.text;
};
const dayBody = (blocks: unknown[]): Record<string, unknown> => ({ v: 1, coin: 'BTC', day: '2026-11-30', anchor, blocks });
const block = (i: number, long = side(cell(140, 180, 4), cell(50, 60, 4), cell(86, 110, 4)), short = side(cell(100, 120, 2), cell(30, 41, 2), cell(68, 77, 2))): Record<string, unknown> => ({ start: D0 + i * BLOCK_MS, long, short });

test('a day file is checked whole: blocks on the 6-hour grid once each, both sides, the three groups\' four counts', () => {
  const ok = parseDay(dayBody([block(2), block(0)]));
  assert.ok(ok); assert.deepEqual(ok.blocks.map(b => b.start), [D0, D0 + 2 * BLOCK_MS], 'put in order');
  assert.equal(parseDay(dayBody([{ ...block(0), start: D0 + 3_600_000 }])), null, 'off the grid');
  assert.equal(parseDay(dayBody([block(1), block(1)])), null, 'a block twice');
  assert.equal(parseDay(dayBody([block(0), block(1), block(2), block(3), { ...block(3), start: D0 + DAY_MS }])), null, 'past the day');
  assert.equal(parseDay(dayBody([{ ...block(0), long: side(cell(-1, 0), cell(0, 0), cell(0, 0)) }])), null, 'a negative count');
  assert.equal(parseDay(dayBody([{ ...block(0), long: side(cell(1.5, 2), cell(0, 0), cell(0, 0)) }])), null, 'a count that is not whole');
  assert.equal(parseDay(dayBody([{ ...block(0), short: { all: cell(1, 1), profitable: cell(0, 0) } }])), null, 'a group missing');
  assert.equal(parseDay({ ...dayBody([]), anchor: { asOf: 1 } }), null, 'an anchor missing its times');
  assert.deepEqual(parseDay(dayBody([]))?.blocks, [], 'a day with no block yet');
});

test('a dots file: fields by the names its row gives, rows that cannot be placed counted and left out, put in time order', () => {
  const base = { v: 1, coin: 'BTC', day: '2026-11-30', anchor };
  const t0 = D0 / 60_000;
  const d = parseDots({ ...base, row: ['side', 'group', 'usd', 'entryPrice', 'openTimeMin'], rows: [
    ['short', 'losing', 900, 91_002, t0 + 30], ['long', 'profitable', 12_043, 91_235, t0 + 5], ['long', 'unlabelled', 50, null, t0 + 6],
    ['up', 'losing', 1, 1, t0 + 7], ['long', 'everyone', 1, 1, t0 + 8], ['long', 'other', 3, 90_000, 1_000], ['long', 'other', 3, 90_100, t0 + 40],
  ] });
  assert.ok(d);
  assert.equal(d.n, 3); assert.equal(d.skipped, 4, 'no entry price, a side or group the format has not, an open time before 2024');
  assert.deepEqual([...d.t], [D0 + 5 * 60_000, D0 + 30 * 60_000, D0 + 40 * 60_000], 'in time order');
  assert.deepEqual([...d.side], [1, -1, 1]); assert.deepEqual([...d.group], [DOT_GROUP.profitable, DOT_GROUP.losing, DOT_GROUP.other]);
  assert.deepEqual([...d.usd], [12_043, 900, 3]); assert.deepEqual([...d.price], [91_235, 91_002, 90_100]);
  assert.equal(parseDots({ ...base, row: ['openTimeMin', 'entryPrice', 'usd', 'side'], rows: [] }), null, 'a field not named');
  assert.equal(parseDots({ ...base, row: ['openTimeMin', 'entryPrice', 'usd', 'side', 'group'], rows: new Array(MAX_DOTS + 1) }), null, 'more rows than are read');
});

// ---- the switch states -----------------------------------------------------------------------------------------------------------------

test('the switch: hidden without the tiers (the page before the launch), the Plus mark below level 10, a member\'s on and off', () => {
  assert.equal(PLUS_TIERS, true, 'the tiers are on since the launch');
  assert.equal(plusTiers(), true);
  for (const ent of [0, 10, 100]) for (const on of [false, true]) assert.equal(positionsSwitch({ tiers: false, service: true, ent, on }), 'hidden');
  assert.equal(positionsSwitch({ tiers: true, service: false, ent: 10, on: true }), 'hidden', 'no levels service to read from');
  assert.equal(positionsSwitch({ tiers: true, service: true, ent: 0, on: true }), 'locked', 'a saved switch does not open it without Plus');
  assert.equal(positionsSwitch({ tiers: true, service: true, ent: 9, on: false }), 'locked');
  assert.equal(positionsSwitch({ tiers: true, service: true, ent: 10, on: false }), 'off');
  assert.equal(positionsSwitch({ tiers: true, service: true, ent: 100, on: true }), 'on');
  assert.deepEqual((['hidden', 'locked', 'off', 'on'] as const).map(s => pressPositions(s, false)), ['none', 'plus', 'switch', 'switch']);
  assert.deepEqual((['hidden', 'locked', 'off', 'on'] as const).map(s => pressPositions(s, true)), ['none', 'plus', 'say', 'say'], 'on another coin the press of a member says BTC only and leaves the switch as it is');
  // The pane stands while switched on, except on another coin (owner, 2026-12-08); a replay or Plus gone leaves it, saying why.
  for (const absent of [null, 'replay', 'locked'] as const) assert.equal(positionsStand({ state: 'on', on: true, absent }), true);
  assert.equal(positionsStand({ state: 'on', on: true, absent: 'other-coin' }), false); assert.equal(positionsStand({ state: 'locked', on: true, absent: 'other-coin' }), false);
  assert.equal(positionsStand({ state: 'off', on: false, absent: null }), false); assert.equal(positionsStand({ state: 'hidden', on: true, absent: null }), false);
  assert.equal(positionsAbsent({ coin: 'ETH', replay: false, ent: 10 }), 'other-coin');
  assert.equal(positionsAbsent({ coin: 'BTC', replay: true, ent: 10 }), 'replay');
  assert.equal(positionsAbsent({ coin: 'BTC', replay: false, ent: 0 }), 'locked');
  assert.equal(positionsAbsent({ coin: 'BTC', replay: false, ent: 10 }), null);
});

test('the pane closes on its own: the circles stay, the choice is kept, and a setting from before it reads as open (Karl, 2026-12-16)', () => {
  const held = new Map<string, string>(), storage = { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => { held.set(k, v); } };
  storage.setItem(POSITIONS_STORE, JSON.stringify({ v: 1, on: true, group: 'all' }));
  const prefs = new PositionsPrefs(storage), positions = new Positions(env(), prefs, new PositionsSource({ pass: () => null, urls: () => null }));
  assert.equal(prefs.value.pane, true); assert.deepEqual([positions.drawn, positions.paneShown], [true, true]);
  let told = 0; prefs.subscribe(() => { told++; });
  prefs.set({ pane: false });
  assert.equal(told, 1, 'the page lays itself out again'); assert.deepEqual([positions.shown, positions.drawn, positions.paneShown, positions.switchState], [true, true, false, 'on']);
  assert.equal(readPositionsSettings(held.get(POSITIONS_STORE)!).pane, false, 'kept for the next visit');
  prefs.set({ on: false }); assert.deepEqual([positions.drawn, positions.paneShown], [false, false]);
  prefs.set({ on: true }); assert.deepEqual([positions.drawn, positions.paneShown], [true, false], 'the button brings back what was there');
  prefs.set({ pane: true }); assert.equal(positions.paneShown, true);
  for (const pane of [0, 'no', null]) assert.equal(readPositionsSettings(JSON.stringify({ v: 1, on: true, pane })).pane, true);
  // The page: its x puts away the pane alone and offers it back; only where Plus has gone, with no circle to keep, it switches the layer off.
  const main = fs.readFileSync('src/app/main.ts', 'utf8');
  assert.match(main, /if \(positions\.absent === 'locked'\) \{ positions\.prefs\.set\(\{ on: false \}\); return; \}\n\s+positions\.prefs\.set\(\{ pane: false \}\);\n\s+toast\(/);
  assert.equal([...main.matchAll(/positionsPane\.root\.hidden = !positions\.paneShown;/g)].length, 2);
  assert.doesNotMatch(fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8'), /(positions|pos)\.shown\b/, 'a closed pane asks for nothing');
});

test('without the tiers the page builds nothing of it: no button, no pane, no hook, no request, and the Chart deck as it was', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8'), toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  assert.match(main, /const positionFiles = plusTiers\(\) \? new PositionsSource\([\s\S]*const positions = positionFiles && followed \? new Positions\(/);
  assert.match(main, /if \(positions && positionsToggle\) \{\n\s+toolbar\.placePositions\(positionsToggle\.root\);\n\s+toolbar\.positionsOffered = \(\) => positions\.offered;[^\n]*\n\s+heat\.positionsLayer = /, 'the button and the dots only under the tiers');
  assert.match(main, /if \(positions\) \{\n\s+const pane = positionsPane = new PositionsPane\(/, 'the pane only under the tiers');
  assert.match(toolbar, /\.\.\.\(this\.#plusDeckShown \? \[deck\('plus', PLUS_NAME, this\.#hasPositions\(\) \? \[this\.#positions!\] : \[\], INNER_CONTROLS\.flatMap\(id => this\.#innerNode\(id\) \?\? \[\]\)\)\] : \[\]\)/, 'Plus deck only appears for Plus subscribers when the page hands a button over');
  assert.match(toolbar, /#hasPositions\(\): boolean \{ return this\.#positions !== null && this\.positionsOffered\?\.\(\) === true; \}/, 'it stands there for a member alone');
  // The $100 plan's two buttons (inner/): only where the page says that plan is open, and their code is fetched only then.
  assert.match(toolbar, /#innerNode\(id: InnerControl\): HTMLElement \| null \{ return this\.innerOffered\?\.\(\) === true \? this\.#inner\[id\] : null; \}/);
  assert.match(main, /if \(begun \|\| !inner\.open\) return; begun = true;\n\s+void lazy\(\(\) => import\('\.\/inner\/live\.ts'\)\)/, 'no code of it for anyone else'); assert.match(main, /toolbar\.innerOffered = \(\) => inner\.open;/);
  assert.match(toolbar, /#positions: HTMLElement \| null = null;/, 'empty until the page hands a button over');
  // A setting saved as on draws nothing without the tiers, and the reader asks nothing without a pass of Plus's level.
  let asked = 0;
  const source = new PositionsSource({ pass: () => null, urls: () => positionsUrls('https://levels.liquiditymapper.com/v1/btc/liquidations.json'), fetch: async () => { asked++; return { status: 200, body: null }; } });
  const positions = new Positions(env({ tiers: false }), new PositionsPrefs(memory(JSON.stringify({ v: 1, on: true, group: 'all' }))), source);
  assert.equal(positions.switchState, 'hidden'); assert.equal(positions.shown, false); assert.equal(positions.drawn, false);
  source.want(END - 7 * DAY_MS, END);
  assert.equal(asked, 0);
});

test('while the dots are drawn the candles are hollow, as under the trade dust, and filled again wherever they are not', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8'), heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(main, /heat\.positionsDrawn = \(\) => positions\.drawn;/, 'the page tells the map whether the dots are drawn');
  assert.match(heat, /over = \(this\.#dustOn\(state\) && !this\.#dustFailed\) \|\| this\.positionsDrawn\?\.\(\) === true;/, 'one rule for the dust and the dots');
  assert.match(heat, /hollow = over && hollowFits\(candleBody\(bar\), isPhone\(\)\)/, 'and a phone\'s narrow candle stays filled (app-phone-map.test.mts)');
  assert.match(heat, /hollow \? 'bare' : 'filled'/, 'and a hollow candle is its outline alone');
  const source = new PositionsSource({ pass: () => null, urls: () => positionsUrls('https://levels.liquiditymapper.com/v1/btc/liquidations.json'), fetch: async () => ({ status: 200, body: null }) });
  const drawn = (o: Parameters<typeof env>[0], on = true): boolean => new Positions(env(o), new PositionsPrefs(memory(JSON.stringify({ v: 1, on, group: 'all' }))), source).drawn;
  assert.equal(drawn({}), true, 'on, on BTC, with Plus: hollow');
  assert.equal(drawn({}, false), false, 'switched off: filled');
  assert.equal(drawn({ coin: 'ETH' }), false, 'another coin draws no dots: filled');
  assert.equal(drawn({ replay: true }), false, 'a replay draws no dots: filled');
  assert.equal(drawn({ ent: 0 }), false, 'locked: filled');
  assert.equal(drawn({ phone: true }), true, 'a phone draws them too (Karl, 2026-12-22)');
  const onPhone = new Positions(env({ phone: true }), new PositionsPrefs(memory(JSON.stringify({ v: 1, on: true, group: 'all', pane: true }))), source);
  assert.equal(onPhone.paneShown, false, 'without the pane under the chart, which has no room there'); assert.equal(onPhone.paneOffered, false);
  assert.equal(new Positions(env({}), new PositionsPrefs(memory(JSON.stringify({ v: 1, on: true, group: 'all', pane: true }))), source).paneShown, true);
});

/** A page's surroundings for the positions, as the tests set them. */
function env(o: Partial<{ tiers: boolean; ent: number; coin: string; replay: boolean; phone: boolean }> = {}): PositionsEnv {
  return { tiers: () => o.tiers ?? true, service: () => true, phone: () => o.phone ?? false, ent: () => o.ent ?? 10, coin: () => o.coin ?? 'BTC', replay: () => o.replay ?? false };
}
function memory(initial: string | null = null): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>(initial === null ? [] : [[POSITIONS_STORE, initial]]);
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

test('the setting: off and the +PnL traders by default, anything malformed read as that, written only on a change', () => {
  assert.deepEqual(readPositionsSettings(null), { on: false, group: 'profitable', table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true });
  assert.deepEqual(readPositionsSettings('{"v":1,"on":true,"group":"losing"}'), { on: true, group: 'losing', table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true }, 'kept before there was a table: shown');
  assert.deepEqual(readPositionsSettings('{"v":1,"on":true,"group":"losing","table":false,"groupsSplit":"size","view":"flow"}'), { on: true, group: 'losing', table: false, groupsSplit: 'size', minUsd: 0, view: 'flow', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true });
  assert.deepEqual(readPositionsSettings('{"v":1,"on":"yes","group":"whales","groupsSplit":"other","view":"bogus"}'), { on: false, group: 'profitable', table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true });
  assert.deepEqual(readPositionsSettings('{"v":2,"on":true}'), { on: false, group: 'profitable', table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true });
  assert.deepEqual(readPositionsSettings('not json'), { on: false, group: 'profitable', table: true, groupsSplit: 'pnl', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true });
  const kept = memory(), prefs = new PositionsPrefs(kept);
  let told = 0; prefs.subscribe(() => { told++; });
  assert.equal(kept.data.size, 0, 'nothing written by reading');
  prefs.set({ on: false }); assert.equal(kept.data.size, 0, 'nor by a change that changes nothing'); assert.equal(told, 0);
  prefs.set({ on: true, group: 'all', groupsSplit: 'size' });
  assert.deepEqual(JSON.parse(kept.data.get(POSITIONS_STORE)!), { v: 1, on: true, group: 'all', table: true, groupsSplit: 'size', minUsd: 0, view: 'positions', viewPicked: false, all8: false, hiddenLanes: [], liveMinutes: 5, detail: 'table', pane: true }); assert.equal(told, 1);
  prefs.set({ minUsd: 100_000 }); assert.equal(told, 2); assert.equal(readPositionsSettings(kept.data.get(POSITIONS_STORE)!).minUsd, 100_000);
  prefs.set({ view: 'flow' }); assert.equal(told, 3); assert.equal(readPositionsSettings(kept.data.get(POSITIONS_STORE)!).view, 'flow');
  assert.equal(readPositionsSettings(kept.data.get(POSITIONS_STORE)!).viewPicked, false, 'a view written with another change is no choice');
  prefs.set({ view: 'flow', viewPicked: true }); assert.equal(told, 4, 'a press on the view already shown is a choice all the same');
  assert.equal(readPositionsSettings(kept.data.get(POSITIONS_STORE)!).viewPicked, true);
  assert.equal(readPositionsSettings('{"v":1,"viewPicked":"yes"}').viewPicked, false, 'only true is a choice');
  prefs.set({ liveMinutes: 30 }); assert.equal(readPositionsSettings(kept.data.get(POSITIONS_STORE)!).liveMinutes, 30, 'the live window is kept');
  for (const bad of ['7', '0', '"5"', 'null', '1440']) assert.equal(readPositionsSettings(`{"v":1,"liveMinutes":${bad}}`).liveMinutes, 5, `a window not offered reads as 5 minutes: ${bad}`);
  for (const bad of ['-5', '"big"', 'null', '1e999']) assert.equal(readPositionsSettings(`{"v":1,"on":true,"minUsd":${bad}}`).minUsd, 0, bad);
});

test('the Plus deck\'s button: the Plus mark and no lamp below level 10; a member\'s press switches the layer and lights the lamp (no New badge)', () => {
  const page = new FakePage(), done = page.install();
  try {
    let ent = 0;
    const positions = new Positions({ ...env(), ent: () => ent }, new PositionsPrefs(memory()), new PositionsSource({ pass: () => null, urls: () => null }));
    const toggle = createPositionsToggle(positions, () => null), root = toggle.root as unknown as FakeElement;
    const main = root.querySelector('.pos-btn')!, lock = root.querySelector('.pos-lock')!;
    assert.equal(root.querySelector('.pos-new'), null, 'no New mark');
    assert.equal(positions.switchState, 'locked');
    assert.equal(lock.hidden, false, 'the Plus mark'); assert.equal(lock.textContent, 'Plus');
    assert.equal(main.dataset.state, 'off');
    assert.equal(root.querySelector('.split-cfg')?.getAttribute('aria-label'), 'Settings: PnL positions');
    ent = 10; toggle.sync();
    assert.equal(positions.switchState, 'off'); assert.equal(lock.hidden, true);
    main.click();
    assert.equal(positions.prefs.value.on, true); assert.equal(main.dataset.state, 'on'); assert.equal(main.getAttribute('aria-pressed'), 'true');
    main.click();
    assert.equal(positions.prefs.value.on, false); assert.equal(main.dataset.state, 'off');
    toggle.destroy();
  } finally { done(); }
});

test('nothing opens Plus by itself: the positions\' only openers are the button\'s and the pane\'s own clicks, and the reader opens nothing', () => {
  const files = ['src/app/positions/toggle.ts', 'src/app/panes/positions-pane.ts'];
  let found = 0;
  for (const file of files) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    (function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && /^(togglePlus|pressPlus|seePlus|openSheet|startPatreon)$/.test(node.expression.getText())) {
        found++;
        assert.equal(node.expression.getText(), 'togglePlus', `${file}: only the locks' opener`);
        let fn: ts.Node | undefined = node.parent;
        while (fn && !ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) fn = fn.parent;
        const holder = fn?.parent;
        const onClick = !!holder && ((ts.isBinaryExpression(holder) && /\.onclick$/.test(holder.left.getText()))
          || (ts.isCallExpression(holder) && /addEventListener$/.test(holder.expression.getText()) && holder.arguments[0]?.getText() === '\'click\''));
        assert.ok(onClick, `${file}: ${node.getText()} is not a click's`);
      }
      ts.forEachChild(node, visit);
    })(sf);
  }
  assert.equal(found, 3, 'the button, its panel\'s "See what Plus adds", and the pane\'s link');
  for (const file of ['src/app/positions/source.ts', 'src/app/positions/positions.ts', 'src/app/positions/layer.ts', 'src/app/positions/inspector.ts', 'src/app/positions/words.ts']) {
    assert.ok(!/togglePlus|pressPlus|seePlus|openSheet|startPatreon|togglePanel/.test(fs.readFileSync(file, 'utf8')), `${file} opens nothing`);
  }
});

// ---- the pane's blocks and words ---------------------------------------------------------------------------------------------------------

test('a block\'s bars for each group: the fill is still open, the outline first seen (Everyone\'s with the unlabelled), never under the fill', () => {
  const day = parseDay(dayBody([block(0), block(1, side(cell(10, 3, 8), cell(1, 1, 8), cell(1, 2, 8)), side(cell(0, 0), cell(0, 0), cell(0, 0)))]))!;
  const [all0, all1] = blockBars(day, 'all', false), [p0] = blockBars(day, 'profitable', false), [l0] = blockBars(day, 'losing', true);
  assert.deepEqual(all0!.long, { seen: 184, open: 140, usd: 140_000, late: 4 }, 'Everyone: seen 180 and the 4 unlabelled');
  assert.deepEqual(all0!.short, { seen: 122, open: 100, usd: 100_000, late: 2 });
  assert.deepEqual(all1!.long, { seen: 11, open: 10, usd: 10_000, late: 8 }, 'seen 3 + 8 unlabelled');
  assert.deepEqual(p0!.long, { seen: 60, open: 50, usd: 50_000 }, '+PnL: its own sightings; the unlabelled are in no group');
  assert.equal(l0!.provisional, true); assert.deepEqual(l0!.short, { seen: 77, open: 68, usd: 68_000 });
  assert.equal(all0!.unlabelled, 6); assert.equal(all0!.end - all0!.start, BLOCK_MS);
  assert.equal(blockAt([all0!, all1!], D0 + BLOCK_MS + 1)?.start, D0 + BLOCK_MS); assert.equal(blockAt([all0!], D0 + BLOCK_MS), null);
  // One count scale for the view: the largest outline in view, rounded up for the axis.
  assert.equal(countScale([all0!, all1!], D0, D0 + DAY_MS), 200);
  assert.equal(countScale([all0!, all1!], D0 + BLOCK_MS, D0 + DAY_MS), 15, 'only the blocks in view');
  assert.deepEqual([0, 1, 7, 734, 1_210, 2_600, 10_000].map(niceCeil), [1, 1, 8, 800, 1_500, 3_000, 10_000]);
  assert.ok(Math.abs(unlabelledShare(day) - (6 + 8) / (240 + 10)) < 1e-12);
});

test('the leading side drawn stronger and the other paler, full from 2:1, alike where the words call them about even', () => {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
  assert.deepEqual(dominance(100, 100), { long: STRENGTH_EVEN, short: STRENGTH_EVEN });
  assert.deepEqual(dominance(101, 100), { long: STRENGTH_EVEN, short: STRENGTH_EVEN }, 'within the balance: about even, as leadOf says');
  assert.deepEqual(dominance(0, 0), { long: STRENGTH_EVEN, short: STRENGTH_EVEN });
  const full = dominance(200, 100);
  assert.ok(near(full.long, 0.95) && near(full.short, 0.38), '2:1 is full: the bot\'s strongest and palest');
  assert.deepEqual(dominance(900, 100), full, 'past 2:1 no stronger');
  assert.deepEqual(dominance(0, 5), { long: full.short, short: full.long }, 'one side alone: full');
  const half = dominance(100, 150);
  assert.ok(near(half.short, STRENGTH_EVEN + 0.29 * 0.6) && near(half.long, STRENGTH_EVEN - 0.28 * 0.6), '1.5:1 is 0.6 of the way');
  // The bars and the words never disagree on which side leads.
  for (let i = 0; i < 2_000; i++) {
    const l = Math.floor(Math.random() * 400), s = Math.floor(Math.random() * 400), st = dominance(l, s), lead = leadOf(l, s).side;
    assert.equal(Math.sign(st.long - st.short), lead, `${l} longs, ${s} shorts`);
    assert.ok(st.long >= 0.38 - 1e-9 && st.long <= 0.95 + 1e-9 && st.short >= 0.38 - 1e-9 && st.short <= 0.95 + 1e-9);
  }
});

test('the leading side in words: named with how many times the other it is, about even within the balance, one side alone', () => {
  assert.deepEqual(leadOf(140, 100), { side: 1, text: 'Longs 1.40× the shorts' });
  assert.deepEqual(leadOf(205, 451), { side: -1, text: 'Shorts 2.20× the longs' });
  assert.deepEqual(leadOf(1_300, 100), { side: 1, text: 'Longs 13.0× the shorts' });
  assert.deepEqual(leadOf(101, 100), { side: 0, text: 'Longs and shorts about even' });
  assert.deepEqual(leadOf(5, 0), { side: 1, text: 'Only longs' });
  assert.deepEqual(leadOf(0, 5), { side: -1, text: 'Only shorts' });
  assert.deepEqual(leadOf(0, 0), { side: 0, text: 'None still open' });
  assert.equal(nowWhere({ lo: 90_000, hi: 91_000 }, 90_500), null, 'among the entries: the line says it');
  assert.equal(nowWhere({ lo: 90_000, hi: 91_000 }, 92_345.6), 'Price now, 92,346: above these entries');
  assert.equal(nowWhere({ lo: 90_000, hi: 91_000 }, 89_000), 'Price now, 89,000: below these entries');
});

// ---- the dots: culled, sized, drawn -----------------------------------------------------------------------------------------------------

/** Dots as the reader holds them, from [minutes after D0, price, usd, side, group code, which of the eight groups]. */
function dotsOf(rows: [number, number, number, 1 | -1, number, number?][]): PositionsDots {
  const n = rows.length, sorted = [...rows].sort((a, b) => a[0] - b[0]);
  return { day: '2026-11-30', dayStart: D0, anchor, n, skipped: 0, t: Float64Array.from(sorted, r => D0 + r[0] * 60_000), price: Float64Array.from(sorted, r => r[1]),
    usd: Float64Array.from(sorted, r => r[2]), side: Int8Array.from(sorted, r => r[3]), group: Uint8Array.from(sorted, r => r[4]), band: Int8Array.from(sorted, r => r[5] ?? -1), banded: sorted.some(r => r[5] !== undefined) };
}
const P = DOT_GROUP.profitable, L = DOT_GROUP.losing, U = DOT_GROUP.unlabelled;
/** A plot of one hour by 100 px wide and 1,000 dollars by 100 px tall: a minute is 100/60 px, a dollar 0.1 px. */
const PLOT = { t0: D0, t1: D0 + 3_600_000, p0: 90_000, p1: 91_000, pw: 100, ph: 100 };

test('a smallest size keeps the dots of that value and larger, in their order; none set keeps the very same set', () => {
  const d = dotsOf([[1, 90_100, 5_000, 1, P], [2, 90_200, 100_000, -1, L], [3, 90_300, 99_999, 1, P], [4, 90_400, 2_000_000, 1, U]]);
  assert.equal(dotsFrom(d, 0), d); assert.equal(dotsFrom(d, 1_000), d, 'nothing left out');
  const big = dotsFrom(d, 100_000);
  assert.deepEqual([big.n, [...big.usd], [...big.price], [...big.side], [...big.group]], [2, [100_000, 2_000_000], [90_200, 90_400], [-1, 1], [L, U]]);
  assert.deepEqual([...big.t], [D0 + 2 * 60_000, D0 + 4 * 60_000]); assert.equal(dotsFrom(d, 1e9).n, 0);
});

test('dots: only those in view (and its margin) and of the group are drawn, found by binary search in time order', () => {
  const d = dotsOf([[-30, 90_500, 1_000, 1, P], [-1, 90_500, 1_000, 1, P], [10, 90_500, 1_000, 1, P], [20, 89_000, 1_000, 1, P], [30, 90_200, 1_000, -1, L], [61, 90_500, 1_000, 1, P], [200, 90_500, 1_000, 1, P]]);
  assert.equal(lowerBound(d.t, d.n, D0), 2); assert.equal(lowerBound(d.t, d.n, D0 - 60_001), 1); assert.equal(lowerBound(d.t, d.n, D0 + 1e9), d.n);
  const inView = placeDots([d], PLOT, { margin: 0, group: 'all' });
  assert.equal(inView.n, 2, 'the dot at 10 min and the short at 30; the one below the plot\'s prices and those outside its time are culled');
  const withMargin = placeDots([d], PLOT, { margin: 2, group: 'all' });
  assert.equal(withMargin.n, 4, 'a 2 px margin takes the dots a minute either side too');
  assert.equal(placeDots([d], PLOT, { margin: 0, group: 'profitable' }).n, 1, '+PnL alone');
  assert.equal(placeDots([d], PLOT, { margin: 0, group: 'losing' }).n, 1, '−PnL alone');
  assert.deepEqual([1, -1].map(side => Array.from(placeDots([d], PLOT, { margin: 0, group: 'all', side: side as 1 | -1 }).side)), [[1], [-1]], 'one side alone');
  assert.equal(placeDots([d], PLOT, { margin: 0, group: 'all', from: D0 + 25 * 60_000, to: D0 + 35 * 60_000 }).n, 1, 'a block\'s own');
  const last = dotsOf([[1, 90_100, 5_000, 1, U]]);
  assert.ok(dotShown(last, 0, 'all') && !dotShown(last, 0, 'profitable') && !dotShown(last, 0, 'losing'), 'the unlabelled are Everyone\'s alone');
  assert.equal(placeDots([d], { ...PLOT, t1: PLOT.t0 }, { margin: 0, group: 'all' }).n, 0, 'no span, nothing');
});

test('dots: one fixed size scale, the mock\'s legend ($2K, $200K, $1M), never rescaled to what is in view', () => {
  // The mock's radiusOf: 3 + 17 √(min(usd, 5M) / 5M), in CSS px.
  assert.deepEqual(SIZE_KEY, [2_000, 200_000, 1_000_000]);
  assert.deepEqual(SIZE_KEY.map(u => +dotRadius(u).toFixed(2)), [3.34, 6.4, 10.6]);
  assert.equal(dotRadius(5e6), R_MAX); assert.equal(dotRadius(4e7), R_MAX, 'clamped: $5M and up the largest'); assert.equal(R_MAX, 20);
  assert.equal(dotRadius(0), 3); assert.equal(dotRadius(-5), 3); assert.equal(dotRadius(Number.NaN), 3, 'the floor: no value still has a place');
  // A whale in view changes nobody else's size.
  const small = dotsOf([[10, 90_500, 2_000, 1, P], [20, 90_400, 200_000, -1, P]]);
  const whale = dotsOf([[10, 90_500, 2_000, 1, P], [20, 90_400, 200_000, -1, P], [30, 90_300, 3e7, 1, P]]);
  const a = placeDots([small], PLOT, { margin: 0, group: 'all' }), b = placeDots([whale], PLOT, { margin: 0, group: 'all' });
  const radii = (m: typeof a): number[] => Array.from(m.r.subarray(0, m.n), r => +r.toFixed(2)).sort((x, y) => x - y);
  assert.deepEqual(radii(a), [3.34, 6.4]);
  assert.deepEqual(radii(b), [3.34, 6.4, 20]);
  assert.deepEqual(Array.from(b.r, r => +r.toFixed(2)), [20, 6.4, 3.34], 'the largest first, so the small are laid over it');
  assert.deepEqual(Array.from(b.count), [1, 1, 1]);
});

test('dots: merged only past the limit, where one side and one size step share a pixel; a count, never a sum of values', () => {
  // Same moment (one column), prices 3 dollars apart (0.3 px, one pixel), both $2K and $3K (the floor's step); a short there; a large long there.
  const d = dotsOf([[30, 90_505, 3_000, 1, P], [30, 90_508, 2_000, 1, P], [30, 90_506, 2_000, -1, P], [30, 90_507, 4e6, 1, P], [36, 90_505, 500, 1, P]]);
  const all = placeDots([d], PLOT, { margin: 0, group: 'all' });
  assert.equal(all.n, 5, 'under the limit every dot is drawn');
  const m = placeDots([d], PLOT, { margin: 0, group: 'all', mergeAbove: 2 });
  assert.equal(m.n, 4, 'the two small longs on one pixel joined; the short, the large long and the long 10 px later apart');
  const k = Array.from({ length: m.n }, (_, i) => i).find(i => m.count[i] === 2)!;
  assert.equal(m.side[k], 1);
  assert.ok(Math.abs(m.r[k]! - dotRadius(3_000)) < 1e-6, 'the larger of the two sizes, not the size of their sum');
  assert.ok(Math.abs(m.x[k]! - 50) < 1e-4 && Math.abs(m.y[k]! - (49.5 + 49.2) / 2) < 1e-4, 'at their mean place');
  assert.ok(Math.abs(m.r[0]! - dotRadius(4e6)) < 1e-6, 'the large long kept its own size, and comes first');
  assert.equal(Array.from(m.count).reduce((s, c) => s + c, 0), 5, 'every position in some dot');
});

test('the splat: overlapping dots build up (depth adds), the rim is a little brighter than the disc, the sides mix, and each picture starts clean', () => {
  const look = { fill: depthOf(0.17), rim: depthOf(0.1), halo: 0 }, s = new Splat();
  const alphaAt = (x: number, y: number): number => s.bytes[(y * s.w + x) * 4 + 3]!;
  const rgbAt = (x: number, y: number): number[] => Array.from(s.bytes.subarray((y * s.w + x) * 4, (y * s.w + x) * 4 + 3));
  const BUY: [number, number, number] = [0, 255, 200], SELL: [number, number, number] = [255, 60, 60];
  s.begin(40, 20);
  s.dot(10.5, 10.5, 4, true, look, 1, 0, 0);
  let rect = s.finish(BUY, SELL);
  assert.ok(rect && rect.x <= 5 && rect.x + rect.w >= 16 && rect.y <= 5, `the rectangle written: ${JSON.stringify(rect)}`);
  const one = alphaAt(10, 10);
  assert.ok(Math.abs(one - 0.17 * 255) <= 1.5, `one dot's centre at its own strength: ${one}`);
  assert.ok(alphaAt(14, 10) > one, `the rim brighter than the disc: ${alphaAt(14, 10)} over ${one}`);
  assert.deepEqual(rgbAt(10, 10), BUY);
  assert.equal(alphaAt(30, 10), 0, 'nothing where no dot is');
  // A second picture: the first is gone; three dots on one spot hide as much as 1 - 0.83³ of what is behind.
  s.begin(40, 20);
  for (let i = 0; i < 3; i++) s.dot(10.5, 10.5, 4, true, look, 1, 0, 0);
  s.dot(30.5, 10.5, 4, false, look, 1, 0, 0, 3);
  rect = s.finish(BUY, SELL);
  assert.ok(Math.abs(alphaAt(10, 10) - (1 - 0.83 ** 3) * 255) <= 1.5, `built up: ${alphaAt(10, 10)}`);
  assert.equal(alphaAt(30, 10), alphaAt(10, 10), 'a merged dot of three hides as much as three');
  assert.deepEqual(rgbAt(30, 10), SELL);
  // The sides meet: the colour is the mix of their depths.
  s.begin(40, 20);
  s.dot(10.5, 10.5, 4, true, look, 1, 0, 0);
  s.dot(10.5, 10.5, 4, false, look, 1, 0, 0);
  s.finish(BUY, SELL);
  assert.ok(rgbAt(10, 10).every((v, i) => Math.abs(v - [128, 158, 130][i]!) <= 1), `half of each: ${rgbAt(10, 10).join(', ')}`);
  assert.ok(Math.abs(alphaAt(10, 10) - (1 - 0.83 ** 2) * 255) <= 1.5);
  // A dot off the picture draws nothing and breaks nothing; an empty picture writes nothing.
  s.begin(40, 20);
  s.dot(-50, -50, 4, true, look, 1, 0, 0); s.dot(Number.NaN, 5, 4, true, look, 1, 0, 0);
  assert.equal(s.finish(BUY, SELL), null);
  assert.ok(s.bytes.every(v => v === 0), 'the last picture cleared');
});

test('dots at scale: a week of made-up files (some 40,000) culls to the view, and its +PnL dots come near the mock\'s 13,000', () => {
  const f = made(), sets = [...f.days.values()].map(d => parseDots(roundTrip(d.dots))!).concat(parseDots(roundTrip(f.today!.dots))!);
  const total = sets.reduce((n, s) => n + s.n, 0);
  assert.ok(total > 30_000, `${total} dots`);
  const lo = Math.min(...sets.map(s => Math.min(...s.price.subarray(0, s.n)))), hi = Math.max(...sets.map(s => Math.max(...s.price.subarray(0, s.n))));
  const week = { t0: Math.floor(END / DAY_MS) * DAY_MS - 7 * DAY_MS, t1: END, p0: lo, p1: hi, pw: 1_400, ph: 700 };
  const started = performance.now(), all = placeDots(sets, week, { margin: 96, group: 'all', mergeAbove: Infinity }), ms = performance.now() - started;
  assert.equal(all.n, total, 'all of them in view, none merged without a limit');
  assert.ok(ms < 2_000, `${ms.toFixed(0)} ms`);
  const plus = placeDots(sets, week, { margin: 96, group: 'profitable', mergeAbove: Infinity });
  assert.ok(plus.n > 8_000 && plus.n < 16_000, `${plus.n} +PnL dots in the week`);
  const merged = placeDots(sets, week, { margin: 96, group: 'all' });
  assert.ok(merged.n < total * 0.8, `${merged.n} drawn of ${total}: past the limit, the coinciding ones merged`);
  assert.equal(merged.count.reduce((a, b) => a + b, 0), total, 'every dot in some merged one');
  const day = { ...week, t0: END - DAY_MS }, oneDay = placeDots(sets, day, { margin: 0, group: 'profitable' });
  assert.ok(oneDay.n < total / 4, 'a day\'s view reads its own dots, of its group');
  const h = entryHistogram(sets, 'all', END - DAY_MS + BLOCK_MS, END - DAY_MS + 2 * BLOCK_MS);
  assert.ok(h && h.longs.length === 13 && h.n > 100);
  assert.equal(h.longs.reduce((a, b) => a + b, 0) + h.shorts.reduce((a, b) => a + b, 0) <= h.n, true, 'the far few left out of the rows');
  assert.equal(entryHistogram(sets, 'all', END + DAY_MS, END + 2 * DAY_MS), null);
});

// ---- the reader ------------------------------------------------------------------------------------------------------------------------

const LEVELS = 'https://levels.liquiditymapper.com/v1/btc/liquidations.json';
test('the routes beside the levels file, a local stand-in\'s too', () => {
  const u = positionsUrls(LEVELS)!;
  assert.equal(u.index, 'https://levels.liquiditymapper.com/v1/plus/btc/positions-index.json');
  assert.equal(u.today, 'https://levels.liquiditymapper.com/v1/plus/btc/positions-today.json');
  assert.equal(u.todayDots, 'https://levels.liquiditymapper.com/v1/plus/btc/positions-dots-today.json');
  assert.equal(u.day('2026-11-30'), 'https://levels.liquiditymapper.com/v1/plus/btc/positions/2026-11-30.json');
  assert.equal(u.dots('2026-11-30'), 'https://levels.liquiditymapper.com/v1/plus/btc/positions-dots/2026-11-30.json');
  assert.equal(positionsUrls('http://127.0.0.1:8797/v1/btc/liquidations.json')!.index, 'http://127.0.0.1:8797/v1/plus/btc/positions-index.json');
  assert.equal(positionsUrls('https://example.com/levels.json'), null);
});

/** A levels service of made-up files behind `fetch`, counting what it was asked, with what each path answers changed by `answer`. */
function service(f: Fixtures, answer: (path: string, pass: string | null | undefined) => LiqAnswer | null = () => null) {
  const asked: { path: string; pass: string | null | undefined }[] = [];
  let inFlight = 0, most = 0;
  const fetch = async (url: string, pass?: string | null): Promise<LiqAnswer> => {
    const p = url.replace('https://levels.liquiditymapper.com', '');
    asked.push({ path: p, pass }); inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => setTimeout(r, 1));
    inFlight--;
    const own = answer(p, pass);
    if (own) return own;
    if (pass !== PASS && pass !== PASS2) return { status: 403, body: { error: 'plus_required' } };
    if (p.endsWith('/positions-index.json')) return { status: 200, body: roundTrip(f.index) };
    if (p.endsWith('/positions-today.json')) return { status: 200, body: roundTrip(f.today!.day) };
    if (p.endsWith('/positions-dots-today.json')) return { status: 200, body: roundTrip(f.today!.dots) };
    const m = /\/positions(-dots)?\/(\d{4}-\d{2}-\d{2})\.json$/.exec(p), files = m ? f.days.get(m[2]!) : undefined;
    if (files) return { status: 200, body: roundTrip(m![1] ? files.dots : files.day) };
    return { status: 404, body: null };
  };
  return { fetch, asked, most: () => most };
}
const PASS = 'v1.eyJzdWIiOiJwYXRyZW9uOjEiLCJleHAiOjk5OTk5OTk5OTk5OTksImVudCI6MTB9.c2ln', PASS2 = 'v1.eyJzdWIiOiJwYXRyZW9uOjEiLCJleHAiOjk5OTk5OTk5OTk5OTgsImVudCI6MTB9.c2ln';
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 2)); };

test('the reader: the index, then the days in view (newest first, two at a time) and today\'s pair, all with the pass; a sealed day once', async () => {
  const f = made(), s = service(f);
  let now = END, pass: string | null = PASS;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => pass, urls: () => positionsUrls(LEVELS) });
  assert.equal(source.load(), 'idle');
  source.want(END - 7 * DAY_MS, END);
  assert.deepEqual(s.asked.map(a => a.path), ['/v1/plus/btc/positions-index.json'], 'the index first');
  for (let i = 0; i < 6; i++) { await settle(); source.want(END - 7 * DAY_MS, END); }
  assert.ok(s.asked.every(a => a.pass === PASS), 'every route with the pass');
  const days = s.asked.filter(a => /\/positions\/\d/.test(a.path)).map(a => a.path.slice(-15, -5));
  assert.deepEqual(days, [...f.index.days].reverse(), 'each sealed day once, newest first; the gap never asked');
  assert.ok(s.most() <= 2 * 2 + 1, `at most two pairs (today's among them) and the index at once: ${s.most()}`);
  assert.equal(source.days().length, 6); assert.equal(source.today?.totals.day, '2026-12-02'); assert.equal(source.load(), 'ready');
  const before = s.asked.length;
  source.want(END - 7 * DAY_MS, END); await settle();
  assert.equal(s.asked.length, before, 'nothing again within five minutes');
  now = END + TODAY_EVERY_MS;
  source.want(END - 7 * DAY_MS, END); await settle();
  assert.deepEqual(s.asked.slice(before).map(a => a.path).sort(), ['/v1/plus/btc/positions-dots-today.json', '/v1/plus/btc/positions-index.json', '/v1/plus/btc/positions-today.json'], 'five minutes on: the index and today\'s pair again, no sealed day');
  // Without a pass of Plus's level nothing is asked.
  pass = null; const quiet = s.asked.length; now += TODAY_EVERY_MS;
  source.want(END - 7 * DAY_MS, END); await settle();
  assert.equal(s.asked.length, quiet);
});

test('the reader: the gate\'s refusal hands the pass back once and asks nothing more with it; a new pass starts again', async () => {
  const f = made();
  let refuse = true;
  const s = service(f, () => refuse ? { status: 403, body: { error: 'plus_required' } } : null);
  let pass = PASS; const handed: string[] = [];
  const source = new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => pass, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  for (let i = 0; i < 5; i++) { source.want(END - DAY_MS, END); await settle(); }
  assert.deepEqual(handed, [PASS], 'handed back once');
  assert.equal(s.asked.length, 1, 'one request for that pass, never a loop');
  assert.equal(source.load(), 'refused');
  refuse = false; pass = PASS;
  source.want(END - DAY_MS, END); await settle();
  assert.equal(s.asked.length, 1, 'the same pass again asks nothing');
  pass = PASS2;
  source.want(END - DAY_MS, END); await settle();
  assert.ok(s.asked.length > 1 && s.asked.slice(1).every(a => a.pass === PASS2), 'a renewed pass reads again');
  assert.notEqual(source.load(), 'refused');
  // A 403 that is not the gate's (a firewall's page) is a failed read, never a refusal.
  const other = service(f, () => ({ status: 403, body: null })), handed2: string[] = [];
  const s2 = new PositionsSource({ fetch: other.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS), refused: p => { handed2.push(p); } });
  s2.want(END - DAY_MS, END); await settle();
  assert.deepEqual(handed2, []); assert.equal(s2.load(), 'failed');
});

test('the reader: a 503 is not ready, asked again after its Retry-After; no answer is a failure, a minute later; a day\'s 404 is a gap', async () => {
  const f = made();
  let busy = true, now = END;
  const s = service(f, p => busy && p.endsWith('/positions-index.json') ? { status: 503, body: null, retryAfter: 30 } : p.includes(f.index.days[5]!) ? { status: 404, body: null } : null);
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  source.want(END - DAY_MS * 2, END); await settle();
  assert.equal(source.load(), 'not-ready');
  source.want(END - DAY_MS * 2, END); await settle();
  assert.equal(s.asked.length, 1, 'not before its Retry-After');
  busy = false; now += 30_000;
  for (let i = 0; i < 4; i++) { source.want(END - DAY_MS * 2, END); await settle(); }
  assert.equal(source.load(), 'ready');
  assert.equal(source.missing(f.index.days[5]!), true, 'yesterday answered 404: a gap');
  const failing = new PositionsSource({ fetch: async () => { throw new Error('offline'); }, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  failing.want(END - DAY_MS, END); await settle();
  assert.equal(failing.load(), 'failed');
  assert.ok(FAILED_WAIT_MS === 60_000);
});

test('the reader: at the rollover a today pair of another day than the index is read once, and the index again, never in a loop', async () => {
  const f = made(), next = roundTrip(f.today!.day) as Record<string, unknown>, nextDots = roundTrip(f.today!.dots) as Record<string, unknown>;
  // The service has rolled over: its today files are of the next day while the index read a moment ago still names today.
  next.day = '2026-12-03'; nextDots.day = '2026-12-03';
  const later = Date.parse('2026-12-03T00:00:00Z');
  for (const file of [next, nextDots]) file.anchor = { asOf: later + 60_000, createdAt: later + 2_160_000, fetchedAt: later + 2_180_000 };
  next.blocks = []; nextDots.rows = [];
  let rolled = false;
  const s = service(f, p => rolled && p.endsWith('/positions-today.json') ? { status: 200, body: next } : rolled && p.endsWith('/positions-dots-today.json') ? { status: 200, body: nextDots } : null);
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 3_600_000, END); await settle(); }
  const before = s.asked.length;
  rolled = true; now += TODAY_EVERY_MS;
  for (let i = 0; i < 8; i++) { source.want(END - 3_600_000, END); await settle(); now += 1_000; }
  const asked = s.asked.slice(before).map(a => a.path.replace('/v1/plus/btc/', ''));
  assert.equal(asked.filter(a => a === 'positions-today.json').length, 1, `today's pair once within its floor: ${asked.join(', ')}`);
  assert.ok(asked.filter(a => a === 'positions-index.json').length >= 1, 'the index read again');
  assert.equal(source.today?.totals.day, '2026-12-03');
  assert.ok(TODAY_FLOOR_MS >= 10_000);
});

test('the reader: today\'s totals and dots are taken only as a pair of one snapshot', async () => {
  const f = made(), other = roundTrip(f.today!.dots) as Record<string, unknown>;
  other.anchor = { ...(other.anchor as Record<string, number>), asOf: (other.anchor as Record<string, number>).asOf + 1_800_000 };
  let mixed = true;
  const s = service(f, p => mixed && p.endsWith('/positions-dots-today.json') ? { status: 200, body: other } : null);
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 3_600_000, END); await settle(); }
  const held = source.today;
  assert.equal(held, null, 'two snapshots\' files: neither taken');
  mixed = false; now += TODAY_FLOOR_MS;
  source.want(END - 3_600_000, END); await settle();
  assert.ok(source.today && sameAnchor(source.today.totals.anchor, source.today.dots.anchor));
});

// ---- the reads through the data link (Addendum B, 2026-12-02) ----------------------------------------------------------------------------

const ORIGIN = 'https://levels.liquiditymapper.com', API = 'https://plus.example.test/v1', LINK_A = `${ORIGIN}/v1/k/${'a'.repeat(43)}/`;
const FILE: LiqAnswer = { status: 200, body: { v: 1 } }, REFUSED: LiqAnswer = { status: 403, body: { error: 'plus_required' } };

test('the reader asks a sealed day\'s two files as sealed (the browser\'s cache may answer them) and the index and today\'s pair as live', async () => {
  const f = made(), s = service(f), kinds = new Map<string, boolean>();
  const source = new PositionsSource({ fetch: async (url, pass, sealed) => { kinds.set(url.replace(ORIGIN, ''), sealed); return s.fetch(url, pass); }, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 4; i++) { source.want(END - 2 * DAY_MS, END); await settle(); }
  assert.equal(kinds.get('/v1/plus/btc/positions-index.json'), false);
  assert.equal(kinds.get('/v1/plus/btc/positions-today.json'), false);
  assert.equal(kinds.get('/v1/plus/btc/positions-dots-today.json'), false);
  const days = [...kinds].filter(([p]) => /\/\d{4}-\d{2}-\d{2}\.json$/.test(p));
  assert.ok(days.length >= 4 && days.every(([, sealed]) => sealed), JSON.stringify(days));
});

test('through the data link: every positions file read from the link first, with no pass; a sealed day with the browser\'s default cache, the live files revalidated', async () => {
  for (const name of ['positions-index.json', 'positions-today.json', 'positions-dots-today.json', 'positions/2026-11-30.json', 'positions-dots/2026-11-30.json']) {
    assert.deepEqual(linkable(`${ORIGIN}/v1/plus/btc/${name}`, END), { origin: ORIGIN, rest: `plus/btc/${name}` }, name);
  }
  const now = END, reads: { url: string; pass: string | null | undefined; cache: string }[] = [], asks: string[] = [];
  const readWith = (cache: RequestCache): LiqFetch => async (url, pass) => { reads.push({ url, pass, cache }); return FILE; };
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); return { status: 200, body: { base: LINK_A, until: now + 6 * 3_600_000, now } }; }, () => now);
  const read = linkedPositionsFetch(link, readWith), u = positionsUrls(LEVELS)!;
  assert.deepEqual(await read(u.index, PASS, false), FILE);
  await read(u.todayDots, PASS, false);
  await read(u.dots('2026-11-30'), PASS, true);
  await read(u.day('2026-11-30'), PASS, true);
  assert.deepEqual(reads, [
    { url: `${LINK_A}plus/btc/positions-index.json`, pass: null, cache: 'no-cache' },
    { url: `${LINK_A}plus/btc/positions-dots-today.json`, pass: null, cache: 'no-cache' },
    { url: `${LINK_A}plus/btc/positions-dots/2026-11-30.json`, pass: null, cache: 'default' },
    { url: `${LINK_A}plus/btc/positions/2026-11-30.json`, pass: null, cache: 'default' },
  ]);
  assert.deepEqual(asks, [PASS], 'the link asked for once, with the pass, and kept');
});

test('through the data link: a refused link (the service before it answers these routes on the link) is dropped and asked again once, then the file is read with the pass', async () => {
  let now = END;
  const reads: { url: string; pass: string | null | undefined; cache: string }[] = [], asks: string[] = [];
  const readWith = (cache: RequestCache): LiqFetch => async (url, pass) => { reads.push({ url, pass, cache }); return url.includes('/v1/k/') ? REFUSED : pass === PASS ? FILE : REFUSED; };
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); return { status: 200, body: { base: LINK_A, until: now + 6 * 3_600_000, now } }; }, () => now);
  const read = linkedPositionsFetch(link, readWith), u = positionsUrls(LEVELS)!;
  assert.deepEqual(await read(u.today, PASS, false), FILE, 'the file, read the old way');
  assert.deepEqual(reads.map(r => [r.url, r.pass, r.cache]), [[`${LINK_A}plus/btc/positions-today.json`, null, 'no-cache'], [u.today, PASS, 'no-cache']]);
  assert.equal(asks.length, 2, 'a new link asked for once; the same one came back, so the link rests');
  // While it rests, the files go straight the old way, a sealed day still with the default cache, and no link is asked for.
  reads.length = 0; now += 60_000;
  assert.deepEqual(await read(u.dots('2026-11-30'), PASS, true), FILE);
  assert.deepEqual(reads.map(r => [r.url, r.pass, r.cache]), [[u.dots('2026-11-30'), PASS, 'default']]);
  assert.equal(asks.length, 2);
  // The pass refused too: the source hands it back, as before.
  const handed: string[] = [];
  const source = new PositionsSource({ fetch: linkedPositionsFetch(link, () => async () => REFUSED), now: () => now, pass: () => PASS2, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  source.want(END - DAY_MS, END); await settle();
  assert.deepEqual(handed, [PASS2]);
});

test('through the data link: a 404 there (the service before its link build answers every positions path so) counts as refused, then the pass; a day missing with the pass is still a gap', async () => {
  const now = END, reads: [string, string | null | undefined, string][] = [], asks: string[] = [];
  const missingDay = '2026-11-28';
  const readWith = (cache: RequestCache): LiqFetch => async (url, pass) => {
    reads.push([url, pass, cache]);
    if (url.includes('/v1/k/')) return { status: 404, body: null };
    return url.includes(missingDay) ? { status: 404, body: null } : pass === PASS ? FILE : REFUSED;
  };
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); return { status: 200, body: { base: LINK_A, until: now + 6 * 3_600_000, now } }; }, () => now);
  const read = linkedPositionsFetch(link, readWith), u = positionsUrls(LEVELS)!;
  assert.deepEqual(await read(u.index, PASS, false), FILE, 'the index, read with the pass: never a 404 that darkens the layer');
  assert.deepEqual(reads, [[`${LINK_A}plus/btc/positions-index.json`, null, 'no-cache'], [u.index, PASS, 'no-cache']]);
  assert.equal(asks.length, 2, 'a new link asked for once; the same came back, so the link rests');
  reads.length = 0;
  assert.deepEqual(await read(u.dots(missingDay), PASS, true), { status: 404, body: null }, 'a day missing on the pass path too: its 404 is its answer');
  assert.deepEqual(reads, [[u.dots(missingDay), PASS, 'default']], 'while the link rests, straight with the pass');
  assert.ok(linkRefused({ status: 404, body: null }) && linkRefused(REFUSED) && !linkRefused({ status: 503, body: null }) && !linkRefused(FILE));
});

test('below Plus\'s level nothing is asked: no file and no link', async () => {
  const reads: string[] = [], asks: string[] = [];
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); return { status: 200, body: { base: LINK_A, until: END + 3_600_000, now: END } }; }, () => END);
  const source = new PositionsSource({ fetch: linkedPositionsFetch(link, () => async url => { reads.push(url); return FILE; }), now: () => END, pass: () => null, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 7 * DAY_MS, END); await settle(); }
  assert.deepEqual([reads, asks], [[], []]);
});

test('through the page\'s own fetch: the link read asks the cache as the file needs and sends no pass; the old way sends it', async () => {
  const real = globalThis.fetch, seen: { url: string; auth: string | null; cache: RequestCache | undefined }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, auth: new Headers(init?.headers).get('authorization'), cache: init?.cache });
    if (url === `${API}/link`) return new Response(JSON.stringify({ base: LINK_A, until: Date.now() + 6 * 3_600_000, now: Date.now() }), { status: 200 });
    return url.includes('/v1/k/') && url.endsWith('-today.json') ? new Response(JSON.stringify({ error: 'plus_required' }), { status: 403 }) : new Response('{"v":1}', { status: 200 });
  }) as typeof fetch;
  try {
    const read = linkedPositionsFetch(new DataLink(() => API)), u = positionsUrls(LEVELS)!;
    await read(u.dots('2026-11-30'), PASS, true);
    await read(u.index, PASS, false);
    assert.deepEqual(seen, [
      { url: `${API}/link`, auth: `Bearer ${PASS}`, cache: 'no-store' },
      { url: `${LINK_A}plus/btc/positions-dots/2026-11-30.json`, auth: null, cache: 'default' },
      { url: `${LINK_A}plus/btc/positions-index.json`, auth: null, cache: 'no-cache' },
    ]);
    // A 403 on the link: a new link asked for once, then the pass.
    seen.length = 0;
    await read(u.today, PASS, false);
    assert.deepEqual(seen.map(r => [r.url, r.auth, r.cache]), [
      [`${LINK_A}plus/btc/positions-today.json`, null, 'no-cache'], [`${API}/link`, `Bearer ${PASS}`, 'no-store'], [u.today, `Bearer ${PASS}`, 'no-cache'],
    ]);
  } finally { globalThis.fetch = real; }
});

// ---- Sol's review, round 4 (2026-12-02) --------------------------------------------------------------------------------------------

test('the pass can go while a read is on its way: Remove during a pending link sends no positions request, and the late answer changes nothing', async () => {
  let current: string | null = PASS, release: () => void = () => {};
  const gate = new Promise<void>(r => { release = r; }), reads: string[] = [], asks: string[] = [], handed: string[] = [];
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); await gate; return { status: 200, body: { base: LINK_A, until: END + 6 * 3_600_000, now: END } }; }, () => END);
  const read = linkedPositionsFetch(link, () => async url => { reads.push(url); return FILE; }, () => current);
  const source = new PositionsSource({ fetch: read, now: () => END, pass: () => current, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  source.want(END - DAY_MS, END);
  await settle();
  assert.deepEqual(asks, [PASS], 'the link asked for, its answer on its way');
  current = null; // Remove
  release(); await settle();
  assert.deepEqual(reads, [], 'no positions request once the pass went: neither through the link nor with the pass');
  assert.deepEqual(handed, []);
  assert.equal(source.index, null, 'the late answer changed nothing');
  assert.equal(source.load(), 'idle');
  // A pass of Plus's level again: the reads start over, through the link the tab holds.
  current = PASS2; source.want(END - DAY_MS, END); await settle();
  const after = reads as string[]; // (deepEqual above narrowed it to an empty array)
  assert.ok(after.length > 0 && after.every(u => u.startsWith(LINK_A)));
});

test('a linked 404 whose pass went meanwhile asks for no new link and falls back to nothing', async () => {
  let current: string | null = PASS;
  const reads: [string, string | null | undefined][] = [], asks: string[] = [];
  const link = new DataLink(() => API, async (_url, pass) => { asks.push(pass); return { status: 200, body: { base: LINK_A, until: END + 6 * 3_600_000, now: END } }; }, () => END);
  const read = linkedPositionsFetch(link, () => async (url, pass) => { reads.push([url, pass]); current = null; return { status: 404, body: null }; }, () => current);
  await assert.rejects(read(positionsUrls(LEVELS)!.index, PASS, false));
  assert.deepEqual(reads, [[`${LINK_A}plus/btc/positions-index.json`, null]], 'the one linked read, and no bearer fallback');
  assert.deepEqual(asks, [PASS], 'no new link asked for');
  // The page's reader is the guarded one: the source's default fetch rechecks its own pass in force (a refused one is not) before each send,
  // over the tab's link and the page's read, and the page gives it no other.
  const src = fs.readFileSync('src/app/positions/source.ts', 'utf8'), main = fs.readFileSync('src/app/main.ts', 'utf8');
  assert.match(src, /this\.#fetch = deps\.fetch \?\? linkedPositionsFetch\(deps\.link \?\? dataLink\(\), deps\.readWith \?\? positionsRead, \(\) => this\.#inForce\(\)\);/);
  assert.match(src, /#inForce\(\): string \| null \{\s+const pass = this\.#deps\.pass\(this\.#now\(\)\);\s+return pass !== null && pass === this\.#refusedPass \? null : pass;/);
  assert.match(src, /#current\(pass: string, generation: number\): boolean \{ return generation === this\.#generation && this\.#inForce\(\) === pass; \}/);
  const pageSource = /new PositionsSource\(\{[^\n]*\}\)/.exec(main)?.[0] ?? '';
  assert.ok(pageSource.includes('pass:') && !/\b(fetch|link|readWith)\s*:/.test(pageSource), pageSource);
});

test('a pass the gate refused is used no more by the reads on their way: no new link, nothing sent with it, the shared link left alone', async () => {
  // Two days read at once; the newer one's files are refused (through the link and with the pass), and the pass stays in force meanwhile, as
  // it does until the store has written the refusal down. Then the older day's linked reads answer 404, which would drop the link, ask a new
  // one and fall back to the pass.
  const newer = '2026-12-01', older = '2026-11-30';
  let release: () => void = () => {};
  const gate = new Promise<void>(r => { release = r; }), gets: string[] = [], drops: string[] = [], withPass: string[] = [], handed: string[] = [];
  const link: LinkSource = { get: async p => { gets.push(p); return LINK_A; }, drop: base => { drops.push(base); } };
  const readWith = (): LiqFetch => async (url, pass) => {
    await new Promise(r => setTimeout(r, 1));
    if (pass) withPass.push(url);
    if (url.endsWith('/positions-index.json')) return { status: 200, body: { v: 1, coin: 'BTC', days: [older, newer], today: null } };
    if (url.includes(newer)) return REFUSED;
    await gate;
    return { status: 404, body: null };
  };
  const source = new PositionsSource({ link, readWith, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  for (let i = 0; i < 3; i++) { source.want(dayStartOf(older)!, dayStartOf(newer)! + DAY_MS); await settle(); }
  assert.deepEqual(handed, [PASS], 'the refusal handed back once');
  assert.ok(withPass.some(u => u.includes(newer)), 'the refused day went to the pass, as before');
  const before = { gets: gets.length, drops: drops.length, withPass: withPass.length };
  release(); await settle();
  assert.deepEqual({ gets: gets.length, drops: drops.length, withPass: withPass.length }, before, 'after the refusal: no new link, the link not dropped, nothing with the pass');
  assert.equal(source.load(), 'refused');
  assert.deepEqual(source.days(), []);
  // The guard's own drop, pinned: only while the read's pass is in force.
  assert.match(fs.readFileSync('src/app/positions/source.ts', 'utf8'), /drop: \(base, quiet\) => \{ if \(still\(\)\) link\.drop\(base, quiet\); \}/);
});

test('a positions file is read for at most its size before it is parsed: past it the body is cut off and the read answers 413, asked again ten minutes later', async () => {
  const real = globalThis.fetch;
  const padded = (bytes: number): string => `{"v":1,"pad":"${'x'.repeat(bytes)}"}`;
  globalThis.fetch = (async (input: RequestInfo | URL) => new Response(String(input).includes('index') ? padded(FILE_BYTES_MAX + 10) : padded(2 * 1024 * 1024), { status: 200 })) as typeof fetch;
  try {
    const read = positionsRead('no-cache');
    assert.deepEqual(await read(`${ORIGIN}/v1/plus/btc/positions-index.json`, PASS), { status: 413, body: null }, 'an index past 1 MiB');
    assert.equal((await read(`${ORIGIN}/v1/plus/btc/positions-dots/2026-11-30.json`, PASS)).status, 200, 'a dots file of 2 MiB is within its own size');
  } finally { globalThis.fetch = real; }
  assert.equal(DOTS_BYTES_MAX, 24 * 1024 * 1024);
  // The source: a day whose dots file answers 413 fails, and is asked again after ten minutes, not one.
  const f = made(), s = service(f, p => p.includes('/positions-dots/') ? { status: 413, body: null } : null);
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 3 * DAY_MS, END - 2 * DAY_MS); await settle(); }
  const asked = (): number => s.asked.filter(a => a.path.endsWith('/positions-dots/2026-11-29.json') || a.path.endsWith('/positions-dots/2026-11-30.json')).length;
  const first = asked();
  now += 2 * 60_000; source.want(END - 3 * DAY_MS, END - 2 * DAY_MS); await settle();
  assert.equal(asked(), first, 'not again after two minutes');
  now += 9 * 60_000; source.want(END - 3 * DAY_MS, END - 2 * DAY_MS); await settle();
  assert.ok(asked() > first, 'again after ten');
});

test('a file past its size waits its ten minutes whatever shorter wait the other file of its pair asked for (a 503 of five seconds)', async () => {
  const f = made(), day = f.index.days.at(-1)!;
  const s = service(f, p => p.endsWith('/positions-today.json') || p.endsWith(`/positions/${day}.json`) ? { status: 503, body: null, retryAfter: 5 }
    : p.endsWith('/positions-dots-today.json') || p.endsWith(`/positions-dots/${day}.json`) ? { status: 413, body: null } : null);
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  const look = async (): Promise<void> => { for (let i = 0; i < 3; i++) { source.want(dayStartOf(day)!, END); await settle(); } };
  const asked = (): number[] => [s.asked.filter(a => a.path.endsWith('/positions-dots-today.json')).length, s.asked.filter(a => a.path.endsWith(`/positions-dots/${day}.json`)).length];
  await look();
  const first = asked();
  assert.ok(first[0]! > 0 && first[1]! > 0, 'today\'s pair and the day\'s both read');
  now += 6_000; await look();
  now += 5 * 60_000; await look();
  assert.deepEqual(asked(), first, 'not after five seconds, nor five minutes');
  now += 5 * 60_000; await look();
  assert.ok(asked()[0]! > first[0]! && asked()[1]! > first[1]!, 'again after ten');
});

test('a snapshot time the page cannot write (finite, but before 2024 or past the dates a browser has) is no snapshot', () => {
  const day = (asOf: number): unknown => parseDay({ ...dayBody([block(0)]), anchor: { ...anchor, asOf } });
  assert.ok(day(anchor.asOf));
  for (const bad of [1e17, 8.64e15 + 1, 253_402_300_800_000, Date.parse('2023-12-31T23:59:59Z'), 1_000, -1]) assert.equal(day(bad), null, String(bad));
  const dots = (createdAt: number): unknown => parseDots({ v: 1, coin: 'BTC', day: '2026-11-30', anchor: { ...anchor, createdAt }, row: ['openTimeMin', 'entryPrice', 'usd', 'side', 'group'], rows: [] });
  assert.ok(dots(anchor.createdAt)); assert.equal(dots(1e17), null);
  // What the inspector would have thrown on, had such a pair been taken.
  assert.throws(() => utcDay(1e17));
});

test('the index is read for its newest days at most', () => {
  const many = Array.from({ length: 2_000 }, (_, i) => dayText(Date.UTC(2020, 0, 1) + i * DAY_MS));
  const index = parseIndex({ v: 1, coin: 'BTC', days: many, today: null })!;
  assert.equal(index.days.length, INDEX_DAYS_MAX); assert.equal(index.days.at(-1), many.at(-1));
});

/**
 * A levels service of sealed days of chosen sizes, and of today's pair if `today` is given: each day's totals, and its dots of that many rows
 * in time order, of one snapshot (today's latest some 40 minutes before `END`, its dots spread over the day so far). Counts the dots files it
 * was asked for (today's as `today`).
 */
function sizedService(days: Record<string, number>, today?: { day: string; n: number }) {
  const dotsAsked: string[] = [], bodies = new Map<string, unknown>();
  const sealedAnchor = (start: number): Record<string, number> => ({ asOf: start + DAY_MS + 20 * 60_000, createdAt: start + DAY_MS + 55 * 60_000, fetchedAt: start + DAY_MS + 55 * 60_000 + 20_000 });
  const todayAnchor = { asOf: END - 40 * 60_000, createdAt: END - 5 * 60_000, fetchedAt: END - 5 * 60_000 + 20_000 };
  const totals = (day: string, start: number, anchor: Record<string, number>, blocks: number): unknown => ({ v: 1, coin: 'BTC', day, anchor,
    blocks: Array.from({ length: blocks }, (_, i) => ({ start: start + i * BLOCK_MS, long: side(cell(1, 1), cell(1, 1), cell(0, 0)), short: side(cell(0, 0), cell(0, 0), cell(0, 0)) })) });
  // Made once a file and answered again (the reader never changes a body it reads).
  const dots = (key: string, day: string, start: number, anchor: Record<string, number>, n: number, minutes: number): unknown => {
    let body = bodies.get(key);
    if (!body) {
      const first = start / 60_000, rows: unknown[] = new Array(n);
      for (let i = 0; i < n; i++) rows[i] = [first + Math.floor(i * minutes / n), 90_000 + (i % 2_000), 1_000, i % 2 ? 'long' : 'short', 'profitable'];
      bodies.set(key, body = { v: 1, coin: 'BTC', day, anchor, row: ['openTimeMin', 'entryPrice', 'usd', 'side', 'group'], rows });
    }
    return body;
  };
  const fetch = async (url: string): Promise<LiqAnswer> => {
    await new Promise(r => setTimeout(r, 1));
    if (url.endsWith('/positions-index.json')) return { status: 200, body: { v: 1, coin: 'BTC', days: Object.keys(days).sort(), today: today?.day ?? null } };
    if (today && (url.endsWith('/positions-today.json') || url.endsWith('/positions-dots-today.json'))) {
      const start = dayStartOf(today.day)!;
      if (url.endsWith('/positions-today.json')) return { status: 200, body: totals(today.day, start, todayAnchor, Math.floor((END - start) / BLOCK_MS) + 1) };
      dotsAsked.push('today');
      return { status: 200, body: dots('today', today.day, start, todayAnchor, today.n, Math.floor((todayAnchor.asOf - start) / 60_000)) };
    }
    const m = /\/positions(-dots)?\/(\d{4}-\d{2}-\d{2})\.json$/.exec(url), day = m?.[2], n = day ? days[day] : undefined;
    if (!m || !day || n === undefined) return { status: 404, body: null };
    const start = dayStartOf(day)!, anchor = sealedAnchor(start);
    if (!m[1]) return { status: 200, body: totals(day, start, anchor, 4) };
    dotsAsked.push(day);
    return { status: 200, body: dots(day, day, start, anchor, n, 1_440) };
  };
  return { fetch, dotsAsked };
}
/** The budget these tests have: four days of 250,000. */
const DOTS_KEPT = 1_000_000;
/** A source over `sizedService(days, today)`, the dots it held each time what it holds changed, and a view to look at (asked for a few times). */
function sizedSource(days: Record<string, number>, today?: { day: string; n: number }) {
  const s = sizedService(days, today), changes: number[] = [];
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS), kept: DOTS_KEPT });
  source.listen(() => { changes.push(source.heldDots()); });
  // Asked for round after round until two rounds change nothing (a round's reads come within its first timer turn here).
  const view = async (from: string, to: string): Promise<void> => {
    now += 60_000;
    for (let round = 0, quiet = 0; round < 16 && quiet < 2; round++) {
      const before = source.version;
      source.want(Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T00:00:00Z`));
      for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 2));
      quiet = source.version === before ? quiet + 1 : 0;
    }
  };
  const held = (): string[] => source.days().map(d => d.totals.day);
  return { source, view, held, changes, dotsAsked: s.dotsAsked };
}

test('the budget of dots: four days of 250,000 fill it exactly, and a fifth day coming into view still comes, the days out of view letting it in', async () => {
  assert.equal(MAX_DOTS, 250_000);
  const q = 250_000, r = sizedSource({ '2026-11-20': q, '2026-11-21': q, '2026-11-22': q, '2026-11-23': q, '2026-11-26': q });
  await r.view('2026-11-20', '2026-11-24');
  assert.deepEqual(r.held(), ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']);
  assert.equal(r.source.heldDots(), DOTS_KEPT, 'full, exactly');
  // Panned to a day of its own: it comes (it did not, at the cap), one day out of view having made the room.
  await r.view('2026-11-26', '2026-11-27');
  assert.ok(r.held().includes('2026-11-26'), r.held().join(' '));
  assert.equal(r.held().length, 4); assert.equal(r.source.heldDots(), DOTS_KEPT);
  assert.ok(Math.max(...r.changes) <= DOTS_KEPT, 'never past the budget once a pair has come');
  // And back: the day let go comes again, another out of view making room for it.
  await r.view('2026-11-20', '2026-11-24');
  assert.deepEqual(r.held().filter(d => d < '2026-11-24'), ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']);
  assert.ok(Math.max(...r.changes) <= DOTS_KEPT);
});

test('the budget of dots: two days on their way while it is all but full are kept within it once they come, the newest days in view first', async () => {
  // Newer days: four days in view hold 999,999 dots, then two newer days of 250,000 come into the same view and are asked for at once.
  const q = 250_000, newer = sizedSource({ '2026-11-20': q, '2026-11-21': q, '2026-11-22': q, '2026-11-23': q - 1, '2026-11-24': q, '2026-11-25': q });
  await newer.view('2026-11-20', '2026-11-24');
  assert.equal(newer.source.heldDots(), DOTS_KEPT - 1);
  await newer.view('2026-11-20', '2026-11-26');
  assert.ok(Math.max(...newer.changes) <= DOTS_KEPT, 'never past the budget once a pair has come');
  assert.deepEqual(newer.held(), ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25'], 'the newest keep theirs, the oldest in view let go');
  // The days let go are not asked for again while there is no room for them: no read and drop over and over.
  const asked = newer.dotsAsked.length;
  await newer.view('2026-11-20', '2026-11-26');
  assert.equal(newer.dotsAsked.length, asked);
  // Once there is room for them (the newer days out of view), the days let go come back, read again at the size they had.
  await newer.view('2026-11-20', '2026-11-23');
  assert.deepEqual(newer.held().filter(d => d <= '2026-11-22'), ['2026-11-20', '2026-11-21', '2026-11-22']);
  assert.ok(newer.dotsAsked.length > asked && Math.max(...newer.changes) <= DOTS_KEPT);
  // Older days: the two that come are the oldest in view, so they are the ones let go, and the four newer keep theirs.
  const older = sizedSource({ '2026-11-20': q, '2026-11-21': q, '2026-11-22': q, '2026-11-23': q, '2026-11-24': q, '2026-11-25': q - 1 });
  await older.view('2026-11-22', '2026-11-26');
  assert.equal(older.source.heldDots(), DOTS_KEPT - 1);
  await older.view('2026-11-20', '2026-11-26');
  assert.ok(older.dotsAsked.includes('2026-11-20') && older.dotsAsked.includes('2026-11-21'), 'both asked for, with one dot of room');
  assert.ok(Math.max(...older.changes) <= DOTS_KEPT);
  assert.deepEqual(older.held(), ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
});

test('the budget of dots: today\'s pair out of view gives way, so four days of 250,000 in view all come; back at today it is read again', async () => {
  const q = 250_000, r = sizedSource({ '2026-11-20': q, '2026-11-21': q, '2026-11-22': q, '2026-11-23': q }, { day: '2026-12-02', n: q });
  const todayDots = (): number | null => r.source.today?.dots.n ?? null;
  await r.view('2026-12-02', '2026-12-03');
  assert.equal(todayDots(), q, 'today\'s 250,000 held');
  // Panned to four sealed days of 250,000: they fit the budget exactly once today's pair, out of view, has given way.
  await r.view('2026-11-20', '2026-11-24');
  assert.deepEqual(r.held(), ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']);
  assert.equal(todayDots(), null); assert.equal(r.source.heldDots(), DOTS_KEPT);
  assert.ok(Math.max(...r.changes) <= DOTS_KEPT, 'never past the budget once a pair has come');
  // Back at today: its pair is read again, a sealed day out of view making the room.
  await r.view('2026-12-02', '2026-12-03');
  assert.equal(todayDots(), q); assert.equal(r.dotsAsked.filter(d => d === 'today').length, 2);
  assert.equal(r.held().length, 3); assert.ok(Math.max(...r.changes) <= DOTS_KEPT);
});

test('at most two pairs are read at once, today\'s among them', async () => {
  const f = made(), s = service(f);
  let inFlight = 0, most = 0;
  const fetch = async (url: string, pass: string): Promise<LiqAnswer> => {
    const dots = url.includes('/positions-dots');
    if (dots) { inFlight++; most = Math.max(most, inFlight); }
    try { return await s.fetch(url, pass); } finally { if (dots) inFlight--; }
  };
  const source = new PositionsSource({ fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 8; i++) { source.want(END - 7 * DAY_MS, END); await settle(); }
  assert.equal(AT_ONCE, 2);
  assert.equal(most, AT_ONCE, 'two dots files on their way at most: today\'s pair counts as one of the two');
  assert.equal(source.days().length, 6); assert.equal(source.today?.totals.day, '2026-12-02');
});

test('a reset keeps the bounds: the pairs on their way keep their slots until they come back, and a refused pass stays refused', async () => {
  const f = made(), s = service(f);
  let inFlight = 0, most = 0, hold = true;
  const waiting: (() => void)[] = [];
  const fetch = async (url: string, pass: string): Promise<LiqAnswer> => {
    const dots = url.includes('/positions-dots');
    if (dots) { inFlight++; most = Math.max(most, inFlight); if (hold) await new Promise<void>(r => { waiting.push(r); }); }
    try { return await s.fetch(url, pass); } finally { if (dots) inFlight--; }
  };
  const source = new PositionsSource({ fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 7 * DAY_MS, END); await settle(); }
  assert.equal(inFlight, AT_ONCE, 'two pairs on their way, their dots held back');
  source.reset();
  for (let i = 0; i < 3; i++) { source.want(END - 7 * DAY_MS, END); await settle(); }
  assert.equal(most, AT_ONCE, 'no third dots file while the two from before the reset are on their way');
  hold = false;
  for (const go of waiting.splice(0)) go();
  for (let i = 0; i < 8; i++) { source.want(END - 7 * DAY_MS, END); await settle(); }
  assert.equal(most, AT_ONCE); assert.equal(source.days().length, 6); assert.equal(source.today?.totals.day, '2026-12-02');
  // A pass the gate refused stays refused through a reset: nothing is asked with it.
  const t = service(f, () => REFUSED), handed: string[] = [];
  const refusing = new PositionsSource({ fetch: t.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  for (let i = 0; i < 2; i++) { refusing.want(END - DAY_MS, END); await settle(); }
  assert.deepEqual(handed, [PASS]);
  const asked = t.asked.length;
  refusing.reset();
  for (let i = 0; i < 3; i++) { refusing.want(END - DAY_MS, END); await settle(); }
  assert.equal(t.asked.length, asked, 'nothing asked with the refused pass after the reset');
  assert.equal(refusing.load(), 'refused'); assert.deepEqual(handed, [PASS]);
});

test('the gate\'s refusal is taken as soon as one file of a pair answers it: the other, still on its way, then sends nothing more with the pass', async () => {
  for (const which of ['sealed', 'today'] as const) {
    const day = '2026-12-01', today = '2026-12-02';
    const totalsPath = which === 'sealed' ? `/positions/${day}.json` : '/positions-today.json', dotsPath = which === 'sealed' ? `/positions-dots/${day}.json` : '/positions-dots-today.json';
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; }), gets: string[] = [], drops: string[] = [], withPass: string[] = [], handed: string[] = [];
    const link: LinkSource = { get: async p => { gets.push(p); return LINK_A; }, drop: base => { drops.push(base); } };
    // The totals are refused (through the link, then with the pass); the dots are still on their way, then answer 404 through the link,
    // which would drop the link, ask a new one and fall back to the pass.
    const readWith = (): LiqFetch => async (url, pass) => {
      await new Promise(r => setTimeout(r, 1));
      if (pass) withPass.push(url);
      if (url.endsWith('/positions-index.json')) return { status: 200, body: { v: 1, coin: 'BTC', days: which === 'sealed' ? [day] : [], today: which === 'today' ? today : null } };
      if (url.endsWith(totalsPath)) return REFUSED;
      if (url.endsWith(dotsPath)) { await gate; return { status: 404, body: null }; }
      return { status: 404, body: null };
    };
    const source = new PositionsSource({ link, readWith, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
    const [t0, t1] = which === 'sealed' ? [dayStartOf(day)!, dayStartOf(day)! + DAY_MS] : [END - 3_600_000, END];
    for (let i = 0; i < 3; i++) { source.want(t0, t1); await settle(); }
    assert.deepEqual(handed, [PASS], `${which}: the pass handed back while the dots are still on their way`);
    assert.equal(source.load(), 'refused');
    const before = { gets: gets.length, drops: drops.length, withPass: withPass.length };
    release(); await settle();
    assert.deepEqual({ gets: gets.length, drops: drops.length, withPass: withPass.length }, before, `${which}: the dots, answering after it, ask no link, drop none and send nothing with the pass`);
    assert.deepEqual(handed, [PASS]);
  }
});

test('a sealed day is taken only as a pair of one snapshot, and a dot outside its file\'s UTC day is left out', async () => {
  const f = made(), day = '2026-11-30', files = f.days.get(day)!;
  const other = roundTrip(files.dots) as { anchor: Record<string, number>; rows: unknown[][] };
  other.anchor = { ...other.anchor, asOf: other.anchor.asOf! + 60_000 };
  const s = service(f, p => p.endsWith(`/positions-dots/${day}.json`) ? { status: 200, body: other } : null);
  const source = new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(Date.parse(`${day}T00:00:00Z`), Date.parse(`${day}T23:00:00Z`)); await settle(); }
  assert.ok(!source.days().some(d => d.totals.day === day), 'totals and dots of two snapshots: not drawn');
  const body = roundTrip(files.dots) as { rows: unknown[][] }, start = dayStartOf(day)!, before = parseDots(roundTrip(files.dots))!;
  body.rows.push([(start + DAY_MS) / 60_000, 90_000, 1_000, 'long', 'profitable'], [start / 60_000 - 1, 90_000, 1_000, 'short', 'profitable']);
  const parsed = parseDots(body)!;
  assert.equal(parsed.n, before.n); assert.equal(parsed.skipped, before.skipped + 2, 'the next midnight and the minute before the day, both left out');
  assert.ok(parsed.t[0]! >= start && parsed.t[parsed.n - 1]! < start + DAY_MS);
  // What the budget counts is what is held: the columns as long as the dots kept, in time order (as here) or put in order.
  const lengths = (d: typeof parsed): number[] => [d.t.length, d.price.length, d.usd.length, d.side.length, d.group.length];
  assert.ok(parsed.n < body.rows.length);
  assert.deepEqual(lengths(parsed), new Array(5).fill(parsed.n), 'rows left out hold no room');
  body.rows.unshift(body.rows.pop()!, body.rows.pop()!, body.rows[body.rows.length - 1]!);
  const unordered = parseDots(body)!;
  assert.equal(unordered.n, before.n + 1); assert.deepEqual(lengths(unordered), new Array(5).fill(unordered.n));
});

test('today\'s pair: two snapshots\' files wait the 30 s floor, and a refusal from either file hands the pass back', async () => {
  const f = made(), other = roundTrip(f.today!.dots) as Record<string, unknown>;
  other.anchor = { ...(other.anchor as Record<string, number>), asOf: (other.anchor as Record<string, number>).asOf + 1_800_000 };
  const s = service(f, p => p.endsWith('/positions-dots-today.json') ? { status: 200, body: other } : null);
  let now = END;
  const source = new PositionsSource({ fetch: s.fetch, now: () => now, pass: () => PASS, urls: () => positionsUrls(LEVELS) });
  for (let i = 0; i < 3; i++) { source.want(END - 3_600_000, END); await settle(); }
  const reads = (): number => s.asked.filter(a => a.path.endsWith('/positions-today.json')).length, first = reads();
  now += 15_000; source.want(END - 3_600_000, END); await settle();
  assert.equal(reads(), first, 'not after 15 s');
  now += 16_000; source.want(END - 3_600_000, END); await settle();
  assert.equal(reads(), first + 1, 'again after the 30 s floor');
  // Totals not ready (503), dots refused (403 plus_required): the refusal decides.
  const handed: string[] = [];
  const t = service(f, p => p.endsWith('/positions-today.json') ? { status: 503, body: null, retryAfter: 30 } : p.endsWith('/positions-dots-today.json') ? REFUSED : null);
  const refusing = new PositionsSource({ fetch: t.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS), refused: p => { handed.push(p); } });
  for (let i = 0; i < 3; i++) { refusing.want(END - 3_600_000, END); await settle(); }
  assert.deepEqual(handed, [PASS]);
});

test('the inspector says a sealed day\'s own snapshot time, and at the rollover a day held twice is drawn once', async () => {
  assert.equal(cutoffNote({ provisional: false, anchor: { asOf: Date.parse('2026-12-01T00:20:00Z'), createdAt: 1, fetchedAt: 1 } }), 'Still open: at the snapshot of Tue, Dec 1, 00:20 UTC.');
  assert.equal(cutoffNote({ provisional: true, anchor: { asOf: Date.parse('2026-12-02T13:25:00Z'), createdAt: 1, fetchedAt: 1 } }), 'Still open: at the latest snapshot, 13:25 UTC.');
  // At the rollover the sealed pair of the day today's held pair is of arrives.
  const f = made(), todayName = f.index.today!;
  const s = service(f, p => p.endsWith('/positions-index.json') ? { status: 200, body: { ...(roundTrip(f.index) as object), days: [...f.index.days, todayName] } }
    : p.endsWith(`/positions/${todayName}.json`) ? { status: 200, body: roundTrip(f.today!.day) } : p.endsWith(`/positions-dots/${todayName}.json`) ? { status: 200, body: roundTrip(f.today!.dots) } : null);
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) }));
  positions.prefs.set({ on: true });
  for (let i = 0; i < 4; i++) { positions.source.want(END - 3 * DAY_MS, END + 3_600_000); await settle(); }
  assert.ok(positions.source.today && positions.source.days().some(d => d.totals.day === todayName), 'both held');
  assert.equal(positions.sets().filter(d => d.day === todayName).length, 1, 'the day drawn once, from its sealed pair');
});

test('the pane\'s table: a row a side, seen open, still open, held, and in dollars their value; under it who leads, by the book\'s colours', () => {
  const kept = inCoins(), p = PALETTES.dark!, bar: BlockBar = { start: D0, end: D0 + BLOCK_MS, day: '2026-11-30', provisional: false, long: { seen: 1_173, open: 242, usd: 2_000_000 }, short: { seen: 1_253, open: 110, usd: 900_000 }, unlabelled: 0, anchor: { asOf: D0 + DAY_MS + 13 * 60_000, createdAt: 1, fetchedAt: 1 } };
  const words = (b: BlockBar | null): string[][] => blockTable(b, p).rows.map(r => r.map(c => c.text.trim()));
  try {
    setUnits('coin');
    assert.deepEqual(blockTable(bar, p).heads, ['', 'Seen open', 'Still open', 'Held'], 'no price is kept with the counts: no value in coins');
    assert.deepEqual(words(bar), [['▲ Longs', '1,173', '242', '21%'], ['▼ Shorts', '1,253', '110', '9%']]);
    assert.deepEqual(words(null), [['▲ Longs', '–', '–', '–'], ['▼ Shorts', '–', '–', '–']], 'a moment with no files');
    assert.equal(words({ ...bar, long: { seen: 0, open: 0, usd: 0 } })[0]![3], '–', 'none seen: no share');
    assert.deepEqual([4, 60].map(late => words({ ...bar, long: { seen: 1_173, open: 242, usd: 1, late } })[0]![3]), ['21%', '–'], 'too many first seen late: those that closed were never counted, so no share');
    assert.equal(blockTable(bar, p).rows[1]![3]!.text.length, 4, 'as wide as 100%: the table keeps its edge');
    const rows = blockTable(bar, p).rows;
    assert.deepEqual(rows.map(r => r[0]!.color), [tableInk(p.bid, p), tableInk(p.ask, p)]);
    assert.ok(rows.every(r => r.slice(1).every(c => c.color !== p.bid && c.color !== p.ask)), 'a count bought or sold nothing: no side\'s colour');
    const snap = 'Still open: at the snapshot of Tue, Dec 1, 00:13 UTC.';
    assert.deepEqual(blockLines(bar).lines.map(l => [said(l), l.color]), [['By count: Longs 2.20× the shorts', 'below'], ['By value: Longs 2.22× the shorts', 'below'], [snap, 'muted']], 'the measure first, then who leads: the ratio holds in coins, where the table has no value');
    assert.deepEqual(blockLines(bar).lines.slice(0, 2).map(l => l.runs!.map(r => [r.text, r.color ?? null, r.bold ?? null, r.gap ?? false])), [
      [['By count:', 'muted', false, false], [' ', null, null, true], ['Longs 2.20× the shorts', null, null, false]],
      [['By value:', 'muted', false, false], [' ', null, null, true], ['Longs 2.22× the shorts', null, null, false]],
    ], 'the measure muted and plain, who leads in the line\'s colour and weight, a break only after the colon');
    assert.deepEqual(blockLines(bar).lines.map(l => l.wrap === true), [true, true, true], 'every line wraps where the strip is narrow');
    assert.deepEqual(blockLines(bar).briefs.map(b => b.map(said)), [
      ['By count: Longs 2.20× the shorts', 'By value: Longs 2.22× the shorts'],
      ['By count: Longs 2.20× the shorts'],
    ], 'a short pane drops the snapshot note, then who leads by value; the count (the bars) keeps its measure');
    const late = { ...bar, unlabelled: 25 }, lateNote = '25 still open have no group: first seen too late to tell which group they started in.';
    assert.deepEqual(blockLines(late).briefs.map(b => b.map(said)), [
      ['By count: Longs 2.20× the shorts', 'By value: Longs 2.22× the shorts', snap],
      ['By count: Longs 2.20× the shorts', 'By value: Longs 2.22× the shorts'],
      ['By count: Longs 2.20× the shorts'],
    ], 'the no-group note goes before the snapshot note, and both before who leads by value');
    assert.ok(blockLines(bar).briefs.every(b => b.slice(0, 2).every(l => /^By (count|value): /.test(l.text))), 'never the two leads without their measures');
    assert.deepEqual(blockLines(null), { lines: [], briefs: [] });
    const fresh = { ...bar, provisional: true, newer: { long: 12, short: 1_022, floor: 25_000 } };
    assert.equal(said(blockLines(fresh).lines[3]!), 'Not counted yet, from $25K up: ▲ 12 · ▼ 1,022.');
    assert.equal(blockLines(fresh).briefs.length, blockLines(bar).briefs.length + 1, 'it goes before the snapshot\'s line does');
    const sized = sizesLines(fresh).map(said);
    assert.equal(sized.length, 2, 'in Sizes a line of its own');
    assert.ok(sized[0]!.endsWith('. Positions closed by then have no size and are in no row.'), 'after the snapshot it says "by then" of');
    assert.equal(sized[1], 'Not counted yet, from $25K up: \u25b2 12 \u00b7 \u25bc 1,022.');
    assert.equal(sizesLines(bar).length, 1);
    assert.deepEqual(blockCard(bar).slice(1, 3).map(said), ['By count: Longs 2.20× the shorts', 'By value: Longs 2.22× the shorts']);
    assert.deepEqual(blockCard(bar).slice(3, 5).map(l => [l.label, l.text, l.color]), [['▲ Longs', '242 of 1,173 still open', 'below'], ['▼ Shorts', '110 of 1,253 still open', 'above']]);
    setUnits('usd');
    assert.deepEqual(blockTable(bar, p).heads.at(-1), 'USD value');
    assert.ok(words(bar).every(r => r.length === 5) && words(null).every(r => r.length === 5), 'a cell a column');
  } finally { setUnits(kept ? 'coin' : 'usd'); }
});

test('who leads by value: its own leader and colour, even against the count; none where nothing was valued', () => {
  const kept = inCoins(), base: BlockBar = { start: D0, end: D0 + BLOCK_MS, day: '2026-11-30', provisional: false, long: { seen: 400, open: 300, usd: 1_000_000 }, short: { seen: 150, open: 100, usd: 3_000_000 }, unlabelled: 0, anchor: { asOf: D0 + DAY_MS + 13 * 60_000, createdAt: 1, fetchedAt: 1 } };
  try {
    for (const units of ['usd', 'coin'] as const) {
      setUnits(units);
      assert.deepEqual(blockLines(base).lines.slice(0, 2).map(l => [said(l), l.color]), [['By count: Longs 3.00× the shorts', 'below'], ['By value: Shorts 3.00× the longs', 'above']], `a few large shorts against many small longs (${units})`);
    }
    assert.deepEqual(valueLead(base), leadOf(1_000_000, 3_000_000, 'value'), 'the words of a value, over the values');
    assert.deepEqual(leadOf(1_000_000, 3_000_000, 'value'), leadOf(1_000_000, 3_000_000), 'in English a count and a value read alike');
    assert.equal(valueLead({ ...base, long: { ...base.long, usd: 2_990_000 } })?.side, 0, 'about even by value: no side colour');
    assert.equal(blockLines({ ...base, long: { ...base.long, usd: 2_990_000 } }).lines[1]!.color, 'text');
    assert.equal(valueLead({ ...base, long: { ...base.long, usd: 0 } })?.text, 'Only shorts');
    const none = { ...base, long: { ...base.long, usd: 0 }, short: { ...base.short, usd: 0 } };
    assert.equal(valueLead(none), null, 'nothing valued: no line');
    assert.deepEqual(blockLines(none).lines.map(l => l.text), ['By count: Longs 3.00× the shorts', 'Still open: at the snapshot of Tue, Dec 1, 00:13 UTC.']);
    assert.deepEqual(blockLines(none).briefs.map(b => b.map(l => l.text)), [['By count: Longs 3.00× the shorts']], 'the count alone, with its measure');
    const closed = { ...base, long: { seen: 400, open: 0, usd: 0 }, short: { seen: 150, open: 0, usd: 0 } };
    assert.equal(valueLead(closed), null, 'none still open: no line');
    assert.equal(blockCard(closed).filter(l => /By value/.test(l.text ?? '')).length, 0);
    assert.deepEqual(blockLines(closed).lines.slice(0, 1).map(l => [l.text, l.runs ?? null]), [['None still open', null]], 'none still open: said plainly, with no measure');
  } finally { setUnits(kept ? 'coin' : 'usd'); }
});

test('what the pane lights: the map is told when the block or the side changes, and only then', () => {
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ pass: () => null, urls: () => null }));
  let told = 0; positions.listen(() => { told++; });
  positions.setActive({ from: 0, to: 6 }); positions.setActive({ from: 0, to: 6 }); assert.equal(told, 1);
  positions.setActive({ from: 0, to: 6, side: 1 }); assert.equal(told, 2); positions.setActive({ from: 0, to: 6, side: -1 }); assert.equal(told, 3);
  positions.setActive({ from: -Infinity, to: Infinity, side: -1 }); positions.setActive({ from: -Infinity, to: Infinity, side: -1 }); assert.equal(told, 4);
  positions.setActive(null); positions.setActive(null); assert.equal(told, 5);
});

test('one hit test for hover and click: half-open at the 6-hour boundaries, today\'s block clipped to its shown part', () => {
  const H = 3_600_000, bar = (start: number, provisional: boolean): BlockBar => ({ start, end: start + 6 * H, provisional } as BlockBar), bars = [bar(0, false), bar(6 * H, true)];
  assert.equal(blockAt(bars, 6 * H)?.start, 6 * H, 'a boundary is the later block\'s');
  assert.equal(blockAt(bars, 6 * H - 1)?.start, 0);
  assert.equal(blockAt(bars, 6 * H + 30 * 60_000, 7 * H)?.start, 6 * H);
  assert.equal(blockAt(bars, 8 * H, 7 * H), null, 'past now in today\'s block: not shown, not hit');
  const pane = fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8');
  // One list for both: the click reads the bars the last paint gave the hover.
  assert.match(pane, /const bars = days\.flatMap\(d => d\.bars\), scale = countScale\(bars, v\.t0, v\.t1\);\s+this\.#bars = bars;/);
  assert.match(pane, /under = hv && hv\.source === 'positions' \? blockAt\(bars, hv\.t, now\)/);
  // And the pointer read as the hover reads it (TimePane's pointermove): nothing left of the plot, the plot's right edge over the axis.
  assert.match(pane, /const hit = x < 0 \? null : blockAt\(this\.#bars, this\.view\.tOf\(Math\.min\(x, this\.plotW\), this\.plotW\), pageNow\(\)\)/);
  const lower = fs.readFileSync('src/app/panes/lower-panes.ts', 'utf8');
  assert.match(lower, /if \(x < 0\) \{ this\.store\.set\(\{ hover: null \}\); return; \}/);
  assert.match(lower, /hover: \{ t: this\.view\.tOf\(Math\.min\(x, this\.plotW\), this\.plotW\), price: null, y, source \}/);
  assert.doesNotMatch(pane, /#drawn/, 'no second list of its own');
  assert.doesNotMatch(pane, /x >= d\.x0 - 1/, 'no widened box of its own');
});

test('the card\'s program is built beside the page and its limits are checked; a touch-first wide screen has the switch in Settings', () => {
  const gl = fs.readFileSync('src/app/positions/gl-dots.ts', 'utf8');
  assert.match(gl, /import \{ built, startProgram, type Building \} from '\.\.\/gl-build\.ts'/);
  assert.match(gl, /const dims = gl\.getParameter\(gl\.MAX_VIEWPORT_DIMS\) as Int32Array \| null, renderbuffer = gl\.getParameter\(gl\.MAX_RENDERBUFFER_SIZE\) as number \| null;\s+if \(!dims \|\| dims\.length < 2 \|\| !renderbuffer\) return null;/);
  // A card that cannot draw a picture hands the script the dots placed again with its merging.
  const layer = fs.readFileSync('src/app/positions/layer.ts', 'utf8');
  assert.match(layer, /if \(this\.#drawCard\(c, placed, looks, o\.palette, ratio, MARGIN, w, h, at\)\) return \{ path: 'gl'[^}]*\};\s+\}[\s\S]{0,700}?const placed = o\.items && !many \? placePicked\(o\.items, plot, MARGIN\) : placeDots\(o\.sets, plot, \{ margin: MARGIN, group: o\.group, \.\.\.span, /);
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  assert.match(toolbar, /\.\.\.\(this\.#positions \? \[this\.#positions\] : \[\]\)/, 'in the Settings sheet\'s Chart tiles, on a phone too');
});

test('the pane\'s days: each held day\'s bars for the chosen traders, today\'s provisional, a largely unlabelled day said', async () => {
  const f = makeFixtures({ end: END, days: 3, seed: 11, unlabelledDay: 3 }), s = service(f);
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) }));
  for (let i = 0; i < 5; i++) { positions.source.want(END - 3 * DAY_MS, END); await settle(); }
  const days = positions.days();
  assert.deepEqual(days.map(d => d.provisional), [false, false, false, true]);
  assert.ok(days[0]!.unlabelled > 0.3, `the day the record began late in: ${days[0]!.unlabelled.toFixed(2)} unlabelled`);
  assert.ok(days[1]!.unlabelled < 0.1);
  assert.ok(days.every(d => d.bars.every(b => b.long.seen >= b.long.open && b.short.seen >= b.short.open)));
  assert.equal(positions.sets().length, 4, 'three days\' dots and today\'s');
  positions.prefs.set({ group: 'losing' });
  const losing = positions.days();
  assert.notEqual(losing, days, 'worked out again for another group');
  assert.ok(losing[1]!.bars[0]!.long.open > days[1]!.bars[0]!.long.open, '−PnL holds most of the positions');
});

test('a bar of Market orders clicked dims its group only where it has circles in view to light: never a dark chart with nothing lit', async () => {
  const f = makeFixtures({ end: END, days: 3, seed: 11 }), s = service(f);
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) }));
  positions.prefs.set({ on: true });
  const view = { t0: END - 3 * DAY_MS, t1: END + 3_600_000, p0: 0, p1: 1e9 }, high = { ...view, p0: 1e8 };
  for (let i = 0; i < 5; i++) { positions.source.want(view.t0, view.t1); await settle(); }
  const maps: { quiet?: boolean; active: unknown }[] = [], bars: unknown[] = []; let redraws = 0, at = view;
  positions.layer.prepare = () => {}; positions.layer.paint = (_, o) => { maps.push(o); }; positions.layer.light = (_, o) => { bars.push(o.span); };
  const ctx = { font: '', measureText: (w: string) => ({ width: w.length * 6 }) } as unknown as CanvasRenderingContext2D;
  const draw = (v = view): void => { at = v; positions.paintOnMap(ctx, v, 800, 400, 1); };
  positions.listen(() => { redraws++; draw(at); });
  draw();
  const last = (): [boolean, boolean] => { bars.length = 0; positions.paintBar(ctx, at, 800, 400, 1); const o = maps.at(-1)!; return [o.quiet === true, bars.length > 0]; };
  const checks = positions.checks, PLUS = { kind: 'preset', group: 'profitable' } as const, MIN = 60_000;
  const day = positions.sets()[1]!, seen = day.t[Array.from(day.t).findIndex((_, i) => i > 50 && dotShown(day, i, 'profitable'))]!, old = { from: seen - MIN, to: seen + MIN }, newest = { from: checks.at(-1)! + MIN, to: checks.at(-1)! + 16 * MIN };
  const clicked = (bar: { from: number; to: number }): void => positions.light(null, { pick: PLUS, bar, held: true, own: bar });
  positions.light({ pick: PLUS, bar: old });
  assert.deepEqual([...last(), maps.at(-1)!.active !== null], [false, false, true], 'pointed at: the whole group');
  clicked(old);
  assert.deepEqual(last(), [true, true], 'clicked: its own over the rest dimmed');
  const before = redraws; clicked(newest);
  assert.ok(redraws > before, 'the map is drawn again though the group and the click stay');
  assert.deepEqual([...last(), maps.at(-1)!.active !== null], [false, false, true], 'a bar no check has covered yet: the group stays lit whole');
  clicked(old); assert.deepEqual(last(), [true, true], 'and back');
  positions.hush(true); assert.deepEqual([...last(), maps.at(-1)!.active], [false, false, null], 'a row of the flow column has its orders lit: what is held here gives way'); assert.equal(positions.bar, null);
  const still = redraws; positions.hush(true); assert.equal(redraws, still, 'said in every frame, drawn once');
  positions.hush(false); assert.deepEqual([...last(), positions.bar !== null], [true, true, true], 'and comes back as the pointer leaves the row');
  draw(high);
  assert.deepEqual(last(), [false, false], 'its circles out of view: nothing is dimmed for them');
  draw(view); assert.deepEqual(last(), [true, true]);
  positions.light(null); assert.deepEqual([...last(), maps.at(-1)!.active], [false, false, null]);
});

test('a group with no circle in view lights nothing and dims nothing: the map and its legend as at rest, the sentence saying why', async () => {
  const f = makeFixtures({ end: END, days: 3, seed: 11 }), s = service(f);
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) }));
  positions.prefs.set({ on: true, view: 'flow' });
  const view = { t0: END - 3 * DAY_MS, t1: END + 3_600_000, p0: 0, p1: 1e9 }, high = { ...view, p0: 1e8 };
  for (let i = 0; i < 5; i++) { positions.source.want(view.t0, view.t1); await settle(); }
  const maps: { quiet?: boolean; group: string; active: unknown }[] = []; positions.layer.prepare = () => {}; positions.layer.paint = (_, o) => { maps.push(o); };
  const said: string[] = [], ctx = new Proxy({ font: '', measureText: (w: string) => ({ width: w.length * 6 }), fillText: (w: string) => { said.push(w); } } as Record<string, unknown>, { get: (o, k) => k in o ? o[k as string] : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
  const legend = (): string => { said.length = 0; positions.legend(ctx, 3_000)!.paint(ctx, 0, 0); return said.join(' '); };
  const LOSING = { kind: 'preset', group: 'losing' } as const;
  positions.paintOnMap(ctx, view, 800, 400, 1); positions.light({ pick: LOSING }); positions.paintOnMap(ctx, view, 800, 400, 1);
  assert.deepEqual([maps.at(-1)!.group, (maps.at(-1)!.active as { group: string }).group], ['losing', 'losing']); assert.match(legend(), /−PnL traders' BTC positions.*not the market orders in the pane/);
  positions.paintOnMap(ctx, high, 800, 400, 1);
  assert.deepEqual([maps.at(-1)!.group, maps.at(-1)!.active, maps.at(-1)!.quiet], ['profitable', null, false], 'as at rest');
  assert.match(legend(), /\+PnL traders' BTC positions.*−PnL: none of its positions is in this view\./);
  positions.prefs.set({ view: 'positions' }); positions.paintOnMap(ctx, view, 800, 400, 1);
  assert.doesNotMatch(legend(), /market orders in the pane/, 'in New positions there are none in the pane');
});

test('the circle under the pointer: those lit answer first and say so; one dimmed behind them is an ordinary dot', async () => {
  const f = makeFixtures({ end: END, days: 3, seed: 11 }), s = service(f);
  const positions = new Positions(env(), new PositionsPrefs(memory()), new PositionsSource({ fetch: s.fetch, now: () => END, pass: () => PASS, urls: () => positionsUrls(LEVELS) }));
  positions.prefs.set({ on: true });
  const view = { t0: END - 3 * DAY_MS, t1: END + 3_600_000, p0: 0, p1: 0 };
  for (let i = 0; i < 5; i++) { positions.source.want(view.t0, view.t1); await settle(); }
  const day = positions.sets()[1]!, prices = positions.sets().flatMap(d => [...d.price]); view.p0 = Math.min(...prices) - 1; view.p1 = Math.max(...prices) + 1;
  positions.layer.prepare = () => {}; positions.layer.paint = () => {}; positions.paintOnMap({} as CanvasRenderingContext2D, view, 8_000, 4_000, 1);
  const of = (i: number): [number, number] => [(day.t[i]! - view.t0) / (view.t1 - view.t0) * 8_000, (view.p1 - day.price[i]!) / (view.p1 - view.p0) * 4_000], under = (i: number) => positions.dotAt(...of(i), view, 8_000, 4_000, false);
  const i = Array.from(day.t).findIndex((_, k) => k > 50 && dotShown(day, k, 'profitable'));
  assert.equal(under(i)!.lit, false, 'at rest none is lit');
  positions.setActive({ from: day.t[i]!, to: day.t[i]! + 1 }); assert.equal(under(i)!.lit, true, 'a block of New positions');
  positions.setActive({ from: day.t[i]! + 3_600_000 * 8, to: day.t[i]! + 3_600_000 * 9 }); assert.equal(under(i)!.lit, false, 'dimmed for another block: a dot at rest');
  positions.setActive(null); positions.light({ pick: { kind: 'preset', group: 'profitable' } }); assert.equal(under(i)!.lit, true);
});

test('the map legend: one whole phrase and sentence a group, the sentence saying why a dot can stand away from the price, the size key the dots\' own sizes', () => {
  assert.equal(legendTitle('profitable'), '+PnL traders\' BTC positions, at average entry price and opening time');
  assert.equal(legendTitle('losing'), '−PnL traders\' BTC positions, at average entry price and opening time');
  assert.equal(legendTitle('all'), 'Everyone\'s BTC positions, at average entry price and opening time');
  assert.equal(legendSentence('profitable'), '+PnL: traders in profit on Hyperliquid. Adding to a position can move its dot away from the price.');
  assert.ok(legendSentence('losing').startsWith('−PnL: traders at a loss') && legendSentence('all').startsWith('Everyone: all the traders'));
  for (const group of ['profitable', 'losing', 'all'] as const) assert.ok(legendSentence(group).endsWith('Adding to a position can move its dot away from the price.'), group);
  // Laid out on a canvas that measures 6 px a character: wide, it keeps the mock's two rows of words; narrow, it wraps and grows taller.
  const ctx = { font: '', measureText: (s: string) => ({ width: s.length * 6 }) } as unknown as CanvasRenderingContext2D;
  const palette = { bid: '#00e5c0', ask: '#ff4d5a', text: '#e6e6e6', muted: '#8a8a8a' } as unknown as Parameters<typeof positionsLegend>[1]['palette'];
  const wide = positionsLegend(ctx, { room: 1_400, palette, group: 'profitable' }), narrow = positionsLegend(ctx, { room: 300, palette, group: 'profitable' });
  assert.ok(wide.width <= 1_400 - 14 && narrow.width <= 300 - 14, `${wide.width} / ${narrow.width}`);
  assert.ok(narrow.height > wide.height, 'wrapped to the room the legend has');
  assert.ok(wide.height >= 2 * dotRadius(1e6) + 14, 'room for the $1M ring and the sentence');
  assert.equal(positionsLegend(ctx, { room: 300, palette, group: 'profitable' }), narrow, 'laid out once, then only drawn');
  // A phone's map is small: the sides, whose positions and the size key stay, the explanation goes; what is said of the view stays.
  const brief = positionsLegend(ctx, { room: 300, palette, group: 'profitable', brief: true });
  assert.ok(brief.height < narrow.height, 'shorter on a phone');
  assert.ok(positionsLegend(ctx, { room: 300, palette, group: 'profitable', brief: true, note: 'None of its positions is in this view.' }).height > brief.height);
});

test('the help topic and the guide section: the pane and the panel have a "?", and the guide shows the section only under the tiers', () => {
  assert.equal(HELP.positions.guide, 'positions');
  // The panel's question opens the help at the section that answers it, which has the picture.
  const toggle = fs.readFileSync('src/app/positions/toggle.ts', 'utf8'), why = HELP.positions.sections?.find(s => s.id === 'why');
  assert.ok(why?.figure && toggle.includes(`t('${why.title}')`) && toggle.includes('openHelpAt(why, \'positions\', \'why\')'));
  assert.equal(HELP.positions.rows?.length, 5, 'what a dot\'s place, size, colour and faintness mean');
  for (const f of ['src/app/panes/positions-pane.ts', 'src/app/positions/toggle.ts']) assert.match(fs.readFileSync(f, 'utf8'), /helpButton\('positions'\)/, f);
  const on = sectionsShown(true), off = sectionsShown(false);
  assert.ok(on.some(s => s.id === 'positions') && !off.some(s => s.id === 'positions'));
  assert.deepEqual(off.map(s => s.id), SECTIONS.filter(s => !s.tiers && !s.members).map(s => s.id), 'without the tiers, the guide it showed before them');
  assert.deepEqual(SECTIONS.filter(s => s.tiers).map(s => s.id), ['flow-traders', 'positions', 'trader-card', 'market-orders']);
  // Market orders, the pane's second view, has its own topic, picture and chapter, and the pane its own "?" for that view.
  assert.equal(HELP.marketOrders.guide, 'market-orders');
  assert.ok(HELP.marketOrders.sections?.find(s => s.id === 'net')?.figure, 'the topic shows the animation of the guide');
  assert.match(fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8'), /helpButton\('marketOrders'\)/);
  assert.ok(SECTIONS.find(s => s.id === 'market-orders')?.blocks.some(b => b.t === 'fig' && b.id === 'market-orders'));
  assert.ok(readingMinutes(on) >= readingMinutes(off));
  const found = (sections: readonly typeof SECTIONS[number][], query: string): string[] => search(buildIndex(entriesOf(sections)), query).map(f => sections[f.section]!.id);
  assert.ok(found(on, 'outline').includes('positions') && !found(off, 'outline').includes('positions'), 'searched only where shown');
  // The guide reads the sections through the one accessor, as the tiers stand.
  const guide = fs.readFileSync('src/app/guide/guide.ts', 'utf8');
  assert.match(guide, /sectionsShown\(plusTiers\(\)\)/);
  assert.doesNotMatch(guide, /import \{[^}]*\bSECTIONS\b/);
});

test('the positions\' strings are in every pack, natural and with their placeholders', () => {
  const sources = ['src/app/positions/model.ts', 'src/app/positions/legend.ts', 'src/app/positions/toggle.ts', 'src/app/positions/inspector.ts', 'src/app/positions/words.ts', 'src/app/panes/positions-pane.ts', 'src/app/main.ts']
    .map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const keys = new Set<string>();
  for (const m of sources.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]!.replace(/\\'/g, '\''));
  const ours = [...keys].filter(k => /PnL|positions|Longs|Shorts|longs|shorts|still open|Still open|no group|snapshot|Seen open|Entry prices|Price now|pin|Esc|no data|Plus/.test(k));
  assert.ok(ours.length >= 30, `${ours.length} texts`);
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(fs.readFileSync(path.join('src/app/i18n', `${lang}.json`), 'utf8')) as Record<string, string>;
    for (const key of ours) {
      const said = pack[key];
      assert.ok(typeof said === 'string' && said.trim(), `${lang}: ${key}`);
      for (const holder of key.match(/\{\w+\}/g) ?? []) assert.ok(said.includes(holder), `${lang}: ${key} keeps ${holder}`);
    }
  }
});

test('the tiers off, for the tests that set them: the switch follows plusTiers (on since the launch)', () => {
  setPlusTiersForTests(false);
  try { assert.equal(plusTiers(), false); } finally { setPlusTiersForTests(null); }
  assert.equal(plusTiers(), true);
});


test('a value has words of its own where a language counts and measures in other words: German "so viele" for a count, "so groß" for a value', () => {
  try {
    const de = JSON.parse(readPack('src/app/i18n/de.json', 'utf8')) as Record<string, string>;
    setLanguage('de', de);
    assert.match(leadOf(300, 100).text, /^Longs 3[.,]00× so viele wie die Shorts$/);
    assert.match(leadOf(100, 300, 'value').text, /^Shorts 3[.,]00× so groß wie die Longs$/);
    assert.equal(leadOf(100, 0, 'value').text, de['Only longs'], 'the one-side and even words are those of a count');
    for (const code of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
      const pack = JSON.parse(readPack(`src/app/i18n/${code}.json`, 'utf8')) as Record<string, unknown>;
      for (const key of ['Longs {ratio} the shorts [value]', 'Shorts {ratio} the longs [value]', 'By count:', 'By value:']) assert.equal(typeof pack[key], 'string', `${code}: ${key}`);
    }
  } finally { setLanguage('en'); }
});
