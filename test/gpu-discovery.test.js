import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('WebGPU discovery matches Chromium binding, conversion and cross-realm behavior without an adapter',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/gpu-discovery-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/gpu-discovery-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://gpu-discovery.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('GPU discovery fixture did not finish');
 }finally{host.close();}
},15000);

test('GPU discovery reports no unsupported adapter or WGSL extension and completes on a task',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://gpu-discovery.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const order=[],gpu=navigator.gpu,features=gpu.wgslLanguageFeatures;
   const a=gpu.requestAdapter(),b=gpu.requestAdapter({forceFallbackAdapter:true});
   a.then(()=>order.push('adapter'));queueMicrotask(()=>order.push('microtask'));
   const [x,y]=await Promise.all([a,b]);
   return [a!==b,x===null,y===null,features.size,[...features],features.has('unrestricted_pointer_parameters'),order];
  })()`)).toEqual([true,true,true,0,[],false,['microtask','adapter']]);
 }finally{host.close();}
},10000);

for(const type of ['classic','module'])test(`${type} Worker GPU discovery uses captured intrinsics and rejects cloning`,async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://gpu-discovery.test/',source:'<!doctype html>'});
  const workerSource=`(async()=>{
   const gpu=navigator.gpu,Type=TypeError,PromiseType=Promise,result=[];
   result.push(gpu===navigator.gpu,Object.getPrototypeOf(gpu)===GPU.prototype,
     Object.getPrototypeOf(GPU.prototype.requestAdapter)===Function.prototype,gpu.wgslLanguageFeatures.size);
   const marker={};try{await gpu.requestAdapter({get featureLevel(){throw marker}})}catch(e){result.push(e===marker)}
   globalThis.TypeError=globalThis.Promise=function(){throw 33};
   const invalid=gpu.requestAdapter.call({});try{await invalid}catch(e){result.push(e.constructor===Type,Object.getPrototypeOf(invalid)===PromiseType.prototype)}
   try{structuredClone(gpu.wgslLanguageFeatures)}catch(e){result.push(e.name)}
   result.push(await gpu.requestAdapter(),gpu.getPreferredCanvasFormat());postMessage(result);
  })().catch(e=>postMessage({error:String(e)}))`;
  const expression=`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(workerSource)}],{type:'text/javascript'})),w=new Worker(url,{type:${JSON.stringify(type)}});w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data)};w.onerror=reject})`;
  expect(await host.call('evaluate',expression)).toEqual([true,true,true,0,true,true,true,'DataCloneError',null,'rgba8unorm']);
 }finally{host.close();}
},15000);

test('GPU discovery is absent from insecure Windows and their workers',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'http://gpu-discovery.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate','["gpu" in navigator,typeof GPU,typeof WGSLLanguageFeatures]')).toEqual([false,'undefined','undefined']);
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob(['postMessage(["gpu" in navigator,typeof GPU,typeof WGSLLanguageFeatures])'],{type:'text/javascript'})),w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data)};w.onerror=reject})`)).toEqual([false,'undefined','undefined']);
 }finally{host.close();}
},15000);
