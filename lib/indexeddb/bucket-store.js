import {Database} from 'bun:sqlite';
import {mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {trustworthyHttpUrl} from '../network/referrer-policy.js';
import {PrivateFileStore} from '../file-system/store.js';
import {CacheStorageStore} from '../cache-storage/store.js';
import {IDBStorageService} from './storage-service.js';
import {IDBHostEndpoint} from './host-endpoint.js';

const unavailable=()=>new DOMException('Storage bucket is no longer available','UnknownError');
const defaultQuota=1024**3;
function estimate(quota,{indexedDB,caches,fileSystem}){
  const usageDetails={};
  if(indexedDB)usageDetails.indexedDB=indexedDB;
  if(caches)usageDetails.caches=caches;
  if(fileSystem)usageDetails.fileSystem=fileSystem;
  return {usage:indexedDB+caches+fileSystem,quota,usageDetails};
}
const validId=id=>typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);

// The host issues a fresh, unrelated identity on every creation. An old
// handle cannot accidentally reopen a deleted bucket with the same name.
// Neither a name nor an unchecked token is ever used as a path component.
export class StorageBucketStore {
  #directory;
  #catalog;
  #stores=new Map();
  #defaultUsage;
  #defaultFiles;
  constructor(directory=null,defaultUsage=()=>({indexedDB:0,caches:0})) {
    this.#defaultUsage=defaultUsage;
    this.#directory=directory===null?null:join(directory,'buckets');
    if(this.#directory)mkdirSync(this.#directory,{mode:0o700,recursive:true});
    this.#catalog=new Database(this.#directory?join(this.#directory,'buckets.sqlite'):':memory:',{create:true,strict:true});
    this.#catalog.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS buckets(
        partition TEXT NOT NULL,origin TEXT NOT NULL,name TEXT NOT NULL,
        token TEXT UNIQUE NOT NULL,expires REAL,quota INTEGER NOT NULL,durability TEXT NOT NULL,
        PRIMARY KEY(partition,origin,name));
      CREATE TABLE IF NOT EXISTS persistent_origins(
        partition TEXT NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(partition,origin)) WITHOUT ROWID`);
  }
  #files(){
    return this.#defaultFiles??=new PrivateFileStore(this.#directory);
  }
  #closeStore(token){
    const item=this.#stores.get(token);
    if(!item)return;
    this.#stores.delete(token);
    for(const endpoint of item.endpoints)endpoint.close();
    item.idb.close();
    item.cache?.close();
    item.files?.close();
  }
  #remove(token){
    this.#catalog.query('DELETE FROM buckets WHERE token=?').run(token);
    const item=this.#stores.get(token);
    this.#closeStore(token);
    if(this.#directory && validId(token))rmSync(join(this.#directory,token),{recursive:true,force:true});
    if(item)item.removed=true;
  }
  #lookup(owner,token){
    if(!validId(token))throw unavailable();
    const row=this.#catalog.query('SELECT * FROM buckets WHERE partition=? AND origin=? AND token=?').get(...owner,token);
    if(!row)throw unavailable();
    if(row.expires!==null && row.expires<=Date.now()){this.#remove(token);throw unavailable()}
    return row;
  }
  #store(row){
    const {token}=row;
    let item=this.#stores.get(token);
    if(!item){
      const directory=this.#directory?join(this.#directory,token):null;
      const check=()=>{
        if(item.idb.usage+item.cacheUsage()+item.fileUsage()>row.quota)throw new DOMException('Storage bucket quota exceeded','QuotaExceededError');
      };
      item={
        idb:new IDBStorageService({directory,beforeCommit:check,bucketRemoved:()=>item.removed}),
        removed:false,cache:null,endpoints:new Set(),
        fileStore(){return this.files??=new PrivateFileStore(directory,check)},
        fileUsage(){return this.files||PrivateFileStore.exists(directory)?this.fileStore().usage:0},
        cacheStore(){return this.cache??=new CacheStorageStore(directory,check)},
        cacheUsage(){return this.cache||directory?this.cacheStore().usage:0},
      };
      this.#stores.set(token,item);
    }
    return item;
  }
  #manage(owner,{action,name,token,quota,expires,durability},mayPersist){
    const db=this.#catalog;
    if(action==='originPersisted'||action==='originPersist'){
      if(action==='originPersist'&&mayPersist?.()===true)
        db.query('INSERT OR IGNORE INTO persistent_origins VALUES(?,?)').run(...owner);
      return !!db.query('SELECT 1 FROM persistent_origins WHERE partition=? AND origin=?').get(...owner);
    }
    if(action==='originEstimate'){
      let fileSystem=this.#defaultFiles||PrivateFileStore.exists(this.#directory)?
        this.#files().usageFor(owner[1],owner[0]):0;
      let {indexedDB,caches}=this.#defaultUsage(owner[1],owner[0]);
      for(const row of db.query('SELECT * FROM buckets WHERE partition=? AND origin=?').all(...owner)){
        if(row.expires!==null && row.expires<=Date.now())this.#remove(row.token);
        else if(validId(row.token)){
          const store=this.#store(row);
          indexedDB+=store.idb.usage;
          caches+=store.cacheUsage();
          fileSystem+=store.fileUsage();
        }
      }
      return estimate(defaultQuota,{indexedDB,caches,fileSystem});
    }
    if(action==='keys'||action==='open'||action==='delete'){
      for(const r of db.query('SELECT token FROM buckets WHERE partition=? AND origin=? AND expires<=?').all(...owner,Date.now()))
        this.#remove(r.token);
      if(action==='keys')return db.query('SELECT name FROM buckets WHERE partition=? AND origin=? ORDER BY name').all(...owner).map(r=>r.name);
      if(typeof name!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name))throw new TypeError('Invalid bucket name');
      const found=db.query('SELECT token FROM buckets WHERE partition=? AND origin=? AND name=?').get(...owner,name);
      if(action==='delete'){
        if(found)this.#remove(found.token);
        return;
      }
      if(quota!==undefined && (!Number.isSafeInteger(quota)||quota<1))throw new TypeError('Invalid quota');
      if(expires!==undefined && !Number.isFinite(expires))throw new TypeError('Invalid expiry');
      if(!['relaxed','strict'].includes(durability))throw new TypeError('Invalid durability');
      if(found)return found.token;
      const id=crypto.randomUUID();
      db.query('INSERT INTO buckets(partition,origin,name,token,expires,quota,durability) VALUES(?,?,?,?,?,?,?)')
        .run(...owner,name,id,expires??null,quota??defaultQuota,durability);
      return id;
    }
    const row=this.#lookup(owner,token);
    switch(action){
      case 'durability':return row.durability;
      case 'expires':return row.expires;
      case 'setExpires':
        if(!Number.isFinite(expires))throw new TypeError('Invalid expiry');
        db.query('UPDATE buckets SET expires=? WHERE token=?').run(expires,token);
        return;
      case 'estimate':{
        const store=this.#store(row);
        return estimate(row.quota,{indexedDB:store.idb.usage,caches:store.cacheUsage(),fileSystem:store.fileUsage()});
      }
      // Ordinary profile persistence does not grant immunity from eviction.
      case 'persist':case 'persisted':return false;
      default:throw new TypeError('Unknown bucket operation');
    }
  }
  bind(origin,partition,storage,token,emit,mayPersist=null,eviction=null){
    if(origin==='null'||!trustworthyHttpUrl(new URL(origin)))throw new DOMException('Invalid origin','SecurityError');
    const owner=[partition,origin];
    if(storage==='buckets')return {handle:message=>this.#manage(owner,message,mayPersist),close(){}};
    if(storage==='files'&&token===undefined)return this.#files().bind(origin,partition,emit,eviction);
    const item=this.#store(this.#lookup(owner,token));
    const inner=storage==='files'?item.fileStore().bind(origin,partition,emit,eviction):
      storage==='cache'?item.cacheStore().bind(origin):
      new IDBHostEndpoint(item.idb.bind({origin,partition}),emit);
    const endpoint={
      handle:message=>{
        if(!item.endpoints.has(endpoint))throw unavailable();
        this.#lookup(owner,token);
        return inner.handle(message);
      },
      close(){
        if(item.endpoints.delete(endpoint))inner.close();
      },
    };
    item.endpoints.add(endpoint);
    return endpoint;
  }
  close(){
    for(const token of this.#stores.keys())this.#closeStore(token);
    this.#defaultFiles?.close();
    this.#catalog.close();
  }
}
