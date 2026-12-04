import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {RendererHost} from '../lib/renderer/host.js';

for(const prepare of [false,true]){
 test('event handler receiver checks use their realm '+(prepare?'with':'without')+' lazy preparation',()=>{
  const {window}=parseHTMLDocument('<!doctype html><body>');
  class PageTypeError extends TypeError {}
  const prepared=[];
  const realm=new BindingRealm(window,{pageGlobal:()=>({TypeError:PageTypeError}),
   ...(prepare?{prepareHandler:(target,type)=>prepared.push(type)}:{}),
  });
  const targets=eventTargetConstructor(realm);
  targets.defineHandler(targets.EventTarget.prototype,'probe');
  const d=Object.getOwnPropertyDescriptor(targets.EventTarget.prototype,'onprobe');
  try{
   for(const receiver of [undefined,null,{},targets.EventTarget.prototype]){
    expect(()=>d.get.call(receiver)).toThrow(PageTypeError);
    expect(()=>d.set.call(receiver,()=>{})).toThrow(PageTypeError);
   }
   expect(prepared).toEqual([]);
   const target=new targets.EventTarget();expect(target.onprobe).toBeNull();
   const handler=()=>{};target.onprobe=handler;expect(target.onprobe).toBe(handler);
   expect(prepared).toEqual(prepare?['probe','probe','probe']:[]);
  }finally{window.happyDOM.close();}
 });
}

function probeIDBRealm(worker){
 const failed=[],check=(label,ok)=>{if(!ok)failed.push(label);};
 const throwsHere=(label,operation)=>{let error;try{operation();}catch(cause){error=cause;}check(label,error instanceof TypeError);};
 const reflectFunction=fn=>{
  try{return Reflect.get(fn,'constructor')('return typeof Bun + ":" + typeof process + ":" + typeof require')();}
  catch(error){return error instanceof TypeError?'blocked:TypeError':'unexpected:'+error?.name;}
 };
 const bases=['IDBFactory','IDBRecord','IDBCursor','IDBObjectStore','IDBIndex','IDBKeyRange','DOMStringList'];
 for(const name of bases)check(name+' Function.prototype',Object.getPrototypeOf(globalThis[name])===Function.prototype);
 const idbNames=['IDBRequest','IDBOpenDBRequest','IDBVersionChangeEvent',...bases,'IDBDatabase','IDBCursorWithValue','IDBTransaction'];
 for(const name of idbNames){
  const d=Object.getOwnPropertyDescriptor(globalThis,name);
  check(name+' global descriptor',d?.value===globalThis[name]&&d.enumerable===false&&d.writable===true&&d.configurable===true);
 }
 for(const [name,handlers] of Object.entries({IDBRequest:['onsuccess','onerror'],IDBOpenDBRequest:['onblocked','onupgradeneeded'],IDBDatabase:['onabort','onerror','onclose','onversionchange'],IDBTransaction:['onabort','oncomplete','onerror']})){
  for(const key of handlers){
   const proto=globalThis[name].prototype,d=Object.getOwnPropertyDescriptor(proto,key);
   for(const receiver of [undefined,null,{},proto]){
    throwsHere(name+'.'+key+' getter brand',()=>d.get.call(receiver));
    throwsHere(name+'.'+key+' setter brand',()=>d.set.call(receiver,null));
   }
  }
 }
 const holder=worker?WorkerGlobalScope.prototype:globalThis;
 const d=Object.getOwnPropertyDescriptor(holder,'indexedDB');
 check('indexedDB accessor',typeof d?.get==='function'&&d.set===undefined&&d.enumerable===true&&d.configurable===true);
 if(d?.get){
  check('indexedDB getter identity',d.get.call(globalThis)===indexedDB&&indexedDB===indexedDB);
  check('indexedDB getter name/arity',d.get.name==='get indexedDB'&&d.get.length===0);
  throwsHere('indexedDB forged receiver',()=>d.get.call({}));
  check('indexedDB getter constructor stays sandboxed',reflectFunction(d.get)==='undefined:undefined:undefined');
  if(worker){
   throwsHere('indexedDB prototype receiver',()=>d.get.call(WorkerGlobalScope.prototype));
  }
  check('global getter missing receiver',d.get.call(undefined)===indexedDB&&d.get.call(null)===indexedDB);
 }
 check('IDB operation constructor stays sandboxed',reflectFunction(Object.getOwnPropertyDescriptor(IDBFactory.prototype,'open').value)==='undefined:undefined:undefined');
 check('same factory and key range',indexedDB instanceof IDBFactory&&indexedDB.cmp(1,2)===-1&&IDBKeyRange.only(3).includes(3));
 if(worker){
  check('actual worker global prototype',Object.getPrototypeOf(globalThis)===DedicatedWorkerGlobalScope.prototype);
  check('actual worker prototype inheritance',Object.getPrototypeOf(DedicatedWorkerGlobalScope.prototype)===WorkerGlobalScope.prototype);
  check('no indexedDB own shadow',!Object.hasOwn(globalThis,'indexedDB'));
  check('no artificial instance checks',!Object.hasOwn(DedicatedWorkerGlobalScope,Symbol.hasInstance)&&!Object.hasOwn(WorkerGlobalScope,Symbol.hasInstance));
  check('worker identity',globalThis===self&&self instanceof DedicatedWorkerGlobalScope&&self instanceof WorkerGlobalScope);
  check('worker Function remains sandboxed',Function('return this')()===self);
  check('host globals are absent',['Bun','process','require'].every(name=>typeof globalThis[name]==='undefined'));
 }
 return failed;
}

