import {Database} from 'bun:sqlite';
import {resolve} from 'node:path';
import {SQLiteIDBReaderPool,supportsSafeWAL} from './sqlite-reader-pool.js';
import {storageOperations,authorizeIDBOperation} from './transaction-operations.js';
import {Buffer} from 'node:buffer';
import {encodeIDBKey,decodeIDBKey} from './keys.js';
import {readIDBValue} from './value-codec.js';
import {injectIDBKey,indexKeysForValue} from './key-path.js';

// Host-side backing store for ONE (storage partition, origin, database name).
// The future storage broker, not page code, chooses the filename and schedules
// transactions. Values are already serialized bytes; this layer never executes
// page getters, resolves origins or exposes a SQLite handle to a realm.
const MAX_GENERATOR=9007199254740993n;
// This marks backing-store compatibility, independently of the page's database
// version. Format 5 adds certificate envelopes. Older writers must refuse new
// connections/transactions rather than discard a stored platform brand.
const STORAGE_FORMAT=5;
const READONLY_HANDLE=Symbol('trusted readonly SQLite handle');
const storageVersion=db=>db.query('PRAGMA user_version').get().user_version;
const supportedVersion=version=>Number.isInteger(version)&&version>=0&&version<=STORAGE_FORMAT;
const legacyColumns={
  metadata:['id','version'],stores:['id','name','key_path','auto_increment','generator'],
  indexes:['id','store_id','name','key_path','unique_key','multi_entry'],
  records:['store_id','key','value'],entries:['index_id','store_id','key','primary_key','unique_key'],
};
function verifyLegacySchema(db){
  // Structural compatibility only, not an expensive scan/rewrite of values.
  // Reject incomplete v1 stores before permanently changing their marker.
  for(const [table,columns]of Object.entries(legacyColumns)){
    const present=new Set(db.query('PRAGMA table_info('+table+')').all().map(row=>row.name));
    if(columns.some(column=>!present.has(column)))throw new Error('Invalid legacy IndexedDB storage schema');
  }
  const version=db.query('SELECT version FROM metadata WHERE id=1').get()?.version;
  if(typeof version!=='string'||!/^\d+$/.test(version))throw new Error('Invalid legacy IndexedDB database version');
}
const nameKey=name=>encodeIDBKey(name);
const bounds=(range,column='key')=>{
  const clauses=[],values=[];
  if(range?.lower!=null){clauses.push(`${column} ${range.lowerOpen?'>':'>='} ?`);values.push(range.lower);}
  if(range?.upper!=null){clauses.push(`${column} ${range.upperOpen?'<':'<='} ?`);values.push(range.upper);}
  return {sql:clauses.length?' AND '+clauses.join(' AND '):'',values};
};

