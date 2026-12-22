import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';
import {IDBHostEndpoint} from '../lib/indexeddb/host-endpoint.js';
import {createIDBPageAPI} from '../lib/indexeddb/page-api.js';
function setup(observe=()=>{},reply=(_,response)=>response){
 const {window}=parseHTMLDocument('<!doctype html><body>'),service=new IDBStorageService();let targets,api;
 const global={TypeError,DOMException};
 const realm=new BindingRealm(window,{pageGlobal:()=>global,targetOf:real=>targets.targetOf(real),call:(fn,self,args)=>{try{return Reflect.apply(fn,self,args);}catch{}}});
 realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);const {Event}=eventConstructors(realm);
 const endpoint=new IDBHostEndpoint(service.bind({origin:'https://idb.test'}),event=>api.receive(structuredClone(event)));
 api=createIDBPageAPI({targets,Event,rpc:message=>{observe(message);return reply(message,endpoint.handle(structuredClone(message)));},queueTask:fn=>setTimeout(fn,0),taskCleanup:fn=>queueMicrotask(fn),global:()=>global});
 return {...api,close(){api.dispose();endpoint.close();service.close();window.happyDOM.close();}};
}
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const finished=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error??new Error('aborted'));});
test('page API opens, upgrades, writes, reopens and reads actual SQLite data through the endpoint',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('db');let upgradeStore;
  open.onupgradeneeded=()=>{upgradeStore=open.result.createObjectStore('data',{keyPath:'id',autoIncrement:true});upgradeStore.add({text:'hello'});};
  const db=await result(open);expect(db.name).toBe('db');expect(db.version).toBe(1);expect([...db.objectStoreNames]).toEqual(['data']);
  const tx=db.transaction('data'),done=finished(tx);expect(await result(tx.objectStore('data').get(1))).toEqual({text:'hello',id:1});await done;
  db.close();const second=await result(f.indexedDB.open('db'));
  const write=second.transaction('data','readwrite'),written=finished(write);expect(await result(write.objectStore('data').put({id:1,text:'updated'}))).toBe(1);await written;
  const read=second.transaction('data'),readDone=finished(read);expect(await result(read.objectStore('data').getAll())).toEqual([{id:1,text:'updated'}]);await readDone;
 }finally{f.close();}
},15000);
test('database error cancellation preserves writes while uncanceled request errors roll them back',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('db');open.onupgradeneeded=()=>open.result.createObjectStore('data');const db=await result(open);
  for(const canceled of [false,true]){
   db.onerror=event=>{if(canceled)event.preventDefault();};
   const tx=db.transaction('data','readwrite'),store=tx.objectStore('data');
   const complete=new Promise(resolve=>{tx.oncomplete=()=>resolve('complete');tx.onabort=()=>resolve('abort');});
   store.add('one',1);store.add('duplicate',1);store.add('two',2);
   expect(await complete).toBe(canceled?'complete':'abort');
   const read=db.transaction('data'),done=finished(read);expect(await result(read.objectStore('data').count())).toBe(canceled?2:0);await done;
  }
 }finally{f.close();}
},15000);
test('open closed in upgrade reports AbortError after the transaction completes and retains schema',async()=>{
 const f=setup();const events=[];
 try{
  const open=f.indexedDB.open('closed');
  open.onupgradeneeded=()=>{open.result.createObjectStore('saved');open.transaction.oncomplete=()=>events.push('complete');open.result.close();};
  await expect(result(open)).rejects.toMatchObject({name:'AbortError'});expect(events).toEqual(['complete']);
  const db=await result(f.indexedDB.open('closed'));expect([...db.objectStoreNames]).toEqual(['saved']);
 }finally{f.close();}
},15000);

