import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backedKey } from '../src/app/backup.ts';
import { dayText } from '../src/app/format.ts';
import { LANGUAGES } from '../src/app/i18n.ts';
import { BUILT_IN_MAX, KINDS, NEWS_VERSION, SEEN_KEY, SEEN_MAX, TEXT_MAX, builtInIds, knows, newestFirst, readNews, type NewsSource } from '../src/app/news/news.ts';
import { loadNews } from '../src/app/news/panel.ts';
import { NewsSeen, readSeen, together } from '../src/app/news/seen.ts';
import { entryProblems, newsFile, newsFiles, newsFilesOf, readEntries } from '../scripts/news-files.mts';

const DIR = 'src/app/news/entries', CODES: readonly string[] = LANGUAGES.map(language => language.code);
const texts = (say: string): Record<string, string> => Object.fromEntries(CODES.map(code => [code, code === 'en' ? say : `${say} (${code})`]));
const entry = (id: string, kind: NewsSource['kind'] = 'new', more: Partial<NewsSource> = {}): NewsSource => ({ id, date: id.slice(0, 10), kind, text: texts(`About ${id}.`), ...more });

// The entries of the page ---------------------------------------------------------------------------------------------------------------------

test('every entry is a good one: its name is its id and begins with its day, and it has a text in every language of the page', () => {
  const entries = readEntries(DIR);
  assert.ok(entries.length >= 12);
  assert.equal(entries.length, readdirSync(DIR).length);
  assert.equal(CODES.length, 12);
  for (const { id, date } of entries) assert.ok(id.startsWith(`${date}-`), id);
});

test('no entry names a hue, or a market order by a word the packs do not use', () => {
  // The buy and the sell colour change with the theme (AGENTS.md, Words and look); the taker terms are the packs' own.
  const never: Record<string, RegExp> = {
    en: /\b(green|red)\b/i, de: /\b(grün|rot)(e[nmrs]?)?\b/i, es: /\b(verdes?|roj[oa]s?)\b/i, fr: /\b(verte?s?|rouges?)\b/i, it: /\b(verd[ei]|ross[oaie])\b/i,
    pt: /\b(verdes?|vermelh[oa]s?)\b/i, ru: /зел[её]н|красн/i, uk: /зелен|червон/i, tr: /yeşil|kırmızı|saldırgan/i, zh: /绿色|红色|主动买|主动卖/, ja: /緑|赤|積極的/, ko: /초록|빨간|녹색|적색|공격적/,
  };
  assert.deepEqual(Object.keys(never).sort(), [...CODES].sort());
  for (const { id, text } of readEntries(DIR)) for (const code of CODES) assert.doesNotMatch(text[code]!, never[code]!, `${id} in ${code}`);
});

test('a text left in English is found by its letters in the languages with letters of their own', () => {
  const own: Record<string, RegExp> = { ru: /[а-яё]/i, uk: /[а-яіїєґ]/i, zh: /\p{Script=Han}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u, ko: /\p{Script=Hangul}/u };
  for (const { id, text } of readEntries(DIR)) for (const [code, letters] of Object.entries(own)) assert.match(text[code]!, letters, `${id} in ${code}`);
});

