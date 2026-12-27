import {expect, test} from "bun:test";
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {zstdCompressSync} from "node:zlib";
import {decompressScriptBytes, encodePreparedScript, encodeScriptTransfer, MODULE_SOURCE_LIMIT,
  unpackModuleTransfer, unpackPreparedScript} from "../lib/renderer/script-transport.js";
import {prepareDiskCached} from "../lib/renderer/script-disk-cache.js";

test("compressed module IPC keeps requests and independent original bytes across transfer", () => {
  const requests = [{specifier:"./測試.json",type:"json"},{specifier:"./dep.js",type:null}];
  const prepared = {code:"\ufeffconst title = '文章';\n".repeat(12000), requests};
  const source = new Uint8Array(3 * 1024 * 1024).fill(0xf5);
  source.set([0xef,0xbb,0xbf,0x00,0xff]);
  const expected = source.slice();
  const entry = encodeScriptTransfer(prepared, source);
  expect(entry.packed.length).toBeLessThan(entry.length);
  expect(entry.source.packed.length).toBeLessThan(source.length);
  const received = structuredClone(entry, {transfer:[entry.packed.buffer, entry.source.packed.buffer]});
  expect(source).toEqual(expected);
  const {body, preparedModule} = unpackModuleTransfer(received);
  expect(Buffer.compare(body,expected)).toBe(0);
  expect(body.buffer.byteLength).toBe(expected.length);
  expect(preparedModule).toEqual(prepared);
  for (const length of [0, source.length - 1, source.length + 1, MODULE_SOURCE_LIMIT + 1])
    expect(() => unpackModuleTransfer({...received, source:{...received.source,length}})).toThrow();
  expect(() => unpackModuleTransfer({...received,length:received.length-1})).toThrow();
});

test("script IPC skips small, non-roundtrippable and already compressed preparations", () => {
  const prepared = {code:"let value = 123;\n".repeat(12000), parsed:true, strict:false};
  const entry = encodeScriptTransfer(prepared);
  expect(entry.packed.length).toBeLessThan(prepared.code.length);
  expect(encodeScriptTransfer(entry)).toBe(entry);
  expect(unpackPreparedScript(entry)).toEqual(prepared);
  for (const code of ["export default 42",prepared.code+"\ud800"]) {
    expect(encodeScriptTransfer({...prepared,code})).toEqual({...prepared,code});
    const module = {code, requests:[]};
    expect(encodeScriptTransfer(module,new Uint8Array(64*1024))).toEqual(module);
  }
  const source = new Uint8Array(192 * 1024);
  let seed = 1;
  for (let i = 0; i < source.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    source[i] = seed >>> 24;
  }
  const module = {code:prepared.code, requests:[]};
  const transfer = encodeScriptTransfer(module,source);
  expect(transfer.source).toBeNull();
  expect(unpackModuleTransfer(transfer,source).body).toBe(source);
  expect(unpackModuleTransfer(transfer,source).preparedModule).toEqual(module);
});

test("variable-size proof tables can span chunks but never exceed the output cap", () => {
  const bytes = Buffer.alloc(3 * 1024 * 1024);
  let seed = 1;
  for (let i = 0; i < 100000; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bytes.writeUInt32LE(seed, i * 4);
  }
  for (const length of [1024 * 1024, bytes.length]) {
    const input = bytes.subarray(0, length);
    const packed = zstdCompressSync(input);
    expect(packed.length).toBeGreaterThan(256 * 1024);
    expect(decompressScriptBytes(packed, length).equals(input)).toBe(true);
    expect(() => decompressScriptBytes(packed, length - 1)).toThrow();
  }
});

test("large mixed scripts transfer losslessly without detaching the cached source", () => {
  const ascii = "x".repeat(1024 * 1024);
  const result = {code:"\uFEFF" + ascii + "中文🐈", parsed:true, strict:false};
  const encoded = encodePreparedScript(result);
  const received = structuredClone(encoded, {transfer:[encoded.packed.buffer]});
  expect(encoded.packed.byteLength).toBe(0);
  expect(unpackPreparedScript(received)).toEqual(result);
  expect(() => unpackPreparedScript({...received, length:received.length-1})).toThrow();
  received.packed[0] = 0xff;
  expect(() => unpackPreparedScript(received)).toThrow();
  for (const code of ["字", ascii, ascii + "é", ascii + "\ud800", "字".repeat(ascii.length)])
    expect(encodePreparedScript({...result, code})).toBeNull();
});

test("script transport accepts the exact UTF-8 savings threshold", () => {
  const unit = 256 * 1024;
  const code = "a".repeat(3 * unit) + "字".repeat(unit);
  const result = {code, parsed:true, strict:true};
  const encoded = encodePreparedScript(result);
  expect(encoded.length).toBe(6 * unit);
  expect(unpackPreparedScript(encoded)).toEqual(result);
  expect(encodePreparedScript({...result, code:code + "字"})).toBeNull();
});

test("disk preparation reuses code and flags across readers and distinguishes source and rewrite version", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-cache-"));
  const calls = [];
  const compile = source => {
    calls.push(source);
    return {code:"result\ud800" + calls.length, strict:true, parsed:true};
  };
  const prepare = (text, version = "a") => prepareDiskCached(new TextEncoder().encode(text), directory, version, compile);
  try {
    const first = prepare("one");
    expect(prepare("one")).toEqual(first);
    expect(calls).toEqual(["one"]);
    const files = readdirSync(directory);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(directory, files[0]), "short");
    expect(prepare("one")).not.toEqual(first);
    prepare("two");
    prepare("one", "b");
    expect(calls).toEqual(["one", "one", "two", "one"]);
  } finally { rmSync(directory, {recursive:true, force:true}); }
});

