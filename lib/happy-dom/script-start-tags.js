// The duplicate-attribute flag is a property of a source token. Looking
// only at the resulting NamedNodeMap would lose this information since the
// HTML tokenizer retains just the first occurrence of each attribute.
export const duplicateScriptAttributes = new WeakSet();
export const scriptSourceLines = new WeakMap();

// Count line breaks incrementally in the lightweight parser. No line table
// is built and the source becomes collectable when parsing finishes.
export function scriptLineCounter(markup) {
  const newline = /\r\n?|\n/g;
  let next = 0, line = 0;
  return offset => {
    while (next <= offset) {
      line++;
      next = newline.test(markup) ? newline.lastIndex : Infinity;
    }
    return line;
  };
}

// Catch duplicate script attributes without enabling parse5 source maps
// or requesting error tracking in the preprocessor's per-character loop.
export function observeScriptAttributes(parser) {
  const t = parser.tokenizer;
  const error = t._err;
  t._err = function(code, offset) {
    if (code === 'duplicate-attribute' && this.currentToken?.tagName === 'script')
      duplicateScriptAttributes.add(this.currentToken.attrs);
    error.call(this, code, offset);
  };
}
