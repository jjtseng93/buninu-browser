import {useWorkerThread,createThreadWorker} from './dedicated-thread.js';
import {createWorkerRuntime} from "./worker-runtime.js";
import {discardPortTransfers} from './messaging.js';
const hostSetTimeout=globalThis.setTimeout,hostPerformance=globalThis.performance;
/**
 * Workers (HTML §10.2) for a document or worker realm. A worker's script
 * runs in a compartment of its own with a worker global scope; messages in
 * both directions are structured clones delivered as tasks.
 *
 * Cross-origin isolated documents run dedicated workers on separate threads
 * for blocking shared memory operations. Other workers use cooperative tasks.
 *
 * Literal imports can be fetched as abortable startup work. Computed
 * importScripts() URLs use the renderer's synchronous controller channel.
 */
export function createWorkers({
  realm, eventTargets, ErrorEvent, documentUrl, documentBaseUrl = documentUrl,
  parseURL=value=>new URL(value,documentBaseUrl()), fetchScript:requestScript, recordResource, initiatorUrl=documentUrl, runTask, reportError, DOMException, globals, constructorHelper, pagePorts, createPerformance, createNavigator, createIDBScope, documentOrigin=()=>new URL(documentUrl()).origin, checkpoint=()=>{}, pageFetch, syncTransport, webSockets, createBlobScope,
  sharedChannel, sharedRequest, lookupBlob,isolated=false,isolation,userAgent,threadServices,requestDefaults,createCanvases,webnnAllowed,contentPolicy,trustedTypes,
}) {
  const live = new Set();
  const connections=new Set();
  const policies=()=>({...contentPolicy?.snapshot(),embedder:isolation?.embedder});
  let disposed = false;

  // A CSP failure is a failed script fetch. Leave a usable object and
  // deliver its error in a later task without starting a worker or broker.
  function blocked(worker,shared) {
    let canceled=false;
    if(shared){
      const {port1,port2}=new pagePorts.MessageChannel();
      port2.close();
      sharedPorts.set(worker,port1);
    }else{
      states.set(worker,{runtime:{
        post(packet){discardPortTransfers(packet.ports)},
        terminate(){canceled=true},
      }});
    }
    hostSetTimeout(()=>{
      if(!disposed&&!canceled)runTask(()=>eventTargets.dispatchTaskEvent(worker,new ErrorEvent('error',{cancelable:true})));
    },0);
    return worker;
  }

  function Worker(scriptURL, options = undefined) {
    if (!new.target||!arguments.length) throw typeError("Worker requires new and a script URL");
    const value=trustedTypes?trustedTypes.convert('TrustedScriptURL',scriptURL,'Worker constructor'):String(scriptURL);
    let url;
    try {
      url = parseURL(value);
    } catch {
      throw new DOMException(`Failed to construct 'Worker': invalid URL '${value}'`, "SyntaxError");
    }
    // about:blank/srcdoc inherit their environment's origin; their URL alone
    // serializes to null. Sandboxed opaque documents keep the trusted null.
    const policy=contentPolicy?.fetchPolicy(url,'worker');
    const pageOrigin = documentOrigin();
    if (!["blob:", "data:"].includes(url.protocol) && url.origin !== pageOrigin) {
      throw new DOMException(`Script at '${url.href}' cannot be accessed from origin '${pageOrigin}'`, "SecurityError");
    }
    const type = options?.type === undefined ? "classic" : String(options.type);
    if (type !== "classic" && type !== "module") throw new TypeError("Invalid Worker type");
    const credentials = options?.credentials ?? "same-origin";
    const name = options?.name === undefined ? "" : String(options.name);
    if (disposed) throw new DOMException("The owner has closed", "InvalidStateError");

    const worker = Reflect.construct(eventTargets.EventTarget,[],new.target);
    if(policy===false)return blocked(worker,false);
    const threaded=isolated&&useWorkerThread();
    const start=threaded?createThreadWorker:createWorkerRuntime;
    // The worker's entry script and static module graph use the outside
    // settings object. Only their immediate creator should record them.
    const creator=initiatorUrl();
    async function fetchScript(target,request){
      if(!request?.workerEntry||request.timedByOwner||!recordResource)return requestScript(target,request);
      const started=hostPerformance.now();
      const result=await requestScript(target,{...request,timedByOwner:true});
      if(!disposed&&result?.resourceTiming)
        recordResource({name:target,kind:'worker',initiatorUrl:creator,started,...result.resourceTiming});
      return result;
    }
    function fetchTransport(request,upload,kind) {
      if(!recordResource||kind!=='worker-entry'&&kind!=='worker')return pageFetch(request,upload,kind);
      const started=hostPerformance.now(),job=pageFetch(request,upload);
      const entry=kind==='worker-entry';
      job.finished?.then(timing=>{
        if(!disposed&&timing)recordResource({name:request.url,kind:entry?'worker':'script',
          initiatorUrl:entry?creator:url.href,started,...timing});
      },()=>{});
      return job;
    }
    const runtime = start({
      entryBlob:threaded&&url.protocol==='blob:'?lookupBlob?.(url.href):null,userAgent,threadServices,
      creatorRequest:{...requestDefaults?.(),policies:policies()},
      sendViolation:contentPolicy?.workerViolation,
      webnnAllowed:webnnAllowed?.(),
      scriptURL:url, creatorOrigin:pageOrigin, type, credentials, name, isolated,createChildWorkers:createWorkers,
      origin:url.protocol==='data:'?'null':pageOrigin, engineWindow:realm.window,
      fetchScript, reportError, DOMException, globals, constructorHelper,
      createPerformance, createNavigator, createIDBScope, createCanvases, checkpoint, fetchTransport,syncTransport,webSockets,
      createBlobScope,
      sendMessage(packet,transfer) {
        runTask(() => {
          const {data,ports,failed}=pagePorts.receive(packet);
          const adopted=ports.map(pagePorts.adopt);
          // Claim this delivery before author code may transfer them again.
          if(transfer)transfer.claimed=true;
          eventTargets.dispatchTaskEvent(worker,realm.messageEvent(failed?"messageerror":"message", {
            data:realm.exposeClonedData?.(data)??data,ports:adopted,
          }));
        });
      },
      sendError({message,filename,report}) {
        runTask(() => {
          const event=new ErrorEvent('error',{message,filename,lineno:0,colno:0,error:null,cancelable:true});
          if(eventTargets.dispatchTaskEvent(worker,event))report();
        });
      },
      onTerminate:runtime=>live.delete(runtime),onRetain:runtime=>live.add(runtime),
    });
    live.add(runtime);
    states.set(worker,{runtime});
    return worker;
  }

  const states = new WeakMap();
  const stateOf = (worker) => {
    const state = states.get(worker);
    if (!state) throw new TypeError("Illegal invocation");
    return state;
  };
  Worker.prototype = {
    constructor: Worker,
    postMessage(message, transfer = undefined) {
      const state = stateOf(this);
      state.runtime.post(pagePorts.packMessage(message,transfer));
    },
    terminate() {
      stateOf(this).runtime.terminate();
    },
  };
  Object.setPrototypeOf(Worker.prototype,eventTargets.EventTarget.prototype);
  Object.setPrototypeOf(Worker,eventTargets.EventTarget);
  for (const type of ["message", "messageerror", "error"]) {
    eventTargets.defineHandler(Worker.prototype,type,stateOf);
  }

  const sharedPorts=new WeakMap();
  const typeError=message=>new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  function sharedPort(worker) {
    const port=sharedPorts.get(worker);
    if(!port)throw typeError('Illegal invocation');
    return port;
  }
  function SharedWorker(scriptURL, options=undefined) {
    if(!new.target || !arguments.length)throw typeError('SharedWorker requires new and a script URL');
    const value=trustedTypes?trustedTypes.convert('TrustedScriptURL',scriptURL,'SharedWorker constructor'):String(scriptURL);
    const dict=options!=null && (typeof options==='object' || typeof options==='function') ? options : {name:options};
    const credentials=String(dict.credentials ?? 'same-origin');
    const name=String(dict.name ?? '');
    const type=String(dict.type ?? 'classic');
    if(!['classic','module'].includes(type) || !['same-origin','include','omit'].includes(credentials))
      throw typeError('Invalid SharedWorker options');
    let url;
    try{url=parseURL(value)}
    catch{throw new DOMException('Invalid SharedWorker URL','SyntaxError')}
    const origin=documentOrigin();
    // Opaque creators cannot obtain a storage key. For a parsed URL the
    // host applies fetch restrictions and reports failure asynchronously.
    if(origin==='null')throw new DOMException('SharedWorker requires a storage key','SecurityError');
    if(disposed)throw new DOMException('The owner has closed','InvalidStateError');
    const worker=Reflect.construct(eventTargets.EventTarget,[],new.target);
    if(contentPolicy?.fetchPolicy(url,'sharedworker')===false)return blocked(worker,true);
    const request={url:url.href,name,type,credentials,policies:policies(),...sharedRequest()};
    const blob=url.protocol==='blob:'?lookupBlob(url.href)?.blob:null;
    const connection=sharedChannel.connect(request,blob,message=>{
      if(disposed)return;
      runTask(()=>eventTargets.dispatchTaskEvent(worker,new ErrorEvent('error',{
        message,filename:url.href,cancelable:true,error:null,
      })));
    },contentPolicy?.workerViolation);
    connections.add(connection);
    sharedPorts.set(worker,pagePorts.adopt(connection.endpoint));
    return worker;
  }
  Object.setPrototypeOf(SharedWorker,eventTargets.EventTarget);
  Object.setPrototypeOf(SharedWorker.prototype,eventTargets.EventTarget.prototype);
  Object.defineProperty(SharedWorker,'prototype',{writable:false});
  Object.defineProperties(SharedWorker.prototype,{
    port:{enumerable:true,configurable:true,get(){return sharedPort(this)}},
    [Symbol.toStringTag]:{value:'SharedWorker',configurable:true},
  });
  eventTargets.defineHandler(SharedWorker.prototype,'error',sharedPort);

  return {
    Worker,
    SharedWorker,
    startDedicated({url,name,type,credentials,blob,creatorRequest,webnnAllowed},events){
      const scriptURL=new URL(url),creatorOrigin=documentOrigin();
      if(disposed||!isolated||scriptURL.protocol!=='data:'&&scriptURL.origin!==creatorOrigin)
        throw new DOMException('Invalid worker origin','SecurityError');
      const runtime=createWorkerRuntime({
        scriptURL,name,type,credentials,creatorOrigin,creatorRequest,isolated,threaded:true,createCanvases,webnnAllowed,
        origin:scriptURL.protocol==='data:'?'null':creatorOrigin,
        entryBlob:blob?{kind:'blob',blob}:null,engineWindow:realm.window,
        fetchScript:requestScript,reportError,globals,constructorHelper,createPerformance,createNavigator,
        createIDBScope,checkpoint,fetchTransport:pageFetch,syncTransport,webSockets,createBlobScope,createChildWorkers:createWorkers,
        sendMessage:events.message,sendError:events.error,sendViolation:events.violation,
        onTerminate:state=>{live.delete(state);events.closed()},
      });
      live.add(runtime);
      return runtime;
    },
    // Only called by the private worker renderer's control channel. This
    // realm supplies engine capabilities, never the creator's Window.
    startShared({url,name,type,credentials,blob,service,policies},events) {
      const scriptURL=new URL(url),creatorOrigin=documentOrigin();
      if(disposed || scriptURL.protocol!=='data:' && scriptURL.origin!==creatorOrigin)
        throw new DOMException('Invalid worker origin','SecurityError');
      const runtime=createWorkerRuntime({
        shared:!service,service,creatorRequest:{policies},sendViolation:events.violation,isolated:!service&&isolated,sendService:events.service,scriptURL,name,type,credentials,creatorOrigin,
        origin:scriptURL.protocol==='data:'?'null':creatorOrigin,
        entryBlob:blob?{kind:'blob',blob:new Blob([blob.bytes],{type:blob.type})}:null,
        engineWindow:realm.window,fetchScript:requestScript,reportError,globals,constructorHelper,
        createPerformance,createNavigator,createIDBScope,createCanvases,checkpoint,fetchTransport:pageFetch,syncTransport,webSockets,
        createBlobScope,createChildWorkers:createWorkers,
        sendError:({message})=>events.error(message),
        onStartupError:()=>events.failed(),
        onTerminate:state=>{live.delete(state);events.closed()},
      });
      live.add(runtime);
      return runtime;
    },
    get active(){return live.size>0||connections.size>0;},
    get canFreeze(){
      if(disposed||connections.size)return false;
      for(const runtime of live)if(!runtime.canFreeze)return false;
      return true;
    },
    async settleForHistory(){
      if(!this.canFreeze)return false;
      const snapshot=new Set(live);
      const settled=await Promise.all([...snapshot].map(runtime=>runtime.settleForHistory()));
      return settled.every(Boolean)&&this.canFreeze&&[...live].every(runtime=>snapshot.has(runtime));
    },
    pauseForHistory(evict){for(const runtime of live)runtime.pauseForHistory(evict)},
    resumeFromHistory(){for(const runtime of live)runtime.resumeFromHistory()},
    dispose() {
      disposed = true;
      for(const connection of connections)connection.close();
      connections.clear();
      for (const state of [...live]) state.terminate();
    },
  };
}
