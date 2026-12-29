import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {isolationCases} from './fixtures/global-isolation-cases.js';
import expected from './fixtures/global-isolation-results.json' with {type:'json'};

test('crossOriginIsolated matches Chromium global descriptors, receivers, frames and workers',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://isolation.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${isolationCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('host mode exposes the readonly capability after each navigation',async()=>{
  const host=new RendererHost({args:['--dangerously-allow-host-js']});
  try {
    for(const url of ['https://isolation.test/one','http://isolation.test/two']){
      await host.call('loadDocument',{url,source:'<!doctype html>'});
      expect(await host.call('evaluate',`(()=>{
        const d=Object.getOwnPropertyDescriptor(globalThis,'crossOriginIsolated');
        return [crossOriginIsolated,typeof d.get,typeof d.set,d.enumerable,d.configurable,
          Reflect.set(globalThis,'crossOriginIsolated',true),crossOriginIsolated];
      })()`)).toEqual([false,'function','undefined',true,true,false,false]);
    }
  } finally {host.close();}
},20000);

test('embedder policy reflection follows the policy container independently of shared memory',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://isolation.test/',source:'<!doctype html>',
      isolation:{isolated:false,embedder:'credentialless'}});
    const result=await host.call('evaluate',`(async()=>{
      const d=Object.getOwnPropertyDescriptor(window,'crossOriginEmbedderPolicy');
      let error;
      try{d.get.call({})}catch(e){error=e.name}
      const frame=document.body.appendChild(document.createElement('iframe'));
      const inherited=d.get.call(frame.contentWindow);
      const workerURL=URL.createObjectURL(new Blob(['postMessage([crossOriginEmbedderPolicy,crossOriginIsolated])'],{type:'text/javascript'}));
      try{
        const worker=new Worker(workerURL);
        const state=await new Promise((resolve,reject)=>{
          worker.onmessage=e=>resolve(e.data);
          worker.onerror=e=>reject(new Error(e.message));
        });
        worker.terminate();
        return [crossOriginEmbedderPolicy,crossOriginIsolated,d.enumerable,d.configurable,
          Reflect.set(window,'crossOriginEmbedderPolicy','unsafe-none'),error,inherited,state];
      }finally{URL.revokeObjectURL(workerURL)}
    })()`);
    expect(result).toEqual(['credentialless',false,true,true,false,'TypeError','credentialless',['credentialless',false]]);
    await host.call('loadDocument',{url:'https://isolation.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','crossOriginEmbedderPolicy')).toBe('unsafe-none');
  } finally {host.close();}
},20000);
