import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
import {IDBHostEndpoint} from '../lib/indexeddb/host-endpoint.js';
import {createIDBPageAPI} from '../lib/indexeddb/page-api.js';

function setup(){
 const {window}=parseHTMLDocument('<!doctype html><body>'),service=new IDBStorageService(),global={TypeError,DOMException};let targets,api;
 const realm=new BindingRealm(window,{pageGlobal:()=>global,targetOf:real=>targets.targetOf(real),call:(fn,self,args)=>Reflect.apply(fn,self,args)});
 realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);const {Event}=eventConstructors(realm);
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://idb-index.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>endpoint.handle(structuredClone(message)),queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
function upgrade(f,check){
 return new Promise((resolve,reject)=>{
  const request=f.indexedDB.open('indexes');let failure;
  request.onupgradeneeded=()=>{try{check(request.result,request.transaction);}catch(error){failure=error;request.transaction.abort();}};
  request.onsuccess=()=>failure?reject(failure):resolve(request.result);
  request.onerror=event=>{event.preventDefault();reject(failure??request.error);};
 });
}
const throwsName=(fn,name)=>expect(fn).toThrow(expect.objectContaining({name}));
const throwsSame=(fn,expected)=>{let actual;try{fn();}catch(error){actual=error;}expect(actual).toBe(expected);};

test('index schema methods enforce required arguments after receiver branding and convert names once',async()=>{
 const f=setup();let saved;
 try{
  await upgrade(f,db=>{
   const store=saved=db.createObjectStore('s');
   throwsName(()=>store.createIndex(),'TypeError');
   throwsName(()=>store.createIndex('missing path'),'TypeError');
   throwsName(()=>store.deleteIndex(),'TypeError');
   const index=store.createIndex('undefined',undefined);expect(index.keyPath).toBe('undefined');
   expect(store.createIndex('null',null).keyPath).toBe('null');
   let conversions=0;
   store.deleteIndex({toString(){conversions++;return 'undefined';}});
   expect(conversions).toBe(1);expect([...store.indexNames]).toEqual(['null']);
  });
  for(const [name,args] of [['createIndex',['x','id']],['deleteIndex',['x']]]){
   throwsName(()=>saved[name](),'TypeError');
   const marker={},value={toString(){throw marker;}};
   throwsSame(()=>saved[name](value,...args.slice(1)),marker);
   let touched=false;
   throwsName(()=>saved[name].call({}, {toString(){touched=true;return 'x';}},...args.slice(1)),'TypeError');
   expect(touched).toBe(false);
  }
 }finally{f.close();}
});

test('createIndex converts key paths and options in WebIDL order before state checks and snapshots sequences',async()=>{
 const f=setup();let saved;
 try{
  await upgrade(f,db=>{
   const store=saved=db.createObjectStore('s'),order=[],path=[{toString(){order.push('path item');return 'id';}}];
   const index=store.createIndex({toString(){order.push('name');return 'i';}},path,{
    get multiEntry(){order.push('multiEntry');return false;},get unique(){order.push('unique');return true;},
   });
   expect(order).toEqual(['name','path item','multiEntry','unique']);
   path[0]='changed';expect(index.keyPath).toEqual(['id']);expect(index.unique).toBe(true);
   let iteratorReads=0;
   const iterable={get [Symbol.iterator](){iteratorReads++;return function*(){yield 'a';yield 'b';};}};
   expect(store.createIndex('iterable',iterable,null).keyPath).toEqual(['a','b']);expect(iteratorReads).toBe(1);
   expect(store.createIndex('stringable',{toString(){return 'key';}}).keyPath).toBe('key');
   throwsName(()=>store.createIndex('symbol',Symbol()),'TypeError');
   throwsName(()=>store.createIndex('bad iterator',{[Symbol.iterator]:1}),'TypeError');
   for(const options of [1,'text',true,Symbol()])throwsName(()=>store.createIndex('invalid','id',options),'TypeError');
   expect([...store.indexNames]).toEqual(['i','iterable','stringable']);
  });
  const order=[],marker={};
  throwsSame(()=>saved.createIndex('i','id',{get multiEntry(){order.push('multiEntry');return false;},get unique(){order.push('unique');throw marker;}}),marker);
  expect(order).toEqual(['multiEntry','unique']);
  throwsName(()=>saved.createIndex('i','id',false),'TypeError');
 }finally{f.close();}
});

test('index algorithm checks retain mode, deletion, activity, duplicate, syntax and multiEntry ordering',async()=>{
 const f=setup();let saved,deleted;
 try{
  const db=await upgrade(f,db=>{
   saved=db.createObjectStore('s');saved.createIndex('i','id');
   throwsName(()=>saved.createIndex('i','invalid key path'),'ConstraintError');
   throwsName(()=>saved.createIndex('new',['invalid key path'],{multiEntry:true}),'SyntaxError');
   throwsName(()=>saved.createIndex('new',['id'],{multiEntry:true}),'InvalidAccessError');
   deleted=db.createObjectStore('deleted');db.deleteObjectStore('deleted');
   throwsName(()=>deleted.createIndex('i','id'),'InvalidStateError');
   throwsName(()=>deleted.deleteIndex('i'),'InvalidStateError');
  });
  throwsName(()=>saved.createIndex('i','invalid key path'),'TransactionInactiveError');
  throwsName(()=>saved.deleteIndex('absent'),'TransactionInactiveError');
  throwsName(()=>deleted.createIndex('i','id'),'InvalidStateError');
  throwsName(()=>deleted.deleteIndex('i'),'InvalidStateError');
  const store=db.transaction('s').objectStore('s');
  throwsName(()=>store.createIndex('i','id'),'InvalidStateError');
  throwsName(()=>store.deleteIndex('i'),'InvalidStateError');
 }finally{f.close();}
});
