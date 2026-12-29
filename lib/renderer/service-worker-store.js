import {registrationCookies,workerCookies,stopCookieWatch} from './service-worker-cookies.js';
import {dispatchServiceFetch} from './service-worker-fetch.js';
import {embedderPolicy,responseContentPolicies} from '../header-policy.js';
import {trustworthyHttpUrl,responseReferrerPolicy} from '../network/referrer-policy.js';

// Volatile browser partitions own registrations and runtimes across document
// navigations. Neither origins nor worker IDs are trusted from renderer IPC.
const partitions=new WeakMap();
const maxWorkers=16, maxBytes=64*1024*1024;
const security=message=>new DOMException(message,'SecurityError');
const failure=message=>new TypeError(message);
const isPacket=({slot,bytes})=>Number.isSafeInteger(slot) &&
  (bytes===null || bytes instanceof ArrayBuffer && bytes.byteLength<=maxBytes);
const workerInfo=w=>w && {id:w.id,scriptURL:w.script,state:w.state};
function snapshot(r) {
  return {scope:r.scope,registrationId:r.id,updateViaCache:r.cache,installing:workerInfo(r.installing),
    waiting:workerInfo(r.waiting),active:workerInfo(r.active)};
}
function matching(store,url) {
  if(!store?.registrations.size || typeof url!=='string')return;
  let best;
  for(const r of store.registrations.values())
    if(url.startsWith(r.scope) && (!best || r.scope.length>best.scope.length))best=r;
  return best;
}

// Report the registered source and identifying URLs in the client's
// storage key. Never charge a second origin or the live JS heap.
export function registrationUsage(partition,origin) {
  let bytes=0;
  const store=partitions.get(partition);
  if(store)for(const record of store.registrations.values()){
    if(record.origin!==origin)continue;
    bytes+=Buffer.byteLength(record.scope);
    for(const worker of [record.active,record.waiting,record.installing]){
      if(worker)bytes+=Buffer.byteLength(worker.script)+Buffer.byteLength(worker.source);
    }
  }
  return bytes;
}

export function retainServiceWorkers(partition) {
  let store=partitions.get(partition);
  if(!store){
    store={references:0,next:1,registrations:new Map(),workers:new Map(),clients:new Map(),jobs:new Map(),queue:new Map()};
    partitions.set(partition,store);
  }
  store.references++;
  let released=false;
  return ()=>{
    if(released)return;
    released=true;
    if(--store.references)return;
    partitions.delete(partition);
    for(const job of store.jobs.values())job.abort();
    for(const r of store.registrations.values())stopCookieWatch(r);
    for(const worker of store.workers.values())worker.stop();
    store.registrations.clear();
  };
}

export function serviceNavigation(partition,url,kind,post,signal){
  const worker=matching(partitions.get(partition),url)?.active;
  if(!worker)return;
  return dispatchServiceFetch(worker,{url,method:post?'POST':'GET',
    body:post?.body,headers:post?[['content-type',post.contentType]]:[],
    mode:'navigate',destination:kind,credentials:'include',redirect:'manual'},signal,'',crypto.randomUUID());
}

export function serviceController(partition,url) {
  const record=matching(partitions.get(partition),url);
  return record?.active ? snapshot(record) : null;
}

function broadcast(store,r,extra={}) {
  for(const client of store.clients.values())
    if(client.origin===r.origin)client.send({op:'state',record:snapshot(r),...extra});
}

function setController(client,worker) {
  if(client.controller===worker)return;
  const old=client.controller;
  client.controller=worker;
  old?.control({event:'controlled',client:client.id,value:false});
  worker?.control({event:'controlled',client:client.id,value:true});
  client.send({op:'controller',worker:workerInfo(worker)});
  if(old)releaseController(old);
}

function releaseController(worker) {
  const {record:r,store}=worker;
  for(const client of store.clients.values())if(client.controller===worker)return;
  if(r.removed)worker.stop();
  else if(r.waiting)activate(r.waiting);
}

function activate(worker) {
  const {record:r,store}=worker;
  if(r.waiting!==worker || r.removed)return;
  const previous=r.active;
  if(previous && !worker.skipWaiting){
    for(const c of store.clients.values())if(c.controller===previous)return;
  }
  r.active=worker;
  r.waiting=null;
  worker.state='activating';
  if(previous){
    for(const client of store.clients.values())if(client.controller===previous)setController(client,worker);
    previous.stop();
  }
  broadcast(store,r);
  worker.control({event:'activate'});
}

