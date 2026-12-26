import {threadRequests} from './thread-requests.js';
import {syncFileRequest} from '../file-system/sync-transport.js';
import {postThreadMessage,receiveThreadMessage} from './thread-messages.js';
import {discardPortTransfers} from './messaging.js';
import {createFetchBody} from './fetch-body.js';
import {createIDBRendererChannel} from '../indexeddb/renderer-channel.js';
import {socketRelay} from './thread-web-sockets.js';
import {handleThreadBlob} from './thread-blobs.js';
import {canvasKit} from './canvas-2d.js';
import {threadBroadcasts} from './broadcast-channel.js';
import {answerThread} from './thread-call.js';

const NativeWorker=globalThis.Worker,Channel=globalThis.MessageChannel;
const makeURL=URL.createObjectURL.bind(URL),NativeBlob=Blob;
const limit=16;
let launch,concurrency=1;
export const availableWorkerThreads=()=>concurrency;
export const useWorkerThread=()=>!!launch;

// The renderer owns the entire thread tree. A blocked parent cannot prevent
// its children from starting or prevent the document from terminating them.
// Native control ports are private. Author messages are always enveloped.
export function installWorkerThreads(load,loadFonts){
  let bundle,count=0;
  concurrency=Math.min(limit,globalThis.navigator.hardwareConcurrency||1);
  function spawn(init,port,fail,depth,services){
    let stopped=false,worker,unsubscribe;
    const children=new Map();
    const opaque=init.creatorOrigin==='null'||init.url.startsWith('data:');
    const origin=opaque?'null':init.creatorOrigin;
    const reply=value=>{if(!stopped)worker.postMessage(value)};
    const requests=threadRequests(services,origin,reply);
    const broadcasts=threadBroadcasts(origin);
    const blobs=services.createBlobScope(origin,init.url.startsWith('data:'));
    const sockets=socketRelay(services.webSockets,opaque,reply);
    function stop(){
      if(stopped)return;
      stopped=true;
      count--;
      for(const close of children.values())close();
      children.clear();
      requests.dispose();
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
        }else if(op==='ws-open'||op==='ws-send'||op==='ws-close'||op==='ws-resume')sockets.receive(data);
        else if(op==='blob')handleThreadBlob(blobs,data);
        else if(op==='console')services.consoleMessage(data.level,data.text);
        else if(op==='canvas')services.presentCanvas(id,data.frame);
        else if(op==='broadcast-open')broadcasts.open(data);
        else if(op==='broadcast-close')broadcasts.close(id);
        else if(op==='fonts'){
          loadFonts().then(fonts=>answerThread(data,()=>fonts),()=>answerThread(data,()=>null));
        }
        else if(op==='fatal')failed(data.message);
        else requests.receive(data);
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

export function createThreadWorker(options){
  const {scriptURL,name,type,credentials,creatorOrigin,userAgent,entryBlob,
    sendMessage,sendError,reportError,onTerminate,fetchScript,fetchTransport,createIDBScope}=options;
  const {port1:port,port2}=new Channel();
  let closed=false,stop;
  const state={
    post:packet=>closed?discardPortTransfers(packet.ports):postThreadMessage(port,packet),
    terminate(){
      if(closed)return;
      closed=true;
      stop?.();
      port.close();
      onTerminate(state);
    },
  };
  function error(message,filename=scriptURL.href){
    sendError({message,filename,report:()=>reportError(Error(message),filename)});
  }
  port.onmessage=({data})=>{
    if(closed)return;
    switch(data.op){
      case 'packet':sendMessage(receiveThreadMessage(data.value));break;
      case 'error':error(data.message,data.filename);break;
      case 'violation':options.sendViolation?.(data.fields);break;
      case 'close':state.terminate();break;
    }
  };
  stop=launch({url:scriptURL.href,creatorOrigin,creatorRequest:options.creatorRequest,name,type,credentials,userAgent,capacity:concurrency,
    webnnAllowed:options.webnnAllowed,
    blob:entryBlob?.kind==='blob'?entryBlob.blob:null},port2,message=>{
      if(!closed){state.terminate();error(message)}
    },{...options.threadServices,fetchScript,fetchTransport,syncTransport:options.syncTransport,createIDBScope,webSockets:options.webSockets,createBlobScope:options.createBlobScope});
  return state;
}

// Only the dedicated thread waits. The renderer services the usual
// origin-bound storage RPC and acknowledges the controller's transaction.
export function threadClient(port,send,beforeMessage){
  const pending=new Map();
  let next=0,runtime;
  const sendOwner=value=>port.postMessage(value);
  const storage=createIDBRendererChannel(message=>send({...message,op:'idb'}),request=>
    syncFileRequest(send,{...request,op:'idb'}));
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
    const policy=payload.request?.redirectPolicy;
    if(policy)payload.request={...payload.request,redirectPolicy:policy.redirects};
    pending.set(id,{result,done,stream,upload,policy});
    send({...payload,id});
    return promise;
  }
  function finish(id,error,timing){
    const item=pending.get(id);
    if(!item)return;
    pending.delete(id);
    if(error){item.stream?.error(error);item.result.reject(error)}
    else item.stream?.close();
    item.done.resolve(timing);
  }
  return {
    hooks:{
      createIDBScope:storage.createScope,
      pageFetch:(request,upload,kind)=>remote({op:'fetch',request,kind},upload),
      syncTransport:(request,signal)=>send({op:'sync-network',request,signal}),
      async fetchScript(url,_prepared,_module,{signal,lookupBlob,...request}){
        if(url.startsWith('blob:')){
          const entry=lookupBlob(url);
          if(entry?.kind!=='blob')throw TypeError('Unknown blob URL');
          return {url,source:await entry.blob.text(),contentType:entry.blob.type};
        }
        const job=remote({op:'script',url,request});
        signal?.addEventListener('abort',job.abort,{once:true});
        try{return await job}finally{signal?.removeEventListener('abort',job.abort)}
      },
      reportError:message=>sendOwner({op:'error',message:String(message)}),
    },
    events:{
      message(packet,transfer){postThreadMessage(port,packet,beforeMessage);if(transfer)transfer.claimed=true},
      violation:fields=>sendOwner({op:'violation',fields}),
      error:({message,filename})=>sendOwner({op:'error',message,filename}),
      // self.close() still allows outgoing messages until the current
      // task and its microtasks have finished.
      closed:()=>setTimeout(()=>sendOwner({op:'close'}),0),
    },
    receive(data){
      const {op,id,value}=data;
      if(op==='idb')return storage.handle(data);
      const item=pending.get(id);
      if(!item)return;
      if(op==='result'){item.result.resolve(value);finish(id)}
      if(op==='head')item.result.resolve({...value,body:item.stream.body});
      if(op==='chunk')item.stream.enqueue(value);
      if(op==='progress')item.upload?.(data.progress);
      if(op==='violation')item.policy?.onViolation(value);
      if(op==='end')finish(id,null,data.timing);
      if(op==='reject')finish(id,new TypeError(data.message));
    },
    attach(state){
      runtime=state;
      port.onmessage=({data})=>runtime.post(receiveThreadMessage(data.value,beforeMessage));
    },
  };
}
