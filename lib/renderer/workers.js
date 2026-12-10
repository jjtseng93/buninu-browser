import {createWorkerRuntime,createWorkerEventTarget} from "./worker-runtime.js";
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
export function createWorkers({
  realm, documentUrl, documentBaseUrl = documentUrl, fetchScript, runTask, callPage, reportError, DOMException, globals, constructorHelper, pagePorts, createPerformance, createNavigator, canvasTransfer, createIDBScope, documentOrigin=()=>new URL(documentUrl()).origin, checkpoint=()=>{}, pageFetch, createBlobScope,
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
    const type = options?.type === undefined ? "classic" : String(options.type);
    if (type !== "classic" && type !== "module") throw new TypeError("Invalid Worker type");
    const credentials = options?.credentials ?? "same-origin";

    const worker = Object.create(Worker.prototype);
    const outside = createWorkerEventTarget(() => worker);
    const runtime = createWorkerRuntime({
      scriptURL:url, creatorOrigin:pageOrigin, type, credentials,
      origin:url.protocol==='data:'?'null':pageOrigin, engineWindow:realm.window,
      fetchScript, reportError, DOMException, globals, constructorHelper,
      createPerformance, createNavigator, createIDBScope, checkpoint, fetchTransport:pageFetch,
      createBlobScope, packMessage:pack,
      sendMessage({data,ports},transfer) {
        runTask(() => {
          const adopted=ports.map(pagePorts.adopt);
          // Claim this delivery before author code may transfer them again.
          if(transfer)transfer.claimed=true;
          outside.dispatch(realm.messageEvent("message", {
            data:realm.exposeClonedData?.(data)??data,ports:adopted,
          }),callPage);
        });
      },
      sendError({message,filename}) {
        runTask(() => outside.dispatch(Object.freeze({
          type:"error",message,filename,lineno:0,colno:0,error:null,
          target:worker,currentTarget:worker,preventDefault(){},stopPropagation(){},
        }),callPage));
      },
      onTerminate:runtime=>live.delete(runtime),onRetain:runtime=>live.add(runtime),
    });
    live.add(runtime);
    states.set(worker,{outside,runtime});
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
      state.runtime.post(pack(pagePorts,message,transfer));
    },
    terminate() {
      stateOf(this).runtime.terminate();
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