export class SQLiteIDBStore {
  #db;
  #mode=null;
  #privateMemory=false;
  #beforeCommit;
  #filename=null;#identity=null;#readerPool=null;#readonly=false;
  constructor(filename=':memory:',identity=null,capability=null,beforeCommit=null) {
    this.#beforeCommit=beforeCommit;
    this.#privateMemory=filename===':memory:';
    this.#identity=identity===null?null:Buffer.from(identity);
    this.#readonly=capability===READONLY_HANDLE;
    const db=this.#db=new Database(filename,this.#readonly?{readonly:true,strict:true}:{create:true,strict:true});
    // Follow this runtime's filename normalization, not a second independent
    // interpretation of whitespace/relative paths when opening a reader.
    this.#filename=db.filename&&db.filename!==':memory:'?resolve(db.filename):null;
    try {
      if(this.#readonly){
        db.run('PRAGMA query_only=ON');db.run('PRAGMA read_uncommitted=OFF');
        if(db.query('PRAGMA query_only').get().query_only!==1||db.query('PRAGMA read_uncommitted').get().read_uncommitted!==0)throw new Error('Readonly SQLite protections were not enabled');
        return;
      }
      db.run('PRAGMA foreign_keys=ON');
      // Durability is a hint: retain FULL synchronization for all transactions,
      // including relaxed, so strict commits never depend on SQLite defaults.
      db.run('PRAGMA synchronous=FULL');
      // Acquire the writer lock before reading the marker. Identity checks and
      // the marker change share one transaction, so failed migrations leave a
      // legacy database untouched. Existing format-1/2/3/4 records are never rewritten.
      db.transaction(()=>{
        const version=storageVersion(db);
        if(!supportedVersion(version))throw new Error('Unsupported IndexedDB storage format');
        if(version>0&&version<STORAGE_FORMAT)verifyLegacySchema(db);
        if(version===0)db.run(`CREATE TABLE metadata (id INTEGER PRIMARY KEY CHECK(id=1), version TEXT NOT NULL);
          INSERT INTO metadata VALUES (1,'0');
          CREATE TABLE stores (id INTEGER PRIMARY KEY AUTOINCREMENT, name BLOB NOT NULL UNIQUE,
            key_path TEXT, auto_increment INTEGER NOT NULL, generator INTEGER NOT NULL DEFAULT 1);
          CREATE TABLE indexes (id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
            name BLOB NOT NULL, key_path TEXT NOT NULL, unique_key INTEGER NOT NULL, multi_entry INTEGER NOT NULL,
            UNIQUE(store_id,name));
          CREATE TABLE records (store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
            key BLOB NOT NULL, value BLOB NOT NULL, PRIMARY KEY(store_id,key)) WITHOUT ROWID;
          CREATE TABLE entries (index_id INTEGER NOT NULL REFERENCES indexes(id) ON DELETE CASCADE,
            store_id INTEGER NOT NULL, key BLOB NOT NULL, primary_key BLOB NOT NULL, unique_key INTEGER NOT NULL,
            PRIMARY KEY(index_id,key,primary_key),
            FOREIGN KEY(store_id,primary_key) REFERENCES records(store_id,key) ON DELETE CASCADE) WITHOUT ROWID;
          CREATE UNIQUE INDEX unique_entries ON entries(index_id,key) WHERE unique_key=1;
          `);
        if(identity!==null){
          db.run('CREATE TABLE IF NOT EXISTS storage_identity (id INTEGER PRIMARY KEY CHECK(id=1), value BLOB NOT NULL)');
          const saved=db.query('SELECT value FROM storage_identity WHERE id=1').get();
          if(saved&&!Buffer.from(saved.value).equals(identity))throw new Error('IndexedDB storage identity mismatch');
          if(!saved)db.query('INSERT INTO storage_identity VALUES (1,?)').run(identity);
        }
        if(version!==STORAGE_FORMAT)db.run('PRAGMA user_version='+STORAGE_FORMAT);
      }).immediate();
    } catch(error){db.close();throw error;}
  }
  // Explicit host capability: the queue falls back to FIFO only when this
  // backend reports that safe WAL reader snapshots are unsupported.
  createReaderPool({maxIdle=2}={}) {
    if(this.#readonly||!this.#filename||this.#identity===null)throw new DOMException('Reader pools require an identified persisted primary','InvalidStateError');
    if(this.#mode||this.#db.inTransaction)throw new DOMException('Cannot configure readers during a transaction','InvalidStateError');
    if(!Number.isSafeInteger(maxIdle)||maxIdle<0)throw new TypeError('Invalid idle reader limit');
    if(this.#readerPool&&!this.#readerPool.stats.closed)return this.#readerPool;
    const version=this.#db.query('SELECT sqlite_version() AS version').get().version;
    if(!supportsSafeWAL(version))throw new DOMException('SQLite version lacks verified WAL-reset fixes','NotSupportedError');
    const mode=this.#db.query('PRAGMA journal_mode=WAL').get().journal_mode;
    if(mode!=='wal')throw new DOMException('WAL mode is unavailable','NotSupportedError');
    if(this.#db.query('PRAGMA synchronous').get().synchronous!==2)throw new Error('IndexedDB requires FULL SQLite synchronization');
    const open=()=>{
      const reader=new SQLiteIDBStore(this.#filename,this.#identity,READONLY_HANDLE);
      return {
        get inTransaction(){return reader.inTransaction;},
        begin:(scope,expectedVersion)=>reader.#beginReadSnapshot(scope,expectedVersion),
        request:(operation,args,scope)=>{
          if(!storageOperations.has(operation))throw new TypeError('Unknown storage operation');
          authorizeIDBOperation(reader,{mode:'readonly',scope},operation,args);
          return reader[operation](...args);
        },
        commit:()=>reader.commit(),rollback:()=>reader.rollback(),close:()=>reader.close(),
      };
    };
    return this.#readerPool=new SQLiteIDBReaderPool({open,maxIdle,info:{sqliteVersion:version,journalMode:mode,synchronous:2}});
  }
  #checkSnapshotIdentity(expectedVersion) {
    const row=this.#db.query('SELECT value,version FROM storage_identity,metadata WHERE storage_identity.id=1 AND metadata.id=1').get();
    if(!row||!Buffer.from(row.value).equals(this.#identity))throw new Error('IndexedDB storage identity mismatch');
    if(typeof row.version!=='string'||row.version!==expectedVersion)throw new DOMException('IndexedDB connection version changed','VersionError');
  }
  #checkScope(scope) {
    const exists=this.#db.query('SELECT 1 AS present FROM stores WHERE id=?');
    for(const id of scope)if(!exists.get(id))throw new DOMException('Object store does not exist','NotFoundError');
  }
  beginScopedWrite(mode,scope,expectedVersion) {
    if(!this.persistedReaderScopes||mode!=='readwrite'&&mode!=='versionchange')throw new Error('Invalid persisted writer capability');
    if(typeof expectedVersion!=='string'||!/^\d+$/.test(expectedVersion))throw new TypeError('Expected a database version string');
    this.begin(mode);
    try{this.#checkSnapshotIdentity(expectedVersion);if(mode!=='versionchange')this.#checkScope(scope);}
    catch(error){try{this.rollback();}catch{try{this.close();}catch{}}throw error;}
  }
  #beginReadSnapshot(scope,expectedVersion) {
    if(!this.#readonly||this.#mode||this.#db.inTransaction)throw new Error('Invalid readonly SQLite handle state');
    this.#db.run('BEGIN');
    try{
      // This real table read pins the snapshot. All subsequent checks and
      // object/index data reads use the same connection and snapshot.
      this.#checkSnapshotIdentity(expectedVersion);
      if(storageVersion(this.#db)!==STORAGE_FORMAT)throw new Error('Unsupported IndexedDB storage format');
      if(this.#db.query('PRAGMA journal_mode').get().journal_mode!=='wal')throw new Error('IndexedDB reader journal mode changed');
      this.#checkScope(scope);
      this.#mode='readonly';
    }catch(error){
      try{this.#db.run('ROLLBACK');}catch{this.#db.close();}
      throw error;
    }
  }
  // Charge the schema as well as keys, values and index entries. An empty
  // store still has a name, key path, flags and generator. Use logical bytes
  // for both memory and file stores, independent of SQLite's page size.
  static #payload(db){
    return db.query(`SELECT
      (SELECT coalesce(sum(length(name)+coalesce(length(CAST(key_path AS BLOB)),0)+9),0) FROM stores)
      + (SELECT coalesce(sum(length(name)+length(CAST(key_path AS BLOB))+2),0) FROM indexes)
      + (SELECT coalesce(sum(length(key)+length(value)),0) FROM records)
      + (SELECT coalesce(sum(length(key)+length(primary_key)),0) FROM entries)
      AS size`).get().size;
  }
  get usage(){return SQLiteIDBStore.#payload(this.#db)}
  static storedUsage(filename){
    const db=new Database(filename,{readonly:true,strict:true});
    try{return SQLiteIDBStore.#payload(db)}finally{db.close()}
  }
  static inspect(filename){
    const db=new Database(filename,{readonly:true,strict:true});
    try{
      if(!supportedVersion(storageVersion(db)))throw new Error('Unsupported IndexedDB storage format');
      if(!db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='storage_identity'").get())return null;
      return db.query('SELECT value AS identity,version FROM storage_identity,metadata WHERE storage_identity.id=1 AND metadata.id=1').get();
    }finally{db.close();}
  }
  get version(){return this.#db.query('SELECT version FROM metadata WHERE id=1').get().version;}
  get mode(){return this.#mode;}
  get concurrentScopes(){return this.#privateMemory;}
  get persistedReaderScopes(){return !this.#readonly&&this.#filename!==null&&this.#identity!==null;}
  get inTransaction(){return this.#db.inTransaction;}
  begin(mode='readonly') {
    if(!['readonly','readwrite','versionchange'].includes(mode))throw new TypeError('Invalid transaction mode');
    if(this.#mode)throw new Error('A backing-store transaction is already active');
    this.#db.run(mode==='readonly'?'BEGIN':'BEGIN IMMEDIATE');
    try{
      // One marker check per transaction, never an extra clone/deserialization
      // on CRUD. Reject a changed/downgraded format on an existing connection.
      if(storageVersion(this.#db)!==STORAGE_FORMAT)throw new Error('Unsupported IndexedDB storage format');
      this.#mode=mode;
    }catch(error){this.#db.run('ROLLBACK');throw error;}
  }
  commit(){
    this.#active();
    if(this.#mode!=='readonly')this.#beforeCommit?.();
    this.#db.run('COMMIT');this.#mode=null;
  }
  rollback(){this.#active();this.#db.run('ROLLBACK');this.#mode=null;}
  close(){try{this.#readerPool?.close();}finally{try{if(this.#mode)this.rollback();}finally{this.#mode=null;this.#db.close();}}}
  #active(write=false,schema=false){
    if(!this.#mode)throw new Error('No active backing-store transaction');
    if(write&&this.#mode==='readonly')throw new Error('Read-only backing-store transaction');
    if(schema&&this.#mode!=='versionchange')throw new Error('Schema change requires a versionchange transaction');
  }
  #store(id){
    const row=this.#db.query('SELECT * FROM stores WHERE id=?').get(id);
    if(!row)throw new Error('Object store does not exist');return row;
  }
  // A failed request rolls back its own changes without forcing a transaction
  // abort. The request's error event/default action decides whether to abort.
  #request(callback){
    this.#db.run('SAVEPOINT idb_request');
    try{const result=callback();this.#db.run('RELEASE idb_request');return result;}
    catch(error){this.#db.run('ROLLBACK TO idb_request');this.#db.run('RELEASE idb_request');throw error;}
  }
  setVersion(version){this.#active(true,true);this.#db.query('UPDATE metadata SET version=? WHERE id=1').run(String(version));}
  stores(){return this.#db.query('SELECT id,name,key_path,auto_increment FROM stores ORDER BY name').all();}
  indexes(storeId){return this.#db.query('SELECT * FROM indexes WHERE store_id=? ORDER BY name').all(storeId);}
  schema(){
    // Return independent structured-cloneable metadata, never SQL rows or a
    // database handle. UTF-16 names remain distinct across process boundaries.
    return this.stores().map(store=>({
      id:store.id,name:decodeIDBKey(store.name),
      keyPath:store.key_path===null?null:JSON.parse(store.key_path),autoIncrement:!!store.auto_increment,
      indexes:this.indexes(store.id).map(index=>({
        id:index.id,name:decodeIDBKey(index.name),keyPath:JSON.parse(index.key_path),
        unique:!!index.unique_key,multiEntry:!!index.multi_entry,
      })),
    }));
  }
  createStore(name,{keyPath=null,autoIncrement=false}={}){
    this.#active(true,true);
    return Number(this.#db.query('INSERT INTO stores(name,key_path,auto_increment) VALUES (?,?,?)').run(nameKey(name),keyPath===null?null:JSON.stringify(keyPath),+autoIncrement).lastInsertRowid);
  }
  renameStore(id,name){this.#active(true,true);this.#store(id);this.#db.query('UPDATE stores SET name=? WHERE id=?').run(nameKey(name),id);}
  deleteStore(id){this.#active(true,true);this.#store(id);this.#db.query('DELETE FROM stores WHERE id=?').run(id);}
  createIndex(storeId,name,{keyPath,unique=false,multiEntry=false},entries=[]){
    this.#active(true,true);this.#store(storeId);
    return this.#request(()=>{
      const id=Number(this.#db.query('INSERT INTO indexes(store_id,name,key_path,unique_key,multi_entry) VALUES (?,?,?,?,?)').run(storeId,nameKey(name),JSON.stringify(keyPath),+unique,+multiEntry).lastInsertRowid);
      for(const {key,primaryKey} of entries)this.#entry(id,storeId,key,primaryKey,+unique);
      return id;
    });
  }
  // Populate a new index from stored clones inside the same upgrade transaction.
  // Derive schema from the host, never trust renderer-supplied index ownership.
  createValueIndex(storeId,name,options){
    this.#active(true,true);const store=this.#store(storeId),entries=[];
    for(const row of this.scan(storeId)){
      const value=this.#decodedValue(store,row.key,row.value);
      for(const key of indexKeysForValue(value,options.keyPath,options.multiEntry))entries.push({key,primaryKey:row.key});
    }
    return this.createIndex(storeId,name,options,entries);
  }
  #decodedValue(store,key,bytes){
    const value=readIDBValue(bytes);
    if(store.auto_increment&&store.key_path!==null)injectIDBKey(value,JSON.parse(store.key_path),decodeIDBKey(key));
    return value;
  }
  putValue(storeId,key,bytes,{overwrite=true}={}){
    return this.put(storeId,key,bytes,{overwrite,deriveIndexes:true});
  }
  renameIndex(id,name){this.#active(true,true);this.#db.query('UPDATE indexes SET name=? WHERE id=?').run(nameKey(name),id);}
  deleteIndex(id){this.#active(true,true);this.#db.query('DELETE FROM indexes WHERE id=?').run(id);}
  #entry(indexId,storeId,key,primaryKey,unique){
    // Duplicate multiEntry keys within one record are ignored; a UNIQUE index
    // conflict with another record must still fail the complete request.
    this.#db.query('INSERT INTO entries VALUES (?,?,?,?,?) ON CONFLICT(index_id,key,primary_key) DO NOTHING').run(indexId,storeId,key,primaryKey,unique);
  }
  put(storeId,key,value,{overwrite=true,indexKeys=[],deriveIndexes=false}={}){
    this.#active(true);const store=this.#store(storeId);
    return this.#request(()=>{
      let generated;
      if(key==null){
        if(!store.auto_increment)throw new Error('A key is required');
        const n=this.#db.query('SELECT generator FROM stores WHERE id=?').safeIntegers(true).get(storeId).generator;
        if(n>=MAX_GENERATOR)throw new DOMException('Key generator exhausted','ConstraintError');
        generated=Number(n);key=encodeIDBKey(generated);
        this.#db.query('UPDATE stores SET generator=generator+1 WHERE id=?').run(storeId);
      }
      if(overwrite){
        this.#db.query('DELETE FROM entries WHERE store_id=? AND primary_key=?').run(storeId,key);
        this.#db.query('INSERT INTO records VALUES (?,?,?) ON CONFLICT(store_id,key) DO UPDATE SET value=excluded.value').run(storeId,key,value);
      }else this.#db.query('INSERT INTO records VALUES (?,?,?)').run(storeId,key,value);
      if(deriveIndexes){
        const indexes=this.indexes(storeId);
        if(indexes.length){
          const clone=this.#decodedValue(store,key,value);
          indexKeys=indexes.map(index=>({indexId:index.id,keys:indexKeysForValue(clone,JSON.parse(index.key_path),!!index.multi_entry)}));
        }
      }
      for(const {indexId,keys} of indexKeys){
        const index=this.#db.query('SELECT store_id,unique_key FROM indexes WHERE id=?').get(indexId);
        if(!index||index.store_id!==storeId)throw new Error('Index does not belong to object store');
        for(const indexKey of keys)this.#entry(indexId,storeId,indexKey,key,index.unique_key);
      }
      if(store.auto_increment&&generated===undefined){
        const numeric=decodeIDBKey(key);
        if(typeof numeric==='number')this.#advanceGenerator(storeId,numeric);
      }
      return {key,generated};
    });
  }
  #advanceGenerator(storeId,numericKey){
    this.#active(true);this.#store(storeId);
    if(!(numericKey>=1))return;
    const next=numericKey>=Number(MAX_GENERATOR-1n)?MAX_GENERATOR:BigInt(Math.floor(numericKey))+1n;
    this.#db.query('UPDATE stores SET generator=MAX(generator,?) WHERE id=? AND auto_increment=1').run(next,storeId);
  }
  get(storeId,key){this.#active();return this.#db.query('SELECT key,value FROM records WHERE store_id=? AND key=?').get(storeId,key);}
  scan(storeId,range=null,{reverse=false,limit=-1,keyOnly=false}={}){
    this.#active();const bound=bounds(range);
    return this.#db.query(`SELECT key${keyOnly?'':',value'} FROM records WHERE store_id=?${bound.sql} ORDER BY key ${reverse?'DESC':'ASC'} LIMIT ?`).all(storeId,...bound.values,limit);
  }
  scanIndex(indexId,range=null,{reverse=false,limit=-1,keyOnly=false,unique=false}={}){
    this.#active();const bound=bounds(range,'e.key');
    const distinct=unique?' AND e.primary_key=(SELECT MIN(u.primary_key) FROM entries u WHERE u.index_id=e.index_id AND u.key=e.key)':'';
    return this.#db.query(`SELECT e.key,e.primary_key${keyOnly?'':',r.value'} FROM entries e${keyOnly?'':' JOIN records r ON r.store_id=e.store_id AND r.key=e.primary_key'} WHERE e.index_id=?${bound.sql}${distinct} ORDER BY e.key ${reverse?'DESC':'ASC'},e.primary_key ${reverse&&!unique?'DESC':'ASC'} LIMIT ?`).all(indexId,...bound.values,limit);
  }
  seekStore(storeId,range=null,options={}){
    this.#active();const reverse=String(options.direction).startsWith('prev'),op=reverse?'<':'>',bound=bounds(range);
    let where=bound.sql;const values=[storeId,...bound.values];
    if(options.after){where+=` AND key ${op} ?`;values.push(options.after.key);}
    if(options.target){where+=` AND key ${op}= ?`;values.push(options.target.key);}
    return this.#db.query(`SELECT key${options.keyOnly?'':',value'} FROM records WHERE store_id=?${where} ORDER BY key ${reverse?'DESC':'ASC'} LIMIT 1 OFFSET ?`).get(...values,Math.max(0,(options.count??1)-1));
  }
  seekIndex(indexId,range=null,options={}){
    this.#active();const reverse=String(options.direction).startsWith('prev'),unique=String(options.direction).endsWith('unique'),op=reverse?'<':'>',bound=bounds(range,'e.key');
    let where=bound.sql;const values=[indexId,...bound.values];
    if(options.after){
      if(unique){where+=` AND e.key ${op} ?`;values.push(options.after.key);}
      else{where+=` AND (e.key,e.primary_key) ${op} (?,?)`;values.push(options.after.key,options.after.primaryKey);}
    }
    if(options.target){
      if(options.target.primaryKey){where+=` AND (e.key,e.primary_key) ${op}= (?,?)`;values.push(options.target.key,options.target.primaryKey);}
      else{where+=` AND e.key ${op}= ?`;values.push(options.target.key);}
    }
    if(unique)where+=' AND e.primary_key=(SELECT MIN(u.primary_key) FROM entries u WHERE u.index_id=e.index_id AND u.key=e.key)';
    const join=options.keyOnly?'':' JOIN records r ON r.store_id=e.store_id AND r.key=e.primary_key';
    return this.#db.query(`SELECT e.key,e.primary_key${options.keyOnly?'':',r.value'} FROM entries e${join} WHERE e.index_id=?${where} ORDER BY e.key ${reverse?'DESC':'ASC'},e.primary_key ${reverse&&!unique?'DESC':'ASC'} LIMIT 1 OFFSET ?`).get(...values,Math.max(0,(options.count??1)-1));
  }
  countIndex(indexId,range=null){this.#active();const bound=bounds(range);return this.#db.query(`SELECT COUNT(*) AS count FROM entries WHERE index_id=?${bound.sql}`).get(indexId,...bound.values).count;}
  count(storeId,range=null){this.#active();const bound=bounds(range);return this.#db.query(`SELECT COUNT(*) AS count FROM records WHERE store_id=?${bound.sql}`).get(storeId,...bound.values).count;}
  delete(storeId,range=null){this.#active(true);const bound=bounds(range);return this.#db.query(`DELETE FROM records WHERE store_id=?${bound.sql}`).run(storeId,...bound.values).changes;}
}
