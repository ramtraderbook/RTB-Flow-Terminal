import { join } from 'node:path';
import { decodeTile, packMs, packStartOf, parseTilesInfo, type TilesInfo } from '../../app/archive/tiles.ts';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import { readArchiveJob } from './archive-worker-client.mts';
import { CRYPTOHFT_PROVENANCE, FLOW_BOOK } from '../archive/depth-sources.mts';
import { readArchiveStatus, SNAPSHOTS } from '../archive/location.mts';
import { DAY, importedSource, readArchiveBytes, TERMINAL } from './archive-reader.mts';

const M = 60_000, STEP = 2, MAX_TILE = 16 << 20;
const INPUT = /^(\d{4}-\d{2}-\d{2})\.(terminal|cryptohft|flow)\.([a-f0-9]{64})\.rtd\.gz$/;
const FLOW = importedSource('RTB Flow Data');
const CRYPTOHFT = importedSource(CRYPTOHFT_PROVENANCE);
export interface DepthObservation extends HistoryColumn { source: string; minutes: 1 | 2; storedAs: string }
interface Input { name: string; kind: string; hash: string }

export function depthArchiveReader(root: string) {
  const status = readArchiveStatus(root), published = new Map<number, Input[]>();
  for (const name of status?.inputs ?? []) {
    const m = INPUT.exec(name);
    if (!m) continue;
    const day = Date.parse(m[1]!);
    const list = published.get(day) ?? [];
    list.push({ name, kind: m[2]!, hash: m[3]! }); published.set(day, list);
  }
  const btc = status ? join(root, SNAPSHOTS, status.generation, 'btc') : '';
  let info: TilesInfo | null | undefined;
  async function tiles(day: number, ids: ReadonlySet<string>, from: number, to: number): Promise<DepthObservation[]> {
    const attributes = new Set(published.get(day)?.map(r => r.kind) ?? []);
    if (!btc || !attributes.size) return [];
    if (info === undefined) {
      const bytes = await readArchiveBytes(join(btc, 'latest.json'), 128 << 10);
      info = bytes ? parseTilesInfo(JSON.parse(bytes.toString('utf8')).tiles) : null;
    }
    if (!info?.levels.includes(STEP)) return [];
    const out: DepthObservation[] = [], len = packMs(STEP, info.packSpan), end = Math.min(to, info.through);
    for (let at = packStartOf(Math.max(from, info.first), STEP, info.packSpan); at < end; at += len) {
      const name = at + len > info.through ? 'head.bin' : `${String(at).padStart(13, '0')}.bin`;
      const bytes = await readArchiveBytes(join(btc, 't', String(STEP), name), MAX_TILE);
      if (!bytes) continue;
      const tile = decodeTile(Uint8Array.from(bytes).buffer, info.packSpan);
      if (!tile || tile.level !== STEP || tile.packStart !== at) continue;
      for (const [inst, columns] of tile.books) {
        if (!ids.has(inst)) continue;
        // A combined tile has no per-minute source mask. On dual-source Binance, guessing would mislabel the provider.
        const ranked = attributes.has('cryptohft') ? CRYPTOHFT : attributes.has('flow') ? FLOW : null;
        const source = inst === FLOW_BOOK && ranked ? attributes.has('terminal') ? null : ranked : attributes.has('terminal') ? TERMINAL : null;
        if (!source) continue;
        for (const column of columns) if (!column.open && column.t >= from && column.t + STEP * M <= end) {
          out.push({ inst, column, step: column.step, source, minutes: 2, storedAs: 'quantized HLMT' });
        }
      }
    }
    return out;
  }
  return {
    markets: status?.books ?? [],
    async read(ids: ReadonlySet<string>, from: number, to: number): Promise<DepthObservation[]> {
      const out: DepthObservation[] = [];
      for (let day = Math.floor(from / DAY) * DAY; day < to; day += DAY) {
        if (!published.has(day)) continue;
        const a = Math.max(from, day), b = Math.min(to, day + DAY);
        // Terminal replaces duplicate exact minutes. An exact input's gaps do not fall back to lossy tiles.
        const files = [...published.get(day)!].sort((x, y) => x.kind.localeCompare(y.kind));
        const inputs = files.map(f => ({ path: join(root, 'days', f.name), sha: f.hash, kind: f.kind }));
        const { present, rows } = await readArchiveJob({ kind: 'depth', day, inputs, ids: [...ids], from: a, to: b });
        if (present) for (const { input, ...row } of rows) {
          const kind = files[input]!.kind;
          out.push({ ...row, source: kind === 'terminal' ? TERMINAL : kind === 'cryptohft' ? CRYPTOHFT : FLOW, minutes: 1, storedAs: 'exact daily input' });
        } else out.push(...await tiles(day, ids, a, b));
      }
      return out;
    },
  };
}