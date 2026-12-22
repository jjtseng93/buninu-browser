import {types} from 'node:util';
import {installFunctionRestrictions} from './function-restrictions.js';

export function createPageFunctionLiterals(page,helper,register,iterators) {
  const prototypes=new Map(),pendingNames=new WeakSet();
  // Dynamic code can still create classes after global cleanup. The realm's
  // original intrinsics do not follow a replacement of globalThis.Object.
  const functionPrototype=helper.Function.prototype,objectPrototype=page.Object.prototype;
  installFunctionRestrictions(functionPrototype,page);
  for(const sample of [function(){},async function(){},function*(){},async function*(){}]){
    const shared=Object.getPrototypeOf(sample),C=helper(sample);
    let prototype=C.prototype;
    if(prototype===shared){
      prototype=Object.create(functionPrototype);
      for(const key of Reflect.ownKeys(shared))if(key!=='constructor'){
        const descriptor={...Object.getOwnPropertyDescriptor(shared,key),configurable:true};
        if('value' in descriptor)descriptor.writable=true;
        if(iterators&&descriptor.value===iterators.sharedGeneratorPrototype)descriptor.value=iterators.generatorPrototype;
        Object.defineProperty(prototype,key,descriptor);
      }
      Object.defineProperty(prototype,'constructor',{value:C,writable:true,configurable:true});
      Object.setPrototypeOf(C,helper.Function);
    }else Object.setPrototypeOf(C,functionPrototype);
    Object.defineProperty(C,'prototype',{value:prototype,writable:false});
    prototypes.set(shared,prototype);
    if(iterators&&prototype.prototype===iterators.generatorPrototype)
      Object.defineProperty(iterators.generatorPrototype,'constructor',{value:prototype,configurable:true});
  }
  const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
  function adopt(fn,name='',mode=0){
    if(typeof fn!=='function'||types.isProxy(fn)||!Object.isExtensible(fn))return fn;
    const parent=prototypes.get(Object.getPrototypeOf(fn));
    if(parent)Object.setPrototypeOf(fn,parent);
    const own=Object.getOwnPropertyDescriptor(fn,'prototype')?.value;
    if(object(own)&&Object.getPrototypeOf(own)===Object.prototype)Object.setPrototypeOf(own,objectPrototype);
    if(iterators&&object(own)&&Object.getPrototypeOf(own)===iterators.sharedGeneratorPrototype)
      Object.setPrototypeOf(own,iterators.generatorPrototype);
    if(mode===1)setLiteralName(fn,name);
    else if(mode===2)pendingNames.add(fn);
    else if(mode===3){
      adoptMethods(fn,fn);
      if(object(own))adoptMethods(own,fn);
    }
    return register(fn);
  }
  function setLiteralName(fn,name){
    // Literal names are URI-encoded by the rewriter. Plain identifiers
    // can keep their existing string without decoding it again.
    const value=typeof name==="string"&&!name.includes("%")?name:decodeURIComponent(name);
    Object.defineProperty(fn,"name",{value,configurable:true});
  }
  function adoptMethods(target,fn){
    for(const key of Reflect.ownKeys(target)){
      if(key==="constructor")continue;
      const {value,get,set}=Object.getOwnPropertyDescriptor(target,key);
      if(typeof value==="function"&&value!==fn)adopt(value);
      if(get&&get!==fn)adopt(get);
      if(set&&set!==fn)adopt(set);
    }
  }
  function nameProperties(value){
    for(const key of Reflect.ownKeys(value)){
      const fn=Object.getOwnPropertyDescriptor(value,key)?.value;
      if(typeof fn==='function'&&pendingNames.has(fn)){
        pendingNames.delete(fn);
        Object.defineProperty(fn,'name',{value:typeof key==='symbol'?key.description===undefined?'':`[${key.description}]`:key,configurable:true});
      }
    }
  }
  return {adopt,nameProperties};
}
