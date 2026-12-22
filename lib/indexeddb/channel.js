// Structured-clone IPC only. The host creates this channel with its trusted
// document origin; no renderer payload can select another origin or partition.
import {IDBHostEndpoint} from './host-endpoint.js';
import {wireError} from './wire-format.js';
const abort=()=>new DOMException('IndexedDB channel closed','AbortError');
export class IDBHostChannel {
 #createCacheEndpoint;#createLockEndpoint;#scopeKinds=new Map();#service;#origin;#partition;#send;#closed=false;#scopes=new Map();#events=new Map();#next=0;
 #buckets;#createCertificateEndpoint;#serviceWorkerUsage;#mayPersist;#historyEviction;
 constructor({service,origin,partition='default',send,createCacheEndpoint=null,createLockEndpoint=null,buckets,createCertificateEndpoint,serviceWorkerUsage=null,mayPersist=null,historyEviction=null}){
  this.#historyEviction=historyEviction;
  this.#mayPersist=mayPersist;
  this.#serviceWorkerUsage=serviceWorkerUsage;
  this.#createCertificateEndpoint=createCertificateEndpoint;
  this.#createLockEndpoint=createLockEndpoint;this.#createCacheEndpoint=createCacheEndpoint;
  this.#service=service;this.#origin=origin;this.#partition=partition;this.#send=send;this.#buckets=buckets;
 }
 #drop(scope){
  const endpoint=this.#scopes.get(scope);this.#scopes.delete(scope);this.#scopeKinds.delete(scope);endpoint?.close();
  for(const [id,event] of this.#events)if(event.scope===scope){this.#events.delete(id);event.reject(abort());}
 }
 // A synchronous request can only use an already bound OPFS lease.
 // It cannot create a scope or choose an origin, bucket or partition.
 syncFile(scope,payload){
  const kind=this.#scopeKinds.get(scope);
  if(this.#closed||!(kind==='files'||kind?.startsWith('files:'))||
    !['flush','discard','readRange','writeRange','size','truncate'].includes(payload?.op))
    throw new DOMException('Invalid file operation','InvalidStateError');
  return this.#scopes.get(scope).handle(payload);
 }
 async handle(message){
  if(this.#closed||message?.type!=='idb')return false;
  const {scope,id}=message;
  if(typeof scope!=='string'||scope.length>128)return true;
  if(message.kind==='event-ack'){
   const event=this.#events.get(id);
   if(event?.scope===scope){this.#events.delete(id);message.error?event.reject(abort()):event.resolve();}return true;
  }
  if(message.kind==='dispose'){this.#drop(scope);return true;}
  if(message.kind!=='request'||!Number.isSafeInteger(id)||id<1)return true;
  try{
   if(this.#origin==='null'||message.opaque||message.origin!==this.#origin)throw new DOMException('Opaque origin','SecurityError');
   const storage=message.storage??'idb';
   if (!['idb','cache','locks','buckets','certificate','files'].includes(storage)) throw new TypeError('Unknown storage namespace');
   const {bucket}=message;
   if(bucket!==undefined && (!['idb','cache','files'].includes(storage)||typeof bucket!=='string'||bucket.length!==36))
     throw new TypeError('Invalid storage bucket');
   const kind=bucket===undefined?storage:storage+':'+bucket;
   let endpoint=this.#scopes.get(scope);
   if (endpoint && this.#scopeKinds.get(scope)!==kind) throw new TypeError('Storage scope changed');
   if(!endpoint){
    const emit=event=>new Promise((resolve,reject)=>{
     if(this.#closed){reject(abort());return;}
     const eventId=++this.#next;this.#events.set(eventId,{scope,resolve,reject});
     this.#send({type:'idb',kind:'event',scope,id:eventId,event});
    });
    if(storage==='buckets' || storage==='files' || bucket!==undefined){
     if(!this.#buckets)throw new DOMException('Storage buckets unavailable','SecurityError');
     // Retiring a renderer normally drains its channels asynchronously.
     // A lock takeover must release this channel's leases before returning.
     const eviction=storage==='files'&&this.#historyEviction?()=>{
      const evict=this.#historyEviction();
      if(evict)return ()=>{this.close();evict()};
     }:null;
     endpoint=this.#buckets().bind(this.#origin,this.#partition,storage,bucket,emit,this.#mayPersist,eviction);
    } else if (storage==='certificate') {
     if(!this.#createCertificateEndpoint)throw new DOMException('Certificate generation unavailable','UnknownError');
     endpoint=this.#createCertificateEndpoint(this.#partition);
    } else if (storage==='cache') {
     if (!this.#createCacheEndpoint) throw new DOMException('CacheStorage unavailable','UnknownError');
     endpoint=this.#createCacheEndpoint();
    } else if (storage==='locks') {
     if (!this.#createLockEndpoint) throw new DOMException('Web Locks unavailable','UnknownError');
     endpoint=this.#createLockEndpoint(emit);
    } else {
    const client=this.#service.bind({origin:this.#origin,partition:this.#partition});
    endpoint=new IDBHostEndpoint(client,emit);
    }
    this.#scopes.set(scope,endpoint);this.#scopeKinds.set(scope,kind);
   }
   const result=await endpoint.handle(message.payload);
   if(storage==='buckets'&&message.payload.action==='originEstimate'){
    const usage=this.#serviceWorkerUsage?.();
    if(usage>0){
     result.usageDetails.serviceWorkerRegistrations=usage;
     result.usage+=usage;
    }
   }
   if(!this.#closed&&this.#scopes.get(scope)===endpoint)this.#send({type:'idb',kind:'result',scope,id,result});
  }catch(error){if(!this.#closed)this.#send({type:'idb',kind:'result',scope,id,error:wireError(error)});}
  return true;
 }
 close(){if(this.#closed)return;this.#closed=true;for(const scope of this.#scopes.keys())this.#drop(scope);}
}
