import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { missing } from '../archive/location.mts';

import { MAX_COMPRESSED_DAY_BYTES, MAX_INFLATED_DAY_BYTES } from '../archive/input-limits.mts';
const unzip = promisify(gunzip);
export const inflateDay = (bytes: Buffer) => unzip(bytes, { maxOutputLength: MAX_INFLATED_DAY_BYTES });

/** Read immutable published inputs one day at a time; missing files are gaps, not zeros. */
export async function readArchiveBytes(path: string, limit = MAX_COMPRESSED_DAY_BYTES, sha?: string): Promise<Buffer | null> {
  try {
    const st = await lstat(path);
    if (!st.isFile() || st.isSymbolicLink() || st.size > limit) return null;
    const bytes = await readFile(path);
    return bytes.length <= limit && (!sha || createHash('sha256').update(bytes).digest('hex') === sha) ? bytes : null;
  } catch (error) { if (missing(error)) return null; throw error; }
}
