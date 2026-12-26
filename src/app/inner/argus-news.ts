import { nextMinute, OVERDUE_MS } from './argus-state.ts';
import type { Says } from './argus-words.ts';
import type { ArgusNews, ArgusWarning, NewsFile, NewsKind } from './files.ts';

/**
 * What Argus has said beside its warnings, at a moment: the list of the panel, and what the stripe in the bottom bar (argus-stripe.ts) says of it all. Pure,
 * tests/inner-argus-news.test.mts.
 */
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Something is news for this long. Then its headline goes from the stripe, so that a glance never takes old news for new. */
export const NEWS_MS = 15 * MINUTE;
/** What the stripe says; the other kinds are in the list alone. */
const ON_STRIPE: readonly NewsKind[] = ['flow-spot', 'flow-perp', 'liquidations', 'alts-volume', 'alts', 'market'];

/** The news as they stood at a moment, the oldest first: a replay knows of none that came later. */
export function newsAt(file: NewsFile, at: number): readonly ArgusNews[] { const all = file.news; let n = all.length; while (n > 0 && all[n - 1]!.t > at) n--; return n === all.length ? all : all.slice(0, n); }

/** What a warning's hour will be bigger than, as its kind is measured (argus-state.ts): the hour before it (`bigger`), or what is usual (the other two). */
export type Than = 'hour' | 'usual';
/**
 * What stands on the stripe: a warning whose hour runs, with the minutes it has left; the newest of the news; how long ago Argus last said anything (`t`); that
 * it cannot be reached or has not looked for a while; or its name alone, because it has said nothing yet (`none`), a replay is on, or its files are on their way (`rests`).
 */
export type Stands = { readonly what: 'warning'; readonly t: number; readonly left: number; readonly than: Than } | { readonly what: 'news'; readonly news: ArgusNews } | { readonly what: 'last'; readonly t: number; readonly ago: Ago } | { readonly what: 'none' | 'offline' | 'rests' };
/** `missed`: when the last news was that the stripe does not say, because something newer or a warning stands there (0: none). `wait`: how long all this holds by itself (ms). */
export interface Stripe { readonly stands: Stands; readonly missed: number; readonly wait: number }

export interface Ago { readonly n: number; readonly unit: 'min' | 'h' | 'days' }
export function agoOf(ms: number): Ago { const m = Math.max(0, ms); return m < HOUR ? { n: Math.floor(m / MINUTE), unit: 'min' } : m < 2 * DAY ? { n: Math.floor(m / HOUR), unit: 'h' } : { n: Math.floor(m / DAY), unit: 'days' }; }

/** Why there is no list of news: it is on its way, it cannot be read, or there is none, which is no fault: the warnings stand by themselves then. */
export type NoNews = 'loading' | 'missing' | 'absent';

/** `warnings`: those known at `at`, the oldest first. */
export function stripeAt(says: Says, warnings: readonly ArgusWarning[], news: NewsFile | NoNews, at: number): Stripe {
  // Until both lists are there nothing is said: the news would come first and a warning push it aside a moment later.
  if (says === 'replay' || says === 'loading' || news === 'loading') return { stands: { what: 'rests' }, missed: 0, wait: Infinity };
  const now = typeof says === 'object' ? says : null, file = typeof news === 'object' ? news : null, known = file ? newsAt(file, at) : [], fresh = known.filter(n => at - n.t < NEWS_MS && ON_STRIPE.includes(n.kind)), head = fresh.at(-1);
  if (now?.running.length) return { stands: { what: 'warning', t: now.running[0]!.t, left: now.left, than: now.running.every(w => w.kind === 'bigger') ? 'hour' : 'usual' }, missed: head?.t ?? 0, wait: nextMinute(now, at) };
  if (head) return { stands: { what: 'news', news: head }, missed: fresh.at(-2)?.t ?? 0, wait: head.t + NEWS_MS - at };
  const late = Math.min(now?.checked ?? -Infinity, file?.checked ?? (news === 'absent' ? Infinity : -Infinity)) + OVERDUE_MS - at; if (late < 0) return { stands: { what: 'offline' }, missed: 0, wait: Infinity };
  // Without a list it is not known what else it said, so not either how long ago the last of it was.
  const t = news === 'absent' ? 0 : Math.max(known.at(-1)?.t ?? 0, warnings.at(-1)?.t ?? 0); if (!t) return { stands: { what: 'none' }, missed: 0, wait: late + 1 };
  const ago = agoOf(at - t), step = ago.unit === 'min' ? MINUTE : ago.unit === 'h' ? HOUR : DAY; return { stands: { what: 'last', t, ago }, missed: 0, wait: Math.min(late + 1, t + (ago.n + 1) * step - at) };
}
/** What of it is new enough to run in, by a name of its own, so that it does so once; '' for anything else. */
export function newOf(s: Stands, at: number): string { const t = s.what === 'news' ? s.news.t : s.what === 'warning' ? s.t : -Infinity; return at - t < NEWS_MS ? `${s.what === 'news' ? s.news.kind : s.what}|${t}` : ''; }

/** Kinds whose side is one of the market's: more buying or a rise, more selling or a fall. Of the others an arrow would say more than is known. */
const PLAIN: readonly NewsKind[] = ['flow-spot', 'flow-perp', 'liquidations', 'alts-volume', 'steady', 'large', 'alts', 'leads', 'market'];
export const arrowOf = (n: ArgusNews): 'up' | 'down' | null => PLAIN.includes(n.kind) ? n.side : null;

/** Up to which of the news the list was looked at, in this browser, for all its tabs: the stripe's lamp goes out then. */
export const NEWS_SEEN_KEY = 'hlm-argus-seen-v1';
export const seenUpTo = (storage: Pick<Storage, 'getItem'> | null): number => { try { const t = Number(storage?.getItem(NEWS_SEEN_KEY) ?? 0); return Number.isFinite(t) ? t : 0; } catch { return 0; } };
