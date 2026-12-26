import {validPixelSpace} from '../renderer/image-data.js';
import {validPath,validToken} from '../file-system/locator.js';
import {serialize,deserialize} from 'bun:jsc';
import {snapshotGraph,matrixKind} from '../renderer/clone-graph.js';
import {types} from 'node:util';
import {isNativeFile} from '../renderer/blob.js';
const clone=globalThis.structuredClone;
const dataError=()=>new DOMException('This value cannot be stored in IndexedDB','DataCloneError');
const geometryKinds=new Set(['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly']);
const plain=value=>value!==null&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);

function storageEnvelope(...args){
  const {root,errors,handles,geometry,images,fileLists,certificates}=snapshotGraph(...args);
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
        ||!validPixelSpace(record.colorSpace)
        ||!(types.isUint8ClampedArray(record.data)||types.isFloat16Array?.(record.data))
        ||record.data.byteLength>0x7fffffff||record.data.length!==record.width*record.height*4)throw dataError();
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
  // JSC's persistent serializer may reject native slots that an in-memory
  // structured clone accepted. No author accessors remain at this point.
  let bytes;
  try{bytes=serialize(envelope,{binaryType:'nodebuffer'})}
  catch(error){if(error?.name==='DataCloneError')throw cloneError();throw error}
  return {value:restore(envelope),bytes};
}
export function readIDBValue(bytes,hydrateGeometry=null,hydrateImage=null,createFileList=null,hydrateCertificate=undefined,hydrateHandle=undefined){
  return restore(deserialize(bytes),hydrateGeometry,hydrateImage,createFileList,hydrateCertificate,hydrateHandle);
}
