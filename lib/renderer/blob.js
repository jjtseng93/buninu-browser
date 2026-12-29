import {encodingString} from './encoding-string.js';
import {types} from 'node:util';
import {isNativeCryptoKey} from './web-crypto.js';

const NativeBlob=globalThis.Blob, NativeFile=globalThis.File;
const nativeSize=Object.getOwnPropertyDescriptor(NativeBlob.prototype,'size').get;
const nativeType=Object.getOwnPropertyDescriptor(NativeBlob.prototype,'type').get;
const nativeName=Object.getOwnPropertyDescriptor(NativeFile.prototype,'name').get;
const nativeSlice=NativeBlob.prototype.slice;
const ByteStream=globalThis.ReadableStream;

// Blob bytes are immutable. Produce private, transferable views only as
// requested and keep large or file-backed reads bounded.
export function blobByteStream(blob) {
  const size=nativeSize.call(blob);
  let offset=0,canceled=false;
  return new ByteStream({
    type:'bytes',
    start(controller){if(!size)controller.close()},
    async pull(controller){
      const end=Math.min(size,offset+65536);
      const chunk=offset===0&&end===size?blob:nativeSlice.call(blob,offset,end);
      const bytes=await nativeMethods.bytes.call(chunk);
      if(canceled)return;
      if(!bytes.byteLength)throw new TypeError('Unexpected end of Blob');
      offset+=bytes.byteLength;
      controller.enqueue(bytes);
      if(offset>=size)controller.close();
    },
    cancel(){canceled=true},
  });
}
const nativeMethods=Object.fromEntries(['arrayBuffer','bytes','text','stream'].map(name=>[name,NativeBlob.prototype[name]]));
const bufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const bufferResizable=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'resizable').get;
const typedBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer').get;
const typedTag=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),Symbol.toStringTag).get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const isView=ArrayBuffer.isView, wellFormed=String.prototype.toWellFormed;
const NativeTypeError=globalThis.TypeError;
const errorNames=['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError'];
const nativeErrorPrototypes=errorNames.map(name=>[globalThis[name].prototype,name]);
const nativeBoxedPrototypes=['Number','String','Boolean','BigInt'].map(name=>[globalThis[name].prototype,name]);
const nativeResolve=Promise.resolve,nativeReject=Promise.reject;
const nativeMapForEach=Map.prototype.forEach,nativeSetForEach=Set.prototype.forEach;
const nativeModulePrototype=WebAssembly.Module.prototype;
const nativeMemoryPrototype=WebAssembly.Memory.prototype;
const exposed=new WeakSet();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
// A native Blob's slots cannot be acquired/lost by changing its prototype.
// Proxies never pass this getter, even before revocation. Cache both results
// weakly so repeated IDB writes do not allocate an exception per plain object.
const nativeBrands=new WeakMap();
export function isNativeBlob(value) {
  if(!object(value))return false;
  const known=nativeBrands.get(value);if(known!==undefined)return known;
  let result=false;try{nativeSize.call(value);result=true;}catch{}
  nativeBrands.set(value,result);return result;
}
export const nativeBlobSize = blob => nativeSize.call(blob);
export async function readBlobResource(blob) {
  return {contentType:nativeType.call(blob), body:new Uint8Array(await nativeMethods.arrayBuffer.call(blob))};
}
const hasFileMetadata=value=>{try{return typeof nativeName.call(value)==='string';}catch{return false;}};
export const isNativeFile=value=>isNativeBlob(value)&&hasFileMetadata(value);

// Bun checks its MIME table before lowercasing. Its table promotes several
// plain types to a UTF-8 charset, which File API constructors must not add.
// Validated uppercase ASCII takes the literal-string branch, then Bun stores
// the exact required lowercase type in its real native slot (also for fetch).
export function nativeBlobType(type) {
  return /[^\x20-\x7e]/.test(type)?'':type.toUpperCase();
}

export function createNativeBlob(parts,type='') {
  // Bun's single-Blob shortcut also duplicates File name/lastModified slots.
  // A second empty part takes its ordinary Blob path and clears that File
  // identity, so FormData and structured clone see an ordinary Blob again.
  if(parts.length===1&&hasFileMetadata(parts[0]))parts=[parts[0],''];
  return new NativeBlob(parts,{type:nativeBlobType(type)});
}

