import {markNative} from './native-functions.js';

const NativeAggregateError=AggregateError;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const constructorProbe={construct(){return {};}};

// Promise jobs still come from the supplied constructor/resolve/then. Keeping
// the aggregation here lets us create errors in the operation's realm before
// entering an author's reject callback, without touching author-thrown errors
// or installing an extra promise reaction.
export function installPromiseAny(Local,page) {
  const TypeError=page.TypeError,box=page.Object;
  const functionPrototype=page.Function.prototype,arrayPrototype=page.Array.prototype;
  const errorPrototype=page.AggregateError.prototype;
  const expose=fn=>markNative(Object.setPrototypeOf(fn,functionPrototype),'');
  const get=(value,key)=>{
    if(value===null||value===undefined)throw new TypeError('Cannot read a property of null or undefined');
    return Reflect.get(object(value)?value:box(value),key,value);
  };
  const call=(fn,self,args)=>{
    if(typeof fn!=='function')throw new TypeError('Promise.any operation is not callable');
    return Reflect.apply(fn,self,args);
  };
  const aggregate=errors=>{
    // This private list cannot invoke page iterators. Native allocation keeps
    // Error's internal slots; only these fresh objects receive local parents.
    const error=new NativeAggregateError(errors,'All promises were rejected');
    Object.setPrototypeOf(error,errorPrototype);
    Object.setPrototypeOf(error.errors,arrayPrototype);
    return error;
  };
  const any={any(iterable){
    const Constructor=this;
    // Test [[Construct]] without reading properties or invoking a user trap.
    try {Reflect.construct(new Proxy(Constructor,constructorProbe),[]);}
    catch {throw new TypeError('Promise.any receiver is not a constructor');}
    let resolve,reject;
    const executor=expose({[''](yes,no){
      if(resolve!==undefined||reject!==undefined)throw new TypeError('Promise capability already initialized');
      resolve=yes;reject=no;
    }}['']);
    const promise=Reflect.construct(Constructor,[executor]);
    if(typeof resolve!=='function'||typeof reject!=='function')
      throw new TypeError('Promise capability callbacks are not callable');
    let iterator,closeOnError=false;
    try {
      const promiseResolve=Constructor.resolve;
      if(typeof promiseResolve!=='function')throw new TypeError('Promise resolve is not callable');
      iterator=call(get(iterable,Symbol.iterator),iterable,[]);
      if(!object(iterator))throw new TypeError('Iterator is not an object');
      const next=iterator.next,errors=[];
      let remaining=1;
      for(;;){
        // Failures in IteratorStepValue mark it done and do not close it.
        closeOnError=false;
        const result=call(next,iterator,[]);
        if(!object(result))throw new TypeError('Iterator result is not an object');
        if(result.done)break;
        const value=result.value;
        closeOnError=true;
        const index=errors.length;
        errors.push(undefined);
        const nextPromise=call(promiseResolve,Constructor,[value]);
        let called=false;
        const onRejected=expose({[''](reason){
          if(called)return;
          called=true;
          errors[index]=reason;
          if(--remaining===0)return call(reject,undefined,[aggregate(errors)]);
        }}['']);
        remaining++;
        call(get(nextPromise,'then'),nextPromise,[resolve,onRejected]);
      }
      if(--remaining===0)call(reject,undefined,[aggregate(errors)]);
    } catch(error) {
      if(closeOnError){
        // IteratorClose with a throw completion preserves the original error,
        // even when getting or calling return itself throws.
        try {const close=iterator.return;if(close!=null)call(close,iterator,[]);}catch{}
      }
      call(reject,undefined,[error]);
    }
    return promise;
  }}.any;
  Object.defineProperty(Local,'any',{value:any,writable:true,configurable:true});
}
