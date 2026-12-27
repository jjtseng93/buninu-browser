// Packed RGB WebCodecs frames. The immutable pixel snapshot is shared by
// clones, never by the caller's buffer or a queued texture upload.
import {types} from 'node:util';
import {bufferSourceBytes} from './buffer-source.js';
import {encodingString} from './encoding-string.js';
const frames=new WeakMap(),colors=new WeakMap(),images=new WeakMap();
const finalizer=new FinalizationRegistry(image=>image.delete());
const nativeClone=globalThis.structuredClone;
const defaults={primaries:'bt709',transfer:'iec61966-2-1',matrix:'rgb',fullRange:true};
const colorNames={
  primaries:['bt709','bt470bg','smpte170m','bt2020','smpte432'],
  transfer:['bt709','smpte170m','iec61966-2-1','linear','pq','hlg'],
  matrix:['rgb','bt709','bt470bg','smpte170m','bt2020-ncl'],
};
export let hasVideoFrames=false;
export const isVideoFrame=value=>frames.has(value);
export const isFrameClosed=value=>!frames.get(value)?.data;
export function closeFrame(value) {
  const frame=frames.get(value);
  if(!frame?.data)return;
  frames.set(value,{timestamp:frame.timestamp,duration:frame.duration});
  const image=images.get(value);
  if(image){finalizer.unregister(value);images.delete(value);image.delete();}
}
export function frameSnapshot(value,fail) {
  const frame=frames.get(value);
  if(!frame)return null;
  if(!frame.data)throw fail();
  return {frame};
}

function copyRect(frame,rect,format,out,offset,stride) {
  const {data,codedWidth}=frame,width=rect.width*4;
  const swap=frame.format[0]!==format[0],opaque=frame.format.endsWith('X')||format.endsWith('X');
  let start=(rect.y*codedWidth+rect.x)*4;
  for(let row=0;row<rect.height;row++,offset+=stride,start+=codedWidth*4) {
    if(!swap&&!opaque){out.set(data.subarray(start,start+width),offset);continue;}
    for(let i=0;i<width;i+=4){
      out[offset+i]=data[start+i+(swap?2:0)];
      out[offset+i+1]=data[start+i+1];
      out[offset+i+2]=data[start+i+(swap?0:2)];
      out[offset+i+3]=opaque?255:data[start+i+3];
    }
  }
}

function visiblePixels(frame) {
  const {visibleRect:rect,rotation,flip}=frame;
  const {width,height}=rect,turned=rotation%180!==0;
  if(!rotation&&!flip&&frame.format==='RGBA'&&width===frame.codedWidth&&height===frame.codedHeight)
    return {width,height,pixels:frame.data};
  const bytes=new Uint8Array(width*height*4);
  copyRect(frame,rect,'RGBA',bytes,0,width*4);
  if(!rotation&&!flip)return {width,height,pixels:bytes};
  const pixels=new Uint8Array(bytes.length),w=turned?height:width,h=turned?width:height;
  const src=new Uint32Array(bytes.buffer),dst=new Uint32Array(pixels.buffer);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dx=rotation===90?height-1-y:rotation===180?width-1-x:rotation===270?y:x;
    const dy=rotation===90?x:rotation===180?height-1-y:rotation===270?width-1-x:y;
    dst[dy*w+(flip?w-1-dx:dx)]=src[y*width+x];
  }
  return {width:w,height:h,pixels};
}

