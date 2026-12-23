import {syncFileRequest,finishFileOperation} from '../file-system/sync-transport.js';
import {createPortTransport} from './port-transport.js';
import {createFetchBody} from './fetch-body.js';
import {createIDBRendererChannel} from '../indexeddb/renderer-channel.js';
import {socketRelay} from './thread-web-sockets.js';
import {handleThreadBlob} from './thread-blobs.js';
import {canvasKit} from './canvas-2d.js';
import {threadBroadcasts} from './broadcast-channel.js';

const NativeWorker=globalThis.Worker,Channel=globalThis.MessageChannel;
const makeURL=URL.createObjectURL.bind(URL),NativeBlob=Blob;
const limit=16;
let launch,concurrency=1;
export const availableWorkerThreads=()=>concurrency;
export const useWorkerThread=()=>!!launch;

// The renderer owns the entire thread tree. A blocked parent cannot prevent
// its children from starting or prevent the document from terminating them.
// Native control ports are private. Author messages are always enveloped.
export function installWorkerThreads(load){
  let bundle,count=0;
  concurrency=Math.min(limit,globalThis.navigator.hardwareConcurrency||1);
  function spawn(init,port,fail,depth,services){
    let stopped=false,worker,unsubscribe;
    const children=new Map();
    const opaque=init.creatorOrigin==='null'||init.url.startsWith('data:');
    const broadcasts=threadBroadcasts(opaque?'null':init.creatorOrigin);
    const blobs=services.createBlobScope(opaque?'null':init.creatorOrigin,init.url.startsWith('data:'));
    const sockets=socketRelay(services.webSockets,opaque,value=>{if(!stopped)worker.postMessage(value)});
    function stop(){
      if(stopped)return;
      stopped=true;
      count--;
      for(const close of children.values())close();
      children.clear();
      sockets.dispose();
      blobs.dispose();
      broadcasts.dispose();
      unsubscribe?.();
      if(worker)worker.terminate();
      else port.close();
    }
    function failed(message){
      if(stopped)return;
      stop();
      fail(String(message));
    }
    count++;
    if(count>limit||depth>=8){
      queueMicrotask(()=>failed('Dedicated worker limit reached'));
      return stop;
    }
    bundle??=load().then(source=>makeURL(new NativeBlob([source],{type:'application/javascript'})));
    bundle.then(url=>{
      if(stopped)return;
      worker=new NativeWorker(url);
      worker.onerror=e=>failed(e.message||'Dedicated worker startup failed');
      worker.addEventListener('close',()=>failed('Dedicated worker exited'),{once:true});
      worker.onmessage=({data})=>{
        if(stopped)return;
        const {op,id}=data;
        if(op==='spawn'){
          const child=spawn(data.init,data.port,message=>{
            children.delete(id);
            if(!stopped)worker.postMessage({op:'failure',id,message});
          },depth+1,{...services,createBlobScope:blobs.fork});
          children.set(id,child);
        }else if(op==='stop'){
          children.get(id)?.();
          children.delete(id);
        }else if(op==='ws-open'||op==='ws-send'||op==='ws-close')sockets.receive(data);
        else if(op==='blob')handleThreadBlob(blobs,data);
        else if(op==='console')services.consoleMessage(data.level,data.text);
        else if(op==='canvas')services.presentCanvas(id,data.frame);
        else if(op==='broadcast-open')broadcasts.open(data);
        else if(op==='broadcast-close')broadcasts.close(id);
        else if(op==='fatal')failed(data.message);
      };
      const permissions=!opaque&&services.permissions;
      if(permissions){
        init.permissions=permissions.permissionSnapshot();
        unsubscribe=permissions.subscribePermissions(()=>{
          if(!stopped)worker.postMessage({op:'permissions',values:permissions.permissionSnapshot()});
        });
      }
      worker.postMessage({op:'init',init,port,graphics:canvasKit()?.wasmModule},[port]);
    }).catch(error=>failed(error.message));
    return stop;
  }
  launch=(init,port,fail,services)=>spawn(init,port,fail,0,services);
}

