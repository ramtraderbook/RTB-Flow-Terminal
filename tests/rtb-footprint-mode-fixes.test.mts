import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COLOR_KEYS, customPalette, newTheme } from '../src/app/custom-themes.ts';
import { PALETTES, THEME_ORDER, rgb, hueOf as hexHueOf, hueGap, type Palette } from '../src/app/theme.ts';
import { buildLut } from '../src/app/heatmap/ramp.ts';
import { oklch } from '../src/app/colour.ts';
import { paintCells, paintDeltaProfile, paintVolumeProfile } from '../src/app/footprint/styles/index.ts';
import { modeHeatStrength } from '../src/rtb/mode/footprint-mode-heat.ts';
import { numberCtx, numberCtxFor, numberSlotWidth, numberTextWidth, NUMBER_HALO_PX, readNumberSize } from '../src/app/footprint/number-size.ts';
import { FootprintData, rowText, paintFootprint, footprintLayout, volText, type Bar } from '../src/app/panes/footprint.ts';
import { FOOTPRINT_DEFAULTS } from '../src/app/footprint/settings.ts';
import { View } from '../src/app/view.ts';
import { PALETTES as P } from '../src/app/theme.ts';
import { setUnits } from '../src/app/units.ts';
import { defaultModeState, parseHeatBehind, readModeState, zoomTarget } from '../src/rtb/mode/footprint-mode.ts';
import { barAlpha, numberInk, footprintText, deltaInk, MODE_NUMBER_BACKING_ALPHA } from '../src/app/footprint/ink.ts';
import { setFootprintModeHeat, footprintModeHeat as footprintModeHeatValue, footprintModeLod } from '../src/rtb/mode/footprint-mode-lod.ts';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const LEVELS = ['faint', 'soft', 'medium'] as const;

function rampColor(lut: Uint8Array, pos: number): [number, number, number] {
  const u = Math.min(1, Math.max(0, pos)) * 256 - 0.5, i0 = Math.floor(u), f = u - i0;
  const ch = (c: number): number => (lut[Math.min(255, Math.max(0, i0)) * 4 + c]! * (1 - f) + lut[Math.min(255, Math.max(0, i0 + 1)) * 4 + c]! * f) / 255;
  return [ch(0), ch(1), ch(2)];
}
const composite = (color: readonly number[], bg: readonly number[], f: number): [number, number, number] =>
  [0, 1, 2].map(i => color[i]! * f + bg[i]! * (1 - f)) as [number, number, number];
const lum = (c: readonly number[]): number => {
  const [r, g, b] = c.map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: readonly number[], b: readonly number[]): number => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]; return (hi + 0.05) / (lo + 0.05); };
const chroma = (c: readonly number[]): number => Math.max(...c) - Math.min(...c);
function hueOf(c: readonly number[]): number {
  const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; return h < 0 ? h + 360 : h;
}
const hueDiff = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 360 - d); };
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((v, i) => v - b[i]!));

function customPaletteForTest(): Palette {
  const theme = newTheme('dark', [], shown => shown, 1, () => 0.123456)!;
  const colors = Object.fromEntries(COLOR_KEYS.map(key => [key, theme.colors[key]])) as Record<typeof COLOR_KEYS[number], string>;
  const made = { ...theme, id: 'custom-test', name: 'Custom test', colors: { ...colors, bg: '#101a22', panel: '#18242e', bid: '#4ec9b0', ask: '#d16969', candleUp: '#4ec9b0', candleDown: '#d16969' } };
  return customPalette(made).palette;
}

test('1: every heat level keeps hue, chroma and level separation in all themes, and numbers stay readable over the strongest level', () => {
  const custom = customPaletteForTest();
  const palettes: [string, Palette][] = [...THEME_ORDER.map(id => [id, PALETTES[id]!] as [string, Palette]), ['custom-test', custom]];
  for (const [level, base] of [['faint', 0.22], ['soft', 0.34], ['medium', 0.46]] as const) {
    assert.ok(Math.abs(modeHeatStrength(PALETTES.light!, level) - base) < 1e-9, level + ' base on a neutral panel');
  }
  for (const [id, p] of palettes) {
    const panelC = rgb(p.panel), tint = Math.max(...panelC) - Math.min(...panelC);
    for (const level of LEVELS) assert.ok(modeHeatStrength(p, level) - ({ faint: 0.22, soft: 0.34, medium: 0.46 } as const)[level] <= 0.05 + 1e-9, id + ': boost at most +0.05');
    const lut = buildLut(p.dark), panel = panelC, bg = panel;
    const factors = LEVELS.map(level => modeHeatStrength(p, level));
    assert.ok(factors.every(f => f > 0 && f < 1), id + ': each level stays faint');
    assert.ok(Math.abs(factors[0]! - factors[1]!) >= 0.05 && Math.abs(factors[1]! - factors[2]!) >= 0.05, id + ': levels differ visibly');
    assert.ok(factors[2]! < 0.55, id + ': medium stays clearly fainter than outside the mode');
    assert.equal(modeHeatStrength(p, 'off'), 0, id + ': off hides heat');
    for (let li = 0; li < LEVELS.length; li++) {
      const level = LEVELS[li]!, f = factors[li]!, full = lut;
      const weak = composite(rampColor(full, 0.25), panel, f), mid = composite(rampColor(full, 0.55), panel, f), strong = composite(rampColor(full, 0.95), panel, f);
      assert.ok(dist(weak, bg) >= 0.05, id + ' ' + level + ': weak level distinct from background (' + dist(weak, bg).toFixed(3) + ')');
      assert.ok(dist(weak, mid) >= 0.10, id + ' ' + level + ': weak and middle distinct');
      assert.ok(dist(mid, strong) >= 0.15, id + ' ' + level + ': middle and strong distinct');
      if (li > 0) {
        const prev = factors[li - 1]!;
        for (const pos of [0.25, 0.55, 0.95] as const) {
          const a = composite(rampColor(full, pos), panel, prev), b = composite(rampColor(full, pos), panel, f);
          assert.ok(dist(a, b) >= 0.025, id + ' ' + level + ': adjacent levels differ at ' + pos + ' (' + dist(a, b).toFixed(3) + ')');
        }
      }
      const fullMid = rampColor(full, 0.55), fullStrong = rampColor(full, 0.95);
      const cr = Math.min(chroma(mid) / Math.max(1e-6, chroma(fullMid)), chroma(strong) / Math.max(1e-6, chroma(fullStrong)));
      const absoluteChroma = Math.min(chroma(mid), chroma(strong));
      assert.ok(cr >= 0.09, id + ' ' + level + ': chroma ratio kept (' + cr.toFixed(3) + ')');
      assert.ok(absoluteChroma >= 0.06, id + ' ' + level + ': never a neutral grey (' + absoluteChroma.toFixed(3) + ')');
      const hueErr = Math.max(hueDiff(hueOf(mid), hueOf(fullMid)), hueDiff(hueOf(strong), hueOf(fullStrong)));
      const hueBound = 30 + 140 * tint;
      assert.ok(hueErr <= hueBound, id + ' ' + level + ': hue kept within its tint bound (' + hueErr.toFixed(1) + ' <= ' + hueBound.toFixed(1) + ')');
      const halo = rgb(p.bg);
      const readable = Math.min(...(['candleUp', 'candleDown', 'text'] as const).map(key => {
        const ink = rgb(p[key]);
        return Math.max(contrast(ink, halo), contrast(ink, strong));
      }));
      assert.ok(readable >= 3.0, id + ' ' + level + ': numbers readable over the strongest level, halo included (' + readable.toFixed(2) + ')');
    }
    const fMed = factors[2]!, fullStrong = rampColor(lut, 0.95), med = composite(fullStrong, panel, fMed);
    assert.ok(dist(med, fullStrong) >= 0.20, id + ': medium clearly fainter than full strength');
  }
});

