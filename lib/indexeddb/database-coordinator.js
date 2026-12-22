import {IDBTransactionQueue} from './transaction-queue.js';
const abortError=()=>new DOMException('Database operation aborted','AbortError');

// Trusted host-side connection lifecycle for a single origin/database pair.
// Callbacks are transport adapters, not page functions. The upgrade adapter
// resolves after the renderer requests commit, including all request events.
export class IDBDatabaseCoordinator {
  #store;
  #committedVersion;
  #queue;
  #connections=new Set();
  #waiters=new Set();
  #tail=Promise.resolve();
  #closed=false;
  #operations=new Set();
  constructor(store){this.#committedVersion=Number(store.version);this.#store=store;this.#queue=new IDBTransactionQueue(store);}
  get committedVersion(){return this.#committedVersion;}
  get usage(){return this.#store.usage}
  #serial(operation){
    const result=this.#tail.then(()=>{
      if(this.#closed)throw new DOMException('Database coordinator closed','InvalidStateError');
      return operation();
    });
    this.#tail=result.catch(()=>{});return result;
  }
  #operation(owner,signal,callback){
    const controller=new AbortController(),record={owner,controller};
    const stop=()=>controller.abort(signal.reason??abortError());
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
    this.#operations.add(record);
    return this.#serial(()=>callback(controller.signal)).finally(()=>{
      this.#operations.delete(record);signal?.removeEventListener('abort',stop);
    });
  }
  #guard(promise,signal){
    if(signal.aborted)return Promise.reject(signal.reason??abortError());
    return new Promise((resolve,reject)=>{
      const cleanup=()=>signal.removeEventListener('abort',stop);
      const stop=()=>{cleanup();reject(signal.reason??abortError());};
      signal.addEventListener('abort',stop,{once:true});
      Promise.resolve(promise).then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
    });
  }
  #changed(){for(const resolve of this.#waiters)resolve();this.#waiters.clear();}
  #connection(owner,notify,version){
    const entry={owner,notify,version,storageVersion:String(version),pending:false,upgrading:false,transactions:new Set(),closed:new AbortController()};
    const release=()=>{
      if(entry.pending&&!entry.upgrading&&!entry.transactions.size){this.#connections.delete(entry);entry.closed.abort(abortError());this.#changed();}
    };
    const handle=Object.freeze({
      version:Number(version),
      schema:()=>{
        if(!this.#connections.has(entry))throw new DOMException('Database connection closed','InvalidStateError');
        return this.#store.schema();
      },
      transaction:(scope,mode='readonly')=>{
        if(entry.pending||entry.upgrading||!this.#connections.has(entry))throw new DOMException('Database connection is closing','InvalidStateError');
        if(!['readonly','readwrite'].includes(mode))throw new TypeError('Invalid transaction mode');
        const tx=this.#queue.enqueue({scope,mode,owner:entry,version:entry.storageVersion});entry.transactions.add(tx);
        tx.done.then(()=>{entry.transactions.delete(tx);release();},()=>{entry.transactions.delete(tx);release();});
        return tx;
      },
      close:()=>{entry.pending=true;release();},
    });
    entry.handle=handle;entry.release=release;this.#connections.add(entry);return entry;
  }
  async #waitForConnections(newVersion,blocked,signal){
    const oldVersion=Number(this.#store.version);
    await this.#guard(Promise.allSettled([...this.#connections].filter(entry=>!entry.pending).map(entry=>
      this.#guard(Promise.resolve().then(()=>entry.notify({type:'versionchange',oldVersion,newVersion})),entry.closed.signal))),signal);
    this.#check(signal);
    if(this.#connections.size)await this.#guard(blocked({oldVersion,newVersion}),signal);
    while(this.#connections.size){
      await new Promise((resolve,reject)=>{
        const cleanup=()=>{this.#waiters.delete(wake);signal?.removeEventListener('abort',stop);};
        const wake=()=>{cleanup();resolve();};
        const stop=()=>{cleanup();reject(signal.reason??abortError());};
        this.#waiters.add(wake);signal?.addEventListener('abort',stop,{once:true});
        if(signal?.aborted)stop();
      });
      this.#check(signal);
    }
  }
  #check(signal){if(this.#closed)throw abortError();if(signal?.aborted)throw signal.reason??abortError();}
  open({version,owner=null,notify=()=>{},blocked=()=>{},upgrade=()=>{},signal}={}){
    if(version!==undefined&&(!Number.isFinite(version)||version<1||version>=2**64||Math.trunc(version)!==version))return Promise.reject(new TypeError('Invalid database version'));
    return this.#operation(owner,signal,async signal=>{
      this.#check(signal);
      const old=BigInt(this.#store.version),next=version===undefined?(old||1n):BigInt(version);
      if(next<old)throw new DOMException('Requested version is older than the database','VersionError');
      if(next===old)return this.#connection(owner,notify,next).handle;
      await this.#waitForConnections(Number(next),blocked,signal);this.#check(signal);
      const tx=this.#queue.enqueue({mode:'versionchange',owner,version:String(old)});
      const stop=()=>tx.abort(signal.reason??abortError());signal?.addEventListener('abort',stop,{once:true});
      let entry;
      try{
        await tx.ready;this.#check(signal);await tx.request('setVersion',String(next));
        entry=this.#connection(owner,notify,next);
        // No ordinary transaction may start while this connection is upgrading.
        entry.upgrading=true;
        const upgradeTx=Object.freeze({ready:tx.ready,done:tx.done,request:tx.request,abort:tx.abort,get state(){return tx.state;}});
        await this.#guard(Promise.race([
          Promise.resolve().then(()=>upgrade({oldVersion:Number(old),newVersion:Number(next),transaction:upgradeTx,connection:entry.handle})),
          tx.done,
        ]),signal);
        this.#check(signal);
        await tx.commit();this.#committedVersion=Number(next);entry.upgrading=false;
        // Closing during upgradeneeded does not roll back a successful upgrade.
        // Complete the transaction, then fail the open instead of handing a
        // closed connection to its success handler (WPT close-in-upgradeneeded).
        if(entry.pending){entry.release();throw abortError();}
        return entry.handle;
      }catch(error){
        tx.abort(error);if(entry){entry.upgrading=false;this.#connections.delete(entry);entry.closed.abort(abortError());}this.#changed();throw error;
      }finally{signal?.removeEventListener('abort',stop);}
    });
  }
  delete({owner=null,blocked=()=>{},signal}={}){
    return this.#operation(owner,signal,async signal=>{
      this.#check(signal);const storedVersion=this.#store.version,oldVersion=Number(storedVersion);
      await this.#waitForConnections(null,blocked,signal);this.#check(signal);
      const tx=this.#queue.enqueue({mode:'versionchange',owner,version:storedVersion});
      try{
        await tx.ready;
        for(const store of this.#store.stores())await tx.request('deleteStore',store.id);
        await tx.request('setVersion','0');this.#check(signal);await tx.commit();this.#committedVersion=0;return oldVersion;
      }catch(error){tx.abort(error);throw error;}
    });
  }
  disconnect(owner){
    for(const entry of this.#operations)if(entry.owner===owner)entry.controller.abort(abortError());
    for(const entry of [...this.#connections])if(entry.owner===owner){
      this.#queue.abortOwner(entry);entry.handle.close();
    }
    this.#queue.abortOwner(owner);
  }
  close(){
    if(this.#closed)return;this.#closed=true;
    for(const entry of this.#operations)entry.controller.abort(abortError());
    this.#queue.close();
    for(const entry of this.#connections)entry.closed.abort(abortError());
    this.#connections.clear();this.#changed();
  }
}