test('aborted upgrade restores page metadata and the stored version before later reopen',async()=>{
 const f=setup();let captured;
 try{
  const first=f.indexedDB.open('db');first.onupgradeneeded=()=>first.result.createObjectStore('original');const db=await result(first);db.close();
  const upgrade=f.indexedDB.open('db',2);
  upgrade.onupgradeneeded=()=>{captured=upgrade.result;captured.createObjectStore('temporary');captured.deleteObjectStore('original');upgrade.transaction.abort();expect(captured.version).toBe(1);expect([...captured.objectStoreNames]).toEqual(['original']);expect([...upgrade.transaction.objectStoreNames]).toEqual(['original']);};
  await expect(result(upgrade)).rejects.toMatchObject({name:'AbortError'});
  expect(captured.version).toBe(1);expect([...captured.objectStoreNames]).toEqual(['original']);
  expect(()=>captured.transaction('original')).toThrow();
  const reopened=await result(f.indexedDB.open('db'));expect(reopened.version).toBe(1);expect([...reopened.objectStoreNames]).toEqual(['original']);
 }finally{f.close();}
},15000);

test('success callbacks can enqueue another request before automatic transaction commit',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('db');open.onupgradeneeded=()=>open.result.createObjectStore('data');const db=await result(open);
  const tx=db.transaction('data','readwrite'),done=finished(tx),store=tx.objectStore('data'),seen=[];
  store.add('a',1).onsuccess=()=>{seen.push(1);store.add('b',2).onsuccess=()=>seen.push(2);};
  await done;expect(seen).toEqual([1,2]);expect(()=>store.add('c',3)).toThrow(expect.objectContaining({name:'TransactionInactiveError'}));
  const read=db.transaction('data'),readDone=finished(read);expect(await result(read.objectStore('data').getAll())).toEqual(['a','b']);await readDone;
 }finally{f.close();}
},15000);

test('index API backfills records and tracks writes, generated keys, and canceled unique errors',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('indexes');
  open.onupgradeneeded=()=>{
   const store=open.result.createObjectStore('s',{keyPath:'id',autoIncrement:true});
   store.add({name:'a',tags:['x','x','y']});
   store.createIndex('id','id',{unique:true});store.createIndex('name','name',{unique:true});store.createIndex('tags','tags',{multiEntry:true});
  };
  const db=await result(open),tx=db.transaction('s','readwrite'),done=finished(tx),store=tx.objectStore('s');
  db.onerror=event=>event.preventDefault();
  store.add({name:'a'});
  const add=store.add({name:'b',tags:['x']});
  expect(await result(add)).toBe(2);await done;
  const read=db.transaction('s'),readDone=finished(read),s=read.objectStore('s'),byID=s.index('id');
  expect(byID.objectStore).toBe(s);expect(s.index('id')).toBe(byID);
  const all=result(byID.getAll()),keys=result(s.index('tags').getAllKeys('x')),count=result(s.index('tags').count()),one=result(s.index('name').get('b'));
  expect(await all).toEqual([{id:1,name:'a',tags:['x','x','y']},{id:2,name:'b',tags:['x']}]);
  expect(await keys).toEqual([1,2]);expect(await count).toBe(3);expect((await one).id).toBe(2);await readDone;
 }finally{f.close();}
},15000);

test('unique index backfill failure aborts upgrades and deleted indexes are restored on abort',async()=>{
 const f=setup();
 try{
  const initial=f.indexedDB.open('backfill');initial.onupgradeneeded=()=>{
   const s=initial.result.createObjectStore('s');s.createIndex('existing','name');s.add({name:'a'},1);s.add({name:'a'},2);
  };
  const db=await result(initial);db.close();
  const bad=f.indexedDB.open('backfill',2);let failedDB;
  bad.onupgradeneeded=()=>{failedDB=bad.result;bad.transaction.objectStore('s').createIndex('unique','name',{unique:true});};
  await expect(result(bad)).rejects.toMatchObject({name:'AbortError'});
  expect(failedDB.version).toBe(1);
  const restore=f.indexedDB.open('backfill',2);let oldIndex,store;
  restore.onupgradeneeded=()=>{
   store=restore.transaction.objectStore('s');oldIndex=store.index('existing');store.deleteIndex('existing');
   store.createIndex('temporary','name');restore.transaction.abort();
   expect([...store.indexNames]).toEqual(['existing']);
  };
  await expect(result(restore)).rejects.toMatchObject({name:'AbortError'});
  expect(()=>oldIndex.get('a')).toThrow(expect.objectContaining({name:'TransactionInactiveError'}));
  const good=await result(f.indexedDB.open('backfill')),tx=good.transaction('s'),done=finished(tx);
  expect([...tx.objectStore('s').indexNames]).toEqual(['existing']);
  expect(await result(tx.objectStore('s').index('existing').count())).toBe(2);await done;
 }finally{f.close();}
},15000);

