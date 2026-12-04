import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {IDBTransactionQueue} from '../lib/indexeddb/transaction-queue.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const data=n=>new Uint8Array([n]);
const turn=async()=>{for(let i=0;i<24;i++)await Promise.resolve();};
function fixture({persisted=false,hooks={}}={}){
 const directory=persisted?mkdtempSync(join(tmpdir(),'idb-scopes-')):null;
 const backing=new SQLiteIDBStore(directory?join(directory,'db.sqlite'):':memory:');
 backing.begin('versionchange');
 const a=backing.createStore('a',{autoIncrement:true}),b=backing.createStore('b'),c=backing.createStore('c');
 const index=backing.createIndex(a,'index',{keyPath:'tag'});
 backing.put(a,key(0),data(3));backing.put(b,key(0),data(4));backing.commit();
 const store=new Proxy(backing,{get(object,name){if(Object.hasOwn(hooks,name))return hooks[name];const value=Reflect.get(object,name,object);return typeof value==='function'?value.bind(object):value;}});
 const queue=new IDBTransactionQueue(store);
 return {backing,queue,a,b,c,index,close(){queue.close();if(directory)rmSync(directory,{recursive:true,force:true});}};
}

test('private memory readonly transactions with the same scope both make progress before either commits',async()=>{
 const f=fixture();try{
  expect(f.backing.concurrentScopes).toBe(true);
  const one=f.queue.enqueue({scope:[f.a]}),two=f.queue.enqueue({scope:[f.a]});
  expect(await Promise.all([one.request('count',f.a),two.request('count',f.a)])).toEqual([1,1]);
  expect([one.state,two.state]).toEqual(['active','active']);await one.commit();
  expect(await two.request('count',f.a)).toBe(1);await two.commit();
 }finally{f.close();}
},5000);

test('unrelated readonly work bypasses an active and waiting writer without reordering the writers',async()=>{
 const f=fixture();try{
  const first=f.queue.enqueue({mode:'readwrite',scope:[f.a]}),second=f.queue.enqueue({mode:'readwrite',scope:[f.a]});
  await first.request('put',f.a,key(1),data(7));let secondStarted=false;second.ready.then(()=>secondStarted=true);
  const reader=f.queue.enqueue({scope:[f.b]});expect((await reader.request('get',f.b,key(0))).value[0]).toBe(4);
  expect(secondStarted).toBe(false);await reader.commit();await first.commit();
  expect((await second.request('get',f.a,key(1))).value[0]).toBe(7);await second.request('put',f.a,key(1),data(8));await second.commit();
  const check=f.queue.enqueue({scope:[f.a]});expect((await check.request('get',f.a,key(1))).value[0]).toBe(8);await check.commit();
 }finally{f.close();}
},5000);

test('a pending conflicting writer prevents later readers from overtaking it',async()=>{
 const f=fixture();try{
  const first=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await first.ready;
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.b]}),reader=f.queue.enqueue({scope:[f.b]});
  let started=false;reader.ready.then(()=>started=true);const read=reader.request('get',f.b,key(0));
  await turn();expect(writer.state).toBe('pending');expect(started).toBe(false);await first.commit();
  await writer.request('put',f.b,key(0),data(9));expect(started).toBe(false);await writer.commit();
  expect((await read).value[0]).toBe(9);await reader.commit();
 }finally{f.close();}
},5000);

test('mixed readonly A, writer A+B and readonly B+C retain transitive creation order',async()=>{
 const f=fixture();try{
  const first=f.queue.enqueue({scope:[f.a]});await first.request('count',f.a);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a,f.b]}),last=f.queue.enqueue({scope:[f.b,f.c]});
  const pending=last.request('get',f.b,key(0));await turn();expect(writer.state).toBe('pending');expect(last.state).toBe('pending');
  await first.commit();await writer.request('put',f.b,key(0),data(11));expect(last.state).toBe('pending');await writer.commit();
  expect((await pending).value[0]).toBe(11);await last.commit();
 }finally{f.close();}
},5000);