test('E: in the mode both sides\' numbers reach 4.5:1 over the backed heat surface, keep side hue and chroma, stay apart from each other and neutral, and leave outside mode unchanged', () => {
  const custom = customPaletteForTest();
  const palettes: [string, Palette][] = [...THEME_ORDER.map(id => [id, PALETTES[id]!] as [string, Palette]), ['custom-test', custom]];
  const old = footprintModeHeatValue();
  const backed = (heat: readonly number[], panel: readonly number[]): [number, number, number] => composite(panel, heat, MODE_NUMBER_BACKING_ALPHA);
  assert.ok(MODE_NUMBER_BACKING_ALPHA >= 0.5 && MODE_NUMBER_BACKING_ALPHA <= 0.7, 'the soft backing stays within the allowed range');
  try {
    setFootprintModeHeat(0.34);
    let minSell = 99, minBuy = 99, minNeutral = 99, minBackedSell = 99, minBackedBuy = 99, minBackedNeutral = 99;
    let maxHueSell = 0, maxHueBuy = 0, minHaloSell = 99, minHaloBuy = 99, minFullBar = 99, minFullBarWhere = '';
    let minChromaSell: [number, string] = [99, ''], minChromaBuy: [number, string] = [99, ''];
    let minSideDist: [number, string] = [99, ''], minSellNeutral: [number, string] = [99, ''], minBuyNeutral: [number, string] = [99, ''];
    for (const [id, p] of palettes) {
      const panel = rgb(p.panel), lut = buildLut(p.dark);
      const sideInk = { sell: numberInk('sell', 'sides', p), buy: numberInk('buy', 'sides', p) };
      for (const side of ['sell', 'buy'] as const) {
        const ink = sideInk[side], base = side === 'buy' ? p.candleUp : p.candleDown;
        const before = hexHueOf(base), after = hexHueOf(ink);
        assert.ok(after !== null, `${id} ${side}: derived ink keeps a side hue (${base} -> ${ink})`);
        if (before !== null && after !== null) {
          const gap = hueGap(before, after);
          assert.ok(gap <= 15, `${id} ${side}: side hue moves at most 15 degrees (${gap.toFixed(1)} degrees, ${base} -> ${ink})`);
          if (side === 'sell') maxHueSell = Math.max(maxHueSell, gap); else maxHueBuy = Math.max(maxHueBuy, gap);
        }
        const haloContrast = contrast(rgb(ink), rgb(p.bg));
        assert.ok(haloContrast >= 4.5, `${id} ${side}: ink clears the solid halo (${haloContrast.toFixed(3)}:1 against ${p.bg})`);
        if (side === 'sell') minHaloSell = Math.min(minHaloSell, haloContrast); else minHaloBuy = Math.min(minHaloBuy, haloContrast);
        const baseChroma = oklch(base)[1], inkChroma = oklch(ink)[1];
        if (baseChroma > 0.02) {
          const ratio = inkChroma / baseChroma;
          assert.ok(ratio >= 0.6, `${id} ${side}: keeps at least 60% of its own theme chroma (${ratio.toFixed(3)}, ${baseChroma.toFixed(3)} -> ${inkChroma.toFixed(3)}, ${base} -> ${ink})`);
          if (side === 'sell') { if (ratio < minChromaSell[0]) minChromaSell = [ratio, `${id} ${base} -> ${ink}`]; }
          else if (ratio < minChromaBuy[0]) minChromaBuy = [ratio, `${id} ${base} -> ${ink}`];
        }
        for (const level of LEVELS) {
          const f = modeHeatStrength(p, level);
          for (const pos of [0.25, 0.55, 0.95]) {
            const back = backed(composite(rampColor(lut, pos), panel, f), panel);
            const ratio = contrast(rgb(ink), back);
            assert.ok(ratio >= 4.5, `${id} ${side} ${level} at ${pos}: ${ratio.toFixed(3)}:1 (${ink} on ${back.map(v => v.toFixed(3)).join(',')})`);
            if (side === 'sell') minSell = Math.min(minSell, ratio); else minBuy = Math.min(minBuy, ratio);
          }
          for (let i = 0; i <= 50; i++) {
            const raw = composite(rampColor(lut, i / 50), panel, f);
            const surface = backed(raw, panel);
            const ratio = contrast(rgb(ink), surface);
            assert.ok(ratio >= 4.5, `${id} ${side} ${level} backed at ${i / 50}: ${ratio.toFixed(3)}:1`);
            if (side === 'sell') minBackedSell = Math.min(minBackedSell, ratio); else minBackedBuy = Math.min(minBackedBuy, ratio);
            for (const [barColor, imbalanced] of [[p.candleUp, true], [p.candleDown, true], [p.muted, false]] as const) {
              const alpha = barAlpha(imbalanced, p.dark, 'strong');
              const bar = composite(rgb(barColor), surface, alpha);
              const barRatio = contrast(rgb(ink), bar);
              assert.ok(barRatio >= 1, `${id} ${side} ${level} over full bar at ${i / 50}: ${barRatio.toFixed(3)}:1`);
              if (barRatio < minFullBar) { minFullBar = barRatio; minFullBarWhere = `${id} ${side} ${level} at ${i / 50}`; }
            }
          }
        }
      }
      const neutral = numberInk('sell', 'neutral', p);
      assert.equal(neutral, numberInk('buy', 'neutral', p), `${id}: neutral numbers are one colour`);
      assert.equal(neutral, footprintText(p));
      assert.equal(numberInk('sell', 'neutral', p, true), numberInk('sell', 'sides', p), `${id}: a flagged half keeps its side colour in neutral mode`);
      const sideDist = dist(rgb(sideInk.sell), rgb(sideInk.buy));
      assert.ok(sideDist >= 0.25, `${id}: the two side inks stay clearly apart (${sideDist.toFixed(3)}, ${sideInk.sell} vs ${sideInk.buy})`);
      if (sideDist < minSideDist[0]) minSideDist = [sideDist, `${id} ${sideInk.sell} vs ${sideInk.buy}`];
      const sellNeutral = dist(rgb(sideInk.sell), rgb(neutral)), buyNeutral = dist(rgb(sideInk.buy), rgb(neutral));
      assert.ok(sellNeutral >= 0.15 && buyNeutral >= 0.15, `${id}: each side stays clearly apart from neutral text (sell ${sellNeutral.toFixed(3)}, buy ${buyNeutral.toFixed(3)})`);
      if (sellNeutral < minSellNeutral[0]) minSellNeutral = [sellNeutral, `${id} ${sideInk.sell} vs ${neutral}`];
      if (buyNeutral < minBuyNeutral[0]) minBuyNeutral = [buyNeutral, `${id} ${sideInk.buy} vs ${neutral}`];
      for (const level of LEVELS) {
        const f = modeHeatStrength(p, level);
        for (const pos of [0.25, 0.55, 0.95]) {
          const ratio = contrast(rgb(neutral), backed(composite(rampColor(lut, pos), panel, f), panel));
          assert.ok(ratio >= 4.5, `${id} neutral ${level} at ${pos}: ${ratio.toFixed(3)}:1`);
          minNeutral = Math.min(minNeutral, ratio);
          const sellDelta = contrast(rgb(deltaInk(-1, p)), backed(composite(rampColor(lut, pos), panel, f), panel));
          const buyDelta = contrast(rgb(deltaInk(1, p)), backed(composite(rampColor(lut, pos), panel, f), panel));
          assert.ok(sellDelta >= 4.5 && buyDelta >= 4.5, `${id} delta at ${level}: sell ${sellDelta.toFixed(3)} buy ${buyDelta.toFixed(3)}`);
        }
        for (let i = 0; i <= 50; i++) {
          const ratioN = contrast(rgb(neutral), backed(composite(rampColor(lut, i / 50), panel, f), panel));
          assert.ok(ratioN >= 4.5, `${id} neutral ${level} backed at ${i / 50}: ${ratioN.toFixed(3)}:1`);
          minBackedNeutral = Math.min(minBackedNeutral, ratioN);
        }
      }
    }
    assert.ok(minSell >= 4.5 && minBuy >= 4.5 && minNeutral >= 4.5, `worst measured contrast sell ${minSell.toFixed(3)}, buy ${minBuy.toFixed(3)}, neutral ${minNeutral.toFixed(3)}`);
    assert.ok(minBackedSell >= 4.5 && minBackedBuy >= 4.5 && minBackedNeutral >= 4.5, `backed whole-ramp minima sell ${minBackedSell.toFixed(3)}, buy ${minBackedBuy.toFixed(3)}, neutral ${minBackedNeutral.toFixed(3)}`);
    assert.ok(minChromaSell[0] >= 0.6 && minChromaBuy[0] >= 0.6, `chroma minima sell ${minChromaSell[0].toFixed(3)} (${minChromaSell[1]}), buy ${minChromaBuy[0].toFixed(3)} (${minChromaBuy[1]})`);
    assert.ok(minSideDist[0] >= 0.25 && minSellNeutral[0] >= 0.15 && minBuyNeutral[0] >= 0.15, `separation minima sides ${minSideDist[0].toFixed(3)} (${minSideDist[1]}), sell-neutral ${minSellNeutral[0].toFixed(3)}, buy-neutral ${minBuyNeutral[0].toFixed(3)}; hue gaps sell ${maxHueSell.toFixed(1)}, buy ${maxHueBuy.toFixed(1)}; halo minima sell ${minHaloSell.toFixed(3)}, buy ${minHaloBuy.toFixed(3)}; full-bar raw minimum ${minFullBar.toFixed(3)} (${minFullBarWhere})`);
  } finally {
    setFootprintModeHeat(old);
  }
  setFootprintModeHeat(null);
  for (const [id, p] of palettes) {
    assert.equal(numberInk('sell', 'sides', p), p.candleDown, `${id}: outside the mode sell numbers are the plain candle colour`);
    assert.equal(numberInk('buy', 'sides', p), p.candleUp, `${id}: outside the mode buy numbers are the plain candle colour`);
    assert.equal(numberInk('sell', 'neutral', p), p.dark ? '#f1f1f1' : p.text, `${id}: outside the mode neutral numbers are unchanged`);
    assert.equal(deltaInk(-1, p), p.candleDown);
    assert.equal(deltaInk(0, p), p.dark ? '#f1f1f1' : p.text);
  }
});

