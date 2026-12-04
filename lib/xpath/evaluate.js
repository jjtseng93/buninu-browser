// XPath 1.0 values are booleans, numbers, strings or arrays of engine DOM nodes.
// Traversal and temporary ordering state are confined to a single evaluation.
// See NOTICE for the permissive Blink references used to check DOM behavior.
import {elementById} from '../happy-dom/node-queries.js';
const HTML='http://www.w3.org/1999/xhtml',XML='http://www.w3.org/XML/1998/namespace',XMLNS='http://www.w3.org/2000/xmlns/';
const asciiLower=value=>value.replace(/[A-Z]/g,c=>c.toLowerCase());
const parent=node=>node.nodeType===2?node.ownerElement:node.parentNode;
const doc=node=>node.nodeType===9?node:node.ownerDocument;
export const validXPathContext=node=>!!node&&[1,2,3,4,7,8,9].includes(node.nodeType);
function root(node){let next;while((next=parent(node)))node=next;return node;}
const nodes=value=>{if(!Array.isArray(value))throw new DOMException('XPath operand must be a node-set','SyntaxError');return value;};
function descendants(node){
  const result=[],stack=[];for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);
  while(stack.length){const current=stack.pop();if(current.nodeType!==10)result.push(current);for(let i=current.childNodes.length-1;i>=0;i--)stack.push(current.childNodes[i]);}
  return result;
}
/** XPath string-value excludes comments and processing instructions in elements. */
export function xpathNodeString(node){
  if([2,3,4,7,8].includes(node.nodeType))return node.nodeValue??'';
  let text='';for(const child of descendants(node))if(child.nodeType===3||child.nodeType===4)text+=child.nodeValue??'';
  return text;
}
export function xpathBoolean(value){return Array.isArray(value)?value.length!==0:typeof value==='number'?value!==0&&!Number.isNaN(value):Boolean(value);}
export function xpathNumber(value){
  if(typeof value==='number')return value;
  if(typeof value==='boolean')return value?1:0;
  const text=xpathString(value).replace(/^[\x20\t\r\n]+|[\x20\t\r\n]+$/g,'');
  return /^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(text)?Number(text):NaN;
}
export function xpathString(value){
  if(Array.isArray(value))return value.length?xpathNodeString(value[0]):'';
  if(typeof value!=='number')return String(value);
  if(Object.is(value,-0))return '0';
  const str=String(value);if(!str.includes('e'))return str;
  const [mantissa,exponent]=str.split('e'),negative=mantissa[0]==='-',unsigned=negative?mantissa.slice(1):mantissa;
  const digits=unsigned.replace('.',''),point=(unsigned.includes('.')?unsigned.indexOf('.'):unsigned.length)+Number(exponent);
  return (negative?'-':'')+(point<=0?'0.'+'0'.repeat(-point)+digits:point>=digits.length?digits+'0'.repeat(point-digits.length):digits.slice(0,point)+'.'+digits.slice(point));
}
function nameMatches(node,test,axis){
  switch(test.kind){
    case 'node':return node.nodeType!==10;
    case 'text':return node.nodeType===3||node.nodeType===4;
    case 'comment':return node.nodeType===8;
    case 'processing-instruction':return node.nodeType===7&&(!test.name||node.nodeName===test.name);
  }
  const attribute=axis==='attribute';if(node.nodeType!==(attribute?2:1))return false;
  const ns=node.namespaceURI||null;
  if(attribute&&ns===XMLNS)return false;
  if(test.name==='*')return !test.namespace||ns===test.namespace;
  const html=doc(node)?.contentType==='text/html';
  if(attribute){
    if(test.namespace===null&&ns===null&&html&&node.ownerElement?.namespaceURI===HTML)return asciiLower(node.localName)===asciiLower(test.name);
  }else if(html){
    if(ns===HTML)return asciiLower(node.localName)===asciiLower(test.name)&&(test.namespace===null||test.namespace===HTML);
    if(test.namespace===null)return false;
  }
  return node.localName===test.name&&ns===(test.namespace||null);
}
function axisNodes(node,axis){
  switch(axis){
    case 'self':return [node];
    case 'parent':return parent(node)?[parent(node)]:[];
    case 'child':return Array.from(node.childNodes).filter(n=>n.nodeType!==10);
    case 'attribute':return node.nodeType===1?Array.from(node.attributes).filter(n=>n.namespaceURI!==XMLNS):[];
    // Chromium does not implement XPath namespace nodes either.
    case 'namespace':return [];
    case 'descendant':return descendants(node);
    case 'descendant-or-self':return [node,...descendants(node)];
    case 'ancestor':case 'ancestor-or-self':{
      const result=[];let n=axis==='ancestor'?parent(node):node;while(n){result.push(n);n=parent(n);}return result;
    }
    case 'following-sibling':case 'preceding-sibling':{
      const result=[];if(node.nodeType===2)return result;
      const key=axis==='following-sibling'?'nextSibling':'previousSibling';for(let n=node[key];n;n=n[key])if(n.nodeType!==10)result.push(n);return result;
    }
    case 'following':case 'preceding':{
      const owner=node.nodeType===2?node.ownerElement:node;if(!owner)return [];
      const treeRoot=root(owner),all=[treeRoot,...descendants(treeRoot)],position=all.indexOf(owner);
      if(axis==='following'){
        const excluded=node.nodeType===2?null:new Set(descendants(owner));
        return all.slice(position+1).filter(n=>!excluded?.has(n));
      }
      const ancestors=new Set();for(let p=parent(owner);p;p=parent(p))ancestors.add(p);
      return all.slice(0,position).filter(n=>!ancestors.has(n)).reverse();
    }
  }
  throw new DOMException('Unknown XPath axis','SyntaxError');
}
function compare(operator,left,right){
  const scalar=(a,b)=>operator==='='?a===b:operator==='!='?a!==b:operator==='<'?a<b:operator==='>'?a>b:operator==='<='?a<=b:a>=b;
  const equality=operator==='='||operator==='!=';
  const aSet=Array.isArray(left),bSet=Array.isArray(right);
  if(aSet||bSet){
    if(equality&&(!aSet&&typeof left==='boolean'||!bSet&&typeof right==='boolean'))return scalar(xpathBoolean(left),xpathBoolean(right));
    const numeric=!equality||!aSet&&typeof left==='number'||!bSet&&typeof right==='number';
    const a=aSet?left.map(xpathNodeString):[left],b=bSet?right.map(xpathNodeString):[right];
    for(const av of a)for(const bv of b)if(scalar(numeric?xpathNumber(av):xpathString(av),numeric?xpathNumber(bv):xpathString(bv)))return true;
    return false;
  }
  if(!equality||typeof left==='number'||typeof right==='number'){
    // Equality has boolean precedence over number precedence.
    if(equality&&(typeof left==='boolean'||typeof right==='boolean'))return scalar(xpathBoolean(left),xpathBoolean(right));
    return scalar(xpathNumber(left),xpathNumber(right));
  }
  if(typeof left==='boolean'||typeof right==='boolean')return scalar(xpathBoolean(left),xpathBoolean(right));
  return scalar(xpathString(left),xpathString(right));
}

