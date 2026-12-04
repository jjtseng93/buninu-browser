import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {identitySource,identityExpected,mutationSource,mutationExpected,rollbackSource,rollbackExpected,iframeSource,iframeExpected} from './fixtures/indexeddb-keypath.js';
async function page(source,worker=false){
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://idb-keypath.test/',source:'<!doctype html><body>'});
  const script=source+'.then(postMessage,error=>postMessage({error:error.name,message:error.message}))';
  const evaluation=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data);};w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};})`:source;
  return await host.call('evaluate',evaluation);
 }finally{await host.close();}
}
for(const worker of [false,true]){
 test(`IndexedDB keyPath arrays cache per wrapper and preserve receiver brands in ${worker?'Worker':'Window'}`,async()=>{
  expect(await page(identitySource,worker)).toEqual(identityExpected);
 },25000);
 test(`mutating public keyPath cannot change pending schema or written primary/index keys in ${worker?'Worker':'Window'}`,async()=>{
  expect(await page(mutationSource,worker)).toEqual(mutationExpected);
 },25000);
 test(`upgrade rollback preserves public keyPath identity and restores private metadata in ${worker?'Worker':'Window'}`,async()=>{
  expect(await page(rollbackSource,worker)).toEqual(rollbackExpected);
 },25000);
}
test('iframe keyPath arrays use captured realm intrinsics and keep getter reflection sandboxed',async()=>{
 expect(await page(iframeSource)).toEqual(iframeExpected);
},25000);
