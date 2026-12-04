import {fileListInterface,fileListFiles} from './file-list.js';
import {createIDBPageAPI} from '../indexeddb/page-api.js';
import {createMicrotaskCheckpointQueue,checkpointTaskEvent} from './task-event-checkpoint.js';
import {imageDataCloneAdapter} from './image-data.js';
import {BindingRealm,eventTargetConstructor,eventConstructors,isEventOrEventTarget} from './bindings.js';
/**
 * Dedicated workers (HTML §10.2) for a document's realm. A worker's script
 * runs in a compartment of its own with a worker global scope; messages in
 * both directions are structured clones delivered as tasks.
 *
 * Workers run on the renderer's one thread, interleaved with the page's
 * tasks: a worker that computes for long holds the page up meanwhile.
 *
 * importScripts() loads synchronously, which the renderer's network cannot:
 * the scripts a worker names with string literals (and those they name in
 * turn) are fetched before it starts, and importScripts() runs those.
 */
import {
  CONSTRUCTOR_HELPER, escapeSesHtmlComments, REFERENCE_HELPER, rewriteClassicScript, rewriteConstructorReads, THIS_HELPER,
  referenceHelper,
} from "./script-rewrite.js";
import { createPorts,isMessageObject,discardPortTransfers } from "./messaging.js";
import { createTimers } from "./timers.js";
import {textDecoderInterface} from './text-decoder.js';
import {urlPatternInterface} from './url-pattern.js';
import {textEncoderInterface} from './text-encoder.js';
import {createTypedOM} from './css-typed-om.js';
import {createDOMMatrixInterfaces} from './dom-matrix.js';
import {createGeometryInterfaces} from './dom-geometry.js';
import {geometryCloneAdapter} from './geometry-clone.js';
import {createPath2DInterface} from './canvas-path2d.js';
import {canvasKit} from './canvas-2d.js';
import {blobInterface} from './blob.js';
import {formDataInterface} from './form-data.js';
import {progressEventInterface} from './progress-event.js';
import {createNetworkContext} from './network-context.js';
import {createXMLHttpRequest} from './xhr.js';

