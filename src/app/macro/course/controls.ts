import { t, tn } from '../../i18n.ts';
import { el, setHidden } from '../../dom.ts';
import { compactBar, isCoarse } from '../../device.ts';
import { lone } from '../../ui/lone.ts';
import { INDICATORS, indicator } from '../catalog.ts';
import type { Board, Hand, Point } from './board.ts';
import { ink, posts, ring, words as plate, type Room, type Spot } from './marks.ts';
import { change, list, short, times, usd } from './say.ts';
import type { Answer, Control, Ctx, Edges, Reach, Verdict } from './types.ts';

/**
 * How the course's questions are answered. What is answered on the chart takes the board's hand and has only its reading here, with a key to go a step
 * further; the rest is here: a hundred coins to colour, a bar, keys, cards, the words of a sentence. Each tells its host what it would answer now, in words
 * for the key that takes it. All of them can be worked by a mouse, a finger and the keyboard.
 */
/** What would be answered, the words on the key that takes it, and how it stands over the reply. */
export interface Draft { readonly a: Answer; readonly words: string; readonly said: string }
const taking = (a: Answer, said: string): Draft => ({ a, said, words: t('Go with {what}', { what: said }) });
export interface Host {
  readonly c: Ctx; readonly board: Board;
  /** What would be answered now; null: nothing has been chosen yet. */
  draft(d: Draft | null): void;
  /** Answer at once. */
  take(a: Answer, said: string): void;
  /** The words of the sentence: those tapped so far, what there is to say to one, and to one that was let pass. */
  readonly sentence: { readonly tapped: readonly string[]; tap(id: string): string; passed(): string };
}
export interface Asked {
  readonly root: HTMLElement;
  /** Where the keyboard goes first. */
  readonly first: HTMLElement | null;
  /** The words on a key that says there is nothing to choose. */
  readonly none?: string | undefined;
  /** The guess beside what it is, while there is something to look at. */
  show?(a: Answer, v: Verdict): void;
  /** Give the chart back. */
  end(): void;
}
type Of<K extends Control['do']> = Extract<Control, { do: K }>;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const key = (text: string, onclick: () => void, cls = '', label = ''): HTMLButtonElement => { const b = el('button', { type: 'button', textContent: text, class: cls }); if (label) b.ariaLabel = label; b.onclick = onclick; return b; };
/** What two step keys show: less and more, or a day earlier and later. */
const LESS_MORE = ['<path d="M4 12h16"/>', '<path d="M4 12h16M12 4v16"/>'] as const, EARLIER_LATER = ['<path d="M14.5 7l-5 5 5 5"/>', '<path d="M9.5 7l5 5-5 5"/>'] as const;
/** A reading between two keys that go a step down and up; held, they go on. */
function stepper(less: string, more: string, step: (by: -1 | 1) => void, signs: readonly [string, string] = LESS_MORE): { root: HTMLElement; value: HTMLElement } {
  const value = el('output', { class: 'mc-course-value' }), one = (by: -1 | 1): HTMLButtonElement => {
    const b = lone(key('', () => {}, 'mc-course-step', by < 0 ? less : more), signs[by < 0 ? 0 : 1], compactBar() ? 13 : 11, 2.8); let timer = 0, fast = 0; const stop = (): void => { window.clearTimeout(timer); timer = 0; };
    const run = (): void => { step(by); fast++; timer = window.setTimeout(run, fast > 12 ? 30 : fast > 4 ? 80 : 160); };
    b.onpointerdown = e => { if (e.button > 0) return; stop(); fast = 0; step(by); timer = window.setTimeout(run, 380); }; for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(type, stop); b.onclick = e => { if (e.detail === 0) step(by); }; b.oncontextmenu = e => e.preventDefault(); return b;
  };
  return { root: el('div', { class: 'mc-course-stepper' }, one(-1), value, one(1)), value };
}

export function makeControl(k: Control, h: Host): Asked {
  switch (k.do) {
    case 'coins': return coins(k, h); case 'bar': return bar(k, h); case 'day': return day(k, h); case 'price': return price(k, h); case 'keys': return keys(k, h); case 'draw': return draw(k, h);
    case 'pick': return pick(k, h); case 'years': return years(k, h); case 'lamps': return lamps(k, h); case 'cards': return cards(k, h); case 'edges': return edges(k, h); case 'pad': return pad(k, h); case 'words': return sentence(k, h);
  }
}

// ---- a hundred coins ---------------------------------------------------------------------------------------------------------------

