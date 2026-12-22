import {mkdirSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {SQLiteIDBStore} from './sqlite-store.js';
import {IDBDatabaseCoordinator} from './database-coordinator.js';
import {encodeIDBKey,decodeIDBKey} from './keys.js';

// Host-only authority: bind() receives the effective origin and partition from
// the browser, NEVER from renderer request payloads. Inherited origins must be
// resolved by the caller; opaque origins have no IndexedDB access.
export class IDBStorageService {
  #directory;
  #databases=new Map();
  #clients=new Set();
  #closed=false;
  #beforeCommit;
  #bucketRemoved;
  constructor({directory=null,beforeCommit=null,bucketRemoved=null}={}) {
    this.#bucketRemoved=bucketRemoved;
    this.#beforeCommit=beforeCommit;
    this.#directory=directory===null?null:resolve(directory);
  }
  get usage(){return this.usageFor()}
  usageFor(origin,partition){
    const matches=key=>{
      if(origin===undefined)return true;
      const parts=decodeIDBKey(key);
      return parts[0]===partition&&parts[1]===origin;
    };
    let size=0;
    const open=new Set();
    for(const [key,db] of this.#databases){
      if(matches(Buffer.from(key,'hex')))size+=db.usage;
      if(this.#directory)open.add(new Bun.CryptoHasher('sha256').update(Buffer.from(key,'hex')).digest('hex')+'.sqlite');
    }
    if(this.#directory){
      let files;
      try{files=readdirSync(this.#directory,{withFileTypes:true})}catch(error){if(error.code!=='ENOENT')throw error}
      for(const file of files??[])if(file.isFile()&&/^[0-9a-f]{64}\.sqlite$/.test(file.name)&&!open.has(file.name)){
        const filename=join(this.#directory,file.name);
        const info=SQLiteIDBStore.inspect(filename);
        if(info && matches(info.identity))size+=SQLiteIDBStore.storedUsage(filename);
      }
    }
    return size;
  }
  bind({origin,partition='default'}) {
    if(this.#closed)throw new DOMException('Storage service closed','InvalidStateError');
    if(typeof origin!=='string'||origin==='null')throw new DOMException('Opaque origin cannot access IndexedDB','SecurityError');
    let parsed;
    try{parsed=new URL(origin);}catch{throw new DOMException('Invalid storage origin','SecurityError');}
    if(parsed.origin==='null'||parsed.origin!==origin)throw new DOMException('Expected a serialized effective origin','SecurityError');
    if(typeof partition!=='string')throw new TypeError('Storage partition must be a string');
    const owner=Symbol('IndexedDB client'),touched=new Set();let closed=false;
    const database=name=>{
      if(closed||this.#closed)throw new DOMException('Storage client closed','InvalidStateError');
      if(typeof name!=='string')throw new TypeError('Database name must be a string');
      // Encode DOMStrings losslessly (including lone surrogates), with array
      // framing so names and partition strings cannot alias by concatenation.
      const identity=Buffer.from(encodeIDBKey([partition,origin,name]));
      const key=identity.toString('hex');let coordinator=this.#databases.get(key);
      if(!coordinator){
        let filename=':memory:';
        if(this.#directory!==null){
          mkdirSync(this.#directory,{recursive:true,mode:0o700});
          filename=join(this.#directory,new Bun.CryptoHasher('sha256').update(identity).digest('hex')+'.sqlite');
        }
        coordinator=new IDBDatabaseCoordinator(new SQLiteIDBStore(filename,identity,null,this.#beforeCommit));
        this.#databases.set(key,coordinator);
      }
      touched.add(coordinator);return coordinator;
    };
    const enumerate=()=>{
      if(closed||this.#closed)throw new DOMException('Storage client closed','InvalidStateError');
      const found=new Map();
      const collect=(identity,version)=>{
        const parts=decodeIDBKey(identity);
        if(Array.isArray(parts)&&parts.length===3&&parts[0]===partition&&parts[1]===origin&&typeof parts[2]==='string'){
          if(Number(version)>0)found.set(parts[2],{name:parts[2],version:Number(version)});
          else found.delete(parts[2]);
        }
      };
      if(this.#directory!==null){
        let files;try{files=readdirSync(this.#directory,{withFileTypes:true});}catch(error){if(error.code!=='ENOENT')throw error;files=[];}
        for(const file of files){
          if(!file.isFile()||!/^([0-9a-f]{64})\.sqlite$/.test(file.name))continue;
          const info=SQLiteIDBStore.inspect(join(this.#directory,file.name));
          if(info&&new Bun.CryptoHasher('sha256').update(info.identity).digest('hex')+'.sqlite'===file.name)collect(info.identity,info.version);
        }
      }else{
        for(const [key,coordinator] of this.#databases)collect(Buffer.from(key,'hex'),coordinator.committedVersion);
      }
      return [...found.values()];
    };
    const client=Object.freeze({
      databases:()=>Promise.resolve(enumerate()),
      open:(name,{version,notify,blocked,upgrade,signal}={})=>database(name).open({version,notify,blocked,upgrade,signal,owner}),
      delete:(name,{blocked,signal}={})=>{
        const db=database(name),deletion=db.delete({blocked,signal,owner});
        if(!this.#bucketRemoved)return deletion;
        // Removing the whole bucket satisfies an already accepted database
        // deletion, including one blocked on a connection that removal closed.
        // A channel disconnect or ordinary shutdown must still abort.
        return deletion.catch(error=>{
          if(this.#closed&&this.#bucketRemoved()&&!signal?.aborted&&
            (error.name==='AbortError'||error.name==='InvalidStateError'))return db.committedVersion;
          throw error;
        });
      },
      close:()=>{
        if(closed)return;closed=true;
        for(const coordinator of touched)coordinator.disconnect(owner);
        touched.clear();this.#clients.delete(client);
      },
    });
    this.#clients.add(client);return client;
  }
  close(){
    if(this.#closed)return;this.#closed=true;
    for(const client of this.#clients)client.close();
    for(const coordinator of this.#databases.values())coordinator.close();
    this.#databases.clear();
  }
}
