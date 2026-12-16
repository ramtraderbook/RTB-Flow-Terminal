import { gunzipSync, gzipSync } from 'node:zlib';

/** Published exact-input limits shared by the publishers, synchronous decoders and archive worker. */
export const MAX_COMPRESSED_DAY_BYTES = 128 << 20;
export const MAX_INFLATED_DAY_BYTES = 256 << 20;

function checkCompressed(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_COMPRESSED_DAY_BYTES) throw new Error('Archive day exceeds compressed size limit');
}

export function compressArchiveDay(raw: Uint8Array): Buffer {
  if (raw.byteLength > MAX_INFLATED_DAY_BYTES) throw new Error('Archive day exceeds inflated size limit');
  const compressed = gzipSync(raw, { level: 4 });
  checkCompressed(compressed);
  return compressed;
}

export function inflateArchiveDay(compressed: Uint8Array): Buffer {
  checkCompressed(compressed);
  return gunzipSync(compressed, { maxOutputLength: MAX_INFLATED_DAY_BYTES });
}
