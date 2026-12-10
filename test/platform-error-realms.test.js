import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('platform brand and constructor failures use the operation realm without replacing author exceptions',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/platform-error-realm-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/platform-error-realm-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://platform-errors.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('Platform error fixture did not finish');
 }finally{host.close();}
},15000);

for(const type of ['classic','module'])test(`${type} Worker platform failures use its captured TypeError`,async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://platform-errors.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
   const source=\`onmessage=async()=>{
    const C=TypeError,results=[];
    globalThis.TypeError=function(){throw 'author override'};
    const check=fn=>{try{fn();return false}catch(e){return Object.getPrototypeOf(e)===C.prototype&&e.constructor===C}};
    results.push(check(()=>new WorkerNavigator()),check(()=>new Crypto()),check(()=>new SubtleCrypto()),
     check(()=>Object.getOwnPropertyDescriptor(WorkerNavigator.prototype,'userAgent').get.call({})),
     check(()=>Object.getOwnPropertyDescriptor(Object.getPrototypeOf(performance),'timeOrigin').get.call({})));
    try{await SubtleCrypto.prototype.digest.call({},'SHA-256',new Uint8Array())}catch(e){results.push(Object.getPrototypeOf(e)===C.prototype&&e.constructor===C)}
    globalThis.TypeError=C;postMessage(results);
   }\`;
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type:${JSON.stringify(type)}});
   worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};
   worker.onerror=event=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(event.message))};
   worker.postMessage(null);
  })`)).toEqual([true,true,true,true,true,true]);
 }finally{host.close();}
},15000);
