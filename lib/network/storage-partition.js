import {siteOf} from './cookie-jar.js';

// Non-default partitions include the schemeful top-level site and an
// ancestor-chain bit. A(B(A)) must not regain A's first-party storage.
export function frameStoragePartition(topURL,documentURL,parentPartition='default'){
  if(parentPartition!=='default')return parentPartition;
  const site=siteOf(topURL);
  return site===siteOf(documentURL)?'default':'third-party:'+site;
}

// Shared and service workers are scoped to the browser's own partition
// object as well as the storage key. Never accept either from renderer IPC.
const workerKeys=new WeakMap();
export function workerPartition(browser,key){
  if(key==='default')return browser;
  let keys=workerKeys.get(browser);
  if(!keys)workerKeys.set(browser,keys=new Map());
  if(!keys.has(key))keys.set(key,{});
  return keys.get(key);
}
