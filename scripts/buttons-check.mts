// Is what a button shows in the middle of the button? The built page is opened in Chrome at a real 150 % (a phone at 300 %) and taken through its
// panels, and every button on the way that shows a drawing is looked at: how the drawing is laid, and by its pixels where it is.
//
//   npm run buttons:check                          the page in dist/ (build it first)
//   npm run buttons:check -- <folder or address> [--scale 1.25] [--design retro95] [--theme light] [--only Macro] [--at-once 4]
//
// src/app/lone-marks.css has the reason and the one way to draw such a mark. A button fails where its drawing is laid in another way (an <svg> in it,
// a typed ×, a mask placed by hand), where it shows none, and where the drawing is off, measured twice. .github/workflows/pages.yml asks this of every
// push to master before it publishes; the daily run and a run by hand are not held up. What cannot be judged (no Chrome, a place that does not open)
// is said, and passes. The page is offline here: what comes with the markets' data is not seen, and tests/app-lone-marks.test.mts reads the stylesheets.
import { fork, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { DESIGN_IDS } from '../src/app/look.ts';

/** Screen pixels a drawing may be off the middle of its button: one laid by hand is off by a half or more wherever it is off at all. Beside words twice that: their line stands on whole pixels too. At 100 % a half, since a faint last row of a drawing is not counted. */
const near = (alone: boolean, scale: number): number => Math.max(scale < 1.25 ? .5 : .4, scale / 4) * (alone ? 1 : 2);
/** The same for a drawing made of whole screen pixels, as Classic 95's are. Its "?" is nine of them wide where Chrome has no graphics card, as on GitHub's machine, and nine in a key of 24 stand half a pixel to one side, no nearer; with a card it is an even number. */
const WHOLE = .51;

/** On GitHub's machine four browsers at once, and after so many seconds no further visit starts: a slow one says what it left out, and passes. Here one at a time (`--at-once` says otherwise) and to the end, about six minutes: somebody works at this computer. */
const LONG = process.env.CI ? 240 : Infinity, AT_ONCE = process.env.CI ? 4 : 1;

/** Buttons not judged in full, and why: `none` of it, or only the drawing's `height`. A new one belongs in lone-marks.css, not here. */
const KEPT: readonly { readonly button: string; readonly asks: 'none' | 'height'; readonly why: string }[] = [
  { button: '.fps-meter, .mc-lamps, .mc-inst, .led-btn:is(.mc-all, .mc-compass, .mc-horizon)', asks: 'none', why: 'a graph, or a meter with a face of its own' },
  { button: '.install-bar', asks: 'none', why: 'an arrow made of lamps' },
  { button: '.bar-grip, .grip', asks: 'none', why: 'a hold: laid over a key of the bar, or a field of dots' },
  { button: '.ar-stripe', asks: 'none', why: 'a picture that is drawn anew as the day goes on' },
  { button: '.lv-cell', asks: 'none', why: 'a box to tick: the tick fills the box, and the key round it has no edge' },
  { button: ':root[data-frame="bevel"] :is(.bar-collapse, .bar-expand)', asks: 'none', why: 'Classic 95\'s minimize and restore keys: their signs lie low and a little high, as that desktop had them' },
  { button: '.map-select, .map-draw, .map-draw-phone, .mc-pen', asks: 'height', why: 'a lamp stands before the drawing' },
  { button: '.waves-btn', asks: 'height', why: 'two waves that run sideways' },
  { button: '.bar-expand', asks: 'height', why: 'a strip as wide as the bar, its arrow at the end where the one that folds it is' },
  { button: '.dock-tile', asks: 'none', why: 'the dock\'s drawings stand on one line, as they do over its words' },
  { button: '.fig-play, .replay-play', asks: 'height', why: 'a triangle stands by its weight, right of the middle of its box' },
];

interface Place { readonly name: string; readonly go?: string; readonly wait?: number; /** Then every button in here is pressed, one after the other. */ readonly press?: string }
/** Screens held in the hand: their size in CSS pixels, and their scale. */
const HELD = { phone: [412, 880, 3], sideways: [880, 412, 3], tablet: [1180, 820, 1.5] } as const;
/** `plants`: first tries itself on buttons known to be right and wrong. */
interface Visit { readonly name: string; readonly held?: keyof typeof HELD; /** Of the window, in CSS pixels: 1,716, a wide screen at 150 %, if not said. */ readonly width?: number; /** With a pass of every plan. */ readonly member?: boolean; readonly plants?: boolean; readonly places: readonly Place[] }
/** What is pressed on a page: not the choice of a coin or a time frame, which opens nothing, and of a row of instruments one stands for all. */
const show = (panes: string): string => `check.show({ ${panes} })`, ALL = ':is(button, [role="button"], summary):not(.seg:not(.map-layer, .cvd-views) > button:not(.chart-type), .mc-inst ~ .mc-inst)', macro = { go: `void views.go('macro')`, wait: 3500 };
/** The longest and the most seen first: a slow machine leaves out the last. */
const VISITS: readonly Visit[] = [
  { name: 'every design', places: DESIGN_IDS.map(id => ({ name: id, go: `check.wear('${id}'); ${show('footprint: false, stats: true, script: true, cvd: true, book: true')}`, wait: 500 })) },
  { name: 'the map', plants: true, places: [{ name: 'the page', press: ALL }] },
  { name: 'a phone', held: 'phone', places: [
    { name: 'the page', press: ALL },
    ...[1, 2, 3, 4].map(i => ({ name: `tab ${i + 1}`, go: `check.press('.dock-tab', ${i})`, wait: 700, press: '.dock button, .pane-head button' })),
  ] },
  { name: 'its panels', places: [
    { name: 'footprint, Bar stats, scripts', go: show('footprint: true, stats: true, script: true, cvd: true, book: true'), wait: 900, press: '.pane-head button, .stats-gear, .cvd-gear' },
    { name: 'depth, open interest, delta', go: show('footprint: false, depth: true, oi: true, delta: true, stats: false, script: false'), wait: 900, press: '.pane-head button' },
    { name: 'long/short, funding, large trades', go: show('depth: false, oi: false, delta: false, ls: true, funding: true, lt: true'), wait: 900, press: '.pane-head button' },
    { name: 'sizes', go: show('ls: false, funding: false, lt: false, sizes: true, stats: true'), wait: 900, press: '.pane-head button' },
  ] },
  { name: 'a member\'s page', member: true, places: [{ name: 'the page', press: ALL }] },
  { name: 'its tools', places: [
    { name: 'the drawing tools', go: `check.press('.map-draw')`, wait: 500, press: '.draw-rail button' },
    { name: 'the replay', go: `check.press('.map-goto'); await wait(300); check.press(/Replay/)`, wait: 900 },
    { name: 'an anchored VWAP', go: `store.set({ vwap: { ...store.state.vwap, on: true, anchors: { BTC: [{ id: 'a1', at: Date.now() - 36e5, slot: 0, color: '#ff8800' }] } } }); check.press(/^Settings: VWAP/)` },
    { name: 'a Volume profile of sessions', go: `store.set({ traded: { ...store.state.traded, lines: ['sessions'], profiles: 'sessions' } }); check.press(/^Settings: Volume profile/)` },
    { name: 'a saved look', go: `store.set({ layer: 'liquidation' }); await wait(300); check.press(/^Settings: Heatmap/); await wait(300); check.press('.liq-add'); await wait(150); check.press('.liq-save .primary')` },
    { name: 'a script', go: `check.press(/^Settings: Scripts/); await wait(600); check.press(/^Add|Use this|Add to/i)`, wait: 700 },
    { name: 'its text', go: `check.press(/^Settings: Scripts/); await wait(600); check.press(/^Edit|Open/i)`, wait: 600 },
    { name: 'the bar being arranged', go: `document.querySelector('.toolbar').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 700, clientY: 20 })); await wait(400); check.press(/Arrange|Edit|Customi[sz]e/i)`, wait: 800 },
    { name: 'the screenshot tool', go: `check.press('.icon-btn[data-shortcut="screenshot"]'); await wait(2500); check.drag('.shot-stage')`, wait: 500 },
    { name: 'the Guide', go: `check.press(/^Guide/); await wait(1200); check.press('.guide-hit, .guide-link', 3); await wait(500); check.press('.guide-hit, .guide-link', 8); await wait(500); check.press('.guide-hit, .guide-link', 14)`, wait: 600 },
  ] },
  { name: 'Macro', places: [{ name: 'the chart', ...macro, press: `${ALL}:not(.mc-rail *)` }] },
  { name: 'the tools of Macro', places: [
    { name: 'the chart', ...macro, press: '.mc-rail button' },
    { name: 'the Compass and the Horizon', go: `views.page.compass.set({ on: true }); views.page.horizon.show()`, wait: 1200 },
    { name: 'the tour', go: `void views.page.tour.take()`, wait: 2400 },
    { name: 'the course', go: `void views.page.course.take()`, wait: 2400 },
    { name: 'a question of the course', go: `void views.page.course.take(); await wait(2400); check.press('.mc-course-go'); await wait(900); check.press('.mc-course-choice'); await wait(200); check.press('.mc-course-go')`, wait: 900 },
  ] },
  { name: 'a phone with Macro', held: 'phone', places: [
    { name: 'the chart', ...macro, press: `${ALL}:not(.mc-pen)` },
    { name: 'the drawing tools', go: `check.press('.mc-pen')`, wait: 600, press: '.mc-rail button' },
  ] },
  { name: 'the phone\'s other panes', held: 'phone', places: [
    ...[0, 1, 2, 3, 4, 5].map(i => ({ name: `pane ${i + 1} of its tray`, go: `check.press('.dock-tab', 4); await wait(400); check.press('.dock-tile', ${i})`, wait: 700, press: '.pane-head button' })),
  ] },
  { name: 'a small window', width: 1280, places: [{ name: 'the page', press: '.deck-collapse-btn' }] },
  { name: 'a tablet', held: 'tablet', places: [{ name: 'the page', press: '.more-btn, .flip-btn, .pane-head button' }] },
  { name: 'a phone held sideways', held: 'sideways', places: [{ name: 'the page', press: '.more-btn, .dock-tab, .pane-head button' }] },
];

type Box = readonly [left: number, top: number, right: number, bottom: number];
type Off = readonly [right: number, down: number] | null;
/** What is asked of a drawing: its place both ways where it is all the button shows, up and `down` beside words, `across` over or under them. */
type Asks = 'both' | 'down' | 'across';
/** `aside`, `low`: how far right and down of its middle a button's own borders and padding put what it shows, in screen pixels: a heading with more room under it, a pressed key of Classic 95. `whole`: its drawing is made of whole screen pixels. */
interface Button { kind: string; name: string; box: Box; aside: number; low: number; asks: Asks; wrong: string; clear: boolean; whole: boolean }
interface Picture { w: number; h: number; n: number; px: Buffer }

/** Runs in the page once: `check`, which opens and leaves the places above, and says of every button on screen how its drawing is laid. */
function inPage(none: string, height: string): void {
  const win = window as unknown as { __hlm: { store: { state: Record<string, unknown>; set(patch: object): void } }; check: object; open: unknown }, { store } = win.__hlm, ALL_BUTTONS = 'button, [role="button"], summary', LETTER = /[\p{L}\p{N}]/u;
  const seen = (e: Element): boolean => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 2, label = (e: HTMLElement): string => `${e.className}|${e.ariaLabel ?? e.innerText.trim().slice(0, 60)}`;
  const all = (within: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(within)].filter(seen), frame = (): Promise<void> => new Promise(done => { requestAnimationFrame(() => done()); });
  const mask = (s: CSSStyleDeclaration): string => s.maskImage || s.getPropertyValue('-webkit-mask-image') || 'none', RULE = 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'%3E%3Csvg x=\'';
  const there = (s: CSSStyleDeclaration): boolean => s.content !== 'none' && s.content !== 'normal' && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
  /** What a stylesheet writes on it: the words themselves, or one of its attributes. */
  const typed = (e: Element, at: string): string => { const s = getComputedStyle(e, at), name = /^attr\(([\w-]+)\)$/.exec(s.content)?.[1]; return there(s) ? (name ? e.getAttribute(name) ?? '' : /^"(.+)"$/.exec(s.content)?.[1] ?? '').trim() : ''; };
  /** One of the shared drawings in a box without a width or a height, where nothing of it shows: laid for a row in an upright key, or where nothing stretches it. */
  const empty = (s: CSSStyleDeclaration): boolean => mask(s).startsWith(RULE) && !(parseFloat(s.width) >= 1 && parseFloat(s.height) >= 1);
  /** Turned by neither a quarter nor a half: a corner of two borders, a cross of two bars. */
  const askew = (s: CSSStyleDeclaration): boolean => { const [, a, b] = /^matrix\(([^,]+), ([^,]+)/.exec(s.transform) ?? []; return Math.abs(Number(a) * Number(b)) > .05; };
  /** A mask with a picture, a shape cut out, a triangle made of borders, or something askew. */
  const drawn = (s: CSSStyleDeclaration): boolean => askew(s) || mask(s).includes('url(') || (s.clipPath !== 'none' && !s.clipPath.startsWith('inset')) || (s.width === '0px' && s.height === '0px' && parseFloat(s.borderLeftWidth) + parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) > 4);
  const clear = (colour: string): boolean => /^rgba\(.*, 0\)$|\/ 0\)$/.test(colour), paints = (s: CSSStyleDeclaration): boolean => s.backgroundImage !== 'none' || !clear(s.backgroundColor) || (['Top', 'Right', 'Bottom', 'Left'] as const).some(side => parseFloat(s[`border${side}Width`]) > 0 && !clear(s[`border${side}Color`]));
  /** Whether a button without words or a drawing shows something all the same: a colour, a bar, a lamp. */
  const shows = (b: HTMLElement): boolean => !!(b.style.background || b.style.backgroundColor) || [b, ...b.querySelectorAll<HTMLElement>('*')].some(e => (e !== b && seen(e) && paints(getComputedStyle(e))) || ['::before', '::after'].some(at => { const p = getComputedStyle(e, at); return there(p) && paints(p); }));
  /** The room a button keeps at its left beyond that at its right, in CSS pixels, where what it shows is meant for the middle and nothing stands in that room. A lamp at the side does; in an upright button it stands over or under the words. */
  const pushed = (b: HTMLElement, css: CSSStyleDeclaration): number => {
    const px = (name: string): number => parseFloat(css.getPropertyValue(name)) || 0, more = px('padding-left') + px('border-left-width') - px('padding-right') - px('border-right-width'), flex = css.display.includes('flex'), upright = flex && css.flexDirection.startsWith('column');
    const middle = flex && !upright ? css.justifyContent : upright && !/normal|stretch/.test(css.alignItems) ? css.alignItems : css.display.includes('grid') ? css.justifyItems : css.textAlign; if (Math.abs(more) <= 2 || !/center|space-[ae]/.test(middle)) return 0;
    return !upright && [...['::before', '::after'].map(at => getComputedStyle(b, at)).filter(there), ...[...b.children].filter(seen).map(e => getComputedStyle(e))].some(s => s.position === 'absolute') ? 0 : more;
  };
  const look = (): Button[] => {
    const out: Button[] = [], its: { b: HTMLElement; r: DOMRect }[] = [], dpr = devicePixelRatio;
    for (const b of all(ALL_BUTTONS)) {
      delete b.dataset.marks; const r = b.getBoundingClientRect(), css = getComputedStyle(b), more = pushed(b, css); if ((b.matches(none) && !more) || r.width < 6 || r.height < 6) continue;
      const said = parseFloat(css.fontSize) > 0 ? b.innerText.trim() : '', words = LETTER.test(said) || !!b.querySelector('kbd') || ['::before', '::after'].some(at => LETTER.test(typed(b, at))), upright = css.display.includes('flex') && css.flexDirection.startsWith('column'), marks: string[] = [], hand: string[] = [], gone: string[] = []; let ruled = false, whole = false, asks: Asks = words && upright ? 'across' : words || b.matches(height) ? 'down' : 'both';
      // A drawing at the first of several lines is not meant to be in the middle of the button.
      if (!more && words && css.display.includes('flex') && /start|baseline/.test(css.alignItems)) continue;
      const px = (name: string): number => parseFloat(css.getPropertyValue(name)) || 0, apart = (one: string, other: string): number => px(`border-${one}-width`) - px(`border-${other}-width`) + (asks === 'both' ? 0 : px(`padding-${one}`) - px(`padding-${other}`));
      for (const at of ['before', 'after'] as const) {
        const p = getComputedStyle(b, `::${at}`); if (!there(p)) continue; if (empty(p)) { gone.push(`::${at}`); continue; } const sign = typed(b, `::${at}`);
        if (sign) { if (!LETTER.test(sign)) hand.push(`a typed ${sign}`); continue; } const missing = at === 'before' && p.maskSize === '100% 100%' && p.position === 'absolute' && !mask(p).includes('url('); if (missing) { hand.push('missing: its name in lone-marks.css is not there'); continue; }
        if (!drawn(p) || ruled) continue; marks.push(at); whole ||= mask(p).includes('crispEdges'); // After the drawing: the sign in its corner that there is more behind it.
        // As high as the button and with something at its side that is no word, the colours of the lines it stands for: only its height is asked.
        if (asks === 'both' && p.position !== 'absolute' && mask(p).startsWith(RULE) && p.maskSize === '100% 100%' && Math.abs(parseFloat(p.height) - (b.clientHeight - px('padding-top') - px('padding-bottom'))) < .6 && [...b.children].some(seen)) { asks = 'down'; continue; }
        if (at === 'before' && mask(p).startsWith(RULE) && p.maskSize === '100% 100%' && p.position === 'absolute' && css.position !== 'static' && [p.top, p.right, p.bottom, p.left].every(v => Math.abs(parseFloat(v)) < .02)) ruled = true; else hand.push(`a mark on ::${at} placed by hand`);
      }
      let inLine = false;
      for (const e of b.querySelectorAll<HTMLElement | SVGElement>('*')) {
        delete e.dataset.mark; if (e.parentElement?.closest('svg') || !e.checkVisibility({ visibilityProperty: true })) continue; const tag = e.tagName.toLowerCase(), own = getComputedStyle(e);
        if ([own, ...['::before', '::after'].map(side => getComputedStyle(e, side)).filter(there)].some(empty)) { gone.push(`<${tag}${e.classList[0] ? ` class="${e.classList[0]}"` : ''}>`); continue; }
        if (!seen(e) || (asks !== 'both' && inLine && own.position === 'absolute')) continue; // A sign laid over the corner of the drawing is no part of it.
        const at = e.getBoundingClientRect(), full = mask(own).startsWith(RULE) && own.maskSize === '100% 100%' && [at.left - r.left - px('border-left-width') - px('padding-left'), at.top - r.top - px('border-top-width') - px('padding-top'), r.right - at.right - px('border-right-width') - px('padding-right'), r.bottom - at.bottom - px('border-bottom-width') - px('padding-bottom')].every(v => Math.abs(v) < .02);
        if (full) ruled = true; else if (/^(?:svg|img|canvas)$/.test(tag)) hand.push(`an <${tag}>`); else if (!LETTER.test((e as HTMLElement).innerText ?? '') && [own, ...['::before', '::after'].map(side => getComputedStyle(e, side)).filter(there)].some(drawn)) hand.push(`a <${tag}> cut to a shape`); else continue;
        marks.push('in'); whole ||= mask(own).includes('crispEdges'); e.dataset.mark = ''; if (own.position !== 'absolute') inLine = true;
      }
      if (said && !words) hand.push(`a typed ${said.slice(0, 3)}`); const bare = !said && !marks.length && !hand.length && !gone.length && b.ariaHidden !== 'true' && !shows(b); if (!marks.length && !hand.length && !gone.length && !bare && !more) continue; b.dataset.marks = marks.join(' ');
      b.style.setProperty('--tint', `rgb(${60 + out.length % 12 * 16}, ${60 + Math.floor(out.length / 12) % 12 * 16}, 250)`); // Its own, so that two buttons that touch are told apart.
      const mx = r.left + r.width / 2, my = r.top + r.height / 2, name = `${b.tagName.toLowerCase()}${[...b.classList].map(c => `.${c}`).join('')} “${(b.ariaLabel || said || b.title).replace(/\s+/g, ' ').slice(0, 44)}”`;
      const open = [[mx, my], [r.left + 1.5, my], [r.right - 1.5, my], [mx, r.top + 1.5], [mx, r.bottom - 1.5]].every(([x, y]) => { const e = document.elementFromPoint(x!, y!); return !!e && b.contains(e); });
      its.push({ b, r }); out.push({ kind: `${document.documentElement.dataset.design} ${name} ${b.ariaPressed ?? b.ariaExpanded ?? ''} ${Math.round(r.width)}x${Math.round(r.height)}`, name, box: [Math.round(r.left * dpr), Math.round(r.top * dpr), Math.round(r.right * dpr), Math.round(r.bottom * dpr)], aside: apart('left', 'right') / 2 * dpr, low: apart('top', 'bottom') / 2 * dpr, asks, wrong: more ? `it keeps ${Math.abs(more).toFixed(1).replace('.0', '')} px more room at its ${more > 0 ? 'left' : 'right'} than at the other side, and nothing stands there` : bare ? 'it shows nothing: no word, no drawing' : gone.length ? `a drawing of it does not show, its box has no width or no height: ${gone.join(', ')}` : asks !== 'both' ? '' : hand.length ? `its drawing is ${hand.join(' and ')}` : ruled ? '' : 'its drawing is not laid by the shared rule', whole, clear: open && r.left > -.1 && r.top > -.1 && r.right < innerWidth + .1 && r.bottom < innerHeight + .1 });
    }
    // A button with another lying over it, such as the cross on a card, keeps its drawing in every picture: gone, it would be seen to go behind the other's round corners.
    its.forEach(({ b, r }, i) => {
      if (!its.some(o => o.b !== b && !b.contains(o.b) && !o.b.contains(b) && o.r.left < r.right && r.left < o.r.right && o.r.top < r.bottom && r.top < o.r.bottom && o.b.contains(document.elementFromPoint((Math.max(o.r.left, r.left) + Math.min(o.r.right, r.right)) / 2, (Math.max(o.r.top, r.top) + Math.min(o.r.bottom, r.bottom)) / 2)))) return;
      out[i]!.clear = false; delete b.dataset.marks;
    });
    return out;
  };
  let held = { ...store.state }; win.open = () => null;
  const unfold = (): void => { for (const d of document.querySelectorAll<HTMLDetailsElement>('.panel details, dialog[open] details, .sheet details')) if (seen(d)) d.open = true; };
  const back = (): void => {
    for (const x of all('.panel-x:not(.pane-x), .sheet-x, .guide-x, .lv-close, .px-x')) x.click();
    for (let i = 0; i < 2; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    // A modal window hears only a real Escape: left open, it lies over every button after it.
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) { d.dispatchEvent(new Event('cancel', { cancelable: true })); if (d.open) d.close(); }
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); store.set(held);
  };
  win.check = {
    look, back,
    press(what: string | RegExp, nth = 0) { const e = typeof what === 'string' ? all(what)[nth] : all('button, summary, [role="tab"], [role="menuitem"], .menu-item, label').filter(x => what.test(`${x.ariaLabel ?? ''} ${x.innerText}`.trim()))[nth]; if (!e) throw new Error(`nothing to press: ${String(what)}`); e.click(); },
    /** Mark a part of a picture with the mouse, from a third of the way in to two thirds. */
    drag(on: string) { const e = document.querySelector<HTMLElement>(on)!, r = e.getBoundingClientRect(); e.setPointerCapture = () => {}; for (const [kind, at] of [['down', 1 / 3], ['move', 1 / 2], ['up', 2 / 3]] as const) e.dispatchEvent(new PointerEvent(`pointer${kind}`, { bubbles: true, isPrimary: true, button: 0, buttons: kind === 'up' ? 0 : 1, clientX: r.left + r.width * at, clientY: r.top + r.height * at })); },
    show(panes: object) { store.set({ show: { ...store.state.show as object, ...panes } }); },
    wear(design: string) { store.set({ look: { ...store.state.look as object, design } }); },
    hold() { held = { ...store.state }; },
    keys: (within: string) => [...new Set(all(within).map(label))],
    /** Press the one of this name, give what it brings a quarter of a second to come, open its folds, and look. */
    async next(within: string, key: string) {
      back(); await frame(); const e = all(within).find(x => label(x) === key); if (!e) return []; const had = all(ALL_BUTTONS).length; e.click();
      for (let i = 0, end = performance.now() + 260; performance.now() < end && (i < 2 || all(ALL_BUTTONS).length === had); i++) await frame();
      unfold(); await frame(); await frame(); return look();
    },
    /** Buttons of odd sizes in odd places, half of them drawn by the shared rule (every other one in whole pixels) and half with an <svg> in the middle: the check's own test. */
    plant(on: boolean) {
      document.querySelector('.planted')?.remove(); if (!on) return; const field = document.createElement('div'); field.className = 'planted'; field.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647; background: #222;'; document.body.append(field);
      for (let i = 0; i < 48; i++) {
        const b = document.createElement('button'), side = 17 + i % 12 * .75, byRule = i % 2 === 0; b.className = byRule ? 'lone' : ''; b.ariaLabel = `planted ${byRule ? 'by the rule' : 'by hand'} ${i}`;
        b.style.cssText = `position: absolute; left: ${20 + i % 12 * 41.3}px; top: ${20 + Math.floor(i / 12) * 43.7}px; box-sizing: border-box; width: ${side}px; height: ${side}px; min-width: 0; min-height: 0; margin: 0; padding: 0; display: grid; place-items: center; border: 1px solid #888; border-radius: 0; background: #000; color: #fff; --lone: var(--lone-${i % 4 ? 'cross-9' : 'bv-question'});`;
        if (!byRule) b.innerHTML = '<svg width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 1l7 7M8 1L1 8"/></svg>'; field.append(b);
      }
    },
  };
  const style = document.createElement('style'), hide = 'visibility: hidden !important', box = 'html[data-no-marks="box"] [data-marks]'; document.head.append(style);
  style.textContent = `*, *::before, *::after { transition: none !important; animation: none !important; } html[data-no-marks] [data-marks~="before"]::before, html[data-no-marks] [data-marks~="after"]::after, html[data-no-marks] [data-marks] [data-mark], html[data-no-marks] [data-marks] [data-mark] * { ${hide}; }
    ${box} { background: var(--tint) !important; border-color: var(--tint) !important; border-image: none !important; border-radius: 0 !important; box-shadow: none !important; outline: none !important; filter: none !important; mask: none !important; clip-path: none !important; opacity: 1 !important; color: transparent !important; } ${box}::before, ${box}::after, ${box} * { ${hide}; }`;
}

