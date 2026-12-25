import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DoubleTap, PhoneFull } from '../src/app/phone-full.ts';

/** A phone's history and page: entries with a state each, Back and Forward as a browser does them (later, with `popstate`). */
function rig(state: unknown = null) {
  const entries: unknown[] = [state]; let at = 0, allowed = true;
  const log: string[] = [], waiting: (() => void)[] = [];
  const history = {
    get state() { return entries[at]; },
    pushState(s: unknown) { entries.splice(at + 1); entries.push(s); at++; },
    replaceState(s: unknown) { entries[at] = s; },
    // Never stopped at the first entry: one step too many leaves the page, and has to show here.
    back() { waiting.push(() => { at--; full.popped(); }); },
  };
  const full: PhoneFull = new PhoneFull({ allowed: () => allowed, apply: on => { log.push(on ? 'on' : 'off'); }, history });
  return {
    full, log, entries, get at() { return at; }, allow(v: boolean) { allowed = v; },
    settle() { for (const go of waiting.splice(0)) go(); },
    go(by: number) { at += by; full.popped(); },
  };
}

test('the ladder fills the screen with one entry of the history, and Back gives the page back', () => {
  const r = rig();
  r.full.toggle();
  assert.equal(r.full.on, true); assert.equal(r.entries.length, 2); assert.equal(r.at, 1);
  r.go(-1);
  assert.equal(r.full.on, false); assert.deepEqual(r.log, ['on', 'off']);
  r.go(1);
  assert.equal(r.full.on, true, 'Forward fills it again');
});

test('given back by the key or a double tap, its entry goes too, so Back is never pressed for nothing', () => {
  const r = rig();
  for (let i = 0; i < 3; i++) { r.full.toggle(); r.full.toggle(); assert.equal(r.full.on, false, 'at once, before the history has moved'); r.settle(); assert.equal(r.at, 0); }
  assert.equal(r.entries.length, 2, 'three times there and back leave one entry ahead, not three behind');
  assert.deepEqual(r.log, ['on', 'off', 'on', 'off', 'on', 'off']);
});

test('pressed again before the browser has gone back: it stays as the last press left it, with one entry', () => {
  const r = rig();
  r.full.toggle(); r.full.toggle(); r.full.toggle();
  assert.equal(r.full.on, true); r.settle();
  assert.equal(r.full.on, true, 'not given back by the step of the press before'); assert.equal(r.at, 1);
  r.full.toggle(); r.full.toggle(); r.full.toggle(); r.settle();
  assert.equal(r.full.on, false); assert.equal(r.at, 0, 'one step back, not two');
  r.full.toggle(); r.go(-1);
  assert.equal(r.full.on, false, 'and Back works after it');
});

test('what cannot fill the screen does not: another tab or a desktop window gives the page back, turning the phone changes nothing', () => {
  const r = rig();
  r.allow(false); r.full.toggle();
  assert.equal(r.full.on, false); assert.equal(r.entries.length, 1, 'no entry for a press that did nothing');
  r.allow(true); r.full.toggle(); r.full.sync();
  assert.equal(r.full.on, true);
  r.allow(false); r.full.sync(); r.settle();
  assert.equal(r.full.on, false); assert.equal(r.at, 0);
  r.go(1);
  assert.equal(r.full.on, false, 'Forward while another tab is open fills nothing');
  r.allow(true); r.full.toggle();
  assert.equal(r.entries.length, 2, 'the entry it stands on is its own already');
  r.full.leave(); r.settle(); assert.equal(r.at, 0);
});

test('never saved: a page loaded on a marked entry opens as always and drops the mark; another state is left alone', () => {
  const r = rig({ liqFull: true });
  assert.equal(r.full.on, false); assert.deepEqual(r.log, []); assert.equal(r.entries[0], null);
  const other = { some: 'state' };
  assert.equal(rig(other).entries[0], other);
  for (const odd of [null, undefined, 1, 'liqFull', { liqFull: 'true' }]) { const p = rig(); p.entries[0] = odd; p.full.popped(); assert.equal(p.full.on, false, JSON.stringify(odd)); }
});

/** A canvas's presses: a clock moved by hand, and what each double tap was handed. */
function taps() {
  let now = 0, read: number | null = null; const timers = new Map<number, { at: number; fn: () => void }>(), doubles: (number | null)[] = []; let next = 1;
  const d = new DoubleTap<number>(before => { doubles.push(before); read = before; }, { setTimer: (fn, ms) => { timers.set(next, { at: now + ms, fn }); return next++; }, clearTimer: id => { timers.delete(id as number); } });
  const pass = (ms: number): void => { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); } };
  const e = (x: number, y: number, id = 1, button = 0) => ({ pointerId: id, clientX: x, clientY: y, timeStamp: now, button });
  return {
    doubles, pass, d, e, get read() { return read; },
    /** A press that reads `price` as it lands (the ladder's own rule), held `ms`. */
    tap(x: number, y: number, price: number, ms = 40, button = 0) { d.down(e(x, y, 1, button), read); read = price; pass(ms); d.up(e(x, y)); },
  };
}