const ROWS = 5, COLS = 20;
/** A hundred coins in columns of five, coloured from the left: sideways goes by fives, up and down by ones. */
function coins(k: Of<'coins'>, h: Host): Asked {
  const lost = k.locked?.tone === 'loss' ? k.locked.n : 0, won = k.locked?.tone === 'profit' ? k.locked.n : 0, lo = lost, hi = k.most ?? 100 - won; let n: number | null = null;
  const says = k.of?.says ?? ((n: number): string => t('{n} of 100 at a loss', { n })), told = k.of?.is ?? ((n: number): string => t('{n} at a loss', { n }));
  const dots = Array.from({ length: ROWS * COLS }, () => el('i')), grid = el('div', { class: `mc-coins${k.of ? ' plain' : ''}`, tabIndex: 0, role: 'slider', ariaLabel: k.of?.dots ? t('A hundred dots') : k.of ? t('Coins, of 100') : t('Coins at a loss, of 100') }, ...dots), rail = el('div', { class: 'mc-coins-rail' });
  const { root: steps, value } = stepper(k.of?.dots ? t('One less') : t('One coin less'), k.of?.dots ? t('One more') : t('One coin more'), by => set((n ?? Math.round((lo + hi) / 2)) + by));
  const paint = (loss: number | null, guess: number | null): void => dots.forEach((d, i) => { const held = i < lost || i >= 100 - won, is = `${loss === null ? (i < lost ? 'loss' : held ? 'profit' : '') : i < loss ? 'loss' : 'profit'}${held ? ' held' : ''}`, cls = guess !== null && i >= Math.min(guess, loss!) && i < Math.max(guess, loss!) ? `${is} off` : is; if (d.className !== cls) d.className = cls; });
  const flags = (...of: readonly { at: number; words: string; cls?: string }[]): void => rail.replaceChildren(...of.map(q => { const f = el('span', { class: `mc-coins-flag ${q.cls ?? ''}`, textContent: q.words }); f.style.setProperty('--at', String(clamp(Math.ceil(q.at / ROWS), 0, COLS) / COLS)); return f; }));
  const set = (to: number): void => {
    n = clamp(Math.round(to), lo, hi); paint(n, null); value.classList.remove('asks'); value.textContent = says(n); grid.ariaValueNow = String(n); grid.ariaValueText = value.textContent; h.draft(taking({ kind: 'count', n }, t('{n} of 100', { n })));
  };
  const at = (e: PointerEvent): number => { const b = grid.getBoundingClientRect(), col = Math.floor((e.clientX - b.left) / b.width * COLS), row = clamp(Math.floor((e.clientY - b.top) / b.height * ROWS), 0, ROWS - 1); return col < 0 ? 0 : col >= COLS ? 100 : col * ROWS + row + 1; };
  let held = false; grid.onpointerdown = e => { if (e.button > 0) return; held = true; try { grid.setPointerCapture(e.pointerId); } catch { /* gone already */ } set(at(e)); }; grid.onpointermove = e => { if (held) set(at(e)); }; grid.onpointerup = grid.onpointercancel = () => { held = false; };
  grid.onkeydown = e => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]; if (by === undefined && e.key !== 'Home' && e.key !== 'End') return; e.preventDefault(); set(e.key === 'Home' ? lo : e.key === 'End' ? hi : (n ?? (by! > 0 ? lo : hi)) + by! * (e.shiftKey ? ROWS : 1)); };
  grid.ariaValueMin = String(lo); grid.ariaValueMax = String(hi); value.textContent = k.of?.dots ? isCoarse() ? t('Drag across the dots') : t('Drag across the dots, or click one') : isCoarse() ? t('Drag across the coins') : t('Drag across the coins, or click one'); value.classList.add('asks'); paint(null, null); h.draft(null); if (k.mark) flags({ at: k.mark.at, words: `${k.mark.words}: ${k.mark.at}` });
  const root = el('div', { class: 'mc-course-coins' }, grid, rail, steps);
  return {
    root, first: grid, end: () => {}, show: (a, v) => {
      grid.tabIndex = -1; grid.classList.add('shown'); steps.hidden = true; const guess = a.kind === 'count' ? a.n : null, is = v.truth ?? guess; paint(is, guess); grid.ariaValueText = is === null ? '' : says(is);
      flags(...(is === null ? [] : [{ at: is, words: told(is), cls: 'is' }]), ...(guess === null || guess === is ? [] : [{ at: guess, words: t('you said {n}', { n: guess }), cls: 'you' }]));
    },
  };
}

// ---- a bar -------------------------------------------------------------------------------------------------------------------------

