import {test,expect,afterEach} from 'bun:test';
import {createIDBRequests} from '../lib/indexeddb/requests.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
const windows=[];
afterEach(()=>{for(const window of windows.splice(0))window.happyDOM.close();});
function interfaces(){
 const {window}=parseHTMLDocument('<!doctype html><body>');windows.push(window);
 let targets;const global={TypeError,DOMException};
 const realm=new BindingRealm(window,{pageGlobal:()=>global,call:(fn,self,args)=>Reflect.apply(fn,self,args),targetOf:real=>targets.targetOf(real)});
 realm.inputValueIntrinsics=global;
 const events=eventConstructors(realm);targets=eventTargetConstructor(realm);
 return {...createIDBRequests({EventTarget:targets.EventTarget,Event:events.Event,
  defineHandler:targets.defineHandler,dispatch:targets.dispatchTrusted,global:()=>global}),Event:events.Event,EventTarget:targets.EventTarget};
}
test('pending request hides result/error and success publishes values before dispatch',()=>{
 const api=interfaces(),source={},transaction={};const c=api.create({source,transaction}),r=c.request;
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
 const {create}=interfaces(),source={},transaction={},c=create({source,transaction});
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
