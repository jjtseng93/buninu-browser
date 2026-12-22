import {AsyncLocalStorage} from 'node:async_hooks';
import {creationRealmOf,registerBoundFunction} from './callback-realm.js';

// The entry settings describe the outermost script. The incumbent is
// the innermost author script, or its backup when a host invokes a
// callback asynchronously. Neither is necessarily the Web IDL receiver.
const executing=new AsyncLocalStorage();
const settings=new WeakMap(),facades=new WeakMap(),originals=new WeakMap();
export const incumbentWindow=()=>executing.getStore()?.incumbent;
export const entryWindow=()=>executing.getStore()?.entry;
export const originalWindowFunction=value=>originals.get(value)??value;

export function asIncumbent(handle,task){
  if(!handle)return task();
  let context=settings.get(handle);
  if(!context)settings.set(handle,context={entry:handle,incumbent:handle});
  return executing.run(context,task);
}

// Only user functions obtained through a same-origin WindowProxy enter
// the child script's settings. Borrowing a built-in must not do so.
export function windowFunction(fn,handle){
  if(typeof fn!=='function'||creationRealmOf(fn)?.window!==handle)return fn;
  let facade=facades.get(fn);
  if(facade)return facade;
  const invoke=task=>{
    const entry=entryWindow();
    return entry&&entry!==handle?executing.run({entry,incumbent:handle},task):asIncumbent(handle,task);
  };
  facade=new Proxy(fn,{
    apply(target,receiver,args){return invoke(()=>Reflect.apply(target,receiver,args))},
    construct(target,args,newTarget){return invoke(()=>Reflect.construct(target,args,newTarget))},
  });
  registerBoundFunction(facade,fn);
  facades.set(fn,facade);
  originals.set(facade,fn);
  return facade;
}
