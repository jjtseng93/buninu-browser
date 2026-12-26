import {reactionAttached} from './rejections.js';
import {types} from 'node:util';
import {caughtErrorAdopter} from './caught-error.js';
import {markNative} from './native-functions.js';
import {installPromiseAggregates} from './promise-aggregates.js';
import {installPromiseAny} from './promise-any.js';

const constructorDescriptors=Object.getOwnPropertyDescriptors(Promise);
const prototypeDescriptors=Object.getOwnPropertyDescriptors(Promise.prototype);
const ordinaryHasInstance=Function.prototype[Symbol.hasInstance];

export function installPagePromise(page,register) {
  const Base=page.Promise,TypeError=page.TypeError;
  const objectPrototype=page.Object.prototype,functionPrototype=page.Function.prototype;
  // Ordinary promises share one private newTarget per document. A custom
  // newTarget can expose a getter or change its prototype between calls.
  function Allocation(){}

  function allocationFor(target) {
    const parent=target.prototype;
    if(parent===prototype||parent===null||typeof parent!=='object'&&typeof parent!=='function')return Allocation;
    function CustomAllocation(){}
    CustomAllocation.prototype=parent;
    return CustomAllocation;
  }
  // A derived constructor returns the native promise without allocating a
  // receiver or reading new.target.prototype before validating the executor.
  // Only calls without new need a proxy trap for the document TypeError.
  const Local=new Proxy(class Promise extends null {
    constructor(executor){
      const newTarget=new.target;
      // Promise validates the executor before reading newTarget.prototype.
      if(typeof executor!=='function')throw new TypeError('Promise executor is not callable');
      const allocation=newTarget===Local?Allocation:allocationFor(newTarget);
      const promise=Reflect.construct(Base,[(resolve,reject)=>{
        // These two functions were just created by the native constructor.
        // Expose them in this document before entering the author's executor.
        Object.setPrototypeOf(resolve,functionPrototype);
        Object.setPrototypeOf(reject,functionPrototype);
        return executor(resolve,reject);
      }],allocation);
      register?.(promise);
      return promise;
    }
  },{apply(){throw new TypeError('Promise requires new');}});
  const prototype=Local.prototype;
  Allocation.prototype=prototype;
  Object.setPrototypeOf(prototype,objectPrototype);
  Object.setPrototypeOf(Local,functionPrototype);
  for(const key of Reflect.ownKeys(constructorDescriptors)) {
    const descriptor=constructorDescriptors[key];
    Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}
      :'value' in descriptor?{...descriptor,value:Reflect.get(Base,key)}:descriptor);
  }
  for(const key of Reflect.ownKeys(prototypeDescriptors)) {
    const descriptor=prototypeDescriptors[key];
    Object.defineProperty(prototype,key,key==='constructor'?{...descriptor,value:Local}
      :'value' in descriptor?{...descriptor,value:Reflect.get(Base.prototype,key)}:descriptor);
  }
  // An exception thrown by native code in a reaction (for example a Wasm
  // trap) reaches the next rejection handler without entering a catch block.
  // Adopt only intrinsic errors, preserving the reason and the native job.
  const adopt=caughtErrorAdopter(page),nativeThen=prototypeDescriptors.then.value;
  const then={then(fulfilled,rejected){
    const result=Reflect.apply(nativeThen,this,[fulfilled,typeof rejected!=='function'?rejected:reason=>{
      adopt(reason);
      return Reflect.apply(rejected,undefined,[reason]);
    }]);
    reactionAttached(this);
    return result;
  }}.then;
  Object.setPrototypeOf(then,functionPrototype);
  Object.defineProperty(prototype,'then',{...prototypeDescriptors.then,value:markNative(then,'then')});
  // Async functions and host Web APIs can still return intrinsic promises.
  Object.defineProperty(Local,Symbol.hasInstance,{value(value){
    return Reflect.apply(ordinaryHasInstance,this,[value])
      ||this===Local&&Reflect.apply(ordinaryHasInstance,Base,[value]);
  },configurable:true});
  // Static settlement keeps both capability functions private. Avoid the
  // document executor bridge when neither function can reach author code.
  // Native promises still need PromiseResolve's observable constructor check.
  const nativeResolve = Base.resolve, nativeReject = Base.reject;
  const statics = {
    resolve(value) {
      if (this !== Local) return Reflect.apply(nativeResolve, this, [value]);
      if (types.isPromise(value) && value.constructor === Local) return value;
      const promise=Reflect.construct(Base, [resolve => resolve(value)], Allocation);
      register?.(promise);
      return promise;
    },
    reject(reason) {
      if (this !== Local) return Reflect.apply(nativeReject, this, [reason]);
      const promise=Reflect.construct(Base, [(_, reject) => reject(reason)], Allocation);
      register?.(promise);
      return promise;
    },
  };
  for (const name of ['resolve', 'reject'])
    Object.defineProperty(Local, name, {...constructorDescriptors[name], value:statics[name]});
  if(Base.withResolvers) {
    const operation=Base.withResolvers;
    Object.defineProperty(Local,'withResolvers',{...constructorDescriptors.withResolvers,value:{withResolvers(){
      const result=Reflect.apply(operation,this,[]);
      Object.setPrototypeOf(result,objectPrototype);
      return result;
    }}.withResolvers});
  }
  installPromiseAggregates(Local,Base,{arrayPrototype:page.Array.prototype,objectPrototype,functionPrototype});
  installPromiseAny(Local,page);
  page.Promise=Local;
}
