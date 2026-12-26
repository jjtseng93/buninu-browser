import { expect, test } from "bun:test";
import {
  escapeSesHtmlComments, needsSesSourceEscape, prepareDirectEvalSource, restoreSourceText, rewriteClassicScript, rewriteMemberReads, rewriteConstructorReads,
  referenceHelper, rewriteClassicScriptSource, rewriteModuleSource, rewriteDirectEval,
} from "../lib/renderer/script-rewrite.js";

// The comment each constructor rewrite leaves for restoreSourceText.
const rewrite = (source, type) => rewriteConstructorReads(source, type).code.replace(/\/\*\$buninu\$ctor:[^*]*\*\//g, "");

test("HTML comment markers in JavaScript values are escaped without changing them", () => {
  const source = 'const a = "<!-- start -->"; const b = /-->/g; const c = `<!-- ${1} -->`;';
  const escaped = escapeSesHtmlComments(source);
  expect(escaped).not.toContain("<!--");
  expect(escaped).not.toContain("-->");
  expect(Function(`${escaped}; return [a, b.test('-->'), c]`)()).toEqual(["<!-- start -->", true, "<!-- 1 -->"]);
});

test("SES preparation preserves import-like text in strings and untagged template data", () => {
  const source = "[ 'import (abc)', `import/*hint*/ ${1} import // line`, 'important(' ]";
  const prepared = escapeSesHtmlComments(source);
  expect(needsSesSourceEscape(prepared)).toBe(false);
  expect(Function("return " + prepared)()).toEqual(["import (abc)", "import/*hint*/ 1 import // line", "important("]);
  expect(escapeSesHtmlComments(prepared)).toBe(prepared);

  // A tag observes raw segment spelling. Its substitutions are ordinary expressions.
  const tagged = "String.raw`import( ${'import ('}`";
  const taggedCode = escapeSesHtmlComments(tagged);
  expect(taggedCode).toStartWith("String.raw`import( ");
  expect(taggedCode).not.toContain("'import ('");
  expect(Function("return " + taggedCode)()).toBe("import( import (");
});

test("SES preparation protects import property names while leaving dynamic imports to the loader", () => {
  const source = `class Module {
    static import(value) { return this.prefix + value }
    static prefix = "class:";
    import(value) { return value }
  }
  const object = { prefix: "object:", import(value) { return this.prefix + value } };
  result = [Module . import ("a"), object. /* gap */ import /* gap */ ("b"),
    Module.import.name, Object.hasOwn(Module, "import"), new Module().import(7)];`;
  const code = escapeSesHtmlComments(source);
  const result = Function(`let result; ${code}; return result`)();
  expect(result).toEqual(["class:a", "object:b", "import", true, 7]);
  expect(restoreSourceText(code)).toBe(source);
  const dynamic = `import /* module */ ("./module.js"); import\n("./other.js");`;
  expect(escapeSesHtmlComments(dynamic)).toBe(dynamic);
});

test("SES preparation preserves import.meta alongside module methods and dynamic imports", async () => {
  const source = `const registry = { import(value) { return value + 1 } };
    export const meta = import.meta.url;
    export const commentedMeta = import /* keyword */ .meta.url;
    export const result = registry.import(6);
    export const name = registry.import.name;
    export const dynamic = (await import("data:text/javascript,export default 9")).default;`;
  const code = escapeSesHtmlComments(source, "module");
  expect(code).toContain("import.meta.url");
  expect(code).toContain("import /* keyword */ .meta.url");
  expect(restoreSourceText(code)).toBe(source);
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  const module = await import(url);
  expect(module.meta).toContain("data:text/javascript;base64,");
  expect(module.commentedMeta).toBe(module.meta);
  expect([module.result, module.name, module.dynamic]).toEqual([7, "import", 9]);
});

test("constructor reads go through the helper; writes, delete and optional chains do not", () => {
  expect(rewrite("var A = Object.getPrototypeOf(async function () {}).constructor;"))
    .toBe("var A = $buninu$constructor(Object.getPrototypeOf(async function () {}));");
  // Parentheses around the object stay; nested reads compose.
  expect(rewrite("x = (async () => {}).constructor.constructor;"))
    .toBe("x = $buninu$constructor(($buninu$constructor(async () => {})));");
  // Once a source has the idiom, every read in it goes through the helper.
  const trigger = " (async () => {}).constructor;";
  expect(rewrite(`y = a . constructor ['constructor'];${trigger}`))
    .toBe("y = $buninu$constructor($buninu$constructor(a) ) ; ($buninu$constructor(async () => {}));");
  expect(rewrite(String.raw`a.constr\u0075ctor; b["constr\x75ctor"];` + trigger))
    .toBe("$buninu$constructor(a); $buninu$constructor(b); ($buninu$constructor(async () => {}));");
  // Calls keep the receiver (the helper's second argument).
  // A constructed one is parenthesized so `new` applies to the result.
  expect(rewrite(`b.constructor(1); new c.constructor(); new d.constructor;${trigger}`))
    .toBe("$buninu$constructor(b, true)(1); new ($buninu$constructor(c))(); new ($buninu$constructor(d)); ($buninu$constructor(async () => {}));");
  const untouched = "a.constructor = 1; a.constructor++; delete a.constructor; for (a.constructor of []); c?.constructor; "
    + "class K extends B { constructor() { super(); super.constructor } } ({ constructor: 1 });";
  expect(rewrite(untouched + trigger)).toBe(`${untouched} ($buninu$constructor(async () => {}));`);
});

test("new on a rewritten constructor read constructs the object's constructor", () => {
  const code = rewrite("class Point { constructor(x) { this.x = x; } } const p = new Point(1);"
    + " result = new p.constructor(2); (async () => {}).constructor;");
  const run = new Function("$buninu$constructor", `let result; ${code} return result;`);
  const result = run((object) => object.constructor);
  expect(result).toBeObject();
  expect(result.constructor.name).toBe("Point");
  expect(result.x).toBe(2);
});

test("constructor reads preserve comma expressions as a single receiver", () => {
  const source = 'var a = {}, b = {}; var result = (a.x = 1, b).constructor; (async () => {}).constructor;';
  const rewritten = rewriteConstructorReads(source).code;
  const run = new Function("$buninu$constructor", `${rewritten}; return [result, a.x];`);
  expect(run((value, call = false) => {
    expect(call).toBe(false);
    return value.constructor;
  })).toEqual([Object, 1]);
  expect(restoreSourceText(rewritten)).toBe(source);
});

test("sources that cannot reach Function constructors are not parsed; bad syntax is left to the engine", () => {
  expect(rewriteConstructorReads("x.constructor.name")).toEqual({ code: "x.constructor.name", rewritten: false, program: null });
  // this.constructor is common and harmless; alone it does not trigger a parse.
  expect(rewriteConstructorReads("async function f() { return this.constructor }").rewritten).toBe(false);
  expect(rewriteConstructorReads("(async () => {}).constructor(")).toEqual({ code: "(async () => {}).constructor(", rewritten: false, program: null });
  expect(rewrite("export const A = (async () => {}).constructor;", "module"))
    .toBe("export const A = ($buninu$constructor(async () => {}));");
});

test("every rewrite of a function's text is undone for Function.prototype.toString", () => {
  const functions = [
    "function f(n) { var t = this; for (; n-->0;) eval(\"n\" + t); return (async () => {}).constructor; }",
    "function g() { return [eval(eval(\"x\")), new (Object.getPrototypeOf(function* () {})).constructor(\"yield 1\"), \"<!-- -->\"]; }",
    "function h() { \"use strict\"; return [this, eval(\"1\"), a.b().constructor(2)]; }",
  ];
  for (const text of functions) {
    const classic = rewriteClassicScript(rewriteConstructorReads(rewriteDirectEval(text).code).code);
    const code = escapeSesHtmlComments(classic.code);
    // The function's own text in the rewritten program (after the prologue).
    const own = code.slice(code.indexOf("function ", code.indexOf("=")));
    expect(restoreSourceText(own.slice(0, own.lastIndexOf("}") + 1))).toBe(text);
  }
  // The prepared program starts with its constants; the function's own text follows.
  const prepared = prepareDirectEvalSource("(function () { return this; })", [], false).code;
  expect(restoreSourceText(prepared.slice(prepared.indexOf("(function")))).toBe("(function () { return this; })");
});

test("only parsed, non-strict programs are reported as sloppy-mode code", () => {
  expect(rewriteClassicScript("var a = this;")).toMatchObject({ parsed: true, strict: false });
  expect(rewriteClassicScript("'use strict'; var a = 1;")).toMatchObject({ parsed: true, strict: true });
  expect(rewriteClassicScript("var = ;")).toMatchObject({ parsed: false });
  // A sloppy program's own `this` and its functions' go through the helper.
  expect(rewriteClassicScript("x = this; function f() { return this; }").code).not.toMatch(/[^(]this[^)]/);
});

test('functions created by direct eval restore their global reads', () => {
  // Direct-eval code reads globals through the global binding and then wraps
  // those reads in member helpers; both layers must come off for toString.
  // A page may evaluate a function's text again (re-defining it from its
  // own source), so leftovers would also break the next evaluation.
  const fn = 'function(l,P){switch(!l.value){case ![]==0:undefined;break}return P?missing:[l[P],bt]}';
  const prepared = prepareDirectEvalSource(`K=${fn}`, ['K', 'bt'], false);
  const code = rewriteMemberReads(rewriteConstructorReads(prepared.code).code).code;
  expect(code).toContain('$buninu$member');
  const start = code.indexOf('function(l,P)');
  expect(restoreSourceText(code.slice(start, code.lastIndexOf('}') + 1))).toBe(fn);
});

test('source restoration preserves long literals and all direct-eval marker stages', () => {
  const memberSource = 'function long(value) { return "' + 'A'.repeat(4096) + '" + value.name; }';
  expect(restoreSourceText(rewriteMemberReads(memberSource).code)).toBe(memberSource);
  const evalSource = 'function evaluator(source) { eval(source); return { introduced, called: introduced() }; }';
  const rewritten = rewriteDirectEval(evalSource).code;
  for (const marker of ['env','ecall','esh']) expect(rewritten).toContain(`/*$buninu$${marker}*/`);
  expect(restoreSourceText(rewritten)).toBe(evalSource);
  // Declaration decoding precedes direct-eval restoration. A prefilter based
  // only on the original string would miss a marker introduced by that step.
  const exposed = '/*$buninu$env*/const hidden=1;/*$buninu$endenv*/';
  const encoded = encodeURIComponent(exposed).replaceAll('*','%2A');
  expect(restoreSourceText('function /*$buninu$decl:' + encoded + '*/() {}')).toBe('function () {}');
  expect(restoreSourceText('function sqrt() { [native code] }')).toBe('function sqrt() { [native code] }');
});

test('only proven private eval lexical reads skip member adaptation', () => {
  const compile = extra => rewriteClassicScriptSource(
    'let outer; (function f(){eval("");' + extra + 'return outer.trim()})'
  ).code;
  expect(compile('')).toContain('$buninu$member(($buninu$ev0.outer),"trim",1');
  for (const extra of ['with({}){}', 'let $buninu$ev9;', 'let $buninu$e\\u00769;']) {
    expect(compile(extra)).toContain('$buninu$member(($buninu$ev0),"outer"');
  }
});

test('direct-eval typeof restoration removes only the inserted parentheses', () => {
  for (const expression of ['typeof missing', 'typeof (missing)', 'typeof ((missing))',
    'typeof /* before */ missing', 'typeof ( /* inside */ missing /* after */ )']) {
    const source = `function probe(source) { eval(source); return ${expression}; }`;
    expect(restoreSourceText(rewriteDirectEval(source).code)).toBe(source);
  }
});

test("the classic-script pipeline parses once when earlier rewrites change nothing, with the same result", () => {
  const sources = [
    "var a = 1; function f() { return this; }",
    "var s = 'eval(1)'; for (var i = 0; i < 2; i++) {}",
    "var g = (async () => {}).constructor; var t = this;",
    "function h(x) { return eval(x); } var y = eval('2');",
    "return 1;",
  ];
  for (const source of sources) {
    const direct = rewriteDirectEval(source);
    const stepwise = rewriteClassicScript(rewriteMemberReads(rewriteConstructorReads(direct.code).code, "script", null, direct.lexicalReads).code);
    expect(rewriteClassicScriptSource(source)).toEqual(stepwise);
  }
  const direct = rewriteDirectEval("var s = 'eval(1)';");
  expect([direct.rewritten, direct.program?.type]).toEqual([false, "Program"]);
  expect(rewriteDirectEval("eval(x); return 1;").program).toBe(null);
});

test("expression-only classic scripts combine member and lexical edits without changing the prepared source", () => {
  const sources = [
    `"use strict";
    (function(bridge) {
      bridge.invoke = function (key) {
        bridge[globalKey[key]](this.payload)
        return (context).value
      };
    }).call(globalThis, bridge);`,
    `(function () {
      const resource = {import(name) {return this[name]}, key: "value"};
      output = resource.import(scope.member)
    })();`,
    `(function () {
      const make = Object.getPrototypeOf(async function () {}).constructor;
      output = [make, this.value, eval("this.value"), "import(", "<!--"];
    })();`,
    `root.value = (holder) /* receiver trivia */ [/* key */ ["value"][0]];
    root.invoke = () => { return root.value }; `,
    `(function () {
      output = /literal/.source;
      with(scope) output = member.value;
    })();`,
    // Top-level declarations still follow the declaration-hoisting path.
    `const result = globalSource.member; output = result;`,
  ];
  for (const source of sources) {
    for (const ses of [false, true]) {
      const direct = rewriteDirectEval(source);
      const constructors = rewriteConstructorReads(direct.code, "script", direct.program);
      const members = rewriteMemberReads(constructors.code, "script", constructors.program, direct.lexicalReads);
      const stepwise = rewriteClassicScript(members.code, members.program, ses);
      if (ses) stepwise.code = escapeSesHtmlComments(stepwise.code);
      expect(rewriteClassicScriptSource(source, ses)).toEqual(stepwise);
    }
  }
});

test("dotted constructor reuse preserves receiver offsets and falls back on ambiguous operands", () => {
  const sources = [
    `"use strict"; (function (factory, object) {
      const nonCode = "(async () => {}).constructor";
      const direct = new object.constructor(factory().prototype);
      const member = factory(object).constructor.x;
      const called = object.constructor(direct);
      return object.constructor
    })()`,
    `(function (object, old) {
      const nonCode = "(async () => {}).constructor";
      const klass = class extends old.constructor {};
      const value = this.constructor.foo;
      return [klass, value, object.constructor.prototype]
    })()`,
    // A larger new callee can be parsed differently after introducing a call.
    `"use strict"; (function (object) {
      const nonCode = "(async () => {}).constructor";
      return new object.constructor.Member
    })()`,
    '"use strict"; (function (object) { "(async () => {}).constructor"; return new object.constructor`v` })()',
    // These object/array pattern positions must still be syntax checked.
    `(function (object, val) {
      "(async () => {}).constructor";
      ({value:object.constructor} = val)
    })()`,
  ];
  for (const source of sources) {
    for (const ses of [false, true]) {
      const direct = rewriteDirectEval(source);
      const constructors = rewriteConstructorReads(direct.code, "script", direct.program);
      const members = rewriteMemberReads(constructors.code, "script", constructors.program, direct.lexicalReads);
      const stepwise = rewriteClassicScript(members.code, members.program, ses);
      if (ses) stepwise.code = escapeSesHtmlComments(stepwise.code);
      expect(rewriteClassicScriptSource(source, ses)).toEqual(stepwise);
    }
  }
});

test("direct-eval scan still recognizes escaped identifiers", () => {
  const source = String.raw`(function() { const text = "eval("; return \u0065val("1 + 1") })()`;
  const rewritten = rewriteDirectEval(source);
  expect(rewritten.rewritten).toBe(true);
  expect(rewritten.code).toContain('$buninu$eval(');
});

test("global variable reads go through the script's global binding, keeping their semantics and text", () => {
  const global = { Q: (x) => x + 1, n: 2, nothing: null };
  global.$buninu$ref = referenceHelper(global);
  const run = (source) => {
    const { code } = rewriteClassicScript(source);
    // Evaluated the way the page realm does: inside `with` scopes over the global.
    return Function("g", `with (g) { return eval(arguments[1]); }`)(global, code.replace("globalThis", "g"));
  };
  expect(rewriteClassicScript("function f(x) { return Q(x) + n; }").code).toContain("($buninu$g.Q ?? $buninu$ref(\"Q\"))");
  expect(run("(function () { return nothing; })")()).toBe(null);
  expect(run("(function (x) { return Q(x) + n; })")(1)).toBe(4);
  expect(run("(function () { return [typeof missing, typeof Q]; })")()).toEqual(["undefined", "function"]);
  expect(() => run("(function () { return missing; })")()).toThrow("missing is not defined");
  // Locals, parameters and names inside the page's own `with` stay variables; writes stay identifiers.
  const source = "function f(Q, o) { var n = 1; with (o) { k; } k = Q; k += n; return {n, Q, z: x => x + n}; }";
  expect(rewriteClassicScript(source).code).not.toContain("$buninu$g.Q");
  expect(rewriteClassicScript(source).code).not.toContain("$buninu$g.k");
  // Shorthand properties keep their key; the page's text is restored exactly.
  const shorthand = "function s() { return { Q, n, m: Q }; }";
  expect(run(`(${shorthand})`)()).toEqual({ Q: global.Q, n: 2, m: global.Q });
  const code = rewriteClassicScript(shorthand).code;
  const own = code.slice(code.indexOf("function /*$buninu$decl:"));
  expect(restoreSourceText(own.slice(0, own.lastIndexOf("}") + 1))).toBe(shorthand);
  expect(restoreSourceText("(function () { return typeof $buninu$g.Q; })")).toBe("(function () { return typeof Q; })");
  // A block-level function outside functions (Annex B) leaves the script's identifiers as written.
  expect(rewriteClassicScript("{ function b() {} } b(Q);").code).not.toContain("$buninu$g");
});

test('global-read rewrites preserve automatic semicolons and original function source', () => {
  const source = `function convert() {
    let a = input.value
    output.value = a
    if (a) output.extra = input.value
    output.done = true
    for (let i=0;i<1;i++) output.count = i
    return
    output.unreachable = true
  }`;
  const rewritten = rewriteClassicScriptSource(source);
  const g = {input:{value:'text'},output:{},$buninu$self:x=>x,$buninu$member:(o,k,c)=>c&&typeof o[k]==='function'?o[k].bind(o):o[k]};
  g.$buninu$ref = referenceHelper(g);
  Function('globalThis', 'input', 'output', '$buninu$member', '$buninu$function', '$buninu$ref', `let convert; ${rewritten.code}; globalThis.convert=convert;`)(g,g.input,g.output,g.$buninu$member,value=>value,g.$buninu$ref);
  g.convert();
  expect(g.output).toEqual({value:'text',extra:'text',done:true,count:0});
  expect(restoreSourceText(g.convert.toString())).toBe(source);
});

test('member adaptation preserves source, call order, computed keys, parentheses and assignment patterns',()=>{
 const samples=[
  'function f(a){return new a.工廠(a["/*$buninu$.*/)"].參數).結果}',
  'function f(a){return a[a.讀取(a.x)].處理(a["name"]).default}',
  'function f(a){return(a.x).y(a.z)}',
  'function f(a){return a /* property comment */ .\\u0062(a[/* index comment */ a.key])}',
  'function f(a){return a.寬度 + a. /* keep */ 寬度 + a["寬度"]}',
  'function f(a){return(a,b).x}',
  'function f(a){return new (a.Ctor)(a.x)}',
  'function f(a){return a[a.key](a.x)}',
  'function f(a,i){return new a[i++,i][a[i].key](a[ i ][i](i))}',
  'function f(a){({x:a.x=2,...a.rest}=a.source);[a.y]=a.values;return a.x}',
  'function f(a){a.x++;delete a.x;for(a.x of a.values){};return a?.x}',
  'class C extends B{#x=1;f(){return super.f(this.#x)}}',
 ];
 for(const source of samples){const result=rewriteMemberReads(source);expect(restoreSourceText(result.code)).toBe(source);expect(()=>Function('$buninu$member','B',result.code)).not.toThrow();}
 const calls=[];
 const receiver={get fn(){calls.push('get');return function(x){calls.push(this===receiver?'this':'wrong');return x;};}};
 const key={ [Symbol.toPrimitive](hint){calls.push(hint);return 'fn';}};
 const read=(o,k,call)=>{const f=o[k];return call?(...args)=>Reflect.apply(f,o,args):f;};
 const source='return receiver[key]((calls.push("arg"),42))';
 expect(Function('$buninu$member','receiver','key','calls',rewriteMemberReads(source.replace('return ','')).code.replace(/^/,'return '))(read,receiver,key,calls)).toBe(42);
 expect(calls).toEqual(['string','get','arg','this']);
});

test('member adaptation preserves ASI before reparsing local calls in scripts and modules',()=>{
 const source=`function local($) {
  var diff = (7-2)
  $('box').css('value',diff)
  var receiver = {value:3}
  receiver.read = function(){return this.value}
  return receiver.read()
 }`;
 for(const rewrite of [rewriteMemberReads,source=>({code:rewriteModuleSource(source)})]){
  const code=rewrite(source).code;
  const values=[],$=()=>({css:(key,value)=>values.push([key,value])});
  const member=(object,key,call)=>call&&typeof object[key]==='function'?object[key].bind(object):object[key];
  const fn=Function('$buninu$member','$buninu$object','$buninu$function',`${code}; return local;`)(member,value=>value,value=>value);
  expect(fn($)).toBe(3);expect(values).toEqual([['value',5]]);
  expect(restoreSourceText(fn.toString())).toBe(source);
 }
});

test("computed members preserve array literal keys and bracketed comments", () => {
  const source = "(obj) /* [ */ [ /* [ */ ['item'][0]].value";
  const { code } = rewriteMemberReads(source);
  expect(Function("obj", "$buninu$member", "$buninu$array", "return " + code)({item:{value:42}}, (o,k)=>o[k],array=>array)).toBe(42);
  expect(restoreSourceText(code)).toBe(source);
});


test('missing global reads use the captured realm ReferenceError without changing existing values', () => {
  class RealmReferenceError extends ReferenceError {}
  let constructorReads = 0;
  const sentinel = {};
  const global = {
    get ReferenceError() { constructorReads++; return RealmReferenceError; },
    presentUndefined: undefined,
    presentNull: null,
    get authorFailure() { throw sentinel; },
  };
  const read = referenceHelper(global);
  Object.defineProperty(global, 'ReferenceError', { get() { constructorReads++; throw sentinel; } });
  for (const name of ['missingFirst', 'missingAgain']) {
    let caught;
    try { read(name); } catch (error) { caught = error; }
    expect(caught?.constructor).toBe(RealmReferenceError);
    expect(Object.getPrototypeOf(caught)).toBe(RealmReferenceError.prototype);
    expect(caught.message).toBe(`${name} is not defined`);
  }
  expect(constructorReads).toBe(1);
  expect(read('presentUndefined')).toBeUndefined();
  expect(read('presentNull')).toBeNull();
  let authorError;
  try { read('authorFailure'); } catch (error) { authorError = error; }
  expect(authorError).toBe(sentinel);
});

test('source restoration pairs nested computed and dotted calls across repeated expressions', () => {
  const expression = '(obj.items) /* retain */ [obj.keys[obj.i]].run(obj.a.b);';
  const source = 'function f(obj){const marker="($buninu$member((";' + expression.repeat(150) + '}';
  expect(restoreSourceText(rewriteMemberReads(source).code)).toBe(source);
});

test("function wrappers survive optional chains, parameter defaults and nested declarations", () => {
  for (const call of ["input?.map", "input.map"]) {
    const source = call + "(({f = () => 1}) => { function g(){return f()} return g() })";
    const {code} = rewriteMemberReads(source);
    expect(restoreSourceText(code)).toBe(source);
    expect(code.match(/\$buninu\$function\(/g)).toHaveLength(3);
    expect(code).toContain('/*$buninu$function*/,"f",1');
    expect(code).toContain('$buninu$function(g)');
  }
});

test('classic documents retain direct property reads for declared functions and vars', () => {
  const source = 'function measure(){ return calc(counter) + supplied; } var counter=1; function calc(x){ return x }';
  const {code} = rewriteClassicScriptSource(source,true);
  expect(code).toContain('$buninu$g.calc');
  expect(code).toContain('$buninu$g.counter');
  expect(code).not.toContain('$buninu$l.calc');
  expect(code).not.toContain('$buninu$l.counter');
  expect(code).toContain('$buninu$l.supplied');
});
