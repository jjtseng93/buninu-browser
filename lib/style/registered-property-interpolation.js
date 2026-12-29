import {registeredPropertyValue} from './registered-property-values.js';
import {colorForRendering} from './specified-color.js';
import {serializeComputedColor} from './cssom-color.js';
import {parseCSSComponentValues} from './css-value-tokens.js';
import {combineRegisteredTransforms} from './registered-transform-interpolation.js';

const numeric = new Set(['number','integer','length','percentage','length-percentage','angle','time','resolution']);
const discrete = (a,b,t) => t < .5 ? a : b;

// Normalize against the whole grammar component before splitting a list.
// Commas inside a function are part of its value. Different list lengths
// or different alternatives in a union require discrete interpolation.
function items(component,value) {
  const text=registeredPropertyValue({universal:false,components:[component]},value);
  if(text==null)return null;
  if(!component.multiplier)return [text];
  return parseCSSComponentValues(text).tokens.filter(token=>token.kind!==',')
    .map(token=>token.source??token.value+token.unit);
}

function endpoints(syntax,from,to) {
  if(from==null||to==null||!syntax||syntax.universal)return null;
  for (const component of syntax.components) {
    const transform=component.type==='transform-function'||component.type==='transform-list';
    if(!numeric.has(component.type)&&component.type!=='color'&&!transform)continue;
    const a=items(component,from),b=items(component,to);
    // A function also satisfies <transform-list>. If a preceding union
    // alternative selected it as a single function, keep that distinction.
    if(transform&&!!a!==!!b)return null;
    if(a&&b&&a.length===b.length)return {component,a,b};
  }
  return null;
}

export const canInterpolateRegisteredProperty=(syntax,a,b)=>combine(syntax,a,b,.5,.5,false)!=null;

function combine(syntax,from,to,leftWeight,rightWeight,adding,concatenate=false) {
  const pair=endpoints(syntax,from,to);
  if(!pair)return null;
  const {component,a,b}=pair,single={universal:false,components:[{type:component.type}]};
  const values=[];
  for(let i=0;i<a.length;i++){
    if(component.type==='transform-function'||component.type==='transform-list'){
      const value=concatenate&&component.type==='transform-list'?a[i]+' '+b[i]:
        combineRegisteredTransforms(a[i],b[i],leftWeight,rightWeight,adding);
      if(!value)return null;
      values.push(value);
    }else if(component.type==='color'){
      const left=legacyColorChannels(colorForRendering(a[i])),right=legacyColorChannels(colorForRendering(b[i]));
      if(!left||!right)return null;
      const color=adding?addSRGB(left,right,leftWeight):interpolateSRGB(left,right,rightWeight);
      values.push(serializeComputedColor(color));
    }else{
      // Retain symbolic percentage and length coefficients until layout.
      const text=`calc((${a[i]}) * ${leftWeight} + (${b[i]}) * ${rightWeight})`;
      const value=registeredPropertyValue(single,text);
      if(value==null)return null;
      values.push(value.replace(/^calc\(([^ ]+%) \+ 0px\)$/,'$1'));
    }
  }
  return values.join(component.multiplier==='#'?', ':' ');
}

export function interpolateRegisteredProperty(syntax, from, to, progress) {
  if (progress === 0 || from === to) return from;
  if (progress === 1) return to;
  return combine(syntax,from,to,1-progress,progress,false)??discrete(from,to,progress);
}

export function addRegisteredProperty(syntax,base,value,count=1,concatenate=false) {
  if(!count||!Number.isFinite(count))return value;
  return combine(syntax,base,value,count,1,true,concatenate)??value;
}

function addSRGB(left,right,count){
  const alpha=Math.min(1,left[3]*count+right[3]);
  const channels=left.slice(0,3).map((channel,i)=>Math.min(255,Math.round(alpha
    ?(channel*left[3]*count+right[i]*right[3])/alpha:0)));
  return `rgba(${channels.join(', ')}, ${alpha})`;
}

// Legacy CSS colors interpolate in premultiplied sRGB. Cache the channel
// tuples on a transition, so its per-frame work does not parse CSS again.
export function interpolateSRGB(left,right,progress) {
  const alpha = left[3] + (right[3]-left[3])*progress;
  const colors = left.slice(0,3).map((channel,i) => Math.max(0,Math.min(255,Math.round(alpha
    ? (channel*left[3]*(1-progress)+right[i]*right[3]*progress)/alpha : 0))));
  return `rgba(${colors.join(', ')}, ${Math.max(0,Math.min(1,alpha))})`;
}

// Unpack an existing renderer color. In particular a retargeted transition
// can start at an intermediate alpha that must not be quantized again.
export function legacyColorChannels(rendered) {
  const match = /^rgba?\(([^()]*)\)$/.exec(rendered ?? '');
  if (!match) return null;
  const values = match[1].split(',').map(Number);
  if (values.length === 3) values.push(1);
  return values.length === 4 && values.every(Number.isFinite) ? values : null;
}
