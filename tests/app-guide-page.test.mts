// The guide opened whole, on a page of stand-ins: the elements it builds. (What it says and what its pictures draw is app-guide.test.mts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { register, type LoadHook } from 'node:module';
import { sectionsShown } from '../src/app/guide/content.ts';
import { plusTiers } from '../src/app/plus/config.ts';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';

/** `import.meta.glob`, by which the guide finds its language packs, is the bundler's: here it finds none, and the guide is in English. */
const load: LoadHook = async (url, context, next) => {
  const loaded = await next(url, context);
  return url.endsWith('/app/guide/guide.js') ? { ...loaded, source: `import.meta.glob = () => ({});${loaded.source}` } : loaded;
};
register(`data:text/javascript,${encodeURIComponent(`export const load = ${load.toString()};`)}`);

/** Open the guide and hand over its dialog, on fake-dom's page with what the guide asks of one besides; its pictures stand there unpainted. */
async function withGuide(look: (dialog: FakeElement) => void): Promise<void> {
  const page = new FakePage(), uninstall = page.install(), g = globalThis as unknown as Record<string, unknown>, kept = new Map<string, unknown>();
  class Watcher { observe(): void { /* never on screen */ } disconnect(): void { /* nothing watched */ } }
  class Option extends FakeElement { constructor(text = '', value = '') { super('OPTION'); this.textContent = text; this.value = value; } }
  const more = { Option, IntersectionObserver: Watcher, ResizeObserver: Watcher, queueMicrotask() { /* a picture's first painting */ }, location: { hash: '', pathname: '/', search: '' }, history: { state: null, replaceState() { /* the address */ } } };
  for (const [name, value] of Object.entries(more)) { kept.set(name, g[name]); g[name] = value; }
  Object.assign(document, { createDocumentFragment: () => new FakeElement('#FRAGMENT') });
  Object.assign(window, { addEventListener() { /* a resize */ }, removeEventListener() { /* a resize */ } });
  Object.assign(FakeElement.prototype, {
    before(this: FakeElement, node: FakeElement) { this.parent!.append(node); },
    toggleAttribute(this: FakeElement, name: string, on: boolean) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); },
    showModal(this: FakeElement) { this.show(); },
  });
  try {
    const { openGuide } = await import(new URL('../src/app/guide/guide.js', import.meta.url).href) as typeof import('../src/app/guide/guide.ts');
    await openGuide();
    const dialog = page.body.querySelector('dialog.guide');
    assert.ok(dialog, 'the guide is open');
    try { look(dialog); } finally { dialog.querySelector('.guide-x')!.click(); }
  } finally { for (const [name, value] of kept) g[name] = value; uninstall(); }
}

test('nothing the guide builds has the class "tip": it is the tooltip\'s, which is hidden until it is shown, and hid every tip in the guide', async () => {
  await withGuide(dialog => {
    const query = dialog.querySelector('.guide-q')!;
    query.value = 'tape'; query.dispatchEvent(new FakeEvent('input'));
    assert.ok(dialog.querySelector('.guide-hit'), 'the search answers too');
    assert.deepEqual(dialog.all().filter(e => e.classList.contains('tip')).map(e => e.textContent), []);
    // Each tip and each caution is there, as the box the stylesheet's rules for `.note` and `.note.warn` are about.
    const notes = sectionsShown(plusTiers()).flatMap(s => s.blocks.flatMap(b => b.t === 'note' ? [b.kind === 'warn' ? 'note warn' : 'note'] : []));
    assert.ok(notes.includes('note') && notes.includes('note warn'), 'the guide has both');
    assert.deepEqual(dialog.querySelectorAll('aside').map(e => e.className), notes);
  });
});
