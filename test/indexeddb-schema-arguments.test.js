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
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://idb-schema.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>endpoint.handle(structuredClone(message)),queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
function upgrade(f,check,{abort=false}={}){
 return new Promise((resolve,reject)=>{
  const request=f.indexedDB.open('schema');let db,failure;
  request.onupgradeneeded=()=>{
   db=request.result;
   try{check(db,request.transaction);}catch(error){failure=error;request.transaction.abort();}
  };
  request.onsuccess=()=>failure?reject(failure):resolve(db);
  request.onerror=event=>{event.preventDefault();if(failure)reject(failure);else if(abort&&request.error.name==='AbortError')resolve(db);else reject(request.error);};
 });
}
const throwsName=(fn,name)=>expect(fn).toThrow(expect.objectContaining({name}));
const throwsSame=(fn,expected)=>{let actual;try{fn();}catch(error){actual=error;}expect(actual).toBe(expected);};

test('schema creation and deletion distinguish an inactive upgrade from no upgrade, preserving exception order',async()=>{
 const f=setup();
 try{
  const db=await upgrade(f,(db,tx)=>{
   db.createObjectStore('s');
   throwsName(()=>db.createObjectStore('s',{keyPath:'not a valid path'}),'SyntaxError');
   throwsName(()=>db.createObjectStore('s',{keyPath:'',autoIncrement:true}),'ConstraintError');
   tx.abort();
   throwsName(()=>db.createObjectStore('new',{keyPath:'not a valid path'}),'TransactionInactiveError');
   throwsName(()=>db.deleteObjectStore('absent'),'TransactionInactiveError');
  },{abort:true});
  throwsName(()=>db.createObjectStore('new'),'InvalidStateError');
  throwsName(()=>db.deleteObjectStore('absent'),'InvalidStateError');
 }finally{f.close();}
});

test('schema methods convert required names once before database-state checks and never inspect arguments for forged receivers',async()=>{
 const f=setup();
 try{
  const db=await upgrade(f,db=>{
   db.createObjectStore('a');db.createObjectStore('b');db.createObjectStore('c');
   let conversions=0;
   db.deleteObjectStore({toString(){conversions++;return 'c';}});
   expect(conversions).toBe(1);expect([...db.objectStoreNames]).toEqual(['a','b']);
  });
  for(const name of ['createObjectStore','deleteObjectStore']){
   throwsName(()=>db[name](),'TypeError');
   const marker={},value={toString(){throw marker;}};
   throwsSame(()=>db[name](value),marker);
   throwsName(()=>db[name](Symbol()),'TypeError');
   let touched=false;
   throwsName(()=>db[name].call({}, {toString(){touched=true;return 's';}}),'TypeError');
   expect(touched).toBe(false);
  }
 }finally{f.close();}
});

test('object-store dictionary and key-path union conversions snapshot input in WebIDL order',async()=>{
 const f=setup();
 try{
  const db=await upgrade(f,db=>{
   const order=[],path=[{toString(){order.push('path item');return 'id';}}];
   const store=db.createObjectStore({toString(){order.push('name');return 's';}},{
    get autoIncrement(){order.push('autoIncrement');return false;},
    get keyPath(){order.push('keyPath');return path;},
   });
   expect(order).toEqual(['name','autoIncrement','keyPath','path item']);
   path[0]='changed';expect(store.keyPath).toEqual(['id']);
   expect(db.createObjectStore('nullable',null).keyPath).toBe(null);
   expect(db.createObjectStore('stringable',{keyPath:{toString(){return 'key';}}}).keyPath).toBe('key');
   let reads=0;
   const iterable={get [Symbol.iterator](){reads++;return function*(){yield 'a';yield 'b';};}};
   expect(db.createObjectStore('iterable',{keyPath:iterable}).keyPath).toEqual(['a','b']);expect(reads).toBe(1);
   for(const options of [1,'text',true,Symbol()])throwsName(()=>db.createObjectStore('invalid',options),'TypeError');
   throwsName(()=>db.createObjectStore('invalid',{keyPath:{[Symbol.iterator]:1}}),'TypeError');
   expect([...db.objectStoreNames]).toEqual(['iterable','nullable','s','stringable']);
  });
  const order=[],marker={};
  throwsSame(()=>db.createObjectStore('inactive',{get autoIncrement(){order.push('autoIncrement');return false;},get keyPath(){order.push('keyPath');throw marker;}}),marker);
  expect(order).toEqual(['autoIncrement','keyPath']);
 }finally{f.close();}
});
