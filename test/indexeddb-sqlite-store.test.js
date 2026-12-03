import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {encodeIDBKey as key,decodeIDBKey as value} from '../lib/indexeddb/keys.js';
const data=n=>new Uint8Array([n]);
test('SQLite schema, records, indexes and generators commit and reopen atomically',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-store-')),file=join(dir,'db.sqlite');let db=new SQLiteIDBStore(file);
 try{
  expect(db.version).toBe('0');db.begin('versionchange');db.setVersion(7);
  const store=db.createStore('s\0\ud800',{autoIncrement:true}),index=db.createIndex(store,'unique',{keyPath:'x',unique:true});
  expect(db.put(store,null,data(1),{indexKeys:[{indexId:index,keys:[key('a'),key('a')]}]}).generated).toBe(1);
  expect(()=>db.put(store,null,data(2),{indexKeys:[{indexId:index,keys:[key('a')]}]})).toThrow();
  expect(db.put(store,null,data(3),{indexKeys:[{indexId:index,keys:[key('b')]}]}).generated).toBe(2);
  expect(db.scanIndex(index).map(row=>[value(row.key),value(row.primary_key),row.value[0]])).toEqual([['a',1,1],['b',2,3]]);
  expect(db.scan(store,null,{keyOnly:true}).map(row=>[value(row.key),Object.hasOwn(row,'value')])).toEqual([[1,false],[2,false]]);
  expect(db.scanIndex(index,null,{keyOnly:true}).map(row=>[value(row.primary_key),Object.hasOwn(row,'value')])).toEqual([[1,false],[2,false]]);
  db.commit();db.close();db=new SQLiteIDBStore(file);expect(db.version).toBe('7');
  expect(value(db.stores()[0].name)).toBe('s\0\ud800');db.begin('readwrite');
  expect(()=>db.put(store,key(1),data(8),{indexKeys:[{indexId:index,keys:[key('b')]}]})).toThrow();
  expect(db.get(store,key(1)).value[0]).toBe(1);expect(db.scanIndex(index).map(row=>value(row.key))).toEqual(['a','b']);
  db.put(store,key(40),data(4));expect(db.put(store,null,data(5)).generated).toBe(41);
  db.rollback();db.begin('readwrite');expect(db.put(store,null,data(6)).generated).toBe(3);db.commit();
  db.begin('versionchange');db.renameStore(store,'renamed');db.deleteIndex(index);db.setVersion(8);db.rollback();
  expect(db.version).toBe('7');expect(value(db.stores()[0].name)).toBe('s\0\ud800');expect(db.indexes(store).length).toBe(1);
  db.begin('readonly');expect(()=>db.put(store,key(9),data(9))).toThrow('Read-only');expect(db.count(store)).toBe(3);db.commit();
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('range deletes cascade to index rows, duplicate multiEntry keys collapse, schemas roll back',()=>{
 const db=new SQLiteIDBStore();
 try{
  db.begin('versionchange');const s=db.createStore('records'),idx=db.createIndex(s,'tags',{keyPath:'tags',multiEntry:true});
  for(let i=1;i<=4;i++)db.put(s,key(i),data(i),{indexKeys:[{indexId:idx,keys:[key('x'),key('x'),key(i)]}]});
  expect(db.scanIndex(idx).length).toBe(8);
  expect(db.scan(s,{lower:key(1),upper:key(4),lowerOpen:true,upperOpen:true},{reverse:true,limit:1}).map(r=>value(r.key))).toEqual([3]);
  expect(db.delete(s,{lower:key(2),upper:key(3)})).toBe(2);expect(db.scanIndex(idx).length).toBe(4);
  const other=db.createStore('other');expect(()=>db.put(other,key(1),data(1),{indexKeys:[{indexId:idx,keys:[key('bad')]}]})).toThrow();expect(db.count(other)).toBe(0);
  expect(()=>db.createIndex(s,'broken',{keyPath:'x',unique:true},[{key:key(1),primaryKey:key(1)},{key:key(1),primaryKey:key(4)}])).toThrow();expect(db.indexes(s).length).toBe(1);
  db.commit();db.begin('versionchange');db.deleteStore(s);expect(db.indexes(s).length).toBe(0);db.rollback();expect(db.indexes(s).length).toBe(1);
 }finally{db.close();}
});
test('key generator stops after 2^53 and schema operations require an upgrade',()=>{
 const db=new SQLiteIDBStore();
 try{
  expect(()=>db.createStore('x')).toThrow();db.begin('versionchange');const s=db.createStore('x',{autoIncrement:true});db.commit();
  db.begin('readwrite');expect(()=>db.createStore('bad')).toThrow('versionchange');
  db.put(s,key(2**53-1),data(1));expect(db.put(s,null,data(2)).generated).toBe(2**53);
  expect(()=>db.put(s,null,data(3))).toThrow('exhausted');expect(db.count(s)).toBe(2);db.rollback();
  db.begin('readwrite');expect(db.put(s,null,data(4)).generated).toBe(1);db.commit();
 }finally{db.close();}
});

test('independent connections see committed snapshots and names never become SQL',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-isolation-')),file=join(dir,'db.sqlite');
 const writer=new SQLiteIDBStore(file);let reader;
 try{
  writer.begin('versionchange');const s=writer.createStore("'; DROP TABLE records; --");
  writer.createStore('\ud800');writer.createStore('\ud801');writer.put(s,key('k'),data(1));writer.commit();
  reader=new SQLiteIDBStore(file);reader.begin();expect(reader.get(s,key('k')).value[0]).toBe(1);
  writer.begin('readwrite');writer.put(s,key('k'),data(2));expect(reader.get(s,key('k')).value[0]).toBe(1);
  reader.commit();writer.commit();reader.begin();expect(reader.get(s,key('k')).value[0]).toBe(2);reader.commit();
  writer.begin('readwrite');writer.put(s,key('k'),data(3));writer.close();
  reader.begin();expect(reader.get(s,key('k')).value[0]).toBe(2);expect(reader.stores().length).toBe(3);reader.commit();
 }finally{reader?.close();writer.close();rmSync(dir,{recursive:true,force:true});}
});

test('value indexes backfill clones and atomically track generated inline keys and unique conflicts',async()=>{
 const {prepareIDBValue}=await import('../lib/indexeddb/value-codec.js');
 const bytes=value=>prepareIDBValue(value).bytes,db=new SQLiteIDBStore();
 try{
  db.begin('versionchange');const s=db.createStore('s',{keyPath:'id',autoIncrement:true});
  db.putValue(s,null,bytes({name:'a',tags:['x','x','y']}));
  const id=db.createValueIndex(s,'id',{keyPath:'id',unique:true});
  const name=db.createValueIndex(s,'name',{keyPath:'name',unique:true});
  const tags=db.createValueIndex(s,'tags',{keyPath:'tags',multiEntry:true});
  expect(db.scanIndex(id).map(row=>value(row.key))).toEqual([1]);
  expect(db.scanIndex(tags).map(row=>value(row.key))).toEqual(['x','y']);
  expect(()=>db.putValue(s,null,bytes({name:'a'}))).toThrow();
  expect(db.putValue(s,null,bytes({name:'b'})).generated).toBe(2);
  expect(()=>db.putValue(s,key(1),bytes({id:1,name:'b'}))).toThrow();
  expect(db.scanIndex(name).map(row=>[value(row.key),value(row.primary_key)])).toEqual([['a',1],['b',2]]);
  expect(db.scanIndex(tags).length).toBe(2);
  db.putValue(s,key(1),bytes({id:1,name:'c',tags:['z']}));
  expect(db.scanIndex(tags).map(row=>value(row.key))).toEqual(['z']);
  expect(db.scanIndex(id).map(row=>value(row.key))).toEqual([1,2]);
  db.commit();
  db.begin('versionchange');
  expect(()=>db.createValueIndex(s,'bad',{keyPath:'name.length',unique:true})).toThrow();
  expect(db.indexes(s).length).toBe(3);db.rollback();
 }finally{db.close();}
});

test('cursor seeks observe mutations and order duplicate index keys in all directions',()=>{
 const db=new SQLiteIDBStore();
 try{
  db.begin('versionchange');const s=db.createStore('s'),i=db.createIndex(s,'i',{keyPath:'x'});
  for(const [pk,k] of [[1,'a'],[2,'a'],[3,'b'],[4,'c']])db.put(s,key(pk),data(pk),{indexKeys:[{indexId:i,keys:[key(k)]}]});
  const scan=direction=>{let after=null,out=[];for(;;){const row=db.seekIndex(i,null,{direction,after});if(!row)break;out.push([value(row.key),value(row.primary_key)]);after={key:row.key,primaryKey:row.primary_key};}return out;};
  expect(scan('next')).toEqual([['a',1],['a',2],['b',3],['c',4]]);
  expect(scan('prev')).toEqual([['c',4],['b',3],['a',2],['a',1]]);
  expect(scan('nextunique')).toEqual([['a',1],['b',3],['c',4]]);
  expect(scan('prevunique')).toEqual([['c',4],['b',3],['a',1]]);
  expect(value(db.seekIndex(i,null,{target:{key:key('a'),primaryKey:key(2)},keyOnly:true}).primary_key)).toBe(2);
  expect(db.seekIndex(i,null,{keyOnly:true}).value).toBeUndefined();
  expect(value(db.seekIndex(i,null,{count:3}).primary_key)).toBe(3);
  db.delete(s,{lower:key(2),upper:key(2)});db.put(s,key(2.5),data(5));
  expect(value(db.seekStore(s,null,{after:{key:key(1)}}).key)).toBe(2.5);
  expect(value(db.seekStore(s,{upper:key(3),upperOpen:true},{direction:'prev'}).key)).toBe(2.5);
  db.rollback();
 }finally{db.close();}
});
