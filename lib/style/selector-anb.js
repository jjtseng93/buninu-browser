import {parseCSSComponentValues, trimCSSWhitespace} from './css-value-tokens.js';

const integer = /^[+-]?\d+$/;
const clamp = value => Math.max(-2147483648, Math.min(2147483647, Number(value)));

// CSS Syntax §6. Keep token boundaries: "2n" is a dimension but "2 n"
// isn't. A trailing "-5" may belong to the identifier or be a number.
export function parseAnB(source, allowOf) {
  const text = trimCSSWhitespace(source);
  const tokens = parseCSSComponentValues(text, true)?.tokens;
  if (!tokens?.length) return null;
  let at = 0, a = 0, b = 0, of = null;
  const first = tokens[at++];
  if (first.kind === 'number' && integer.test(first.value)) {
    b = clamp(first.value);
  } else if (first.kind === 'ident' && /^(?:odd|even)$/i.test(first.value)) {
    a = 2;
    b = first.value.toLowerCase() === 'odd' ? 1 : 0;
  } else {
    let name;
    if (first.kind === 'dimension' && integer.test(first.value)) {
      a = clamp(first.value);
      name = first.unit;
    } else {
      const token = first.kind === '+' ? tokens[at++] : first;
      if (token?.kind !== 'ident') return null;
      if (first.kind === '+' && (token.start !== 1 || token.value.startsWith('-'))) return null;
      a = token.value.startsWith('-') ? -1 : 1;
      name = a < 0 ? token.value.slice(1) : token.value;
    }
    const match = /^n(?:-(\d*))?$/i.exec(name);
    if (!match) return null;
    const next = tokens[at];
    if (match[1]) {
      b = clamp('-' + match[1]);
    } else if (match[1] === '' || next?.kind === '+' || next?.kind === '-') {
      const sign = match[1] === '' ? '-' : tokens[at++].kind;
      const number = tokens[at++];
      if (number?.kind !== 'number' || !/^\d+$/.test(number.value)) return null;
      b = clamp(sign + number.value);
    } else if (next?.kind === 'number' && /^[+-]\d+$/.test(next.value)) {
      b = clamp(next.value);
      at++;
    }
  }
  if (at < tokens.length) {
    const keyword = tokens[at++];
    if (!allowOf || keyword.kind !== 'ident' || keyword.value.toLowerCase() !== 'of' || at === tokens.length) return null;
    of = trimCSSWhitespace(text.slice(keyword.end));
  }
  return {a, b, of};
}

export function serializeAnB({a, b}) {
  if (!a) return String(b);
  const coefficient = a === 1 ? '' : a === -1 ? '-' : String(a);
  return coefficient + 'n' + (!b ? '' : b > 0 ? '+' + b : String(b));
}
