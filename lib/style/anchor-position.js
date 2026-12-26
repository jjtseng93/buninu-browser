import {parseCSSComponentValues} from './css-value-tokens.js';
import {lengthPercentage} from './sizing-values.js';
import {absoluteCSSNumericValue,typedCSSNumericValue} from './animation-numeric-values.js';
import {normalizeMargin} from './margin-values.js';

const wide = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const properties = new Set(['anchor-name', 'position-anchor', 'position-area', 'position-try-fallbacks', 'position-visibility']);
const tactics = new Set(['flip-start', 'flip-block', 'flip-inline', 'flip-x', 'flip-y']);
const sides = new Set(['top','bottom','left','right','center','inside','outside','start','end','self-start','self-end']);
// Each explicit axis belongs to one coordinate system. Physical pairs
// serialize x first; logical pairs serialize block first.
const areaKeywords = new Map();
for (const span of ['', 'span-']) {
  for (const [family, first, second] of [
    ['physical', ['left','right'], ['top','bottom']],
    ['physical', ['x-start','x-end','self-x-start','self-x-end'], ['y-start','y-end','self-y-start','self-y-end']],
    ['logical', ['block-start','block-end'], ['inline-start','inline-end']],
    ['self-logical', ['self-block-start','self-block-end'], ['self-inline-start','self-inline-end']],
    ['ambiguous', ['start','end'], []], ['self-ambiguous', ['self-start','self-end'], []],
  ]) {
    for (const [index, words] of [first,second].entries()) {
      for (const word of words) areaKeywords.set(span + word, {family, index:family.endsWith('ambiguous') ? null : index});
    }
  }
}
for (const word of ['center','span-all']) areaKeywords.set(word, {family:null,index:null});

function customName(token) {
  return token?.kind === 'ident' && token.value.startsWith('--') && token.value.length > 2;
}

function normalizeArea(words) {
  const [a,b] = words;
  const first = areaKeywords.get(a), second = areaKeywords.get(b);
  if (!first || words.length > 2 || (b && !second)) return null;
  if (!b) return a;
  if (first.family && second.family && first.family !== second.family) return null;
  if (first.index !== null && first.index === second.index) return null;
  if (a === b) return a;
  if (first.index !== null && b === 'span-all') return a;
  if (second.index !== null && a === 'span-all') return b;
  return first.index === 1 || second.index === 0 ? b + ' ' + a : a + ' ' + b;
}

export function computedArea(value) {
  const [first,second] = value.split(' ');
  if (!second) return value;
  const shorten = word => word.replace(/(?:inline|block)-/, '');
  if (first.includes('block-') || second.includes('inline-')) {
    const a = shorten(first), b = shorten(second);
    return a === b ? a : a + ' ' + b;
  }
  const explicit = (word,axis) => word.replace(/(start|end)$/, axis+'-$1');
  if (second === 'span-all' && /(?:start|end)$/.test(first)) return explicit(first,'block');
  if (first === 'span-all' && /(?:start|end)$/.test(second)) return explicit(second,'inline');
  return value;
}

export function areaAxes(text, rtl = false) {
  let [a,b] = text.split(' ');
  const first = areaKeywords.get(a), second = areaKeywords.get(b);
  if (!first) return null;
  const family = first.family ?? second?.family;
  if (!b && first.index === 1) { b = a; a = 'span-all'; }
  b ??= first.index === null ? a : 'span-all';
  const axes = family === 'physical' ? [a,b] : [b,a];
  return axes.map((word, axis) => {
    if (!/(?:start|end)$/.test(word)) return word;
    const end = word.endsWith('end');
    const side = axis === 0 ? (end !== rtl ? 'right' : 'left') : (end ? 'bottom' : 'top');
    return (word.startsWith('span-') ? 'span-' : '') + side;
  });
}

