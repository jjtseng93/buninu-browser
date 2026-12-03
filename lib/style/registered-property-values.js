import {parseCSSComponentValues, trimCSSWhitespace} from './css-value-tokens.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeSpecifiedColor, colorForRendering} from './specified-color.js';
import {serializeComputedColor} from './cssom-color.js';
import {cssEscape} from './css-escape.js';

const wide = new Set('initial inherit unset revert revert-layer'.split(' '));
const numericTypes = new Map(Object.entries({length:'length',percentage:'percent',number:'',integer:'',angle:'angle',time:'time',resolution:'resolution'}));
const suffix = {length:'px',percent:'%',angle:'deg',time:'s',resolution:'dppx'};
const fontRelative = /^(?:r?(?:em|ex|cap|ch|ic|lh))$/i;
const dependsOnContext = token => token.kind === 'dimension' && fontRelative.test(token.unit)
  || token.kind === 'ident' && token.value.toLowerCase() === 'currentcolor'
  || token.args?.some(dependsOnContext);
const numberText = value => String(Object.is(value, -0) ? 0 : value);

function text(token) {
  if (token.source !== undefined) return token.source;
  if (token.kind === 'ident') return cssEscape(token.value);
  if (token.kind === 'hash') return '#' + token.value;
  return token.value + (token.unit ?? '');
}

function numericValue(token, type, resolveRelative) {
  if (!['number','dimension','function'].includes(token.kind)) return null;
  const result = typedCSSNumericValue(token, resolveRelative);
  if (!result) return null;
  const dimensions = Object.keys(result.type).filter(key => result.type[key]);
  const dimension = dimensions[0] ?? '';
  const expected = numericTypes.get(type);
  if (dimensions.length > 1 || dimension && result.type[dimension] !== 1) return null;
  if (type === 'length-percentage') {
    if (!['length','percent'].includes(dimension) && !(token.kind === 'number' && result.value === 0)) return null;
  } else if (dimension !== expected && !(type === 'length' && token.kind === 'number' && result.value === 0)) return null;
  if (type === 'integer' && token.kind !== 'function' && !/^[+-]?\d+$/.test(token.value)) return null;
  if (type === 'resolution' && result.value < 0) return null;
  // Validation of viewport-relative units needs no viewport. Computation can
  // supply the normal style resolver later; don't invent a zero-size viewport.
  if (!Number.isFinite(result.value)) return text(token);
  const value = type === 'integer' ? Math.floor(result.value + .5) : result.value;
  return numberText(value) + (suffix[dimension] ?? (type === 'length' || type === 'length-percentage' ? 'px' : ''));
}

function single(token, component, options) {
  if (!component.type) return token.kind === 'ident' && token.value === component.literal ? cssEscape(token.value) : null;
  const type = component.type;
  if (numericTypes.has(type) || type === 'length-percentage') return numericValue(token, type, options.resolveRelative);
  if (type === 'custom-ident') return token.kind === 'ident' && !wide.has(token.value.toLowerCase()) && token.value.toLowerCase() !== 'default' ? cssEscape(token.value) : null;
  if (type === 'string') return token.kind === 'string' ? token.source : null;
  if (type === 'color') {
    const value = text(token), specified = serializeSpecifiedColor(value);
    if (specified == null) return null;
    return serializeComputedColor(colorForRendering(specified, options.currentColor)) ?? specified;
  }
  if (type === 'url') return token.kind === 'function' && token.name === 'url' ? token.source : null;
  if (type === 'image') return options.supports?.('background-image', text(token)) && !(token.kind === 'ident' && token.value.toLowerCase() === 'none') ? text(token) : null;
  if (type === 'transform-function') return token.kind === 'function' && options.supports?.('transform',token.source) ? token.source : null;
  return null;
}

/** Null denotes invalid; empty string remains a valid universal value. */
export function registeredPropertyValue(syntax, input, options = {}) {
  const value = trimCSSWhitespace(input), parsed = parseCSSComponentValues(value);
  if (!parsed || parsed.pending || parsed.tokens.length === 1 && parsed.tokens[0].kind === 'ident' && wide.has(parsed.tokens[0].value.toLowerCase())) return null;
  if (options.initial && parsed.tokens.some(dependsOnContext)) return null;
  if (syntax.universal) return value;
  const tokens = parsed.tokens;
  if (!tokens.length) return null;
  for (const component of syntax.components) {
    if (component.type === 'transform-list') {
      if (tokens.every(token => token.kind === 'function') && options.supports?.('transform', value)) return value;
      continue;
    }
    const values = [];
    let valid = true;
    for (let i = 0; i < tokens.length; i++) {
      if (component.multiplier === '#' && i % 2) {
        if (tokens[i].kind !== ',') {valid = false; break;}
        continue;
      }
      const result = single(tokens[i], component, options);
      if (result === null) {valid = false; break;}
      values.push(result);
    }
    if (!valid || !component.multiplier && values.length !== 1 || component.multiplier === '#' && tokens.length % 2 === 0) continue;
    return values.join(component.multiplier === '#' ? ', ' : ' ');
  }
  return null;
}
