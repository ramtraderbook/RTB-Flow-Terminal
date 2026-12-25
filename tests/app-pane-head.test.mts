// The head every panel of a phone shares (pane-head.ts), its answers (pane-answers.ts) and the tags at its lines' ends (panes/end-tags.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { depthAnswer, evenly, shareAnswer, takersLead, takersTimes, whoAnswer } from '../src/app/pane-answers.ts';
import { changedRows, closeDrawer, EDGE, fitPieces, fitRow, GAP, KEY, openedDrawer, PaneHead, type HeadSpec, type Row } from '../src/app/pane-head.ts';
import { placeTags, short, TAG_STEP } from '../src/app/panes/end-tags.ts';
import { readPhoneStats, readSettings } from '../src/app/store.ts';
import { asPhone } from './as-phone.mts';
import { FakeElement } from './fake-dom.mts';

const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);

test('the choices give way in the order of the design, and a key is never narrower than a finger', () => {
  const full = fitRow(300, [40, 40], 120);
  assert.equal(full.form, 'full'); assert.equal(full.lead, 16); assert.equal(full.cols[0], full.cols[1], 'one width where there is room for it');
  // Each room: the slot and the answer never together wider than it, but for the last resort.
  let last = 0;
  const order = { full: 0, tight: 1, list: 2 } as const, seen = new Set<string>();
  for (let room = 420; room >= 120; room--) {
    const fit = fitRow(room, [62, 48, 55], 130);
    assert.ok(fit.cols.every(w => w >= KEY), `keys of ${KEY} px at ${room}`);
    assert.ok(order[fit.form] >= last, `the form only ever gives way as the room shrinks (${room})`); last = order[fit.form]; seen.add(fit.form);
    if (fit.form !== 'list') { assert.equal(fit.cols.length, 3); assert.ok(sum(fit.cols) + Math.ceil(130 * fit.lead / 16) <= room, `fits at ${room}`); }
    else assert.equal(fit.cols.length, 1);
  }
  assert.deepEqual([...seen], ['full', 'tight', 'list']);
});

test('short languages: two words of two signs still make keys of a finger, side by side', () => {
  const fit = fitRow(390 - 2 * EDGE - KEY - 2 * GAP, [26, 26], 90);
  assert.equal(fit.form, 'full'); assert.ok(fit.cols.every(w => w >= KEY));
});

test('a piece of the second line leaves whole, never cut', () => {
  assert.equal(fitPieces([60, 60, 30], 8, 170), 3);
  assert.equal(fitPieces([60, 60, 30], 8, 165), 2);
  assert.equal(fitPieces([60, 60, 30], 8, 59), 0);
  assert.equal(fitPieces([], 8, 0), 0);
});

test('the dot and Reset know the rows that differ from the page\'s own, and leave a row without a default alone', () => {
  const rows: Row[] = [
    { kind: 'choice', label: 'a', options: [], value: 'x', set: () => {}, base: 'x' }, { kind: 'choice', label: 'b', options: [], value: 'y', set: () => {}, base: 'x' },
    { kind: 'lever', label: 'c', on: true, set: () => {} }, { kind: 'lever', label: 'd', on: true, set: () => {}, base: false },
    { kind: 'fader', label: 'e', min: 0, max: 1, step: 0.1, value: 0.5, say: String, set: () => {}, base: 0.5 }, { kind: 'note', text: 'f' },
    { kind: 'any', label: 'g', keys: [{ id: '1', label: '1', on: true }, { id: '2', label: '2', on: false }], toggle: () => {}, reset: () => {} },
  ];
  assert.deepEqual(changedRows([null, ...rows]).map(r => 'label' in r ? r.label : ''), ['b', 'd', 'g']);
});

test('who leads is named in its colour; under 1.02 times nobody is', () => {
  assert.deepEqual(takersTimes(104, 100), { text: 'Buyers 1.04×', tone: 'bid' });
  assert.deepEqual(takersTimes(100, 150), { text: 'Sellers 1.50×', tone: 'ask' });
  assert.deepEqual(takersTimes(101, 100), evenly());
  assert.equal(takersLead(-300, 1000).tone, 'ask'); assert.deepEqual(takersLead(4, 1000), evenly());
});