export function normalizeAnchorProperty(name, value) {
  if (!properties.has(name)) return undefined;
  const parsed = parseCSSComponentValues(value);
  if (!parsed?.tokens.length) return null;
  if (parsed.pending) return value;
  const tokens = parsed.tokens, keyword = value.trim().toLowerCase();
  if (wide.has(keyword)) return keyword;
  if (name === 'position-visibility') {
    if (keyword === 'always') return keyword;
    const values = tokens.map(token => token.kind === 'ident' ? token.value.toLowerCase() : '');
    const order = ['anchors-visible', 'no-overflow'];
    if (!values.length || new Set(values).size !== values.length || values.some(value => !order.includes(value))) return null;
    return order.filter(value => values.includes(value)).join(' ');
  }
  if (keyword === 'none') return keyword;
  if (name === 'position-anchor') return keyword === 'auto' || keyword === 'normal' ? keyword : tokens.length === 1 && customName(tokens[0]) ? tokens[0].source : null;
  if (name === 'anchor-name') {
    if (!(tokens.length % 2) || !tokens.every((t,i) => i % 2 ? t.kind === ',' : customName(t))) return null;
    return tokens.filter(customName).map(t => t.source).join(', ');
  }
  if (name === 'position-area') {
    if (!tokens.every(t => t.kind === 'ident')) return null;
    return normalizeArea(tokens.map(t => t.value.toLowerCase()));
  }
  const options = [[]];
  for (const token of tokens) {
    if (token.kind === ',') { options.push([]); continue; }
    if (token.kind !== 'ident') return null;
    options.at(-1).push(token);
  }
  const normalized = [];
  for (const option of options) {
    if (!option.length) return null;
    const words = option.map(t => t.value.toLowerCase());
    const area = normalizeArea(words);
    if (area) { normalized.push(area); continue; }
    const index = option.findIndex(customName);
    if (index > 0 && index !== option.length - 1) return null;
    const flips = words.filter((_,i) => i !== index);
    if (flips.some(word => !tactics.has(word)) || new Set(flips).size !== flips.length) return null;
    normalized.push((index < 0 ? flips : [option[index].source, ...flips]).join(' '));
  }
  return normalized.join(', ');
}

// Keep the reference and edge until layout knows the anchor's border box.
export function anchorInset(token) {
  if (token?.kind !== 'function' || token.name !== 'anchor') return null;
  const comma = token.args.findIndex(t => t.kind === ',');
  const args = comma < 0 ? token.args : token.args.slice(0, comma);
  const name = args.find(customName), rest = args.filter(t => t !== name);
  if (rest.length !== 1) return null;
  const side = rest[0], edge = side.kind === 'ident' ? side.value.toLowerCase() : null;
  const quantity = side.kind==='function' ? typedCSSNumericValue(side) : null;
  const percentage = side.kind === 'dimension' && side.unit === '%' ||
    quantity?.type.percent===1 && Object.values(quantity.type).filter(Boolean).length===1 &&
    (Number.isFinite(quantity.value) || /sibling-(?:index|count)\(/i.test(side.source));
  if (!percentage && (side.kind !== 'ident' || !sides.has(edge))) return null;
  const fallback = comma < 0 ? null : normalizeMargin('margin-top', token.source.slice(token.source.indexOf(',') + 1, -1), false);
  if (comma >= 0 && (!fallback || fallback === 'auto' || wide.has(fallback))) return null;
  return {unit:'anchor', name:name?.value, edge:percentage ? (quantity?.value ?? Number(side.value))/100 : edge, fallback, source:token.source};
}

// Resolve typed math only after each anchor and percentage has a containing
// block. Font-relative dimensions are captured while computing the style.
function mapTerms(token, replace) {
  return replace(token) ?? (token.args ? {...token, args:token.args.map(t => mapTerms(t,replace))} : token);
}
const pxToken = value => ({kind:'dimension', unit:'px', value:String(value)});

export function anchorInsetValue(token, length) {
  if (token?.kind !== 'function') return null;
  const reference = term => {
    const ref = anchorInset(term);
    if (ref && length && ref.fallback !== null) ref.fallback = length(ref.fallback);
    return ref;
  };
  if (token.name === 'anchor') return reference(token);
  if (!/^(?:calc|min|max|clamp)$/.test(token.name)) return null;
  let found = false;
  const expression = mapTerms(token, term => {
    const ref = reference(term);
    if (ref) { found = true; return {kind:'anchor',ref}; }
    if (length && term.kind === 'dimension' && term.unit !== '%') {
      const value = length(term.value + term.unit);
      if (Number.isFinite(value)) return pxToken(value);
    }
  });
  if (!found || lengthPercentage(mapTerms(expression, t => t.kind === 'anchor' ? pxToken(1) : null)) === null) return null;
  return {unit:'anchor', expression, source:token.source};
}

export function evaluateAnchorInset(value, basis, resolve) {
  if (!value.expression) return resolve(value);
  let unresolved = false;
  const expression = mapTerms(value.expression, term => {
    if (term.kind === 'anchor') {
      const px = resolve(term.ref);
      if (!Number.isFinite(px)) unresolved = true;
      return pxToken(px);
    }
    if (term.kind === 'dimension' && term.unit === '%') return pxToken(basis * Number(term.value) / 100);
  });
  const px = !unresolved && absoluteCSSNumericValue(expression)?.value;
  return Number.isFinite(px) ? px : null;
}
