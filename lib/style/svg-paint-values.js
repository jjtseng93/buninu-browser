import {absoluteCSSNumericValue} from './animation-numeric-values.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {parseCSSComponentValues,decodeCssString} from './css-value-tokens.js';
import {serializeSpecifiedColor} from './specified-color.js';
import {lengthOrPercentage,computedSizingValue} from './sizing-values.js';
import {parsePathData,serializePathData} from '../render-tree/svg-path-data.js';

const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
const order=['fill','stroke','markers'];
const keywords=new Map([
  ['fill-rule',['nonzero','evenodd']],
  ['stroke-linecap',['butt','round','square']],
  ['stroke-linejoin',['miter','round','bevel','arcs','miter-clip']],
  ['shape-rendering',['auto','optimizespeed','crispedges','geometricprecision']],
  ['text-rendering',['auto','optimizespeed','optimizelegibility','geometricprecision']],
  ['color-interpolation',['auto','srgb','linearrgb']],
]);
export const svgPaintFields=new Map([
  ['marker-start','markerStart'],['marker-mid','markerMid'],['marker-end','markerEnd'],
  ['shape-rendering','shapeRendering'],['text-rendering','textRendering'],
  ['paint-order','paintOrder'],['color-interpolation','colorInterpolation'],
]);
const properties=new Set([...keywords.keys(),...svgPaintFields.keys(),'marker','fill','stroke','d','path-length',
  'stroke-miterlimit','stroke-width','stroke-dasharray','stroke-dashoffset','fill-opacity','stroke-opacity']);

export function normalizeSVGPaint(name,input,allowPending){
  if(properties.has(name))return specified(name,input,allowPending);
}

// SVG lengths accept unitless user units. In a math expression the whole
// expression must be a number or a length-percentage, never their sum.
function numeric(token,percentage=false){
  if(!['number','dimension','function'].includes(token.kind))return;
  const n=absoluteCSSNumericValue(token);
  if(!Number.isFinite(n?.value))return;
  const units=Object.keys(n.type).filter(key=>n.type[key]);
  if(!units.length)return n.value;
  if(percentage&&units.length===1&&n.type.percent===1)return n.value/100;
}
function strokeLength(token,signed){
  const n=numeric(token);
  if(n===undefined)return lengthOrPercentage(token,signed);
  if(token.kind==='function')return 'calc('+n+')';
  return !signed&&n<0?null:String(n);
}
function paint(name,text,tokens){
  const marker=name.startsWith('marker');
  let prefix='';
  if(tokens[0].name==='url'){
    const raw=tokens[0].source.slice(4,-1).trim();
    const quoted=tokens[0].args.length===1&&tokens[0].args[0].kind==='string';
    if(!quoted&&/["'()\s]/.test(raw))return null;
    const value=quoted?decodeCssString(raw):raw;
    prefix='url("'+value.replace(/["\\]/g,'\\$&')+'")';
    if(tokens.length===1)return prefix;
    if(marker||tokens.length!==2)return null;
    prefix+=' ';
    text=text.slice(tokens[0].source.length).trim();
  }
  const last=tokens.at(-1);
  if(tokens.length!==(prefix?2:1))return null;
  const word=last.kind==='ident'?last.value.toLowerCase():null;
  if(word==='none')return prefix+word;
  if(marker)return null;
  if(!prefix&&(word==='context-fill'||word==='context-stroke'))return word;
  const color=serializeSpecifiedColor(text);
  return color?prefix+color:null;
}
const specified=cacheSpecifiedValue((name,input,allowPending)=>{
  const text=String(input).trim();
  const parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?text:null;
  const {tokens}=parsed,first=tokens[0];
  const single=tokens.length===1&&first.kind==='ident'?first.value.toLowerCase():null;
  if(wide.has(single))return single;
  if(name==='d'){
    if(single==='none')return single;
    if(tokens.length!==1||first.name!=='path'||first.args.length!==1||first.args[0].kind!=='string')return null;
    const path=parsePathData(decodeCssString(first.args[0].source),true);
    return path?.length?'path("'+serializePathData(path)+'")':null;
  }
  if(name==='path-length'){
    if(single==='none')return single;
    if(tokens.length!==1||text.includes('%'))return null;
    return lengthOrPercentage(first,false);
  }
  if(keywords.has(name))return keywords.get(name).includes(single)?single:null;
  if(name==='paint-order'){
    if(single==='normal')return single;
    const list=tokens.map(t=>t.kind==='ident'&&t.value.toLowerCase());
    if(list.length>3||!list.every(v=>order.includes(v))||new Set(list).size!==list.length)return null;
    // Drop suffixes implied by the default order of the remaining phases.
    return list.length===1||list[1]===order.find(v=>v!==list[0])?list[0]:list.slice(0,2).join(' ');
  }
  if(name==='stroke-dasharray'){
    if(single==='none')return single;
    const values=[];
    let needValue=true;
    for(const token of tokens){
      if(token.kind===','){
        if(needValue)return null;
        needValue=true;
      }else{
        const value=strokeLength(token,false);
        if(value===null)return null;
        values.push(value);
        needValue=false;
      }
    }
    return needValue?null:values.join(', ');
  }
  if(name==='fill'||name==='stroke'||name.startsWith('marker'))return paint(name,text,tokens);
  if(tokens.length!==1)return null;
  if(name==='stroke-width'||name==='stroke-dashoffset')return strokeLength(first,name==='stroke-dashoffset');
  const opacity=name!=='stroke-miterlimit';
  const n=numeric(first,opacity);
  if(n===undefined||!opacity&&n<0&&first.kind!=='function')return null;
  return first.kind==='function'?'calc('+n+')':String(n);
});

export function svgNumber(value){
  return Number(value.startsWith('calc(')?value.slice(5,-1):value);
}
export function computedStrokeLength(value,resolve,signed=false){
  const n=svgNumber(value);
  if(Number.isFinite(n))return signed?n:Math.max(0,n);
  return signed?resolve(value):computedSizingValue(value,resolve);
}
export function computedDashArray(value,resolve){
  if(value==='none')return value;
  const values=[];
  for(const token of parseCSSComponentValues(value).tokens){
    if(token.kind===',')continue;
    const v=token.kind==='function'?token.source:token.value+token.unit;
    const length=computedStrokeLength(v,resolve);
    if(length==null)return;
    values.push(length);
  }
  return Object.freeze(values);
}
