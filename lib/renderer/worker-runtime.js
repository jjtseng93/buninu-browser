import { createEventSources } from "./event-source.js";
import {documentPolicies} from './script-policy.js';
import {trustedTypesApi,stringCompilation} from './trusted-types.js';
import {syncNetwork} from './sync-network.js';
import {responseContentPolicies} from '../header-policy.js';
import {parseReferrerPolicy, defaultReferrerPolicy} from '../network/referrer-policy.js';
import {createDOMException} from './dom-exception.js';
import {markNative} from './native-functions.js';
import {installServiceWorkerGlobal} from './service-worker-global.js';
import {errorInterface} from './interfaces.js';
import {createPerformanceClock} from './coarse-performance-clock.js';
import {installGlobalPerformance} from './global-performance.js';
import {installWorkerModuleIntrinsics} from "./worker-module-intrinsics.js";
import {installPageDate} from './page-date.js';
import {caughtErrorAdopter} from './caught-error.js';
import {installPageWebAssembly} from './page-webassembly.js';
import {installPageObject} from './page-object.js';
import {createPageFunctionLiterals} from './page-functions.js';
import {FUNCTION_LITERAL_HELPER} from './function-literals.js';
import {createCallbackRealm} from './callback-realm.js';
import {installRealmArray,installRealmNamespaces} from './realm-containers.js';
import {createModuleGraph,acceptsModuleType,moduleAccept} from "./module-graph.js";
import {resolveModuleSpecifier, transformModule} from "./module-transform.js";
import {fileListInterface,fileListFiles} from './file-list.js';
import {fileReaderInterface} from './file-input.js';
import {createIDBPageAPI} from '../indexeddb/page-api.js';
import {installStorageBuckets} from './storage-buckets.js';
import {createMicrotaskCheckpointQueue,checkpointTaskEvent} from './task-event-checkpoint.js';
import {imageDataCloneAdapter} from './image-data.js';
import {BindingRealm,bindingNumber,eventTargetConstructor,eventConstructors,isEventOrEventTarget} from './bindings.js';

import {
  CONSTRUCTOR_HELPER, escapeSesHtmlComments, REFERENCE_HELPER, rewriteClassicScript, rewriteConstructorReads, THIS_HELPER,
  referenceHelper, ARRAY_LITERAL_HELPER, OBJECT_LITERAL_HELPER, CAUGHT_ERROR_HELPER, rewriteWorkerLiterals,
} from "./script-rewrite.js";
import { createPorts,isMessageObject,discardPortTransfers } from "./messaging.js";
import {notificationInterface} from "./notification.js";
import { createBroadcastChannels } from './broadcast-channel.js';
import { createTimers } from "./timers.js";
import {textDecoderInterface} from './text-decoder.js';
import {urlPatternInterface} from './url-pattern.js';
import {createTextEncoderInterface} from './text-encoder.js';
import {createTypedOM} from './css-typed-om.js';
import {createDOMMatrixInterfaces} from './dom-matrix.js';
import {createGeometryInterfaces} from './dom-geometry.js';
import {geometryCloneAdapter} from './geometry-clone.js';
import {createPath2DInterface} from './canvas-path2d.js';
import {canvasKit} from './canvas-2d.js';
import {createWorkerFonts} from './worker-fonts.js';
import {blobInterface} from './blob.js';
import {formDataInterface} from './form-data.js';
import {progressEventInterface} from './progress-event.js';
import {createCacheStorage} from '../cache-storage/page-api.js';
import {createWebLocks} from '../web-locks/page-api.js';
import {suppressedErrorInterface} from './suppressed-error.js';
import {createWebCrypto} from './web-crypto.js';
import {createGPUDiscovery} from './gpu-discovery.js';
import {createMediaCapabilities} from './media-capabilities.js';
import {createWebNN} from './webnn/api.js';
import {createWebSockets} from './web-socket.js';
import {createOriginInterface} from './origin.js';
import {createNetworkContext} from './network-context.js';
import {createPageErrorStacks} from './page-error-stacks.js';
import {createAbortAPI} from './abort-controller.js';
import {createObservable} from './observable.js';
import {installPagePromise} from './page-promise.js';
import {rejectionOwner} from './rejections.js';
import {installTaskScheduler} from './task-scheduler.js';
import {createXMLHttpRequest} from './xhr.js';
import {installGlobalIsolation} from './global-isolation.js';
import {embedderPolicy} from '../header-policy.js';
import {createErrorReporting,exceptionMessage} from './error-reporting.js';

/** Constructor reads, then the classic-script rewrite, sharing one parse when the first changes nothing. */
function rewriteWorkerScript(source) {
  const reads = rewriteConstructorReads(source);
  const literals=rewriteWorkerLiterals(reads.code,'script',reads.program);
  return rewriteClassicScript(literals.code,literals.program);
}

