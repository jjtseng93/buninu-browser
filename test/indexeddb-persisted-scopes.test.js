import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {IDBTransactionQueue} from '../lib/indexeddb/transaction-queue.js';
import {IDBDatabaseCoordinator} from '../lib/indexeddb/database-coordinator.js';
import {supportsSafeWAL} from '../lib/indexeddb/sqlite-reader-pool.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const runtime=new Database(':memory:');
const runtimeVersion=runtime.query('SELECT sqlite_version() AS version').get().version;runtime.close();
const safeWAL=supportsSafeWAL(runtimeVersion),walTest=test.skipIf(!safeWAL);
const bytes=n=>new Uint8Array([n]);
const turn=async()=>{for(let i=0;i<24;i++)await Promise.resolve();};
function fixture({hooks={},extraStores=0}={}){
 const directory=mkdtempSync(join(tmpdir(),'idb-disk-scopes-')),filename=join(directory,'db.sqlite'),identity=Buffer.from(key(['default','https://disk-scopes.test','db']));
 const backing=new SQLiteIDBStore(filename,identity);backing.begin('versionchange');backing.setVersion('1');
 const a=backing.createStore('a',{autoIncrement:true}),b=backing.createStore('b'),c=backing.createStore('c');
 const index=backing.createIndex(a,'tag',{keyPath:'tag'});backing.put(a,key(0),bytes(1));backing.put(b,key(0),bytes(2));
 for(let i=0;i<extraStores;i++)backing.createStore('extra'+i);backing.commit();
 const store=new Proxy(backing,{get(object,name){if(Object.hasOwn(hooks,name))return hooks[name];const value=Reflect.get(object,name,object);return typeof value==='function'?value.bind(object):value;}});
 const queue=new IDBTransactionQueue(store);
 return {directory,filename,identity,backing,store,queue,a,b,c,index,hooks,
  tx(scope,mode='readonly',owner=null){return queue.enqueue({scope,mode,owner,version:'1'});},
  close(){try{queue.close();}finally{rmSync(directory,{recursive:true,force:true});}},
 };
}

test('the actual runtime WAL gate leaves ordinary persisted read/write transactions usable',async()=>{
 const f=fixture();try{
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(9));await writer.commit();
  const reader=f.tx([f.a]);expect((await reader.request('get',f.a,key(1))).value[0]).toBe(9);await reader.commit();
  const raw=new Database(f.filename,{readonly:true});try{expect(raw.query('PRAGMA journal_mode').get().journal_mode).toBe(safeWAL?'wal':'delete');}finally{raw.close();}
 }finally{f.close();}
});

test('unsupported WAL falls back to FIFO but unexpected factory failures remain visible',async()=>{
 const unsupported=new DOMException('WAL not available','NotSupportedError'),f=fixture({hooks:{createReaderPool(){throw unsupported;}}});
 try{
  const first=f.tx([f.a],'readwrite');await first.ready;const reader=f.tx([f.b]);const read=reader.request('count',f.b);
  await turn();expect(reader.state).toBe('pending');await first.commit();expect(await read).toBe(1);await reader.commit();
  const raw=new Database(f.filename,{readonly:true});try{expect(raw.query('PRAGMA journal_mode').get().journal_mode).toBe('delete');}finally{raw.close();}
 }finally{f.close();}
 const directory=mkdtempSync(join(tmpdir(),'idb-no-swallow-')),backing=new SQLiteIDBStore(join(directory,'db.sqlite'),Buffer.from(key(['id']))),failure=new Error('identity or I/O failure');
 try{backing.createReaderPool=()=>{throw failure;};expect(()=>new IDBTransactionQueue(backing)).toThrow('identity or I/O failure');}
 finally{backing.close();rmSync(directory,{recursive:true,force:true});}
});

walTest('persisted same-scope readonly transactions progress before either is committed',async()=>{
 const f=fixture();try{
  const first=f.tx([f.a]),second=f.tx([f.a]);expect(await Promise.all([first.request('count',f.a),second.request('count',f.a)])).toEqual([1,1]);
  expect([first.state,second.state]).toEqual(['active','active']);await first.commit();expect(await second.request('count',f.a)).toBe(1);await second.commit();
 }finally{f.close();}
},5000);

