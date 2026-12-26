// Private native slots keep signals usable by Bun's Request/Streams APIs.
// Cancellation algorithms are separate from public event listeners: synthetic
// events, overridden accessors and stopImmediatePropagation cannot cancel I/O
// or prevent the removal of listeners registered with {signal}.
const Controller=globalThis.AbortController,Signal=globalThis.AbortSignal;
const getSignal=Object.getOwnPropertyDescriptor(Controller.prototype,'signal').get;
const getAborted=Object.getOwnPropertyDescriptor(Signal.prototype,'aborted').get;
const getReason=Object.getOwnPropertyDescriptor(Signal.prototype,'reason').get;
const abort=Controller.prototype.abort,any=Signal.any;
const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener;
const apply=Reflect.apply,records=new WeakMap();
export const newAbortController=()=>new Controller();
export const controllerSignal=value=>apply(getSignal,value,[]);
// Bun invokes native abort listeners synchronously but rethrows exceptions
// from them out of band. Web algorithms such as IteratorClose need abrupt
// completion to propagate to the caller after running all abort steps.
const noError=Symbol('no abort error');
let pendingError;
export function abortController(controller,reason) {
  const outer=pendingError;
  pendingError=noError;
  try{
    apply(abort,controller,[reason]);
    if(pendingError!==noError)throw pendingError.reason;
  }finally{pendingError=outer;}
}
export const signalAborted=value=>apply(getAborted,value,[]);
export const signalReason=value=>apply(getReason,value,[]);
export const followAbortSignals=values=>apply(any,Signal,[values]);
export function isAbortSignal(value) {try {signalAborted(value);return true;}catch {return false;}}
function recordFor(signal) {
  let record=records.get(signal);
  if (!record) {
    record={algorithms:new Set(),dispatch:null};records.set(signal,record);
    const listener=()=>{
      if (!signalAborted(signal)) return;
      apply(remove,signal,['abort',listener]);
      for(const algorithm of record.algorithms){
        try{algorithm();}
        catch(reason){
          if(pendingError===undefined)record.report?.(reason);
          if(pendingError===noError)pendingError={reason};
        }
      }
      record.algorithms.clear();
      record.dispatch?.();
    };
    if (!signalAborted(signal)) apply(add,signal,['abort',listener]);
  }
  return record;
}
export function addAbortAlgorithm(signal,algorithm) {
  if (signalAborted(signal)) return ()=>{};
  const record=recordFor(signal);record.algorithms.add(algorithm);
  return ()=>record.algorithms.delete(algorithm);
}
export function setAbortDispatcher(signal,dispatch,report) {
  const record=recordFor(signal);
  record.dispatch=dispatch;
  record.report=report;
}