test('logical readonly permissions and scope checks survive sharing a physical writer',async()=>{
 const f=fixture();try{
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));
  const reader=f.queue.enqueue({scope:[f.b]});await reader.ready;
  for(const [operation,args]of [['put',[f.b,key(1),data(9)]],['putValue',[f.b,key(1),data(9)]],['delete',[f.b,null]]])
   await expect(reader.request(operation,...args)).rejects.toThrow('Read-only');
  for(const [operation,args]of [['get',[f.a,key(1)]],['scanIndex',[f.index]],['seekIndex',[f.index]],['countIndex',[f.index]]])
   await expect(reader.request(operation,...args)).rejects.toMatchObject({name:'NotFoundError'});
  await expect(reader.request('createStore','bad')).rejects.toMatchObject({name:'InvalidStateError'});
  await expect(reader.request('close')).rejects.toBeInstanceOf(TypeError);
  const sibling=f.queue.enqueue({scope:[f.b]});expect(await sibling.request('count',f.b)).toBe(1);
  reader.abort();await expect(reader.done).rejects.toMatchObject({name:'AbortError'});
  expect(writer.state).toBe('active');expect(await sibling.request('count',f.b)).toBe(1);await writer.commit();
  expect(await sibling.request('count',f.b)).toBe(1);await sibling.commit();
 }finally{f.close();}
},5000);

test('writer rollback restores keys and indexes while disjoint readers survive physical restarts',async()=>{
 const f=fixture();try{
  const reader=f.queue.enqueue({scope:[f.b]});expect((await reader.request('get',f.b,key(0))).value[0]).toBe(4);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});
  expect((await writer.request('put',f.a,null,data(7),{indexKeys:[{indexId:f.index,keys:[key('fresh')]}]})).generated).toBe(1);
  writer.abort();await expect(writer.done).rejects.toMatchObject({name:'AbortError'});
  expect((await reader.request('get',f.b,key(0))).value[0]).toBe(4);
  const next=f.queue.enqueue({mode:'readwrite',scope:[f.a]});expect(await next.request('countIndex',f.index)).toBe(0);
  expect((await next.request('put',f.a,null,data(8))).generated).toBe(1);await next.commit();
  expect((await reader.request('get',f.b,key(0))).value[0]).toBe(4);await reader.commit();
 }finally{f.close();}
},5000);

test('disconnecting one owner aborts its writer and readers without canceling other readers',async()=>{
 const f=fixture();try{
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a],owner:'dead'});await writer.request('put',f.a,key(1),data(7));
  const dead=f.queue.enqueue({scope:[f.b],owner:'dead'}),live=f.queue.enqueue({scope:[f.b],owner:'live'});
  await Promise.all([dead.request('count',f.b),live.request('count',f.b)]);f.queue.abortOwner('dead');
  await expect(writer.done).rejects.toMatchObject({name:'AbortError'});await expect(dead.done).rejects.toMatchObject({name:'AbortError'});
  expect(await live.request('count',f.b)).toBe(1);await live.commit();
  const check=f.queue.enqueue({scope:[f.a]});expect(await check.request('get',f.a,key(1))).toBeNull();await check.commit();
 }finally{f.close();}
},5000);

test('a writer COMMIT remains successful when restarting surviving readers fails',async()=>{
 const marker=new Error('read restart failed'),hooks={};const f=fixture({hooks});let fail=false,saved;
 hooks.begin=mode=>{if(mode==='readonly'&&fail)throw marker;return f.backing.begin(mode);};
 hooks.close=()=>{if(f.backing.mode===null){f.backing.begin('readonly');saved=f.backing.get(f.a,key(1))?.value[0];f.backing.commit();}f.backing.close();};
 try{
  const reader=f.queue.enqueue({scope:[f.b]});await reader.request('count',f.b);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));fail=true;
  await writer.commit();await writer.done;expect(writer.state).toBe('finished');expect(saved).toBe(7);
  await expect(reader.done).rejects.toBe(marker);expect(()=>f.queue.enqueue({scope:[f.a]})).toThrow('closed');
 }finally{f.close();}
},5000);