test('cursor reuses its request and observes mutations between live seeks',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('cursors');open.onupgradeneeded=()=>{const s=open.result.createObjectStore('s');s.createIndex('name','name');for(let i=1;i<=4;i++)s.add({name:i<3?'a':'b'},i);};
  const db=await result(open),tx=db.transaction('s','readwrite'),done=finished(tx),s=tx.objectStore('s'),seen=[];
  const req=s.openCursor();let first;
  req.onsuccess=()=>{
   const cursor=req.result;if(!cursor)return;
   if(!first)first=cursor;expect(cursor).toBe(first);expect(cursor.request).toBe(req);seen.push(cursor.key);
   if(cursor.key===1){const updated=cursor.update({name:'z'});expect(updated.source).toBe(cursor);s.delete(2);s.add({name:'c'},2.5);}
   if(cursor.key===3){expect(cursor.delete().source).toBe(cursor);cursor.advance(1);}else cursor.continue();
   expect(req.readyState).toBe('pending');expect(()=>cursor.continue()).toThrow(expect.objectContaining({name:'InvalidStateError'}));
  };
  await done;expect(seen).toEqual([1,2.5,3,4]);
  const read=db.transaction('s'),readDone=finished(read);expect(await result(read.objectStore('s').index('name').getKey('z'))).toBe(1);await readDone;
 }finally{f.close();}
},15000);

test('index cursors preserve duplicate ordering, primary-key seeks and unique reverse semantics',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('cursor-index');open.onupgradeneeded=()=>{const s=open.result.createObjectStore('s');s.createIndex('name','name');for(let i=1;i<=4;i++)s.add({name:i<4?'a':'b'},i);};
  const db=await result(open);
  for(const direction of ['next','prev','nextunique','prevunique']){
   const tx=db.transaction('s'),done=finished(tx),req=tx.objectStore('s').index('name').openKeyCursor(null,direction),seen=[];
   req.onsuccess=()=>{const c=req.result;if(!c)return;expect('value' in c).toBe(false);seen.push(c.primaryKey);if(direction==='next'&&c.primaryKey===1)c.continuePrimaryKey('a',3);else c.continue();};
   await done;expect(seen).toEqual({next:[1,3,4],prev:[4,3,2,1],nextunique:[1,4],prevunique:[4,1]}[direction]);
  }
 }finally{f.close();}
},15000);

test('cursor seek targets and mutation validation preserve its position and inline primary key',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('cursor-target');open.onupgradeneeded=()=>{const s=open.result.createObjectStore('s',{keyPath:'id'});for(let id=1;id<=5;id++)s.add({id});};
  const db=await result(open),tx=db.transaction('s','readwrite'),done=finished(tx),req=tx.objectStore('s').openCursor(),seen=[];
  req.onsuccess=()=>{
   const c=req.result;if(!c)return;seen.push(c.key);
   expect(()=>c.advance(0)).toThrow(TypeError);
   expect(()=>c.continue(c.key)).toThrow(expect.objectContaining({name:'DataError'}));
   expect(()=>c.update({id:99})).toThrow(expect.objectContaining({name:'DataError'}));
   expect(()=>c.update({})).toThrow(expect.objectContaining({name:'DataError'}));
   if(c.key===1)c.continue(3);else if(c.key===3)c.advance(2);else c.continue();
  };
  await done;expect(seen).toEqual([1,3,5]);
  const next=db.transaction('s','readwrite'),end=finished(next),keys=next.objectStore('s').openKeyCursor();
  keys.onsuccess=()=>{const c=keys.result;expect(()=>c.delete()).toThrow(expect.objectContaining({name:'InvalidStateError'}));expect(()=>c.update({id:1})).toThrow(expect.objectContaining({name:'InvalidStateError'}));};
  await end;
 }finally{f.close();}
},15000);

