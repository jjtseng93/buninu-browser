// The tokenizer has already grouped nested functions, strings and blocks.
// Only separators directly inside if() delimit its branches. Unknown tests
// remain valid so a later condition or else branch can still be selected.
export function validConditional(args) {
  let begin=0,colon=false,found=false;
  for(let i=0;i<args.length;i++){
    const kind=args[i].kind;
    if(kind==='!')return false;
    if(kind===':'&&!colon){
      if(i===begin)return false;
      found=colon=true;
    }else if(kind===';'){
      if(!colon)return false;
      begin=i+1;colon=false;
    }
  }
  return found&&(colon||begin===args.length);
}

const keyword=token=>token?.kind==='ident'?token.value.toLowerCase():'';
const atom=token=>token?.kind==='function'||token?.kind==='block'&&token.bracket==='(';

// An unknown feature has no truth value and remains unknown under negation.
// Validate the logical structure before short-circuiting. This distinguishes
// a malformed expression from a future, unrecognized function in a query.
function condition(tokens,test,group){
  if(!tokens.length)return null;
  const evaluate=token=>token.kind==='block'?(group?group(token):condition(token.args,test)):test(token);
  if(keyword(tokens[0])==='not'){
    if(tokens.length!==2||!atom(tokens[1]))return null;
    const result=evaluate(tokens[1]);
    return result===null?null:!result;
  }
  const op=keyword(tokens[1]);
  if(tokens.length>1&&op!=='or'&&op!=='and'||tokens.length%2===0)return null;
  for(let i=0;i<tokens.length;i++)
    if(i%2?keyword(tokens[i])!==op:!atom(tokens[i]))return null;
  const short=op==='or';
  let unknown=false;
  for(let i=0;i<tokens.length;i+=2){
    const result=evaluate(tokens[i]);
    if(result===short)return short;
    if(result===null)unknown=true;
  }
  return unknown?null:!short;
}

export function mediaCondition(tokens,match){
  const group=token=>token.args.some(t=>t.kind==='block')?mediaCondition(token.args,match):match(token.source);
  return condition(tokens,()=>null,group);
}

export function conditionalValue(fn,test,substitute,parse){
  if(!fn||fn.kind!=='function'||fn.name!=='if')return null;
  const {source,args}=fn;
  let start=source.indexOf('(')+1,index=0;
  while(index<args.length){
    const first=index;
    while(index<args.length&&args[index].kind!==':')index++;
    const separator=args[index++];
    if(!separator)return null;
    let tokens=args.slice(first,index-1);
    // Substitution functions can supply an entire test, including "else".
    // The contents of style() must be resolved against the current property
    // lookup, without evaluating other tests or an unselected value.
    if(tokens.some(t=>t.kind==='function'&&['var','env','attr','if'].includes(t.name))){
      const text=substitute(source.slice(start,separator.start));
      tokens=text==null?[]:parse(text)?.tokens??[];
    }
    const matches=tokens.length===1&&keyword(tokens[0])==='else'||condition(tokens,test)===true;
    while(index<args.length&&args[index].kind!==';')index++;
    const end=args[index++];
    if(matches)return substitute(source.slice(separator.end,end?.start??source.length-1),true);
    start=end?.end;
  }
  return null;
}