export function installChildThreads(send,capacity){
  concurrency=capacity;
  const failures=new Map();
  let serial=0;
  launch=(init,port,fail)=>{
    const id=++serial;
    failures.set(id,fail);
    send({op:'spawn',init,port,id},[port]);
    return ()=>{failures.delete(id);send({op:'stop',id})};
  };
  return ({id,message})=>failures.get(id)?.(message);
}

function messaging(send,side,receive){
  return createPortTransport((id,value)=>{
    try{send({op:'packet',id,value});return true}catch{return false}
  },side,receive);
}

export function createThreadWorker(options){
  const {scriptURL,name,type,credentials,creatorOrigin,userAgent,entryBlob,
    sendMessage,sendError,reportError,onTerminate,fetchScript,fetchTransport,createIDBScope}=options;
  const {port1:port,port2}=new Channel();
  let closed=false,stop,serial=0;
  const pending=new Map(),storage=new Map(),acks=new Map();
  const send=value=>{if(!closed)port.postMessage(value)};
  const messages=messaging(send,1,sendMessage);
  const state={
    post:packet=>messages.post(packet),
    terminate(){
      if(closed)return;
      closed=true;
      stop?.();
      messages.close();
      port.close();
      for(const abort of pending.values())abort();
      for(const scope of storage.values())scope.dispose();
      for(const promise of acks.values())promise.resolve();
      pending.clear();storage.clear();acks.clear();
      onTerminate(state);
    },
  };
  function error(message,filename=scriptURL.href){
    sendError({message,filename,report:()=>reportError(Error(message),filename)});
  }
  async function handleStorage(request){
    const {scope,kind,id}=request;
    if(kind==='dispose'){storage.get(scope)?.dispose();storage.delete(scope);return}
    if(kind==='event-ack'){
      const promise=acks.get(id);
      acks.delete(id);
      if(request.error)promise?.reject(Error('Worker storage event failed'));
      else promise?.resolve();
      return;
    }
    const reply={op:'idb',type:'idb',kind:'result',scope,id};
    try{
      if(request.origin!==options.origin||request.firstParty||!createIDBScope)
        throw new DOMException('Storage unavailable','SecurityError');
      let binding=storage.get(scope);
      if(!binding){
        binding=createIDBScope({origin:options.origin,opaque:request.opaque,storage:request.storage,bucket:request.bucket});
        storage.set(scope,binding);
        binding.setReceiver(event=>{
          const id=++serial,promise=Promise.withResolvers();
          acks.set(id,promise);
          send({op:'idb',type:'idb',kind:'event',id,scope,event});
          return promise.promise;
        });
      }
      const result=await binding.rpc(request.payload);
      if(request.signal)finishFileOperation(request.signal,null,result);
      else send({...reply,result});
    }catch(e){
      if(request.signal)finishFileOperation(request.signal,e.name);
      else send({...reply,error:{name:e.name,message:e.message}});
    }
  }
  async function request({op,id,url,request}){
    try{
      if(op==='script'){
        const ctl=new AbortController();
        pending.set(id,()=>ctl.abort());
        const value=await fetchScript(url,{...request,signal:ctl.signal,lookupBlob:()=>null});
        send({op:'result',id,value});
      }else{
        const job=fetchTransport(request,progress=>send({op:'progress',progress,id}));
        pending.set(id,()=>job.abort?.());
        const {body,...value}=await job;
        send({op:'head',id,value});
        if(body?.getReader){
          const reader=body.getReader();
          try{while(!closed){const part=await reader.read();if(part.done)break;send({op:'chunk',id,value:part.value})}}
          finally{reader.releaseLock()}
        }else if(body)send({op:'chunk',id,value:body});
        send({op:'end',id});
      }
    }catch(e){send({op:'reject',message:String(e.message),id})}
    finally{pending.delete(id)}
  }
  port.onmessage=({data})=>{
    if(closed)return;
    switch(data.op){
      case 'packet':messages.receive(data.id,data.value);break;
      case 'error':error(data.message,data.filename);break;
      case 'close':state.terminate();break;
      case 'abort':pending.get(data.id)?.();break;
      case 'fetch':case 'script':void request(data);break;
      case 'idb':void handleStorage(data);break;
    }
  };
  stop=launch({url:scriptURL.href,creatorOrigin,name,type,credentials,userAgent,capacity:concurrency,
    blob:entryBlob?.kind==='blob'?entryBlob.blob:null},port2,message=>{
      if(!closed){state.terminate();error(message)}
    },{...options.threadServices,webSockets:options.webSockets,createBlobScope:options.createBlobScope});
  return state;
}