walTest('a disjoint reader progresses around active and waiting same-scope writers',async()=>{
 const f=fixture();try{
  const first=f.tx([f.a],'readwrite');await first.request('put',f.a,key(1),bytes(7));const last=f.tx([f.a],'readwrite'),reader=f.tx([f.b]);
  expect((await reader.request('get',f.b,key(0))).value[0]).toBe(2);expect(last.state).toBe('pending');await reader.commit();await first.commit();
  expect((await last.request('get',f.a,key(1))).value[0]).toBe(7);await last.request('put',f.a,key(1),bytes(8));await last.commit();
 }finally{f.close();}
},5000);

walTest('earlier pending writers prevent overlapping readers from overtaking and pinning an old snapshot',async()=>{
 const f=fixture();try{
  const first=f.tx([f.a],'readwrite');await first.ready;
  const writer=f.tx([f.b],'readwrite'),reader=f.tx([f.b]);const read=reader.request('get',f.b,key(0));await turn();expect(writer.state).toBe('pending');expect(reader.state).toBe('pending');
  await first.commit();await writer.request('put',f.b,key(0),bytes(9));expect(reader.state).toBe('pending');await writer.commit();
  expect((await read).value[0]).toBe(9);await reader.commit();
 }finally{f.close();}
},5000);

walTest('mixed pending scopes retain transitive creation order',async()=>{
 const f=fixture();try{
  const first=f.tx([f.a]);await first.request('count',f.a);
  const writer=f.tx([f.a,f.b],'readwrite'),reader=f.tx([f.b,f.c]);const read=reader.request('get',f.b,key(0));await turn();expect(reader.state).toBe('pending');
  await first.commit();await writer.request('put',f.b,key(0),bytes(6));expect(reader.state).toBe('pending');await writer.commit();expect((await read).value[0]).toBe(6);await reader.commit();
 }finally{f.close();}
},5000);

walTest('persisted read snapshots survive internal commit and rollback after an external writer changes their store',async()=>{
 const f=fixture();let external;try{
  const reader=f.tx([f.b]);expect((await reader.request('get',f.b,key(0))).value[0]).toBe(2);
  external=new SQLiteIDBStore(f.filename,f.identity);external.begin('readwrite');external.put(f.b,key(0),bytes(9));external.commit();
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(3));await writer.commit();
  expect((await reader.request('get',f.b,key(0))).value[0]).toBe(2);
  const aborted=f.tx([f.a],'readwrite');await aborted.request('put',f.a,key(2),bytes(4));aborted.abort();await expect(aborted.done).rejects.toMatchObject({name:'AbortError'});
  expect((await reader.request('get',f.b,key(0))).value[0]).toBe(2);await reader.commit();
  const fresh=f.tx([f.b]);expect((await fresh.request('get',f.b,key(0))).value[0]).toBe(9);await fresh.commit();
 }finally{external?.close();f.close();}
},5000);

walTest('readonly scopes deny mutations and cross-store indexes while another writer stays active',async()=>{
 const f=fixture();try{
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(5));const reader=f.tx([f.b]);await reader.ready;
  await expect(reader.request('put',f.b,key(1),bytes(8))).rejects.toThrow('Read-only');await expect(reader.request('delete',f.b)).rejects.toThrow('Read-only');
  await expect(reader.request('scanIndex',f.index)).rejects.toMatchObject({name:'NotFoundError'});await expect(reader.request('get',f.a,key(0))).rejects.toMatchObject({name:'NotFoundError'});
  await expect(reader.request('createStore','bad')).rejects.toMatchObject({name:'InvalidStateError'});await expect(reader.request('query','DROP TABLE records')).rejects.toThrow('Unknown');
  expect(await reader.request('count',f.b)).toBe(1);reader.abort();expect(writer.state).toBe('active');await writer.commit();
 }finally{f.close();}
},5000);