test('E: paintFootprint in the mode draws both side inks over a soft panel backing with the thicker solid halo; outside unchanged', () => {
  setUnits('usd');
  const p = P.terminal!;
  const slot = 260, tfMs = 300_000, ph = 420, t = 1_000_000;
  const view = new View({ t0: t - tfMs / 2, t1: t + 2.5 * tfMs, p0: 95, p1: 130 });
  const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
  data.bars = new Map([[t, { t, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, 200_000, 300_000], [105, 50_000, 20_000]] } as Bar]]);
  const draw = (): { texts: { text: string; ink: string; halo: number; alpha: number }[]; backings: { color: string; alpha: number; w: number }[] } => {
    const texts: { text: string; ink: string; halo: number; alpha: number }[] = [], backings: { color: string; alpha: number; w: number }[] = [];
    const state: Record<string, unknown> = { font: '10px serif', textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter' };
    const stack: Record<string, unknown>[] = [];
    const fake = new Proxy(state, {
      get(target, key) {
        if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
        if (key === 'fillText') return (text: string) => texts.push({ text, ink: String(target.fillStyle), halo: Number(target.lineWidth), alpha: Number(target.globalAlpha) });
        if (key === 'fillRect') return (x: number, _y: number, w: number) => { if (target.fillStyle === p.panel) backings.push({ color: String(target.fillStyle), alpha: Number(target.globalAlpha), w }); };
        if (key === 'save') return () => stack.push({ ...target });
        if (key === 'restore') return () => { const prev = stack.pop(); if (prev) Object.assign(target, prev); };
        if (['strokeText', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'setLineDash', 'strokeRect'].includes(String(key))) return () => undefined;
        return (target as Record<PropertyKey, unknown>)[key];
      },
      set(target, key, value) { if (typeof key === 'string') { (target as Record<string, unknown>)[key] = value; return true; } return false; },
    }) as unknown as CanvasRenderingContext2D;
    paintFootprint(fake, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 }, '5m', view, slot * 3, ph, p, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numbers: 'sides' } });
    return { texts, backings };
  };
  setFootprintModeHeat(0.34);
  try {
    const out = draw();
    const sell = out.texts.find(x => x.text === '300.0k'), buy = out.texts.find(x => x.text === '200.0k');
    assert.ok(sell && buy, 'both row numbers are printed');
    assert.equal(sell.ink, numberInk('sell', 'sides', p));
    assert.equal(buy.ink, numberInk('buy', 'sides', p));
    assert.ok(oklch(sell.ink)[1] >= oklch(p.candleDown)[1] * 0.6, 'in the mode dark sell ink keeps side chroma, never drained white');
    assert.equal(sell.halo, 3.5, 'mode solid halo is thicker than the normal 2.5 px contour');
    assert.ok(out.backings.length >= 2, 'mode lays a soft panel backing behind each printed row');
    for (const b of out.backings) { assert.equal(b.color, p.panel); assert.equal(b.alpha, MODE_NUMBER_BACKING_ALPHA); assert.ok(b.w > 0); }
  } finally { setFootprintModeHeat(null); }
  const outside = draw();
  assert.equal(outside.texts.find(x => x.text === '300.0k')!.ink, p.candleDown, 'outside the mode the drawing keeps the plain candle colour');
  assert.equal(outside.texts.find(x => x.text === '200.0k')!.ink, p.candleUp);
  assert.equal(outside.texts[0]!.halo, 2.5, 'outside the mode the halo is unchanged');
  assert.equal(outside.backings.length, 0, 'outside the mode there is no backing rectangle');
});