test('the book\'s bids are buys; a forced long is a sale and a forced short a purchase', () => {
  assert.equal(depthAnswer(200, 100, false).lead.tone, 'bid'); assert.match(depthAnswer(200, 100, false).lead.text, /^Bids 2/);
  assert.equal(depthAnswer(100, 200, false).lead.tone, 'ask');
  assert.equal(depthAnswer(200, 100, true).lead.tone, 'ask'); assert.match(depthAnswer(200, 100, true).lead.text, /^Longs 2/);
  assert.equal(depthAnswer(100, 200, true).lead.tone, 'bid');
  assert.equal(depthAnswer(200, 100, false).lead.less, 'Bids 2.00×', 'the same in fewer words for a narrow row');
  assert.deepEqual(depthAnswer(100, 100.5, true).lead, evenly());
  assert.deepEqual(depthAnswer(200, 100, true).rest!.map(p => p.lessTone), ['ask', 'bid'], 'and without the words the colours say the same');
});

test('the long shares are one range; on both sides of a half no side leads', () => {
  assert.deepEqual(shareAnswer([55.2, 72.6]), { text: 'Longs 55–73 %', tone: 'bid' });
  assert.deepEqual(shareAnswer([30, 45]), { text: 'Shorts 55–70 %', tone: 'ask' });
  assert.deepEqual(shareAnswer([45, 60]), { text: 'Longs 45–60 %' });
  assert.deepEqual(shareAnswer([60.2, 60.4]), { text: 'Longs 60 %', tone: 'bid' });
  assert.equal(shareAnswer([]), null); assert.equal(shareAnswer([Number.NaN]), null);
});

test('open interest names nobody where no reading says who traded', () => {
  const candle = { longOpened: 10, shortOpened: 20, longClosed: 5, shortClosed: 940 } as Parameters<typeof whoAnswer>[0];
  assert.equal(whoAnswer(candle, -915, 262_000).lead.text, 'Shorts closed 940'); assert.equal(whoAnswer(candle, -915, 262_000).lead.tone, 'bid');
  assert.equal(whoAnswer(candle, -915, 262_000).lead.less, '940'); assert.deepEqual(whoAnswer(candle, -915, 262_000).lessRest![0], { text: 'Shorts closed', tone: 'bid' }, 'in a narrow row the name stands under its figure');
  const unknown = whoAnswer(null, -915, 262_000).lead;
  assert.match(unknown.text, /^Net −915/); assert.equal(unknown.tone, undefined);
  assert.equal(whoAnswer(null, 0, 262_000).lead.text, 'No change');
});

test('the tags at the lines\' ends keep apart, stay inside, and are left out where they would be a pile', () => {
  const tag = (y: number): { y: number; text: string; color: string } => ({ y, text: '1', color: '#fff' });
  const placed = placeTags([tag(100), tag(102), tag(99)], 200).map(t => t.y);
  assert.ok(placed[1]! - placed[0]! >= TAG_STEP && placed[2]! - placed[1]! >= TAG_STEP);
  const low = placeTags([tag(198), tag(199)], 200).map(t => t.y);
  assert.ok(low[1]! <= 192 && low[1]! - low[0]! >= TAG_STEP, 'lifted from the floor');
  assert.ok(placeTags([tag(-20)], 200)[0]!.y >= 8, 'and down from the top');
  assert.deepEqual(placeTags([tag(1), tag(2), tag(3), tag(4)], 50), []);
});

test('a figure in the strip has at most five characters', () => {
  assert.equal(short('262.6K'), '263K'); assert.equal(short('+4.38K'), '+4.4K'); assert.equal(short('−12.34K'), '−12K'); assert.equal(short('71.9%'), '71.9%'); assert.equal(short('99.95%'), '100%'); assert.equal(short('9.65K'), '9.65K');
  for (const text of ['262.6K', '+4.38K', '−12.34K', '1.234M', '99.95%']) assert.ok(short(text).length <= 5, text);
});

test('Bar stats\' views on a phone never touch the list somebody put together', () => {
  assert.equal(readPhoneStats('flow'), 'flow'); assert.equal(readPhoneStats('anything'), 'mine');
  const saved = { barStats: ['vol', 'cvd'], phoneStats: 'all' };
  assert.deepEqual(readSettings(saved).barStats, ['vol', 'cvd']);
  assert.deepEqual(readSettings({ ...saved, phoneStats: 'mine' }).barStats, readSettings(saved).barStats);
});

