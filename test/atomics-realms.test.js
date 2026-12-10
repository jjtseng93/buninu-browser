import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {atomicsCases} from './fixtures/atomics-cases.js';
import expected from './fixtures/atomics-results.json' with {type:'json'};

test('Atomics matches Chromium Window waiting, conversions, descriptors and result realms',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://atomics.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${atomicsCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('Atomics namespaces are independent and do not disable synchronous waiting in workers',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://atomics.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
      frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
      const other=frame.contentWindow,load=Atomics.load;
      Atomics.load=()=>7;Atomics.marker=8;
      const independent=[other.Atomics.load(new Int32Array(1),0),other.Atomics.marker===undefined];
      const source="const buffer=new WebAssembly.Memory({initial:1,maximum:1,shared:true}).buffer;postMessage(Atomics.wait(new Int32Array(buffer),0,0,0));";
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url);
      try {return [...independent,await new Promise((resolve,reject)=>{worker.onmessage=event=>resolve(event.data);worker.onerror=reject})];}
      finally {worker.terminate();URL.revokeObjectURL(url);Atomics.load=load;delete Atomics.marker;}
    })()`)).toEqual([0,true,'timed-out']);
  } finally {host.close();}
},20000);
