import {attributeSyntax} from './attribute-syntax.js';
import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {serializeCssString} from './css-escape.js';
import {registeredValueTokens} from './registered-value-tokens.js';
import {registeredPropertyValue} from './registered-property-values.js';

// The taint of a custom property belongs to its element's computed token
// stream. Equal strings from an attribute and an authored declaration can
// have different provenance. Neither CSSOM nor JS sees the annotation.
const taintedNames=new WeakMap();
export const isAttributeTainted=(map,name)=>taintedNames.get(map)?.has(name)??false;
export function sameAttributeTaint(left,right){
  const a=taintedNames.get(left),b=taintedNames.get(right);
  if(!a?.size)return !b?.size;
  if(a.size!==b?.size)return false;
  for(const name of a)if(!b.has(name))return false;
  return true;
}
export function copyAttributeTaint(source,dest){
  const names=taintedNames.get(source);
  if(names?.size)taintedNames.set(dest,new Set(names));
}
export function setAttributeTaint(map,name,tainted){
  let names=taintedNames.get(map);
  if(!tainted){names?.delete(name);return;}
  if(!names)taintedNames.set(map,names=new Set());
  names.add(name);
}

// A URL cannot be assembled out of attribute data, including data that
// arrived through a custom-property alias. Other image layers may contain
// unrelated literal URLs. Test overlap in the substituted token stream.
export function attributeInURL(text,ranges){
  if(!text.includes('('))return false;
  const parsed=parseCSSComponentValues(text,true);
  if(!parsed)return true;
  function visit(tokens){
    for(const token of tokens){
      if(!token.args)continue;
      if(token.name&&/^(?:url|src|image|(?:-webkit-)?image-set)$/.test(token.name)&&
        (!ranges||ranges.some(([from,to])=>from<token.end&&to>token.start)))return true;
      if(visit(token.args))return true;
    }
    return false;
  }
  return visit(parsed.tokens);
}

function typedAttribute(syntax,raw,substitute,options){
  const parsed=registeredValueTokens(raw);
  if(!parsed)return null;
  const value=parsed.pending?substitute(parsed.source):trimCSSWhitespace(parsed.source);
  if(value==null||syntax.universal)return value;
  // A typed attribute substitutes specified tokens, before its consumer
  // resolves relative units, currentcolor or the value of a percentage.
  const typed=registeredPropertyValue(syntax,value,options);
  if(typed===null)return null;
  const tokens=parsed.pending?parseCSSComponentValues(value)?.tokens:parsed.tokens;
  if(tokens?.length===1){
    const [part]=tokens;
    if(part.kind==='dimension')return String(Number(part.value))+part.unit.toLowerCase();
    if(part.kind==='ident'||part.kind==='hash')return value;
  }
  return typed;
}

export function substituteAttribute(first,fallback,element,budget,substitute,options){
  const args=substitute(first);
  const parsed=args&&parseCSSComponentValues(args);
  const info=parsed&&attributeSyntax(parsed.tokens);
  if(!info||!element)return null;
  const name=element.namespaceURI==='http://www.w3.org/1999/xhtml'&&element.ownerDocument?.contentType==='text/html'
    ?info.name.replace(/[A-Z]/g,c=>c.toLowerCase()):info.name;
  const active=budget.attributes??=new Map();
  if(active.has(name)){
    // Invalidate every edge back to this attribute. Only the outer read
    // should use its fallback when the entire chain failed.
    let cycle=false;
    for(const [key,frame] of active){
      cycle ||= key===name;
      if(cycle)frame.cyclic=true;
    }
    return null;
  }
  const raw=element.getAttributeNS(null,name);
  if(raw===null||info.unknown)return fallback===null?(info.implicit?'""':null):substitute(fallback);
  if(info.unit==='raw-string')return serializeCssString(raw);
  const frame={cyclic:false};
  let value=null;
  active.set(name,frame);
  try{
    if(info.syntax)value=typedAttribute(info.syntax,raw,substitute,options);
    else{
      const tokens=parseCSSComponentValues(raw)?.tokens;
      if(tokens?.length===1&&tokens[0].kind==='number'){
        const number=Number(tokens[0].value);
        if(Number.isFinite(number))value=String(number)+(info.unit==='number'?'':info.unit);
      }
    }
  }finally{active.delete(name);}
  if(frame.cyclic)value=null;
  return value??(fallback===null?null:substitute(fallback));
}
