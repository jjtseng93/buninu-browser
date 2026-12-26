import {colorForRendering} from './specified-color.js';
import {parseCSSComponentValues, trimCSSWhitespace} from './css-value-tokens.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeDeferredCSSMath} from './css-math-serialization.js';
import {serializeComputedColor} from './cssom-color.js';

const wide = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
const maximum = 3.4028234663852886e38;
const finite = value => Math.max(-maximum, Math.min(maximum, Number.isNaN(value) ? 0 : value));
const format = value => String(Object.is(value, -0) ? 0 : value);
const isLength = result => result?.type.length === 1
  && Object.entries(result.type).every(([type, exponent]) => !exponent || type === 'length' && exponent === 1);

function length(token) {
  if (token.kind === 'number') return Number(token.value) === 0 ? '0px' : null;
  if (!['dimension', 'function'].includes(token.kind) || !isLength(typedCSSNumericValue(token))) return null;
  return token.kind === 'function' ? serializeDeferredCSSMath(token)
    : `${format(finite(Number(token.value)))}${token.unit.toLowerCase()}`;
}

function color(token) {
  const value = token.kind === 'ident' ? token.value.toLowerCase()
    : token.kind === 'hash' ? `#${token.value}` : token.kind === 'function' ? token.source : null;
  if (value === 'currentcolor') return value;
  const rgba = value && colorForRendering(value);
  if (!/^rgba?\(/.test(rgba ?? '')) return null;
  return token.kind === 'ident' ? value : serializeComputedColor(rgba);
}

// CSS Backgrounds 3: [<color>? && <length>{2,4} && inset?]#.
// The length group must be contiguous; color/inset cannot interrupt it.
function layers(tokens) {
  const groups = [[]];
  for (const token of tokens) token.kind === ',' ? groups.push([]) : groups.at(-1).push(token);
  const result = [];
  for (const group of groups) {
    const lengths = [];
    let shade = null, inset = false, ended = false;
    for (const token of group) {
      const value = length(token);
      if (value !== null) {
        if (ended || lengths.length === 4 || lengths.length === 2 && token.kind !== 'function' && Number(token.value) < 0) return null;
        lengths.push(value);
      } else {
        if (lengths.length) ended = true;
        if (token.kind === 'ident' && token.value.toLowerCase() === 'inset') {
          if (inset) return null;
          inset = true;
        } else {
          const value = color(token);
          if (shade !== null || value === null) return null;
          shade = value;
        }
      }
    }
    if (lengths.length < 2) return null;
    result.push({lengths, color: shade, inset});
  }
  return result;
}

const validTextLayer=shadow=>!shadow.inset&&shadow.lengths.length<=3;

export function specifiedDropShadow(tokens) {
  const shadows = layers(tokens);
  if (shadows?.length !== 1) return null;
  const [shadow] = shadows;
  if (!validTextLayer(shadow)) return null;
  return [shadow.color, ...shadow.lengths].filter(Boolean).join(' ');
}

/** undefined: unrelated; null: invalid; string: canonical or pending. */
export function normalizeBoxShadow(name, input, allowPending = true) {
  name=name.toLowerCase();
  const textShadow=name==='text-shadow';
  if(!textShadow&&name!=='box-shadow'&&!shadowLonghands.has(name))return undefined;
  const text = trimCSSWhitespace(String(input)), parsed = parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? text : null;
  if(!textShadow&&name!=='box-shadow'){
    if(parsed.tokens.length===1&&parsed.tokens[0].kind==='ident'&&wide.has(parsed.tokens[0].value.toLowerCase()))
      return parsed.tokens[0].value.toLowerCase();
    return longhand(shadowLonghands.get(name),parsed.tokens);
  }
  if (parsed.tokens.length === 1 && parsed.tokens[0].kind === 'ident') {
    const value = parsed.tokens[0].value.toLowerCase();
    return value === 'none' || wide.has(value) ? value : null;
  }
  const shadows = layers(parsed.tokens);
  if(textShadow&&shadows&&!shadows.every(validTextLayer))return null;
  return shadows?.map(shadow => [shadow.color, ...shadow.lengths, shadow.inset ? 'inset' : null].filter(Boolean).join(' ')).join(', ') ?? null;
}

/** Resolve the very same grammar for software paint and computed CSSOM. */
export function computedBoxShadows(value, resolveLength, textShadow = false, scheme) {
  if (value === 'none') return null;
  const parsed = parseCSSComponentValues(value);
  const shadows = parsed && !parsed.pending && layers(parsed.tokens);
  if (!shadows || textShadow && !shadows.every(validTextLayer)) return undefined;
  const result = [];
  for (const shadow of shadows) {
    const values = shadow.lengths.map(text => {
      const result = typedCSSNumericValue(parseCSSComponentValues(text).tokens[0], resolveLength);
      return isLength(result) ? finite(result.value) : undefined;
    });
    if (values.includes(undefined)) return undefined;
    const [x, y, blur = 0, spread = 0] = values;
    const currentColor = shadow.color === null || shadow.color === 'currentcolor';
    result.push(Object.freeze({x, y, blur: Math.max(0, blur), spread, inset: shadow.inset,
      color: currentColor ? null : colorForRendering(shadow.color,undefined,scheme),
      ...(currentColor ? {currentColor: true} : {})}));
  }
  return Object.freeze(result);
}

export function serializeBoxShadows(shadows, serializeLength) {
  return shadows?.map(shadow => [serializeComputedColor(shadow.color),
    ...[shadow.x, shadow.y, shadow.blur, shadow.spread].map(serializeLength),
    shadow.inset ? 'inset' : null].filter(Boolean).join(' ')).join(', ') || 'none';
}

// CSS Borders 4 §6. Offset controls how many layers paint. Keep each
// computed list intact so a later offset change can reveal unused entries.
export const shadowLonghands=new Map(['offset','blur','spread','color','position'].map(part=>['box-shadow-'+part,part]));

function longhand(part,tokens,resolve){
  const groups=[[]],list=[];
  for(const t of tokens)t.kind===','?groups.push([]):groups.at(-1).push(t);
  for(const row of groups){
    if(!row.length||row.length>(part==='offset'?2:1))return null;
    const token=row[0];
    const id=token.kind==='ident'?token.value.toLowerCase():'';
    if(part==='position'){
      if(id!=='outset'&&id!=='inset')return null;
      list.push(id);
    }else if(part==='color'){
      const value=color(token);
      if(value===null)return null;
      const rgba=value==='currentcolor'?null:colorForRendering(value);
      list.push(resolve?rgba:rgba&&groups.length>1?serializeComputedColor(rgba):value);
    }else if(part==='offset'&&id==='none'&&row.length===1){
      list.push(resolve?null:id);
    }else{
      const lengths=[];
      for(const item of row){
        const value=length(item);
        if(value===null||part==='blur'&&item.kind!=='function'&&Number(item.value)<0)return null;
        if(!resolve)lengths.push(item.kind==='number'?'0':value);
        else{
          const result=item.kind==='number'?0:typedCSSNumericValue(item,resolve)?.value;
          if(typeof result!=='number')return null;
          lengths.push(part==='blur'?Math.max(0,finite(result)):finite(result));
        }
      }
      list.push(!resolve?lengths.join(' '):part==='offset'?Object.freeze([lengths[0],lengths[1]??lengths[0]]):lengths[0]);
    }
  }
  return resolve?Object.freeze(list):list.join(', ');
}

const defaults=Object.freeze({offset:Object.freeze([null]),color:Object.freeze([null]),
  blur:Object.freeze([0]),spread:Object.freeze([0]),position:Object.freeze(['outset'])});
function shadowLists(style){
  if(style?.boxShadowLists)return style.boxShadowLists;
  const layers=style?.boxShadow;
  if(!layers?.length)return defaults;
  return {
    offset:Object.freeze(layers.map(s=>Object.freeze([s.x,s.y]))),
    color:Object.freeze(layers.map(s=>s.currentColor?null:s.color)),
    blur:Object.freeze(layers.map(s=>s.blur)),spread:Object.freeze(layers.map(s=>s.spread)),
    position:Object.freeze(layers.map(s=>s.inset?'inset':'outset')),
  };
}

export function applyShadowList(style,name,value,parent,resolve){
  const part=shadowLonghands.get(name);
  const list=value==='inherit'?shadowLists(parent)[part]:wide.has(value)?defaults[part]:
    longhand(part,parseCSSComponentValues(value).tokens,resolve);
  if(!list)return;
  const all=style.boxShadowLists=Object.freeze({...shadowLists(style),[part]:list});
  const {offset,color,blur,spread,position}=all;
  const layers=[];
  for(let i=0;i<offset.length;i++){
    if(!offset[i])continue;
    const [x,y]=offset[i],shade=color[i%color.length];
    layers.push(Object.freeze({x,y,blur:blur[i%blur.length],spread:spread[i%spread.length],
      inset:position[i%position.length]==='inset',color:shade,...(shade===null?{currentColor:true}:{})}));
  }
  style.boxShadow=layers.length?Object.freeze(layers):null;
}

export function serializeShadowLists(style,px){
  if(!style.boxShadowLists&&!style.boxShadow)return {
    boxShadowOffset:'none',boxShadowBlur:'0px',boxShadowSpread:'0px',
    boxShadowColor:serializeComputedColor(style.color),boxShadowPosition:'outset',
  };
  const {offset,color,blur,spread,position}=shadowLists(style);
  return {
    boxShadowOffset:offset.map(pair=>!pair?'none':pair[0]===pair[1]?px(pair[0]):pair.map(n=>n===0?'0':px(n)).join(' ')).join(', '),
    boxShadowBlur:blur.map(px).join(', '),boxShadowSpread:spread.map(px).join(', '),
    boxShadowColor:color.map(value=>serializeComputedColor(value??style.color)).join(', '),
    boxShadowPosition:position.join(', '),
  };
}