async function runPage(source){
 const renderer=new RendererHost({timeout:15000});
 try{
  await renderer.call('loadDocument',{url:'https://idb-realm.test/',source:'<!doctype html><body><script>'+source+'</script>',contentType:'text/html',status:200});
  await renderer.call('whenLoaded');
  let result=null;const deadline=Date.now()+10000;
  while(result===null&&Date.now()<deadline){result=await renderer.call('evaluate','globalThis.result ?? null');if(result===null)await Bun.sleep(20);}
  return result;
 }finally{renderer.close();}
}

for(const worker of [false,true]){
 test('IndexedDB '+(worker?'Worker':'Window')+' owns its globals, functions, getters and errors',async()=>{
  const probe='('+probeIDBRealm.toString()+')('+worker+')';
  const source=worker
   ?`const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify('postMessage('+probe+')')}],{type:'text/javascript'})));w.onmessage=e=>{globalThis.result=e.data;w.terminate();};w.onerror=e=>globalThis.result=[e.message];`
   :'globalThis.result='+probe;
  expect(await runPage(source)).toEqual([]);
 },20000);
}

test('IndexedDB handlers reject cross-interface and forged targets using internal brands',async()=>{
 const source=`
  const failures=[];
  const r=indexedDB.open('handler-brands-'+Math.random());
  r.onerror=()=>globalThis.result={error:r.error?.name};
  r.onupgradeneeded=()=>{
   try{
    const db=r.result,tx=r.transaction,s=db.createObjectStore('s'),ordinary=s.put('ok',1);
    const request=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onerror');
    const open=Object.getOwnPropertyDescriptor(IDBOpenDBRequest.prototype,'onblocked');
    const database=Object.getOwnPropertyDescriptor(IDBDatabase.prototype,'onerror');
    const transaction=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'onerror');
    const reject=(label,d,receiver)=>{
     for(const kind of ['get','set']){
      let caught;try{d[kind].call(receiver,...(kind==='set'?[null]:[]));}catch(error){caught=error;}
      if(!(caught instanceof TypeError))failures.push(label+' '+kind);
     }
    };
    for(const [label,d,receiver] of [
     ['cross-interface request/database',request,db],['cross-interface request/transaction',request,tx],
     ['cross-interface open/ordinary request',open,ordinary],['cross-interface database/transaction',database,tx],
     ['cross-interface transaction/database',transaction,db],['cross-interface database/request',database,r],
     ['cross-interface transaction/request',transaction,r],['cross-interface request/EventTarget',request,new EventTarget()],
     ['prototype-spoof request',request,Reflect.construct(EventTarget,[],IDBRequest)],
     ['prototype-spoof open request',open,Reflect.construct(EventTarget,[],IDBOpenDBRequest)],
     ['prototype-spoof database',database,Reflect.construct(EventTarget,[],IDBDatabase)],
     ['prototype-spoof transaction',transaction,Reflect.construct(EventTarget,[],IDBTransaction)],
     ['proxy request',request,new Proxy(r,{})],
    ])reject(label,d,receiver);
    const handler=()=>{};
    for(const [label,d,receiver] of [['request',request,ordinary],['inherited request',request,r],['open request',open,r],['database',database,db],['transaction',transaction,tx]]){
     d.set.call(receiver,handler);if(d.get.call(receiver)!==handler)failures.push('valid '+label);
    }
    // Brands do not depend on the currently visible, mutable prototype.
    const original=Object.getPrototypeOf(db);
    try{Object.setPrototypeOf(db,EventTarget.prototype);if(database.get.call(db)!==handler)failures.push('retains database brand');}
    finally{Object.setPrototypeOf(db,original);}
   }catch(error){globalThis.result={setupError:error.name+': '+error.message};}
  };
  r.onsuccess=()=>{
   if(globalThis.result)return;
   const db=r.result,q=db.transaction('s').objectStore('s').get(1);
   q.onsuccess=()=>{globalThis.result={failures,value:q.result};db.close();};
   q.onerror=()=>globalThis.result={readError:q.error?.name};
  };
 `;
 expect(await runPage(source)).toEqual({failures:[],value:'ok'});
},20000);

test('worker IDB metadata stays local while inherited global access and callbacks work',async()=>{
 const worker=`
  const prior=IDBFactory.prototype.cmp.workerMark;
  IDBFactory.prototype.cmp.workerMark=42;
  globalThis.workerOnly=7;
  const event=new Event('probe');
  const target=new EventTarget();let called=0;target.addEventListener('probe',()=>called++);target.dispatchEvent(event);
  setTimeout(()=>postMessage({prior:prior??null,globalIdentity:Function('return globalThis')()===self,workerOnly,called,cmp:indexedDB.cmp(1,2)}),0);
 `;
 const source=`
  const originalIteratorPrototype=Object.getPrototypeOf(Array.prototype.values);
  const values=[];
  function next(){const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})));
   w.onerror=e=>globalThis.result={error:e.message};
   w.onmessage=e=>{values.push(e.data);w.terminate();if(values.length<2)next();else globalThis.result={values,parentMark:IDBFactory.prototype.cmp.workerMark??null,parentGlobal:typeof workerOnly,iteratorUnchanged:Object.getPrototypeOf(Array.prototype.values)===originalIteratorPrototype};};
  }next();
 `;
 expect(await runPage(source)).toEqual({values:[{prior:null,globalIdentity:true,workerOnly:7,called:1,cmp:-1},{prior:null,globalIdentity:true,workerOnly:7,called:1,cmp:-1}],parentMark:null,parentGlobal:'undefined',iteratorUnchanged:true});
},20000);
