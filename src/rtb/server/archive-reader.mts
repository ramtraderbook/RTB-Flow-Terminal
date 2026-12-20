import { join } from 'node:path';
import { readArchiveStatus } from '../archive/location.mts';
import { TERMINAL_ORDERFLOW_PROVENANCE, type OrderflowDay, type OrderflowSection } from '../orderflow/day.mts';
import { ORDER_INPUT } from '../orderflow/publish.mts';
import type { OrderSlice } from './archive-worker.mts';
import { readArchiveJob, type OrderProjection } from './archive-worker-client.mts';

export const DAY = 86_400_000;
export { readArchiveBytes } from './archive-io.mts';
export const LIVE = 'live recorder', TERMINAL = 'rtb archive: terminal';
export const importedSource = (provider: string): string => `rtb archive: imported ${provider.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 100) || 'unknown provider'}`;
export const provenanceSource = (provenance: string): string => provenance === TERMINAL_ORDERFLOW_PROVENANCE ? TERMINAL : importedSource(provenance);
export const sectionSourceLabel = (data: Pick<OrderflowDay, 'provenance' | 'provenanceBySection'>, section: OrderflowSection): string =>
  provenanceSource(data.provenanceBySection?.[section] ?? data.provenance);

export interface OrderArchive {
  markets: readonly string[];
  intersects(from: number, to: number): boolean;
  days(from: number, to: number, projection: OrderProjection): AsyncIterable<{ source: string; data: OrderSlice }>;
}

export function orderflowReader(root: string): OrderArchive {
  const published = readArchiveStatus(root);
  const files = (published?.inputs ?? []).flatMap(name => {
    const m = ORDER_INPUT.exec(name);
    return m ? [{ name, day: Date.parse(m[1]!), sha: m[3]! }] : [];
  }).sort((a, b) => a.day - b.day);
  return {
    markets: published?.books ?? [],
    intersects: (from, to) => files.some(f => f.day < to && f.day + DAY > from),
    async *days(from, to, projection) {
      for (const f of files) {
        if (f.day >= to || f.day + DAY <= from) continue;
        const data = await readArchiveJob({ kind: 'order', path: join(root, 'days', f.name), sha: f.sha, from, to, projection });
        if (data?.day !== f.day) continue;
        const source = provenanceSource(data.provenance);
        yield { source, data };
      }
    },
  };
}