function bar(k: Of<'bar'>, h: Host): Asked {
  let n: number | null = k.start ?? null; const input = el('input', { type: 'range', min: String(k.min), max: String(k.max), step: '1', class: 'mc-course-range' }), track = el('div', { class: 'mc-course-track' }, input), share = (v: number): string => String((v - k.min) / (k.max - k.min));
  const { root: steps, value } = stepper(t('One less'), t('One more'), by => set((n ?? Math.round((k.min + k.max) / 2)) + by)), tick = (at: number, words: string, cls = ''): HTMLElement => { const m = el('span', { class: `mc-course-tick ${cls}`, textContent: words }); m.style.setProperty('--at', share(at)); return m; };
  const say = (): void => { const v = n ?? Math.round((k.min + k.max) / 2); if (input.valueAsNumber !== v) input.value = String(v); input.style.setProperty('--at', share(v)); input.classList.toggle('untouched', n === null); value.classList.toggle('asks', n === null); value.textContent = n === null ? t('Drag the bar') : k.says(n); input.ariaValueText = value.textContent; h.draft(n === null ? null : { a: { kind: 'count', n }, said: k.says(n), words: t('Go with this') }); };
  const set = (to: number): void => { n = clamp(to, k.min, k.max); say(); if (k.live) h.board.live(k.live(n, h.c)); };
  input.oninput = () => set(input.valueAsNumber); input.onpointerdown = () => { if (n === null) window.setTimeout(() => set(input.valueAsNumber)); }; input.onkeydown = e => { const by = { PageUp: 10, PageDown: -10 }[e.key]; if (by !== undefined) { e.preventDefault(); set((n ?? Math.round((k.min + k.max) / 2)) + by); } };
  // A track says how far it goes: what stands at its two ends is written under them.
  const ends = el('div', { class: 'mc-course-ends', ariaHidden: 'true' }, ...[k.min, k.max].map(v => el('span', { textContent: k.says(v) })));
  input.setAttribute('aria-labelledby', 'mc-course-ask'); const rail = el('div', { class: 'mc-course-ticks' }, ...(k.marks ?? []).map(m => tick(m.at, `${m.words} ${m.at}`))); say(); if (k.start !== undefined && k.live) h.board.live(k.live(k.start, h.c));
  return {
    root: el('div', { class: 'mc-course-bar' }, track, ends, rail, steps), first: input, end: () => {}, show: (a, v) => {
      input.disabled = true; steps.hidden = true; const guess = a.kind === 'count' ? a.n : null, is = v.truth, at = is ?? guess; if (at !== null) { input.value = String(at); input.style.setProperty('--at', share(at)); input.classList.remove('untouched'); }
      rail.replaceChildren(...(is === undefined ? [] : [tick(is, k.says(is), 'is')]), ...(guess === null || guess === is ? [] : [tick(guess, t('you said {n}', { n: k.says(guess) }), 'you')])); for (const q of [track, ends]) setHidden(q, is === undefined && guess === null);
    },
  };
}

// ---- on the chart ------------------------------------------------------------------------------------------------------------------

/** What the chart's glass is while a day or a price is asked for: something the keyboard can move. */
function slider(b: Board, label: string): () => void { const g = b.glass; g.tabIndex = 0; g.role = 'slider'; g.ariaLabel = label; return () => { g.removeAttribute('tabindex'); g.removeAttribute('role'); g.ariaLabel = g.ariaValueText = null; b.hand = null; }; }
/** Outside of what can be chosen the chart is veiled. */
function veil(r: Room, x0: number, x1: number): void { r.g.save(); r.g.globalAlpha = 0.62; r.g.fillStyle = r.p.bg; if (x0 > 0) r.g.fillRect(0, 0, x0, r.h); if (x1 < r.w) r.g.fillRect(x1, 0, r.w - x1, r.h); r.g.restore(); }

/** A day: a mouse takes it with a click; a finger finds it first and takes it with the key. */
function day(k: Of<'day'>, h: Host): Asked {
  const { T } = h.c, b = h.board; let at: number | null = null, near: number | null = null, touch = false; const snap = (d: number): number => { const q = clamp(d, k.from, k.to); return k.snap ? k.snap(q) : q; }, says = k.says ?? ((d: number): string => k.blind ? short(T, d) : `${short(T, d)} · ${usd(T.close(d))}`);
  const move = (by: number): void => set((at ?? near ?? Math.round((k.from + k.to) / 2)) + by, by), { root, value } = stepper(t('A day earlier'), t('A day later'), move, EARLIER_LATER), free = slider(b, t('A day on the chart'));
  const tell = (): void => { const d = at ?? near; value.classList.toggle('asks', d === null); value.textContent = d === null ? (isCoarse() ? t('Tap a day on the chart') : t('Click a day on the chart')) : says(d); b.glass.ariaValueText = value.textContent; h.draft(at === null ? null : taking({ kind: 'day', day: at }, short(T, at))); b.repaint(); };
  // A question that only some days answer snaps to the next of them; a step must still leave the one it stands on.
  const set = (d: number, by = 0): void => { let to = snap(d); if (by && to === at) for (let i = 1; i < 400 && to === at; i++) to = snap(d + Math.sign(by) * i); at = to; tell(); };
  const hand: Hand = {
    cursor: 'crosshair', over: q => { touch = false; near = q ? snap(q.day) : null; if (q) at = null; tell(); }, down: q => { touch = q.touch; if (touch) set(q.day); else { near = snap(q.day); tell(); } }, pull: q => { if (touch) set(q.day); else { near = snap(q.day); tell(); } },
    up: q => { const d = snap(q.day); if (touch) set(q.day); else h.take({ kind: 'day', day: d }, short(T, d)); },
    key: e => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 365, PageDown: -365 }[e.key]; if (by !== undefined) { move(by * (e.shiftKey && Math.abs(by) === 1 ? 30 : 1)); return true; } if (e.key === 'Home') { set(k.from); return true; } if (e.key === 'End') { set(k.to); return true; } return false; },
    under: r => veil(r, r.x(k.from - 0.5), r.x(k.to + 0.5)), draw: r => {
      const d = at ?? near; if (d === null) return; const x = r.x(d), y = k.blind ? r.h / 3 : r.y(T.close(d)); r.g.strokeStyle = ink(r.p, 'accent'); r.g.lineWidth = 1.2; r.g.setLineDash([3, 3]); r.g.beginPath(); r.g.moveTo(x, 0); r.g.lineTo(x, r.h); r.g.stroke(); r.g.setLineDash([]); if (!k.blind) ring(r, x, y, 'accent', at === null ? 5.5 : 7);
      plate(r, says(d), x, y, { tone: 'accent', off: touch ? 48 : 14, sides: ['up', 'right', 'left', 'down'], key: 'asked' });
    },
  };
  b.hand = hand; tell(); return { root, first: b.glass, none: k.none ? t('No such day') : undefined, end: free };
}

