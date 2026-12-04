import {test,expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createElementInternalsInterface} from '../lib/renderer/element-internals.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
import {submitBehaviorOf} from '../lib/happy-dom/element-behavior-state.js';

const native=new WeakMap();
function fixture(){
 const {window,document}=parseHTMLDocument('<!doctype html><body></body>'),wrappers=new WeakMap(),definitions=new WeakMap();
 const realm={window,wrap(node){if(node==null)return null;if(!wrappers.has(node)){const wrapper={};wrappers.set(node,wrapper);native.set(wrapper,node);}return wrappers.get(node);},live:fn=>fn().map(node=>realm.wrap(node))};
 const g=runInNewContext('({Object,Array,Function,TypeError,DOMException:class DOMException extends Error{constructor(message,name){super(message);this.name=name}}})');
 const api=createElementInternalsInterface({realm,nodeOf:value=>native.get(value),definitionOf:node=>definitions.get(node)});
 api.initialize(g);Object.assign(g,api.globals);
 const custom=(face=true)=>{const node=document.createElement('x-submit');definitions.set(node,{state:'custom',autonomous:true});customElementStates.set(node,{state:'custom',autonomous:true,definition:{formAssociated:face}});return {node,wrapper:realm.wrap(node)};};
 return {api,g,custom,document,realm,close:()=>window.happyDOM.close()};
}
function caught(fn){try{fn();return {threw:false}}catch(error){return {threw:true,error}}}
function errorIs(fn,C,name){const r=caught(fn);expect(r.threw).toBeTrue();expect(Object.getPrototypeOf(r.error)).toBe(C.prototype);if(name)expect(r.error.name).toBe(name);}

test('submit behavior uses private cross-realm brands, captured exceptions and a non-subclassable constructor',()=>{
 const a=fixture(),b=fixture();try{
  const A=a.g.HTMLSubmitButtonBehavior,B=b.g.HTMLSubmitButtonBehavior,x=new A();
  expect(x instanceof a.g.ElementBehavior).toBeTrue();expect(Object.getPrototypeOf(A)).toBe(a.g.ElementBehavior);
  expect(Object.prototype.toString.call(x)).toBe('[object HTMLSubmitButtonBehavior]');expect(Object.keys(x)).toEqual([]);
  errorIs(()=>A(),a.g.TypeError);errorIs(()=>new a.g.ElementBehavior(),a.g.TypeError);errorIs(()=>new(class extends A{})(),a.g.TypeError);
  const get=Object.getOwnPropertyDescriptor(B.prototype,'value').get,set=Object.getOwnPropertyDescriptor(B.prototype,'value').set;
  set.call(x,42);expect(get.call(x)).toBe('42');
  for(const bad of [{},Object.create(A.prototype),new Proxy(x,{})])errorIs(()=>get.call(bad),b.g.TypeError);
  const captured=b.g.TypeError;b.g.TypeError=function(){throw 'replaced'};errorIs(()=>set.call({},'x'),captured);
  for(const key of ['form','labels'])errorIs(()=>x[key],a.g.DOMException,'InvalidStateError');
 }finally{a.close();b.close();}
});

test('behavior IDL properties preserve raw DOMStrings and normalize only formAction USVString',()=>{
 const a=fixture();try{
  const b=new a.g.HTMLSubmitButtonBehavior();expect([b.disabled,b.formNoValidate]).toEqual([false,false]);
  for(const key of ['formAction','formEnctype','formMethod','formTarget','name','value']){
   expect(b[key]).toBe('');b[key]=null;expect(b[key]).toBe('null');b[key]=undefined;expect(b[key]).toBe('undefined');
   b[key]='a\ud800b';expect(b[key]).toBe(key==='formAction'?'a\ufffdb':'a\ud800b');
   errorIs(()=>{b[key]=Symbol()},a.g.TypeError);
  }
  b.formMethod='PoSt';expect(b.formMethod).toBe('PoSt');b.formEnctype='not/an-encoding';expect(b.formEnctype).toBe('not/an-encoding');
  b.disabled={valueOf(){throw 'not boolean coercion'}};expect(b.disabled).toBeTrue();b.formNoValidate=0;expect(b.formNoValidate).toBeFalse();
  const old=b.name;for(const sentinel of [0,null,undefined,{marker:true}]){const r=caught(()=>{b.name={toString(){throw sentinel}}});expect(r.threw).toBeTrue();expect(r.error).toBe(sentinel);expect(b.name).toBe(old);}
 }finally{a.close();}
});

test('attachInternals snapshots behaviors in its realm and claims each behavior at most once',()=>{
 const a=fixture(),b=fixture();try{
  const host=a.custom(),behavior=new b.g.HTMLSubmitButtonBehavior(),input=[behavior];
  const i=a.api.attachInternals.call(host.wrapper,{behaviors:input});input.length=0;
  expect([...i.behaviors]).toEqual([behavior]);expect(Object.getPrototypeOf(i.behaviors)).toBe(a.g.Array.prototype);expect(Object.isFrozen(i.behaviors)).toBeTrue();expect(i.behaviors).toBe(i.behaviors);
  const another=a.custom();errorIs(()=>a.api.attachInternals.call(another.wrapper,{behaviors:[behavior]}),a.g.TypeError);
  errorIs(()=>a.api.attachInternals.call(another.wrapper),a.g.DOMException,'NotSupportedError');
  const fresh=new a.g.HTMLSubmitButtonBehavior(),duplicate=a.custom();errorIs(()=>a.api.attachInternals.call(duplicate.wrapper,{behaviors:[fresh,fresh]}),a.g.TypeError);
  const good=a.api.attachInternals.call(a.custom().wrapper,{behaviors:[fresh]});expect(good.behaviors[0]).toBe(fresh);
  const empty=a.api.attachInternals.call(a.custom().wrapper);expect([...empty.behaviors]).toEqual([]);expect(Object.isFrozen(empty.behaviors)).toBeTrue();expect(empty.behaviors).toBe(empty.behaviors);
 }finally{a.close();b.close();}
});

