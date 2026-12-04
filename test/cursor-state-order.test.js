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
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://cursor-order.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>endpoint.handle(structuredClone(message)),queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const finished=tx=>new Promise(resolve=>{tx.oncomplete=()=>resolve('complete');tx.onabort=()=>resolve('abort');});
const exception=fn=>{try{fn();return null;}catch(error){return error;}};
const cursorCalls=cursor=>[()=>cursor.advance(1),()=>cursor.continue(),()=>cursor.continuePrimaryKey('b',2),()=>cursor.update({id:'a'}),()=>cursor.delete()];

async function database(f,upgrade){
 const open=f.indexedDB.open('db');let failure;
 const checked=(fn,tx)=>{try{fn();}catch(error){failure=error;tx.abort();}};
 open.onupgradeneeded=()=>checked(()=>{
  const db=open.result,store=db.createObjectStore('data');store.createIndex('by-id','id');
  store.add({id:'a'},1);store.add({id:'b'},2);
  upgrade?.(db,store,open.transaction,checked);
 },open.transaction);
 try{return await result(open);}catch(error){throw failure??error;}
}
async function cursorVisit(db,{index=false,keyOnly=false,direction='next',mode='readonly'}={},visit){
 const tx=db.transaction('data',mode),done=finished(tx),store=tx.objectStore('data'),source=index?store.index('by-id'):store;
 const request=source[keyOnly?'openKeyCursor':'openCursor'](undefined,direction);let cursor,failure;
 request.onsuccess=()=>{
  request.onsuccess=null;cursor=request.result;
  try{visit(cursor,source);}catch(error){failure=error;tx.abort();}
 };
 request.onerror=()=>{failure??=request.error;};
 await done;if(failure)throw failure;return cursor;
}

test('cursor inactivity takes precedence over a deleted object store or index',async()=>{
 for(const deleted of ['store','index']){
  const f=setup();let cursor,source;
  try{
   await database(f,(db,store,tx,checked)=>{
    source=deleted==='index'?store.index('by-id'):store;
    const request=source.openCursor();
    request.onsuccess=()=>checked(()=>{
     request.onsuccess=null;cursor=request.result;
     if(deleted==='index')store.deleteIndex('by-id');else db.deleteObjectStore('data');
     expect(cursorCalls(cursor).map(fn=>exception(fn)?.name)).toEqual(Array(5).fill('InvalidStateError'));
    },tx);
   });
   expect(cursorCalls(cursor).map(fn=>exception(fn)?.name)).toEqual(Array(5).fill('TransactionInactiveError'));
   // Store/index algorithms deliberately have a different error order.
   expect(exception(()=>source.get(1))?.name).toBe('InvalidStateError');
   expect(exception(()=>cursor.advance(0))?.name).toBe('TypeError');
  }finally{f.close();}
 }
});

test('cursor readonly errors precede missing position and key-only errors without cloning values',async()=>{
 const f=setup();
 try{
  const db=await database(f);
  for(const index of [false,true])for(const keyOnly of [false,true]){
   let reads=0;const value={get id(){reads++;throw new Error('must not clone');}};
   await cursorVisit(db,{index,keyOnly},cursor=>{
    expect(exception(()=>cursor.update(value))?.name).toBe('ReadOnlyError');
    expect(exception(()=>cursor.delete())?.name).toBe('ReadOnlyError');
    cursor.continue();
    expect(exception(()=>cursor.update(value))?.name).toBe('ReadOnlyError');
    expect(exception(()=>cursor.delete())?.name).toBe('ReadOnlyError');
   });
   expect(reads).toBe(0);
  }
 }finally{f.close();}
});

test('continuePrimaryKey checks source and direction before position but checks position before key validity',async()=>{
 const f=setup();
 try{
  const db=await database(f);
  for(const options of [{},{index:true,direction:'nextunique'},{index:true,direction:'prevunique'}]){
   await cursorVisit(db,options,cursor=>{
    expect(exception(()=>cursor.continuePrimaryKey(null,null))?.name).toBe('InvalidAccessError');
    cursor.continue();
    expect(exception(()=>cursor.continuePrimaryKey(null,null))?.name).toBe('InvalidAccessError');
   });
  }
  await cursorVisit(db,{index:true},cursor=>{
   expect(exception(()=>cursor.continuePrimaryKey(null,null))?.name).toBe('DataError');
   cursor.continue();
   expect(exception(()=>cursor.continuePrimaryKey(null,null))?.name).toBe('InvalidStateError');
  });
 }finally{f.close();}
});

test('writable key cursors reject mutation before cloning and inactive cursors reject it before key-only state',async()=>{
 const f=setup();
 try{
  const db=await database(f);let reads=0;
  const value={get id(){reads++;throw new Error('must not clone');}};
  for(const index of [false,true]){
   const cursor=await cursorVisit(db,{index,keyOnly:true,mode:'readwrite'},cursor=>{
    expect(exception(()=>cursor.update(value))?.name).toBe('InvalidStateError');
    expect(exception(()=>cursor.delete())?.name).toBe('InvalidStateError');
    cursor.continue();
    expect(exception(()=>cursor.update(value))?.name).toBe('InvalidStateError');
   });
   expect(exception(()=>cursor.update(value))?.name).toBe('TransactionInactiveError');
   expect(exception(()=>cursor.delete())?.name).toBe('TransactionInactiveError');
  }
  expect(reads).toBe(0);
 }finally{f.close();}
});
