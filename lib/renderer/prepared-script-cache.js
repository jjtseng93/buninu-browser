import { escapeSesHtmlComments, prepareDirectEvalSource, rewriteClassicScriptSource, rewriteConstructorReads, rewriteMemberReads } from "./script-rewrite.js";

/**
 * Reuse deterministic source preparation across documents and repeated evals.
 * Only strings/parse flags are retained, never a document, AST, or executable
 * closure. Evaluation still happens in the current page's SES compartment.
 */
export class PreparedScriptCache {
  #entries = new Map();
  #bytes = 0;
  #maxBytes;
  #maxEntries;
  #prepare;

  constructor({ maxBytes = 4 * 1024 * 1024, maxEntries = 128, prepare = prepareSource } = {}) {
    this.#maxBytes = Math.max(0, maxBytes);
    this.#maxEntries = Math.max(0, maxEntries);
    this.#prepare = prepare;
  }

  prepare(source) {
    const cached = this.#entries.get(source);
    if (cached) {
      this.#entries.delete(source);
      this.#entries.set(source, cached);
      return cached.result;
    }
    const result = Object.freeze(this.#prepare(source));
    // Conservative UTF-16 accounting, including both the key and rewritten
    // source, even when the engine can share their underlying string storage.
    const bytes = (source.length + result.code.length) * 2;
    if (!this.#maxEntries || bytes > this.#maxBytes) return result;
    while (this.#entries.size && (this.#entries.size >= this.#maxEntries || this.#bytes + bytes > this.#maxBytes)) {
      const key = this.#entries.keys().next().value;
      this.#bytes -= this.#entries.get(key).bytes;
      this.#entries.delete(key);
    }
    this.#entries.set(source, { result, bytes });
    this.#bytes += bytes;
    return result;
  }
}

function prepareSource(source) {
  const classic = rewriteClassicScriptSource(source, true);
  return { code: classic.code, parsed: classic.parsed, strict: classic.strict };
}

const mainThreadCache = new PreparedScriptCache();
export const prepareClassicScript = source => mainThreadCache.prepare(source);

// A direct eval's rewrite depends on the caller's binding names and strictness.
// Cache only source preparation. The scope object and its values belong to
// each invocation, including when an earlier eval returned a live closure.
export function createDirectEvalPreparation() {
  let previousNames, previousStrict, previousDynamicWith, cache;
  function compile(source, names, strict, dynamicWith) {
    const prepared = prepareDirectEvalSource(source, names, strict, dynamicWith, true);
    const reads = rewriteConstructorReads(prepared.code);
    const code = escapeSesHtmlComments(rewriteMemberReads(reads.code, "script", reads.program, prepared.lexicalReads).code);
    return { code, parsed: prepared.parsed, strict: prepared.strict };
  }
  return (source, names, strict, dynamicWith = false) => {
    if (names.length > 256 || names.some(name => name.length > 256))
      return compile(source, names, strict, dynamicWith);
    if (!cache || previousStrict !== strict || previousDynamicWith !== dynamicWith || previousNames.length !== names.length
      || names.some((name, index) => name !== previousNames[index])) {
      previousNames = names.slice();
      previousStrict = strict;
      previousDynamicWith = dynamicWith;
      cache = new PreparedScriptCache({ maxBytes: 512 * 1024, maxEntries: 32,
        prepare: text => compile(text, previousNames, previousStrict, previousDynamicWith) });
    }
    return cache.prepare(source);
  };
}
