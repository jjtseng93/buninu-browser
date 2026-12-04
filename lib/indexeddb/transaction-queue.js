import {storageOperations as operations,authorizeIDBOperation} from './transaction-operations.js';
import {IDBMemoryTransactionQueue} from './memory-transaction-queue.js';
import {IDBPersistedTransactionQueue} from './persisted-transaction-queue.js';

// One SQLite backing-store connection owns at most one SQL transaction.
// Supported persisted stores use independent WAL reader snapshots; private
// memory stores share immutable scopes. Unsupported backends retain FIFO.
// It does not implement renderer task activity or automatic commit: the page
// request/event layer must send commit/abort after its own lifecycle checks.
const abortError=()=>new DOMException('IndexedDB transaction aborted','AbortError');
const inactive=()=>new DOMException('IndexedDB transaction is no longer active','TransactionInactiveError');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

export class IDBTransactionQueue {
  #store;
  #scoped=null;
  #waiting=[];
  #active=null;
  #closed=false;
  #scheduled=false;
  constructor(store){
    this.#store=store;
    if(store.concurrentScopes===true)this.#scoped=new IDBMemoryTransactionQueue(store);
    else if(store.persistedReaderScopes===true){
      try{this.#scoped=new IDBPersistedTransactionQueue(store,store.createReaderPool());}
      catch(error){if(!(error instanceof DOMException)||error.name!=='NotSupportedError')throw error;}
    }
  }
  enqueue(options={}){
    if(this.#scoped)return this.#scoped.enqueue(options);
    const {mode='readonly',scope=[],owner=null}=options;
    if(this.#closed)throw new DOMException('The database connection is closed','InvalidStateError');
    if(!['readonly','readwrite','versionchange'].includes(mode))throw new TypeError('Invalid transaction mode');
    if(mode!=='versionchange'&&!scope.length)throw new DOMException('Transaction scope is empty','InvalidAccessError');
    const ready=deferred(),done=deferred();
    // The request channel may abort a queued transaction before subscribing.
    // Keep its ready promise handled internally without altering its result.
    ready.promise.catch(()=>{});done.promise.catch(()=>{});
    const entry={mode,scope:new Set(scope),owner,ready,done,jobs:[],state:'pending',closing:false};
    const handle=Object.freeze({
      get state(){return entry.state;},
      ready:ready.promise,
      done:done.promise,
      request:(operation,...args)=>{
        if(entry.closing||['finished','aborted'].includes(entry.state))return Promise.reject(inactive());
        if(!operations.has(operation))return Promise.reject(new TypeError('Unknown storage operation'));
        const job=deferred();entry.jobs.push({...job,operation,args});this.#schedule();return job.promise;
      },
      commit:()=>{
        if(entry.closing||['finished','aborted'].includes(entry.state))return Promise.reject(inactive());
        entry.closing=true;
        const job=deferred();entry.jobs.push({...job,operation:'commit'});this.#schedule();return job.promise;
      },
      abort:reason=>this.#abort(entry,reason??abortError()),
    });
    entry.handle=handle;this.#waiting.push(entry);this.#schedule();return handle;
  }
  abortOwner(owner,reason=abortError()){
    if(this.#scoped)return this.#scoped.abortOwner(owner,reason);
    for(const entry of [...this.#waiting,this.#active])if(entry?.owner===owner)this.#abort(entry,reason);
  }
  close(){
    if(this.#scoped)return this.#scoped.close();
    if(this.#closed)return;
    this.#closed=true;
    for(const entry of [...this.#waiting,this.#active])if(entry)this.#abort(entry,abortError());
    this.#store.close();
  }
  #schedule(){
    if(this.#scheduled||this.#closed)return;
    this.#scheduled=true;
    queueMicrotask(()=>{this.#scheduled=false;this.#pump();});
  }
  #abort(entry,reason){
    if(['finished','aborted'].includes(entry.state))return;
    if(this.#active===entry){
      try{this.#store.rollback();}catch(error){reason=error;}
      this.#active=null;
    }
    entry.state='aborted';entry.closing=true;entry.ready.reject(reason);entry.done.reject(reason);
    for(const job of entry.jobs.splice(0))job.reject(reason);
    const at=this.#waiting.indexOf(entry);if(at>=0)this.#waiting.splice(at,1);
    this.#schedule();
  }
  #pump(){
    if(this.#closed)return;
    if(!this.#active){
      const entry=this.#waiting.shift();if(!entry)return;
      try{
        if(entry.mode!=='versionchange'){
          const ids=new Set(this.#store.stores().map(store=>store.id));
          for(const id of entry.scope)if(!ids.has(id))throw new DOMException('Object store does not exist','NotFoundError');
        }
        this.#store.begin(entry.mode);this.#active=entry;entry.state='active';entry.ready.resolve();
      }catch(error){this.#abort(entry,error);return;}
    }
    const entry=this.#active,job=entry.jobs.shift();if(!job)return;
    if(job.operation==='commit'){
      try{
        this.#store.commit();entry.state='finished';this.#active=null;job.resolve();entry.done.resolve();
      }catch(error){this.#abort(entry,error);job.reject(error);}
    }else{
      try{authorizeIDBOperation(this.#store,entry,job.operation,job.args);job.resolve(this.#store[job.operation](...job.args));}
      catch(error){job.reject(error);}
    }
    this.#schedule();
  }
}
