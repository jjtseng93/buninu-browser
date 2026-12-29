import {systemColor} from './system-colors.js';
import {parseCSSComponentValues} from './css-value-tokens.js';
import {hasRelativeCSSUnits, typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeDeferredCSSMath} from './css-math-serialization.js';
import {serializeComputedColor} from './cssom-color.js';

const rgbSpaces = new Set('srgb srgb-linear display-p3 display-p3-linear a98-rgb prophoto-rgb rec2020 xyz-d50 xyz-d65'.split(' '));
const polar = new Set(['hsl', 'hwb', 'lch', 'oklch']);
const labSpaces = new Set(['lab', 'lch', 'oklab', 'oklch']);
const keyword = token => token?.kind === 'ident' ? token.value.toLowerCase() : '';
const spaceName = token => keyword(token) === 'xyz' ? 'xyz-d65' : keyword(token);
const format = number => String(+number.toPrecision(6)).replace('Infinity', 'infinity');

// At specified-value time literal channels are clamped and scaled independently.
// A calculation retains its type and range until the color is computed.
function channel(token, {scale = 1, min = -Infinity, max = Infinity, hue = false, percent = false} = {}) {
  if (keyword(token) === 'none') return 'none';
  if (!token || !['number', 'dimension', 'function'].includes(token.kind)) return null;
  const result = typedCSSNumericValue(token);
  if (!result) return null;
  const types = Object.keys(result.type).filter(key => result.type[key]);
  const type = types[0];
  if (types.length > 1 || type && (result.type[type] !== 1 ||
      !(type === 'angle' && hue || type === 'percent' && !hue))) return null;
  if (token.kind === 'function') {
    if (hasRelativeCSSUnits(token)) return serializeDeferredCSSMath(token);
    return 'calc(' + format(result.value) + (type === 'angle' ? 'deg' : type === 'percent' ? '%' : '') + ')';
  }
  let value = result.value;
  if (type === 'percent') value *= scale / 100;
  if (hue) value = ((value % 360) + 360) % 360;
  return format(Math.max(min, Math.min(max, value))) + (percent ? '%' : '');
}

function functionalColor(token) {
  const {name, args} = token;
  const wide = name === 'color';
  const legacy = name === 'hsl' || name === 'hwb';
  let start = 0, prefix = '';
  if (wide) {
    const space = spaceName(args[0]);
    if (!rgbSpaces.has(space)) return null;
    start = 1;
    prefix = space + ' ';
  }
  const values = args.slice(start);
  if (values.length !== 3 && !(values.length === 5 && values[3].kind === '/')) return null;
  const lightness = name.startsWith('ok') ? 1 : 100;
  const chroma = name.startsWith('ok') ? 0.4 : polar.has(name) ? 150 : 125;
  const percent = {scale:100, min:0, percent:true};
  const axes = wide ? [{}, {}, {}] : legacy ? [{hue:true}, percent, percent] : [
    {scale:lightness, min:0, max:lightness},
    {scale:chroma, min:polar.has(name) ? 0 : -Infinity},
    polar.has(name) ? {hue:true} : {scale:chroma}
  ];
  const channels = axes.map((axis, i) => channel(values[i], axis));
  const alpha = values.length === 5 ? channel(values[4], {min:0, max:1}) : '1';
  if (channels.includes(null) || alpha === null) return null;
  return name + '(' + prefix + channels.join(' ') + (alpha === '1' ? '' : ' / ' + alpha) + ')';
}

function interpolation(tokens) {
  const space = spaceName(tokens[1]);
  if (!rgbSpaces.has(space) && !labSpaces.has(space) && !polar.has(space)) return null;
  if (tokens.length === 2) return space === 'oklab' ? '' : 'in ' + space;
  const method = keyword(tokens[2]);
  if (tokens.length !== 4 || !polar.has(space) || keyword(tokens[3]) !== 'hue' ||
      !['shorter', 'longer', 'increasing', 'decreasing'].includes(method)) return null;
  return 'in ' + space + (method === 'shorter' ? '' : ' ' + method + ' hue');
}