/** A price: a line pulled up or down. Where the chart answers to every pull, the line has to be taken hold of; where it only stands for a guess, a mouse carries it along. */
function price(k: Of<'price'>, h: Host): Asked {
  const b = h.board, own = k.live !== undefined; let at: number | null = k.start ?? null, near: number | null = null; const says = k.says ?? ((p: number): string => usd(p)), tidy = (p: number): number => k.snap ? k.snap(p) : own ? p : Number(clamp(p, k.lo, k.hi).toPrecision(3)), ends = clamp;
  const set = (p: number): void => { at = ends(tidy(p), k.lo, k.hi); if (k.live) b.live(k.live(at, h.c)); tell(); if (k.until?.(at) && !b.glass.dataset.done) { b.glass.dataset.done = '1'; const a: Answer = { kind: 'price', price: at }, said = usd(Math.round(at)); window.setTimeout(() => { delete b.glass.dataset.done; h.take(a, said); }, own ? 420 : 0); } };
  // Where the line has caught on something, a step leaves it again.
  const move = (by: number): void => { const p = at ?? near ?? Math.sqrt(k.lo * k.hi); let to = p * by; if (k.snap) for (let i = 0; i < 40 && k.snap(to) === p; i++) to *= by; set(to); }, { root, value } = stepper(t('A lower price'), t('A higher price'), by => move(1 + 0.01 * by)), free = slider(b, t('A price on the chart'));
  const tell = (): void => { const p = at ?? near, idle = p === null || (at === k.start && !k.until); value.classList.toggle('asks', idle); value.textContent = idle ? k.start !== undefined ? t('Drag the line') : isCoarse() ? t('Drag to a price on the chart') : t('Click a price on the chart') : says(p); b.glass.ariaValueText = value.textContent; h.draft(idle || at === null || k.until ? null : taking({ kind: 'price', price: at }, says(at))); b.repaint(); };
  const hand: Hand = {
    cursor: own ? 'ns-resize' : 'crosshair', ...(own ? {} : { over: (q: Point | null): void => { near = q ? tidy(q.price) : null; if (q) at = null; tell(); } }), down: q => { if (own || q.touch) set(q.price); else { near = tidy(q.price); tell(); } }, pull: q => { if (own || q.touch) set(q.price); else { near = tidy(q.price); tell(); } },
    up: q => { if (own) return; const p = ends(tidy(q.price), k.lo, k.hi); if (q.touch) set(q.price); else h.take({ kind: 'price', price: p }, says(p)); },
    key: e => { const by = { ArrowUp: 1.01, ArrowRight: 1.01, ArrowDown: 1 / 1.01, ArrowLeft: 1 / 1.01, PageUp: 1.1, PageDown: 1 / 1.1 }[e.key]; if (by === undefined) return false; move(by); return true; },
    draw: r => {
      const p = at ?? near; if (p === null) return; const y = r.y(p); if (!own) { r.g.strokeStyle = ink(r.p, 'accent'); r.g.lineWidth = 1.8; r.g.beginPath(); r.g.moveTo(0, y); r.g.lineTo(r.w, y); r.g.stroke(); plate(r, says(p), 8, y, { tone: 'accent', off: 5, sides: ['up', 'down'], key: 'asked' }); }
      const x = k.on === undefined ? r.w * 0.62 : Math.max(20, Math.min(r.w - 20, r.x(k.on))); if (own && k.on !== undefined && at !== k.start) plate(r, says(p), x, y, { tone: 'accent', off: 18, sides: ['up', 'down', 'left'], key: 'asked' }); if (own || at !== null) grip(r, x, y);
    },
  };
  b.hand = hand; tell(); return { root, first: b.glass, end: free };
}
/** Something on a line to take hold of. */
function grip(r: Room, x: number, y: number): void { const { g, p } = r; g.save(); g.fillStyle = p.panel; g.strokeStyle = p.ui; g.lineWidth = 2; g.beginPath(); g.roundRect(x - 17, y - 11, 34, 22, 11); g.fill(); g.stroke(); g.fillStyle = p.ui; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x - 4.5, y + 2 * s); g.lineTo(x + 4.5, y + 2 * s); g.lineTo(x, y + 7 * s); g.closePath(); g.fill(); } g.restore(); }

