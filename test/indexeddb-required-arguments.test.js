import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
import {IDBHostEndpoint} from '../lib/indexeddb/host-endpoint.js';
import {createIDBPageAPI} from '../lib/indexeddb/page-api.js';

function setup(){
 const {window}=parseHTMLDocument('<!doctype html>'),service=new IDBStorageService(),global={TypeError,DOMException};let targets,api;
 const realm=new BindingRealm(window,{pageGlobal:()=>global,targetOf:real=>targets.targetOf(real),call:(fn,self,args)=>Reflect.apply(fn,self,args)});
 realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);const {Event}=eventConstructors(realm);
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://idb-required.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>endpoint.handle(structuredClone(message)),queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,...api.interfaces,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const finished=tx=>new Promise(resolve=>{tx.oncomplete=()=>resolve('complete');tx.onabort=()=>resolve('abort');});
const exception=fn=>{try{fn();return null;}catch(error){return error;}};
const missingNames=(object,methods)=>methods.map(method=>exception(()=>object[method]())?.name);
const storeMethods=['add','put','get','delete','index','getKey'];
async function database(f,upgrade){
 const open=f.indexedDB.open('db');let failure;
 open.onupgradeneeded=()=>{
  try{
   const store=open.result.createObjectStore('data',{autoIncrement:true});store.createIndex('undefined','id');
   store.add({id:'first'},1);store.add({id:'second'},2);
   upgrade?.(open.result,store,open.transaction);
  }catch(error){failure=error;open.transaction.abort();}
 };
 try{return await result(open);}catch(error){throw failure??error;}
}

test('IndexedDB mandatory methods expose the WebIDL argument count',()=>{
 const f=setup();
 try{
  for(const [type,methods] of [[f.IDBObjectStore,storeMethods],[f.IDBIndex,['get','getKey']],[f.IDBCursor,['advance','update']]])
   for(const method of methods)expect(type.prototype[method].length).toBe(1);
  expect(f.IDBCursor.prototype.continuePrimaryKey.length).toBe(2);
  for(const type of [f.IDBObjectStore,f.IDBIndex])
   for(const method of ['getAll','getAllKeys','getAllRecords','count','openCursor','openKeyCursor'])expect(type.prototype[method].length).toBe(0);
 }finally{f.close();}
});

test('missing store arguments precede readonly, deleted, and inactive checks while undefined remains a supplied value',async()=>{
 const f=setup();
 try{
  let deleted;
  const db=await database(f,(db,store)=>{
   expect(missingNames(store,storeMethods)).toEqual(storeMethods.map(()=> 'TypeError'));
   expect(store.index(undefined).name).toBe('undefined');
   for(const method of ['get','getKey','delete'])expect(exception(()=>store[method](undefined))?.name).toBe('DataError');
   // Required any accepts explicit undefined; an omitted value must not enqueue a write.
   store.add(undefined);store.put(undefined);
   deleted=db.createObjectStore('removed');db.deleteObjectStore('removed');
   expect(missingNames(deleted,storeMethods)).toEqual(storeMethods.map(()=> 'TypeError'));
  });
  const tx=db.transaction('data'),done=finished(tx),store=tx.objectStore('data');
  expect(missingNames(store,storeMethods)).toEqual(storeMethods.map(()=> 'TypeError'));
  for(const method of ['add','put','delete'])expect(exception(()=>store[method](undefined))?.name).toBe('ReadOnlyError');
  expect(await result(store.count())).toBe(4);expect(await done).toBe('complete');
  expect(missingNames(store,storeMethods)).toEqual(storeMethods.map(()=> 'TypeError'));
  for(const method of ['add','put','get','delete','getKey'])expect(exception(()=>store[method](undefined))?.name).toBe('TransactionInactiveError');
  expect(exception(()=>store.index(undefined))?.name).toBe('InvalidStateError');
 }finally{f.close();}
});