test('object store key reads preserve order, ranges, limits and count conversion without values',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('keys');
  open.onupgradeneeded=()=>{const s=open.result.createObjectStore('s');for(const key of [3,1,2])s.put({payload:'value'},key);};
  const db=await result(open),tx=db.transaction('s'),done=finished(tx),s=tx.objectStore('s');
  expect(()=>s.getKey()).toThrow(TypeError);
  expect(()=>s.getKey(null)).toThrow(expect.objectContaining({name:'DataError'}));
  for(const count of [NaN,Infinity,-1,4294967296])expect(()=>s.getAllKeys(null,count)).toThrow(TypeError);
  const reads=[s.getKey(2),s.getKey(9),s.getAllKeys(),s.getAllKeys(null,2.9),s.getAllKeys(null,-0.5),s.getAllKeys(2),s.getAll(null,1)];
  expect(await Promise.all(reads.map(result))).toEqual([2,undefined,[1,2,3],[1,2],[1,2,3],[2],[{payload:'value'}]]);
  await done;
 }finally{f.close();}
},15000);

test('bulk dictionaries and branded records support reverse unique scans and native key objects',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('bulk');
  open.onupgradeneeded=()=>{const s=open.result.createObjectStore('s');s.createIndex('group','group');s.put({group:'a'},1);s.put({group:'a'},2);s.put({group:'b'},3);};
  const db=await result(open),tx=db.transaction('s'),done=finished(tx),s=tx.objectStore('s'),i=s.index('group'),seen=[];
  const options={get count(){seen.push('count');return 2},get direction(){seen.push('direction');return 'prev'},get query(){seen.push('query');return undefined}};
  const keys=s.getAllKeys(options,1);
  expect(seen).toEqual(['count','direction','query']);
  expect(()=>s.getAllKeys({direction:'bad'})).toThrow(TypeError);
  expect(()=>s.getAllRecords(1)).toThrow(TypeError);
  expect(()=>s.getAllKeys({},-1)).toThrow(TypeError);
  const reads=[keys,i.getAllKeys({direction:'prevunique'}),i.getAllRecords({direction:'prevunique'}),s.getAllKeys(new Date(0)),s.getAllKeys([1]),s.getAllKeys(new Uint8Array([1]))];
  const [keyResult,unique,records,...empty]=await Promise.all(reads.map(result));
  expect(keyResult).toEqual([3,2]);expect(unique).toEqual([3,1]);expect(empty).toEqual([[],[],[]]);
  expect(records.map(r=>[r.key,r.primaryKey,r.value])).toEqual([['b',3,{group:'b'}],['a',1,{group:'a'}]]);
  expect(records[0] instanceof f.interfaces.IDBRecord).toBe(true);
  expect(records[0].value).toBe(records[0].value);
  expect(()=>new f.interfaces.IDBRecord()).toThrow(TypeError);
  expect(()=>Object.getOwnPropertyDescriptor(f.interfaces.IDBRecord.prototype,'key').get.call({})).toThrow(TypeError);
  await done;
 }finally{f.close();}
},15000);

test('schema renames preserve handle identity and data, reject collisions, and roll back synchronously',async()=>{
 const f=setup();let store,index;
 try{
  const open=f.indexedDB.open('rename');
  open.onupgradeneeded=()=>{
   store=open.result.createObjectStore('old');index=store.createIndex('old-index','tag');
   store.put({tag:'a'},1);store.name='new';index.name='new-index';
   expect(open.transaction.objectStore('new')).toBe(store);expect(store.index('new-index')).toBe(index);
   open.result.createObjectStore('occupied');store.createIndex('occupied','tag');
   expect(()=>{store.name='occupied'}).toThrow(expect.objectContaining({name:'ConstraintError'}));
   expect(()=>{index.name='occupied'}).toThrow(expect.objectContaining({name:'ConstraintError'}));
  };
  const db=await result(open);expect([...db.objectStoreNames]).toEqual(['new','occupied']);
  const read=db.transaction('new'),done=finished(read),s=read.objectStore('new');
  expect(()=>{s.name='other'}).toThrow(expect.objectContaining({name:'InvalidStateError'}));
  expect(await result(s.index('new-index').get('a'))).toEqual({tag:'a'});await done;db.close();
  const upgrade=f.indexedDB.open('rename',2);
  upgrade.onupgradeneeded=()=>{
   store=upgrade.transaction.objectStore('new');index=store.index('new-index');
   store.name='again';index.name='again-index';
   const temporary=upgrade.result.createObjectStore('temporary'),tempIndex=temporary.createIndex('temporary-index','tag');
   upgrade.result.deleteObjectStore('temporary');upgrade.transaction.abort();
   expect([...temporary.indexNames]).toEqual([]);expect(tempIndex.name).toBe('temporary-index');
   expect(store.name).toBe('new');expect(index.name).toBe('new-index');
   expect([...upgrade.result.objectStoreNames]).toEqual(['new','occupied']);
  };
  await expect(result(upgrade)).rejects.toMatchObject({name:'AbortError'});
  const reopened=await result(f.indexedDB.open('rename'));expect(reopened.version).toBe(1);expect([...reopened.objectStoreNames]).toEqual(['new','occupied']);
 }finally{f.close();}
},15000);