/** Days ringed on the chart, to choose one from or several; the same words are keys beside it. */
function pick(k: Of<'pick'>, h: Host): Asked {
  const b = h.board, on = new Set<string>(), chips = new Map<string, HTMLButtonElement[]>(), away: (() => void)[] = []; let heads: readonly Spot[] = [], how = '';
  const named = (id: string): string => k.of.find(q => q.id === id)!.words, press = (id: string): void => { if (!k.many) { h.take({ kind: 'key', key: id }, named(id)); return; } if (!on.delete(id)) on.add(id); say(); }, say = (): void => { for (const [id, of] of chips) for (const c of of) { c.classList.toggle('on', on.has(id)); if (k.many) c.ariaPressed = String(on.has(id)); } if (k.many) h.draft({ a: { kind: 'set', ids: [...on] }, words: on.size ? tn(on.size, 'Go with this one', 'Go with these {n}') : t('None of them'), said: on.size ? list([...on].map(named)) : t('None of them') }); b.repaint(); };
  k.of.forEach((q, i) => {
    const chip = key(q.words, () => press(q.id), 'mc-course-chip'), spot = key('', () => press(q.id), 'mc-course-spot', q.words); chips.set(q.id, [chip, spot]); away.push(b.pin(spot, () => heads[i] ?? null));
    for (const n of [chip, spot]) { n.onpointerenter = () => { lit = q.id; b.repaint(); }; n.onpointerleave = () => { lit = ''; b.repaint(); }; }
  });
  // Where the days stand as numbers on the chart, the keys here say which is which.
  let lit = ''; b.hand = { draw: r => { const z = posts(r, k.of.map(q => { const mine = on.has(q.id) || lit === q.id; return { day: q.day, words: q.words, tone: mine ? 'accent' : q.tone, strong: mine }; })); heads = z.heads; if (z.how !== how) { how = z.how; k.of.forEach((q, i) => { chips.get(q.id)![0]!.textContent = how === 'numbers' ? `${i + 1} · ${q.words}` : q.words; }); } } };
  say(); return { root: el('div', { class: 'mc-course-chips' }, ...k.of.map(q => chips.get(q.id)![0]!)), first: chips.get(k.of[0]!.id)![0]!, end: () => { b.hand = null; for (const f of away) f(); } };
}

/** Years to colour: keys here, and the same years as columns on the chart. */
function years(k: Of<'years'>, h: Host): Asked {
  const b = h.board, { T } = h.c, on = new Set<string>(), keysOf = new Map<string, HTMLButtonElement>(); let under = '';
  // One more than are asked for, and the one chosen first goes.
  const press = (id: string): void => { if (!on.delete(id)) on.add(id); if (k.choose && on.size > k.choose) on.delete([...on][0]!); say(); };
  const say = (): void => { const ids = k.years.map(String).filter(id => on.has(id)); for (const [id, q] of keysOf) { q.classList.toggle('on', on.has(id)); q.ariaPressed = String(on.has(id)); } h.draft(ids.length && (!k.choose || ids.length === k.choose) ? { a: { kind: 'set', ids }, words: tn(ids.length, 'Go with this year', 'Go with these {n} years'), said: list(ids) } : null); b.live(k.live(ids, h.c)); };
  for (const y of k.years) keysOf.set(String(y), key(String(y), () => press(String(y)), 'mc-course-chip')); const yearOf = (q: Point): string => String(T.year(q.day));
  b.hand = {
    cursor: 'pointer', over: q => { const now = q ? yearOf(q) : ''; if (now !== under) { under = now; b.repaint(); } }, down: q => press(yearOf(q)), up: () => {}, pull: () => {},
    draw: r => { r.g.save(); r.g.font = '600 11px ui-sans-serif, system-ui, sans-serif'; r.g.textAlign = 'center'; r.g.textBaseline = 'middle'; for (const y of k.years) { const x0 = Math.max(0, r.x(T.at(`${y}-01-01`) - 0.5)), x1 = Math.min(r.w, r.x(T.at(`${y + 1}-01-01`) - 0.5)), id = String(y); if (id === under) { r.g.globalAlpha = 0.09; r.g.fillStyle = r.p.text; r.g.fillRect(x0, 0, x1 - x0, r.h); r.g.globalAlpha = 1; } r.g.strokeStyle = r.p.line; r.g.beginPath(); r.g.moveTo(Math.round(x0) + 0.5, r.h - 20); r.g.lineTo(Math.round(x0) + 0.5, r.h); r.g.stroke(); r.g.fillStyle = on.has(id) ? ink(r.p, k.tone ?? 'loss') : r.p.muted; r.g.fillText(r.narrow ? id.slice(2) : id, (x0 + x1) / 2, r.h - 10); } r.g.restore(); },
  };
  say(); return { root: el('div', { class: `mc-course-years${k.tone === 'accent' ? ' own' : ''}` }, ...keysOf.values()), first: [...keysOf.values()][0]!, end: () => { b.hand = null; } };
}

