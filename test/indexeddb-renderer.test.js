import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function load(renderer,source,url='https://idb-renderer.test/'){
 await renderer.call('loadDocument',{url,source:'<!doctype html><body><script>'+source+'</script>',contentType:'text/html',status:200});
 await renderer.call('whenLoaded');
}
async function outcome(renderer){
 const end=Date.now()+10000;
 while(Date.now()<end){const result=await renderer.call('evaluate','globalThis.result ?? null');if(result)return result;await Bun.sleep(20);}
 throw Error('IndexedDB renderer result timed out: '+JSON.stringify(await renderer.call('evaluate','globalThis.steps ?? []')));
}
test('sandboxed renderer stores IndexedDB values over IPC and retains them across navigation',async()=>{
 const renderer=new RendererHost({timeout:20000});
 try{
  await load(renderer,`globalThis.steps=[];const r=indexedDB.open('integration-'+${JSON.stringify(crypto.randomUUID())});globalThis.dbName=r;
   r.onerror=()=>globalThis.result={error:r.error.name};
   r.onupgradeneeded=()=>{steps.push('upgrade');const s=r.result.createObjectStore('s',{keyPath:'id',autoIncrement:true});s.createIndex('name','name');s.add({name:'hello'});};
   r.onsuccess=()=>{steps.push('success');const db=r.result;const tx=db.transaction('s');const q=tx.objectStore('s').index('name').get('hello');q.onerror=()=>globalThis.result={error:q.error.name};q.onsuccess=()=>globalThis.result={name:db.name,value:q.result};};`);
  const first=await outcome(renderer);expect(first.value).toEqual({name:'hello',id:1});
  await load(renderer,`const r=indexedDB.open(${JSON.stringify(first.name)});r.onerror=()=>globalThis.result={error:r.error.name};r.onsuccess=()=>{const q=r.result.transaction('s').objectStore('s').get(1);q.onsuccess=()=>globalThis.result=q.result;};`);
  expect(await outcome(renderer)).toEqual({name:'hello',id:1});
 }finally{renderer.close();}
},30000);

test('renderer transaction remains active through promise microtasks and isolates navigation origins',async()=>{
 const renderer=new RendererHost({timeout:20000}),name='micro-'+crypto.randomUUID();
 try{
  await load(renderer,`const r=indexedDB.open(${JSON.stringify(name)});r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onerror=()=>globalThis.result={error:r.error.name};r.onsuccess=()=>{
   const db=r.result,tx=db.transaction('s','readwrite'),s=tx.objectStore('s');
   tx.onabort=()=>globalThis.result={error:tx.error?.name};tx.oncomplete=()=>{const q=db.transaction('s').objectStore('s').getAll();q.onsuccess=()=>globalThis.result={values:q.result};};
   Promise.resolve().then(()=>{s.add('first',1).onsuccess=()=>Promise.resolve().then(()=>s.add('second',2));});
  };`);
  expect(await outcome(renderer)).toEqual({values:['first','second']});
  await load(renderer,`const r=indexedDB.open(${JSON.stringify(name)});r.onupgradeneeded=()=>globalThis.wasNew=true;r.onsuccess=()=>globalThis.result={new:wasNew,stores:[...r.result.objectStoreNames]};`,'https://different-idb.test/');
  expect(await outcome(renderer)).toEqual({new:true,stores:[]});
 }finally{renderer.close();}
},30000);

test('about:blank child shares its inherited IndexedDB origin',async()=>{
 const renderer=new RendererHost({timeout:20000}),name='frame-'+crypto.randomUUID();
 try{
  await load(renderer,`const frame=document.createElement('iframe');document.body.appendChild(frame);
   const r=frame.contentWindow.indexedDB.open(${JSON.stringify(name)});r.onerror=()=>globalThis.result={error:r.error.name};r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>{r.result.close();const q=indexedDB.open(${JSON.stringify(name)});q.onsuccess=()=>globalThis.result={stores:[...q.result.objectStoreNames]};};`);
  expect(await outcome(renderer)).toEqual({stores:['s']});
 }finally{renderer.close();}
},30000);

test('sandboxed opaque frame synchronously rejects IndexedDB without opening host storage',async()=>{
 const renderer=new RendererHost({timeout:20000});
 try{
  const source=`try{indexedDB.open('forbidden');parent.postMessage({error:'did not throw'},'*');}catch(e){parent.postMessage({name:e.name},'*');}`;
  await load(renderer,`onmessage=e=>globalThis.result=e.data;const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');f.srcdoc=${JSON.stringify('<script>'+source+'</script>')}.replace('SCRIPT','script');document.body.appendChild(f);`.replace(/<\/script>/g,'<\\/script>'));
  expect(await outcome(renderer)).toEqual({name:'SecurityError'});
 }finally{renderer.close();}
},30000);

