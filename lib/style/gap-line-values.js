import {parseCSSComponentValues} from './css-value-tokens.js';
import {absoluteCSSNumericValue} from './animation-numeric-values.js';
import {lineComponent,computedBorderWidth} from './border-values.js';
import {serializeCSSNumber} from './cssom-number.js';
import {serializeResolvedColor,colorForRendering} from './specified-color.js';

// Keep repeat() groups intact. A repetition count may be enormous, and
// repeat(auto, ...) only gets its used count from the layout of a container.
export const lineParts=['width','style','color'];
const initial=['medium','none','currentcolor'];
const text=token=>token.source??token.value+(token.unit??'');
function split(tokens) {
  const groups=[[]];
  for(const token of tokens) {
    if(token.kind===',')groups.push([]);
    else groups.at(-1).push(token);
  }
  return groups;
}
function repeatCount(token,computed) {
  if(token.kind==='ident')return token.value.toLowerCase()==='auto'?'auto':null;
  if(token.kind==='number'&&/^\+?\d+$/.test(token.value)&&Number(token.value)>0)
    return String(Math.min(2147483647,token.value));
  if(token.kind!=='function')return null;
  const result=absoluteCSSNumericValue(token);
  if(!result||Object.values(result.type).some(Boolean))return null;
  return computed?String(Math.max(1,Math.min(2147483647,Math.round(result.value)||0))):token.source;
}

function parseList(tokens,read,computed=false) {
  const list=[];
  let auto=false;
  for(const item of split(tokens)) {
    let count=null,entries=[item];
    if(item.length===1&&item[0].name==='repeat') {
      const args=item[0].args;
      if(args[1]?.kind!==',')return null;
      count=repeatCount(args[0],computed);
      if(!count||auto&&count==='auto')return null;
      if(count==='auto')auto=true;
      entries=split(args.slice(2));
    }
    const values=[];
    for(const entry of entries) {
      if(!entry.length||entry.some(token=>token.name==='repeat'))return null;
      const value=read(entry);
      if(value==null)return null;
      values.push(value);
    }
    list.push({count,values});
  }
  return list;
}

const format=(count,values)=>count===null?values[0]:'repeat('+count+', '+values.join(', ')+')';
function component(kind,token) {
  // Relative RGB channels must retain their origin until computation.
  if(kind==='color'&&/^rgba?$/.test(token.name)&&token.args[0]?.value?.toLowerCase()==='from')
    return colorForRendering(token.source)?token.source:null;
  return lineComponent(kind,token);
}
function readRule(kind,tokens) {
  if(kind!=='line'){
    const value=tokens.length===1?component(kind,tokens[0]):null;
    return value===null?null:[value];
  }
  if(tokens.length>3)return null;
  const values=[];
  for(const token of tokens) {
    let index=0,value;
    while(index<3&&(value=component(lineParts[index],token))===null)index++;
    if(index===3||values[index]!==undefined)return null;
    values[index]=value;
  }
  return initial.map((value,i)=>values[i]??value);
}

export function parseRuleLines(kind,tokens) {
  const list=parseList(tokens,entry=>readRule(kind,entry));
  if(!list)return null;
  return list[0].values[0].map((_,index)=>list.map(({count,values})=>
    format(count,values.map(row=>row[index]))).join(', '));
}

const serializeLine=values=>values.filter((value,i)=>value!==initial[i]).join(' ')||'medium';
export function combineRuleLines(values) {
  // Independent longhands with mismatching structures cannot round-trip
  // through a shorthand, even when the expanded periods would coincide.
  const lists=values.map(value=>{
    const parsed=parseCSSComponentValues(value);
    return parsed&&!parsed.pending?parseList(parsed.tokens,row=>row.length===1?text(row[0]):null):null;
  });
  if(lists.some(list=>!list||list.length!==lists[0].length))return null;
  const output=[];
  for(const [i,{count,values:widths}] of lists[0].entries()){
    if(lists.some(list=>list[i].count!==count||list[i].values.length!==widths.length))return null;
    output.push(format(count,widths.map((_,j)=>serializeLine(lists.map(list=>list[i].values[j])))));
  }
  return output.join(', ');
}

// Like borders, a nonzero rule thinner than one device pixel paints
// a hairline. Larger widths snap downwards on our CSS pixel grid.
export function snappedRuleWidth(width) {
  return width <= 0 ? 0 : Math.max(1,Math.floor(width));
}
export function computedRuleLines(kind,value,style,resolve) {
  const tokens=parseCSSComponentValues(value)?.tokens;
  if(!tokens)return null;
  const list=parseList(tokens,entry=>{
    if(entry.length!==1)return null;
    const value=text(entry[0]);
    if(kind==='width'){
      const width=computedBorderWidth(value,token=>resolve(token,style));
      return width===null?null:serializeCSSNumber(snappedRuleWidth(width))+'px';
    }
    if(kind==='style'||value==='currentcolor')return value;
    return serializeResolvedColor(value,style.color,style.colorScheme);
  },true);
  return list?.map(({count,values})=>format(count,values)).join(', ')??null;
}
