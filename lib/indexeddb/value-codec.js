import {validPath,validToken} from '../file-system/locator.js';
import {serialize,deserialize} from 'bun:jsc';
import {isNativeDOMException} from '../renderer/dom-exception.js';
import {types} from 'node:util';
import {isNativeBlob,isNativeFile} from '../renderer/blob.js';
const clone=globalThis.structuredClone;
const typedBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer').get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const detached=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'detached')?.get;
function isDetached(buffer){
  if(detached)return detached.call(buffer);
  try{new Uint8Array(buffer,0,0);return false}catch{return true}
}
const moduleExports=WebAssembly.Module.exports,moduleBrands=new WeakMap();
function isModule(value){
  const known=moduleBrands.get(value);if(known!==undefined)return known;
  let result=false;try{moduleExports(value);result=true;}catch{}
  moduleBrands.set(value,result);return result;
}
const dataError=()=>new DOMException('This value cannot be stored in IndexedDB','DataCloneError');
const geometryKinds=new Set(['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly']);
const matrixKind=kind=>kind==='DOMMatrix'||kind==='DOMMatrixReadOnly';
const plain=value=>value!==null&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);

// Snapshot enumerable properties once, before Bun performs its native clone.
// Error causes travel in the same graph as an explicit side table: current Bun
// drops Error.cause, but storing its independent clone would lose shared identity.
function storageEnvelope(value,snapshotGeometry,uncloneable,snapshotImage,snapshotFiles,cloneError,snapshotCertificate,snapshotHandle){
  const seen=new Map(),jobs=[],errors=[];let geometry=null,images=null,fileLists=null,certificates=null,handles=null;
  const visit=item=>{
    if(typeof item==='symbol'||typeof item==='function')throw cloneError();
    if(item===null||typeof item!=='object')return item;
    if(types.isProxy(item)){
      // Only the private FileList brand exempts a renderer legacy-indexed
      // Proxy from native clone's rejection. Never invoke author Proxy traps.
      if(seen.has(item))return seen.get(item);
      const files=snapshotFiles?.(item);if(!files)throw cloneError();
      const target={};seen.set(item,target);(fileLists??=[]).push({target,files});return target;
    }
    if(types.isSharedArrayBuffer(item)||types.isPromise(item)||types.isWeakMap(item)||types.isWeakSet(item)||types.isSymbolObject(item))throw cloneError();
    if(seen.has(item))return seen.get(item);
    if(ArrayBuffer.isView(item)){
      const buffer=(types.isDataView(item)?dataBuffer:typedBuffer).call(item);
      if(types.isSharedArrayBuffer(buffer)||isDetached(buffer))throw cloneError();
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
    if((snapshotGeometry||uncloneable||snapshotImage||snapshotCertificate||snapshotHandle)&&!Array.isArray(item)){
      // Page platform objects are implemented in JS but are not plain records.
      // Check private brands before expandos; native clone types above avoid
      // this renderer-only check, as do arrays and already visited objects.
      if(uncloneable?.(item))throw cloneError();
      const handle=snapshotHandle?.(item);
      if(handle){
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
    // WebAssembly's serialization steps reject modules when forStorage is
    // true. Stop here before reading another property or entering bun:jsc.
    if(isModule(item))throw cloneError();
    if(isNativeDOMException(item)||(typeof CryptoKey!=='undefined'&&item instanceof CryptoKey))return item;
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
  if(handles)return {format:6,root,errors,geometry:geometry??[],images:images??[],fileLists:fileLists??[],certificates:certificates??[],handles};
  if(certificates)return {format:5,root,errors,geometry:geometry??[],images:images??[],fileLists:fileLists??[],certificates};
  if(fileLists)return {format:4,root,errors,geometry:geometry??[],images:images??[],fileLists};
  if(images)return {format:3,root,errors,geometry:geometry??[],images};
  return geometry?{format:2,root,errors,geometry}:{format:1,root,errors};
}
function restore(envelope,hydrateGeometry,hydrateImage,createFileList,hydrateCertificate,hydrateHandle){
  if(!plain(envelope)||!Number.isInteger(envelope.format)||envelope.format<1||envelope.format>6||!Array.isArray(envelope.errors))throw dataError();
  // Validate before changing any object. This consumes only a deserialized
  // native graph (or the snapshot just cloned by Bun), never page objects.
  for(let i=0;i<envelope.errors.length;i++){
    const item=envelope.errors[i];
    if(!Object.hasOwn(envelope.errors,i)||!plain(item)||!types.isNativeError(item.error))throw dataError();
  }
  let targets;
  if(envelope.format>=2){
    if(!Array.isArray(envelope.geometry))throw dataError();
    const seen=targets=envelope.geometry.length||envelope.format>=3?new WeakSet():null;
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
  if(envelope.format>=3){
    if(!Array.isArray(envelope.images)||(envelope.format===3&&!envelope.images.length))throw dataError();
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
  if(envelope.format>=4){
    if(!Array.isArray(envelope.fileLists)||(envelope.format===4&&!envelope.fileLists.length))throw dataError();
    for(let i=0;i<envelope.fileLists.length;i++){
      const record=envelope.fileLists[i];
      if(!Object.hasOwn(envelope.fileLists,i)||!plain(record)||!plain(record.target)
        ||Reflect.ownKeys(record.target).length||targets.has(record.target)||!Array.isArray(record.files))throw dataError();
      targets.add(record.target);
      for(let j=0;j<record.files.length;j++)if(!Object.hasOwn(record.files,j)||!isNativeFile(record.files[j]))throw dataError();
    }
  }
  if(envelope.format>=5){
    // undefined is the controller's neutral key-path view. null means
    // there is a receiving realm but it does not expose RTCCertificate.
    if(!Array.isArray(envelope.certificates)||(envelope.certificates.length?hydrateCertificate===null:envelope.format===5))throw dataError();
    for(let i=0;i<envelope.certificates.length;i++){
      const record=envelope.certificates[i];
      if(!Object.hasOwn(envelope.certificates,i)||!plain(record)||!plain(record.target)
        ||Reflect.ownKeys(record.target).length||targets.has(record.target)
        ||!Number.isSafeInteger(record.expires)||record.expires<0
        ||(record.kind!=='ECDSA'&&record.kind!=='RSASSA-PKCS1-v1_5')
        ||!types.isUint8Array(record.certificate)||record.certificate.length<1||record.certificate.length>65535
        ||!types.isUint8Array(record.iv)||record.iv.length!==12
        ||!types.isUint8Array(record.wrapped)||record.wrapped.length<=16||record.wrapped.length>65535)throw dataError();
      targets.add(record.target);
    }
  }
  if(envelope.format>=6){
    if(hydrateHandle===null||!Array.isArray(envelope.handles)||!envelope.handles.length)throw dataError();
    for(let i=0;i<envelope.handles.length;i++){
      const record=envelope.handles[i];
      if(!Object.hasOwn(envelope.handles,i)||!plain(record)||!plain(record.target)
        ||Reflect.ownKeys(record.target).length||targets.has(record.target)
        ||typeof record.origin!=='string'||!URL.canParse(record.origin)||new URL(record.origin).origin!==record.origin
        ||!validToken(record.bucket)||!validPath(record.path)
        ||record.kind!=='directory'&&!(record.kind==='file'&&record.path))throw dataError();
      targets.add(record.target);
    }
  }
  for(const {error,cause} of envelope.errors)Object.defineProperty(error,'cause',{value:cause,writable:true,configurable:true});
  // Host key-path/index work uses the neutral placeholders. Only the receiving
  // Window/Worker supplies its trusted factory, before Blob/File exposure.
  if(envelope.format>=2&&hydrateGeometry)for(const record of envelope.geometry)hydrateGeometry(record.target,record);
  if(envelope.format>=3&&hydrateImage)for(const record of envelope.images)hydrateImage(record.target,record);
  if(envelope.format>=5&&hydrateCertificate)for(const record of envelope.certificates)hydrateCertificate(record.target,record);
  if(envelope.format>=6&&hydrateHandle)for(const record of envelope.handles)hydrateHandle(record.target,record);
  if(envelope.format>=4&&createFileList&&envelope.fileLists.length){
    const replacements=new Map(envelope.fileLists.map(record=>[record.target,createFileList(record.files)]));
    return replaceFileListEdges(envelope.root,replacements);
  }
  return envelope.root;
}
// FileList needs a Proxy for legacy indexed properties, so it cannot be
// hydrated by changing a plain placeholder's prototype in place. Reconnect
// only graphs that actually contain lists. Ordinary/geometry/image records
// do not pay for another traversal. These are native deserialized data, not
// author objects: descriptors contain no accessors and files contain no paths.
function replaceFileListEdges(root,replacements){
  const pending=[],seen=new WeakSet();
  const edge=value=>{
    if(value===null||typeof value!=='object')return value;
    if(replacements.has(value))return replacements.get(value);
    if(!seen.has(value)){seen.add(value);pending.push(value);}return value;
  };
  root=edge(root);
  while(pending.length){
    const value=pending.pop();
    if(types.isMap(value)){
      const entries=[...value];value.clear();for(const [key,item]of entries)value.set(edge(key),edge(item));
    }else if(types.isSet(value)){
      const entries=[...value];value.clear();for(const item of entries)value.add(edge(item));
    }else if(types.isNativeError(value)){
      const descriptor=Object.getOwnPropertyDescriptor(value,'cause');
      if(descriptor)Object.defineProperty(value,'cause',{...descriptor,value:edge(descriptor.value)});
    }else if(Array.isArray(value)||plain(value)){
      for(const [key,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(value))){
        const next=edge(descriptor.value);if(next!==descriptor.value)Object.defineProperty(value,key,{...descriptor,value:next});
      }
    }
  }
  return root;
}
// Renderer-side only. The snapshot also supplies keyPath extraction; host code
// receives bytes and encoded keys and never executes page getters.
export function prepareIDBValue(value,snapshotGeometry=null,uncloneable=null,snapshotImage=null,snapshotFiles=null,cloneError=dataError,snapshotCertificate=null,snapshotHandle=null){
  // Getter exceptions leave this function unchanged. Generate storage
  // failures inside the caller's realm at the first unsupported graph edge.
  const envelope=clone(storageEnvelope(value,snapshotGeometry,uncloneable,snapshotImage,snapshotFiles,cloneError,snapshotCertificate,snapshotHandle));
  const bytes=serialize(envelope,{binaryType:'nodebuffer'});
  return {value:restore(envelope),bytes};
}
export function readIDBValue(bytes,hydrateGeometry=null,hydrateImage=null,createFileList=null,hydrateCertificate=undefined,hydrateHandle=undefined){
  return restore(deserialize(bytes),hydrateGeometry,hydrateImage,createFileList,hydrateCertificate,hydrateHandle);
}
