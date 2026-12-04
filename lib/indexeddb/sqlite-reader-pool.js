// Host-only lifecycle. Each active lease owns a distinct SQL read snapshot.
// Only idle connections are capped; capping active leases can deadlock readers
// whose request handlers wait for one another before allowing completion.
export function supportsSafeWAL(version) {
 const match=/^(\d+)\.(\d+)\.(\d+)$/.exec(version);
 if(!match)return false;
 const [major,minor,patch]=match.slice(1).map(Number);
 return major>3||major===3&&(minor>51||minor===51&&patch>=3||minor===50&&patch>=7||minor===44&&patch>=6);
}
const inactive=()=>new DOMException('IndexedDB read lease is no longer active','TransactionInactiveError');
export class SQLiteIDBReaderPool {
 #open;#maxIdle;#idle=[];#active=new Set();#closed=false;#opened=0;#info;
 constructor({open,maxIdle=2,info={}}) {
  if(typeof open!=='function'||!Number.isSafeInteger(maxIdle)||maxIdle<0)throw new TypeError('Invalid reader pool configuration');
  this.#open=open;this.#maxIdle=maxIdle;this.#info=Object.freeze({...info});
 }
 get info(){return this.#info;}
 get stats(){return Object.freeze({active:this.#active.size,idle:this.#idle.length,opened:this.#opened,closed:this.#closed});}
 acquire({scope,version}={}) {
  if(this.#closed)throw new DOMException('IndexedDB reader pool is closed','InvalidStateError');
  if(!Array.isArray(scope)||!scope.length)throw new TypeError('Invalid readonly transaction scope');
  for(const id of scope)if(!Number.isSafeInteger(id)||id<1)throw new TypeError('Invalid readonly transaction scope');
  if(typeof version!=='string'||!/^\d+$/.test(version))throw new TypeError('Expected a database version string');
  const record={reader:null,scope:new Set(scope),state:'active'};
  try{
   record.reader=this.#idle.pop();
   if(!record.reader){record.reader=this.#open();this.#opened++;}
   if(record.reader.inTransaction)throw new Error('Reader connection still has an active transaction');
   record.reader.begin(record.scope,version);
   if(!record.reader.inTransaction)throw new Error('Reader did not establish a SQL snapshot');
  }catch(error){try{record.reader?.close();}catch{}throw error;}
  this.#active.add(record);
  return Object.freeze({
   get state(){return record.state;},
   request:(operation,...args)=>{
    if(record.state!=='active')throw inactive();
    try{return record.reader.request(operation,args,record.scope);}
    catch(error){
     if(!record.reader.inTransaction){try{this.#finish(record,false,true);}catch{}}
     throw error;
    }
   },
   commit:()=>{if(record.state!=='active')throw inactive();this.#finish(record,true);},
   abort:()=>{if(record.state==='active')this.#finish(record,false);},
  });
 }
 #finish(record,commit,discard=false) {
  this.#active.delete(record);record.state=commit?'finished':'aborted';
  let failed=false,failure;
  try{
   if(record.reader.inTransaction)record.reader[commit?'commit':'rollback']();
   else if(commit)throw new Error('Reader snapshot ended before commit');
   if(record.reader.inTransaction)throw new Error('Reader SQL transaction did not end');
  }catch(error){failed=true;failure=error;record.state='aborted';}
  if(failed||discard||this.#closed||this.#idle.length>=this.#maxIdle){
   try{record.reader.close();}catch(error){if(!failed){failed=true;failure=error;}}
  }else this.#idle.push(record.reader);
  record.reader=null;
  if(failed)throw failure;
 }
 close() {
  if(this.#closed)return;this.#closed=true;
  let failed=false,failure;
  const attempt=callback=>{try{callback();}catch(error){if(!failed){failed=true;failure=error;}}};
  for(const record of [...this.#active])attempt(()=>this.#finish(record,false,true));
  for(const reader of this.#idle.splice(0))attempt(()=>reader.close());
  if(failed)throw failure;
 }
}
