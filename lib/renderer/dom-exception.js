import {types} from 'node:util';
import {encodingString} from './encoding-string.js';
import {markNative} from './native-functions.js';

// Capture native slots before SES hardens the shared interfaces. Page-facing
// prototypes are independent, while native clone/storage keep using the slots.
export const NativeDOMException=globalThis.DOMException;
const nativePrototype=NativeDOMException.prototype;
const getters=Object.fromEntries(['code','name','message'].map(key=>[key,
  Object.getOwnPropertyDescriptor(nativePrototype,key).get]));
const constants=Object.keys(NativeDOMException).map(key=>[key,NativeDOMException[key]]);
const nativeIsError=Error.isError??types.isNativeError;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const brands=new WeakMap();
export function isNativeDOMException(value){
  if(!object(value)||types.isProxy(value))return false;
  const known=brands.get(value);if(known!==undefined)return known;
  let result=false;try{Reflect.apply(getters.name,value,[]);result=true;}catch{}
  brands.set(value,result);return result;
}
// Structured clone may throw either a fresh engine exception or an arbitrary
// value thrown by an author getter. Only brand a new backend DataCloneError.
// Inspect native slots directly, without invoking accessors or Proxy traps.
export function cloneException(error,Constructor){
  return backendException(error,Constructor,'DataCloneError');
}

export function backendException(error,Constructor,expectedName){
  if(!Constructor||Constructor===NativeDOMException||brands.has(error)||
      !isNativeDOMException(error)||Object.getPrototypeOf(error)!==nativePrototype)return error;
  const name=Reflect.apply(getters.name,error,[]);
  if(expectedName!==undefined&&name!==expectedName)return error;
  return new Constructor(Reflect.apply(getters.message,error,[]),name);
}
export function createDOMException(){
  let intrinsics={TypeError};
  const isError={isError(value){return nativeIsError(value)||isNativeDOMException(value);}}.isError;
  const fail=message=>{throw new intrinsics.TypeError(message);};
  const string=value=>encodingString(value,(_name,message)=>new intrinsics.TypeError(
    "Failed to construct 'DOMException': "+(message==='Cannot convert a Symbol to a string'?'Cannot convert a Symbol value to a string':message)));
  const DOMException=new Proxy(function DOMException(){
    fail("Failed to construct 'DOMException': Please use the 'new' operator, this DOM object constructor cannot be called as a function.");
  },{construct(_target,args,newTarget){
    // Read the target prototype once, before argument conversion, as browser
    // DOM constructors do. Author getter/converter exceptions pass unchanged.
    const prototype=newTarget.prototype;
    const message=args[0]===undefined?'':string(args[0]);
    const name=args[1]===undefined?'Error':string(args[1]);
    const value=new NativeDOMException(message,name);
    Object.setPrototypeOf(value,object(prototype)?prototype:DOMException.prototype);
    brands.set(value,true);
    return value;
  }});
  const prototype=Object.create(Error.prototype);
  for(const key of ['code','name','message']){
    const getter=Object.getOwnPropertyDescriptor({get [key](){
      try{return Reflect.apply(getters[key],this,[]);}catch{fail('Illegal invocation');}
    }},key).get;
    Object.defineProperty(prototype,key,{get:getter,enumerable:true,configurable:true});
  }
  for(const [key,value]of constants)for(const target of [DOMException,prototype])
    Object.defineProperty(target,key,{value,enumerable:true});
  Object.defineProperties(prototype,{
    constructor:{value:DOMException,writable:true,configurable:true},
    [Symbol.toStringTag]:{value:'DOMException',configurable:true},
  });
  Object.defineProperty(DOMException,'prototype',{value:prototype,writable:false});
  // Some older binding paths still throw backend exceptions directly. Keep
  // their established instanceof behavior without treating another document's
  // newly owned exceptions as local. Ownership of these backend failures is a
  // separate migration: never rewrite an author's thrown object in a catch.
  const hasInstance={ [Symbol.hasInstance](value){
    return Reflect.apply(Function.prototype[Symbol.hasInstance],this,[value])
      ||this===DOMException&&isNativeDOMException(value)&&Object.getPrototypeOf(value)===nativePrototype;
  }}[Symbol.hasInstance];
  Object.defineProperty(DOMException,Symbol.hasInstance,{value:hasInstance,configurable:true});
  const limits=new WeakMap();
  const limit=value=>{
    if(value===undefined)return null;
    if(typeof value==='symbol'||typeof value==='bigint')fail('Expected a finite number');
    const number=Number(value);
    if(!Number.isFinite(number))fail('Expected a finite number');
    return number;
  };
  function QuotaExceededError(message='',options=undefined){
    if(!new.target)fail('QuotaExceededError requires new');
    message=string(message);
    if(options!=null&&!object(options))fail('Options must be a dictionary');
    const data={quota:limit(options?.quota),requested:limit(options?.requested)};
    const value=Reflect.construct(DOMException,[message,'QuotaExceededError'],new.target);
    limits.set(value,data);
    return value;
  }
  Object.setPrototypeOf(QuotaExceededError,DOMException);
  Object.setPrototypeOf(QuotaExceededError.prototype,prototype);
  Object.defineProperty(QuotaExceededError,'prototype',{writable:false});
  Object.defineProperty(QuotaExceededError.prototype,Symbol.toStringTag,{value:'QuotaExceededError',configurable:true});
  for(const key of ['quota','requested']){
    const descriptor=Object.getOwnPropertyDescriptor({get [key](){
      const data=limits.get(this);
      if(!data)fail('Illegal invocation');
      return data[key];
    }},key);
    Object.defineProperty(QuotaExceededError.prototype,key,descriptor);
  }
  return {DOMException,QuotaExceededError,isError,initialize(page){
    intrinsics={TypeError:page.TypeError};
    Object.setPrototypeOf(DOMException,page.Function.prototype);
    Object.setPrototypeOf(prototype,page.Error.prototype);
    markNative(DOMException,'DOMException');
    Object.defineProperty(page,'QuotaExceededError',{value:QuotaExceededError,writable:true,configurable:true});
    markNative(QuotaExceededError,'QuotaExceededError');
    for(const key of ['quota','requested']){
      const getter=Object.getOwnPropertyDescriptor(QuotaExceededError.prototype,key).get;
      Object.setPrototypeOf(getter,page.Function.prototype);
      markNative(getter,'get '+key);
    }
    Object.setPrototypeOf(isError,page.Function.prototype);markNative(isError,'isError');
    Object.setPrototypeOf(hasInstance,page.Function.prototype);markNative(hasInstance,'[Symbol.hasInstance]');
    for(const key of ['code','name','message']){
      const getter=Object.getOwnPropertyDescriptor(prototype,key).get;
      Object.setPrototypeOf(getter,page.Function.prototype);markNative(getter,'get '+key);
    }
  }};
}
