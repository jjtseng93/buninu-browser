import {types} from 'node:util';
import {adoptArrayIterator,installPageArrayIteration} from './array-iteration.js';

const TypedArray=Object.getPrototypeOf(Uint8Array);
const snapshot=Base=>({Base,constructor:Object.getOwnPropertyDescriptors(Base),prototype:Object.getOwnPropertyDescriptors(Base.prototype)});
const typedRoot=snapshot(TypedArray);
const saved=[ArrayBuffer,DataView,Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,
  Float32Array,Float64Array,BigInt64Array,BigUint64Array,...(typeof Float16Array==='undefined'?[]:[Float16Array])].map(snapshot);
const typedBuffer=typedRoot.prototype.buffer.get,typedTag=typedRoot.prototype[Symbol.toStringTag].get;
const ordinaryHasInstance=Function.prototype[Symbol.hasInstance];
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageBinary(page) {
  const TypeError=page.TypeError,objectPrototype=page.Object.prototype,functionPrototype=page.Function.prototype;
  const prototypes=new Map();
  function define(saved,constructorParent,prototypeParent,abstract=false) {
    const {Base}=saved,prototype=Object.create(prototypeParent);
    // The document constructor has a fixed prototype. Reuse a private
    // newTarget for ordinary construction, including species allocations.
    function Allocation(){}
    Allocation.prototype=prototype;
    const Local=new Proxy(function(){throw new TypeError(`${Base.name} requires new`);},{
      construct(_target,args,newTarget){
        if(abstract)throw new TypeError('TypedArray is an abstract constructor');
        // Forward the native algorithm's prototype lookup at the instant it
        // requests it. A private target supplies the document fallback without
        // reading the author's prototype a second time or touching its object.
        const target=newTarget===Local?Allocation:new Proxy(function(){},{get(_target,key){
          if(key==='prototype'){
            const value=newTarget.prototype;
            return object(value)?value:prototype;
          }
        }});
        const result=Reflect.construct(Base,args,target);
        if(types.isTypedArray(result)&&!types.isAnyArrayBuffer(args[0]))
          Object.setPrototypeOf(Reflect.apply(typedBuffer,result,[]),prototypes.get('ArrayBuffer'));
        return result;
      },
    });
    Object.setPrototypeOf(Local,constructorParent);
    for(const key of Reflect.ownKeys(saved.constructor)) {
      const descriptor=saved.constructor[key];
      Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}:descriptor);
    }
    for(const key of Reflect.ownKeys(saved.prototype)) {
      let descriptor=saved.prototype[key];
      // Direct renderer embeddings can load SES before this module. Its
      // ArrayBuffer shim makes every method non-configurable on import;
      // document operations retain the language's ordinary mutable flags.
      if(Base.name==='ArrayBuffer')descriptor={...descriptor,configurable:true,
        ...('value' in descriptor?{writable:key!==Symbol.toStringTag}:{})};
      Object.defineProperty(prototype,key,key==='constructor'?{...descriptor,value:Local}:descriptor);
    }
    // Native Web APIs may still return intrinsic buffers/views. Recognize
    // those existing results without altering their data or foreign objects.
    Object.defineProperty(Local,Symbol.hasInstance,{value(value){
      return Reflect.apply(ordinaryHasInstance,this,[value])
        ||this===Local&&Reflect.apply(ordinaryHasInstance,Base,[value]);
    },configurable:true});
    prototypes.set(Base.name,prototype);
    return Local;
  }
  const root=define(typedRoot,functionPrototype,objectPrototype,true);
  for(const item of saved){
    const typed=Object.getPrototypeOf(item.Base)===TypedArray;
    page[item.Base.name]=define(item,typed?root:functionPrototype,typed?root.prototype:objectPrototype);
  }
  const method=(target,key,operation,expose)=>{
    const value={[operation.name](...args){return expose(Reflect.apply(operation,this,args));}}[operation.name];
    Object.defineProperty(value,'length',{value:operation.length,configurable:true});
    Object.defineProperty(target,key,{value,writable:true,configurable:true});
  };
  const exposeTyped=value=>{
    Object.setPrototypeOf(value,prototypes.get(Reflect.apply(typedTag,value,[])));
    Object.setPrototypeOf(Reflect.apply(typedBuffer,value,[]),prototypes.get('ArrayBuffer'));
    return value;
  };
  // These factories always allocate fresh intrinsic results. Species-aware
  // map/filter/slice/subarray stay native and preserve author result identity.
  for(const key of ['toReversed','toSorted','with'])
    method(root.prototype,key,typedRoot.prototype[key].value,exposeTyped);
  for(const key of ['transfer','transferToFixedLength']){
    const operation=saved[0].prototype[key]?.value;
    if(operation)method(page.ArrayBuffer.prototype,key,operation,value=>Object.setPrototypeOf(value,prototypes.get('ArrayBuffer')));
  }
  for(const key of ['fromBase64','fromHex']){
    const operation=saved.find(item=>item.Base.name==='Uint8Array').constructor[key]?.value;
    if(operation)method(page.Uint8Array,key,operation,exposeTyped);
  }
  for(const key of ['setFromBase64','setFromHex']){
    const operation=saved.find(item=>item.Base.name==='Uint8Array').prototype[key]?.value;
    if(operation)method(page.Uint8Array.prototype,key,operation,value=>Object.setPrototypeOf(value,objectPrototype));
  }
  const iteratorPrototype=installPageArrayIteration(page);
  for(const key of ['entries','keys','values'])
    method(root.prototype,key,typedRoot.prototype[key].value,value=>adoptArrayIterator(value,iteratorPrototype,key==='entries'));
  Object.defineProperty(root.prototype,Symbol.iterator,{value:root.prototype.values,writable:true,configurable:true});
}