test('writer begin failure after a physical read restart fails closed for all logical entries',async()=>{
 const marker=new Error('write begin failed'),hooks={};const f=fixture({hooks});
 hooks.begin=mode=>{if(mode==='readwrite')throw marker;return f.backing.begin(mode);};
 try{
  const reader=f.queue.enqueue({scope:[f.b]});await reader.request('count',f.b);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});
  await expect(writer.ready).rejects.toBe(marker);await expect(reader.done).rejects.toBe(marker);
  expect(()=>f.queue.enqueue({scope:[f.b]})).toThrow('closed');
 }finally{f.close();}
},5000);

test('failed writer COMMIT rolls back only that writer and keeps surviving reader scopes usable',async()=>{
 const marker=new Error('commit failed'),hooks={};const f=fixture({hooks});let fail=true;
 hooks.commit=()=>{if(f.backing.mode==='readwrite'&&fail){fail=false;throw marker;}return f.backing.commit();};
 try{
  const reader=f.queue.enqueue({scope:[f.b]});await reader.request('count',f.b);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));
  await expect(writer.commit()).rejects.toBe(marker);await expect(writer.done).rejects.toBe(marker);
  expect(await reader.request('count',f.b)).toBe(1);await reader.commit();
  const check=f.queue.enqueue({scope:[f.a]});expect(await check.request('get',f.a,key(1))).toBeNull();await check.commit();
 }finally{f.close();}
},5000);

test('physical rollback failure closes every logical scope instead of reusing uncertain SQL state',async()=>{
 const marker=new Error('rollback failed'),hooks={};const f=fixture({hooks});let closed=0;
 hooks.rollback=()=>{throw marker;};hooks.close=()=>{closed++;f.backing.close();};
 try{
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));
  const reader=f.queue.enqueue({scope:[f.b]});await reader.request('count',f.b);writer.abort();
  await expect(writer.done).rejects.toBe(marker);await expect(reader.done).rejects.toBe(marker);expect(closed).toBe(1);
  expect(()=>f.queue.enqueue({scope:[f.a]})).toThrow('closed');
 }finally{f.close();}
},5000);

test('versionchange remains exclusive and blocks later unrelated readers',async()=>{
 const f=fixture();try{
  const first=f.queue.enqueue({scope:[f.a]});await first.request('count',f.a);
  const upgrade=f.queue.enqueue({mode:'versionchange'}),last=f.queue.enqueue({scope:[f.b]});
  const read=last.request('count',f.b);await turn();expect(upgrade.state).toBe('pending');expect(last.state).toBe('pending');
  await first.commit();await upgrade.ready;await upgrade.request('createStore','new');expect(last.state).toBe('pending');await upgrade.commit();
  expect(await read).toBe(1);await last.commit();
 }finally{f.close();}
},5000);

test('persisted stores retain FIFO isolation rather than enabling memory-only multiplexing',async()=>{
 const f=fixture({persisted:true});try{
  expect(f.backing.concurrentScopes).toBe(false);
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));
  const reader=f.queue.enqueue({scope:[f.b]});const read=reader.request('count',f.b);await turn();expect(reader.state).toBe('pending');
  await writer.commit();expect(await read).toBe(1);await reader.commit();
  const first=f.queue.enqueue({scope:[f.a]});await first.ready;const next=f.queue.enqueue({scope:[f.b]});await turn();expect(next.state).toBe('pending');
  await first.commit();await next.ready;await next.commit();
 }finally{f.close();}
},5000);


test('SQLite automatic rollback makes all logical scopes fail closed',async()=>{
 const marker=new Error('SQL auto rollback'),hooks={};const f=fixture({hooks});let fail=false;
 hooks.count=(...args)=>{if(fail){f.backing.rollback();throw marker;}return f.backing.count(...args);};
 try{
  const writer=f.queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('put',f.a,key(1),data(7));
  const reader=f.queue.enqueue({scope:[f.b]});await reader.request('count',f.b);fail=true;
  await expect(reader.request('count',f.b)).rejects.toBe(marker);
  await expect(writer.done).rejects.toBe(marker);await expect(reader.done).rejects.toBe(marker);
  expect(()=>f.queue.enqueue({scope:[f.a]})).toThrow('closed');
 }finally{f.close();}
},5000);
