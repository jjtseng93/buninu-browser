import {newAbortController,controllerSignal,abortController,signalAborted,signalReason,
  isAbortSignal,followAbortSignals,setAbortDispatcher} from './abort-signal-state.js';
import {markNativeUncloneable} from './uncloneable.js';
import {geometryNumber} from './geometry-number.js';
import {markNative} from './native-functions.js';

const controllers=new WeakMap(),signals=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const hostSetTimeout=globalThis.setTimeout,hostClearTimeout=globalThis.clearTimeout;
export function createAbortAPI({targets,Event,report,runTask=fn=>fn(),isAlive=()=>true}) {
  let intrinsics;
  const timers=new Set();
  const fail=message=>{throw new intrinsics.TypeError(message);};
  const exception=name=>new intrinsics.DOMException(name==='TimeoutError'?'The operation timed out.':'The operation was aborted.',name);
  const checkSignal=value=>{if(!isAbortSignal(value))fail('Expected an AbortSignal');return value;};
  function expose(signal) {
    if (signals.has(signal)) return signal;
    const target=new targets.EventTarget();
    targets.registerIndexedTarget(target,signal);
    Object.setPrototypeOf(signal,AbortSignal.prototype);
    markNativeUncloneable(signal);
    signals.set(signal,api);
    setAbortDispatcher(signal,()=>{if(isAlive())targets.dispatchTrusted(signal,new Event('abort'));},report);
    return signal;
  }
  const AbortController=new Proxy(function AbortController(){fail("Constructor AbortController requires 'new'");},{
    construct(_target,_args,newTarget) {
      const prototype=newTarget.prototype,controller=newAbortController();
      Object.setPrototypeOf(controller,object(prototype)?prototype:AbortController.prototype);
      markNativeUncloneable(controller);
      controllers.set(controller,api);expose(controllerSignal(controller));
      return controller;
    },
  });
  function AbortSignal(){fail('Illegal constructor');}
  Object.setPrototypeOf(AbortSignal,targets.EventTarget);
  AbortSignal.prototype=Object.create(targets.EventTarget.prototype,
    {constructor:{value:AbortSignal,writable:true,configurable:true}});
  const controllerMembers={
    get signal() {
      let value;try {value=controllerSignal(this);}catch {fail('Illegal invocation');}
      return (controllers.get(this)??api).expose(value);
    },
    abort(reason=undefined) {
      try {controllerSignal(this);}catch {fail('Illegal invocation');}
      abortController(this,reason===undefined?exception('AbortError'):reason);
    },
  };
  const signalMembers={
    get aborted(){return signalAborted(checkSignal(this));},
    get reason(){return signalReason(checkSignal(this));},
    throwIfAborted(){if(signalAborted(checkSignal(this)))throw signalReason(this);},
  };
  const staticMembers={
    abort(reason=undefined) {
      const controller=newAbortController();
      abortController(controller,reason===undefined?exception('AbortError'):reason);
      return expose(controllerSignal(controller));
    },
    any(sources) {
      if (!arguments.length || !object(sources)) fail('Expected a sequence of AbortSignal objects');
      const method=sources[Symbol.iterator];
      if (typeof method!=='function') fail('Expected an iterable');
      const iterator=Reflect.apply(method,sources,[]);
      if (!object(iterator)) fail('Iterator must return an object');
      const next=iterator.next;
      if(typeof next!=='function')fail('Iterator next must be callable');
      const values=[];
      for(;;){
        const step=Reflect.apply(next,iterator,[]);
        if(!object(step))fail('Iterator result must be an object');
        if(step.done)break;
        // Web IDL sequence conversion does not close on element failure.
        values.push(checkSignal(step.value));
      }
      return expose(followAbortSignals(values));
    },
    timeout(milliseconds) {
      if (!arguments.length) fail('Not enough arguments');
      let remaining=geometryNumber(milliseconds,fail);
      if (!Number.isFinite(remaining)) fail('Timeout must be a finite number');
      remaining=Math.trunc(remaining);
      if(remaining<0||remaining>=2**64)fail('Timeout is outside unsigned long long range');
      const controller=newAbortController(),signal=expose(controllerSignal(controller));
      const timer={handle:null};timers.add(timer);
      const arm=()=>{
        const delay=Math.min(remaining,2147483647);remaining-=delay;
        timer.handle=hostSetTimeout(()=>{
          if (!timers.has(timer)||!isAlive())return;
          if(remaining>0){arm();return;}
          timers.delete(timer);runTask(()=>abortController(controller,exception('TimeoutError')));
        },delay);
      };
      arm();return signal;
    },
  };
  for(const [target,template] of [[AbortController.prototype,controllerMembers],[AbortSignal.prototype,signalMembers],[AbortSignal,staticMembers]])
    for(const key of Reflect.ownKeys(template))Object.defineProperty(target,key,{...Object.getOwnPropertyDescriptor(template,key),enumerable:true});
  targets.defineHandler(AbortSignal.prototype,'abort',checkSignal);
  for(const C of [AbortController,AbortSignal]) {
    Object.defineProperty(C,'prototype',{writable:false});
    Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
  }
  const api={
    interfaces:{AbortController,AbortSignal},expose,
    dependent:signal=>expose(followAbortSignals([signal])),
    initialize(page) {
      intrinsics={TypeError:page.TypeError,DOMException:page.DOMException};
      Object.setPrototypeOf(AbortController,page.Function.prototype);
      Object.setPrototypeOf(AbortController.prototype,page.Object.prototype);
      for(const C of [AbortController,AbortSignal]){
        markNative(C,C.name);
        for(const target of [C,C.prototype])for(const key of Reflect.ownKeys(target)){
          if(key==='constructor')continue;
          const d=Object.getOwnPropertyDescriptor(target,key);
          for(const fn of [d.value,d.get,d.set])if(typeof fn==='function'){
            Object.setPrototypeOf(fn,page.Function.prototype);markNative(fn,fn.name);
          }
        }
      }
    },
    dispose(){for(const timer of timers)hostClearTimeout(timer.handle);timers.clear();},
  };
  return api;
}