export function videoFrameInterfaces({DOMException,typeError,createRect,objectPrototype,arrayPrototype,canvasKit,resolve}) {
  const fail=msg=>{throw typeError(msg);};
  const string=value=>encodingString(value,(_,msg)=>typeError(msg));
  function state(self,open=true){
    const frame=frames.get(self);
    if(!frame)fail('Illegal invocation');
    if(open&&!frame.data)throw new DOMException('The VideoFrame is closed.','InvalidStateError');
    return frame;
  }
  const record=fields=>Object.assign(Object.create(objectPrototype()),fields);
  const colorInfo=self=>colors.get(self)??fail('Illegal invocation');
  function color(init) {
    const space={};
    for(const [name,values] of Object.entries(colorNames)){
      const raw=init?.[name],value=raw==null?null:string(raw);
      if(value!==null&&!values.includes(value))fail('Invalid video color space');
      space[name]=value;
    }
    const full=init?.fullRange;
    space.fullRange=full==null?null:Boolean(full);
    return space;
  }
  class VideoColorSpace {
    constructor(init=undefined){colors.set(this,color(init));}
    toJSON(){return record(colorInfo(this));}
  }
  function number(value,min=0,max=4294967295) {
    const n=Math.trunc(+value);
    if(!Number.isFinite(n)||n<min||n>max)fail('Invalid VideoFrame number');
    return n;
  }
  function region(input,width,height) {
    if(input===undefined)return {x:0,y:0,width,height};
    const x=number(input?.x??0),y=number(input?.y??0);
    const w=number(input?.width,1),h=number(input?.height,1);
    if(x+w>width||y+h>height)fail('Invalid VideoFrame rectangle');
    return {x,y,width:w,height:h};
  }
  function plane(layout,width,height) {
    const list=layout===undefined?null:Array.from(layout);
    if(list&&list.length!==1)fail('Expected a single packed RGB plane');
    const offset=list?number(list[0]?.offset):0,stride=list?number(list[0]?.stride,width*4):width*4;
    const size=offset+height*stride;
    if(size>4294967295)fail('Invalid VideoFrame layout');
    return {offset,stride,size};
  }
  function pixelFormat(value) {
    const format=string(value);
    if(/^(?:I4(?:20|22|44)A?(?:P10|P12)?|NV12)$/.test(format))
      throw new DOMException('Planar video formats are unavailable.','NotSupportedError');
    if(!['RGBA','RGBX','BGRA','BGRX'].includes(format))fail('Invalid video pixel format');
    return format;
  }
  // Validate blank canvases before allocating their transparent snapshot.
  // Bound each axis as well as the allocation, like the image decoder.
  function checkSize(width,height) {
    if(width>32767||height>32767||width*height>0x3fff*0x3fff)
      throw new DOMException('VideoFrame is too large.','NotSupportedError');
  }
  function fromBuffer(source,init) {
    const format=pixelFormat(init.format);
    const codedWidth=number(init.codedWidth,1),codedHeight=number(init.codedHeight,1);
    checkSize(codedWidth,codedHeight);
    const {offset,stride,size}=plane(init.layout,codedWidth,codedHeight);
    const bytes=bufferSourceBytes(source,fail);
    if(size>bytes.byteLength)fail('Not enough data for VideoFrame');
    const data=new Uint8Array(codedWidth*codedHeight*4);
    for(let y=0;y<codedHeight;y++){
      const start=offset+y*stride;
      data.set(bytes.subarray(start,start+codedWidth*4),y*codedWidth*4);
    }
    return {format,codedWidth,codedHeight,data,space:init.colorSpace===undefined?defaults:color(init.colorSpace)};
  }
  function fromImage(source) {
    const resource=resolve(source);
    if(!resource)fail('Expected a CanvasImageSource');
    if(resource.originClean===false)throw new DOMException('The image is not origin-clean.','SecurityError');
    const {width,height,image}=resource,kit=canvasKit();
    if(!width||!height||!kit)throw new DOMException('Empty image','InvalidStateError');
    checkSize(width,height);
    const pixels=resource.blankCanvas?new Uint8Array(width*height*4):image?.readPixels(0,0,{
      width,height,alphaType:kit.AlphaType.Unpremul,colorType:kit.ColorType.RGBA_8888,colorSpace:kit.ColorSpace.SRGB});
    if(!pixels)throw new DOMException('The image is not ready.','InvalidStateError');
    return {format:'RGBA',codedWidth:width,codedHeight:height,data:resource.blankCanvas?pixels:new Uint8Array(pixels),space:defaults};
  }
  function copyOptions(frame,options){
    const rect=options?.rect===undefined?frame.visibleRect:region(options.rect,frame.codedWidth,frame.codedHeight);
    const format=options?.format===undefined?frame.format:pixelFormat(options.format);
    if(options?.colorSpace!==undefined&&string(options.colorSpace)!=='srgb')
      throw new DOMException('Unsupported video color conversion','NotSupportedError');
    return {rect,format,...plane(options?.layout,rect.width,rect.height)};
  }
  function adopt(target,frame) {
    hasVideoFrames=true;
    frames.set(target,frame);
    return target;
  }
  class VideoFrame {
    constructor(source,init=undefined){
      if(!arguments.length)fail('Expected a frame source');
      init??={};
      const packed=types.isAnyArrayBuffer(source)||ArrayBuffer.isView(source);
      const previous=isVideoFrame(source)?state(source):null;
      const original=previous??(packed?fromBuffer(source,init):fromImage(source));
      const frame={...original}, {codedWidth,codedHeight}=frame;
      if(init.timestamp!==undefined)frame.timestamp=number(init.timestamp,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
      if(frame.timestamp===undefined)fail('VideoFrame requires a timestamp');
      if(init.duration!==undefined)frame.duration=number(init.duration,0,Number.MAX_SAFE_INTEGER);
      const rect=init.visibleRect===undefined&&previous?previous.visibleRect:region(init.visibleRect,codedWidth,codedHeight);
      frame.visibleRect=rect;
      const w=init.displayWidth,h=init.displayHeight;
      if((w===undefined)!==(h===undefined))fail('Specify both display dimensions');
      if(w!==undefined){
        frame.width=number(w,1);frame.height=number(h,1);
      }else if(!previous||init.visibleRect!==undefined){
        frame.width=rect.width;frame.height=rect.height;
      }
      // Reduce before rounding so large finite angles retain their remainder.
      const rotation=+(init.rotation??0);
      if(!Number.isFinite(rotation))fail('Invalid orientation');
      const angle=Math.round(rotation%360/90)*90;
      frame.rotation=(((original.rotation??0)+(original.flip?-angle:angle))%360+360)%360;
      if(w!==undefined&&frame.rotation%180)[frame.width,frame.height]=[frame.height,frame.width];
      frame.flip=!!original.flip!==!!init.flip;
      if(!packed&&init.alpha!==undefined){
        const alpha=string(init.alpha);
        if(alpha==='discard')frame.format=frame.format.slice(0,3)+'X';
        else if(alpha!=='keep')fail('Invalid alpha option');
      }
      if(packed&&init.transfer!==undefined){
        const transfer=Array.from(init.transfer);
        for(const item of transfer)if(!types.isArrayBuffer(item))fail('Expected ArrayBuffer');
        try{nativeClone(null,{transfer});}
        catch{throw new DOMException('Cannot transfer buffer','DataCloneError');}
      }
      adopt(this,frame);
    }
    get format(){return state(this,false).format??null;}
    get codedWidth(){return state(this,false).codedWidth??0;}
    get codedHeight(){return state(this,false).codedHeight??0;}
    get codedRect(){const f=state(this,false);return f.data?createRect(0,0,f.codedWidth,f.codedHeight):null;}
    get visibleRect(){const r=state(this,false).visibleRect;return r?createRect(r.x,r.y,r.width,r.height):null;}
    get displayWidth(){const f=state(this,false);return (f.rotation%180?f.height:f.width)??0;}
    get displayHeight(){const f=state(this,false);return (f.rotation%180?f.width:f.height)??0;}
    get rotation(){return state(this,false).rotation??0;}
    get flip(){return state(this,false).flip??false;}
    get timestamp(){return state(this,false).timestamp;}
    get duration(){return state(this,false).duration??null;}
    get colorSpace(){return new VideoColorSpace(state(this,false).space);}
    metadata(){state(this);return record({});}
    allocationSize(options=undefined){return copyOptions(state(this),options).size;}
    async copyTo(destination,options=undefined){
      const frame=state(this);
      const {rect,format,size,offset,stride}=copyOptions(frame,options);
      const out=bufferSourceBytes(destination,fail);
      if(out.byteLength<size)fail('Destination is too small');
      copyRect(frame,rect,format,out,offset,stride);
      return Object.setPrototypeOf([record({offset,stride})],arrayPrototype());
    }
    clone(){return adopt(Object.create(VideoFrame.prototype),state(this));}
    close(){state(this,false);closeFrame(this);}
  }
  for(const name of Object.keys(defaults))
    Object.defineProperty(VideoColorSpace.prototype,name,{enumerable:true,configurable:true,get(){return colorInfo(this)[name];}});
  for(const ctor of [VideoFrame,VideoColorSpace]){
    const prototype=ctor.prototype;
    for(const name of Object.getOwnPropertyNames(prototype))
      if(name!=='constructor')Object.defineProperty(prototype,name,{enumerable:true});
    Object.defineProperty(prototype,Symbol.toStringTag,{value:ctor.name,configurable:true});
  }
  function resource(self,gl=false,owned=false){
    const frame=state(self,false);
    if(!frame.data){
      if(gl)return {closed:true};
      throw new DOMException('The VideoFrame is closed.','InvalidStateError');
    }
    if(gl)return visiblePixels(frame);
    let image=!owned&&images.get(self);
    if(!image) {
      const {width,height,pixels}=visiblePixels(frame),kit=canvasKit();
      image=kit.MakeImage({width,height,alphaType:kit.AlphaType.Unpremul,
        colorType:kit.ColorType.RGBA_8888,colorSpace:kit.ColorSpace.SRGB},pixels,width*4);
      if(!image)throw new DOMException('Cannot create frame image','InvalidStateError');
      if(!owned){images.set(self,image);finalizer.register(self,image,self);}
    }
    return {width:image.width(),height:image.height(),image,owned,originClean:true};
  }
  return {interfaces:{VideoFrame,VideoColorSpace},resource,
    hydrate(target,frame){return adopt(Object.setPrototypeOf(target,VideoFrame.prototype),frame);}};
}
