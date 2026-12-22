import {test,expect} from 'bun:test';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
import {IDBHostEndpoint} from '../lib/indexeddb/host-endpoint.js';
import {encodeIDBKey} from '../lib/indexeddb/keys.js';
function endpoint(service,origin='https://example.test'){
 const events=[],waiters=[];
 const rpc=new IDBHostEndpoint(service.bind({origin}),event=>{
  const waiter=waiters.shift();if(waiter)waiter(event);else events.push(event);
 });
 return {rpc,next:()=>events.length?Promise.resolve(events.shift()):new Promise(resolve=>waiters.push(resolve))};
}
async function open(e){
 const opened=e.rpc.handle({action:'open',name:'db',request:1});
 const event=await e.next();expect(event.type).toBe('upgradeneeded');
 const store=await e.rpc.handle({action:'request',transaction:event.transaction,operation:'createStore',args:['data']});
 await e.rpc.handle({action:'commit',transaction:event.transaction});
 return {...await opened,store};
}
test('RPC endpoint upgrades, writes and reads without passing storage objects to the renderer',async()=>{
 const service=new IDBStorageService(),e=endpoint(service);
 try{
  const {connection,store}=await open(e);
  const {transaction}=await e.rpc.handle({action:'transaction',connection,mode:'readwrite',scope:[store]});
  await e.rpc.handle({action:'request',transaction,operation:'put',args:[store,encodeIDBKey(1),new Uint8Array([9])]});
  await e.rpc.handle({action:'commit',transaction});
  const read=await e.rpc.handle({action:'transaction',connection,scope:[store]});
  const row=await e.rpc.handle({action:'request',transaction:read.transaction,operation:'get',args:[store,encodeIDBKey(1)]});
  expect([...row.value]).toEqual([9]);await e.rpc.handle({action:'commit',transaction:read.transaction});
  await e.rpc.handle({action:'close',connection});
  await expect(e.rpc.handle({action:'transaction',connection,scope:[store]})).rejects.toMatchObject({name:'InvalidStateError'});
 }finally{e.rpc.close();service.close();}
});
test('RPC handles cannot be borrowed by another endpoint or used for arbitrary store methods',async()=>{
 const service=new IDBStorageService(),a=endpoint(service),b=endpoint(service);
 try{
  const {connection,store}=await open(a);
  await expect(b.rpc.handle({action:'transaction',connection,scope:[store]})).rejects.toMatchObject({name:'InvalidStateError'});
  const {transaction}=await a.rpc.handle({action:'transaction',connection,scope:[store]});
  await expect(b.rpc.handle({action:'commit',transaction})).rejects.toMatchObject({name:'InvalidStateError'});
  await expect(a.rpc.handle({action:'request',transaction,operation:'constructor',args:[]})).rejects.toBeInstanceOf(TypeError);
  await expect(a.rpc.handle({action:'request',transaction,operation:'get',args:[store+1,encodeIDBKey(1)]})).rejects.toMatchObject({name:'NotFoundError'});
  await a.rpc.handle({action:'commit',transaction});
  await expect(a.rpc.handle({action:'commit',transaction})).rejects.toMatchObject({name:'InvalidStateError'});
 }finally{a.rpc.close();b.rpc.close();service.close();}
});
test('endpoint close during upgrade rolls back schema and unblocks another client',async()=>{
 const service=new IDBStorageService(),a=endpoint(service),b=endpoint(service);
 try{
  const pending=a.rpc.handle({action:'open',name:'db'}),rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});
  const event=await a.next();
  await a.rpc.handle({action:'request',transaction:event.transaction,operation:'createStore',args:['data']});
  a.rpc.close();await rejected;
  const reopened=await open(b);expect(reopened.version).toBe(1);
 }finally{a.rpc.close();b.rpc.close();service.close();}
});

test('renderer-supplied origin and partition fields cannot change the host-bound database identity',async()=>{
 const service=new IDBStorageService(),a=endpoint(service),b=endpoint(service,'https://other.test');
 try{
  await open(a);
  const pending=b.rpc.handle({action:'open',name:'db',origin:'https://example.test',partition:'default',filename:'/tmp/forbidden.sqlite'});
  const event=await b.next();expect(event.type).toBe('upgradeneeded');expect(event.oldVersion).toBe(0);
  await b.rpc.handle({action:'commit',transaction:event.transaction});
  const opened=await pending;expect(opened.version).toBe(1);
 }finally{a.rpc.close();b.rpc.close();service.close();}
});

test('open returns independent schema snapshots with lossless names and index metadata',async()=>{
 const service=new IDBStorageService(),e=endpoint(service);
 try{
  const pending=e.rpc.handle({action:'open',name:'db'}),event=await e.next();expect(event.schema).toEqual([]);
  const request=(operation,...args)=>e.rpc.handle({action:'request',transaction:event.transaction,operation,args});
  const id=await request('createStore','\ud800',{keyPath:'id',autoIncrement:true});
  const index=await request('createIndex',id,'tag',{keyPath:['a','b'],unique:true,multiEntry:false});
  await e.rpc.handle({action:'commit',transaction:event.transaction});
  const opened=await pending;
  expect(opened.schema).toEqual([{id,name:'\ud800',keyPath:'id',autoIncrement:true,indexes:[{id:index,name:'tag',keyPath:['a','b'],unique:true,multiEntry:false}]}]);
  opened.schema[0].indexes[0].keyPath.push('mutated');
  await e.rpc.handle({action:'close',connection:opened.connection});
  const again=await e.rpc.handle({action:'open',name:'db'});
  expect(again.schema[0].indexes[0].keyPath).toEqual(['a','b']);
 }finally{e.rpc.close();service.close();}
});

test('bulk writes enforce per-connection handles, scope, mode, typed payloads and transfer limits',async()=>{
 const service=new IDBStorageService(),a=endpoint(service),b=endpoint(service);
 try{
  const {connection,store}=await open(a);
  const row=[store,encodeIDBKey(1),Uint8Array.of(3),{overwrite:true}];
  const {transaction}=await a.rpc.handle({action:'transaction',connection,mode:'readwrite',scope:[store]});
  const send=(writes,e=a)=>e.rpc.handle({action:'putValues',transaction,writes});
  await expect(send([row,row],b)).rejects.toMatchObject({name:'InvalidStateError'});
  await expect(send(Array(33).fill(row))).rejects.toBeInstanceOf(TypeError);
  await expect(send([row,[store,null,new Uint8Array(256*1024),{overwrite:true}]])).rejects.toBeInstanceOf(TypeError);
  await expect(send([row,[store,null,5,{overwrite:true}]])).rejects.toBeInstanceOf(TypeError);
  const other=[store+1,...row.slice(1)];
  expect(await send([other,row])).toMatchObject({rows:[],error:{name:'NotFoundError'}});
  expect(await a.rpc.handle({action:'request',transaction,operation:'count',args:[store]})).toBe(0);
  await a.rpc.handle({action:'commit',transaction});
  const read=await a.rpc.handle({action:'transaction',connection,mode:'readonly',scope:[store]});
  const outcome=await a.rpc.handle({action:'putValues',transaction:read.transaction,writes:[row,row]});
  expect(outcome.rows).toEqual([]);
  expect(outcome.error.name).toBeDefined();
  expect(await a.rpc.handle({action:'request',transaction:read.transaction,operation:'count',args:[store]})).toBe(0);
  await a.rpc.handle({action:'commit',transaction:read.transaction});
 }finally{a.rpc.close();b.rpc.close();service.close()}
});
