import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://image-data.test/',source:'<!doctype html><iframe></iframe><canvas width=2 height=1></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('ImageData cross-Window accessors and bitmap sources use private shared brands',async()=>{
 expect(await page(`(async()=>{
  const other=document.querySelector('iframe').contentWindow;
  const data=new other.ImageData(new other.Uint8ClampedArray([255,0,0,255,0,255,0,255]),2);
  const get=Object.getOwnPropertyDescriptor(ImageData.prototype,'width').get;
  const width=get.call(data),bitmap=await createImageBitmap(data),x=document.querySelector('canvas').getContext('2d');
  x.drawImage(bitmap,0,0);bitmap.close();const result=[width,data instanceof other.ImageData,Array.from(x.getImageData(0,0,2,1).data)];
  return result;
 })()`)).toEqual([2,true,[255,0,0,255,0,255,0,255]]);
},25000);

test('ImageData ignores shadowed buffer slots and rejects spoofed typed arrays in the page realm',async()=>{
 expect(await page(`(()=>{
  const input=new Uint8ClampedArray(8);let reads=0;
  for(const key of ['length','buffer',Symbol.toStringTag])Object.defineProperty(input,key,{get(){reads++;throw 'author getter';}});
  const image=new ImageData(input,2),fake=new Uint8Array(4);Object.defineProperty(fake,Symbol.toStringTag,{value:'Uint8ClampedArray'});
  const bad=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===TypeError.prototype;}};
  return {size:[image.width,image.height],same:image.data===input,reads,errors:[bad(()=>new ImageData(fake,1,1,{})),bad(()=>new ImageData(1n,1)),bad(()=>new ImageData(1,1,{colorSpace:Symbol()}))]};
 })()`)).toEqual({size:[2,1],same:true,reads:0,errors:[true,true,true]});
},25000);

test('ImageData keeps captured page intrinsics after author global replacements',async()=>{
 expect(await page(`(()=>{
  const T=TypeError,A=Uint8ClampedArray;
  globalThis.TypeError=globalThis.Uint8ClampedArray=function(){throw 'author constructor';};
  let error=false;try{new ImageData(1n,1);}catch(e){error=Object.getPrototypeOf(e)===T.prototype;}
  const image=new ImageData(2,3);return [error,image.width,image.height,image.data instanceof A,image.data.length];
 })()`)).toEqual([true,2,3,true,24]);
},25000);

test('ImageData numeric overload fallback matches the argument count',async()=>{
 expect(await page(`(()=>{
  let conversions=0;const w={valueOf(){conversions++;return 2;}};
  const image=new ImageData(w,1),errors=[];
  for(const make of [()=>new ImageData({},1),()=>new ImageData(new Uint8Array(8),1),()=>new ImageData(0x80000000,1),()=>new ImageData(w,1,undefined,{})]){
   try{make();errors.push('none');}catch(e){errors.push(e.name);}
  }
  return [image.width,image.height,conversions,errors];
 })()`)).toEqual([2,1,1,['IndexSizeError','IndexSizeError','IndexSizeError','TypeError']]);
},25000);

test('Canvas image overloads truncate coordinates, use the original slots and preserve caller errors',async()=>{
 expect(await page(`(()=>{
  const ctx=document.querySelector('canvas').getContext('2d');
  const source=ctx.createImageData(-2.99,1.1), pixels=source.data;
  pixels.set([25,50,75,255]);
  for(const [o,keys] of [[source,['width','height','data']],[pixels,['buffer','byteLength','byteOffset','length']]])
   for(const key of keys)Object.defineProperty(o,key,{get(){throw Error('author getter');}});
  const blank=ctx.createImageData(source);
  ctx.putImageData(source,-0.9,0);
  const read=ctx.getImageData(2.4,1,-2.1,-1);
  const bad=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===TypeError.prototype;}};
  const token={}, catches=[];
  try{ctx.getImageData({valueOf(){throw token;}},0,1,1);}catch(e){catches.push(e===token);}
  return [[blank.width,blank.height,blank.data[3],blank instanceof ImageData,blank.data instanceof Uint8ClampedArray],
   [read.data instanceof Uint8ClampedArray,...read.data],catches,
   [bad(()=>ctx.createImageData({width:1,height:1})),bad(()=>ctx.createImageData(NaN,1)),
    bad(()=>ctx.getImageData(2147483648,0,1,1)),bad(()=>ctx.putImageData(source,0,0,0,0,1,Infinity)),
    bad(()=>ctx.putImageData({},0,0)),bad(()=>ctx.putImageData(source,1n,0))]];
 })()`)).toEqual([[2,1,0,true,true],[true,25,50,75,255,0,0,0,0],[true],Array(6).fill(true)]);
},25000);
