import {test,expect} from 'bun:test';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {IDBDatabaseCoordinator} from '../lib/indexeddb/database-coordinator.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
test('database upgrades notify existing connections and wait for pending transactions before opening',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store),events=[];let id;
 try{
  const first=await coordinator.open({notify:event=>{events.push(event.type);first.close();},upgrade:async({transaction})=>{id=await transaction.request('createStore','data');}});
  const tx=first.transaction([id],'readwrite');await tx.request('put',id,key(1),new Uint8Array([7]));
  const second=coordinator.open({version:2,blocked:()=>events.push('blocked'),upgrade:()=>events.push('upgrade')});
  await tick();expect(events).toEqual(['versionchange','blocked']);
  expect(()=>first.transaction([id])).toThrow('closing');await tx.commit();
  const connection=await second;expect(connection.version).toBe(2);expect(events).toEqual(['versionchange','blocked','upgrade']);
  const read=connection.transaction([id]);expect((await read.request('get',id,key(1))).value[0]).toBe(7);await read.commit();connection.close();
 }finally{coordinator.close();}
});
test('failed upgrade rolls schema and version back and later queued opens still succeed',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store);const error=new Error('upgrade failed');
 try{
  await expect(coordinator.open({version:3,upgrade:async({transaction})=>{await transaction.request('createStore','bad');throw error;}})).rejects.toBe(error);
  expect(store.version).toBe('0');expect(store.stores()).toEqual([]);
  const connection=await coordinator.open();expect(connection.version).toBe(1);connection.close();
  await expect(coordinator.open({version:0})).rejects.toBeInstanceOf(TypeError);
  const newer=await coordinator.open({version:4});newer.close();
  await expect(coordinator.open({version:2})).rejects.toMatchObject({name:'VersionError'});
 }finally{coordinator.close();}
});
test('delete waits for close, reports null newVersion, and canceled blocked requests release the open queue',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store),events=[];
 try{
  const connection=await coordinator.open({notify:event=>events.push(event.newVersion)});
  const signal=new AbortController();const pending=coordinator.open({version:2,signal:signal.signal});const rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});
  await tick();signal.abort();await rejected;
  const deletion=coordinator.delete({blocked:()=>{events.push('blocked');connection.close();}});
  expect(await deletion).toBe(1);expect(events).toEqual([2,null,'blocked']);expect(store.version).toBe('0');
  const reopened=await coordinator.open();expect(reopened.version).toBe(1);reopened.close();
 }finally{coordinator.close();}
});

test('disconnect aborts a suspended upgrade and releases queued opens without retaining its schema',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store);let started;
 const ready=new Promise(resolve=>{started=resolve;});
 try{
  const pending=coordinator.open({owner:'gone',upgrade:async({transaction})=>{
    await transaction.request('createStore','uncommitted');started();await new Promise(()=>{});
  }});
  const rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});
  const next=coordinator.open({owner:'live'});
  await ready;coordinator.disconnect('gone');await rejected;
  const connection=await next;expect(connection.version).toBe(1);expect(store.stores()).toEqual([]);connection.close();
 }finally{coordinator.close();}
});
test('disconnect rolls back live connection transactions before allowing a blocked upgrade',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store);let id,blocked;
 const ready=new Promise(resolve=>{blocked=resolve;});
 try{
  const connection=await coordinator.open({owner:'gone',upgrade:async({transaction})=>{id=await transaction.request('createStore','data');}});
  const tx=connection.transaction([id],'readwrite');await tx.request('put',id,key(1),new Uint8Array([9]));
  const next=coordinator.open({version:2,blocked});await ready;coordinator.disconnect('gone');
  const reopened=await next,read=reopened.transaction([id]);expect(await read.request('count',id)).toBe(0);await read.commit();reopened.close();
 }finally{coordinator.close();}
});

test('disconnect releases a versionchange notification whose transport never acknowledged it',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store);let notified;
 const ready=new Promise(resolve=>{notified=resolve;});
 try{
  await coordinator.open({owner:'gone',notify:()=>{notified();return new Promise(()=>{});}});
  const pending=coordinator.open({version:2});await ready;coordinator.disconnect('gone');
  const connection=await pending;expect(connection.version).toBe(2);connection.close();
 }finally{coordinator.close();}
});

test('close during upgrade preserves completed schema but fails the open request',async()=>{
 const store=new SQLiteIDBStore(),coordinator=new IDBDatabaseCoordinator(store);let closed;
 try{
  await expect(coordinator.open({upgrade:async({transaction,connection})=>{
   await transaction.request('createStore','created');closed=connection;connection.close();
  }})).rejects.toMatchObject({name:'AbortError'});
  expect(store.version).toBe('1');expect(store.stores()).toHaveLength(1);
  expect(()=>closed.transaction([store.stores()[0].id])).toThrow();
  const reopened=await coordinator.open();expect(reopened.version).toBe(1);expect(reopened.schema()[0].name).toBe('created');reopened.close();
 }finally{coordinator.close();}
});