/** An 8-bit PNG as its bytes of colour. */
function picture(png: Buffer): Picture {
  let at = 8, w = 0, h = 0, n = 4; const parts: Buffer[] = [];
  while (at < png.length) { const size = png.readUInt32BE(at), kind = png.toString('latin1', at + 4, at + 8), data = png.subarray(at + 8, at + 8 + size); if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); n = data[9] === 6 ? 4 : 3; } else if (kind === 'IDAT') parts.push(data); at += 12 + size; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = w * n, px = Buffer.allocUnsafe(row * h);
  for (let y = 0; y < h; y++) for (let i = 0, filter = raw[y * (row + 1)]!, from = y * (row + 1) + 1, to = y * row; i < row; i++) {
    const a = i >= n ? px[to + i - n]! : 0, b = y ? px[to + i - row]! : 0, v = raw[from + i]!;
    if (filter < 3) { px[to + i] = v + (filter === 1 ? a : filter === 2 ? b : 0); continue; } if (filter === 3) { px[to + i] = v + ((a + b) >> 1); continue; }
    const c = i >= n && y ? px[to + i - row - n]! : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); px[to + i] = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
  }
  return { w, h, n, px };
}
/** How far the middle of what two pictures differ in is from the middle of a box, right and down, in their pixels; null where they are the same. */
export function offset(one: Picture, two: Picture, [l, t, r, b]: Box): Off {
  const across = new Float64Array(r - l), down = new Float64Array(b - t); let most = 0;
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) { const i = (y * one.w + x) * one.n, d = Math.max(Math.abs(one.px[i]! - two.px[i]!), Math.abs(one.px[i + 1]! - two.px[i + 1]!), Math.abs(one.px[i + 2]! - two.px[i + 2]!)); most = Math.max(most, d); across[x - l] = Math.max(across[x - l]!, d); down[y - t] = Math.max(down[y - t]!, d); }
  if (most < 12) return null;
  // An edge pixel counts by how much of it is covered. Fainter than a fifth is the button's own corners and letters, which no two pictures smooth alike.
  const middle = (line: Float64Array): number => { let i = 0, j = line.length - 1; const faint = most * .2; while (line[i]! < faint) i++; while (line[j]! < faint) j--; return (i + 1 - line[i]! / most + j + line[j]! / most) / 2 - line.length / 2; };
  return [middle(across), middle(down)];
}
/** The box as it was painted, in a colour of its own: the browser moves its edges to whole pixels, and may move a window's with it. Walked from the middle a pixel at a time, since a light may lie over a header and change the colour slowly across it. */
function painted(p: Picture, box: Box): Box {
  const x = Math.floor((box[0] + box[2]) / 2), y = Math.floor((box[1] + box[3]) / 2), walk = (across: number, down: number): number => {
    let u = x, v = y; for (;;) { const i = (v * p.w + u) * p.n, j = ((v + down) * p.w + u + across) * p.n; if (u + across < 0 || v + down < 0 || u + across >= p.w || v + down >= p.h || [0, 1, 2].some(k => Math.abs(p.px[i + k]! - p.px[j + k]!) > 8)) return across ? u : v; u += across; v += down; }
  };
  const found: Box = [walk(-1, 0), walk(0, -1), walk(1, 0) + 1, walk(0, 1) + 1]; return found.every((v, i) => Math.abs(v - box[i]!) <= 2) ? found : box;
}

