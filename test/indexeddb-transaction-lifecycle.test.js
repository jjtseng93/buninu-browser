import {test,expect} from 'bun:test';
import {IDBTransactionLifecycle} from '../lib/indexeddb/transaction-lifecycle.js';
function setup(transport={}){
 const tasks=[],events=[],calls=[];
 const tx=new IDBTransactionLifecycle({transport:{request:async(op)=>{calls.push(op);return op;},commit:async()=>calls.push('commit'),abort:async()=>calls.push('abort'),...transport},queueTask:fn=>tasks.push(fn),event:type=>events.push(type)});
 const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
 const task=async()=>{await settle();const fn=tasks.shift();expect(typeof fn).toBe('function');fn();await settle();};
 return {tx,tasks,events,calls,settle,task};
}
test('request success can append work and cleanup commits only after the final event',async()=>{
 const s=setup(),{tx}=s;const results=[];
 tx.request('first',[],out=>{
  expect(tx.active).toBe(true);results.push(out.result);
  tx.request('second',[],out=>results.push(out.result));
  // The renderer may invoke its cleanup hook while dispatch is unwinding.
  tx.finishTask();expect(s.calls).toEqual(['first']);
 });
 tx.finishTask();expect(()=>tx.request('outside',[],()=>{})).toThrow('inactive');
 await s.task();expect(results).toEqual(['first']);expect(s.calls).toEqual(['first','second']);
 await s.task();expect(results).toEqual(['first','second']);expect(s.calls).toEqual(['first','second','commit']);
 await s.task();expect(s.events).toEqual(['complete']);expect(tx.state).toBe('finished');
 tx.finishTask();await s.settle();expect(s.calls.filter(x=>x==='commit')).toHaveLength(1);
});
test('canceled request error continues; uncanceled error aborts remaining requests in order',async()=>{
 for(const canceled of [false,true]){
  const failure=new DOMException('duplicate','ConstraintError'),received=[];
  const s=setup({request:async op=>{if(op==='bad')throw failure;return op;}});
  s.tx.request('bad',[],out=>{received.push(out.error.name);return {canceled};});
  s.tx.request('next',[],out=>received.push(out.error?.name??out.result));s.tx.finishTask();
  await s.task();await s.task();await s.task();
  expect(received).toEqual(canceled?['ConstraintError','next']:['ConstraintError','AbortError']);
  expect(s.events).toEqual([canceled?'complete':'abort']);
  expect(s.tx.error).toBe(canceled?null:failure);
 }
});
test('explicit commit forbids additional requests even inside success handlers',async()=>{
 const s=setup();s.tx.request('first',[],()=>{
  expect(s.tx.active).toBe(false);expect(()=>s.tx.request('late',[],()=>{})).toThrow('inactive');
 });s.tx.commit();expect(()=>s.tx.abort()).toThrow('finished');
 await s.task();await s.task();expect(s.events).toEqual(['complete']);
});
test('listener exception rolls back even when an error event was canceled',async()=>{
 const s=setup();s.tx.request('first',[],()=>({canceled:true,threw:new Error('listener')}));s.tx.finishTask();
 await s.task();await s.task();expect(s.events).toEqual(['abort']);expect(s.tx.error.name).toBe('AbortError');
 expect(s.calls).toEqual(['first','abort']);
});
test('abort ignores late transport replies and sends errors before the abort event',async()=>{
 let resolve;const s=setup({request:()=>new Promise(r=>{resolve=r;})});const received=[];
 s.tx.request('first',[],out=>received.push(out.error.name));s.tx.request('second',[],out=>received.push(out.error.name));
 s.tx.finishTask();await s.settle();s.tx.abort();resolve('stale');await s.settle();
 await s.task();await s.task();await s.task();
 expect(received).toEqual(['AbortError','AbortError']);expect(s.events).toEqual(['abort']);expect(s.tx.error).toBeNull();expect(s.tasks).toHaveLength(0);
});
test('an empty transaction commits after creating task cleanup',async()=>{
 const s=setup();await s.settle();expect(s.calls).toEqual([]);
 s.tx.finishTask();await s.task();expect(s.calls).toEqual(['commit']);expect(s.events).toEqual(['complete']);
});

test('request lifecycle commits or rolls back real SQLite writes according to error default action',async()=>{
 const {SQLiteIDBStore}=await import('../lib/indexeddb/sqlite-store.js');
 const {IDBTransactionQueue}=await import('../lib/indexeddb/transaction-queue.js');
 const {encodeIDBKey}=await import('../lib/indexeddb/keys.js');
 for(const canceled of [false,true]){
  const store=new SQLiteIDBStore(),queue=new IDBTransactionQueue(store);
  try{
   const upgrade=queue.enqueue({mode:'versionchange'});
   const id=await upgrade.request('createStore','records');await upgrade.commit();
   const transport=queue.enqueue({mode:'readwrite',scope:[id]});
   let completed;const done=new Promise(resolve=>{completed=resolve;});
   const tx=new IDBTransactionLifecycle({transport,queueTask:fn=>setTimeout(fn,0),event:completed});
   const received=[],key=encodeIDBKey(1),value=new Uint8Array([3]);
   tx.request('put',[id,key,value],out=>received.push(out.error?.name??'stored'));
   tx.request('put',[id,key,value,{overwrite:false}],out=>{received.push(out.error.name);return {canceled};});
   tx.request('put',[id,encodeIDBKey(2),value],out=>received.push(out.error?.name??'stored'));
   tx.finishTask();expect(await done).toBe(canceled?'complete':'abort');
   const read=queue.enqueue({scope:[id]});expect(await read.request('count',id)).toBe(canceled?2:0);await read.commit();
   expect(received).toEqual(['stored','ConstraintError',canceled?'stored':'AbortError']);
  }finally{queue.close();}
 }
});

test('commit failure aborts rather than reporting completion or exposing backing-store details',async()=>{
 const failure=Object.assign(new Error('disk path /private/data.sqlite'),{name:'SQLiteError',code:'SQLITE_FULL'});
 const s=setup({commit:async()=>{throw failure;}});s.tx.finishTask();
 await s.task();expect(s.events).toEqual(['abort']);expect(s.tx.error.name).toBe('QuotaExceededError');
 expect(s.tx.error.message).not.toContain('/private');expect(s.tasks).toHaveLength(0);
});

test('pre-task idle work cannot use a transaction or race its request delivery', async () => {
 for (const abort of [false, true]) {
  const tasks = [], seen = [];
  let before = true;
  const tx = new IDBTransactionLifecycle({
   transport: {request: async () => 1, commit: async () => {}, abort: async () => {}},
   queueTask: fn => tasks.push(fn),
   runTask(fn) {
    if (before) {
     before = false;
     seen.push(tx.active);
     if (abort) tx.abort();
    }
    const response = fn();
    seen.push(tx.active); // synchronous microtask checkpoint
    return response;
   },
  });
  tx.request('read', [], result => seen.push(result.aborted ? 'aborted' : 'success'));
  tx.finishTask();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  tasks.shift()();
  expect(tx.active).toBe(false);
  if (abort) {
   for (let i = 0; i < 8; i++) await Promise.resolve();
   tasks.shift()();
  }
  expect(seen).toEqual(abort ? [false, false, 'aborted', false] : [false, 'success', true]);
 }
});
