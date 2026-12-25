import { t, tn } from './i18n.ts';
import { collectItems, readBackup } from './backup.ts';
export { LAST_COPY_KEY } from './last-copy.ts';
import { CUSTOM_THEMES_KEY, FILE_FORMAT as THEMES_FORMAT, MAX_THEMES, cleanThemeName, exportThemes, importThemes, newThemeId, readCustomThemes, type CustomTheme } from './custom-themes.ts';
import { DRAW_FILE_FORMAT, exportText as exportDrawings, importInto, readDoc, totalOf, versionOf, type DrawDoc, type Drawing } from './draw/model.ts';
import { DRAW_KEY } from './draw/storage.ts';
import { FILE_FORMAT as LAYOUTS_FORMAT, LAYOUTS_KEY, MAX_LAYOUTS, copyName, exportFile as exportLayouts, importFile as importLayouts, readLayouts, type SavedLayout } from './layouts/layouts.ts';
import { FAVOURITES_MAX, FAVOURITES_STORE, backupText as tradersText, parseBackup as readTraders, readFavourites } from './positions/trader/favourites.ts';
import { SCRIPTS_KEY, addScripts, exportFile as exportScripts, importText as importScripts, readScripts, type ScriptRecord } from './script/records.ts';

/**
 * What a person makes on this page and owns: their scripts, drawings, layouts, themes and favourite traders, each to be taken out on its own or
 * all in one file (backup.ts), and any of those files read back. Reading back adds: what is here stays as it is, what a file holds that differs
 * comes beside it, and the same thing twice is one thing. Pure, over the texts the browser keeps; the panel is backup-panel.ts, and
 * tests/files-forever.test.mts holds a file of every form the page has ever written, which must be read for as long as there is a page.
 */
export type Kind = 'scripts' | 'drawings' | 'layouts' | 'themes' | 'traders';
export const KINDS: readonly Kind[] = ['scripts', 'drawings', 'layouts', 'themes', 'traders'];
export const KEY_OF: Readonly<Record<Kind, string>> = { scripts: SCRIPTS_KEY, drawings: DRAW_KEY, layouts: LAYOUTS_KEY, themes: CUSTOM_THEMES_KEY, traders: FAVOURITES_STORE };
export type Items = Readonly<Record<string, string>>;

const parse = (raw: string | undefined): unknown => { try { return raw === undefined ? null : JSON.parse(raw); } catch { return null; } };
const docOf = (items: Items): DrawDoc => readDoc(parse(items[DRAW_KEY])) ?? { version: 1, coins: {} };

/** How many of each kind there are. */
export function countsOf(items: Items): Record<Kind, number> {
  return { scripts: readScripts(parse(items[SCRIPTS_KEY])).length, drawings: totalOf(docOf(items)), layouts: readLayouts(parse(items[LAYOUTS_KEY])).length, themes: readCustomThemes(parse(items[CUSTOM_THEMES_KEY])).length, traders: readFavourites(items[FAVOURITES_STORE] ?? null).length };
}
export const kindName = (k: Kind): string => ({ scripts: t('Scripts'), drawings: t('Drawings'), layouts: t('Layouts'), themes: t('Themes'), traders: t('Favourite traders') })[k];
/** "3 scripts, 12 drawings": the kinds there are any of. */
export function saysCounts(n: Partial<Record<Kind, number>>): string[] {
  return [
    ...(n.layouts ? [tn(n.layouts, '{n} layout', '{n} layouts')] : []), ...(n.scripts ? [tn(n.scripts, '{n} script', '{n} scripts')] : []), ...(n.drawings ? [tn(n.drawings, '{n} drawing', '{n} drawings')] : []),
    ...(n.themes ? [tn(n.themes, '{n} theme', '{n} themes')] : []), ...(n.traders ? [tn(n.traders, '{n} favourite trader', '{n} favourite traders')] : []),
  ];
}

/** One kind as a file of its own: its name and its text, each in the form its own panel reads. */
export function fileOf(kind: Kind, items: Items): { name: string; text: string } {
  const raw = parse(items[KEY_OF[kind]]);
  if (kind === 'scripts') return { name: 'liquiditymapperfast-scripts.json', text: exportScripts(readScripts(raw)) };
  if (kind === 'drawings') return { name: 'liquiditymapperfast-drawings.json', text: exportDrawings(docOf(items)) };
  if (kind === 'layouts') return { name: 'liquiditymapperfast-layouts.json', text: exportLayouts(readLayouts(raw)) };
  if (kind === 'themes') return { name: 'liquiditymapperfast-themes.json', text: exportThemes(readCustomThemes(raw)) };
  return { name: 'liquiditymapperfast-traders.txt', text: tradersText(readFavourites(items[FAVOURITES_STORE] ?? null)) };
}

