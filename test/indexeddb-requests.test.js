import {test,expect,afterEach} from 'bun:test';
import {createIDBRequests} from '../lib/indexeddb/requests.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
const windows=[];
afterEach(()=>{for(const window of windows.splice(0))window.happyDOM.close();});
function interfaces(){
 const {window}=parseHTMLDocument('<!doctype html><body>');windows.push(window);
 const reported=[];let targets;const global={TypeError,DOMException};
 const realm=new BindingRealm(window,{pageGlobal:()=>global,call:(fn,self,args)=>{try{return Reflect.apply(fn,self,args);}catch(error){reported.push(error);}},targetOf:real=>targets.targetOf(real)});
 realm.inputValueIntrinsics=global;
 const events=eventConstructors(realm);targets=eventTargetConstructor(realm);
 return {...createIDBRequests({EventTarget:targets.EventTarget,Event:events.Event,
  defineHandler:targets.defineHandler,setParent:targets.setParent,dispatch:targets.dispatchTrustedResult,global:()=>global}),Event:events.Event,EventTarget:targets.EventTarget,setParent:targets.setParent,reported};
}
test('pending request hides result/error and success publishes values before dispatch',()=>{
 const api=interfaces(),source={},transaction=new api.EventTarget();const c=api.create({source,transaction}),r=c.request;
 expect(r instanceof api.IDBRequest).toBe(true);expect(r instanceof api.EventTarget).toBe(true);
 expect(r.readyState).toBe('pending');expect(r.source).toBe(source);expect(r.transaction).toBe(transaction);
 expect(()=>r.result).toThrow(expect.objectContaining({name:'InvalidStateError'}));
 expect(()=>r.error).toThrow(expect.objectContaining({name:'InvalidStateError'}));
 let seen;r.onsuccess=e=>{seen=[e.target===r,r.readyState,r.result,r.error,e.bubbles,e.cancelable];};
 c.succeed(42);expect(seen).toEqual([true,'done',42,null,false,false]);
 expect(()=>new api.IDBRequest()).toThrow(TypeError);
 expect(()=>Object.getOwnPropertyDescriptor(api.IDBRequest.prototype,'result').get.call({})).toThrow(TypeError);
});
test('error requests expose their exception and report cancellation to transaction default action',()=>{
 const api=interfaces(),c=api.create(),error=new DOMException('duplicate','ConstraintError');
 let observed;c.request.onerror=e=>{observed=[c.request.error,c.request.result,e.bubbles,e.cancelable];e.preventDefault();};
 expect(c.fail(error).canceled).toBe(true);expect(observed).toEqual([error,undefined,true,true]);
 c.request.onerror=null;expect(c.fail(error).canceled).toBe(false);
});
test('cursor request reuse resets ready state without changing source or transaction',()=>{
 const api=interfaces(),source={},transaction=new api.EventTarget(),c=api.create({source,transaction});
 c.succeed('cursor');c.pending();expect(c.request.readyState).toBe('pending');expect(()=>c.request.result).toThrow();
 expect(c.request.source).toBe(source);expect(c.request.transaction).toBe(transaction);
 c.succeed(null);expect(c.request.result).toBeNull();expect(c.request.error).toBeNull();
});
test('open requests retain upgrade result and transaction until explicitly detached',()=>{
 const api=interfaces(),c=api.create({open:true}),db={},tx={};
 expect(c.request instanceof api.IDBOpenDBRequest).toBe(true);expect(c.request instanceof api.IDBRequest).toBe(true);
 expect(c.request.source).toBeNull();expect(c.request.transaction).toBeNull();
 c.setResult(db);c.setTransaction(tx);let seen;
 c.request.onupgradeneeded=()=>{seen=[c.request.result,c.request.transaction,c.request.readyState];};
 c.dispatch(new api.Event('upgradeneeded'));expect(seen).toEqual([db,tx,'done']);
 c.setTransaction(null);c.succeed(db);expect(c.request.transaction).toBeNull();
 expect(Object.prototype.toString.call(c.request)).toBe('[object IDBOpenDBRequest]');
 expect(()=>new api.IDBOpenDBRequest()).toThrow(TypeError);
});

test('request notifications use trusted internal dispatch and preserve handler replacement order',()=>{
 const api=interfaces(),c=api.create(),seen=[];
 c.request.onsuccess=()=>seen.push('old');
 c.request.addEventListener('success',e=>seen.push(['listener',e.isTrusted,e.target===c.request]));
 c.request.onsuccess=e=>seen.push(['replacement',e.isTrusted,e.target===c.request]);
 c.request.dispatchEvent=()=>{throw Error('page override');};
 c.succeed(1);expect(seen).toEqual([['replacement',true,true],['listener',true,true]]);
});

