import {parseCSSComponentValues} from './css-value-tokens.js';
import {cssEscape} from './css-escape.js';

const lower=s=>s.replace(/[A-Z]/g,c=>c.toLowerCase());
const ident=token=>token?.kind==='ident'?lower(token.value):null;
const operand=token=>token?.kind==='block'&&token.bracket==='('||token?.kind==='function';

function feature(block){
  // Preserve general-enclosed functions and strings. Only media types,
  // feature names, known units and grammar keywords are case-insensitive.
  if(block.kind==='function')return block.source;
  const args=block.args;
  if(operand(args[0])||ident(args[0])==='not'){
    const inner=condition(args,0,false);
    return inner?'('+inner+')':block.source;
  }
  const name=ident(args[0]);
  if(name&&args.length===1)return '('+cssEscape(name)+')';
  const plain=name&&args[1]?.kind===':';
  const values=[];
  for(let i=plain?2:0;i<args.length;i++){
    const token=args[i];
    if(token.kind==='number'||token.kind==='dimension')values.push(String(+token.value)+lower(token.unit));
    else if(token.kind==='ident')values.push(cssEscape(token.value.startsWith('--')?token.value:lower(token.value)));
    else if(token.kind==='function'||token.kind==='string')values.push(token.source);
    else if(token.kind==='/'||token.kind==='=')values.push(token.kind);
    else if(token.kind==='<'||token.kind==='>'){
      const equal=args[i+1]?.kind==='='&&!args[i+1].spaced;
      values.push(token.kind+(equal?'=':''));
      if(equal)i++;
    }else return block.source;
  }
  if(!values.length)return block.source;
  return '('+(plain?cssEscape(name)+': ':'')+values.join(' ')+')';
}

function condition(tokens,i,typed){
  let result='',op;
  if(ident(tokens[i])==='not'){
    if(typed||i+2!==tokens.length)return null;
    result='not ';
    i++;
  }
  if(!operand(tokens[i]))return null;
  result+=feature(tokens[i++]);
  while(i<tokens.length){
    const word=ident(tokens[i++]);
    if((word!=='and'&&(typed||word!=='or'))||op&&op!==word||!operand(tokens[i]))return null;
    op=word;
    result+=' '+op+' '+feature(tokens[i++]);
  }
  return result;
}

function serialize(tokens){
  const first=ident(tokens[0]);
  if(operand(tokens[0])||first==='not'&&operand(tokens[1]))return condition(tokens,0,false);
  const modifier=first==='only'||first==='not'?first+' ':'';
  let i=modifier?1:0;
  const name=ident(tokens[i++]);
  if(!name||['only','not','and','or','layer'].includes(name))return null;
  const prefix=modifier+cssEscape(name);
  if(i===tokens.length)return prefix;
  if(ident(tokens[i++])!=='and')return null;
  const rest=condition(tokens,i,true);
  return rest&&(!modifier&&name==='all'?rest:prefix+' and '+rest);
}

// Invalid entries are false queries. Preserve duplicates and order. A comma
// inside a quoted string, function or parenthesized test stays in its token.
export function mediaQueryList(source){
  if(!source)return [];
  const tokens=parseCSSComponentValues(source,true,true)?.tokens;
  if(!tokens)return ['not all'];
  if(!tokens.length)return [];
  let start=0;
  const result=[];
  for(let i=0;i<=tokens.length;i++){
    if(i===tokens.length||tokens[i].kind===','){
      result.push(serialize(tokens.slice(start,i))??'not all');
      start=i+1;
    }
  }
  return result;
}
export function mediaText(source){return mediaQueryList(source).join(', ');}
