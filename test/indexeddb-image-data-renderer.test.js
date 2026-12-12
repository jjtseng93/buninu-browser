import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
const source=`(async()=>{
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const Image=ImageData,Pixel=Uint8ClampedArray,pixels=new Pixel([10,20,30,255]),image=new Image(pixels,1,1,{colorSpace:'display-p3'});
 let reads=0;Object.defineProperty(image,'data',{enumerable:true,get(){reads++;throw 'author getter';}});image.fn=()=>{};
 const open=indexedDB.open('images-'+crypto.randomUUID());open.onupgradeneeded=()=>open.result.createObjectStore('s');const db=await request(open);
 const tx=db.transaction('s','readwrite'),s=tx.objectStore('s');const value={image,again:image,pixels,map:new Map([[image,17]]),error:new Error('cause',{cause:image})};
 s.put(value,1);pixels[0]=99;
 const dead=new Image(1,1),buffer=dead.data.buffer,channel=new MessageChannel();channel.port1.postMessage(buffer,[buffer]);channel.port1.close();channel.port2.close();
 let detached;try{s.put(dead,2);detached='accepted';}catch(e){detached=e.name;}
 await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 globalThis.ImageData=globalThis.Uint8ClampedArray=function(){throw 'changed constructor';};
 const out=await request(db.transaction('s').objectStore('s').get(1));db.close();
 const canvas=new OffscreenCanvas(1,1),ctx=canvas.getContext('2d');
 return {reads,detached,brands:[out.image instanceof Image,out.image.data instanceof Pixel,out.image.data.buffer instanceof ArrayBuffer,ctx.getImageData(0,0,1,1) instanceof Image],
  size:[out.image.width,out.image.height,out.image.colorSpace],pixels:Array.from(out.image.data),outside:Array.from(out.pixels),
  aliases:[out.image===out.again,out.map.get(out.image)===17,out.error.cause===out.image,out.image.data!==out.pixels,out.image.data.buffer!==out.pixels.buffer]};
})()`;
for(const worker of [false,true])test(`IndexedDB restores independent ImageData pixels and brands in ${worker?'Worker':'Window'}`,async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://idb-image.test/',source:'<!doctype html>'});
  const code=worker?`new Promise(resolve=>{const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source+'.then(postMessage,e=>postMessage({error:e.name,message:e.message}))')}])));w.onmessage=e=>{resolve(e.data);w.terminate();};w.onerror=e=>{resolve({error:e.message});w.terminate();};})`:source;
  expect(await host.call('evaluate',code)).toEqual({reads:0,detached:'DataCloneError',brands:[true,true,true,true],size:[1,1,'display-p3'],pixels:[10,20,30,255],outside:[10,20,30,255],aliases:Array(5).fill(true)});
 }finally{await host.close();}
},25000);

test('IndexedDB accepts a foreign ImageData brand and restores the receiving Window interface',async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://idb-image.test/',source:'<!doctype html><iframe></iframe>'});
  expect(await host.call('evaluate',`(async()=>{
   const f=document.querySelector('iframe').contentWindow,image=new f.ImageData(new f.Uint8ClampedArray([1,2,3,4]),1);Object.setPrototypeOf(image,null);
   const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const open=indexedDB.open('foreign-'+crypto.randomUUID());open.onupgradeneeded=()=>open.result.createObjectStore('s').put(image,1);
   const db=await request(open),out=await request(db.transaction('s').objectStore('s').get(1));db.close();
   return [out instanceof ImageData,out instanceof f.ImageData,out.data instanceof Uint8ClampedArray,Array.from(out.data)];
  })()`)).toEqual([true,false,true,[1,2,3,4]]);
 }finally{await host.close();}
},25000);
