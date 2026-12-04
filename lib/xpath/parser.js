// XPath 1.0 expression parser. This AST contains only syntax and resolved namespace
// strings: it holds no document, renderer, realm or user callback after compilation.
const axes = new Set(['ancestor','ancestor-or-self','attribute','child','descendant',
  'descendant-or-self','following','following-sibling','namespace','parent','preceding',
  'preceding-sibling','self']);
const tests = new Set(['node','text','comment','processing-instruction']);
const arities = new Map(Object.entries({last:[0,0],position:[0,0],count:[1,1],id:[1,1],
  'local-name':[0,1],'namespace-uri':[0,1],name:[0,1],string:[0,1],concat:[2,Infinity],
  'starts-with':[2,2],contains:[2,2],'substring-before':[2,2],'substring-after':[2,2],
  substring:[2,3],'string-length':[0,1],'normalize-space':[0,1],translate:[3,3],
  boolean:[1,1],not:[1,1],true:[0,0],false:[0,0],lang:[1,1],number:[0,1],sum:[1,1],
  floor:[1,1],ceiling:[1,1],round:[1,1]}));
const whitespace = /[\x20\x09\x0d\x0a]/;
// XML NCName character ranges, excluding ':' (handled as QName punctuation).
const nameStart = /[A-Z_a-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02ff\u0370-\u037d\u037f-\u1fff\u200c-\u200d\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{effff}]/u;
const nameChar = /[-.0-9\u00b7\u0300-\u036f\u203f-\u2040]/u;
const syntax = message => new DOMException(message, 'SyntaxError');
function tokenize(source) {
  const result=[];
  for(let i=0;i<source.length;){
    const c=String.fromCodePoint(source.codePointAt(i));
    if(whitespace.test(c)){i++;continue;}
    if(c==='"'||c==="'"){
      const end=source.indexOf(c,i+1);if(end<0)throw syntax('Unclosed XPath string');
      result.push({kind:'string',value:source.slice(i+1,end)});i=end+1;continue;
    }
    if(/[0-9]/.test(c)||c==='.'&&/[0-9]/.test(source[i+1]??'')){
      const match=/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)/.exec(source.slice(i));
      result.push({kind:'number',value:Number(match[0])});i+=match[0].length;continue;
    }
    if(nameStart.test(c)){
      const start=i;i+=c.length;
      while(i<source.length){const next=String.fromCodePoint(source.codePointAt(i));if(!nameStart.test(next)&&!nameChar.test(next))break;i+=next.length;}
      result.push({kind:'name',value:source.slice(start,i),start,end:i});continue;
    }
    const pair=source.slice(i,i+2);
    if(['//','..','::','!=','<=','>='].includes(pair)){result.push({kind:pair});i+=2;continue;}
    if('/.@[](),|+-*=<>:'.includes(c)){result.push({kind:c,start:i,end:i+1});i++;continue;}
    throw syntax('Invalid XPath token');
  }
  result.push({kind:'end'});return result;
}

/** resolver is a normalized (prefix) => nullable DOMString callback, invoked only
 * while compiling. Its original exceptions intentionally propagate unchanged. */
export function compileXPath(expression, resolver=null) {
  const tokens=tokenize(`${expression}`);let at=0,depth=0;
  const peek=()=>tokens[at],is=kind=>peek().kind===kind;
  const take=kind=>{if(is(kind)){return tokens[at++];}return null;};
  const expect=kind=>{const token=take(kind);if(!token)throw syntax(`Expected ${kind} in XPath`);return token;};
  const named=name=>is('name')&&peek().value===name;
  const nodeTest=(kind='node')=>({kind});
  const descendant=()=>({axis:'descendant-or-self',test:nodeTest(),predicates:[]});
  function namespace(prefix){
    const value=resolver?.(prefix);
    if(value==null)throw new DOMException(`Unresolved XPath namespace prefix: ${prefix}`,'NamespaceError');
    return `${value}`;
  }
  function expr(){
    if(++depth>512)throw syntax('XPath expression is too deeply nested');
    try{return binary(0);}finally{depth--;}
  }
  const levels=[['or'],['and'],['=','!='],['<','>','<=','>='],['+','-'],['*','div','mod']];
  function binary(level){
    if(level===levels.length)return unary();
    let left=binary(level+1);
    while(levels[level].includes(is('name')?peek().value:peek().kind)){
      const token=tokens[at++],operator=token.value??token.kind;
      left={kind:'binary',operator,left,right:binary(level+1)};
    }
    return left;
  }
  function unary(){
    let negative=false;while(take('-'))negative=!negative;
    let left=path();
    while(take('|'))left={kind:'binary',operator:'|',left,right:path()};
    return negative?{kind:'negate',value:left}:left;
  }
  function path(){
    if(take('/'))return {kind:'path',base:{kind:'root'},steps:stepStart()?steps():[]};
    if(take('//'))return {kind:'path',base:{kind:'root'},steps:[descendant(),...steps()]};
    if(stepStart())return {kind:'path',base:{kind:'context'},steps:steps()};
    let base;
    if(is('number')||is('string'))base={kind:'literal',value:tokens[at++].value};
    else if(take('(')){base=expr();expect(')');}
    else if(is('name')){
      const name=expect('name').value;expect('(');const args=[];
      if(!is(')')){do{args.push(expr());}while(take(','));}expect(')');
      const arity=arities.get(name);if(!arity||args.length<arity[0]||args.length>arity[1])throw syntax('Unknown XPath function or invalid argument count');
      base={kind:'call',name,args};
    }else throw syntax('Expected XPath expression');
    const filters=predicates();if(filters.length)base={kind:'filter',base,predicates:filters};
    if(take('/'))return {kind:'path',base,steps:steps()};
    if(take('//'))return {kind:'path',base,steps:[descendant(),...steps()]};
    return base;
  }
  function stepStart(){
    return ['.','..','@','*'].includes(peek().kind)||is('name')&&(tokens[at+1].kind!=='('||tests.has(peek().value));
  }
  function steps(){
    const list=[step()];
    while(true){if(take('/'))list.push(step());else if(take('//'))list.push(descendant(),step());else break;}
    return list;
  }
  function predicates(){const list=[];while(take('[')){list.push(expr());expect(']');}return list;}
  function step(){
    if(take('.'))return {axis:'self',test:nodeTest(),predicates:[]};
    if(take('..'))return {axis:'parent',test:nodeTest(),predicates:[]};
    let axis=take('@')?'attribute':'child';
    if(is('name')&&tokens[at+1].kind==='::'){
      axis=expect('name').value;expect('::');if(!axes.has(axis))throw syntax('Unknown XPath axis');
    }
    let test;
    if(take('*'))test={kind:'name',name:'*',namespace:null};
    else{
      const nameToken=expect('name'),name=nameToken.value;
      if(take('(')){
        if(!tests.has(name))throw syntax('Invalid XPath node test');
        test=nodeTest(name);
        if(name==='processing-instruction'&&is('string'))test.name=expect('string').value;
        expect(')');
      }else if(is(':')){
        const colon=expect(':');if(nameToken.end!==colon.start||colon.end!==peek().start)throw syntax('Whitespace in XPath qualified name');
        const local=take('*')?'*':expect('name').value;
        test={kind:'name',name:local,namespace:namespace(name)};
      }else test={kind:'name',name,namespace:null};
    }
    return {axis,test,predicates:predicates()};
  }
  const tree=expr();expect('end');return tree;
}
