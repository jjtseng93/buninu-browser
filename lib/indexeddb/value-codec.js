import {serialize,deserialize} from 'bun:jsc';
import {types} from 'node:util';
import {isNativeBlob} from '../renderer/blob.js';
const clone=globalThis.structuredClone;
const typedBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer').get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const dataError=()=>new DOMException('This value cannot be stored in IndexedDB','DataCloneError');

// Snapshot enumerable properties once, before Bun performs its native clone.
// Error causes travel in the same graph as an explicit side table: current Bun
// drops Error.cause, but storing its independent clone would lose shared identity.
function storageEnvelope(value){
  const seen=new Map(),jobs=[],errors=[];
  const visit=item=>{
    if(item===null||typeof item!=='object')return item;
    if(types.isProxy(item)||types.isSharedArrayBuffer(item))throw dataError();
    if(seen.has(item))return seen.get(item);
    if(ArrayBuffer.isView(item)){
      if(types.isSharedArrayBuffer((types.isDataView(item)?dataBuffer:typedBuffer).call(item)))throw dataError();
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
    if(types.isAnyArrayBuffer(item)||types.isDate(item)||types.isRegExp(item)||types.isBoxedPrimitive(item)
      ||types.isPromise(item)||types.isWeakMap(item)||types.isWeakSet(item)
      // Page Blob/File values have isolated prototypes. Their native slots,
      // not instanceof or author-controlled tags/getters, identify the data.
      ||isNativeBlob(item)||item instanceof DOMException
      ||(typeof CryptoKey!=='undefined'&&item instanceof CryptoKey)
      ||item instanceof WebAssembly.Module)return item;
    const out=Array.isArray(item)?new Array(item.length):{};seen.set(item,out);
    const keys=Object.keys(item);
    for(let i=keys.length-1;i>=0;i--)jobs.push(()=>{const key=keys[i];
      // Snapshot keys like structured clone, but do not read one deleted by an
      // earlier getter. Define data properties without invoking __proto__.
      if(Object.hasOwn(item,key))Object.defineProperty(out,key,{value:visit(item[key]),enumerable:true,writable:true,configurable:true});
    });
    return out;
  };
  const root=visit(value);while(jobs.length)jobs.pop()();
  return {format:1,root,errors};
}
function restore(envelope){
  if(envelope?.format!==1||!Array.isArray(envelope.errors))throw dataError();
  for(const {error,cause} of envelope.errors)Object.defineProperty(error,'cause',{value:cause,writable:true,configurable:true});
  return envelope.root;
}
// Renderer-side only. The snapshot also supplies keyPath extraction; host code
// receives bytes and encoded keys and never executes page getters.
export function prepareIDBValue(value){
  const envelope=clone(storageEnvelope(value));
  const bytes=serialize(envelope,{binaryType:'nodebuffer'});
  return {value:restore(envelope),bytes};
}
export function readIDBValue(bytes){return restore(deserialize(bytes));}