test("disk cache evicts old entries and treats an unwritable path as a miss", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-cache-"));
  const compile = code => ({code, parsed:true, strict:false});
  const bytes = text => new TextEncoder().encode(text);
  try {
    for (const text of ["abc", "def", "ghi"]) prepareDiskCached(bytes(text), directory, "1", compile, 11);
    const files = readdirSync(directory);
    expect(files).toHaveLength(1);
    const result = prepareDiskCached(bytes("abc"), join(directory, files[0], "invalid"), "1", compile);
    expect(result).toEqual(compile("abc"));
  } finally { rmSync(directory, {recursive:true, force:true}); }
});

test("large preparations retain exact UTF-16 and share a disk budget across scripts", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-cache-"));
  let misses = 0;
  const code = "一\ud800a".repeat(65536);
  const prepare = text => prepareDiskCached(new TextEncoder().encode(text), directory, "v", source => {
    misses++;
    return {code:code + source, strict:false, parsed:true};
  }, 4096);
  try {
    for (const text of ["a", "b", "a", "b"]) {
      expect(prepare(text)).toEqual({code:code + text, strict:false, parsed:true});
    }
    expect(misses).toBe(2);
    // A damaged length must never allow inflation beyond the declared size.
    for (const name of readdirSync(directory)) {
      const file = join(directory, name);
      const entry = readFileSync(file);
      entry.writeUInt32LE(1, 1);
      writeFileSync(file, entry);
    }
    expect(prepare("a").code).toBe(code + "a");
    expect(misses).toBe(3);
  } finally { rmSync(directory, {recursive:true, force:true}); }
});

test("compact script entries preserve a leading BOM and mixed Unicode on cache hits", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-cache-"));
  const result = {code:"\uFEFF" + "const x = '中文🐈';\n".repeat(64000), strict:true, parsed:true};
  const bytes = new TextEncoder().encode("external script");
  let misses = 0;
  const prepare = () => prepareDiskCached(bytes, directory, "v", () => { misses++; return result; });
  try {
    prepare();
    const entry = readFileSync(join(directory, readdirSync(directory)[0]));
    expect(entry[0] & 8).toBe(8);
    expect(prepare()).toEqual(result);
    const packed = prepareDiskCached(bytes, directory, "v", () => { throw Error("unexpected miss"); }, undefined, null, true);
    expect(packed.packed.length).toBeLessThan(packed.length / 2);
    expect(unpackPreparedScript(packed)).toEqual(result);
    expect(() => unpackPreparedScript({...packed, length:packed.length-1})).toThrow();
    expect(misses).toBe(1);

    // Legacy entries remain readable and still require strict UTF-8
    // validation even when the decompressed byte length is correct.
    const header = Buffer.from(entry.subarray(0, 5));
    header[0] &= ~16;
    writeFileSync(join(directory, readdirSync(directory)[0]), Buffer.concat([header, packed.packed]));
    const legacy = prepareDiskCached(bytes, directory, "v", () => { throw Error("unexpected miss"); }, undefined, null, true);
    expect(unpackPreparedScript(legacy)).toEqual(result);
    const badPayload = zstdCompressSync(Buffer.alloc(packed.length, 0xff));
    writeFileSync(join(directory, readdirSync(directory)[0]), Buffer.concat([header, badPayload]));
    const repaired = prepareDiskCached(bytes, directory, "v", () => { misses++; return result; }, undefined, null, true);
    expect(repaired).toEqual(result);
    expect(misses).toBe(2);
  } finally { rmSync(directory, {recursive:true, force:true}); }
});

test("packed cache hits verify the source key, metadata and payload before transport", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-checksum-"));
  let misses = 0;
  const result = {code:"let a;\n".repeat(180000), parsed:true, strict:true};
  const read = (name, transport = true) => prepareDiskCached(Buffer.from(name), directory, "v",
    () => { misses++; return result; }, undefined, null, transport);
  try {
    read("first");
    const file = readdirSync(directory)[0], path = join(directory, file);
    const original = readFileSync(path);
    expect(original[0] & 16).toBe(16);
    expect(read("first", false)).toEqual(result);
    const hit = read("first");
    const received = structuredClone(hit, {transfer:[hit.packed.buffer]});
    expect(hit.packed.byteLength).toBe(0);
    expect(unpackPreparedScript(received)).toEqual(result);
    expect(unpackPreparedScript(read("first"))).toEqual(result);
    expect(misses).toBe(1);
    for (const index of [0, 1, 5, original.length - 1]) {
      const corrupted = Buffer.from(original);
      corrupted[index] ^= 1;
      writeFileSync(path, corrupted);
      expect(read("first")).toEqual(result);
    }
    expect(misses).toBe(5);
    read("second");
    writeFileSync(join(directory, readdirSync(directory).find(name => name !== file)), original);
    expect(read("second")).toEqual(result);
    expect(misses).toBe(7);
  } finally { rmSync(directory, {recursive:true, force:true}); }
});

test('large compressed transfers enforce exact output lengths in both directions', () => {
  const fragments = Array.from({length:60000}, (_, i) => Bun.hash(String(i)).toString(16)).join('');
  const code = fragments.repeat(3);
  const length = code.length;
  const packed = zstdCompressSync(Buffer.from(code));
  expect(length).toBeGreaterThan(1024 * 1024);
  expect(length).toBeLessThan(packed.length * 8);
  expect(unpackPreparedScript({packed,length}).code).toBe(code);
  expect(() => unpackPreparedScript({packed,length:length - 1})).toThrow();
  expect(() => unpackPreparedScript({packed,length:length + 1})).toThrow();
});
