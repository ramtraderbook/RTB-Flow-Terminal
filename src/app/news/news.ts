/**
 * What's new: the list of what a visitor could notice change, newest day first (docs/reference.md "What's new"). This is its pure part, read
 * by the page, the build (scripts/news-files.mts, which checks the entries and writes the files) and the tests alike: what an entry is, how a
 * fetched file is read, and which entries a browser or a build already knows.
 *
 * An entry is a JSON file of its own in `entries/`, named by its id, so that two changes published on one day never meet in one file. The
 * build puts them together into a file a language, `news/<code>.json`, which the page asks for only when the list is opened. It is fetched
 * rather than built in because the tab most in need of it is an old one, told that a newer version is out: the entries it wants are of a build
 * it does not have. For the same reason old tabs read files newer than themselves, so that file's shape is a promise (`NEWS_VERSION`).
 */

/** What an entry is about, in the order a day lists them. */
export const KINDS = ['new', 'better', 'fixed'] as const;
export type NewsKind = typeof KINDS[number];

/** An entry as it is written in `entries/`: the day it went live (UTC), and its text in every language of the page. */
export interface NewsSource { id: string; date: string; kind: NewsKind; /** For Plus members only. */ plus?: true; text: Readonly<Record<string, string>> }
/** An entry as a page reads it: in one language. */
export interface NewsEntry { id: string; date: string; kind: NewsKind; plus: boolean; text: string }

/** The shape of the fetched file. Raise it only for a change the pages already open could not read: they then say the list cannot be loaded. */
export const NEWS_VERSION = 1;
/** A text longer than this is no longer one or two short sentences (the build refuses it; a page takes twice as much from a later build). */
export const TEXT_MAX = 320;
/** Entries built into the page by their ids, the newest first: enough to tell what is new to a browser or to a build, whatever the list grows to. */
export const BUILT_IN_MAX = 40;
/** Where a browser keeps the ids of the entries it has seen (seen.ts), and how many of them. */
export const SEEN_KEY = 'hlm-news-seen', SEEN_MAX = 120;

const ID = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isKind = (value: unknown): value is NewsKind => (KINDS as readonly unknown[]).includes(value);
/** The day an id begins with, when it is a day of the calendar ("2026-02-30" is none). */
export function dayOf(id: string): string | null {
  const day = ID.exec(id)?.[1];
  return day !== undefined && new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day ? day : null;
}

type Placed = Pick<NewsEntry, 'id' | 'date' | 'kind'> & { plus?: boolean };
/** Newest day first; within a day what is new, then better, then fixed, and in each what everyone has before what members have. */
export const newestFirst = (a: Placed, b: Placed): number =>
  a.date !== b.date ? (a.date < b.date ? 1 : -1) : KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || Number(!!a.plus) - Number(!!b.plus) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The entries in a fetched file, checked field by field and in the list's order; null where it is not such a file. An entry that is wrong in
 * any way is left out and the others stay. Fields this build does not know are passed over: a later one may have added them.
 */
export function readNews(raw: unknown): NewsEntry[] | null {
  if (!isRecord(raw) || raw.version !== NEWS_VERSION || !Array.isArray(raw.entries)) return null;
  const out = new Map<string, NewsEntry>();
  for (const entry of raw.entries as unknown[]) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.text !== 'string' || !isKind(entry.kind)) continue;
    const { id, kind } = entry, date = dayOf(id), text = entry.text.trim();
    if (date === null || entry.date !== date || !text || text.length > 2 * TEXT_MAX || out.has(id)) continue;
    out.set(id, { id, date, kind, plus: entry.plus === true, text });
  }
  return [...out.values()].sort(newestFirst);
}

/**
 * Whether who holds `ids` knows the entry `id`: it is among them, or its day is before all of theirs (the lists kept are of the newest entries
 * only, so what is older than the oldest of them has been let go, or was written down late about a day long past).
 */
export const knows = (ids: readonly string[], id: string): boolean => ids.includes(id) || (ids.length > 0 && ids.every(held => id.slice(0, 10) < held.slice(0, 10)));

/** The ids of `entries`, newest first, as many as are built into the page. */
export const builtInIds = (entries: readonly Placed[]): string[] => [...entries].sort(newestFirst).slice(0, BUILT_IN_MAX).map(entry => entry.id);