test('transaction durability validates options and retains its requested hint after commit',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('durability');open.onupgradeneeded=()=>{expect(open.transaction.durability).toBe('default');open.result.createObjectStore('s');};
  const db=await result(open);
  for(const option of [undefined,null,{}, {durability:'default'}, {durability:'strict'}, {durability:'relaxed'}]){
   const tx=db.transaction('s','readwrite',option),done=finished(tx);tx.objectStore('s').put('saved',1);await done;
   expect(tx.durability).toBe(option?.durability??'default');
  }
  for(const option of [1,'strict',{durability:null},{durability:'invalid'}])expect(()=>db.transaction('s','readwrite',option)).toThrow(TypeError);
  const cause={custom:true};let caught;try{db.transaction('s','readwrite',{get durability(){throw cause}})}catch(error){caught=error}expect(caught).toBe(cause);
 }finally{f.close();}
},15000);

test('factory databases returns committed names and versions through host RPC',async()=>{
 const f=setup();
 try{
  expect(f.indexedDB.databases()).toBeInstanceOf(Promise);
  expect(await f.indexedDB.databases()).toEqual([]);
  const open=f.indexedDB.open('listed',4);const db=await result(open);
  expect(await f.indexedDB.databases()).toEqual([{name:'listed',version:4}]);
  db.close();await result(f.indexedDB.deleteDatabase('listed'));
  expect(await f.indexedDB.databases()).toEqual([]);
  await expect(f.interfaces.IDBFactory.prototype.databases.call({})).rejects.toBeInstanceOf(TypeError);
 }finally{f.close();}
},15000);

test('transaction arguments convert once in IDL order and distinguish enum from invalid mode',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('arguments');open.onupgradeneeded=()=>{for(const name of ['s','7','undefined','null'])open.result.createObjectStore(name);};
  const db=await result(open);
  expect(()=>db.transaction()).toThrow(TypeError);
  expect(()=>db.transaction('missing','versionchange')).toThrow(expect.objectContaining({name:'NotFoundError'}));
  expect(()=>db.transaction('s','versionchange')).toThrow(TypeError);
  const seen=[],names={get [Symbol.iterator](){seen.push('iterator');return function*(){yield {toString(){seen.push('name');return 's'}}}}};
  const tx=db.transaction(names,{toString(){seen.push('mode');return 'readonly'}},{get durability(){seen.push('durability');return 'default'}}),done=finished(tx);
  expect(seen).toEqual(['iterator','name','mode','durability']);
  let calls=0;expect(tx.objectStore({toString(){calls++;return 's'}}).name).toBe('s');expect(calls).toBe(1);
  expect(()=>tx.objectStore()).toThrow(TypeError);await done;
  for(const value of [7,undefined,null]){const t=db.transaction(value);const end=finished(t);expect([...t.objectStoreNames]).toEqual([String(value)]);await end;}
  db.close();expect(()=>db.transaction('missing','versionchange')).toThrow(expect.objectContaining({name:'InvalidStateError'}));
  expect(()=>db.transaction('s','invalid')).toThrow(TypeError);
 }finally{f.close();}
},15000);

