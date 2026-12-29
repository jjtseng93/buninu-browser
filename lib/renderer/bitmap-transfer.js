// CanvasKit objects belong to their original heap. Move only owned pixels
// between agents, retaining the source color space and premultiplication.
export const bitmapSlots=new WeakMap();
export let hasBitmaps=false;
const release=new FinalizationRegistry(image=>image.delete());

export function storeBitmap(self,resource){
  hasBitmaps=true;
  bitmapSlots.set(self,resource);
  release.register(self,resource.image,self);
  return self;
}
export function closeBitmap(self){
  const record=bitmapSlots.get(self);
  release.unregister(self);
  record.image?.delete();
  record.image=null;
}
export function checkBitmap(self,error){
  const record=bitmapSlots.get(self);
  if(!record?.image||record.originClean===false)throw error();
  return record;
}
function info(kit,{width,height,wide,p3}){
  return {width,height,alphaType:kit.AlphaType.Premul,
    colorType:wide?kit.ColorType.RGBA_F16:kit.ColorType.RGBA_8888,
    colorSpace:p3?kit.ColorSpace.DISPLAY_P3:kit.ColorSpace.SRGB};
}
export function bitmapSnapshot(kit,self,error){
  const {image,width,height}=checkBitmap(self,error);
  const color=image.getColorSpace(),type=image.getImageInfo().colorType;
  let p3;
  try{p3=!!color&&kit.ColorSpace.Equals(color,kit.ColorSpace.DISPLAY_P3);}
  finally{color?.delete();}
  const wide=type===kit.ColorType.RGBA_F16||type===kit.ColorType.RGBA_F32;
  const bitmap={width,height,p3,wide};
  const stride=width*(wide?8:4),size=stride*height;
  if(size>0x7fffffff)throw error();
  // The default CanvasKit JS destination assumes four bytes per pixel.
  const memory=kit.Malloc(Uint8Array,size);
  try{
    if(!image.readPixels(0,0,info(kit,bitmap),memory,stride))throw error();
    bitmap.bytes=new Uint8Array(kit.HEAPU8.buffer,memory.byteOffset,size).slice();
  }finally{kit.Free(memory);}
  return {bitmap};
}
export function hydrateBitmap(kit,prototype,target,bitmap,error){
  const {width,height,bytes,wide}=bitmap,stride=width*(wide?8:4);
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
     stride*height>0x7fffffff||bytes.byteLength!==stride*height)throw error();
  const image=kit.MakeImage(info(kit,bitmap),bytes,stride);
  if(!image)throw error();
  Object.setPrototypeOf(target,prototype);
  return storeBitmap(target,{width,height,image,originClean:true});
}