const sleep = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });
const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };

async function serve(from: string): Promise<{ address: string; close(): void }> {
  if (/^https?:/.test(from)) return { address: from, close() {} };
  const root = path.resolve(from); if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`no page in ${root}: build it first`);
  const server = http.createServer((ask, answer) => {
    const name = decodeURIComponent(new URL(ask.url!, 'http://page').pathname), file = path.join(root, name.endsWith('/') ? `${name}index.html` : name);
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { answer.statusCode = 404; answer.end(); return; }
    answer.setHeader('content-type', TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream'); fs.createReadStream(file).pipe(answer);
  });
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  return { address: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, close: () => { server.close(); server.closeAllConnections(); } };
}

/** A pass the page takes for one of every plan. No server would: it is signed by nobody. */
const MEMBER = `try { const until = Date.now() + 864e5, pass = 'v1.' + btoa(JSON.stringify({ sub: 'check', exp: until, ent: 100 })).replaceAll('=', '') + '.x'; if (!localStorage['lmf.plus']) localStorage['lmf.plus'] = JSON.stringify({ v: 1, key: 'x'.repeat(24), pass, until }); } catch { /* the empty page before it */ }`;

/** The page in a Chrome of its own, whose screen really has this scale; it reaches nothing but the page's own address. */
async function open(address: string, scale: number, { held, width: wide = 1716, member = false }: Visit) {
  const chrome = CHROMES.find(c => c && fs.existsSync(c)); if (!chrome) throw new Error('no Chrome here (CHROME_PATH names one)');
  const [width, height] = held ? HELD[held] : [wide, 1030], profile = fs.mkdtempSync(path.join(os.tmpdir(), 'buttons-check-'));
  const program = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-lcd-text',
    `--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`, `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${new URL(address).hostname}`, ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
  process.once('exit', () => { program.kill(); });
  const close = async (): Promise<void> => { program.kill(); for (let i = 0; i < 20; i++) { await sleep(150); try { fs.rmSync(profile, { recursive: true, force: true }); return; } catch { /* still held */ } } };
  try {
    const port = path.join(profile, 'DevToolsActivePort'); for (let i = 0; i < 300 && !(fs.existsSync(port) && fs.readFileSync(port, 'utf8').includes('\n')); i++) await sleep(100);
    const pages = await (await fetch(`http://127.0.0.1:${fs.readFileSync(port, 'utf8').split('\n')[0]}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
    const socket = new WebSocket(pages.find(p => p.type === 'page')!.webSocketDebuggerUrl); await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('Chrome does not answer')); });
    let last = 0; const waiting = new Map<number, { done(v: unknown): void; fail(e: Error): void }>();
    socket.onmessage = event => { const m = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } }, w = m.id === undefined ? undefined : waiting.get(m.id); if (!w) return; waiting.delete(m.id!); if (m.error) w.fail(new Error(m.error.message)); else w.done(m.result); };
    socket.onclose = () => { for (const w of waiting.values()) w.fail(new Error('Chrome has gone')); };
    const send = <T,>(method: string, params: object = {}): Promise<T> => new Promise((done, fail) => { waiting.set(++last, { done: done as (v: unknown) => void, fail }); socket.send(JSON.stringify({ id: last, method, params })); });
    const run = async <T,>(code: string): Promise<T> => { const r = await send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n')[0]); return r.result.value; };
    if (held) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: true, screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } }); await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); }
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await send('Page.enable'); if (member) await send('Page.addScriptToEvaluateOnNewDocument', { source: MEMBER }); await send('Page.navigate', { url: `${address}?tour=0&persist=0&source=browser` });
    for (let i = 0; ; i++) { if (await run<boolean>('!!window.__hlm?.store && !!document.querySelector("button")').catch(() => false)) break; if (i > 400) throw new Error('the page does not start'); await sleep(150); }
    if (Math.abs(await run<number>('devicePixelRatio') - scale) > .01) throw new Error('this Chrome does not take the scale');
    const kept = (asks: string): string => JSON.stringify(KEPT.filter(k => k.asks === asks).map(k => k.button).join(', ')); await sleep(900); await run(`(${String(inPage)})(${kept('none')}, ${kept('height')})`);
    /** Where the drawings of these buttons are; `well`: in the box as it was painted. */
    const offsets = async (boxes: readonly Box[], well: boolean): Promise<Off[]> => {
      if (!boxes.length) return []; const edge = (i: 0 | 1 | 2 | 3): number => (i < 2 ? Math.min : Math.max)(...boxes.map(b => b[i])) / scale;
      // A picture of the part of the page they are in, a third of the time of a whole one. Every 20 CSS pixels are a whole number of the screen's at any scale.
      const x = Math.max(0, Math.floor(edge(0) / 20 - .3) * 20), y = Math.max(0, Math.floor(edge(1) / 20 - .3) * 20), clip = { x, y, width: Math.ceil((edge(2) - x) / 20 + .3) * 20, height: Math.ceil((edge(3) - y) / 20 + .3) * 20, scale: 1 }, at = boxes.map(([l, t, r, b]): Box => [l - x * scale, t - y * scale, r - x * scale, b - y * scale]);
      const shot = async (without: string): Promise<Picture> => { await run(without ? `document.documentElement.dataset.noMarks = '${without}'` : 'delete document.documentElement.dataset.noMarks'); return picture(Buffer.from((await send<{ data: string }>('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip })).data, 'base64')); };
      const on = await shot(''), without = await shot('marks'), box = well ? await shot('box') : null; await run('delete document.documentElement.dataset.noMarks'); return at.map(b => offset(on, without, box ? painted(box, b) : b));
    };
    return { run, close, offsets };
  } catch (error) { await close(); throw error; }
}

const told = (b: Button, off: Off, scale: number): string => {
  if (!off) return b.asks === 'both' ? 'it shows nothing' : ''; const within = Math.max(near(b.asks === 'both', scale), b.whole ? WHOLE : 0), say = (n: number, one: string, other: string): string => Math.abs(n) > within ? `${Math.abs(n).toFixed(1)} screen pixels ${n > 0 ? one : other}` : '';
  const parts = [b.asks === 'down' ? '' : say(off[0] - b.aside, 'right', 'left'), b.asks === 'across' ? '' : say(off[1] - b.low, 'low', 'high')].filter(Boolean); return parts.length ? `its drawing is ${parts.join(' and ')}` : '';
};
/** `hidden`: buttons seen but never measured, out of the window's edge or under something else. */
interface Found { looked: number; hidden: number; faults: { place: string; button: string; wrong: string; measured: boolean }[]; missed: string[]; /** The pixels of the planted buttons say what they should. */ proven?: boolean }
async function visit(v: Visit, address: string, asked: number | undefined, styled: string): Promise<Found> {
  const scale = asked ?? (v.held ? HELD[v.held][2] : 1.5), page = await open(address, scale, v), found: Found = { looked: 0, hidden: 0, faults: [], missed: [] }, seen = new Set<string>(), pressed = new Set<string>(), hidden = new Set<string>();
  const judge = async (place: string, all: readonly Button[]): Promise<void> => {
    for (const b of all) if (!b.clear) hidden.add(b.kind);
    const now = all.filter(b => !seen.has(b.kind) && (b.clear || b.wrong)); if (!now.length) return; const clear = now.filter(b => b.clear), wrong = new Map(now.map(b => [b.kind, b.wrong]));
    if (clear.length) {
      const off = await page.offsets(clear.map(b => b.box), false), doubt = new Set(clear.filter((b, i) => !b.wrong && told(b, off[i]!, scale)).map(b => b.kind));
      // Again, where it stands by then and in the box as it was painted, so that a thing in motion is not taken for a fault.
      if (doubt.size) { await sleep(250); const again = (await page.run<Button[]>('check.look()')).filter(b => b.clear && doubt.has(b.kind)), sure = await page.offsets(again.map(b => b.box), true); again.forEach((b, i) => wrong.set(b.kind, told(b, sure[i]!, scale))); }
    }
    for (const b of now) { seen.add(b.kind); found.looked++; const w = wrong.get(b.kind); if (w) found.faults.push({ place: `${v.name}, ${place}`, button: b.name, wrong: w, measured: !b.wrong }); }
  };
  try {
    if (v.plants && !asked) {
      await page.run('check.plant(true)'); const all = (await page.run<Button[]>('check.look()')).filter(b => b.name.includes('planted')), off = await page.offsets(all.map(b => b.box), true), by = (how: string) => all.map((b, i) => ({ b, off: told(b, off[i]!, scale) })).filter(x => x.b.name.includes(how)), rule = by('by the rule'), hand = by('by hand');
      found.proven = rule.length === 24 && hand.length === 24 && rule.every(x => !x.b.wrong && !x.off) && hand.every(x => x.b.wrong) && hand.filter(x => x.off).length >= 6; await page.run('check.plant(false)');
    }
    if (styled) { await page.run(`{ const { store } = window.__hlm, s = ${styled}; store.set({ ...(s.design ? { look: { ...store.state.look, design: s.design } } : {}), ...(s.theme ? { theme: s.theme, themePicked: true } : {}) }); check.hold(); }`); await sleep(400); }
    for (const p of v.places) {
      try { if (p.go) { await page.run(`(async () => { const { store, views } = window.__hlm, wait = ms => new Promise(r => setTimeout(r, ms)); ${p.go} })()`); await sleep(p.wait ?? 300); } } catch (error) { found.missed.push(`${v.name}, ${p.name}: ${error instanceof Error ? error.message : String(error)}`); await page.run('check.back()'); continue; }
      await judge(p.name, await page.run('check.look()')); if (!p.press) { await page.run('check.back()'); continue; }
      await page.run('check.hold()'); const within = JSON.stringify(p.press);
      for (const key of await page.run<string[]>(`check.keys(${within})`)) { if (pressed.has(key)) continue; pressed.add(key); await judge(`after a press on ${key.split('|')[1] || key.split('|')[0]!}`, await page.run(`check.next(${within}, ${JSON.stringify(key)})`)); }
      await page.run('check.back()');
    }
  } finally { await page.close(); }
  found.hidden = [...hidden].filter(kind => !seen.has(kind)).length; return found;
}

async function main(args: readonly string[]): Promise<void> {
  const value = (name: string): string | undefined => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; }, from = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'dist', only = value('--only'), one = VISITS.find(v => v.name === value('--visit'));
  if (one) {
    process.once('disconnect', () => { process.exit(); });
    const scale = value('--scale'), styled = value('--design') || value('--theme') ? JSON.stringify({ design: value('--design'), theme: value('--theme') }) : '', told = await visit(one, from, scale ? Number(scale) : undefined, styled).catch((error: unknown): string => error instanceof Error ? error.message : String(error));
    process.send!(told, () => { process.disconnect(); }); return;
  }
  if (!process.env.CI) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); // Somebody works at this computer: Chrome and the visits take it over.
  // Each visit in a program of its own: to read a picture takes a tenth of a second, in which the others would stand still.
  const site = await serve(from), left = VISITS.filter(v => !only || v.name.includes(only)), all: Found[] = [], began = Date.now(), at = (): number => Math.round((Date.now() - began) / 1000), kept = args.filter((a, i) => (a.startsWith('--') ? a : args[i - 1] ?? '').startsWith('--') && ![a, args[i - 1]].includes('--only'));
  const visitApart = (v: Visit): Promise<Found | string> => new Promise(done => { const program = fork(process.argv[1]!, [site.address, '--visit', v.name, ...kept]); let told: Found | string = 'its program stopped'; program.on('message', m => { told = m as Found | string; }); program.on('exit', () => { done(told); }); });
  try {
    await Promise.all(Array.from({ length: Number(value('--at-once') ?? AT_ONCE) }, async () => { for (let v = left.shift(); v; v = left.shift()) {
      const f = at() > LONG ? `${at()} seconds have gone` : await visitApart(v); if (typeof f === 'string') { console.log(`::warning::Buttons: ${v.name} was not looked at (${f})`); continue; } all.push(f); console.log(`${v.name}: ${f.looked} buttons with a drawing, ${f.faults.length} wrong${f.hidden ? `, ${f.hidden} more out of sight and not measured` : ''} (${at()} s)`);
    } }));
  } finally { site.close(); }
  for (const m of all.flatMap(f => f.missed)) console.log(`  not looked at: ${m}`);
  const blind = all.some(f => f.proven === false), faults = [...new Map(all.flatMap(f => f.faults).map(f => [f.button + f.wrong, f])).values()].filter(f => !blind || !f.measured);
  if (blind) console.log('::warning::Buttons: the pixels were not trusted. In this browser a drawing laid by hand does not measure as off, or one laid by the shared rule does.');
  if (!faults.length) return;
  console.error(['', 'What these buttons show is not in the middle of them, or is laid in a way that is off at one scale of the screen or another:', ...faults.map(f => `  ${f.button}\n      ${f.wrong} (${f.place})`), '',
    'This is not published. Name the button in the two lists of src/app/lone-marks.css and its drawing in its own rule, or make it with lone() (src/app/ui/lone.ts); the head of that file says how. Then: npm run buttons:check',
    'A run of the workflow by hand publishes without this check.'].join('\n'));
  if (process.env.GITHUB_ACTIONS) console.log('::error::Not published: the drawing of a button is not in its middle. The log names the button and what to do.');
  process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