export type AnyFile = { readonly items: Record<string, string>; readonly savedAt: number; /** A whole backup, which can also take the place of what is here. */ readonly whole: boolean } | { readonly error: 'unknown' | 'newer' | 'empty' | 'too-large' };
/** Any file this page ever wrote, or its text pasted: told apart by its marker. Scripts of other charting pages are read too, and a list of addresses. */
export function readAny(text: string, now: number = Date.now()): AnyFile {
  const s = text.trim(); if (!s) return { error: 'empty' };
  if (!s.startsWith('{') && !s.startsWith('[')) { const found = readTraders(s); return found.length ? { items: { [FAVOURITES_STORE]: JSON.stringify({ v: 1, list: found.slice(0, FAVOURITES_MAX).map(address => ({ address, added: now })) }) }, savedAt: 0, whole: false } : { error: 'unknown' }; }
  const raw = parse(s) as { format?: unknown } | null, format = raw && typeof raw === 'object' ? raw.format : null, part = (key: string, value: unknown): AnyFile => ({ items: { [key]: JSON.stringify(value) }, savedAt: 0, whole: false });
  if (format === DRAW_FILE_FORMAT) { const doc = readDoc(raw); return !doc ? { error: 'newer' } : totalOf(doc) ? part(DRAW_KEY, doc) : { error: 'empty' }; }
  if (format === LAYOUTS_FORMAT) { const r = importLayouts(s); return 'layouts' in r ? part(LAYOUTS_KEY, r.layouts) : { error: r.error === 'empty' ? 'empty' : 'unknown' }; }
  if (format === THEMES_FORMAT) { const r = importThemes(s); return 'themes' in r ? part(CUSTOM_THEMES_KEY, r.themes.map(x => ({ ...x, id: x.id || newThemeId() }))) : { error: r.error === 'not-themes' ? 'unknown' : r.error }; }
  const whole = readBackup(s); if ('items' in whole) return { ...whole, whole: true }; if (whole.error === 'newer' || whole.error === 'too-large') return { error: whole.error }; if (whole.error === 'empty') return { error: 'empty' };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) { const r = importScripts(s, t('Imported script')); if ('scripts' in r) return part(SCRIPTS_KEY, r.scripts.map(x => ({ ...x, on: false }))); if (r.error !== 'empty') return { error: r.error }; }
  return { error: 'unknown' };
}

export interface Added { readonly items: Record<string, string>; readonly added: Record<Kind, number>; /** Already here, exactly so. */ readonly same: number; /** More than the page keeps of their kind. */ readonly left: number }
const stable = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : x);
/** The name something from a file takes beside one of the same name. */
export const besides = (name: string, taken: (s: string) => boolean): string => copyName(name, shown => t('{name} from the file', { name: shown }), taken) ?? name;

/**
 * What a file holds, added to what is here. Nothing here is changed or dropped: a script, layout or theme that is here under the same name (or id)
 * and differs comes in beside it under a name of its own. The settings stay the ones in use. `starters`: the scripts a page shows that has never
 * kept any, or they would be gone once some are kept.
 */
