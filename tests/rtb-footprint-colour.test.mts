import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFootprint, FOOTPRINT_DEFAULTS, type FootprintSettings } from '../src/app/footprint/settings.ts';
import { paintCandleLevels, candleHalo } from '../src/app/footprint/candle-draw.ts';
import { paintCandleUnderlay } from '../src/app/footprint/candle-underlay.ts';
import { CandleValueCache } from '../src/app/footprint/value-cache.ts';
import { FootprintData, type Bar } from '../src/app/panes/footprint.ts';
import { PALETTES, contrastRatio, hueGap, hueOf, mixHex, type Palette } from '../src/app/theme.ts';
import { readSettings, type AppState } from '../src/app/store.ts';
import { settingsOf, settingsToApply, changedSettings } from '../src/app/layouts/layouts.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { View } from '../src/app/view.ts';
import { SECTIONS } from '../src/app/guide/content.ts';

const M5 = 300_000, T = Date.UTC(2026, 9, 9, 12), p = PALETTES.daylight!;
const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'] as const;
const readJson = (file: string): Record<string, string> => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;

const POC_HINT = 'A block left of the candle at its busiest row\'s height and a thin line under that row, in the candle-levels colour; hollow block and dashed line when the candle is approximate.';
const VA_HINT = 'A bracket left of the candle from VAL to VAH, in the candle-levels colour; dashed when the candle is approximate.';
const LEVEL_COLOUR = 'Candle levels colour';
const LEVEL_COLOUR_DESC = 'The value-area bracket, the point-of-control block and the line under its row. The theme\'s profile colour until you choose another.';
const SIDE_NOTE = 'Close to the {side} colour: these marks may read as a side.';
const HELP_OLD = 'In its panel, Point of control per candle marks each candle\'s busiest row with a notch left of the candle at its height (its POC is that row\'s middle price) and Value area per candle brackets the rows holding 70% of its volume (VAH and VAL) around that row with a bracket left of the candle from VAL to VAH, read from the rows as grouped now, so automatic grouping moves them as zooming regroups the rows. The notch is hollow when a candle is approximate, and the bracket is dashed then. A candle is marked ≈ while it is still forming or settling (two minutes past its close), when a minute of it has no trade recorded on any of the markets counted, or when its coverage is not known; no ≈ does not prove every market was recorded for every minute.';

test('levelColor is an optional additive footprint setting read field by field: a #rrggbb only, absent otherwise', () => {
  assert.equal('levelColor' in FOOTPRINT_DEFAULTS, false, 'defaults literal untouched');
  assert.equal(readFootprint(undefined).levelColor, undefined);
  assert.equal('levelColor' in readFootprint(undefined), false, 'absent from a save without one');
  assert.equal(readFootprint({ levelColor: '#12AbCd' }).levelColor, '#12abcd');
  assert.equal(readFootprint({ levelColor: '#000000' }).levelColor, '#000000');
  for (const bad of ['#12345', 'red', '#1234567', 'rgb(1,2,3)', '', null, 123, {}, ['#123456']]) {
    const got = readFootprint({ levelColor: bad });
    assert.equal(got.levelColor, undefined, `invalid ${JSON.stringify(bad)} reads absent`);
    assert.equal('levelColor' in got, false, `${JSON.stringify(bad)} adds no field`);
  }
  // The other fields read as before beside it.
  assert.deepEqual(readFootprint({ levelColor: '#abcdef', candlePoc: true, numbers: 'neutral' }), {
    ...readFootprint({ candlePoc: true, numbers: 'neutral' }), levelColor: '#abcdef',
  });
});

