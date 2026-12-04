import {storageOperations,authorizeIDBOperation} from './transaction-operations.js';
const aborted=()=>new DOMException('IndexedDB transaction aborted','AbortError');
const inactive=()=>new DOMException('IndexedDB transaction is no longer active','TransactionInactiveError');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const overlaps=(a,b)=>{for(const id of a)if(b.has(id))return true;return false;};

// Unlike private memory multiplexing, each reader keeps its own WAL snapshot.
// Writers alone use the primary. No writer COMMIT restarts a live read lease.
export class IDBPersistedTransactionQueue {
 #store;#readers;#entries=[];#writer=null;#closed=false;#scheduled=false;#turn=0;
 constructor(store,readers){this.#store=store;this.#readers=readers;}
 enqueue({mode='readonly',scope=[],owner=null,version}={}){
  if(this.#closed)throw new DOMException('The database connection is closed','InvalidStateError');
  if(!['readonly','readwrite','versionchange'].includes(mode))throw new TypeError('Invalid transaction mode');
  if(mode!=='versionchange'&&!scope.length)throw new DOMException('Transaction scope is empty','InvalidAccessError');
  // Production passes the trusted coordinator connection's exact version.
  // Direct host users without a frontend schema can request the current one.
  version??=String(this.#store.version);
  if(typeof version!=='string'||!/^\d+$/.test(version))throw new TypeError('Expected a database version string');
  const ready=deferred(),done=deferred();ready.promise.catch(()=>{});done.promise.catch(()=>{});
  const entry={mode,scope:new Set(scope),owner,version,ready,done,jobs:[],state:'pending',closing:false,lease:null};
  const handle=Object.freeze({
   get state(){return entry.state;},ready:ready.promise,done:done.promise,
   request:(operation,...args)=>{
    if(entry.closing||['finished','aborted'].includes(entry.state))return Promise.reject(inactive());
    if(!storageOperations.has(operation))return Promise.reject(new TypeError('Unknown storage operation'));
    const job=deferred();entry.jobs.push({...job,operation,args});this.#schedule();return job.promise;
   },
   commit:()=>{
    if(entry.closing||['finished','aborted'].includes(entry.state))return Promise.reject(inactive());
    entry.closing=true;const job=deferred();entry.jobs.push({...job,operation:'commit'});this.#schedule();return job.promise;
   },
   abort:reason=>this.#abort(entry,reason??aborted()),
  });
  this.#entries.push(entry);this.#schedule();return handle;
 }
 abortOwner(owner,reason=aborted()){for(const entry of [...this.#entries])if(entry.owner===owner)this.#abort(entry,reason);}
 close(){if(!this.#closed)this.#fatal(aborted());}
 #schedule(){if(this.#closed||this.#scheduled)return;this.#scheduled=true;queueMicrotask(()=>{this.#scheduled=false;this.#pump();});}
 #eligible(entry){
  if(entry.mode!=='readonly'&&this.#writer)return false;
  for(const earlier of this.#entries){
   if(earlier===entry)break;
   if(earlier.mode==='versionchange'||entry.mode==='versionchange')return false;
   if((earlier.mode!=='readonly'||entry.mode!=='readonly')&&overlaps(earlier.scope,entry.scope))return false;
  }
  return true;
 }
 #remove(entry){
  if(this.#entries.length===1&&this.#entries[0]===entry){this.#entries.length=0;this.#turn=0;return;}
  const index=this.#entries.indexOf(entry);if(index<0)return;
  this.#entries.splice(index,1);if(index<this.#turn)this.#turn--;
 }
 #reject(entry,reason){
  entry.state='aborted';entry.closing=true;entry.ready.reject(reason);entry.done.reject(reason);
  for(const job of entry.jobs.splice(0))job.reject(reason);this.#remove(entry);
 }
 #fatal(reason){
  if(this.#closed)return;this.#closed=true;
  for(const entry of [...this.#entries])this.#reject(entry,reason);this.#writer=null;
  try{this.#readers.close();}catch{}try{this.#store.close();}catch{}
 }
 #abort(entry,reason){
  if(['finished','aborted'].includes(entry.state))return;
  if(entry.state==='active'){
   if(entry.mode==='readonly'){
    try{entry.lease.abort();}catch(error){reason=error;}
   }else if(this.#writer===entry){
    try{this.#store.rollback();this.#writer=null;}catch(error){this.#fatal(error);return;}
   }
  }
  this.#reject(entry,reason);this.#schedule();
 }
 #start(entry){
  try{
   if(entry.mode==='readonly')entry.lease=this.#readers.acquire({scope:[...entry.scope],version:entry.version});
   else {this.#store.beginScopedWrite(entry.mode,entry.scope,entry.version);this.#writer=entry;}
  }catch(error){
   // Reader failure is confined to its independent handle. An uncertain
   // primary SQL transaction cannot be reused for subsequent writes.
   let uncertain=false;
   if(entry.mode!=='readonly'){try{uncertain=this.#store.mode!==null||this.#store.inTransaction;}catch{uncertain=true;}}
   if(uncertain)this.#fatal(error);else this.#reject(entry,error);
   return;
  }
  entry.state='active';entry.ready.resolve();
 }
 #commit(entry,job){
  try{
   if(entry.mode==='readonly')entry.lease.commit();
   else {this.#store.commit();this.#writer=null;}
  }catch(error){this.#abort(entry,error);job.reject(error);return;}
  entry.state='finished';this.#remove(entry);job.resolve();entry.done.resolve();
 }
 #run(entry,job){
  if(job.operation==='commit')this.#commit(entry,job);
  else{
   try{
    if(entry.mode==='readonly')job.resolve(entry.lease.request(job.operation,...job.args));
    else {authorizeIDBOperation(this.#store,entry,job.operation,job.args);job.resolve(this.#store[job.operation](...job.args));}
   }catch(error){
    job.reject(error);
    if(entry.mode==='readonly'){if(entry.lease.state==='aborted')this.#abort(entry,error);}
    else {let active=false;try{active=this.#store.inTransaction;}catch{}if(!active)this.#fatal(error);}
   }
  }
  if(this.#entries.length>1||entry.jobs.length||this.#entries.length&&entry.state!=='active')this.#schedule();
 }
 #pump(){
  if(this.#closed)return;
  if(this.#entries.length===1){
   const entry=this.#entries[0];if(entry.state==='pending')this.#start(entry);
   if(this.#closed||entry.state!=='active')return;
   const job=entry.jobs.shift();if(job)this.#run(entry,job);return;
  }
  for(let i=0;i<this.#entries.length;){
   const entry=this.#entries[i];if(entry.state==='pending'&&this.#eligible(entry))this.#start(entry);
   if(this.#closed)return;if(this.#entries[i]===entry)i++;
  }
  const count=this.#entries.length;
  for(let offset=0;offset<count;offset++){
   const index=(this.#turn+offset)%count,entry=this.#entries[index];
   if(entry.state!=='active'||!entry.jobs.length)continue;
   const job=entry.jobs.shift();this.#turn=(index+1)%count;this.#run(entry,job);return;
  }
 }
}