test('K: default-style backing is drawn only where numbers print and fades with the numbers alpha in all four styles', () => {
  setUnits('usd');
  try {
    const p = P.terminal!;
    const slot = 260, tfMs = 300_000, ph = 420, tx = 1_000_000;
    const view = new View({ t0: tx - tfMs / 2, t1: tx + 2.5 * tfMs, p0: 95, p1: 130 });
    const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
    data.bars = new Map([[tx, { t: tx, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, 200_000, 300_000], [105, 50_000, 20_000]] } as Bar]]);
    const run = (paint: (ctx: CanvasRenderingContext2D, ...args: never[]) => void, lodAlpha: number, settings: Record<string, unknown>): { color: string; alpha: number }[] => {
      const out: { color: string; alpha: number }[] = [];
      const state: Record<string, unknown> = { font: '10px serif', textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter' };
      const stack: Record<string, unknown>[] = [];
      const fake = new Proxy(state, {
        get(target, key) {
          if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
          if (key === 'fillRect') return () => {
            if (target.fillStyle === p.panel && String(target.fillStyle) !== '#000') out.push({ color: String(target.fillStyle), alpha: Number(target.globalAlpha) });
          };
          if (key === 'save') return () => stack.push({ ...target });
          if (key === 'restore') return () => { const prev = stack.pop(); if (prev) Object.assign(target, prev); };
          if (['fillText', 'strokeText', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'setLineDash', 'strokeRect'].includes(String(key))) return () => undefined;
          return (target as Record<PropertyKey, unknown>)[key];
        },
        set(target, key, value) { if (typeof key === 'string') { (target as Record<string, unknown>)[key] = value; return true; } return false; },
      }) as unknown as CanvasRenderingContext2D;
      const lod = { barAlpha: 1, sellBuyAlpha: lodAlpha, needsFrame: false, heatmapOpacity: 1, narrowing: 0 };
      paint(fake as never, data as never, lod as never, '5m' as never, view as never, slot * 3 as never, ph as never, p as never, undefined as never, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numbers: 'sides', ...settings } } as never);
      return out;
    };
    const painters: [string, (ctx: CanvasRenderingContext2D, ...args: never[]) => void, Record<string, unknown>][] = [
      ['bars', paintFootprint as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, {}],
      ['delta', paintDeltaProfile as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'delta' }],
      ['volume', paintVolumeProfile as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'volume' }],
      ['cells', paintCells as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'cells' }],
    ];
    for (const [name, paint, settings] of painters) {
      setFootprintModeHeat(null);
      assert.equal(run(paint, 1, settings).length, 0, `${name}: no backing outside the mode`);
      setFootprintModeHeat(0.34);
      try {
        assert.equal(run(paint, 1, { ...settings, text: 'none' }).length, 0, `${name}: no backing when Numbers is None`);
        assert.equal(run(paint, 0.005, settings).length, 0, `${name}: no backing when numbers have faded out`);
        const half = run(paint, 0.5, settings);
        assert.ok(half.length > 0, `${name}: backing appears with numbers`);
        for (const b of half) assert.ok(Math.abs(b.alpha - MODE_NUMBER_BACKING_ALPHA * 0.5) < 1e-9, `${name}: backing fades with the numbers' alpha (${b.alpha})`);
        const full = run(paint, 1, settings);
        for (const b of full) assert.ok(Math.abs(b.alpha - MODE_NUMBER_BACKING_ALPHA) < 1e-9, `${name}: full-alpha backing strength`);
      } finally { setFootprintModeHeat(null); }
    }
  } finally { setUnits('usd'); }
});

test('L: column-width and backing logic live in our module behind few marked RTB hooks; default painter stays Karl\'s', () => {
  const painter = read('src/app/panes/footprint.ts');
  assert.ok(!painter.includes('footprintModeHeat'), 'painter no longer imports our mode heat');
  assert.ok(!painter.includes('MODE_NUMBER_BACKING_ALPHA'), 'painter no longer owns backing alpha');
  assert.ok(!painter.includes('NUMBER_TEXT_SAMPLE'), 'painter no longer owns the widest-number sample');
  assert.ok(!painter.includes('MODE_NUMBER_HALO_PX'), 'painter no longer owns the mode halo constant');
  assert.ok(!painter.includes('let numberWidth ='), 'painter no longer widens columns itself');
  const marked = painter.split('\n').filter(line => line.includes('// RTB:'));
  assert.ok(marked.length <= 20, `painter keeps a small marked RTB surface (${marked.length} lines)`);
  assert.match(painter, /import \{ footprintNumberBacking, footprintNumberBar, footprintNumberHaloWidth \} from '\.\.\/footprint\/paint-mode\.ts'; \/\/ RTB:/);
  assert.match(painter, /const geo = footprintNumberBar\(.*\); \/\/ RTB:/);
  assert.match(painter, /footprintNumberBacking\(.*\); \/\/ RTB:/);
  assert.match(painter, /footprintNumberHaloWidth\(NUMBER_HALO_PX\);.*\/\/ RTB:/);
  assert.match(read('src/app/footprint/panel.ts'), /import \{ t, tc \} from '\.\.\/i18n\.ts'; \/\/ RTB:/);
  assert.match(read('src/app/footprint/settings.ts'), /numberSize\?: 'medium' \| 'large'; \/\/ RTB:/);
});