test('what is wrong with an entry is said', () => {
  const name = '2026-12-16-a-change', good = entry(name), wrong = (change: Record<string, unknown>): string => entryProblems(name, { ...good, ...change }, CODES).join('; ');
  assert.deepEqual(entryProblems(name, good, CODES), []);
  assert.deepEqual(entryProblems(name, { ...good, plus: true }, CODES), []);
  assert.match(wrong({ id: '2026-12-16-another' }), /its id must be the file's name/);
  assert.match(wrong({ date: '2026-12-15' }), /its date must be the day its name begins with/);
  assert.match(wrong({ kind: 'improved' }), /its kind must be one of new, better, fixed/);
  assert.match(wrong({ plus: false }), /"plus" is true or left out/);
  assert.match(wrong({ link: 'https://example.org' }), /unknown field "link"/);
  assert.match(wrong({ text: { ...good.text, zh: undefined } }), /no text in "zh"/);
  assert.match(wrong({ text: { ...good.text, ja: good.text.en } }), /"ja" is still the English text/);
  assert.match(wrong({ text: { ...good.text, xx: 'x' } }), /unknown language "xx"/);
  assert.match(wrong({ text: { ...good.text, de: 'a'.repeat(TEXT_MAX + 1) } }), /"de" is 321 characters long/);
  assert.match(wrong({ text: { ...good.text, fr: 'Une <b>ligne</b>' } }), /"fr" holds markup/);
  assert.match(wrong({ text: { ...good.text, it: ' Una  linea' } }), /stray spaces in "it"/);
  assert.match(entryProblems('2026-02-30-no-such-day', entry('2026-02-30-no-such-day'), CODES).join(), /the name must be the day and a few words/);
  assert.match(entryProblems('a-change', entry('a-change'), CODES).join(), /the name must be the day and a few words/);
  assert.deepEqual(entryProblems(name, [], CODES), ['not an object']);
});

// The files the build makes ---------------------------------------------------------------------------------------------------------------------

test('the list is newest day first, and within a day new, better, fixed, what everyone has before what members have', () => {
  const ids = [entry('2026-12-15-b', 'new'), entry('2026-12-16-z', 'fixed'), entry('2026-12-16-b', 'new', { plus: true }), entry('2026-12-16-y', 'new'), entry('2026-12-16-a', 'better'), entry('2026-12-16-c', 'new')].sort(newestFirst).map(e => e.id);
  assert.deepEqual(ids, ['2026-12-16-c', '2026-12-16-y', '2026-12-16-b', '2026-12-16-a', '2026-12-16-z', '2026-12-15-b']);
  assert.deepEqual(KINDS, ['new', 'better', 'fixed']);
});

test('a build gets a file a language, each in its own words, and the newest ids in the page', () => {
  const emitted = new Map<string, string>(), plugin = newsFiles(DIR), entries = readEntries(DIR);
  const { config, generateBundle } = plugin as unknown as { config(): { define: Record<string, string> }; generateBundle(this: { emitFile(file: { type: string; fileName: string; source: string }): void }): void };
  generateBundle.call({ emitFile: ({ type, fileName, source }) => { assert.equal(type, 'asset'); emitted.set(fileName, source); } });
  assert.deepEqual([...emitted.keys()].sort(), CODES.map(code => `news/${code}.json`).sort(), 'the names carry no hash: a page always asks for the same ones');
  for (const code of CODES) {
    const read = readNews(JSON.parse(emitted.get(`news/${code}.json`)!))!;
    assert.deepEqual(read, [...entries].sort(newestFirst).map(({ id, date, kind, plus, text }) => ({ id, date, kind, plus: plus === true, text: text[code] })), code);
  }
  const ids = JSON.parse(config().define.__NEWS_IDS__!).split(' ');
  assert.deepEqual(ids, builtInIds(entries));
  assert.ok(ids.length <= BUILT_IN_MAX);
});

test('a list longer than the ids built in: an older entry neither lights the dot nor is marked as coming with the reload', () => {
  const long = Array.from({ length: BUILT_IN_MAX + 5 }, (_, i) => ({ id: `${new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)}-x`, date: new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), kind: 'new' as const }));
  const ids = builtInIds(long);
  assert.equal(ids.length, BUILT_IN_MAX); assert.equal(ids[0], long.at(-1)!.id);
  for (const { id } of long) assert.equal(knows(ids, id), true, id);
  assert.equal(knows(ids, '2027-02-01-later'), false);
});

