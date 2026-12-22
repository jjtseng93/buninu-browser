import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createPermissionStore} from '../lib/renderer/permission-state.js';
import {StorageBucketStore} from '../lib/indexeddb/bucket-store.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const site='https://permissions.test',other='https://other.test';
test('permission decisions use both origins and never grant an opaque context access',()=>{
 const store=createPermissionStore(),name='storage-access';
 store.set(site,other,name,'granted');
 expect(store.snapshot(site,other)[name]).toBe('granted');
 for(const [a,b] of [[other,site],[site,site],['null',other],[site,'null']])expect(store.snapshot(a,b)).toEqual({});
 expect(()=>store.set('null',other,name,'granted')).toThrow();
 expect(()=>store.set(site,other,'storage-access','ok')).toThrow();
 store.set(site,other,name,'prompt');
 expect(store.snapshot(site,other)).toEqual({});
});

test('only a controller grant can change default bucket persistence, preserving the profile storage mode',()=>{
 const path=mkdtempSync(join(tmpdir(),'storage-permission-'));
 try{
   for(const dir of [null,path]){
     const bind=(db,origin,partition='default',grant=false)=>db.bind(origin,partition,'buckets',undefined,undefined,()=>grant);
     let db=new StorageBucketStore(dir);
     const read={action:'originPersisted'},write={action:'originPersist'};
     expect(bind(db,site).handle({...write,granted:true})).toBeFalse();
     expect(bind(db,site,'default',true).handle(write)).toBeTrue();
     expect(bind(db,site).handle(read)).toBeTrue();
     expect(bind(db,other).handle(read)).toBeFalse();
     expect(bind(db,site,'elsewhere').handle(read)).toBeFalse();
     db.close();db=new StorageBucketStore(dir);
     expect(bind(db,site).handle(read)).toBe(dir!==null);
     db.close();
   }
 }finally{rmSync(path,{recursive:true,force:true})}
});

test('permission status changes and storage persistence use the committed Window and Worker realms',async()=>{
 const host=new RendererHost({timeout:18000,memoryScope:Symbol('permission')});
 try{
   await host.call('loadDocument',{url:site+'/',source:'<!doctype html><body>'});
   const name='persistent-storage';
   expect(await host.call('evaluate',`(async()=>{
      globalThis.state=await navigator.permissions.query({name:'persistent-storage'});
      globalThis.changes=[];
      state.onchange=e=>changes.push([state.state,e.isTrusted]);
      return [state instanceof EventTarget,state instanceof PermissionStatus,state.state,await navigator.storage.persist()];
   })()`)).toEqual([true,true,'prompt',false]);
   host.setPermission({name,state:'denied'});
   expect(await host.call('evaluate','[state.state,changes.slice()]')).toEqual(['denied',[['denied',true]]]);
   host.setPermission({name,state:'granted'});
   expect(await host.call('evaluate',`(async()=>{
    const prior=await navigator.storage.persisted(), ok=await navigator.storage.persist();
    return [state.state,prior,ok,await navigator.storage.persisted(),changes.slice()];
   })()`)).toEqual(['granted',false,true,true,[['denied',true],['granted',true]]]);
   const code=`(async()=>{
     const p=navigator.permissions.query({name:'persistent-storage'}),r=await p;
     postMessage([navigator.permissions instanceof Permissions,p instanceof Promise,r instanceof PermissionStatus,
       r instanceof EventTarget,r.constructor===PermissionStatus,r.state,await navigator.storage.persisted()]);
   })()`;
   expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
     const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(code)}],{type:'text/javascript'})));
     w.onmessage=e=>{w.terminate();resolve(e.data)};w.onerror=e=>reject(e.message);
   })`)).toEqual([true,true,true,true,true,'granted',true]);
   host.resetPermissions();
   expect(await host.call('evaluate','state.state')).toBe('prompt');
   await host.call('loadDocument',{url:other+'/',source:'<!doctype html><body>'});
   expect(await host.call('evaluate','navigator.storage.persisted()')).toBeFalse();
 }finally{host.close()}
},30000);
