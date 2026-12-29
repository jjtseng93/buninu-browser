import {trimCSSWhitespace,decodeCssString} from './css-value-tokens.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeSpecifiedColor, colorForRendering} from './specified-color.js';
import {serializeComputedColor} from './cssom-color.js';
import {cssEscape,serializeCssString} from './css-escape.js';
import {computedImageList} from './background-values.js';
import {serializeCSSNumber} from './cssom-number.js';

import {registeredValueTokens} from './registered-value-tokens.js';
import {registeredTransform} from './registered-transform.js';

const wide = new Set('initial inherit unset revert revert-layer'.split(' '));
const numericTypes = new Map(Object.entries({length:'length',percentage:'percent',number:'',integer:'',angle:'angle',time:'time',resolution:'resolution'}));
const suffix = {length:'px',percent:'%',angle:'deg',time:'s',resolution:'dppx'};
const elementRelative = /^(?:r?(?:em|ex|cap|ch|ic|lh)|cq(?:w|h|i|b|min|max))$/i;
const dependsOnContext = token => token.kind === 'dimension' && elementRelative.test(token.unit)
  || token.kind === 'ident' && token.value.toLowerCase() === 'currentcolor'
  || token.args?.some(dependsOnContext);
const numberText = value => String(Object.is(value, -0) ? 0 : value);

function text(token) {
  if (token.source !== undefined) return token.source;
  if (token.kind === 'ident') return cssEscape(token.value);
  if (token.kind === 'hash') return '#' + token.value;
  return token.value + (token.unit ?? '');
}

function numericValue(token, type, resolveRelative, format = numberText) {
  if (!['number','dimension','function'].includes(token.kind)) return null;
  const result = typedCSSNumericValue(token, resolveRelative);
  if (!result) return type === 'length-percentage' ? mixedLengthPercentage(token,resolveRelative,format) : null;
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
  return (type === 'integer' ? numberText(value) : format(value)) + (suffix[dimension] ?? (type === 'length' || type === 'length-percentage' ? 'px' : ''));
}

// Only the percentage/length union needs a two-coefficient result. Delegate
// homogeneous subexpressions to the existing numeric evaluator and keep sums
// symbolic until layout supplies a percentage reference size.
function mixedLengthPercentage(token, resolveRelative, format) {
  let unresolved = false;
  const relative = token => token.kind === 'dimension' && /^(?:r?(?:em|ex|cap|ch|ic|lh)|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max))$/i.test(token.unit)
    || token.args?.some(relative);
  function evaluate(token, depth=0) {
    if (depth>128) return null;
    const simple=typedCSSNumericValue(token,resolveRelative);
    if(simple){
      const keys=Object.keys(simple.type).filter(key=>simple.type[key]);
      if(!Number.isFinite(simple.value)) {
        // A missing viewport is not a zero viewport. Keep the length symbolic
        // while still checking every operator's dimensions below.
        if (!resolveRelative && keys.length===1 && keys[0]==='length' && simple.type.length===1 && relative(token)) {
          unresolved = true;
          return {px:NaN,percent:0};
        }
        return null;
      }
      if(!keys.length)return {number:simple.value};
      if(keys.length!==1||simple.type[keys[0]]!==1)return null;
      if(keys[0]==='length')return {px:simple.value,percent:0};
      if(keys[0]==='percent')return {px:0,percent:simple.value};
      return null;
    }
    if(!(token.kind==='function'&&token.name==='calc'||token.kind==='block'&&token.bracket==='('))return null;
    const tokens=token.args;let at=0;
    const product=()=>{
      let left=evaluate(tokens[at++]??{},depth+1);
      while(left&&(tokens[at]?.kind==='*'||tokens[at]?.kind==='/')){
        const divide=tokens[at++].kind==='/';
        const right=evaluate(tokens[at++]??{},depth+1);
        if(!right)return null;
        if(divide){
          if(right.number===undefined||right.number===0)return null;
          left=left.number!==undefined?{number:left.number/right.number}:{px:left.px/right.number,percent:left.percent/right.number};
        }else if(left.number!==undefined&&right.number!==undefined)left={number:left.number*right.number};
        else if(left.number!==undefined||right.number!==undefined){
          const scalar=left.number??right.number,vector=left.number!==undefined?right:left;
          left={px:vector.px*scalar,percent:vector.percent*scalar};
        }else return null;
      }
      return left;
    };
    let left=product();
    while(left&&at<tokens.length){
      const operator=tokens[at++];
      if(!['+','-'].includes(operator.kind)||!operator.spaced)return null;
      const right=product();if(!right||(left.number!==undefined)!==(right.number!==undefined))return null;
      const sign=operator.kind==='+'?1:-1;
      left=left.number!==undefined?{number:left.number+sign*right.number}:{px:left.px+sign*right.px,percent:left.percent+sign*right.percent};
    }
    return left;
  }
  const value=evaluate(token);
  if(!value||value.number!==undefined)return null;
  if(unresolved && Number.isFinite(value.percent)) return text(token);
  if(!Number.isFinite(value.px)||!Number.isFinite(value.percent))return null;
  return `calc(${format(value.percent)}% ${value.px<0?'-':'+'} ${format(Math.abs(value.px))}px)`;
}

