import {parseFontFamily} from './font-family-values.js';

// HTML's legacy color algorithm accepts unprefixed hex and even non-colors.
// Keep it separate from CSS color parsing, where these must remain invalid.
export function legacyColor(input) {
  if (!input) return null;
  let text = input.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (/^transparent$/i.test(text)) return null;
  if (/^[a-z]+$/i.test(text) && Bun.color(text, 'hex')) return text;
  if (/^#[\da-f]{3}$/i.test(text)) return text;
  text = text.replace(/[\u{10000}-\u{10ffff}]/gu, '00').slice(0, 128)
    .replace(/^#/, '').replace(/[^\da-f]/gi, '0');
  const length = Math.max(1, Math.ceil(text.length / 3));
  text = text.padEnd(length * 3, '0');
  const channels = [0, 1, 2].map(i => text.slice(i * length, (i + 1) * length).slice(-8));
  let start = 0;
  while (channels[0].length - start > 2 && channels.every(c => c[start] === '0')) start++;
  return '#' + channels.map(c => c.slice(start, start + 2).padStart(2, '0')).join('');
}

// Table cells and rows use legacy alignment, which also positions block children.
export function tableAlignment(element) {
  switch (element.getAttributeNS(null, 'align')?.toLowerCase()) {
    case 'middle': case 'center': return '-webkit-center';
    case 'left': return '-webkit-left';
    case 'right': return '-webkit-right';
    default: return null;
  }
}

const sizes = ['x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', 'xxx-large'];

export function fontHints(element, declarations) {
  function hint(name, value) {
    if (value && !declarations.has(name))
      declarations.set(name, {name, value, specificity: 0, order: -1, layer: -Infinity});
  }
  hint('color', legacyColor(element.getAttributeNS(null, 'color')));
  const face = element.getAttributeNS(null, 'face');
  const family = face && parseFontFamily(face, false);
  if (family?.entries) hint('font-family', family.value);
  const size = /^[\t\n\f\r ]*([+-]?)(\d+)/.exec(element.getAttributeNS(null, 'size') ?? '');
  if (size) {
    const level = size[1] ? 3 + Number(size[1] + size[2]) : Number(size[2]);
    hint('font-size', sizes[Math.max(1, Math.min(7, level)) - 1]);
  }
}