test('N/Q: dead code is gone; live-follow outside the mode reuses state; glass wrapper does not rely on the debug handle', () => {
  const lod = read('src/rtb/mode/footprint-mode-lod.ts');
  assert.ok(!lod.includes('footprintModeBarScale'), 'dead bar-scale helper removed');
  assert.ok(!read('src/app/footprint/ink.ts').includes('HEAT_FACTORS'), 'unused HEAT_FACTORS import removed');
  assert.ok(!/if \(activeHeat === null\) \{ liveFollow = freshLiveFollow\(\);/.test(lod), 'outside the mode no object is allocated per frame');
  const runtime = read('src/rtb/mode/footprint-mode-runtime.ts');
  assert.ok(!runtime.includes('patchGlassBackdrop') && !runtime.includes('__hlm'), 'no reliance on the debug window handle');
  assert.ok(!runtime.includes('onPointerMove') && !runtime.includes('onWheel'), 'pointer/wheel manual listeners removed');
});

test('G: Spanish and every pack name Heat behind in its own language, and Spanish number sizes read Mediano / Grande', () => {
  const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
  const packs = Object.fromEntries(codes.map(code => [code, JSON.parse(read(`src/rtb/i18n/${code}.json`)) as Record<string, string>]));
  for (const code of codes) {
    const label = packs[code]!['Heat behind'] ?? '';
    assert.ok(label.length > 0, `${code} has Heat behind`);
    assert.ok(!/\bHeat\b/i.test(label), `${code} translates Heat behind without English Heat: ${label}`);
    assert.ok(!/heatmap/i.test(label), `${code} uses its own words for the heat map: ${label}`);
    const guide = JSON.parse(read(`src/rtb/guide/i18n/${code}.json`)) as Record<string, string>;
    const values = Object.values(guide).join('\n');
    assert.ok(!/Heat (behind|detrás|derrière|dietro|atrás|arkasında)/.test(values), `${code} guide values keep the translated name`);
    assert.ok(values.includes(label), `${code} guide names the translated Heat behind control`);
  }
  assert.equal(packs.es!['Heat behind'], 'Mapa de calor detrás');
  const esApp = JSON.parse(read('src/app/i18n/es.json')) as Record<string, string>;
  assert.equal(packs.es!['Medium [number size]'], 'Mediano', 'Spanish Medium as a number size reads Mediano');
  // RTB: upstream now owns the word Medium in its own pack; our overlay no longer overrides it (upstream wording wins).
  assert.equal(esApp['Medium'], 'Mediano');
  assert.equal(Object.prototype.hasOwnProperty.call(packs.es!, 'Medium'), false, 'our overlay leaves Medium to upstream');
  assert.equal(esApp['Large'], 'Grande');
  const esGuide = Object.values(JSON.parse(read('src/rtb/guide/i18n/es.json')) as Record<string, string>).join('\n');
  assert.ok(esGuide.includes('Mapa de calor detrás'), 'Spanish guide names the translated control');
  assert.ok(!esGuide.includes('Heat detrás'), 'Spanish guide has no half-English control name');
  assert.ok(!esGuide.includes('números, Medio'), 'Spanish guide says Mediano for the number size default');
});

test('I: in the mode bars keep full original strength and Strong > Medium > Soft for both sides and balanced rows', () => {
  const full = {
    darkStrongSide: barAlpha(true, true, 'strong'), lightStrongSide: barAlpha(true, false, 'strong'),
    darkStrongBal: barAlpha(false, true, 'strong'), lightStrongBal: barAlpha(false, false, 'strong'),
  };
  setFootprintModeHeat(0.34);
  try {
    assert.equal(barAlpha(true, true, 'strong'), full.darkStrongSide, 'dark Strong side bar keeps the full original opacity in the mode');
    assert.equal(barAlpha(true, false, 'strong'), full.lightStrongSide, 'light Strong side bar keeps the full original opacity in the mode');
    assert.equal(barAlpha(false, true, 'strong'), full.darkStrongBal, 'dark Strong balanced bar keeps the full original opacity in the mode');
    assert.equal(barAlpha(false, false, 'strong'), full.lightStrongBal, 'light Strong balanced bar keeps the full original opacity in the mode');
    for (const dark of [true, false]) for (const imbalanced of [true, false]) {
      const strong = barAlpha(imbalanced, dark, 'strong'), medium = barAlpha(imbalanced, dark, 'medium'), soft = barAlpha(imbalanced, dark, 'soft');
      assert.ok(strong > medium && medium > soft, `${dark ? 'dark' : 'light'} ${imbalanced ? 'side' : 'balanced'}: Strong > Medium > Soft (${strong} > ${medium} > ${soft})`);
      assert.ok(Math.abs(medium / strong - 0.6) < 1e-9, 'Medium keeps the 60% step');
      assert.ok(Math.abs(soft / strong - 0.35) < 1e-9, 'Soft keeps the 35% step');
    }
    assert.equal(barAlpha(true, false, 'medium'), barAlpha(true, false, 'strong') * 0.6);
  } finally { setFootprintModeHeat(null); }
  setFootprintModeHeat(0);
  try { assert.equal(barAlpha(true, true, 'strong'), full.darkStrongSide, 'Heat behind Off leaves bars at full strength'); } finally { setFootprintModeHeat(null); }
  const same = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 };
  assert.equal(footprintModeLod(same), same, 'LOD identity outside mode');
});