test('painter draws bracket, POC block and line in the chosen colour, halo still the panel tone; an invalid colour falls back to the palette POC', () => {
  const bar: Bar = { t: T, minutes: 5, buyUsd: 130, sellUsd: 40, rows: [[100, 10, 10], [105, 10, 10], [110, 100, 10], [115, 10, 10]] };
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[T, bar]]);
  const pw = 360, ph = 420, slot = 120, view = new View({ t0: T - M5, t1: T + 2 * M5, p0: 98, p1: 98 + ph / 14 * 5 });
  const lod = { barAlpha: 1, sellBuyAlpha: 0, needsFrame: false, heatmapOpacity: 0, narrowing: 1 };
  const run = (levelColor: string | undefined) => {
    const fills: { x: number; y: number; w: number; h: number; style: string; alpha: number }[] = [];
    const strokes: { style: string; width: number; alpha: number; x1: number; y1: number; x2: number; y2: number }[] = [];
    const state: Record<string, unknown> = { strokeStyle: '#000', fillStyle: '#000', globalAlpha: 1, lineWidth: 1 }, methods: Record<string, (...a: never[]) => unknown> = {
      measureText: () => ({ width: 40 }), save: () => undefined, restore: () => undefined, setLineDash: () => undefined, beginPath: () => undefined,
      moveTo: (x: number, y: number) => { state.x = x; state.y = y; },
      lineTo: (x: number, y: number) => { strokes.push({ style: String(state.strokeStyle), width: Number(state.lineWidth), alpha: Number(state.globalAlpha), x1: Number(state.x), y1: Number(state.y), x2: x, y2: y }); },
      stroke: () => undefined, rect: () => undefined, clip: () => undefined, fill: () => undefined, strokeRect: () => undefined, fillText: () => undefined, strokeText: () => undefined,
      fillRect: (x: number, y: number, w: number, h: number) => fills.push({ x, y, w, h, style: String(state.fillStyle), alpha: Number(state.globalAlpha) }),
    };
    const ctx = new Proxy(state, { get: (t, k) => methods[String(k)] ?? t[String(k)] ?? (() => undefined), set: (t, k, v) => { t[String(k)] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    paintAt(1);
    try {
      paintCandleUnderlay(ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true, candleValue: true, levelColor }, new CandleValueCache(), T + M5 + 120_001);
      paintCandleLevels(ctx, data, lod, M5, view, pw, ph, p, { ...FOOTPRINT_DEFAULTS, candlePoc: true, candleValue: true, levelColor }, new CandleValueCache(), T + M5 + 120_001);
    }
    finally { paintAt(null); }
    return { fills, strokes };
  };
  const def = run(undefined);
  assert.ok(def.fills.some(f => f.style === p.poc), 'default block colour');
  assert.ok(def.strokes.some(s => s.style === p.poc && Math.abs(s.y1 - s.y2) < 1e-6), 'default line colour');
  assert.ok(def.fills.some(f => f.style === candleHalo(p)), 'default halo colour');
  const custom = run('#12abef');
  assert.ok(custom.fills.some(f => f.style === '#12abef' && f.w > 1), 'custom block fill');
  assert.ok(custom.strokes.some(s => s.style === '#12abef' && Math.abs(s.y1 - s.y2) < 1e-6), 'custom line stroke');
  assert.ok(custom.strokes.filter(s => s.style === '#12abef').length >= 2, 'custom bracket and line strokes');
  assert.ok(custom.fills.some(f => f.style === candleHalo(p)), 'halo remains the panel tone');
  assert.ok(!JSON.stringify(custom).includes(p.poc), 'no mark keeps the theme POC colour');
  const bad = run('not-a-colour');
  assert.ok(bad.fills.some(f => f.style === p.poc) && bad.strokes.some(s => s.style === p.poc), 'invalid colour falls back to the palette POC');
});

type ColourModule = {
  readLevelColor(value: unknown): string | undefined;
  levelColorOf(chosen: unknown, p: { poc: string }): string;
  closestSide(color: string, p: { bid: string; ask: string; candleUp: string; candleDown: string }): 'buy' | 'sell' | null;
  levelColorWarnings(color: string | undefined, p: Palette): { side: 'buy' | 'sell' | null; lowContrast: boolean };
};

async function colourModule(): Promise<ColourModule> {
  const href = new URL('../src/app/footprint/candle-colour.js', import.meta.url).href;
  return await import(href) as ColourModule;
}

