import {types} from 'node:util';
import {isNativeBlob} from './blob.js';
import {isNativeDOMException} from './dom-exception.js';
import {isNativeCryptoKey} from './web-crypto.js';
import {isUncloneableFacade} from './uncloneable.js';
const nativeClone=globalThis.structuredClone;
const cryptoKey=types.isCryptoKey??isNativeCryptoKey;
const typedBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer').get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const detached=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'detached')?.get;
function isDetached(buffer){
  if(detached)return detached.call(buffer);
  try{new Uint8Array(buffer,0,0);return false}catch{return true}
}
const moduleExports=WebAssembly.Module.exports,wasmBrands=new WeakMap();
const memoryBuffer=Object.getOwnPropertyDescriptor(WebAssembly.Memory.prototype,'buffer').get;
// Known Wasm memories let the messaging fast path detect the native
// brand even after author code changes the prototype or shadows .buffer.
export function registerMemory(value){wasmBrands.set(value,'memory')}
export function sharedData(value){
  if(wasmBrands.get(value)==='memory'||types.isSharedArrayBuffer(value))return true;
  if(!ArrayBuffer.isView(value))return false;
  return types.isSharedArrayBuffer((types.isDataView(value)?dataBuffer:typedBuffer).call(value));
}
function wasmKind(value){
  const known=wasmBrands.get(value);if(known!==undefined)return known;
  let result=null;
  try{moduleExports(value);result='module'}catch{
    // A Memory can have an author prototype or a shadowed buffer property.
    // Inspect its native slot without reading any enumerable properties.
    try{memoryBuffer.call(value);result='memory'}catch{}
  }
  wasmBrands.set(value,result);return result;
}
export const matrixKind=kind=>kind==='DOMMatrix'||kind==='DOMMatrixReadOnly';

