import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";

export const SCRIPT_ENTRY_LIMIT = 96 * 1024 * 1024;
export const MODULE_SOURCE_LIMIT = 4 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});
const compressionOptions = {params:{[constants.ZSTD_c_compressionLevel]:1}};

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

function compressForTransfer(bytes) {
  const length = bytes.byteLength;
  const packed = zstdCompressSync(bytes, compressionOptions);
  if (packed.byteLength > length * 0.75) return null;
  // Only transfer a dedicated buffer, even for very small compressed output.
  return {length, packed:packed.buffer.byteLength === packed.byteLength ? packed : Uint8Array.from(packed)};
}

// Run in the disk worker. A large rewrite can otherwise occupy several IPC
// reads ahead of smaller resources. Preserve the fetched bytes independently
// of the rewrite: a JSON import can consume the same module preload.
export function encodeScriptTransfer(prepared, moduleSource) {
  const {code, requests, parsed, strict} = prepared;
  if (!moduleSource && prepared.packed) return prepared;
  if (code.length >= 128 * 1024 && code.length <= 16 * 1024 * 1024 && code.isWellFormed()) {
    try {
      const encoded = compressForTransfer(Buffer.from(code, "utf8"));
      if (encoded) {
        if (!moduleSource) return {...encoded, parsed, strict};
        const source = moduleSource.byteLength <= MODULE_SOURCE_LIMIT ? compressForTransfer(moduleSource) : null;
        return {...encoded, requests, source};
      }
    } catch { /* A transport optimization must not block script execution. */ }
  }
  return moduleSource ? {code, requests} : encodePreparedScript(prepared) ?? prepared;
}

function unpackBytes({packed, rawUtf8, length}, limit) {
  if (!Number.isSafeInteger(length) || length <= 0 || length > limit)
    throw new RangeError("Invalid prepared script size");
  const bytes = rawUtf8 ? packed : decompressScriptBytes(packed, length, true);
  if (bytes.length !== length) throw new RangeError("Incomplete prepared script");
  return bytes;
}

export function unpackPreparedScript(entry) {
  const bytes = unpackBytes(entry, SCRIPT_ENTRY_LIMIT - 5);
  return {code:utf8.decode(bytes), parsed:entry.parsed, strict:entry.strict};
}

export function unpackModuleTransfer(entry, original) {
  let body = original;
  if (entry.source) {
    const bytes = unpackBytes(entry.source, MODULE_SOURCE_LIMIT);
    body = bytes.buffer.byteLength === bytes.byteLength ? new Uint8Array(bytes.buffer) : Uint8Array.from(bytes);
  }
  const code = utf8.decode(unpackBytes(entry, SCRIPT_ENTRY_LIMIT - 5));
  return {body, preparedModule:{code, requests:entry.requests}};
}
