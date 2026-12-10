import {types} from 'node:util';

const namespace=Object.getOwnPropertyDescriptors(WebAssembly);
// Tags/exceptions and WebAssembly error intrinsics need their own native
// exception boundary. Keep those existing objects together until that boundary
// can preserve the special JSTag identity as well as author-thrown exceptions.
const kinds=['Module','Instance','Memory','Table','Global'];
const saved=new Map(kinds.filter(name=>WebAssembly[name]).map(name=>{
  const Base=WebAssembly[name];
  return [name,{Base,constructor:Object.getOwnPropertyDescriptors(Base),prototype:Object.getOwnPropertyDescriptors(Base.prototype)}];
}));
const nativeExports=saved.get('Module').constructor.exports.value;
const nativeInstanceExports=saved.get('Instance').prototype.exports.get;
const nativeMemoryBuffer=saved.get('Memory').prototype.buffer.get;
const nativeThen=Promise.prototype.then;
const owners=new WeakMap(),instances=new WeakMap(),buffers=new WeakSet();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageWebAssembly(page) {
  const TypeError=page.TypeError,objectPrototype=page.Object.prototype;
  const functionPrototype=page.Function.prototype,arrayPrototype=page.Array.prototype;
  const bufferPrototype=page.ArrayBuffer.prototype,promisePrototype=page.Promise.prototype;
  const prototypes=new Map(),local=Object.create(objectPrototype);
  const array=value=>Object.setPrototypeOf(value,arrayPrototype);
  const buffer=value=>{
    // Memory buffers are cached. The first getter that creates/exposes one
    // supplies its realm, even when borrowed across documents; later getters
    // preserve that buffer's identity and any author prototype changes.
    if(!buffers.has(value)&&types.isArrayBuffer(value)){
      buffers.add(value);Object.setPrototypeOf(value,bufferPrototype);
    }
    return value;
  };
  const claim=(value,kind)=>{
    if(!owners.has(value)){
      owners.set(value,kind);
      Object.setPrototypeOf(value,kind==='function'?functionPrototype:prototypes.get(kind));
    }
    return value;
  };
  const instance=(value,module)=>{
    claim(value,'Instance');
    if(!instances.has(value)){
      instances.set(value,module);
      const exports=Reflect.apply(nativeInstanceExports,value,[]);
      for(const entry of Reflect.apply(nativeExports,undefined,[module])){
        const kind=entry.kind==='function'?'function':entry.kind[0].toUpperCase()+entry.kind.slice(1);
        if(kind==='function'||prototypes.has(kind))claim(exports[entry.name],kind);
      }
    }
    return value;
  };
  const records=value=>{
    for(const record of value)Object.setPrototypeOf(record,objectPrototype);
    return array(value);
  };
  const method=(operation,invoke)=>{
    const result={[operation.name](...args){return invoke(this,args);}}[operation.name];
    Object.defineProperty(result,'length',{value:operation.length,configurable:true});
    return result;
  };
  for(const [name,item] of saved){
    const prototype=Object.create(objectPrototype);
    prototypes.set(name,prototype);
    const Local=new Proxy(function(){throw new TypeError(`${name} requires new`);},{
      construct(_target,args,newTarget){
        // Let each native constructor choose when to get the author's
        // prototype, while supplying this document's intrinsic fallback.
        const allocation=new Proxy(function(){},{get(_target,key){
          if(key==='prototype'){
            const value=newTarget.prototype;
            return object(value)?value:prototype;
          }
        }});
        const result=Reflect.construct(item.Base,args,allocation);
        owners.set(result,name);
        if(name==='Instance')instance(result,args[0]);
        return result;
      },
    });
    Object.setPrototypeOf(Local,functionPrototype);
    for(const key of Reflect.ownKeys(item.constructor)){
      let descriptor=item.constructor[key];
      if(key==='prototype')descriptor={...descriptor,value:prototype};
      else if(name==='Module'&&['exports','imports','customSections'].includes(key)){
        const operation=descriptor.value;
        descriptor={...descriptor,value:method(operation,(self,args)=>{
          const result=Reflect.apply(operation,self,args);
          if(key!=='customSections')return records(result);
          for(const value of result)buffer(value);
          return array(result);
        })};
      }
      Object.defineProperty(Local,key,descriptor);
    }
    for(const key of Reflect.ownKeys(item.prototype)){
      let descriptor=item.prototype[key];
      if(key==='constructor')descriptor={...descriptor,value:Local};
      else if(name==='Memory'&&key==='buffer')descriptor={...descriptor,
        get:method(nativeMemoryBuffer,(self,args)=>buffer(Reflect.apply(nativeMemoryBuffer,self,args)))};
      Object.defineProperty(prototype,key,descriptor);
    }
    Object.defineProperty(local,name,{...namespace[name],value:Local});
  }
  const promise=(value,expose)=>{
    const result=Reflect.apply(nativeThen,value,[expose]);
    return Object.setPrototypeOf(result,promisePrototype);
  };
  for(const key of Reflect.ownKeys(namespace)){
    if(saved.has(key))continue;
    let descriptor=namespace[key];
    if(['compile','compileStreaming','instantiate','instantiateStreaming'].includes(key)){
      const operation=descriptor.value;
      descriptor={...descriptor,value:method(operation,(self,args)=>{
        const result=Reflect.apply(operation,self,args);
        return promise(result,key.startsWith('compile')?value=>claim(value,'Module'):value=>{
          if(Object.hasOwn(value,'module')){
            Object.setPrototypeOf(value,objectPrototype);
            claim(value.module,'Module');instance(value.instance,value.module);
          }else instance(value,args[0]);
          return value;
        });
      })};
    }
    Object.defineProperty(local,key,descriptor);
  }
  page.WebAssembly=local;
}