/** Constructor reads, then the classic-script rewrite, sharing one parse when the first changes nothing. */
function rewriteWorkerScript(source) {
  const reads = rewriteConstructorReads(source);
  return rewriteClassicScript(reads.code, reads.program);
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
const HostURL = globalThis.URL;
const hostStructuredClone = globalThis.structuredClone;
const HostAbortController = globalThis.AbortController;

/**
 * @param {{
 *   realm: object, documentUrl(): string, fetchScript(url: string, request: object): Promise<{source:string,url:string}>,
 *   runTask(task: () => void): void, callPage(fn: Function, thisArg: object, args: unknown[]): unknown,
 *   reportError(error: unknown, url?: string): void, DOMException: Function,
 *   globals: object, constructorHelper(compartment: object): Function,
 *   pagePorts: ReturnType<typeof createPorts>, createPerformance?: () => object,
 * }} options
 * @returns {{ Worker: Function, dispose(): void }}
 */
export function createWorkers({
  realm, documentUrl, documentBaseUrl = documentUrl, fetchScript, runTask, callPage, reportError, DOMException, globals, constructorHelper, pagePorts, createPerformance, canvasTransfer, createIDBScope, documentOrigin=()=>new URL(documentUrl()).origin, checkpoint=()=>{}, pageFetch, createBlobScope,
}) {
  const live = new Set();

  function pack(ports, message, options) {
    const list=Array.from((Array.isArray(options) ? options : options?.transfer) ?? []);
    const canvases=list.filter(item=>canvasTransfer.has(item));
    if (!canvases.length) return ports.pack(message,list);
    if (new Set(list).size!==list.length) throw new DOMException('Duplicate transferable','DataCloneError');
    for (const canvas of canvases) canvasTransfer.check(canvas);
    // Clone the references and payload in one graph. The clone preserves
    // identity even for cycles and canvases used as Map keys.
    const packet=ports.pack({message,canvases},list.filter(item=>!canvasTransfer.has(item)));
    // A message getter may have transferred the canvas or acquired a context.
    for (const canvas of canvases) canvasTransfer.check(canvas);
    const replacements=new Map(packet.data.canvases.map((ref,i)=>[ref,canvasTransfer.move(canvases[i])]));
    const visited=new WeakSet();
    const pending=[];
    function restore(value) {
      if (replacements.has(value)) return replacements.get(value);
      if (!value || typeof value!=='object' || visited.has(value)) return value;
      visited.add(value);
      pending.push(value);
      return value;
    }
    packet.data=restore(packet.data.message);
    while (pending.length) {
      const value=pending.pop();
      if (value instanceof Map) {
        const entries=[...value];value.clear();
        for (const [key,item] of entries) value.set(restore(key),restore(item));
      } else if (value instanceof Set) {
        const entries=[...value];value.clear();
        for (const item of entries) value.add(restore(item));
      } else if (Array.isArray(value) || Object.getPrototypeOf(value)===Object.prototype) {
        for (const key of Object.keys(value)) value[key]=restore(value[key]);
      }
    }
    return packet;
  }

  /** Listeners and on* handlers of a worker or its global scope. */
  function eventTarget(owner) {
    const listeners = [];
    const handlers = {};
    return {
      add(type, listener) {
        if (typeof listener !== "function" && typeof listener?.handleEvent !== "function") return;
        if (!listeners.some((entry) => entry.type === type && entry.listener === listener)) listeners.push({ type, listener });
      },
      remove(type, listener) {
        const index = listeners.findIndex((entry) => entry.type === type && entry.listener === listener);
        if (index >= 0) listeners.splice(index, 1);
      },
      handler: (type) => handlers[type] ?? null,
      setHandler(type, value) {
        handlers[type] = typeof value === "function" ? value : null;
      },
      dispatch(event, call) {
        const handler = handlers[event.type];
        if (handler) call(handler, owner(), [event]);
        for (const { type, listener } of [...listeners]) {
          if (type !== event.type) continue;
          if (typeof listener === "function") call(listener, owner(), [event]);
          else call(listener.handleEvent, listener, [event]);
        }
      },
    };
  }

  function Worker(scriptURL, options = undefined) {
    if (!new.target) throw new TypeError("Constructor Worker requires 'new'");
    let url;
    try {
      url = new URL(String(scriptURL), documentBaseUrl());
    } catch {
      throw new DOMException(`Failed to construct 'Worker': invalid URL '${scriptURL}'`, "SyntaxError");
    }
    // about:blank/srcdoc inherit their environment's origin; their URL alone
    // serializes to null. Sandboxed opaque documents keep the trusted null.
    const pageOrigin = documentOrigin();
    if (!["blob:", "data:"].includes(url.protocol) && url.origin !== pageOrigin) {
      throw new DOMException(`Script at '${url.href}' cannot be accessed from origin '${pageOrigin}'`, "SecurityError");
    }
    if (options?.type === "module") throw new TypeError("Module workers are not supported");

    const worker = Object.create(Worker.prototype);
    const outside = eventTarget(() => worker);
    const inside = eventTarget(() => scope);
    let nextTimer = 1;
    let terminated = false;
    let ownerCanceled=false,outgoingCount=0;
    const outgoingTransfers=new Set();
    let idb=null,idbScope=null,idbUsed=false,workerDepth=0,checkingMicrotasks=false;
    let network=null,xhr=null,blobURLs=null;
    const scriptController = new HostAbortController();
    const origin=url.protocol==='data:'?'null':pageOrigin;
    let workerBlobs=null,workerFiles=null;
    const exposeWorkerData=data=>workerBlobs?.exposeClonedData(data,workerFiles.exposeFile)??data;
    const idbCleanups=new Set();
    const workerCheckpoints=createMicrotaskCheckpointQueue();
    const workerCheckpoint=()=>{
      if(terminated||checkingMicrotasks||!idbUsed)return;
      checkingMicrotasks=true;
      try{workerCheckpoints.run(checkpoint);}finally{checkingMicrotasks=false;}
    };
    let started = false;
    // Messages to the worker wait until its script has run.
    const pending = [];

    const state = {
      outside,
      terminate(preserveOutgoing = false) {
        // close() stops the worker's queue, not messages already sent to its
        // owner. terminate()/document disposal cancel that owner's queue too.
        if(!preserveOutgoing){
          ownerCanceled=true;
          for(const transfer of outgoingTransfers)discardPortTransfers(transfer.ports);
          outgoingTransfers.clear();live.delete(state);
        }
        if (terminated) return;
        terminated = true;
        scriptController.abort();
        xhr?.dispose();network?.dispose();blobURLs?.dispose();
        idb?.dispose();idbScope?.dispose();workerCheckpoints.forget(idbCleanups);
        workerPorts.dispose(true);
        timers.dispose();
        for(const packet of pending)discardPortTransfers(packet.ports);
        pending.length = 0;
        if(!outgoingCount)live.delete(state);
      },
    };
    live.add(state);
    states.set(worker, state);

    // Owner tasks survive self.close(). Keep a closed worker in `live` until
    // they drain so later creator disposal can still cancel them.
    const queueOwnerTask=(task,ports=null)=>{
      if(ownerCanceled){if(ports?.length)discardPortTransfers(ports);return;}
      outgoingCount++;
      const transfer=ports?.length?{ports,claimed:false}:null;
      if(transfer)outgoingTransfers.add(transfer);
      if(terminated)live.add(state);
      hostSetTimeout(()=>{
        outgoingCount--;
        if(transfer)outgoingTransfers.delete(transfer);
        try{if(!ownerCanceled)task(transfer);}
        finally{
          if(transfer&&!transfer.claimed)discardPortTransfers(transfer.ports);
          if(terminated&&!outgoingCount)live.delete(state);
        }
      },0);
    };

    // ---- the worker's side
    const workerTask = (task) => {
      if (terminated) return;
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
    const timers = createTimers({ invoke: callback => workerTask(callback), nextId: () => nextTimer++ });
    const schedule = (handler, delay, args, repeat) => {
      const code = typeof handler === "function" ? null : String(handler);
      return timers.schedule(() => typeof handler === "function"
        ? Reflect.apply(handler, scope, args) : evaluate(code), delay, repeat);
    };
    const cancel = id => timers.cancel(id);
    const performance = createPerformance?.() ?? globals.performance;
    const messageFor = (target, data, ports = []) => Object.freeze({
      type: "message", data: exposeWorkerData(data), origin: "", lastEventId: "", source: null, ports: Object.freeze([...ports]),
      target, currentTarget: target, bubbles: false, cancelable: false, defaultPrevented: false,
      timeStamp: performance.now(), preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
    });

    const scopeGlobals = {
      ...globals,
      performance,
      location: Object.freeze({
        get href(){return url.href;},get origin(){return url.origin;},get protocol(){return url.protocol;},
        get host(){return url.host;},get hostname(){return url.hostname;},get port(){return url.port;},
        get pathname(){return url.pathname;},get search(){return url.search;},get hash(){return url.hash;},toString: () => url.href,
      }),
      postMessage(message, transfer = undefined) {
        const { data, ports: taken } = pack(workerPorts,message,transfer);
        queueOwnerTask(transfer => {
          runTask(() => {
            const adopted=taken.map(pagePorts.adopt);
            // Claim this delivery before author code may transfer them again.
            if(transfer)transfer.claimed=true;
            outside.dispatch(realm.messageEvent("message", { data: realm.exposeClonedData?.(data) ?? data, ports: adopted }), callPage);
          });
        }, taken);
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
        for (const value of urls) {
          let target;
          try {
            target = new URL(String(value), url).href;
          } catch {
            throw new DOMException(`Failed to execute 'importScripts': invalid URL '${value}'`, "SyntaxError");
          }
          const source = imported.get(target);
          if (typeof source !== "string") throw new DOMException(`The script at '${target}' failed to load`, "NetworkError");
          evaluate(source);
        }
      },
      addEventListener: (type, listener) => inside.add(String(type), listener),
      removeEventListener: (type, listener) => inside.remove(String(type), listener),
    };
    // The worker's own message ports; ports move between it and the page.
    const workerPorts = createPorts({
      makeEvent: (data, adopted) => messageFor(scope, data, adopted),
      queueTask: (task) => hostSetTimeout(() => workerTask(task), 0),
      call: workerCall,
      DOMException,
    });
    scopeGlobals.MessageChannel = workerPorts.MessageChannel;
    scopeGlobals.MessagePort = workerPorts.MessagePort;
    const compartment = new Compartment({ globals: scopeGlobals, __options__: true });
    const scope = compartment.globalThis;
    let idbTargets;
    const idbRealm=new BindingRealm(realm.window,{pageGlobal:()=>scope,targetOf:real=>idbTargets.targetOf(real),
      microtaskCheckpoint:workerCheckpoint,
      captureCallback:callback=>event=>{try{return callback(event);}catch(error){workerError(error);}},
      captureEventCallback:callback=>event=>{
        try{return callback(event);}catch(error){workerError(error);}
        finally{checkpointTaskEvent(event);}
      },
      call:(fn,self,args)=>{try{return Reflect.apply(fn,self,args);}catch(error){workerError(error);}}});
    idbRealm.inputValueIntrinsics=scope;
    idbTargets=eventTargetConstructor(idbRealm);
    const {Event:WorkerEvent}=eventConstructors(idbRealm);
    scope.Event=WorkerEvent;scope.EventTarget=idbTargets.EventTarget;
    workerBlobs=blobInterface({global:()=>scope});
    workerFiles=formDataInterface({global:()=>scope,blobs:workerBlobs});
    workerFiles.initialize(scope);
    const workerFileLists=fileListInterface({global:()=>scope,exposeFile:workerFiles.exposeFile});
    workerFileLists.initialize(scope);
    blobURLs=createBlobScope?.(origin,url.protocol==='data:');
    class WorkerURL extends HostURL {
      static createObjectURL(value) {
        if (terminated || !blobURLs) throw new scope.DOMException('Worker has closed','InvalidStateError');
        return blobURLs.create(value);
      }
      static revokeObjectURL(value) {blobURLs?.revoke(value);}
    }
    Object.defineProperty(WorkerURL,'name',{value:'URL',configurable:true});
    const WorkerProgressEvent=progressEventInterface(WorkerEvent,()=>scope);
    network=createNetworkContext({global:()=>scope,baseUrl:()=>url.href,transport:pageFetch,
      opaqueOrigin:()=>origin==='null',lookupBlob:value=>blobURLs?.lookup(value),
      blobs:workerBlobs,formData:workerFiles,isAlive:()=>!terminated,
      afterTask:()=>workerTask(()=>{}),reportError:error=>reportError(error,url.href),
    });
    xhr=createXMLHttpRequest({global:()=>scope,eventTargets:idbTargets,Event:WorkerEvent,
      progressEvent:(type,init)=>new WorkerProgressEvent(type,init),pageFetch:network.fetch,
      baseUrl:()=>url.href,schedule,cancel,runTask:workerTask,blobs:workerBlobs,isAlive:()=>!terminated,
    });
    Object.assign(scope,network.interfaces,xhr.interfaces,{URL:WorkerURL,Blob:workerBlobs.Blob,
      File:workerFiles.File,FileList:workerFileLists.FileList,FormData:workerFiles.FormData,ProgressEvent:WorkerProgressEvent,
      structuredClone:value=>exposeWorkerData(hostStructuredClone(value)),
    });
    network.initialize(scope);xhr.initialize(scope);
    const matrices=createDOMMatrixInterfaces(()=>scope,{worker:true});
    const geometry=createGeometryInterfaces({global:()=>scope,matrices});
    idb=createIDBPageAPI({targets:idbTargets,Event:WorkerEvent,global:()=>scope,storageAllowed:()=>origin!=='null',
      geometry:geometryCloneAdapter(geometry,matrices),images:imageDataCloneAdapter(scope.ImageData),fileLists:{snapshot:fileListFiles,create:workerFileLists.create},expose:exposeWorkerData,
      uncloneable:value=>value===scope||isEventOrEventTarget(value)||isMessageObject(value),
      queueTask:fn=>hostSetTimeout(fn,0),runTask:workerTask,taskCleanup:fn=>workerCheckpoints.add(idbCleanups,fn),
      rpc:message=>{
        idbUsed=true;
        if(!idbScope){idbScope=createIDBScope?.({origin});idbScope?.setReceiver(idb.receive);}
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
    scope.TextEncoder = textEncoderInterface(() => scope);
    const Pattern = urlPatternInterface(() => scope);
    if (Pattern) scope.URLPattern = Pattern;
    const helper = constructorHelper(compartment);
    Object.defineProperty(scope, CONSTRUCTOR_HELPER, { value: helper });
    // A function's missing receiver is the worker's global, never the engine's (see rewriteClassicScript).
    const hostGlobal = globalThis;
    Object.defineProperty(scope, THIS_HELPER, {
      value: (value) => value === undefined || value === null || value === hostGlobal ? scope : value,
    });
    Object.defineProperty(scope, REFERENCE_HELPER, { value: referenceHelper(scope) });
    Object.defineProperty(scope, "Function", { value: helper.Function, writable: true, configurable: true });
    matrices.initialize(scope);geometry.initialize(scope);paths.initialize(scope);
    Object.defineProperty(scope, "self", { value: scope, writable: true, configurable: true });
    // These are this compartment's real global interfaces, not endowments.
    // Connect the actual global object, just as Window does in page-realm.js.
    const scopeInterface = (name, parent) => {
      const Interface = function () { throw new scope.TypeError("Illegal constructor"); };
      Object.defineProperty(Interface, "name", { value: name });
      Interface.prototype = Object.create(parent?.prototype ?? Object.prototype,
        { constructor: { value: Interface, writable: true, configurable: true }, [Symbol.toStringTag]: { value: name, configurable: true } });
      Object.setPrototypeOf(Interface, parent ?? scope.Function.prototype);
      Object.defineProperty(Interface,'prototype',{writable:false});
      Object.defineProperty(scope, name, { value: Interface, writable: true, configurable: true });
      return Interface;
    };
    const WorkerGlobalScope=scopeInterface("WorkerGlobalScope", null);
    const DedicatedWorkerGlobalScope=scopeInterface("DedicatedWorkerGlobalScope", WorkerGlobalScope);
    Object.setPrototypeOf(scope,DedicatedWorkerGlobalScope.prototype);
    idb.initialize(scope,WorkerGlobalScope.prototype);
    for (const type of ["message", "messageerror", "error"]) {
      Object.defineProperty(scope, `on${type}`, {
        configurable: true,
        get: () => inside.handler(type),
        set: (value) => inside.setHandler(type, value),
      });
    }
    const evaluate = (source) => {
      const prepared = rewriteWorkerScript(source);
      return compartment.evaluate(escapeSesHtmlComments(prepared.code), {
      sloppyGlobalsMode: prepared.parsed && !prepared.strict,
      // Classic worker scripts have the same sloppy/strict distinction as
      // window scripts; importScripts does not implicitly enable strict mode.
      __sloppyCode__: prepared.parsed && !prepared.strict,
      __evadeImportExpressionTest__: true,
      __evadeHtmlCommentTest__: true,
      __rejectSomeDirectEvalExpressions__: false,
      });
    };

    function workerError(error) {
      reportError(error, url.href);
      const message = String(error?.message ?? error);
      queueOwnerTask(() => {
        runTask(() => outside.dispatch(Object.freeze({
          type: "error", message, filename: url.href, lineno: 0, colno: 0, error: null,
          target: worker, currentTarget: worker, preventDefault() {}, stopPropagation() {},
        }), callPage));
      });
    }

    const deliverInside = ({ data, ports }) => {
      hostSetTimeout(() => {
        if(terminated){discardPortTransfers(ports);return;}
        workerTask(() => inside.dispatch(messageFor(scope, data, ports.map(workerPorts.adopt)), workerCall));
      }, 0);
    };
    state.post = (message) => {
      if (terminated) {discardPortTransfers(message.ports);return;}
      if (started) deliverInside(message);
      else pending.push(message);
    };

    // Scripts it imports with literal URLs, fetched ahead (see importScripts).
    const imported = new Map();
    const loadScript = target => fetchScript(target, {signal:scriptController.signal,
      opaqueOrigin:origin==='null',denyLocalFile:url.protocol==='data:',lookupBlob:value=>blobURLs?.lookup(value)});
    const prefetch = async (source, base, depth) => {
      for (const target of literalImports(source, base)) {
        if (imported.has(target) || imported.size >= MAX_IMPORTED_SCRIPTS) continue;
        imported.set(target, null);
        try {
          const result = await loadScript(target);
          if (terminated) return;
          const text = typeof result === 'string' ? result : result.source;
          imported.set(target, text);
          // importScripts always resolves against the worker environment,
          // including calls nested in an imported (possibly redirected) file.
          if (depth < MAX_IMPORT_DEPTH) await prefetch(text, url.href, depth + 1);
        } catch {
          imported.delete(target);
        }
      }
    };

    loadScript(url.href).then(async (result) => {
      if (terminated) return;
      const source = typeof result === 'string' ? result : result.source;
      const finalURL = new HostURL(result?.url || url.href);
      // The worker's environment follows the fetched script's final URL, but
      // a same-origin request must never become executable after an external
      // redirect. No renderer-provided URL grants new controller authority.
      if (!['blob:','data:'].includes(url.protocol) && finalURL.origin !== pageOrigin)
        throw new DOMException('Cross-origin worker script redirect','SecurityError');
      url = finalURL;
      await prefetch(source, url.href, 0);
      if (terminated) return;
      workerTask(() => evaluate(source));
      started = true;
      for (const data of pending.splice(0)) deliverInside(data);
    }).catch(error => {if(!terminated)workerError(error);});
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
      state.post(pack(pagePorts,message,transfer));
    },
    terminate() {
      stateOf(this).terminate();
    },
    addEventListener(type, listener) {
      stateOf(this).outside.add(String(type), listener);
    },
    removeEventListener(type, listener) {
      stateOf(this).outside.remove(String(type), listener);
    },
  };
  for (const type of ["message", "messageerror", "error"]) {
    Object.defineProperty(Worker.prototype, `on${type}`, {
      configurable: true,
      enumerable: true,
      get() {
        return stateOf(this).outside.handler(type);
      },
      set(value) {
        stateOf(this).outside.setHandler(type, value);
      },
    });
  }

  return {
    Worker,
    dispose() {
      for (const state of [...live]) state.terminate();
    },
  };
}
