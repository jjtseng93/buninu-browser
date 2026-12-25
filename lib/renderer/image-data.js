import {types} from 'node:util';
import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';

const slots=new WeakMap();
const cloneAdapters=new WeakMap();
const typedPrototype=Object.getPrototypeOf(Uint8Array.prototype);
const nativeLength=Object.getOwnPropertyDescriptor(typedPrototype,'length').get;
const nativeBuffer=Object.getOwnPropertyDescriptor(typedPrototype,'buffer').get;
const nativeOffset=Object.getOwnPropertyDescriptor(typedPrototype,'byteOffset').get;
const nativeResizable=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'resizable').get;
const NativeTypeError=TypeError,NativeRangeError=RangeError,NativeClampedArray=Uint8ClampedArray;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// Shared private brands allow a foreign Window/Worker ImageData to be used
// without accepting an author-controlled prototype, tag, or public data getter.
export function imageDataRecord(value){return slots.get(value);}
// Build an internal view after Web IDL argument conversions, which can detach
// the pixels. Neither expandos on the page's view nor its species are trusted.
export function imageDataBytes({width,height,data}){
 const length=nativeLength.call(data);
 if(length!==width*height*4)return null;
 return new Uint8Array(nativeBuffer.call(data),nativeOffset.call(data),length);
}
// Resolve the trusted factory once, before author code can replace globals.
// Each worker has its own ImageData factory. Hydration always uses the
// receiving realm even for an object originally constructed elsewhere.
export function imageDataCloneAdapter(constructor, exposePixels){
 const adapter=cloneAdapters.get(constructor);
 if(!adapter||!exposePixels)return adapter??null;
 // Pixel storage lives in private slots, outside the ordinary clone graph.
 // Expose both the view and its buffer in the receiving realm.
 return {snapshot:adapter.snapshot,hydrate(target,record){
  const image=adapter.hydrate(target,record);
  exposePixels(record.data);
  return image;
 }};
}

export function createImageDataInterface({global=()=>globalThis,DOMException=globalThis.DOMException}={}){
 let intrinsics;
 const error=(name,message)=>new (intrinsics?.[name]??global()?.[name]??(name==='RangeError'?NativeRangeError:NativeTypeError))(message);
 const fail=message=>{throw error('TypeError',message);};
 const dimension=value=>geometryNumber(value,fail)>>>0;
 const settingsOf=value=>{
  if(value!=null&&!object(value))fail('ImageData settings must be a dictionary');
  const raw=value?.colorSpace;
  const colorSpace=raw===undefined?'srgb':encodingString(raw,(_name,message)=>error('TypeError',message));
  if(colorSpace!=='srgb'&&colorSpace!=='display-p3')fail('Invalid ImageData color space');
  return colorSpace;
 };
 function ImageData(first,second,third=undefined,fourth=undefined){
  if(!new.target)fail('ImageData requires new');
  if(arguments.length<2)fail('ImageData requires two arguments');
  const supplied=first!==null&&typeof first==='object'&&types.isUint8ClampedArray(first);
  // With four arguments only the pixel-buffer overload remains. Otherwise
  // unmatched objects use the numeric overload and its normal coercion.
  if(arguments.length>=4&&!supplied)fail('Expected a Uint8ClampedArray');
  let data,width,height,colorSpace;
  if(supplied){
   data=first;
   const buffer=nativeBuffer.call(data);
   if(types.isSharedArrayBuffer(buffer)||nativeResizable.call(buffer))fail('Shared or resizable ImageData buffers are not allowed');
   width=dimension(second);height=third===undefined?undefined:dimension(third);colorSpace=settingsOf(fourth);
  }else{
   width=dimension(first);height=dimension(second);colorSpace=settingsOf(third);
  }
  // IDL argument conversions, including settings getters, precede validation
  // and allocation. Never use an author-shadowed typed-array length/buffer.
  if(width===0||height===0||width>0x7fffffff||height>0x7fffffff)throw new DOMException('ImageData dimensions must be nonzero','IndexSizeError');
  if(supplied){
   const length=nativeLength.call(data),pixels=length/4;
   if(!length||length%4)throw new DOMException('Invalid ImageData buffer length','InvalidStateError');
   if(pixels%width||height!==undefined&&height!==pixels/width)throw new DOMException('ImageData dimensions do not match the pixels','IndexSizeError');
   height=pixels/width;
  }else{
   const size=width*height*4;
   if(size>0x7fffffff)throw error('RangeError','ImageData is too large');
   const Array=intrinsics?.Uint8ClampedArray??global()?.Uint8ClampedArray??NativeClampedArray;
   data=new Array(size);
  }
  // The usual constructor already allocated a correctly branded-prototype
  // receiver; do not allocate a second throwaway object for every image.
  let self=this;
  if(new.target!==ImageData){
   const prototype=new.target.prototype;
   self=Object.create(object(prototype)?prototype:ImageData.prototype);
  }
  slots.set(self,{width,height,data,colorSpace});return self;
 }
 for(const name of ['width','height','data','colorSpace'])Object.defineProperty(ImageData.prototype,name,{enumerable:true,configurable:true,get(){
  const state=slots.get(this);if(!state)fail('Illegal invocation');return state[name];
 }});
 Object.defineProperty(ImageData.prototype,Symbol.toStringTag,{value:'ImageData',configurable:true});
 Object.defineProperty(ImageData,'prototype',{writable:false});
 function makeImageData({width,height,data,colorSpace='srgb'}){
  // Canvas readback already owns this pixel array; do not copy it again.
  if(intrinsics?.pixelPrototype&&Object.getPrototypeOf(data)!==intrinsics.pixelPrototype)
   Object.setPrototypeOf(data,intrinsics.pixelPrototype);
  const self=Object.create(ImageData.prototype);slots.set(self,{width,height,data,colorSpace});return self;
 }
 cloneAdapters.set(ImageData,{
  snapshot(value){
   const state=slots.get(value);if(!state)return null;
   const {width,height,data,colorSpace}=state;
   if(nativeLength.call(data)!==width*height*4||!width||!height)
    throw new DOMException('Detached ImageData cannot be cloned','DataCloneError');
   // Match the platform serializer: pixels are independent of a data array
   // stored elsewhere in the graph, and are captured before later getters.
   return {width,height,colorSpace,data:new NativeClampedArray(data)};
  },
  hydrate(target,{width,height,data,colorSpace}){
   Object.setPrototypeOf(data,intrinsics?.pixelPrototype??NativeClampedArray.prototype);
   Object.setPrototypeOf(target,ImageData.prototype);
   slots.set(target,{width,height,data,colorSpace});return target;
  },
 });
 return {ImageData,makeImageData,initialize(value){
  intrinsics={TypeError:value.TypeError,RangeError:value.RangeError,Uint8ClampedArray:value.Uint8ClampedArray,pixelPrototype:value.Uint8ClampedArray.prototype};
  Object.setPrototypeOf(ImageData.prototype,value.Object?.prototype??Object.prototype);
 }};
}