export function addItems(here: Items, from: Items, starters: () => ScriptRecord[] = () => []): Added {
  const items: Record<string, string> = { ...here }, added: Record<Kind, number> = { scripts: 0, drawings: 0, layouts: 0, themes: 0, traders: 0 }; let same = 0, left = 0; const same1 = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

  if (from[SCRIPTS_KEY] !== undefined) {
    const r = addScripts(here[SCRIPTS_KEY] === undefined ? starters() : readScripts(parse(here[SCRIPTS_KEY])), readScripts(parse(from[SCRIPTS_KEY])), besides); added.scripts = r.added; same += r.same; left += r.skipped;
    if (r.added) items[SCRIPTS_KEY] = JSON.stringify(r.list);
  }
  if (from[DRAW_KEY] !== undefined) {
    // A drawing that is here already, whatever its bell, is not drawn twice.
    const own = docOf(here), what = ({ alert: _a, alertOnce: _o, ...d }: Drawing): string => stable(d), known = new Map(Object.entries(own.coins).map(([c, list]) => [c, new Set(list.map(what))])), coins: Record<string, Drawing[]> = {};
    for (const [c, list] of Object.entries(docOf(from).coins)) { const fresh = list.filter(d => !known.get(c)?.has(what(d))); same += list.length - fresh.length; if (fresh.length) coins[c] = fresh; }
    if (Object.keys(coins).length) { const r = importInto(own, exportDrawings({ version: versionOf(coins), coins })); added.drawings = r.added; left += r.skipped; if (r.added) items[DRAW_KEY] = JSON.stringify(r.doc); }
  }
  if (from[LAYOUTS_KEY] !== undefined) {
    const own = readLayouts(parse(here[LAYOUTS_KEY])), what = ({ savedAt: _s, ...l }: SavedLayout): string => stable(l);
    for (const l of readLayouts(parse(from[LAYOUTS_KEY]))) {
      if (own.some(o => what(o) === what(l))) { same++; continue; } if (own.length >= MAX_LAYOUTS) { left++; continue; }
      own.push({ ...l, name: own.some(o => same1(o.name, l.name)) ? besides(l.name, x => own.some(o => same1(o.name, x))) : l.name }); added.layouts++;
    }
    if (added.layouts) items[LAYOUTS_KEY] = JSON.stringify(own);
  }
  if (from[CUSTOM_THEMES_KEY] !== undefined) {
    const own = readCustomThemes(parse(here[CUSTOM_THEMES_KEY])), what = ({ id: _i, ...x }: CustomTheme): string => stable(x);
    for (const x of readCustomThemes(parse(from[CUSTOM_THEMES_KEY]))) {
      if (own.some(o => what(o) === what(x))) { same++; continue; } if (own.length >= MAX_THEMES) { left++; continue; }
      let id = x.id; while (own.some(o => o.id === id)) id = newThemeId(); own.push({ ...x, id, name: own.some(o => same1(o.name, x.name)) ? cleanThemeName(besides(x.name, y => own.some(o => same1(o.name, y)))) ?? x.name : x.name }); added.themes++;
    }
    if (added.themes) items[CUSTOM_THEMES_KEY] = JSON.stringify(own);
  }
  if (from[FAVOURITES_STORE] !== undefined) {
    const own = readFavourites(here[FAVOURITES_STORE] ?? null);
    for (const f of readFavourites(from[FAVOURITES_STORE])) { if (own.some(o => o.address === f.address)) same++; else if (own.length >= FAVOURITES_MAX) left++; else { own.push(f); added.traders++; } }
    if (added.traders) items[FAVOURITES_STORE] = JSON.stringify({ v: 1, list: own });
  }
  return { items, added, same, left };
}
export const totalAdded = (a: Added): number => KINDS.reduce((n, k) => n + a.added[k], 0);

/** What a last copy knew of each kind, to say what has changed since: a short mark of its text, never the text. */
export type Marks = Partial<Record<Kind, string>>;
const markOf = (s: string | undefined): string => { let h = 2166136261; for (let i = 0; i < (s?.length ?? 0); i++) { h ^= s!.charCodeAt(i); h = Math.imul(h, 16777619); } return `${s?.length ?? 0}.${(h >>> 0).toString(36)}`; };
export function marksOf(items: Items): Marks { return Object.fromEntries(KINDS.filter(k => items[KEY_OF[k]] !== undefined).map(k => [k, markOf(items[KEY_OF[k]])])); }
export interface LastCopy { readonly at: number; readonly marks: Marks }
export function readLastCopy(raw: string | null): LastCopy | null {
  const r = parse(raw ?? undefined) as { at?: unknown; marks?: unknown } | null; if (!r || typeof r.at !== 'number' || !(r.at > 0 && r.at < 32_503_680_000_000) || !r.marks || typeof r.marks !== 'object') return null;
  const m = r.marks as Record<string, unknown>; return { at: r.at, marks: Object.fromEntries(KINDS.filter(k => typeof m[k] === 'string').map(k => [k, m[k] as string])) };
}
/** The kinds that are not as they were in the last copy. */
export function changedSince(last: LastCopy, items: Items): Kind[] { const now = marksOf(items); return KINDS.filter(k => now[k] !== last.marks[k] && !(now[k] === undefined && last.marks[k] === undefined)); }

/** What this browser keeps, or null where it lets the page read nothing. */
export function itemsHere(): Record<string, string> | null { try { return collectItems(window.localStorage); } catch { return null; } }