/** Ordered node-sets are always returned, including for temporary unions and
 * filters. Disconnected roots have stable first-encounter order in this call. */
export function evaluateXPath(compiled,contextNode){
  if(!validXPathContext(contextNode))throw new DOMException('Invalid XPath context node','NotSupportedError');
  const trees=new Map();
  function order(input){
    const unique=[...new Set(input)];if(unique.length<2)return unique;
    for(const node of unique){const r=root(node);if(!trees.has(r)){
      const indices=new Map();let at=0;const stack=[r];
      while(stack.length){const n=stack.pop();indices.set(n,at++);if(n.nodeType===1)for(const a of n.attributes)indices.set(a,at++);
        for(let i=n.childNodes.length-1;i>=0;i--)stack.push(n.childNodes[i]);}
      trees.set(r,{group:trees.size,indices});
    }}
    return unique.sort((a,b)=>{const ar=trees.get(root(a)),br=trees.get(root(b));return ar===br?ar.indices.get(a)-ar.indices.get(b):ar.group-br.group;});
  }
  function filter(list,predicates,context){
    for(const predicate of predicates){const size=list.length;list=list.filter((node,index)=>{
      const value=evaluate(predicate,{...context,node,position:index+1,size});
      return typeof value==='number'?index+1===value:xpathBoolean(value);
    });}return list;
  }
  function evaluate(ast,context){
    switch(ast.kind){
      case 'literal':return ast.value;
      case 'context':return [context.node];
      case 'root':return [root(context.node)];
      case 'negate':return -xpathNumber(evaluate(ast.value,context));
      case 'filter':return filter(order(nodes(evaluate(ast.base,context))),ast.predicates,context);
      case 'path':{
        let list=nodes(evaluate(ast.base,context));
        for(const step of ast.steps){const result=[];
          for(const node of list){const candidates=axisNodes(node,step.axis).filter(n=>nameMatches(n,step.test,step.axis));
            for(const matched of filter(candidates,step.predicates,context))result.push(matched);}
          list=order(result);
        }return list;
      }
      case 'binary':{
        const left=evaluate(ast.left,context),op=ast.operator;
        if(op==='or')return xpathBoolean(left)||xpathBoolean(evaluate(ast.right,context));
        if(op==='and')return xpathBoolean(left)&&xpathBoolean(evaluate(ast.right,context));
        const right=evaluate(ast.right,context);
        if(op==='|')return order([...nodes(left),...nodes(right)]);
        if(['=','!=','<','>','<=','>='].includes(op))return compare(op,left,right);
        const a=xpathNumber(left),b=xpathNumber(right);
        return op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:op==='div'?a/b:a%b;
      }
      case 'call':return call(ast.name,ast.args.map(arg=>evaluate(arg,context)),context);
    }
    throw new DOMException('Invalid XPath expression','SyntaxError');
  }
  function call(name,args,context){
    const value=args.length?args[0]:[context.node],str=()=>xpathString(value),num=()=>xpathNumber(value);
    switch(name){
      case 'last':return context.size;
      case 'position':return context.position;
      case 'count':return nodes(value).length;
      case 'id':{
        const words=(Array.isArray(value)?value.map(xpathNodeString):[xpathString(value)]).flatMap(s=>s.split(/[\x20\t\r\n]+/));
        const tree=root(context.node),scope=tree.nodeType===11&&tree.host?tree:doc(context.node);
        return order([...new Set(words)].filter(Boolean).map(id=>scope&&elementById(scope,id)).filter(Boolean));
      }
      case 'local-name':case 'namespace-uri':case 'name':{
        const node=nodes(value)[0];if(!node||![1,2,7].includes(node.nodeType))return '';
        if(name==='namespace-uri')return node.namespaceURI??'';
        if(node.nodeType===7)return node.target??node.nodeName;
        const local=node.localName??'';return name==='name'&&node.prefix?node.prefix+':'+local:local;
      }
      case 'string':return str();
      case 'concat':return args.map(xpathString).join('');
      case 'starts-with':return str().startsWith(xpathString(args[1]));
      case 'contains':return str().includes(xpathString(args[1]));
      case 'substring-before':case 'substring-after':{
        const s=str(),needle=xpathString(args[1]),at=s.indexOf(needle);return at<0?'':name==='substring-before'?s.slice(0,at):s.slice(at+needle.length);
      }
      case 'substring':{
        const chars=Array.from(str()),start=Math.round(xpathNumber(args[1])),end=args.length===3?start+Math.round(xpathNumber(args[2])):Infinity;
        return chars.filter((_,i)=>i+1>=start&&i+1<end).join('');
      }
      case 'string-length':return Array.from(str()).length;
      case 'normalize-space':return str().replace(/^[\x20\t\r\n]+|[\x20\t\r\n]+$/g,'').replace(/[\x20\t\r\n]+/g,' ');
      case 'translate':{
        const from=Array.from(xpathString(args[1])),to=Array.from(xpathString(args[2])),map=new Map();for(let i=0;i<from.length;i++)if(!map.has(from[i]))map.set(from[i],to[i]??'');
        return Array.from(str(),c=>map.has(c)?map.get(c):c).join('');
      }
      case 'boolean':return xpathBoolean(value);
      case 'not':return !xpathBoolean(value);
      case 'true':return true;
      case 'false':return false;
      case 'lang':{
        const requested=asciiLower(str());let node=context.node.nodeType===2?context.node.ownerElement:context.node;
        for(;node;node=parent(node))if(node.nodeType===1){const language=node.getAttributeNS(XML,'lang');if(language!==null){const lower=asciiLower(language);return lower===requested||lower.startsWith(requested+'-');}}
        return false;
      }
      case 'number':return num();
      case 'sum':return nodes(value).reduce((sum,node)=>sum+xpathNumber(xpathNodeString(node)),0);
      case 'floor':return Math.floor(num());
      case 'ceiling':return Math.ceil(num());
      case 'round':return Math.round(num());
    }
    throw new DOMException('Unknown XPath function','SyntaxError');
  }
  return evaluate(compiled,{node:contextNode,position:1,size:1});
}