walTest('owner cancellation does not roll back other owners or restart their readers',async()=>{
 const f=fixture();try{
  const writer=f.tx([f.a],'readwrite','gone');await writer.request('put',f.a,key(1),bytes(5));
  const dead=f.tx([f.b],'readonly','gone'),live=f.tx([f.b],'readonly','live');await Promise.all([dead.request('count',f.b),live.request('count',f.b)]);
  f.queue.abortOwner('gone');await expect(writer.done).rejects.toMatchObject({name:'AbortError'});await expect(dead.done).rejects.toMatchObject({name:'AbortError'});
  expect(await live.request('count',f.b)).toBe(1);await live.commit();
  const check=f.tx([f.a]);expect(await check.request('get',f.a,key(1))).toBeNull();await check.commit();
 }finally{f.close();}
},5000);

walTest('new readers and writers reject stale versions and changed identity without altering records',async()=>{
 const f=fixture();const raw=new Database(f.filename,{readwrite:true});try{
  const reader=f.tx([f.b]);await reader.request('count',f.b);raw.run("UPDATE metadata SET version='2' WHERE id=1");
  for(const mode of ['readonly','readwrite']){const stale=f.tx([f.a],mode);await expect(stale.ready).rejects.toMatchObject({name:'VersionError'});await expect(stale.done).rejects.toMatchObject({name:'VersionError'});}
  expect(await reader.request('count',f.b)).toBe(1);await reader.commit();
  raw.run("UPDATE metadata SET version='1' WHERE id=1");raw.query('UPDATE storage_identity SET value=?').run(Buffer.from(key(['different'])));
  for(const mode of ['readonly','readwrite']){const wrong=f.tx([f.a],mode);await expect(wrong.ready).rejects.toThrow('identity mismatch');}
  expect(raw.query('SELECT COUNT(*) AS count FROM records').get().count).toBe(2);
 }finally{raw.close();f.close();}
},5000);

walTest('scope validation reads requested IDs rather than enumerating all store metadata',async()=>{
 const f=fixture({extraStores:100}),original=SQLiteIDBStore.prototype.stores;try{
  SQLiteIDBStore.prototype.stores=()=>{throw new Error('unexpected full schema enumeration');};
  const reader=f.tx([f.a]);expect(await reader.request('count',f.a)).toBe(1);await reader.commit();
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(3));await writer.commit();
  const missing=f.tx([999999]);await expect(missing.ready).rejects.toMatchObject({name:'NotFoundError'});
 }finally{SQLiteIDBStore.prototype.stores=original;f.close();}
},5000);

walTest('versionchange waits for readers and keeps later readers pending until its commit',async()=>{
 const f=fixture();try{
  const first=f.tx([f.a]);await first.request('count',f.a);
  const upgrade=f.queue.enqueue({mode:'versionchange',version:'1'}),last=f.tx([f.b]);const read=last.request('count',f.b);await turn();expect(upgrade.state).toBe('pending');expect(last.state).toBe('pending');
  await first.commit();await upgrade.request('createStore','new');expect(last.state).toBe('pending');await upgrade.commit();expect(await read).toBe(1);await last.commit();
 }finally{f.close();}
},5000);

walTest('coordinator keeps exact versions through large-version upgrade and delete',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'idb-exact-version-')),store=new SQLiteIDBStore(join(directory,'db.sqlite'),Buffer.from(key(['exact']))),coordinator=new IDBDatabaseCoordinator(store);
 try{
  const version=18446744073709549568;
  const db=await coordinator.open({version,upgrade:async({transaction})=>{await transaction.request('createStore','s');}});db.close();
  expect(await coordinator.delete()).toBe(version);expect(store.version).toBe('0');
 }finally{coordinator.close();rmSync(directory,{recursive:true,force:true});}
},5000);


