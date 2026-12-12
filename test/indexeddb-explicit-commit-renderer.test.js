import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {scenario,expectedResults} from './fixtures/indexeddb-explicit-commit.js';
for(const worker of [false,true])test(`IndexedDB explicit commit distinguishes listener errors from backend failures in ${worker?'Worker':'Window'}`,async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://idb-explicit-commit.test/',source:'<!doctype html>'});
  const script=scenario+'.then(postMessage,error=>postMessage({error:error.name,message:error.message}))';
  const source=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data);};w.onerror=e=>{if(e.message==='Uncaught Error: intentional success listener'||e.message==='Uncaught Error: intentional error listener'){e.preventDefault();return;}w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};})`:scenario;
  const out=await host.call('evaluate',source);expect(out.results).toEqual(expectedResults);expect(out.throws).toBe(4);
 }finally{await host.close();}
},25000);
