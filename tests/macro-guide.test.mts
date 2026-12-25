// The two guides in one window: what stands in each, and the way from a line of the Macro view's to the tour that shows it and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register, type LoadHook } from 'node:module';
import { SECTIONS, bookOf, readingMinutes, sectionsOf, type Block } from '../src/app/guide/content.ts';
import { setMacroTours, setTourStarter } from '../src/app/help.ts';
import { LOOKS, STORY, type SceneId } from '../src/app/macro/tour/scenes.ts';
import { CHAPTERS } from '../src/app/macro/course/play.ts';
import { LIFE, LIFE_DAYS, LIFE_TOP, ORDER, PLACES, TURNS, macroParts, partText, partTitle } from '../src/app/guide/macro-map.ts';
import { INDICATORS } from '../src/app/macro/catalog.ts';
import { VOTERS, votersOf } from '../src/app/macro/together.ts';
import { horizonInPlus, plusTiers } from '../src/app/plus/config.ts';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';

const tiers = plusTiers(), own = import.meta.url.endsWith('.mts') ? 'ts' : 'js';
/** `import.meta.glob`, by which the guide finds its language packs, is the bundler's: here it finds none, and the guide is in English. */
const load: LoadHook = async (url, context, next) => {
  const loaded = await next(url, context);
  return /\/app\/guide\/guide\.[jt]s$/.test(url) ? { ...loaded, source: `import.meta.glob = () => ({});${String(loaded.source)}` } : loaded;
};
register(`data:text/javascript,${encodeURIComponent(`export const load = ${load.toString()};`)}`);
const tick = (): Promise<void> => new Promise(done => setTimeout(done, 5));

/** The guide on a page of stand-ins, with what it asks of one besides fake-dom's. */
async function withGuide(view: 'live' | 'macro', look: (g: { page: FakePage; open(section?: string, at?: string): Promise<void>; dialog(): FakeElement }) => Promise<void>): Promise<void> {
  const page = new FakePage(), uninstall = page.install(), g = globalThis as unknown as Record<string, unknown>, kept = new Map<string, unknown>();
  class Watcher { observe(): void { /* never on screen */ } disconnect(): void { /* nothing watched */ } }
  class Option extends FakeElement { constructor(text = '', value = '') { super('OPTION'); this.textContent = text; this.value = value; } }
  const more = { Option, IntersectionObserver: Watcher, ResizeObserver: Watcher, queueMicrotask() { /* a picture's first painting */ }, requestAnimationFrame: (f: () => void) => setTimeout(f, 0), location: { hash: '', pathname: '/', search: '' }, history: { state: null, replaceState() { /* the address */ } } };
  for (const [name, value] of Object.entries(more)) { kept.set(name, g[name]); g[name] = value; }
  Object.assign(document, { createDocumentFragment: () => new FakeElement('#FRAGMENT'), createTextNode: (text: string) => text });
  const root = (document as unknown as { documentElement: { dataset: Record<string, string> } }).documentElement, was = root.dataset.view; if (view === 'macro') root.dataset.view = 'macro'; else delete root.dataset.view;
  Object.assign(window, { addEventListener() { /* a resize */ }, removeEventListener() { /* a resize */ } });
  Object.assign(FakeElement.prototype, {
    before(this: FakeElement, node: FakeElement) { this.parent!.append(node); },
    toggleAttribute(this: FakeElement, name: string, on: boolean) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); },
    showModal(this: FakeElement) { this.show(); }, scrollTo() { /* where it goes is the browser's */ }, scrollIntoView() { /* the same */ },
  });
  try {
    const { openGuide } = await import(new URL(`../src/app/guide/guide.${own}`, import.meta.url).href) as typeof import('../src/app/guide/guide.ts');
    await look({ page, open: async (section, at) => { await openGuide(section, at); await tick(); }, dialog: () => { const d = page.body.querySelector('dialog.guide'); assert.ok(d, 'the guide is open'); return d; } });
  } finally { page.body.querySelector('dialog.guide .guide-x')?.click(); if (was === undefined) delete root.dataset.view; else root.dataset.view = was; for (const [name, value] of kept) g[name] = value; uninstall(); }
}
const said = (d: FakeElement): string[] => d.querySelectorAll('.guide-link').map(a => a.textContent);
const shown = (d: FakeElement): string[] => d.querySelectorAll('.guide-section').filter(s => !s.hidden).map(s => s.id.replace('guide-', ''));

/** Every "Show me" of the guide, with the line it stands at. */
const shows = SECTIONS.flatMap(s => s.blocks.flatMap((b: Block) => b.t === 'p' && b.show ? [{ section: s.id, part: b.show, line: b.text }] : b.t === 'list' && b.show ? Object.entries(b.show).map(([i, part]) => ({ section: s.id, part, line: b.items[Number(i)] })) : []));

