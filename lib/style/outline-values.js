import {lineComponent} from './border-values.js';
import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

const fields=['outline-width','outline-style','outline-color'];
const longhands=new Map([...fields,'outline-offset'].map(name=>[name,[name]]));
longhands.set('outline',fields);
const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
export const outlineLonghands=name=>longhands.get(name);

function offset(token) {
  if(token.kind==='ident')return token.value.toLowerCase()==='inset'?'inset':null;
  if(token.kind==='dimension'&&Number(token.value)<0) {
    const value=lineComponent('width',{...token,value:String(-Number(token.value))});
    return value===null?null:'-'+value;
  }
  return lineComponent('width',token);
}

function component(kind,token) {
  if(kind==='offset')return offset(token);
  if(kind!=='width'&&token.kind==='ident'&&token.value.toLowerCase()==='auto')return 'auto';
  const value=lineComponent(kind,token);
  return value==='hidden'?null:value;
}

function shorthand(tokens) {
  if(tokens.length>3)return null;
  let autos=0,width,style,color;
  for(const token of tokens) {
    if(token.kind==='ident'&&token.value.toLowerCase()==='auto') {
      autos++;
      continue;
    }
    const w=component('width',token),s=component('style',token);
    if(w!==null&&!width)width=w;
    else if(s!==null&&!style)style=s;
    else if(!color) {
      color=component('color',token);
      if(!color)return null;
    } else return null;
  }
  // CSS UI 4 assigns an ambiguous auto to both style and color.
  if(autos>Number(!style)+Number(!color))return null;
  return [width??'medium',style??(autos?'auto':'none'),color??'auto'];
}

export function serializeOutline([width,style,color]) {
  return [width==='medium'?'':width,style==='none'?'':style,color==='auto'?'':color]
    .filter(Boolean).join(' ')||'none';
}

export function expandOutline(name,input,allowPending=true) {
  const names=longhands.get(name);
  if(!names)return undefined;
  const text=trimCSSWhitespace(String(input)),parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?names.map(key=>({name:key,value:text,pendingBorder:names.length>1?name:undefined})):null;
  const tokens=parsed.tokens;
  if(tokens.length===1&&tokens[0].kind==='ident'&&wide.has(tokens[0].value.toLowerCase()))
    return names.map(name=>({name,value:tokens[0].value.toLowerCase()}));
  if(name!=='outline') {
    const value=tokens.length===1?component(name.slice(8),tokens[0]):null;
    return value===null?null:[{name,value}];
  }
  const values=shorthand(tokens);
  return values?fields.map((name,i)=>({name,value:values[i]})):null;
}

const normalize=cacheSpecifiedValue((name,value,allowPending)=>{
  const parts=expandOutline(name,value,allowPending);
  if(!parts)return null;
  const first=parts[0];
  if(parts.length===1||first.pendingBorder||wide.has(first.value))return first.value;
  return serializeOutline(parts.map(part=>part.value));
});
export const normalizeOutline=(name,input,allowPending)=>longhands.has(name)?normalize(name,input,allowPending):undefined;
