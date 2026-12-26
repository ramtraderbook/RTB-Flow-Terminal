import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CROSS, loneMark } from '../src/app/ui/lone.ts';
import { ENTRIES } from '../src/app/draw/kit/all.ts';

// What a button shows stands in the middle of the button. A small box laid in the middle does not: at 125 or 150 % the browser moves its edges and
// the button's to whole screen pixels one by one, and the cross of a panel sat a pixel high (src/app/lone-marks.css has the whole of it). Such marks
// were reported from 2026-10-05 on and mended one button at a time, in seven ways. There is one way now, and these tests keep it the only one;
// `npm run buttons:check` measures the page itself.
const app = path.join(process.cwd(), 'src', 'app');
const files = (dir: string, end: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name), end) : e.name.endsWith(end) ? [path.join(dir, e.name)] : []);
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, ''), name = (f: string): string => path.relative(app, f).replaceAll('\\', '/');
const marks = fs.readFileSync(path.join(app, 'lone-marks.css'), 'utf8').replaceAll('\r\n', '\n');
const sheets = files(app, '.css').filter(f => !f.endsWith('lone-marks.css')).map(f => ({ file: name(f), css: bare(fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n')) }));
const defined = new Map([...marks.matchAll(/^ {2}--lone-([\w-]+): url\("data:image\/svg\+xml,([^"]*)"\);$/gm)].map(m => [m[1]!, decodeURIComponent(m[2]!)]));

/** Every rule of a stylesheet that holds declarations: its selector and them. */
function rules(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [], open: number[] = []; let from = 0, quote = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!;
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === '\'') quote = c;
    else if (c === '{') { open.push(from, i); from = i + 1; }
    else if (c === '}') { const at = open.pop()!, start = open.pop()!; out.push({ selector: css.slice(start, at).trim().replace(/\s+/g, ' '), body: css.slice(at + 1, i) }); from = i + 1; }
    else if (c === ';') from = open.length && css.slice(open.at(-1)! + 1, i).includes('{') ? i + 1 : from;
  }
  return out.filter(r => !r.body.replace(/"[^"]*"/g, '').includes('{'));
}

test('the buttons that show only a drawing are named the same in both halves of their rule', () => {
  const lists = [...marks.matchAll(/^:where\(\n([\s\S]*?)\n\)([^{\n]*)\{/gm)].map(m => ({ names: m[1]!, of: m[2]!.trim() }));
  assert.deepEqual(lists.map(l => l.of), ['', '::before', '::before'], 'the button, its mark, and the marks beside words');
  assert.equal(lists[0]!.names, lists[1]!.names, 'a button in one list and not in the other has a mark placed by nothing');
});

test('every drawing named is there, and none is there for nothing', () => {
  const named = new Set([...sheets.map(s => s.css), marks, ...files(app, '.ts').map(f => fs.readFileSync(f, 'utf8'))].flatMap(t => [...t.matchAll(/var\(--lone-([\w-]+)\)/g)].map(m => m[1]!)));
  assert.ok(defined.size > 80, 'the drawings are read');
  assert.deepEqual([...named].filter(n => !defined.has(n)), [], 'named and not drawn: the button would show nothing');
  assert.deepEqual([...defined.keys()].filter(n => !named.has(n)), [], 'drawn and not named');
});

/** Classic 95's minimise mark is no drawing in the middle: it stands low in its button, as it did on that desktop. */
const LOW = new Set(['bv-minimize', 'bv-minimize-2x']);
test('a drawing is as large as its button: no size of its own outside, its middle at the middle', () => {
  const middle = /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'><svg x='50%' y='50%' overflow='visible'>.+<\/svg><\/svg>$/, share = /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'><svg x='([\d.]+)%' y='\1%' width='([\d.]+)%' height='\2%' viewBox='[^']+' [^>]*>.+<\/svg><\/svg>$/;
  for (const [key, svg] of defined) if (!LOW.has(key)) { const part = share.exec(svg); assert.ok(middle.test(svg) || (part && Number(part[1]) * 2 + Number(part[2]) === 100), `--lone-${key}: ${svg.slice(0, 160)}`); }
});

/** Shapes that are no button's mark, and marks that need another way: a piece of the rule's selector, and why. Do not add a button here. */
const APART: readonly (readonly [selector: string, why: string])[] = [
  ['.toolbar.collapsed > .bar-expand::', 'Classic 95\'s folded bar: a picture of whole pixels at the end of a strip, moved by one when it is pressed'],
  ['.waves-ico i', 'two waves that run sideways, one before the other'],
  ['.chip-mark, .notice-mark', 'the sign before a line of text'], ['.key-mark', 'the sign before a line of text'], ['.pt-mark', 'the sign before a line of text'], ['.pp-mark', 'the sign before a line of text'], ['.px-check', 'the sign before a line of text'],
  ['.ph-up', 'an arrow in a line of words under a name'], ['.mc-course-grip::after', 'the grip on the course\'s edge'], ['.mc-tour-ask >', 'the point of a card\'s side'], ['.mc-tour-take:not(.under)::after', 'the point of a card\'s side'], ['.gf-bar', 'a bar of a chart that ends in a point'],
];
/** The rules of a stylesheet that lay a drawn mark in another way than as a picture as high as its button; `apart` is told of the ones left out. */
function byHand(css: string, apart: (piece: string) => void = () => {}): string[] {
  return rules(css).filter(({ selector, body }) => {
    const text = body.replace(/"[^"]*"/g, '""').replace(/\s+/g, ' '), shapes = [...text.matchAll(/(?<![-\w])(?:mask|mask-image|clip-path): ([^;]+)/g)].map(m => m[1]!.trim()).filter(v => !/^(?:none|inset|(?:repeating-)?(?:linear|radial)-gradient)/.test(v));
    // A triangle made of borders, a corner turned by an eighth, a sign that is typed.
    const clear = [...text.matchAll(/(?<![-\w])border(-\w+)?: [\d.]+px solid transparent/g)], made = clear.length > 1 || (clear.length === 1 && !clear[0]![1] && /(?<![-\w])width: 0;/.test(text)) || /rotate\(-?(?:45|135|225|315)deg\)/.test(text) || /(?<![-\w])content: (["'])[^"']*\p{S}[^"']*\1/u.test(body);
    if (!shapes.length && !made) return false; const left = APART.find(([piece]) => selector.includes(piece)); if (left) { apart(left[0]); return false; }
    // A play mark cut out of a box as high as its button; a drawing as large as its box; another one named for a state.
    const drawn = shapes.every(v => /^polygon\(0 calc\(50% - ([\d.]+)px\), 100% 50%, 0 calc\(50% \+ \1px\)\)$/.test(v) || /^var\(--lone[\w-]*\)(?: center \/ 100% 100% no-repeat)?$/.test(v)), state = !/(?<![-\w])(?:mask|clip-path):/.test(text);
    const high = state || /align-self: stretch|inset: 0|top: 0; bottom: 0|(?<![-\w])height: 100%/.test(text), small = (/(?<![-\w])height: [\d.]+px/.test(text) && /(?<![-\w])width: [\d.]+px/.test(text)) || /(?<![-\w])(?:top|left|right|bottom): (?:calc\()?50%|translate/.test(text);
    return made || !drawn || !high || small;
  }).map(r => r.selector);
}
test('every mark beside words is as high as its button (over them as wide), and no stylesheet lays one by hand', () => {
  const left = new Set<string>(), wrong = sheets.flatMap(({ file, css }) => byHand(css, piece => { left.add(piece); }).map(selector => `${file} ${selector.slice(0, 160)}`));
  assert.deepEqual(wrong, [], 'draw it from lone-marks.css, whose head says how'); assert.deepEqual(APART.map(([piece]) => piece).filter(piece => !left.has(piece)), [], 'gone: take it off the list');
});
test('the ways it was done before are all found', () => {
  const ways = { half: 'position: absolute; top: 50%; left: 50%; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; mask: var(--lone-cross-9) center / 100% 100% no-repeat', moved: 'position: absolute; inset: 0; transform: translate(-50%, -50%); mask: var(--lone-cross-9) center / 100% 100% no-repeat',
    small: 'width: 11px; height: 11px; align-self: stretch; mask: var(--lone-eye-11) center / 100% 100% no-repeat', middle: 'width: 11px; align-self: center; mask: var(--lone-eye-11) center / 100% 100% no-repeat', own: 'align-self: stretch; mask: url("data:image/svg+xml,x") center / 100% 100% no-repeat',
    corner: 'align-self: stretch; mask: var(--lone-eye-11) 0 0 / 100% 100% no-repeat', fitted: 'align-self: stretch; mask: var(--lone-eye-11) center / contain no-repeat', borders: 'width: 0; height: 0; border: 4px solid transparent; border-top-color: currentColor', wedge: 'border-left: 8px solid currentColor; border-top: 5px solid transparent; border-bottom: 5px solid transparent',
    turned: 'width: 6px; height: 6px; border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(45deg)', typed: 'content: "↺"', cut: 'align-self: stretch; clip-path: polygon(0 0, 100% 50%, 0 100%)' };
  assert.deepEqual(byHand(Object.entries(ways).map(([way, body]) => `.${way}::before { content: ""; ${body}; }`).join('\n')), Object.keys(ways).map(way => `.${way}::before`));
  assert.deepEqual(byHand('.a::before { align-self: stretch; width: 9px; mask: var(--lone-eye-9) center / 100% 100% no-repeat; } .b.on::before { mask-image: var(--lone-eye-off-9); } .over { align-self: stretch; height: 9px; mask: var(--lone-eye-9) center / 100% 100% no-repeat; } .c::before { content: " · "; } .d { border-left: 3px solid transparent; } .c { mask: linear-gradient(black, transparent); clip-path: inset(0 1px); }'), []);
});
test('no button types its mark', () => {
  // A letter stands where its font puts it: the crosses in the rows of a list were typed, 1.5 pixels low. (A help key keeps its "?", unseen, for the line it stands on.)
  const typed = files(app, '.ts').flatMap(f => [...fs.readFileSync(f, 'utf8').matchAll(/el\('button', \{[^{}]*textContent: '([^']*)'/g)].filter(m => !/[\p{L}\p{N}?]/u.test(m[1]!)).map(m => `${name(f)}: ${m[1]!}`));
  assert.deepEqual(typed, [], 'draw it: `lone()` (ui/lone.ts), or a class named in lone-marks.css');
});

test('a mark made in code is the same picture: as large as its button, its drawing at the middle, each made once', () => {
  const one = loneMark(CROSS, 16, 1.7), svg = decodeURIComponent(/^url\("data:image\/svg\+xml,([^"]*)"\)$/.exec(one)![1]!);
  assert.ok(svg.startsWith('<svg xmlns=\'http://www.w3.org/2000/svg\'><svg x=\'50%\' y=\'50%\' overflow=\'visible\'><svg x=\'-8\' y=\'-8\' width=\'16\' height=\'16\' viewBox=\'0 0 24 24\''), svg);
  assert.ok(svg.includes('stroke-width=\'1.7\'') && svg.includes('d=\'M6 6l12 12M18 6L6 18\''));
  assert.equal(loneMark(CROSS, 16, 1.7), one); assert.notEqual(loneMark(CROSS, 13, 1.7), one);
  assert.ok(decodeURIComponent(loneMark('<path fill="currentColor" d="M0 0h24"/>', 12, 1).slice(24, -2)).includes('fill=\'black\''), 'a mask has no colour to take');
});

type Box = [left: number, top: number, right: number, bottom: number];
/** The box of what a drawing of paths, circles and rectangles puts on the screen, its lines' width aside: a dashed line may end in a gap. */
function boxOf(paths: string): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity], add = (x: number, y: number): void => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
  const attr = (tag: string, key: string): number => Number(new RegExp(` ${key}="([^"]*)"`).exec(tag)?.[1] ?? 0);
  for (const [tag, kind] of paths.matchAll(/<(\w+)[^>]*>/g)) {
    if (kind === 'circle') { const [x, y, r] = [attr(tag, 'cx'), attr(tag, 'cy'), attr(tag, 'r')]; add(x - r, y - r); add(x + r, y + r); }
    else if (kind === 'rect') { const [x, y] = [attr(tag, 'x'), attr(tag, 'y')]; add(x, y); add(x + attr(tag, 'width'), y + attr(tag, 'height')); }
    else if (kind === 'path') {
      const dash = / stroke-dasharray="([\d.]+)[ ,]+([\d.]+)"/.exec(tag);
      for (const line of walk(/ d="([^"]*)"/.exec(tag)![1]!)) { let gone = 0, [px, py] = line[0]!; for (const [x, y] of line) { gone += Math.hypot(x - px, y - py); px = x; py = y; if (!dash || (gone - 1e-6) % (Number(dash[1]) + Number(dash[2])) <= Number(dash[1])) add(x, y); } }
    }
  }
  return box;
}
const TAKES: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, A: 7, Z: 0 };
/** Each stroke of a path as the points it passes through, no more than a tenth of a unit apart on its straight parts. */
function walk(d: string): [number, number][][] {
  const strokes: [number, number][][] = []; let out: [number, number][] = [], x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = '';
  const line = (tx: number, ty: number): void => { const n = Math.max(1, Math.ceil(Math.hypot(tx - x, ty - y) * 10)); for (let i = 1; i <= n; i++) out.push([x + (tx - x) * i / n, y + (ty - y) * i / n]); x = tx; y = ty; };
  const curve = (p: number[]): void => { const from = [x, y]; for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t, on = (k: number): number => p.length === 6 ? u ** 3 * from[k]! + 3 * u * u * t * p[k]! + 3 * u * t * t * p[2 + k]! + t ** 3 * p[4 + k]! : u * u * from[k]! + 2 * u * t * p[k]! + t * t * p[2 + k]!; out.push([on(0), on(1)]); } x = p.at(-2)!; y = p.at(-1)!; };
  const arc = (rx: number, ry: number, large: boolean, sweep: boolean, tx: number, ty: number): void => {
    const px = (x - tx) / 2, py = (y - ty) / 2, grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2)); rx *= grow; ry *= grow;
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px))), mx = k * rx * py / ry + (x + tx) / 2, my = -k * ry * px / rx + (y + ty) / 2;
    const a = Math.atan2((y - my) / ry, (x - mx) / rx); let turn = Math.atan2((ty - my) / ry, (tx - mx) / rx) - a; if (sweep && turn < 0) turn += 2 * Math.PI; if (!sweep && turn > 0) turn -= 2 * Math.PI;
    for (let i = 1; i <= 24; i++) out.push([mx + rx * Math.cos(a + turn * i / 24), my + ry * Math.sin(a + turn * i / 24)]); x = tx; y = ty;
  };
  for (const [, letter, body] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const up = letter!.toUpperCase(), take = TAKES[up]!, near = letter !== up, n: number[] = []; assert.ok(take !== undefined, `${letter} in ${d}`);
    // An arc's two flags may stand against the number after them.
    for (let rest = body!.trim(); rest;) { const flag = up === 'A' && (n.length % 7 === 3 || n.length % 7 === 4), m = (flag ? /^[\s,]*([01])/ : /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+))/).exec(rest); assert.ok(m, `${rest} in ${d}`); n.push(Number(m[1])); rest = rest.slice(m[0].length).trim(); }
    if (up === 'Z') { line(sx, sy); last = up; continue; }
    assert.ok(n.length && n.length % take === 0, `${letter}${body} in ${d}`);
    for (let i = 0; i < n.length; i += take) {
      const p = n.slice(i, i + take), ox = near ? x : 0, oy = near ? y : 0;
      if (up === 'H') line(ox + p[0]!, y); else if (up === 'V') line(x, oy + p[0]!);
      else if (up === 'A') arc(p[0]!, p[1]!, p[3] === 1, p[4] === 1, ox + p[5]!, oy + p[6]!);
      else if (up === 'M' && i === 0) { x = sx = ox + p[0]!; y = sy = oy + p[1]!; strokes.push(out = [[x, y]]); }
      else if (up === 'M' || up === 'L') line(ox + p[0]!, oy + p[1]!);
      else { const q = p.map((v, k) => v + (k % 2 ? oy : ox)), smooth = (kinds: string): number[] => kinds.includes(last) ? [2 * x - cx, 2 * y - cy] : [x, y], all = up === 'S' ? [...smooth('CS'), ...q] : up === 'T' ? [...smooth('QT'), ...q] : q; cx = all.at(-4)!; cy = all.at(-3)!; curve(all); }
      last = up;
    }
  }
  return strokes;
}

