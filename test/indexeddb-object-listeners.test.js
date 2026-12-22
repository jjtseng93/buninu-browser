import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const scenario=`new Promise(resolve=>{
  const dbRequest=indexedDB.open('object-listener');
  dbRequest.onupgradeneeded=()=>dbRequest.result.createObjectStore('store');
  dbRequest.onsuccess=()=>{
    const results=[];
    function next(){
      if(results.length===3){dbRequest.result.close();resolve(results);return}
      const tx=dbRequest.result.transaction('store'),request=tx.objectStore('store').get(1);
      const item=results.length,listener={handleEvent:null};
      request.addEventListener('success',listener);
      if(item===0)Object.defineProperty(listener,'handleEvent',{get(){throw null}});
      if(item===2)listener.handleEvent=function(e){
        if(this!==listener || e.target!==request)throw Error('bad receiver');
      };
      let called=false;
      request.addEventListener('success',()=>{called=true});
      tx.onabort=tx.oncomplete=e=>{results.push([e.type,tx.error && tx.error.name,called]);next()};
    }
    next();
  };
})`;
for(const kind of ['Window','Worker'])test('IndexedDB observes throwing handleEvent accessors and non-callable methods in '+kind,async()=>{
  const host=new RendererHost({timeout:20000,fetch:async()=>new Response('onerror=()=>true;'+scenario+'.then(postMessage)',{
    headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://db.test/',source:'<body>'});
    const value=await host.call('evaluate',kind==='Window'?'onerror=()=>true;'+scenario:`new Promise(resolve=>{
      const w=new Worker('/test.js'); w.onmessage=e=>resolve(e.data);
    })`);
    expect(value).toEqual([['abort','AbortError',true],['abort','AbortError',true],['complete',null,true]]);
  }finally{host.close()}
},30000);