// <image> excludes a standalone none, but light-dark() accepts either an
// image or none in each branch. Validate both branches, not just the selected
// scheme, and retain the function until element style supplies that scheme.
function registeredImage(token, options, allowNone = false, depth = 0) {
  if (depth > 128) return null;
  if (token.kind === 'ident') return allowNone && token.value.toLowerCase() === 'none' ? 'none' : null;
  if (token.kind === 'function' && token.name === 'light-dark') {
    if (token.args.length !== 3 || token.args[1].kind !== ',') return null;
    const light = registeredImage(token.args[0], options, true, depth + 1);
    const dark = registeredImage(token.args[2], options, true, depth + 1);
    return light === null || dark === null ? null : `light-dark(${light}, ${dark})`;
  }
  return options.supports?.('background-image', text(token))
    ? computedImageList(text(token), options.currentColor, options.baseURL) : null;
}

function registeredColor(token,options){
  if(token.name==='light-dark'){
    if(token.args.length!==3||token.args[1].kind!==',')return null;
    const first=registeredColor(token.args[0],options),second=registeredColor(token.args[2],options);
    if(first==null||second==null)return null;
    const scheme=options.resolveScheme?.()??options.colorScheme;
    return scheme==='dark'?second:scheme==='light'?first:`light-dark(${first}, ${second})`;
  }
  const specified=serializeSpecifiedColor(text(token));
  if(specified==null)return null;
  // Modern color spaces retain their components. Rounding to an 8-bit
  // sRGB paint color loses gamut, hue and very small chroma differences.
  if(/^(?:oklch|lch|oklab|lab|color)\(/i.test(specified))return specified;
  return serializeComputedColor(colorForRendering(specified,options.currentColor,options.colorScheme))??specified;
}

function single(token, component, options, numeric) {
  if (!component.type) return token.kind === 'ident' && token.value === component.literal ? cssEscape(token.value) : null;
  const type = component.type;
  if (numericTypes.has(type) || type === 'length-percentage') return numeric(token, type, options.resolveRelative);
  if (type === 'custom-ident') return token.kind === 'ident' && !wide.has(token.value.toLowerCase()) && token.value.toLowerCase() !== 'default' ? cssEscape(token.value) : null;
  if (type === 'string') return token.kind === 'string' ? serializeCssString(decodeCssString(token.source)) : null;
  if (type === 'color') return registeredColor(token,options);
  if (type === 'url') return token.kind === 'function' && token.name === 'url'
    ? computedImageList(token.source,options.currentColor,options.baseURL) : null;
  if (type === 'image') return registeredImage(token, options);
  if (type === 'transform-function') return registeredTransform(token, numeric, options.resolveRelative);
  return null;
}

/** Null denotes invalid; empty string remains a valid universal value. */
export function registeredPropertyValue(syntax, input, options = {}) {
  const parsed = registeredValueTokens(input);
  if (!parsed || parsed.pending || parsed.tokens.length === 1 && parsed.tokens[0].kind === 'ident' && wide.has(parsed.tokens[0].value.toLowerCase())) return null;
  if (syntax.universal) return trimCSSWhitespace(parsed.source);
  if (options.initial && parsed.tokens.some(dependsOnContext)) return null;
  const tokens = parsed.tokens;
  if (!tokens.length) return null;
  const numeric = options.serializeNumber
    ? (token,type,relative) => numericValue(token,type,relative,options.serializeNumber) : numericValue;
  for (const component of syntax.components) {
    if (component.type === 'transform-list') {
      const transforms = tokens.map(token => registeredTransform(token, numeric, options.resolveRelative));
      if (transforms.every(value => value !== null)) return transforms.join(' ');
      continue;
    }
    const values = [];
    let valid = true;
    for (let i = 0; i < tokens.length; i++) {
      if (component.multiplier === '#' && i % 2) {
        if (tokens[i].kind !== ',') {valid = false; break;}
        continue;
      }
      const result = single(tokens[i], component, options, numeric);
      if (result === null) {valid = false; break;}
      values.push(result);
    }
    if (!valid || !component.multiplier && values.length !== 1 || component.multiplier === '#' && tokens.length % 2 === 0) continue;
    return values.join(component.multiplier === '#' ? ', ' : ' ');
  }
  return null;
}

/** Format only registered numeric CSSOM output. Internal substitution and
 * Typed OM keep the unrounded computed tokens; ordinary and universal custom
 * properties remain token streams, including their original number spelling. */
export function serializeRegisteredPropertyValue(syntax,value) {
  if (!syntax || syntax.universal || !syntax.components.some(component => numericTypes.has(component.type)
    || component.type === 'length-percentage' || component.type === 'transform-function' || component.type === 'transform-list')) return value;
  return registeredPropertyValue(syntax,value,{serializeNumber:serializeCSSNumber}) ?? value;
}