test('request errors traverse transaction and database with one stable target and cancellation',()=>{
 const api=interfaces(),db=new api.EventTarget(),tx=new api.EventTarget();api.setParent(tx,db);
 const c=api.create({transaction:tx}),order=[];
 for(const [name,target] of [['db',db],['tx',tx],['request',c.request]]){
  if(name!=='request')target.addEventListener('error',e=>order.push([name,'capture',e.eventPhase,e.target===c.request,e.currentTarget===target]),true);
  target.addEventListener('error',e=>{order.push([name,'bubble',e.eventPhase,e.target===c.request,e.currentTarget===target]);if(name==='db')e.preventDefault();});
 }
 expect(c.fail(new DOMException('duplicate','ConstraintError')).canceled).toBe(true);
 expect(order).toEqual([
  ['db','capture',1,true,true],['tx','capture',1,true,true],['request','bubble',2,true,true],['tx','bubble',3,true,true],['db','bubble',3,true,true],
 ]);
 expect(()=>api.setParent(db,tx)).toThrow(TypeError);
 expect(c.request.parentNode).toBeUndefined();expect(tx.parentNode).toBeUndefined();
});
test('request propagation stop retains error default action and open requests have no parent',()=>{
 const api=interfaces(),db=new api.EventTarget(),tx=new api.EventTarget();api.setParent(tx,db);
 const c=api.create({transaction:tx}),events=[];
 tx.addEventListener('error',e=>{events.push('tx');e.stopPropagation();});db.addEventListener('error',()=>events.push('db'));
 expect(c.fail(new DOMException('bad','DataError')).canceled).toBe(false);expect(events).toEqual(['tx']);
 const open=api.create({open:true});open.setTransaction(tx);
 expect(open.fail(new DOMException('bad','AbortError')).canceled).toBe(false);expect(events).toEqual(['tx']);
});

test('platform event parents survive author parentNode properties and detach internally',()=>{
 const api=interfaces(),db=new api.EventTarget(),tx=new api.EventTarget();api.setParent(tx,db);
 const c=api.create({transaction:tx}),events=[];
 for(const target of [db,tx,c.request])Object.defineProperty(target,'parentNode',{get(){throw Error('author parentNode');}});
 db.addEventListener('error',event=>{events.push('db');event.preventDefault();});
 expect(c.fail(new DOMException('bad','DataError')).canceled).toBe(true);
 expect(events).toEqual(['db']);expect(()=>api.setParent(db,tx)).toThrow(TypeError);
 api.setParent(tx,null);
 expect(c.fail(new DOMException('bad','DataError')).canceled).toBe(false);
 expect(events).toEqual(['db']);
});

test('request listener failures are reported even if canceled; nested event errors are separate',()=>{
 const api=interfaces(),c=api.create(),error=new Error('listener failed');
 c.request.onerror=e=>{e.preventDefault();throw error;};
 const result=c.fail(new DOMException('bad','ConstraintError'));
 expect(result.canceled).toBe(true);expect(result.threw).toBe(true);expect(api.reported).toEqual([error]);
 const unrelated=new api.EventTarget(),nestedError=new Error('nested');
 unrelated.addEventListener('nested',()=>{throw nestedError;});
 c.request.onerror=()=>unrelated.dispatchEvent(new api.Event('nested'));
 const nested=c.fail(new DOMException('bad','DataError'));
 expect(nested.threw).toBe(false);expect(api.reported).toEqual([error,nestedError]);
});

test('throwing a falsy value still marks the request event as failed',()=>{
 const api=interfaces(),c=api.create();
 c.request.onsuccess=()=>{throw undefined;};
 expect(c.succeed(1).threw).toBe(true);expect(api.reported).toEqual([undefined]);
});

test('storage success defers deserialization to result and never fires error for an unreadable value',()=>{
 const api=interfaces(),c=api.create(),r=c.request;
 let reads=0,events=[];
 r.onsuccess=()=>events.push('success');
 r.onerror=()=>events.push('error');
 c.succeed(undefined,()=>{reads++;throw new DOMException('Not exposed','DataCloneError');});
 expect([r.readyState,r.error,reads,events]).toEqual(['done',null,0,['success']]);
 for(let i=0;i<2;i++)expect(()=>r.result).toThrow(expect.objectContaining({name:'DataCloneError'}));
 expect(r.error).toBeNull();
 c.pending();
 const value={};
 c.succeed(undefined,()=>{reads++;return value});
 expect(r.result).toBe(value);expect(r.result).toBe(value);
 expect(reads).toBe(3);expect(events).toEqual(['success','success']);
});
