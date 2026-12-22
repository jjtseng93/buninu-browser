import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { isUtf8 } from "node:buffer";
import { decompressScriptBytes, SCRIPT_ENTRY_LIMIT as ENTRY_LIMIT } from "./script-transport.js";
import { constants, zstdCompressSync } from "node:zlib";
import { basename, isAbsolute, join } from "node:path";
import { homeDirectory } from "../home-directory.js";
import { applyClassicLiteralReuse, planClassicLiteralReuse } from "./script-variant-cache.js";

const COMPRESSED = 4;
const UTF8 = 8;
const CHECKSUM = 16;
const DIGEST_END = 5 + 32;
function transportCandidate(flags, length, size) {
  return (flags & COMPRESSED) && (flags & UTF8) && length >= 1024 * 1024 && size < length / 2;
}
// Bind the compressed payload to its source/version key and header. Only
// well-formed UTF-8 scripts produced by writePrepared get this format.
function checksum(path, entry) {
  return new Bun.CryptoHasher("sha256").update(basename(path)).update(entry.subarray(0, 5))
    .update(entry.subarray(DIGEST_END)).digest();
}
const utf8Decoder = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});
const compressionOptions = {params:{[constants.ZSTD_c_compressionLevel]:1}};
const COMPRESSION_THRESHOLD = 256 * 1024;
const CACHE_LIMIT = 256 * 1024 * 1024;
const isEntry = name => /^[a-f0-9]{64}$/.test(name);
const isDonor = name => /^v-[a-f0-9]{64}$/.test(name);
const DONOR_TTL_MS = 86_400_000;
const DONOR_LIMIT = 32 * 1024 * 1024;
const DONOR_COUNT_LIMIT = 256;
const DONOR_ENTRY_LIMIT = 8 * 1024 * 1024;

export function scriptCacheDirectory() {
  const home = homeDirectory();
  const root = process.platform === "win32" ? process.env.LOCALAPPDATA || (home && join(home, "AppData", "Local"))
    : process.platform === "darwin" ? home && join(home, "Library", "Caches")
    : process.env.XDG_CACHE_HOME && isAbsolute(process.env.XDG_CACHE_HOME) ? process.env.XDG_CACHE_HOME
    : home && join(home, ".cache");
  return root && isAbsolute(root) ? join(root, "buninu-browser", "scripts") : null;
}

// Include the implementation as well as the format so checkouts with the same
// package version cannot reuse code produced by a different transformation.
export function scriptCacheVersion() {
  const hash = new Bun.CryptoHasher("sha256").update("classic-v1\0" + Bun.version);
  for (const file of ["./script-rewrite.js", "./source-imports.js", "./function-literals.js", "./script-variant-cache.js", "./prepared-script-cache.js", "../../vendor/acorn/dist/acorn.mjs"]) {
    hash.update(readFileSync(new URL(file, import.meta.url)));
  }
  return hash.digest("hex");
}

function trim(directory, limit) {
  const entries = [];
  const now = Date.now();
  let total = 0, donorTotal = 0, donorCount = 0;
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    const donor = isDonor(name);
    if (!isEntry(name) && !donor) {
      // A process killed between write and rename can leave a partial file.
      if (/^(?:v-)?[a-f0-9]{64}\.[a-f0-9-]{36}\.tmp$/.test(name) &&
          now - (statSync(path, {throwIfNoEntry:false})?.mtimeMs ?? now) > DONOR_TTL_MS) {
        try { unlinkSync(path); } catch {}
      }
      continue;
    }
    const stat = statSync(path, {throwIfNoEntry:false});
    if (!stat?.isFile()) continue;
    if (donor && now - stat.mtimeMs > DONOR_TTL_MS) {
      try { unlinkSync(path); continue; } catch {}
    }
    entries.push({path, stat, donor, removed:false});
    total += stat.size;
    if (donor) {
      donorTotal += stat.size;
      donorCount++;
    }
  }
  if (total <= limit && donorTotal <= DONOR_LIMIT && donorCount <= DONOR_COUNT_LIMIT) return;
  entries.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);
  for (const entry of entries) {
    if (donorTotal <= DONOR_LIMIT && donorCount <= DONOR_COUNT_LIMIT) break;
    if (!entry.donor) continue;
    try { unlinkSync(entry.path); } catch { continue; }
    entry.removed = true;
    donorTotal -= entry.stat.size;
    donorCount--;
    total -= entry.stat.size;
  }
  for (const {path, stat, removed} of entries) {
    if (total <= limit) break;
    if (removed) continue;
    try { unlinkSync(path); } catch { continue; }
    total -= stat.size;
  }
}

