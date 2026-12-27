import {borderImageDefaults,borderImageParts as imageParts,expandBorderImage} from './border-image-values.js';
import {colorForRendering} from './specified-color.js';
import {normalizeColorToken} from './background-values.js';
import {parseCSSComponentValues, trimCSSWhitespace} from './css-value-tokens.js';
import {normalizeTableValue,computedTableSpacing} from './table-values.js';
import {radiusCorners,radiusSides,borderRadiusParts} from './border-radius-values.js';
import {serializeComputedColor} from './cssom-color.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

const properties=/^border(?:-(top|right|bottom|left|(?:block|inline)(?:-start|-end)?))?(?:-(width|style|color))?$/;
const axes = {block:['block-start','block-end'], inline:['inline-start','inline-end']};

// Indices in top, right, bottom, left order. Keep logical declarations
// independent until the element's writing mode and direction are known.
export function borderAxisSides(style, axis) {
  const mode = style.writingMode;
  const vertical = mode === 'vertical-rl' || mode === 'vertical-lr' || mode === 'sideways-rl' || mode === 'sideways-lr';
  if (axis === 'block') return !vertical ? [0, 2] : mode.endsWith('-rl') ? [1, 3] : [3, 1];
  const rtl = (style.direction === 'rtl') !== (mode === 'sideways-lr');
  return vertical ? (rtl ? [2, 0] : [0, 2]) : (rtl ? [1, 3] : [3, 1]);
}
export function logicalCorner(style,block,inline){
  const a=borderAxisSides(style,'block')[block==='start'?0:1];
  const b=borderAxisSides(style,'inline')[inline==='start'?0:1];
  const top=a===0||b===0,right=a===1||b===1;
  return top?(right?1:0):(right?2:3);
}
const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
const styles=new Set(['none','hidden','solid','dashed','dotted','double','groove','ridge','inset','outset']);
const widths=new Map([['thin',1],['medium',3],['thick',5]]);
const strokeName = '-webkit-text-stroke';
const strokeParts = [strokeName + '-width', strokeName + '-color'];
const sides=['top','right','bottom','left'];

const text=token=>token.kind==='ident'?token.value.toLowerCase():token.kind==='hash'?`#${token.value}`
  :token.kind==='number'||token.kind==='dimension'?`${token.value}${token.unit??''}`:token.source;

function width(token) {
  if(token.kind==='ident')return widths.has(token.value.toLowerCase())?token.value.toLowerCase():null;
  if(!['number','dimension','function'].includes(token.kind))return null;
  return normalizeTableValue('border-spacing',text(token),false);
}
function color(token) {
  const value=text(token);
  // Bun can also return an unresolved system-color keyword. Keep feature
  // queries limited to colors the existing CPU painter can actually resolve.
  if(value==='currentcolor')return value;
  const rgba=value?colorForRendering(value):null;
  if(!/^rgba?\(/.test(rgba??''))return null;
  // Hex notation is a legacy sRGB color in CSSOM, including its 8-bit alpha.
  // Share the serializer used by computed colors so rounding preserves bytes.
  if(token.kind==='hash')return serializeComputedColor(rgba);
  // Opaque rgb()/rgba() colors share the legacy rgb() serialization. Preserve
  // named colors and other color spaces at specified-value time.
  return /^rgba?\(/i.test(value)&&/, 1\)$/.test(rgba)?rgba.replace(/^rgba\(/,'rgb(').replace(/, 1\)$/,')'):value;
}
export const lineComponent=(name,token)=>name==='width'?width(token):name==='style'
  ?token.kind==='ident'&&styles.has(token.value.toLowerCase())?token.value.toLowerCase():null
  :color(token);

/** Shared grammar for physical and logical borders, not border-image. */
export function normalizeBorderValue(name,input,allowPending=true) {
  name=name.toLowerCase();
  if(!properties.test(name))return undefined;
  return cachedBorderValue(name,input,allowPending);
}
/** Accent colors accept the same single color as a border side, plus auto. */
export function normalizeAccentColor(value, allowPending = true) {
  const parsed = parseCSSComponentValues(String(value));
  if (parsed?.tokens.length === 1 && parsed.tokens[0].kind === 'ident'
    && parsed.tokens[0].value.toLowerCase() === 'auto') return 'auto';
  return normalizeBorderValue('border-top-color', value, allowPending);
}
// CSS UI: auto stands alone. After a color the optional second color is
// the foreground of text covered by a block caret, defaulting to auto.
export function caretColorParts(input, allowPending = false) {
  const value = trimCSSWhitespace(String(input));
  const parsed = parseCSSComponentValues(value);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? [value] : null;
  const {tokens} = parsed;
  if (!tokens.length || tokens.length > 2) return null;
  const first = text(tokens[0]);
  if (first === 'auto' || wide.has(first)) return tokens.length === 1 ? [first] : null;
  const primary = normalizeColorToken(tokens[0]);
  if (!primary) return null;
  if (tokens.length === 1) return [primary];
  const secondary = text(tokens[1]) === 'auto' ? 'auto' : normalizeColorToken(tokens[1]);
  return secondary ? [primary, secondary] : null;
}
const cachedCaretColor = cacheSpecifiedValue((name, input, pending) =>
  caretColorParts(input, pending)?.join(' ') ?? null);
export function normalizeCaretColor(value, allowPending = true) {
  return cachedCaretColor('caret-color', value, allowPending);
}

// Keep auto and currentcolor symbolic through inheritance and animation.
// The existing bar caret has no text under it, so paints only the first color.
export function caretColorForPaint(style) {
  const primary = Array.isArray(style.caretColor) ? style.caretColor[0] : style.caretColor;
  return !primary || primary === 'auto' || primary === 'currentcolor' ? style.color : primary;
}

export function serializeCaretColor(style, resolved = true) {
  const pair = Array.isArray(style.caretColor);
  const first = resolved ? caretColorForPaint(style) : pair ? style.caretColor[0] : style.caretColor;
  const primary = serializeComputedColor(first);
  if (!pair) return primary;
  const secondary = style.caretColor[1];
  return primary + ' ' + serializeComputedColor(resolved && secondary === 'currentcolor' ? style.color : secondary);
}

const cachedBorderValue=cacheSpecifiedValue(borderValue);
function borderValue(name,input,allowPending) {
  const value=String(input).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g,''),parsed=parseCSSComponentValues(value);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?value:null;
  const {tokens}=parsed;
  if(tokens.length===1&&tokens[0].kind==='ident'&&wide.has(tokens[0].value.toLowerCase()))return tokens[0].value.toLowerCase();
  const [,side,kind]=properties.exec(name);
  if(kind) {
    const maximum = !side ? 4 : axes[side] ? 2 : 1;
    if(tokens.length<1||tokens.length>maximum)return null;
    const values=tokens.map(token=>lineComponent(kind,token));
    return values.includes(null)?null:values.join(' ');
  }
  if(tokens.length<1||tokens.length>3)return null;
  const seen=new Set(),values=[];
  for(const token of tokens) {
    const kind=['width','style','color'].find(kind=>lineComponent(kind,token)!==null);
    if(!kind||seen.has(kind))return null;
    seen.add(kind);values.push(lineComponent(kind,token));
  }
  return values.join(' ');
}

