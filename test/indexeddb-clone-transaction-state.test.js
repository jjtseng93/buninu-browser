import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
import {IDBHostEndpoint} from '../lib/indexeddb/host-endpoint.js';
import {createIDBPageAPI} from '../lib/indexeddb/page-api.js';
import {IDBTransactionLifecycle} from '../lib/indexeddb/transaction-lifecycle.js';

function setup(){
 const {window}=parseHTMLDocument('<!doctype html>'),service=new IDBStorageService();let targets,api;
 const global={TypeError,DOMException};
 const realm=new BindingRealm(window,{pageGlobal:()=>global,targetOf:real=>targets.targetOf(real),call:(fn,self,args)=>Reflect.apply(fn,self,args)});
 realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);const {Event}=eventConstructors(realm);
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://clone-state.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>endpoint.handle(structuredClone(message)),queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const finished=tx=>new Promise(resolve=>{tx.oncomplete=()=>resolve('complete');tx.onabort=()=>resolve('abort');});
const exception=fn=>{try{fn();return null;}catch(error){return error;}};
async function database(f){
 const open=f.indexedDB.open('db');open.onupgradeneeded=()=>{
  const s=open.result.createObjectStore('data',{keyPath:'id'});s.createIndex('id','id');s.add({id:'original'});
  open.result.createObjectStore('other');
 };return result(open);
}

for(const method of ['add','put','update'])test(`${method} clones with only its own transaction inactive and restores activity before enqueuing`,async()=>{
 const f=setup();
 try{
  const db=await database(f),tx=db.transaction('data','readwrite'),done=finished(tx),store=tx.objectStore('data'),index=store.index('id');
  const errors=[];let reads=0,otherDone,writeDone,otherRead;
  const key=method==='update'?'original':'new';
  const write=cursor=>{
   const other=db.transaction('other');otherDone=finished(other);
   const value={get id(){
    reads++;
    errors.push(exception(()=>store.get('original'))?.name,exception(()=>index.get('original'))?.name,exception(()=>tx.commit())?.name);
    otherRead=result(other.objectStore('other').get('anything'));
    return key;
   }};
   const request=cursor?cursor.update(value):store[method](value);
   writeDone=result(request);store.add({id:'after'});
  };
  if(method==='update')store.openCursor().onsuccess=event=>write(event.target.result);else write();
  expect(await done).toBe('complete');expect(await writeDone).toBe(key);expect(await otherDone).toBe('complete');expect(await otherRead).toBeUndefined();
  expect(reads).toBe(1);expect(errors).toEqual(['TransactionInactiveError','TransactionInactiveError','InvalidStateError']);
  const read=db.transaction('data'),readDone=finished(read);
  const records=await result(read.objectStore('data').getAll());await readDone;
  expect(records).toEqual(method==='update'?[{id:'after'},{id:'original'}]:[{id:'after'},{id:'new'},{id:'original'}]);
 }finally{f.close();}
});

test('failed clone restores activity and preserves the original getter exception',async()=>{
 const f=setup();
 try{
  const db=await database(f),tx=db.transaction('data','readwrite'),done=finished(tx),store=tx.objectStore('data'),sentinel={reason:'getter'};
  const states=[];
  expect(exception(()=>store.put({get id(){states.push(exception(()=>store.get('original'))?.name);throw sentinel;}}))).toBe(sentinel);
  expect(exception(()=>store.add({id:'bad',uncloneable:()=>{}}))?.name).toBe('DataCloneError');
  const saved=result(store.put({id:'saved'}));expect(await saved).toBe('saved');expect(await done).toBe('complete');
  expect(states).toEqual(['TransactionInactiveError']);
 }finally{f.close();}
});

test('aborting from a clone getter cannot reactivate the transaction or write the cloned value',async()=>{
 const f=setup();
 try{
  const db=await database(f),tx=db.transaction('data','readwrite'),done=finished(tx),store=tx.objectStore('data');
  const error=exception(()=>store.add({get id(){tx.abort();return 'aborted';}}));
  expect(error?.name).toBe('TransactionInactiveError');
  expect(exception(()=>store.add({id:'later'}))?.name).toBe('TransactionInactiveError');
  expect(await done).toBe('abort');
  const read=db.transaction('data'),readDone=finished(read);expect(await result(read.objectStore('data').getAll())).toEqual([{id:'original'}]);await readDone;
 }finally{f.close();}
});

test('serialization activity changes do not trigger an empty transaction commit',()=>{
 const calls=[];const life=new IDBTransactionLifecycle({transport:{commit:()=>calls.push('commit')},queueTask:fn=>calls.push(fn)});
 expect(life.serialize('value',value=>{expect(life.active).toBe(false);expect(life.state).toBe('running');return value;})).toBe('value');
 expect(life.active).toBe(true);expect(life.state).toBe('running');expect(calls).toEqual([]);
});
