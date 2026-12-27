/**
 * Rewrites a classic script to share declarations across script elements.
 *
 * SES evaluates code with a strict-mode direct eval, which gives every script
 * its own variable scope: `var x` in one <script> would be invisible to the
 * next. Together with SES's `sloppyGlobalsMode` (assignments to undeclared
 * names set global properties) this rewrite restores the sharing:
 *
 *   var a = 1, b;        ->  a = 1;            (+ prologue declares a and b)
 *   for (var i = 0; …)   ->  for (i = 0; …)
 *   function f() {}      ->  f = function f() {};   (hoisted to the prologue)
 *   let/const/class x    ->  live document bindings separate from window
 *                            (the worker rewrite still uses global properties)
 *
 * Declarations inside functions are untouched. Strict-mode-only restrictions
 * (`with`, legacy octal literals, `arguments.callee`) cannot be lifted.
 *
 * A sloppy-mode function called without a receiver gets the global object
 * as `this`: `(function () { return this; })()` and `Function("return this")()`
 * are how many libraries find it. The engine's realm global is not the
 * page's, and in strict code `this` is undefined there, so in functions of
 * sloppy code (not arrow functions, which take `this` from outside, nor
 * classes or "use strict" code) `this` becomes `$buninu$self(this)` (see
 * THIS_REWRITE): the page global for undefined, null or the realm global.
 *
 * The result also says whether the source parsed (only parsed, rewritten
 * code may run as sloppy-mode code; see page-realm) and whether the program
 * itself is strict, which the prologue would otherwise hide.
 */
import { Parser } from "./source-imports.js";
import {FUNCTION_LITERAL_HELPER,functionLiteralVisitor,literalMethods} from './function-literals.js';

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/**
 * Calls `callback(child, key, node)` for each child node of an Acorn node. A
 * for-in over the node's own keys (Acorn nodes are plain objects) instead of
 * Object.entries: the rewrites walk every node of every script, and
 * BotGuard-style pages evaluate hundreds of sources at run time.
 */
function forEachChild(node, callback) {
  // Most nodes in application bundles are leaves or two-child expressions.
  // Their Acorn fields have a fixed order; keep the generic walk below for
  // the rest of the grammar.
  switch (node.type) {
    case "ReturnStatement":
      if (node.argument) callback(node.argument, "argument", node);
      return;
    case "ConditionalExpression":
    case "IfStatement":
      callback(node.test, "test", node);
      callback(node.consequent, "consequent", node);
      if (node.alternate) callback(node.alternate, "alternate", node);
      return;
    case "Property":
      callback(node.key, "key", node);
      callback(node.value, "value", node);
      return;
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      if (node.id) callback(node.id, "id", node);
      for (const param of node.params) callback(param, "params", node);
      callback(node.body, "body", node);
      return;
    case "SequenceExpression":
      for (const expression of node.expressions) callback(expression, "expressions", node);
      return;
    case "ObjectExpression":
      for (const property of node.properties) callback(property, "properties", node);
      return;
    case "ArrayExpression":
      for (const element of node.elements) if (element) callback(element, "elements", node);
      return;
    case "Identifier":
    case "PrivateIdentifier":
    case "ThisExpression":
    case "Super":
    case "Literal":
      return;
    case "BlockStatement":
    case "Program":
      for (const statement of node.body) callback(statement, "body", node);
      return;
    case "ExpressionStatement":
      callback(node.expression, "expression", node);
      return;
    case "UpdateExpression":
    case "UnaryExpression":
      callback(node.argument, "argument", node);
      return;
    case "VariableDeclaration":
      for (const declaration of node.declarations) callback(declaration, "declarations", node);
      return;
    case "VariableDeclarator":
      callback(node.id, "id", node);
      if (node.init) callback(node.init, "init", node);
      return;
    case "MemberExpression":
      callback(node.object, "object", node);
      callback(node.property, "property", node);
      return;
    case "BinaryExpression":
    case "LogicalExpression":
    case "AssignmentExpression":
      callback(node.left, "left", node);
      callback(node.right, "right", node);
      return;
    case "CallExpression":
    case "NewExpression":
      callback(node.callee, "callee", node);
      for (const argument of node.arguments) callback(argument, "arguments", node);
      return;
  }
  for (const key in node) {
    if (key === "type" || key === "start" || key === "end") continue;
    const value = node[key];
    if (value === null || typeof value !== "object") continue;
    if (Array.isArray(value)) {
      for (const child of value) if (child !== null && typeof child?.type === "string") callback(child, key, node);
    } else if (typeof value.type === "string") {
      callback(value, key, node);
    }
  }
}

/**
 * Applies non-overlapping edits ({ start, end, text }), listed in the order
 * they would be applied from the end of the source, in one pass instead of
 * re-slicing the whole source per edit. At one position the edit listed
 * later ends up first, as when applying them one by one from the end.
 */
function applyEdits(source, edits) {
  const pieces = [];
  let at = 0;
  for (let index = edits.length - 1; index >= 0; index--) {
    const { start, end, text } = edits[index];
    if (start < at) {
      // Overlapping edits: apply them one by one, from the end.
      let code = source;
      for (const edit of edits) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
      return code;
    }
    pieces.push(source.slice(at, start), text);
    at = end;
  }
  pieces.push(source.slice(at));
  return pieces.join("");
}

const insertedSemicolons = new WeakMap();

/**
 * Parses a script or module with the options every rewrite uses, or returns
 * `program` when a previous rewrite already parsed this exact source (each
 * rewrite that leaves its source unchanged hands its AST on; parsing a large
 * bundle costs about as much as the engine's own parse).
 */
function parseSource(source, sourceType, program = null) {
  if (program) return program;
  const positions = [];
  const parsed = Parser.parse(source, {
    ecmaVersion: "latest", sourceType, allowHashBang: true,
    onInsertedSemicolon: end => positions.push(end),
  });
  insertedSemicolons.set(parsed, positions);
  return parsed;
}

/** The page global function that a sloppy-mode `this` goes through (see THIS_REWRITE). */
export const THIS_HELPER = "$buninu$self";
/** A sloppy-mode function's `this` as the rewrite leaves it (restoreSourceText undoes it). */
export const THIS_REWRITE = `${THIS_HELPER}(this)`;

/**
 * @param {string} source classic script text
 * @param {object | null} [parsed] the AST of `source`, when a previous rewrite has it
 * @param {boolean} [escapeForSes] fold eligible SES import-name escapes into source edits
 * @returns {{ code: string, globals: string[], rewritten: boolean, parsed: boolean, strict: boolean }}
 */
export function rewriteClassicScript(source, parsed = null, escapeForSes = false) {
  let program;
  try {
    program = parseSource(source, "script", parsed);
  } catch {
    // Let the engine report the syntax error with its own message.
    return { code: source, globals: [], rewritten: false, parsed: false, strict: false };
  }
  const strict = hasUseStrict(program);

  const edits = [];
  const globals = new Set();
  const hoisted = [];
  // Edits inside statements: sloppy `this`, and global reads (see globalReferenceEdits).
  const blockFunctions = !strict && hasBlockFunctionOutsideFunctions(program);
  // Leave native lexical declarations and their in-script references together.
  // Cross-script readers use a per-document environment, even for a name
  // already present on Window (parent, name or an element's id).
  const lexicals = escapeForSes ? blockLexicals(program) : null;
  const globalEdits = blockFunctions ? [] : globalReferenceEdits(source, program, {
    strict, exclude: lexicals, documentScope: escapeForSes,
    // The declaration check prevents a later lexical binding from masking
    // a script's own global functions or vars. Keep those on the fast path.
    declared: escapeForSes ? declaredGlobals(program) : null,
  });
  let blockGlobal = '$buninu$annex';
  if (blockFunctions) while (source.includes(blockGlobal)) blockGlobal += '$';
  let useBlockGlobal = false;
  const blockHoists = blockFunctions ? new Map() : null;
  const importEdits = classicImportEdits(source, program, escapeForSes);
  const innerEdits = [
    ...importEdits,
    ...sloppyThisExpressions(program).map((node) => ({ start: node.start, end: node.end, text: THIS_REWRITE })),
    ...globalEdits.map(({ node, text: replacement }) => ({ start: node.start, end: node.end, text: replacement })),
  ].sort((left, right) => left.start - right.start);
  // Source text with the inner edits inside it applied.
  const text = (start, end) => {
    let result = "";
    let at = start;
    // Function declarations and initializers usually span only a handful
    // of edits. Locate that range instead of rescanning every edit in the
    // bundle for each declaration (quadratic for many top-level functions).
    let low = 0, high = innerEdits.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (innerEdits[middle].start < start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < innerEdits.length; index++) {
      const edit = innerEdits[index];
      if (edit.start >= end) break;
      if (edit.end > end) continue;
      result += `${source.slice(at, edit.start)}${edit.text}`;
      at = edit.end;
    }
    return result + source.slice(at, end);
  };

  const declare = (pattern) => {
    for (const name of boundNames(pattern)) globals.add(name);
  };

  /** Turns `var a = 1, {b} = c` into `a = 1, ({b} = c)`, or removes it. */
  const declarationAsExpression = (declaration) => declaration.declarations
    .filter((declarator) => declarator.init)
    .map((declarator) => {
      const target = text(declarator.id.start, declarator.id.end);
      const value = text(declarator.init.start, declarator.init.end);
      return declarator.id.type === "Identifier" ? `${target} = ${value}` : `(${target} = ${value})`;
    })
    .join(", ");

  // The walk never enters function or class bodies, so every `var` it sees is
  // function-scope-free and belongs to the global object. let/const/class
  // and function declarations are lifted only when they sit directly in the
  // program body; inside blocks they keep their block scope.
  const visit = (node, parent, lexical) => {
    if (!node || typeof node.type !== "string") return;
    const programChild = parent?.type === "Program";
    if (FUNCTION_TYPES.has(node.type)) {
      if (node.type === "FunctionDeclaration" && programChild) {
        globals.add(node.id.name);
        // A declaration reads/writes its outer binding, unlike the immutable
        // self binding of a named function expression. Keep it anonymous here
        // (assignment still infers .name), including self-replacing functions.
        const name = source.slice(node.id.start, node.id.end);
        hoisted.push(`${node.id.name} = ${text(node.start, node.id.start)}/*$buninu$decl:${encodeURIComponent(name)}*/${text(node.id.end, node.end)};`);
        edits.push({ start: node.start, end: node.end, text: "" });
      } else if (blockFunctions && node.type === 'FunctionDeclaration' && !node.async && !node.generator) {
        // A sloppy eval would also manufacture its own local var alias and
        // shadow the page binding after the block. Instantiate a block-local
        // lexical binding instead. The last same-name declaration wins.
        const name = node.id.name;
        const publish = !lexical.has(name);
        if (publish) {
          globals.add(name);
          useBlockGlobal = true;
        }
        const copy = publish ? `;${blockGlobal}[${JSON.stringify(name)}]=${name};` : ';';
        const spelling = encodeURIComponent(source.slice(node.id.start,node.id.end));
        const declaration = `let ${name}=${text(node.start,node.id.start)}/*$buninu$decl:${spelling}*/${text(node.id.end,node.end)};`;
        if (parent.type === 'BlockStatement') {
          let group = blockHoists.get(parent);
          if (!group) blockHoists.set(parent,group=new Map());
          group.set(name,declaration);
          edits.push({start:node.start,end:node.end,text:copy});
        } else if (parent.type === 'SwitchCase') {
          // Switch clauses share their lexical environment.
          if (publish) edits.push({start:node.end,end:node.end,text:copy});
        } else edits.push({start:node.start,end:node.end,text:`{${declaration}${copy}}`});
      }
      return;
    }
    if (node.type === "ClassBody" || node.type === "StaticBlock") return;
    if (lexicals && programChild && (node.type === "ClassDeclaration" ||
      node.type === "VariableDeclaration" && node.kind !== "var")) return;
    if (node.type === "VariableDeclaration" && (node.kind === "var" || programChild)) {
      for (const declarator of node.declarations) declare(declarator.id);
      edits.push({ start: node.start, end: node.end, text: variableReplacement(node, parent) });
      return;
    }
    if (node.type === "ClassDeclaration" && programChild) {
      globals.add(node.id.name);
      edits.push({ start: node.start, end: node.end, text: `${node.id.name} = ${text(node.start, node.end)};` });
      return;
    }
    const next = blockFunctions ? blockLexicals(node,lexical) : null;
    forEachChild(node, (child) => visit(child, node, next));
  };

  /**
   * The statement a `var` becomes depends on where it sits: a plain
   * statement, the init of a for loop, or the left side of for-in/of.
   */
  const variableReplacement = (node, parent) => {
    if (parent && (parent.type === "ForInStatement" || parent.type === "ForOfStatement") && parent.left === node) {
      return text(node.declarations[0].id.start, node.declarations[0].id.end);
    }
    const expression = declarationAsExpression(node);
    if (parent && parent.type === "ForStatement" && parent.init === node) return expression;
    return expression ? `${expression};` : ";";
  };


  visit(program, null);
  if (blockHoists) for (const [block,group] of blockHoists)
    edits.push({start:block.start+1,end:block.start+1,text:[...group.values()].join('')});
  // Lexical escapes alone do not introduce a classic-script prologue.
  if (!lexicals?.size && importEdits.length && !edits.length && innerEdits.length === importEdits.length) {
    return { code: applyEdits(source, innerEdits.reverse()), globals: [], rewritten: true, parsed: true, strict };
  }
  // Inner edits outside the statements replaced above (those carry theirs).
  const replaced = [...edits].sort((left, right) => left.start - right.start);
  let next = 0;
  for (const edit of innerEdits) {
    while (next < replaced.length && replaced[next].end <= edit.start) next++;
    const container = replaced[next];
    if (!container || container.start > edit.start || edit.end > container.end) edits.push(edit);
  }
  if (!lexicals?.size && !edits.length) return { code: source, globals: [], rewritten: false, parsed: true, strict };

  edits.sort((left, right) => right.start - left.start || right.end - left.end);
  const body = applyEdits(source, edits);
  // Hoisting: names exist (as undefined) before any statement runs, and
  // function declarations are assigned first. Existing globals are kept.
  const prologue = lexicals ? documentDeclarations(lexicals,globals) : [...globals]
    .map((name) => `if (!(${JSON.stringify(name)} in globalThis)) globalThis[${JSON.stringify(name)}] = undefined;`)
    .join(" ");
  const binding = globalEdits.length ? globalBinding(escapeForSes)
    : useBlockGlobal ? `const ${blockGlobal} = ${escapeForSes ? 'this' : 'globalThis'}; ` : "";
  return { code: `${binding}${prologue} ${hoisted.join(" ")}\n${body}`, globals: [...globals], rewritten: true, parsed: true, strict };
}

