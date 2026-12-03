import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';

// Registration consumes a CSS declaration-value, including Syntax's EOF
// recovery. Keep this separate from strict ordinary-property validation.
export function registeredValueTokens(input) {
  let source='', quote='', comment=false;
  const stack=[], segments=[];
  let start=0;
  for(let i=0;i<input.length;i++){
    const c=input[i], next=input[i+1];
    if(comment){source+=c;if(c==='*'&&next==='/'){source+='/';i++;comment=false;}continue;}
    if(quote){
      if(c==='\n'||c==='\r'||c==='\f')return null;
      if(c==='\\'){
        if(next===undefined)continue;
        source+=c+next;i++;
        if(next==='\r'&&input[i+1]==='\n')source+=input[++i];
      }else{source+=c;if(c===quote)quote='';}
      continue;
    }
    if(c==='/'&&next==='*'){source+='/*';i++;comment=true;continue;}
    if(c==='"'||c==="'"){quote=c;source+=c;continue;}
    if(c==='\\'){
      if(next===undefined){source+='\uFFFD';continue;}
      if(next==='\n'||next==='\r'||next==='\f')return null;
      source+=c+next;i++;continue;
    }
    if('([{'.includes(c)){
      if(c==='{'&&!stack.length){segments.push(source.slice(start));start=source.length;}
      stack.push({'(':')','[':']','{':'}'}[c]);
    }else if(')]}'.includes(c)){
      if(stack.pop()!==c)return null;
      source+=c;
      if(c==='}'&&!stack.length){segments.push(source.slice(start));start=source.length;}
      continue;
    }
    source+=c;
  }
  if(comment)source+='*/';
  if(quote)source+=quote;
  while(stack.length)source+=stack.pop();
  segments.push(source.slice(start));
  const tokens=[];let pending=false;
  for(const segment of segments){
    const parsed=parseCSSComponentValues(segment);
    if(!parsed)return null;
    for(const token of parsed.tokens)tokens.push(token);
    pending ||= parsed.pending;
  }
  // The common tokenizer represents url() as a function. CSS Syntax instead
  // rejects quotes within an unquoted URL and whitespace followed by content.
  const valid=token=>{
    if(token.kind==='function'&&token.name==='url'){
      const raw=trimCSSWhitespace(token.source.slice(token.source.indexOf('(')+1,-1));
      if(raw.startsWith('"')||raw.startsWith("'"))return token.args.length===1&&token.args[0].kind==='string';
      if(token.args.some(arg=>arg.kind==='string'))return false;
      // Escaped whitespace is part of the URL, unlike an unescaped separator.
      if(/[\t\n\f\r ]/.test(raw.replace(/\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f])/g,'')))return false;
    }
    return !token.args||token.args.every(valid);
  };
  return tokens.every(valid)?{tokens,pending,source}:null;
}