test('two quick taps in one place are a double tap, handed what was read before the first of them', () => {
  const t = taps();
  t.tap(100, 300, 61_000); t.pass(100); t.tap(106, 296, 61_010);
  assert.deepEqual(t.doubles, [null]); assert.equal(t.read, null, 'nothing was read before, nothing stays read');
  t.pass(1_000); t.tap(100, 200, 62_000); t.pass(1_000); t.tap(100, 400, 60_000); t.pass(100); t.tap(100, 400, 60_000);
  assert.deepEqual(t.doubles, [null, 62_000], 'the price read before stays read');
});

test('slow, apart, dragged, held or with another button: two taps as before', () => {
  const t = taps();
  t.tap(100, 300, 1); t.pass(400); t.tap(100, 300, 2); t.pass(1_000);
  t.tap(100, 300, 3); t.pass(80); t.tap(100, 330, 4); t.pass(1_000);
  t.tap(100, 300, 5); t.pass(80); t.d.down(t.e(100, 300), 5); t.d.move(t.e(100, 340)); t.d.up(t.e(100, 340)); t.pass(1_000);
  t.tap(100, 300, 6, 600); t.pass(80); t.tap(100, 300, 7); t.pass(1_000);
  t.tap(100, 300, 8, 40, 2); t.pass(80); t.tap(100, 300, 9, 40, 2); t.pass(1_000);
  t.tap(100, 300, 10); t.pass(80); t.d.down(t.e(100, 300), 10); t.d.cancel(t.e(100, 300)); t.pass(1_000);
  assert.deepEqual(t.doubles, []);
  t.tap(100, 300, 11); t.pass(80); t.tap(100, 300, 12); t.pass(80); t.tap(100, 300, 13);
  assert.equal(t.doubles.length, 1, 'a third tap begins again');
  t.pass(1_000); t.tap(100, 300, 14); t.pass(340); t.tap(100, 300, 15);
  assert.equal(t.doubles.length, 2, 'a slower hand\'s, 380 ms from lift to lift');
});

test('the ladder asks before anything else about a press, so it works with nothing drawn, and the lift presses nothing that comes back', () => {
  const pane = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), css = fs.readFileSync('src/app/mobile.css', 'utf8');
  const down = pane.slice(pane.indexOf("addEventListener('pointerdown'"), pane.indexOf("addEventListener('pointermove'"));
  assert.ok(down.indexOf('taps.down(e, this.#probe)') > 0 && down.indexOf('taps.down(e, this.#probe)') < down.indexOf('if (at === null) return;'));
  assert.match(pane, /addEventListener\('touchend', e => \{ if \(turned && e\.cancelable\) e\.preventDefault\(\); turned = false; \}, \{ passive: false \}\)/);
  // The warnings under the buttons stay when the buttons go, and the layer keeps clear of the notch and the home bar on all four sides.
  assert.match(css, /html\[data-full\] \.pane\.liq :is\(\.liq-groups, \.liq-what, \.liq-flash\) \{ display: none; \}/);
  const layer = /html\[data-full\] main\[data-tab="liq"\] > \.pane\.liq \{[^}]*\}/.exec(css)?.[0] ?? '';
  for (const side of ['top', 'right', 'bottom', 'left']) assert.ok(layer.includes(`env(safe-area-inset-${side}`), side);
});

test('a person can learn of it: the key says what it does, the help says it on a phone alone, the guide lists the double tap', () => {
  const help = fs.readFileSync('src/app/help.ts', 'utf8'), pane = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), guide = fs.readFileSync('src/app/guide/content.ts', 'utf8');
  // What the phone's map shows comes first (2026-12-23), then the Liq tab's own, said to be the Liq tab's.
  assert.match(help, /phone: \[t\('On a phone held upright, the map shows the levels as lanes[^\n]*'\),\s*t\('On the Liq tab, double-tap the chart, or tap the key with four corners/, 'the same help opens from Settings on the Map tab, where a double tap goes back to the live edge');
  assert.match(help, /if \(topic\.phone && isPhone\(\)\) body\.append\(\.\.\.topic\.phone\.map\(note\)\);/, 'a desktop has no such key');
  assert.match(pane, /const words = this\.#full \? t\('Bring the buttons back'\) : t\('Fill the whole screen'\);/);
  assert.ok(!/replaceState\(null/.test(fs.readFileSync('src/app/guide/guide.ts', 'utf8')), 'the guide writes the address and keeps the entry\'s mark');
  assert.match(fs.readFileSync('src/app/main.ts', 'utf8'), /liqFull\.on && !e\.defaultPrevented && !document\.querySelector\('dialog\[open\]'\)/, 'Esc is the open dialog\'s first');
  assert.match(guide, /\*\*Double-tap the Liq tab\\'s chart\*\*/);
});
