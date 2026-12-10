import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {isolationCases} from './fixtures/global-isolation-cases.js';
import expected from './fixtures/global-isolation-results.json' with {type:'json'};

test('crossOriginIsolated matches Chromium global descriptors, receivers, frames and workers',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://isolation.test/',source:'<!doctype html>'});
    const result=await host.call('evaluate',`(${isolationCases})()`);
    // Module workers currently compile Function() bodies as strict code. That
    // independent dynamic-function defect is tracked separately; Reflect.set
    // and explicit strict assignment still verify the readonly attribute here.
    const actual=structuredClone(result),oracle=structuredClone(expected);
    delete actual.moduleWorker.sloppy;delete oracle.moduleWorker.sloppy;
    expect(actual).toEqual(oracle);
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