test('colour rules: #rrggbb only, theme POC default, near-side distance and halo contrast measured and tested', async () => {
  const m = await colourModule();
  assert.equal(m.readLevelColor('#AaBbCc'), '#aabbcc');
  assert.equal(m.readLevelColor('blue'), undefined);
  for (const [id, pal] of Object.entries(PALETTES)) {
    assert.equal(m.levelColorOf(undefined, pal), pal.poc, `${id}: default POC`);
    assert.equal(m.levelColorOf('bad', pal), pal.poc, `${id}: invalid falls back`);
    assert.equal(m.levelColorOf('#12abef', pal), '#12abef', `${id}: chosen kept`);
    assert.equal(m.closestSide(pal.poc, pal), null, `${id}: theme POC is not a side`);
    assert.equal(m.closestSide(pal.bid, pal), 'buy', `${id}: bid colour is the buy side`);
    assert.equal(m.closestSide(pal.ask, pal), 'sell', `${id}: ask colour is the sell side`);
    assert.equal(m.closestSide(pal.candleUp, pal), 'buy', `${id}: rising colour is the buy side`);
    assert.equal(m.closestSide(pal.candleDown, pal), 'sell', `${id}: falling colour is the sell side`);
    const warn = m.levelColorWarnings(pal.poc, pal);
    assert.equal(warn.side, null, `${id}: default POC no side note`);
    assert.equal(warn.lowContrast, false, `${id}: default POC clears 3:1 against its halo`);
    assert.ok(contrastRatio(pal.poc, pal.panel) >= 3, `${id}: mark vs halo >= 3:1`);
  }
  const d = PALETTES.daylight!;
  assert.equal(m.closestSide('#808080', d), null, 'a grey has no hue to take for a side');
  assert.equal(m.closestSide('#8250df', d), null, 'the violet preset is not near a side');
  // Same hue family as a side, but far enough in contrast (> 2:1 apart): not a near side.
  let far = '#000000';
  for (let k = 0; k < 100; k++) {
    const c = mixHex(d.candleUp, '#000000', k / 100);
    const h = hueOf(c), sh = hueOf(d.candleUp);
    if (h !== null && sh !== null && hueGap(h, sh) <= 15 && contrastRatio(c, d.candleUp) > 2) { far = c; break; }
  }
  assert.notEqual(far, '#000000', 'found a far shade of the buy hue');
  assert.equal(m.closestSide(far, d), null, 'contrast distance > 2:1 does not warn');
  assert.equal(m.levelColorWarnings(far, d).side, null);
  // Near the buy side: flagged, and a chosen white lacks 3:1 against the light halo (kept, and noted).
  const nearBuy = mixHex(d.candleUp, d.candleUp, 0);
  assert.equal(m.levelColorWarnings(nearBuy, d).side, 'buy');
  const white = m.levelColorWarnings('#ffffff', d);
  assert.equal(white.lowContrast, true, 'white has under 3:1 against the light halo');
  assert.equal(m.levelColorWarnings('#202020', PALETTES.dark!).lowContrast, true, 'a near-panel dark grey has under 3:1 against the dark panel');
  assert.equal(m.levelColorWarnings('#202020', PALETTES.dark!).side, null);
});

