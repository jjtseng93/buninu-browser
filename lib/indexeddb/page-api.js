import {types} from 'node:util';
import {Buffer} from 'node:buffer';
import {createDOMStringLists} from './dom-string-list.js';
import {createIDBRequests} from './requests.js';
import {createIDBKeyRange} from './key-range.js';
import {idbVersionChangeEventInterface} from './version-change-event.js';
import {IDBTransactionLifecycle} from './transaction-lifecycle.js';
import {encodeIDBKey as encodeKey,decodeIDBKey} from './keys.js';
import {prepareIDBValue,readIDBValue} from './value-codec.js';
import {validIDBKeyPath,evaluateIDBKeyPath,canInjectIDBKey,injectIDBKey,MISSING_KEY_PATH} from './key-path.js';
import {encodingString} from '../renderer/encoding-string.js';
import {geometryNumber} from '../renderer/geometry-number.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});promise.catch(()=>{});return {promise,resolve,reject};};

// A saved method can outlive its creating frame. Dispatch through the
// receiver's original binding (including its request factory and its task
// queue), never through an author-replaceable constructor or prototype.
const bindings=new WeakMap();
function bindOperations(Interface,owners) {
 const methods=Object.getOwnPropertyDescriptors(Interface.prototype);
 const brand=Interface.name;
 const own={methods,brand};
 for(const [name,descriptor] of Object.entries(methods)){
  if(name==='constructor')continue;
  const exposed={...descriptor};
  for(const field of ['value','get','set']){
   const native=descriptor[field];
   if(typeof native!=='function')continue;
   const fn={ [name](...args){
    const owner=bindings.get(this);
    const operation=owner && owner!==own && owner.brand===brand?owner.methods[name][field]:native;
    return Reflect.apply(operation,this,args);
   }}[name];
   Object.defineProperty(fn,'length',{value:native.length});
   exposed[field]=fn;
  }
  Object.defineProperty(Interface.prototype,name,exposed);
 }
 owners.set(Interface,own);
}

