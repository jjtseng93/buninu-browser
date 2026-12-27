import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function check(probe) {
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://graphics.test/',source:'<!doctype html><body>'});
    return await host.call('evaluate','('+probe.toString()+')()');
  } finally {host.close();}
}

test('WebGL resource identity, vertex arrays and buffer readback survive GL worker transport',async()=>{
  const rows=await check(()=>['webgl','webgl2'].map(kind=>{
    const gl=document.createElement('canvas').getContext(kind);
    const buffer=gl.createBuffer();
    buffer.label='vertex\ud800';
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array([3,6,9,12]),gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(0,2,gl.UNSIGNED_BYTE,true,2,2);
    gl.vertexAttrib2f(0,4,5);
    const bytes=new Uint8Array(5);
    if(kind==='webgl2'){
      gl.vertexAttribI4iv(0,[4,5,0,1]);
      gl.getBufferSubData(gl.ARRAY_BUFFER,1,bytes,2,2);
    }
    const program=gl.createProgram(),shader=gl.createShader(gl.VERTEX_SHADER);
    gl.attachShader(program,shader);
    const attached=gl.getAttachedShaders(program)[0];
    gl.detachShader(program,shader);
    return [buffer instanceof WebGLObject,buffer.label,gl.getParameter(gl.ARRAY_BUFFER_BINDING)===buffer,
      gl.getVertexAttrib(0,gl.VERTEX_ATTRIB_ARRAY_TYPE)===gl.UNSIGNED_BYTE,
      gl.getVertexAttribOffset(0,gl.VERTEX_ATTRIB_ARRAY_POINTER),
      Array.from(gl.getVertexAttrib(0,gl.CURRENT_VERTEX_ATTRIB)),
      gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE),
      attached===shader,gl.getAttachedShaders(program).length,Array.from(bytes),gl.getError()];
  }));
  expect(rows).toEqual([[true,'vertex�',true,true,2,[4,5,0,1],4,true,0,[0,0,0,0,0],0],
    [true,'vertex�',true,true,2,[4,5,0,1],4,true,0,[0,0,6,9,0],0]]);
},20000);

test('masked stencil clears and queued writes survive state changes on WebGL 1 and 2',async()=>{
  const rows=await check(()=>['webgl','webgl2'].map(kind=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=4;
    const gl=canvas.getContext(kind,{stencil:true});
    const program=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'],
      [gl.FRAGMENT_SHADER,'void main(){gl_FragColor=vec4(0.,1.,0.,1.);}']]){
      const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(program,s);
    }
    gl.linkProgram(program);gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.clearStencil(0xa0);gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);gl.stencilMask(15);
    gl.stencilFunc(gl.ALWAYS,7,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.stencilMask(0);gl.clearStencil(0);gl.clearColor(0,0,0,1);
    gl.clear(gl.STENCIL_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    gl.stencilFunc(gl.EQUAL,0xa7,0xff);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
    gl.drawArrays(gl.TRIANGLES,0,3);
    const pixel=new Uint8Array(4);gl.readPixels(1,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    return [gl.getParameter(gl.STENCIL_BITS),[...pixel],gl.getError()];
  }));
  expect(rows).toEqual([[8,[0,255,0,255],0],[8,[0,255,0,255],0]]);
},20000);

test('a std140 block reads its own binding and cannot alias an ordinary uniform',async()=>{
  expect(await check(()=>{
    const c=document.createElement('canvas');c.width=c.height=1;
    const gl=c.getContext('webgl2'),p=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,'#version 300 es\nvoid main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}'],
      [gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float; layout(std140) uniform Paint{float strength;vec4 tint;}; out vec4 o;void main(){o=tint*strength;}']]){
      const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);gl.attachShader(p,s);
    }
    gl.linkProgram(p);gl.useProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))return gl.getProgramInfoLog(p);
    const index=gl.getUniformBlockIndex(p,'Paint'),buffer=gl.createBuffer();
    gl.bindBufferBase(gl.UNIFORM_BUFFER,1,buffer);gl.uniformBlockBinding(p,index,1);
    gl.bufferData(gl.UNIFORM_BUFFER,new Float32Array([1,0,0,0,1,0,1,1]),gl.STATIC_DRAW);
    gl.drawArrays(gl.POINTS,0,1);
    gl.bufferSubData(gl.UNIFORM_BUFFER,0,new Float32Array(8));
    const pixel=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    const ids=gl.getUniformIndices(p,['strength','tint']);
    return [index,gl.getActiveUniforms(p,ids,gl.UNIFORM_OFFSET),gl.getUniformLocation(p,'tint')===null,[...pixel],gl.getError()];
  })).toEqual([0,[0,16],true,[255,0,255,255],0]);
},20000);

test('drawing buffers resize independently, upload block textures and retain the source snapshot',async()=>{
  const rows=await check(()=>['webgl','webgl2'].map(kind=>{
    const canvas=document.createElement('canvas'),gl=canvas.getContext(kind);
    gl.drawingBufferStorage(gl.RGBA8,5,4);
    const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
    const s3tc=gl.getExtension('WEBGL_compressed_texture_s3tc');
    const data=new Uint8Array([0,248,224,7,0,0,0,0]);
    gl.compressedTexImage2D(gl.TEXTURE_2D,0,s3tc.COMPRESSED_RGB_S3TC_DXT1_EXT,4,4,0,data);
    const errors=[gl.getError()];
    gl.compressedTexSubImage2D(gl.TEXTURE_2D,0,0,0,4,4,s3tc.COMPRESSED_RGB_S3TC_DXT1_EXT,data);
    errors.push(gl.getError());
    const image=new ImageData(new Uint8ClampedArray([70,80,90,255]),1,1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    image.data.fill(0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    const pixel=new Uint8Array(4);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    errors.push(gl.getError());
    return [gl.drawingBufferWidth,gl.drawingBufferHeight,canvas.width,gl.isTexture(tex),tex instanceof WebGLTexture,
      gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME)===tex,[...pixel],errors];
  }));
  expect(rows).toEqual(Array(2).fill([5,4,300,true,true,true,[70,80,90,255],[0,0,0]]));
},20000);

test('S3TC decodes color and alpha selectors on both edges of a tile',async()=>{
  const {decodeS3TC,s3tc}=await import('../lib/renderer/webgl/s3tc.js');
  const tile=Uint8Array.of(0,248,224,7,228,228,228,228);
  const rgb=decodeS3TC(s3tc.COMPRESSED_RGB_S3TC_DXT1_EXT,4,4,tile);
  expect([...rgb.slice(0,8)]).toEqual([255,0,0,255,0,255,0,255]);
  expect([...rgb.slice(-4)]).toEqual([85,170,0,255]);
  const rgba=decodeS3TC(s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT,4,4,Uint8Array.of(255,0,1,0,0,0,0,0,...tile));
  expect(rgba[3]).toBe(0);
  expect(rgba[63]).toBe(255);
});
