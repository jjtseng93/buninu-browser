import {RendererHost} from '../../lib/renderer/host.js';
export const exercise=`function exercise(){
 const carrier=new MessageChannel(),moving=new MessageChannel(),buffer=new Uint8Array([1,2,3,4]).buffer;let reads=0,error;
 try{carrier.port1.postMessage({get value(){reads++;carrier.port1.postMessage('inner',[moving.port1]);return 1;}},[buffer,moving.port1]);}catch(caught){error=caught.name;}
 const result={error,reads,bytes:buffer.byteLength,contents:buffer.byteLength?[...new Uint8Array(buffer)]:null};
 carrier.port1.close();carrier.port2.close();moving.port1.close();moving.port2.close();return result;
}`;
export async function runPages(){
 const host=new RendererHost({timeout:15000,fetch:async()=>new Response(exercise+';postMessage(exercise());',{headers:{'content-type':'text/javascript'}})});
 try{
  await host.call('loadDocument',{url:'https://port-atomic.test/',source:'<!doctype html><body></body>'});
  const window=await host.call('evaluate',`(()=>{${exercise};return exercise();})()`);
  const worker=await host.call('evaluate',`new Promise((resolve,reject)=>{const worker=new Worker('/worker.js'),timer=setTimeout(()=>{worker.terminate();reject(Error('worker result absent'));},5000);worker.onmessage=e=>{clearTimeout(timer);worker.terminate();resolve(e.data);};worker.onerror=e=>{clearTimeout(timer);worker.terminate();reject(Error(e.message));};})`);
  return {window,worker};
 }finally{await host.close();}
}
