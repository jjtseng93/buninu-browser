import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://roundrect.test/',source:'<canvas width=32 height=32></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('roundRect arity, BigInt, iterator and radius errors use the captured page intrinsics',async()=>{
 expect(await page(`(()=>{
  const x=document.querySelector('canvas').getContext('2d'),p=new Path2D(),T=TypeError,R=RangeError;
  const correct=(fn,C)=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===C.prototype;}};
  window.TypeError=function(){throw Error('author TypeError')};window.RangeError=function(){throw Error('author RangeError')};
  return [correct(()=>x.roundRect(0,0,10),T),correct(()=>x.roundRect(0,0,10,10,1n),T),
   correct(()=>x.roundRect(0,0,10,10,{[Symbol.iterator](){return 1;}}),T),correct(()=>x.roundRect(0,0,10,10,-1),R),
   correct(()=>p.roundRect(0,0,10,10,-1),R),correct(()=>CanvasRenderingContext2D.prototype.roundRect.call({},0,0,10,10),T),
   CanvasRenderingContext2D.prototype.roundRect.length];
 })()`)).toEqual([true,true,true,true,true,true,4]);
},30000);

test('page roundRect uses the new canvas context after a radius getter resizes the bitmap',async()=>{
 expect(await page(`(()=>{
  const canvas=document.querySelector('canvas'),x=canvas.getContext('2d'),order=[];x.rect(20,20,4,4);
  const radii={get w(){order.push('w');return 1;},get x(){order.push('x');canvas.width=32;x.translate(10,0);return 0;},get y(){order.push('y');return 0;},get z(){order.push('z');return 0;}};
  let error=null;try{x.roundRect(2,2,8,8,radii);}catch(e){error=e.name;}
  return [error,x.isPointInPath(13,3),x.isPointInPath(21,21),order];
 })()`)).toEqual([null,true,false,['w','x','y','z']]);
},30000);

test('worker roundRect shares conversion and preserves Path2D worker error realm',async()=>{
 expect(await page(`new Promise(resolve=>{
  const code="const x=new OffscreenCanvas(32,32).getContext('2d'),p=new Path2D();x.roundRect(2,2,12,12,[undefined]);p.roundRect(2,2,12,12,[undefined]);let own=false;try{p.roundRect(0,0,10,10,[1n])}catch(e){own=Object.getPrototypeOf(e)===TypeError.prototype}postMessage([x.isPointInPath(3,3),x.isPointInPath(p,3,3),own]);";
  const worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));worker.onmessage=e=>{resolve(e.data);worker.terminate();};worker.onerror=e=>{resolve(e.message);worker.terminate();};
 })`)).toEqual([true,true,true]);
},30000);