for(const when of ['before','after'])test('a delete requested '+when+' aborting an upgrade cannot overtake open.error',async()=>{
 const f=setup();
 try {
  const order=[];
  await new Promise((resolve,reject)=>{
   const open=f.indexedDB.open('a');
   open.onupgradeneeded=()=>{
    const tx=open.transaction;
    tx.onabort=()=>order.push('abort');
    if(when==='after')tx.abort();
    const deletion=f.indexedDB.deleteDatabase('a');
    if(when==='before')tx.abort();
    deletion.onsuccess=()=>{order.push('deleted');resolve()};
    deletion.onerror=()=>reject(deletion.error);
   };
   open.onsuccess=()=>reject(Error('aborted open succeeded'));
   open.onerror=e=>{e.preventDefault();order.push(open.error.name)};
  });
  expect(order).toEqual(['abort','AbortError','deleted']);
 }finally{f.close()}
});

test('queued deletes wait for the corresponding open success before sending versionchange',async()=>{
 const f=setup();
 try{
  const first=await result(f.indexedDB.open('fifo')),events=[];
  let db;
  const last=new Promise((resolve,reject)=>{
   for(const version of [2,3]){
    const open=f.indexedDB.open('fifo',version),del=f.indexedDB.deleteDatabase('fifo');
    open.onupgradeneeded=()=>events.push('upgrade'+version);
    open.onsuccess=()=>{
     events.push('open'+version);
     db=open.result;
     db.onversionchange=()=>events.push('change'+version);
    };
    del.onblocked=()=>{events.push('blocked'+version);db?.close()};
    del.onsuccess=()=>{events.push('delete'+version);if(version===3)resolve()};
    open.onerror=del.onerror=e=>reject(e.target.error);
   }
   first.close();
  });
  await last;
  expect(events).toEqual([2,3].flatMap(v=>['upgrade','open','change','blocked','delete'].map(s=>s+v)));
 }finally{f.close()}
});

test('borrowed store and index methods use the live receiver after their own realm is disposed',async()=>{
 const f=setup(),other=setup();
 try{
  const {get,openCursor}=other.interfaces.IDBIndex.prototype;
  const {put,getAll}=other.interfaces.IDBObjectStore.prototype;
  const {get:name}=Object.getOwnPropertyDescriptor(other.interfaces.IDBObjectStore.prototype,'name');
  const range=other.interfaces.IDBKeyRange.only(1);
  other.close();
  const open=f.indexedDB.open('borrow');
  open.onupgradeneeded=()=>open.result.createObjectStore('s').createIndex('i','n');
  const db=await result(open),tx=db.transaction('s','readwrite'),done=finished(tx);
  const store=tx.objectStore('s'),index=store.index('i');
  expect(name.call(store)).toBe('s');
  store.put=()=>{throw Error('overridden')};
  expect(()=>get.call(store,1)).toThrow(TypeError);
  const write=put.call(store,{n:1},1);
  const read=get.call(index,1);
  expect(read).toBeInstanceOf(f.interfaces.IDBRequest);
  const values=getAll.call(store,range);
  const cursor=openCursor.call(index);
  const results=await Promise.all([write,read,values,cursor].map(result));
  expect(results.slice(0,3)).toEqual([1,{n:1},[{n:1}]]);
  expect(results[3]).toBeInstanceOf(f.interfaces.IDBCursorWithValue);
  await done;
  db.close();
 }finally{f.close()}
});

test('self-referential Web IDL sequences reject recursive joins but preserve custom conversion',async()=>{
 const f=setup();
 try{
  const open=f.indexedDB.open('cycles');
  const errors=[];
  open.onupgradeneeded=()=>{
   const db=open.result,cycle=[];
   cycle.push(cycle);
   try{db.createObjectStore('invalid',{keyPath:cycle})}catch(e){errors.push(e)}
   let reads=0;
   Object.defineProperty(cycle,'toString',{get(){reads++;return ()=>"id"}});
   const store=db.createObjectStore('custom',{keyPath:cycle});
   errors.push(reads,store.keyPath[0]);
  };
  const db=await result(open);
  expect(errors[0]).toBeInstanceOf(RangeError);
  expect(errors.slice(1)).toEqual([1,'id']);
  expect([...db.objectStoreNames]).toEqual(['custom']);
  db.close();
 }finally{f.close()}
});

