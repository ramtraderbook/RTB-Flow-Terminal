import { createGunzip } from 'node:zlib';
import { open, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
// RTB: read selected order-flow inputs' provenance for the local order-flow manifest coverage notice.
import { AGGTRADES_PROVENANCE, DAY_MS, utcDateOf } from './aggtrades-spec.ts';
import { readArchiveStatus } from './location.mts';
import { mergeOrderflowCoverage, orderflowArchiveCoverage, type OrderflowArchiveCoverage } from './notice-coverage.ts';
import { ORDER_INPUT } from '../orderflow/publish.mts';
import { decodeOrderDay } from '../orderflow/day.mts';

const PROVENANCE = /"provenance":"((?:[^"\\]|\\.)*)"/;
const PREFIX_BYTES = 16 * 1024;
const cache = new Map<string, { generation: string; coverage: readonly OrderflowArchiveCoverage[] }>(); // RTB: one generation per archive root

/** Read just enough of a gzip JSON order-flow input to parse its leading provenance field (never the whole huge day). */
async function inputProvenance(path: string): Promise<string | null> {
  let prefix: Buffer;
  let handle;
  try {
    handle = await open(path, 'r');
    const buffer = Buffer.alloc(PREFIX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, PREFIX_BYTES, 0);
    if (!bytesRead) return null;
    prefix = buffer.subarray(0, bytesRead);
  } catch { return null; }
  finally { await handle?.close().catch(() => undefined); }
  return await new Promise<string | null>(resolveValue => {
    let settled = false, text = '';
    const gunzip = createGunzip();
    const finish = (value: string | null): void => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      resolveValue(value);
    };
    gunzip.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
      const match = PROVENANCE.exec(text);
      if (match) {
        try { finish(JSON.parse(`"${match[1]}"`) as string); } catch { finish(null); }
      } else if (text.length > 64 * 1024) finish(null);
    });
    gunzip.on('error', () => finish(null));
    gunzip.on('end', () => finish(null));
    gunzip.end(prefix);
  });
}

/**
 * RTB: selected published order-flow days' provenance coverage for the same-origin latest.json. Cached per archive
 * generation; scans only each selected input's leading provenance bytes and merges contiguous matching spans.
 */
export async function readOrderflowManifestCoverage(root: string, generation?: string): Promise<readonly OrderflowArchiveCoverage[]> {
  let status;
  try { status = readArchiveStatus(root); } catch { return []; }
  if (!status || (generation && status.generation !== generation)) return [];
  const gen = status.generation;
  const key = resolve(root);
  const held = cache.get(key);
  if (held?.generation === gen) return held.coverage;
  const spans: OrderflowArchiveCoverage[] = [];
  for (const name of status.inputs) {
    const match = ORDER_INPUT.exec(name);
    if (!match) continue;
    const day = Date.parse(`${match[1]}T00:00:00Z`);
    if (!Number.isSafeInteger(day) || utcDateOf(day) !== match[1]) continue;
    const file = join(root, 'days', name);
    const provenance = await inputProvenance(file);
    if (!provenance) continue;
    const tokens = provenance.split(' + ').map(token => token.trim()).filter(Boolean);
    if (!tokens.includes(AGGTRADES_PROVENANCE)) {
      spans.push({ from: day, to: day + DAY_MS, markets: [], provenance: tokens, perpOnly: false });
      continue;
    }
    // Judge perp-only from the instruments that actually hold footprint or flow, not just the provenance token.
    try {
      const decoded = decodeOrderDay(await readFile(file));
      if (decoded.day !== day) continue;
      const span = orderflowArchiveCoverage([decoded])[0];
      if (span) spans.push(span);
    } catch { /* unreadable input is not claimed as perp-only */ }
  }
  const merged = mergeOrderflowCoverage(spans);
  cache.set(key, { generation: gen, coverage: merged });
  return merged;
}

export function clearOrderflowManifestCoverageCache(): void { cache.clear(); }
