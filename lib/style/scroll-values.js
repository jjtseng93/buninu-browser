import {parseCSSComponentValues} from './css-value-tokens.js';
import {lengthOrPercentage} from './sizing-values.js';
import {compressMargin} from './margin-values.js';
import {borderAxisSides} from './border-values.js';

const wide=new Set(['inherit','initial','unset','revert','revert-layer']);
const sides=['top','right','bottom','left'];
const defaults={
  'scroll-initial-target':'none', 'scroll-snap-type':'none', 'scroll-snap-align':'none', 'scroll-snap-stop':'normal',
  'overscroll-behavior-x':'auto', 'overscroll-behavior-y':'auto', 'scroll-behavior':'auto',
};
const aliases=new Map();
export const scrollShorthands=new Map([['overscroll-behavior',['overscroll-behavior-x','overscroll-behavior-y']]]);
for(const property of ['scroll-margin','scroll-padding']){
  const names=sides.map(side=>property+'-'+side);
  scrollShorthands.set(property,names);
  for(const name of names)defaults[name]=property==='scroll-padding'?'auto':0;
  for(const axis of ['block','inline']){
    const logical=['start','end'].map(edge=>property+'-'+axis+'-'+edge);
    scrollShorthands.set(property+'-'+axis,logical);
    logical.forEach((name,index)=>aliases.set(name,{property,axis,index}));
  }
}
for(const axis of ['block','inline'])aliases.set('overscroll-behavior-'+axis,{axis});
export const scrollProperties=new Set([...Object.keys(defaults),...aliases.keys(),...scrollShorthands.keys()]);
const idl=Array.from(scrollProperties,name=>[name,name.replace(/-(.)/g,(_,c)=>c.toUpperCase())]);

function physical(name,style){
  const alias=aliases.get(name);
  if(!alias)return name;
  const axis=borderAxisSides(style,alias.axis);
  return alias.property?alias.property+'-'+sides[axis[alias.index]]:'overscroll-behavior-'+(axis[0]%2?'x':'y');
}

const hasPercent=token=>token.unit==='%'||token.args?.some(hasPercent);
function component(name,token){
  if(name.startsWith('scroll-margin'))return hasPercent(token)?null:lengthOrPercentage(token,true);
  const word=token.kind==='ident'?token.value.toLowerCase():null;
  if(name.startsWith('scroll-padding'))return word==='auto'?word:lengthOrPercentage(token,false);
  if(name.startsWith('overscroll-'))return ['auto','contain','none','chain'].includes(word)?word:null;
  if(name==='scroll-snap-align')return ['none','start','end','center'].includes(word)?word:null;
  if(name==='scroll-initial-target')return word==='none'||word==='nearest'?word:null;
  if(name==='scroll-behavior')return word==='smooth'||word==='auto'?word:null;
  return word==='normal'||word==='always'?word:null;
}
export function normalizeScroll(name,input,allowPending=true){
  if(!scrollProperties.has(name))return undefined;
  const text=String(input).trim(), parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?text:null;
  const {tokens}=parsed, first=tokens[0].kind==='ident'?tokens[0].value.toLowerCase():null;
  if(tokens.length===1&&wide.has(first))return first;
  if(name==='scroll-snap-type'){
    if(first==='none'&&tokens.length===1)return first;
    if(!['x','y','block','inline','both','pair'].includes(first)||tokens.length>2)return null;
    if(tokens.length===1)return first;
    const second=tokens[1].kind==='ident'&&tokens[1].value.toLowerCase();
    return second==='mandatory'?first+' mandatory':second==='proximity'?first:null;
  }
  const count=scrollShorthands.get(name)?.length??(name==='scroll-snap-align'?2:1);
  if(tokens.length>count)return null;
  const parts=tokens.map(token=>component(name,token));
  return parts.includes(null)?null:compressMargin(parts);
}
export function expandScroll(name,input,allowPending=true){
  name=name.toLowerCase();
  const names=scrollShorthands.get(name);
  if(!names)return undefined;
  const value=normalizeScroll(name,input,allowPending);
  if(value===null)return null;
  const parsed=parseCSSComponentValues(value);
  if(parsed.pending)return names.map(key=>({name:key,value,pendingBorder:name}));
  const [top,right=top,bottom=top,left=right]=wide.has(value)?[value]:parsed.tokens.map(token=>component(name,token));
  const parts=[top,right,bottom,left];
  return names.map((name,i)=>({name,value:parts[i]}));
}

// Values are sparse and copy-on-write. Ordinary boxes don't need another
// per-element structure. Keep percentages unresolved until the scrollport is known.
export function applyScroll(style,name,value,parent,computedLength){
  const parts=expandScroll(name,value,false);
  if(parts){
    for(const part of parts)applyScroll(style,part.name,part.value,parent,computedLength);
    return;
  }
  name=physical(name,style);
  if(wide.has(value))value=value==='inherit'?parent?.scroll?.[name]??defaults[name]:defaults[name];
  else if(name.startsWith('scroll-margin')||name.startsWith('scroll-padding')&&value!=='auto'){
    const padding=name.startsWith('scroll-padding');
    value=computedLength(value,style,padding);
    if(!Number.isFinite(value)&&!value?.unit)return;
    if(padding&&typeof value==='number')value=Math.max(0,value);
  }
  if(!Object.is(style.scroll?.[name]??defaults[name],value))style.scroll=Object.freeze({...style.scroll,[name]:value});
}
function serialize(style,name,length){
  const parts=scrollShorthands.get(name);
  if(parts)return compressMargin(parts.map(key=>serialize(style,key,length)));
  const key=physical(name,style);
  return length(style.scroll?.[key]??defaults[key]);
}
let initial;
export function scrollSnapshot(style,length){
  if(!style.scroll&&initial)return initial;
  const fields={};
  for(const [name,field] of idl)fields[field]=serialize(style,name,length);
  if(!style.scroll)initial=fields;
  return fields;
}

// Apply the boundary policy even with zero overflow. A single-axis
// scrollport leaves its other axis available to ancestor scrollports.
export function blocksScrollChain(box,axis){
  if(!box.scroll)return false;
  if(box.user&&!box.user[axis]&&box.user[axis==='x'?'y':'x'])return false;
  const policy=box.scroll['overscroll-behavior-'+axis];
  return policy==='contain'||policy==='none';
}
