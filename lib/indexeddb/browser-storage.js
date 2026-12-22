// Loaded only on the first IndexedDB message, outside the renderer sandbox.
// Shared by renderer hosts so same-origin tabs coordinate versions correctly.
import {CacheStorageStore} from '../cache-storage/store.js';
import {WebLockService} from '../web-locks/service.js';
import {join,resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {IDBStorageService} from './storage-service.js';
import {IDBHostChannel} from './channel.js';
import {StorageBucketStore} from './bucket-store.js';
import {CertificateStore} from './certificate-store.js';
const certificates=new WeakMap();
const services=new Map(), cacheStores=new Map(), lockServices=new Map(), bucketStores=new Map();
export function browserIDBChannel({origin,partition='default',send,directory=null,memoryScope=null,serviceWorkerUsage=null,mayPersist=null,historyEviction=null}){
 const key=directory===null?memoryScope:resolve(directory);
 let service=services.get(key);
 if(!service){service=new IDBStorageService({directory});services.set(key,service);}
 function cacheStore(create=true){
  let cache=cacheStores.get(key);
  if(!cache&&(create||directory!==null&&existsSync(join(directory,'cache-storage.sqlite')))){
   cache=new CacheStorageStore(directory);
   cacheStores.set(key,cache);
  }
  return cache;
 }
 return new IDBHostChannel({service,origin,partition,send,serviceWorkerUsage,mayPersist,historyEviction,createCertificateEndpoint:partition=>{
  if(!certificates.has(service))certificates.set(service,new CertificateStore(directory));
  return certificates.get(service).bind(origin,partition);
 },buckets:()=>{
  let store=bucketStores.get(key);
  if(!store){
   store=new StorageBucketStore(directory,(origin,partition)=>({
    indexedDB:service.usageFor(origin,partition),
    caches:cacheStore(false)?.usageFor(origin,partition)??0,
   }));
   bucketStores.set(key,store);
  }
  return store;
 },createCacheEndpoint:()=>cacheStore().bind(origin,partition),createLockEndpoint:emit=>{
  let locks=lockServices.get(key);
  if (!locks) {locks=new WebLockService();lockServices.set(key,locks);}
  return locks.bind(partition==='default'||origin==='null'?origin:JSON.stringify([partition,origin]),emit);
 }});
}

export function closeMemoryScope(key) {
  services.get(key)?.close();
  cacheStores.get(key)?.close();
  bucketStores.get(key)?.close();
  bucketStores.delete(key);
  services.delete(key);
  cacheStores.delete(key);
  lockServices.delete(key);
}