function makeWorker(store,r,options,script,spawn,network,partition) {
  let resolve,reject;
  const loaded=new Promise((yes,no)=>{resolve=yes;reject=no});
  const id=store.next++;
  const worker={
    store,id,record:r,script:options.scriptURL,type:options.type,state:'parsed',loaded,
    attached:new Set(), skipWaiting:false,requests:new Map(),next:1,
    control(packet){return worker.backend.send({op:'service',packet})},
    attach(client){
      if(client.origin!==r.origin || worker.attached.has(client.id))return;
      worker.attached.add(client.id);
      worker.backend.send({op:'connect',id:client.id,client:{id:client.id,url:client.url,
        nested:client.nested,controlled:client.controller===worker}});
    },
    detach(client){
      if(worker.attached.delete(client.id))worker.backend.send({op:'detach',id:client.id});
    },
    stop(){
      if(!store.workers.delete(id))return;
      worker.state='redundant';
      reject(failure('Service worker startup failed'));
      for(const finish of worker.requests.values())finish({error:true});
      for(const field of ['installing','waiting','active'])if(r[field]===worker)r[field]=null;
      if(!r.active && !r.waiting && !r.installing && store.registrations.get(r.scope)===r){
        stopCookieWatch(r);
        store.registrations.delete(r.scope);
      }
      for(const client of store.clients.values()){
        if(client.controller===worker)setController(client,null);
        if(client.origin===r.origin)client.send({op:'retired',worker:workerInfo(worker)});
      }
      worker.backend.close();
    },
  };
  function receive(message){
    if(!store.workers.has(id))return;
    if(message.op==='failed' || message.op==='closed')return worker.stop();
    if(message.op==='packet' && isPacket(message) && worker.attached.has(message.id))
      return store.clients.get(message.id)?.send({op:'packet',worker:id,slot:message.slot,bytes:message.bytes});
    if(message.op!=='service' || !message.packet)return;
    const packet=message.packet;
    switch(packet.event){
      case 'cookies': {
        const reply={event:'cookie-result',id:packet.id};
        try{reply.result=workerCookies(worker,network,partition,packet);}
        catch(e){reply.error=e.name==='InvalidStateError'?e.name:'TypeError';}
        worker.control(reply);
        break;
      }
      case 'evaluated': return resolve();
      case 'skip': worker.skipWaiting=true;activate(worker);break;
      case 'claim':
        if(r.active!==worker || r.removed)break;
        for(const client of store.clients.values())if(matching(store,client.url)===r)setController(client,worker);
        break;
      case 'installed':
        if(r.installing!==worker)break;
        if(!packet.ok){worker.stop();broadcast(store,r);break}
        r.waiting?.stop();
        r.installing=null;r.waiting=worker;worker.state='installed';
        broadcast(store,r);
        activate(worker);
        break;
      case 'activated':
        if(r.active===worker&&worker.state==='activating'){
          worker.state='activated';
          broadcast(store,r);
          for(const request of worker.requests.values())request.activate();
        }
        break;
      case 'response': worker.requests.get(packet.id)?.(packet);break;
      case 'unregister':unregister(store,r);break;
    }
  }
  worker.backend=spawn(receive);
  store.workers.set(id,worker);
  // Keep the worker's immutable script URL as its network and storage
  // authority. No creator page or author HTML is loaded in this renderer.
  worker.backend.load({url:options.scriptURL,source:'<!doctype html>',referrerPolicy:script.policy}).then(()=>{
    if(!store.workers.has(id))return;
    if(!worker.backend.send({op:'start',request:{
      url:options.scriptURL,name:'',type:options.type,credentials:'same-origin',
      service:{scope:r.scope,updateViaCache:options.updateViaCache,...script},
    }}))worker.stop();
  }).catch(()=>worker.stop());
  return worker;
}

function unregister(store,r) {
  if(!r || store.registrations.get(r.scope)!==r)return false;
  store.registrations.delete(r.scope);
  r.removed=true;
  stopCookieWatch(r);
  r.installing?.stop();r.waiting?.stop();
  if(r.active)releaseController(r.active);
  broadcast(store,r,{removed:true});
  return true;
}

function checkURL(value,origin,registration=false) {
  if(typeof value!=='string')throw failure('Invalid service worker URL');
  const url=new URL(value);
  if(!trustworthyHttpUrl(url))throw failure('Service workers require secure HTTP(S)');
  if(url.origin!==origin)throw security('Cross-origin service worker URL');
  if(registration && (/%2f|%5c/i.test(url.pathname) || url.username || url.password))
    throw failure('Invalid service worker URL');
  url.hash='';
  return url;
}

