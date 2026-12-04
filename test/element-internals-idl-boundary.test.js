import {test,expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createElementInternalsInterface} from '../lib/renderer/element-internals.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
function fixture(){
 const {window,document}=parseHTMLDocument('<body>'),natives=new WeakMap(),wrappers=new WeakMap();
 const realm={wrapValidity:value=>value,wrap(node){if(!node)return null;let wrapper=wrappers.get(node);if(!wrapper){wrapper={};wrappers.set(node,wrapper);natives.set(wrapper,node);}return wrapper;}};
 const global=runInNewContext(`({Object,Array,Function,TypeError,DOMException:class DOMException extends Error {constructor(message,name){super(message);this.name=name;}}})`);
 const api=createElementInternalsInterface({realm,nodeOf:value=>natives.get(value),definitionOf:()=>({state:'custom',autonomous:true,disableInternals:false})});
 api.initialize(global);Object.assign(global,api.globals);
 function internals(formAssociated=true){const node=document.createElement('x-idl');customElementStates.set(node,{state:'custom',autonomous:true,definition:{formAssociated}});return api.attachInternals.call(realm.wrap(node));}
 return {global,internals,close:()=>window.happyDOM.close()};
}

test('ElementInternals operation arities follow IDL while factory accessors retain their realm',async()=>{
 const a=fixture();try{
  for(const C of [a.global.ElementInternals,a.global.CustomStateSet,a.global.HTMLSubmitButtonBehavior])
   for(const key of Reflect.ownKeys(C.prototype)){
    const desc=Object.getOwnPropertyDescriptor(C.prototype,key);
    for(const kind of ['get','set'])if(desc[kind]){
     // Public names are applied later by page bootstrap markNativeApi.
     expect(desc[kind].length).toBe(kind==='get'?0:1);
     expect(Object.getPrototypeOf(desc[kind])).toBe(a.global.Function.prototype);
     const name=Object.getOwnPropertyDescriptor(desc[kind],'name');expect(name.writable).toBe(false);expect(name.enumerable).toBe(false);expect(name.configurable).toBe(true);
    }
   }
  const p=a.global.ElementInternals.prototype;
  expect(p.setFormValue.length).toBe(1);expect(p.setValidity.length).toBe(0);
 }finally{await a.close();}
});

test('CustomStateSet iterator is non-enumerable while keys remains the values alias',async()=>{
 const a=fixture();try{
  const p=a.global.CustomStateSet.prototype,desc=Object.getOwnPropertyDescriptor(p,Symbol.iterator),keys=Object.getOwnPropertyDescriptor(p,'keys');
  expect(desc.enumerable).toBe(false);expect(desc.writable).toBe(true);expect(desc.configurable).toBe(true);
  expect(desc.value).toBe(p.values);expect(p.keys).toBe(p.values);expect(p.keys.name).toBe('values');expect(keys.enumerable).toBe(true);
  const states=a.internals().states;states.add('one');states.add('two');expect([...states.keys()]).toEqual(['one','two']);
  const iterator=states.values();states.add('three');expect([...iterator]).toEqual(['one','two','three']);
 }finally{await a.close();}
});

test('setValidity omitted flags clear validity while branding, unsupported elements and conversion errors remain real',async()=>{
 const a=fixture(),b=fixture();try{
  const i=a.internals(),set=b.global.ElementInternals.prototype.setValidity;
  for(const args of [[],[undefined],[null],[{}]]){
   i.setValidity({customError:true},'invalid');expect(i.validationMessage).toBe('invalid');
   expect(Reflect.apply(set,i,args)).toBeUndefined();expect(i.validity.valid).toBe(true);expect(i.validationMessage).toBe('');
  }
  let error;try{set.call({});}catch(value){error=value;}expect(Object.getPrototypeOf(error)).toBe(b.global.TypeError.prototype);
  try{set.call(a.internals(false));}catch(value){error=value;}expect(error.name).toBe('NotSupportedError');expect(Object.getPrototypeOf(error)).toBe(b.global.DOMException.prototype);
  i.setValidity({customError:true},'retained');
  const sentinel={};try{set.call(i,{get badInput(){throw sentinel;}});}catch(value){error=value;}expect(error).toBe(sentinel);expect(i.validationMessage).toBe('retained');
  expect(()=>set.call(i,17)).toThrow(b.global.TypeError);expect(i.validationMessage).toBe('retained');
  expect(()=>i.setFormValue()).toThrow(a.global.TypeError);
 }finally{await a.close();await b.close();}
});