test('each view has a guide of its own, and only what is true of both stands in both', () => {
  const live = sectionsOf('live', true).map(s => s.id), macro = sectionsOf('macro', true).map(s => s.id);
  assert.deepEqual(macro, ['macro-tour', 'macro', 'macro-try', 'macro-chart', 'macro-cost', 'macro-dials', 'macro-all', 'macro-compass', ...(horizonInPlus() ? ['macro-horizon'] : []), 'macro-tools', 'my-data']); assert.deepEqual(live.filter(id => macro.includes(id)), ['my-data']); assert.equal(live[0], 'start');
  assert.equal(live.length + macro.length - 1, SECTIONS.filter(s => !s.members).length, 'none is lost, but what is for some members alone'); for (const b of ['live', 'macro'] as const) assert.ok(sectionsOf(b, true)[0]!.part, 'its contents begin with a heading');
  assert.equal(bookOf('macro-dials'), 'macro'); assert.equal(bookOf('my-data', 'macro'), 'macro'); assert.equal(bookOf('my-data'), 'live'); assert.equal(bookOf('heatmap', 'macro'), 'live');
  // Long enough to say what each part is for, short enough for one sitting; the page itself teaches first (the tour, the course).
  const minutes = readingMinutes(sectionsOf('macro', true)); assert.ok(minutes >= 5 && minutes <= 20, `${minutes} minutes`);
});

test('the numbers in the chapter on all signals are those of the page', () => {
  const s = SECTIONS.find(q => q.id === 'macro-all')!, first = s.blocks[0]!, last = s.blocks.at(-1)!; assert.ok(first.t === 'p' && last.t === 'note'); const has = (text: string, ...words: string[]): void => { for (const w of words) assert.ok(text.includes(w), w); };
  has(first.text, `${VOTERS.length} of the ${INDICATORS.length} indicators`, `The other ${INDICATORS.length - VOTERS.length} have no vote`); has(last.text, `of the ${VOTERS.length} signals`); const list = s.blocks[1]!; assert.ok(list.t === 'list'); assert.equal(votersOf('cost').length, 14); assert.equal(votersOf('miners').length, 2); has(list.items[0]!, 'fourteen signals', 'the two about miners');
});

test('every "Show me" stands at a line, names a part of the tour, and whatever the tour can show by itself has one', () => {
  const parts = new Set<SceneId>([...STORY, ...Object.values(LOOKS)].map(s => s.id));
  for (const s of shows) { assert.ok(parts.has(s.part), `${s.part} is a part of the tour`); assert.ok(s.line, `${s.section}: ${s.part} stands at a line that is there`); assert.notEqual(bookOf(s.section, 'macro'), 'live', `${s.section} is in the Macro view's guide`); }
  const has = new Set(shows.map(s => s.part)); for (const id of ['life', 'coins', 'then', 'before', ...Object.keys(LOOKS)] as SceneId[]) assert.ok(has.has(id), `${id} is shown from the guide`);
});

test('it opens at the guide to the view that shows, turns to the other, and finds things in both', async () => {
  setMacroTours({ play: () => {}, can: () => true, course: () => {} });
  await withGuide('macro', async ({ open, dialog }) => {
    await open(); const d = dialog(); assert.deepEqual(shown(d), sectionsOf('macro', tiers).map(s => s.id)); assert.equal(said(d).length, sectionsOf('macro', tiers).length); assert.match(said(d)[0]!, /^1The tour/);
    assert.deepEqual(d.querySelectorAll('.guide-books button').map(b => [b.textContent, b.getAttribute('aria-pressed')]), [['Live', 'false'], ['Macro', 'true']]);
    d.querySelectorAll('.guide-books button')[0]!.click(); assert.deepEqual(shown(d), sectionsOf('live', tiers).map(s => s.id)); assert.match(said(d)[0]!, /^1Start here/); assert.match(d.querySelector('.sub')!.textContent, /Pictures move/);
    // A chapter of both has its number in the guide it is read in.
    const num = (): string => d.querySelector('#guide-my-data')!.querySelector('.num')!.textContent; assert.equal(Number(num()), sectionsOf('live', tiers).findIndex(s => s.id === 'my-data') + 1);
    const find = d.querySelector('.guide-q')!; find.value = 'thermocap'; find.dispatchEvent(new FakeEvent('input')); const hit = d.querySelector('.guide-hit')!; assert.match(hit.textContent, /In the Macro view/, 'one of the other view says so');
    hit.click(); assert.equal(d.dataset.book, 'macro'); assert.deepEqual(shown(d), sectionsOf('macro', tiers).map(s => s.id)); assert.equal(Number(num()), sectionsOf('macro', tiers).findIndex(s => s.id === 'my-data') + 1);
  });
  await withGuide('live', async ({ open, dialog }) => { await open(); assert.equal(dialog().dataset.book, 'live'); await open('macro-cost'); assert.equal(dialog().dataset.book, 'macro', 'asked for a chapter of the other, it turns to it'); });
});

