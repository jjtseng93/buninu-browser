import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {scopeScenario,scopeExpected} from './fixtures/indexeddb-memory-scopes.js';
for(const worker of [false,true])test(`memory IndexedDB readers and disjoint scopes make progress through ${worker?'Worker':'Window'} request events`,async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://idb-scopes.test/',source:'<!doctype html>'});
  const script=scopeScenario+'.then(postMessage,error=>postMessage({error:error.name,message:error.message}))';
  const source=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data);};w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};})`:scopeScenario;
  expect(await host.call('evaluate',source)).toEqual(scopeExpected);
 }finally{await host.close();}
},20000);
