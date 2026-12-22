import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RendererHost} from '../lib/renderer/host.js';
import {StorageBucketStore} from '../lib/indexeddb/bucket-store.js';
import {closeMemoryScope} from '../lib/indexeddb/browser-storage.js';

test('bucket tokens are host scoped, durable only with a profile, and invalidated on deletion',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'buninu-buckets-'));
 let store=new StorageBucketStore(dir);
 const origin='https://bucket.test',bind=()=>store.bind(origin,'p','buckets');
 const open={action:'open',name:'inbox',durability:'strict'};
 try{
  const token=bind().handle(open);
  for(const [site,space] of [[origin,'other'],['https://other.test','p']])
   expect(()=>store.bind(site,space,'idb',token)).toThrow(expect.objectContaining({name:'UnknownError'}));
  expect(()=>store.bind(origin,'p','idb','../invalid')).toThrow();
  let committed;
  const client=store.bind(origin,'p','idb',token,event=>{
   if(event.type==='upgradeneeded')committed=client.handle({action:'commit',transaction:event.transaction});
  });
  const first=await client.handle({action:'open',name:'db',version:2,request:1});
  await committed;
  expect(first.version).toBe(2);
  client.close();
  store.close();
  store=new StorageBucketStore(dir);
  expect(bind().handle(open)).toBe(token);
  const again=store.bind(origin,'p','idb',token);
  expect(await again.handle({action:'databases'})).toEqual([{name:'db',version:2}]);
  bind().handle({action:'delete',name:'inbox'});
  expect(bind().handle(open)).not.toBe(token);
  expect(()=>store.bind(origin,'p','idb',token)).toThrow(expect.objectContaining({name:'UnknownError'}));
 }finally{store.close();rmSync(dir,{recursive:true,force:true})}
});

test('bucket databases and caches remain separate across windows and survive a same-profile reopen',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'buninu-bucket-idb-'));
 const hosts=[];
 async function open(url='https://bucket.test/'){
  const host=new RendererHost({indexedDBDirectory:dir,timeout:15000});
  hosts.push(host);
  await host.call('loadDocument',{url,source:'<body>'});
  return host;
 }
 try{
  const a=await open(),b=await open(),other=await open('https://other.test/');
  expect(await a.call('evaluate',`(async()=>{
   const b=globalThis.bucket=await navigator.storageBuckets.open('mail');
   const req=b.indexedDB.open('db');
   req.onupgradeneeded=()=>req.result.createObjectStore('s').put('message',1);
   await new Promise(resolve=>req.onsuccess=()=>{req.result.close();resolve()});
   const c=await b.caches.open('mail');
   await c.put('/item',new Response('receipt'));
   return [b.indexedDB===b.indexedDB,b.indexedDB instanceof IDBFactory,b.caches instanceof CacheStorage,
     (await b.estimate()).usage>0,await indexedDB.databases(),await caches.keys()];
  })()`)).toEqual([true,true,true,true,[],[]]);
  expect(await other.call('evaluate','navigator.storageBuckets.keys()')).toEqual([]);
  expect(await b.call('evaluate',`(async()=>{
   const manager=navigator.storageBuckets,b=await manager.open('mail'),c=await b.caches.open('mail');
   const msg=await (await c.match('/item')).text();
   const req=b.indexedDB.open('db');
   const value=await new Promise(resolve=>req.onsuccess=()=>{
     const q=req.result.transaction('s').objectStore('s').get(1);
     q.onsuccess=()=>{req.result.close();resolve(q.result)};
   });
   await manager.delete('mail');
   const fresh=await manager.open('mail');
   return [msg,value,await fresh.indexedDB.databases(),await fresh.caches.keys()];
  })()`)).toEqual(['receipt','message',[],[]]);
  expect(await a.call('evaluate',`bucket.indexedDB.databases().then(()=>'',e=>e.name)`)).toBe('UnknownError');
 }finally{
  for(const h of hosts)h.close();
  // RendererHost releases pending storage channels through a promise.
  await Promise.resolve();
  closeMemoryScope(dir);
  rmSync(dir,{recursive:true,force:true});
 }
},35000);

test('bucket quota checks the full write transaction and rolls back both writes',async()=>{
 const memoryScope=Symbol(),host=new RendererHost({memoryScope,timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://limit.test/',source:'<body>'});
  expect(await host.call('evaluate',`(async()=>{
    const b=await navigator.storageBuckets.open('store',{quota:1500});
    const r=b.indexedDB.open('db');
    r.onupgradeneeded=()=>r.result.createObjectStore('s');
    const db=await new Promise(resolve=>r.onsuccess=()=>resolve(r.result));
    const tx=db.transaction('s','readwrite'),store=tx.objectStore('s');
    store.add(new Uint8Array(1000),1);
    store.add(new Uint8Array(1000),2);
    const e=await new Promise(resolve=>{tx.onabort=()=>resolve(tx.error);tx.oncomplete=()=>resolve({})});
    const q=db.transaction('s').objectStore('s').count();
    const count=await new Promise(resolve=>q.onsuccess=()=>resolve(q.result));
    db.close();
    return [count,e instanceof DOMException,e.constructor===QuotaExceededError,e.code,e.name,e.quota,e.requested];
  })()`)).toEqual([0,true,true,22,'QuotaExceededError',null,null]);
 }finally{host.close();await Promise.resolve();closeMemoryScope(memoryScope)}
},25000);
