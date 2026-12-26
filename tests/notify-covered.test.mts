// An alert that also comes to this browser by itself, as a member's do that were switched on for the closed page (src/app/away/): the open page leaves its own
// pop-up out, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';

const shown: string[] = [], posted: number[] = [];
class Popup { static permission = 'granted'; onclick: unknown = null; constructor(title: string) { shown.push(title); } close(): void { /* it is a record alone */ } }
Object.defineProperty(globalThis, 'Notification', { configurable: true, value: Popup });
/** The worker the other channels send from: every message of theirs arrives. */
class Sending { onmessage: ((event: { data: unknown }) => void) | null = null; constructor() { queueMicrotask(() => this.onmessage?.({ data: { ready: true } })); } postMessage(m: { id: number }): void { posted.push(m.id); queueMicrotask(() => this.onmessage?.({ data: { id: m.id, answer: { status: 200, text: '{}' } } })); } terminate(): void { /* nothing runs */ } }
Object.defineProperty(globalThis, 'Worker', { configurable: true, value: Sending });
const { Notify } = await import('../src/app/notify/notify.ts');
class Shelf { #kept = new Map<string, string>(); getItem(k: string): string | null { return this.#kept.get(k) ?? null; } setItem(k: string, v: string): void { this.#kept.set(k, v); } }
const made = (): InstanceType<typeof Notify> => new Notify('BTC', () => 50_000, new Shelf() as unknown as Storage, () => 10);

test('one pop-up and not two, while every other channel gets it as before', async () => {
  const notify = made(); notify.set({ on: true, desktop: true }); const first = notify.deliver('argus', 'A warning', 'argus|1', 1); assert.equal(first?.channels, 1); assert.equal(await first?.done, true); assert.equal(shown.length, 1);
  notify.covered = panel => panel === 'argus'; const second = notify.deliver('argus', 'A warning', 'argus|2', 2); assert.equal(second?.channels, 0); assert.equal(await second?.done, true, 'it is told all the same'); assert.equal(shown.length, 1);
  const other = notify.deliver('drawing', 'A bell', 'bell|1', 3); assert.equal(await other?.done, true); assert.equal(shown.length, 2, 'what does not come by itself has its pop-up');
  notify.set({ ntfy: { on: true, topic: 'lmf-abcdefghjkmn', server: 'https://ntfy.sh' } }); const third = notify.deliver('argus', 'A warning', 'argus|3', 4); assert.equal(third?.channels, 1); assert.equal(await third?.done, true); assert.equal(shown.length, 2); assert.equal(posted.length, 1);
});
test('with nowhere to send, or switched off, it is as it was', () => {
  const notify = made(); notify.covered = () => true; assert.equal(notify.deliver('argus', 'A warning', 'argus|4', 5), null); notify.set({ on: true, desktop: false }); assert.equal(notify.deliver('argus', 'A warning', 'argus|5', 6), null);
});
