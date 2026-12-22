import {FileChanges} from './changes.js';
import {Database} from 'bun:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {validPath,validName,childPath,parentPath,containsPath,maxFileBytes} from './locator.js';

const filename='file-system.sqlite';
// Charge the logical record size, independent of SQLite page slack. The
// implicit root and the store's routing key are browser-owned overhead.
const usageSQL=`SELECT coalesce(sum(length(cast(path AS BLOB))+length(cast(parent AS BLOB))+
  length(kind)+length(id)+8+coalesce(length(data),0)),0) AS size FROM nodes WHERE path<>''`;
const fail=(name,message)=>{throw new DOMException(message,name)};
const missing=()=>fail('NotFoundError','No such file or directory');
const locked=()=>fail('NoModificationAllowedError','File is locked');
const ownerKey=(origin,partition)=>JSON.stringify([partition,origin]);

// Controller only. A renderer can request virtual entries in an origin-bound
// endpoint. No supplied component becomes part of an OS path, even on Windows.
export class PrivateFileStore{
  #db;
  #writers=new Set();
  #changes=new FileChanges(this.#writers);
  #check;
  static exists(directory){return !!directory&&existsSync(join(directory,filename))}
  constructor(directory=null,beforeCommit=null){
    this.#check=beforeCommit;
    if(directory)mkdirSync(directory,{recursive:true,mode:0o700});
    this.#db=new Database(directory?join(directory,filename):':memory:',{create:true,strict:true});
    this.#db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS nodes(
        owner TEXT NOT NULL, path TEXT NOT NULL, parent TEXT, kind TEXT NOT NULL,
        id TEXT NOT NULL, modified INTEGER NOT NULL, data BLOB,
        PRIMARY KEY(owner,path)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS children ON nodes(owner,parent)`);
  }
  get usage(){
    return this.#db.query(usageSQL).get().size;
  }
  usageFor(origin,partition){
    return this.#db.query(usageSQL+' AND owner=?')
      .get(ownerKey(origin,partition)).size;
  }
  #change(operation){
    return this.#db.transaction(()=>{
      const value=operation();
      this.#check?.();
      return value;
    }).immediate();
  }
  bind(origin,partition,emit,eviction=null){
    const owner=ownerKey(origin,partition),db=this.#db,leases=new Map();
    const watches=this.#changes.bind(owner,emit);
    const modified=lease=>this.#changes.notify(owner,'modified',lease.path,'file');
    let closed=false;
    const insert=(path,kind)=>db.query('INSERT OR IGNORE INTO nodes VALUES(?,?,?,?,?,?,?)')
      .run(owner,path,path?parentPath(path):null,kind,crypto.randomUUID(),Date.now(),kind==='file'?new Uint8Array():null);
    insert('','directory');
    const find=path=>db.query('SELECT kind,id FROM nodes WHERE owner=? AND path=?').get(owner,path);
    function requireEntry(path,kind){
      const record=find(path);
      if(!record)missing();
      if(kind&&record.kind!==kind)fail('TypeMismatchError','Entry has a different kind');
      return record;
    }
    const release=token=>{
      const writer=leases.get(token);
      if(!writer)fail('InvalidStateError','Writer is no longer active');
      leases.delete(token);
      this.#writers.delete(writer);
      return writer;
    };
    const checkUnlocked=(path,mode=null)=>{
      // Only evict suspended documents when *every* conflicting lease
      // can be released. A live writer keeps its lock and any cached peers.
      let retire;
      for(const entry of this.#writers){
        if(entry.owner!==owner||!containsPath(path,entry.path)||
          entry.mode===mode&&['siloed','read-only','readwrite-unsafe'].includes(mode))continue;
        if(retire?.has(entry.eviction))continue;
        const evict=entry.eviction?.();
        if(!evict)locked();
        (retire??=new Map()).set(entry.eviction,evict);
      }
      if(retire)for(const evict of retire.values())evict();
    };
    function replace(lease,data){
      const info=db.query('UPDATE nodes SET data=?,modified=? WHERE owner=? AND path=? AND id=?')
        .run(data,Date.now(),owner,lease.path,lease.id);
      if(!info.changes)missing();
    }
    // Shared writers must see one another's writes without a stale local
    // snapshot. Named buckets also check quota at write/truncate time.
    const range=(lease,{op,offset,length,data})=>{
      if(!lease?.direct)fail('InvalidStateError','Invalid file lease');
      const args=[owner,lease.path,lease.id];
      if(op==='size')return db.query('SELECT length(data) AS n FROM nodes WHERE owner=? AND path=? AND id=?').get(...args).n;
      if(!Number.isSafeInteger(offset)||offset<0)throw new TypeError('Invalid file offset');
      if(op==='readRange'){
        if(!Number.isSafeInteger(length)||length<0)throw new TypeError('Invalid read size');
        if(offset>=maxFileBytes||!length)return new Uint8Array();
        return db.query('SELECT substr(data,?,?) AS part FROM nodes WHERE owner=? AND path=? AND id=?')
          .get(offset+1,Math.min(maxFileBytes,length),...args).part??new Uint8Array();
      }
      const truncate=op==='truncate';
      if(!truncate&&!(data instanceof Uint8Array))throw new TypeError('Invalid file bytes');
      const end=offset+(truncate?0:data.length);
      if(end>maxFileBytes)fail('QuotaExceededError','File too large');
      this.#change(()=>{
        const old=db.query('SELECT data FROM nodes WHERE owner=? AND path=? AND id=?').get(...args).data;
        const size=truncate?end:Math.max(old.length,end);
        const next=size===old.length?old:new Uint8Array(size);
        if(next!==old)next.set(old.subarray(0,size));
        if(!truncate)next.set(data,offset);
        replace(lease,next);
      });
      modified(lease);
    };
    const handle=message=>{
      if(closed)fail('InvalidStateError','Closed file system');
      const {op,path,kind,name,token}=message;
      if(op==='unobserve')return watches.unobserve(message.id);
      if(op==='discard'){release(token);return}
      if(['size','readRange','writeRange','truncate'].includes(op))return range(leases.get(token),message);
      if(op==='commit'||op==='flush'){
        const lease=leases.get(token);
        if(!lease||lease.direct||(op==='flush'?lease.mode!=='readwrite':!['exclusive','siloed'].includes(lease.mode)))
          fail('InvalidStateError','Invalid file lease');
        if(op==='commit')release(token);
        if(!(message.data instanceof Uint8Array))throw new TypeError('Invalid file bytes');
        if(message.data.length>maxFileBytes)fail('QuotaExceededError','File too large');
        this.#change(()=>replace(lease,message.data));
        modified(lease);
        return;
      }
      if(!validPath(path)||!['directory','file'].includes(kind))throw new TypeError('Invalid file system locator');
      const entry=requireEntry(path,kind);
      switch(op){
        case 'observe':return watches.observe(message);
        case 'id':return entry.id;
        case 'child':{
          if(kind!=='directory'||!validName(name)||!['directory','file'].includes(message.childKind))
            throw new TypeError('Invalid child');
          const next=childPath(path,name);
          if(message.create===true&&!find(next)){
            this.#change(()=>insert(next,message.childKind));
            this.#changes.notify(owner,'appeared',next,message.childKind);
          }
          requireEntry(next,message.childKind);
          return next;
        }
        case 'list':{
          if(kind!=='directory')throw new TypeError('Expected directory');
          return db.query('SELECT path,kind FROM nodes WHERE owner=? AND parent=? ORDER BY path').all(owner,path);
        }
        case 'read':
          if(kind!=='file')throw new TypeError('Expected file');
          return db.query('SELECT id,modified,data FROM nodes WHERE owner=? AND path=?').get(owner,path);
        case 'access':
        case 'writer':{
          const {mode}=message;
          const allowed=op==='access'?['readwrite','read-only','readwrite-unsafe']:['exclusive','siloed'];
          if(kind!=='file'||!allowed.includes(mode))throw new TypeError('Invalid writer mode');
          checkUnlocked(path,mode);
          const direct=mode==='readwrite-unsafe'||mode==='readwrite'&&!!this.#check;
          const data=!direct&&(op==='access'||message.keep===true)
            ?db.query('SELECT data FROM nodes WHERE owner=? AND path=?').get(owner,path).data:null;
          const lease={owner,path,id:entry.id,mode,direct,eviction},token=crypto.randomUUID();
          if(mode==='readwrite'&&!direct){
            lease.watched=this.#changes.watched(owner,path);
            lease.interest=watched=>watches.interest(token,watched);
          }
          leases.set(token,lease);this.#writers.add(lease);
          return {token,data,direct,watched:lease.watched};
        }
        case 'remove':{
          let target=path,targetKind=kind;
          if(name!==undefined){
            if(kind!=='directory'||!validName(name))throw new TypeError('Invalid child');
            target=childPath(path,name);
            targetKind=requireEntry(target).kind;
          }
          checkUnlocked(target);
          // Removing the OPFS root resets this owner's virtual tree. A named
          // nonempty subdirectory always requires an explicit recursive removal.
          if(target&&!message.recursive&&db.query('SELECT 1 FROM nodes WHERE owner=? AND parent=? LIMIT 1').get(owner,target))
            fail('InvalidModificationError','Directory is not empty');
          if(!target){
            db.query("DELETE FROM nodes WHERE owner=? AND path<>''").run(owner);
          }else if(message.recursive){
            const prefix=target+'/';
            db.query('DELETE FROM nodes WHERE owner=? AND (path=? OR substr(path,1,length(?))=?)')
              .run(owner,target,prefix,prefix);
          }else db.query('DELETE FROM nodes WHERE owner=? AND path=?').run(owner,target);
          this.#changes.notify(owner,'disappeared',target,targetKind);
          return;
        }
        case 'move':{
          if(!validPath(message.directory)||!validName(name))throw new TypeError('Invalid destination');
          const next=childPath(message.directory,name);
          requireEntry(message.directory,'directory');
          if(!path||kind==='directory'&&containsPath(path,message.directory))
            fail('InvalidModificationError','Cannot move a directory into itself');
          if(next===path)return path;
          const existing=find(next);
          if(existing&&(existing.kind!=='file'||kind!=='file'))
            fail('InvalidModificationError','Cannot replace a directory or replace a file with a directory');
          checkUnlocked(path);checkUnlocked(next);
          this.#change(()=>{
            if(kind==='file'){
              db.query('UPDATE OR REPLACE nodes SET path=?,parent=? WHERE owner=? AND path=?')
                .run(next,message.directory,owner,path);
              return;
            }
            // Rewrite paths and the parent index together. Measure the prefix
            // in SQLite characters so non-BMP names work, including % and _.
            const prefix=path+'/';
            db.query(`UPDATE nodes SET path=?||substr(path,length(?)+1),
                parent=CASE WHEN path=? THEN ? ELSE ?||substr(parent,length(?)+1) END
              WHERE owner=? AND (path=? OR substr(path,1,length(?))=?)`)
              .run(next,path,path,message.directory,next,path,owner,path,prefix,prefix);
          });
          this.#changes.notify(owner,'moved',next,kind,path);
          return next;
        }
        default:throw new TypeError('Invalid file system request');
      }
    };
    return {handle,close:()=>{
      closed=true;
      watches.close();
      for(const token of leases.keys())release(token);
    }};
  }
  close(){this.#writers.clear();this.#db.close()}
}
