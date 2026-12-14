// Loaded only on the first IndexedDB message, outside the renderer sandbox.
// Shared by renderer hosts so same-origin tabs coordinate versions correctly.
import {CacheStorageStore} from '../cache-storage/store.js';
import {WebLockService} from '../web-locks/service.js';
import {resolve} from 'node:path';
import {IDBStorageService} from './storage-service.js';
import {IDBHostChannel} from './channel.js';
const services=new Map(), cacheStores=new Map(), lockServices=new Map();
export function browserIDBChannel({origin,send,directory=null,memoryScope=null}){
 const key=directory===null?memoryScope:resolve(directory);
 let service=services.get(key);
 if(!service){service=new IDBStorageService({directory});services.set(key,service);}
 return new IDBHostChannel({service,origin,send,createCacheEndpoint:()=>{
  let cache = cacheStores.get(key);
  if (!cache) {cache = new CacheStorageStore(directory);cacheStores.set(key,cache);}
  return cache.bind(origin);
 },createLockEndpoint:emit=>{
  let locks=lockServices.get(key);
  if (!locks) {locks=new WebLockService();lockServices.set(key,locks);}
  return locks.bind(origin,emit);
 }});
}

export function closeMemoryScope(key) {
  services.get(key)?.close();
  cacheStores.get(key)?.close();
  services.delete(key);
  cacheStores.delete(key);
  lockServices.delete(key);
}