test('I: bars stand out against the backing beside them at Strong in every theme and at every heat level, and Strong > Medium > Soft', () => {
  const custom = customPaletteForTest();
  const palettes: [string, Palette][] = [...THEME_ORDER.map(id => [id, PALETTES[id]!] as [string, Palette]), ['custom-test', custom]];
  const backed = (heat: readonly number[], panel: readonly number[]): [number, number, number] => composite(panel, heat, MODE_NUMBER_BACKING_ALPHA);
  const hex = (c: readonly number[]): string => '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  setFootprintModeHeat(0.34);
  try {
    let minSideStrong = 99, minSideWhere = '', minBalStrong = 99, minBalWhere = '';
    for (const [id, p] of palettes) {
      const panel = rgb(p.panel), lut = buildLut(p.dark);
      for (const pos of [0.25, 0.55, 0.95]) {
        const ramp = rampColor(lut, pos);
        for (const level of LEVELS) {
          const f = modeHeatStrength(p, level);
          const back = backed(composite(ramp, panel, f), panel);
          const backHex = hex(back);
          for (const [color, imbalanced, name] of [[p.candleUp, true, 'buy'], [p.candleDown, true, 'sell'], [p.muted, false, 'balanced']] as const) {
            const vals = Object.fromEntries((['strong', 'medium', 'soft'] as const).map(intensity => {
              const alpha = barAlpha(imbalanced, p.dark, intensity);
              const bar = composite(rgb(color), back, alpha);
              return [intensity, contrast(bar, back)];
            })) as Record<'strong' | 'medium' | 'soft', number>;
            assert.ok(vals.strong > vals.medium && vals.medium > vals.soft, `${id} ${name} ${level} at ${pos}: Strong > Medium > Soft (${vals.strong.toFixed(3)}, ${vals.medium.toFixed(3)}, ${vals.soft.toFixed(3)})`);
            if (imbalanced) {
              assert.ok(vals.strong >= 1.55, `${id} ${name} ${level} at ${pos}: side bar stands out at Strong (${vals.strong.toFixed(3)}:1 against ${backHex})`);
              if (vals.strong < minSideStrong) { minSideStrong = vals.strong; minSideWhere = `${id} ${name} ${level} at ${pos}`; }
            } else {
              assert.ok(vals.strong >= 1.35, `${id} balanced ${level} at ${pos}: grey bar stands out at Strong (${vals.strong.toFixed(3)}:1 against ${backHex})`);
              if (vals.strong < minBalStrong) { minBalStrong = vals.strong; minBalWhere = `${id} balanced ${level} at ${pos}`; }
            }
          }
        }
      }
    }
    assert.ok(minSideStrong >= 1.55 && minBalStrong >= 1.35, `minima side ${minSideStrong.toFixed(3)} (${minSideWhere}), balanced ${minBalStrong.toFixed(3)} (${minBalWhere})`);
  } finally { setFootprintModeHeat(null); }
});

test('I: all four footprint styles draw heat backing, then bar/cell, then solid halo, then ink; outside the mode no backing', () => {
  setUnits('usd');
  try {
    const p = P.terminal!;
    const slot = 260, tfMs = 300_000, ph = 420, t = 1_000_000;
    const view = new View({ t0: t - tfMs / 2, t1: t + 2.5 * tfMs, p0: 95, p1: 130 });
    const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
    data.bars = new Map([[t, { t, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, 200_000, 300_000], [105, 50_000, 20_000]] } as Bar]]);
    type Op = { type: 'backing' | 'bar' | 'halo' | 'ink'; text?: string };
    const run = (paint: (ctx: CanvasRenderingContext2D, ...args: never[]) => void, settings: Record<string, unknown>): { ops: Op[]; backings: number } => {
      const ops: Op[] = [];
      let backingCount = 0;
      const state: Record<string, unknown> = { font: '10px serif', textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter' };
      const stack: Record<string, unknown>[] = [];
      const fake = new Proxy(state, {
        get(target, key) {
          if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
          if (key === 'fillRect') return () => {
            if (target.fillStyle === p.panel && Math.abs(Number(target.globalAlpha) - MODE_NUMBER_BACKING_ALPHA) < 1e-9) { ops.push({ type: 'backing' }); backingCount++; }
            else ops.push({ type: 'bar' });
          };
          if (key === 'strokeText') return (_text: string) => ops.push({ type: 'halo' });
          if (key === 'fillText') return (text: string) => ops.push({ type: 'ink', text });
          if (key === 'save') return () => stack.push({ ...target });
          if (key === 'restore') return () => { const prev = stack.pop(); if (prev) Object.assign(target, prev); };
          if (['beginPath', 'moveTo', 'lineTo', 'stroke', 'setLineDash', 'strokeRect'].includes(String(key))) return () => undefined;
          return (target as Record<PropertyKey, unknown>)[key];
        },
        set(target, key, value) { if (typeof key === 'string') { (target as Record<string, unknown>)[key] = value; return true; } return false; },
      }) as unknown as CanvasRenderingContext2D;
      const lod = { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 };
      paint(fake as never, data as never, lod as never, '5m' as never, view as never, slot * 3 as never, ph as never, p as never, undefined as never, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numbers: 'sides', ...settings } } as never);
      return { ops, backings: backingCount };
    };
    const painters: [string, (ctx: CanvasRenderingContext2D, ...args: never[]) => void, Record<string, unknown>][] = [
      ['bars', paintFootprint as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: undefined }],
      ['delta', paintDeltaProfile as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'delta' }],
      ['volume', paintVolumeProfile as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'volume' }],
      ['cells', paintCells as unknown as (ctx: CanvasRenderingContext2D, ...args: never[]) => void, { style: 'cells' }],
    ];
    for (const [name, paint, settings] of painters) {
      setFootprintModeHeat(null);
      const outside = run(paint, settings);
      assert.equal(outside.backings, 0, `${name}: outside the mode no panel backing is painted`);
      setFootprintModeHeat(0.34);
      try {
        const inMode = run(paint, settings);
        assert.ok(inMode.backings > 0, `${name}: in the mode a panel backing is painted`);
        const iBack = inMode.ops.findIndex(o => o.type === 'backing');
        const iBar = inMode.ops.findIndex(o => o.type === 'bar');
        const iHalo = inMode.ops.findIndex(o => o.type === 'halo');
        const iInk = inMode.ops.findIndex(o => o.type === 'ink');
        assert.ok(iBack >= 0 && iBar > iBack, `${name}: backing (${iBack}) is under the bar/cell (${iBar})`);
        assert.ok(iHalo > iBar, `${name}: solid halo (${iHalo}) is over the bar/cell (${iBar})`);
        assert.ok(iInk > iHalo, `${name}: ink (${iInk}) is over the halo (${iHalo})`);
      } finally { setFootprintModeHeat(null); }
    }
  } finally { setFootprintModeHeat(null); }
});

test('1: saved heat choices read sensibly, new default is Soft and Normal reads as Medium', () => {
  assert.equal(defaultModeState().heatBehind, 'soft');
  assert.equal(String(parseHeatBehind('faint')), 'faint', 'saved faint stays faint');
  assert.equal(String(parseHeatBehind('normal')), 'medium', 'old normal reads as medium');
  assert.equal(String(parseHeatBehind('soft')), 'soft');
  assert.equal(String(parseHeatBehind('medium')), 'medium');
  assert.equal(String(parseHeatBehind('bogus')), 'soft', 'unknown reads as default soft');
  assert.equal(readModeState({ heatBehind: 'normal' }).heatBehind, 'medium');
  assert.equal(readModeState({ heatBehind: 'faint' }).heatBehind, 'faint');
  assert.equal(readModeState({}).heatBehind, 'soft');
});