// Captured before lockdown.
// importScripts('a.js', "b.js"): the literal arguments of each call.
const IMPORT_CALL = /\bimportScripts\s*\(([^)]*)\)/g;
const STRING_LITERAL = /(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const MAX_IMPORTED_SCRIPTS = 32;
const MAX_IMPORT_DEPTH = 4;

/** The script URLs a worker script passes to importScripts() as string literals. */
function literalImports(source, base) {
  const urls = [];
  for (const call of String(source).matchAll(IMPORT_CALL)) {
    if(!/^\s*(?:['"])/.test(call[1])||call[1].replace(STRING_LITERAL,'').replace(/[,\s]/g,''))continue;
    for (const literal of call[1].matchAll(STRING_LITERAL)) {
      try {
        urls.push(new URL(literal[2].replace(/\\(.)/g, "$1"), base).href);
      } catch {
        // An invalid URL fails when it is imported.
      }
    }
  }
  return urls;
}
const hostSetTimeout = globalThis.setTimeout;
const hostSetImmediate = globalThis.setImmediate;
const hostPerformance = globalThis.performance;
const HostURL = globalThis.URL;
const HostAbortController = globalThis.AbortController;


function workerPolicyEvents(Event,TypeError) {
  const slots=new WeakMap();
  const strings=['documentURI','referrer','blockedURI','violatedDirective','effectiveDirective',
    'originalPolicy','sourceFile','sample'];
  const numbers=['statusCode','lineNumber','columnNumber'];
  class SecurityPolicyViolationEvent extends Event {
    constructor(type,init={}){
      super(type,init);
      // Event returns a facade for the engine event.
      Object.setPrototypeOf(this,new.target.prototype);
      const fields={disposition:init?.disposition===undefined?'enforce':String(init.disposition)};
      if(!['report','enforce'].includes(fields.disposition))throw new TypeError('Invalid disposition');
      for(const key of strings)fields[key]=init?.[key]===undefined?'':String(init[key]);
      for(const key of numbers)fields[key]=Number(init?.[key])|0;
      fields.statusCode&=65535;
      slots.set(this,fields);
    }
    get [Symbol.toStringTag](){return 'SecurityPolicyViolationEvent'}
  }
  for(const key of [...strings,...numbers,'disposition'])
    Object.defineProperty(SecurityPolicyViolationEvent.prototype,key,{enumerable:true,configurable:true,get(){
      const fields=slots.get(this);
      if(!fields)throw new TypeError('Illegal invocation');
      return fields[key];
    }});
  return {SecurityPolicyViolationEvent};
}

/**
 * Engine-owned worker environment. The creator adapter owns the public
 * facade, receiver-realm adoption and lifetime membership. A shared
 * worker runs in a separate sandbox with one port per connection.
 * Origins, script/network/IDB authority and all callbacks remain host-owned.
 */
export function createWorkerRuntime({
  scriptURL, creatorOrigin, creatorRequest, origin, type = "classic", credentials = "same-origin", engineWindow, fetchScript, reportError,
  globals, constructorHelper, createPerformance, createNavigator, createIDBScope,
  checkpoint=()=>{}, fetchTransport, syncTransport, webSockets, createBlobScope, createChildWorkers, name="",
  sendMessage, sendError, onTerminate=()=>{}, onRetain=()=>{},
  shared=false, service=null, sendService,sendViolation, entryBlob=null, onStartupError,isolated=false,threaded=false,createCanvases,webnnAllowed=true,
}) {
  const exceptions=createDOMException(),{DOMException}=exceptions;
  let url = scriptURL;
  // The entry request belongs to the creator. Once its response arrives,
  // subrequests use the worker's final URL and its own policy container.
  const local=['data:','blob:'].includes(scriptURL.protocol);
  const isolation={embedder:local?creatorRequest?.policies?.embedder:''};
  const ownerPolicy=documentPolicies({URL:creatorOrigin==='null'?'data:,':creatorOrigin},
    creatorRequest?.policies??{},null,fields=>sendViolation?.(fields));
  const contentPolicy=documentPolicies({get URL(){return url.href}},
    {...(local?creatorRequest?.policies:null),frames:{self:{origin:()=>origin}}},null,fields=>{
      hostSetTimeout(()=>workerTask(()=>{
        const event=new SecurityPolicyViolationEvent('securitypolicyviolation',{
          bubbles:true,composed:true,documentURI:url.href,sourceFile:url.href,...fields,
        });
        idbTargets.dispatchTaskEvent(scope,event);
      }),0);
    });
  let workerPolicy = "";
  function setWorkerPolicy(value) {
    if (url.protocol === "https:" || url.protocol === "http:")
      workerPolicy = value || defaultReferrerPolicy;
  }
  function workerRequest(request) {
    if(request.upgradeInsecure===undefined)request={...request,upgradeInsecure:contentPolicy.upgradeInsecure()};
    const policy=workerPolicy||creatorRequest?.referrerPolicy;
    if (!policy) return request;
    const referrer=workerPolicy?url.href:creatorRequest.referrer;
    return {...request, referrerPolicy:request.referrerPolicy || policy,
      referrer:request.referrer == null || request.referrer === "about:client" ? referrer : request.referrer};
  }
  let nextTimer = 1;
  let terminated = false;
  let ownerCanceled=false,outgoingCount=0;
  const outgoingTransfers=new Set(),importErrors=new WeakMap();
  let idb=null,idbScope=null,workerDepth=0,checkingMicrotasks=false;
  let disposeScheduler, storageBuckets, childWorkers, errorStacks, promiseOwner;
  let workerFonts=null;
  let network=null,eventSources=null,sockets=null,xhr=null,blobURLs=null,cacheStorage=null,webLocks=null,abortSignals=null,broadcasts=null;
  const scriptController = new HostAbortController();
  let workerBlobs=null,workerFiles=null;
  const exposeWorkerData=data=>workerBlobs?.exposeClonedData(data,workerFiles.exposeFile)??data;
  const idbCleanups=new Set();
  const workerCheckpoints=createMicrotaskCheckpointQueue();
  const workerCheckpoint=()=>{
    if(terminated||checkingMicrotasks)return;
    checkingMicrotasks=true;
    try{workerCheckpoints.run(checkpoint);}finally{checkingMicrotasks=false;}
  };
  let moduleGraph;
  let started = false;
  let incoming=0,frozenTasks=null,evictHistory;
  // Messages to the worker wait until its script has run.
  const pending = [];

  const state = {
    // Only suspend idle, cooperative dedicated workers. A thread can be in
    // Atomics.wait or executing native Wasm and needs its own pause protocol.
    get canFreeze(){
      return started&&!terminated&&!threaded&&!shared&&!service&&!childWorkers?.active&&
        !incoming&&!outgoingCount&&!workerDepth&&!frozenTasks;
    },
    settleForHistory(){return idb.settleForHistory()},
    pauseForHistory(evict){
      // Eviction cannot resume author code to flush an exclusive file.
      // Publish dirty bytes now, retaining the handle and its lock.
      storageBuckets?.flushForHistory();
      frozenTasks=[];
      evictHistory=evict;
      timers.pause();
    },
    resumeFromHistory(){
      if(!frozenTasks)return;
      const tasks=frozenTasks;
      frozenTasks=evictHistory=null;
      timers.resume();
      for(const task of tasks)hostSetTimeout(()=>workerTask(task),0);
    },
    terminate(preserveOutgoing = false) {
      // close() stops the worker's queue, not messages already sent to its
      // owner. terminate()/document disposal cancel that owner's queue too.
      if(!preserveOutgoing){
        ownerCanceled=true;
        for(const transfer of outgoingTransfers)discardPortTransfers(transfer.ports);
        outgoingTransfers.clear();onTerminate(state);
      }
      if (terminated) return;
      terminated = true;
      frozenTasks=evictHistory=null;
      childWorkers?.dispose();
      scriptController.abort();
      moduleGraph?.dispose();
      errorStacks?.dispose();
      promiseOwner?.dispose();
      workerFonts?.dispose();
      eventSources?.dispose();xhr?.dispose();sockets?.dispose();network?.dispose();blobURLs?.dispose();
      abortSignals?.dispose();webLocks?.dispose();cacheStorage?.dispose();idb?.dispose();idbScope?.dispose();workerCheckpoints.forget(idbCleanups);
      storageBuckets?.dispose();
      webnn?.dispose();
      workerNavigator?.dispose?.();
      broadcasts?.dispose();
      workerPorts.dispose(true);
      timers.dispose();
      disposeScheduler?.();
      for(const packet of pending)discardPortTransfers(packet.ports);
      pending.length = 0;
      if(!outgoingCount)onTerminate(state);
    },
  };

  // Owner tasks survive self.close(). Keep a closed worker in `live` until
  // they drain so later creator disposal can still cancel them.
  const queueOwnerTask=(task,ports=null)=>{
    if(ownerCanceled){if(ports?.length)discardPortTransfers(ports);return;}
    outgoingCount++;
    const transfer=ports?.length?{ports,claimed:false}:null;
    if(transfer)outgoingTransfers.add(transfer);
    if(terminated)onRetain(state);
    hostSetTimeout(()=>{
      outgoingCount--;
      if(transfer)outgoingTransfers.delete(transfer);
      try{if(!ownerCanceled)task(transfer);}
      finally{
        if(transfer&&!transfer.claimed)discardPortTransfers(transfer.ports);
        if(terminated&&!outgoingCount)onTerminate(state);
      }
    },0);
  };

  // ---- the worker's side
  const workerTask = (task) => {
    if (terminated) return;
    if(frozenTasks){
      if(frozenTasks.length<128)frozenTasks.push(task);
      else evictHistory?.();
      return;
    }
    workerDepth++;
    try {
      return task();
    } catch (error) {
      workerError(error);
    } finally {
      workerDepth--;
      if(!workerDepth&&!checkingMicrotasks)workerCheckpoint();
    }
  };
  const workerCall = (fn, thisArg, args) => {
    if (typeof fn === "function") Reflect.apply(fn, thisArg, args);
  };
  const timerRealm = {hooks:{pageGlobal:() => ({TypeError:WorkerTypeError})}};
  const timers = createTimers({ invoke: callback => workerTask(callback), nextId: () => nextTimer++,
    toNumber: value => bindingNumber(value, timerRealm, 'timer argument') });
  const schedule = (handler, delay, args, repeat) => {
    const code=typeof handler==='function'?null:trustedTypes.convert('TrustedScript',handler,
      repeat?'WorkerGlobalScope setInterval':'WorkerGlobalScope setTimeout');
    if(code!==null&&!contentPolicy.allowEval(code))return 0;
    return timers.schedule(() => typeof handler === "function"
      ? Reflect.apply(handler, scope, args) : evaluate(code), delay, repeat);
  };
  const cancel = id => timers.cancel(id);
  const workerClock=createPerformanceClock(hostPerformance);
  const typeError = message => new WorkerTypeError(message);

  const workerCrypto = createWebCrypto({secure:globals.isSecureContext, ...exceptions, typeError});
  const workerNavigator = createNavigator?.(typeError,origin);
  const mediaCapabilities=createMediaCapabilities({secure:globals.isSecureContext,worker:true,DOMException});
  const gpu=globals.isSecureContext ? createGPUDiscovery({queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0)}) : null;
  const webnn=globals.isSecureContext ? createWebNN({DOMException,allowed:()=>webnnAllowed,
    queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0)}) : null;
  const scopeGlobals = {
    ...globals,
    origin,
    DOMException,
    ...(workerNavigator?{navigator:workerNavigator.instance,WorkerNavigator:workerNavigator.Interface}:{}),
    ...workerCrypto.interfaces,
    MediaCapabilities:mediaCapabilities.MediaCapabilities,
    ...gpu?.interfaces,
    ...webnn?.interfaces,
    crypto:workerCrypto.crypto,
    postMessage(message, transfer = undefined) {
      const packet = workerPorts.packMessage(message,transfer);
      // Posting to a native channel already queues a task in the owner.
      // A sender that blocks in Atomics.wait immediately afterwards must
      // not also block delivery of the message that makes it wakeable.
      if(threaded)sendMessage(packet);
      else queueOwnerTask(transfer => sendMessage(packet,transfer),packet.ports);
    },
    MessageChannel: undefined,
    MessagePort: undefined,
    setTimeout: (handler, delay = 0, ...args) => schedule(handler, delay, args, false),
    setInterval: (handler, delay = 0, ...args) => schedule(handler, delay, args, true),
    clearTimeout: cancel,
    clearInterval: cancel,
    queueMicrotask: (callback) => Promise.resolve().then(() => workerTask(() => workerCall(callback, scope, []))),
    close() {
      state.terminate(true);
    },
    importScripts(...urls) {
      if(type==='module')throw new WorkerTypeError('Module workers cannot use importScripts');
      // Complete every conversion and URL parse before running the first
      // script, even if a later argument fails Trusted Types enforcement.
      const strings=urls.map(value=>trustedTypes.convert('TrustedScriptURL',value,'WorkerGlobalScope importScripts'));
      const targets=strings.map(value=>{
        try{return new HostURL(value,url).href}
        catch{throw new DOMException(`Invalid script URL '${value}'`,'SyntaxError')}
      });
      // Resolve the whole list first. The first script may revoke the
      // second script's Blob URL without invalidating that fetch.
      const scripts=targets.map(importScript);
      for(const script of scripts){
        const entry=new HostURL(script.url);
        const muted=(entry.protocol==='http:'||entry.protocol==='https:')&&entry.origin!==origin;
        try{evaluate(script.source,muted?'about:blank':script.url)}
        catch(error){
          if(muted)throw new DOMException('Cross-origin script error','NetworkError');
          if(error!==null&&(typeof error==='object'||typeof error==='function')&&!importErrors.has(error))
            importErrors.set(error,script.url);
          throw error;
        }
      }
    },
  };
  if(shared||service)delete scopeGlobals.postMessage;
  if(service)delete scopeGlobals.close;
  const compartment = new Compartment({ globals: scopeGlobals, __options__: true });
  const scope = compartment.globalThis;
  // Worker sandboxes prune optional Date methods (e.g. toTemporalInstant).
  // Give each worker its own descriptors before clone adapters capture them.
  installPageDate(scope);
  errorStacks=createPageErrorStacks(()=>scope,()=>url.href);
  scope.Error=errorInterface(scope.Error,exceptions.isError,undefined,errorStacks.expose);
  for(const name of ['EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','AggregateError'])
    scope[name]=errorInterface(scope[name],undefined,scope.Error,errorStacks.expose);
  scope.SuppressedError=suppressedErrorInterface(scope.Error,errorStacks.expose);
  errorStacks.initialize(scope.Error);
  const LocalRangeError=scope.RangeError;
  const arrayPrototype=installRealmArray(scope,()=>LocalRangeError).prototype;
  installRealmNamespaces(scope);
  const adoptObject=installPageObject(scope,()=>functionLiterals);
  let idbTargets;
  const nativeScopeTarget=new engineWindow.EventTarget();
  const idbRealm=new BindingRealm(engineWindow,{ownsDocument:false,pageGlobal:()=>scope,targetOf:real=>idbTargets.targetOf(real),
    microtaskCheckpoint:workerCheckpoint,
    eventTime:workerClock.relative,timeOriginOffset:()=>workerClock.offset,
    captureCallback:callback=>event=>{try{return callback(event);}catch(error){workerError(error);}},
    captureEventCallback:callback=>event=>{
      try{return callback(event);}catch(error){workerError(error);}
      finally{checkpointTaskEvent(event);}
    },
    call:(fn,self,args)=>{try{return Reflect.apply(fn,self,args);}catch(error){workerError(error);}}});
  idbRealm.inputValueIntrinsics=scope;
  idbTargets=eventTargetConstructor(idbRealm,value=>value===scope,
    value=>value==null||value===scope?nativeScopeTarget:null);
  idbTargets.registerIndexedTarget(scope,scope);
  const {Event:WorkerEvent,MessageEvent:WorkerMessageEvent,CustomEvent:WorkerCustomEvent,CloseEvent,PromiseRejectionEvent}=eventConstructors(idbRealm);
  const errorReporting=createErrorReporting({Event:WorkerEvent,realm:idbRealm,window:nativeScopeTarget,global:()=>scope,
    currentLocation:()=>errorStacks?.currentLocation(),
    log(error,filename){
      const message=exceptionMessage(error);
      // The worker's error event has already had a chance to cancel. Keep
      // the original exception private while its owner can cancel delivery.
      queueOwnerTask(()=>sendError({message,filename,report:()=>reportError(error,filename)}));
    }});
  Object.assign(scope,{Event:WorkerEvent,EventTarget:idbTargets.EventTarget,MessageEvent:WorkerMessageEvent,
    CustomEvent:WorkerCustomEvent,CloseEvent,PromiseRejectionEvent,ErrorEvent:errorReporting.ErrorEvent});
  const WorkerTypeError=scope.TypeError;
  const {SecurityPolicyViolationEvent}=workerPolicyEvents(WorkerEvent,WorkerTypeError);
  const trustedTypes=trustedTypesApi(scope.Object.prototype,message=>new WorkerTypeError(message),contentPolicy);
  Object.assign(scope,trustedTypes.interfaces,{trustedTypes:trustedTypes.trustedTypes,SecurityPolicyViolationEvent});
  const workerPorts = createPorts({
    isolated,eventTargets:idbTargets,
    makeEvent:(data,ports,type)=>idbRealm.messageEvent(type,{data:exposeWorkerData(data),ports}),
    queueTask:task=>hostSetTimeout(()=>workerTask(task),0),DOMException,
    typeError:message=>new WorkerTypeError(message),
  });
  Object.assign(scope,{MessageChannel:workerPorts.MessageChannel,MessagePort:workerPorts.MessagePort});
  // A nested worker belongs to this owner. Its messages, errors and
  // transferred ports must land in the worker realm, even when the
  // top-level document has different globals or a different script URL.
  idbRealm.exposeClonedData = exposeWorkerData;
  childWorkers = createChildWorkers({
    webnnAllowed:()=>webnnAllowed,contentPolicy,trustedTypes,
    realm:idbRealm, eventTargets:idbTargets, ErrorEvent:errorReporting.ErrorEvent, DOMException,
    documentUrl:()=>url.href, documentOrigin:()=>origin, globals, constructorHelper,isolated,isolation,createCanvases,
    lookupBlob:value=>blobURLs?.lookup(value),userAgent:workerNavigator?.instance.userAgent,
    pagePorts:workerPorts, runTask:workerTask, reportError:workerError, checkpoint,
    createPerformance, createNavigator, createIDBScope, webSockets,
    createBlobScope:(...args)=>(blobURLs?.fork??createBlobScope)(...args),
    requestDefaults:()=>workerRequest({}),
    recordResource:timing=>recordResource?.(timing),
    fetchScript:(target,request)=>fetchScript(target,workerRequest(request)),
    pageFetch:(request,...rest)=>fetchTransport(workerRequest(request),...rest),syncTransport,
  });
  if(!service)scope.Worker = childWorkers.Worker;
  abortSignals=createAbortAPI({targets:idbTargets,Event:WorkerEvent,report:workerError,runTask:workerTask,isAlive:()=>!terminated});
  const observables=createObservable({targets:idbTargets,abortSignals,report:workerError,active:()=>!terminated});
  Object.assign(scope,abortSignals.interfaces,observables.interfaces);
  workerBlobs=blobInterface({global:()=>scope});
  const objectPrototype = scope.Object.prototype;
  const canvases = createCanvases?.({
    exposeFrames:!shared&&!service,
    workerText:request=>workerFonts?.text(request),
    queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0),
    eventTargets:idbTargets, global:()=>scope, DOMException, exposeBlob:workerBlobs.expose,
    createMatrix:values=>matrices.fromValues(values),
    createRect:(...args)=>new geometry.interfaces.DOMRectReadOnly(...args),
    nodeOf:()=>null, canvasTypeError:typeError, canvasRangeError:message=>new LocalRangeError(message),
    canvasArrayPrototype:()=>arrayPrototype, objectPrototype:()=>objectPrototype,
  });
  if (canvases) {
    if (canvases.fontAssets) {
      workerFonts=createWorkerFonts({
        assets:canvases.fontAssets,global:()=>scope,targets:idbTargets,Event:WorkerEvent,callPage:workerCall,
        queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0),baseURL:()=>url.href,
        fetch:({url,...options})=>network.fetch(url,options,null,'font'),
      });
      for (const [name,value] of Object.entries(workerFonts.interfaces))
        Object.defineProperty(scope,name,{value,configurable:true,writable:true});
    }
    for (const [name,value] of Object.entries(canvases.interfaces))
      Object.defineProperty(scope,name,{value,configurable:true,writable:true});
    canvases.installTransfers(workerPorts,exposeWorkerData);
  }
  sockets=createWebSockets({allowConnect:contentPolicy.allowConnect,realm:idbRealm,eventTargets:idbTargets,Event:WorkerEvent,DOMException,
    runTask:workerTask,baseUrl:()=>url.href,blobs:workerBlobs,transport:webSockets,opaque:origin==='null'});
  scope.Origin=createOriginInterface({global:()=>scope,origin,typeError});
  scope.WebSocket=sockets.WebSocket;
  scope.WebSocketStream=sockets.WebSocketStream;
  scope.WebSocketError=sockets.WebSocketError;
  idbRealm.exposeClonedData=exposeWorkerData;
  let recordResource,workerPerformance;
  if (createPerformance) {
    const timing=createPerformance(workerClock, typeError, {
      EventTarget:idbTargets.EventTarget, ports:workerPorts,
      installResourceRecorder(record,instance){recordResource=record;workerPerformance=instance;},
      resourceBufferFull(){idbTargets.dispatchTrusted(workerPerformance,new WorkerEvent('resourcetimingbufferfull'));},
      realm: {hooks:idbRealm.hooks, exposeClonedData:exposeWorkerData, inputValueIntrinsics:{
        TypeError:WorkerTypeError, DOMException, ArrayPrototype:scope.Array.prototype, ObjectPrototype:scope.Object.prototype,
      }},
      runTask:workerTask, checkpoint:workerCheckpoint, closed:()=>terminated,
      call(callback, receiver, args) {
        try { workerCall(callback, receiver, args); } catch (error) { workerError(error); }
      },
    });
    idbTargets.defineHandler(timing.Performance.prototype,'resourcetimingbufferfull');
    for(const [name,value] of Object.entries(timing))
      Object.defineProperty(scope,name,{value,writable:true,enumerable:name==='performance',configurable:true});
  }
  broadcasts=createBroadcastChannels({origin,eventTargets:idbTargets,realm:idbRealm,runTask:workerTask,DOMException,ports:workerPorts});
  Object.assign(scope,{BroadcastChannel:broadcasts.BroadcastChannel});
  scope.Notification=notificationInterface({global:()=>scope,baseURL:()=>url.href,targets:idbTargets,
    Event:WorkerEvent,worker:true,service,queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0),
    clone:value=>exposeWorkerData(workerPorts.cloneForStorage(value))});
  workerFiles=formDataInterface({global:()=>scope,blobs:workerBlobs});
  const workerFileLists=fileListInterface({global:()=>scope,exposeFile:workerFiles.exposeFile});
  workerFileLists.initialize(scope);
  blobURLs=createBlobScope?.(origin,url.protocol==='data:');
  const lookupBlob=value=>{
    // Worker() captures the entry before a synchronous revoke. Subsequent
    // fetches, even of the same URL, must consult the live registry.
    if(entryBlob&&value===scriptURL.href){
      const captured=entryBlob;
      entryBlob=null;
      return captured;
    }
    return blobURLs?.lookup(value);
  };
  class WorkerURL extends HostURL {
    static createObjectURL(value) {
      if (terminated || !blobURLs) throw new scope.DOMException('Worker has closed','InvalidStateError');
      return blobURLs.create(value);
    }
    static revokeObjectURL(value) {blobURLs?.revoke(value);}
  }
  Object.defineProperty(WorkerURL,'name',{value:'URL',configurable:true});
  const WorkerProgressEvent=progressEventInterface(WorkerEvent,()=>scope);
  scope.FileReader=fileReaderInterface({EventTarget:idbTargets.EventTarget,runTask:workerTask,
    createProgressEvent:(type,init)=>new WorkerProgressEvent(type,init),
    typeError,Exception:DOMException});
  network=createNetworkContext({global:()=>scope,baseUrl:()=>url.href, clientOrigin:()=>origin,
    // HTML fetches the complete static module graph with the outside
    // settings object. Dynamic imports use the worker's own policies.
    fetchPolicy:(target,kind)=>kind==='worker-entry'||kind==='worker'?
      ownerPolicy.fetchPolicy(target,'worker',kind==='worker-entry'):contentPolicy.fetchPolicy(target,kind),
    transport:(request,upload,kind)=>{
      if(kind==='worker-entry'||kind==='worker')request.upgradeInsecure=ownerPolicy.upgradeInsecure();
      const started=hostPerformance.now(),pending=fetchTransport(workerRequest(request),upload,kind);
      if(kind!=='worker-entry'&&kind!=='worker')pending.finished?.then(timing=>{
        if(timing&&!terminated)recordResource?.({name:request.url,initiatorUrl:url.href,kind,started,...timing});
      },()=>{});
      return pending;
    },
    opaqueOrigin:()=>origin==='null',lookupBlob,
    blobs:workerBlobs,formData:workerFiles,abortSignals,isAlive:()=>!terminated,
    afterTask:()=>workerTask(()=>{}),reportError:error=>reportError(error,url.href),
  });
  eventSources=createEventSources({realm:idbRealm,eventTargets:idbTargets,Event:WorkerEvent,DOMException,
    runTask:workerTask,baseUrl:()=>url.href,pageFetch:network.fetch});
  scope.EventSource=eventSources.EventSource;
  const syncOptions={contentPolicy,lookupBlob,opaqueOrigin:origin==='null',
    recordResource:timing=>recordResource?.({...timing,initiatorUrl:url.href})};
  const syncFetch=syncTransport&&((request,signal)=>syncTransport(workerRequest(request),signal));
  xhr=createXMLHttpRequest({global:()=>scope,eventTargets:idbTargets,Event:WorkerEvent,
    syncTransport:syncFetch,syncOptions,
    progressEvent:(type,init)=>new WorkerProgressEvent(type,init),pageFetch:network.fetch,
    baseUrl:()=>url.href,schedule,cancel,runTask:workerTask,blobs:workerBlobs,isAlive:()=>!terminated,
  });
  Object.assign(scope,network.interfaces,xhr.interfaces,{URL:WorkerURL,Blob:workerBlobs.Blob,
    File:workerFiles.File,FileList:workerFileLists.FileList,FormData:workerFiles.FormData,ProgressEvent:WorkerProgressEvent,
    structuredClone:(value,options=undefined)=>exposeWorkerData(workerPorts.structuredClone(value,options)),
  });
  network.initialize(scope);xhr.initialize(scope);
  if (globals.isSecureContext) {
    cacheStorage = createCacheStorage({global:()=>scope,origin:()=>origin,network:()=>network,
      createScope:createIDBScope,isAlive:()=>!terminated});
    Object.assign(scope,cacheStorage.interfaces);
    webLocks=createWebLocks({origin:()=>origin,
      createScope:createIDBScope,isAlive:()=>!terminated,
      queueTask:fn=>hostSetTimeout(()=>workerTask(fn),0)});
    Object.assign(scope,webLocks.interfaces);
    if (workerNavigator) webLocks.attachNavigator(workerNavigator.instance);
  }
  const matrices=createDOMMatrixInterfaces(()=>scope,{worker:true});
  const geometry=createGeometryInterfaces({global:()=>scope,matrices});
  idb=createIDBPageAPI({targets:idbTargets,Event:WorkerEvent,global:()=>scope,storageAllowed:()=>origin!=='null',
    geometry:geometryCloneAdapter(geometry,matrices),images:imageDataCloneAdapter(scope.ImageData,exposeWorkerData),fileLists:{snapshot:fileListFiles,create:workerFileLists.create},expose:exposeWorkerData,
    uncloneable:value=>value===scope||isEventOrEventTarget(value)||isMessageObject(value),
    queueTask:fn=>hostSetTimeout(fn,0),queueTransactionTask:hostSetImmediate,runTask:workerTask,taskCleanup:fn=>workerCheckpoints.add(idbCleanups,fn),
    rpc:message=>{
      if(!idbScope){idbScope=createIDBScope?.({origin,transportError:idb.transportError});idbScope?.setReceiver(idb.receive);}
      return idbScope?idbScope.rpc(message):Promise.reject(new DOMException('IndexedDB transport unavailable','UnknownError'));
    },
  });
  for(const [name,value] of Object.entries(idb.interfaces))Object.defineProperty(scope,name,{value,writable:true,configurable:true});
  const paths=createPath2DInterface({getKit:canvasKit,global:()=>scope});
  Object.defineProperty(scope,'Path2D',{value:paths.Path2D,writable:true,configurable:true});
  for(const [name,value]of Object.entries({...matrices.interfaces,...geometry.interfaces}))Object.defineProperty(scope,name,{value,writable:true,configurable:true});
  const typedOM = createTypedOM({global:()=>scope,matrices});
  Object.assign(scope, typedOM.interfaces);
  scope.CSS = typedOM.factories;
  // Parsing declaration values and property maps require a document.
  delete scope.CSSStyleValue.parse;
  delete scope.CSSStyleValue.parseAll;
  scope.TextDecoder = textDecoderInterface(() => scope);
  const textEncoder = createTextEncoderInterface();
  scope.TextEncoder = textEncoder.TextEncoder;
  const Pattern = urlPatternInterface(() => scope);
  if (Pattern) scope.URLPattern = Pattern;
  // Function() starts a new script grammar context even inside a module.
  // Both worker kinds need the browser compiler and its global/this bridges.
  // Rewriter bindings belong to the evaluator, not WorkerGlobalScope. User
  // sandboxes may remove globals without disabling compiled browser code.
  const compilerLexicals = Object.create(null);
  Object.defineProperty(compilerLexicals,'__importSource__',{value:specifier=>workerModuleGraph().importSource(specifier,url.href)});
  Object.defineProperty(compilerLexicals,'__import__',{value:(specifier,options)=>workerModuleGraph().importDynamic(specifier,url.href,options)});
  const compile = (source, options = {}, lexicals=compilerLexicals) => compartment.evaluate(source, {
    ...options, __moduleShimLexicals__: lexicals,
  });
  const callbacks=createCallbackRealm(workerError);
  const compilation=stringCompilation(trustedTypes,contentPolicy,scope.EvalError);
  const helper = constructorHelper({globalThis:scope, evaluate:compile},undefined,callbacks.register,source=>{
    const prepared=rewriteWorkerScript(source);
    return {...prepared,code:escapeSesHtmlComments(prepared.code)};
  },undefined,compilation);
  const workerEval={eval(source){
    const code=compilation.evalSource(source);
    return code===undefined?source:evaluate(code);
  }}.eval;
  Object.defineProperty(scope,'eval',{value:workerEval,writable:true,configurable:true});
  Object.setPrototypeOf(helper.Function.prototype,scope.Object.prototype);
  Object.setPrototypeOf(helper.Function,helper.Function.prototype);
  Object.defineProperty(compilerLexicals, CONSTRUCTOR_HELPER, { value: helper });
  const functionLiterals=createPageFunctionLiterals(scope,helper,callbacks.register);
  Object.defineProperty(compilerLexicals, FUNCTION_LITERAL_HELPER, {value:functionLiterals.adopt});
  Object.defineProperty(compilerLexicals, CAUGHT_ERROR_HELPER, {value:caughtErrorAdopter(scope)});
  Object.defineProperty(compilerLexicals, OBJECT_LITERAL_HELPER, {value:adoptObject});
  Object.defineProperty(compilerLexicals, ARRAY_LITERAL_HELPER, {value:value=>Object.setPrototypeOf(value,arrayPrototype)});
  const hostGlobal = globalThis;
  Object.defineProperty(compilerLexicals, THIS_HELPER, {
    value: (value) => value === undefined || value === null || value === hostGlobal ? scope : value,
  });
  Object.defineProperty(compilerLexicals, REFERENCE_HELPER, { value: referenceHelper(scope) });
  if (type === "module") {
    installWorkerModuleIntrinsics(compartment,helper.Function);
  } else {
    Object.defineProperty(scope, "Function", { value: helper.Function, writable: true, configurable: true });
  }
  // Capture the final Function prototype and publish local Wasm brands
  // before the clone adapter snapshots worker intrinsics.
  const reportedRejections=new WeakMap();
  promiseOwner=rejectionOwner({
    unhandled(reason,promise){
      if(terminated)return true;
      reportedRejections.set(promise,reason);
      return workerTask(()=>!idbTargets.dispatchTrusted(scope,
        new PromiseRejectionEvent('unhandledrejection',{promise,reason,cancelable:true})));
    },
    handled(promise){
      if(terminated||!reportedRejections.has(promise))return;
      const reason=reportedRejections.get(promise);
      reportedRejections.delete(promise);
      hostSetTimeout(()=>workerTask(()=>idbTargets.dispatchTrusted(scope,
        new PromiseRejectionEvent('rejectionhandled',{promise,reason}))),0);
    }
  });
  installPagePromise(scope,promiseOwner.register);
  installPageWebAssembly(scope);
  workerFiles.initialize(scope);
  callbacks.initialize(scope);
  Object.setPrototypeOf(scope.Error,scope.Function.prototype);
  for(const name of ['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','AggregateError'])markNative(scope[name],name);
  exceptions.initialize(scope);
  textEncoder.initialize(scope);
  matrices.initialize(scope);geometry.initialize(scope);paths.initialize(scope);
  canvases?.initializeWorker(scope);
  idbRealm.eventPathArrayPrototype=scope.Array.prototype;
  workerPorts.initialize(scope);
  broadcasts.initialize(scope);
  Object.setPrototypeOf(idbTargets.EventTarget.prototype,scope.Object.prototype);
  Object.setPrototypeOf(idbTargets.EventTarget,scope.Function.prototype);
  Object.setPrototypeOf(WorkerEvent.prototype,scope.Object.prototype);
  Object.setPrototypeOf(WorkerEvent,scope.Function.prototype);
  Object.setPrototypeOf(WorkerMessageEvent,WorkerEvent);
  Object.setPrototypeOf(WorkerCustomEvent,WorkerEvent);
  abortSignals.initialize(scope);
  observables.initialize(scope);
  if (workerNavigator) {
    workerNavigator.initialize?.(scope,idbTargets,WorkerEvent,workerTask);
    Object.setPrototypeOf(workerNavigator.Interface,scope.Function.prototype);
    Object.setPrototypeOf(workerNavigator.prototype,scope.Object.prototype);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(workerNavigator.prototype)))
      for (const fn of [descriptor.get,descriptor.set,descriptor.value])
        if (typeof fn==='function') Object.setPrototypeOf(fn,scope.Function.prototype);
  }
  webLocks?.initialize(scope);
  if(workerNavigator)mediaCapabilities.initialize(scope,workerNavigator.instance);
  if(gpu&&workerNavigator){gpu.attachNavigator(workerNavigator.instance);gpu.initialize(scope);}
  webnn?.initialize(scope,workerNavigator?.instance);
  Object.defineProperty(scope, "self", { value: scope, writable: true, configurable: true });
  // These are this compartment's real global interfaces, not endowments.
  // Connect the actual global object, just as Window does in page-realm.js.
  const scopeInterface = (name, parent) => {
    const Interface = function () { throw new scope.TypeError("Illegal constructor"); };
    Object.defineProperty(Interface, "name", { value: name });
    Interface.prototype = Object.create(parent?.prototype ?? scope.Object.prototype,
      { constructor: { value: Interface, writable: true, configurable: true }, [Symbol.toStringTag]: { value: name, configurable: true } });
    Object.setPrototypeOf(Interface, parent ?? scope.Function.prototype);
    Object.defineProperty(Interface,'prototype',{writable:false});
    Object.defineProperty(scope, name, { value: Interface, writable: true, configurable: true });
    return Interface;
  };
  const WorkerGlobalScope=scopeInterface("WorkerGlobalScope", idbTargets.EventTarget);
  if (workerPerformance) {
    delete scope.performance;
    installGlobalPerformance(scope, workerPerformance, WorkerGlobalScope.prototype);
    // Marks, measures and resource timings inherit the worker's PerformanceEntry.
    for (const Interface of [scope.PerformanceEntry, scope.PerformanceObserver, scope.PerformanceObserverEntryList, scope.PerformanceServerTiming]) {
      Object.setPrototypeOf(Interface, scope.Function.prototype);
      Object.setPrototypeOf(Interface.prototype, scope.Object.prototype);
    }
  }
  const WorkerLocation=markNative(scopeInterface("WorkerLocation"));
  const location=Object.create(WorkerLocation.prototype);
  function locationMember(key,name){
    const read=markNative({read(){
      if(this!==location)throw new WorkerTypeError("Illegal invocation");
      return url[key];
    }}.read,name);
    return Object.setPrototypeOf(read,scope.Function.prototype);
  }
  for(const key of ['href','origin','protocol','host','hostname','port','pathname','search','hash']){
    Object.defineProperty(WorkerLocation.prototype,key,{
      configurable:true,enumerable:true,get:locationMember(key,'get '+key),
    });
  }
  Object.defineProperty(WorkerLocation.prototype,'toString',{
    configurable:true,enumerable:true,writable:true,value:locationMember('href','toString'),
  });
  const getLocation=markNative({location(){
    if(this!==scope)throw new WorkerTypeError("Illegal invocation");
    return location;
  }}.location,'get location');
  Object.defineProperty(WorkerGlobalScope.prototype,'location',{
    configurable:true,enumerable:true,get:Object.setPrototypeOf(getLocation,scope.Function.prototype),
  });
  const GlobalScope=scopeInterface(service?"ServiceWorkerGlobalScope":
    shared?"SharedWorkerGlobalScope":"DedicatedWorkerGlobalScope",WorkerGlobalScope);
  Object.setPrototypeOf(scope,GlobalScope.prototype);
  if(!service)Object.defineProperty(GlobalScope.prototype,"name",{
    configurable:true,enumerable:true,
    get() {
      if(this!==scope)throw new WorkerTypeError("Illegal invocation");
      return name;
    },
    // [Replaceable] shadows the worker's original name until deletion.
    set(value){
      if(this!==scope)throw new WorkerTypeError("Illegal invocation");
      Object.defineProperty(scope,"name",{value,configurable:true,writable:true,enumerable:true});
    },
  });
  installGlobalIsolation(scope,WorkerGlobalScope.prototype,isolated,isolation);
  function checkEntryPolicy(policy) {
    // Local schemes inherit their creator's policy container. No bytes of
    // a remote entry may execute until its own policy is checked.
    if(local)return;
    isolation.embedder=policy;
    if(isolated && !policy)
      throw new DOMException('Worker needs a compatible embedder policy','SecurityError');
  }
  workerFonts?.initialize(scope,WorkerGlobalScope.prototype);
  idb.initialize(scope,WorkerGlobalScope.prototype);
  if(globals.isSecureContext && workerNavigator)storageBuckets=installStorageBuckets({
    global:scope,navigator:workerNavigator.instance,origin,createScope:createIDBScope,idb,cacheStorage,ports:workerPorts,runTask:workerTask,worker:true,dedicated:!shared&&!service,service:!!service});
  disposeScheduler = installTaskScheduler(scope, workerTask, idbTargets, WorkerGlobalScope.prototype);
  if(service){
    for(const key of ['XMLHttpRequest','XMLHttpRequestEventTarget','XMLHttpRequestUpload','createObjectURL','revokeObjectURL'])
      delete scope[key];
    Object.assign(state,installServiceWorkerGlobal({scope,scopeInterface,GlobalScope,
      targets:idbTargets,Event:WorkerEvent,DOMException,options:service,scriptURL:url.href,network,
      queue:task=>hostSetTimeout(()=>workerTask(task),0),ports:workerPorts,expose:exposeWorkerData,send:sendService,origin}));
  }
  for (const type of shared?["connect"]:service?["message","messageerror","install","activate","fetch"]:["message","messageerror"])
    idbTargets.defineHandler(GlobalScope.prototype,type,self=>{
      if(self!==scope)throw new scope.TypeError('Illegal invocation');
    });
  for(const type of ['unhandledrejection','rejectionhandled'])
    idbTargets.defineHandler(WorkerGlobalScope.prototype,type,self=>{
      if(self!==scope)throw new scope.TypeError('Illegal invocation');
    });
  errorReporting.installOnError();
  Object.defineProperty(WorkerGlobalScope.prototype,'reportError',{configurable:true,enumerable:true,writable:true,
    value:function reportError(error){
      if(!arguments.length)throw new scope.TypeError('reportError requires an exception');
      errorReporting.report(error,{filename:url.href});
    }});
  const evaluate = (source,filename=url.href) => {
    const prepared=rewriteWorkerScript(source);
    // Functions created by an imported script keep their base even if they
    // call import() later, after a different script has run.
    let lexicals=compilerLexicals;
    if(filename!==url.href&&prepared.code.includes('import')){
      const descriptors=Object.getOwnPropertyDescriptors(compilerLexicals);
      descriptors.__import__.value=(specifier,options)=>workerModuleGraph().importDynamic(specifier,filename,options);
      descriptors.__importSource__.value=specifier=>workerModuleGraph().importSource(specifier,filename);
      lexicals=Object.create(null,descriptors);
    }
    return compile(errorStacks.source(escapeSesHtmlComments(prepared.code),filename),{
      // importScripts() does not implicitly enable strict mode.
      sloppyGlobalsMode:prepared.parsed&&!prepared.strict,
      __sloppyCode__:prepared.parsed&&!prepared.strict,
      __evadeImportExpressionTest__:true,
      __evadeHtmlCommentTest__:true,
      __rejectSomeDirectEvalExpressions__:false,
    },lexicals);
  };

  function workerError(error) {
    errorReporting.report(error,{filename:importErrors.get(error)??url.href});
  }

  const deliverInside = packet => {
    incoming++;
    hostSetTimeout(() => {
      incoming--;
      if(terminated){discardPortTransfers(packet.ports);return;}
      workerTask(() => {
        const {data,ports,failed}=workerPorts.receive(packet);
        const adopted=ports.map(workerPorts.adopt);
        const event=shared
          ? idbRealm.messageEvent('connect',{data:'',ports:adopted,source:adopted[0]})
          : idbRealm.messageEvent(failed?'messageerror':'message',{data:exposeWorkerData(data),ports:adopted});
        idbTargets.dispatchTaskEvent(scope,event);
      });
    }, 0);
  };
  state.post = (message) => {
    if (terminated) {discardPortTransfers(message.ports);return;}
    if (started) deliverInside(message);
    else pending.push(message);
  };

  // Scripts it imports with literal URLs, fetched ahead (see importScripts).
  const imported = new Map();
  function validWorkerScript(result,entry=false){
    // Classic entry workers retain the local URL exception. Imported
    // scripts require a JavaScript MIME type even for data: and blob:.
    if(entry&&!/^https?:/i.test(result.url))return true;
    return acceptsModuleType(null,result.contentType?.split(';',1)[0].trim().toLowerCase()??'');
  }
  function importScript(target){
    let result=imported.get(target);
    if(!imported.has(target)&&syncFetch){
      try{
        const response=syncNetwork(syncFetch,{url:target,method:'GET',script:true},syncOptions);
        if(response.status>=200&&response.status<300)result={
          source:new TextDecoder().decode(response.body),url:response.url,
          contentType:response.headers.find(([name])=>name==='content-type')?.[1]??'',
        };
      }catch{}
    }
    if(!result||!validWorkerScript(result))
      throw new DOMException(`The script at '${target}' failed to load`,'NetworkError');
    // Literal imports may be prefetched. Only an import actually consumed
    // by script belongs on this worker's timeline, and only once per fetch.
    if(result.timing){
      recordResource?.({name:target,kind:'other',initiatorUrl:url.href,...result.timing});
      result.timing=null;
    }
    return result;
  }
  const loadScript = (target,workerEntry=false) => {
    const request=new HostURL(target);
    if(!workerEntry&&contentPolicy.fetchPolicy(request,'script')===false)
      throw new DOMException('Blocked by script-src','NetworkError');
    return fetchScript(request.href,workerRequest({signal:scriptController.signal,workerEntry,
      upgradeInsecure:(workerEntry?ownerPolicy:contentPolicy).upgradeInsecure(),
      opaqueOrigin:origin==='null',denyLocalFile:url.protocol==='data:',lookupBlob}));
  };
  const prefetch = async (source, base, depth) => {
    for (const target of literalImports(source, base)) {
      if (imported.has(target) || imported.size >= MAX_IMPORTED_SCRIPTS) continue;
      imported.set(target, null);
      try {
        const started=hostPerformance.now();
        const result = await loadScript(target);
        if (terminated) return;
        const text = typeof result === 'string' ? result : result.source;
        imported.set(target,{url:result.url||target,source:text,contentType:result.contentType,
          timing:result.resourceTiming&&{started,...result.resourceTiming}});
        // importScripts always resolves against the worker environment,
        // including calls nested in an imported (possibly redirected) file.
        if (depth < MAX_IMPORT_DEPTH) await prefetch(text, url.href, depth + 1);
      } catch {
        imported.set(target,null);
      }
    }
  };

  const entryGraph={};
  async function fetchModule(target, importType, initiator) {
    const entry = target === scriptURL.href;
    if(service && entry){
      checkEntryPolicy(service.isolation?.embedder);
      setWorkerPolicy(service.policy);
      contentPolicy.addHeaders(service);
      return {source:service.source,url:target};
    }
    const response = await network.fetch(target, {
      mode: entry && scriptURL.protocol !== "data:" ? "same-origin" : "cors",
      credentials, signal:scriptController.signal, headers:{accept:moduleAccept(importType)},
    },null,entry?'worker-entry':initiator===entryGraph?'worker':'script',undefined,
      entry||initiator===entryGraph?(shared?'sharedworker':'worker'):importType==='css'?'style':importType||'script');
    if (!response.ok) throw new TypeError("Failed to fetch worker module");
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    const supported = acceptsModuleType(importType,mime);
    const wasm=importType===null&&mime==='application/wasm';
    if (!supported&&!wasm) throw new TypeError("Unsupported worker module MIME type: " + mime);
    if (entry) {
      checkEntryPolicy(embedderPolicy(response.headers.get('cross-origin-embedder-policy')));
      url = new HostURL(response.url || target);
      setWorkerPolicy(parseReferrerPolicy(response.headers.get("referrer-policy")));
      if(!local){
        const headers=[...response.headers];
        contentPolicy.addHeaders({contentPolicies:responseContentPolicies(headers),
          reportPolicies:responseContentPolicies(headers,true)});
      }
    }
    if(wasm)return {wasmBytes:await response.arrayBuffer(),url:response.url||target};
    return {source:await response.text(), url:response.url || target};
  }

  function workerModuleGraph(){
    return moduleGraph??=createModuleGraph({
      realm:()=>scope,
      // The outside settings object is used only while loading the
      // initial static graph. A later import() belongs to the worker.
      dynamicOptions:()=>null,
      fetchModule,
      prepare:source=>transformModule(rewriteWorkerLiterals(source,'module').code),
      compile: code => compile(errorStacks.source(escapeSesHtmlComments(code)), {
        __evadeImportExpressionTest__: true, __evadeHtmlCommentTest__: true,
        __rejectSomeDirectEvalExpressions__: false,
      }),
      resolve: resolveModuleSpecifier,
      invoke: (fn, context) => Reflect.apply(fn, undefined, [context]),
      afterTask: workerCheckpoint,
      moduleDisposedError: () => new DOMException("Worker terminated", "AbortError"),
    });
  }
  async function startModule() {
    await workerModuleGraph().importModule(url.href,url.href,null,null,entryGraph);
  }

  async function startClassic() {
    const result = service?{...service,referrerPolicy:service.policy}:await loadScript(url.href,true);
    if (terminated) return;
    const source = typeof result === 'string' ? result : result.source;
    const finalURL = new HostURL(result?.url || url.href);
    // The worker's environment follows the fetched script's final URL, but
    // a same-origin request must never become executable after an external
    // redirect. No renderer-provided URL grants new controller authority.
    if (!['blob:','data:'].includes(url.protocol) && finalURL.origin !== creatorOrigin)
      throw new DOMException('Cross-origin worker script redirect','SecurityError');
    checkEntryPolicy(result?.isolation?.embedder);
    if(!service&&typeof result!=='string'&&!validWorkerScript(result,true))
      throw new DOMException('Expected a JavaScript MIME type','NetworkError');
    url = finalURL;
    setWorkerPolicy(result?.referrerPolicy);
    if(!local&&result)contentPolicy.addHeaders(result);
    // Preserve abortable asynchronous startup for ordinary literal imports.
    // A policy may rewrite or reject a string, so it must run before I/O.
    if(!syncFetch||!contentPolicy.policies.length)await prefetch(source,url.href,0);
    if (terminated) return;
    if(service){
      // A top-level exception must reject registration, even with an error listener.
      try{evaluate(source)}finally{workerCheckpoint()}
    }else workerTask(() => evaluate(source));
  }

  (type === "module" ? startModule() : startClassic()).then(() => {
    if (terminated) return;
    started = true;
    if(service)sendService({event:'evaluated'});
    for (const data of pending.splice(0)) deliverInside(data);
  }).catch(error => {
    if(terminated)return;
    if(onStartupError)onStartupError(error);
    else {
      workerError(error);
      // Drain the startup error before releasing the failed thread.
      if(threaded)state.terminate(true);
    }
  });
  return state;
}
