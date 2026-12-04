import {expect,test} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {serialize} from 'bun:jsc';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
import {createImageDataInterface,imageDataCloneAdapter} from '../lib/renderer/image-data.js';
const raw=(file,fn)=>{const db=new Database(file);try{return fn(db);}finally{db.close();}};

test('ImageData format migration preserves legacy bytes, metadata and rollback for both older versions',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-image-migrate-'));try{
  for(const version of [1,2]){
   const file=join(dir,version+'.sqlite'),identity=key('owner'),legacy=serialize({format:version,root:{n:7},errors:[],...(version===2?{geometry:[]}: {})});
   let db=new SQLiteIDBStore(file,identity),store;
   db.begin('versionchange');store=db.createStore('s');db.setVersion(9);db.put(store,key(1),legacy);db.commit();db.close();
   raw(file,sql=>sql.run('PRAGMA user_version='+version));
   expect(()=>new SQLiteIDBStore(file,key('other'))).toThrow('identity mismatch');
   expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(version);
   db=new SQLiteIDBStore(file,identity);try{
    expect(db.version).toBe('9');expect(raw(file,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(3);
    db.begin();const row=db.get(store,key(1));db.commit();expect(Buffer.from(row.value)).toEqual(Buffer.from(legacy));expect(readIDBValue(row.value)).toEqual({n:7});
   }finally{db.close();}
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('ImageData host indexing stays neutral and malformed pixels roll back generated keys',()=>{
 const api=createImageDataInterface(),adapter=imageDataCloneAdapter(api.ImageData),image=new api.ImageData(new Uint8ClampedArray([1,2,3,4]),1);
 const bytes=prepareIDBValue(image,null,null,adapter.snapshot).bytes,db=new SQLiteIDBStore();try{
  db.begin('versionchange');const store=db.createStore('s',{keyPath:'id',autoIncrement:true});
  expect(db.putValue(store,null,bytes).generated).toBe(1);
  const width=db.createValueIndex(store,'width',{keyPath:'width'}),data=db.createValueIndex(store,'data',{keyPath:'data'}),id=db.createValueIndex(store,'id',{keyPath:'id'});
  expect([db.countIndex(width),db.countIndex(data),db.countIndex(id)]).toEqual([0,0,1]);
  const target={},bad=serialize({format:3,root:target,errors:[],geometry:[],images:[{target,width:1,height:1,colorSpace:'srgb',data:new Uint8ClampedArray(3)}]});
  expect(()=>db.putValue(store,null,bad)).toThrow(expect.objectContaining({name:'DataCloneError'}));expect(db.count(store)).toBe(1);
  expect(db.putValue(store,null,bytes).generated).toBe(2);db.commit();
  db.begin();const out=readIDBValue(db.get(store,key(1)).value,null,adapter.hydrate);expect(out).toBeInstanceOf(api.ImageData);expect(Array.from(out.data)).toEqual([1,2,3,4]);db.commit();
 }finally{db.close();}
});
