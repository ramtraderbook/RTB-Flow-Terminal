/**
 * Shared service URL validation helpers for build-time overrides (`import.meta.env.VITE_*`)
 * and runtime loopback-only test overrides (`?history=`, `?levels=`, `?plus=`).
 * Callers pass literal `import.meta.env.VITE_*` accesses so Vite statically replaces them at build time.
 */

/** Return true for IPv4, IPv6, or hostname loopback targets (`localhost`, `127.0.0.1`, `[::1]`). */
export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/**
 * Parse a trimmed URL that contains no credentials, query string, or fragment—including bare `?` or `#`
 * delimiters whose parsed `.search` / `.hash` properties are empty strings.
 */
export function parseCleanUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (trimmed === '' || /[?#]/.test(trimmed)) return null;
  let parsed: URL;
  try { parsed = new URL(trimmed); } catch { return null; }
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') return null;
  return parsed;
}

/** Return true when `url` uses `https:`, or `http:` strictly on loopback (`localhost`, `127.0.0.1`, `[::1]`). */
export function isAllowedServiceUrl(url: URL): boolean {
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && isLoopbackHost(url.hostname);
}

/**
 * Resolve an optional build-time URL override:
 * - `undefined` keeps `fallback` (the default build);
 * - `''` or `'off'` disables the service (exchange-only static build);
 * - an `https://` URL (or loopback `http://`) without credentials, query, or fragment (including bare `?`/`#`) is accepted;
 * - any malformed or unsafe value resolves to `''` rather than silently falling back to another host.
 */
export function resolveConfiguredUrl(raw: unknown, fallback: string, options?: { stripTrailingSlash?: boolean }): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'off') return '';
  const parsed = parseCleanUrl(trimmed);
  if (!parsed || !isAllowedServiceUrl(parsed)) return '';
  return options?.stripTrailingSlash ? parsed.href.replace(/\/+$/, '') : parsed.href;
}

/** Resolve a root-relative service path on an HTTP(S) page, never a network-path reference or an external URL. */
export function resolveSameOriginBase(path: string, origin: string): string {
  const base = parseCleanUrl(origin);
  if (!base || (base.protocol !== 'http:' && base.protocol !== 'https:') || base.pathname !== '/') return '';
  if (!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/.test(path)) return '';
  return new URL(path, base).href.replace(/\/+$/, '');
}

/**
 * Resolve an optional runtime loopback-only override (`?history=`, `?levels=`, `?plus=`):
 * accepts `http:` or `https:` strictly on `localhost`, `127.0.0.1`, or `[::1]` with no credentials, query,
 * or fragment (including bare `?`/`#`). Returns `null` when absent or invalid so the caller's configured URL stands.
 */
export function resolveLoopbackUrl(raw: string | null | undefined, options?: { stripTrailingSlash?: boolean }): string | null {
  if (!raw) return null;
  const parsed = parseCleanUrl(raw);
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !isLoopbackHost(parsed.hostname)) return null;
  return options?.stripTrailingSlash ? parsed.href.replace(/\/+$/, '') : parsed.href;
}
