import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptVariantPartition } from "../lib/renderer/host.js";
import { rewriteClassicScriptSource } from "../lib/renderer/script-rewrite.js";
import { prepareDiskCached } from "../lib/renderer/script-disk-cache.js";
import { applyClassicLiteralReuse, planClassicLiteralReuse } from "../lib/renderer/script-variant-cache.js";

const original = `"use strict"; (function(object) {
  const note = "(async () => {}).constructor";
  const read = object.constructor;
  const flag = 0x123456;
  const delayed = "prefixlong";
  let smooth = {"ordinary": true, "__proto__": null};
  class A { static "available"() {} }
  return [flag, delayed, "content key" + object.flag, object["token property"],read];
})(globalThis)`;

test("donor admission requires an explicitly public response from the network", () => {
  const documentUrl = "https://page.example/watch";
  const url = "https://resource.example/script.js";
  const publicHeader = ["Cache-Control", "max-age=60, PUBLIC"];
  expect(scriptVariantPartition(documentUrl, {
    url, rawHeaders: [publicHeader, ["Vary", "Accept-Encoding"]],
  })).toBe('["https://page.example","https://resource.example"]');
  for (const headers of [
    [["cache-control", "max-age=60"]],
    [["cache-control", 'extension="anything, public, here"']],
    [publicHeader, ["cache-control", 'private="etag"']],
    [publicHeader, ["cache-control", "no-cache"]],
    [publicHeader, ["cache-control", "no-store"]],
    [publicHeader, ["set-cookie", "session=123"]],
    [publicHeader, ["vary", "Accept, COOKIE"]],
    [publicHeader, ["vary", "Authorization"]],
    [publicHeader, ["vary", "*"]],
  ]) expect(scriptVariantPartition(documentUrl, {url, rawHeaders: headers})).toBeNull();
  expect(scriptVariantPartition("file:///tmp/index.html", {url, rawHeaders: [publicHeader]})).toBeNull();
});

test("verified literal substitutions preserve the entire classic rewrite", () => {
  const ranges = [];
  const old = rewriteClassicScriptSource(original, true, ranges);
  const substitute = original.replace("0x123456", "0x3f").replace("prefixlong", "a new-length+token")
    .replace("content key", "a new key").replace("token property", "a changed member");
  const replacements = planClassicLiteralReuse(substitute, original, ranges);
  const prepared = applyClassicLiteralReuse(old, replacements);
  expect(applyClassicLiteralReuse({ ...old, code:"" }, replacements)).toBeNull();
  const exact = rewriteClassicScriptSource(substitute, true);
  expect(prepared).toEqual({code:exact.code, parsed:exact.parsed, strict:exact.strict});
  for (const invalid of [
    original.replace("0x123456", "014444"),
    original.replace("ordinary", "__proto__"),
    original.replace("available", "prototype"),
    original.replace("prefixlong", "use strict"),
    original.replace("token property", "constructor"),
    original.replace("prefixlong", 'abc"+"9'),
    original.replace("object.flag", "object.otherFlag"),
    original.replace("0x123456", "0x12 + 0x56"),
  ]) expect(planClassicLiteralReuse(invalid, original, ranges)).toBeNull();
});

test("a structural miss prepares fresh and confirmed variants get exact entries", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-variant-cache-"));
  try {
    const stable = `/*${'a'.repeat(2 * 1024 * 1024)}*/`;
    const one = `${stable}${original}/*${'b'.repeat(128)}*/`;
    const two = one.replace("prefixlong", "a new-length-token").replace("token property", "another property");
    const three = one.replace("object.flag", "object.otherFlag");
    const fresh = source => {
      const {code, parsed, strict} = rewriteClassicScriptSource(source, true);
      return {code, parsed, strict};
    };
    const phases = [];
    const prepare = source => prepareDiskCached(new TextEncoder().encode(source), directory, "v3", fresh, undefined, {
      partition: '["https://page.example","https://resource.example"]',
      prepare(text,ranges) {
        phases.push("fresh");
        const {code, parsed, strict} = rewriteClassicScriptSource(text, true, ranges);
        return {code, parsed, strict};
      },
      reused() { phases.push("variant"); },
    });
    expect(prepare(one)).toEqual(fresh(one));
    expect(prepare(two)).toEqual(fresh(two));
    expect(prepare(two)).toEqual(fresh(two));
    expect(prepare(three)).toEqual(fresh(three));
    expect(phases).toEqual(["fresh","variant","fresh"]);
    // An exact hit would hide whether both layouts can still be reused.
    for (const source of [one, three]) {
      const changed = source.replace("prefixlong", "next-value");
      expect(prepare(changed)).toEqual(fresh(changed));
      expect(phases.at(-1)).toBe("variant");
    }
    const fourth = one.replace("object.flag", "object.thirdFlag");
    expect(prepare(fourth)).toEqual(fresh(fourth));
    expect(phases.at(-1)).toBe("fresh");
    expect(readdirSync(directory).filter(name => name.startsWith("v-"))).toHaveLength(2);
    const evicted = one.replace("prefixlong", "last-value");
    expect(prepare(evicted)).toEqual(fresh(evicted));
    expect(phases.at(-1)).toBe("fresh");
  } finally { rmSync(directory,{recursive:true,force:true}); }
});