// Only the dedicated thread waits. The renderer services the usual
// origin-bound storage RPC and acknowledges the controller's transaction.
export function threadClient(port,beforeMessage){
  const pending=new Map();
  let next=0,runtime;
  const send=value=>{
    if(value.op==='packet')beforeMessage?.();
    port.postMessage(value);
  };
  const storage=createIDBRendererChannel(message=>send({...message,op:'idb'}),request=>
    syncFileRequest(send,{...request,op:'idb'}));
  const messages=messaging(send,-1,packet=>runtime.post(packet));
  function remote(payload,upload){
    const id=++next,result=Promise.withResolvers(),done=Promise.withResolvers();
    const promise=result.promise;
    promise.finished=done.promise;
    promise.abort=()=>{
      if(!pending.has(id))return;
      send({op:'abort',id});
      finish(id,new DOMException('Aborted','AbortError'));
    };
    const stream=payload.op==='fetch'?createFetchBody(()=>promise.abort()):null;
    pending.set(id,{result,done,stream,upload});
    send({...payload,id});
    return promise;
  }
  function finish(id,error){
    const item=pending.get(id);
    if(!item)return;
    pending.delete(id);
    if(error){item.stream?.error(error);item.result.reject(error)}
    else item.stream?.close();
    item.done.resolve();
  }
  return {
    hooks:{
      createIDBScope:storage.createScope,
      pageFetch:(request,upload)=>remote({op:'fetch',request},upload),
      async fetchScript(url,_prepared,_module,{signal,lookupBlob,...request}){
        if(url.startsWith('blob:')){
          const entry=lookupBlob(url);
          if(entry?.kind!=='blob')throw TypeError('Unknown blob URL');
          return {url,source:await entry.blob.text()};
        }
        const job=remote({op:'script',url,request});
        signal?.addEventListener('abort',job.abort,{once:true});
        try{return await job}finally{signal?.removeEventListener('abort',job.abort)}
      },
      reportError:message=>send({op:'error',message:String(message)}),
    },
    events:{
      message(packet,transfer){messages.post(packet);if(transfer)transfer.claimed=true},
      error:({message,filename})=>send({op:'error',message,filename}),
      // self.close() still allows outgoing messages until the current
      // task and its microtasks have finished.
      closed:()=>setTimeout(()=>send({op:'close'}),0),
    },
    attach(state){
      runtime=state;
      port.onmessage=({data})=>{
        const {op,id,value}=data;
        if(op==='packet')return messages.receive(id,value);
        if(op==='idb')return storage.handle(data);
        const item=pending.get(id);
        if(!item)return;
        if(op==='result'){item.result.resolve(value);finish(id)}
        if(op==='head')item.result.resolve({...value,body:item.stream.body});
        if(op==='chunk')item.stream.enqueue(value);
        if(op==='progress')item.upload?.(data.progress);
        if(op==='end')finish(id);
        if(op==='reject')finish(id,new TypeError(data.message));
      };
    },
  };
}
