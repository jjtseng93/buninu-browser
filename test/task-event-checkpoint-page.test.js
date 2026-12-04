import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(run){
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://callback-checkpoint.test/',source:'<!doctype html><body><iframe srcdoc="child"></iframe><button id=b>button</button><form id=f><input value=x></form>'});
    await host.call('whenLoaded');return await run(host);
  }finally{await host.close();}
}

// This exact page-only fixture also runs on the old production source. It
// requires no newly added helper imports or newly exposed page API.
async function deactivation(name,foreign=false){
  const realm=foreign?document.querySelector('iframe').contentWindow:globalThis;
  const open=factory=>new Promise((resolve,reject)=>{
    const r=factory.open(name);r.onupgradeneeded=()=>r.result.createObjectStore('s');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  const db=await open(indexedDB),other=foreign?await open(realm.indexedDB):db;
  const active=tx=>{try{tx.objectStore('s').get(0);return true;}catch(e){if(e.name==='TransactionInactiveError')return false;throw e;}};
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('s'),r=tx.objectStore('s').get(0),seen=[];
    let created,microtask=false,nested=false;
    r.onerror=()=>reject(r.error);
    r.addEventListener('success',()=>{
      seen.push(['first',active(tx)]);created=other.transaction('s');
      const target=new EventTarget();
      target.addEventListener('nested',()=>Promise.resolve().then(()=>nested=true));
      target.addEventListener('nested',()=>seen.push(['nested',nested]));
      target.dispatchEvent(new Event('nested'));seen.push(['returned',nested]);
      Promise.resolve().then(()=>{microtask=true;seen.push(['microtask',active(created)]);});
    });
    r.addEventListener('success',()=>{
      seen.push(['second',microtask,nested,active(tx),active(created)]);resolve(seen);
    });
  });}finally{db.close();if(other!==db)other.close();}
}
const expected=[['first',true],['nested',false],['returned',false],['microtask',true],['second',true,true,true,false]];

for(const foreign of [false,true])test(`native event callback checkpoints deactivate new transactions across ${foreign?'different page realms':'one page realm'}`,async()=>{
  await page(async host=>{
    const result=await host.call('evaluate',`(${deactivation})(${JSON.stringify('checkpoint-'+crypto.randomUUID())},${foreign}).catch(error=>({error:error.name,message:error.message}))`);
    expect(result).toEqual(expected);
  });
},30000);

test('worker native event callbacks checkpoint before later listeners',async()=>{
  await page(async host=>{
    const source=`(${deactivation})(${JSON.stringify('worker-checkpoint-'+crypto.randomUUID())}).then(result=>postMessage({result}),error=>postMessage({error:error.name,message:error.message}));`;
    const result=await host.call('evaluate',`new Promise(resolve=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));
      const worker=new Worker(url);
      worker.onmessage=event=>{worker.terminate();URL.revokeObjectURL(url);resolve(event.data);};
      worker.onerror=event=>{worker.terminate();URL.revokeObjectURL(url);resolve({workerError:event.message});};
    })`);
    expect(result).toEqual({result:expected});
  });
},30000);

test('author dispatchEvent, click and trusted reset stay synchronous even inside Promise callbacks',async()=>{
  await page(async host=>{
    const result=await host.call('evaluate',`(async()=>{
      const seen=[];
      for(const inPromise of [false,true]){
        if(inPromise)await Promise.resolve();
        for(const kind of ['dispatch','click','reset']){
          const target=kind==='dispatch'?new EventTarget():kind==='click'?b:f;
          const type=kind==='dispatch'?'probe':kind;let microtask=false;
          const first=()=>Promise.resolve().then(()=>microtask=true);
          const second=()=>seen.push([kind,inPromise,'listener',microtask]);
          target.addEventListener(type,first);target.addEventListener(type,second);
          if(kind==='dispatch')target.dispatchEvent(new Event(type));else target[kind]();
          seen.push([kind,inPromise,'returned',microtask]);
          target.removeEventListener(type,first);target.removeEventListener(type,second);
          await Promise.resolve();seen.push([kind,inPromise,'microtask',microtask]);
        }
      }
      return seen;
    })()`);
    const expected=[];
    for(const phase of [false,true])for(const kind of ['dispatch','click','reset'])expected.push([kind,phase,'listener',false],[kind,phase,'returned',false],[kind,phase,'microtask',true]);
    expect(result).toEqual(expected);
  });
},30000);