export function createNativeFile(parts,name,options={}) {
  return new NativeFile(parts,name,{...options,type:nativeBlobType(options.type??'')});
}

export function blobNumber(value,error) {
  if(object(value)) {
    const exotic=value[Symbol.toPrimitive];
    if(exotic!=null){if(typeof exotic!=='function')throw error('TypeError','Invalid primitive converter');value=Reflect.apply(exotic,value,['number']);}
    else {const original=value;for(const key of ['valueOf','toString']){const method=original[key];if(typeof method==='function'){value=Reflect.apply(method,original,[]);if(!object(value))break;}}}
  }
  if(object(value)||typeof value==='symbol'||typeof value==='bigint')throw error('TypeError','Expected a number');
  return Number(value);
}

export function blobParts(parts,error) {
  if(!object(parts))throw error('TypeError','Blob parts must be a sequence');
  const method=parts[Symbol.iterator];if(typeof method!=='function')throw error('TypeError','Blob parts must be iterable');
  const source=Reflect.apply(method,parts,[]);
  if(!object(source))throw error('TypeError','Iterator must return an object');
  const next=source.next;if(typeof next!=='function')throw error('TypeError','Iterator next must be callable');
  const converted=[];
  while(true) {
    const item=Reflect.apply(next,source,[]);
    if(!object(item))throw error('TypeError','Iterator result must be an object');
    if(item.done)break;
    const part=item.value;
    if(typeof part==='string'){
      converted.push(wellFormed.call(part));
      continue;
    }
    let buffer=false;try{bufferLength.call(part);buffer=true;}catch{}
    const view=isView(part);
    if(buffer||view) {
      let backing=part;
      if(view){try{backing=typedBuffer.call(part);}catch{backing=dataBuffer.call(part);}}
      // BufferSource has neither AllowShared nor AllowResizable here.
      // Native slots avoid consulting author-shadowed buffer properties.
      let resizable;try{resizable=bufferResizable.call(backing);}catch{throw error('TypeError','Shared buffers are not allowed');}
      if(resizable)throw error('TypeError','Resizable buffers are not allowed');
    }
    // A bare SharedArrayBuffer is not a BlobPart BufferSource: current Web IDL
    // union conversion falls through to USVString (shared-backed views throw).
    // Web IDL sequence conversion propagates failures without IteratorClose.
    converted.push(isNativeBlob(part)||buffer||view?part:wellFormed.call(encodingString(part,error)));
  }
  return converted;
}

// Convert each USVString separately: CR at the end of one part and LF at the
// beginning of the next are two line endings, not one CRLF pair.
export function blobEndings(parts,endings) {
  if(endings!=='native')return parts;
  const newline=process.platform==='win32'?'\r\n':'\n';
  return parts.map(part=>typeof part==='string'?part.replace(/\r\n|\r|\n/g,newline):part);
}