test('literal property keys that determine function names and method plans are not substituted',()=>{
  for(const source of ['use({"methodName"(){return "value"}});','use({"functionName":function(){return "value"}});']){
    const spans=[];
    rewriteClassicScriptSource(source,true,spans);
    const changed=source.replace('methodName','differentMethod').replace('functionName','differentFunction');
    expect(planClassicLiteralReuse(changed,source,spans)).toBeNull();
    expect(planClassicLiteralReuse(source.replace('value','replacement'),source,spans)).not.toBeNull();
  }
});

test("raw donors are isolated by both origins and expire without removing exact outputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-variant-partition-"));
  try {
    const stable = `/*${'a'.repeat(2 * 1024 * 1024)}*/`;
    const source = note => `${stable}${original.replace("prefixlong", note)}/*${'b'.repeat(128)}*/`;
    const phases = [];
    function fresh(text, ranges) {
      const {code, parsed, strict} = rewriteClassicScriptSource(text, true, ranges);
      return {code, parsed, strict};
    }
    function prepare(note, ...origins) {
      const bytes = new TextEncoder().encode(source(note));
      return prepareDiskCached(bytes, directory, "v4", text => {
        phases.push("ordinary");
        return fresh(text);
      }, undefined, {
        partition: origins.length ? JSON.stringify(origins) : null,
        prepare(text, ranges) {
          phases.push("fresh");
          return fresh(text, ranges);
        },
        reused() { phases.push("variant"); },
      });
    }
    const page = "https://page.example", resource = "https://resource.example";
    const originalResult = prepare("firsttoken", page, resource);
    const donors = () => readdirSync(directory).filter(file => file.startsWith("v-"));
    expect(donors()).toHaveLength(1);
    const [firstDonor] = donors();
    prepare("otherpage", "https://other.example", resource);
    prepare("otherresource", page, "https://other.example");
    prepare("opaquetoken");
    expect(donors()).toHaveLength(3);
    prepare("sametuple", page, resource);
    expect(phases).toEqual(["fresh", "fresh", "fresh", "ordinary", "variant"]);
    const expired = new Date(Date.now() - 25 * 60 * 60 * 1000);
    utimesSync(join(directory, firstDonor), expired, expired);
    expect(prepare("firsttoken", page, resource)).toEqual(originalResult);
    prepare("afterexpiry", page, resource);
    expect(phases.at(-1)).toBe("fresh");
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});


test("highly compressed donors are limited by entry count as well as bytes", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-variant-count-"));
  try {
    const files = Array.from({length:260}, (_, index) =>
      `v-${index.toString(16).padStart(64, "0")}`);
    const now = Date.now();
    for (const [index, file] of files.entries()) {
      const path = join(directory, file);
      writeFileSync(path, "small");
      const modified = new Date(now - 60_000 + (index * 10));
      utimesSync(path, modified, modified);
    }
    const bytes = new TextEncoder().encode("123");
    const prepared = prepareDiskCached(bytes, directory, "v1", code => ({code, parsed:true, strict:false}));
    expect(prepared.code).toBe("123");
    const retained = readdirSync(directory).filter(file => file.startsWith("v-")).sort();
    expect(retained).toEqual(files.slice(4));
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});

test("packed literal lookup includes a changed token end and seeks to the final span", () => {
  const directory = mkdtempSync(join(tmpdir(), "script-variant-seek-"));
  try {
    const prefix = '/*' + 'a'.repeat(1024 * 1024) + '*/';
    const suffix = '/*' + 'b'.repeat(128) + '*/';
    const values = Array.from({length:513}, (_,i) => 10000 + i);
    const source = () => prefix + '(function(o){o.use(' + values.join(',') + ');})(globalThis)' + suffix;
    const fresh = (text, spans) => {
      const {code, parsed, strict} = rewriteClassicScriptSource(text, true, spans);
      return {code, parsed, strict};
    };
    let hits = 0;
    const prepare = () => prepareDiskCached(new TextEncoder().encode(source()), directory, 'seek', fresh,
      undefined, {partition:'public',prepare:fresh,reused(){ hits++; }});
    prepare();
    values[0] = 100001;
    values[256] = 20000;
    values[512] = 105129;
    expect(prepare()).toEqual(fresh(source()));
    expect(hits).toBe(1);
  } finally { rmSync(directory,{recursive:true,force:true}); }
});