function colorStop(token) {
  if (!token) return null;
  if (token.kind === 'ident') {
    if (/[^\x00-\x7f]/.test(token.value)) return null;
    const name = keyword(token);
    return name === 'currentcolor' || systemColor(name) || Bun.color(name, 'rgba') ? name : null;
  }
  if (token.kind === 'hash') return serializeComputedColor(Bun.color('#' + token.value, 'rgba'));
  if (token.kind !== 'function') return null;
  if(token.name==='contrast-color'){
    const color=token.args.length===1&&colorStop(token.args[0]);
    return color?`contrast-color(${color})`:null;
  }
  if (token.name === 'color-mix') return mix(token.args);
  if (labSpaces.has(token.name) || token.name === 'color') return functionalColor(token);
  if ((token.name === 'hsl' || token.name === 'hwb') && token.args.some(t => keyword(t) === 'none')) return functionalColor(token);
  return serializeComputedColor(Bun.color(token.source, 'rgba'));
}

function mixParts(args) {
  const groups = [[]];
  for (const token of args) {
    if (token.kind === ',') groups.push([]);
    else groups.at(-1).push(token);
  }
  let method = '';
  if (keyword(groups[0][0]) === 'in') {
    method = interpolation(groups.shift());
    if (method === null) return null;
  }
  if (!groups.length) return null;
  const stops = [];
  for (const group of groups) {
    if (!group.length || group.length > 2) return null;
    let [color, weight] = group;
    if (weight && (color.unit === '%' || color.kind === 'function' && typedCSSNumericValue(color)?.type.percent)) [weight, color] = group;
    let percent = null;
    if (weight) {
      const numeric = typedCSSNumericValue(weight);
      if (numeric?.type.percent !== 1 || Object.values(numeric.type).filter(Boolean).length !== 1) return null;
      if (weight.kind !== 'function' && (numeric.value < 0 || numeric.value > 100)) return null;
      percent = Math.max(0, Math.min(100, numeric.value));
    }
    stops.push({color, weight, percent});
  }
  return {method, stops};
}

function mix(args) {
  const parts = mixParts(args);
  if (!parts) return null;
  const {method, stops} = parts;
  const hasMath = stops.some(stop => stop.weight?.kind === 'function');
  const missing = stops.filter(stop => !stop.weight).length;
  const total = stops.reduce((sum, stop) => sum + (stop.percent ?? 0), 0);
  const implicit = missing ? Math.max(0, 100 - total) / missing : 0;
  const uniform = !hasMath && stops.every(stop => (stop.percent ?? implicit) === 100 / stops.length);
  const serialized = [];
  for (const {color, weight, percent} of stops) {
    const text = colorStop(color);
    if (!text) return null;
    if (uniform || !weight && hasMath) serialized.push(text);
    else serialized.push(text + ' ' + (weight?.kind === 'function' ? channel(weight) : format(percent ?? implicit) + '%'));
  }
  if (method) serialized.unshift(method);
  return 'color-mix(' + serialized.join(', ') + ')';
}

export function serializeSpecifiedColor(value) {
  const parsed = parseCSSComponentValues(value);
  if (!parsed || parsed.tokens.length !== 1) return null;
  if (parsed.pending) return value;
  const token = parsed.tokens[0];
  // Relative colors carry channel references from their origin color.
  if (keyword(token.args?.[0]) === 'from') return Bun.color(value, 'rgba') ? value : null;
  return colorStop(token);
}

