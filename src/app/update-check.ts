/**
 * Whether the site serves a newer build than this tab runs. A tab keeps the build it was opened with for as long as it lives: the page
 * never reloads itself (lazy.ts: a reload loses what the tab holds only in memory), and it fetches the screenshot tool soon after it starts,
 * so a deploy cannot take that away. On 2026-11-08 a tab opened before a deploy was still drawing pictures without its fixes fifteen hours
 * later, and nothing said so. So the page asks now and then which build the site serves, and when it is another one it says so
 * (update-notice.ts). Only the person reloads.
 *
 * A build is named by its first script, `assets/index-<hash>.js`: each file's name carries a hash of what it holds and of the names of the
 * files it loads, so the name changes with any change to the code or the styles (a one-value change to `styles.css` renamed it, measured
 * 2026-11-12), and the same build gives the same name (a build on this PC named its files as the site's own build of that commit did; the
 * daily run changes the coin list and the Macro view's data files alone, which the page fetches). A page that is not a build (the development server's
 * `/boot.ts`), or not served over HTTP, has no name and asks nothing.
 */
import { STALE_EVENT } from './lazy.ts';

/** How often a tab that is shown asks (ms). */
export const CHECK_EVERY_MS = 15 * 60_000;
/** The first question, after the start: a page opened from the browser's cache (GitHub Pages lets it keep the page ten minutes) can be stale from the start. */
export const FIRST_CHECK_MS = 2 * 60_000;
/** A tab shown again asks at once when its last question is at least this old (ms), and no timed question comes sooner after another. */
export const SHOWN_AGAIN_MS = 5 * 60_000;
/**
 * How long a notice put away stays away (ms): a day, whatever is deployed meanwhile. The site is deployed several times on some days, and a
 * notice for each deploy would nag about a choice already made; a tab still behind a day later is told again.
 */
export const QUIET_MS = 24 * 3_600_000;
/** How long one question may take (ms). */
export const CHECK_TIMEOUT_MS = 20_000;
/** Transient query parameter used when applying an update via eligible top-level replace navigation; stripped on boot. */
export const UPDATE_PARAM = '_u';
/** At most this many hashed startup assets are prewarmed for a detected release. */
export const MAX_PREWARM_ASSETS = 16;
/** Default concurrency for quiet background asset prewarming. */
export const PREWARM_CONCURRENCY = 2;
/** Timeout per prewarmed asset fetch (ms). */
export const PREWARM_TIMEOUT_MS = 30_000;
/** Short settle delay before background prewarming starts after detection (ms). */
export const PREWARM_SETTLE_MS = 1_000;

/** Strict content-hashed build asset filename under `assets/` (never source maps, unhashed files, or traversal). */
const HASHED_ASSET = /^(?:\.\/)?assets\/([\w.-]+-[\w-]{6,}\.(?:js|css|wasm))$/;

