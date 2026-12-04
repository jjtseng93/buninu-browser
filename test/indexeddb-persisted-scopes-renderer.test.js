import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RendererHost} from '../lib/renderer/host.js';
import {supportsSafeWAL} from '../lib/indexeddb/sqlite-reader-pool.js';
import {scopeScenario,scopeExpected} from './fixtures/indexeddb-memory-scopes.js';
const runtime=new Database(':memory:');
const supported=supportsSafeWAL(runtime.query('SELECT sqlite_version() AS version').get().version);runtime.close();
// Old system SQLite remains on the existing FIFO fallback; it must not fail
// ordinary persistence, but cannot promise these concurrent request cycles.
for(const worker of [false,true])test.skipIf(!supported)(`persisted IndexedDB readers and disjoint scopes progress through ${worker?'Worker':'Window'} events`,async()=>{
 const directory=mkdtempSync(join(tmpdir(),'idb-disk-renderer-')),host=new RendererHost({timeout:15000,indexedDBDirectory:directory});
 try{
  await host.call('loadDocument',{url:'https://idb-disk-scopes.test/',source:'<!doctype html>'});
  const script=scopeScenario+'.then(postMessage,error=>postMessage({error:error.name,message:error.message}))';
  const source=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data);};w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};})`:scopeScenario;
  expect(await host.call('evaluate',source)).toEqual(scopeExpected);
 }finally{await host.close();rmSync(directory,{recursive:true,force:true});}
},20000);
