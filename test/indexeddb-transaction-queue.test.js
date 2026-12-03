import {test,expect} from 'bun:test';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {IDBTransactionQueue} from '../lib/indexeddb/transaction-queue.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const data=n=>new Uint8Array([n]);
function fixture(){const db=new SQLiteIDBStore();db.begin('versionchange');const a=db.createStore('a',{autoIncrement:true}),b=db.createStore('b');const index=db.createIndex(b,'idx',{keyPath:'id'});db.commit();return {queue:new IDBTransactionQueue(db),a,b,index};}

test('SQLite transaction queue preserves creation order and runs requests before commit',async()=>{
 const {queue,a}=fixture();
 try{
  const first=queue.enqueue({mode:'readwrite',scope:[a]}),second=queue.enqueue({scope:[a]});
  const write=first.request('put',a,key(1),data(7)),read=second.request('get',a,key(1));
  let secondStarted=false;second.ready.then(()=>{secondStarted=true;});
  await write;expect(secondStarted).toBe(false);expect(first.state).toBe('active');
  await first.commit();expect((await read).value[0]).toBe(7);await second.commit();
  expect(first.state).toBe('finished');await expect(first.request('count',a)).rejects.toMatchObject({name:'TransactionInactiveError'});
 }finally{queue.close();}
});
test('aborting active or queued work rejects pending requests and restores generated keys',async()=>{
 const {queue,a}=fixture();
 try{
  const first=queue.enqueue({mode:'readwrite',scope:[a],owner:'dead'});await first.ready;
  expect((await first.request('put',a,null,data(1))).generated).toBe(1);
  const queued=queue.enqueue({mode:'readwrite',scope:[a],owner:'dead'});
  const rejected=queued.request('put',a,null,data(2));const result=expect(rejected).rejects.toMatchObject({name:'AbortError'});
  queue.abortOwner('dead');await result;expect(first.state).toBe('aborted');expect(queued.state).toBe('aborted');
  const next=queue.enqueue({mode:'readwrite',scope:[a]});expect((await next.request('put',a,null,data(3))).generated).toBe(1);await next.commit();
 }finally{queue.close();}
});
test('scope and operation validation cannot cross stores, mutate schema or escape the storage interface',async()=>{
 const {queue,a,b,index}=fixture();
 try{
  const tx=queue.enqueue({mode:'readwrite',scope:[a]});
  await expect(tx.request('get',b,key(1))).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('scanIndex',index)).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('countIndex',index)).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('seekIndex',index)).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('seekStore',b)).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('putValue',b,key(1),data(1))).rejects.toMatchObject({name:'NotFoundError'});
  await expect(tx.request('createValueIndex',a,'bad',{keyPath:'x'})).rejects.toMatchObject({name:'InvalidStateError'});
  await expect(tx.request('createStore','bad')).rejects.toMatchObject({name:'InvalidStateError'});
  await expect(tx.request('close')).rejects.toBeInstanceOf(TypeError);
  await expect(tx.request('constructor')).rejects.toBeInstanceOf(TypeError);
  await tx.request('put',a,key(1),data(2));await tx.commit();
  const read=queue.enqueue({scope:[a]});await expect(read.request('put',a,key(2),data(3))).rejects.toThrow('Read-only');
  await expect(read.request('putValue',a,key(2),data(3))).rejects.toThrow('Read-only');
  expect(await read.request('count',a)).toBe(1);await read.commit();
 }finally{queue.close();}
});
test('failed requests can be handled before commit and queue close rejects unstarted work',async()=>{
 const {queue,a}=fixture();
 const tx=queue.enqueue({mode:'readwrite',scope:[a]});
 await tx.request('put',a,key(1),data(1),{overwrite:false});
 await expect(tx.request('put',a,key(1),data(2),{overwrite:false})).rejects.toThrow();
 const put=tx.request('put',a,key(2),data(3)),commit=tx.commit();
 await put;await commit;
 const next=queue.enqueue({scope:[a]}),last=queue.enqueue({scope:[a]});
 expect(await next.request('count',a)).toBe(2);
 const pending=last.request('count',a),failure=expect(pending).rejects.toMatchObject({name:'AbortError'});
 queue.close();await failure;expect(()=>queue.enqueue({scope:[a]})).toThrow('closed');
});