/** The name of a build from the address of its first script (`./assets/index-NYsfP7Ku.js` gives `index-NYsfP7Ku.js`); null for a script that is not a build's. */
export function buildOf(src: string | null | undefined): string | null {
  if (!src) return null;
  const m = /(?:^|\/)assets\/([\w-]+-[\w-]{6,}\.js)(?:[?#].*)?$/.exec(src.trim());
  return m ? m[1]! : null;
}

/** Normalize a relative build asset reference (`./assets/<name>-<hash>.<ext>`) or return null if invalid/unsafe. */
export function hashedAssetOf(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (trimmed.includes('..') || trimmed.includes('\\') || /[?#]/.test(trimmed)) return null;
  const m = HASHED_ASSET.exec(trimmed);
  return m ? `./assets/${m[1]!}` : null;
}

/** Extract an attribute value from an HTML start tag (double-quoted, single-quoted, or unquoted). */
function attrOf(tag: string, name: string): string | null {
  const re = new RegExp(`(?:^|[\\s/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? null) : null;
}

/** Decode minimal HTML attribute entities (`&quot;`, `&#34;`, `&#39;`, `&amp;`) for JSON meta content. */
function decodeAttr(value: string): string {
  return value.replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
}

/** Parse `<meta name="hlm-i18n" content="...">` into a validated map of language code -> `./assets/...js`. */
export function i18nAssetsIn(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const name = attrOf(tag[0], 'name');
    if (!name || name.toLowerCase() !== 'hlm-i18n') continue;
    const raw = attrOf(tag[0], 'content');
    if (!raw || raw.length > 8_192) continue;
    try {
      const parsed = JSON.parse(decodeAttr(raw)) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      for (const [code, ref] of Object.entries(parsed as Record<string, unknown>)) {
        if (!/^[a-z]{2}$/.test(code) || typeof ref !== 'string') continue;
        const asset = hashedAssetOf(ref);
        if (asset && asset.endsWith('.js')) out[code] = asset;
      }
    } catch { /* ignore malformed meta */ }
  }
  return out;
}

export interface UpdateAssetsOptions {
  /** Active UI language code (`en` needs no language pack). */
  language?: string;
  /** Whether to include `feeds.worker-*.js` (browser-only mode; false on local BTC server). */
  includeFeedsWorker?: boolean;
}

/**
 * Startup assets referenced by a built page's HTML, validated as content-hashed `./assets/*` files:
 * entry module, modulepreload chunks, preloaded CSS/WASM, worker prefetches (skipping `feeds.worker` when not needed),
 * and the active non-English language pack from `<meta name="hlm-i18n">`.
 */
export function updateAssetsIn(html: string, { language = 'en', includeFeedsWorker = true }: UpdateAssetsOptions = {}): string[] {
  const seen = new Set<string>(), out: string[] = [];
  const add = (ref: string | null | undefined): void => {
    if (out.length >= MAX_PREWARM_ASSETS) return;
    const asset = hashedAssetOf(ref);
    if (!asset || seen.has(asset)) return;
    if (!includeFeedsWorker && /^\.\/assets\/feeds\.worker-[\w-]+\.js$/.test(asset)) return;
    seen.add(asset);
    out.push(asset);
  };
  for (const tag of html.matchAll(/<script\b[^>]*>/gi)) {
    const type = attrOf(tag[0], 'type');
    if (type?.toLowerCase() === 'module') add(attrOf(tag[0], 'src'));
  }
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attrOf(tag[0], 'rel')?.toLowerCase();
    if (rel === 'modulepreload' || rel === 'preload' || rel === 'prefetch' || rel === 'stylesheet') add(attrOf(tag[0], 'href'));
  }
  if (language && language !== 'en') {
    const packs = i18nAssetsIn(html);
    if (packs[language]) add(packs[language]);
  }
  return out;
}

/** Hashed `./assets/*` URLs already referenced by the running document (same origin), so unchanged assets are not re-fetched. */
export function ownAssets(doc: Document = document, language = 'en'): Set<string> {
  const out = new Set<string>(), here = doc.location;
  if (!here || !/^https?:$/.test(here.protocol)) return out;
  const take = (raw: string | null | undefined): void => {
    if (!raw) return;
    let url: URL;
    try { url = new URL(raw, here.href); } catch { return; }
    if (url.origin !== here.origin) return;
    const m = /(?:^|\/)assets\/([\w.-]+-[\w-]{6,}\.(?:js|css|wasm))$/.exec(url.pathname);
    if (m) out.add(`./assets/${m[1]!}`);
  };
  for (const s of doc.querySelectorAll?.<HTMLScriptElement>('script[src]') ?? []) take(s.src);
  for (const l of doc.querySelectorAll?.<HTMLLinkElement>('link[href]') ?? []) take(l.href);
  if (language && language !== 'en' && typeof doc.querySelector === 'function') {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="hlm-i18n"]');
    const content = meta?.getAttribute('content');
    if (content) {
      const packs = i18nAssetsIn(`<meta name="hlm-i18n" content="${content.replace(/"/g, '&quot;')}">`);
      if (packs[language]) out.add(packs[language]!);
    }
  }
  return out;
}

/** Return only the startup assets in `next` that are not already present in `current`. */
export const diffAssets = (next: readonly string[], current: ReadonlySet<string>): string[] => next.filter(a => !current.has(a));

/** Build a short, URL-safe cache/transition token from a deployed build filename (`index-Ab12Cd34.js` -> `Ab12Cd34`). */
export function updateTokenOf(deployed: string | null | undefined, now: number = Date.now()): string {
  if (deployed) {
    const m = /-([\w-]{6,})\.js$/.exec(deployed.trim());
    if (m) return m[1]!.slice(0, 16);
  }
  return now.toString(36);
}

/**
 * Target URL for applying an update via `location.replace()` so browsers treat it as an eligible cross-document
 * same-origin navigation (enabling cross-document View Transitions and bypassing stale HTML caches) while preserving
 * all existing query parameters (`coin`, `lang`, `source`, etc.) and hash. Returns null for non-HTTP URLs.
 */
export function updateNavigationUrl(href: string, deployed: string | null | undefined = null, now: number = Date.now()): string | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  let token = updateTokenOf(deployed, now);
  if (url.searchParams.get(UPDATE_PARAM) === token) token = `${token}-${now.toString(36)}`;
  url.searchParams.set(UPDATE_PARAM, token);
  return url.href;
}

/** Remove the transient `_u` update-navigation token on boot so the address bar and bookmarks stay clean. Returns true if present. */
export function stripUpdateParam(host: { location: Pick<Location, 'href' | 'search'>; history: Pick<History, 'replaceState' | 'state'> } | null =
  typeof location === 'undefined' || typeof history === 'undefined' ? null : { location, history }): boolean {
  if (!host) return false;
  try {
    const url = new URL(host.location.href);
    if (!url.searchParams.has(UPDATE_PARAM)) return false;
    url.searchParams.delete(UPDATE_PARAM);
    host.history.replaceState(host.history.state, '', url.href);
    return true;
  } catch { return false; }
}

/** Whether background asset prewarming is permitted right now (visible tab, not Save-Data or 2G). */
export function shouldPrewarm(doc: Pick<Document, 'visibilityState'> = document, nav: { connection?: { saveData?: boolean; effectiveType?: string } } = typeof navigator === 'undefined' ? {} : (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })): boolean {
  if (doc.visibilityState === 'hidden') return false;
  const conn = nav.connection;
  if (conn?.saveData === true) return false;
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return false;
  return true;
}

export interface PrewarmResult { fetched: number; failed: number; aborted: boolean }

/**
 * Quietly fetch content-hashed startup assets into the browser HTTP cache without executing or applying them.
 * Reads each response body to completion so the browser commits it to disk cache; swallows individual failures.
 */
export async function prewarmAssets(assets: readonly string[], {
  base,
  signal,
  concurrency = PREWARM_CONCURRENCY,
  timeoutMs = PREWARM_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  canContinue,
}: {
  base: string;
  signal?: AbortSignal;
  concurrency?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Re-checked before dispatching each queued asset (e.g. tab hidden or Save-Data toggled mid-prewarm). */
  canContinue?: () => boolean;
}): Promise<PrewarmResult> {
  if (!assets.length || signal?.aborted || (canContinue && !canContinue())) {
    return { fetched: 0, failed: 0, aborted: Boolean(signal?.aborted || (canContinue && !canContinue())) };
  }
  let baseUrl: URL;
  try { baseUrl = new URL('./', base); } catch { return { fetched: 0, failed: assets.length, aborted: false }; }
  if (!/^https?:$/.test(baseUrl.protocol)) return { fetched: 0, failed: assets.length, aborted: false };
  let index = 0, fetched = 0, failed = 0, halted = false;
  const limit = Math.max(1, Math.min(concurrency, assets.length));
  const worker = async (): Promise<void> => {
    while (!signal?.aborted && !halted) {
      if (canContinue && !canContinue()) { halted = true; return; }
      const i = index++;
      if (i >= assets.length) return;
      const asset = hashedAssetOf(assets[i]);
      if (!asset) { failed++; continue; }
      let url: URL;
      try { url = new URL(asset, baseUrl); } catch { failed++; continue; }
      if (url.origin !== baseUrl.origin) { failed++; continue; }
      const itemCtrl = new AbortController();
      const onAbort = (): void => itemCtrl.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = timeoutMs > 0 ? setTimeout(() => itemCtrl.abort(), timeoutMs) : null;
      try {
        // Match the CORS + same-origin credentials mode of module scripts, modulepreload, preloaded styles/WASM and module workers.
        const init: RequestInit & { priority?: 'low' } = { mode: 'cors', credentials: 'same-origin', cache: 'default', signal: itemCtrl.signal, priority: 'low' };
        const res = await fetchImpl(url, init);
        if (!res.ok) { failed++; continue; }
        await res.arrayBuffer();
        fetched++;
      } catch {
        if (signal?.aborted || halted) return;
        failed++;
      } finally {
        if (timer !== null) clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return { fetched, failed, aborted: Boolean(signal?.aborted || halted) };
}

/** The build a page's HTML starts: the first module script it names that is a build's (attributes in any order, any quotes), or null. */
export function buildIn(html: string): string | null {
  for (const tag of html.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\stype\s*=\s*(["']?)module\1(?=[\s/>])/i.test(tag[0])) continue;
    const src = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag[0]);
    const name = buildOf(src ? src[1] ?? src[2] ?? src[3] : null);
    if (name) return name;
  }
  return null;
}

/** What an answer means for the notice: a newer build to offer, the tab's own build again (an offer is taken back), or nothing known. */
export type BuildAnswer = 'offer' | 'withdraw' | 'none';

/** What the site's answer `deployed` means for a tab running `own`: no answer, or one that names no build, changes nothing. */
export function answerFor(own: string | null, deployed: string | null): BuildAnswer {
  if (!own || !deployed) return 'none';
  return deployed === own ? 'withdraw' : 'offer';
}

/** Whether a notice may be shown at `now`: not within a day of the person's putting one away at `dismissedAt` (0: never). */
export const mayOffer = (dismissedAt: number, now: number): boolean => !(dismissedAt > 0 && now - dismissedAt < QUIET_MS);

/** Whether a question is due at `now`, the last asked at `lastAsked`: a shown tab asks again no sooner than five minutes after the last. */
export const dueWhenShown = (lastAsked: number, now: number): boolean => now - lastAsked >= SHOWN_AGAIN_MS;

/**
 * The build this page runs: its first module script of this page's own origin that is a build's. A script another origin put on the page
 * (an extension's) is not the page's build: taken for it, it would differ from every answer and the notice would never go.
 */
export function ownBuild(doc: Document = document): string | null {
  const here = doc.location;
  if (!here || !/^https?:$/.test(here.protocol)) return null;
  for (const script of doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')) {
    let url: URL;
    try { url = new URL(script.src, here.href); } catch { continue; }
    if (url.origin !== here.origin) continue;
    const name = buildOf(url.pathname);
    if (name) return name;
  }
  return null;
}

export interface BuildWatch {
  /** The build this tab runs (null: not a build, and nothing is asked). */
  readonly own: string | null;
  /** Ask now (also the page's debugging object, `__hlm.update.check()`): the name the site gave, or null for no answer. */
  check(): Promise<string | null>;
  /** Cancel any in-flight background asset prewarming (e.g. when the user dismisses the notice). */
  cancelPrewarm(): void;
  /** Stop scheduled polling timers and cancel prewarming (used by tests and teardown). */
  stop(): void;
  /** The build currently staged/prewarmed (or prewarming), for diagnostics and tests. */
  readonly staged: string | null;
}

export interface WatchPrewarmOptions {
  /** Active language code (`en` skips language packs). */
  language?: () => string;
  /** Whether `feeds.worker` is needed for this tab (browser mode only). */
  includeFeedsWorker?: () => boolean;
  /** Whether the update notice may currently be offered (false while dismissed for 24 h). */
  mayOffer?: () => boolean;
  /** Delay before starting prewarm fetches (ms; defaults to `PREWARM_SETTLE_MS`). */
  settleMs?: number;
  /** Max concurrent prewarm fetches (defaults to `PREWARM_CONCURRENCY`). */
  concurrency?: number;
}

export interface WatchBuildOptions {
  /** Quietly prewarm changed startup assets into the HTTP cache when a newer build is detected. */
  prewarm?: WatchPrewarmOptions;
}

/**
 * Ask the site which build it serves, the page itself (`./`) past the browser's cache (`no-cache`: an unchanged page is a short "not
 * modified"): a couple of minutes after the start, then every quarter of an hour while the tab is shown, when it is shown again after five
 * minutes or more, and at once when a part of the page could not be fetched (lazy.ts: a deploy took it away). A hidden tab asks nothing (a
 * notice it cannot show is no use). One question at a time, and the timed ones no sooner than five minutes after the last; one that fails
 * changes nothing. `answer` gets what each answer means (`answerFor`) and the name the site gave.
 */
export function watchBuild(answer: (meaning: BuildAnswer, deployed: string | null) => void, doc: Document = document, options: WatchBuildOptions = {}): BuildWatch {
  const own = ownBuild(doc);
  // As if asked three minutes before the start: the first question's time is the first time a question is due, so a tab hidden at two
  // minutes and shown again soon after asks then rather than at the quarter of an hour. A second to spare: the timer keeps its own clock,
  // and with the wall clock a millisecond behind it when it fires, the first question would wait for the quarter.
  let asking: Promise<string | null> | null = null, lastAsked = Date.now() + FIRST_CHECK_MS - SHOWN_AGAIN_MS - 1_000;
  let prewarmCtrl: AbortController | null = null, prewarmTimer: ReturnType<typeof setTimeout> | null = null;
  let staged: string | null = null, prewarmed = false;
  let stopped = false, checkGen = 0;
  const cancelPrewarm = (): void => {
    if (prewarmTimer !== null) { clearTimeout(prewarmTimer); prewarmTimer = null; }
    if (prewarmCtrl) { prewarmCtrl.abort(); prewarmCtrl = null; }
    if (!prewarmed) staged = null;
  };
  const stagePrewarm = (deployed: string, html: string): void => {
    const cfg = options.prewarm;
    if (!cfg || stopped) return;
    if (cfg.mayOffer && !cfg.mayOffer()) return;
    if (!shouldPrewarm(doc)) return;
    if (staged === deployed && (prewarmed || prewarmCtrl || prewarmTimer !== null)) return;
    cancelPrewarm();
    staged = deployed; prewarmed = false;
    const lang = cfg.language?.() ?? 'en';
    const assets = diffAssets(updateAssetsIn(html, { language: lang, includeFeedsWorker: cfg.includeFeedsWorker?.() ?? true }), ownAssets(doc, lang));
    if (!assets.length) { prewarmed = true; return; }
    const start = (): void => {
      prewarmTimer = null;
      if (stopped || staged !== deployed) return;
      if ((cfg.mayOffer && !cfg.mayOffer()) || !shouldPrewarm(doc)) { staged = null; return; }
      const ctrl = new AbortController();
      prewarmCtrl = ctrl;
      void prewarmAssets(assets, {
        base: doc.location.href,
        signal: ctrl.signal,
        concurrency: cfg.concurrency ?? PREWARM_CONCURRENCY,
        canContinue: () => !stopped && staged === deployed && shouldPrewarm(doc) && (!cfg.mayOffer || cfg.mayOffer()),
      }).then(res => {
        if (prewarmCtrl === ctrl) prewarmCtrl = null;
        if (!stopped && !res.aborted && res.failed === 0 && staged === deployed) prewarmed = true;
        else if (staged === deployed && (stopped || !res.aborted)) staged = null;
      });
    };
    const delay = cfg.settleMs ?? PREWARM_SETTLE_MS;
    if (delay <= 0) start();
    else prewarmTimer = setTimeout(start, delay);
  };
  const ask = async (): Promise<{ deployed: string | null; html: string | null }> => {
    try {
      const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(CHECK_TIMEOUT_MS) : undefined;
      const res = await fetch(new URL('./', doc.location.href), { cache: 'no-cache', ...(signal ? { signal } : {}) });
      if (!res.ok) return { deployed: null, html: null };
      const html = await res.text();
      return { deployed: buildIn(html), html };
    } catch { return { deployed: null, html: null }; }
  };
  const check = (): Promise<string | null> => {
    if (!own || stopped) return Promise.resolve(null);
    if (asking) return asking;
    lastAsked = Date.now();
    const gen = checkGen;
    asking = ask().then(({ deployed, html }) => {
      asking = null;
      if (stopped || gen !== checkGen) return null;
      const meaning = answerFor(own, deployed);
      answer(meaning, deployed);
      if (meaning === 'offer' && deployed && html) stagePrewarm(deployed, html);
      else if (meaning === 'withdraw') { prewarmed = false; cancelPrewarm(); staged = null; }
      return deployed;
    });
    return asking;
  };
  let firstTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const due = (): boolean => !stopped && doc.visibilityState !== 'hidden' && dueWhenShown(lastAsked, Date.now());
  const onVisibility = (): void => {
    if (stopped) return;
    if (doc.visibilityState === 'hidden') { cancelPrewarm(); return; }
    if (due()) void check();
  };
  const onStale = (): void => { if (!stopped) void check(); };
  const conn = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: { addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void } }).connection;
  const onConnection = (): void => { if (!stopped && !shouldPrewarm(doc)) cancelPrewarm(); };
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    checkGen++;
    prewarmed = false;
    cancelPrewarm();
    staged = null;
    if (firstTimer !== null) { clearTimeout(firstTimer); firstTimer = null; }
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    if (own) {
      doc.removeEventListener?.('visibilitychange', onVisibility);
      doc.removeEventListener?.(STALE_EVENT, onStale);
      conn?.removeEventListener?.('change', onConnection);
    }
  };
  if (own) {
    firstTimer = setTimeout(() => { firstTimer = null; if (due()) void check(); }, FIRST_CHECK_MS);
    (firstTimer as { unref?: () => void }).unref?.();
    pollTimer = setInterval(() => { if (due()) void check(); }, CHECK_EVERY_MS);
    (pollTimer as { unref?: () => void }).unref?.();
    doc.addEventListener('visibilitychange', onVisibility);
    doc.addEventListener(STALE_EVENT, onStale);
    conn?.addEventListener?.('change', onConnection);
  }
  return { own, check, cancelPrewarm, stop, get staged() { return staged; } };
}
