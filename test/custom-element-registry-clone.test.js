import {test,expect} from 'bun:test';
import {types} from 'node:util';
import * as workerThreads from 'node:worker_threads';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createCustomElementRegistryInterface,nativeRegistryFrom,isCustomElementRegistry,registryFacadeMarker} from '../lib/renderer/custom-element-registry.js';
import {prepareIDBValue} from '../lib/indexeddb/value-codec.js';
async function scope(run) {
 const {window}=parseHTMLDocument('<body>');
 try {
  const api=createCustomElementRegistryInterface({window,nodeOf:()=>null,definitionOperations:record=>({
   define(name,ctor){record.constructors.set(name,ctor);record.definitions.set(ctor,{name});},upgrade(){},
  })});
  api.initializeIntrinsics(globalThis);await run(api.globals);
 } finally {await window.happyDOM.close();}
}
const cloneFailure=fn=>{try{fn();return 'accepted';}catch(error){return error.name;}};

test('global and scoped registry brands reject native clone and IDB graphs before reading expandos',async()=>{
 await scope(({CustomElementRegistry,customElements})=>{
  let reads=0;
  for(const value of [customElements,new CustomElementRegistry()]) {
   Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw Error('author getter');}});
   for(const graph of [value,{nested:value},[value],new Map([[value,1]]),new Set([value])]) {
    expect(cloneFailure(()=>structuredClone(graph))).toBe('DataCloneError');
    expect(cloneFailure(()=>prepareIDBValue(graph,null,isCustomElementRegistry))).toBe('DataCloneError');
   }
   expect(cloneFailure(()=>prepareIDBValue(new Error('cause',{cause:value}),null,isCustomElementRegistry))).toBe('DataCloneError');
  }
  expect(reads).toBe(0);
 });
});

test('registry facades preserve subclass private fields, brands and prototype mutations',async()=>{
 await scope(({CustomElementRegistry})=>{
  class Derived extends CustomElementRegistry {#token=43;read(){return this.#token;}}
  const registry=new Derived(),get=CustomElementRegistry.prototype.get;
  function Author(){}
  registry.define('scope-private',Author);
  expect(registry instanceof Derived).toBe(true);expect(registry.read()).toBe(43);
  expect(registry.getName(Author)).toBe('scope-private');expect(registry.get('scope-private')).toBe(Author);
  expect(nativeRegistryFrom(registry,(_name,message)=>new TypeError(message))).toBeTruthy();
  Object.setPrototypeOf(registry,null);
  expect(get.call(registry,'scope-private')).toBe(Author);
  expect(cloneFailure(()=>structuredClone(registry))).toBe('DataCloneError');
 });
});

test('author lookalikes stay ordinary cloneable records and do not acquire the registry brand',async()=>{
 await scope(({CustomElementRegistry})=>{
  const lookalike=Object.create(CustomElementRegistry.prototype);lookalike.answer=47;
  expect(structuredClone(lookalike)).toEqual({answer:47});
  expect(prepareIDBValue(lookalike).value).toEqual({answer:47});
  expect(()=>CustomElementRegistry.prototype.get.call(lookalike,'scope-any')).toThrow(TypeError);
 });
});


test('registry marker chooses native object identity and falls back for absent, stub or throwing capabilities',async()=>{
 const reject=fn=>{try{fn();return 'accepted';}catch(error){return error.name;}};
 for(const unsupported of [null,()=>{},()=>{throw new Error('unsupported');}]) {
  const input={answer:67},value=registryFacadeMarker(unsupported)(input);
  expect(value.answer).toBe(67);expect(types.isProxy(value)).toBe(true);
  expect(reject(()=>structuredClone({nested:value}))).toBe('DataCloneError');
 }
 // Shipping tests also run on old Bun. Determine capability from behavior;
 // the native benchmark runner separately requires the optimized branch.
 let nativeSupport=false;
 if(typeof workerThreads.markAsUncloneable==='function') {
  const probe={};
  try{workerThreads.markAsUncloneable(probe);nativeSupport=reject(()=>structuredClone({nested:probe}))==='DataCloneError';}catch{}
 }
 const input={},keys=Reflect.ownKeys(input),value=registryFacadeMarker()(input);
 expect(value===input).toBe(nativeSupport);expect(types.isProxy(value)).toBe(!nativeSupport);
 expect(Reflect.ownKeys(value)).toEqual(keys);
 expect(reject(()=>structuredClone({nested:value}))).toBe('DataCloneError');
 await scope(({CustomElementRegistry,customElements})=>{
  for(const registry of [customElements,new CustomElementRegistry()]){
   expect(types.isProxy(registry)).toBe(!nativeSupport);expect(isCustomElementRegistry(registry)).toBe(true);
  }
 });
});