export function computedBorderWidth(value,resolve) {
  // A zero width needs neither unit resolution nor a border-spacing pair.
  if (value === "0px" || value === "0") return 0;
  if(widths.has(value))return widths.get(value);
  return computedTableSpacing(value,resolve)?.[0]??null;
}

/** The longhands affected by one of the implemented border shorthands. */
export function borderLonghands(name) {
  if(name==='border-image')return imageParts;
  if(name.startsWith('border-image-')&&Object.hasOwn(borderImageDefaults,name))return [name];
  if(name===strokeName)return strokeParts;
  if(strokeParts.includes(name))return [name];
  if(name==='border-radius')return radiusCorners;
  if(radiusSides.has(name))return radiusSides.get(name);
  if(radiusCorners.includes(name)||/^border-(start|end)-(start|end)-radius$/.test(name))return [name];
  const match=properties.exec(name);
  if(!match)return null;
  const [,side,kind]=match;
  const targets=side ? axes[side] ?? [side] : sides;
  return targets.flatMap(side=>(kind?[kind]:['width','style','color']).map(kind=>`border-${side}-${kind}`))
    .concat(name==='border'?imageParts:[]);
}

/** Expand before priority resolution, retaining pending substitution per longhand. */
export function expandBorderValue(name,input,allowPending=true) {
  name=name.toLowerCase();
  if(name.startsWith('border-image'))return expandBorderImage(name,input,allowPending);
  if (name === strokeName) {
    const parsed = parseCSSComponentValues(input);
    if (!parsed || !parsed.tokens.length) return null;
    if (parsed.pending) return allowPending ? strokeParts.map(name=>({name,value:input,pendingBorder:strokeName})) : null;
    const {tokens} = parsed;
    if (tokens.length === 1 && tokens[0].kind === 'ident' && wide.has(text(tokens[0])))
      return strokeParts.map(name=>({name,value:text(tokens[0])}));
    if (tokens.length > 2) return null;
    let w, c;
    for (const token of tokens) {
      const parsedWidth = width(token), parsedColor = color(token);
      if (w === undefined && parsedWidth !== null) w = parsedWidth === '0' ? '0px' : parsedWidth;
      else if (c === undefined && parsedColor !== null) c = parsedColor;
      else return null;
    }
    return [{name:strokeParts[0],value:w ?? 'initial'}, {name:strokeParts[1],value:c ?? 'initial'}];
  }
  const radii=borderRadiusParts(name,input,allowPending);
  if(radii!==undefined) {
    if(radii===null)return null;
    if((name==='border-radius'||radiusSides.has(name))&&Object.hasOwn(radii,name))return allowPending
      ?borderLonghands(name).map(key=>({name:key,value:radii[name],pendingBorder:name})):null;
    return Object.entries(radii).map(([name,value])=>({name,value}));
  }
  const value=normalizeBorderValue(name,input,allowPending);
  if(value===undefined||value===null)return value;
  const names=borderLonghands(name),parsed=parseCSSComponentValues(value);
  if(names.length===1)return [{name,value}];
  if(parsed.pending)return names.map(longhand=>({name:longhand,value,pendingBorder:name}));
  if(wide.has(value))return names.map(name=>({name,value}));
  const kind=/(width|style|color)$/.exec(name)?.[1];
  if(kind) {
    const [a,b=a,c=a,d=b]=parsed.tokens.map(token=>lineComponent(kind,token));
    return names.map((name,index)=>({name,value:[a,b,c,d][index]}));
  }
  const components={width:'medium',style:'none',color:'currentcolor'};
  for(const token of parsed.tokens) {
    const kind=['width','style','color'].find(kind=>lineComponent(kind,token)!==null);
    components[kind]=lineComponent(kind,token);
  }
  return names.map(name=>({name,value:name.startsWith('border-image-')?borderImageDefaults[name]:components[name.split('-').at(-1)]}));
}