test('closing a renderer releases its IndexedDB connection and unblocks another tab upgrade',async()=>{
 const first=new RendererHost({timeout:20000}),second=new RendererHost({timeout:20000}),name='tabs-'+crypto.randomUUID();
 try{
  await load(first,`const r=indexedDB.open(${JSON.stringify(name)});r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>{globalThis.savedDB=r.result;globalThis.result={version:r.result.version};};`);
  expect(await outcome(first)).toEqual({version:1});
  await load(second,`const r=indexedDB.open(${JSON.stringify(name)},2);r.onblocked=()=>globalThis.result={blocked:true};r.onerror=()=>globalThis.result={error:r.error.name};r.onsuccess=()=>globalThis.result={version:r.result.version};`);
  expect(await outcome(second)).toEqual({blocked:true});first.close();
  const end=Date.now()+10000;let value;
  do{value=await second.call('evaluate','result');if(value.version)break;await Bun.sleep(20);}while(Date.now()<end);
  expect(value).toEqual({version:2});
 }finally{first.close();second.close();}
},30000);

test('blob worker shares IndexedDB with the page and can append writes in microtasks',async()=>{
 const renderer=new RendererHost({timeout:20000}),name='worker-'+crypto.randomUUID();
 try{
  const source=`const r=indexedDB.open(${JSON.stringify(name)});r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onerror=()=>postMessage({error:r.error.name});r.onsuccess=()=>{const tx=r.result.transaction('s','readwrite'),s=tx.objectStore('s');tx.onabort=()=>postMessage({error:tx.error?.name});tx.oncomplete=()=>postMessage({done:true});Promise.resolve().then(()=>{s.add('one',1).onsuccess=()=>Promise.resolve().then(()=>s.add('two',2));});};`;
  await load(renderer,`const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source)}])));w.onerror=e=>globalThis.result={workerError:e.message};w.onmessage=e=>{if(e.data.error){globalThis.result=e.data;return;}w.terminate();const r=indexedDB.open(${JSON.stringify(name)});r.onsuccess=()=>{const q=r.result.transaction('s').objectStore('s').getAll();q.onsuccess=()=>globalThis.result={values:q.result};};};`);
  expect(await outcome(renderer)).toEqual({values:['one','two']});
 }finally{renderer.close();}
},30000);

test('terminating a worker releases its connection and unblocks a page upgrade',async()=>{
 const renderer=new RendererHost({timeout:20000}),name='worker-close-'+crypto.randomUUID();
 try{
  const source=`const r=indexedDB.open(${JSON.stringify(name)});r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>{self.db=r.result;postMessage('ready');};`;
  await load(renderer,`const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source)}])));w.onerror=e=>globalThis.result={error:e.message};w.onmessage=()=>{const r=indexedDB.open(${JSON.stringify(name)},2);r.onblocked=()=>w.terminate();r.onerror=()=>globalThis.result={error:r.error.name};r.onsuccess=()=>globalThis.result={version:r.result.version};};`);
  expect(await outcome(renderer)).toEqual({version:2});
 }finally{renderer.close();}
},30000);

test('data URL worker cannot acquire its creator IndexedDB origin',async()=>{
 const renderer=new RendererHost({timeout:20000});
 try{
  const source=`try{indexedDB.open('not-allowed');postMessage({error:'did not throw'});}catch(e){postMessage({name:e.name});}`;
  await load(renderer,`const w=new Worker(${JSON.stringify('data:text/javascript,'+encodeURIComponent(source))});w.onmessage=e=>globalThis.result=e.data;w.onerror=e=>globalThis.result={error:e.message};`);
  expect(await outcome(renderer)).toEqual({name:'SecurityError'});
 }finally{renderer.close();}
},30000);

test('opaque worker database enumeration rejects a promise instead of throwing synchronously',async()=>{
 const renderer=new RendererHost({timeout:20000});
 try{
  const source=`try{const p=indexedDB.databases();p.then(()=>postMessage({error:'resolved'}),e=>postMessage({name:e.name,promise:p instanceof Promise}));}catch(e){postMessage({thrown:e.name});}`;
  await load(renderer,`const w=new Worker(${JSON.stringify('data:text/javascript,'+encodeURIComponent(source))});w.onmessage=e=>globalThis.result=e.data;w.onerror=e=>globalThis.result={error:e.message};`);
  expect(await outcome(renderer)).toEqual({name:'SecurityError',promise:true});
 }finally{renderer.close();}
},30000);
