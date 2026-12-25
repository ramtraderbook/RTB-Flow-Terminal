import { el } from './dom.ts';

/** Hand the person a text as a file, which their browser saves among its downloads. */
export function saveFile(name: string, text: string, type = name.endsWith('.txt') ? 'text/plain' : 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type })); el('a', { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
