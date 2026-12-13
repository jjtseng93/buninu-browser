import { zstdDecompressSync } from "node:zlib";

export const SCRIPT_ENTRY_LIMIT = 96 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});

// A spare byte lets zstd finish in one chunk without copying the output
// into a concatenated buffer. Limit speculative allocation by both the
// compressed size and a fixed ceiling. For variable-length proof tables,
// estimate a chunk from the input and keep the independent output limit.
export function decompressScriptBytes(packed, maxOutputLength, exactLength = false) {
  if (!exactLength && packed.length >= 256 * 1024) {
    const chunkSize = Math.min(maxOutputLength, packed.length * 4, 16 * 1024 * 1024) + 1;
    return zstdDecompressSync(packed, {maxOutputLength, chunkSize:Math.max(128 * 1024, chunkSize)});
  }
  const single = exactLength && maxOutputLength >= 1024 * 1024 &&
    maxOutputLength <= 24 * 1024 * 1024 && maxOutputLength <= packed.length * 8;
  return zstdDecompressSync(packed, {maxOutputLength, chunkSize:single ? maxOutputLength + 1 : 128 * 1024});
}

// A single non-Latin-1 character can make a large script travel as UTF-16
// across both worker and renderer IPC. Transfer a dedicated UTF-8 buffer
// when it saves at least a quarter, leaving the worker's code intact for
// its subsequent disk write. Lone surrogates require the string path.
export function encodePreparedScript({code, parsed, strict}) {
  if (typeof code !== "string" || code.length < 1024 * 1024 || code.length > SCRIPT_ENTRY_LIMIT - 5 ||
      !/[^\x00-\xff]/.test(code) || !code.isWellFormed()) return null;
  // UTF-8 needs at most three bytes per UTF-16 code unit. Only preflight
  // the exact size when encoding could exceed the entry allocation limit.
  const limit = SCRIPT_ENTRY_LIMIT - 5;
  if (code.length * 3 > limit && Buffer.byteLength(code, "utf8") > Math.min(limit, code.length * 1.5)) return null;
  const packed = Buffer.from(code, "utf8");
  if (packed.length > code.length * 1.5) return null;
  return {packed, rawUtf8:true, length:packed.length, parsed, strict};
}

export function unpackPreparedScript({packed, rawUtf8, length, parsed, strict}) {
  if (!Number.isSafeInteger(length) || length <= 0 || length > SCRIPT_ENTRY_LIMIT - 5)
    throw new RangeError("Invalid prepared script size");
  const bytes = rawUtf8 ? packed : decompressScriptBytes(packed, length, true);
  if (bytes.length !== length) throw new RangeError("Incomplete prepared script");
  return {code:utf8.decode(bytes), parsed, strict};
}
