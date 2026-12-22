import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {serialize} from 'bun:jsc';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {encodeIDBKey as key,decodeIDBKey} from '../lib/indexeddb/keys.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createGeometryInterfaces} from '../lib/renderer/dom-geometry.js';
import {geometryCloneAdapter} from '../lib/renderer/geometry-clone.js';

const legacy=value=>serialize({format:1,root:value,errors:[]},{binaryType:'nodebuffer'});
function raw(file,read){const db=new Database(file,{strict:true});try{return read(db);}finally{db.close();}}
function fixture(file,identity=null){
 const db=new SQLiteIDBStore(file,identity),bytes=legacy({message:'legacy',date:new Date(5)});let store;
 try{db.begin('versionchange');store=db.createStore('s');db.setVersion(7);db.put(store,key(1),bytes);db.commit();}finally{db.close();}
 raw(file,db=>db.run('PRAGMA user_version=1'));
 return {store,bytes};
}

test('storage format migration preserves old value bytes and database versions without a data rewrite',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-migration-')),file=join(dir,'db.sqlite'),identity=key(['default','https://migration.test','db']);let db;
 try{
  const {store,bytes}=fixture(file,identity);db=new SQLiteIDBStore(file,identity);
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(6);
  expect(db.version).toBe('7');db.begin();const row=db.get(store,key(1));db.commit();
  expect(Buffer.from(row.value).equals(bytes)).toBe(true);
  expect(readIDBValue(row.value)).toEqual({message:'legacy',date:new Date(5)});
  expect(SQLiteIDBStore.inspect(file).version).toBe('7');
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('identity and migration commit failures roll back the compatibility marker and existing data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-migration-rollback-')),file=join(dir,'db.sqlite'),identity=key('owner');let reader;
 try{
  const {bytes}=fixture(file,identity);
  expect(()=>new SQLiteIDBStore(file,key('other owner'))).toThrow('identity mismatch');
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(1);
  // A real concurrent SQLite reader prevents the migration COMMIT after its
  // PRAGMA write. The transaction wrapper must roll the marker back to 1.
  reader=new Database(file,{strict:true});reader.run('BEGIN');reader.query('SELECT * FROM metadata').all();
  expect(()=>new SQLiteIDBStore(file,identity)).toThrow();
  expect(reader.query('PRAGMA user_version').get().user_version).toBe(1);
  expect(Buffer.from(reader.query('SELECT value FROM records').get().value).equals(bytes)).toBe(true);
  reader.run('ROLLBACK');reader.close();reader=null;
  // Check from a new connection after releasing the reader's old snapshot.
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(1);
  expect(raw(file,sql=>Buffer.from(sql.query('SELECT value FROM records').get().value).equals(bytes))).toBe(true);
  const migrated=new SQLiteIDBStore(file,identity);migrated.close();
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(6);
 }finally{reader?.close();rmSync(dir,{recursive:true,force:true});}
},20000);

test('unknown markers and changed markers on existing connections are rejected without an active transaction',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-migration-unknown-')),file=join(dir,'db.sqlite');let db;
 try{
  fixture(file);raw(file,sql=>sql.run('PRAGMA user_version=99'));
  expect(()=>new SQLiteIDBStore(file)).toThrow('Unsupported IndexedDB storage format');
  expect(()=>SQLiteIDBStore.inspect(file)).toThrow('Unsupported IndexedDB storage format');
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(99);
  raw(file,sql=>sql.run('PRAGMA user_version=1'));db=new SQLiteIDBStore(file);
  for(const version of [1,2,3,4,5,99]){
   raw(file,sql=>sql.run('PRAGMA user_version='+version));
   for(const mode of ['readonly','readwrite']){expect(()=>db.begin(mode)).toThrow('Unsupported IndexedDB storage format');expect(db.mode).toBeNull();}
  }
  raw(file,sql=>sql.run('PRAGMA user_version=6'));db.begin();expect(db.count(db.stores()[0].id)).toBe(1);db.commit();
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('new database initialization rolls back all tables when its identity cannot be stored',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-migration-new-')),file=join(dir,'db.sqlite');
 try{
  expect(()=>new SQLiteIDBStore(file,Symbol('invalid host binding'))).toThrow();
  expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(0);
  expect(raw(file,sql=>sql.query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('metadata','records','storage_identity')").all())).toEqual([]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('incomplete legacy schemas and missing metadata cannot advance the compatibility marker',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-migration-schema-'));
 try{
  for(const [i,sql]of ['DROP TABLE entries','ALTER TABLE stores RENAME COLUMN auto_increment TO wrong_column','DELETE FROM metadata WHERE id=1'].entries()){
   const file=join(dir,i+'.sqlite'),{bytes}=fixture(file);
   raw(file,db=>db.run(sql));
   expect(()=>new SQLiteIDBStore(file)).toThrow(/Invalid legacy IndexedDB/);
   expect(raw(file,db=>db.query('PRAGMA user_version').get().user_version)).toBe(1);
   expect(raw(file,db=>Buffer.from(db.query('SELECT value FROM records').get().value).equals(bytes))).toBe(true);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('host index backfills see neutral geometry, generated keys and transactional malformed-value rollback',()=>{
 const matrices=createDOMMatrixInterfaces(),geometry=createGeometryInterfaces({matrices}),adapter=geometryCloneAdapter(geometry,matrices),db=new SQLiteIDBStore();
 try{
  const point=new geometry.interfaces.DOMPoint(7,8),bytes=prepareIDBValue(point,adapter.snapshot).bytes;
  db.begin('versionchange');const store=db.createStore('s',{keyPath:'id',autoIncrement:true});
  expect(db.putValue(store,null,bytes).generated).toBe(1);
  const x=db.createValueIndex(store,'x',{keyPath:'x'}),kind=db.createValueIndex(store,'kind',{keyPath:'kind'}),id=db.createValueIndex(store,'id',{keyPath:'id',unique:true});
  expect(db.countIndex(x)).toBe(0);expect(db.countIndex(kind)).toBe(0);expect(db.scanIndex(id).map(row=>decodeIDBKey(row.key))).toEqual([1]);
  const invalid=serialize({format:2,root:{},errors:[],geometry:[{target:{},kind:'DOMPoint',values:[1,2]}]});
  expect(()=>db.putValue(store,null,invalid)).toThrow(expect.objectContaining({name:'DataCloneError'}));
  expect(db.count(store)).toBe(1);expect(db.putValue(store,null,bytes).generated).toBe(2);db.commit();
  db.begin();const out=readIDBValue(db.get(store,key(1)).value,adapter.hydrate);
  expect(Object.getPrototypeOf(out)).toBe(geometry.interfaces.DOMPoint.prototype);expect([out.x,out.y]).toEqual([7,8]);db.commit();
 }finally{db.close();}
});
