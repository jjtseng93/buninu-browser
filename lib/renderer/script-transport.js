import { zstdDecompressSync } from "node:zlib";

export const SCRIPT_ENTRY_LIMIT = 96 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});

// Large script bundles use fewer output chunks at 128 KiB without
// preallocating the full length advertised by a cache entry.
export function decompressScriptBytes(packed, maxOutputLength) {
  return zstdDecompressSync(packed, {maxOutputLength, chunkSize:128 * 1024});
}

export function unpackPreparedScript({packed, length, parsed, strict}) {
  if (!Number.isSafeInteger(length) || length <= 0 || length > SCRIPT_ENTRY_LIMIT - 5)
    throw new RangeError("Invalid prepared script size");
  const bytes = decompressScriptBytes(packed, length);
  if (bytes.length !== length) throw new RangeError("Incomplete prepared script");
  return {code:utf8.decode(bytes), parsed, strict};
}
