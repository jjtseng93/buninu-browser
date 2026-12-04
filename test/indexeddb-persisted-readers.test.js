import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {IDBTransactionQueue} from '../lib/indexeddb/transaction-queue.js';
import {supportsSafeWAL} from '../lib/indexeddb/sqlite-reader-pool.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const bytes=n=>new Uint8Array([n]);
const runtime=new Database(':memory:');
const hasSafeWAL=supportsSafeWAL(runtime.query('SELECT sqlite_version() AS version').get().version);runtime.close();
const walTest=test.skipIf(!hasSafeWAL);
function fixture({name='db.sqlite'}={}){
 const directory=mkdtempSync(join(tmpdir(),'idb-reader-')),filename=join(directory,name);
 const identity=Buffer.from(key(['default','https://reader.test','db']));
 const store=new SQLiteIDBStore(filename,identity);
 store.begin('versionchange');store.setVersion('1');
 const a=store.createStore('a'),b=store.createStore('b'),index=store.createIndex(a,'tag',{keyPath:'tag'});
 store.put(a,key(0),bytes(1),{indexKeys:[{indexId:index,keys:[key('old')]}]});store.put(b,key(0),bytes(2));store.commit();
 const external=()=>new Database(filename,{readwrite:true,strict:true});
 let closed=false;
 return {directory,filename,identity,store,a,b,index,external,
  lease(pool,scope=[a],version='1'){return pool.acquire({scope,version});},
  closeStore(){if(!closed){closed=true;store.close();}},
  close(){try{this.closeStore();}finally{rmSync(directory,{recursive:true,force:true});}},
 };
}

test('WAL runtime gate only accepts fixed releases and documented backport branches',()=>{
 for(const version of ['3.51.3','3.51.9','3.52.0','3.54.1','4.0.0','3.50.7','3.50.8','3.44.6'])expect(supportsSafeWAL(version)).toBe(true);
 for(const version of ['3.51.2','3.50.6','3.49.9','3.44.5','3.43.99','2.99.99','unknown','3.54','3.54.1-custom'])expect(supportsSafeWAL(version)).toBe(false);
});

walTest('reader factory is explicit, identified, persisted, idle and preserves FULL durability',()=>{
 const f=fixture();const anonymous=new SQLiteIDBStore();
 try{
  expect(()=>anonymous.createReaderPool()).toThrow('identified');
  f.store.begin('readonly');expect(()=>f.store.createReaderPool()).toThrow('during a transaction');f.store.commit();
  expect(()=>f.store.createReaderPool({maxIdle:-1})).toThrow(TypeError);
  const pool=f.store.createReaderPool();expect(pool.stats).toEqual({active:0,idle:0,opened:0,closed:false});
  expect(pool.info.journalMode).toBe('wal');expect(pool.info.synchronous).toBe(2);expect(supportsSafeWAL(pool.info.sqliteVersion)).toBe(true);
  const raw=f.external();try{expect(raw.query('PRAGMA journal_mode').get().journal_mode).toBe('wal');}finally{raw.close();}
  expect(f.store.concurrentScopes).toBe(false);expect(f.store.createReaderPool()).toBe(pool);
 }finally{anonymous.close();f.close();}
});

walTest('active reader snapshots retain data and index entries across an external writer commit',()=>{
 const f=fixture();let external;
 try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool);
  expect(reader.request('get',f.a,key(0)).value[0]).toBe(1);
  external=new SQLiteIDBStore(f.filename,f.identity);external.begin('readwrite');
  external.put(f.a,key(0),bytes(8),{indexKeys:[{indexId:f.index,keys:[key('new')]}]});external.commit();
  expect(reader.request('get',f.a,key(0)).value[0]).toBe(1);
  expect(reader.request('countIndex',f.index,{lower:key('old'),upper:key('old')})).toBe(1);
  expect(reader.request('countIndex',f.index,{lower:key('new'),upper:key('new')})).toBe(0);
  const fresh=f.lease(pool);expect(fresh.request('get',f.a,key(0)).value[0]).toBe(8);
  expect(fresh.request('countIndex',f.index,{lower:key('new'),upper:key('new')})).toBe(1);
  fresh.commit();reader.commit();
 }finally{external?.close();f.close();}
});