test('behavior sequence conversion precedes attachment checks and never closes a failed iterator',()=>{
 const a=fixture();try{
  const host=a.custom(),behavior=new a.g.HTMLSubmitButtonBehavior();let reads=0,closed=false;
  function* values(){try{yield behavior;yield {};yield behavior}finally{closed=true}}
  const iterator=values();errorIs(()=>a.api.attachInternals.call(host.wrapper,{get behaviors(){reads++;return iterator}}),a.g.TypeError);
  expect(reads).toBe(1);expect(closed).toBeFalse();expect(iterator.next()).toEqual({value:behavior,done:false});iterator.return();
  const i=a.api.attachInternals.call(host.wrapper,{behaviors:[behavior]});expect(i.behaviors[0]).toBe(behavior);
  let returnReads=0;const sentinel=0;const result=caught(()=>a.api.attachInternals.call(host.wrapper,{behaviors:{[Symbol.iterator](){return {next(){return {get value(){throw sentinel},done:false}},get return(){returnReads++;throw 'unexpected'}}}}}));
  expect(result).toEqual({threw:true,error:0});expect(returnReads).toBe(0);
  let dictionaryRead=false;errorIs(()=>a.api.attachInternals.call({}, {get behaviors(){dictionaryRead=true;return []}}),a.g.TypeError);expect(dictionaryRead).toBeFalse();
  for(const value of [null,{},1,'x',[null],[undefined],[Object.create(a.g.HTMLSubmitButtonBehavior.prototype)],{[Symbol.iterator](){return 0}},{[Symbol.iterator](){return {next:0}}}])
   errorIs(()=>a.api.attachInternals.call(a.custom().wrapper,{behaviors:value}),a.g.TypeError);
 }finally{a.close();}
});

test('behavior form follows association and its default role does not change ARIA attributes',()=>{
 const a=fixture();try{
  const host=a.custom(),behavior=new a.g.HTMLSubmitButtonBehavior(),i=a.api.attachInternals.call(host.wrapper,{behaviors:[behavior]});
  expect(behavior.form).toBeNull();const first=a.document.createElement('form'),second=a.document.createElement('form');first.id='one';second.id='two';a.document.body.append(first,second);first.append(host.node);
  expect(behavior.form).toBe(a.realm.wrap(first));host.node.setAttribute('form','two');expect(behavior.form).toBe(a.realm.wrap(second));host.node.removeAttribute('form');host.node.remove();expect(behavior.form).toBeNull();
  expect(a.api.defaultAriaValue(host.node,'role')).toBe('button');expect(i.role).toBeNull();expect(host.node.getAttribute('role')).toBeNull();i.role='link';expect(a.api.defaultAriaValue(host.node,'role')).toBe('link');
  const plain=a.custom(false),other=new a.g.HTMLSubmitButtonBehavior();a.api.attachInternals.call(plain.wrapper,{behaviors:[other]});expect(other.form).toBeNull();errorIs(()=>other.labels,a.g.DOMException,'NotSupportedError');
 }finally{a.close();}
});


test('behavior activation after adoption uses the current document submission hook',()=>{
 const a=fixture(),b=fixture();try{
  const calls=[];a.realm.hooks={submitForm:()=>calls.push('old')};b.realm.hooks={submitForm:()=>calls.push('current')};
  const host=a.custom(),behavior=new a.g.HTMLSubmitButtonBehavior();a.api.attachInternals.call(host.wrapper,{behaviors:[behavior]});
  const form=b.document.createElement('form');b.document.body.append(form);form.append(host.node);
  expect(host.node.ownerDocument).toBe(b.document);submitBehaviorOf(host.node).activate();expect(calls).toEqual(['current']);
  a.api.dispose();submitBehaviorOf(host.node).activate();expect(calls).toEqual(['current','current']);
  b.api.dispose();submitBehaviorOf(host.node).activate();expect(calls).toEqual(['current','current']);
 }finally{a.close();b.close();}
});


test('behavior FrozenArray creates own data properties without invoking author prototype setters',()=>{
 const a=fixture();try{
  const behavior=new a.g.HTMLSubmitButtonBehavior(),host=a.custom(),other=a.custom();let calls=0;
  Object.defineProperty(a.g.Array.prototype,'0',{configurable:true,set(){calls++;a.api.attachInternals.call(other.wrapper,{behaviors:[behavior]});throw Error('array setter must not run')}});
  let internals;try{internals=a.api.attachInternals.call(host.wrapper,{behaviors:[behavior]})}finally{delete a.g.Array.prototype[0]}
  expect(calls).toBe(0);expect(Object.getOwnPropertyDescriptor(internals.behaviors,'0').value).toBe(behavior);expect(Object.isFrozen(internals.behaviors)).toBeTrue();
  errorIs(()=>a.api.attachInternals.call(other.wrapper,{behaviors:[behavior]}),a.g.TypeError);
 }finally{a.close();}
});
