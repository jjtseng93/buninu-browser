import {asciiLower,inQuirksMode} from './document-mode.js';
import {attributes, ownerDocument, itemsByName, value as attributeValue} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import SelectorItem from '../../vendor/happy-dom/packages/happy-dom/src/query-selector/SelectorItem.ts';

// Selectors need only membership, not DOMTokenList's public Proxy/indexed API.
// Keep one entry per live element, validated against the attribute on every
// match; Attr/NamedNodeMap writes and detached mutations need no observer.
const classes = new WeakMap();
const classToken = /[^\t\f\n\r ]+/g;
const empty = {tokens: Object.freeze([]), membership: null};

// Rule indexing and final selector matching must use the same token boundaries.
export function selectorClassEntry(element) {
  // The qualified name is already lowercase in both HTML and XML.
  const map = element[attributes];
  const source = map ? map[itemsByName].get('class')?.[0][attributeValue] : element.getAttribute?.('class');
  if (!source) {
    classes.delete(element);
    return empty;
  }
  const cached = classes.get(element);
  // Adoption can change matching mode without changing the attribute.
  const quirks = inQuirksMode(element[ownerDocument]);
  if (cached?.source === source && cached.quirks === quirks) return cached;
  // Unicode spaces such as NBSP are part of a class name, even at its edges.
  const tokens = (quirks ? asciiLower(source) : source).match(classToken) ?? [];
  const membership = tokens.length > 1 ? new Set(tokens) : null;
  const entry = {source, quirks, tokens: membership ? [...membership] : tokens, membership};
  classes.set(element, entry);
  return entry;
}

SelectorItem.prototype.matchClass = function(element) {
  const names = this.classNames;
  if (!names) return null;
  const prefixes = this.classPrefixes;
  if (!names.length && !prefixes) return {priorityWeight:0};
  const {tokens, membership, quirks} = selectorClassEntry(element);
  if (!tokens.length) return null;
  for (const value of names) {
    const name = quirks ? asciiLower(value) : value;
    if (membership ? !membership.has(name) : tokens[0] !== name) return null;
  }
  if (prefixes) {
    // Prefix identifiers remain literal even in quirks mode.
    // .foo-* requires a non-empty suffix whose first character isn't
    // another dash. Each prefix may be satisfied by a different token.
    prefix: for (const prefix of prefixes) {
      for (const token of tokens) {
        if (token.length > prefix.length && token[prefix.length] !== '-' && token.startsWith(prefix)) continue prefix;
      }
      return null;
    }
  }
  return {priorityWeight:(names.length + (prefixes?.length ?? 0)) * 10};
};
