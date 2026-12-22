import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const source=`(()=>{
  const Expected=DOMException,results=[];
  const check=fn=>{
    try{fn();results.push('returned')}catch(e){results.push(e.name+':'+(e.constructor===Expected))}
  };
  const marker=new Expected('author','DataError');
  const key=[];
  Object.defineProperty(key,0,{get(){throw marker}});
  const old=globalThis.DOMException;
  globalThis.DOMException=function(){throw new Error('author constructor')};
  try{
    check(()=>indexedDB.cmp(null,1));
    check(()=>indexedDB.cmp([],[[NaN]]));
    check(()=>IDBKeyRange.only({}));
    const buffer=new ArrayBuffer(1);
    structuredClone(buffer,{transfer:[buffer]});
    check(()=>indexedDB.cmp(buffer,2));
    try{indexedDB.cmp(key,0)}catch(e){results.push(e===marker)}
  }finally{globalThis.DOMException=old}
  return results;
})()`;
for(const kind of ['window','worker','sharedworker'])test('IndexedDB generates local DataErrors and preserves author exceptions in '+kind,async()=>{
  const script=kind==='worker'?'postMessage('+source+')':'onconnect=e=>e.source.postMessage('+source+')';
  const host=new RendererHost({timeout:20000,fetch:async()=>new Response(script,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://db.test/page',source:'<body>'});
    const result=await host.call('evaluate',kind==='window'?source:`new Promise(resolve=>{
      const w=new ${kind==='worker'?'Worker':'SharedWorker'}('/test.js');
      w.onerror=e=>resolve(e.message);
      (w.port??w).onmessage=e=>resolve(e.data);
    })`);
    expect(result).toEqual(['DataError:true','DataError:true','DataError:true','DataError:true',true]);
  }finally{host.close()}
},30000);
