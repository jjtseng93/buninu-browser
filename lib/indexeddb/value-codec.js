import {serialize,deserialize} from 'bun:jsc';
import {types} from 'node:util';
import {isNativeBlob} from '../renderer/blob.js';
const clone=globalThis.structuredClone;
const typedBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer').get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const dataError=()=>new DOMException('This value cannot be stored in IndexedDB','DataCloneError');
const geometryKinds=new Set(['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly']);
const matrixKind=kind=>kind==='DOMMatrix'||kind==='DOMMatrixReadOnly';
const plain=value=>value!==null&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);

// Snapshot enumerable properties once, before Bun performs its native clone.
// Error causes travel in the same graph as an explicit side table: current Bun
// drops Error.cause, but storing its independent clone would lose shared identity.
function storageEnvelope(value,snapshotGeometry,uncloneable,snapshotImage){
  const seen=new Map(),jobs=[],errors=[];let geometry=null,images=null;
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
      ||isNativeBlob(item))return item;
    // Platform objects serialize only internal slots, never their expandos.
    // A separate table brands an empty placeholder in the same native clone
    // graph, preserving aliasing through Map keys, Set entries and Error.cause.
    if((snapshotGeometry||uncloneable||snapshotImage)&&!Array.isArray(item)){
      // Page platform objects are implemented in JS but are not plain records.
      // Check private brands before expandos; native clone types above avoid
      // this renderer-only check, as do arrays and already visited objects.
      if(uncloneable?.(item))throw dataError();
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
    if(item instanceof DOMException||(typeof CryptoKey!=='undefined'&&item instanceof CryptoKey)||item instanceof WebAssembly.Module)return item;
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
  // Ordinary values keep the compact established envelope and avoid an empty
  // side table on both serialization and restoration. The database marker is
  // newer because a later request may store a platform value.
  return images?{format:3,root,errors,geometry:geometry??[],images}:geometry?{format:2,root,errors,geometry}:{format:1,root,errors};
}
function restore(envelope,hydrateGeometry,hydrateImage){
  if(!plain(envelope)||(envelope.format!==1&&envelope.format!==2&&envelope.format!==3)||!Array.isArray(envelope.errors))throw dataError();
  // Validate before changing any object. This consumes only a deserialized
  // native graph (or the snapshot just cloned by Bun), never page objects.
  for(let i=0;i<envelope.errors.length;i++){
    const item=envelope.errors[i];
    if(!Object.hasOwn(envelope.errors,i)||!plain(item)||!types.isNativeError(item.error))throw dataError();
  }
  let targets;
  if(envelope.format>=2){
    if(!Array.isArray(envelope.geometry))throw dataError();
    const seen=targets=envelope.geometry.length||envelope.format===3?new WeakSet():null;
    for(let i=0;i<envelope.geometry.length;i++){
      const record=envelope.geometry[i];
      if(!Object.hasOwn(envelope.geometry,i)||!plain(record)||!geometryKinds.has(record.kind)||!plain(record.target)
        ||Reflect.ownKeys(record.target).length!==0||seen.has(record.target)||!Array.isArray(record.values))throw dataError();
      seen.add(record.target);
      const matrix=matrixKind(record.kind),count=matrix?(record.is2D?6:16):4;
      if(matrix?typeof record.is2D!=='boolean':Object.hasOwn(record,'is2D'))throw dataError();
      if(record.values.length!==count)throw dataError();
      for(let j=0;j<count;j++)if(!Object.hasOwn(record.values,j)||typeof record.values[j]!=='number')throw dataError();
    }
  }
  if(envelope.format===3){
    if(!Array.isArray(envelope.images)||!envelope.images.length)throw dataError();
    for(let i=0;i<envelope.images.length;i++){
      const record=envelope.images[i];
      if(!Object.hasOwn(envelope.images,i)||!plain(record)||!plain(record.target)
        ||Reflect.ownKeys(record.target).length||targets.has(record.target)
        ||!Number.isInteger(record.width)||!Number.isInteger(record.height)
        ||record.width<=0||record.height<=0||record.width>0x7fffffff||record.height>0x7fffffff
        ||record.width*record.height*4>0x7fffffff
        ||(record.colorSpace!=='srgb'&&record.colorSpace!=='display-p3')
        ||!types.isUint8ClampedArray(record.data)||record.data.length!==record.width*record.height*4)throw dataError();
      targets.add(record.target);
    }
  }
  for(const {error,cause} of envelope.errors)Object.defineProperty(error,'cause',{value:cause,writable:true,configurable:true});
  // Host key-path/index work uses the neutral placeholders. Only the receiving
  // Window/Worker supplies its trusted factory, before Blob/File exposure.
  if(envelope.format>=2&&hydrateGeometry)for(const record of envelope.geometry)hydrateGeometry(record.target,record);
  if(envelope.format===3&&hydrateImage)for(const record of envelope.images)hydrateImage(record.target,record);
  return envelope.root;
}
// Renderer-side only. The snapshot also supplies keyPath extraction; host code
// receives bytes and encoded keys and never executes page getters.
export function prepareIDBValue(value,snapshotGeometry=null,uncloneable=null,snapshotImage=null){
  const envelope=clone(storageEnvelope(value,snapshotGeometry,uncloneable,snapshotImage));
  const bytes=serialize(envelope,{binaryType:'nodebuffer'});
  return {value:restore(envelope),bytes};
}
export function readIDBValue(bytes,hydrateGeometry=null,hydrateImage=null){return restore(deserialize(bytes),hydrateGeometry,hydrateImage);}
