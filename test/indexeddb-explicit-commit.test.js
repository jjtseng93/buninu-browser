import {test,expect} from 'bun:test';
import {IDBTransactionLifecycle} from '../lib/indexeddb/transaction-lifecycle.js';

function setup(fail=false){
 const tasks=[],events=[],calls=[],failure=new DOMException('duplicate','ConstraintError');
 const tx=new IDBTransactionLifecycle({
  transport:{request:async op=>{calls.push(op);if(fail&&op==='first')throw failure;return op;},commit:async()=>calls.push('commit'),abort:async()=>calls.push('abort')},
  queueTask:fn=>tasks.push(fn),event:type=>events.push(type),
 });
 const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
 const finish=async()=>{for(let i=0;i<12&&tx.state!=='finished';i++){await settle();const task=tasks.shift();if(task)task();}await settle();expect(tx.state).toBe('finished');expect(tasks).toHaveLength(0);};
 return {tx,finish,events,calls,failure};
}

test('explicit commit preserves queued writes when a later success listener throws a falsey value',async()=>{
 const s=setup(),seen=[];
 s.tx.request('first',[],()=>{seen.push('first');expect(s.tx.active).toBe(false);throw undefined;});
 s.tx.request('second',[],out=>seen.push(out.result));s.tx.commit();await s.finish();
 expect(seen).toEqual(['first','second']);expect(s.events).toEqual(['complete']);expect(s.calls).toEqual(['first','second','commit']);expect(s.tx.error).toBeNull();
});
test('commit called by the current success listener also prevents a subsequent listener throw from rolling back',async()=>{
 const s=setup();s.tx.request('first',[],()=>{s.tx.commit();return {threw:true};});s.tx.finishTask();await s.finish();
 expect(s.events).toEqual(['complete']);expect(s.calls).toEqual(['first','commit']);expect(s.tx.error).toBeNull();
});
test('running listener exceptions still abort even if an error default action was canceled',async()=>{
 for(const fail of [false,true]){
  const s=setup(fail);s.tx.request('first',[],()=>({threw:true,canceled:true}));s.tx.finishTask();await s.finish();
  expect(s.events).toEqual(['abort']);expect(s.calls).toEqual(['first','abort']);expect(s.tx.error.name).toBe('AbortError');
 }
});
test('backend failures after explicit commit abort even if the later error listener cancels or throws',async()=>{
 for(const response of [{},{canceled:true},{canceled:true,threw:true}]){
  const s=setup(true),seen=[];s.tx.request('first',[],out=>{seen.push(out.error.name);expect(s.tx.active).toBe(false);return response;});
  s.tx.request('second',[],out=>seen.push(out.error?.name??out.result));s.tx.commit();await s.finish();
  expect(seen).toEqual(['ConstraintError','AbortError']);expect(s.events).toEqual(['abort']);expect(s.calls).toEqual(['first','abort']);expect(s.tx.error).toBe(s.failure);
 }
});
test('running error cancellation permits completion while an uncanceled error aborts',async()=>{
 for(const canceled of [false,true]){
  const s=setup(true);s.tx.request('first',[],()=>({canceled}));s.tx.finishTask();await s.finish();
  expect(s.events).toEqual([canceled?'complete':'abort']);expect(s.calls).toEqual(['first',canceled?'commit':'abort']);expect(s.tx.error).toBe(canceled?null:s.failure);
 }
});
test('commit inside an error handler can retain handled requests and later queued work',async()=>{
 for(const threw of [false,true]){
  const s=setup(true),seen=[];s.tx.request('first',[],out=>{seen.push(out.error.name);expect(s.tx.active).toBe(true);s.tx.commit();return {canceled:true,threw};});
  s.tx.request('second',[],out=>seen.push(out.result));s.tx.finishTask();await s.finish();
  expect(seen).toEqual(['ConstraintError','second']);expect(s.events).toEqual(['complete']);expect(s.calls).toEqual(['first','second','commit']);expect(s.tx.error).toBeNull();
 }
});

test('a commit failure retains the original exception when the host already discarded the transaction',async()=>{
 const cause=new DOMException('full','QuotaExceededError');
 let tx;
 const error=await new Promise(resolve=>{
  tx=new IDBTransactionLifecycle({
   transport:{commit:async()=>{throw cause},abort:async()=>{throw new DOMException('closed','InvalidStateError')}},
   queueTask:queueMicrotask,event:(_type,error)=>resolve(error),
  });
  tx.commit();
 });
 expect(error).toBe(cause);
 expect(tx.error).toBe(cause);
});
