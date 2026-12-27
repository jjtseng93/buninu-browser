import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {origin,workerSource,blankPage,srcdocPage} from './fixtures/worker-inherited-origin.js';
async function withPage(run){
 const requests=[];
 const host=new RendererHost({timeout:15000,fetch:async url=>{
  url=String(url);requests.push(url);const target=new URL(url);
  if(target.pathname==='/redirect.js')return new Response(null,{status:302,headers:{location:origin+'/worker.js'}});
  if(target.pathname==='/cross-redirect.js')return new Response(null,{status:302,headers:{location:'https://other-origin.test/worker.js'}});
  return new Response(workerSource,{headers:{'content-type':'text/javascript'}});
 }});
 try{
  await host.call('loadDocument',{url:origin+'/page.html',contentType:'text/html',source:'<!doctype html><title>Inherited Worker origin</title>'});
  return await run(host,requests);
 }finally{await host.close();}
}
test('about:blank and srcdoc workers use their inherited origin including same-origin redirects',async()=>{
 await withPage(async host=>{
  for(const page of [blankPage,srcdocPage])for(const path of ['/worker.js','/redirect.js']){
   expect(await host.call('evaluate',page(origin+path))).toEqual({phase:'message',data:{href:origin+'/worker.js',documentType:'undefined'}});
  }
 });
},30000);
test('opaque srcdoc cannot fetch a worker from its parent HTTP origin',async()=>{
 await withPage(async(host,requests)=>{
  expect(await host.call('evaluate',srcdocPage(origin+'/worker.js',{sandbox:true}))).toEqual({phase:'constructor',name:'SecurityError'});
  expect(requests).toEqual([]);
 });
},20000);
test('inherited origins still reject cross-origin constructors and final script redirects',async()=>{
 await withPage(async(host,requests)=>{
  for(const page of [blankPage,srcdocPage]){
   const start=requests.length;
   expect(await host.call('evaluate',page('https://other-origin.test/worker.js'))).toEqual({phase:'constructor',name:'SecurityError'});
   expect(requests.length).toBe(start);
   const result=await host.call('evaluate',page(origin+'/cross-redirect.js'));
   expect(result.phase).toBe('error');expect(result.message).toContain('mode is same-origin');
   expect(requests.slice(start)).toEqual([origin+'/cross-redirect.js']);
  }
 });
},30000);
test('data workers retain opaque storage authority when constructed by inherited-origin frames',async()=>{
 const source=`let denied;try{indexedDB.open('must-not-open');denied='allowed';}catch(error){denied=error.name;}postMessage({denied,origin:location.origin});`;
 const url='data:text/javascript,'+encodeURIComponent(source);
 await withPage(async host=>{
  for(const page of [blankPage,srcdocPage])expect(await host.call('evaluate',page(url))).toEqual({phase:'message',data:{denied:'SecurityError',origin:'null'}});
 });
},30000);