async function register(client,options,update) {
  const {origin,store,network,spawn}=client;
  const scope=checkURL(options.scope,origin,true).href;
  const existing=store.registrations.get(scope);
  const current=existing && (existing.installing||existing.waiting||existing.active);
  if(update){
    if(!current)throw new DOMException('Registration is gone','InvalidStateError');
    options={scope,scriptURL:current.script,type:current.type,updateViaCache:existing.cache};
  }
  const scriptURL=checkURL(options.scriptURL,origin,true).href;
  const {type,updateViaCache}=options;
  if(!['module','classic'].includes(type)||!['imports','all','none'].includes(updateViaCache))
    throw failure('Invalid service worker options');
  if(!update && current && current.script===scriptURL && current.type===type && existing.cache===updateViaCache)
    return snapshot(existing);
  const job=new AbortController();
  store.jobs.set(scope,job);
  const timer=setTimeout(()=>job.abort(),45000);
  try{
    const response=await network.serviceWorkerScript(scriptURL,client.url,job.signal,client.storagePartition);
    const mime=response.contentType?.split(';')[0].trim().toLowerCase();
    if(!response.ok || response.redirected || !/^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(mime))
      throw failure('Failed to load service worker script');
    const allowed=response.headers.find(([k])=>k.toLowerCase()==='service-worker-allowed');
    const prefix=checkURL(new URL(allowed?allowed[1].trim():'./',scriptURL).href,origin);
    if(!new URL(scope).pathname.startsWith(prefix.pathname))throw security('Service worker scope exceeds the allowed path');
    if(job.signal.aborted || !store.references)throw failure('Registration cancelled');
    const source=new TextDecoder().decode(response.body);
    if(current && current.script===scriptURL && current.type===type && source===current.source){
      existing.cache=updateViaCache;
      return snapshot(existing);
    }
    if(store.workers.size>=maxWorkers)throw failure('Too many service workers');
    const record=store.registrations.get(scope)??{id:store.next++,origin,scope,installing:null,waiting:null,active:null};
    const worker=makeWorker(store,record,{scriptURL,type,updateViaCache},
      {source,policy:responseReferrerPolicy(response.headers),
        isolation:{embedder:embedderPolicy(new Headers(response.headers).get('cross-origin-embedder-policy'))},
        contentPolicies:responseContentPolicies(response.headers),reportPolicies:responseContentPolicies(response.headers,true)},spawn,network,client.storagePartition);
    worker.source=source;
    job.signal.addEventListener('abort',()=>worker.stop(),{once:true});
    await worker.loaded;
    if(job.signal.aborted || record.removed || !store.workers.has(worker.id)){
      worker.stop();
      throw failure('Registration cancelled');
    }
    record.installing?.stop();
    record.installing=worker;
    record.cache=updateViaCache;
    worker.state='installing';
    store.registrations.set(scope,record);
    for(const c of store.clients.values())worker.attach(c);
    // Resolve register() with the installing worker before queueing install.
    setTimeout(()=>{
      if(record.installing!==worker)return;
      broadcast(store,record,{updateFound:true});
      worker.control({event:'install'});
    },0);
    return snapshot(record);
  }finally{
    clearTimeout(timer);
    store.jobs.delete(scope);
  }
}

// Registrations and updates for one scope are serialized. A stalled install
// never blocks lookup of other registrations or jobs for a different scope.
async function request(client,method,options) {
  const {store,origin}=client;
  if(method==='list')return [...store.registrations.values()].filter(r=>r.origin===origin).map(snapshot);
  if(method==='get'){
    const r=matching(store,checkURL(options.url,origin).href);
    return r?snapshot(r):undefined;
  }
  if(method==='cookies'){
    const r=store.registrations.get(checkURL(options.scope,origin,true).href);
    return registrationCookies(r?.id===options.registrationId?r:null,client.network,client.storagePartition,options);
  }
  if(!['register','unregister','update'].includes(method))throw failure('Unknown registration operation');
  const scope=checkURL(options.scope,origin,true).href;
  const promise=(store.queue.get(scope)??Promise.resolve()).then(()=>{
    if(!store.references)throw failure('Browser closed');
    if(method==='unregister')return unregister(store,store.registrations.get(scope));
    return register(client,options,method==='update');
  });
  const tail=promise.catch(()=>{});
  store.queue.set(scope,tail);
  try{return await promise}finally{if(store.queue.get(scope)===tail)store.queue.delete(scope)}
}

export function createServiceWorkerClient({partition,storagePartition,url,href,nested,network,spawn,send}) {
  const store=partitions.get(partition);
  const document=new URL(url);
  if(!store || !trustworthyHttpUrl(document))throw security('Not a secure document');
  const {origin}=document;
  const target=checkURL(nested?href:url,origin);
  const record=matching(store,target.href);
  const id=store.next++;
  const client={id,url:target.href,nested,origin,network,spawn,send,store,storagePartition,controller:record?.active??null,
    fetch(request,signal,clientPartition){
      if(!client.controller||!store.clients.has(id)||clientPartition!==partition)return;
      return dispatchServiceFetch(client.controller,request,signal,String(id));
    },
    handle(message){
      if(message.op==='rpc'){
        const reply=result=>{
          if(store.clients.has(id))send({op:'result',id:message.id,...result});
        };
        request(client,message.method,message.options).then(result=>reply({result}),error=>{
          const name=['SecurityError','InvalidStateError'].includes(error.name)?error.name:'TypeError';
          reply({error:{name,message:name==='TypeError'?'Service worker operation failed':error.message}});
        });
      }else if(message.op==='packet' && isPacket(message)){
        const worker=store.workers.get(message.worker);
        if(worker?.record.origin===origin && worker.attached.has(id))
          worker.backend.send({op:'packet',id,slot:message.slot,bytes:message.bytes});
      }
    },
    dispose(){
      if(!store.clients.delete(id))return;
      for(const worker of store.workers.values())worker.detach(client);
      if(client.controller)releaseController(client.controller);
    },
  };
  store.clients.set(id,client);
  for(const worker of store.workers.values())if(worker.state!=='parsed')worker.attach(client);
  if(record?.active)send({op:'state',record:snapshot(record),initial:true});
  return client;
}
