// The default drawing buffer belongs to the canvas. User framebuffers reference
// texture levels and renderbuffer storage, so attachment contents survive a
// rebind and are shared between framebuffers referencing the same image.
import {gl2Enums as GL} from './enums.js';
const BACK=GL.BACK,ATTACHMENT0=GL.COLOR_ATTACHMENT0;
export const maxDrawBuffers=4;
export function framebufferState(textures, flush, fail) {
  const frames=new WeakMap(), renders=new WeakMap();
  const screen={colors:[BACK],readColor:BACK};
  let draw=null, read=null, render=null;
  function create(map,tag,data) {
    const handle=Object.create(null);
    Object.defineProperty(handle,Symbol.toStringTag,{value:tag});
    map.set(handle,data);
    return handle;
  }
  const frame=target=>frames.get(target===0x8ca8?read:draw);
  function attach(target,point,reference) {
    const f=frame(target);
    if(!f)return fail(0x502);
    flush();
    if(reference)f.attachments.set(point,reference);
    else f.attachments.delete(point);
  }
  function level(reference){
    if(!reference)return null;
    if(reference.render)return renders.get(reference.render);
    return textures.level(reference.texture,reference.face,reference.level,reference.layer);
  }
  function storage(target,samples,format,width,height){
    if(target!==0x8d41)return fail(0x500);
    if(!render)return fail(0x502);
    if(width<0||height<0||width>4096||height>4096||samples<0||samples>4)return fail(0x501);
    flush();
    renders.set(render,{used:true,width,height,format,samples:samples===3?4:samples});
  }
  // Invalidation is a discard hint. On a full renderbuffer invalidation the
  // next bind can allocate zeroed planes again. Keep partial areas intact.
  function invalidate(target,points,partial) {
    if(![GL.FRAMEBUFFER,GL.READ_FRAMEBUFFER,GL.DRAW_FRAMEBUFFER].includes(target))return fail(GL.INVALID_ENUM);
    const f=frame(target);
    for(const point of points){
      if(f?(point!==GL.DEPTH_ATTACHMENT&&point!==GL.STENCIL_ATTACHMENT&&point!==GL.DEPTH_STENCIL_ATTACHMENT&&
        !(point>=ATTACHMENT0&&point<ATTACHMENT0+maxDrawBuffers)):![GL.COLOR,GL.DEPTH,GL.STENCIL].includes(point))
        return fail(GL.INVALID_ENUM);
    }
    if(partial||!f)return;
    flush();
    for(const point of points){
      const reference=f.attachments.get(point);
      if(!reference?.render)continue;
      const image=level(reference);
      if(image)for(const key of ['renderPixels','depthPixels','stencilPixels','colorSamples','depthSamples','stencilSamples'])delete image[key];
    }
  }
  function status(f) {
    if(!f)return 0x8cd5;
    if(!f.attachments.size)return 0x8cd7;
    let samples;
    for(const ref of f.attachments.values()){
      const image=level(ref);
      if(!image?.width||!image.height)return 0x8cd6;
      const count=image.samples??0;
      if(samples!==undefined&&samples!==count)return 0x8d56;
      samples=count;
    }
    return 0x8cd5;
  }
  function describe(handle,slot=0,reading=false){
    const f=frames.get(handle);
    if(!f||status(f)!==0x8cd5)return null;
    const ref=f.attachments.get(reading?f.readColor:f.colors[slot]);
    const depthRef=f.attachments.get(0x8d00)??f.attachments.get(0x821a);
    const color=level(ref), depth=level(depthRef);
    const stencil=level(f.attachments.get(0x8d20)??f.attachments.get(0x821a));
    const size=color??depth??level(f.attachments.values().next().value);
    if(!size?.width||!size.height)return null;
    return {width:size.width,height:size.height,samples:size.samples??0,color,ref,depth,depthRef,stencil};
  }
  return {
    draw:()=>draw, read:()=>read, render:()=>render, describe, slots:()=>Math.max(1,(frames.get(draw)??screen).colors.length),
    drawColor:(slot=0)=>(frames.get(draw)??screen).colors[slot]??0,
    readColor:()=>(frames.get(read)??screen).readColor,
    sampleParameter(pname){
      const count=describe(draw)?.samples??0;
      return pname===0x80a9?count:Number(count>0);
    },
    attachedToDraw(handle,face,level){
      const f=frames.get(draw);
      if(f)for(const ref of f.attachments.values())if(ref.texture===handle&&(face===undefined||ref.face===face&&ref.level===level))return true;
      return false;
    },
    methods:{
      isFramebuffer:handle=>!!frames.get(handle)?.used,
      isRenderbuffer:handle=>!!renders.get(handle)?.used,
      getFramebufferAttachmentParameter(target,point,pname){
        if(![GL.FRAMEBUFFER,GL.READ_FRAMEBUFFER,GL.DRAW_FRAMEBUFFER].includes(target)){fail(GL.INVALID_ENUM);return null;}
        const f=frame(target),ref=f?.attachments.get(point);
        if(!f){fail(GL.INVALID_OPERATION);return null;}
        if(pname===GL.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)return !ref?GL.NONE:ref.render?GL.RENDERBUFFER:GL.TEXTURE;
        if(pname===GL.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME)return ref?.render??ref?.texture??null;
        if(!ref){fail(GL.INVALID_OPERATION);return null;}
        if(ref.texture){
          if(pname===GL.FRAMEBUFFER_ATTACHMENT_TEXTURE_LEVEL)return ref.level;
          if(pname===GL.FRAMEBUFFER_ATTACHMENT_TEXTURE_LAYER)return ref.layer??0;
          if(pname===GL.FRAMEBUFFER_ATTACHMENT_TEXTURE_CUBE_MAP_FACE)
            return ref.face>=GL.TEXTURE_CUBE_MAP_POSITIVE_X&&ref.face<=GL.TEXTURE_CUBE_MAP_NEGATIVE_Z?ref.face:0;
        }
        fail(GL.INVALID_ENUM);return null;
      },
      framebufferTextureLayer(target,point,texture,level,layer){
        const face=textures.target(texture);
        if(texture&&face!==GL.TEXTURE_3D&&face!==GL.TEXTURE_2D_ARRAY)return fail(GL.INVALID_OPERATION);
        if(layer<0||layer>=256||level<0||level>(face===GL.TEXTURE_3D?8:12))return fail(GL.INVALID_VALUE);
        attach(target,point,texture?{texture,face,level,layer}:null);
      },
      invalidateFramebuffer(target,points){invalidate(target,points,false);},
      invalidateSubFramebuffer(target,points,x,y,width,height){
        if(width<0||height<0)return fail(GL.INVALID_VALUE);
        invalidate(target,points,true);
      },
      getInternalformatParameter(target,format,pname){
        if(target!==GL.RENDERBUFFER||pname!==GL.SAMPLES){fail(GL.INVALID_ENUM);return null;}
        if(![GL.RGBA8,GL.RGBA4,GL.RGB8,GL.RGB565,GL.RGB5_A1,GL.SRGB8_ALPHA8,GL.DEPTH_COMPONENT16,
          GL.DEPTH_COMPONENT24,GL.DEPTH24_STENCIL8,GL.DEPTH_STENCIL,GL.STENCIL_INDEX8,GL.R8,GL.RG8].includes(format)){
          fail(GL.INVALID_ENUM);return null;
        }
        return new Int32Array([4,2,1]);
      },
      createFramebuffer:()=>create(frames,'WebGLFramebuffer',{attachments:new Map(),colors:[0x8ce0],readColor:0x8ce0}),
      bindFramebuffer(target,handle){
        if(![0x8d40,0x8ca8,0x8ca9].includes(target))return fail(0x500);
        if(handle!==null&&!frames.has(handle))return fail(0x502);
        if(handle)frames.get(handle).used=true;
        if(target!==0x8ca8&&draw!==handle)flush();
        if(target!==0x8ca8)draw=handle;
        if(target!==0x8ca9)read=handle;
      },
      deleteFramebuffer(handle){flush();if(draw===handle)draw=null;if(read===handle)read=null;frames.delete(handle);},
      framebufferTexture2D(target,point,face,texture,level){attach(target,point,texture?{face,texture,level}:null);},
      framebufferRenderbuffer(target,point,type,render){attach(target,point,render?{render}:null);},
      checkFramebufferStatus:target=>status(frame(target)),
      createRenderbuffer:()=>create(renders,'WebGLRenderbuffer',{}),
      bindRenderbuffer(target,handle){
        if(target!==0x8d41)return fail(0x500);
        if(handle&&!renders.has(handle))return fail(0x502);
        if(handle)renders.get(handle).used=true;
        render=handle;
      },
      renderbufferStorage:(target,format,w,h)=>storage(target,0,format,w,h),
      renderbufferStorageMultisample:storage,
      getRenderbufferParameter(target,pname){
        if(target!==0x8d41){fail(0x500);return null;}
        if(!render){fail(0x502);return null;}
        const image=renders.get(render);
        switch(pname){
          case 0x8cab:return image.samples??0;
          case 0x8d42:return image.width??0;
          case 0x8d43:return image.height??0;
          case 0x8d44:return image.format??0x8056;
          default:fail(0x500);return null;
        }
      },
      deleteRenderbuffer(handle){flush();if(render===handle)render=null;renders.delete(handle);},
      readBuffer(point){
        if(point!==0&&point!==BACK&&(point<ATTACHMENT0||point>ATTACHMENT0+31))return fail(0x500);
        if(point!==0&&(read?(point===BACK||point>=ATTACHMENT0+maxDrawBuffers):point!==BACK))return fail(0x502);
        (frames.get(read)??screen).readColor=point;
      },
      drawBuffers(points){
        const colors=Array.from(points);
        if(colors.some(p=>p!==0&&p!==BACK&&(p<ATTACHMENT0||p>=ATTACHMENT0+maxDrawBuffers)))return fail(0x500);
        if(draw&&colors.length>maxDrawBuffers)return fail(0x501);
        if(draw?colors.some((p,i)=>p!==0&&p!==ATTACHMENT0+i):
          colors.length!==1||colors[0]!==0&&colors[0]!==BACK)return fail(0x502);
        const target=frames.get(draw)??screen;
        if(target.colors.length===colors.length&&colors.every((p,i)=>p===target.colors[i]))return;
        flush();
        target.colors=colors;
      },
    }
  };
}
