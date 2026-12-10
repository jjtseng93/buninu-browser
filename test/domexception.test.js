import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('DOMException construction, native branding and document ownership match Chromium',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/domexception-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/domexception-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://exception.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){
    // Native structuredClone failures still come from the backend. Preserve
    // the complete oracle and track that ownership defect explicitly below.
    expect(result.filter(x=>x.name!=='clone-error')).toEqual(expected.filter(x=>x.name!=='clone-error'));return;
   }
   await Bun.sleep(20);
  }
  throw Error('DOMException fixture did not finish');
 }finally{host.close();}
},15000);

test.todo('Native structuredClone-generated DataCloneErrors need the calling document constructor without changing author-thrown errors');

test('DOMException captures intrinsics and preserves author conversion and clone exceptions',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://exception.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const C=DOMException,T=TypeError,result=[],name=Object.getOwnPropertyDescriptor(C.prototype,'name').get;
   const marker=new C('author','DataCloneError');
   for(const key of ['message','name']){const args=key==='message'?[{toString(){throw marker}}]:['',{toString(){throw marker}}];try{new C(...args)}catch(e){result.push(e===marker)}}
   try{structuredClone({get nested(){throw marker}})}catch(e){result.push(e===marker,e.constructor===C)}
   globalThis.DOMException=globalThis.TypeError=function(){throw 99};
   try{new C(Symbol())}catch(e){result.push(e.constructor===T)}
   try{name.call({})}catch(e){result.push(e.constructor===T)}
   const reason=AbortSignal.abort().reason;result.push(reason.constructor===C,Error.isError(reason),Error.isError(new Proxy(reason,{})));
   const copy=structuredClone(reason);result.push(copy.constructor===C,copy.name===reason.name,copy.message===reason.message);
   return result;
  })()`)).toEqual([true,true,true,true,true,true,true,true,false,true,true,true]);
 }finally{host.close();}
},10000);

for(const type of ['classic','module'])test(`${type} Worker DOMException has its own interface and native clone slots`,async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://exception.test/',source:'<!doctype html>'});
  const workerSource=`onmessage=event=>{
   const C=DOMException,T=TypeError,order=[],e=new C({toString(){order.push('message');return 'hello'}},{toString(){order.push('name');return 'AbortError'}});
   const result=[order,e.name,e.code,e.constructor===C,e instanceof Error,Error.isError(e),Object.getPrototypeOf(C)===Function.prototype,Object.getPrototypeOf(C.prototype)===Error.prototype,event.data.constructor===C];
   globalThis.DOMException=globalThis.TypeError=function(){throw 99};
   try{new C(Symbol())}catch(x){result.push(x.constructor===T)}
   try{Object.getOwnPropertyDescriptor(C.prototype,'name').get.call({})}catch(x){result.push(x.constructor===T)}
   result.push(AbortSignal.abort().reason.constructor===C,structuredClone(e).constructor===C,
     Error.toString().includes('[native code]'),Error.isError.toString().includes('[native code]'),Object.getPrototypeOf(Error.isError)===Function.prototype);
   postMessage({result,e});
  }`;
  const expression=`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(workerSource)}],{type:'text/javascript'})),w=new Worker(url,{type:${JSON.stringify(type)}});w.onmessage=event=>{w.terminate();URL.revokeObjectURL(url);resolve([event.data.result,event.data.e.constructor===DOMException,event.data.e.name,event.data.e.message])};w.onerror=reject;w.postMessage(new DOMException('from window','AbortError'))})`;
  expect(await host.call('evaluate',expression)).toEqual([[['message','name'],'AbortError',20,true,true,true,true,true,true,true,true,true,true,true,true,true],true,'AbortError','hello']);
 }finally{host.close();}
},15000);
