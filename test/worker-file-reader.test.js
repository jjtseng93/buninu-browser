import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
for(const kind of ['Worker','SharedWorker'])test(kind+' reads a stored blob through FileReader in the worker realm',async()=>{
  const code=`
    function read(port) {
      const request=indexedDB.open('worker-files',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('s').put({blob:new Blob(['測試'])},1);
      request.onsuccess=()=>{
        const db=request.result,get=db.transaction('s').objectStore('s').get(1);
        get.onsuccess=()=>{
          db.close();
          const reader=new FileReader(),seen=[];
          reader.onloadstart=e=>seen.push(e instanceof ProgressEvent,reader.readyState);
          reader.onloadend=e=>port.postMessage([...seen,e.loaded,reader.result,reader.readyState]);
          reader.readAsText(get.result.blob);
          try{reader.readAsText(get.result.blob)}catch(e){seen.push(e.constructor===DOMException,e.name)}
        };
      };
    }
    if('SharedWorkerGlobalScope' in self)onconnect=e=>read(e.source);else read(self);
  `;
  const host=new RendererHost({timeout:25000,fetch:async()=>new Response(code,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://test-db.test/page',source:'<body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const w=new ${kind}('/reader.js');
      (w.port??w).onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message);
    })`)).toEqual([true,'InvalidStateError',true,1,6,'測試',2]);
  }finally{host.close()}
},30000);