// Adapter-driven page API. queueTask/runTask/taskCleanup are provided by the
// renderer; rpc is scoped to a host-authorized client. No filesystem imports.
export function createIDBPageAPI({targets,Event,rpc,queueTask,queueTransactionTask=queueTask,runTask=fn=>fn(),taskCleanup,storageAllowed=()=>true,global=()=>globalThis,expose=value=>value,geometry=null,uncloneable=null,images=null,fileLists=null,certificates=null}){
 const owners=new Map();
 let errorTypes,fileHandles;
 const constructors=()=>errorTypes??global();
 const error=(name,message)=>new (constructors()[name]??constructors().DOMException)(message,...(constructors()[name]?[]:[name]));
 const dom=(name,message)=>name==='QuotaExceededError'&&constructors().QuotaExceededError
  ?new (constructors().QuotaExceededError)(message):new (constructors().DOMException)(message,name);
 const invalidValue=()=>dom('DataCloneError','This value cannot be stored in IndexedDB');
 const prepareValue=value=>prepareIDBValue(value,geometry?.snapshot,uncloneable,images?.snapshot,fileLists?.snapshot,invalidValue,certificates?.snapshot,fileHandles?.snapshot);
 // Pass the exception factory through conversion. Catching and rebranding
 // at the API boundary would also replace exceptions from array getters.
 const invalidKey=()=>dom('DataError','The value is not a valid IndexedDB key.');
 const encodeIDBKey=value=>encodeKey(value,invalidKey);
 const string=value=>encodingString(value,error);
 const dispatchTaskEvent=targets.dispatchTaskEvent??targets.dispatchTrusted;
 const requests=createIDBRequests({EventTarget:targets.EventTarget,Event,defineHandler:targets.defineHandler,setParent:targets.setParent,dispatch:targets.dispatchTaskEventResult??targets.dispatchTrustedResult,global:constructors});
 const ranges=createIDBKeyRange({global:constructors,expose}),VersionEvent=idbVersionChangeEventInterface(Event,global);
 const databases=new Map(),pending=new Map(),dbSlots=new WeakMap(),txSlots=new WeakMap(),storeSlots=new WeakMap(),indexSlots=new WeakMap(),cursorSlots=new WeakMap();let next=0,disposed=false;
 const transactions=new Set();
 const task=fn=>queueTask(()=>{if(!disposed)runTask(fn);});
 function IDBDatabase(){throw error('TypeError','Illegal constructor');}
 function IDBTransaction(){throw error('TypeError','Illegal constructor');}
 function IDBObjectStore(){throw error('TypeError','Illegal constructor');}
 function IDBCursor(){throw error('TypeError','Illegal constructor');}
 function IDBCursorWithValue(){throw error('TypeError','Illegal constructor');}
 IDBCursorWithValue.prototype=Object.create(IDBCursor.prototype,{constructor:{value:IDBCursorWithValue,writable:true,configurable:true}});
 Object.setPrototypeOf(IDBCursorWithValue,IDBCursor);
 function IDBIndex(){throw error('TypeError','Illegal constructor');}
 function IDBFactory(){throw error('TypeError','Illegal constructor');}
 for(const C of [IDBDatabase,IDBTransaction]){
  C.prototype=Object.create(targets.EventTarget.prototype,{constructor:{value:C,writable:true,configurable:true}});
  Object.setPrototypeOf(C,targets.EventTarget);
 }
 for(const C of [IDBDatabase,IDBTransaction,IDBObjectStore,IDBIndex,IDBCursor,IDBCursorWithValue,IDBFactory])Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
 for(const type of ['abort','complete','error'])targets.defineHandler(IDBTransaction.prototype,type,self=>slot(txSlots,self));
 for(const type of ['versionchange','close','error','abort'])targets.defineHandler(IDBDatabase.prototype,type,self=>slot(dbSlots,self));
 const slot=(map,value)=>{const state=map.get(value);if(!state)throw error('TypeError','Illegal invocation');return state;};
 const lists=createDOMStringLists({global}),names=items=>lists.create(items.map(x=>x.name));
 const dbState=db=>slot(dbSlots,db),txState=tx=>slot(txSlots,tx);
 const getter=(proto,name,get)=>Object.defineProperty(proto,name,{get,enumerable:true,configurable:true});
 let ArrayCtor=Array,ConversionTypeError,ConversionRangeError;
 let arrayString=Array.prototype.toString,arrayJoin=Array.prototype.join;
 const conversionError=message=>new (ConversionTypeError??global().TypeError)(message);
 const failConversion=message=>{throw conversionError(message);};
 const keyPath=state=>{
  const path=state.meta.keyPath;if(!Array.isArray(path))return path;
  if(state.keyPath!==undefined)return state.keyPath;
  // Cache one public array per wrapper, never expose schema metadata. Use
  // captured realm intrinsics and own data properties, not author setters.
  const value=Reflect.construct(ArrayCtor,[path.length]);
  for(let i=0;i<path.length;i++)Object.defineProperty(value,i,{value:path[i],writable:true,enumerable:true,configurable:true});
  return state.keyPath=value;
 };
 for(const name of ['name','version'])getter(IDBDatabase.prototype,name,function(){return dbState(this)[name];});
 getter(IDBDatabase.prototype,'objectStoreNames',function(){return names(dbState(this).schema);});
 for(const name of ['db','mode','durability'])getter(IDBTransaction.prototype,name,function(){return txState(this)[name];});
 getter(IDBTransaction.prototype,'error',function(){return txState(this).life.error;});
 getter(IDBTransaction.prototype,'objectStoreNames',function(){return names(txState(this).scope);});
 for(const name of ['name','autoIncrement'])getter(IDBObjectStore.prototype,name,function(){return slot(storeSlots,this).meta[name];});
 getter(IDBObjectStore.prototype,'keyPath',function(){return keyPath(slot(storeSlots,this));});
 getter(IDBObjectStore.prototype,'transaction',function(){return slot(storeSlots,this).tx.object;});
 getter(IDBObjectStore.prototype,'indexNames',function(){return names(slot(storeSlots,this).meta.indexes);});
 function database(id,name,version,schema,send){
  let state=databases.get(id);if(state)return state;
  const object=Reflect.construct(targets.EventTarget,[],IDBDatabase);
  bindings.set(object,owners.get(IDBDatabase));
  state={id,name,version,schema,object,send,closed:false,upgrade:null};databases.set(id,state);dbSlots.set(object,state);return state;
 }
 function resolvedArguments(args){
  return Promise.all(args.map(v=>typeof v==='function'?v():v));
 }
 function transaction(db,mode,scope,idPromise,upgrade=false,oldVersion=db.version,durability='default'){
  const originalSchema=upgrade?db.schema.map(meta=>({meta,snapshot:structuredClone(meta),indexes:meta.indexes.map(index=>({meta:index,snapshot:structuredClone(index)}))})):null;
  const object=Reflect.construct(targets.EventTarget,[],IDBTransaction),done=deferred();
  transactions.add(done.promise);
  bindings.set(object,owners.get(IDBTransaction));
  const state={object,db:db.object,mode,durability,scope,stores:new Map(),indexes:new Map(),done};txSlots.set(object,state);targets.setParent(object,db.object);
  const send=async(action,extra={})=>db.send({action,transaction:await idPromise,...extra});
  // Transaction deliveries can run on the immediate task queue. Keep
  // connection events on the normal queue so open.success/error cannot
  // overtake timers enqueued by the upgrade's complete/abort handler.
  function enqueue(fn){
   queueTransactionTask(()=>{if(!disposed)fn();});
  }
  // A transaction created by upgrade.complete can reach the host before the
  // open reply returns. Preserve its position in the host's queue, delaying
  // only delivery to script until that same connection's open event runs.
  const queueDelivery=!upgrade&&db.openDelivery?fn=>{
   if(db.openDelivery)db.openDelivery.then(()=>enqueue(fn));
   else enqueue(fn);
  }:enqueue;
  state.life=new IDBTransactionLifecycle({Exception:constructors().DOMException,queueTask:queueDelivery,runTask,
   transport:{
    request:async(operation,...args)=>send('request',{operation,args:await resolvedArguments(args)}),
    async putValues(batch){
     const writes=await Promise.all(batch.map(resolvedArguments));
     const {rows,error:failure}=await send('putValues',{writes});
     const outcomes=rows.map(result=>({result}));
     if(failure)outcomes.push({error:failure.name==='TypeError'?error(failure.name,failure.message):dom(failure.name,failure.message)});
     return outcomes;
    },
    commit:()=>send('commit'),abort:()=>send('abort'),
   },
   rollback:()=>{
    if(!upgrade)return;
    for(const meta of new Set([...db.schema,...state.stores.keys()]))if(!originalSchema.some(old=>old.meta===meta)){
     meta.deleted=true;for(const index of meta.indexes)index.deleted=true;meta.indexes=[];
    }
    for(const {meta,snapshot,indexes} of originalSchema){
     for(const index of meta.indexes)if(!indexes.some(old=>old.meta===index))index.deleted=true;
     for(const old of indexes){delete old.meta.deleted;Object.assign(old.meta,old.snapshot);}
     delete meta.deleted;Object.assign(meta,snapshot);meta.indexes=indexes.map(old=>old.meta);
    }
    db.schema=originalSchema.map(old=>old.meta);state.scope=[...db.schema];
    db.version=oldVersion;db.closed=true;
   },
   event:(type,cause)=>{
    if(upgrade)db.upgrade=null;
    dispatchTaskEvent(object,new Event(type,{bubbles:type==='abort'}));
    // Keep the open request associated through complete/abort callbacks and
    // their microtasks, then detach before another task can observe it. The
    // backend's final open reply may arrive later.
    if(upgrade)taskCleanup(()=>{
     const request=state.openRequest;state.openRequest=null;
     request.setTransaction(null);request.pending();
    });
    transactions.delete(done.promise);
    done.resolve({type,cause});
   },
  });
  if(!upgrade)taskCleanup(()=>state.life.finishTask());
  return state;
 }
 function store(tx,meta){
  let object=tx.stores.get(meta);
  if(!object){
   object=Object.create(IDBObjectStore.prototype);
   bindings.set(object,owners.get(IDBObjectStore));
   tx.stores.set(meta,object);
   storeSlots.set(object,{tx,meta});
  }
  return object;
 }
 function checkStore(object,write=false){
  const state=slot(storeSlots,object);
  if(state.meta.deleted)throw dom('InvalidStateError','Object store was deleted');
  if(!state.tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
  if(write&&state.tx.mode==='readonly')throw dom('ReadOnlyError','Transaction is readonly');return state;
 }
 function request(object,operation,args,transform=value=>value,write=false){
  const {tx}=cursorSlots.has(object)?checkCursor(object,write):indexSlots.has(object)?checkIndex(object):checkStore(object,write),controller=requests.create({source:object,transaction:tx.object});
  tx.life.request(operation,args,outcome=>{
   if(outcome.error)return controller.fail(outcome.error);
   if(operation==='scan'||operation==='scanIndex')
    return controller.succeed(undefined,()=>expose(transform(outcome.result)));
   try{return controller.succeed(expose(transform(outcome.result)));}catch(cause){return controller.fail(cause);}
  });return controller.request;
 }
 IDBDatabase.prototype.close=function(){const db=dbState(this);if(db.closed)return;db.closed=true;db.send({action:'close',connection:db.id}).catch(()=>{});};
 IDBDatabase.prototype.transaction=function(storeNames,mode='readonly',options={}){
  const db=dbState(this);
  if(!arguments.length)throw error('TypeError','Missing store names');
  let iterator;
  if(storeNames!==null&&(typeof storeNames==='object'||typeof storeNames==='function'))iterator=storeNames[Symbol.iterator];
  let wanted;
  if(iterator!=null){
   if(typeof iterator!=='function')throw conversionError('Store names iterator is not callable');
   wanted=stringSequence(storeNames,iterator);
  }else wanted=[string(storeNames)];
  mode=string(mode);
  // versionchange is a valid enum value, but not an allowed transaction()
  // mode. That algorithm-level check follows store existence validation.
  if(!['readonly','readwrite','versionchange'].includes(mode))throw error('TypeError','Invalid transaction mode');
  if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw error('TypeError','Options must be a dictionary');
  const rawDurability=options?.durability,durability=rawDurability===undefined?'default':string(rawDurability);
  if(!['default','strict','relaxed'].includes(durability))throw error('TypeError','Invalid transaction durability');
  if(db.closed||db.upgrade)throw dom('InvalidStateError','Database is closing or upgrading');
  if(!wanted.length)throw dom('InvalidAccessError','Empty transaction scope');
  const scope=[...new Set(wanted)].map(name=>{const meta=db.schema.find(x=>x.name===name);if(!meta)throw dom('NotFoundError','Object store not found');return meta;});
  if(mode==='versionchange')throw error('TypeError','Invalid transaction mode');
  const id=db.send({action:'transaction',connection:db.id,mode,scope:scope.map(x=>x.id)}).then(value=>value.transaction);
  return transaction(db,mode,scope,id,false,db.version,durability).object;
 };
 IDBTransaction.prototype.objectStore=function(name){
  const tx=txState(this);if(!arguments.length)throw error('TypeError','Missing object store name');name=string(name);
  if(tx.life.state==='finished'||tx.life.state==='aborting')throw dom('InvalidStateError','Transaction finished');
  const meta=tx.scope.find(x=>x.name===name&&!x.deleted);if(!meta)throw dom('NotFoundError','Object store not found');return store(tx,meta);
 };
 IDBTransaction.prototype.abort=function(){txState(this).life.abort();};
 IDBTransaction.prototype.commit=function(){txState(this).life.commit();};
 const sequenceStringError=(_name,message)=>conversionError(message);
 const sequenceObject=value=>value!==null&&(typeof value==='object'||typeof value==='function');
 function stringSequence(value,method){
  const iterator=Reflect.apply(method,value,[]);
  if(!sequenceObject(iterator))throw conversionError('Iterator must return an object');
  const next=iterator.next;
  if(typeof next!=='function')throw conversionError('Iterator next must be callable');
  const values=[];
  for(;;){
   const step=Reflect.apply(next,iterator,[]);
   if(!sequenceObject(step))throw conversionError('Iterator result must be an object');
   if(step.done)return values;
   // Web IDL sequences propagate conversion failures without IteratorClose.
   const item=step.value;
   // JSC suppresses recursive joins by substituting an empty string. For
   // Web IDL this silently turns a cyclic array into a valid empty key path.
   // Detect a direct self-reference only on an ordinary array with its
   // original conversion methods. Never run extra getters or proxy traps.
   if(item===value && !types.isProxy(value) && Array.isArray(value) &&
      Object.getPrototypeOf(value)===ArrayCtor.prototype &&
      Object.getOwnPropertyDescriptor(value,values.length)?.value===value &&
      !(Symbol.toPrimitive in value) && !Object.hasOwn(value,'toString') && !Object.hasOwn(value,'join') &&
      Object.getOwnPropertyDescriptor(ArrayCtor.prototype,'toString')?.value===arrayString &&
      Object.getOwnPropertyDescriptor(ArrayCtor.prototype,'join')?.value===arrayJoin)
    throw new (ConversionRangeError??RangeError)('Maximum call stack size exceeded');
   values.push(encodingString(item,sequenceStringError));
  }
 }
 function convertKeyPath(value,nullable=false){
  if(nullable&&value==null)return null;
  let iterator;
  if(value!==null&&(typeof value==='object'||typeof value==='function'))iterator=value[Symbol.iterator];
  if(iterator==null)return string(value);
  if(typeof iterator!=='function')throw conversionError('Key path iterator is not callable');
  return stringSequence(value,iterator);
 }
 IDBDatabase.prototype.createObjectStore=function(name,options={}){
  const db=dbState(this);
  if(!arguments.length)throw error('TypeError','Missing object store name');
  name=string(name);
  if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw error('TypeError','Options must be a dictionary');
  // WebIDL dictionary members are converted in name order, before the
  // operation's state checks. Snapshot sequences instead of retaining input.
  const autoIncrement=Boolean(options?.autoIncrement),keyPath=convertKeyPath(options?.keyPath,true),tx=db.upgrade;
  if(!tx)throw dom('InvalidStateError','No upgrade transaction');
  if(!tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
  if(keyPath!==null&&!validIDBKeyPath(keyPath))throw dom('SyntaxError','Invalid keyPath');
  if(db.schema.some(x=>x.name===name))throw dom('ConstraintError','Duplicate store name');
  if(autoIncrement&&(keyPath===''||Array.isArray(keyPath)))throw dom('InvalidAccessError','Invalid auto-increment keyPath');
  const ready=deferred(),meta={name,keyPath,autoIncrement,indexes:[],id:ready.promise};db.schema.push(meta);tx.scope.push(meta);
  tx.life.request('createStore',[name,{keyPath,autoIncrement}],out=>{if(out.error){ready.reject(out.error);return {};}meta.id=out.result;ready.resolve(out.result);});
  return store(tx,meta);
 };
 IDBDatabase.prototype.deleteObjectStore=function(name){
  const db=dbState(this);
  if(!arguments.length)throw error('TypeError','Missing object store name');
  name=string(name);const tx=db.upgrade;
  if(!tx)throw dom('InvalidStateError','No upgrade transaction');
  if(!tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
  const index=db.schema.findIndex(x=>x.name===name);if(index<0)throw dom('NotFoundError','Object store not found');
  const [meta]=db.schema.splice(index,1);meta.deleted=true;tx.scope.splice(tx.scope.indexOf(meta),1);
  // Retained handles observe deletion immediately. Rollback restores only
  // indexes present before the upgrade, leaving newly created indexes deleted.
  for(const index of meta.indexes)index.deleted=true;
  meta.indexes=[];
  tx.life.request('deleteStore',[()=>meta.id],()=>({}));
 };
 function put(object,value,key,overwrite,source=object,prepared=null){
  const {meta,tx}=checkStore(object,true),snapshot=prepared??tx.life.serialize(value,prepareValue);let encoded=null;
  if(meta.keyPath!==null){
   if(key!==undefined)throw dom('DataError','Inline key does not accept an explicit key');
   key=evaluateIDBKeyPath(snapshot.value,meta.keyPath);
   if(key===MISSING_KEY_PATH){if(!meta.autoIncrement||!canInjectIDBKey(snapshot.value,meta.keyPath))throw dom('DataError','Missing inline key');key=undefined;}
  }
  if(key!==undefined)encoded=encodeIDBKey(key);else if(!meta.autoIncrement)throw dom('DataError','Missing key');
  return request(source,'putValue',[()=>meta.id,encoded,snapshot.bytes,{overwrite}],row=>decodeIDBKey(row.key),true);
 }
 // WebIDL checks the receiver and required argument count before the IDB
 // algorithm. Keep the extra brand lookup confined to missing-argument calls.
 IDBObjectStore.prototype.put=function(value,key=undefined){if(!arguments.length){slot(storeSlots,this);throw error('TypeError','Missing value');}return put(this,value,key,true);};
 IDBObjectStore.prototype.add=function(value,key=undefined){if(!arguments.length){slot(storeSlots,this);throw error('TypeError','Missing value');}return put(this,value,key,false);};
 function decode(meta,row){
  if(!row)return undefined;
  let value;
  try{value=readIDBValue(row.value,geometry?.hydrate,images?.hydrate,fileLists?.create,certificates?.hydrate??null,fileHandles?.hydrate??null);}
  catch{throw dom('DataCloneError','The stored value cannot be deserialized in this realm');}
  if(meta.autoIncrement&&meta.keyPath!==null)injectIDBKey(value,meta.keyPath,decodeIDBKey(row.key));
  return value;
 }
 // Keep cursor and IDBRecord values lazy independently of request.result.
 // Cache only successful reads, and release the bytes once materialized.
 function readValue(state){
  if(state.read){state.value=state.read();state.read=null;}
  return state.value;
 }
 IDBObjectStore.prototype.get=function(query){if(!arguments.length){slot(storeSlots,this);throw error('TypeError','Missing query');}const {meta}=checkStore(this);if(query==null)throw dom('DataError','Missing query');const range=ranges.toRange(query);return request(this,'scan',[()=>meta.id,range,{limit:1}],rows=>decode(meta,rows[0]));};
 function readCount(count){
  if(count===undefined)return -1;
  count=Math.trunc(typeof count==='number'?count:geometryNumber(count,failConversion));
  if(!Number.isFinite(count)||count<0||count>4294967295)throw conversionError('Invalid count');
  return count===0?-1:count;
 }
 // Match the key-vs-dictionary distinction used by IndexedDB, including
 // native brands rather than page-controlled Symbol.toStringTag properties.
 function bulkOptions(query,count,recordsOnly=false){
  let limit=recordsOnly?-1:readCount(count),direction='next';
  const object=query!==null&&(typeof query==='object'||typeof query==='function');
  const dictionary=recordsOnly||(object&&!ranges.isRange(query)&&!types.isDate(query)&&!Array.isArray(query)&&!types.isArrayBuffer(query)&&!ArrayBuffer.isView(query));
  if(dictionary){
   if(query!=null&&!object)throw error('TypeError','Options must be a dictionary');
   const options=query;
   limit=readCount(options?.count);
   const rawDirection=options?.direction;
   direction=rawDirection===undefined?'next':string(rawDirection);
   if(!['next','prev','nextunique','prevunique'].includes(direction))throw error('TypeError','Invalid direction');
   query=options?.query;
  }
  return {range:ranges.toRange(query),limit,reverse:direction.startsWith('prev'),unique:direction.endsWith('unique')};
 }
 const recordSlots=new WeakMap();
 function IDBRecord(){throw error('TypeError','Illegal constructor');}
 Object.defineProperty(IDBRecord.prototype,Symbol.toStringTag,{value:'IDBRecord',configurable:true});
 for(const name of ['key','primaryKey','value'])Object.defineProperty(IDBRecord.prototype,name,{enumerable:true,configurable:true,get(){
  const state=recordSlots.get(this);if(!state)throw error('TypeError','Illegal invocation');
  return name==='value'?readValue(state):state[name];
 }});
 function record(meta,row,index=false){
  const object=Object.create(IDBRecord.prototype);
  recordSlots.set(object,{key:expose(decodeIDBKey(row.key)),primaryKey:expose(decodeIDBKey(index?row.primary_key:row.key)),
   read:()=>expose(decode(meta,index?{key:row.primary_key,value:row.value}:row))});
  return object;
 }
 IDBObjectStore.prototype.getKey=function(query){
  if(!arguments.length){slot(storeSlots,this);throw error('TypeError','Missing query');}
  const {meta}=checkStore(this);
  if(query==null)throw dom('DataError','Missing query');
  return request(this,'scan',[()=>meta.id,ranges.toRange(query),{limit:1,keyOnly:true}],rows=>rows.length?decodeIDBKey(rows[0].key):undefined);
 };
 for(const method of ['getAll','getAllKeys','getAllRecords'])IDBObjectStore.prototype[method]=function(query=undefined,count=undefined){
  const {meta}=checkStore(this),{range,...options}=bulkOptions(query,count,method==='getAllRecords'),keyOnly=method==='getAllKeys';
  return request(this,'scan',[()=>meta.id,range,{...options,keyOnly}],rows=>rows.map(row=>keyOnly?decodeIDBKey(row.key):method==='getAllRecords'?record(meta,row):decode(meta,row)));
 };
 IDBObjectStore.prototype.count=function(query=undefined){const {meta}=checkStore(this);return request(this,'count',[()=>meta.id,ranges.toRange(query)]);};
 IDBObjectStore.prototype.delete=function(query){if(!arguments.length){slot(storeSlots,this);throw error('TypeError','Missing query');}const {meta}=checkStore(this,true);if(query==null)throw dom('DataError','Missing query');return request(this,'delete',[()=>meta.id,ranges.toRange(query)],()=>undefined,true);};
 IDBObjectStore.prototype.clear=function(){const {meta}=checkStore(this,true);return request(this,'delete',[()=>meta.id,null],()=>undefined,true);};
 function checkIndex(object){
  const state=slot(indexSlots,object);
  if(state.meta.deleted||state.storeMeta.deleted)throw dom('InvalidStateError','Index was deleted');
  if(!state.tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
  return state;
 }
 function indexObject(object,meta){
  const {tx,meta:storeMeta}=slot(storeSlots,object);let index=tx.indexes.get(meta);
  if(!index){
   index=Object.create(IDBIndex.prototype);
   bindings.set(index,owners.get(IDBIndex));
   tx.indexes.set(meta,index);
   indexSlots.set(index,{tx,meta,storeMeta,objectStore:object});
  }
  return index;
 }
 for(const name of ['name','unique','multiEntry'])getter(IDBIndex.prototype,name,function(){return slot(indexSlots,this).meta[name];});
 getter(IDBIndex.prototype,'keyPath',function(){return keyPath(slot(indexSlots,this));});
 getter(IDBIndex.prototype,'objectStore',function(){return slot(indexSlots,this).objectStore;});
 for(const [prototype,slots,isIndex] of [[IDBObjectStore.prototype,storeSlots,false],[IDBIndex.prototype,indexSlots,true]]){
  Object.defineProperty(prototype,'name',{...Object.getOwnPropertyDescriptor(prototype,'name'),set(value){
   const state=slot(slots,this),name=string(value),{meta,tx}=state;
   if(tx.mode!=='versionchange'||meta.deleted||(isIndex&&state.storeMeta.deleted))throw dom('InvalidStateError','Rename requires an existing schema object and upgrade');
   if(!tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
   if(meta.name===name)return;
   const siblings=isIndex?state.storeMeta.indexes:dbState(tx.db).schema;
   if(siblings.some(item=>item!==meta&&!item.deleted&&item.name===name))throw dom('ConstraintError','Duplicate name');
   meta.name=name;
   tx.life.request(isIndex?'renameIndex':'renameStore',[()=>meta.id,name],()=>({}));
  }});
 }

 IDBObjectStore.prototype.index=function(name){
  const {tx,meta}=slot(storeSlots,this);
  if(!arguments.length)throw error('TypeError','Missing index name');
  name=string(name);
  if(meta.deleted||['finished','aborting'].includes(tx.life.state))throw dom('InvalidStateError','Store or transaction unavailable');
  const index=meta.indexes.find(item=>item.name===name&&!item.deleted);
  if(!index)throw dom('NotFoundError','Index not found');return indexObject(this,index);
 };
 IDBObjectStore.prototype.createIndex=function(name,keyPath,options={}){
  const state=slot(storeSlots,this);
  if(arguments.length<2)throw error('TypeError','Missing index name or key path');
  name=string(name);keyPath=convertKeyPath(keyPath);
  if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw error('TypeError','Options must be a dictionary');
  const multiEntry=Boolean(options?.multiEntry),unique=Boolean(options?.unique);
  if(state.tx.mode!=='versionchange')throw dom('InvalidStateError','Index creation requires upgrade');
  checkStore(this,true);
  if(state.meta.indexes.some(item=>item.name===name))throw dom('ConstraintError','Duplicate index name');
  if(!validIDBKeyPath(keyPath))throw dom('SyntaxError','Invalid keyPath');
  if(multiEntry&&Array.isArray(keyPath))throw dom('InvalidAccessError','Compound multiEntry index');
  const ready=deferred(),meta={id:ready.promise,name,keyPath,multiEntry,unique};state.meta.indexes.push(meta);
  state.tx.life.request('createValueIndex',[()=>state.meta.id,name,{keyPath,multiEntry,unique}],out=>{
   if(out.error){ready.reject(out.error);return {};}
   meta.id=out.result;ready.resolve(out.result);
  });return indexObject(this,meta);
 };
 IDBObjectStore.prototype.deleteIndex=function(name){
  const state=slot(storeSlots,this);
  if(!arguments.length)throw error('TypeError','Missing index name');
  name=string(name);
  if(state.tx.mode!=='versionchange')throw dom('InvalidStateError','Index deletion requires upgrade');
  checkStore(this,true);
  const position=state.meta.indexes.findIndex(item=>item.name===name);
  if(position<0)throw dom('NotFoundError','Index not found');
  const [meta]=state.meta.indexes.splice(position,1);meta.deleted=true;
  state.tx.life.request('deleteIndex',[()=>meta.id],()=>({}));
 };
 for(const method of ['get','getKey','getAll','getAllKeys','getAllRecords','count']){
  const single=method==='get'||method==='getKey';
  IDBIndex.prototype[method]=function(query=undefined,count=undefined){
   if(single&&!arguments.length){slot(indexSlots,this);throw error('TypeError','Missing query');}
   const {meta,storeMeta}=checkIndex(this);
   if(single&&query==null)throw dom('DataError','Missing query');
   if(method==='count')return request(this,'countIndex',[()=>meta.id,ranges.toRange(query)]);
   const {range,...options}=single?{range:ranges.toRange(query),limit:1}:bulkOptions(query,count,method==='getAllRecords'),keyOnly=method==='getKey'||method==='getAllKeys';
   return request(this,'scanIndex',[()=>meta.id,range,{...options,keyOnly}],rows=>{
    const values=rows.map(row=>method==='getKey'||method==='getAllKeys'?decodeIDBKey(row.primary_key):method==='getAllRecords'?record(storeMeta,row,true):decode(storeMeta,{key:row.primary_key,value:row.value}));
    return single?values[0]:values;
   });
  };
  if(single)Object.defineProperty(IDBIndex.prototype[method],'length',{value:1});
 }
 function checkCursorSource(state,write=false){
  // Cursor algorithms check transaction activity before a deleted source;
  // object-store/index methods deliberately use the opposite order.
  if(!state.tx.life.active)throw dom('TransactionInactiveError','Transaction is inactive');
  if(write&&state.tx.mode==='readonly')throw dom('ReadOnlyError','Transaction is readonly');
  if(state.meta.deleted||state.storeMeta.deleted)throw dom('InvalidStateError','Cursor source was deleted');
  return state;
 }
 function checkCursor(object,write=false,state=slot(cursorSlots,object)){
  checkCursorSource(state,write);
  return checkCursorPosition(state,write);
 }
 function checkCursorPosition(state,write=false){
  if(!state.positioned)throw dom('InvalidStateError','Cursor has no current record');
  if(write&&state.keyOnly)throw dom('InvalidStateError','Key cursor cannot modify values');
  return state;
 }
 for(const name of ['source','direction','request','key','primaryKey'])getter(IDBCursor.prototype,name,function(){return slot(cursorSlots,this)[name];});
 getter(IDBCursorWithValue.prototype,'value',function(){return readValue(slot(cursorSlots,this));});
 function moveCursor(state,{target=null,count=1}={}){
  state.positioned=false;state.controller.pending();
  state.tx.life.request(state.index?'seekIndex':'seekStore',[()=>state.meta.id,state.range,{direction:state.direction,keyOnly:state.keyOnly,after:state.after,target,count}],out=>{
   if(out.error)return state.controller.fail(out.error);
   const row=out.result;
   if(!row)return state.controller.succeed(null);
   state.after={key:row.key,primaryKey:state.index?row.primary_key:row.key};
   state.key=expose(decodeIDBKey(state.after.key));state.primaryKey=expose(decodeIDBKey(state.after.primaryKey));
   if(!state.keyOnly){
    const current={key:state.after.primaryKey,value:row.value};
    state.value=undefined;
    state.read=()=>expose(decode(state.storeMeta,current));
   }
   state.positioned=true;return state.controller.succeed(state.object);
  });
 }
 function openCursor(source,query,direction,keyOnly){
  direction=string(direction);if(!['next','nextunique','prev','prevunique'].includes(direction))throw error('TypeError','Invalid cursor direction');
  const index=indexSlots.has(source),data=index?checkIndex(source):checkStore(source),controller=requests.create({source,transaction:data.tx.object});
  const object=Object.create((keyOnly?IDBCursor:IDBCursorWithValue).prototype);
  const state={object,source,direction,keyOnly,index,tx:data.tx,meta:data.meta,storeMeta:index?data.storeMeta:data.meta,store:index?data.objectStore:source,range:ranges.toRange(query),controller,request:controller.request,after:null,positioned:false};
  bindings.set(object,owners.get(IDBCursor));
  cursorSlots.set(object,state);moveCursor(state);return controller.request;
 }
 for(const proto of [IDBObjectStore.prototype,IDBIndex.prototype]){
  proto.openCursor=function(query=undefined,direction='next'){return openCursor(this,query,direction,false);};
  proto.openKeyCursor=function(query=undefined,direction='next'){return openCursor(this,query,direction,true);};
 }
 IDBCursor.prototype.continue=function(key=undefined){
  const state=checkCursor(this);let target=null;
  if(key!==undefined){const encoded=encodeIDBKey(key),comparison=Buffer.compare(encoded,state.after.key);if(state.direction.startsWith('prev')?comparison>=0:comparison<=0)throw dom('DataError','Cursor must move forward in its direction');target={key:encoded};}
  moveCursor(state,{target});
 };
 IDBCursor.prototype.advance=function(count){
  const state=slot(cursorSlots,this);
  if(!arguments.length)throw error('TypeError','Missing advance count');
  count=typeof count==='number'?count:geometryNumber(count,failConversion);if(!Number.isFinite(count)||Math.trunc(count)<=0||Math.trunc(count)>4294967295)throw conversionError('Invalid advance count');
  checkCursor(this,false,state);moveCursor(state,{count:Math.trunc(count)});
 };
 IDBCursor.prototype.continuePrimaryKey=function(key,primaryKey){
  if(arguments.length<2){slot(cursorSlots,this);throw error('TypeError','Missing key or primary key');}
  const state=checkCursorSource(slot(cursorSlots,this));
  if(!state.index||state.direction.endsWith('unique'))throw dom('InvalidAccessError','Requires a non-unique index cursor');
  // Source kind/direction precede got-value and key conversion for this method.
  checkCursorPosition(state);
  const encoded=encodeIDBKey(key),primary=encodeIDBKey(primaryKey),comparison=Buffer.compare(encoded,state.after.key)||Buffer.compare(primary,state.after.primaryKey);
  if(state.direction==='prev'?comparison>=0:comparison<=0)throw dom('DataError','Cursor must move forward in its direction');
  moveCursor(state,{target:{key:encoded,primaryKey:primary}});
 };
 IDBCursor.prototype.update=function(value){
  if(!arguments.length){slot(cursorSlots,this);throw error('TypeError','Missing value');}
  const state=checkCursor(this,true),snapshot=state.tx.life.serialize(value,prepareValue),path=state.storeMeta.keyPath;
  if(path!==null){const key=evaluateIDBKeyPath(snapshot.value,path);if(key===MISSING_KEY_PATH||Buffer.compare(encodeIDBKey(key),state.after.primaryKey)!==0)throw dom('DataError','Cursor update cannot change the primary key');}
  return put(state.store,snapshot.value,path===null?decodeIDBKey(state.after.primaryKey):undefined,true,this,snapshot);
 };
 IDBCursor.prototype.delete=function(){
  const state=checkCursor(this,true),key=state.after.primaryKey;
  return request(this,'delete',[()=>state.storeMeta.id,{lower:key,upper:key}],()=>undefined,true);
 };
 const factories=new WeakMap();
 function createFactory(send){
  const object=Object.create(IDBFactory.prototype);
  bindings.set(object,owners.get(IDBFactory));
  factories.set(object,{send,connectionResults:new Map()});
  return object;
 }
 IDBFactory.prototype.cmp=function(a,b){if(!factories.has(this))throw error('TypeError','Illegal invocation');if(arguments.length<2)throw error('TypeError','Missing key');return Math.sign(Buffer.compare(encodeIDBKey(a),encodeIDBKey(b)));};
 function open(name,version,remove,{send,connectionResults}){
  if(!storageAllowed())throw dom('SecurityError','Opaque origin cannot access IndexedDB');
  name=string(name);if(version!==undefined){version=typeof version==='number'?version:geometryNumber(version,failConversion);if(!Number.isFinite(version)||version<1||version>=2**53)throw conversionError('Invalid version');version=Math.trunc(version);}
  const controller=requests.create({open:true}),id=++next,entry={controller,name,send,upgrade:null};pending.set(id,entry);
  // The host serializes operations. Its next reply can still arrive before
  // a renderer has dispatched the previous upgrade's abort/complete task.
  // Preserve per-name delivery order without holding up unrelated databases
  // or delaying submission of a delete/open to the host connection queue.
  const previous=connectionResults.get(name),delivered=deferred();
  entry.previous=previous;
  entry.delivered=delivered.promise;
  connectionResults.set(name,delivered.promise);
  const finish=async deliver=>{
   if(previous)await previous;
   if(entry.upgrade)await entry.upgrade.done.promise;
   task(()=>{
    pending.delete(id);controller.setTransaction(null);
    try{deliver()}finally{
     delivered.resolve();
     if(connectionResults.get(name)===delivered.promise)connectionResults.delete(name);
    }
   });
  };
  send({action:remove?'delete':'open',name,version,request:id}).then(result=>finish(()=>{
    if(remove){controller.setResult(undefined);controller.dispatch(new VersionEvent('success',{oldVersion:result.oldVersion,newVersion:null}));}
    else{const db=database(result.connection,name,result.version,result.schema,send);db.schema=result.schema;controller.succeed(db.object);}
  }),cause=>finish(()=>controller.fail(cause)));
  return controller.request;
 }
 IDBFactory.prototype.databases=function(){
  const PromiseCtor=global().Promise??Promise;
  if(!factories.has(this))return PromiseCtor.reject(error('TypeError','Invalid invocation'));
  if(!storageAllowed())return PromiseCtor.reject(dom('SecurityError','Opaque origin cannot access IndexedDB'));
  return new PromiseCtor((resolve,reject)=>{try{factories.get(this).send({action:'databases'}).then(value=>resolve(expose(value)),reject);}catch(cause){reject(cause);}});
 };
 IDBFactory.prototype.open=function(name,version=undefined){if(!factories.has(this)||!arguments.length)throw error('TypeError','Invalid invocation');return open(name,version,false,factories.get(this));};
 IDBFactory.prototype.deleteDatabase=function(name){if(!factories.has(this)||!arguments.length)throw error('TypeError','Invalid invocation');return open(name,undefined,true,factories.get(this));};
 async function receive(event){
  // Versionchange targets a connection whose open success may still be a
  // queued task. Give that success handler a chance to attach its listener.
  // Upgrade/blocked belong to the next request and wait only for its predecessor.
  const owner=pending.get(event.request);
  const before=event.type==='versionchange'?owner?.delivered:owner?.previous;
  if(before)await before;
  return new Promise((resolve,reject)=>task(()=>{
  try{
   const entry=pending.get(event.request);
   if(event.type==='upgradeneeded'&&entry){
    const db=database(event.connection,entry.name,event.newVersion,event.schema,entry.send);
    db.openDelivery=entry.delivered;
    entry.delivered.then(()=>{db.openDelivery=null});
    const tx=transaction(db,'versionchange',[...db.schema],Promise.resolve(event.transaction),true,event.oldVersion);db.upgrade=tx;entry.upgrade=tx;
    tx.openRequest=entry.controller;
    entry.controller.setResult(db.object);entry.controller.setTransaction(tx.object);
    const outcome=entry.controller.dispatch(new VersionEvent('upgradeneeded',event));
    if(outcome.threw)tx.life.abort(dom('AbortError','Upgrade handler threw'));
    taskCleanup(()=>tx.life.finishTask());
   }else if(event.type==='blocked'&&entry)entry.controller.dispatch(new VersionEvent('blocked',event));
   else if(event.type==='versionchange'){const db=databases.get(event.connection);if(db&&!db.closed)dispatchTaskEvent(db.object,new VersionEvent('versionchange',event));}
   resolve();
  }catch(cause){reject(cause);}
 }));}
 const interfaces={IDBRecord,DOMStringList:lists.DOMStringList,IDBRequest:requests.IDBRequest,IDBOpenDBRequest:requests.IDBOpenDBRequest,IDBDatabase,IDBTransaction,IDBObjectStore,IDBIndex,IDBCursor,IDBCursorWithValue,IDBFactory,IDBKeyRange:ranges.IDBKeyRange,IDBVersionChangeEvent:VersionEvent};
 for(const Interface of [IDBFactory,IDBDatabase,IDBTransaction,IDBObjectStore,IDBIndex,IDBCursor])
  bindOperations(Interface,owners);
 const factory=createFactory(rpc);
 // Complete Web IDL metadata before these realm-local interfaces reach page code.
 for(const Interface of Object.values(interfaces)){
  Object.defineProperty(Interface,'prototype',{writable:false});
  for(const [name,descriptor] of Object.entries(Object.getOwnPropertyDescriptors(Interface.prototype))){
   if(name==='constructor')continue;
   for(const [fn,prefix] of [[descriptor.value,''],[descriptor.get,'get '],[descriptor.set,'set ']]){
    if(typeof fn==='function'&&fn.name!==prefix+name)Object.defineProperty(fn,'name',{value:prefix+name});
   }
  }
 }
 let initialized=false;
 return {indexedDB:factory,createFactory,receive,interfaces,createStringList:lists.create,
  setFileHandles(adapter){fileHandles=adapter},
  // A pagehide handler can start a final write and close the connection
  // while its transaction is still pending. Let it commit before freezing.
  async settleForHistory(){
   if(transactions.size)await Promise.all([...transactions]);
   return !transactions.size&&!pending.size;
  },
  transportError:(name,message)=>name==='TypeError'?error(name,message):dom(name,message),
  initialize(page,holder=page){
  if(initialized)return;initialized=true;
  ArrayCtor=page.Array;ConversionTypeError=page.TypeError;ConversionRangeError=page.RangeError;
  arrayString=ArrayCtor.prototype.toString;arrayJoin=ArrayCtor.prototype.join;
  lists.initialize(page);
  errorTypes={DOMException:page.DOMException,TypeError:page.TypeError,QuotaExceededError:page.QuotaExceededError};
  const functionPrototype=page.Function.prototype,TypeError=page.TypeError;
  // Only base constructors take Function.prototype. Derived interfaces must
  // keep their EventTarget / Event / IDBCursor constructor inheritance.
  for(const Interface of [IDBRecord,lists.DOMStringList,IDBObjectStore,IDBIndex,IDBCursor,IDBFactory,ranges.IDBKeyRange]){
   Object.setPrototypeOf(Interface,functionPrototype);
   // Worker globals do not run the document-wide interface rebasing pass.
   // Each of these prototypes is created for this IDB binding alone.
   Object.setPrototypeOf(Interface.prototype,page.Object?.prototype??Object.prototype);
  }
  for(const Interface of Object.values(interfaces))for(const object of [Interface,Interface.prototype]){
   for(const name of Object.getOwnPropertyNames(object)){
    if(name==='constructor')continue;
    const descriptor=Object.getOwnPropertyDescriptor(object,name);
    // String-named own functions were all created for this realm. In
    // particular do not retarget DOMStringList's shared Array iterator.
    for(const fn of [descriptor.value,descriptor.get,descriptor.set])if(typeof fn==='function')Object.setPrototypeOf(fn,functionPrototype);
   }
  }
  const get=Object.getOwnPropertyDescriptor({get indexedDB(){
   // Web IDL substitutes this realm's global for a null/undefined receiver,
   // whether the attribute is own (Window) or inherited (WorkerGlobalScope).
   if(this!==page&&this!=null)throw new TypeError('Illegal invocation');
   return factory;
  }},'indexedDB').get;
  Object.setPrototypeOf(get,functionPrototype);
  Object.defineProperty(holder,'indexedDB',{get,enumerable:true,configurable:true});
 },dispose(){disposed=true;for(const db of databases.values())db.object.close();pending.clear();databases.clear();}};
}
