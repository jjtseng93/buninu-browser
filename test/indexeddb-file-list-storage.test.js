import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {serialize} from 'bun:jsc';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteIDBStore} from '../lib/indexeddb/sqlite-store.js';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {fileListInterface,fileListFiles} from '../lib/renderer/file-list.js';
import {createNativeFile} from '../lib/renderer/blob.js';
import {encodeIDBKey as key} from '../lib/indexeddb/keys.js';
const raw=(file,fn)=>{const db=new Database(file);try{return fn(db);}finally{db.close();}};
test('FileList backing format migrates versions 1 to 3 without rewriting records or losing identity checks',()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-filelist-migrate-'));try{
  for(const version of [1,2,3]){
   const filename=join(dir,version+'.sqlite'),identity=key('owner'),bytes=prepareIDBValue({old:version}).bytes;let db=new SQLiteIDBStore(filename,identity),store;
   db.begin('versionchange');store=db.createStore('s');db.setVersion(12);db.put(store,key(1),bytes);db.commit();db.close();raw(filename,sql=>sql.run('PRAGMA user_version='+version));
   expect(()=>new SQLiteIDBStore(filename,key('other'))).toThrow('identity mismatch');expect(raw(filename,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(version);
   db=new SQLiteIDBStore(filename,identity);try{db.begin();expect(db.version).toBe('12');expect(Buffer.from(db.get(store,key(1)).value)).toEqual(Buffer.from(bytes));db.commit();expect(raw(filename,sql=>sql.query('PRAGMA user_version').get().user_version)).toBe(4);}finally{db.close();}
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('FileList host indexing ignores private list length and malformed records roll back key generation',()=>{
 const api=fileListInterface(),file=createNativeFile(['data'],'f'),list=api.create([file]),bytes=prepareIDBValue(list,null,null,null,fileListFiles).bytes,db=new SQLiteIDBStore();
 try{db.begin('versionchange');const s=db.createStore('s',{keyPath:'id',autoIncrement:true});expect(db.putValue(s,null,bytes).generated).toBe(1);const index=db.createValueIndex(s,'length',{keyPath:'length'});expect(db.countIndex(index)).toBe(0);
 const target={},bad=serialize({format:4,root:target,errors:[],geometry:[],images:[],fileLists:[{target,files:[new Blob(['not a File'])]}]});expect(()=>db.putValue(s,null,bad)).toThrow(expect.objectContaining({name:'DataCloneError'}));expect(db.count(s)).toBe(1);expect(db.putValue(s,null,bytes).generated).toBe(2);db.commit();
 db.begin();const out=readIDBValue(db.get(s,key(1)).value,null,null,api.create);expect(out).toBeInstanceOf(api.FileList);expect(out[0].name).toBe('f');db.commit();
 }finally{db.close();}
});