test('the Candle levels colour row reuses the line swatch, is starred, offers the theme reset and carries the quiet notes; texts live in the 11 RTB packs', () => {
  const src = fs.readFileSync('src/app/footprint/candle-levels.ts', 'utf8');
  assert.match(src, /import \{[^}]*\blineSwatch\b[^}]*\} from '\.\.\/anchors\/controls\.ts'/);
  assert.ok(src.includes("ours(t('Candle levels colour'))"), 'starred row label');
  for (const key of [POC_HINT, VA_HINT, LEVEL_COLOUR_DESC, SIDE_NOTE]) assert.ok(src.includes(`t('${key.replace(/'/g, "\\'")}')`) || src.includes(key), `candle-levels.ts uses ${key.slice(0, 30)}`);
  assert.ok(src.includes('levelColor'), 'set handler writes levelColor');
  const help = fs.readFileSync('src/app/help.ts', 'utf8');
  const helpLine = help.split('\n').find(l => l.includes("t('In its panel, Point of control per candle"))!;
  assert.ok(helpLine, 'help sentence present');
  assert.ok(helpLine.includes('block') && helpLine.includes('thin line under that row') && helpLine.includes('hollow') && helpLine.includes('dashed') && helpLine.includes('Candle levels colour'), helpLine);
  assert.ok(!helpLine.includes('with a notch'), 'old wording replaced');
  const newKeys = [LEVEL_COLOUR, POC_HINT, VA_HINT, LEVEL_COLOUR_DESC, SIDE_NOTE];
  const oldKeys = [
    'A notch left of the candle at its busiest row\'s height, in the profile colour; hollow when the candle is approximate.',
    'A bracket left of the candle from VAL to VAH, in the profile colour; dashed when the candle is approximate.',
    HELP_OLD,
  ];
  for (const code of codes) {
    const pack = readJson(`src/rtb/i18n/${code}.json`);
    for (const k of newKeys) { assert.equal(typeof pack[k], 'string', `${code} has ${k}`); assert.ok(pack[k]!.trim().length > 0, `${code} ${k} non-empty`); }
    for (const k of oldKeys) assert.ok(!(k in pack), `${code} drops old key ${k.slice(0, 30)}`);
    assert.ok(pack[HELP_OLD] === undefined);
  }
});

test('the guide section and its 11 overlays say block, thin line under the row, hollow/dashed and the colour choice; docs describe the realisation', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section);
  const first = section.blocks[0]!;
  assert.ok(first.t === 'p');
  if (first.t !== 'p') return;
  const text = first.text;
  assert.ok(text.includes('**Candle levels colour**'), 'new row named in bold');
  assert.ok(text.includes('block') && text.includes('thin line') && text.includes('beside the candle'), text);
  assert.ok(text.includes('colour of the block, the line and the bracket'), text);
  const all = section.blocks.map(b => b.t === 'p' || b.t === 'note' ? b.text : '').join(' ');
  assert.ok(/block is hollow/i.test(all) && /line is dashed/i.test(all), 'honesty paragraph says hollow block, dashed line');
  // Find the changed English keys from the section itself and require them in every guide overlay.
  const changed = section.blocks.filter(b => 'text' in b && (b.t === 'p' || b.t === 'note') && b.text.includes('block')).map(b => 'text' in b ? b.text : '');
  assert.ok(changed.length >= 2);
  for (const code of codes) {
    const pack = readJson(`src/rtb/guide/i18n/${code}.json`);
    for (const key of changed) { assert.equal(typeof pack[key], 'string', `${code} guide has ${key.slice(0, 40)}`); assert.ok(pack[key]!.trim().length > 0); assert.notEqual(pack[key], key); }
  }
  const docs = fs.readFileSync('docs/rtb/footprint.md', 'utf8');
  for (const phrase of ['Candle levels colour', 'levelColor', 'bottom', 'gap', '0.66', 'behind']) assert.ok(docs.includes(phrase), `docs mention ${phrase}`);
});

test('a layout carries the chosen level colour and an old or broken one reads as the theme colour', () => {
  const defaults = readSettings({}) as AppState;
  const mine = { ...defaults, footprint: { ...defaults.footprint, levelColor: '#12abef' } } as AppState;
  const kept = settingsOf(mine);
  assert.equal(kept.footprint!.levelColor, '#12abef');
  const applied = settingsToApply(kept, defaults);
  assert.equal(applied.footprint.levelColor, '#12abef');
  assert.deepEqual(changedSettings(settingsToApply(kept, mine), mine), {});
  const old = readSettings({ footprint: { candlePoc: true } });
  assert.equal(old.footprint.levelColor, undefined);
  assert.equal('levelColor' in old.footprint, false);
  const bad = readSettings({ footprint: { levelColor: '#zzzzzz' } });
  assert.equal(bad.footprint.levelColor, undefined);
  // Applying a layout without a colour gives the theme's again.
  const back = settingsToApply(settingsOf({ ...defaults, footprint: { ...defaults.footprint, candlePoc: true } } as AppState), mine);
  assert.equal(back.footprint.levelColor, undefined);
});
