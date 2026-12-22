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

test('transaction, request and backend errors have the document DOMException constructor',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://db.test/',source:'<body>'});
    const result=await host.call('evaluate',`new Promise(resolve=>{
      const open=indexedDB.open('errors');
      open.onupgradeneeded=()=>open.result.createObjectStore('store').add(1,1);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
        const duplicate=store.add(2,1),pending=store.add(3,2),Expected=DOMException;
        tx.onabort=()=>{
          const errors=[tx.error,duplicate.error,pending.error];
          for(const fn of [()=>tx.commit(),()=>tx.abort()])try{fn()}catch(e){errors.push(e)}
          db.close();
          resolve(errors.map(e=>[e.name,e.constructor===Expected]));
        };
      };
    })`);
    expect(result).toEqual([['ConstraintError',true],['ConstraintError',true],['AbortError',true],
      ['InvalidStateError',true],['InvalidStateError',true]]);
  }finally{host.close()}
},30000);

test('storage clone errors use the submitting realm and leave author getter exceptions untouched',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://db.test/',source:'<body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const open=indexedDB.open('clone-errors');
      open.onupgradeneeded=()=>{
        const store=open.result.createObjectStore('s');
        const marker=new DOMException('author','DataCloneError'),values=[];
        let read=false;
        for(const obj of [{a:self},{a:()=>{},get b(){read=true}},{a:Symbol()},{get a(){throw marker}}])
          try{store.put(obj,1)}catch(e){values.push(e===marker?'same':e.name+':'+(e.constructor===DOMException))}
        resolve([...values,read]);
      };
      open.onsuccess=()=>open.result.close();
    })`)).toEqual(['DataCloneError:true','DataCloneError:true','DataCloneError:true','same',false]);
  }finally{host.close()}
},30000);

test('a cyclic sequence throws a page RangeError after native methods are localized',async()=>{
  const host=new RendererHost({timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://db.test/',source:'<body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const r=indexedDB.open('key-path');
      r.onupgradeneeded=()=>{
        const value=[];
        value.push(value);
        try{r.result.createObjectStore('recursive',{keyPath:value});resolve(false)}
        catch(e){resolve(e.constructor===RangeError)}
      };
      r.onsuccess=()=>r.result.close();
    })`)).toBe(true);
  }finally{host.close()}
},25000);

for(const kind of ['window','worker'])test('for-storage failures stop the clone before later getters in '+kind,async()=>{
  const probe=`new Promise(resolve=>{
    const request=indexedDB.open('storage-clone');
    request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore('items');
      const module=new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
      Object.setPrototypeOf(module,null);
      const buffer=new ArrayBuffer(4),bytes=new Uint8Array(buffer),view=new DataView(buffer);
      structuredClone(buffer,{transfer:[buffer]});
      const errors=[];
      let count=0;
      for(const v of [module,buffer,bytes,view,Object(Symbol())]){
        try{store.add({get first(){count++},v,get last(){count+=100}},1)}
        catch(e){errors.push(e.name==='DataCloneError'&&e.constructor===DOMException)}
      }
      store.add(new ArrayBuffer(0),1).onsuccess=()=>resolve([errors,count]);
    };
    request.onsuccess=()=>request.result.close();
  })`;
  const host=new RendererHost({timeout:20000,fetch:async()=>new Response(probe+'.then(postMessage)',{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://db.test/',source:'<body>'});
    const result=await host.call('evaluate',kind==='window'?probe:`new Promise(resolve=>{
      const w=new Worker('/probe.js');
      w.onmessage=e=>resolve(e.data);
      w.onerror=e=>resolve(e.message);
    })`);
    expect(result).toEqual([Array(5).fill(true),5]);
  }finally{host.close()}
},30000);
