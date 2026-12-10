import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function scenario(){
 const map=new Map(),set=new Set(),key={id:1};map.set(key,set);map.set(map,key);set.add(map);set.add(set);
 const input={map,set,key,alias:map,items:[key]};input.self=input;
 const check=v=>({prototypes:[Object.getPrototypeOf(v.map)===Map.prototype,Object.getPrototypeOf(v.set)===Set.prototype,Object.getPrototypeOf(v)===Object.prototype,Object.getPrototypeOf(v.key)===Object.prototype,Object.getPrototypeOf(v.items)===Array.prototype],graph:[v.map===v.alias,v.map.get(v.key)===v.set,v.map.get(v.map)===v.key,v.set.has(v.map),v.set.has(v.set),v.self===v,v.items[0]===v.key],sizes:[v.map.size,v.set.size]});
 const clone=check(structuredClone(input));
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const opening=indexedDB.open('collections-'+Math.random());opening.onupgradeneeded=()=>opening.result.createObjectStore('s');
 const db=await request(opening);
 try{
  const tx=db.transaction('s','readwrite');const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
  tx.objectStore('s').put(input,1);await done;
  const value=await request(db.transaction('s').objectStore('s').get(1));return {clone,idb:check(value)};
 }finally{db.close()}
}
const expected={prototypes:[true,true,true,true,true],graph:[true,true,true,true,true,true,true],sizes:[2,2]};
for(const worker of [false,true])test(`cloned records, arrays and collections use receiving ${worker?'Worker':'Window'} prototypes without changing graph`,async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://collection-realm.test/',source:'<!doctype html><body>'});
  const source=`(${scenario})()`;
  const code=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(source+'.then(postMessage,error=>postMessage({error:String(error)}))')}]));const w=new Worker(url);w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve(e.data)};w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(Error(e.message))}})`:source;
  expect(await host.call('evaluate',code)).toEqual({clone:expected,idb:expected});
 }finally{await host.close()}
},25000);