test('consecutive writes share bounded RPCs without coalescing tasks, crossing reads or hiding pending states',async()=>{
 const sent=[],events=[];
 const f=setup(m=>{
  if(m.action==='putValues')sent.push(m.writes.length);
  else if(m.action==='request')sent.push(m.operation);
 });
 try{
  const open=f.indexedDB.open('batches');
  open.onupgradeneeded=()=>open.result.createObjectStore('s');
  const db=await result(open),tx=db.transaction('s','readwrite'),s=tx.objectStore('s'),done=finished(tx);
  sent.length=0;
  const requests=[];
  for(let i=1;i<=34;i++){
   const r=s.put('item'+i,i);
   r.onsuccess=()=>{
    events.push([r.result,requests[i]?.readyState??null]);
    queueMicrotask(()=>events.push('microtask'));
   };
   requests.push(r);
  }
  const count=s.count();
  count.onsuccess=()=>events.push(count.result);
  s.put('last',35);
  s.put(new Uint8Array(256*1024),36);
  s.put('end',37);
  await done;
  expect(sent).toEqual([32,2,'count','putValue','putValue','putValue']);
  expect(events).toEqual([...Array.from({length:34},(_,i)=>[[i+1,i===33?null:'pending'],'microtask']).flat(),34]);
  db.close();
 }finally{f.close()}
},15000);

test('a canceled batched constraint failure resumes its suffix before writes appended from onerror',async()=>{
 const calls=[],events=[];
 const f=setup(m=>{if(m.action==='putValues')calls.push(m.writes.length)});
 try{
  const open=f.indexedDB.open('resume');
  open.onupgradeneeded=()=>open.result.createObjectStore('s',{autoIncrement:true}).createIndex('u','name',{unique:true});
  const db=await result(open),tx=db.transaction('s','readwrite'),s=tx.objectStore('s'),done=finished(tx);
  const save=name=>{
   const r=s.add({name});
   r.onsuccess=()=>events.push([name,r.result]);
   return r;
  };
  save('a');
  save('a').onerror=e=>{
   e.preventDefault();
   events.push(e.target.error.name);
   save('d');
  };
  save('b');save('c');
  await done;
  expect(calls).toEqual([4,3]);
  expect(events).toEqual([['a',1],'ConstraintError',['b',2],['c',3],['d',4]]);
  db.close();
 }finally{f.close()}
},15000);

test('aborting in a success handler rolls back prefetched writes and delivers AbortError to their requests',async()=>{
 const events=[],f=setup();
 try{
  const open=f.indexedDB.open('rollback');
  open.onupgradeneeded=()=>open.result.createObjectStore('s');
  const db=await result(open),tx=db.transaction('s','readwrite'),s=tx.objectStore('s');
  const done=new Promise(resolve=>{tx.onabort=()=>resolve('abort');tx.oncomplete=()=>resolve('complete')});
  for(const key of [1,2,3]){
   const r=s.add('value',key);
   r.onsuccess=()=>{events.push(r.result);if(key===1)tx.abort()};
   r.onerror=()=>events.push([key,r.error.name]);
  }
  expect(await done).toBe('abort');
  expect(events).toEqual([1,[2,'AbortError'],[3,'AbortError']]);
  expect(await result(db.transaction('s').objectStore('s').count())).toBe(0);
  db.close();
 }finally{f.close()}
},15000);

test('transactions started by upgrade completion cannot deliver requests ahead of the open result',async()=>{
 const release=Promise.withResolvers(),read=Promise.withResolvers(),events=[];
 const f=setup(undefined,async(message,response)=>{
  const result=await response;
  if(message.action==='open')await release.promise;
  if(message.operation==='count')read.resolve();
  return result;
 });
 try{
  const open=f.indexedDB.open('delivery');
  let db,request,done;
  open.onupgradeneeded=()=>{
   db=open.result;
   db.createObjectStore('s').add('value',1);
   open.transaction.oncomplete=()=>{
    events.push('upgrade');
    const tx=db.transaction('s');
    request=tx.objectStore('s').count();
    request.onsuccess=()=>events.push('count '+request.result);
    done=finished(tx);
   };
  };
  open.onsuccess=()=>events.push('open');
  await read.promise;
  // The host already answered count(), but the open response is still held.
  await Bun.sleep(15);
  expect(request.readyState).toBe('pending');
  expect(events).toEqual(['upgrade']);
  release.resolve();
  await done;
  expect(events).toEqual(['upgrade','open','count 1']);
  db.close();
 }finally{release.resolve();f.close()}
},10000);
