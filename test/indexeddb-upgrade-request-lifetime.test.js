import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {exerciseUpgradeRequestLifetime,expectedUpgradeRequestLifetime} from './fixtures/indexeddb-upgrade-request-lifetime.js';

for(const worker of [false,true])for(const mode of ['commit','user-abort','backend-abort'])
test(`IndexedDB open request detaches completed upgrade before next task: ${mode} ${worker?'Worker':'Window'}`,async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://idb-upgrade-request.test/',source:'<!doctype html><body>'});
    const source=`(${exerciseUpgradeRequestLifetime.toString()})(${JSON.stringify(mode)})`;
    const script=source+'.then(postMessage,error=>postMessage({unexpectedError:error.name,message:error.message}))';
    const code=worker?`new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const worker=new Worker(url);
      const cleanup=()=>{worker.terminate();URL.revokeObjectURL(url);};
      worker.onmessage=event=>{cleanup();resolve(event.data);};
      worker.onerror=event=>{cleanup();reject(new Error(event.message));};
    })`:source;
    expect(await host.call('evaluate',code)).toEqual(expectedUpgradeRequestLifetime(mode));
  }finally{await host.close();}
},25000);