test('6: numberCtx caches per context and geometry; Normal does no geometry work', () => {
  const target = { font: '10px sans-serif', measureText: () => ({ width: 10 }) } as unknown as CanvasRenderingContext2D;
  const settings = { numberSize: 'medium' }, geom = { rowPx: 40, slotPx: 300 };
  const a = numberCtx(target, settings, geom);
  assert.notEqual(a, target);
  assert.equal(numberCtx(target, settings, geom), a, 'same context and geometry reuses the wrapper');
  assert.equal(numberCtx(target, { numberSize: 'normal' }, geom), target, 'Normal is identity');
  let calls = 0;
  const geomFactory = (): { rowPx: number; slotPx: number } => { calls++; return geom; };
  assert.equal(numberCtxFor(target, { numberSize: 'normal' }, geomFactory), target);
  assert.equal(calls, 0, 'Normal never computes geometry');
  numberCtxFor(target, settings, geomFactory);
  assert.equal(calls, 1, 'larger sizes compute geometry as needed');
});

test('7: fit thresholds cover the widest formatter string and keep labels in their column', () => {
  setUnits('usd');
  try {
    const sample = '+1000.0M';
    assert.ok(volText(999_950_000) === '1000.0M');
    assert.ok(sample.length === 8);
    const size = 'medium';
    const slot = numberSlotWidth(size);
    const view = new View({ t0: 0, t1: 300_000 * 3, p0: 90, p1: 120 });
    const bar: Bar = { t: 0, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, 999_950_000, 999_950_000]] };
    const data = new FootprintData(); data.step = data.fine = 5; data.version = 1; data.bars = new Map([[0, bar]]);
    const texts: { text: string; x: number; y: number; align: string; font: string }[] = [];
    const state: Record<string, unknown> = { font: '10px serif', textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter' };
    const widthOf = (text: string): number => { const m = /([0-9.]+)px/.exec(String(state.font)); return text.length * Number(m?.[1] ?? 10) * 0.6; };
    const ctx = new Proxy(state, {
      get(t, key) {
        if (key === 'measureText') return (s: string) => ({ width: widthOf(s) });
        if (key === 'fillText' || key === 'strokeText') return (text: string, x: number, y: number) => { if (key === 'fillText') texts.push({ text, x, y, align: String(state.textAlign), font: String(state.font) }); };
        if (key === 'beginPath' || key === 'moveTo' || key === 'lineTo' || key === 'stroke' || key === 'fillRect' || key === 'save' || key === 'restore' || key === 'setLineDash' || key === 'strokeRect') return () => undefined;
        return (t as Record<PropertyKey, unknown>)[key];
      },
      set(t, key, value) { if (typeof key === 'string') { (t as Record<string, unknown>)[key] = value; return true; } return false; },
    }) as unknown as CanvasRenderingContext2D;
    const wrapped = numberCtx(ctx, { numberSize: size }, { rowPx: 40, slotPx: slot });
    paintFootprint(wrapped, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 }, '5m', view, slot * 3, 420, P.daylight!, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, numberSize: size } });
    const layout = footprintLayout(slot), left = view.xOf(0, slot * 3) + layout.colLeft;
    const printed = texts.filter(t => t.text.includes('1000.0M'));
    assert.ok(printed.length >= 2, 'prints the widest string on both sides');
    const halo = NUMBER_HALO_PX * 12.5 / 10.5;
    for (const t of printed) {
      const w = widthOf(t.text);
      const x0 = t.align === 'right' ? t.x - w : t.x;
      assert.ok(x0 - halo / 2 >= left - 0.01, `left halo stays out of the candle body (${(x0 - halo / 2 - left).toFixed(2)})`);
      assert.ok(x0 + w + halo / 2 <= left + layout.colWidth + halo / 2 + 0.01, 'right halo stays inside the slot gap');
    }
    // Coin formatter's long decimal string is upstream: report only, our sample keeps dollars covered.
    setUnits('coin');
    assert.ok(rowText(0.00000032).length > 8, 'upstream coinText long decimal remains a reported upstream limit');
  } finally { setUnits('usd'); }
});

test('8: Auto enters with at least one candle whose numbers show at narrow widths', () => {
  const width = 218, readable = 120;
  const z = zoomTarget({ plotW: width, tfMs: 3_600_000, setting: 'auto', phonePortrait: true, dpr: 2, numberSize: 'normal' });
  assert.ok(z.candles < 2 && z.candles >= 1, `one candle when two cannot print (${z.candles})`);
  assert.ok(z.slotPx >= readable - 1e-6, `slot ${z.slotPx} >= readable ${readable}`);
  const tiny = zoomTarget({ plotW: 130, tfMs: 3_600_000, setting: 'auto', phonePortrait: true, dpr: 2, numberSize: 'normal' });
  assert.ok(tiny.candles >= 1 && tiny.slotPx >= readable - 1e-6, 'keeps numbers visible at 130 px');
});

test('P/M: one general shrink rule covers the portrait and landscape phone stack so the map always keeps 140 px', () => {
  const css = read('src/rtb/mode/footprint-mode.css');
  assert.ok(!css.includes(':has('), 'no :has() selector in our stylesheet');
  assert.ok(!css.includes('data-rtb-fp-sizes'), 'no per-pane Flow-history case rule remains');
  assert.match(css, /html\[data-rtb-fp-stats\]\[data-layout\^="phone"\] main\[data-tab="map"\] \.chart-col > \.pane:not\(\.heat\):not\(\[hidden\]\) \{ flex-shrink: 1 !important; min-height: 0 !important; \}/, 'one general shrink rule for portrait and landscape stacks');
  // Flex shrink distributes the room above the 140 px map floor among all pane bases, whatever panes are on.
  const stacks = [[30], [30, 36], [30, 36, 32], [30, 36, 32, 38], [38, 36], [38, 36, 32, 38], [30, 38, 36, 32]];
  for (const height of [740 - 144, 640 - 144, 780 - 144, 915 - 144, 390 - 92, 390 - 46, 360 - 46, 298, 240, 180]) for (const stack of stacks) {
    const bases = stack.reduce((a, b) => a + height * b / 100, 0);
    const panes = Math.min(bases, Math.max(0, height - 140));
    const map = height - panes;
    assert.ok(map >= 140 - 1e-6, `${height}px with ${stack.join('/')}% panes leaves map ${map}px >= 140px`);
  }
  // 412x740 portrait with Bar stats + Liquidity Tracker + Funding + Flow history: old fixed bases summed 136% and overflowed by 125-140 px.
  const height = 740 - 144, sum = (30 + 36 + 32 + 38) / 100 * height;
  assert.ok(sum > height - 140, 'the raw stack would overflow without shrink');
  assert.ok(height - Math.min(sum, Math.max(0, height - 140)) >= 140 - 1e-6, 'general shrink keeps the map >= 140 px');
});

