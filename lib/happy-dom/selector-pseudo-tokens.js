// Canonicalize pseudo identifiers only. Escapes in classes, IDs, strings and
// attribute selectors keep their original spelling. Used only on parser-cache
// misses and stylesheet dependency construction, never while matching nodes.
const identifier = /^(?:[-_a-zA-Z0-9\u0080-\uFFFF]|\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f]))+/;
const escape = /^\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f])/;
const decode = source => source.replace(/\\([\da-fA-F]{1,6})[\t\n\f\r ]?|\\([^\n\r\f])/g, (_, hex, literal) => {
  if (!hex) return literal;
  const code = parseInt(hex, 16);
  return String.fromCodePoint(!code || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff ? 0xfffd : code);
});

export function normalizeSelectorPseudos(source) {
  if (!/[\\A-Z]/.test(source)) return source;
  let result = '', quote = '', brackets = 0;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (character === '\\') {
      const text = escape.exec(source.slice(index))?.[0] ?? character;
      // The legacy parser's balanced-function scanner does not skip escaped
      // parentheses. Hex spelling preserves their value without adding depth.
      result += !quote && !brackets && /^\\[()]$/.test(text) ? `\\${text.charCodeAt(1).toString(16)} ` : text;
      index += text.length - 1;
      continue;
    }
    if (quote) {result += character; if (character === quote) quote = ''; continue;}
    if (character === '"' || character === "'") {quote = character; result += character; continue;}
    if (character === '[') brackets++;
    else if (character === ']') brackets--;
    result += character;
    if (character !== ':' || brackets) continue;
    const name = identifier.exec(source.slice(index + 1))?.[0];
    if (!name) continue;
    const decoded = decode(name);
    // Names that cannot be represented by the parser remain invalid; do not
    // turn an escaped punctuation character into selector syntax.
    result += /^[a-z-]+$/i.test(decoded) ? decoded.toLowerCase() : name;
    index += name.length;
  }
  return result;
}
