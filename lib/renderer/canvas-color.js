import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {convertPixels} from './pixel-conversion.js';
import {colorForRendering,serializeSpecifiedColor} from '../style/specified-color.js';
import {serializeComputedColor} from '../style/cssom-color.js';
import {systemColor} from '../style/system-colors.js';

// CanvasKit silently substitutes black for unknown styles. Parse CSS first
// so invalid assignments preserve the previous paint (including shaders).
// Bun.color accepts a prefix, so check for a single CSS component.
export function canvasColor(value,currentColor){
  if(value[0]==='#'&&/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))return value;
  if(/^[a-z]+$/i.test(value)){
    const name=value.toLowerCase();
    if(name==='currentcolor')return currentColor?.()??'#000000';
    return systemColor(name)??Bun.color(value,'rgba');
  }
  // Common generated RGB strings need no token tree.
  if(/^rgba?\([\d.,%+\- e\t\r\n/]+\)$/i.test(value))return Bun.color(value,'rgba');
  let parsed=parseCSSComponentValues(value);
  // CSS closes an open function at end of input.
  if(!parsed&&/^[a-z]+\([^()]*$/i.test(value))parsed=parseCSSComponentValues(value+=')');
  if(parsed?.tokens.length!==1||parsed.pending)return null;
  const token=parsed.tokens[0];
  if(token.kind==='ident')return /^[a-z]+$/i.test(token.value)?canvasColor(token.value,currentColor):null;
  if(token.kind!=='function'&&token.kind!=='hash')return null;
  const color=colorForRendering(value,/\bcurrentcolor\b/i.test(value)?currentColor?.()??'#000000':null);
  return color?.startsWith('rgba(')?color:null;
}

// Canvas uses hex for opaque sRGB and CSSOM's short alpha for translucent sRGB.
export function canvasColorText(value){
  if(typeof value!=='string'||!value.startsWith('rgba('))return value;
  const color=serializeComputedColor(value);
  return color.startsWith('rgb(')?Bun.color(color,'hex'):color;
}

// The shim parses string colors through 8-bit sRGB. For a wide target,
// supply its internal Float32 RGBA representation in extended sRGB.
export function wideCanvasColor(value){
  if(!/^\s*color\(/i.test(value))return null;
  const text=serializeSpecifiedColor(value.trim());
  const match=/^color\(((?:display-p3|srgb)(?:-linear)?) ([^ ]+) ([^ ]+) ([^ ]+?)(?: \/ ([^ ]+))?\)$/.exec(text);
  if(!match)return null;
  const values=Float32Array.from([match[2],match[3],match[4],match[5]??1],x=>x==='none'?0:Number(x));
  if(!values.every(Number.isFinite))return null;
  const rgba=match[1]==='srgb'?values:new Float32Array(convertPixels(values,match[1],'srgb',true,true));
  // CanvasKit's style setter admits strings or objects marked as a paint.
  // Its fill/stroke implementation recognizes Float32Array as a solid color.
  rgba.pe=true;
  return {text,rgba};
}
