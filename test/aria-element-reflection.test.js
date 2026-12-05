import {test,expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {installAriaElementReflection} from '../lib/renderer/aria-element-reflection.js';
import {ariaElementAttributes} from '../lib/happy-dom/aria-element-references.js';

const nativeOf=new WeakMap(),ownerOf=new WeakMap();
function fixture(){
 const {window,document}=parseHTMLDocument('<!doctype html><body></body>');
 const globals=runInNewContext('({Array,TypeError})'),prototype={},wrapped=new WeakMap();
 const realm={inputValueIntrinsics:{ArrayPrototype:globals.Array.prototype,TypeError:globals.TypeError},wrap(node){
  if(node===null)return null;
  if(!wrapped.has(node)){const value=Object.create(prototype);wrapped.set(node,value);nativeOf.set(value,node);ownerOf.set(value,realm);}
  return wrapped.get(node);
 }};
 installAriaElementReflection(prototype,realm,value=>nativeOf.get(value),value=>ownerOf.get(value));
 const element=document.createElement('div'),target=document.createElement('span');target.id='target';document.body.append(element,target);
 return {window,document,element,target,value:realm.wrap(element),ref:realm.wrap(target),realm,globals,prototype,close:()=>window.happyDOM.close()};
}
function caught(fn){try{fn();return {threw:false};}catch(error){return {threw:true,error};}}

test('ordinary ARIA references reflect every nullable family member and preserve IDREF order',async()=>{
 const f=fixture();try{
  const duplicate=f.document.createElement('i');duplicate.id='target';f.document.body.append(duplicate);
  for(const [key,attribute]of Object.entries(ariaElementAttributes)){
   expect(f.value[key]).toBeNull();const single=key.endsWith('Element');
   f.element.setAttribute(attribute,single?'target':'target missing target');
   if(single)expect(f.value[key]).toBe(f.ref);else expect([...f.value[key]]).toEqual([f.ref,f.ref]);
   f.target.id='changed';
   if(single)expect(f.value[key]).toBe(f.realm.wrap(duplicate));else expect([...f.value[key]]).toEqual([f.realm.wrap(duplicate),f.realm.wrap(duplicate)]);
   f.target.id='target';f.value[key]=single?f.ref:[f.ref];expect(f.element.getAttribute(attribute)).toBe('');
   f.value[key]=undefined;expect(f.value[key]).toBeNull();expect(f.element.hasAttribute(attribute)).toBeFalse();
  }
 }finally{await f.close();}
});

test('ARIA FrozenArray caches use effective contents and snapshot the caller list',async()=>{
 const f=fixture();try{
  const input=[f.ref];f.value.ariaControlsElements=input;const first=f.value.ariaControlsElements;
  expect(Object.isFrozen(first)).toBeTrue();expect(Object.getPrototypeOf(first)).toBe(f.globals.Array.prototype);
  input.length=0;expect([...first]).toEqual([f.ref]);expect(f.value.ariaControlsElements).toBe(first);
  f.value.ariaControlsElements=[f.ref];expect(f.value.ariaControlsElements).toBe(first);
  f.target.remove();const removed=f.value.ariaControlsElements;expect([...removed]).toEqual([]);expect(removed).not.toBe(first);
  f.document.body.append(f.target);const restored=f.value.ariaControlsElements;expect([...restored]).toEqual([f.ref]);expect(restored).not.toBe(removed);
  f.value.ariaControlsElements=null;expect(f.value.ariaControlsElements).toBeNull();expect([...first]).toEqual([f.ref]);
 }finally{await f.close();}
});

test('same-valued content writes through Element Attr and NamedNodeMap clear explicit ARIA references',async()=>{
 const f=fixture();try{
  const operations=[
   ()=>f.element.setAttribute('aria-controls',''),()=>f.element.setAttributeNS(null,'aria-controls',''),
   ()=>{f.element.getAttributeNode('aria-controls').value='';},()=>{f.element.getAttributeNode('aria-controls').nodeValue='';},
   ()=>{f.element.getAttributeNode('aria-controls').textContent='';},
   ()=>{const a=f.document.createAttribute('aria-controls');f.element.attributes.setNamedItem(a);},
   ()=>{const a=f.document.createAttribute('aria-controls');f.element.setAttributeNode(a);}
  ];
  for(const write of operations){f.value.ariaControlsElements=[f.ref];const old=f.value.ariaControlsElements;write();expect([...f.value.ariaControlsElements]).toEqual([]);expect([...old]).toEqual([f.ref]);}
  f.value.ariaControlsElements=[f.ref];const old=f.value.ariaControlsElements;
  f.element.setAttributeNS('urn:other','x:aria-controls','ignored');expect(f.value.ariaControlsElements).toBe(old);
  f.element.removeAttributeNS(null,'aria-controls');expect(f.value.ariaControlsElements).toBeNull();
 }finally{await f.close();}
});

test('ARIA reference scope follows live DOM and shadow ancestry without crossing into closed roots',async()=>{
 const f=fixture();try{
  const host=f.document.createElement('div');f.document.body.append(host);const shadow=host.attachShadow({mode:'closed'}),inner=f.document.createElement('i');shadow.append(inner);
  const wrapped=f.realm.wrap(inner);f.value.ariaLabelledByElements=[wrapped,f.ref];expect([...f.value.ariaLabelledByElements]).toEqual([f.ref]);
  wrapped.ariaLabelledByElements=[f.ref,wrapped];expect([...wrapped.ariaLabelledByElements]).toEqual([f.ref,wrapped]);
  inner.setAttribute('aria-labelledby','target');expect([...wrapped.ariaLabelledByElements]).toEqual([]);
  f.value.ariaControlsElements=[f.ref];const container=f.document.createElement('section');container.append(f.element,f.target);
  expect([...f.value.ariaControlsElements]).toEqual([f.ref]);container.removeChild(f.target);expect([...f.value.ariaControlsElements]).toEqual([]);
  container.append(f.target);expect([...f.value.ariaControlsElements]).toEqual([f.ref]);
 }finally{await f.close();}
});

test('borrowed ARIA methods return receiver arrays and throw defining-realm conversion errors',async()=>{
 const a=fixture(),b=fixture();try{
  const desc=Object.getOwnPropertyDescriptor(a.prototype,'ariaControlsElements');desc.set.call(b.value,[b.ref]);
  const result=desc.get.call(b.value);expect(Object.getPrototypeOf(result)).toBe(b.globals.Array.prototype);expect(result).toBe(b.value.ariaControlsElements);
  let read=0;const input={get [Symbol.iterator](){read++;return function*(){yield {};};}};
  const invalid=caught(()=>desc.set.call({},input));expect(invalid.threw).toBeTrue();expect(Object.getPrototypeOf(invalid.error)).toBe(a.globals.TypeError.prototype);expect(read).toBe(0);
  const bad=caught(()=>desc.set.call(b.value,input));expect(bad.threw).toBeTrue();expect(Object.getPrototypeOf(bad.error)).toBe(a.globals.TypeError.prototype);expect(b.value.ariaControlsElements).toBe(result);
  let indexed=0;Object.defineProperty(b.globals.Array.prototype,'0',{configurable:true,set(){indexed++;throw 'author index setter';}});
  b.value.ariaControlsElements=[];expect([...b.value.ariaControlsElements]).toEqual([]);b.value.ariaControlsElements=[b.ref];expect([...b.value.ariaControlsElements]).toEqual([b.ref]);expect(indexed).toBe(0);
 }finally{await a.close();await b.close();}
});

test('ARIA sequence protocol errors preserve state and never close author iterators',async()=>{
 const f=fixture();try{
  f.value.ariaControlsElements=[f.ref];const before=f.value.ariaControlsElements;
  const invalid=[1,'text',{}, {[Symbol.iterator]:1}, {[Symbol.iterator](){return 1;}}, {[Symbol.iterator](){return {next:1};}}, {[Symbol.iterator](){return {next(){return 1;}};}}];
  for(const value of invalid){const failure=caught(()=>{f.value.ariaControlsElements=value;});expect(failure.threw).toBeTrue();expect(Object.getPrototypeOf(failure.error)).toBe(f.globals.TypeError.prototype);expect(f.value.ariaControlsElements).toBe(before);}
  let closed=false;function* input(){try{yield f.ref;yield {};yield f.ref;}finally{closed=true;}}
  const iterator=input(),failure=caught(()=>{f.value.ariaControlsElements=iterator;});expect(failure.threw).toBeTrue();expect(closed).toBeFalse();expect(iterator.next()).toEqual({done:false,value:f.ref});iterator.return();expect(closed).toBeTrue();
  expect(f.value.ariaControlsElements).toBe(before);
 }finally{await f.close();}
});

test('ARIA sequence author exceptions and conversion-time mutations remain observable and atomic',async()=>{
 const f=fixture();try{
  for(const stage of ['iterator-get','iterator-call','next-get','next-call','done-get','value-get']){
   f.value.ariaControlsElements=[f.ref];const before=f.value.ariaControlsElements,sentinel=stage==='next-call'?0:stage==='value-get'?null:{stage};let returns=0;
   const step={get done(){if(stage==='done-get')throw sentinel;return false;},get value(){if(stage==='value-get')throw sentinel;return f.ref;}};
   const iterator={get next(){if(stage==='next-get')throw sentinel;return ()=>{if(stage==='next-call')throw sentinel;return step;};},get return(){returns++;throw 'close';}};
   const input={get [Symbol.iterator](){if(stage==='iterator-get')throw sentinel;return ()=>{if(stage==='iterator-call')throw sentinel;return iterator;};}};
   const failure=caught(()=>{f.value.ariaControlsElements=input;});expect(failure.threw).toBeTrue();expect(failure.error).toBe(sentinel);expect(returns).toBe(0);expect(f.value.ariaControlsElements).toBe(before);
  }
  const input={[Symbol.iterator](){f.element.setAttribute('aria-controls','missing');return {next(){throw 0;}};}};
  const failure=caught(()=>{f.value.ariaControlsElements=input;});expect(failure.error).toBe(0);expect([...f.value.ariaControlsElements]).toEqual([]);
 }finally{await f.close();}
});

test('ARIA native reflection does not call author wrapper attribute overrides',async()=>{
 const f=fixture();try{
  let reads=0;for(const name of ['getAttribute','setAttribute','removeAttribute','getAttributeNS','setAttributeNS','removeAttributeNS'])Object.defineProperty(f.value,name,{get(){reads++;throw 'author API';}});
  f.value.ariaActiveDescendantElement=f.ref;expect(f.value.ariaActiveDescendantElement).toBe(f.ref);f.value.ariaActiveDescendantElement=null;expect(f.value.ariaActiveDescendantElement).toBeNull();expect(reads).toBe(0);
 }finally{await f.close();}
});
