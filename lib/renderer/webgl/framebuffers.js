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
    return textures.level(reference.texture,reference.face,reference.level);
  }
  function storage(target,samples,format,width,height){
    if(target!==0x8d41)return fail(0x500);
    if(!render)return fail(0x502);
    if(width<0||height<0||width>4096||height>4096||samples<0||samples>4)return fail(0x501);
    flush();
    renders.set(render,{width,height,format,samples:samples===3?4:samples});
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
      createFramebuffer:()=>create(frames,'WebGLFramebuffer',{attachments:new Map(),colors:[0x8ce0],readColor:0x8ce0}),
      bindFramebuffer(target,handle){
        if(![0x8d40,0x8ca8,0x8ca9].includes(target))return fail(0x500);
        if(handle!==null&&!frames.has(handle))return fail(0x502);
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