walTest('reader commit failures and request auto-rollback stay confined to the failing lease',async()=>{
 for(const kind of ['commit','request']){
  const f=fixture(),pool=f.backing.createReaderPool(),acquire=pool.acquire.bind(pool),failure=kind==='commit'?undefined:new Error('reader auto-rollback');
  try{
   const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(7));
   const other=f.tx([f.b]);await other.request('count',f.b);
   pool.acquire=options=>{const lease=acquire(options);return {
    get state(){return lease.state;},abort:()=>lease.abort(),
    request:(...args)=>{if(kind==='request'){lease.abort();throw failure;}return lease.request(...args);},
    commit:()=>{if(kind==='commit')throw failure;return lease.commit();},
   };};
   const broken=f.tx([f.c]);await broken.ready;
   const work=kind==='commit'?broken.commit():broken.request('count',f.c);
   expect(await work.then(()=>({resolved:true}),reason=>({reason}))).toEqual({reason:failure});
   expect(await broken.done.then(()=>({resolved:true}),reason=>({reason}))).toEqual({reason:failure});
   expect(writer.state).toBe('active');expect(await other.request('count',f.b)).toBe(1);await other.commit();await writer.commit();
   pool.acquire=acquire;const check=f.tx([f.a]);expect((await check.request('get',f.a,key(1))).value[0]).toBe(7);await check.commit();
  }finally{f.close();}
 }
},5000);

walTest('failed primary COMMIT rolls back only the writer while readers keep their snapshots',async()=>{
 const f=fixture(),failure=new Error('COMMIT failed');try{
  const reader=f.tx([f.b]);await reader.request('count',f.b);
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(7));
  f.hooks.commit=()=>{throw failure;};await expect(writer.commit()).rejects.toBe(failure);await expect(writer.done).rejects.toBe(failure);
  expect(await reader.request('count',f.b)).toBe(1);await reader.commit();delete f.hooks.commit;
  const check=f.tx([f.a]);expect(await check.request('get',f.a,key(1))).toBeNull();await check.commit();
 }finally{f.close();}
},5000);

walTest('a clean writer begin failure rejects only that transaction but uncertain SQL state closes the queue',async()=>{
 for(const uncertain of [false,true]){
  const f=fixture(),failure=new Error('writer start failed');try{
   const reader=f.tx([f.b]);await reader.request('count',f.b);
   f.hooks.beginScopedWrite=(...args)=>{if(uncertain)f.backing.beginScopedWrite(...args);throw failure;};
   const writer=f.tx([f.a],'readwrite');await expect(writer.ready).rejects.toBe(failure);await expect(writer.done).rejects.toBe(failure);
   if(uncertain){await expect(reader.done).rejects.toBe(failure);expect(()=>f.tx([f.a])).toThrow('closed');}
   else{expect(await reader.request('count',f.b)).toBe(1);await reader.commit();delete f.hooks.beginScopedWrite;const next=f.tx([f.a],'readwrite');await next.commit();}
  }finally{f.close();}
 }
},5000);

walTest('failed primary rollback aborts all leases and close still releases the underlying handles',async()=>{
 const f=fixture(),failure=new Error('ROLLBACK failed');try{
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(7));const reader=f.tx([f.b]);await reader.request('count',f.b);
  f.hooks.rollback=()=>{throw failure;};writer.abort();
  await expect(writer.done).rejects.toBe(failure);await expect(reader.done).rejects.toBe(failure);expect(()=>f.tx([f.a])).toThrow('closed');
  const reopened=new SQLiteIDBStore(f.filename,f.identity);try{reopened.begin('readonly');expect(reopened.get(f.a,key(1))).toBeNull();reopened.commit();}finally{reopened.close();}
 }finally{f.close();}
},5000);

walTest('a later reader allocation failure cannot undo a successful writer commit',async()=>{
 const f=fixture(),pool=f.backing.createReaderPool(),failure=new Error('reader allocation failed');try{
  const writer=f.tx([f.a],'readwrite');await writer.request('put',f.a,key(1),bytes(7));await writer.commit();await writer.done;
  const acquire=pool.acquire;pool.acquire=()=>{throw failure;};
  const reader=f.tx([f.a]);await expect(reader.ready).rejects.toBe(failure);await expect(reader.done).rejects.toBe(failure);expect(writer.state).toBe('finished');
  pool.acquire=acquire;const check=f.tx([f.a]);expect((await check.request('get',f.a,key(1))).value[0]).toBe(7);await check.commit();
 }finally{f.close();}
},5000);