test('the page\'s build has the plugin, and nothing else puts the files where a worker or a preload could hold them back', () => {
  assert.match(readFileSync('vite.config.mts', 'utf8'), /plugins: \[[^\]]*newsFiles\(path\.resolve\('src\/app\/news\/entries'\)\)/);
  assert.doesNotMatch(readFileSync('src/app/index.html', 'utf8'), /news\//);
  // An old tab asks for the list, when the chunks of its build are gone from the site: its code must be in what the page already holds.
  assert.match(readFileSync('src/app/toolbar.ts', 'utf8'), /^import \{ toggleNews \} from '\.\/news\/panel\.ts';$/m);
});

test('a bad entry stops the build, which names every one of them', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lmf-news-'));
  const write = (name: string, value: unknown): void => { writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value)); };
  try {
    write('2026-12-16-good.json', entry('2026-12-16-good'));
    assert.deepEqual(readEntries(dir).map(e => e.id), ['2026-12-16-good']);
    write('2026-12-16-cut.json', '{"id":');
    write('2026-12-16-half.json', { ...entry('2026-12-16-half'), text: { en: 'Only this.' } });
    write('notes.txt', 'x');
    assert.throws(() => readEntries(dir), (error: Error) => /2026-12-16-cut\.json/.test(error.message) && /2026-12-16-half\.json: no text in "de"/.test(error.message) && /notes\.txt: not an entry/.test(error.message) && !/good/.test(error.message));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// What a page makes of a fetched file -------------------------------------------------------------------------------------------------------------

test('a fetched file is checked field by field: a wrong entry is left out, the rest stay', () => {
  const good = { id: '2026-12-16-good', date: '2026-12-16', kind: 'new', text: 'Good.' };
  const file = (entries: unknown, version: unknown = NEWS_VERSION): unknown => ({ version, language: 'en', entries });
  const kept = (...entries: unknown[]): string[] => readNews(file(entries))!.map(e => e.id);
  assert.deepEqual(readNews(file([good])), [{ ...good, plus: false }]);
  assert.deepEqual(readNews(file([{ ...good, plus: true, link: 'x' }])), [{ ...good, plus: true }], 'a field a later build added is passed over');
  assert.deepEqual(kept({ ...good, plus: 'yes' }), ['2026-12-16-good']);
  for (const bad of [null, 'x', 7, [], { ...good, id: 3 }, { ...good, id: 'good' }, { ...good, id: '../2026-12-16-x' }, { ...good, date: '2026-12-15' }, { ...good, kind: 'removed' }, { ...good, kind: undefined },
    { ...good, text: '' }, { ...good, text: '  ' }, { ...good, text: { en: 'x' } }, { ...good, text: 'x'.repeat(TEXT_MAX * 2 + 1) }, { ...good, id: '2026-13-01-x', date: '2026-13-01' }]) assert.deepEqual(kept(bad, { ...good, id: '2026-12-16-other' }), ['2026-12-16-other'], JSON.stringify(bad));
  assert.deepEqual(kept(good, good), ['2026-12-16-good'], 'once each');
  assert.deepEqual(kept({ ...good, id: '2026-12-15-older', date: '2026-12-15' }, good), ['2026-12-16-good', '2026-12-15-older'], 'in the list\'s order, however the file has them');
  assert.deepEqual(readNews(file([])), [], 'an empty list is one');
  for (const bad of [null, 'x', [], {}, file([good], 2), file([good], '1'), file({ 0: good })]) assert.equal(readNews(bad), null, JSON.stringify(bad));
  assert.equal(readNews(JSON.parse(newsFile([entry('2026-12-16-a', 'fixed', { plus: true })], 'de')))![0]!.text, 'About 2026-12-16-a. (de)');
});

test('the page\'s language is asked for, then English; with neither the list says it could not be loaded', async () => {
  const files = newsFilesOf([entry('2026-12-16-a')]), asked: string[] = [];
  const from = (served: readonly string[]) => async (code: string): Promise<unknown> => { asked.push(code); if (!served.includes(code)) throw new Error('404'); return JSON.parse(files.get(`news/${code}.json`)!); };
  assert.equal((await loadNews('zh', from(CODES)))!.entries[0]!.text, 'About 2026-12-16-a. (zh)');
  assert.deepEqual(asked.splice(0), ['zh'], 'its own file alone');
  assert.deepEqual((await loadNews('zh', from(['en'])))?.language, 'en');
  assert.deepEqual(asked.splice(0), ['zh', 'en']);
  assert.equal((await loadNews('zh', async code => code === 'zh' ? { entries: 'no list' } : JSON.parse(files.get('news/en.json')!)))?.language, 'en', 'an unreadable file is a missing one');
  assert.equal(await loadNews('zh', from([])), null);
  assert.deepEqual(asked.splice(0), ['zh', 'en']);
  assert.equal(await loadNews('en', from([])), null);
  assert.deepEqual(asked, ['en']);
});

test('a day is headed in the page\'s own date form, by the day it is and not by the reader\'s clock', () => {
  const now = Date.parse('2026-12-16T23:00:00Z');
  assert.equal(dayText('2026-12-16', now), 'Dec 16');
  assert.equal(dayText('2026-12-07', now), 'Dec 7');
  assert.match(dayText('2025-12-31', now), /Dec 31.*2025|2025.*Dec 31/);
});

// The dot ------------------------------------------------------------------------------------------------------------------------------------------

/** A browser's storage, as far as the dot reads it. */
function browser(init: Record<string, string> = {}): { map: Map<string, string>; box: () => Pick<Storage, 'getItem' | 'setItem'> } {
  const map = new Map(Object.entries(init));
  return { map, box: () => ({ getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); } }) };
}
const SETTINGS = { 'hlm-app-v2': '{"theme":"dark"}' }, NOW = ['2026-12-16-b', '2026-12-16-a', '2026-12-15-a'], LATER = ['2026-12-17-a', ...NOW];