/** What the shared head uses of a page and the small one of the tests lacks. */
function furnish(): void {
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  proto.after ??= function (this: FakeElement, ...nodes: FakeElement[]) { const at = this.parent!, i = at.children.indexOf(this); for (const [k, n] of nodes.entries()) { n.parent = at; at.children.splice(i + 1 + k, 0, n); } };
  proto.insertAdjacentHTML ??= () => {}; proto.setPointerCapture ??= () => {};
  const g = globalThis as Record<string, unknown>;
  // The row is measured once, as wide as the screen, as soon as it is watched.
  g.ResizeObserver = class { constructor(private readonly told: (e: unknown[]) => void) {} observe(): void { this.told([{ contentRect: { width: 370 } }]); } disconnect(): void {} };
  (document.body as unknown as FakeElement).append(new FakeElement('MAIN'));
  g.HTMLButtonElement ??= FakeElement; g.HTMLSelectElement ??= class {}; g.getComputedStyle ??= () => ({ fontFamily: 'sans-serif', color: '#fff' });
}

test('a pane\'s head on a phone: one is chosen at a time, the pane\'s own setting is what changes, and one drawer is open', () => asPhone(() => {
  furnish();
  const page = document.body as unknown as FakeElement, make = (name: string): { head: PaneHead; root: FakeElement; state: { view: string; wrote: string[] } } => {
    const root = new FakeElement('SECTION'), before = new FakeElement('HEADER'), state = { view: 'cvd', wrote: [] as string[] };
    root.append(before); page.append(root);
    root.getBoundingClientRect = () => ({ left: 0, top: 500, right: 390, bottom: 800, width: 390, height: 300 });      // a pane of no size counts as gone
    const spec: HeadSpec = { name, slot: { label: 'Show', options: () => [{ value: 'cvd', label: 'CVD' }, { value: 'bars', label: 'Delta' }, { value: 'who', label: 'NL/NS' }], value: () => state.view, set: v => { state.view = v; state.wrote.push(v); } },
      rows: () => [{ kind: 'lever', label: 'Table', on: true, set: () => {}, base: true }], help: 'delta', reading: () => ({ rows: [{ name: 'Bought', cells: ['1'] }] }) };
    return { head: new PaneHead(root as unknown as HTMLElement, before as unknown as HTMLElement, spec), root, state };
  };
  const a = make('One'), b = make('Two'), keys = (r: FakeElement): FakeElement[] => r.all().filter(e => e.getAttribute('role') === 'radio'), lit = (r: FakeElement): number[] => keys(r).flatMap((k, i) => (k as unknown as { ariaChecked: string }).ariaChecked === 'true' ? [i] : []);
  assert.equal(keys(a.root).length, 3); assert.deepEqual(lit(a.root), [0]);
  keys(a.root)[2]!.click();
  assert.deepEqual(a.state.wrote, ['who']); assert.deepEqual(lit(a.root), [2], 'the one pressed, and no other');
  keys(a.root)[2]!.click(); assert.deepEqual(a.state.wrote, ['who'], 'the one that is on already is not set again');
  a.state.view = 'bars'; a.head.sync(); assert.deepEqual(lit(a.root), [1], 'changed elsewhere, it follows');
  assert.deepEqual(b.state.wrote, []); assert.deepEqual(lit(b.root), [0]);

  a.head.open('settings'); const first = openedDrawer()!; assert.equal(first.kind, 'settings');
  b.head.open('reading'); assert.equal(openedDrawer()!.kind, 'reading'); assert.notEqual(openedDrawer(), first);
  assert.equal(page.all().filter(e => e.classList.contains('ph-drawer')).length, 1, 'never two at once');
  b.head.toggle('reading', b.head.answer); assert.equal(openedDrawer(), null, 'a second press closes it');
  a.head.open('settings'); closeDrawer(); assert.equal(openedDrawer(), null);
  a.head.dispose(); b.head.dispose();
}));

test('what a pane says is written only where it changed', () => asPhone(() => {
  furnish();
  const root = new FakeElement('SECTION'), before = new FakeElement('HEADER'); root.append(before); (document.body as unknown as FakeElement).append(root);
  const head = new PaneHead(root as unknown as HTMLElement, before as unknown as HTMLElement, { name: 'One', rows: () => [], help: 'delta' });
  let wrote = 0;
  const lead = root.querySelector('.ph-lead')!.firstElementChild!, text = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'textContent')!;
  Object.defineProperty(lead, 'textContent', { get() { return text.get!.call(this); }, set(v: string) { wrote++; text.set!.call(this, v); } });
  for (let k = 0; k < 5; k++) head.say({ lead: { text: 'Buyers 1.04×', tone: 'bid' }, rest: [{ text: 'CVD +5K' }] });
  assert.equal(wrote, 1); assert.equal(lead.textContent, 'Buyers 1.04×');
  head.nothing(); assert.equal(lead.textContent, '–'); assert.equal(wrote, 2);
  head.dispose();
}));
