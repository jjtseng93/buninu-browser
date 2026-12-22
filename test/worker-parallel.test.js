import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function isolated(code,network){
  const host=new RendererHost({network,timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://threads.test/',source:'<!doctype html><body>',isolation:{isolated:true,embedder:'require-corp'}});
    return await host.call('evaluate',`(async()=>{
      function worker(source,type='classic'){
        const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        const w=new Worker(url,{type});
        URL.revokeObjectURL(url);
        return w;
      }
      ${code}
    })()`);
  }finally{await host.close()}
}

test('a blocked worker can be notified by a second agent using shared Wasm memory',async()=>{
  const result=await isolated(`
    const memory=new WebAssembly.Memory({initial:1,maximum:1,shared:true});
    const a=worker('onmessage=e=>{const v=new Int32Array(e.data.buffer);postMessage(["ready",crossOriginIsolated,typeof Bun,typeof process]);const r=Atomics.wait(v,0,0,5000);postMessage([r,v[1]])}');
    const b=worker('onmessage=e=>{const v=new Int32Array(e.data.buffer);v[1]=42;function wake(){if(Atomics.notify(v,0))postMessage(1);else setTimeout(wake,1)}wake()}','module');
    return new Promise(resolve=>{
      const log=[];
      const finish=x=>{a.terminate();b.terminate();resolve(x)};
      a.onerror=b.onerror=e=>finish('error '+e.message);
      a.onmessage=e=>{log.push(e.data);if(e.data[0]==='ready')b.postMessage(memory);else if(log.length===3)finish(log)};
      b.onmessage=e=>{log.push(e.data);if(log.length===3)finish(log)};
      a.postMessage(memory);
      setTimeout(()=>finish(['timeout',log]),3600);
    })
  `);
  expect(result[0]).toEqual(['ready',true,'undefined','undefined']);
  expect(result).toContainEqual(['ok',42]);
  expect(result).toContain(1);
},25000);

test('a nested worker can start and wake a blocked parent',async()=>{
  const child=`onmessage=e=>{
    const v=new Int32Array(e.data);
    Atomics.store(v,0,37);
    Atomics.notify(v,0);
  }`;
  const parent=`onmessage=e=>{
    const url=URL.createObjectURL(new Blob([${JSON.stringify(child)}],{type:"text/javascript"}));
    const worker=new Worker(url);
    URL.revokeObjectURL(url);
    const v=new Int32Array(e.data);
    worker.postMessage(e.data);
    const status=Atomics.wait(v,0,0,3000);
    postMessage([status,Atomics.load(v,0)]);
  }`;
  const [status,value]=await isolated(`
    const w=worker(${JSON.stringify(parent)});
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.postMessage(new SharedArrayBuffer(4));
    })
  `);
  expect(['ok','not-equal']).toContain(status);
  expect(value).toBe(37);
},25000);

test('isolated workers use the document network and storage and receive transferred ports',async()=>{
  const source=`onmessage=async e=>{
    const port=e.ports[0];
    try{
      const text=await (await fetch('/ping')).text();
      const request=indexedDB.open('parallel');
      request.onerror=()=>port.postMessage(request.error.name);
      request.onsuccess=()=>{
        request.result.close();
        port.postMessage([text,e.data===port,navigator.hardwareConcurrency]);
      };
    }catch(error){port.postMessage(String(error))}
  }`;
  const network=new NetworkService({fetch:async url=>new Response(
    new URL(url).pathname==='/worker.js'?source:'pong',
    {headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp'}}
  )});
  const result=await isolated(`
    const w=new Worker('/worker.js');
    const {port1,port2}=new MessageChannel();
    const reply=await new Promise(resolve=>{
      w.onerror=e=>resolve(e.message);
      port1.onmessage=e=>resolve(e.data);
      w.postMessage(port2,[port2]);
    });
    w.terminate();
    return [reply,(await indexedDB.databases()).some(db=>db.name==='parallel'),navigator.hardwareConcurrency];
  `,network);
  expect(result).toEqual([['pong',true,result[2]],true,result[2]]);
},25000);

test('self.close drains messages through the end of the current worker task',async()=>{
  const result=await isolated(`
    const w=worker("onmessage=()=>{postMessage(1);close();postMessage(2);Promise.resolve().then(()=>postMessage(3))}");
    return new Promise(resolve=>{
      const log=[];
      w.onmessage=e=>{log.push(e.data);if(log.length===3)resolve(log)};
      w.postMessage(null);
      setTimeout(()=>resolve(log),3000);
    });
  `);
  expect(result).toEqual([1,2,3]);
},25000);