function declaredGlobals(program) {
  const names = new Set();
  for (const node of program.body) {
    if (node.type === 'FunctionDeclaration') names.add(node.id.name);
    else if (node.type === 'VariableDeclaration' && node.kind === 'var')
      for (const declarator of node.declarations) for (const name of boundNames(declarator.id)) names.add(name);
  }
  return names;
}

// Register closures before the first statement. They capture the engine's
// actual bindings (including the temporal dead zone and const assignment
// checks), never values copied from a previous evaluation of cached code.
function documentDeclarations(lexicals, globals) {
  if (!lexicals.size && !globals.size) return '';
  const entries = [...lexicals].map(name => {
    const parameter = name === 'v' ? 'x' : 'v';
    return `[${JSON.stringify(name)},()=>${name},${parameter}=>${name}=${parameter}]`;
  });
  return `$buninu$declare([${entries.join(',')}],${JSON.stringify([...globals])});`;
}

function globalBinding(documentScope) {
  return documentScope ? `const ${GLOBAL_BINDING} = this, $buninu$l = $buninu$names; `
    : `const ${GLOBAL_BINDING} = globalThis; `;
}

/**
 * A classic script as the page realm evaluates it: direct evals, then
 * constructor reads, then the classic-script rewrite, parsing the source
 * once when the earlier rewrites leave it unchanged.
 *
 * @param {string} source
 * @param {boolean} [escapeForSes] prepare the final classic source for SES evaluation
 */
export function rewriteClassicScriptSource(source, escapeForSes = false, provenance = null) {
  const direct = rewriteDirectEval(source);
  const trace = provenance && !direct.rewritten ? {} : null;
  const reads = constructorReads(direct.code, "script", direct.program, true, trace);
  const literals = trace && (!reads.rewritten || trace.constructorSpans) ? [] : null;
  const members = memberReadEdits(reads.code, "script", reads.program, true, literals, direct.lexicalReads);
  const fused = fuseExpressionScript(members, escapeForSes, literals);
  const classic = fused ?? rewriteClassicScript(
    members.edits.length ? applyEdits(members.source, members.edits) : members.source,
    members.edits.length ? null : members.program, escapeForSes,
  );
  const escaped = escapeForSes ? escapeSesHtmlComments(classic.code) : classic.code;
  if (provenance && fused?.literals && escaped === classic.code) {
    const {constructorSpans} = trace;
    let cursor = 0, delta = 0;
    for (const [start, end, output, kind] of fused.literals) {
      while (constructorSpans?.[cursor]?.at <= start) delta = constructorSpans[cursor++].delta;
      const next = constructorSpans?.[cursor];
      if (next && next.at < end) continue;
      provenance.push([start - delta, end - delta, output, kind]);
    }
  }
  classic.code = escaped;
  if (fused?.literals) delete classic.literals;
  return classic;
}

// These top-level statements never move declarations or slice a rewritten
// initializer. Member wrapping only adds engine helper calls and preserves
// every original ordinary variable reference and this expression. Reuse that
// tree where the two edit sets compose without overlaps.
function fuseExpressionScript({ source, program, edits }, escapeForSes, literals = null) {
  if (!edits.length || !program?.body.every(node => node.type === "ExpressionStatement")) return null;
  const strict = hasUseStrict(program);
  const globalEdits = !strict && hasBlockFunctionOutsideFunctions(program) ? []
    : globalReferenceEdits(source, program, { includeBoundaries: false, strict, documentScope: escapeForSes });
  const thisEdits = sloppyThisExpressions(program).map(node => ({ start: node.start, end: node.end, text: THIS_REWRITE }));
  const importEdits = classicImportEdits(source, program, escapeForSes);
  // A dotted member name is already rendered as a string argument. It no
  // longer needs an IdentifierName escape in the resulting script.
  let memberIndex = edits.length - 1;
  const survivingImports = importEdits.sort((a,b) => a.start - b.start).filter(entry => {
    while (memberIndex >= 0 && edits[memberIndex].end <= entry.start) memberIndex--;
    const member = edits[memberIndex];
    return !member || member.start > entry.start || member.end < entry.end;
  });
  const merged = [...edits, ...thisEdits, ...survivingImports,
    ...globalEdits.map(({ node, text }) => ({ start: node.start, end: node.end, text }))];
  merged.sort((left, right) => right.start - left.start || right.end - left.end);
  let start = source.length;
  for (const edit of merged) {
    if (edit.end > start) return null;
    start = edit.start;
  }
  const prologue = globalEdits.length ? `${globalBinding(escapeForSes)} \n`
    : thisEdits.length ? " \n" : "";
  return { code: prologue + applyEdits(source, merged), globals: [],
    ...(literals?.length && {literals:outputLiteralRanges(literals, merged, prologue.length)}),
    rewritten: globalEdits.length > 0 || thisEdits.length > 0 || survivingImports.length > 0, parsed: true, strict };
}

