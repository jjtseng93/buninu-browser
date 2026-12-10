// SES shares Array intrinsics between compartments, while each page has a
// mutable Array prototype. Keep native iterator state/algorithms and adapt only
// the new iterator results to the page whose next() method was called.
import {markNative} from './native-functions.js';
const entries=Array.prototype.entries,keys=Array.prototype.keys,values=Array.prototype.values;
const nativePrototype=Object.getPrototypeOf(Reflect.apply(values,[],[]));
const next=nativePrototype.next,iteratorParent=Object.getPrototypeOf(nativePrototype);
const entryIterators=new WeakSet();
const installed=new WeakMap();

export function adoptArrayIterator(value,prototype,isEntry=false){
  if(isEntry)entryIterators.add(value);
  return Object.setPrototypeOf(value,prototype);
}

export function installPageArrayIteration(page,parent=iteratorParent){
  const arrayPrototype=page.Array.prototype;
  if(arrayPrototype===Array.prototype)throw new page.TypeError('A page-local Array prototype is required');
  if(installed.has(arrayPrototype))return installed.get(arrayPrototype);
  const objectPrototype=page.Object.prototype,functionPrototype=page.Function.prototype;
  const sharedObjectPrototype=objectPrototype===Object.prototype;
  const prototype=Object.create(parent);
  const methods={
    next(){
      // Do not catch: reading an array-like's length or index can throw an
      // author's exception, which must retain its exact identity.
      const result=Reflect.apply(next,this,[]);
      if(!result.done&&entryIterators.has(this))Object.setPrototypeOf(result.value,arrayPrototype);
      return sharedObjectPrototype?result:Object.setPrototypeOf(result,objectPrototype);
    },
    entries(){return iterator(this,entries,true);},
    keys(){return iterator(this,keys,false);},
    values(){return iterator(this,values,false);},
  };
  function iterator(self,method,isEntry){
    const value=Reflect.apply(method,self,[]);
    return adoptArrayIterator(value,prototype,isEntry);
  }
  for(const fn of Object.values(methods)){
    Object.setPrototypeOf(fn,functionPrototype);
    markNative(fn);
  }
  Object.defineProperty(prototype,'next',{value:methods.next,writable:true,configurable:true});
  Object.defineProperty(prototype,Symbol.toStringTag,{value:'Array Iterator',configurable:true});
  for(const key of ['entries','keys','values'])Object.defineProperty(arrayPrototype,key,{value:methods[key],writable:true,configurable:true});
  Object.defineProperty(arrayPrototype,Symbol.iterator,{value:methods.values,writable:true,configurable:true});
  installed.set(arrayPrototype,prototype);
  return prototype;
}
