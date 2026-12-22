import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {createIDBPageAPI} from '../lib/indexeddb/page-api.js';
import {RendererHost} from '../lib/renderer/host.js';

function setup(){
 const {window}=parseHTMLDocument('<!doctype html><body>');let targets;
 const global={TypeError,DOMException};
 const realm=new BindingRealm(window,{pageGlobal:()=>global,targetOf:real=>targets.targetOf(real)});
 realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);
 const {Event}=eventConstructors(realm);
 const api=createIDBPageAPI({targets,Event,global:()=>global,rpc:()=>{throw Error('IDL reflection must not access storage');},queueTask:()=>{},taskCleanup:()=>{}});
 return {global:{...api.interfaces,Event,EventTarget:targets.EventTarget,indexedDB:api.indexedDB},close(){api.dispose();window.happyDOM.close();}};
}

// This probe is also executed as page code in both a Window and a Worker.
// The expected names/arities come from IndexedDB.idl, not the implementation.
function inspectIDB(global){
 const failures=[];
 const check=(section,label,ok)=>{if(!ok)failures.push({section,label});};
 const names=['IDBRecord','DOMStringList','IDBRequest','IDBOpenDBRequest','IDBDatabase','IDBTransaction','IDBObjectStore','IDBIndex','IDBCursor','IDBCursorWithValue','IDBFactory','IDBKeyRange','IDBVersionChangeEvent'];
 const parents={IDBRequest:'EventTarget',IDBOpenDBRequest:'IDBRequest',IDBDatabase:'EventTarget',IDBTransaction:'EventTarget',IDBCursorWithValue:'IDBCursor',IDBVersionChangeEvent:'Event'};
 const methods={
  DOMStringList:{item:1,contains:1},
  IDBDatabase:{transaction:1,close:0,createObjectStore:1,deleteObjectStore:1},
  IDBTransaction:{objectStore:1,abort:0,commit:0},
  IDBObjectStore:{put:1,add:1,delete:1,clear:0,get:1,getKey:1,getAll:0,getAllKeys:0,getAllRecords:0,count:0,openCursor:0,openKeyCursor:0,index:1,createIndex:2,deleteIndex:1},
  IDBIndex:{get:1,getKey:1,getAll:0,getAllKeys:0,getAllRecords:0,count:0,openCursor:0,openKeyCursor:0},
  IDBCursor:{advance:1,continue:0,continuePrimaryKey:2,update:1,delete:0},
  IDBFactory:{open:1,deleteDatabase:1,databases:0,cmp:2},
  IDBKeyRange:{includes:1},
 };
 const functionMetadata=(section,label,fn,name,length)=>{
  for(const [property,value] of [['name',name],['length',length]]){
   const d=Object.getOwnPropertyDescriptor(fn,property);
   check(section,label+'.'+property,d?.value===value&&d.writable===false&&d.enumerable===false&&d.configurable===true);
  }
 };
 for(const name of names){
  const C=global[name];
  check('constructors',name+' exists',typeof C==='function');if(typeof C!=='function')continue;
  functionMetadata('constructors',name,C,name,name==='IDBVersionChangeEvent'?1:0);
  const p=Object.getOwnPropertyDescriptor(C,'prototype');
  check('constructors',name+'.prototype descriptor',p?.value===C.prototype&&p.writable===false&&p.enumerable===false&&p.configurable===false);
  const c=Object.getOwnPropertyDescriptor(C.prototype,'constructor');
  check('constructors',name+'.prototype.constructor',c?.value===C&&c.writable===true&&c.enumerable===false&&c.configurable===true);
  const tag=Object.getOwnPropertyDescriptor(C.prototype,Symbol.toStringTag);
  check('constructors',name+' tag',tag?.value===name&&tag.writable===false&&tag.enumerable===false&&tag.configurable===true);
  if(parents[name]){
   const parent=global[parents[name]];
   check('inheritance',name+' constructor parent',Object.getPrototypeOf(C)===parent);
   check('inheritance',name+' prototype parent',Object.getPrototypeOf(C.prototype)===parent.prototype);
  }else{
   check('inheritance',name+' base constructor',Object.getPrototypeOf(C)===Function.prototype);
   check('inheritance',name+' base prototype',Object.getPrototypeOf(C.prototype)===Object.prototype);
  }
  for(const [key,d] of Object.entries(Object.getOwnPropertyDescriptors(C.prototype))){
   if(!d.get&&!d.set)continue;
   check('accessors',name+'.'+key+' descriptor',d.enumerable===true&&d.configurable===true&&!('value' in d));
   if(d.get)functionMetadata('accessors',name+'.'+key+' getter',d.get,'get '+key,0);
   if(d.set)functionMetadata('accessors',name+'.'+key+' setter',d.set,'set '+key,1);
  }
 }
 for(const [name,operations] of Object.entries(methods)){
  for(const [key,length] of Object.entries(operations)){
   const d=Object.getOwnPropertyDescriptor(global[name].prototype,key);
   check('operations',name+'.'+key+' descriptor',typeof d?.value==='function'&&d.writable===true&&d.enumerable===true&&d.configurable===true);
   if(typeof d?.value==='function')functionMetadata('operations',name+'.'+key,d.value,key,length);
  }
 }
 for(const [key,length] of Object.entries({only:1,lowerBound:1,upperBound:1,bound:2})){
  const d=Object.getOwnPropertyDescriptor(global.IDBKeyRange,key);
  check('operations','IDBKeyRange.'+key+' descriptor',typeof d?.value==='function'&&d.writable===true&&d.enumerable===true&&d.configurable===true);
  if(typeof d?.value==='function')functionMetadata('operations','IDBKeyRange.'+key,d.value,key,length);
 }
 return failures;
}

for(const section of ['constructors','inheritance','operations','accessors']){
 test('IndexedDB IDL '+section+' expose browser metadata without a storage request',()=>{
  const fixture=setup();
  try{expect(inspectIDB(fixture.global).filter(row=>row.section===section)).toEqual([]);}
  finally{fixture.close();}
 });
}

for(const worker of [false,true]){
 test('IndexedDB IDL metadata reaches the '+(worker?'Worker':'Window')+' realm',async()=>{
  const renderer=new RendererHost({timeout:15000});
  try{
   const probe='('+inspectIDB.toString()+')(globalThis)';
   const source=worker
    ?`const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify('postMessage('+probe+')')}],{type:'text/javascript'})));w.onmessage=e=>{globalThis.result=e.data;w.terminate();};w.onerror=e=>globalThis.result=[{workerError:e.message}];`
    :'globalThis.result='+probe;
   await renderer.call('loadDocument',{url:'https://idb-idl.test/',source:'<!doctype html><body><script>'+source+'</script>',contentType:'text/html',status:200});
   await renderer.call('whenLoaded');
   let result=null;const deadline=Date.now()+10000;
   while(result===null&&Date.now()<deadline){result=await renderer.call('evaluate','globalThis.result ?? null');if(result===null)await Bun.sleep(20);}
   expect(result).toEqual([]);
  }finally{renderer.close();}
 },20000);
}
