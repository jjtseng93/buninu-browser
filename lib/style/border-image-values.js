import {parseCSSComponentValues} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {backgroundImageToken} from './background-values.js';
import {lengthPercentage} from './sizing-values.js';
import {compressMargin} from './margin-values.js';

export const borderImageDefaults=Object.freeze({
  'border-image-source':'none','border-image-slice':'100%','border-image-width':'1',
  'border-image-outset':'0','border-image-repeat':'stretch'
});
export const borderImageParts=Object.freeze(Object.keys(borderImageDefaults));
const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
const repeats=new Set(['repeat','round','space','stretch']);
const word=t=>t?.kind==='ident'?t.value.toLowerCase():null;
const isRepeat=t=>repeats.has(word(t));

function numeric(name,t,resolve) {
  if(name==='border-image-width'&&word(t)==='auto')return 'auto';
  if(t.kind==='number')return Number(t.value)>=0?String(Number(t.value)):null;
  if(t.kind!=='dimension'&&t.kind!=='function')return null;
  const n=typedCSSNumericValue(t,resolve);
  if(n){
    const axes=Object.keys(n.type).filter(axis=>n.type[axis]);
    if(axes.length>1||axes.length&&n.type[axes[0]]!==1)return null;
    const axis=axes[0];
    if(axis&&axis!=='length'&&axis!=='percent')return null;
    if(axis==='length'&&name==='border-image-slice'||axis==='percent'&&name==='border-image-outset')return null;
    if(t.kind==='dimension'&&n.value<0)return null;
    if(resolve&&Number.isFinite(n.value))return Math.max(0,+n.value.toPrecision(6))+(axis==='length'?'px':axis?'%':'');
    return t.kind==='dimension'?Number(t.value)+t.unit.toLowerCase():t.source;
  }
  // Only width accepts a sum with a percentage basis and a length.
  return name==='border-image-width'?lengthPercentage(t):null;
}

// Parse one contiguous side list. A single fill can precede or follow all
// the slices, never split them. Reuse this for both shorthand and longhand.
function sides(name,tokens,start,resolve) {
  const slice=name==='border-image-slice';
  let i=start,fill=slice&&word(tokens[i])==='fill';
  if(fill)i++;
  const parts=[];
  while(i<tokens.length&&parts.length<4){
    const part=numeric(name,tokens[i],resolve);
    if(part===null)break;
    parts.push(part);
    i++;
  }
  if(!parts.length)return null;
  if(slice&&!fill&&word(tokens[i])==='fill'){fill=true;i++;}
  return {next:i,value:compressMargin(parts)+(fill?' fill':'')};
}
function repeat(tokens,i) {
  if(!isRepeat(tokens[i]))return null;
  const a=word(tokens[i++]),b=isRepeat(tokens[i])?word(tokens[i++]):a;
  return {next:i,value:a===b?a:a+' '+b};
}
export function serializeBorderImage(values) {
  const [source,slice,width,outset,repeat]=values;
  if(values.some(v=>wide.has(v)))return values.every(v=>v===source)?source:null;
  return source+' '+slice+' / '+width+' / '+outset+' '+repeat;
}
function shorthand(tokens) {
  const values={...borderImageDefaults};
  let source=false,repetition=false,slices=false;
  for(let i=0;i<tokens.length;){
    if(!repetition&&isRepeat(tokens[i])){
      const part=repeat(tokens,i);
      values['border-image-repeat']=part.value;i=part.next;repetition=true;continue;
    }
    if(!source){
      const image=backgroundImageToken(tokens[i]);
      if(image!==null){values['border-image-source']=image;i++;source=true;continue;}
    }
    if(slices)return null;
    const slice=sides('border-image-slice',tokens,i);
    if(!slice)return null;
    values['border-image-slice']=slice.value;
    slices=true;i=slice.next;
    if(tokens[i]?.kind!=='/')continue;
    i++;
    if(tokens[i]?.kind!=='/'){
      const width=sides('border-image-width',tokens,i);
      if(!width)return null;
      values['border-image-width']=width.value;i=width.next;
    }
    if(tokens[i]?.kind!=='/')continue;
    const outset=sides('border-image-outset',tokens,i+1);
    if(!outset)return null;
    values['border-image-outset']=outset.value;i=outset.next;
  }
  return values;
}

const normalize=cacheSpecifiedValue((name,input,allowPending)=>{
  const parsed=parseCSSComponentValues(input,false,true);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?String(input).trim():null;
  const {tokens}=parsed;
  if(tokens.length===1&&wide.has(word(tokens[0])))return word(tokens[0]);
  if(name==='border-image-source')return tokens.length===1?backgroundImageToken(tokens[0]):null;
  if(name==='border-image'){
    const values=shorthand(tokens);
    return values?serializeBorderImage(Object.values(values)):null;
  }
  const part=name==='border-image-repeat'?repeat(tokens,0):sides(name,tokens,0);
  return part?.next===tokens.length?part.value:null;
});
export function normalizeBorderImage(name,input,allowPending=true) {
  if(name!=='border-image'&&!Object.hasOwn(borderImageDefaults,name))return undefined;
  return normalize(name,input,allowPending);
}
export function expandBorderImage(name,input,allowPending=true) {
  const value=normalizeBorderImage(name,input,allowPending);
  if(value==null)return value;
  if(name!=='border-image')return [{name,value}];
  if(wide.has(value))return borderImageParts.map(name=>({name,value}));
  const parsed=parseCSSComponentValues(value);
  if(parsed.pending)return borderImageParts.map(part=>({name:part,value,pendingBorder:name}));
  return Object.entries(shorthand(parsed.tokens)).map(([name,value])=>({name,value}));
}

export function computedBorderImageValue(name,value,resolve) {
  if(value===borderImageDefaults[name]||name==='border-image-repeat'||name==='border-image-source')return value;
  const tokens=parseCSSComponentValues(value)?.tokens;
  return tokens&&sides(name,tokens,0,resolve)?.value;
}
