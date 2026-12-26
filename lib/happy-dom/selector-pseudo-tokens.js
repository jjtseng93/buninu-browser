// Canonicalize pseudo identifiers only. Escapes in classes, IDs, strings and
// attribute selectors keep their original spelling. Used only on parser-cache
// misses and stylesheet dependency construction, never while matching nodes.
const identifier = /(?:[-_a-zA-Z0-9\u0080-\uFFFF]|\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f]))+/y;
const escape = /\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f])/y;
export const decodeSelectorIdentifier = source => source.replace(/\\([\da-fA-F]{1,6})(?:\r\n|[\t\n\f\r ])?|\\([^\n\r\f])/g, (_, hex, literal) => {
  if (!hex) return literal;
  const code = parseInt(hex, 16);
  return String.fromCodePoint(!code || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff ? 0xfffd : code);
});

export function normalizeSelectorPseudos(source) {
  // Uppercase letters in class names and attributes are common on large
  // sheets. Only an escape or an uppercase pseudo identifier needs rewriting.
  if (!source.includes('\\') && !/:[a-z-]*[A-Z]/.test(source)) return source;
  const syntax = /[\\'"\[\]:]/g;
  let result = '', copied = 0, quote = '', brackets = 0, match;
  while ((match = syntax.exec(source))) {
    const character = match[0], start = match.index;
    if (character === '\\') {
      escape.lastIndex = start;
      const text = escape.exec(source)?.[0] ?? character;
      syntax.lastIndex = start + text.length;
      if (!quote && !brackets && /^\\[()]$/.test(text)) {
        result += source.slice(copied, start) + `\\${text.charCodeAt(1).toString(16)} `;
        copied = syntax.lastIndex;
      }
      continue;
    }
    if (quote) { if (character === quote) quote = ''; continue; }
    if (character === '"' || character === "'") { quote = character; continue; }
    if (character === '[') brackets++;
    else if (character === ']') brackets--;
    if (character !== ':' || brackets) continue;
    identifier.lastIndex = syntax.lastIndex;
    const name = identifier.exec(source)?.[0];
    if (!name) continue;
    syntax.lastIndex = identifier.lastIndex;
    if (!/[A-Z\\]/.test(name)) continue;
    const decoded = decodeSelectorIdentifier(name);
    if (/^[a-z-]+$/i.test(decoded) || /^-webkit-[\w-]+$/i.test(decoded)) {
      result += source.slice(copied, start + 1) + decoded.toLowerCase();
      copied = syntax.lastIndex;
    }
  }
  return copied ? result + source.slice(copied) : source;
}