test('index get and getKey distinguish omitted queries before checking deleted or inactive state',async()=>{
 const f=setup();
 try{
  const db=await database(f,(db,store)=>{
   const index=store.createIndex('removed','id');store.deleteIndex('removed');
   expect(missingNames(index,['get','getKey'])).toEqual(['TypeError','TypeError']);
  });
  const tx=db.transaction('data'),done=finished(tx),index=tx.objectStore('data').index('undefined');
  expect(missingNames(index,['get','getKey'])).toEqual(['TypeError','TypeError']);
  for(const method of ['get','getKey'])expect(exception(()=>index[method](undefined))?.name).toBe('DataError');
  expect(await result(index.getKey('first'))).toBe(1);expect(await done).toBe('complete');
  expect(missingNames(index,['get','getKey'])).toEqual(['TypeError','TypeError']);
  for(const method of ['get','getKey'])expect(exception(()=>index[method](undefined))?.name).toBe('TransactionInactiveError');
 }finally{f.close();}
});

test('cursor required arguments precede readonly, cursor-kind, position, and transaction checks',async()=>{
 const f=setup();
 try{
  const db=await database(f),tx=db.transaction('data'),done=finished(tx),request=tx.objectStore('data').openCursor(),observed=[];let cursor;
  request.onsuccess=()=>{
   request.onsuccess=null;cursor=request.result;
   observed.push(exception(()=>cursor.update())?.name,exception(()=>cursor.continuePrimaryKey())?.name,exception(()=>cursor.continuePrimaryKey(1))?.name);
   observed.push(exception(()=>cursor.update(undefined))?.name,exception(()=>cursor.continuePrimaryKey(undefined,undefined))?.name);
   cursor.continue();
   observed.push(exception(()=>cursor.update())?.name,exception(()=>cursor.continuePrimaryKey(1))?.name);
  };
  expect(await done).toBe('complete');
  expect(observed).toEqual(['TypeError','TypeError','TypeError','ReadOnlyError','InvalidAccessError','TypeError','TypeError']);
  expect(exception(()=>cursor.update())?.name).toBe('TypeError');
  expect(exception(()=>cursor.continuePrimaryKey(1))?.name).toBe('TypeError');
  expect(exception(()=>cursor.update(undefined))?.name).toBe('TransactionInactiveError');
  expect(exception(()=>cursor.continuePrimaryKey(undefined,undefined))?.name).toBe('TransactionInactiveError');
 }finally{f.close();}
});

test('cursor update accepts explicit undefined without treating missing arguments as a write',async()=>{
 const f=setup();
 try{
  const db=await database(f),tx=db.transaction('data','readwrite'),done=finished(tx),store=tx.objectStore('data'),request=store.openCursor();let missing,updated;
  request.onsuccess=()=>{
   request.onsuccess=null;const cursor=request.result;
   missing=exception(()=>cursor.update())?.name;updated=result(cursor.update(undefined));
  };
  expect(await done).toBe('complete');expect(missing).toBe('TypeError');expect(await updated).toBe(1);
  const read=db.transaction('data'),readDone=finished(read);
  expect(await result(read.objectStore('data').getAll())).toEqual([undefined,{id:'second'}]);await readDone;
 }finally{f.close();}
});

test('advance brands its receiver before coercion but converts count before checking cursor activity',async()=>{
 const f=setup();
 try{
  let coerced=0;const marker={},count={valueOf(){coerced++;throw marker;}};
  expect(exception(()=>f.IDBCursor.prototype.advance.call({},count))?.name).toBe('TypeError');expect(coerced).toBe(0);
  const db=await database(f),tx=db.transaction('data'),done=finished(tx),request=tx.objectStore('data').openCursor();let cursor;
  request.onsuccess=()=>{cursor=request.result;};expect(await done).toBe('complete');
  expect(exception(()=>cursor.advance(count))).toBe(marker);expect(coerced).toBe(1);
  expect(exception(()=>cursor.advance())?.name).toBe('TypeError');
  expect(exception(()=>cursor.advance(0))?.name).toBe('TypeError');
  expect(exception(()=>cursor.advance(1))?.name).toBe('TransactionInactiveError');
 }finally{f.close();}
});
