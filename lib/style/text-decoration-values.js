import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {lineComponent} from './border-values.js';
import {lengthOrPercentage} from './sizing-values.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

const wide=new Set(['inherit','initial','unset','revert','revert-layer']);
const fields=['text-decoration-line','text-decoration-thickness','text-decoration-style','text-decoration-color'];
const initial=['none','auto','solid','currentcolor'];
const lines=['underline','overline','line-through','blink'];
const exclusive=['none','spelling-error','grammar-error'];
const styles=['solid','double','dotted','dashed','wavy'];
const lengths=['auto','from-font','thin','medium','thick'];
const names=new Map([...fields,'text-decoration-inset'].map(name=>[name,[name]]));
names.set('text-decoration',fields);
export const decorationLonghands=name=>names.get(name);
const word=token=>token?.kind==='ident'?token.value.toLowerCase():'';
const thickness=token=>lengths.includes(word(token))?word(token):lengthOrPercentage(token,true);

function lineList(tokens) {
  const values=tokens.map(word);
  if(values.length===1&&exclusive.includes(values[0]))return values[0];
  const ordered=lines.filter(line=>values.includes(line));
  return ordered.length===values.length?ordered.join(' '):null;
}
function inset(tokens) {
  if(tokens.length===1&&word(tokens[0])==='auto')return 'auto';
  if(tokens.length>2)return null;
  const [a,b=a]=tokens.map(token=>lengthOrPercentage(token,true));
  return a===null||b===null?null:a===b?a:a+' '+b;
}
function longhand(name,tokens) {
  if(name==='text-decoration-line')return lineList(tokens);
  if(name==='text-decoration-inset')return inset(tokens);
  if(tokens.length!==1)return null;
  const token=tokens[0];
  if(name==='text-decoration-thickness')return thickness(token);
  if(name==='text-decoration-style')return styles.includes(word(token))?word(token):null;
  return lineComponent('color',token);
}

function shorthand(tokens) {
  const parts=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i],keyword=word(token);
    let index,value;
    if(lines.includes(keyword)||exclusive.includes(keyword)) {
      // The line set is a single component of the unordered shorthand.
      // Other components cannot separate two of its keywords.
      const first=i;
      while(lines.includes(word(tokens[i+1])))i++;
      index=0;
      value=lineList(tokens.slice(first,i+1));
    } else if(styles.includes(keyword)) {
      index=2;value=keyword;
    } else {
      value=thickness(token);
      if(value!==null)index=1;
      else {index=3;value=lineComponent('color',token);}
    }
    if(value===null||parts[index]!==undefined)return null;
    parts[index]=value;
  }
  return initial.map((value,i)=>parts[i]??value);
}

export function serializeDecoration(values) {
  return values.filter((value,i)=>value!==initial[i]).join(' ')||'none';
}

export function expandDecoration(name,input,allowPending=true) {
  name=name.toLowerCase();
  const keys=names.get(name);
  if(!keys)return undefined;
  const text=trimCSSWhitespace(String(input)),parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?keys.map(key=>({name:key,value:text,pendingBorder:keys.length>1?name:undefined})):null;
  const tokens=parsed.tokens;
  if(tokens.length===1&&wide.has(word(tokens[0])))return keys.map(name=>({name,value:word(tokens[0])}));
  if(name==='text-decoration'){
    const values=shorthand(tokens);
    return values?keys.map((name,i)=>({name,value:values[i]})):null;
  }
  const value=longhand(name,tokens);
  return value===null?null:[{name,value}];
}

const normalize=cacheSpecifiedValue((name,value,allowPending)=>{
  const parts=expandDecoration(name,value,allowPending);
  if(!parts)return null;
  const first=parts[0];
  if(parts.length===1||first.pendingBorder||wide.has(first.value))return first.value;
  return serializeDecoration(parts.map(part=>part.value));
});
export const normalizeDecoration=(name,input,allowPending)=>names.has(name)?normalize(name,input,allowPending):undefined;
