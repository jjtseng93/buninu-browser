import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {closeMemoryScope} from '../lib/indexeddb/browser-storage.js';
import {frameStoragePartition,workerPartition} from '../lib/network/storage-partition.js';

test('schemeful site, private registries and all ancestors contribute to a storage key',()=>{
  const key=frameStoragePartition('https://a.example.org','https://b.test');
  expect(key).not.toBe('default');
  expect(frameStoragePartition('https://b.example.org:123','https://a.example.org')).toBe('default');
  expect(frameStoragePartition('https://a.example.org','https://c.example.org',key)).toBe(key);
  expect(frameStoragePartition('https://b.example.org:321','https://c.test')).toBe(key);
  expect(frameStoragePartition('http://a.example.org','https://c.test')).not.toBe(key);
  expect(frameStoragePartition('https://a.github.io','https://b.github.io')).not.toBe('default');
  const browser={};
  expect(workerPartition(browser,key)).toBe(workerPartition(browser,key));
  expect(workerPartition(browser,key)).not.toBe(workerPartition({},key));
  expect(workerPartition(browser,key)).not.toBe(workerPartition(browser,'default'));
});

test('two renderers in the same third-party partition share databases, buckets, locks and caches only there',async()=>{
  const memoryScope=Symbol('temporary browser'),url='https://store.test/';
  const key=frameStoragePartition('https://one.test/',url);
  const hosts=[];
  async function open(storagePartition){
    const host=new RendererHost({storagePartition,memoryScope,indexedDBDirectory:null,timeout:15000});
    hosts.push(host);
    await host.call('loadDocument',{url,source:'<!doctype html>'});
    return source=>host.call('evaluate',source);
  }
  try{
    const writer=await open(key);
    await writer(`(async()=>{
      await new Promise((resolve,reject)=>{
        const req=indexedDB.open('a',7);
        req.onsuccess=()=>{req.result.close();resolve()};
        req.onerror=()=>reject(req.error);
      });
      await caches.open('a');
      await navigator.storageBuckets.open('a');
      await new Promise(held=>navigator.locks.request('a',()=>new Promise(()=>held())));
    })()`);
    for(const storagePartition of ['default',key,frameStoragePartition('https://two.test/',url)]){
      const read=await open(storagePartition);
      expect(await read(`(async()=>[
        (await indexedDB.databases()).map(x=>x.name),
        await caches.keys(),await navigator.storageBuckets.keys(),
        (await navigator.locks.query()).held.map(x=>x.name)
      ])()`)).toEqual(storagePartition===key?[['a'],['a'],['a'],['a']]:[[],[],[],[]]);
      hosts.pop().close();
    }
  }finally{for(const host of hosts)host.close();await Promise.resolve();closeMemoryScope(memoryScope)}
},30000);

test('credentialless same-origin frames share a temporary IDB, Cookie and Web Storage context only until top-level navigation',async()=>{
 const memoryScope=Symbol('parent'),requests=[];
 const host=new RendererHost({memoryScope,indexedDBDirectory:null,timeout:15000,
  fetch:async(url,options)=>{
   requests.push([new URL(url).pathname,new Headers(options.headers).get('cookie')]);
   return new Response('<!doctype html><body>',{headers:{'content-type':'text/html'}});
  }});
 try{
  const load=()=>host.call('loadDocument',{url:'https://frame.test/',source:'<!doctype html><body>'});
  await load();
  const setup=`(async()=>{
    const embed=async path=>{
      const iframe=document.createElement('iframe');
      iframe.credentialless=true;
      const loaded=new Promise(resolve=>iframe.onload=resolve);
      iframe.src=path;
      document.body.append(iframe);
      await loaded;
      return iframe.contentWindow;
    };
    const names=async w=>(await w.indexedDB.databases()).map(db=>db.name);
    const save=(w,name)=>new Promise((resolve,reject)=>{
      const r=w.indexedDB.open(name);
      r.onupgradeneeded=()=>r.result.createObjectStore('storage').add(name,1);
      r.onsuccess=()=>{r.result.close();resolve()};
      r.onerror=()=>reject(r.error);
    });
  `;
  const saved=await host.call('evaluate',setup+`
    await save(window,'ordinary');
    document.cookie='token=outer; Path=/';
    localStorage.setItem('token','outer');
    const a=await embed('/a');
    await save(a,'private');
    a.document.cookie='token=inner; Path=/';
    a.localStorage.setItem('token','inner');
    await a.fetch('/private');
    const b=await embed('/b');
    const iframe=document.createElement('iframe');
    b.document.body.append(iframe);
    const child=iframe.contentWindow;
    return [a.credentialless,await a.document.hasStorageAccess(),await names(b),b.document.cookie,b.localStorage.getItem('token'),
      child.credentialless,await names(child),await names(window),document.cookie,localStorage.getItem('token')];
  })()`);
  expect(saved).toEqual([true,false,['private'],'token=inner','inner',true,['private'],['ordinary'],'token=outer','outer']);
  expect(requests).toContainEqual(['/a',null]);
  expect(requests).toContainEqual(['/private','token=inner']);
  expect(requests).toContainEqual(['/b','token=inner']);
  await load();
  expect(await host.call('evaluate',setup+`
    const a=await embed('/new');
    return [await names(a),a.document.cookie,a.localStorage.getItem('token'),await names(window)];
  })()`)).toEqual([[],'',null,['ordinary']]);
  expect(requests).toContainEqual(['/new',null]);
 }finally{host.close();await Promise.resolve();closeMemoryScope(memoryScope)}
},35000);

test('remote siblings see storage deltas in the right document partition without echoing them',async()=>{
 const {frameStorageProfile}=await import('../lib/renderer/frame-storage.js');
 const {storageMirror}=await import('../lib/renderer/storage-mirror.js');
 const top={},origin='https://child.test',partition='third-party:https://parent.test';
 const open=(document,ephemeral,site=origin)=>{
  const profile=frameStorageProfile({top:document,partition,ephemeral});
  const notify=changes=>mirror.apply(changes),sent=[];
  const mirror=storageMirror(profile.snapshot(site),({changes})=>{
   sent.push(changes);
   profile.update(site,changes,notify);
  });
  const close=profile.subscribe(site,notify);
  return {...mirror,sent,close};
 };
 const a=open(top,true),b=open(top,true);
 const others=[open(top,false),open({},true),open(top,true,'https://other.test')];
 a.maps.local.set('item','first');
 a.maps.session.set('tab','1');
 a.flush();
 expect([...b.maps.local]).toEqual([['item','first']]);
 expect([...b.maps.session]).toEqual([['tab','1']]);
 b.flush();
 expect(b.sent).toEqual([]);
 expect(open(top,true).maps.session.get('tab')).toBe('1');
 for(const c of others)expect([c.maps.local.size,c.maps.session.size]).toEqual([0,0]);
 b.maps.local.delete('item');
 b.maps.session.clear();
 b.flush();
 expect([a.maps.local.size,a.maps.session.size]).toEqual([0,0]);
 b.close();
 a.maps.local.set('item','again');
 a.flush();
 expect(b.maps.local.size).toBe(0);
});
