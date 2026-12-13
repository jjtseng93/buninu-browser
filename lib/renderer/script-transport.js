import { zstdDecompressSync } from "node:zlib";

export const SCRIPT_ENTRY_LIMIT = 96 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});

// Large script bundles use fewer output chunks at 128 KiB without
// preallocating the full length advertised by a cache entry.
export function decompressScriptBytes(packed, maxOutputLength) {
  return zstdDecompressSync(packed, {maxOutputLength, chunkSize:128 * 1024});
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
  const bytes = rawUtf8 ? packed : decompressScriptBytes(packed, length);
  if (bytes.length !== length) throw new RangeError("Incomplete prepared script");
  return {code:utf8.decode(bytes), parsed, strict};
}
