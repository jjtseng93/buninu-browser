import {parseCSSComponentValues, trimCSSWhitespace} from './css-value-tokens.js';

// Properties & Values syntax descriptors are a restricted grammar, not the
// grammar of ordinary property values. Compile once at registration time.
const types = new Set('length number percentage length-percentage color image url integer angle time resolution transform-function transform-list custom-ident string'.split(' '));
const reserved = new Set('initial inherit unset revert revert-layer default'.split(' '));
const whitespace = /^[\t\n\f\r ]*/;
// An escaped separator belongs to the identifier; never split descriptors on
// raw pipes before tokenizing. Hex escapes can also consume a whitespace byte.
const identifier = /^(?:\\(?:[\da-fA-F]{1,6}(?:\r\n|[\t\n\f\r ])?|[^\n\r\f\da-fA-F])|[-_a-zA-Z0-9\u0080-\uFFFF])+/;

/** Internal immutable syntax description, or null for an invalid descriptor. */
export function parsePropertySyntax(source) {
  source = trimCSSWhitespace(source);
  if (source === '*') return universal;
  if (!source) return null;
  const components = [];
  let offset = 0;
  while (offset < source.length) {
    offset += whitespace.exec(source.slice(offset))[0].length;
    let type = null, literal = null;
    if (source[offset] === '<') {
      const end = source.indexOf('>', offset + 1);
      if (end < 0) return null;
      type = source.slice(offset + 1, end);
      if (!types.has(type)) return null;
      offset = end + 1;
    } else {
      const match = identifier.exec(source.slice(offset));
      if (!match) return null;
      const parsed = parseCSSComponentValues(match[0]);
      if (parsed?.tokens.length !== 1 || parsed.tokens[0].kind !== 'ident') return null;
      literal = parsed.tokens[0].value;
      if (reserved.has(literal.toLowerCase())) return null;
      offset += match[0].length;
    }
    let multiplier = '';
    if (source[offset] === '+' || source[offset] === '#') {
      if (type === 'transform-list') return null;
      multiplier = source[offset++];
    }
    components.push(Object.freeze({type, literal, multiplier}));
    offset += whitespace.exec(source.slice(offset))[0].length;
    if (offset === source.length) break;
    if (source[offset++] !== '|' || offset === source.length) return null;
  }
  return Object.freeze({universal: false, components: Object.freeze(components)});
}

const universal = Object.freeze({universal: true, components: Object.freeze([])});