walTest('primary commit and rollback do not restart an independent reader snapshot',()=>{
 const f=fixture();let external;
 try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool,[f.b]);
  expect(reader.request('get',f.b,key(0)).value[0]).toBe(2);
  external=new SQLiteIDBStore(f.filename,f.identity);external.begin('readwrite');external.put(f.b,key(0),bytes(9));external.commit();
  f.store.begin('readwrite');f.store.put(f.a,key(1),bytes(3));f.store.commit();
  expect(reader.request('get',f.b,key(0)).value[0]).toBe(2);
  f.store.begin('readwrite');f.store.put(f.a,key(2),bytes(4));f.store.rollback();
  expect(reader.request('get',f.b,key(0)).value[0]).toBe(2);reader.commit();
  const next=f.lease(pool,[f.b]);expect(next.request('get',f.b,key(0)).value[0]).toBe(9);next.commit();
 }finally{external?.close();f.close();}
});

walTest('reused idle reader connections create fresh leases and snapshots without reviving old capabilities',()=>{
 const f=fixture();try{
  const pool=f.store.createReaderPool(),first=f.lease(pool);expect(first.request('count',f.a)).toBe(1);first.commit();
  expect(pool.stats).toEqual({active:0,idle:1,opened:1,closed:false});
  f.store.begin('readwrite');f.store.put(f.a,key(1),bytes(7));f.store.commit();
  const second=f.lease(pool);expect(second.request('count',f.a)).toBe(2);
  expect(()=>first.request('count',f.a)).toThrow('no longer active');expect(()=>first.commit()).toThrow('no longer active');first.abort();
  expect(pool.stats.opened).toBe(1);expect(pool.stats.active).toBe(1);second.commit();
 }finally{f.close();}
});

walTest('idle capacity never limits active read snapshots and zero idle capacity closes on release',()=>{
 const f=fixture();try{
  const pool=f.store.createReaderPool({maxIdle:2}),leases=Array.from({length:5},()=>f.lease(pool));
  expect(pool.stats).toEqual({active:5,idle:0,opened:5,closed:false});
  for(const lease of leases){expect(lease.request('count',f.a)).toBe(1);lease.commit();}
  expect(pool.stats).toEqual({active:0,idle:2,opened:5,closed:false});pool.close();
  const empty=f.store.createReaderPool({maxIdle:0});f.lease(empty).commit();expect(empty.stats.idle).toBe(0);
 }finally{f.close();}
});

walTest('read leases reject writes, schema mutations and out-of-scope reads while a writer remains active',()=>{
 const f=fixture();try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool,[f.b]);f.store.begin('readwrite');f.store.put(f.a,key(1),bytes(6));
  for(const [op,args]of [['put',[f.b,key(1),bytes(9)]],['putValue',[f.b,key(1),bytes(9)]],['delete',[f.b,null]]])expect(()=>reader.request(op,...args)).toThrow('Read-only');
  for(const [op,args]of [['get',[f.a,key(1)]],['indexes',[f.a]],['scanIndex',[f.index]],['seekIndex',[f.index]],['countIndex',[f.index]]])expect(()=>reader.request(op,...args)).toThrow('scope');
  expect(()=>reader.request('createStore','bad')).toThrow('Schema change');
  for(const op of ['begin','close','constructor','run','query'])expect(()=>reader.request(op,'DROP TABLE records')).toThrow('Unknown');
  expect(reader.request('count',f.b)).toBe(1);reader.abort();expect(f.store.mode).toBe('readwrite');f.store.commit();
  const check=f.lease(pool);expect(check.request('get',f.a,key(1)).value[0]).toBe(6);check.commit();
 }finally{f.close();}
});

walTest('identity validation is snapshot-local and failed acquisition never repairs the changed identity',()=>{
 const f=fixture();const raw=f.external();try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool),other=Buffer.from(key(['other']));
  raw.query('UPDATE storage_identity SET value=? WHERE id=1').run(other);
  expect(reader.request('count',f.a)).toBe(1);expect(()=>f.lease(pool)).toThrow('identity mismatch');
  expect(Buffer.from(raw.query('SELECT value FROM storage_identity WHERE id=1').get().value)).toEqual(other);
  expect(pool.stats.active).toBe(1);reader.abort();
 }finally{raw.close();f.close();}
});

