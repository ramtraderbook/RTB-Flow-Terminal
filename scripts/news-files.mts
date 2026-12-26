// What's new (src/app/news/): the entry files put together into the files the page fetches, news/<code>.json for each of its languages.
//
// The build and the development server do it by themselves (`newsFiles`, a plugin in vite.config.mts). A bad entry fails the build, with every
// file and what is wrong in it: a list that is published half translated is worse than none.
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { LANGUAGES } from '../src/app/i18n.ts';
import { KINDS, NEWS_VERSION, TEXT_MAX, builtInIds, dayOf, isKind, isRecord, newestFirst, type NewsSource } from '../src/app/news/news.ts';

const CODES: readonly string[] = LANGUAGES.map(language => language.code);

/** What is wrong with the entry in `entries/<name>.json`, in words for whoever wrote it; nothing for a good one. `languages`: the page's, English first. */
export function entryProblems(name: string, raw: unknown, languages: readonly string[]): string[] {
  if (!isRecord(raw)) return ['not an object'];
  const out: string[] = [], known = ['id', 'date', 'kind', 'plus', 'text'];
  for (const key of Object.keys(raw)) if (!known.includes(key)) out.push(`unknown field "${key}"`);
  if (raw.id !== name) out.push(`its id must be the file's name, "${name}"`);
  if (dayOf(name) === null) out.push('the name must be the day and a few words in small letters: 2026-12-16-what-changed');
  else if (raw.date !== dayOf(name)) out.push('its date must be the day its name begins with');
  if (!isKind(raw.kind)) out.push(`its kind must be one of ${KINDS.join(', ')}`);
  if (raw.plus !== undefined && raw.plus !== true) out.push('"plus" is true or left out');
  if (!isRecord(raw.text)) return [...out, 'no texts'];
  const text = raw.text, english = text.en;
  for (const code of languages) {
    const words = text[code];
    if (typeof words !== 'string' || !words.trim()) { out.push(`no text in "${code}"`); continue; }
    if (words !== words.trim() || /\s{2}|[\r\n\t]/.test(words)) out.push(`stray spaces in "${code}"`);
    if (words.length > TEXT_MAX) out.push(`"${code}" is ${words.length} characters long (at most ${TEXT_MAX})`);
    if (/[<>{}]/.test(words)) out.push(`"${code}" holds markup`);
    if (code !== 'en' && words === english) out.push(`"${code}" is still the English text`);
  }
  for (const code of Object.keys(text)) if (!languages.includes(code)) out.push(`unknown language "${code}"`);
  return out;
}

/** The file a page of language `code` fetches: the entries in the list's order, each with that language's text alone. */
export function newsFile(entries: readonly NewsSource[], code: string): string {
  const list = [...entries].sort(newestFirst).map(({ id, date, kind, plus, text }) => ({ id, date, kind, ...(plus ? { plus } : {}), text: text[code] ?? text.en }));
  return `${JSON.stringify({ version: NEWS_VERSION, language: code, entries: list }, null, 1)}\n`;
}

/** Every entry in `dir`, checked; throws when one of them, or a file that is none, is wrong. */
export function readEntries(dir: string): NewsSource[] {
  const entries: NewsSource[] = [], wrong: string[] = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.json')) { wrong.push(`${file}: not an entry (a .json file each)`); continue; }
    let raw: unknown;
    try { raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (error) { wrong.push(`${file}: ${error instanceof Error ? error.message : 'not JSON'}`); continue; }
    const problems = entryProblems(file.slice(0, -'.json'.length), raw, CODES);
    if (problems.length) wrong.push(...problems.map(problem => `${file}: ${problem}`)); else entries.push(raw as NewsSource);
  }
  if (wrong.length) throw new Error(`What's new (${path.relative(process.cwd(), dir)}):\n  ${wrong.join('\n  ')}`);
  return entries;
}

/** The files to serve: their paths from the site's root, and what is in them. */
export const newsFilesOf = (entries: readonly NewsSource[]): Map<string, string> => new Map(CODES.map(code => [`news/${code}.json`, newsFile(entries, code)]));

/**
 * Puts the list into a build and serves it from the development server, and builds the newest entries' ids into the page (`__NEWS_IDS__`: the
 * dot on the button, and what an old tab does not have yet). The files keep their names from build to build, so a page always asks for the
 * newest; nothing else in the build names them (no preload), and no service worker stands between the page and its files (away/browser.ts).
 */
export function newsFiles(dir: string): Plugin {
  return {
    name: 'lmf-news-files',
    config: () => ({ define: { __NEWS_IDS__: JSON.stringify(builtInIds(readEntries(dir)).join(' ')) } }),
    generateBundle() {
      for (const [fileName, source] of newsFilesOf(readEntries(dir))) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      // Read again at each question, so an entry being written shows at once (the ids built in are those of the server's start).
      server.middlewares.use((req, res, next) => {
        const name = /^\/(news\/[a-z]{2}\.json)(?:\?|$)/.exec(req.url ?? '')?.[1];
        if (name === undefined) { next(); return; }
        try {
          const source = newsFilesOf(readEntries(dir)).get(name);
          if (source === undefined) { res.statusCode = 404; res.end(); return; }
          res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-cache'); res.end(source);
        } catch (error) { next(error); }
      });
    },
  };
}
