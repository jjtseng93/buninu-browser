// HTML integer parsing consumes the initial sequence of ASCII digits. The
// IDL defaults (1 and 0) differ from an absent counter reset in layout.
export function listInteger(element, name) {
  const raw = element.getAttributeNS(null, name);
  if (raw === null || !/^[\t\n\f\r ]*[+-]?\d/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return value >= -2147483648 && value <= 2147483647 ? value || 0 : null;
}

const ordered = new Map([['1','decimal'],['a','lower-alpha'],['A','upper-alpha'],['i','lower-roman'],['I','upper-roman']]);
export function listTypeHint(element) {
  const type = element.getAttributeNS(null, 'type');
  if (!type) return null;
  if (element.localName !== 'ul' && ordered.has(type)) return ordered.get(type);
  if (element.localName !== 'ol' && /^(?:disc|square|circle)$/i.test(type)) return type.toLowerCase();
  return null;
}
