import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function execute(probe){
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://pixels.test/',source:'<!doctype html>'});
    let result=await host.call('evaluate','globalThis.pending=('+probe+')()');
    if(result===undefined)result=await host.call('evaluate','pending');
    return result;
  }finally{host.close();}
}

test('ImageData cloning snapshots pixels and preserves graph aliases, even across workers',async()=>{
  const result=await execute(async()=>{
    const pixels=new ImageData(1,1,{colorSpace:'display-p3'});
    pixels.data.set([2,3,5,255]);
    Object.defineProperty(pixels,'trap',{enumerable:true,get(){throw new Error('read expando')}});
    const copy=structuredClone({pixels,get later(){pixels.data[0]=42;return new Map([[pixels,pixels]])}});
    const url=URL.createObjectURL(new Blob([`
      onmessage=e=>{
        const {pixels,later}=e.data;
        const own=pixels instanceof ImageData&&pixels.data instanceof Uint8ClampedArray&&pixels.data.buffer instanceof ArrayBuffer;
        pixels.data[1]=9;
        postMessage([own,later.get(pixels)===pixels,pixels]);
      };
    `],{type:'text/javascript'}));
    const worker=new Worker(url);
    try{
      const [local,alias,image]=await new Promise((resolve,reject)=>{
        worker.onmessage=e=>resolve(e.data);
        worker.onerror=e=>reject(new Error(e.message));
        worker.postMessage(copy);
      });
      return [local,alias,image instanceof ImageData,image.colorSpace,Array.from(image.data),copy.pixels.data[1],pixels.data[0]];
    }finally{worker.terminate();URL.revokeObjectURL(url);}
  });
  expect(result).toEqual([true,true,true,'display-p3',[2,9,5,255],3,42]);
},25000);

test('ImageBitmap copies retain their pixels and detach only after a successful transfer',async()=>{
  const result=await execute(async()=>{
    const source=new OffscreenCanvas(2,1),ctx=source.getContext('2d');
    ctx.fillStyle='#1280ff';ctx.fillRect(0,0,2,1);
    const bitmap=source.transferToImageBitmap();
    const copy=structuredClone(bitmap);
    const name=fn=>{try{fn()}catch(e){return e.name}};
    const failure=name(()=>structuredClone({bitmap,bad:()=>{}},{transfer:[bitmap]}));
    const before=bitmap.width;
    const next=structuredClone({bitmap,again:bitmap},{transfer:[bitmap]});
    const closed=name(()=>structuredClone(bitmap));
    const detached=name(()=>structuredClone(null,{transfer:[bitmap]}));
    ctx.drawImage(next.bitmap,0,0);
    next.bitmap.close();
    return [failure,before,bitmap.width,closed,detached,next.again===next.bitmap,copy.width,
      ...ctx.getImageData(1,0,1,1).data];
  });
  expect(result).toEqual(['DataCloneError',2,0,'DataCloneError','DataCloneError',true,2,18,128,255,255]);
},25000);

test('ImageBitmap snapshots preserve Display P3 and half-float pixels until readback',async()=>{
  const result=await execute(async()=>{
    const canvas=new OffscreenCanvas(1,1);
    const paint=canvas.getContext('2d',{colorSpace:'display-p3',colorType:'float16'});
    paint.fillStyle='color(display-p3 1 0 0)';
    paint.fillRect(0,0,1,1);
    const source=canvas.transferToImageBitmap(),bitmap=structuredClone(source);
    paint.drawImage(bitmap,0,0);
    return [...paint.getImageData(0,0,1,1,{colorSpace:'display-p3'}).data];
  });
  expect(result).toEqual([255,0,0,255]);
},25000);
