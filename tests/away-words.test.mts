// What the page says of the messages that come while it is closed (src/app/away/words.ts). The device of these tests stands in New York.
process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Way } from '../src/app/away/api.ts';
import type { Problem, Trip } from '../src/app/away/away.ts';
const { problemWords, seconds, sinceWords, tripWords } = await import('../src/app/away/words.ts');

const at = (text: string): number => Date.parse(text), way = (more: Partial<Way> = {}): Way => ({ id: 'a', place: 'telegram', lang: 'en', kinds: ['argus'], since: at('2026-05-06'), rang: null, ...more });
test('the day the server knows is a UTC day: said by the calendar here, and never one that has not begun', () => {
  assert.match(sinceWords(way(), [], at('2026-05-20T12:00:00Z')), /May 6\b/); assert.match(sinceWords(way(), [], at('2026-05-06T01:00:00Z')), /May 5\b/, 'nine in the evening of the fifth here');
  assert.match(sinceWords(way({ since: at('2025-11-30') }), [], at('2026-05-20T12:00:00Z')), /2025/);
});
test('the last message: the hour of a fresh one, the day of an older one', () => {
  const now = at('2026-05-20T16:00:00Z'); assert.match(sinceWords(way({ rang: at('2026-05-20T13:05:00Z') }), ['argus'], now), /09:05|9:05/); assert.match(sinceWords(way({ rang: at('2026-05-12T13:05:00Z') }), ['argus'], now), /May 12\b/);
  assert.match(sinceWords(way(), ['argus'], now), /No warning yet/); assert.match(sinceWords(way(), ['compass'], now), /No signal yet/); assert.match(sinceWords(way(), ['argus', 'compass'], now), /No warning or signal yet/); assert.match(sinceWords(way(), [], now), /May 6\.$/, 'an example has just come: nothing is said of what has not');
});
test('how an example went, and in how many seconds', () => {
  const trip = (more: Partial<Trip> = {}): Trip => ({ kind: 'argus', from: 0, sent: null, here: null, ...more });
  assert.deepEqual([0, 40, 1_264, 9_940, 9_951, 13_400].map(seconds), ['0.1', '0.1', '1.3', '9.9', '10', '13']);
  assert.match(tripWords(trip(), 'browser'), /on its way/); assert.match(tripWords(trip({ sent: 400 }), 'browser'), /any moment/); assert.match(tripWords(trip({ sent: 400 }), 'telegram'), /Telegram/); assert.match(tripWords(trip({ here: 1_264 }), 'browser'), /1\.3 s/, 'it is here although the answer is still out');
});
test('each problem says what to do, and an iPhone is not told of an address bar', () => {
  const all: Problem[] = ['denied', 'dismissed', 'service', 'brave', 'unreachable', 'busy', 'unfit', 'gone', 'lost'], said = all.map(why => problemWords(why, 'computer')); assert.equal(new Set(said).size, all.length); for (const words of said) assert.ok(words.length > 20 && words.endsWith('.'), words);
  assert.match(problemWords('denied', 'iPhone'), /your iPhone settings/); assert.doesNotMatch(problemWords('denied', 'iPhone'), /address/);
});