/** A lamp to tap, over the chart or here by its name; those that are lit stand first. */
function lamps(k: Of<'lamps'>, h: Host): Asked {
  const m = h.board.scene?.marks?.find(q => q.k === 'lamps'), lit = m?.lit ?? [], ids = INDICATORS.map(i => i.id).filter(id => k.ids.includes(id)), order = [...ids.filter(id => lit.includes(id)), ...ids.filter(id => !lit.includes(id))], take = (id: string): void => h.take({ kind: 'key', key: id }, indicator(id)!.name()); h.board.onLamp = take;
  const root = el('div', { class: 'mc-course-chips mc-course-lamps' }, ...order.map(id => { const b = key('', () => take(id), 'mc-course-chip', indicator(id)!.name()); b.append(el('i'), indicator(id)!.short()); b.dataset.is = lit.includes(id) ? 'lit' : 'out'; return b; }));
  return { root, first: root.firstElementChild as HTMLElement, end: () => { h.board.onLamp = null; } };
}

// ---- keys and cards ----------------------------------------------------------------------------------------------------------------

function keys(k: Of<'keys'>, h: Host): Asked { const root = el('div', { class: `mc-course-keys${k.keys.length > 3 ? ' many' : ''}` }, ...k.keys.map(q => key(q.words, () => h.take({ kind: 'key', key: q.key }, q.words), 'mc-course-choice'))); return { root, first: root.firstElementChild as HTMLElement, end: () => {} }; }

/** Days that nobody chooses. The key draws them, and which they were is the answer. */
function draw(k: Of<'draw'>, h: Host): Asked {
  const b = key(k.words, () => { const of = new Set<number>(); while (of.size < k.n) of.add(k.from + Math.floor(Math.random() * (k.to - k.from + 1))); const ids = [...of].sort((p, q) => p - q); h.take({ kind: 'set', ids: ids.map(String) }, list(ids.map(d => short(h.c.T, d)))); }, 'mc-course-choice');
  return { root: el('div', { class: 'mc-course-keys' }, b), first: b, none: k.none, end: () => {} };
}

/** Questions to ask of a day, so many of them; where both answers are known they stand under each. */
function cards(k: Of<'cards'>, h: Host): Asked {
  const on: string[] = [], of = new Map<string, HTMLButtonElement>(); const say = (): void => { for (const [id, b] of of) { b.classList.toggle('on', on.includes(id)); b.ariaPressed = String(on.includes(id)); } const left = k.choose - on.length; h.draft(left ? null : { a: { kind: 'set', ids: [...on] }, words: tn(k.choose, 'Go with this one', 'Ask these {n}'), said: k.choose === 1 ? k.cards.find(c => c.id === on[0])!.asks : '' }); };
  for (const c of k.cards) { const b = key('', () => { const i = on.indexOf(c.id); if (i >= 0) on.splice(i, 1); else { if (on.length >= k.choose) on.shift(); on.push(c.id); } say(); }, 'mc-course-card'); b.append(el('span', { textContent: c.asks })); if (c.second !== undefined) b.append(el('span', { class: 'mc-course-both' }, el('span', { textContent: c.says! }), el('span', { textContent: c.second }))); of.set(c.id, b); }
  say(); return { root: el('div', { class: 'mc-course-cards' }, ...(k.heads ? [el('div', { class: 'mc-course-both mc-course-heads' }, ...k.heads.map(textContent => el('span', { textContent })))] : []), ...of.values()), first: [...of.values()][0]!, none: k.none, end: () => {} };
}

// ---- edges -------------------------------------------------------------------------------------------------------------------------

