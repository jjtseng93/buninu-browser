import { expect, test } from "bun:test";
import { createDirectEvalPreparation, PreparedScriptCache, prepareClassicScript } from "../lib/renderer/prepared-script-cache.js";
import {createScriptEvaluator} from '../lib/renderer/script-evaluator.js';
import { escapeSesHtmlComments, rewriteClassicScriptSource } from "../lib/renderer/script-rewrite.js";

test("cached preparation preserves source semantics and does not retain evaluated globals", () => {
  const source = "var result = supplied + 1; function read() { return result; }";
  const prepared = prepareClassicScript(source);
  const original = rewriteClassicScriptSource(source, true);
  expect(prepared).toEqual({ code: escapeSesHtmlComments(original.code), parsed: true, strict: false });
  expect(prepareClassicScript(source)).toBe(prepared);
  const run = supplied => {
    const page = { supplied, $buninu$function:value=>value, $buninu$ref: name => { throw new ReferenceError(name); } };
    page.globalThis = page;
    const bindings = Object.create(null);
    const run = Function("page", "bindings", "source", "with(page) { with(bindings) { eval(source); } }");
    const evaluate = createScriptEvaluator({evaluate:code => run.call(page,page,bindings,code)},page,bindings);
    evaluate(prepared.code, {}, "", true);
    return page;
  };
  const first = run(2), second = run(8);
  expect(first.read()).toBe(3);
  expect(second.read()).toBe(9);
  expect(first.read).not.toBe(second.read);
  expect(Object.isFrozen(prepared)).toBeTrue();
});

test("import method escapes match final-source preparation across hoisting and lexical contexts", () => {
  for (const source of [
    'function make() { return { import(x) { return x } }; }',
    'class A { static import() { return import("./module.js"); } }',
    'if (false) { class Local {import(){}} }',
    'const { import: name } = { import() {} };',
    'const object = { "import": 1, import() {}, get value() { return this.import; } };',
    'const text = "import("; const re = /import/; const tpl = `import`; class A { import() {} }',
    'const text = "<!--"; class A { import() {} }',
  ]) {
    const classic = rewriteClassicScriptSource(source, true);
    expect(prepareClassicScript(source)).toEqual({
      code: escapeSesHtmlComments(classic.code), parsed: classic.parsed, strict: classic.strict,
    });
  }
});

test("preparation retains a bounded working set and never keeps oversized sources", () => {
  const calls = [];
  const cache = new PreparedScriptCache({ maxBytes: 40, maxEntries: 2, prepare(source) {
    calls.push(source); return { code: source, parsed: true, strict: false };
  } });
  cache.prepare("first"); cache.prepare("next"); cache.prepare("first"); cache.prepare("third");
  expect(calls).toEqual(["first", "next", "third"]);
  cache.prepare("next");
  expect(calls).toEqual(["first", "next", "third", "next"]);
  const oversized = "a".repeat(11);
  cache.prepare(oversized); cache.prepare(oversized);
  expect(calls.filter(source => source === oversized)).toHaveLength(2);
  expect(cache.prepare("next").code).toBe("next");
  expect(calls.filter(source => source === "next")).toHaveLength(2);
});

test("different strictness and invalid sources never share a prepared result", () => {
  const cache = new PreparedScriptCache();
  expect(cache.prepare("'use strict'; var value = 1;").strict).toBeTrue();
  expect(cache.prepare("var value = 1;").strict).toBeFalse();
  expect(cache.prepare("var = ;").parsed).toBeFalse();
});

test("direct eval skips only the private scope lookup when adapting a member chain", () => {
  const prepare = createDirectEvalPreparation();
  const compile = source => prepare(source, ["item"], false).code;
  expect(compile("item.value")).toContain('$buninu$member(($buninu$s.item),"value"');
  for (const source of [
    "with({}) item.value",
    "(function($buninu$\\u0073){return item.value})",
    "(function $buninu$s(){return item.value})",
    "(class $buninu$s {get value(){return item.value}})",
  ]) expect(compile(source)).toContain('$buninu$member(($buninu$s),"item"');
});

test("direct eval reuses rewrites only for matching binding names and strictness", () => {
  const prepare = createDirectEvalPreparation();
  const source = "item.value";
  const local = prepare(source, ["item"], false);
  expect(prepare(source, ["item"], false)).toBe(local);
  expect(prepare(source, [], false).code).not.toBe(local.code);
  expect(prepare(source, [], true).strict).toBeTrue();
});
