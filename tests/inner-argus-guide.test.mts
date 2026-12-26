// Argus in the Guide: its page is there for the members of its plan alone, and its moving figures fit their words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS, bookOf, sectionsOf, sectionsShown, type Section } from '../src/app/guide/content.ts';
import { SCENES } from '../src/app/guide/figures.ts';
import { buildIndex, entriesOf, search } from '../src/app/guide/search.ts';
import { HELP } from '../src/app/help.ts';
import { argusHelp } from '../src/app/inner/argus-help.ts';

const ids = (sections: readonly Section[]): string[] => sections.map(s => s.id), PROMISES = /\bwill\b|\bsignal|accura|\bquiet\b|\bbuy\b|\bsell\b|\bprofit|\bcockpit\b/i;
const page = SECTIONS.find(s => s.id === 'argus')!, texts = page.blocks.flatMap(b => b.t === 'keys' ? b.rows.flat() : b.t === 'list' ? b.items : b.t === 'fig' ? [b.caption] : [b.text]);
interface Written { readonly text: string; readonly left: number; readonly right: number; readonly y: number; readonly size: number }
/** The words a figure writes, each with its box, on a canvas that measures half an em a letter (a digit and a bold one a little more). */
function written(w: number, u: number, id: 'argus' | 'argus-stripe' = 'argus'): Written[] {
  const out: Written[] = [], set: Record<string, unknown> = { font: '400 10px x', textAlign: 'left' }, size = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(set.font))![1]), wide = (s: string): number => s.length * size() * (/^[67]00/.test(String(set.font)) ? 0.56 : 0.52);
  const g = new Proxy({}, {
    get: (_, key) => key === 'measureText' ? (s: string) => ({ width: wide(s) }) : key === 'fillText' ? (text: string, x: number, y: number) => { const n = wide(text), left = set.textAlign === 'right' ? x - n : set.textAlign === 'center' ? x - n / 2 : x; out.push({ text, left, right: left + n, y, size: size() }); } : set[String(key)] ?? (() => undefined),
    set: (_, key, value) => { set[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  SCENES[id].draw(g, w, SCENES[id].height, u, { bg: '#fff', panel: '#fff', text: '#000', muted: '#777', line: '#ddd', bid: '#00f', ask: '#f60', ui: '#26f', plus: '#8a3ffc', dark: false, lut: new Uint8Array(1024) }, null); return out;
}

test('its page is shown, listed, searched and counted for a membership that opens it, and for nobody else', () => {
  assert.ok(ids(sectionsShown(true, true)).includes('argus')); for (const shown of [sectionsShown(true), sectionsShown(true, false), sectionsShown(false), sectionsOf('live', true), sectionsOf('macro', true, true)]) assert.ok(!ids(shown).includes('argus'));
  assert.deepEqual(ids(sectionsShown(true, true).filter(s => !s.members)), ids(sectionsShown(true, false)), 'and changes nothing else'); assert.equal(bookOf('argus'), 'live');
  const found = (sections: readonly Section[]): string[] => search(buildIndex(entriesOf(sections)), 'argus').map(f => sections[f.section]!.id); assert.ok(!found(sectionsShown(true, false)).includes('argus')); assert.equal(found(sectionsShown(true, true))[0], 'argus');
});
test('nothing else in the Guide or behind a "?" names it, but for the chapter on messages, which calls the warnings what their switch does and says where that switch is; its own "?" leads to its page', () => {
  assert.doesNotMatch(JSON.stringify(SECTIONS.filter(s => s !== page && s.id !== 'messages')), /argus/i); const said = SECTIONS.find(s => s.id === 'messages')!.blocks.flatMap(b => b.t === 'list' ? b.items : b.t === 'keys' ? b.rows.map(r => r[0]) : [JSON.stringify(b)]);
  assert.deepEqual(said.filter(x => /argus/i.test(x)).map(x => x.split('.')[0]), ['Argus warnings', '**Where the switches are']); assert.doesNotMatch(JSON.stringify(HELP), /argus/i); assert.equal(argusHelp().guide, page.id);
  assert.ok(page.blocks.some(b => b.t === 'fig' && b.id === 'argus')); assert.ok(argusHelp().sections!.some(s => s.figure));
});
test('neither the page nor a figure promises anything or gives a direction', () => { for (const text of [page.title, ...texts, ...[0, 0.08, 0.13, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.95].flatMap(u => [...written(600, u), ...written(600, u, 'argus-stripe')].map(s => s.text))]) assert.doesNotMatch(text, PROMISES, text); });
test('the figures\' words keep to their room and to themselves, in a help panel, on a phone and in the Guide', () => {
  for (const id of ['argus', 'argus-stripe'] as const) for (const w of [280, 318, 341, 640]) for (let u = 0; u <= 1; u += 0.01) {
    const all = written(w, u, id); for (const s of all) assert.ok(s.left >= 0 && s.right <= w && s.y > 0 && s.y < SCENES[id].height, `${w} px, ${u.toFixed(2)}: "${s.text}" is cut off`);
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.right <= b.left || b.right <= a.left || Math.abs(a.y - b.y) >= (a.size + b.size) / 2 - 0.5, `${w} px, ${u.toFixed(2)}: "${a.text}" and "${b.text}" overlap`);
  }
});
test('it shows a warning and the bigger hour after it, up and then down, and rests with both; it spends no word on a warning that did not come true', () => {
  const names = ['It rises', 'It falls'], seen = (u: number): string[] => names.filter(n => written(600, u).some(s => s.text === n)); assert.deepEqual([0.05, 0.2, 0.4, 0.7].map(u => seen(u).length), [0, 0, 1, 2]);
  const rest = written(600, SCENES.argus.rest).map(s => s.text); for (const n of names) assert.ok(rest.includes(n)); assert.deepEqual(rest.filter(s => / %$/.test(s)), ['0.4 %', '1.3 %', '1.3 %']);
  assert.ok(!rest.some(s => /^\d+$/.test(s)), 'no minutes are left on the clock'); assert.ok(written(600, 0.2).some(s => s.text === '60')); assert.ok(written(600, 0.595).some(s => /^\d\d$/.test(s.text)), 'wound up again for the next');
  for (let u = 0; u <= 1; u += 0.02) for (const s of written(600, u)) assert.doesNotMatch(s.text, /came true|come true|hollow/i);
});
test('the stripe\'s figure tells its six parts in order, and rests with the list open', () => {
  const said = [0.03, 0.15, 0.35, 0.55, 0.75, 0.95].map(u => written(640, u, 'argus-stripe')[0]!.text), at = written(640, SCENES['argus-stripe'].rest, 'argus-stripe').map(s => s.text); assert.equal(new Set(said).size, 6);
  assert.ok(page.blocks.some(b => b.t === 'fig' && b.id === 'argus-stripe')); for (const text of ['Recent anomalies', 'Many Bitcoin longs liquidated', '−0.60 % in 1 min', 'Heavy Bitcoin selling in perpetuals', '−0.50 % in 1 min']) assert.ok(at.includes(text), text);
  assert.ok(!written(640, 0.4, 'argus-stripe').some(s => s.text === 'Recent anomalies'), 'shut before the press'); assert.ok(!written(640, 0.8, 'argus-stripe').some(s => s.text === 'Recent anomalies'), 'and once it was read');
});