// Only called on the controller's preparation worker. Its input is the body
// received by the network service. Neither paths nor prepared code come from
// a page. Disk errors always leave the ordinary preparation path usable.
export function prepareDiskCached(bytes, directory, version, prepare, limit = CACHE_LIMIT, variants = null, packedTransport = false) {
  const compile = () => prepare(decodeSource(bytes));
  if (!directory) return compile();
  const key = new Bun.CryptoHasher("sha256").update(version).update(bytes).digest("hex");
  const path = join(directory, key);
  const cached = readPrepared(path, packedTransport);
  if (cached) return cached;
  if (typeof variants?.partition === "string" && variants.partition &&
      bytes.length >= VARIANT_MIN && bytes.length <= VARIANT_MAX) {
    return prepareVariant(bytes, directory, version, key, variants, limit,
      () => decodeSource(bytes), result => writePrepared(path, directory, result, limit));
  }
  return writePrepared(path, directory, compile(), limit);
}

function decodeSource(bytes) { return new TextDecoder().decode(bytes); }

function readPrepared(path, packedTransport = false) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    if (size >= 5 && size <= ENTRY_LIMIT) {
      const entry = readFileSync(fd);
      const flags = entry[0];
      // Older UTF-16 entries record code units. UTF-8 entries record bytes
      // so the same limit bounds decompression before allocating a string.
      const length = entry.readUInt32LE(1) * (flags & UTF8 ? 1 : 2);
      if (flags < 32 && length <= ENTRY_LIMIT - 5) {
        const checked = flags & CHECKSUM;
        const payload = entry.subarray(checked ? DIGEST_END : 5);
        const transport = packedTransport && transportCandidate(flags, length, payload.length);
        const packed = () => ({packed:payload, length, parsed:!!(flags & 1), strict:!!(flags & 2)});
        if (checked) {
          if (!transportCandidate(flags, length, payload.length) || !payload.length ||
              !entry.subarray(5, DIGEST_END).equals(checksum(path, entry))) return null;
          // The renderer still bounds decompression and decodes UTF-8
          // strictly. Avoid doing the same work twice on intact entries.
          if (transport) return packed();
        }
        const raw = flags & COMPRESSED
          ? decompressScriptBytes(payload, Math.max(1, length), true)
          : payload;
        if (raw.length === length) {
          // Legacy entries have no checksum. Validate before forwarding.
          if (transport) return isUtf8(raw) ? packed() : null;
          return {code:flags & UTF8 ? utf8Decoder.decode(raw) : raw.toString("utf16le"), parsed:!!(flags & 1), strict:!!(flags & 2)};
        }
      }
    }
  } catch {} finally { if (fd !== undefined) closeSync(fd); }

  return null;
}

function writePrepared(path, directory, result, limit) {
  const size = 5 + result.code.length * 2;
  if (size > ENTRY_LIMIT) return result;
  const temporary = path + "." + crypto.randomUUID() + ".tmp";
  try {
    mkdirSync(directory, {recursive:true, mode:0o700});
    // UTF-8 is smaller for most scripts. Keep UTF-16 for strings that
    // would grow or lose unpaired surrogates during UTF-8 encoding.
    const utf8 = size >= COMPRESSION_THRESHOLD && result.code.isWellFormed() &&
      Buffer.byteLength(result.code, "utf8") < size - 5;
    const raw = Buffer.from(result.code, utf8 ? "utf8" : "utf16le");
    const compressed = size >= COMPRESSION_THRESHOLD ? zstdCompressSync(raw, compressionOptions) : null;
    const payload = compressed && compressed.length < raw.length ? compressed : raw;
    const flags = Number(result.parsed) | (Number(result.strict) << 1) |
      (payload === raw ? 0 : COMPRESSED) | (utf8 ? UTF8 : 0);
    const checked = transportCandidate(flags, raw.length, payload.length);
    const offset = checked ? DIGEST_END : 5;
    if (payload.length + offset > limit) return result;
    const entry = Buffer.allocUnsafe(payload.length + offset);
    entry[0] = flags | (checked ? CHECKSUM : 0);
    entry.writeUInt32LE(utf8 ? raw.length : result.code.length, 1);
    payload.copy(entry, offset);
    if (checked) entry.set(checksum(path, entry), 5);
    writeFileSync(temporary, entry, {flag:"wx", mode:0o600});
    renameSync(temporary, path);
    trim(directory, limit);
  } catch {} finally {
    try { unlinkSync(temporary); } catch {}
  }
  return result;
}

const VARIANT_MIN = 1024 * 1024;
const VARIANT_MAX = 16 * 1024 * 1024;
const PROOF_KINDS = ['"', "'", "0x", "0X", "number"];
const PROOF_SPAN_BYTES = 16;
const PROOF_SPAN_LIMIT = 250_000;
const PROOF_HEADER_BYTES = 68;
const PROOF_PAYLOAD_LIMIT = PROOF_HEADER_BYTES + VARIANT_MAX + PROOF_SPAN_BYTES * PROOF_SPAN_LIMIT;

