import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function check(probe){
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://graphics.test/',source:'<!doctype html><body>'});
    return await host.call('evaluate','('+probe.toString()+')()');
  }finally{host.close();}
}

test('packed VideoFrame snapshots a strided view and copies the visible pixels in destination order',async()=>{
  const result=await check(async()=>{
    let oversized;
    try{new VideoFrame(new OffscreenCanvas(65536,65536),{timestamp:0});}catch(e){oversized=e.name;}
    if(oversized!=='NotSupportedError')return oversized;
    const buffer=new Uint8Array([8,8,8,8,0,0,0,0,3,2,1,255,6,5,4,255,9,9,9,9]);
    const frame=new VideoFrame(buffer.subarray(4),{format:'BGRA',timestamp:-1,codedWidth:2,codedHeight:1,
      visibleRect:{x:1,y:0,width:1,height:1},layout:[{offset:4,stride:12}]});
    buffer.fill(0);
    const clone=frame.clone();
    frame.close();
    let error;
    try{await frame.copyTo(buffer);}catch(e){error=e.name;}
    const target=new Uint8Array(10).fill(77),options={format:'RGBA',layout:[{offset:2,stride:6}]};
    const layout=await clone.copyTo(target.subarray(1),options);
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    ctx.drawImage(clone,0,0);
    const bitmap=await createImageBitmap(clone);
    clone.close();
    ctx.drawImage(bitmap,1,0);
    return [error,frame.codedWidth,frame.timestamp,clone.format,layout[0].stride,[...target],[...ctx.getImageData(0,0,2,1).data]];
  });
  expect(result).toEqual(['InvalidStateError',0,-1,null,6,[77,77,77,4,5,6,255,77,77,77],[4,5,6,255,4,5,6,255]]);
},20000);

test('VideoFrame transfers atomically and preserves aliases and snapshots across a dedicated worker',async()=>{
  const result=await check(async()=>{
    const bytes=Uint8Array.of(15,25,35,255);
    const frame=new VideoFrame(bytes,{format:'RGBA',codedWidth:1,codedHeight:1,timestamp:99,transfer:[bytes.buffer]});
    let failure;
    try{structuredClone([frame,()=>{}],{transfer:[frame]});}catch(e){failure=e.name;}
    const copied=structuredClone([frame,frame]);
    const worker=new Worker(URL.createObjectURL(new Blob([`
      onmessage=e=>{
        const [a,b]=e.data;
        const info=[a instanceof VideoFrame,a===b,a.visibleRect.width,a.timestamp];
        postMessage([a,info],[a]);
      };
    `],{type:'text/javascript'})));
    const answer=new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message));});
    worker.postMessage([frame,frame],[frame]);
    const [moved,info]=await answer;
    worker.terminate();
    const out=new Uint8Array(4);await moved.copyTo(out);
    return [failure,bytes.byteLength,copied[0]===copied[1],copied[0].codedWidth,frame.codedWidth,info,moved instanceof VideoFrame,[...out]];
  });
  expect(result).toEqual(['DataCloneError',0,true,1,0,[true,true,1,99],true,[15,25,35,255]]);
},20000);

test('WebGL1 accepts a single indexed fragment output and rejects mixing the two output forms',async()=>{
  expect(await check(()=>{
    const gl=document.createElement('canvas').getContext('webgl');
    return ['gl_FragData [ 0 ] = vec4(1.);','gl_FragData[1]=vec4(1.);',
      'gl_FragData[0]=vec4(0.);gl_FragColor=vec4(1.);'].map(body=>{
      const shader=gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(shader,'precision mediump float; void main(){'+body+'}');
      gl.compileShader(shader);return gl.getShaderParameter(shader,gl.COMPILE_STATUS);
    });
  })).toEqual([true,false,false]);
},20000);
