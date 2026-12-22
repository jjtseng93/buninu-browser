import {types} from 'node:util';
import {invalidWasmControl} from './wasm-control.js';
import {instantiateWithSettings} from './wasm-start.js';
import {wasmBytes,wasmOptions,rememberModule} from './wasm-source.js';
import {registerMemory} from './clone-graph.js';
import {installWasmModules} from './wasm-modules.js';
import {captureWasmType,rememberWasmType,installWasmTypes} from './wasm-types.js';
import {wasmStreamingResponse} from './network-context.js';
import {markNative} from './native-functions.js';
import {functionRealmOf} from './callback-realm.js';
import {caughtErrorAdopter,registerIntrinsicError} from './caught-error.js';

const concatBuffers=Bun.concatArrayBuffers;
const namespace=Object.getOwnPropertyDescriptors(WebAssembly);
const nativeJSTag=WebAssembly.JSTag;
const errors=new Set(['CompileError','LinkError','RuntimeError','SuspendError']);
const kinds=['Module','Instance','Memory','Table','Global','Tag','Exception','Suspending',...errors];
const realmPrototypes=new WeakMap();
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
  realmPrototypes.set(objectPrototype,prototypes);
  // Native Wasm methods run in the engine realm. Rehome only intrinsic
  // conversion/brand failures, leaving author errors (including errors from
  // a different document) and arbitrary rejection reasons intact.
  const adopt=caughtErrorAdopter(page);
  const rethrow=error=>{adopt(error);throw error};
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
      if(kind==='Memory')registerMemory(value);
      Object.setPrototypeOf(value,prototypes.get(kind));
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
    const result={[operation.name](...args){
      try{return invoke(this,args)}catch(error){rethrow(error)}
    }}[operation.name];
    Object.defineProperty(result,'length',{value:operation.length,configurable:true});
    Object.setPrototypeOf(result,functionPrototype);
    return markNative(result,operation.name);
  };
  for(const [name,item] of saved){
    const isError=errors.has(name);
    const prototype=Object.create(isError?page.Error.prototype:objectPrototype);
    if(isError||name==='Exception')registerIntrinsicError(page,item.Base.prototype,prototype);
    prototypes.set(name,prototype);
    const Local=new Proxy(function(...args){
      if(isError)return Reflect.construct(Local,args);
      throw new TypeError(`${name} requires new`);
    },{
      construct(_target,args,newTarget){
        // Let each native constructor choose when to get the author's
        // prototype. A primitive prototype falls back to NewTarget's
        // realm, including the targets of proxies and bound functions.
        const allocation=new Proxy(function(){},{get(_target,key){
          if(key==='prototype'){
            const value=newTarget.prototype;
            if(object(value))return value;
            const realm=functionRealmOf(newTarget,message=>new TypeError(message));
            return realmPrototypes.get(realm?.ObjectPrototype)?.get(name)??prototype;
          }
        }});
        let result;
        const info=captureWasmType(name,args,TypeError);
        const bytes=name==='Module'&&wasmBytes(args[0]);
        const options=bytes&&wasmOptions(args[1]);
        try{result=Reflect.construct(item.Base,args,allocation)}catch(error){rethrow(error)}
        rememberWasmType(result,info);
        owners.set(result,name);
        if(name==='Memory')registerMemory(result);
        if(bytes){
          checkControl(bytes);
          rememberModule(result,bytes,options);
        }
        if(name==='Instance')instance(result,args[0]);
        return result;
      },
    });
    Object.setPrototypeOf(Local,isError?page.Error:functionPrototype);
    if(name==='Module'){
      // This intrinsic is reached only through Module's prototype chain.
      // The constructor, prototype and brand getter all belong to the page.
      const AbstractModuleSource=markNative(function AbstractModuleSource(){
        throw new TypeError('AbstractModuleSource is not constructible');
      },'AbstractModuleSource');
      const sourcePrototype=Object.create(objectPrototype);
      const tag=Object.getOwnPropertyDescriptor({get [Symbol.toStringTag](){
        if(owners.get(this)==='Module')return 'WebAssembly.Module';
        try{nativeExports(this);return 'WebAssembly.Module'}catch{return undefined}
      }},Symbol.toStringTag).get;
      Object.setPrototypeOf(tag,functionPrototype);
      Object.defineProperty(sourcePrototype,Symbol.toStringTag,{configurable:true,
        get:markNative(tag,'get [Symbol.toStringTag]')});
      Object.setPrototypeOf(AbstractModuleSource,functionPrototype);
      Object.defineProperty(AbstractModuleSource,'prototype',{value:sourcePrototype,writable:false});
      Object.setPrototypeOf(Local,AbstractModuleSource);
      Object.setPrototypeOf(prototype,sourcePrototype);
    }
    if(name==='Tag'&&nativeJSTag){
      // Preserve JSC's unique tag for JS exceptions across Wasm imports.
      Object.defineProperty(Local,Symbol.hasInstance,{configurable:true,value(value){
        return (this===Local&&value===nativeJSTag)||Function.prototype[Symbol.hasInstance].call(this,value);
      }});
    }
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
      else {
        descriptor={...descriptor};
        for(const field of ['value','get','set']){
          const operation=descriptor[field];
          if(typeof operation!=='function')continue;
          descriptor[field]=method(operation,(self,args)=>{
            const result=Reflect.apply(operation,self,args);
            return name==='Memory'&&(operation===nativeMemoryBuffer||key==='toFixedLengthBuffer'||key==='toResizableBuffer')
              ? buffer(result) : result;
          });
        }
      }
      Object.defineProperty(prototype,key,descriptor);
    }
    Object.defineProperty(local,name,{...namespace[name],value:Local});
  }
  const CompileError=local.CompileError;
  function checkControl(bytes){
    const error=invalidWasmControl(bytes);
    if(error)throw new CompileError(error);
  }
  installWasmTypes(page,local,prototypes,claim,rethrow);
  const promise=(value,expose)=>{
    const result=Reflect.apply(nativeThen,value,[expose,rethrow]);
    return Object.setPrototypeOf(result,promisePrototype);
  };
  for(const key of Reflect.ownKeys(namespace)){
    if(saved.has(key))continue;
    let descriptor=namespace[key];
    if(key==='validate'){
      const operation=descriptor.value;
      descriptor={...descriptor,value:method(operation,(self,args)=>{
        const bytes=wasmBytes(args[0],args[1]!=null);
        return Reflect.apply(operation,self,args)&&!invalidWasmControl(bytes);
      })};
    }
    if(['compile','compileStreaming','instantiate','instantiateStreaming'].includes(key)){
      const operation=descriptor.value;
      descriptor={...descriptor,value:method(operation,(self,args)=>{
        const streaming=key.endsWith('Streaming'),compiling=key.startsWith('compile');
        const chunks=streaming?[]:null;
        const bytes=streaming?null:wasmBytes(args[0]);
        const options=(streaming||bytes)&&wasmOptions(args[compiling?1:2]);
        let source=bytes;
        const readSource=()=>source??=(chunks?.length?new Uint8Array(concatBuffers(chunks)):null);
        // Reject before imports or a start function can have side effects.
        // Preserve native option conversion, exception order and Promise
        // semantics even when only the supplemental validator sees a fault.
        if(streaming)args[0]=wasmStreamingResponse(args[0],chunk=>chunks.push(wasmBytes(chunk)),()=>checkControl(readSource()));
        else if(!compiling&&bytes&&(args[1]===undefined||object(args[1]))){
          const error=invalidWasmControl(bytes);
          if(error)return promise(namespace.compile.value(args[0],args[2]),()=>{throw new CompileError(error)});
        }
        const pending=compiling?null:instantiateWithSettings(args,bytes,streaming,readSource,fn=>owners.get(fn)==='function');
        const result=pending??Reflect.apply(operation,self,args);
        const module=value=>{
          if(compiling&&!streaming)checkControl(bytes);
          rememberModule(value,readSource(),options);
          return claim(value,'Module');
        };
        return promise(result,compiling?module:value=>{
          if(Object.hasOwn(value,'module')){
            Object.setPrototypeOf(value,objectPrototype);
            module(value.module);instance(value.instance,value.module);
          }else instance(value,args[0]);
          return value;
        });
      })};
    }
    Object.defineProperty(local,key,descriptor);
  }
  installWasmModules(page,local);
  Object.defineProperty(page,'WebAssembly',{value:local,writable:true,configurable:true,enumerable:false});
}