function prepareVariant(bytes, directory, version, key, variants, limit, decode, cache) {
  // Two different bundles may alternate within one size bucket. Keep one
  // previous donor under the same origin partition and rewrite version.
  const sizeBucket = Math.floor(bytes.length / 4096);
  const hinted = new Bun.CryptoHasher("sha256").update(version).update(`variant2:${sizeBucket}:`)
    .update(variants.partition).update("\0")
    .update(bytes.subarray(0,128)).update(bytes.subarray(-128)).digest("hex");
  const hintPath = join(directory, `v-${hinted}`);
  const previousPath = join(directory, 'v-' + new Bun.CryptoHasher("sha256").update("previous:").update(hinted).digest("hex"));
  const source = decode();
  let result;
  for (const path of [hintPath, previousPath]) {
    try { result = readVariant(path, directory, version, source); } catch {}
    if (result) break;
  }
  if (result) {
    variants.reused(result);
    return cache(result);
  }
  const spans = [];
  result = variants.prepare(source, spans);
  cache(result);
  if (result.parsed && spans.length) writeVariant(hintPath, previousPath, directory, bytes, key, spans, limit);
  return result;
}

function readVariant(path, directory, version, source) {
  const fd = openSync(path, "r");
  let compressed;
  try {
    const stat = fstatSync(fd);
    if (stat.size > DONOR_ENTRY_LIMIT || Date.now() - stat.mtimeMs > DONOR_TTL_MS) return null;
    compressed = readFileSync(fd);
  } finally { closeSync(fd); }
  const decoded = decompressScriptBytes(compressed, PROOF_PAYLOAD_LIMIT);
  if (decoded.length < PROOF_HEADER_BYTES) return null;
  const key = decoded.toString("ascii", 0, 64);
  const length = decoded.readUInt32LE(64);
  const end = PROOF_HEADER_BYTES + length;
  const spanBytes = decoded.length - end;
  if (!isEntry(key) || length > VARIANT_MAX || spanBytes <= 0 || spanBytes % PROOF_SPAN_BYTES ||
      spanBytes > PROOF_SPAN_BYTES * PROOF_SPAN_LIMIT) return null;
  const priorBytes = decoded.subarray(PROOF_HEADER_BYTES, end);
  const priorSource = decodeSource(priorBytes);
  // Literal ranges are disjoint and stored in source order. Seek to the
  // first end at or after each difference, including insertions at the end.
  const count = spanBytes / PROOF_SPAN_BYTES;
  let cursor = 0;
  const replacements = planClassicLiteralReuse(source, priorSource, position => {
    let high = count;
    while (cursor < high) {
      const mid = (cursor + high) >>> 1;
      if (decoded.readUInt32LE(end + mid * PROOF_SPAN_BYTES + 4) < position) cursor = mid + 1;
      else high = mid;
    }
    if (cursor === count) return;
    const at = end + cursor++ * PROOF_SPAN_BYTES;
    return [
      decoded.readUInt32LE(at), decoded.readUInt32LE(at + 4), decoded.readUInt32LE(at + 8),
      PROOF_KINDS[decoded.readUInt32LE(at + 12)],
    ];
  });
  if (!replacements || new Bun.CryptoHasher("sha256").update(version).update(priorBytes).digest("hex") !== key) return null;
  const prior = readPrepared(join(directory, key));
  return prior?.parsed ? applyClassicLiteralReuse(prior, replacements) : null;
}

function writeVariant(path, previousPath, directory, bytes, key, spans, limit) {
  const size = PROOF_HEADER_BYTES + bytes.length + PROOF_SPAN_BYTES * spans.length;
  if (size > PROOF_PAYLOAD_LIMIT || spans.length > PROOF_SPAN_LIMIT) return;
  const temporary = path + "." + crypto.randomUUID() + ".tmp";
  try {
    const decoded = Buffer.allocUnsafe(size);
    decoded.write(key, 0, 64, "ascii");
    decoded.writeUInt32LE(bytes.length, 64);
    decoded.set(bytes, PROOF_HEADER_BYTES);
    let at = PROOF_HEADER_BYTES + bytes.length;
    for (const [start,end,output,kind] of spans) {
      decoded.writeUInt32LE(start, at);
      decoded.writeUInt32LE(end, at+4);
      decoded.writeUInt32LE(output, at+8);
      decoded.writeUInt32LE(PROOF_KINDS.indexOf(kind), at+12);
      at += PROOF_SPAN_BYTES;
    }
    const compressed = zstdCompressSync(decoded, compressionOptions);
    if (compressed.length > Math.min(DONOR_ENTRY_LIMIT, limit)) return;
    writeFileSync(temporary, compressed, {flag:"wx", mode:0o600});
    // Rename preserves the original expiry and both files count towards
    // the existing donor limits. A missing primary is normal on first use.
    try { renameSync(path, previousPath); } catch {}
    renameSync(temporary,path);
    trim(directory, limit);
  } catch {} finally {
    try { unlinkSync(temporary); } catch {}
  }
}
