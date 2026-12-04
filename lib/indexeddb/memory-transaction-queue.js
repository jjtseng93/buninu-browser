import {storageOperations,authorizeIDBOperation} from './transaction-operations.js';
const aborted=()=>new DOMException('IndexedDB transaction aborted','AbortError');
const inactive=()=>new DOMException('IndexedDB transaction is no longer active','TransactionInactiveError');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const overlaps=(a,b)=>{for(const id of a)if(b.has(id))return true;return false;};

// ONLY for a trusted private :memory: backing store with this sole coordinator.
// Reader scopes stay immutable until completion, so they retain a consistent
// observable projection even when the physical SQL transaction is restarted
// for a disjoint writer. Persisted stores must use the conservative FIFO queue:
// an external connection could otherwise write during the SQL restart gap.
export class IDBMemoryTransactionQueue {
 #store;#entries=[];#writer=null;#sqlMode=null;#closed=false;#scheduled=false;#turn=0;#readers=0;
 constructor(store){this.#store=store;}
 enqueue({mode='readonly',scope=[],owner=null}={}){
  if(this.#closed)throw new DOMException('The database connection is closed','InvalidStateError');
  if(!['readonly','readwrite','versionchange'].includes(mode))throw new TypeError('Invalid transaction mode');
  if(mode!=='versionchange'&&!scope.length)throw new DOMException('Transaction scope is empty','InvalidAccessError');
  const ready=deferred(),done=deferred();ready.promise.catch(()=>{});done.promise.catch(()=>{});
  const entry={mode,scope:new Set(scope),owner,ready,done,jobs:[],state:'pending',closing:false};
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
 #schedule(){
  if(this.#closed||this.#scheduled)return;this.#scheduled=true;
  queueMicrotask(()=>{this.#scheduled=false;this.#pump();});
 }
 #eligible(entry){
  if(entry.mode!=='readonly'&&this.#writer)return false;
  for(const earlier of this.#entries){
   if(earlier===entry)break;
   if(earlier.mode==='versionchange'||entry.mode==='versionchange')return false;
   if((earlier.mode!=='readonly'||entry.mode!=='readonly')&&overlaps(earlier.scope,entry.scope))return false;
  }
  return true;
 }
 #begin(mode){this.#store.begin(mode);this.#sqlMode=mode;}
 #end(commit){this.#store[commit?'commit':'rollback']();this.#sqlMode=null;}
 #remove(entry){
  if(this.#entries.length===1&&this.#entries[0]===entry){this.#entries.length=0;this.#turn=0;return;}
  const index=this.#entries.indexOf(entry);if(index<0)return;
  this.#entries.splice(index,1);if(index<this.#turn)this.#turn--;
 }
 #reject(entry,reason){
  if(entry.state==='active'&&entry.mode==='readonly')this.#readers--;
  entry.state='aborted';entry.closing=true;entry.ready.reject(reason);entry.done.reject(reason);
  for(const job of entry.jobs.splice(0))job.reject(reason);this.#remove(entry);
 }
 #fatal(reason){
  if(this.#closed)return;this.#closed=true;
  for(const entry of [...this.#entries])this.#reject(entry,reason);
  this.#writer=null;this.#sqlMode=null;this.#readers=0;
  try{this.#store.close();}catch{}
 }
 #hasReaders(except=null){return this.#readers>(except?.state==='active'&&except.mode==='readonly'?1:0);}
 #restoreReaders(){
  if(this.#sqlMode===null&&this.#hasReaders()){
   try{this.#begin('readonly');}catch(error){this.#fatal(error);}
  }
 }
 #abort(entry,reason){
  if(['finished','aborted'].includes(entry.state))return;
  if(entry.state==='active'){
   try{
    if(this.#writer===entry){this.#end(false);this.#writer=null;}
    else if(!this.#writer&&!this.#hasReaders(entry))this.#end(false);
   }catch(error){this.#fatal(error);return;}
  }
  this.#reject(entry,reason);this.#restoreReaders();this.#schedule();
 }
 #start(entry){
  if(entry.mode!=='versionchange'){
   let ids;try{ids=new Set(this.#store.stores().map(store=>store.id));}catch(error){this.#fatal(error);return;}
   for(const id of entry.scope)if(!ids.has(id)){
    this.#reject(entry,new DOMException('Object store does not exist','NotFoundError'));return;
   }
  }
  try{
   if(entry.mode==='readonly'){if(this.#sqlMode===null)this.#begin('readonly');}
   else{
    if(this.#sqlMode==='readonly')this.#end(true);
    this.#begin(entry.mode);this.#writer=entry;
   }
  }catch(error){this.#fatal(error);return;}
  entry.state='active';if(entry.mode==='readonly')this.#readers++;entry.ready.resolve();
 }
 #complete(entry,job){if(entry.mode==='readonly')this.#readers--;entry.state='finished';this.#remove(entry);job.resolve();entry.done.resolve();}
 #commit(entry,job){
  try{
   if(this.#writer===entry){this.#end(true);this.#writer=null;}
   else if(!this.#writer&&!this.#hasReaders(entry))this.#end(true);
  }catch(error){this.#abort(entry,error);job.reject(error);return;}
  // A successful writer COMMIT is durable. Failure to restart a read after
  // this point must abort remaining readers, not relabel that writer aborted.
  this.#complete(entry,job);this.#restoreReaders();
 }
 #run(entry,job){
  if(job.operation==='commit')this.#commit(entry,job);
  else{
   try{authorizeIDBOperation(this.#store,entry,job.operation,job.args);job.resolve(this.#store[job.operation](...job.args));}
   catch(error){job.reject(error);if(this.#store.inTransaction===false)this.#fatal(error);}
  }
  // A singleton with no queued work can sleep until request()/commit()/abort()
  // schedules it. Never suppress the pump that unblocks waiting entries.
  if(this.#entries.length>1||entry.jobs.length||this.#entries.length&&entry.state!=='active')this.#schedule();
 }
 #pump(){
  if(this.#closed)return;
  // Ordinary sequential transactions need no conflict scan or round robin.
  if(this.#entries.length===1){
   const entry=this.#entries[0];
   if(entry.state==='pending')this.#start(entry);
   if(this.#closed||entry.state!=='active')return;
   const job=entry.jobs.shift();if(job)this.#run(entry,job);return;
  }
  for(let i=0;i<this.#entries.length;){
   const entry=this.#entries[i];
   if(entry.state==='pending'&&this.#eligible(entry))this.#start(entry);
   if(this.#closed)return;
   if(this.#entries[i]===entry)i++;
  }
  const count=this.#entries.length;if(!count)return;
  for(let offset=0;offset<count;offset++){
   const index=(this.#turn+offset)%count,entry=this.#entries[index];
   if(entry.state!=='active'||!entry.jobs.length)continue;
   const job=entry.jobs.shift();this.#turn=(index+1)%count;
   this.#run(entry,job);return;
  }
 }
}
