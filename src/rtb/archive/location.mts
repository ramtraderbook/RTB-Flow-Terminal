import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const GENERATION = /^[a-f0-9]{64}$/;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const ARCHIVE_POINTER = 'current.json';
export const SNAPSHOTS = 'snapshots';

export interface PublishedArchive {
  v: 1;
  generation: string;
  first: string;
  last: string;
  inputBytes: number;
  tileBytes: number;
  inputs: string[];
  books: string[];
}

export function heatmapArchiveDir(repo = process.cwd(), configured = process.env.RTB_ARCHIVE_DIR): string {
  return resolve(repo, configured?.trim() || 'data/rtb-archive/heatmap');
}

export function orderflowArchiveDir(repo = process.cwd(), configured = process.env.RTB_ORDERFLOW_ARCHIVE_DIR): string {
  return resolve(repo, configured?.trim() || 'data/rtb-archive/orderflow');
}

export function readArchiveStatus(root: string): PublishedArchive | null {
  let content: string;
  try { content = readFileSync(join(root, ARCHIVE_POINTER), 'utf8'); }
  catch (error) { if (missing(error)) return null; throw error; }
  const s = JSON.parse(content) as Partial<PublishedArchive> | null;
  if (!s || s.v !== 1 || typeof s.generation !== 'string' || !GENERATION.test(s.generation) ||
    typeof s.first !== 'string' || !DATE.test(s.first) || typeof s.last !== 'string' || !DATE.test(s.last) || s.first > s.last ||
    !Number.isSafeInteger(s.inputBytes) || s.inputBytes! < 0 || !Number.isSafeInteger(s.tileBytes) || s.tileBytes! < 0 ||
    !Array.isArray(s.inputs) || !s.inputs.every(x => typeof x === 'string') || !Array.isArray(s.books) || !s.books.every(x => typeof x === 'string')) {
    throw new Error('Invalid heatmap archive pointer');
  }
  return s as PublishedArchive;
}

export function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}