// Snapshot enumerable properties once, before Bun performs its native clone.
// Error causes travel in the same graph as an explicit side table: current Bun
// drops Error.cause, but storing its independent clone would lose shared identity.
export function snapshotGraph(value,snapshotGeometry,uncloneable,snapshotImage,snapshotFiles,cloneError,snapshotCertificate,snapshotHandle,nativeTransfer=null,allowShared=!!nativeTransfer,encodeModule=null){
  const seen=new Map(),jobs=[],errors=[];let memories=null,geometry=null,images=null,fileLists=null,certificates=null,handles=null;
  const copyProperties=(item,out,keys=Object.keys(item))=>{
    seen.set(item,out);
    for(let i=keys.length-1;i>=0;i--)jobs.push(()=>{const key=keys[i];
      // Snapshot keys like structured clone, but do not read one deleted by an
      // earlier getter. Define data properties without invoking __proto__.
      if(Object.hasOwn(item,key))Object.defineProperty(out,key,{value:visit(item[key]),enumerable:true,writable:true,configurable:true});
    });
    return out;
  };
  const visit=item=>{
    if(typeof item==='symbol'||typeof item==='function')throw cloneError();
    if(item===null||typeof item!=='object')return item;
    if(nativeTransfer?.(item))return item;
    if(types.isProxy(item)){
      // Only the private FileList brand exempts a renderer legacy-indexed
      // Proxy from native clone's rejection. Never invoke author Proxy traps.
      if(seen.has(item))return seen.get(item);
      const files=snapshotFiles?.(item);if(!files)throw cloneError();
      const target={};seen.set(item,target);(fileLists??=[]).push({target,files});return target;
    }
    if(seen.has(item))return seen.get(item);
    if(Array.isArray(item))return copyProperties(item,new Array(item.length));
    if(types.isSharedArrayBuffer(item)){
      if(!allowShared)throw cloneError();
      return item;
    }
    if(isUncloneableFacade(item)||types.isPromise(item)||types.isWeakMap(item)||types.isWeakSet(item)||
        types.isSymbolObject(item)||types.isGeneratorObject(item)||types.isMapIterator(item)||
        types.isSetIterator(item)||types.isModuleNamespaceObject(item))throw cloneError();
    if(ArrayBuffer.isView(item)){
      const buffer=(types.isDataView(item)?dataBuffer:typedBuffer).call(item);
      if(types.isSharedArrayBuffer(buffer)?!allowShared:isDetached(buffer))throw cloneError();
      return item;
    }
    if(types.isNativeError(item)){
      seen.set(item,item);
      if(Object.hasOwn(item,'cause'))jobs.push(()=>errors.push({error:item,cause:visit(item.cause)}));
      return item;
    }
    if(types.isMap(item)){
      const out=new Map();seen.set(item,out);const entries=[...Map.prototype.entries.call(item)];
      for(let i=entries.length-1;i>=0;i--)jobs.push(()=>{const [key,value]=entries[i];let copiedKey;
        jobs.push(()=>out.set(copiedKey,visit(value)));copiedKey=visit(key);
      });return out;
    }
    if(types.isSet(item)){
      const out=new Set();seen.set(item,out);const values=[...Set.prototype.values.call(item)];
      for(let i=values.length-1;i>=0;i--)jobs.push(()=>out.add(visit(values[i])));return out;
    }
    if(types.isAnyArrayBuffer(item)){
      if(isDetached(item))throw cloneError();
      return item;
    }
    if(types.isDate(item)||types.isRegExp(item)||types.isBoxedPrimitive(item)
      // Page Blob/File values have isolated prototypes. Their native slots,
      // not instanceof or author-controlled tags/getters, identify the data.
      ||isNativeBlob(item))return item;
    // Platform objects serialize only internal slots, never their expandos.
    // A separate table brands an empty placeholder in the same native clone
    // graph, preserving aliasing through Map keys, Set entries and Error.cause.
    if(snapshotGeometry||uncloneable||snapshotImage||snapshotCertificate||snapshotHandle){
      // Page platform objects are implemented in JS but are not plain records.
      // Check private brands before expandos; native clone types above avoid
      // this renderer-only check, as do arrays and already visited objects.
      if(uncloneable?.(item))throw cloneError();
      const handle=snapshotHandle?.(item);
      if(handle){
        // A StorageAccessHandle grant belongs to one document and epoch.
        if(handle.bucket&&typeof handle.bucket==='object')throw cloneError();
        const target={};seen.set(item,target);
        (handles??=[]).push({target,...handle});return target;
      }
      const certificate=snapshotCertificate?.(item);
      if(certificate){
        const target={};seen.set(item,target);
        (certificates??=[]).push({target,...certificate});return target;
      }
      const record=snapshotGeometry?.(item);
      if(record){
        const target={};seen.set(item,target);
        const {kind,values,is2D}=record;
        (geometry??=[]).push(matrixKind(kind)?{target,kind,is2D,values:is2D?[values[0],values[1],values[4],values[5],values[12],values[13]]:values}:{target,kind,values});
        return target;
      }
      const image=snapshotImage?.(item);
      if(image){
        const target={};seen.set(item,target);
        (images??=[]).push({target,...image});return target;
      }
    }
    // Let native messaging preserve shared memory and reject unshared
    // memory. Neither WebAssembly modules nor memories can be stored.
    const kind=wasmKind(item);
    if(kind){
      if(!nativeTransfer)throw cloneError();
      if(kind==='module'){
        if(!encodeModule)return item;
        const target=encodeModule(item);
        seen.set(item,target);
        return target;
      }
      if(!allowShared||!types.isSharedArrayBuffer(memoryBuffer.call(item)))throw cloneError();
      // Bun creates a distinct wrapper at every reference to a Memory.
      // Carry it once and retain aliases through a private clone marker.
      const target={};
      seen.set(item,target);
      (memories??=[]).push([target,item]);
      return target;
    }
    if(isNativeDOMException(item)||cryptoKey(item))return item;
    // Unknown native objects with no enumerable data (streams, URLs, etc.)
    // must still pass native serialization. Snapshot now, before a later
    // getter can add properties. Never run an author getter twice.
    const keys=Object.keys(item);
    if(!keys.length){
      let leaf;
      try{leaf=nativeClone(item)}catch{throw cloneError()}
      seen.set(item,leaf);
      return leaf;
    }
    return copyProperties(item,{},keys);
  };
  const root=visit(value);while(jobs.length)jobs.pop()();
  return {root,errors,handles,memories,geometry,images,fileLists,certificates};
}
