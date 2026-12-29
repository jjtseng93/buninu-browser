import {referrerPolicy} from '../network/referrer-policy.js';

// A partition is an explicit browser capability. The controller alone
// chooses it and the creator URL. IDs from different renderers never share
// a namespace, even when they communicate with the same worker.
const partitions=new WeakMap();
const MAX_WORKERS=16, MAX_CONNECTIONS=1024, MAX_BYTES=64*1024*1024;
function validateRequest(creator,request) {
  if(!['http:','https:'].includes(creator.protocol) || !request ||
    typeof request.url!=='string' || typeof request.name!=='string' ||
    !['classic','module'].includes(request.type) ||
    !['omit','include','same-origin'].includes(request.credentials))return null;
  const url=new URL(request.url);
  if(!['https:','http:','blob:','data:'].includes(url.protocol) ||
    (url.protocol!=='data:' && url.origin!==creator.origin) || url.username || url.password)return null;
  let blob=null;
  if(url.protocol==='blob:'){
    if(!(request.blob?.bytes instanceof ArrayBuffer) || request.blob.bytes.byteLength>MAX_BYTES ||
      typeof request.blob.type!=='string')return null;
    blob={bytes:request.blob.bytes,type:request.blob.type};
  }
  const strings=values=>Array.isArray(values)?values.filter(v=>typeof v==='string'):[];
  const policies={
    contentPolicies:strings(request.policies?.contentPolicies),
    reportPolicies:strings(request.policies?.reportPolicies),
    inheritedUpgrade:request.policies?.inheritedUpgrade===true,
    embedder:['require-corp','credentialless'].includes(request.policies?.embedder)?request.policies.embedder:'',
  };
  let source=creator;
  if(typeof request.referrer==='string'){
    const candidate=new URL(request.referrer);
    if(candidate.origin===creator.origin)source=candidate;
  }
  return {
    // A shared worker runs in its own agent cluster. Neither its key nor its
    // access to shared memory can depend on which document connected first.
    key:JSON.stringify([creator.origin,url.href,request.name]),
    document:{url:url.protocol==='data:'?'data:,':creator.origin+'/',source:'<!doctype html>',
      inheritedReferrerSource:source.href,referrerPolicy:referrerPolicy(request.referrerPolicy)},
    options:{url:url.href,name:request.name,type:request.type,credentials:request.credentials,blob,policies},
  };
}

function validPacket({slot,bytes}) {
  return Number.isSafeInteger(slot) && (bytes===null || bytes instanceof ArrayBuffer && bytes.byteLength<=MAX_BYTES);
}

function createInstance(registry,config,spawn) {
  const {key,options}=config, clients=new Map();
  let next=1, ended=false, ready=false, backend;
  function finish(op) {
    if(ended)return;
    ended=true;
    registry.delete(key);
    for(const client of clients.values())client.end(op);
    clients.clear();
    backend?.close();
  }
  function fromWorker(message) {
    if(ended)return;
    // Static dependencies are fetched for the owner that initiated
    // startup. A later client must not receive that owner's CSP reports.
    if(message.op==='violation')return clients.get(1)?.send({op:'violation',message:message.message});
    if(message.op==='closed')return finish('detach');
    if(message.op==='failed')return finish('failed');
    if(message.op==='error'){
      for(const client of clients.values())client.send({op:'error',
        message:typeof message.message==='string'?message.message.slice(0,4096):'Worker error'});
    }
    if(message.op==='packet' && validPacket(message))
      clients.get(message.id)?.send({op:'packet',slot:message.slot,bytes:message.bytes});
  }
  function post(packet) {
    if(!ended && !backend.send(packet))finish('failed');
  }
  function attach(id,client) {
    post({op:'connect',id});
    for(const packet of client.pending)post(packet);
    client.pending=[];
    client.size=0;
  }
  const entry={
    type:options.type,credentials:options.credentials,
    join(client) {
      const id=next++;
      clients.set(id,client);
      client.detach=()=>{
        if(!clients.delete(id))return;
        if(!clients.size)finish('detach');
        else if(ready)post({op:'detach',id});
      };
      client.packet=({slot,bytes})=>{
        const packet={op:'packet',id,slot,bytes};
        if(ready)return post(packet);
        client.size+=bytes?.byteLength ?? 0;
        if(client.size>MAX_BYTES || client.pending.length>=4096){
          client.end('failed');client.detach();return;
        }
        client.pending.push(packet);
      };
      if(ready)attach(id,client);
    },
  };
  registry.set(key,entry);
  // Only retain the private sandbox, never a function bound to the first
  // owner. A second renderer can outlive both that document and its host.
  backend=spawn(fromWorker);
  backend.load(config.document).then(()=>{
    if(ended)return;
    post({op:'start',request:options});
    ready=true;
    for(const [id,client]of clients)attach(id,client);
  }).catch(()=>finish('failed'));
  return entry;
}

export function sharedWorkerOwner({partition,url,send,spawn}) {
  let registry=partitions.get(partition);
  if(!registry)partitions.set(partition,registry=new Map());
  const creator=new URL(url),owned=new Map();
  let disposed=false;
  return {
    handle(message){
      const {op,id}=message;
      if(disposed || !Number.isSafeInteger(id) || id<=0)return;
      const client=owned.get(id);
      if(op==='packet' && client && validPacket(message))return client.packet(message);
      if(op==='detach' && client){owned.delete(id);return client.detach()}
      if(op!=='connect' || client)return;
      const fail=()=>send({op:'failed',id});
      let config;
      try{config=validateRequest(creator,message.request)}catch{}
      if(!config || owned.size>=MAX_CONNECTIONS)return fail();
      let entry=registry.get(config.key);
      if(!entry){
        if(registry.size>=MAX_WORKERS)return fail();
        entry=createInstance(registry,config,spawn);
      }
      if(entry.type!==config.options.type || entry.credentials!==config.options.credentials)return fail();
      const connection={
        pending:[],size:0,
        send:packet=>send({...packet,id}),
        end(op){owned.delete(id);send({op,id})},
      };
      owned.set(id,connection);
      entry.join(connection);
    },
    dispose(){
      disposed=true;
      for(const client of owned.values())client.detach();
      owned.clear();
    },
  };
}