test('who was here before finds the dot, and opening the list takes it away for good', () => {
  const { map, box } = browser(SETTINGS), seen = new NewsSeen(NOW, box);
  let changes = 0; seen.onChange = () => { changes++; };
  assert.equal(seen.unseen, true);
  assert.equal(map.has(SEEN_KEY), false, 'nothing is written before the list is opened');
  seen.saw(NOW);
  assert.equal(seen.unseen, false); assert.equal(changes, 1);
  assert.equal(new NewsSeen(NOW, box).unseen, false, 'the next visit');
  assert.equal(new NewsSeen(LATER, box).unseen, true, 'a build with something more');
});

test('a first visit counts as seen, and the second, which finds its own settings, does too', () => {
  const { map, box } = browser();
  assert.equal(new NewsSeen(NOW, box).unseen, false);
  map.set('hlm-app-v2', '{}');
  assert.equal(new NewsSeen(NOW, box).unseen, false);
  assert.equal(new NewsSeen(LATER, box).unseen, true, 'what came after that visit is news');
});

test('what an old tab was shown of a newer build is not news once it is reloaded', () => {
  const { box } = browser(SETTINGS);
  new NewsSeen(NOW, box).saw(LATER);
  assert.equal(new NewsSeen(LATER, box).unseen, false);
  // Published later with an earlier day, or a second change on a day already seen: both are news.
  assert.equal(new NewsSeen(['2026-12-17-a', '2026-12-16-c', ...NOW], box).unseen, true);
});

test('two tabs: the one that opened the list takes the dot off the other, and neither forgets what the other saw', () => {
  const { map, box } = browser(SETTINGS), one = new NewsSeen(NOW, box), two = new NewsSeen(LATER, box);
  let changes = 0; two.onChange = () => { changes++; };
  one.saw(NOW); two.reread();
  assert.equal(changes, 1); assert.equal(two.unseen, true, 'it has an entry the other does not know');
  two.saw(LATER); one.saw(NOW);
  assert.deepEqual(readSeen(map.get(SEEN_KEY)!), LATER);
  map.delete(SEEN_KEY); two.reread();
  assert.equal(two.unseen, false, 'a key that went changes nothing for a tab that is open');
});