test('the box of a path is read right', () => {
  assert.deepEqual(boxOf('<path d="M4 6h16M4 19h16"/>'), [4, 6, 20, 19]); assert.deepEqual(boxOf('<circle cx="12" cy="10" r="3"/><rect x="2" y="4" width="5" height="16"/>'), [2, 4, 15, 20]);
  assert.deepEqual(boxOf('<path d="M4 12a8 8 0 1116 0"/>').map(v => Math.round(v * 10) / 10), [4, 4, 20, 12], 'flags against their number, and the round top of an arc');
  assert.deepEqual(boxOf('<path d="M0 0c0 8 12 8 12 0"/>').map(v => Math.round(v * 10) / 10), [0, 0, 12, 6]);
  assert.deepEqual(boxOf('<path d="M4 4v16" stroke-dasharray="2 2"/>').map(v => Math.round(v * 10) / 10), [4, 4, 4, 18], 'the last two units are a gap');
});

test('every drawing made in code is in the middle of its own field of 24', () => {
  /** Not by their box: a triangle's weight is left of its middle, and the magnet stands over a letter. */
  const BY_EYE = new Set(['<path fill="currentColor" stroke="none" d="M8 4.6l11 7.4-11 7.4z"/>']), MAGNET = /const GLYPHS[\s\S]*?\n {2}magnet: '([^']*)'/.exec(fs.readFileSync(path.join(app, 'draw/bar.ts'), 'utf8'))![1]!; BY_EYE.add(MAGNET);
  const strings = ['draw/bar.ts', 'draw/kit/all.ts', ...files(path.join(app, 'draw/kit/tools'), '.ts').map(name), 'chart-type.ts', 'screenshot/editor.ts', 'macro/draw.ts', 'macro/draw-card.ts', 'macro/draw-fly.ts', 'macro/tour/strip.ts', 'macro/course/controls.ts', 'dock.ts', 'ui/lone.ts']
    .flatMap(f => [...fs.readFileSync(path.join(app, f), 'utf8').matchAll(/'(<(?:path|circle|rect)[^'\n]*>)'/g)].map(m => ({ from: f, paths: m[1]! })));
  const all = [...strings, ...ENTRIES.map(e => ({ from: `the tool ${e.id}`, paths: e.glyph }))], off: string[] = []; assert.ok(all.length > 160, `${all.length} drawings read`);
  for (const { from, paths } of all) {
    if (BY_EYE.has(paths)) continue; const [l, t, r, b] = boxOf(paths), dx = (l + r) / 2 - 12, dy = (t + b) / 2 - 12;
    // The dock's drawings stand on one line over their words.
    if (Math.abs(dx) > .35 || (from !== 'dock.ts' && Math.abs(dy) > .35)) off.push(`${from}: ${dx.toFixed(2)} right, ${dy.toFixed(2)} down: ${paths.slice(0, 90)}`);
  }
  assert.deepEqual(off, []);
});