// The paint parser requires an explicit interpolation space and two stops.
// Keep the CSSOM spelling separate so its omitted defaults still paint. Fold
// multi-stop colors in their requested space, applying the total alpha once.
export function colorForRendering(value, currentColor, scheme) {
  if (typeof value !== 'string') return null;
  if (currentColor && /\bcurrentcolor\b/i.test(value)) value = value.replace(/\bcurrentcolor\b/gi, currentColor);
  const rgba = Bun.color(value, 'rgba');
  if (rgba) return rgba;
  if(/^contrast-color\(/i.test(value)){
    const parsed=parseCSSComponentValues(value);
    if(!parsed||parsed.tokens.length!==1||parsed.pending)return null;
    return renderContrast(parsed.tokens[0],scheme);
  }
  if (!/^color-mix\(/i.test(value)) {
    const color=systemColor(value,scheme);
    return color ? Bun.color(color,'rgba') : null;
  }
  const parsed = parseCSSComponentValues(value);
  if (!parsed || parsed.tokens.length !== 1 || parsed.pending) return null;
  return renderMix(parsed.tokens[0],scheme);
}

// CSS Color 5 §contrast-color. Compare black and white on a solid
// background using linearized sRGB relative luminance, preferring white
// on an exact tie. The input's alpha does not select a backdrop.
function renderContrast(token,scheme){
  if(token.args.length!==1)return null;
  const arg=token.args[0],value=arg.name==='contrast-color'?renderContrast(arg,scheme)
    :arg.name==='color-mix'?renderMix(arg,scheme):colorStop(arg);
  if(!value)return null;
  const rgba=Bun.color(systemColor(value,scheme)??value,'[rgba]');
  if(!rgba)return null;
  const [r,g,b]=rgba.map(byte=>{
    const c=byte/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  const luminance=.2126*r+.7152*g+.0722*b;
  return (luminance+.05)/.05>1.05/(luminance+.05)?'rgba(0, 0, 0, 1)':'rgba(255, 255, 255, 1)';
}

function renderMix(token,scheme) {
  const parts = mixParts(token.args);
  if (!parts || parts.stops.some(stop => stop.percent !== null && !Number.isFinite(stop.percent))) return null;
  const method = parts.method || 'in oklab';
  const sum = parts.stops.reduce((total, stop) => total + (stop.percent ?? 0), 0);
  const missing = parts.stops.filter(stop => !stop.weight).length;
  const implicit = missing ? Math.max(0, 100 - sum) / missing : 0;
  let mixed, total = 0;
  for (const {color, percent} of parts.stops) {
    const paint = color.name === 'color-mix' ? renderMix(color,scheme)
      :color.name==='contrast-color'?renderContrast(color,scheme):colorStop(color);
    if (!paint) return null;
    const weight = percent ?? implicit;
    if (!weight) continue;
    total += weight;
    mixed = mixed ? Bun.color('color-mix(' + method + ', ' + mixed + ', ' + paint + ' ' + (100*weight/total) + '%)', 'rgba') : paint;
    if (!mixed) return null;
  }
  if (!total) return 'rgba(0, 0, 0, 0)';
  if (total >= 100) return Bun.color(mixed,'rgba');
  return Bun.color('color-mix(in srgb, ' + mixed + ' ' + total + '%, transparent)', 'rgba');
}

// Keep sRGB mix arithmetic in floating point until CSSOM serialization.
// Converting the interpolation result to an 8-bit painter color first
// would turn an exact 50% channel into 128/255, for example.
function srgbChannels(token,currentColor) {
  if(token.name==='color-mix'){
    const parts=mixParts(token.args);
    if(parts?.method==='in srgb'){
      const {stops}=parts;
      const missing=stops.filter(stop=>!stop.weight).length;
      const sum=stops.reduce((total,stop)=>total+(stop.percent??0),0);
      const implicit=missing?Math.max(0,100-sum)/missing:0;
      const mix=[0,0,0];
      let alpha=0,total=0;
      for(const {color,percent} of stops){
        const rgba=srgbChannels(color,currentColor),weight=percent??implicit;
        if(!rgba||!Number.isFinite(weight))return null;
        for(let i=0;i<3;i++)mix[i]+=rgba[i]*rgba[3]*weight;
        alpha+=rgba[3]*weight;
        total+=weight;
      }
      if(!total)return null;
      return [...mix.map(c=>alpha?c/alpha:0),alpha/Math.max(100,total)];
    }
  }
  const value=token.kind==='hash'?'#'+token.value:token.source;
  if(!value)return null;
  const bytes=Bun.color(value.replace(/\bcurrentcolor\b/gi,currentColor),'[rgba]');
  return bytes?.map(n=>n/255)??null;
}
export function serializeResolvedColor(value,currentColor,scheme) {
  if(/^color\(/i.test(value)&&!value.slice(6).includes('(')){
    const specified=serializeSpecifiedColor(value);
    if(specified)return specified;
  }
  if(/^(?:rgba?\(\s*from\b|color-mix\(\s*in\s+srgb\s*,)/i.test(value)){
    const token=parseCSSComponentValues(value)?.tokens[0];
    const rgba=token&&srgbChannels(token,currentColor);
    if(rgba)return 'color(srgb '+rgba.slice(0,3).map(format).join(' ')+(rgba[3]===1?'':' / '+format(rgba[3]))+')';
  }
  return serializeComputedColor(colorForRendering(value,currentColor,scheme));
}
