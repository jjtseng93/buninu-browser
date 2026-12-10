import {types} from 'node:util';
import {installFunctionRestrictions} from './function-restrictions.js';

export function createPageFunctionLiterals(page,helper,register,iterators) {
  const prototypes=new Map(),pendingNames=new WeakSet();
  const functionPrototype=helper.Function.prototype;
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
    if(object(own)&&Object.getPrototypeOf(own)===Object.prototype)Object.setPrototypeOf(own,page.Object.prototype);
    if(iterators&&object(own)&&Object.getPrototypeOf(own)===iterators.sharedGeneratorPrototype)
      Object.setPrototypeOf(own,iterators.generatorPrototype);
    if(mode===1)Object.defineProperty(fn,'name',{value:decodeURIComponent(name),configurable:true});
    else if(mode===2)pendingNames.add(fn);
    if(mode===3){
      for(const target of [fn,own])if(object(target))for(const key of Reflect.ownKeys(target)){
        if(key==='constructor')continue;
        const descriptor=Object.getOwnPropertyDescriptor(target,key);
        for(const value of [descriptor.value,descriptor.get,descriptor.set])if(value!==fn)adopt(value);
      }
    }
    return register(fn);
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
