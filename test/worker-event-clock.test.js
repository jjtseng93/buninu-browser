import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

for(const type of ['classic','module'])test(`${type} Worker events share its private coarsened performance clock`,async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://worker-clock.test/',source:'<!doctype html>'});
  await Bun.sleep(30);
  const result=await host.call('evaluate',`new Promise(resolve=>{
   const source=\`onmessage=e=>{
    const before=performance.now(),stamp=new Event('test').timeStamp,after=performance.now();
    const now=performance.now.bind(performance),origin=performance.timeOrigin;
    performance.now=()=>-1;Object.defineProperty(performance,'timeOrigin',{value:0});
    const later=new MessageEvent('message').timeStamp;
    postMessage({before,stamp,after,later,message:e.timeStamp,end:now(),origin});
   }\`;
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type:${JSON.stringify(type)}});
   const parent=performance.timeOrigin;
   worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve({...e.data,parent});};worker.postMessage(1);
  })`);
  expect(result.origin).toBeGreaterThan(result.parent);
  expect(result.message).toBeGreaterThanOrEqual(0);expect(result.message).toBeLessThanOrEqual(result.before);
  expect(result.stamp).toBeGreaterThanOrEqual(result.before);expect(result.stamp).toBeLessThanOrEqual(result.after);
  expect(result.later).toBeGreaterThanOrEqual(result.after);expect(result.later).toBeLessThanOrEqual(result.end);
  for(const value of [result.before,result.stamp,result.after,result.later,result.message,result.end])
   expect(Math.abs(value*10-Math.round(value*10))).toBeLessThan(1e-7);
 }finally{host.close();}
},15000);
