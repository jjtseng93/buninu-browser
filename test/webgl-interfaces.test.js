import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('WebGL contexts expose branded interfaces, prototype operations, resources and constants',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://webgl.test/',contentType:'text/html',source:'<!doctype html>'});
  const result=await host.call('evaluate',`(()=>{
   const rows=[];
   for(const [kind,C] of [['webgl',WebGLRenderingContext],['webgl2',WebGL2RenderingContext]]){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
    const gl=canvas.getContext(kind),errors=[];
    for(const fn of [()=>new C(),()=>C.prototype.getParameter.call({},gl.VERSION),()=>gl.getParameter()]){
     try{fn();errors.push(false);}catch(e){errors.push(e instanceof TypeError);}
    }
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array([1,2]),gl.STATIC_DRAW);
    const precision=gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT);
    gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const pixels=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    const constant=Object.getOwnPropertyDescriptor(C.prototype,'COLOR_BUFFER_BIT');
    rows.push([gl instanceof C,Object.getPrototypeOf(gl)===C.prototype,gl.constructor===C,
     Object.keys(gl).length,gl.canvas===canvas,canvas.getContext(kind)===gl,
     C.COLOR_BUFFER_BIT===gl.COLOR_BUFFER_BIT,constant.writable,constant.configurable,
     gl.getParameter===C.prototype.getParameter,C.prototype.getParameter.length,errors,
     buffer instanceof WebGLBuffer,buffer.constructor===WebGLBuffer,
     precision instanceof WebGLShaderPrecisionFormat,precision.precision,[...pixels],gl.getError()]);
    gl.deleteBuffer(buffer);
   }
   WebGLRenderingContext.prototype.pageExtension=function(){return this.drawingBufferWidth;};
   const canvas=document.createElement('canvas');canvas.width=9;
   rows.push(canvas.getContext('webgl').pageExtension());
   return rows;
  })()`);
  const row=[true,true,true,0,true,true,true,false,false,true,1,[true,true,true],true,true,true,23,[255,0,0,255],0];
  expect(result).toEqual([row,row,9]);
  await host.call('loadDocument',{url:'https://webgl.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','typeof WebGLRenderingContext.prototype.pageExtension')).toBe('undefined');
 }finally{host.close();}
},30000);

test('offscreen worker contexts expose WebGL interfaces and execute the same drawing commands',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://webgl.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
   const source="const canvas=new OffscreenCanvas(1,1),gl=canvas.getContext('webgl');gl.clearColor(0,1,0,1);gl.clear(gl.COLOR_BUFFER_BIT);const p=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);postMessage([gl instanceof WebGLRenderingContext,gl.createBuffer() instanceof WebGLBuffer,gl.canvas===canvas,...p]);";
   const worker=new Worker(URL.createObjectURL(new Blob([source])));
   worker.onerror=reject;worker.onmessage=e=>{resolve(e.data);worker.terminate();};
  })`)).toEqual([true,true,true,0,255,0,255]);
 }finally{host.close();}
},30000);
