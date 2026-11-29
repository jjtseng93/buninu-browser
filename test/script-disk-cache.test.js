import {expect, test} from "bun:test";
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {zstdCompressSync} from "node:zlib";
import {unpackPreparedScript} from "../lib/renderer/script-transport.js";
import {prepareDiskCached} from "../lib/renderer/script-disk-cache.js";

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

    // A compressed entry can have the right length but invalid text.
    const badPayload = zstdCompressSync(Buffer.alloc(packed.length, 0xff));
    writeFileSync(join(directory, readdirSync(directory)[0]), Buffer.concat([entry.subarray(0,5), badPayload]));
    const repaired = prepareDiskCached(bytes, directory, "v", () => { misses++; return result; }, undefined, null, true);
    expect(repaired).toEqual(result);
    expect(misses).toBe(2);
  } finally { rmSync(directory, {recursive:true, force:true}); }
});