test('with storage blocked, full or holding nonsense the page works', () => {
  const blocked = new NewsSeen(NOW, () => { throw new Error('SecurityError'); });
  assert.equal(blocked.unseen, false, 'a browser that keeps nothing would have the dot for ever');
  blocked.saw(LATER); blocked.reread();
  assert.equal(blocked.unseen, false);
  const { map, box } = browser(SETTINGS), full = new NewsSeen(NOW, () => ({ ...box(), setItem: () => { throw new Error('quota'); } }));
  assert.equal(full.unseen, true); full.saw(NOW); assert.equal(full.unseen, false, 'kept for this visit');
  for (const nonsense of ['{bad', '7', '{}', 'null']) { map.set(SEEN_KEY, nonsense); assert.equal(new NewsSeen(NOW, box).unseen, true, nonsense); }
  map.set(SEEN_KEY, '[1,null,"2026-12-16-b"]');
  assert.deepEqual(readSeen(map.get(SEEN_KEY)!), ['2026-12-16-b']);
  assert.equal(new NewsSeen([], box).unseen, false, 'a build without entries');
});

test('the ids kept are the newest, and an entry older than all of them is not news', () => {
  const many = Array.from({ length: SEEN_MAX + 30 }, (_, i) => `${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)}-x`);
  const kept = together(many, ['2026-01-02-x']);
  assert.equal(kept.length, SEEN_MAX); assert.equal(kept[0], many.at(-1)); assert.equal(new Set(kept).size, SEEN_MAX);
  assert.equal(knows(kept, many[0]!), true);
  assert.equal(knows([], many[0]!), false);
});

test('the key is this browser\'s own: not in the page\'s settings, the layouts or a backup', () => {
  assert.equal(SEEN_KEY, 'hlm-news-seen');
  assert.equal(backedKey(SEEN_KEY), false); assert.equal(backedKey('hlm-app-v2'), true);
  assert.doesNotMatch(readFileSync('src/app/store.ts', 'utf8'), /news/i);
});

// Where the list is opened from ------------------------------------------------------------------------------------------------------------------

test('the list is opened by a press alone: the button, Settings, and the notice that a newer version is out, before its Reload', () => {
  const toolbar = readFileSync('src/app/toolbar.ts', 'utf8'), notice = readFileSync('src/app/update-notice.ts', 'utf8');
  assert.match(toolbar, /new UpdateNotice\(\(\) => this\.openNews\(\)\)/);
  assert.equal(toolbar.match(/this\.openNews\(\)/g)?.length, 2, 'the button and the notice, nothing that opens by itself');
  assert.equal(toolbar.match(/toggleNews\(/g)?.length, 1);
  assert.match(toolbar, /this\.#data, this\.#news, (this\.#\w+, )*this\.#keys/, 'in the status bar');
  assert.match(toolbar, /this\.#guide, this\.#news, /, 'in Settings');
  const link = notice.indexOf("class: 'update-news'"), reload = notice.indexOf("class: 'update-reload'");
  assert.ok(link > 0 && link < reload);
  for (const file of readdirSync('src/app', { recursive: true, encoding: 'utf8' })) if (file.endsWith('.ts') && !/(^|[\\/])(toolbar|panel)\.ts$/.test(file)) assert.doesNotMatch(readFileSync(path.join('src/app', file), 'utf8'), /toggleNews|openNews/, file);
});

test('the dot takes no room: laid over the button, in no frame a part of its box', () => {
  const css = readFileSync('src/app/styles.css', 'utf8'), dot = /\.news-btn\[data-unseen\]::after \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(dot, /position: absolute/);
  for (const file of ['styles.css', 'mobile.css', 'chrome.css']) for (const [, selector, body] of readFileSync(`src/app/${file}`, 'utf8').matchAll(/([^{}]*\[data-unseen\][^{}]*)\{([^}]*)\}/g))
    if (!selector!.includes('::after')) assert.fail(`${file}: ${selector!.trim()} {${body}} styles the button itself`);
});