walTest('reader leases reject stale metadata versions and accept a fresh version only when explicitly supplied',()=>{
 const f=fixture();const raw=f.external();try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool);
  expect(()=>f.lease(pool,[f.a],'2')).toThrow('version changed');
  raw.run("UPDATE metadata SET version='2' WHERE id=1");
  expect(reader.request('count',f.a)).toBe(1);expect(()=>f.lease(pool)).toThrow('version changed');
  const fresh=f.lease(pool,[f.a],'2');expect(fresh.request('count',f.a)).toBe(1);fresh.commit();reader.commit();
 }finally{raw.close();f.close();}
});

walTest('new leases reject downgraded or unknown format markers without modifying old rows',()=>{
 for(const version of [3,99]){
  const f=fixture();const raw=f.external();try{
   const pool=f.store.createReaderPool(),reader=f.lease(pool),before=raw.query('SELECT value FROM records WHERE store_id=?').get(f.a).value;
   raw.run('PRAGMA user_version='+version);expect(()=>f.lease(pool)).toThrow('Unsupported');
   expect(raw.query('PRAGMA user_version').get().user_version).toBe(version);
   expect(raw.query('SELECT value FROM records WHERE store_id=?').get(f.a).value).toEqual(before);
   expect(reader.request('count',f.a)).toBe(1);reader.abort();
  }finally{raw.close();f.close();}
 }
});

walTest('read acquisition fails on a missing identity table instead of invoking the writable initializer',()=>{
 const f=fixture();const raw=f.external();try{
  const pool=f.store.createReaderPool();raw.run('DROP TABLE storage_identity');
  expect(()=>f.lease(pool)).toThrow();
  expect(raw.query("SELECT name FROM sqlite_master WHERE name='storage_identity'").get()).toBeNull();
  expect(pool.stats.active).toBe(0);expect(pool.stats.idle).toBe(0);
 }finally{raw.close();f.close();}
});

walTest('host identity bytes are captured before the caller mutates its original buffer',()=>{
 const f=fixture();try{
  f.identity.fill(0);const pool=f.store.createReaderPool(),reader=f.lease(pool);expect(reader.request('count',f.a)).toBe(1);reader.commit();
 }finally{f.close();}
});

walTest('closing the primary releases all active and idle readers without leaving a WAL lock',()=>{
 const f=fixture();try{
  const pool=f.store.createReaderPool(),active=f.lease(pool),idle=f.lease(pool);idle.commit();f.closeStore();
  expect(pool.stats).toEqual({active:0,idle:0,opened:2,closed:true});
  expect(active.state).toBe('aborted');expect(()=>active.request('count',f.a)).toThrow('no longer active');
  expect(()=>f.lease(pool)).toThrow('closed');
  const raw=f.external();try{expect(raw.query('PRAGMA journal_mode=DELETE').get().journal_mode).toBe('delete');}finally{raw.close();}
 }finally{f.close();}
});

test('an explicitly unsupported reader factory retains the real persisted FIFO fallback',async()=>{
 const f=fixture();let calls=0;
 f.store.createReaderPool=()=>{calls++;throw new DOMException('Runtime lacks safe WAL support','NotSupportedError');};
 const queue=new IDBTransactionQueue(f.store);try{
  const writer=queue.enqueue({mode:'readwrite',scope:[f.a]});await writer.request('count',f.a);
  const reader=queue.enqueue({scope:[f.b]});const read=reader.request('count',f.b);
  for(let i=0;i<24;i++)await Promise.resolve();expect(reader.state).toBe('pending');expect(calls).toBe(1);
  await writer.commit();expect(await read).toBe(1);await reader.commit();
 }finally{queue.close();f.close();}
});


walTest('reader connections use the same runtime-normalized path as their primary when names contain spaces',()=>{
 const f=fixture({name:' reader database .sqlite '});try{
  const pool=f.store.createReaderPool(),reader=f.lease(pool);expect(reader.request('get',f.a,key(0)).value[0]).toBe(1);reader.commit();
 }finally{f.close();}
});
