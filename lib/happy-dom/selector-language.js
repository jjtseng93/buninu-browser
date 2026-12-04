import {parseCSSComponentValues, decodeCssString} from '../style/css-value-tokens.js';

const html = 'http://www.w3.org/1999/xhtml';
const svg = 'http://www.w3.org/2000/svg';
const xml = 'http://www.w3.org/XML/1998/namespace';
const languageTag = /^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i;
const languageRange = /^(?:[a-z]{1,8}|\*)(?:-(?:[a-z0-9]{1,8}|\*))*$/i;

// Parse once per selector, not for each matched element. A malformed language
// range is still a valid CSS string/identifier, but it never matches a tag.
export function parseLanguageRanges(text) {
  const tokens = parseCSSComponentValues(text)?.tokens;
  if (!tokens?.length || tokens.length % 2 === 0) return null;
  const ranges = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (index % 2) { if (token.kind !== ',') return null; continue; }
    if (token.kind !== 'ident' && token.kind !== 'string') return null;
    const value = token.kind === 'string' ? decodeCssString(token.source) : token.value;
    ranges.push(value === '' ? '' : languageRange.test(value) ? value.toLowerCase().split('-') : null);
  }
  return ranges;
}

// DOM language inheritance crosses a shadow root through its host; an empty
// declaration stops inheritance. A slot's language does not replace the light
// child's DOM parent. xml:lang takes precedence, including on HTML/SVG nodes.
export function inheritedLanguage(element) {
  for (let node = element; node; node = node.parentNode ?? (node.nodeType === 11 ? node.host : null)) {
    if (node.nodeType !== 1) continue;
    const explicit = node.getAttributeNS(xml, 'lang');
    if (explicit !== null) return explicit;
    if (node.namespaceURI === html || node.namespaceURI === svg) {
      const value = node.getAttributeNS(null, 'lang');
      if (value !== null) return value;
    }
  }
  return null;
}

// RFC 4647 section 3.3.2 extended filtering. A singleton can match explicitly
// but cannot be skipped. Wildcards after the first subtag consume no tag.
export function matchesLanguage(element, ranges) {
  const language = inheritedLanguage(element);
  if (language === null) return false;
  if (language === '') return ranges.includes('');
  if (!languageTag.test(language)) return false;
  const tag = language.toLowerCase().split('-');
  for (const range of ranges) {
    if (!range || (range[0] !== '*' && range[0] !== tag[0])) continue;
    let index = 1, position = 1;
    while (index < range.length) {
      if (range[index] === '*') { index++; continue; }
      if (position === tag.length) break;
      if (range[index] === tag[position]) { index++; position++; }
      else if (tag[position].length === 1) break;
      else position++;
    }
    if (index === range.length) return true;
  }
  return false;
}