/** The lowest and the highest a price may go to within a year: two lines that lie on the price of the day until they are pulled apart. */
function edges(k: Of<'edges'>, h: Host): Asked {
  const b = h.board, set: { lo: number | null; hi: number | null } = { lo: null, hi: null }, wants = (['lo', 'hi'] as const).filter(q => !k.only || k.only === q), rest = { lo: 0.94, hi: 1.065 }, at = (q: 'lo' | 'hi'): number => set[q] ?? rest[q];
  const brief = (m: number): string => k.dollars ? usd(Number((k.dollars * m).toPrecision(2))) : `×${times2(m)}`, says = (q: 'lo' | 'hi'): string => { const m = at(q); return k.dollars ? `${usd(Number((k.dollars * m).toPrecision(2)))} · ${change(m - 1)}` : `×${times2(m)} · ${change(m - 1)}`; }, tidy = (q: 'lo' | 'hi', m: number): number => clamp(Number(m.toPrecision(m < 1 ? 2 : m < 10 ? 2 : 2)), q === 'lo' ? k.from : 1.01, q === 'lo' ? 0.99 : k.to);
  const out = el('div', { class: 'mc-course-edges' }), rows = new Map(wants.map(q => { const name = q === 'lo' ? t('Lowest') : t('Highest'), value = el('b'); out.append(el('span', { class: 'mc-course-edge' }, el('span', { textContent: name }), value)); return [q, value] as const; }));
  const say = (): void => { for (const [q, v] of rows) { v.textContent = set[q] === null ? t('drag the line') : says(q); v.classList.toggle('asks', set[q] === null); } for (const [q, g] of grips) { g.ariaValueText = set[q] === null ? '' : says(q); g.ariaValueNow = at(q).toFixed(2); g.classList.toggle('asks', set[q] === null); } h.draft(wants.every(q => set[q] !== null) ? { a: { kind: 'edges', lo: set.lo ?? k.from, hi: set.hi ?? k.to }, words: wants.length > 1 ? t('Go with these edges') : t('Go with this edge'), said: wants.length > 1 ? t('{a} to {b}', { a: brief(at('lo')), b: brief(at('hi')) }) : brief(at(wants[0]!)) } : null); b.repaint(); };
  const put = (q: 'lo' | 'hi', m: number): void => { set[q] = tidy(q, m); say(); }, away: (() => void)[] = []; let held: 'lo' | 'hi' | null = null;
  const grips = new Map(wants.map(q => {
    const g = el('div', { class: `mc-course-grip ${q}`, tabIndex: 0, role: 'slider', ariaLabel: q === 'lo' ? t('The lower edge') : t('The upper edge') }); g.ariaValueMin = String(q === 'lo' ? k.from : 1); g.ariaValueMax = String(q === 'lo' ? 1 : k.to);
    g.onkeydown = e => { const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key]; if (by === undefined) return; e.preventDefault(); let m = at(q) * 1.03 ** by; if (tidy(q, m) === set[q]) m = at(q) * 1.08 ** Math.sign(by); put(q, m); };
    g.onpointerdown = e => { if (e.button > 0) return; e.preventDefault(); held = q; try { g.setPointerCapture(e.pointerId); } catch { /* gone already */ } g.focus({ preventScroll: true }); }; g.onpointermove = e => { if (held === q) { const z = b.multiples; if (z) put(q, z.at(e.clientY - b.glass.getBoundingClientRect().top)); } }; g.onpointerup = g.onpointercancel = () => { held = null; };
    away.push(b.pin(g, () => { const z = b.multiples; return z ? { x: (z.from + z.to) / 2 + Math.max(32, (z.to - z.from) * 0.08) * (q === 'lo' ? -1 : 1), y: z.y(at(q)) } : null; })); return [q, g] as const;
  }));
  const nearest = (y: number): 'lo' | 'hi' => { if (wants.length === 1) return wants[0]!; const z = b.multiples!, one = z.y(1); return set.lo !== null && set.hi !== null ? (Math.abs(z.y(set.lo) - y) < Math.abs(z.y(set.hi) - y) ? 'lo' : 'hi') : y > one ? 'lo' : 'hi'; }; let own: 'lo' | 'hi' = 'lo';
  b.hand = {
    cursor: 'ns-resize', down: q => { const z = b.multiples; if (!z) return; own = nearest(q.y); put(own, z.at(q.y)); }, pull: q => { const z = b.multiples; if (z) put(own, z.at(q.y)); }, up: () => {},
    // Between the edges no words of the chart are written: they would be crossed out as soon as an edge is pulled there.
    under: r => { const z = b.multiples; if (z && b.scene && !b.scene.blind) r.taken.push({ x0: z.from, y0: 0, x1: z.to, y1: r.h }); },
    draw: r => {
      const z = b.multiples; if (!z) return; const e: Edges = { lo: k.only === 'hi' ? k.from : at('lo'), hi: k.only === 'lo' ? k.to : at('hi') }, { g, p } = r; g.save(); g.globalAlpha = p.dark ? 0.22 : 0.12; g.fillStyle = p.ui; const top = k.only === 'lo' ? 1 : e.hi, foot = k.only === 'hi' ? 1 : e.lo; g.fillRect(z.from, z.y(top), z.to - z.from, z.y(foot) - z.y(top)); g.globalAlpha = 1; g.strokeStyle = p.ui; g.lineWidth = 2;
      for (const q of wants) { const y = Math.round(z.y(at(q))) + 0.5; if (set[q] === null) g.setLineDash([6, 4]); else g.setLineDash([]); g.beginPath(); g.moveTo(z.from, y); g.lineTo(z.to, y); g.stroke(); } g.restore();
      for (const q of wants) if (set[q] !== null) plate(r, says(q), z.from + 6, z.y(at(q)), { tone: 'accent', off: 8, sides: [q === 'lo' ? 'down' : 'up', q === 'lo' ? 'up' : 'down'], key: `edge ${q}` });
    },
  };
  say(); const known = k.cards?.filter(c => c.says !== undefined) ?? [], root = el('div', { class: 'mc-course-range2' }, ...(known.length ? [el('dl', { class: 'mc-course-known' }, ...known.flatMap(c => [el('dt', { textContent: c.asks }), el('dd', { textContent: c.says! })]))] : []), out);
  return { root, first: grips.get(wants[0]!)!, end: () => { b.hand = null; for (const f of away) f(); } };
}
const times2 = (m: number): string => m < 1 ? String(Number(m.toFixed(2))) : times(m);

