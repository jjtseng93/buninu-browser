import {expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {makeRasterSurface} from '../lib/renderer/raster-surface.js';
import {webGLWorkerAssets} from '../lib/renderer/webgl/worker-assets.js';
import {createWorkerGL,setWebGLWorkerAssets,glSubmission,waitForGLWrites} from '../lib/renderer/webgl/worker-context.js';

test('WebGL worker preserves readback, handle identity and the newest canvas bitmap',async()=>{
  const {source,wasm}=await webGLWorkerAssets();
  const kit=await CanvasKitInit({wasmBinary:wasm});
  const requests=[];
  setWebGLWorkerAssets(includeWasm=>{
    requests.push(includeWasm);
    return {source,wasm:includeWasm?wasm.slice():null};
  });
  const raster=makeRasterSurface(kit,2,2),document={},node={ownerDocument:document};
  const state={width:2,height:2,surface:raster,raster,node:new WeakRef(node)};
  let context, asyncFrame;
  function pixel(){
    return [...raster.getCanvas().readPixels(0,0,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,
      alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB})];
  }
  try{
    // A CanvasKit readback may be a view into a larger, reusable allocation.
    const storage=Uint8Array.of(1,2,3,4,12,34,56,255,5,6,7,8);
    const pixels=storage.subarray(4,8);
    Object.defineProperty(pixels,Symbol.iterator,{get(){throw Error('iterating texture bytes');}});
    const sourceImage={width:1,height:1,image:{readPixels:()=>pixels}};
    const allowed={},tainted={},canvas={};
    let snapshot;
    const resolveImage=element=>element===canvas?snapshot:element===allowed?sourceImage:element===tainted?{...sourceImage,originClean:false}:null;
    context=createWorkerGL(kit,state,(_state,presented)=>{asyncFrame=presented;},{canvas:node,depth:false,resolveImage},true);
    expect(requests).toEqual([false]);
    expect(context.asyncPresentation).toBe(true);
    const gl=context.proxy,framebuffer=gl.createFramebuffer();
    expect(gl.getParameter(0x9246)).toBeNull();
    expect(gl.getError()).toBe(gl.INVALID_ENUM);
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    expect(gl.getExtension('webgl_debug_renderer_info')).toBe(debug);
    expect(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)).toBe('CanvasKit CPU');
    expect(Object.getOwnPropertyDescriptor(debug, 'UNMASKED_RENDERER_WEBGL').writable).toBe(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
    expect(gl.getParameter(gl.FRAMEBUFFER_BINDING)).toBe(framebuffer);
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,3);
    const upload=source=>gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    expect(()=>upload(tainted)).toThrow('Cross-origin texture');
    // UNPACK_SKIP_ROWS selects the source rectangle for a DOM upload too.
    // This one-row source has no fourth row, regardless of its packed pitch.
    upload(allowed);
    expect(gl.getError()).toBe(gl.INVALID_OPERATION);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,8);
    upload(allowed);
    pixels.set([90,80,70,255]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    const texel=new Uint8Array(4);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,texel);
    expect([...texel]).toEqual([12,34,56,255]);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,3);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,allowed);
    expect(gl.getError()).toBe(gl.INVALID_OPERATION);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,allowed);
    pixels.fill(0);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,texel);
    expect([...texel]).toEqual([90,80,70,255]);
    expect([...storage]).toEqual([1,2,3,4,0,0,0,0,5,6,7,8]);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    // Two consecutive partial writes can reuse the first snapshot. A
    // missed revision or unbounded repaint must read the entire bitmap.
    const reads=[],rgba=new Uint8Array(4*4*4).fill(255);
    function revision(previous){
      const image={readPixels(x,y,{width,height}){
        reads.push([x,y,width,height]);
        const out=new Uint8Array(width*height*4);
        for(let i=0;i<height;i++){
          const start=((y+i)*4+x)*4;
          out.set(rgba.subarray(start,start+width*4),i*width*4);
        }
        return out;
      }};
      const canvasDamage=previous?{previous:new WeakRef(previous),x:2,y:1,right:3,bottom:3}:undefined;
      return {image,width:4,height:4,canvasDamage};
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    snapshot=revision({});
    upload(canvas);
    rgba[24]=18;rgba[40]=22;
    snapshot=revision(snapshot);
    upload(canvas);
    const actual=new Uint8Array(rgba.length);
    gl.readPixels(0,0,4,4,gl.RGBA,gl.UNSIGNED_BYTE,actual);
    expect(actual).toEqual(rgba);
    expect(reads).toEqual([[0,0,4,4],[2,1,1,2]]);
    rgba[0]=6;
    snapshot=revision(revision(snapshot));
    upload(canvas);
    rgba[12]=78;
    snapshot=revision();
    upload(canvas);
    gl.readPixels(0,0,4,4,gl.RGBA,gl.UNSIGNED_BYTE,actual);
    expect(actual).toEqual(rgba);
    expect(reads.slice(2)).toEqual([[0,0,4,4],[0,0,4,4]]);
    expect(gl.getError()).toBe(gl.NO_ERROR);

    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const before=glSubmission();
    gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const red=waitForGLWrites(document,before);
    expect(red).toBeInstanceOf(Promise);
    await red;
    expect(asyncFrame).toBe(true);
    expect(pixel()).toEqual([255,0,0,255]);
    const blueStart=glSubmission();
    gl.clearColor(0,0,1,1);gl.clear(gl.COLOR_BUFFER_BIT);
    // Submit a bitmap, then supersede it before handling its asynchronous reply.
    await Promise.resolve();
    gl.clearColor(0,1,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.finish();
    expect(asyncFrame).toBeUndefined();
    expect(pixel()).toEqual([0,255,0,255]);
    await Bun.sleep(20);
    expect(pixel()).toEqual([0,255,0,255]);
    expect(waitForGLWrites(document,blueStart)).toBeUndefined();
    const dest=new Uint8Array(8).fill(123);
    Object.defineProperty(dest,'constructor',{get(){throw Error('page constructor');}});
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,dest,4);
    expect([...dest]).toEqual([123,123,123,123,0,255,0,255]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const release=waitForGLWrites(document,blueStart);
    context.dispose();
    await release;
    expect(gl.isContextLost()).toBe(true);

    // The byte path still works on engines that cannot transfer the module.
    const original=kit.wasmModule;
    try{
      kit.wasmModule=null;
      context=createWorkerGL(kit,state,()=>{},{canvas:node},true);
      expect(context.asyncPresentation).toBe(true);
      expect(requests).toEqual([false,true]);
      expect(context.proxy.getError()).toBe(0);
    }finally{kit.wasmModule=original;}
  }finally{
    context?.dispose();
    setWebGLWorkerAssets(null);
    raster.dispose();
  }
},20000);
