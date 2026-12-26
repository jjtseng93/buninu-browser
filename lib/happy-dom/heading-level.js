const html = 'http://www.w3.org/1999/xhtml';

// HTML's non-negative integer parser permits a leading plus and ignores
// trailing text. Higher offsets always saturate the largest level (9).
export function headingOffset(element) {
  const text = element.getAttributeNS(null, 'headingoffset');
  if (!text) return 0;
  const value = /^[\t\n\f\r ]*\+?(\d+)/.exec(text);
  return value ? Math.min(8, Number(value[1])) : 0;
}

// Use the shadow-including ancestor chain, not the flattened tree. A slot
// can affect presentation, but assigning a heading to it keeps its level.
export function headingLevel(element) {
  if (element.namespaceURI !== html || !/^h[1-6]$/.test(element.localName)) return 0;
  let level = Number(element.localName[1]);
  for (let node = element; node; node = node.parentElement ?? node.parentNode?.host) {
    if (node.namespaceURI !== html) continue;
    level += headingOffset(node);
    if (level >= 9) return 9;
    if (node.hasAttributeNS(null, 'headingreset')) break;
  }
  return level;
}
