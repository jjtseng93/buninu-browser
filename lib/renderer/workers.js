import {createWorkerRuntime} from "./worker-runtime.js";
/**
 * Dedicated workers (HTML §10.2) for a document or worker realm. A worker's script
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
  realm, eventTargets, ErrorEvent, documentUrl, documentBaseUrl = documentUrl, fetchScript, runTask, reportError, DOMException, globals, constructorHelper, pagePorts, createPerformance, createNavigator, createIDBScope, documentOrigin=()=>new URL(documentUrl()).origin, checkpoint=()=>{}, pageFetch, createBlobScope,
}) {
  const live = new Set();
  let disposed = false;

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
    const name = options?.name === undefined ? "" : String(options.name);
    if (disposed) throw new DOMException("The owner has closed", "InvalidStateError");

    const worker = Reflect.construct(eventTargets.EventTarget,[],new.target);
    const runtime = createWorkerRuntime({
      scriptURL:url, creatorOrigin:pageOrigin, type, credentials, name, createChildWorkers:createWorkers,
      origin:url.protocol==='data:'?'null':pageOrigin, engineWindow:realm.window,
      fetchScript, reportError, DOMException, globals, constructorHelper,
      createPerformance, createNavigator, createIDBScope, checkpoint, fetchTransport:pageFetch,
      createBlobScope,
      sendMessage({data,ports},transfer) {
        runTask(() => {
          const adopted=ports.map(pagePorts.adopt);
          // Claim this delivery before author code may transfer them again.
          if(transfer)transfer.claimed=true;
          eventTargets.dispatchTaskEvent(worker,realm.messageEvent("message", {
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

  return {
    Worker,
    dispose() {
      disposed = true;
      for (const state of [...live]) state.terminate();
    },
  };
}