test('what the guide says of the course is what the course is', () => {
  const told = SECTIONS.find(s => s.id === 'macro-tour')!.blocks.flatMap(b => b.t === 'p' && b.go === 'course' ? [b.text] : []); assert.equal(told.length, 1);
  assert.doesNotMatch(told[0]!, /(\d+|six|seven|eight|nine|ten|eleven|twelve|\w+teen) chapters/i, 'the course grows'); assert.ok(CHAPTERS.some(c => told[0]!.includes(`“${c.belief()}”`)), 'the sentence it names is one of theirs');
});

test('"Show me" makes way for the tour, and the key there leads back to the same line', async () => {
  const played: { part: SceneId | undefined; back: (() => void) | undefined }[] = []; let live = 0; setTourStarter(() => { live++; });
  let courses = 0; setMacroTours({ play: (part, back) => { played.push({ part, back }); }, can: part => part !== 'compass', course: () => { courses++; } });
  await withGuide('macro', async ({ page, open, dialog }) => {
    await open(); const keys = (): FakeElement[] => dialog().querySelectorAll('.guide-show'); assert.equal(keys().length, shows.filter(s => s.part !== 'compass').length, 'none that would show nothing here');
    const key = keys().find(k => /magnet/i.test(k.parent!.textContent))!, line = key.parent!.dataset.b; key.click();
    assert.equal(page.body.querySelector('dialog.guide'), null, 'the guide is out of the way'); assert.equal(played[0]?.part, 'ruler');
    await open('macro-tools', line); const lit = dialog().querySelectorAll('.flash'); assert.deepEqual(lit.map(e => e.dataset.b), [line]);
    // The tour's own key: that of the view whose guide is open. The live view's stands at the top; this one's is the first thing in its guide, beside the course's.
    const head = (): FakeElement => dialog().querySelector('.guide-head .guide-tour')!, first = (): FakeElement[] => dialog().querySelector('#guide-macro-tour')!.querySelectorAll('button');
    assert.equal(head().hidden, true); assert.deepEqual(first().map(b => b.textContent), ['Take the tour', 'Take the course']); first()[0]!.click(); assert.equal(played.length, 2); assert.equal(played[1]!.part, undefined); assert.equal(live, 0); assert.equal(page.body.querySelector('dialog.guide'), null);
    await open(); first()[1]!.click(); assert.equal(courses, 1); assert.equal(played.length, 2); assert.equal(page.body.querySelector('dialog.guide'), null, 'the guide is out of the way of the course too');
    await open('start'); assert.equal(head().hidden, false); head().click(); assert.equal(live, 1); assert.equal(played.length, 2);
  });
});

test('the picture of the page: its parts lie beside one another in every width, and its dials answer the days the hand rests on', () => {
  for (const [w, h] of [[280, 360], [356, 360], [459, 360], [460, 360], [706, 360], [1000, 360]] as const) {
    const parts = Object.values(macroParts(w, h)); assert.equal(parts.length, ORDER.length); assert.deepEqual(new Set(ORDER.map(o => o.id)).size, parts.length);
    for (const p of parts) { assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= w && p.y + p.h <= h && p.w >= 20 && p.h >= 20, `${p.id} at ${w}`); assert.ok(partTitle(p.id) && partText(p.id).length < 220);
      for (const q of parts) assert.ok(q === p || q.x >= p.x + p.w || p.x >= q.x + q.w || q.y >= p.y + p.h || p.y >= q.y + q.h, `${p.id} and ${q.id} at ${w}`); }
  }
  assert.equal(LIFE.length, LIFE_DAYS + 1); assert.ok(Math.max(...LIFE) < LIFE_TOP); assert.equal(TURNS.length, 8); assert.deepEqual([...TURNS].sort((a, b) => a - b), [...TURNS]);
  const at = (day: number, high: boolean): number => PLACES.filter(q => high ? q[day]! >= 0.95 : q[day]! <= 0.05).length;
  for (const { id, turn } of ORDER) if (turn !== null) assert.ok(at(TURNS[turn]!, turn % 2 === 0) >= 4 && at(TURNS[turn]!, turn % 2 === 1) === 0, `${id}: ${at(TURNS[turn]!, turn % 2 === 0)} of ${PLACES.length}`);
});