// ---- two lengths at once -----------------------------------------------------------------------------------------------------------

/** A point on a field, one length across it and the other up it. The chart follows the hand, and how many pairs were looked at on the way is counted: that is what it is about. */
function pad(k: Of<'pad'>, h: Host): Asked {
  let [a, b] = k.start, moved = false, held = false; const seen = new Set<string>(), at = (r: Reach, v: number): number => (v - r.min) / (r.max - r.min), on = (r: Reach, v: number): number => clamp(r.min + Math.round((v - r.min) / r.step) * r.step, r.min, r.max);
  const field = el('div', { class: 'mc-pad', tabIndex: 0, role: 'slider', ariaLabel: t('Two lengths in days') }, ...[k.b, k.a].map((r, i) => el('span', { textContent: `${r.words}, ${tn(r.min, '{n} day', '{n} days')} ${i ? '→' : '↑'} ${r.max}` })), el('i')), reading = el('p', { class: 'mc-pad-reads' });
  const steps = ([[k.a, (by: number): void => set(a + by * k.a.step, b)], [k.b, (by: number): void => set(a, b + by * k.b.step)]] as const).map(([r, step]) => stepper(t('{what}: fewer days', { what: r.words }), t('{what}: more days', { what: r.words }), step));
  const say = (): void => {
    field.style.setProperty('--x', String(at(k.a, a))); field.style.setProperty('--y', String(at(k.b, b))); [a, b].forEach((n, i) => steps[i]!.value.replaceChildren(el('small', { textContent: [k.a, k.b][i]!.words }), tn(n, '{n} day', '{n} days'))); reading.textContent = k.reads(a, b, h.c); field.ariaValueText = `${t('{a} and {b} days', { a, b })}. ${reading.textContent}`; field.ariaValueNow = String(a);
    h.board.live(k.live(a, b, h.c)); h.draft(moved ? { a: { kind: 'pair', a, b, looked: seen.size }, words: t('That’s my signal'), said: t('{a} and {b} days', { a, b }) } : null);
  };
  const set = (x: number, y: number): void => { const was = `${a} ${b}`; [a, b] = [on(k.a, x), on(k.b, y)]; if (moved && was === `${a} ${b}`) return; moved = true; seen.add(`${a} ${b}`); say(); };
  const point = (e: PointerEvent): void => { const z = field.getBoundingClientRect(); set(k.a.min + (k.a.max - k.a.min) * (e.clientX - z.left) / z.width, k.b.min + (k.b.max - k.b.min) * (z.bottom - e.clientY) / z.height); };
  field.onpointerdown = e => { if (e.button > 0) return; held = true; try { field.setPointerCapture(e.pointerId); } catch { /* gone already */ } point(e); }; field.onpointermove = e => { if (held) point(e); }; field.onpointerup = field.onpointercancel = () => { held = false; };
  field.onkeydown = e => { const by = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], PageUp: [0, 10], PageDown: [0, -10], End: [10, 0], Home: [-10, 0] }[e.key]; if (!by) return; e.preventDefault(); const far = e.shiftKey ? 5 : 1; set(a + by[0]! * k.a.step * far, b + by[1]! * k.b.step * far); };
  say(); return { root: el('div', { class: 'mc-course-pad' }, field, reading, el('div', { class: 'mc-pad-steps' }, ...steps.map(s => s.root))), first: field, end: () => {} };
}

// ---- a sentence --------------------------------------------------------------------------------------------------------------------

/** The sentence a chapter is about, word by word: those that can be tapped are keys, and what there is to say to one stands under it. */
function sentence(k: Of<'words'>, h: Host): Asked {
  const says = el('p', { class: 'mc-course-why', ariaLive: 'polite' }), of = new Map<string, HTMLButtonElement>(), tapped = new Set(h.sentence.tapped); let passed = false;
  const mark = (id: string): void => { const p = k.parts.find(q => q.id === id)!; of.get(id)?.classList.add(p.far === 'yes' ? 'far' : 'fits'); }, line = el('p', { class: 'mc-course-sentence' }), done = (): void => h.draft({ a: { kind: 'none' }, words: passed ? t('Continue') : t('Done'), said: '' });
  k.parts.forEach((p, i) => { if (i) line.append(' '); if (!p.id) { line.append(p.text); return; } const id = p.id, b = key(p.text, () => { tapped.add(id); mark(id); says.textContent = h.sentence.tap(id); for (const q of of.values()) q.classList.remove('now'); b.classList.add('now'); done(); }, 'mc-course-word'); of.set(id, b); line.append(b); }); for (const id of tapped) mark(id);
  done(); return { root: el('div', {}, line, says), first: [...of.values()][0] ?? null, end: () => {}, last: () => { if (passed) return false; const more = h.sentence.passed(); passed = true; if (!more) return false; says.textContent = more; done(); return true; } } as Asked & { last(): boolean };
}
/** Whether a sentence still has something to say before it is done: a word that was let pass. */
export const lastWord = (a: Asked): boolean => (a as Asked & { last?: () => boolean }).last?.() ?? false;
