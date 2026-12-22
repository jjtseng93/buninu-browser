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
