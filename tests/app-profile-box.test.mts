// The profile column's Mirror box stands beside the profile column (Karl, 2026-11-20: hovering the book's cumulative column popped the box up
// at the map's edge, a whole liquidation column away from the pointer).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mirrorFrame, mirrorLines, mirrorStats, paintMirrorBox, type MirrorLine } from '../src/app/mirror.ts';
import { PALETTES } from '../src/app/theme.ts';
import { INFO, measureInfoBox, wrapWithin } from '../src/app/infobox.ts';
import { depthBandVerdict } from '../src/app/hover-rows.ts';
import { readLiqLevels } from '../src/app/liq-url.ts';
import { initialState, type AppState } from '../src/app/store.ts';
import { PROFILE_STRIP_W, PROFILE_W, cardsTop, liqSplitDrawn, liqSubBoxFrame, profileBoxFrame, profileColumnW, setCompactGutters } from '../src/app/panes/heat-pane.ts';
import { SPLIT_COLUMN_W } from '../src/app/liq-split.ts';
import { plus } from '../src/app/plus/pass.ts';

const DAY = 86_400_000;
const standInPass = (exp: number): string => `v1.${Buffer.from(JSON.stringify({ sub: 'standin', exp })).toString('base64url')}.sig`;
function withPlus<T>(run: () => T): T {
  const now = Date.now();
  plus().accept({ key: 'standin-key-0123456789', pass: standInPass(now + 23 * 3_600_000), until: now + 20 * DAY });
  try { return run(); } finally { plus().forget(); }
}
/** A canvas that measures six pixels a character and draws nothing. */
const ctx = new Proxy({}, { get: (_t, k) => k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
const p = PALETTES.terminal!;
const pick = (): string => p.text;
/** Karl's box: the bids side hovered 12,100 below 58,979.9. */
const lines = mirrorLines(mirrorStats(58_979.9, 46_879.9, 152.8e6, 412e6)!);
const stateWith = (liq: Partial<{ column: boolean; split: 'kinds' }>): AppState => {
  const base = initialState();
  return { ...base, show: { ...base.show, profile: true, mirror: true, traded: false },
    liqLevels: readLiqLevels({ column: liq.column ?? true, liq: true, stops: liq.split === 'kinds', ...(liq.split ? { split: liq.split } : {}) }) } as AppState;
};
const PW = 487, PH = 876, HEAD = 85;
/** The box for a pointer on the profile column at `y`, as the map draws it (`#paintProfile`), on a map `ph` tall under a heading `head` tall. */
function boxAt(state: AppState, y: number, placement: 'down' | 'up', pw = PW, ph = PH, head = HEAD, shown = lines): { rect: { x: number; y: number; w: number; h: number }; frame: ReturnType<typeof profileBoxFrame> } {
  const frame = mirrorFrame(ctx, shown, h => profileBoxFrame(state, pw, ph, head, h));
  const rect = paintMirrorBox(ctx, shown, frame.x, y, frame.bounds, p, pick, placement)!;
  return { rect, frame };
}

test('beside a liquidation column the box stands against the profile column\'s left edge, over the liquidation column, not at the map\'s edge', () => {
  setCompactGutters(false, 1500);
  try {
    const state = stateWith({});
    const columnLeft = PW + PROFILE_W, columnRight = columnLeft + profileColumnW(state);
    for (const [y, placement] of [[700, 'up'], [200, 'down'], [440, 'up']] as const) {
      const { rect, frame } = boxAt(state, y, placement);
      assert.equal(frame.x, columnLeft, 'pointing at the profile column');
      const right = rect.x + rect.w;
      assert.ok(right <= columnLeft - 2, `never over the profile column, its band or the price axis (right edge ${right})`);
      assert.ok(right >= columnLeft - 14 - 2, `right beside the column hovered (right edge ${right}, column at ${columnLeft})`);
      assert.ok(right > PW, 'over the liquidation column, not left of it at the map\'s edge');
      assert.ok(rect.x >= 0 && right < columnRight, 'inside the window');
    }
  } finally { setCompactGutters(false, 2000); }
});

test('over the liquidation column the box keeps below that column\'s heading, whose button and History link lie over the canvas', () => {
  setCompactGutters(false, 1500);
  try {
    const state = stateWith({});
    for (const y of [4, 30, 60]) {
      const { rect } = boxAt(state, y, 'down');
      assert.ok(rect.y >= HEAD, `a pointer at ${y}: the box starts at ${rect.y}, below the heading`);
    }
    // A short map keeps the whole heading clear where the box fits under it: a split's heading is 97 px (the History link at 77-93 px), on a
    // 218 px map (Sol, review 2026-11-20: a cap at a third of the map put the box's first line under the link).
    for (const y of [4, 60, 150]) {
      const { rect } = boxAt(state, y, 'down', PW, 218, 97);
      assert.ok(rect.y >= 97 && rect.y + rect.h <= 218, `a pointer at ${y} on a 218 px map: the box spans ${rect.y}-${rect.y + rect.h}`);
    }
    // Too short for that: the box keeps inside the plot, from its top as before, and never runs under the time axis (a 140 px map pane
    // leaves a 118 px plot; the box with its "outside the data" line is 88 px tall).
    const clipped = mirrorLines(mirrorStats(58_979.9, 46_879.9, 152.8e6, 412e6, true)!);
    for (const y of [4, 60, 110]) {
      const { rect, frame } = boxAt(state, y, 'down', PW, 118, 97, clipped);
      assert.equal(frame.bounds.y0, 0);
      assert.ok(rect.y >= 2 && rect.y + rect.h <= 118 - 2, `a pointer at ${y} on a 118 px map: the box spans ${rect.y}-${rect.y + rect.h}`);
    }
  } finally { setCompactGutters(false, 2000); }
});

test('beside a split liquidation column (Plus) the box still stands against the profile column', () => {
  withPlus(() => {
    setCompactGutters(false, 1500);
    try {
      const state = stateWith({ split: 'kinds' });
      assert.equal(liqSplitDrawn(state), true, 'the column is drawn split here');
      const { rect, frame } = boxAt(state, 700, 'up');
      assert.equal(frame.x, PW + SPLIT_COLUMN_W);
      const right = rect.x + rect.w;
      assert.ok(right <= frame.x - 2 && right >= frame.x - 16, `right beside the profile column (right edge ${right}, column at ${frame.x})`);
    } finally { setCompactGutters(false, 2000); }
  });
});

test('a compact map\'s one strip, the book\'s: the box is inside the map, beside the strip, as with no liquidation column', () => {
  setCompactGutters(true, 390);
  try {
    const state = stateWith({});
    assert.equal(profileColumnW(state), PROFILE_STRIP_W);
    const pw = 390 - 58 - PROFILE_STRIP_W;
    const { rect, frame } = boxAt(state, 500, 'up', pw);
    assert.deepEqual(frame, { x: pw, bounds: { x0: 0, y0: 0, x1: pw, y1: PH } }, 'no heading on the strip; no column between it and the map');
    const right = rect.x + rect.w;
    assert.equal(right, pw - 14, 'the usual gap from the strip\'s side');
    assert.ok(rect.x >= 0);
  } finally { setCompactGutters(false, 2000); }
});

test('with no liquidation column the box is where it always was: against the map\'s edge, beside the profile column', () => {
  setCompactGutters(false, 1500);
  try {
    const state = stateWith({ column: false });
    const { rect, frame } = boxAt(state, 700, 'up');
    assert.deepEqual(frame, { x: PW, bounds: { x0: 0, y0: 0, x1: PW, y1: PH } }, 'the frame the map always gave it');
    assert.equal(rect.x + rect.w, PW - 14, 'the usual gap from the pointer\'s side');
    assert.equal(rect.y + rect.h, 700 - 14);
    assert.ok(rect.h > INFO.pad);
  } finally { setCompactGutters(false, 2000); }
});

test('a card over the plot\'s right end starts under the corner tools, and under the legend where the plot cannot hold both side by side', () => {
  const legend = { right: 340, bottom: 84 };
  assert.equal(cardsTop(38, legend, 700, 900), 38, 'a wide plot: the legend stands beside the card');
  assert.equal(cardsTop(38, legend, 410, 900), 88, 'a narrow one: the legend\'s keys lay over the card\'s second and third lines');
  assert.equal(cardsTop(0, { right: 200, bottom: 24 }, 300, 900), 28, 'no tools on a phone, its legend still');
  assert.equal(cardsTop(38, { right: 200, bottom: 20 }, 300, 900), 38, 'a legend that ends above the tools\' foot adds nothing');
  assert.equal(cardsTop(38, { right: 340, bottom: 400 }, 410, 300), 100, 'a tall legend takes a third of the plot at most');
  // A box against a wide liquidation column or a split's right sub-column reaches over the map too: the lower of the column's heading and that.
  setCompactGutters(false, 1500);
  try {
    const state = stateWith({});
    assert.equal(profileBoxFrame(state, 300, 900, 75, 120, 88).bounds.y0, 88);
    assert.equal(profileBoxFrame(state, 700, 900, 111, 120, 38).bounds.y0, 111, 'a wide plot: under the heading, as ever');
    assert.equal(liqSubBoxFrame(1, 400, 300, 900, 87, 120, 100).bounds.y0, 100);
    assert.equal(liqSubBoxFrame(1, 800, 700, 900, 123, 120, 38).bounds.y0, 123);
    assert.equal(liqSubBoxFrame(0, 300, 300, 900, 87, 120, 60).bounds.y0, 60, 'the left one stands over the map: its column\'s heading is not its own');
  } finally { setCompactGutters(false, 2000); }
  // One rule for every column's card, the seam's included, and the tools counted wherever they are on the map (a narrow desktop map has them).
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /#toolsFoot\(\): number \{ return cardsTop\(this\.#toolsLive \? firstLine\(document\.documentElement\.dataset\.frame\) : 0, this\.#legendBox, this\.plotW, this\.plotH\); \}/);
  assert.match(heat, /const bounds = \{ x0: 0, y0: Math\.min\(this\.#toolsFoot\(\), ph \/ 3\),/);
});

test('the map draws the profile column\'s box in that frame', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  const start = heat.indexOf('  #paintProfile(ctx'), end = heat.indexOf('\n  }\n', start);
  assert.ok(start > 0 && end > start);
  const body = heat.slice(start, end);
  assert.match(body, /const frame = mirrorFrame\(ctx, box\.lines, h => profileBoxFrame\(state, pw, ph, this\.#liqHeadH, h, this\.#toolsFoot\(\)\)\);/);
  assert.match(body, /this\.#columnBoxes\.push\(c => \{ paintMirrorBox\(c, box\.lines, frame\.x, box\.y, frame\.bounds,/, 'drawn last, on the pointer\'s layer');
});

test('on a phone\'s map a long verdict wraps to the room there: the box stays on the map, as tall as the frame measured it (review 2026-11-21)', () => {
  // A 320 px phone: the map less the axis and the book's strip, 246 px. The German verdict at six pixels a character is 318 px, wider than the map.
  setCompactGutters(true, 320);
  try {
    const state = stateWith({});
    const pw = 320 - 58 - PROFILE_STRIP_W;
    const german: MirrorLine = { text: 'Innerhalb ≈±12.1%: Longs 5.00× so groß wie die Shorts', bold: true, rule: true, wrap: true };
    const shown: MirrorLine[] = [{ text: 'Bids 58,400–58,450', bold: true }, { label: 'At this level', text: '$27.3M' }, german, depthBandVerdict(152.8e6, 412e6, '20.5%')];
    const { rect, frame } = boxAt(state, 500, 'up', pw, PH, HEAD, shown);
    assert.ok(rect.x >= frame.bounds.x0 + 2 && rect.x + rect.w <= frame.bounds.x1 - 2, `on the map: ${rect.x}-${rect.x + rect.w} of ${frame.bounds.x1}`);
    assert.equal(rect.h, measureInfoBox(ctx, shown, wrapWithin(frame.bounds.x0, frame.bounds.x1)).h, 'drawn as tall as measured');
    assert.equal(rect.h, measureInfoBox(ctx, shown, 1e9).h + INFO.lineH, 'the German sentence took two rows');
  } finally { setCompactGutters(false, 2000); }
});

test('a wrapped line runs to the room less the box\'s padding and margins, no wider than the usual 250 px and no narrower than 120', () => {
  assert.equal(wrapWithin(0, 230), 230 - 2 * INFO.pad - 4);
  assert.equal(wrapWithin(50, 280), 210);
  assert.equal(wrapWithin(0, 1000), INFO.wrapAt, 'a desktop\'s map: where its boxes always wrapped');
  assert.equal(wrapWithin(0, 100), 120, 'a sliver: still a readable width');
});

test('a stretch is selected from the first bar drawn under the book column\'s heading, on a very narrow map too', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /key: 'book', x0: pw \+ liqW, x1: pw \+ liqW \+ bookW, top: this\.#profileHeadH\(false\), solo: true/, 'the heading as drawn: 28 px in the compact size');
});
