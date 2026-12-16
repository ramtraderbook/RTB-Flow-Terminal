import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { readArchiveStatus, missing } from '../archive/location.mts';
import { ORDER_INPUT } from '../orderflow/publish.mts';
import { parseOrderDay, type OrderflowDay } from '../orderflow/day.mts';

export const DAY = 86_400_000;
const MAX_INPUT = 128 << 20;
const unzip = promisify(gunzip);
export const inflateDay = (bytes: Buffer) => unzip(bytes, { maxOutputLength: 256 << 20 });
export const LIVE = 'live recorder', TERMINAL = 'rtb archive: terminal';
export const importedSource = (provider: string): string => `rtb archive: imported ${provider.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 100) || 'unknown provider'}`;

/** Read immutable published inputs one day at a time; missing files are gaps, not zeros. */
export async function readArchiveBytes(path: string, limit = MAX_INPUT, sha?: string): Promise<Buffer | null> {
  try {
    const st = await lstat(path);
    if (!st.isFile() || st.isSymbolicLink() || st.size > limit) return null;
    const bytes = await readFile(path);
    return bytes.length <= limit && (!sha || createHash('sha256').update(bytes).digest('hex') === sha) ? bytes : null;
  } catch (error) { if (missing(error)) return null; throw error; }
}

export interface OrderArchive {
  markets: readonly string[];
  intersects(from: number, to: number): boolean;
  days(from: number, to: number): AsyncIterable<{ source: string; data: OrderflowDay }>;
}

export function orderflowReader(root: string): OrderArchive {
  const published = readArchiveStatus(root);
  const files = (published?.inputs ?? []).flatMap(name => {
    const m = ORDER_INPUT.exec(name);
    return m ? [{ name, day: Date.parse(m[1]!), sha: m[2]! }] : [];
  }).sort((a, b) => a.day - b.day);
  return {
    markets: published?.books ?? [],
    intersects: (from, to) => files.some(f => f.day < to && f.day + DAY > from),
    async *days(from, to) {
      for (const f of files) {
        if (f.day >= to || f.day + DAY <= from) continue;
        const bytes = await readArchiveBytes(join(root, 'days', f.name), MAX_INPUT, f.sha);
        if (!bytes) continue;
        const data = parseOrderDay(await inflateDay(bytes));
        if (data.day !== f.day) continue;
        const source = data.provenance === 'Terminal verified nightly backup' ? TERMINAL : importedSource(data.provenance);
        yield { source, data };
      }
    },
  };
}
