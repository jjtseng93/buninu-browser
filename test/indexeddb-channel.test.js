import {test,expect} from 'bun:test';
import {IDBHostChannel} from '../lib/indexeddb/channel.js';
import {createIDBRendererChannel} from '../lib/indexeddb/renderer-channel.js';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
function channels(service,origin){
 let host;const renderer=createIDBRendererChannel(message=>{void host.handle(structuredClone(message));});
 host=new IDBHostChannel({service,origin,send:message=>renderer.handle(structuredClone(message))});
 return {host,renderer,origin,close(){renderer.close();host.close();}};
}
function scope(pair){return pair.renderer.createScope({origin:pair.origin});}
test('IPC channels bind origin on host and isolate realm handles with cloned messages',async()=>{
 const service=new IDBStorageService(),a=channels(service,'https://a.test'),b=channels(service,'https://b.test');
 try{
  const one=scope(a),two=scope(a),other=scope(b);
  // Upgrade handler must acknowledge before commit waits for endpoint emit.
  for(const s of [one,two,other])s.setReceiver(event=>{if(event.type==='upgradeneeded')void s.rpc({action:'commit',transaction:event.transaction});});
  const opened=await one.rpc({action:'open',name:'db',version:3,origin:'https://b.test',filename:'/tmp/evil',request:1});
  expect(opened.version).toBe(3);
  expect((await two.rpc({action:'open',name:'db',request:2})).version).toBe(3);
  expect((await other.rpc({action:'open',name:'db',request:3})).version).toBe(1);
  await expect(two.rpc({action:'close',connection:opened.connection})).rejects.toMatchObject({name:'InvalidStateError'});
  const forged=a.renderer.createScope({origin:'https://b.test'});await expect(forged.rpc({action:'open',name:'db'})).rejects.toMatchObject({name:'SecurityError'});
  const denied=a.renderer.createScope({opaque:true,origin:a.origin});await expect(denied.rpc({action:'open',name:'db'})).rejects.toMatchObject({name:'SecurityError'});
 }finally{a.close();b.close();service.close();}
});
test('scope disposal cancels an unacknowledged upgrade and allows the next client to open',async()=>{
 const service=new IDBStorageService(),pair=channels(service,'https://a.test');
 try{
  const s=pair.renderer.createScope({origin:pair.origin});let reached;const upgrade=new Promise(resolve=>{reached=resolve;});
  s.setReceiver(()=>{reached();return new Promise(()=>{});});
  const opened=s.rpc({action:'open',name:'db',version:8,request:1});
  const failed=expect(opened).rejects.toMatchObject({name:'AbortError'});await upgrade;s.dispose();await failed;
  const next=pair.renderer.createScope({origin:pair.origin});next.setReceiver(event=>{if(event.type==='upgradeneeded')void next.rpc({action:'commit',transaction:event.transaction});});
  expect((await next.rpc({action:'open',name:'db',request:2})).version).toBe(1);
 }finally{pair.close();service.close();}
});

test('an opaque controller denies all storage endpoints without relying on a renderer flag',async()=>{
 const service=new IDBStorageService(),replies=[];
 const host=new IDBHostChannel({origin:'null',service,send:reply=>replies.push(reply)});
 try{
   for(const storage of ['idb','cache','files','buckets','certificate','locks']){
     await host.handle({type:'idb',kind:'request',origin:'null',opaque:false,storage,
       id:replies.length+1,scope:storage,request:{action:'databases'}});
     expect(replies.at(-1).error.name).toBe('SecurityError');
   }
 }finally{host.close();service.close()}
});