// Only spelling changes that cannot alter any AST rewrite, a syntax gate,
// direct-eval detection, or a constructor key can reuse prepared code.
const SIMPLE_STRING_BODY = /^[A-Za-z0-9+_/#= -]*$/;
const REWRITE_SPELLINGS = /constructor|eval|import|async|Function/;
export function safeLiteral(raw) {
  const q = raw[0];
  if ((q === '"' || q === "'") && raw.at(-1) === q && raw.length >= 2) {
    const body = raw.slice(1, -1);
    return body !== "use strict" && body !== "__proto__" && body !== "prototype" && SIMPLE_STRING_BODY.test(body) && !REWRITE_SPELLINGS.test(body) ? q : null;
  }
  if (/^0[xX][a-fA-F0-9]+$/.test(raw)) return raw.slice(0, 2);
  return /^(?:0|[1-9][0-9]*)$/.test(raw) ? 'number' : null;
}

function outputLiteralRanges(literals, edits, prologueLength) {
  let index = edits.length - 1, delta = prologueLength;
  literals.sort((a,b) => a[0] - b[0]);
  const output = [];
  for (const [start, end, kind] of literals) {
    while (index >= 0 && edits[index].end <= start) {
      const edit = edits[index--];
      delta += edit.text.length - (edit.end - edit.start);
    }
    if (index >= 0 && edits[index].start < end) continue;
    output.push([start, end, start + delta, kind]);
  }
  return output;
}

/** A module's source with direct evals and constructor reads rewritten (see rewriteClassicScriptSource). */
export function rewriteModuleSource(source) {
  const direct = rewriteDirectEval(source, "module");
  const reads = rewriteConstructorReads(direct.code, "module", direct.program);
  return rewriteMemberReads(reads.code, "module", reads.program).code;
}

/**
 * Module preparation can combine its import/export edits with these member
 * edits before producing text. The AST belongs to `source`, not to the larger
 * rewritten text. Direct eval and constructor preparation still run first,
 * exactly as in rewriteModuleSource; ASI boundaries are handled before reuse.
 */
export function prepareModuleMemberReads(source) {
  const direct = rewriteDirectEval(source, "module");
  const reads = rewriteConstructorReads(direct.code, "module", direct.program);
  return memberReadEdits(reads.code, "module", reads.program);
}

/** Whether a function body or program starts with a "use strict" directive. */
function hasUseStrict(node) {
  const body = node?.type === "BlockStatement" || node?.type === "Program" ? node.body : [];
  for (const statement of body) {
    if (statement.type !== "ExpressionStatement" || typeof statement.directive !== "string") return false;
    if (statement.directive === "use strict") return true;
  }
  return false;
}

/** The `this` expressions of sloppy-mode functions in a program, in source order (see rewriteClassicScript). */
function sloppyThisExpressions(program) {
  const found = [];
  const walk = (node, sloppyFunction, strict) => {
    // Strictness propagates to nested functions. An arrow may still inherit
    // a sloppy receiver, so prune only when both conditions rule it out.
    if (strict && !sloppyFunction) return;
    if (!node || typeof node.type !== "string") return;
    switch (node.type) {
      case "ThisExpression":
        if (sloppyFunction) found.push(node);
        return;
      case "FunctionDeclaration":
      case "FunctionExpression": {
        const functionStrict = strict || hasUseStrict(node.body);
        for (const param of node.params) walk(param, !functionStrict, functionStrict);
        walk(node.body, !functionStrict, functionStrict);
        return;
      }
      case "ArrowFunctionExpression": {
        const arrowStrict = strict || hasUseStrict(node.body);
        for (const param of node.params) walk(param, sloppyFunction, arrowStrict);
        walk(node.body, sloppyFunction, arrowStrict);
        return;
      }
      case "ClassDeclaration":
      case "ClassExpression":
        walk(node.superClass, sloppyFunction, strict);
        // Class code is strict.
        walk(node.body, false, true);
        return;
    }
    forEachChild(node, (child) => walk(child, sloppyFunction, strict));
  };
  // A sloppy program's own `this` goes through the helper too: it is the
  // global object SES passes in, unless the evaluator was reached some other way.
  const programStrict = hasUseStrict(program);
  walk(program, !programStrict, programStrict);
  return found.sort((left, right) => left.start - right.start);
}

/** Names bound by a declaration pattern (identifiers, destructuring, defaults, rest). */
export function boundNames(pattern) {
  if (!pattern) return [];
  switch (pattern.type) {
    case "Identifier": return [pattern.name];
    case "ObjectPattern": return pattern.properties.flatMap((property) =>
      boundNames(property.type === "RestElement" ? property.argument : property.value));
    case "ArrayPattern": return pattern.elements.flatMap((element) => boundNames(element));
    case "AssignmentPattern": return boundNames(pattern.left);
    case "RestElement": return boundNames(pattern.argument);
    default: return [];
  }
}

export const CAUGHT_ERROR_HELPER='$buninu$caught';
function catchEntry(node,edits){
  if(node.param?.type!=='Identifier'||node.param.name===CAUGHT_ERROR_HELPER)return;
  const start=node.body.start+1;
  // Prefix the body before any wrappers on the first statement.
  edits.push({start,end:start,rank:10,text:`${CAUGHT_ERROR_HELPER}(${node.param.name});/*$buninu$caught*/`});
}

// Workers share SES intrinsics. Reuse the document's class and function
// initializers so a superclass chain ends at the same Object.prototype as
// literals in this worker. Keep the literal-only pass free of member shims.
export function rewriteWorkerLiterals(source,sourceType='script',parsed=null) {
  if(!/[\[{]|=>/.test(source))return {code:source,program:parsed};
  let program;
  try{program=parseSource(source,sourceType,parsed)}
  catch{return {code:source,program:null}}
  const edits=[],functions=[];
  const visitFunction=functionLiteralVisitor(functions);
  const visit=(node,key,parent)=>{
    visitFunction(node,key,parent);
    if(node.type==='CatchClause')catchEntry(node,edits);
    const array=node.type==='ArrayExpression';
    if(array || node.type==='ObjectExpression'){
      const helper=array?ARRAY_LITERAL_HELPER:OBJECT_LITERAL_HELPER;
      edits.push({start:node.start,end:node.start,text:'('+helper+'(',rank:-1});
      edits.push({start:node.end,end:node.end,text:array?'/*$buninu$array*/))':
        `/*$buninu$object*/,"${literalMethods(node)}"))`});
    }
    forEachChild(node,visit);
  };
  visit(program);
  if(!edits.length&&!functions.length)return {code:source,program};
  const boundaries=automaticSemicolonBoundaries(source,program).map(({end})=>({start:end,end,text:'/*$buninu$asi*/;'}));
  const combined=boundaries.concat(functions,edits).sort((l,r)=>r.start-l.start||(l.rank??0)-(r.rank??0));
  return {code:applyEdits(source,combined),program:null};
}

/** Page-local primitive extensions, without changing frozen shared intrinsics. */
export const MEMBER_HELPER = "$buninu$member";
export function rewriteMemberReads(source, sourceType = "script", parsed = null, lexicalReads = null) {
  const prepared = memberReadEdits(source, sourceType, parsed, true, null, lexicalReads);
  if (!prepared.edits.length) return {code:prepared.source, rewritten:false, program:prepared.program};
  return {code:applyEdits(prepared.source, prepared.edits), rewritten:true, program:null};
}

// Edits retain the existing descending order so standalone script rewriting
// and combined module preparation share exactly the same member semantics.
function memberReadEdits(source, sourceType, parsed = null, combineBoundaries = false, literals = null, lexicalReads = null) {
  let program;
  try { program = parseSource(source, sourceType, parsed); }
  catch { return {source, edits:[], program:null}; }
  // Combined module preparation needs a parsed tree with the new statement
  // boundaries. Standalone rewriting needs only the resulting source text.
  let boundaries;
  const functions = [];
  const visitFunction = functionLiteralVisitor(functions);
  let edits = [];
  const arrayLiteral = node => {
    boundaries ??= automaticSemicolonBoundaries(source, program);
    edits.push({start:node.start,end:node.start,text:`(${ARRAY_LITERAL_HELPER}(`,rank:-1});
    edits.push({start:node.end,end:node.end,text:'/*$buninu$array*/))'});
  };
  const objectLiteral = node => {
    boundaries ??= automaticSemicolonBoundaries(source, program);
    edits.push({start:node.start,end:node.start,text:`(${OBJECT_LITERAL_HELPER}(`,rank:-1});
    edits.push({start:node.end,end:node.end,text:`/*$buninu$object*/,"${literalMethods(node)}"))`});
  };
  const regexpLiteral = node => {
    boundaries ??= automaticSemicolonBoundaries(source, program);
    edits.push({start:node.start,end:node.start,text:`(${REGEXP_LITERAL_HELPER}(`,rank:-1});
    edits.push({start:node.end,end:node.end,text:'/*$buninu$regexp*/))'});
  };
  const chainArrays = (node,key,parent) => {
    visitFunction(node,key,parent);
    if(node.type==='CatchClause')catchEntry(node,edits);
    if (node.type === 'ArrayExpression') arrayLiteral(node);
    if (node.type === 'ObjectExpression') objectLiteral(node);
    if (node.type === 'Literal' && node.regex) regexpLiteral(node);
    forEachChild(node,chainArrays);
  };
  const encode = text => encodeURIComponent(text).replaceAll('*','%2A');
  const visit=(node,key,parent,writeTarget=false)=>{
    if (!combineBoundaries && boundaries?.length) return;
    switch (node.type) {
      case 'Identifier': case 'PrivateIdentifier': case 'ThisExpression': case 'Super': return;
      case 'UpdateExpression':
        // Minified loops often contain n-->0. Separate these tokens while
        // the original module AST is available, before expanding member
        // reads. Any other SES triggers still take the final escape pass.
        if (sourceType === "module" && !node.prefix && node.operator === "--" && source[node.end] === ">")
          edits.push({start:node.end, end:node.end, text:HTML_COMMENT_MARK});
        break;
      case 'Program': case 'BlockStatement': case 'ClassBody':
      case 'FunctionExpression': case 'ArrowFunctionExpression':
        visitFunction(node,key,parent);
    }
    if (literals && literals.length < 250_000 && node.type === 'Literal' && node.end - node.start >= 4 && node.end - node.start <= 2048
      && !(key==='key'&&(parent?.type==='Property'||parent?.type==='MethodDefinition'))) {
      const raw = source.slice(node.start, node.end);
      const kind = safeLiteral(raw);
      if (kind) literals.push([node.start, node.end, kind]);
    }
    if(node.type==='CatchClause')catchEntry(node,edits);
    if(node.type==='ObjectPattern'){for(const property of node.properties){if(property.type==='RestElement')visit(property.argument,'argument',property,true);else{if(property.computed)visit(property.key,'key',property);visit(property.value,'value',property,true);}}return;}
    if(node.type==='ArrayPattern'){for(const child of node.elements)if(child)visit(child,'elements',node,true);return;}
    if(node.type==='RestElement'){visit(node.argument,'argument',node,true);return;}
    if(node.type==='AssignmentPattern'){visit(node.left,'left',node,true);visit(node.right,'right',node);return;}
    if(node.type==='ChainExpression'){chainArrays(node);return;}
    if(node.type==='ArrayExpression')arrayLiteral(node);
    if(node.type==='ObjectExpression')objectLiteral(node);
    if(node.type==='Literal'&&node.regex)regexpLiteral(node);
    if(node.type==='MemberExpression'&&!node.optional&&node.object.type!=='Super'
      &&node.property.type!=='PrivateIdentifier'&&!writeTarget&&!isWrite(parent,key)
      &&!(parent?.type==='TaggedTemplateExpression'&&key==='tag')){
      // Generated lexical reads already go through the environment Proxy.
      // Its receiver cannot be a primitive or array. Continue adapting any
      // subsequent member read on the value returned by the getter.
      if (lexicalReads && !node.computed && node.object.type === 'Identifier'
        && lexicalReads.get(node.object.name)?.has(node.property.name)) {
        const env = node.object.name, name = node.property.name;
        if (env !== DIRECT_EVAL_SCOPE && lexicalReads.get(env).get(name)) {
          boundaries ??= automaticSemicolonBoundaries(source, program);
          edits.push({start:node.start,end:node.end,text:`(${env}bound?${env}.${name}:${name})`});
        }
        return;
      }
      boundaries ??= automaticSemicolonBoundaries(source, program);
      if (!combineBoundaries && boundaries.length) return;
      const call=parent?.type==='CallExpression'&&key==='callee';
      const construct=parent?.type==='NewExpression'&&key==='callee';
      // Preserve the source accessor in a comment, including brackets and
      // parentheses, for exact Function#toString restoration. Receiver and
      // computed key are each evaluated once, before any call arguments.
      edits.push({start:node.object.start,end:node.object.start,text:`(${MEMBER_HELPER}((`});
      if (!node.computed && node.property.start === node.object.end + 1 &&
          node.end === node.property.end && source[node.object.end] === '.' &&
          node.end - node.property.start === node.property.name.length &&
          source.startsWith(node.property.name, node.property.start)) {
        // A verbatim IdentifierName cannot contain a quote, backslash
        // or line break. Emit the name and closing wrapper in one edit.
        edits.push({start:node.object.end, end:node.property.end,
          text:`),"${node.property.name}"${call ? ',1' : ''}/*$b.*/))`});
      } else if (node.computed && node.property.start === node.object.end + 1 &&
          node.end === node.property.end + 1 && source[node.object.end] === '[' && source[node.property.end] === ']') {
        // Plain brackets need no escaped trivia. Keep the key grouped for
        // sequence expressions and mark both ends for nested source recovery.
        edits.push({start:node.object.end,end:node.property.start,text:'),(/*$b[*/'});
        edits.push({start:node.property.end,end:node.end,text:`)${call ? ',1' : ''}/*$b]*/))`});
      } else {
        // Acorn excludes receiver parentheses from object.end. The first
        // accessor after that trivia belongs to this member. A computed key
        // can itself start with '[' (or contain brackets inside comments).
        const trivia=source.slice(node.object.end,node.property.start);
        const gap=/^(?:[\s)]|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)*/.exec(trivia)[0];
        const accessor=source.slice(node.object.end,node.computed?node.property.start:node.property.end);
        const tail=source.slice(node.property.end,node.end);
        const savedAccessor=!node.computed && accessor==='.'+node.property.name ? '' : encode(accessor);
        edits.push({start:node.object.end,end:node.computed ? node.property.start : node.property.end,text:`), ${node.computed?'(':JSON.stringify(node.property.name)}/*$buninu$access:${savedAccessor}*/`});
        edits.push({start:node.property.end,end:node.end,text:`${node.computed?')':''}${call?', true':''}/*$buninu$member:${construct?'n':call?'c':'p'}:${encode(tail)}:${encode(gap)}*/))${gap}`});
      }
    }
    forEachChild(node,visit);
  };
  visit(program,null,null);
  // Preserve the original stable tie order for function and member wrappers.
  if (functions.length) {
    boundaries ??= automaticSemicolonBoundaries(source, program);
    edits = functions.concat(edits);
  }
  // Member reads also gain a leading parenthesis. Preserve ASI before this
  // rewrite is parsed again; doing it only during the later global rewrite
  // is too late, since two original statements can already have merged.
  if (boundaries?.length) {
    const marker = "/*$buninu$asi*/;";
    const markers = boundaries.map(({end}) => ({start:end, end, text:marker}));
    if (combineBoundaries) {
      // Equal zero-width edits are emitted in reverse insertion order: close
      // the preceding member expression before terminating its statement.
      const combined = markers.concat(edits).sort((a,b) => b.start-a.start || b.end-a.end || (a.rank??0)-(b.rank??0));
      let nextStart = Infinity, markerAt = -1;
      const compatible = combined.every(({start, end, text}) => {
        if (end > nextStart || (text === marker && start === nextStart)) return false;
        if (text === marker) markerAt = start;
        else if (start === markerAt && text.startsWith(`(${MEMBER_HELPER}((`)) return false;
        nextStart = start;
        return true;
      });
      if (compatible) return {source, edits:combined, program};
    }
    const terminated = applyEdits(source, markers.sort((a,b) => b.start-a.start));
    if (literals) literals.length = 0;
    return memberReadEdits(terminated,sourceType,null,false,null,lexicalReads);
  }
  edits.sort((a,b)=>b.start-a.start||b.end-a.end||(a.rank??0)-(b.rank??0));
  return {source,edits,program};
}

/** The global the constructor-read rewrite calls (see rewriteConstructorReads). */
export const CONSTRUCTOR_HELPER = "$buninu$constructor";
export const ARRAY_LITERAL_HELPER = "$buninu$array";
export const OBJECT_LITERAL_HELPER = "$buninu$object";
export const REGEXP_LITERAL_HELPER = "$buninu$regexp";

/**
 * Routes reads of `.constructor` through CONSTRUCTOR_HELPER:
 *
 *   Object.getPrototypeOf(async function () {}).constructor
 *     ->  $buninu$constructor(Object.getPrototypeOf(async function () {}))
 *
 * SES replaces the Function, AsyncFunction, GeneratorFunction and
 * AsyncGeneratorFunction constructors reachable through prototypes with inert
 * ones that throw, and they are frozen afterwards; the helper hands out
 * working per-document versions instead. Only plain reads change: assignment
 * targets, `delete` and optional chains keep their form; a call passes the
 * object along to stay its receiver. The edits only insert text, so nested
 * reads compose.
 *
 * Parsing costs about as much as the engine's own parse, so only sources
 * with the usual idiom are rewritten: `.constructor` right after a closing
 * parenthesis — `(async () => {}).constructor`,
 * `Object.getPrototypeOf(function* () {}).constructor` — in code that
 * mentions async, generators or Function. On GitHub that is one script in a
 * hundred.
 *
 * @param {string} source
 * @param {"script" | "module"} sourceType
 * @param {object | null} [parsed] the AST of `source`, when a previous rewrite has it
 * @returns {{ code: string, rewritten: boolean, program: object | null }} `program` is
 *   the AST of `code` when the source was left unchanged and parsed
 */
export function rewriteConstructorReads(source, sourceType = "script", parsed = null) {
  return constructorReads(source, sourceType, parsed, false);
}

function constructorReads(source, sourceType, parsed, reuseProgram, trace = null) {
  if (!/\)\s*\.\s*constructor\b|\)\s*\[\s*["'`]constructor["'`]\s*\]/.test(source)
    || !/\basync\b|function\s*\*|\bFunction\b/.test(source)) {
    return { code: source, rewritten: false, program: parsed };
  }
  let program;
  try {
    program = parseSource(source, sourceType, parsed);
  } catch {
    return { code: source, rewritten: false, program: null };
  }
  const inserts = [];
  let simple = reuseProgram && program.body.every(node => node.type === "ExpressionStatement") ? [] : null;
  const spelling = /constructor|\\/g;
  let searchStart = -1, candidate = -1;
  const visit = (node, key, parent, indirectNewOperand = false) => {
    if (!node || typeof node.type !== "string") return;
    // A decoded constructor key contains either its raw spelling or an escape.
    // Skip whole subtrees between candidates, including on minified lines.
    if (node.start < searchStart || node.start > candidate) {
      searchStart = node.start;
      spelling.lastIndex = searchStart;
      candidate = spelling.exec(source)?.index ?? source.length;
    }
    if (candidate >= node.end) return;
    if (node.type === "MemberExpression" && !node.optional && isConstructorKey(node)
      && node.object.type !== "Super" && !isWrite(parent, key)) {
      // $buninu$constructor( <object> ) and drop ".constructor" / ["constructor"],
      // which may follow the object's closing parenthesis. A call passes true
      // so the helper keeps the object as the receiver.
      // A `new` callee is parenthesized: `new $buninu$constructor(x)(args)`
      // would construct the helper itself.
      const call = parent?.type === "CallExpression" && key === "callee";
      const constructed = parent?.type === "NewExpression" && key === "callee";
      const accessor = source.lastIndexOf(node.computed ? "[" : ".", node.property.start);
      // Acorn excludes the receiver's surrounding parentheses from its range.
      // Keep a comma expression inside ONE helper argument, or its second
      // operand would accidentally become the helper's `call` flag.
      const sequence = node.object.type === "SequenceExpression";
      const opening = `${constructed ? "(" : ""}${CONSTRUCTOR_HELPER}(${sequence ? "(" : ""}`;
      inserts.push({ at: node.object.start, text: opening, end: null });
      // The closing comment keeps what was removed, for restoreSourceText.
      const kind = call ? "c" : constructed ? "n" : "p";
      // Text between the object and the removed accessor (a closing parenthesis) stays where it is.
      const gap = accessor - node.object.end;
      const removed = encodeURIComponent(source.slice(accessor, node.end));
      const closing = `${sequence ? ")" : ""}${call ? ", true" : ""}/*$buninu$ctor:${kind}:${gap}:${removed}${sequence ? ":s" : ""}*/)${constructed ? ")" : ""}`;
      inserts.push({ at: node.object.end, text: closing, end: null });
      inserts.push({ at: accessor, text: "", end: node.end });
      if (simple) {
        if (!node.computed && node.start === node.object.start && node.property.start === accessor + 1 &&
            gap === 0 && !sequence && source.slice(accessor, node.end) === ".constructor" &&
            /[A-Za-z_$]/.test(source[node.start]) && !indirectNewOperand && !unsafeConstructorPosition(parent)) {
          simple.push({node, start:node.start, inputEnd:node.object.end, end:node.end,
            open:opening.length, close:closing.length, call, constructed});
        } else simple = null;
      }
    }
    if (node.type === "ChainExpression") return;
    if (node.type === "NewExpression" && simple) {
      // A direct read is parenthesized by this rewrite. An unparenthesized
      // call inserted into the receiver of a larger callee can instead
      // become the new operand. Follow only that left-hand member spine:
      // computed keys, function bodies, and argument lists are delimited.
      const direct = node.callee.type === "MemberExpression" && isConstructorKey(node.callee);
      visit(node.callee, "callee", node, !direct);
      for (const argument of node.arguments) visit(argument, "arguments", node);
    } else if (indirectNewOperand && node.type === "MemberExpression") {
      visit(node.object, "object", node, true);
      visit(node.property, "property", node);
    } else if (indirectNewOperand && node.type === "TaggedTemplateExpression") {
      visit(node.tag, "tag", node, true);
      visit(node.quasi, "quasi", node);
    } else forEachChild(node, visit);
  };
  visit(program, null, null);
  if (!inserts.length) return { code: source, rewritten: false, program };
  // Apply from the end; at one position the removal goes first so the
  // insertion lands before what follows it.
  inserts.sort((left, right) => right.at - left.at || (left.end === null) - (right.end === null));
  const code = applyEdits(source, inserts.map(({ at, text, end }) => ({ start: at, end: end ?? at, text })));
  return { code, rewritten: true, program: simple && rebaseConstructorProgram(program, simple, trace) };
}

// Assignment patterns can contain a nested member target whose immediate
// parent does not tell isWrite() whether it is a read. Let the parser validate
// every candidate in such a position. Unusual lexical contexts also keep the
// ordinary reparse.
function unsafeConstructorPosition(parent) {
  return !parent || parent.type === "Property" || parent.type.endsWith("Pattern") || parent.type === "RestElement";
}

/**
 * Rebase the shared AST when the only changes replace disjoint
 * identifier-led dotted reads with explicit calls. Everything outside the
 * original member and its receiver retains its syntax and lexical scope.
 */
function rebaseConstructorProgram(program, replacements, trace = null) {
  replacements.sort((left, right) => left.start - right.start);
  let delta = 0, end = -1;
  for (const replacement of replacements) {
    if (replacement.start < end) return null;
    replacement.delta = delta;
    delta += replacement.open + replacement.close - (replacement.end - replacement.inputEnd);
    end = replacement.end;
  }
  if (trace) trace.constructorSpans = replacements.flatMap(replacement => [
    {at:replacement.start + replacement.delta + replacement.open, delta:replacement.delta + replacement.open},
    {at:replacement.inputEnd + replacement.delta + replacement.open + replacement.close,
      delta:replacement.delta + replacement.open + replacement.close - (replacement.end - replacement.inputEnd)},
  ]);
  let cursor = 0;
  const shiftAt = (offset, start) => {
    let low = cursor, high = replacements.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (replacements[middle].end <= offset) low = middle + 1;
      else high = middle;
    }
    const replacement = replacements[low];
    if (!replacement) return delta;
    return replacement.delta + (offset > replacement.start ||
      offset === replacement.start && start ? replacement.open : 0);
  };
  const visit = node => {
    const {start, end} = node;
    while (cursor < replacements.length && replacements[cursor].end <= start) cursor++;
    while (cursor > 0 && replacements[cursor - 1].end > start) cursor--;
    const replacement = replacements[cursor];
    if (!replacement) {
      node.start += delta;
      node.end += delta;
    } else {
      if (replacement.node === node) {
        const object = node.object;
        const prefix = replacement.start + replacement.delta + Number(replacement.constructed);
        const suffix = replacement.inputEnd + replacement.delta + replacement.open;
        node.type = "CallExpression";
        node.start = prefix;
        node.end = suffix + replacement.close - Number(replacement.constructed);
        node.callee = {type:"Identifier", name:CONSTRUCTOR_HELPER, start:prefix, end:prefix + CONSTRUCTOR_HELPER.length};
        node.arguments = replacement.call
          ? [object, {type:"Literal", value:true, raw:"true", start:suffix + 2, end:suffix + 6}]
          : [object];
        node.optional = false;
        delete node.object;
        delete node.property;
        delete node.computed;
        visit(object);
        return;
      }
      node.start += replacement.delta + (start > replacement.start ||
        start === replacement.start && end <= replacement.inputEnd ? replacement.open : 0);
      node.end += end < replacement.end
        ? replacement.delta + (end > replacement.start ? replacement.open : 0)
        : shiftAt(end, false);
    }
    forEachChild(node, visit);
  };
  visit(program);
  const semicolons = insertedSemicolons.get(program);
  if (semicolons?.length) {
    cursor = 0;
    insertedSemicolons.set(program, semicolons.map(position => position + shiftAt(position, false)));
  }
  return program;
}

/** Separates the tokens of `-->` and `<!--` in code (see escapeSesHtmlComments). */
const HTML_COMMENT_MARK = "/*$buninu$h*/";
// An escaped IdentifierName still denotes the property "import", but SES's
// conservative import-expression regexp cannot mistake it for import().
const IMPORT_NAME_REWRITE = "\\u0069mport/*$buninu$import*/";

// A method named import followed by "(" survives classic declaration hoisting,
// so the final SES escape pass would escape every raw import IdentifierName.
// Fold those edits into the ranges already being copied, including hoisted
// bodies. Other triggers (e.g. a string or an actual ImportExpression) still
// take the ordinary escape path. HTML markers require token boundaries.
function classicImportEdits(source, program, escapeForSes) {
  const sourceImports = [];
  const escapeNames = escapeForSes && /\bimport\s*\(/.test(source) && !source.includes("<!--") && !source.includes("-->");
  if (!escapeNames && !/\bimport\s*(?:\.|\/[/*])/.test(source)) return [];
  const methodName = /import\s*\(/y;
  const edits = [];
  let hasMethod = false;
  // Both edits and the triggering method require the literal spelling. Skip
  // AST subtrees containing no candidate, leaving token classification to
  // the parser. Shared/overlapping AST ranges may be visited out of order.
  let searchStart = -1, nextImport = -1;
  const visit = node => {
    if (node.start < searchStart || node.start > nextImport) {
      searchStart = node.start;
      const at = source.indexOf("import", searchStart);
      nextImport = at === -1 ? source.length : at;
    }
    if (nextImport + 6 > node.end) return;
    if (node.type === "ImportExpression" && node.phase === "source")
      sourceImports.push({start:node.start,end:node.sourceEnd,text:"__importSource__"});
    if (node.type === "MetaProperty") return;
    if (node.type === "Identifier" && node.name === "import" && source.slice(node.start, node.end) === "import") {
      edits.push({ start: node.start, end: node.end, text: IMPORT_NAME_REWRITE });
    }
    if (!hasMethod && (node.type === "MethodDefinition" || (node.type === "Property" && node.method))
        && !node.computed && node.key.name === "import") {
      methodName.lastIndex = node.key.start;
      hasMethod = methodName.test(source);
    }
    forEachChild(node, visit);
  };
  visit(program);
  return escapeNames && hasMethod ? edits.concat(sourceImports) : sourceImports;
}

export function needsSesSourceEscape(source, hasHtmlMarkers = source.includes("<!--") || source.includes("-->")) {
  return hasHtmlMarkers || /\bimport\s*(?:\(|\/[/*])/.test(source);
}

/**
 * SES rejects HTML comment delimiters anywhere in source, including inside
 * strings and regular expressions where browsers treat them as ordinary
 * data. Escape only those lexical values; their evaluated value is unchanged.
 * Also protect property/method names named `import`: SES otherwise renames
 * `static import()` and `object. import()` to `__import__`. Acorn distinguishes
 * these IdentifierNames from actual ImportExpressions, which keep the existing
 * dynamic-import routing through the page module loader.
 */
export function escapeSesHtmlComments(source, sourceType = "script") {
  const hasHtmlMarkers = source.includes("<!--") || source.includes("-->");
  if (!needsSesSourceEscape(source, hasHtmlMarkers)) return source;
  let program;
  // Only HTML delimiters need adjacent tokens. An import name needs just the AST.
  const edits = [];
  let previousToken;
  const onToken = hasHtmlMarkers ? (next) => {
    const token = previousToken;
    previousToken = next;
    if (!token || token.end !== next.start) return;
    // In code, x-->y and a<!--b are adjacent operators. Split them
    // with a comment without altering the tokens themselves.
    const text = source.slice(token.start, token.end);
    if ((text === "--" && source[next.start] === ">") ||
        (text === "!" && source[token.start - 1] === "<" && source.startsWith("--", next.start))) {
      edits.push({ start: token.end, end: token.end, text: HTML_COMMENT_MARK });
    }
  } : null;
  try {
    program = Parser.parse(source, { ecmaVersion: "latest", sourceType, allowHashBang: true, onToken });
  } catch {
    return source;
  }
  const taggedParts = new WeakSet();
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    // `import.meta` is grammar, not an IdentifierName: escaping its keyword
    // would make a valid module fail to parse (and new.target needs no edit).
    if (node.type === "MetaProperty") return;
    if (node.type === "Identifier" && node.name === "import"
      && source.slice(node.start, node.end) === "import") {
      edits.push({ start: node.start, end: node.end, text: IMPORT_NAME_REWRITE });
      return;
    }
    if (node.type === "TaggedTemplateExpression") {
      for (const part of node.quasi.quasis) taggedParts.add(part);
    }
    const stringData = node.type === "Literal" && typeof node.value === "string"
      || node.type === "TemplateElement" && !taggedParts.has(node);
    if (stringData || hasHtmlMarkers && (node.type === "TemplateElement" || node.regex)) {
      const text = source.slice(node.start, node.end);
      let escaped = hasHtmlMarkers ? text.replaceAll("<!--", "<\\x21--").replaceAll("-->", "-\\x2d>") : text;
      // SES scans the whole source for import expressions, including string data.
      if (stringData && escaped.includes("import"))
        escaped = escaped.replace(/\bimport(?=\s*(?:\(|\/[/*]))/g, "impor\\x74");
      if (escaped !== text) edits.push({ start: node.start, end: node.end, text: escaped });
      return;
    }
    forEachChild(node, (child) => visit(child));
  };
  visit(program);
  edits.sort((left, right) => right.start - left.start);
  const code = applyEdits(source, edits);
  return code;
}

function isConstructorKey(node) {
  return node.computed
    ? node.property.type === "Literal" && node.property.value === "constructor"
    : node.property.type === "Identifier" && node.property.name === "constructor";
}

function isWrite(parent, key) {
  if (!parent) return false;
  if ((parent.type === "AssignmentExpression" || parent.type === "AssignmentPattern") && key === "left") return true;
  if (parent.type === "UpdateExpression") return true;
  if (parent.type === "UnaryExpression" && parent.operator === "delete") return true;
  return (parent.type === "ForInStatement" || parent.type === "ForOfStatement") && key === "left";
}

/** The global a direct eval calls instead (see rewriteDirectEval). */
export const DIRECT_EVAL_HELPER = "$buninu$eval";
export const DIRECT_EVAL_TARGET = "$buninu$evalTarget";
export const DIRECT_EVAL_REFERENCE = "$buninu$evalReference";
export const DIRECT_EVAL_WITH = "$buninu$evalWith";
export const DIRECT_EVAL_WITH_LOCALS = "$buninu$evalWithLocals";
export const DIRECT_EVAL_PARENT_SCOPE = "$buninu$evalParentScope";
export const MAKE_WITH_EVAL = "$buninu$withEval";
export const RESOLVE_WITH_EVAL = "$buninu$resolveWithEval";
export const DIRECT_EVAL_ENV = "$buninu$evalEnv";
export const DIRECT_EVAL_ARGUMENTS = "$buninu$evalArguments";
export const DIRECT_EVAL_LEXICAL = "$buninu$evalLexical";
export const DIRECT_EVAL_LOCALS = "$buninu$evalLocals";
export const MAKE_EVAL_ENV = "$buninu$makeEvalEnv";
/** The lexical name `this` of the calling code takes inside directly evaluated code. */
export const DIRECT_EVAL_THIS = "$buninu$this";
/** Present (true) in a direct eval's scope when the calling code is strict. */
export const DIRECT_EVAL_STRICT = "$buninu$strict";
/** Returns the scope object of the direct eval being evaluated (see prepareDirectEvalSource). */
export const DIRECT_EVAL_SCOPE_HELPER = "$buninu$evalScope";
/**
 * The direct eval's scope object as a constant of the evaluated code (see
 * prepareDirectEvalSource): `x` from the caller becomes `$buninu$s.x`.
 */
export const DIRECT_EVAL_SCOPE = "$buninu$s";
/** Marks a shorthand property `{x}` rewritten to `x: $buninu$s.x`, for restoreSourceText. */
const SHORTHAND_MARK = "/*$buninu$sh*/";
/** The page global, bound once per evaluated script (see globalReferenceEdits). */
export const GLOBAL_BINDING = "$buninu$g";
/** Throws the ReferenceError an undeclared global read throws. */
export const REFERENCE_HELPER = "$buninu$ref";
const GLOBAL_SHORTHAND_MARK = "/*$buninu$gsh*/";
/**
 * REFERENCE_HELPER's function on `global`: the value of a global whose read
 * gave null or undefined, or the error reading an undeclared variable
 * throws, with Chromium's message.
 */
export function referenceHelper(global) {
  // Capture the realm intrinsic before page code can replace its global.
  const ReferenceErrorCtor = global.ReferenceError ?? ReferenceError;
  return function (name) {
    if (name in global) return global[name];
    throw new ReferenceErrorCtor(`${name} is not defined`);
  };
}
// One property read; only a nullish value asks REFERENCE_HELPER whether the name exists.
const globalRead = (name) => `(${GLOBAL_BINDING}.${name} ?? ${REFERENCE_HELPER}(${JSON.stringify(name)}))`;

const SCOPE_TYPES = new Set(["BlockStatement", "ForStatement", "ForInStatement", "ForOfStatement", "SwitchStatement",
  "CatchClause", "ClassDeclaration", "ClassExpression", "StaticBlock"]);

/**
 * Gives `eval(source)` its direct-eval meaning: the evaluated code sees the
 * caller's local variables.
 *
 * SES evaluates page code through its own evaluator, so a call `eval(x)`
 * made by page code is an indirect eval: `eval("n + 1")` inside a function
 * cannot see the function's `n`. Real code relies on this (template
 * engines, minifier output, integrity checks that evaluate
 * "0,function(){f(t)}" against their own locals). Each direct call site
 * becomes a call of DIRECT_EVAL_HELPER with an object of accessors for every
 * name in scope there; the helper evaluates the source with those accessors
 * as lexical bindings, so reads and assignments reach the caller's variables:
 *
 *   function f(n) { return eval("n + 1"); }
 *     ->  function f(n) { return $buninu$eval({ get n() { return n; }, set n($buninu$v) { n = $buninu$v; },
 *                                               …, $buninu$this: () => this }, "n + 1"); }
 *
 * The real %eval% is never handed to page code. Page code runs in strict
 * mode, where direct eval keeps its own `var`s; that is what this gives.
 * `outerNames` are names the source can already see (when it is itself
 * evaluated by the helper), so nested evals see them too.
 *
 * @param {string} source
 * @param {"script" | "module"} sourceType
 * @param {string[]} [outerNames]
 * @returns {{ code: string, rewritten: boolean }}
 */
export function rewriteDirectEval(source, sourceType = "script", outerNames = [], outerStrict = false, dynamicWith = false) {
  if (!dynamicWith && !/eval|\\u/.test(source)) return { code: source, rewritten: false, program: null };
  let program;
  // Parsed as the later rewrites parse, so they can reuse the AST; a
  // function body (with a top-level return) is parsed again as such.
  let reusable = true;
  try {
    program = parseSource(source, sourceType);
  } catch {
    try {
      program = Parser.parse(source, { ecmaVersion: "latest", sourceType, allowHashBang: true, allowReturnOutsideFunction: true });
      reusable = false;
    } catch {
      return { code: source, rewritten: false, program: null };
    }
  }
  if (!dynamicWith && !hasDirectEvalCall(source, program)) return { code: source, rewritten: false, program: reusable ? program : null };
  const edits = [];
  // Each scope: { names: Set<string>, ordinaryFunction: boolean, strict: boolean }.
  const scopes = [{ names: new Set(outerNames), ordinaryFunction: false, strict: outerStrict || sourceType === "module" }];
  const environments = new Map();
  let environmentCollision = false;
  const calls = new Map();
  const withRecords=[];
  const evalWith=()=>{
    for(let i=scopes.length-1;i>=0;i--){
      if(scopes[i].names.has('eval'))return null;
      if(scopes[i].withRecord)return scopes[i].withRecord;
    }
    return null;
  };
  const nearestWith=()=>scopes.findLast(scope=>scope.withRecord)?.withRecord;
  const useWith=record=>{for(;record;record=record.parentContext)record.used=true;};

  const visit = (node, key, parent) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === 'Identifier' && node.name.startsWith('$buninu$ev')) environmentCollision = true;
    if(node.type==='WithStatement'){
      visit(node.object,'object',node);
      const record={node,name:`$buninu$w${withRecords.length}`,parent:evalWith(),parentContext:nearestWith(),outer:scopes.slice()};
      withRecords.push(record);
      if(dynamicWith)useWith(record);
      const enclosing=scopes[scopes.length-1];
      scopes.push({names:new Set(),withRecord:record,ordinaryFunction:enclosing.ordinaryFunction,strict:enclosing.strict});
      visit(node.body,'body',node);scopes.pop();return;
    }
    const isFunction = FUNCTION_TYPES.has(node.type);
    const isScope = isFunction || node.type === "Program" || (SCOPE_TYPES.has(node.type)
      // A function body block shares the function's scope.
      && !(node.type === "BlockStatement" && parent && FUNCTION_TYPES.has(parent.type)));
    if (isScope) {
      const names = new Set();
      if (isFunction) {
        for (const param of node.params) for (const name of boundNames(param)) names.add(name);
        if (node.type === "FunctionExpression" && node.id) names.add(node.id.name);
        if (node.type !== 'ArrowFunctionExpression') names.add('arguments');
        if (node.body.type === "BlockStatement") collectDeclarations(node.body.body, names, true);
      } else if (node.type === "Program") {
        collectDeclarations(node.body, names, true);
      } else if (node.type === "CatchClause") {
        for (const name of boundNames(node.param)) names.add(name);
      } else if (node.type === "ClassExpression" && node.id) {
        names.add(node.id.name);
      } else if (node.type === "BlockStatement" || node.type === "StaticBlock") {
        collectDeclarations(node.body, names, false);
      } else if (node.type === "SwitchStatement") {
        collectDeclarations(node.cases.flatMap((switchCase) => switchCase.consequent), names, false);
      } else if (/^For/.test(node.type)) {
        const init = node.type === "ForStatement" ? node.init : node.left;
        if (init?.type === "VariableDeclaration" && init.kind !== "var") {
          for (const declarator of init.declarations) for (const name of boundNames(declarator.id)) names.add(name);
        }
      }
      const enclosing = scopes[scopes.length - 1];
      const strict = enclosing.strict || node.type === "ClassDeclaration" || node.type === "ClassExpression"
        || (node.type === "Program" && hasUseStrict(node)) || (isFunction && hasUseStrict(node.body));
      const lexical = new Set();
      if (isFunction || node.type === 'Program') {
        for (const statement of (isFunction ? node.body.type === 'BlockStatement' ? node.body.body : [] : node.body)) {
          if (statement.type === 'VariableDeclaration' && statement.kind !== 'var')
            for (const declaration of statement.declarations) for (const name of boundNames(declaration.id)) lexical.add(name);
          else if (statement.type === 'ClassDeclaration' && statement.id) lexical.add(statement.id.name);
        }
      } else if (!(node.type === 'CatchClause' && node.param?.type === 'Identifier')) {
        for (const name of names) lexical.add(name);
      }
      scopes.push({ node, names, lexical, variableScope: isFunction || node.type === 'Program', functionNode: isFunction ? node : null,
        ordinaryFunction: isFunction && node.type !== "ArrowFunctionExpression" ? true : enclosing.ordinaryFunction, strict });
    }
    if (node.type === "CallExpression" && !node.optional && node.callee.type === "Identifier"
      && node.callee.name === "eval") {
      const names = new Set();
      for (const scope of scopes) for (const name of scope.names) names.add(name);
      names.delete(DIRECT_EVAL_THIS);
      names.delete(DIRECT_EVAL_STRICT);
      names.delete(DIRECT_EVAL_TARGET);
      names.delete(DIRECT_EVAL_REFERENCE);
      const accessors = [...names].filter(name => name !== 'arguments' && !name.startsWith('$buninu$')).map((name) =>
        `get ${name}() { return ${name}; }, set ${name}($buninu$v) { ${name} = $buninu$v; }`);
      if (scopes[scopes.length - 1].ordinaryFunction || names.has("arguments")) {
        // Arrow accessors capture the caller's binding. An ordinary getter
        // would read its own arguments object, and a value snapshot loses writes.
        accessors.push(`${DIRECT_EVAL_ARGUMENTS}: {get: () => arguments${scopes[scopes.length - 1].strict ? '' : ', set: $buninu$v => arguments = $buninu$v'}}`);
      }
      if (scopes[scopes.length - 1].strict) accessors.push(`${DIRECT_EVAL_STRICT}: true`);
      else {
        const boundary = scopes.findLastIndex(scope => scope.variableScope);
        const lexical = new Set(scopes.slice(boundary).flatMap(scope => [...scope.lexical ?? []]));
        if (lexical.size) accessors.push(`${DIRECT_EVAL_LEXICAL}: ${JSON.stringify([...lexical])}`);
        const caller = scopes.findLast(scope => scope.functionNode)?.functionNode;
        if (caller?.body.type === "BlockStatement") {
          let environment = environments.get(caller);
          const callerIndex = scopes.findLastIndex(scope => scope.functionNode === caller);
          if (!environment) {
            const outer = new Map();
            for (const scope of scopes.slice(0,callerIndex)) for (const name of scope.names) outer.set(name,scope.node);
            environments.set(caller, environment = { node: caller, name: `$buninu$ev${environments.size}`, outer });
          }
          const locals = new Set(scopes.slice(callerIndex).flatMap(scope => [...scope.names]));
          accessors.push(`${DIRECT_EVAL_LOCALS}: ${JSON.stringify([...locals])}`);
          for (let index=0;index<accessors.length;index++) {
            const name = /^get ([^()]+)\(\)/.exec(accessors[index])?.[1];
            if (name && environment.outer.has(name) && !locals.has(name))
              accessors[index] = `get ${name}() { return ${environment.name}.${name}; }, set ${name}($buninu$v) { ${environment.name}.${name} = $buninu$v; }`;
          }
          accessors.push(`${DIRECT_EVAL_ENV}: ${environment.name}`);
        }
      }
      let open = node.callee.end;
      if (source[open] !== '(') {
        // Parenthesized callees and comments may contain other parentheses.
        const tokens = Parser.tokenizer(source.slice(open, node.end), {ecmaVersion: 'latest'});
        let token;
        do { token = tokens.getToken(); } while (token.type.label !== '(');
        open += token.start;
      }
      const withRecord=evalWith();if(withRecord)useWith(withRecord);
      const context=nearestWith();if(context)useWith(context);
      if(context||dynamicWith){
        const start=context?scopes.findLastIndex(scope=>scope.withRecord===context)+1:1;
        const locals=[...new Set(scopes.slice(start).flatMap(scope=>[...scope.names]))].filter(name=>!name.startsWith('$buninu$'));
        accessors.push(`${DIRECT_EVAL_WITH_LOCALS}:${JSON.stringify(locals)}`);
        if(context)accessors.push(`${DIRECT_EVAL_WITH}:${context.name}`);
        if(dynamicWith)accessors.push(`${DIRECT_EVAL_PARENT_SCOPE}:${DIRECT_EVAL_SCOPE}`);
      }
      // Keep this last: source restoration recognizes the end of the scope.
      accessors.push(`${DIRECT_EVAL_THIS}: () => this`);
      const parentReference=dynamicWith&&!scopes.slice(1).some(scope=>scope.names.has('eval'));
      calls.set(node.callee, {node, open, accessors, withRecord, parentReference, target: source.slice(node.callee.start, node.callee.end)});
    }
    forEachChild(node, visit);
    if (isScope) scopes.pop();
  };
  visit(program, null, null);
  let lexicalReads = null;
  if (environments.size) {
    const envs = [...environments.values()];
    // A with object or an author identifier (including Unicode escapes)
    // could intercept a generated name. Retain ordinary adaptation there.
    if (!environmentCollision && !withRecords.length && !dynamicWith) lexicalReads = new Map();
    const environmentAt = node => envs.filter(env => node.start > env.node.body.start && node.end < env.node.body.end)
      .sort((a,b) => b.node.start - a.node.start)[0];
    for (const env of envs) {
      const parent = environmentAt(env.node);
      // The environment already falls through to its parent. Forwarding
      // accessors would add another proxy read and turn deletable parent
      // eval declarations into non-deletable lexical bindings here.
      const outer = [...env.outer]
        .filter(([,owner]) => !parent || (owner && owner.start >= parent.node.start && owner.end <= parent.node.end))
        .map(([name]) => `[${JSON.stringify(name)}]:{get:()=>${name},set:$buninu$v=>${name}=$buninu$v}`)
        .join(',');
      let guard = false;
      if (lexicalReads) {
        // Only a function-local binding outside the first eval environment
        // is safe to read directly. A parent eval could shadow it later.
        // Invalidate every closure in this invocation on its first binding.
        const reads = new Map();
        for (const [name, owner] of env.outer) {
          const direct = !parent && owner && FUNCTION_TYPES.has(owner.type) && name !== 'arguments' && name !== 'eval';
          reads.set(name, direct);
          if (direct) guard = true;
        }
        lexicalReads.set(env.name, reads);
      }
      const flag = guard ? `let ${env.name}bound=false;` : '';
      const invalidate = guard ? `,()=>{${env.name}bound=true}` : '';
      edits.push({start:env.node.body.start+1,end:env.node.body.start+1,
        text:`/*$buninu$env*/${flag}const ${env.name}=${MAKE_EVAL_ENV}(${parent?.name ?? "null"},{${outer}}${invalidate});/*$buninu$endenv*/`});
    }
    const property = (name,node) => `${environmentAt(node).name}.${name}`;
    const dynamic = dynamicWith?[]:referenceEdits(program, {
      isOuter:(name,node) => !name.startsWith('$buninu$') && Boolean(environmentAt(node)),
      allowBound:(_name,node,owner) => {
        const env=environmentAt(node);
        return Boolean(env && owner && (owner.start < env.node.start || owner.end > env.node.end));
      },
      read:property, write:property,
      callRead:(name,node)=>`(0, ${property(name,node)}/*$buninu$ecall*/)`,
      typeofRead:(name,node)=>`(${JSON.stringify(name)} in ${environmentAt(node).name} ? ${property(name,node)} : undefined)`,
      shorthand:(name,node)=>`${name}: ${property(name,node)}/*$buninu$esh*/`,
      withBodies:false, programScope:true,
    });
    for (const {node,text} of dynamic) {
      // Resolve direct-eval callees through the same dynamic environment as
      // ordinary reads, but capture their value before evaluating arguments.
      const call = calls.get(node);
      if (call) call.target = property(node.name,node);
      else edits.push({start:node.start,end:node.end,text});
    }
  }
  for(const record of withRecords){
    if(!record.used)continue;
    const {node,name}=record;
    let fallback='eval';
    const caller=record.outer.findLast(scope=>scope.functionNode)?.functionNode;
    const environment=caller&&environments.get(caller);
    const boundary=record.outer.findLastIndex(scope=>scope.functionNode===caller);
    if(environment&&!record.outer.slice(boundary).some(scope=>scope.names.has('eval')))fallback=environment.name+'.eval';
    const parentReference=dynamicWith&&!record.outer.slice(1).some(scope=>scope.names.has('eval'));
    const reference=record.parent?`${RESOLVE_WITH_EVAL}(${record.parent.name}${environment?','+environment.name:''})`:parentReference?`${DIRECT_EVAL_SCOPE}.$buninu$evalResolve("eval",null,false,${environment?.name??'null'}).evaluation`:`{value:${fallback},receiver:undefined}`;
    const start=record.parentContext?record.outer.findLastIndex(scope=>scope.withRecord===record.parentContext)+1:dynamicWith?1:0;
    const bindingNames=new Set(record.outer.slice(start).flatMap(scope=>[...scope.names]));
    const locals=new Set(record.outer.slice(boundary).flatMap(scope=>[...scope.names]));
    const bindings=[...bindingNames].filter(name=>!name.startsWith('$buninu$')).map(name=>{
      const value=environment&&environment.outer.has(name)&&!locals.has(name)?environment.name+'.'+name:name;
      return `[${JSON.stringify(name)}]:{get:()=>${value},set:$buninu$v=>${value}=$buninu$v}`;
    }).join(',');
    const prefix=encodeURIComponent(source.slice(node.start,node.object.start)).replaceAll('*','%2A');
    const tail=encodeURIComponent(source.slice(node.object.end,node.body.start)).replaceAll('*','%2A');
    // A fresh lexical record per execution also survives in closures created
    // inside the with body; repeated loop iterations must not share it.
    edits.push({start:node.start,end:node.object.start,text:`/*$buninu$withBegin:${prefix}*/{const ${name}=${MAKE_WITH_EVAL}(/*$buninu$withObject*/`});
    edits.push({start:node.object.end,end:node.body.start,text:`/*$buninu$withTail:${tail}*/,()=>(${reference}),${environment?.name??'null'},{${bindings}},${record.parentContext?.name??'null'},${dynamicWith?DIRECT_EVAL_SCOPE:'null'});with(${name}.object)/*$buninu$withBody*/`});
    edits.push({start:node.end,end:node.end,text:'/*$buninu$withEnd*/}'});
  }
  for (const {node,open,accessors,target,withRecord,parentReference} of calls.values()) {
    const original = encodeURIComponent(source.slice(node.start,open+1)).replaceAll('*','%2A');
    const environment=accessors.find(entry=>entry.startsWith(DIRECT_EVAL_ENV+': '))?.slice(DIRECT_EVAL_ENV.length+2);
    const reference=withRecord?`${DIRECT_EVAL_REFERENCE}: ${RESOLVE_WITH_EVAL}(${withRecord.name}${environment?','+environment:''})`:parentReference?`${DIRECT_EVAL_REFERENCE}:${DIRECT_EVAL_SCOPE}.$buninu$evalResolve("eval",null,false,${environment??'null'}).evaluation`:`${DIRECT_EVAL_TARGET}: ${target}`;
    edits.push({start:node.start,end:open+1,
      text:`${DIRECT_EVAL_HELPER}({ ${reference}, ${accessors.join(', ')} }/*$buninu$eval:${original}*/${node.arguments.length ? ', ' : ''}`});
  }
  if (!edits.length) return { code: source, rewritten: false, program: reusable ? program : null };
  // From the end; where an insertion and a replacement start at the same
  // place (`eval(eval(x))`), the replacement goes first so the insertion
  // lands before it.
  edits.sort((left, right) => right.start - left.start || right.end - left.end);
  const code = applyEdits(source, edits);
  return { code, rewritten: true, program: null, lexicalReads };
}

/** Whether a program calls `eval(...)` directly anywhere (the scope analysis is only needed then). */
function hasDirectEvalCall(source, program) {
  const spelling = /eval|\\u/g;
  let found = false;
  let searchStart = -1, candidate = -1;
  const visit = node => {
    if (found) return;
    // Even an escaped Identifier can have the decoded name "eval".
    if (node.start < searchStart || node.start > candidate) {
      searchStart = node.start;
      spelling.lastIndex = searchStart;
      candidate = spelling.exec(source)?.index ?? source.length;
    }
    if (candidate >= node.end) return;
    if (node.type === "CallExpression" && !node.optional && node.callee.type === "Identifier" && node.callee.name === "eval") {
      found = true;
      return;
    }
    forEachChild(node, visit);
  };
  visit(program);
  return found;
}

/**
 * Declarations of a statement list: let/const/class (and function
 * declarations, block-scoped in strict code) always; `var` and nested
 * blocks' function declarations too when the list is a function or program
 * body, where `var` is hoisted to.
 */
function collectDeclarations(statements, names, functionBody) {
  const hoistVars = (node) => {
    if (!node || typeof node.type !== "string" || FUNCTION_TYPES.has(node.type)
      || node.type === "ClassDeclaration" || node.type === "ClassExpression") return;
    // An initializer or expression can only contain declarations inside a
    // nested function or class. Their vars belong to that other scope.
    if (node.type === "VariableDeclaration") {
      if (node.kind === "var")
        for (const declarator of node.declarations) for (const name of boundNames(declarator.id)) names.add(name);
      return;
    }
    if (node.type === "ExpressionStatement" || node.type === "ReturnStatement" || node.type === "ThrowStatement") return;
    forEachChild(node, (child) => hoistVars(child));
  };
  for (const statement of statements) {
    const declaration = statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
      ? statement.declaration : statement;
    if (!declaration) continue;
    if (declaration.type === "VariableDeclaration" && declaration.kind !== "var") {
      for (const declarator of declaration.declarations) for (const name of boundNames(declarator.id)) names.add(name);
    } else if ((declaration.type === "FunctionDeclaration" || declaration.type === "ClassDeclaration") && declaration.id) {
      names.add(declaration.id.name);
    } else if (statement.type === "ImportDeclaration") {
      for (const specifier of statement.specifiers) names.add(specifier.local.name);
    }
    if (functionBody) hoistVars(statement);
  }
}

// Block function aliases are suppressed where a var declaration would
// conflict with a lexical binding. Share the check with sloppy direct eval.
function blockLexicals(node,lexical) {
  let statements = node.type === 'Program' || node.type === 'BlockStatement' ? node.body
    : node.type === 'SwitchStatement' ? node.cases.flatMap(item=>item.consequent) : [];
  if (node.type === 'ForStatement') statements = [node.init];
  if (node.type === 'ForInStatement' || node.type === 'ForOfStatement') statements = [node.left];
  if (lexical && !statements.length && node.type !== 'CatchClause') return lexical;
  const next = new Set(lexical);
  for (const statement of statements) {
    if (statement?.type === 'VariableDeclaration' && statement.kind !== 'var')
      for (const declaration of statement.declarations) for (const name of boundNames(declaration.id)) next.add(name);
    else if (statement?.type === 'ClassDeclaration' && statement.id) next.add(statement.id.name);
  }
  if (node.type === 'CatchClause') for (const name of boundNames(node.param)) next.add(name);
  return next;
}

// Turn sloppy eval var/function declarations into writes to caller bindings.
// Lexical declarations remain local to this evaluation; strict eval is untouched.
export function evalDeclarations(source, strict = false, blocked = []) {
  let program;
  try { program = parseSource(source, "script"); } catch { return {source,names:[]}; }
  if (strict || hasUseStrict(program)) return {source,names:[]};
  const names = new Set(), edits = [], hoisted = [];
  const forbidden = new Set();
  for (let index=0;index<blocked.length;index++) forbidden.add(blocked[index]);
  const visit = (node, parent, lexical = forbidden) => {
    if (FUNCTION_TYPES.has(node.type)) {
      if (node.type === 'FunctionDeclaration' && parent === program) {
        names.add(node.id.name);
        hoisted.push(`var $buninu$evalCompletion=(${node.id.name}=(${source.slice(node.start,node.end)}));`);
        edits.push({start:node.start,end:node.end,text:''});
      } else if (node.type === 'FunctionDeclaration' && !node.async && !node.generator && !lexical.has(node.id.name)) {
        // Annex B creates a caller var binding, but copies the block's
        // function value only when its declaration statement is reached.
        const name = node.id.name;
        names.add(name);
        const copy = `var $buninu$evalCompletion=(${DIRECT_EVAL_SCOPE}.${name}=${name});`;
        if (parent.type === 'BlockStatement' || parent.type === 'SwitchCase')
          edits.push({start:node.end,end:node.end,text:copy});
        else edits.push({start:node.start,end:node.end,text:`{${source.slice(node.start,node.end)}${copy}}`});
      }
      return;
    }
    // Only statements can introduce caller bindings. Functions inside
    // expressions and class static blocks have their own variable scope.
    switch (node.type) {
      case 'Program': case 'BlockStatement': case 'VariableDeclaration':
      case 'IfStatement': case 'LabeledStatement': case 'WithStatement':
      case 'SwitchStatement': case 'SwitchCase': case 'TryStatement': case 'CatchClause':
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement':
      case 'WhileStatement': case 'DoWhileStatement': break;
      default: return;
    }
    const next = blockLexicals(node,lexical);
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const item of node.declarations) for (const name of boundNames(item.id)) names.add(name);
      const slice = node => source.slice(node.start,node.end);
      let text;
      if ((parent.type === 'ForInStatement' || parent.type === 'ForOfStatement') && parent.left === node)
        text = slice(node.declarations[0].id);
      else {
        text = node.declarations.filter(item=>item.init).map(item => `(${slice(item.id)}=${slice(item.init)})`).join(',');
        // Declaration statements have an empty completion. An assignment
        // expression would incorrectly replace the preceding eval result.
        if (!(parent.type === 'ForStatement' && parent.init === node))
          text = text ? `var $buninu$evalCompletion=(${text});` : ';';
      }
      edits.push({start:node.start,end:node.end,text});
      return;
    }
    forEachChild(node,child=>visit(child,node,next));
  };
  visit(program,null);
  edits.sort((a,b)=>b.start-a.start);
  return {source:hoisted.join('')+applyEdits(source,edits),names:[...names]};
}

/**
 * Directly evaluated source: `this` outside its own ordinary functions is
 * the caller's (DIRECT_EVAL_THIS); in sloppy-mode code an ordinary
 * function's `this` gets THIS_REWRITE as in classic scripts; and nested
 * direct evals see `outerNames`.
 *
 * @param {string} source
 * @param {string[]} outerNames
 * @param {boolean} strict whether the calling code is strict
 * @returns {{ code: string, parsed: boolean, strict: boolean }}
 */
export function prepareDirectEvalSource(source, outerNames, strict = false, dynamicWith = false, documentScope = false) {
  const {code, program: parsed} = rewriteDirectEval(source, "script", outerNames, strict, dynamicWith);
  let program;
  try {
    program = parsed ?? Parser.parse(code, { ecmaVersion: "latest", sourceType: "script", allowHashBang: true });
  } catch {
    return { code, parsed: false, strict };
  }
  const codeStrict = strict || hasUseStrict(program);
  const edits = [];
  // Only dynamic with references need strictness recorded per AST node.
  const strictness = dynamicWith ? new WeakMap() : null;
  let privateScope = !dynamicWith;
  const walk = (node, inFunction, functionStrict, referenceStrict=functionStrict) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === 'WithStatement' || node.id?.name === DIRECT_EVAL_SCOPE
      || node.type === 'Identifier' && node.name === DIRECT_EVAL_SCOPE)
      privateScope = false;
    strictness?.set(node,referenceStrict);
    if (node.type === "ThisExpression") {
      if (!inFunction) edits.push({ node, text: `${DIRECT_EVAL_SCOPE}.${DIRECT_EVAL_THIS}()` });
      else if (!functionStrict) edits.push({ node, text: THIS_REWRITE });
      return;
    }
    if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression") {
      const own = referenceStrict || hasUseStrict(node.body);
      for (const param of node.params) walk(param, true, own);
      walk(node.body, true, own);
      return;
    }
    if(node.type==='ArrowFunctionExpression'){
      const own=referenceStrict||hasUseStrict(node.body);
      // A strict arrow still captures the enclosing ordinary function's this.
      for(const param of node.params)walk(param,inFunction,functionStrict,own);
      walk(node.body,inFunction,functionStrict,own);
      return;
    }
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      walk(node.superClass, inFunction, functionStrict,referenceStrict);
      // Class code is strict; its methods have their own `this`.
      walk(node.body, true, true);
      return;
    }
    forEachChild(node, (child) => walk(child, inFunction, functionStrict,referenceStrict));
  };
  walk(program, false, codeStrict);
  const outer = new Set(outerNames);
  edits.push(...(dynamicWith?withReferenceEdits(code,program,strictness):outerReferenceEdits(program, outer)));
  // Globals the evaluated code reads (the handlers a bytecode interpreter
  // evals call its global functions) go through GLOBAL_BINDING, as in classic
  // scripts. Its own top-level declarations stay its variables.
  const globalEdits = dynamicWith || !codeStrict && hasBlockFunctionOutsideFunctions(program) ? []
    : globalReferenceEdits(code, program, { exclude: outer, programScope: true, strict: codeStrict, documentScope });
  edits.push(...globalEdits);
  edits.sort((left, right) => right.node.start - left.node.start);
  const result = applyEdits(code, edits.map(({ node, text }) => ({ start: node.start, end: node.end, text })));
  // The caller's scope object and the global object as constants of the
  // evaluated program, so its functions reach them as closure variables.
  const prologue = `const ${DIRECT_EVAL_SCOPE} = ${DIRECT_EVAL_SCOPE_HELPER}();${globalEdits.length ? ` ${globalBinding(documentScope)}` : ""} `;
  // Only the generated scope object is known to be an object here. Values
  // obtained from its accessors still need normal document member handling.
  const lexicalReads = privateScope && outer.size ? new Map([[DIRECT_EVAL_SCOPE, outer]]) : null;
  return { code: prologue + result, parsed: true, strict: codeStrict, lexicalReads };
}

function withReferenceEdits(source,program,strictness){
  const environments=[];
  const lexicalFallback=new WeakSet();
  const collect=node=>{
    if(FUNCTION_TYPES.has(node.type)&&node.body.type==='BlockStatement'){
      for(const statement of node.body.body){
        if(statement.type!=='VariableDeclaration')continue;
        for(const declaration of statement.declarations){
          if(declaration.id.type==='Identifier'&&declaration.id.name.startsWith('$buninu$ev')
            &&declaration.init?.type==='CallExpression'&&declaration.init.callee.name===MAKE_EVAL_ENV)
            environments.push({node,name:declaration.id.name,initializer:declaration.init});
        }
      }
    }
    forEachChild(node,collect);
  };
  collect(program);
  const environmentAt=node=>environments.filter(env=>node.start>env.node.body.start&&node.end<env.node.body.end
    &&!(node.start>=env.initializer.start&&node.end<=env.initializer.end))
    .sort((a,b)=>b.node.start-a.node.start)[0];
  const marked=(node,text)=>`/*$buninu$binding:${encodeURIComponent(source.slice(node.start,node.end)).replaceAll('*','%2A')}*/${text}/*$buninu$endbinding*/`;
  const reference=(name,node,within)=>{
    const environment=environmentAt(node)?.name??'null';
    return `${DIRECT_EVAL_SCOPE}.$buninu$evalResolve(${JSON.stringify(name)},${within??'null'},${Boolean(strictness.get(node))},${environment}${lexicalFallback.has(node)?','+environment:''})`;
  };
  const access=kind=>(name,node,within)=>marked(node,'('+reference(name,node,within)+'.'+kind+')');
  return referenceEdits(program,{
    isOuter:name=>!name.startsWith('$buninu$'),read:access('value'),write:access('value'),
    allowBound:(_name,node,owner)=>{
      const env=environmentAt(node),allowed=Boolean(env&&owner&&(owner.start<env.node.start||owner.end>env.node.end));
      if(allowed)lexicalFallback.add(node);return allowed;
    },
    callRead:access('callable'),typeofRead:access('optional'),deleteRead:access('remove'),
    shorthand:(name,node,within)=>marked(node,`${name}: ${reference(name,node,within)}.value`),
    withBodies:true,withContext:node=>node.object.type==='MemberExpression'&&node.object.object.type==='Identifier'
      &&node.object.object.name.startsWith('$buninu$w')?node.object.object.name:null,
  });
}

/**
 * The caller's variables a directly evaluated program uses, as
 * `$buninu$s.x` (DIRECT_EVAL_SCOPE): the scope object's accessors read and
 * write the caller's variables. Resolved through the evaluator's `with`
 * scopes instead, each use is a dynamic lookup; code that defines functions
 * with eval and runs them in a loop (bytecode interpreters do) would run many
 * times slower. Names the evaluated code declares itself shadow the
 * caller's, as do its own top-level declarations.
 */
function outerReferenceEdits(program, outerNames) {
  if (!outerNames.size) return [];
  return referenceEdits(program, {
    isOuter: (name) => outerNames.has(name),
    read: (name) => `${DIRECT_EVAL_SCOPE}.${name}`,
    // An identifier call has no receiver. A property call on the scope
    // object would expose that internal object as the callee's `this`.
    callRead: (name) => `(0, ${DIRECT_EVAL_SCOPE}.${name}/*$buninu$call*/)`,
    write: (name) => `${DIRECT_EVAL_SCOPE}.${name}`,
    typeofRead: (name) => `(${JSON.stringify(name)} in ${DIRECT_EVAL_SCOPE} ? ${DIRECT_EVAL_SCOPE}.${name} : undefined)`,
    shorthand: (name) => `${name}: ${DIRECT_EVAL_SCOPE}.${name}${SHORTHAND_MARK}`,
    withBodies: true,
  });
}

/**
 * A classic script's reads of global variables, as reads of GLOBAL_BINDING's
 * properties. The page realm evaluates scripts inside SES's `with` scopes,
 * where every identifier a function does not declare is a dynamic lookup
 * that the engine cannot cache (JavaScriptCore: about 100 ns each, against
 * about 1 ns for a variable); code that calls global functions in a loop,
 * as bytecode interpreters do, runs many times slower than in a browser.
 * GLOBAL_BINDING is a constant the script declares, so functions reach the
 * global object through an ordinary closure variable.
 *
 * Reads keep their semantics: an undeclared name still throws a
 * ReferenceError (REFERENCE_HELPER), `typeof` of one is "undefined", and a
 * call's `this` is undefined as for a global function in a browser. Writes,
 * `delete` and names inside the page's own `with` statements stay
 * identifiers, as do the engine's `$buninu$` helpers and names written with
 * escapes (restoreSourceText reproduces the page's text from the name).
 */
function globalReferenceEdits(source, program, { exclude = null, declared = null, programScope = false, includeBoundaries = true, strict, documentScope = false }) {
  // Keep the ordinary global fast path a simple property read. Consult a
  // null-prototype table first so later scripts can shadow a global even
  // inside previously compiled closures. Avoid a Proxy on every read.
  const scoped = (name, fallback) => documentScope && !declared?.has(name)
    ? `($buninu$l.${name} ? $buninu$l.${name}() : ${fallback})` : fallback;
  const read = name => scoped(name, globalRead(name));
  const edits = referenceEdits(program, {
    isOuter: (name, node) => !name.startsWith("$buninu$") && !exclude?.has(name) && source.slice(node.start, node.end) === name,
    read,
    write: null,
    typeofRead: (name) => scoped(name, `${GLOBAL_BINDING}.${name}`),
    shorthand: (name) => `${name}: ${read(name)}${GLOBAL_SHORTHAND_MARK}`,
    withBodies: false,
    sloppyGlobals: !strict,
    programScope,
  });
  if (includeBoundaries && edits.length) for(const node of automaticSemicolonBoundaries(source,program))
    edits.push({node:{start:node.end,end:node.end},text:"/*$buninu$asi*/;"});
  return edits;
}

/** Statement boundaries inserted by the original parser, excluding for-loop headers. */
const ASI_STATEMENTS = new Set(["ExpressionStatement","VariableDeclaration","ReturnStatement","ThrowStatement",
  "BreakStatement","ContinueStatement","DebuggerStatement"]);
function automaticSemicolonBoundaries(source,program) {
  const boundaries=[];
  const positions = insertedSemicolons.get(program);
  if (positions?.length === 0) return boundaries;
  let cursor = 0;
  const visit=(node,_key,parent)=>{
    // Only descendants ending at a parser-reported ASI can need a marker.
    // Siblings usually follow source order, but AST fields can overlap.
    if (positions) {
      while (cursor > 0 && positions[cursor - 1] > node.start) cursor--;
      while (cursor < positions.length && positions[cursor] <= node.start) cursor++;
      if (cursor === positions.length || positions[cursor] > node.end) return;
    }
    const terminated=ASI_STATEMENTS.has(node.type);
    const loopHeader=parent&&((parent.type==="ForStatement"&&parent.init===node)
      ||((parent.type==="ForInStatement"||parent.type==="ForOfStatement")&&parent.left===node));
    if(terminated&&!loopHeader&&source[node.end-1]!==";")boundaries.push(node);
    forEachChild(node,visit);
  };
  visit(program,null);return boundaries;
}

/**
 * Edits for the identifiers of `program` that no scope inside it declares
 * and `isOuter` accepts: reads, `typeof` operands, assignment targets
 * (`write`; null leaves them) and shorthand properties.
 */
function referenceEdits(program, { isOuter, allowBound = null, read, callRead = read, write, typeofRead, deleteRead, shorthand: shorthandText, withBodies, withContext, programScope = true, sloppyGlobals = false }) {
  const edits = [];
  const scopes = [];
  let within=null;
  const free = (identifier) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i].names.has(identifier.name))
        return Boolean(allowBound?.(identifier.name,identifier,scopes[i].node) && isOuter(identifier.name,identifier));
    }
    return isOuter(identifier.name, identifier);
  };
  const reference = (identifier) => {
    if (!free(identifier)) return false;
    edits.push({ node: identifier, text: read(identifier.name, identifier,within) });
    return true;
  };
  const assigned = (identifier) => {
    if (write && free(identifier)) edits.push({ node: identifier, text: write(identifier.name, identifier,within) });
    if(!sloppyGlobals)return;
    const name=identifier.name;
    if(name!=='undefined' && name!=='NaN' && name!=='Infinity')return;
    if(!free(identifier)||scopes.some(({node})=>node.type==='ClassDeclaration'||node.type==='ClassExpression'||
        (FUNCTION_TYPES.has(node.type)&&hasUseStrict(node.body))))return;
    // SES can bind immutable globals lexically. Sloppy writes to these
    // non-writable data properties must evaluate the RHS and return the
    // assignment/update result without changing the global or throwing.
    const initial=name==='undefined'?'void 0':name==='NaN'?'0/0':'1/0';
    edits.push({node:identifier,text:`({v:${initial}}/*$buninu$constant:${name}*/).v`});
  };
  const shorthand = (property) => {
    if (!free(property.value)) return;
    edits.push({ node: property, text: shorthandText(property.value.name, property.value,within) });
  };
  const withScope = (names, body, node) => {
    if (!names.size && !(sloppyGlobals && (node.type==='ArrowFunctionExpression' ||
        node.type==='ClassExpression'||node.type==='ClassDeclaration'))) return body();
    scopes.push({names,node});
    body();
    scopes.pop();
  };
  // A binding pattern: only its default values and computed keys are references.
  const binding = (pattern) => {
    if (!pattern) return;
    switch (pattern.type) {
      case "Identifier": return;
      case "AssignmentPattern": binding(pattern.left); expression(pattern.right); return;
      case "ArrayPattern": for (const element of pattern.elements) binding(element); return;
      case "RestElement": binding(pattern.argument); return;
      case "ObjectPattern":
        for (const property of pattern.properties) {
          if (property.type === "RestElement") binding(property.argument);
          else {
            if (property.computed) expression(property.key);
            binding(property.value);
          }
        }
        return;
      default: expression(pattern);
    }
  };
  // An assignment target: its identifiers are references.
  const target = (pattern) => {
    if (!pattern) return;
    switch (pattern.type) {
      case "Identifier": assigned(pattern); return;
      case "AssignmentPattern": target(pattern.left); expression(pattern.right); return;
      case "ArrayPattern": for (const element of pattern.elements) target(element); return;
      case "RestElement": target(pattern.argument); return;
      case "ObjectPattern":
        for (const property of pattern.properties) {
          if (property.type === "RestElement") target(property.argument);
          else if (property.shorthand && property.value.type === "Identifier") { if (write) shorthand(property); }
          else {
            if (property.computed) expression(property.key);
            target(property.value);
          }
        }
        return;
      default: expression(pattern);
    }
  };
  const functionNode = (node) => {
    const names = new Set();
    for (const param of node.params) for (const name of boundNames(param)) names.add(name);
    if (node.type === "FunctionExpression" && node.id) names.add(node.id.name);
    if (node.type !== "ArrowFunctionExpression") names.add("arguments");
    if (node.body.type === "BlockStatement") collectDeclarations(node.body.body, names, true);
    withScope(names, () => {
      for (const param of node.params) binding(param);
      if (node.body.type === "BlockStatement") for (const statement of node.body.body) expression(statement);
      else expression(node.body);
    },node);
  };
  const lexicalNames = (declaration) => {
    const names = new Set();
    if (declaration?.type === "VariableDeclaration" && declaration.kind !== "var") {
      for (const declarator of declaration.declarations) for (const name of boundNames(declarator.id)) names.add(name);
    }
    return names;
  };
  const expression = (node) => {
    if (!node || typeof node.type !== "string") return;
    switch (node.type) {
      case "Identifier": reference(node); return;
      case "CallExpression": case "TaggedTemplateExpression": {
        const callee = node.type === "CallExpression" ? node.callee : node.tag;
        if (callee.type === "Identifier") {
          if (free(callee)) edits.push({ node: callee, text: callRead(callee.name, callee,within) });
        } else expression(callee);
        if (node.type === "CallExpression") for (const argument of node.arguments) expression(argument);
        else expression(node.quasi);
        return;
      }
      case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression": functionNode(node); return;
      case "MemberExpression": expression(node.object); if (node.computed) expression(node.property); return;
      case "Property":
        if (node.computed) expression(node.key);
        if (node.shorthand && node.value.type === "Identifier") shorthand(node);
        else expression(node.value);
        return;
      case "MethodDefinition": case "PropertyDefinition":
        if (node.computed) expression(node.key);
        expression(node.value);
        return;
      case "LabeledStatement": expression(node.body); return;
      case "BreakStatement": case "ContinueStatement": case "MetaProperty": return;
      case "VariableDeclaration":
        for (const declarator of node.declarations) { binding(declarator.id); expression(declarator.init); }
        return;
      case "AssignmentExpression":
        // A compound assignment reads its target too; without `write` it stays as written.
        if (node.left.type === "Identifier" && node.operator !== "=" && write) reference(node.left);
        else target(node.left);
        expression(node.right);
        return;
      case "UpdateExpression":
        if (node.argument.type === "Identifier") { if (write) reference(node.argument); else if(sloppyGlobals)assigned(node.argument); }
        else expression(node.argument);
        return;
      case "UnaryExpression":
        if (node.argument.type === "Identifier" && node.operator === "typeof") {
          if (free(node.argument)) edits.push({ node: node.argument, text: typeofRead(node.argument.name, node.argument,within) });
          return;
        }
        if (node.argument.type === "Identifier" && node.operator === "delete") {
          if(deleteRead){if(free(node.argument))edits.push({node,text:deleteRead(node.argument.name,node,within)});}
          else if (write) reference(node.argument);
          return;
        }
        expression(node.argument);
        return;
      case "WithStatement":
        expression(node.object);
        if (withBodies){const previous=within;within=withContext?.(node)??within;expression(node.body);within=previous;}
        return;
      case "ClassDeclaration": case "ClassExpression":
        withScope(new Set(node.id ? [node.id.name] : []), () => { expression(node.superClass); expression(node.body); },node);
        return;
      case "BlockStatement": case "StaticBlock": {
        const names = new Set();
        collectDeclarations(node.body, names, false);
        withScope(names, () => { for (const statement of node.body) expression(statement); },node);
        return;
      }
      case "ForStatement":
        withScope(lexicalNames(node.init), () => {
          expression(node.init); expression(node.test); expression(node.update); expression(node.body);
        },node);
        return;
      case "ForInStatement": case "ForOfStatement":
        withScope(lexicalNames(node.left), () => {
          if (node.left.type === "VariableDeclaration") expression(node.left);
          else target(node.left);
          expression(node.right);
          expression(node.body);
        },node);
        return;
      case "CatchClause":
        withScope(new Set(boundNames(node.param)), () => { binding(node.param); expression(node.body); },node);
        return;
      case "SwitchStatement": {
        expression(node.discriminant);
        const names = new Set();
        collectDeclarations(node.cases.flatMap((switchCase) => switchCase.consequent), names, false);
        withScope(names, () => { for (const switchCase of node.cases) forEachChild(switchCase, expression); },node);
        return;
      }
      default: forEachChild(node, expression);
    }
  };
  // A classic script's top-level declarations are globals (rewriteClassicScript lifts them).
  const programNames = new Set();
  if (programScope) collectDeclarations(program.body, programNames, true);
  withScope(programNames, () => { for (const statement of program.body) expression(statement); },program);
  return edits;
}

/**
 * Whether sloppy code declares a function in a block outside any function:
 * Annex B gives it a var binding as well, which the global rewrite would
 * not see, so such scripts keep their identifiers.
 */
function hasBlockFunctionOutsideFunctions(program) {
  let found = false;
  const visit = (node, inBlock) => {
    if (found || !node || typeof node.type !== "string") return;
    if (node.type === "FunctionDeclaration" && inBlock) { found = true; return; }
    if (FUNCTION_TYPES.has(node.type) || node.type === "ClassBody") return;
    const block = node.type === "BlockStatement" || node.type === "SwitchCase" || node.type === "StaticBlock";
    forEachChild(node, (child) => visit(child, inBlock || block || (node.type !== "Program" && child?.type === "FunctionDeclaration")));
  };
  visit(program, false);
  return found;
}

const GLOBAL_READ = /\(\$buninu\$g\.([^\s?]+) \?\? \$buninu\$ref\("\1"\)\)/g;
const GLOBAL_SHORTHAND = /([^\s{,:]+): \(\$buninu\$g\.\1 \?\? \$buninu\$ref\("\1"\)\)\/\*\$buninu\$gsh\*\//g;
const SHORTHAND_PROPERTY = /([^\s{,:]+): \$buninu\$s\.\1\/\*\$buninu\$sh\*\//g;
const DIRECT_EVAL_CALL = /\$buninu\$eval\(\{ [^]*?\$buninu\$this: \(\) => this \}\/\*\$buninu\$eval:([^*]*)\*\/(?:, )?/g;
const CONSTRUCTOR_CLOSE = /\/\*\$buninu\$ctor:([pcn]):(\d+):([^*]*?)(:s)?\*\/\)/;

// Each member opens before its receiver, then either closes with a compact
// dotted name or embeds the original accessor and a separate closing marker.
// Read markers in source order so nested reads never rescan the whole prefix.
function restoreMemberReads(code) {
  if (!code.includes('($buninu$member((')) return code;
  const markers = /\(\$buninu\$member\(\(|\),"([^"\\\r\n]*)"(?:,1)?\/\*\$b\.\*\/\)\)|\),\(\/\*\$b\[\*\/|\)(?:,1)?\/\*\$b\]\*\/\)\)|\), (?:"([^"\\\r\n]*)"|\()\/\*\$buninu\$access:([^*]*)\*\/|\/\*\$buninu\$member:([ncp]):([^:*]*):([^*]*)\*\/\)\)/g;
  const stack = [], pieces = [];
  let at = 0;
  for (let match; (match = markers.exec(code));) {
    const [token, dot, name, accessor, kind, tail, gap] = match;
    let end = match.index, text = '';
    if (token[0] === '(') {
      // An author string may contain the opening token. Remove it only
      // after finding the corresponding close.
      stack.push({index:pieces.length + 1, computed:null});
      text = token;
    } else if (dot !== undefined) {
      const entry = stack.pop();
      if (!entry || entry.computed !== null) return code;
      pieces[entry.index] = '';
      text = '.' + dot;
    } else if (token === '),(/*$b[*/') {
      const entry = stack.at(-1);
      if (!entry || entry.computed !== null) return code;
      entry.computed = true;
      text = '[';
    } else if (accessor === undefined && token.startsWith(')')) {
      const entry = stack.pop();
      if (!entry?.computed) return code;
      pieces[entry.index] = '';
      text = ']';
    } else if (accessor !== undefined) {
      const entry = stack.at(-1);
      if (!entry || entry.computed !== null) return code;
      entry.computed = name === undefined;
      text = accessor ? decodeURIComponent(accessor) : '.' + name;
    } else {
      const entry = stack.pop();
      if (entry?.computed == null) return code;
      pieces[entry.index] = '';
      if (entry.computed) end--; // closing parenthesis around the key
      if (kind === 'c') end -= 6; // , true
      text = decodeURIComponent(tail);
      markers.lastIndex += decodeURIComponent(gap).length;
    }
    if (end < at) return code;
    pieces.push(code.slice(at, end), text);
    at = markers.lastIndex;
  }
  pieces.push(code.slice(at));
  return pieces.join('');
}

/**
 * The text a page wrote, from the text of code this module rewrote: what
 * Function.prototype.toString shows for page functions. Each rewrite marks
 * what it inserted, so this undoes exactly those edits (and SES's own
 * `import(` evasion).
 *
 * @param {string} text
 */
export function restoreSourceText(text) {
  if (text.includes("/*$buninu$decl:")) text = text.replace(/\/\*\$buninu\$decl:([^*]*)\*\//g, (_, name) => decodeURIComponent(name));
  text = text.replaceAll("/*$buninu$asi*/;", "");
  if (!text.includes("$buninu$") && !text.includes("__import__") && !text.includes("__importSource__") && !text.includes("\\x21--")
    && !text.includes("\\x2d>")) return text;
  let code = text;
  if(code.includes("/*$buninu$constant:"))code=code.replace(/\(\{v:(?:void 0|0\/0|1\/0)\}\/\*\$buninu\$constant:(undefined|NaN|Infinity)\*\/\)\.v/g,'$1');
  code = code.replace(/\$buninu\$caught\([^)]+\);\/\*\$buninu\$caught\*\//g,'');
  code = code.replaceAll(`(${ARRAY_LITERAL_HELPER}(`,'').replaceAll('/*$buninu$array*/))','');
  code = code.replaceAll(`(${REGEXP_LITERAL_HELPER}(`,'').replaceAll('/*$buninu$regexp*/))','');
  code = code.replaceAll(`(${OBJECT_LITERAL_HELPER}(`,'').replace(/\/\*\$buninu\$object\*\/(?:,"[^"]*")?\)\)/g,'');
  code = code.replace(/\/\*\$buninu\$finit\*\/[\s\S]*?\/\*\$buninu\$fend\*\//g,'');
  code = code.replaceAll(`(${FUNCTION_LITERAL_HELPER}(`,'').replace(/\/\*\$buninu\$function\*\/,"[^"]*",[012]\)\)/g,'');
  code = code.replaceAll(THIS_REWRITE, "this").replaceAll(`${DIRECT_EVAL_THIS}()`, "this");
  code = restoreMemberReads(code);
  if (code.includes('bound?')) code = code.replace(/\((\$buninu\$ev\d+)bound\?\1\.([^\s:()]+):\2\)/g, '$1.$2');
  // Direct-eval code wraps its own global reads in member helpers too, so
  // their pattern only appears once those helpers are undone above.
  if (code.includes(GLOBAL_BINDING)) {
    if (code.includes('$buninu$l.')) code = code.replace(/\(\$buninu\$l\.([^\s?]+) \? \$buninu\$l\.\1\(\) : (\$buninu\$g\.\1|\(\$buninu\$g\.\1 \?\? \$buninu\$ref\("\1"\)\))\)/g, '$2');
    code = code.replace(GLOBAL_SHORTHAND, "$1").replace(GLOBAL_READ, "$1").replaceAll(`${GLOBAL_BINDING}.`, "");
  }
  for (let match; (match = CONSTRUCTOR_CLOSE.exec(code));) {
    const open = code.lastIndexOf(`${CONSTRUCTOR_HELPER}(`, match.index);
    if (open < 0) break;
    const [, kind, gapLength, removed, sequence] = match;
    let object = code.slice(open + CONSTRUCTOR_HELPER.length + 1, match.index);
    if (kind === "c" && object.endsWith(", true")) object = object.slice(0, -", true".length);
    if (sequence) object = object.slice(1, -1);
    const start = kind === "n" ? open - 1 : open;
    const end = match.index + match[0].length + (kind === "n" ? 1 : 0);
    const gap = code.slice(end, end + Number(gapLength));
    code = code.slice(0, start) + object + gap + decodeURIComponent(removed) + code.slice(end + Number(gapLength));
  }
  // Most functions have no direct-eval markers. In particular, the shorthand
  // pattern can backtrack over long literals even though its marker is absent.
  // Restore these after members/constructors: those rewrites can wrap the
  // inserted scope reads, hiding the patterns until their accessors return.
  // Check current text at each stage so earlier decoding can expose markers.
  if (code.includes("/*$buninu$env*/")) code = code.replace(/\/\*\$buninu\$env\*\/[\s\S]*?\/\*\$buninu\$endenv\*\//g, "");
  if (code.includes("/*$buninu$ecall*/")) code = code.replace(/\(0, \$buninu\$ev\d+\.([^\s()]+)\/\*\$buninu\$ecall\*\/\)/g, "$1");
  code = code.replace(/\("([^"\s]+)" in \$buninu\$ev\d+ \? \$buninu\$ev\d+\.\1 : undefined\)/g, "$1");
  if (code.includes("/*$buninu$esh*/")) code = code.replace(/([^\s{,:]+): \$buninu\$ev\d+\.\1\/\*\$buninu\$esh\*\//g, "$1");
  code = code.replace(/\$buninu\$ev\d+\./g, "");
  if(code.includes('/*$buninu$binding:'))code=code.replace(/\/\*\$buninu\$binding:([^*]*)\*\/[\s\S]*?\/\*\$buninu\$endbinding\*\//g,(_,source)=>decodeURIComponent(source));
  if (code.includes(`${DIRECT_EVAL_SCOPE}.`)) {
    code = code.replace(/\("([^"\s]+)" in \$buninu\$s \? \$buninu\$s\.\1 : undefined\)/g, "$1");
    code = code.replace(/\(0, \$buninu\$s\.([^\s()]+)\/\*\$buninu\$call\*\/\)/g, "$1")
      .replace(SHORTHAND_PROPERTY, "$1").replaceAll(`${DIRECT_EVAL_SCOPE}.`, "");
  }
  code=code.replace(/\/\*\$buninu\$withBegin:([^*]*)\*\/[\s\S]*?\/\*\$buninu\$withObject\*\//g,(_,prefix)=>decodeURIComponent(prefix))
    .replace(/\/\*\$buninu\$withTail:([^*]*)\*\/[\s\S]*?\/\*\$buninu\$withBody\*\//g,(_,tail)=>decodeURIComponent(tail))
    .replaceAll('/*$buninu$withEnd*/}','');
  return code.replace(DIRECT_EVAL_CALL, (_,prefix) => decodeURIComponent(prefix))
    .replaceAll(HTML_COMMENT_MARK, "")
    .replaceAll(IMPORT_NAME_REWRITE, "import")
    .replaceAll("<\\x21--", "<!--").replaceAll("-\\x2d>", "-->")
    .replace(/\b__importSource__(?=\s*(?:\(|\/[/*]))/g, "import.source")
    .replace(/\b__import__(?=\s*(?:\(|\/[/*]))/g, "import");
}