export function blobInterface({global=()=>globalThis}={}) {
  let intrinsics,errorPrototypes,mapPrototype,setPrototype;
  const error=(_name,message)=>new (intrinsics?.TypeError??global().TypeError)(message);
  const brand=value=>{try{return nativeSize.call(value);}catch{throw error('TypeError','Illegal invocation');}};
  const Blob=new Proxy(function Blob(){throw error('TypeError','Blob requires new');},{construct(_target,args,newTarget){
    const parts=args[0]===undefined?[]:blobParts(args[0],error),options=args[1];
    if(options!=null&&!object(options))throw error('TypeError','Blob options must be a dictionary');
    const rawEndings=options?.endings;
    const endings=rawEndings===undefined?'transparent':encodingString(rawEndings,error);
    if(endings!=='transparent'&&endings!=='native')throw error('TypeError','Invalid Blob endings');
    const rawType=options?.type,type=rawType===undefined?'':encodingString(rawType,error);
    const requested=newTarget.prototype,prototype=object(requested)?requested:Blob.prototype;
    let value;
    try{value=createNativeBlob(blobEndings(parts,endings),type);}
    catch(caught){if(caught instanceof NativeTypeError)throw error('TypeError',caught.message);throw caught;}
    Object.setPrototypeOf(value,prototype);exposed.add(value);return value;
  }});
  Object.defineProperties(Blob.prototype,{
    constructor:{value:Blob,writable:true,configurable:true},
    size:{get(){return brand(this);},configurable:true,enumerable:true},
    type:{get(){brand(this);return nativeType.call(this);},configurable:true,enumerable:true},
    slice:{value:({slice(start=undefined,end=undefined,contentType=undefined){
      const size=brand(this);
      const clamp=value=>{
        const n=blobNumber(value,error);if(Number.isNaN(n))return 0;
        const bounded=Math.max(-Number.MAX_SAFE_INTEGER,Math.min(Number.MAX_SAFE_INTEGER,n));
        const floor=Math.floor(bounded),fraction=bounded-floor;
        return fraction<.5?floor:fraction>.5?floor+1:floor%2===0?floor:floor+1;
      };
      start=start===undefined?0:clamp(start);end=end===undefined?size:clamp(end);
      const type=contentType===undefined?'':encodingString(contentType,error);
      start=start<0?Math.max(size+start,0):Math.min(start,size);
      end=end<0?Math.max(size+end,0):Math.min(end,size);
      const bytes=nativeSlice.call(this,start,Math.max(start,end),'');
      // Rewrap the native slice backing to clear Bun's static MIME fallback
      // when the caller omitted contentType. No JS byte-buffer copy is needed.
      return expose(createNativeBlob([bytes],type));
    }}).slice,writable:true,configurable:true,enumerable:true},
    [Symbol.toStringTag]:{value:'Blob',configurable:true},
  });
  for(const [name,method] of Object.entries(nativeMethods)) {
    const value=({[name](){
      const Promise=intrinsics?.Promise??global().Promise;
      try{
        brand(this);
        if(name==='stream')return blobByteStream(this);
        return Reflect.apply(nativeResolve,Promise,[Reflect.apply(method,this,[])]);
      }
      catch(caught){if(name==='stream')throw caught;return Reflect.apply(nativeReject,Promise,[caught]);}
    }})[name];
    Object.defineProperty(Blob.prototype,name,{value,writable:true,configurable:true,enumerable:true});
  }
  Object.defineProperty(Blob,'prototype',{writable:false});
  function expose(value) {
    brand(value);
    if(!exposed.has(value)){
      // Body.blob() can also carry Bun's source File metadata. Its API result
      // is always a Blob; retain any distinct parsed response MIME override.
      if(hasFileMetadata(value)){
        const type=Object.getOwnPropertyDescriptor(value,'type');
        value=createNativeBlob([value],nativeType.call(value));
        if(type)Object.defineProperty(value,'type',type);
      }
      Object.setPrototypeOf(value,Blob.prototype);exposed.add(value);
    }
    return value;
  }
  let cryptoKeyPrototype = null, datePrototype = null, regexpPrototype = null, boxedPrototypes = null, binaryPrototypes = null, modulePrototype = null, memoryPrototype = null;
  let objectPrototype = Object.prototype, arrayPrototype = Array.prototype, exceptionPrototype=null;
  function exposeClonedData(value,exposeFile) {
    // Only walk native structured-clone results, never author objects. Keep
    // their native data, sharing, cycles and transferables; change Blob/File
    // prototypes at the receiving boundary without cloning a second time.
    const pending=[value],seen=new WeakSet();
    while(pending.length){
      const item=pending.pop();if(!object(item)||seen.has(item))continue;seen.add(item);
      if(isNativeBlob(item)){
        if(hasFileMetadata(item))exposeFile(item);else expose(item);
      } else if(exceptionPrototype && isNativeDOMException(item)){
        Object.setPrototypeOf(item,exceptionPrototype);
      } else if(cryptoKeyPrototype && isNativeCryptoKey(item)){
        Object.setPrototypeOf(item,cryptoKeyPrototype);
      } else if(datePrototype && types.isDate(item)){
        Object.setPrototypeOf(item,datePrototype);
      } else if(regexpPrototype && types.isRegExp(item)){
        Object.setPrototypeOf(item,regexpPrototype);
      } else if(modulePrototype && Object.getPrototypeOf(item)===nativeModulePrototype){
        // A fresh native clone has discarded author prototypes. This exact
        // intrinsic match does not consult author constructor/name getters.
        Object.setPrototypeOf(item,modulePrototype);
      } else if(memoryPrototype && Object.getPrototypeOf(item)===nativeMemoryPrototype){
        Object.setPrototypeOf(item,memoryPrototype);
      } else if(boxedPrototypes && types.isBoxedPrimitive(item)){
        const receiving=boxedPrototypes.get(Object.getPrototypeOf(item));
        if(receiving)Object.setPrototypeOf(item,receiving);
      } else if(binaryPrototypes && types.isArrayBuffer(item)){
        Object.setPrototypeOf(item,binaryPrototypes.ArrayBuffer);
      } else if(binaryPrototypes && types.isTypedArray(item)){
        Object.setPrototypeOf(item,binaryPrototypes[typedTag.call(item)]);
        pending.push(typedBuffer.call(item));
      } else if(binaryPrototypes && types.isDataView(item)){
        Object.setPrototypeOf(item,binaryPrototypes.DataView);
        pending.push(dataBuffer.call(item));
      } else if(types.isMap(item)){
        if(mapPrototype&&Object.getPrototypeOf(item)!==mapPrototype)Object.setPrototypeOf(item,mapPrototype);
        nativeMapForEach.call(item,(entry,key)=>{pending.push(key,entry);});
      } else if(types.isSet(item)){
        if(setPrototype&&Object.getPrototypeOf(item)!==setPrototype)Object.setPrototypeOf(item,setPrototype);
        nativeSetForEach.call(item,entry=>pending.push(entry));
      } else if(types.isNativeError(item)){
        // Bun restores native Error slots in the host realm. Retarget only a
        // freshly cloned error's known native prototype, without consulting
        // author name/constructor properties or cloning the graph again.
        const prototype=Object.getPrototypeOf(item),receiving=errorPrototypes?.get(prototype);
        if(receiving&&receiving!==prototype)Object.setPrototypeOf(item,receiving);
        // Error.cause is a non-enumerable structured-clone graph edge. In
        // particular, IndexedDB restores it before exposing the result.
        const cause=Object.getOwnPropertyDescriptor(item,'cause');
        if(cause&&'value' in cause)pending.push(cause.value);
      } else if(Array.isArray(item)||Object.getPrototypeOf(item)===Object.prototype||Object.getPrototypeOf(item)===null){
        Object.setPrototypeOf(item,Array.isArray(item)?arrayPrototype:objectPrototype);
        for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(item)))if('value' in descriptor)pending.push(descriptor.value);
      }
    }
    return value;
  }
  return {Blob,expose,exposeClonedData,initialize(value){
    exceptionPrototype=value.DOMException?.prototype??null;
    objectPrototype=value.Object?.prototype??Object.prototype;
    arrayPrototype=value.Array?.prototype??Array.prototype;
    cryptoKeyPrototype=value.CryptoKey?.prototype??null;
    datePrototype=value.Date?.prototype??null;
    regexpPrototype=value.RegExp?.prototype??null;
    modulePrototype=value.WebAssembly?.Module?.prototype??null;
    memoryPrototype=value.WebAssembly?.Memory?.prototype??null;
    boxedPrototypes=new Map(nativeBoxedPrototypes.map(([prototype,name])=>[prototype,value[name]?.prototype??prototype]));
    binaryPrototypes=Object.fromEntries(['ArrayBuffer','DataView','Int8Array','Uint8Array','Uint8ClampedArray',
      'Int16Array','Uint16Array','Int32Array','Uint32Array','Float16Array','Float32Array','Float64Array',
      'BigInt64Array','BigUint64Array'].filter(name=>value[name]).map(name=>[name,value[name].prototype]));
    if(!binaryPrototypes.ArrayBuffer)binaryPrototypes=null;
    intrinsics={TypeError:value.TypeError,Promise:value.Promise};
    mapPrototype=value.Map?.prototype??Map.prototype;setPrototype=value.Set?.prototype??Set.prototype;
    errorPrototypes=new Map(nativeErrorPrototypes.map(([prototype,name])=>[prototype,value[name]?.prototype??prototype]));
    Object.setPrototypeOf(Blob.prototype,value.Object?.prototype??Object.prototype);
  }};
}
import {isNativeDOMException} from './dom-exception.js';