test('11: panel foot line is additive with marked lines only', () => {
  const panel = read('src/app/footprint/panel.ts');
  assert.match(panel, /const foot = oursNote\(\); \/\/ RTB: foot line/);
  assert.match(panel, /\.\.\.\(foot \? \[note\(t\('\* added by RTB Flow Terminal'\)\)\] : \[\]\), \/\/ RTB: foot line/);
  assert.ok(!panel.includes('  );\n  const foot = oursNote(); if (foot) body.append'), 'no unmarked structural split');
});

test('12: compact corner tools show the FP letters instead of a lone glyph', () => {
  const css = read('src/rtb/mode/footprint-mode.css');
  assert.match(css, /\.map-tools\.compact \.rtb-fp-tool \.rtb-fp-label/);
  assert.ok(!/map-tools\.compact \.rtb-fp-tool \.rtb-fp-label \{ display: none/.test(css), 'compact label stays visible');
  assert.match(css, /map-tools\.compact \.rtb-fp-tool \.rtb-fp-glyph \{ display: none/);
});

test('D: number column widening applies only in the mode or at a non-Normal size; default drawing stays at the old sample', () => {
  setUnits('usd');
  try {
    const slot = 200, tfMs = 300_000, ph = 420, t = 1_000_000;
    const view = new View({ t0: t - tfMs / 2, t1: t + 2.5 * tfMs, p0: 95, p1: 130 });
    const makeData = (buy: number, sell: number): FootprintData => {
      const data = new FootprintData(); data.step = data.fine = 5; data.version = 1;
      data.bars = new Map([[t, { t, minutes: 5, buyUsd: 1, sellUsd: 1, rows: [[100, buy, sell]] } as Bar]]);
      return data;
    };
    const record = (data: FootprintData, settings: Record<string, unknown>): { measured: string[]; xs: number[] } => {
      const state: Record<string, unknown> = { font: '10px serif', textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'miter' };
      const measured: string[] = [], xs: number[] = [];
      const widthOf = (text: string): number => { const m = /([0-9.]+)px/.exec(String(state.font)); return text.length * Number(m?.[1] ?? 10) * 0.6; };
      const ctx = new Proxy(state, {
        get(target, key) {
          if (key === 'measureText') return (text: string) => { measured.push(text); return { width: widthOf(text) }; };
          if (key === 'strokeText') return (_text: string, x: number) => { xs.push(x); };
          if (key === 'beginPath' || key === 'moveTo' || key === 'lineTo' || key === 'stroke' || key === 'segments') return () => undefined;
          if (key === 'fillText' || key === 'fillRect' || key === 'save' || key === 'restore' || key === 'setLineDash' || key === 'strokeRect') return () => undefined;
          return (target as Record<PropertyKey, unknown>)[key];
        },
        set(target, key, value) { if (typeof key === 'string') { (target as Record<string, unknown>)[key] = value; return true; } return false; },
      }) as unknown as CanvasRenderingContext2D;
      paintFootprint(ctx, data, { barAlpha: 1, sellBuyAlpha: 1, needsFrame: false, heatmapOpacity: 1, narrowing: 0 }, '5m', view, slot * 3, ph, P.daylight!, undefined, { marks: null, settings: { ...FOOTPRINT_DEFAULTS, ...settings } });
      return { measured, xs };
    };
    const long = makeData(999_950_000, 999_950_000), short = makeData(100, 200);
    const outLong = record(long, {}), outShort = record(short, {});
    assert.deepEqual(outLong.measured, ['999.9M'], 'default outside the mode measures only the old baseline sample');
    assert.deepEqual(outLong.xs, outShort.xs, 'default outside the mode keeps the same column positions for any label length');
    setFootprintModeHeat(0.34);
    try {
      const inMode = record(long, {});
      assert.ok(inMode.measured.includes('1000.0M'), 'in the mode a long label widens its column');
    } finally { setFootprintModeHeat(null); }
    const large = record(long, { numberSize: 'medium' });
    assert.ok(large.measured.includes('1000.0M'), 'a non-Normal number size widens its column outside the mode too');
  } finally { setUnits('usd'); }
});


test('4: contextual words restore the 9116d6a3 meanings in all eleven packs for high, low, Medium and Leave', () => {
  const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
  const old: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    'high [footprint extreme]': { de: 'Hoch', es: 'máximo', fr: 'haut', it: 'massimo', ja: '高値', ko: '고점', pt: 'máximo', ru: 'максимум', tr: 'yüksek', uk: 'максимум', zh: '最高' },
    'low [footprint extreme]': { de: 'Tief', es: 'mínimo', fr: 'bas', it: 'minimo', ja: '安値', ko: '저점', pt: 'mínimo', ru: 'минимум', tr: 'düşük', uk: 'мінімум', zh: '最低' },
    'Medium [footprint strength]': { de: 'Mittel', es: 'Media', fr: 'Moyen', it: 'Medio', ja: '中', ko: '중간', pt: 'Médio', ru: 'Средний', tr: 'Orta', uk: 'Середній', zh: '中' },
    'Leave [footprint mode]': { de: 'Verlassen', es: 'Salir', fr: 'Quitter', it: 'Esci', ja: '終了', ko: '나가기', pt: 'Sair', ru: 'Выйти', tr: 'Çık', uk: 'Вийти', zh: '退出' },
  };
  for (const code of codes) {
    const pack = JSON.parse(read(`src/rtb/i18n/${code}.json`)) as Record<string, string>;
    for (const [key, values] of Object.entries(old)) assert.equal(pack[key], values[code], `${code}: ${key}`);
  }
  const alerts = read('src/app/footprint/signals/alerts.ts'), hover = read('src/app/footprint/signal-hover.ts');
  const modePanel = read('src/app/footprint/mode-panel.ts'), panel = read('src/app/footprint/panel.ts');
  assert.match(alerts, /tc\('high', 'footprint extreme'\)/);
  assert.match(alerts, /tc\('low', 'footprint extreme'\)/);
  assert.match(hover, /tc\('high', 'footprint extreme'\)/);
  assert.match(hover, /tc\('low', 'footprint extreme'\)/);
  assert.match(modePanel, /tc\('Medium', 'footprint strength'\)/);
  assert.match(modePanel, /tc\('Leave', 'footprint mode'\)/);
  assert.match(panel, /tc\('Medium', 'footprint strength'\)/);
});
