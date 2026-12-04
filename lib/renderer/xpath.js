import {bindingNumber,realmOf} from './bindings.js';
import {compileXPath,evaluateXPath,xpathString,xpathNumber,xpathBoolean} from '../xpath/index.js';
import {encodingString} from './encoding-string.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const constants={ANY_TYPE:0,NUMBER_TYPE:1,STRING_TYPE:2,BOOLEAN_TYPE:3,UNORDERED_NODE_ITERATOR_TYPE:4,ORDERED_NODE_ITERATOR_TYPE:5,UNORDERED_NODE_SNAPSHOT_TYPE:6,ORDERED_NODE_SNAPSHOT_TYPE:7,ANY_UNORDERED_NODE_TYPE:8,FIRST_ORDERED_NODE_TYPE:9};
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const NativeDOMException=globalThis.DOMException;
export function xpathInterface({realm,nodeOf,documentPrototype,report}){
 let intrinsics=globalThis;
 const evaluators=new WeakSet(),expressions=new WeakMap(),results=new WeakMap();
 const error=(name,message)=>name==='TypeError'?new intrinsics.TypeError(message):new intrinsics.DOMException(message,name);
 const required=(count,min)=>{if(count<min)throw error('TypeError','Missing XPath arguments');};
 const string=value=>encodingString(value,error);
 const node=value=>{const n=nodeOf(value);if(!n)throw error('TypeError','Expected a Node');return n;};
 const ushort=value=>{const n=bindingNumber(value,realm,'XPath result type');return Number.isFinite(n)?((Math.trunc(n)%65536)+65536)%65536:0;};
 const ulong=value=>{const n=bindingNumber(value,realm,'XPath result type');return Number.isFinite(n)?((Math.trunc(n)%4294967296)+4294967296)%4294967296:0;};
 const translate=fn=>{try{return fn();}catch(e){if(e instanceof NativeDOMException)throw error(e.name,e.message);throw e;}};
 const resolverOf=value=>{
  if(value==null)return null;
  if(!object(value))throw error('TypeError','Expected a namespace resolver object');
  return prefix=>{
   try{
    const method=typeof value==='function'?value:value.lookupNamespaceURI;
    if(typeof method!=='function')throw error('TypeError','Namespace resolver is not callable');
    const result=Reflect.apply(method,typeof value==='function'?undefined:value,[prefix]);
    return result==null?null:string(result);
   }catch(e){report(e);return null;}
  };
 };
 const state=self=>{const result=results.get(self);if(!result)throw error('TypeError','Illegal invocation');return result;};
 const need=(self,types)=>{const result=state(self);if(!types.includes(result.type))throw error('TypeError','XPath result has a different type');return result;};
 class XPathResult{
  constructor(){throw error('TypeError','Illegal constructor');}
  get resultType(){return state(this).type;}
  get numberValue(){return need(this,[1]).value;}
  get stringValue(){return need(this,[2]).value;}
  get booleanValue(){return need(this,[3]).value;}
  get singleNodeValue(){const s=need(this,[8,9]);return s.nodeRealm.wrap(s.value[0]??null);}
  get invalidIteratorState(){const s=state(this);return [4,5].includes(s.type)&&s.document[S.xpathMutationVersion]!==s.version;}
  get snapshotLength(){return need(this,[6,7]).value.length;}
  iterateNext(){const s=need(this,[4,5]);if(s.document[S.xpathMutationVersion]!==s.version)throw error('InvalidStateError','Document changed after XPath evaluation');return s.nodeRealm.wrap(s.value[s.index++]??null);}
  snapshotItem(index){required(arguments.length,1);const s=state(this),i=ulong(index);if(![6,7].includes(s.type))throw error('TypeError','XPath result is not a snapshot');return s.nodeRealm.wrap(s.value[i]??null);}
 }
 function evaluate(ast,context,type,result,nodeRealm){
  if(result!=null&&!object(result))throw error('TypeError','XPath result must be an object');
  let value=translate(()=>evaluateXPath(ast,context));
  if(type>9)throw error('TypeError','Unknown XPath result type');
  if(type===0)type=Array.isArray(value)?4:typeof value==='number'?1:typeof value==='string'?2:3;
  if(type===1)value=xpathNumber(value);else if(type===2)value=xpathString(value);else if(type===3)value=xpathBoolean(value);
  else if(!Array.isArray(value))throw error('TypeError','XPath expression did not return a node-set');
  const document=context.nodeType===9?context:context.ownerDocument;
  if(type===4||type===5)document[S.xpathMutationVersion]??=0;
  const output=Object.create(XPathResult.prototype);
  results.set(output,{value,type,document,nodeRealm,version:document[S.xpathMutationVersion],index:0});return output;
 }
 class XPathExpression{
  constructor(){throw error('TypeError','Illegal constructor');}
  evaluate(contextNode,type=0,result=null){
   const ast=expressions.get(this);if(!ast)throw error('TypeError','Illegal invocation');required(arguments.length,1);
   const context=node(contextNode),kind=ushort(type);return evaluate(ast,context,kind,result,realmOf(contextNode)??realm);
  }
 }
 const methods={
  createExpression(expression,resolver=null){
   receiver(this);required(arguments.length,1);const source=string(expression),resolve=resolverOf(resolver);
   const ast=translate(()=>compileXPath(source,resolve)),output=Object.create(XPathExpression.prototype);expressions.set(output,ast);return output;
  },
  createNSResolver(nodeResolver){receiver(this);required(arguments.length,1);node(nodeResolver);return nodeResolver;},
  evaluate(expression,contextNode,resolver=null,type=0,result=null){
   receiver(this);required(arguments.length,2);const source=string(expression),context=node(contextNode),resolve=resolverOf(resolver),kind=ushort(type);
   if(result!=null&&!object(result))throw error('TypeError','XPath result must be an object');
   return evaluate(translate(()=>compileXPath(source,resolve)),context,kind,result,realmOf(contextNode)??realm);
  },
 };
 function receiver(self){if(!evaluators.has(self)&&nodeOf(self)?.nodeType!==9)throw error('TypeError','Illegal invocation');}
 function XPathEvaluator(){if(!new.target)throw error('TypeError','XPathEvaluator requires new');evaluators.add(this);}
 for(const [name,method] of Object.entries(methods)){
  Object.defineProperty(XPathEvaluator.prototype,name,{value:method,configurable:true,writable:true,enumerable:true});
  Object.defineProperty(documentPrototype,name,{value:method,configurable:true,writable:true,enumerable:true});
 }
 for(const [name,value] of Object.entries(constants))for(const target of [XPathResult,XPathResult.prototype])Object.defineProperty(target,name,{value,enumerable:true});
 for(const C of [XPathEvaluator,XPathExpression,XPathResult]){
  Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
  for(const key of Object.getOwnPropertyNames(C.prototype))if(key!=='constructor'){
   const descriptor=Object.getOwnPropertyDescriptor(C.prototype,key);
   if(descriptor.configurable)Object.defineProperty(C.prototype,key,{...descriptor,enumerable:true});
  }
 }
 return {globals:{XPathEvaluator,XPathExpression,XPathResult},initialize(global){intrinsics={TypeError:global.TypeError,DOMException:global.DOMException};}};
}
